-- Phase 1.B : le test `current_role` ne protège rien dans une fonction SECURITY DEFINER
-- (il renvoie le propriétaire de la fonction, donc 'postgres'). Conséquence : sur
-- transfer_between_users_safe (exécutable par `authenticated`), la vérification
-- « l'appelant est bien l'expéditeur » n'était jamais exécutée.
-- Vérifié avant correction : 0 appel réussi dans `transactions` (aucune exploitation constatée).

-- Helper : true pour le rôle service (clé service_role via l'API) ou une session directe
-- postgres / supabase_admin (SQL Editor, pg_cron). Faux pour anon / authenticated.
create or replace function public.is_service_context()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(auth.role(), '') = 'service_role'
      or session_user in ('postgres', 'supabase_admin');
$$;

create or replace function public.assert_service_role()
returns void
language plpgsql
stable
set search_path = ''
as $$
begin
  if not public.is_service_context() then
    raise exception 'accès réservé au service' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.is_service_context() from public, anon, authenticated;
revoke all on function public.assert_service_role() from public, anon, authenticated;
grant execute on function public.is_service_context() to service_role;
grant execute on function public.assert_service_role() to service_role;

-- Correction ciblée : on remplace uniquement la condition défaillante, le reste de la
-- fonction est inchangé (définition relue en production avant modification).
do $$
declare
  v_oid oid := 'public.transfer_between_users_safe(uuid,uuid,text,numeric,text)'::regprocedure;
  v_old text;
  v_new text;
begin
  v_old := pg_get_functiondef(v_oid);
  v_new := regexp_replace(
    v_old,
    'current_role\s+not\s+in\s*\(\s*''service_role''\s*,\s*''postgres''\s*,\s*''supabase_admin''\s*\)',
    'NOT public.is_service_context()',
    'gi'
  );
  if v_new = v_old then
    raise exception 'garde current_role introuvable dans transfer_between_users_safe : migration annulée';
  end if;
  execute v_new;
end;
$$;
