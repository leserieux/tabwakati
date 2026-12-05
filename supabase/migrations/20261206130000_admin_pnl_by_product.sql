-- Résultat de la plateforme DÉCOUPÉ PAR PRODUIT (accueil : « Résultat par produit »).
-- Mêmes flux, mêmes règles et même découpage en fenêtres que admin_pnl_aggregate + admin_pnl_extras, avec une colonne en plus :
--   sub = ce qui permet de rattacher le flux à un produit :
--     frais       -> fee_type (swap_fee, withdraw_fee, loan_interest, futures_open_fee, ...)
--     jeux        -> metadata->>'game' (roue, prédictions...) ou 'games' si absent
--     futures     -> 'futures' (PNL de trading réalisé des positions clôturées)
--     autres flux -> le type de transaction (staking_reward, referral_bonus, channel_bonus, score_loan_defaulted, score_loan_debt_recovered)
-- Fonction NOUVELLE : rien d'existant n'est modifié, l'ancien code du dashboard continue de marcher.
-- Droits : service_role seulement.
create or replace function public.admin_pnl_by_product(
  p_cuts timestamptz[], p_horizon timestamptz, p_futures_asset text default null,
  p_excluded_fee_types text[] default array['game_house_edge','game_net_loss','futures_settlement'])
returns table(cat text, sub text, asset_symbol text, day date, seg integer, cnt bigint, amount_sum numeric)
language sql stable security definer set search_path to 'public' as $$
  with fut as (
    select coalesce(p_futures_asset, (select nullif(currency_symbol,'') from public.futures_config where id = 1), 'WAKATI')::text as asset
  ), ev as (
    select case t.type when 'game_bet' then 'game_bets' when 'game_win' then 'game_wins' when 'staking_reward' then 'staking'
                       when 'referral_bonus' then 'referral' when 'channel_bonus' then 'referral'
                       when 'score_loan_debt_recovered' then 'recovered' else 'defaults' end as cat,
           case when t.type in ('game_bet','game_win') then coalesce(nullif(t.metadata->>'game',''), 'games') else t.type end as sub,
           t.asset_symbol::text as asset_symbol, t.created_at as ts, t.amount::numeric as amount
    from public.transactions t
    where t.status = 'completed'
      and t.type in ('game_bet','game_win','staking_reward','referral_bonus','channel_bonus','score_loan_defaulted','score_loan_debt_recovered')
      and t.created_at >= p_horizon
      and (t.metadata->>'game') is distinct from 'futures'   -- marges des futures : ni mise encaissée ni gain payé
    union all
    select 'fees', f.fee_type::text, f.asset_symbol::text, f.collected_at, f.amount::numeric
    from public.platform_fees f
    where f.is_test = false and not (f.fee_type = any(p_excluded_fee_types)) and f.collected_at >= p_horizon
    union all
    select case when h.house > 0 then 'game_bets' else 'game_wins' end, 'futures', (select asset from fut), h.closed_at, abs(h.house)
    from (select closed_at, margin - coalesce(payout,0) - coalesce(fees_funding,0) - coalesce(fees_close,0) as house
          from public.futures_positions where status = 'closed' and closed_at >= p_horizon) h
  ), seg as (
    select ev.cat, ev.sub, ev.asset_symbol, ev.ts, ev.amount, (select count(*) from unnest(p_cuts) c where ev.ts >= c)::int as seg
    from ev where ev.amount > 0
  )
  select s.cat, s.sub, s.asset_symbol, (s.ts at time zone 'UTC')::date as day, s.seg, count(*) as cnt, sum(s.amount) as amount_sum
  from seg s
  group by s.cat, s.sub, s.asset_symbol, (s.ts at time zone 'UTC')::date, s.seg
$$;

revoke all on function public.admin_pnl_by_product(timestamptz[], timestamptz, text, text[]) from public, anon, authenticated;
grant execute on function public.admin_pnl_by_product(timestamptz[], timestamptz, text, text[]) to service_role;
