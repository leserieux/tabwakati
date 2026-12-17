-- Roue de la fortune : rendre l'historique des tours incassable.
-- (Déjà appliquée en production le 2026-12-17 ; ajoutée ici car le dépôt est la source de vérité du schéma.)
--
-- Contexte : au changement de configuration d'avril 2026, 1 664 tours ont perdu leur lien segment_id (mis à NULL à la main)
-- pour pouvoir supprimer les anciennes cases. Les copies dans wheel_spins.spin_result->'segment' ont sauvé l'historique.
-- Règle désormais : on DÉSACTIVE une case (is_active = false), on ne la supprime pas.

-- 1. Les ids de cases ne sont plus jamais réutilisés (anciens ids visibles dans les copies spin_result).
do $$
declare
  v_seen int;
  v_seq  int;
begin
  select greatest(
           coalesce((select max(id) from public.wheel_segments), 0),
           coalesce((select max((spin_result->'segment'->>'id')::int)
                       from public.wheel_spins
                      where spin_result->'segment'->>'id' ~ '^[0-9]+$'), 0)
         ) into v_seen;
  select case when is_called then last_value else last_value - 1 end into v_seq from public.wheel_segments_id_seq;
  if v_seen > v_seq then
    perform setval('public.wheel_segments_id_seq', v_seen, true);
  end if;
end $$;

-- 2. Impossible de supprimer une case déjà tirée : message clair au lieu d'une erreur de clé étrangère.
create or replace function public.trg_wheel_segments_protect_history()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
declare
  v_n bigint;
begin
  select count(*) into v_n from public.wheel_spins where segment_id = old.id;
  if v_n > 0 then
    raise exception 'La case « % » (id %) a déjà été tirée % fois : elle ne peut pas être supprimée. Désactive-la (is_active = false) pour la retirer de la roue en gardant l''historique.',
      old.label, old.id, v_n
      using errcode = 'restrict_violation';
  end if;
  return old;
end;
$fn$;

drop trigger if exists wheel_segments_protect_history on public.wheel_segments;
create trigger wheel_segments_protect_history
  before delete on public.wheel_segments
  for each row execute function public.trg_wheel_segments_protect_history();

-- 3. Le lien d'un tour passé avec sa case est figé (pas de NULL, pas de réaffectation).
--    Dérogation volontaire et tracée : set local app.wheel_history_rewrite = 'on' dans une transaction de maintenance.
create or replace function public.trg_wheel_spins_freeze_segment()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $fn$
begin
  if old.segment_id is not null
     and new.segment_id is distinct from old.segment_id
     and coalesce(current_setting('app.wheel_history_rewrite', true), '') <> 'on' then
    raise exception 'Le lien du tour % avec sa case (id %) est figé : l''historique de la roue ne se réécrit pas.', old.id, old.segment_id
      using errcode = 'restrict_violation';
  end if;
  return new;
end;
$fn$;

drop trigger if exists wheel_spins_freeze_segment on public.wheel_spins;
create trigger wheel_spins_freeze_segment
  before update of segment_id on public.wheel_spins
  for each row execute function public.trg_wheel_spins_freeze_segment();

revoke all on function public.trg_wheel_segments_protect_history() from public, anon, authenticated;
revoke all on function public.trg_wheel_spins_freeze_segment() from public, anon, authenticated;

comment on table public.wheel_segments is 'Cases de la roue. Ne jamais supprimer une case déjà tirée : la désactiver (is_active = false). Tirage : Edge Function spin-wheel (cases actives triées par id, probabilités normalisées).';
