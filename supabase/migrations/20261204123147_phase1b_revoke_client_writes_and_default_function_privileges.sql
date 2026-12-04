-- Phase 1.B : défense en profondeur. Ces tables ont déjà une RLS « service_role uniquement »
-- (aucun changement de comportement pour l'app) ; on retire en plus les droits SQL inutiles.
revoke all on public.treasury_ledger  from anon, authenticated;
revoke all on public.treasury_wallets from anon, authenticated;
revoke all on public.platform_fees    from anon, authenticated;
revoke all on public.user_risk_flags  from anon, authenticated;

-- user_kyc : l'utilisateur garde la lecture de sa propre ligne (politique kyc_select),
-- plus aucune écriture ni accès anonyme.
revoke all on public.user_kyc from anon;
revoke insert, update, delete, truncate, references, trigger on public.user_kyc from authenticated;

-- Les futures fonctions créées par le rôle postgres (SQL Editor, migrations) ne sont plus
-- exécutables par anon / authenticated / public par défaut : il faudra un GRANT explicite
-- pour toute fonction appelée par l'app.
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;
alter default privileges for role postgres revoke execute on functions from public;
