-- Futures : suivi des frais (lecture seule, aucun mouvement d'argent modifié).
--
-- Constat (vérifié en production le 2026-12-17) : le moteur calcule et encaisse correctement les frais. Les frais périodiques
-- s'accumulent chaque heure dans futures_positions.fees_funding (0,01 % de la taille par heure), sont prélevés sur la marge
-- (ils réduisent l'équité et avancent la liquidation) et ne sont versés à la plateforme qu'à la fermeture (fn_fut_book_settlement).
-- Les frais d'ouverture, périodiques et de fermeture du dashboard coïncident au centime avec platform_fees.
--
-- Ce qui manquait, c'était le SUIVI :
--   1. les cartes « Aujourd'hui / 7 jours / 30 jours » ignoraient les frais périodiques courus des positions ouvertes
--      (ex. 8,07 courus aujourd'hui affichés 0,00) ;
--   2. les frais d'ouverture étaient datés par la date d'ouverture de la position et non par leur encaissement : un ajout à une
--      position existante (fusion) était daté de la première ouverture, contrairement au P&L global qui lit platform_fees ;
--   3. aucun contrôle ne comparait les frais des positions au registre platform_fees (collect_fee_to_platform renvoie NULL
--      avec un simple WARNING en cas d'échec : un frais pourrait manquer sans alerte).

-- 1) Frais périodiques courus par les positions OUVERTES depuis p_from (null = depuis toujours).
--    Les échéances tombent à opened_at + k × intervalle (voir fn_fut_settle) ; on répartit fees_funding à parts égales entre
--    les échéances déjà passées (exact quand la taille n'a pas changé ; le total sur toute la durée est toujours exact).
create or replace function public.admin_futures_accrued_funding(p_from timestamptz)
returns numeric
language sql stable security definer
set search_path = public
as $fn$
  select coalesce(sum(
           p.fees_funding
           * greatest(0, n.total - case when p_from is null or p_from <= p.opened_at then 1
                                        else greatest(1, ceil(extract(epoch from (p_from - p.opened_at)) / nullif(p.fee_interval_seconds, 0))::bigint) end + 1)::numeric
           / nullif(n.total, 0)
         ), 0)
    from public.futures_positions p
   cross join lateral (select floor(extract(epoch from (p.last_fee_at - p.opened_at)) / nullif(p.fee_interval_seconds, 0))::bigint as total) n
   where p.status = 'open' and p.fee_interval_seconds > 0 and p.fees_funding > 0 and n.total > 0
$fn$;

-- Même chose jour par jour (UTC) sur p_days jours, pour le tableau « Résultat par jour ».
create or replace function public.admin_futures_accrued_daily(p_days integer)
returns table(day date, accrued numeric)
language sql stable security definer
set search_path = public
as $fn$
  with days as (
    select g::date as day
      from generate_series((now() at time zone 'UTC')::date - (greatest(p_days, 1) - 1), (now() at time zone 'UTC')::date, interval '1 day') g
  ), win as (
    select (((now() at time zone 'UTC')::date - (greatest(p_days, 1) - 1))::timestamp at time zone 'UTC') as t0
  ), ev as (
    select ((p.opened_at + (k * p.fee_interval_seconds) * interval '1 second') at time zone 'UTC')::date as day,
           p.fees_funding / n.total as amt
      from public.futures_positions p
     cross join win
     cross join lateral (select floor(extract(epoch from (p.last_fee_at - p.opened_at)) / nullif(p.fee_interval_seconds, 0))::bigint as total) n
     cross join lateral generate_series(
            greatest(1, ceil(extract(epoch from (win.t0 - p.opened_at)) / nullif(p.fee_interval_seconds, 0))::bigint), n.total) k
     where p.status = 'open' and p.fee_interval_seconds > 0 and p.fees_funding > 0 and n.total > 0
  )
  select d.day, coalesce(sum(ev.amt), 0)::numeric as accrued
    from days d left join ev on ev.day = d.day
   group by d.day order by d.day desc
$fn$;

-- 2) Période : frais lus dans le registre platform_fees à la date d'ENCAISSEMENT (comme le P&L global), résultat de trading
--    et volumes lus sur les positions clôturées. Clés existantes conservées ; ajout de fees_funding_accrued et net_with_accrued.
create or replace function public.admin_futures_money_period(p_from timestamptz)
returns jsonb
language sql stable security definer
set search_path = public
as $fn$
  with f as (select coalesce(p_from, '-infinity'::timestamptz) as t),
  fee as (
    select coalesce(sum(x.amount) filter (where x.fee_type = 'futures_open_fee'), 0)    as fo,
           coalesce(sum(x.amount) filter (where x.fee_type = 'futures_funding_fee'), 0) as ff,
           coalesce(sum(x.amount) filter (where x.fee_type = 'futures_close_fee'), 0)   as fc
      from public.platform_fees x cross join f
     where x.fee_type in ('futures_open_fee', 'futures_funding_fee', 'futures_close_fee')
       and x.is_test = false and x.collected_at >= f.t
  ), pos as (
    select coalesce(sum(p.margin - p.payout - p.fees_funding - p.fees_close), 0)          as tp,
           count(*)                                                                         as trades,
           count(*) filter (where p.close_reason = 'liquidation')                           as liqs,
           coalesce(sum(p.notional), 0)                                                     as vol
      from public.futures_positions p cross join f
     where p.status = 'closed' and p.closed_at >= f.t
  ), acc as (select public.admin_futures_accrued_funding(p_from) as a)
  select jsonb_build_object(
    'fees_open', fee.fo, 'fees_funding', fee.ff, 'fees_close', fee.fc,
    'fees_total', fee.fo + fee.ff + fee.fc,
    'trading_pnl', pos.tp,
    'net', fee.fo + fee.ff + fee.fc + pos.tp,
    'trades', pos.trades, 'liquidations', pos.liqs, 'volume', pos.vol,
    'fees_funding_accrued', acc.a,
    'net_with_accrued', fee.fo + fee.ff + fee.fc + pos.tp + acc.a
  ) from fee, pos, acc
$fn$;

-- Positions ouvertes : le PNL latent de la plateforme est donné aussi net des frais périodiques déjà courus
-- (à la fermeture, la plateforme paie le gain du trader mais encaisse ces frais).
create or replace function public.admin_futures_money()
returns jsonb
language plpgsql stable security definer
set search_path = public
as $fn$
declare v_pending jsonb;
begin
  select jsonb_build_object(
    'open_positions', count(*),
    'margin_locked', coalesce(sum(p.margin), 0),
    'accrued_funding', coalesce(sum(p.fees_funding), 0),
    'unrealized_platform_pnl', coalesce(-sum((case when p.side = 'LONG' then 1 else -1 end) * (px.price - p.entry_price) * p.qty), 0),
    'unrealized_net_of_funding', coalesce(-sum((case when p.side = 'LONG' then 1 else -1 end) * (px.price - p.entry_price) * p.qty), 0) + coalesce(sum(p.fees_funding), 0)
  ) into v_pending
  from public.futures_positions p
  left join lateral (select lp.price from public.fn_fut_last_price(p.asset_symbol) lp) px on true
  where p.status = 'open';

  return jsonb_build_object(
    'today', public.admin_futures_money_period(date_trunc('day', now())),
    'd7',    public.admin_futures_money_period(now() - interval '7 days'),
    'd30',   public.admin_futures_money_period(now() - interval '30 days'),
    'all',   public.admin_futures_money_period(null),
    'pending', v_pending
  );
end
$fn$;

-- Jour par jour (UTC) : frais lus dans platform_fees à la date d'encaissement. Colonnes inchangées.
create or replace function public.admin_futures_money_daily(p_days integer default 14)
returns table(day date, fees_open numeric, fees_funding numeric, fees_close numeric, trading_pnl numeric, net numeric, trades bigint, liquidations bigint)
language sql stable security definer
set search_path = public
as $fn$
  with days as (
    select g::date as day
      from generate_series((now() at time zone 'UTC')::date - (greatest(p_days, 1) - 1), (now() at time zone 'UTC')::date, interval '1 day') g
  ),
  fe as (
    select (x.collected_at at time zone 'UTC')::date as day,
           sum(x.amount) filter (where x.fee_type = 'futures_open_fee')    as fo,
           sum(x.amount) filter (where x.fee_type = 'futures_funding_fee') as ff,
           sum(x.amount) filter (where x.fee_type = 'futures_close_fee')   as fc
      from public.platform_fees x
     where x.fee_type in ('futures_open_fee', 'futures_funding_fee', 'futures_close_fee') and x.is_test = false
     group by 1
  ),
  c as (
    select (closed_at at time zone 'UTC')::date as day,
           sum(margin - payout - fees_funding - fees_close) as tp,
           count(*) as trades, count(*) filter (where close_reason = 'liquidation') as liqs
      from public.futures_positions where status = 'closed' group by 1
  )
  select d.day,
         coalesce(fe.fo, 0), coalesce(fe.ff, 0), coalesce(fe.fc, 0), coalesce(c.tp, 0),
         coalesce(fe.fo, 0) + coalesce(fe.ff, 0) + coalesce(fe.fc, 0) + coalesce(c.tp, 0),
         coalesce(c.trades, 0), coalesce(c.liqs, 0)
    from days d left join fe using (day) left join c using (day)
   order by d.day desc
$fn$;

-- 3) Santé : en plus du rapprochement des transactions, rapprochement des FRAIS des positions avec le registre platform_fees.
create or replace function public.admin_futures_health()
returns jsonb
language plpgsql stable security definer
set search_path = public
as $fn$
declare
  v_price numeric; v_age numeric; v_worst numeric; v_stale text;
  v_job_id bigint; v_active boolean; v_schedule text;
  v_last timestamptz; v_status text; v_msg text;
  v_stale_pos int; v_expected numeric; v_actual numeric;
  v_fees_expected numeric; v_fees_booked numeric;
begin
  select p.price, p.age into v_price, v_age from public.fn_fut_last_price((select asset_symbol from public.futures_config where id = 1)) p;

  select max(coalesce(lp.age, 9999)),
         string_agg(m.display_symbol || ' (' || coalesce(round(lp.age)::text || ' s', 'aucun prix') || ')', ', ')
           filter (where coalesce(lp.age, 9999) > 15)
    into v_worst, v_stale
    from public.futures_markets m
    left join lateral (select x.age from public.fn_fut_last_price(m.asset_symbol) x) lp on true
   where m.is_active;

  select j.jobid, j.active, j.schedule into v_job_id, v_active, v_schedule
    from cron.job j where j.jobname = 'futures-settle' limit 1;
  if v_job_id is not null then
    select d.start_time, d.status, left(coalesce(d.return_message, ''), 120)
      into v_last, v_status, v_msg
      from cron.job_run_details d where d.jobid = v_job_id order by d.start_time desc limit 1;
  end if;

  select count(*) into v_stale_pos from public.futures_positions
   where status = 'open' and last_checked_at < now() - interval '60 seconds';

  select coalesce(sum(margin + fees_open), 0) - coalesce(sum(payout) filter (where status = 'closed'), 0)
    into v_expected from public.futures_positions;
  select coalesce(sum(amount) filter (where type = 'game_bet'), 0) - coalesce(sum(amount) filter (where type = 'game_win'), 0)
    into v_actual from public.transactions
   where metadata->>'game' = 'futures' and status = 'completed';

  -- Frais dus d'après les positions (ouverture : toutes ; périodiques et fermeture : positions clôturées) contre frais réellement versés à la plateforme.
  select coalesce(sum(fees_open), 0) + coalesce(sum(fees_funding) filter (where status = 'closed'), 0) + coalesce(sum(fees_close) filter (where status = 'closed'), 0)
    into v_fees_expected from public.futures_positions;
  select coalesce(sum(amount), 0) into v_fees_booked from public.platform_fees
   where fee_type in ('futures_open_fee', 'futures_funding_fee', 'futures_close_fee') and is_test = false;

  return jsonb_build_object(
    'price', v_price,
    'price_age_s', coalesce(v_worst, v_age),
    'stale_markets', v_stale,
    'cron_found', v_job_id is not null,
    'cron_active', coalesce(v_active, false),
    'cron_schedule', v_schedule,
    'cron_last_run', v_last,
    'cron_last_age_s', case when v_last is null then null else extract(epoch from (now() - v_last)) end,
    'cron_last_status', v_status,
    'cron_last_message', v_msg,
    'stale_open_positions', v_stale_pos,
    'ledger_expected_net', v_expected,
    'ledger_actual_net', v_actual,
    'ledger_diff', v_actual - v_expected,
    'fees_expected', v_fees_expected,
    'fees_booked', v_fees_booked,
    'fees_diff', v_fees_booked - v_fees_expected
  );
end
$fn$;

-- Droits : comme les autres admin_futures_* (service_role uniquement). CREATE OR REPLACE a conservé ceux des fonctions existantes.
revoke all on function public.admin_futures_accrued_funding(timestamptz) from public, anon, authenticated;
grant execute on function public.admin_futures_accrued_funding(timestamptz) to service_role;
revoke all on function public.admin_futures_accrued_daily(integer) from public, anon, authenticated;
grant execute on function public.admin_futures_accrued_daily(integer) to service_role;
