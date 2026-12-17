-- Roue de la fortune : statistiques « depuis la dernière modification de la roue ».
--
-- Problème : admin_wheel_segment_stats comparait la probabilité configurée au taux de sortie des 30 derniers jours, or ces
-- 30 jours mélangent des tours joués avec d'anciennes cases et d'anciennes probabilités. Après chaque changement, chaque case
-- paraissait « anormale » (ex. une case à 25 % sortie 4 fois sur 1 500 tours dont 1 490 d'avant le changement).
--
-- Correctif : wheel_config.segments_changed_at est mis à jour automatiquement (trigger) dès qu'une case est ajoutée,
-- supprimée, ou qu'un champ qui change le tirage ou le gain (probabilité, activation, gain, type, devise, tours offerts)
-- change. La vue donne en plus les taux « depuis cette date ». Les colonnes existantes sont conservées.

alter table public.wheel_config add column if not exists segments_changed_at timestamptz not null default now();

update public.wheel_config
   set segments_changed_at = coalesce((select max(created_at) from public.wheel_segments where is_active), now())
 where id = 1;

create or replace function public.trg_wheel_segments_touch_config()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
begin
  update public.wheel_config set segments_changed_at = now() where id = 1;
  return null;
end;
$fn$;
revoke all on function public.trg_wheel_segments_touch_config() from public, anon, authenticated;

drop trigger if exists wheel_segments_touch_config_ins on public.wheel_segments;
create trigger wheel_segments_touch_config_ins after insert on public.wheel_segments
  for each row execute function public.trg_wheel_segments_touch_config();

drop trigger if exists wheel_segments_touch_config_del on public.wheel_segments;
create trigger wheel_segments_touch_config_del after delete on public.wheel_segments
  for each row execute function public.trg_wheel_segments_touch_config();

drop trigger if exists wheel_segments_touch_config_upd on public.wheel_segments;
create trigger wheel_segments_touch_config_upd after update on public.wheel_segments
  for each row
  when (old.probability       is distinct from new.probability
     or old.is_active         is distinct from new.is_active
     or old.reward_amount     is distinct from new.reward_amount
     or old.reward_type       is distinct from new.reward_type
     or old.asset_symbol      is distinct from new.asset_symbol
     or old.free_spins_reward is distinct from new.free_spins_reward)
  execute function public.trg_wheel_segments_touch_config();

create or replace view public.admin_wheel_segment_stats as
with cfg as (
  select segments_changed_at as since from public.wheel_config where id = 1
), tot as (
  select count(*) filter (where segment_id is not null)                                             as all_total,
         count(*) filter (where segment_id is not null and created_at >= now() - interval '30 days') as recent_total,
         count(*) filter (where segment_id is not null and created_at >= (select since from cfg))    as since_total
    from public.wheel_spins
)
select seg.id as segment_id,
       seg.label,
       seg.reward_type,
       round(seg.probability * 100::numeric, 2) as configured_probability_pct,
       seg.is_jackpot,
       seg.is_active,
       count(ws.id) as actual_hits,
       round(case when (select all_total from tot) > 0
                  then count(ws.id)::numeric / (select all_total from tot)::numeric * 100::numeric end, 2) as actual_hit_rate_pct,
       count(ws.id) filter (where ws.created_at >= now() - interval '30 days') as recent_hits,
       (select recent_total from tot) as recent_total,
       round(case when (select recent_total from tot) > 0
                  then count(ws.id) filter (where ws.created_at >= now() - interval '30 days')::numeric
                       / (select recent_total from tot)::numeric * 100::numeric end, 2) as recent_hit_rate_pct,
       -- Nouveau : depuis la dernière modification de la roue (comparable à la probabilité configurée).
       (select since_total from tot) as spins_since_change,
       count(ws.id) filter (where ws.created_at >= (select since from cfg)) as hits_since_change,
       round(case when (select since_total from tot) > 0
                  then count(ws.id) filter (where ws.created_at >= (select since from cfg))::numeric
                       / (select since_total from tot)::numeric * 100::numeric end, 2) as rate_since_change_pct,
       (select since from cfg) as config_changed_at
  from public.wheel_segments seg
  left join public.wheel_spins ws on ws.segment_id = seg.id
 group by seg.id, seg.label, seg.reward_type, seg.probability, seg.is_jackpot, seg.is_active, seg.display_order
 order by seg.is_active desc, seg.display_order, seg.id;
