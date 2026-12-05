-- Résultat de la plateforme : flux manquants dans admin_pnl_aggregate.
--   channel_bonus              -> catégorie « referral » (bonus Telegram du canal : un coût, comme le parrainage)
--   score_loan_debt_recovered  -> catégorie « recovered » (dettes de prêts score récupérées : vient en déduction des défauts)
-- Fonction NOUVELLE, séparée de admin_pnl_aggregate : rien d'existant n'est modifié, l'ancien code du dashboard continue de marcher.
-- Même découpage que admin_pnl_aggregate (catégorie × actif × jour UTC × segment de période), mêmes droits (service_role seulement).

create or replace function public.admin_pnl_extras(p_cuts timestamptz[], p_horizon timestamptz)
returns table(cat text, asset_symbol text, day date, seg integer, cnt bigint, amount_sum numeric)
language sql stable security definer set search_path to 'public' as $$
  with ev as (
    select case t.type when 'channel_bonus' then 'referral' else 'recovered' end as cat,
           t.asset_symbol::text as asset_symbol, t.created_at as ts, t.amount::numeric as amount
    from public.transactions t
    where t.status = 'completed'
      and t.type in ('channel_bonus', 'score_loan_debt_recovered')
      and t.created_at >= p_horizon
  ), seg as (
    select ev.cat, ev.asset_symbol, ev.ts, ev.amount, (select count(*) from unnest(p_cuts) c where ev.ts >= c)::int as seg
    from ev where ev.amount > 0
  )
  select s.cat, s.asset_symbol, (s.ts at time zone 'UTC')::date as day, s.seg, count(*) as cnt, sum(s.amount) as amount_sum
  from seg s
  group by s.cat, s.asset_symbol, (s.ts at time zone 'UTC')::date, s.seg
$$;

revoke all on function public.admin_pnl_extras(timestamptz[], timestamptz) from public, anon, authenticated;
grant execute on function public.admin_pnl_extras(timestamptz[], timestamptz) to service_role;
