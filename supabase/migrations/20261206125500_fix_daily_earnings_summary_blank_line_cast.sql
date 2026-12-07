-- Résumé quotidien des gains : « v_lines || '' || v_tip » lisait '' comme un tableau vide (malformed array literal).
-- Correctif : '' est typé en texte. Idempotent : sans effet si déjà corrigé.
-- Déjà appliquée en base le 6 décembre 2026 ; ce fichier garde la trace dans le dépôt.
do $$
declare d text;
begin
  d := pg_get_functiondef('public.fn_daily_earnings_summary(boolean)'::regprocedure);
  if position('v_lines || '''' || v_tip' in d) = 0 then
    raise notice 'fn_daily_earnings_summary : déjà corrigée, rien à faire';
  else
    execute replace(d, 'v_lines || '''' || v_tip', 'v_lines || ''''::text || v_tip');
  end if;
end $$;
