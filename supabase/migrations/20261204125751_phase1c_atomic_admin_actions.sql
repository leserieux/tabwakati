-- Phase 1.C (partie A) : actions admin atomiques. Appliquée en production le 2026-12-04.
-- Patron commun : garde service + acteur vérifié dans admin_users + motif obligatoire
-- + effet + écriture dans admin_audit_log (avec actor_id et rôle), dans la même transaction.
-- Reporté : approbation exigée par la base (seuil décidé : 100 USD).
-- Définitions relues en production le 2026-12-04 avant réécriture.

-- ---------------------------------------------------------------------------
-- Helpers (internes, service uniquement)
-- ---------------------------------------------------------------------------
create or replace function public.fn_admin_resolve_actor(p_actor text)
returns table (actor_id uuid, actor text, actor_role text)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.username, u.role
    from public.admin_users u
   where u.username = lower(btrim(coalesce(p_actor, ''))) and u.is_active
$$;

create or replace function public.fn_admin_audit_write(
  p_actor text, p_actor_id uuid, p_actor_role text,
  p_action text, p_summary text, p_target text, p_changes jsonb
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.assert_service_role();
  insert into public.admin_audit_log (actor, actor_id, actor_role, action, summary, target, changes, status)
  values (p_actor, p_actor_id, p_actor_role, p_action, p_summary, p_target, p_changes, 'success');
end;
$$;

revoke all on function public.fn_admin_resolve_actor(text) from public, anon, authenticated;
revoke all on function public.fn_admin_audit_write(text, uuid, text, text, text, text, jsonb) from public, anon, authenticated;
grant execute on function public.fn_admin_resolve_actor(text) to service_role;
grant execute on function public.fn_admin_audit_write(text, uuid, text, text, text, text, jsonb) to service_role;

-- ---------------------------------------------------------------------------
-- 1. fn_admin_adjust_balance : même signature, même logique ;
--    + garde service correcte, + acteur vérifié, + audit dans la transaction
-- ---------------------------------------------------------------------------
create or replace function public.fn_admin_adjust_balance(
  p_user_id uuid, p_asset_symbol text, p_direction text, p_amount numeric,
  p_reason text, p_actor text, p_deposit_tx_id uuid default null, p_notify boolean default true
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_before numeric;
  v_after numeric;
  v_tx public.transactions%rowtype;
  v_tx_id uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_actor_id uuid;
  v_actor text;
  v_role text;
  v_verb text;
begin
  if not public.is_service_context() then
    return jsonb_build_object('success', false, 'error', 'Accès non autorisé');
  end if;
  select r.actor_id, r.actor, r.actor_role into v_actor_id, v_actor, v_role from public.fn_admin_resolve_actor(p_actor) r;
  if v_actor_id is null then
    return jsonb_build_object('success', false, 'error', 'Acteur inconnu ou inactif');
  end if;
  if p_direction not in ('credit', 'debit') then
    return jsonb_build_object('success', false, 'error', 'Sens invalide');
  end if;
  if p_amount is null or p_amount <= 0 then
    return jsonb_build_object('success', false, 'error', 'Le montant doit être supérieur à 0');
  end if;
  if char_length(v_reason) < 5 then
    return jsonb_build_object('success', false, 'error', 'Motif obligatoire (5 caractères minimum)');
  end if;
  if not exists (select 1 from public.users where id = p_user_id) then
    return jsonb_build_object('success', false, 'error', 'Utilisateur introuvable');
  end if;
  if not exists (select 1 from public.supported_assets where symbol = p_asset_symbol) then
    return jsonb_build_object('success', false, 'error', 'Actif inconnu');
  end if;
  if p_deposit_tx_id is not null and p_direction <> 'credit' then
    return jsonb_build_object('success', false, 'error', 'Un dépôt à régulariser ne peut être que crédité');
  end if;

  -- Dépôt à régulariser : verrou + contrôles anti double crédit
  if p_deposit_tx_id is not null then
    select * into v_tx from public.transactions where id = p_deposit_tx_id for update;
    if not found then
      return jsonb_build_object('success', false, 'error', 'Dépôt introuvable');
    end if;
    if v_tx.type <> 'deposit' or v_tx.user_id <> p_user_id or v_tx.asset_symbol <> p_asset_symbol then
      return jsonb_build_object('success', false, 'error', 'Ce dépôt ne correspond pas à cet utilisateur / actif');
    end if;
    if v_tx.status = 'completed' then
      return jsonb_build_object('success', false, 'error', 'Ce dépôt est déjà crédité');
    end if;
  end if;

  -- Solde : verrou de ligne
  select available_balance into v_before from public.user_balances
   where user_id = p_user_id and asset_symbol = p_asset_symbol for update;
  if not found then
    if p_direction = 'debit' then
      return jsonb_build_object('success', false, 'error', 'Aucun solde pour cet actif');
    end if;
    insert into public.user_balances (user_id, asset_symbol, available_balance, staking_balance, updated_at)
    values (p_user_id, p_asset_symbol, 0, 0, now());
    v_before := 0;
  end if;
  v_before := coalesce(v_before, 0);

  if p_direction = 'debit' and v_before < p_amount then
    return jsonb_build_object('success', false, 'error',
      format('Solde disponible insuffisant (%s %s)', v_before, p_asset_symbol));
  end if;

  update public.user_balances
     set available_balance = case when p_direction = 'credit' then coalesce(available_balance,0) + p_amount
                                  else coalesce(available_balance,0) - p_amount end,
         total_deposited = case when p_deposit_tx_id is not null then coalesce(total_deposited,0) + p_amount else total_deposited end,
         updated_at = now()
   where user_id = p_user_id and asset_symbol = p_asset_symbol
   returning available_balance into v_after;

  if p_deposit_tx_id is not null then
    update public.transactions
       set status = 'completed', completed_at = now(),
           metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
             'manual_credit', true, 'manual_credit_by', v_actor, 'manual_credit_reason', v_reason,
             'manual_credit_amount', p_amount, 'manual_credit_previous_status', v_tx.status, 'manual_credit_at', now())
     where id = p_deposit_tx_id;
    v_tx_id := p_deposit_tx_id;
  else
    insert into public.transactions (user_id, type, asset_symbol, amount, net_amount, status, completed_at, metadata)
    values (p_user_id, 'balance_adjustment', p_asset_symbol, p_amount, p_amount, 'completed', now(),
            jsonb_build_object('direction', p_direction, 'reason', v_reason, 'actor', v_actor,
                               'balance_before', v_before, 'balance_after', v_after, 'manual', true))
    returning id into v_tx_id;
  end if;

  if p_notify and p_direction = 'credit' then
    insert into public.notifications (user_id, type, title, message, data)
    values (p_user_id, case when p_deposit_tx_id is not null then 'deposit_confirmed' else 'balance_adjustment' end,
            case when p_deposit_tx_id is not null then 'Dépôt confirmé ✅' else 'Solde crédité' end,
            format('%s %s ont été crédités sur votre compte.', p_amount, p_asset_symbol),
            jsonb_build_object('transaction_id', v_tx_id, 'amount', p_amount, 'asset', p_asset_symbol));
  end if;

  v_verb := case when p_direction = 'credit' then 'Crédit' else 'Débit' end;
  perform public.fn_admin_audit_write(
    v_actor, v_actor_id, v_role,
    case when p_deposit_tx_id is not null then 'balance.credit_deposit'
         when p_direction = 'credit' then 'balance.credit' else 'balance.debit' end,
    format('%s manuel %s %s (motif : %s)', v_verb, p_amount, p_asset_symbol, v_reason),
    p_user_id::text,
    jsonb_build_array(jsonb_build_object('field', 'available_balance ' || p_asset_symbol, 'before', v_before, 'after', v_after))
  );

  return jsonb_build_object('success', true, 'transaction_id', v_tx_id, 'balance_before', v_before,
                            'balance_after', v_after, 'direction', p_direction, 'amount', p_amount);
end;
$function$;

-- ---------------------------------------------------------------------------
-- 2. fn_burn_tokens : montant NULL refusé, motif obligatoire, acteur vérifié, audit.
--    p_admin_id est désormais un admin_users.id. treasury_ledger.performed_by et token_burns.burned_by
--    référencent users(id) : on y écrit NULL, l'acteur est dans le motif et dans admin_audit_log.actor_id.
--    (aucun appelant dans la console ni dans d'autres fonctions SQL, vérifié)
-- ---------------------------------------------------------------------------
create or replace function public.fn_burn_tokens(
  p_asset_symbol text, p_amount numeric, p_reason text default null, p_admin_id uuid default null, p_tx_hash text default null
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_balance_before numeric;
  v_balance_after  numeric;
  v_burn_id        uuid;
  v_actor_id       uuid;
  v_actor          text;
  v_role           text;
  v_reason         text := btrim(coalesce(p_reason, ''));
begin
  if not public.is_service_context() then
    return jsonb_build_object('success', false, 'error', 'Accès non autorisé');
  end if;
  if p_amount is null or p_amount <= 0 then
    return jsonb_build_object('success', false, 'error', 'Montant invalide');
  end if;
  if char_length(v_reason) < 5 then
    return jsonb_build_object('success', false, 'error', 'Motif obligatoire (5 caractères minimum)');
  end if;
  select u.id, u.username, u.role into v_actor_id, v_actor, v_role
    from public.admin_users u where u.id = p_admin_id and u.is_active;
  if v_actor_id is null then
    return jsonb_build_object('success', false, 'error', 'Acteur inconnu ou inactif');
  end if;

  select balance into v_balance_before
    from public.treasury_wallets where asset_symbol = p_asset_symbol for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Aucune tresorerie pour cet asset');
  end if;
  if v_balance_before < p_amount then
    return jsonb_build_object('success', false, 'error', 'Solde tresorerie insuffisant pour ce burn',
                              'balance_disponible', v_balance_before);
  end if;

  update public.treasury_wallets
     set balance = balance - p_amount, total_burned = total_burned + p_amount, updated_at = now()
   where asset_symbol = p_asset_symbol
   returning balance into v_balance_after;

  insert into public.treasury_ledger (asset_symbol, entry_type, amount, balance_before, balance_after, performed_by, reason)
  values (p_asset_symbol, 'burn', p_amount, v_balance_before, v_balance_after, null,
          format('[Console admin — %s] %s', v_actor, v_reason));

  insert into public.token_burns (asset_symbol, amount, reason, burned_by, tx_hash, status, source)
  values (p_asset_symbol, p_amount, format('[Console admin — %s] %s', v_actor, v_reason), null, p_tx_hash, 'completed', 'treasury')
  returning id into v_burn_id;

  update public.supported_assets_metrics
     set total_burned = total_burned + p_amount, last_updated = now()
   where asset_symbol = p_asset_symbol;

  perform public.fn_admin_audit_write(
    v_actor, v_actor_id, v_role, 'treasury.burn',
    format('Burn de %s %s (motif : %s)', p_amount, p_asset_symbol, v_reason),
    'treasury_wallets#' || p_asset_symbol,
    jsonb_build_array(jsonb_build_object('field', 'balance', 'before', v_balance_before, 'after', v_balance_after))
  );

  return jsonb_build_object('success', true, 'burn_id', v_burn_id, 'asset_symbol', p_asset_symbol,
                            'amount_burned', p_amount, 'treasury_balance_after', v_balance_after);
exception when others then
  return jsonb_build_object('success', false, 'error', sqlerrm);
end;
$function$;

-- ---------------------------------------------------------------------------
-- 3. fn_admin_reclaim_user_balance : garde service, motif, acteur, audit ;
--    refus tant que l'utilisateur a un prêt actif ou une position futures ouverte
--    (la fonction passait en « unstaked » les mises servant de garantie et vidait le portefeuille
--    sans toucher à ces positions). Aucun appelant dans la console.
-- ---------------------------------------------------------------------------
create or replace function public.fn_admin_reclaim_user_balance(
  p_user_id uuid, p_asset_symbol text, p_reason text, p_admin_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_available      numeric;
  v_staking        numeric;
  v_total          numeric;
  v_balance_before numeric;
  v_balance_after  numeric;
  v_stake          record;
  v_actor_id       uuid;
  v_actor          text;
  v_role           text;
  v_reason         text := btrim(coalesce(p_reason, ''));
begin
  if not public.is_service_context() then
    return jsonb_build_object('success', false, 'error', 'Accès non autorisé');
  end if;
  if char_length(v_reason) < 5 then
    return jsonb_build_object('success', false, 'error', 'Motif obligatoire (5 caractères minimum)');
  end if;
  select u.id, u.username, u.role into v_actor_id, v_actor, v_role
    from public.admin_users u where u.id = p_admin_id and u.is_active;
  if v_actor_id is null then
    return jsonb_build_object('success', false, 'error', 'Acteur inconnu ou inactif');
  end if;
  if exists (select 1 from public.loans where user_id = p_user_id and status = 'active') then
    return jsonb_build_object('success', false, 'error', 'Prêt actif : le rembourser ou le liquider avant de récupérer le solde');
  end if;
  if exists (select 1 from public.futures_positions where user_id = p_user_id and status = 'open') then
    return jsonb_build_object('success', false, 'error', 'Position futures ouverte : la fermer avant de récupérer le solde');
  end if;

  select available_balance, staking_balance into v_available, v_staking
    from public.user_balances
   where user_id = p_user_id and asset_symbol = p_asset_symbol
   for update;
  if not found then
    return jsonb_build_object('success', false, 'error', 'Aucun solde pour cet utilisateur/asset');
  end if;

  v_total := coalesce(v_available, 0) + coalesce(v_staking, 0);
  if v_total <= 0 then
    return jsonb_build_object('success', false, 'error', 'Solde deja nul');
  end if;

  for v_stake in
    select id, pool_id, amount from public.user_stakes
     where user_id = p_user_id and status = 'active'
       and pool_id in (select id from public.staking_pools where asset_symbol = p_asset_symbol)
     for update
  loop
    update public.user_stakes
       set amount = 0, status = 'unstaked', pending_rewards = 0, updated_at = now()
     where id = v_stake.id;
    update public.staking_pools
       set total_staked = greatest(0, total_staked - v_stake.amount), updated_at = now()
     where id = v_stake.pool_id;
  end loop;

  update public.user_balances
     set available_balance = 0, staking_balance = 0, updated_at = now()
   where user_id = p_user_id and asset_symbol = p_asset_symbol;

  insert into public.treasury_wallets (asset_symbol, balance, total_collected)
  values (p_asset_symbol, v_total, v_total)
  on conflict (asset_symbol) do update set
    balance = treasury_wallets.balance + v_total,
    total_collected = treasury_wallets.total_collected + v_total,
    updated_at = now()
  returning balance, balance - v_total into v_balance_after, v_balance_before;

  insert into public.treasury_ledger (asset_symbol, entry_type, amount, balance_before, balance_after, performed_by, reason)
  values (p_asset_symbol, 'admin_reclaim', v_total, v_balance_before, v_balance_after, null,
          format('[Console admin — %s] %s', v_actor, v_reason));

  insert into public.transactions (user_id, type, asset_symbol, amount, net_amount, status, completed_at, metadata)
  values (p_user_id, 'admin_reclaim', p_asset_symbol, v_total, v_total, 'completed', now(),
          jsonb_build_object('reason', v_reason, 'available_reclaimed', v_available, 'staking_reclaimed', v_staking));

  perform public.fn_admin_audit_write(
    v_actor, v_actor_id, v_role, 'balance.reclaim',
    format('Récupération du solde %s de %s vers la trésorerie (motif : %s)', p_asset_symbol, v_total, v_reason),
    p_user_id::text,
    jsonb_build_array(jsonb_build_object('field', 'solde ' || p_asset_symbol, 'before', v_total, 'after', 0))
  );

  return jsonb_build_object('success', true, 'user_id', p_user_id, 'asset_symbol', p_asset_symbol,
                            'available_reclaimed', v_available, 'staking_reclaimed', v_staking,
                            'total_reclaimed', v_total, 'treasury_balance_after', v_balance_after);
end;
$function$;

-- ---------------------------------------------------------------------------
-- 4. Nouvelle fonction : liquidité de la trésorerie (remplace l'écriture directe de
--    src/app/dashboard/liquidity/actions.ts, qui n'était pas atomique)
-- ---------------------------------------------------------------------------
create or replace function public.fn_admin_adjust_liquidity(
  p_asset_symbol text, p_direction text, p_amount numeric, p_reason text, p_actor text
) returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_actor_id uuid;
  v_actor    text;
  v_role     text;
  v_reason   text := btrim(coalesce(p_reason, ''));
  v_before   numeric;
  v_after    numeric;
begin
  if not public.is_service_context() then
    return jsonb_build_object('success', false, 'error', 'Accès non autorisé');
  end if;
  select r.actor_id, r.actor, r.actor_role into v_actor_id, v_actor, v_role from public.fn_admin_resolve_actor(p_actor) r;
  if v_actor_id is null then
    return jsonb_build_object('success', false, 'error', 'Acteur inconnu ou inactif');
  end if;
  if p_direction not in ('add', 'remove') then
    return jsonb_build_object('success', false, 'error', 'Sens invalide');
  end if;
  if p_amount is null or p_amount <= 0 then
    return jsonb_build_object('success', false, 'error', 'Le montant doit être supérieur à 0');
  end if;
  if char_length(v_reason) < 5 then
    return jsonb_build_object('success', false, 'error', 'Motif obligatoire (5 caractères minimum)');
  end if;
  if not exists (select 1 from public.supported_assets where symbol = p_asset_symbol) then
    return jsonb_build_object('success', false, 'error', 'Actif inconnu');
  end if;

  insert into public.treasury_wallets (asset_symbol, balance, total_collected, total_withdrawn, total_burned)
  values (p_asset_symbol, 0, 0, 0, 0)
  on conflict (asset_symbol) do nothing;

  select balance into v_before from public.treasury_wallets where asset_symbol = p_asset_symbol for update;
  v_before := coalesce(v_before, 0);

  if p_direction = 'remove' and p_amount > v_before then
    return jsonb_build_object('success', false, 'error',
      format('Retrait refusé : la réserve ne contient que %s %s.', v_before, p_asset_symbol));
  end if;

  update public.treasury_wallets
     set balance = case when p_direction = 'add' then balance + p_amount else balance - p_amount end,
         total_collected = case when p_direction = 'add' then total_collected + p_amount else total_collected end,
         total_withdrawn = case when p_direction = 'remove' then total_withdrawn + p_amount else total_withdrawn end,
         updated_at = now()
   where asset_symbol = p_asset_symbol
   returning balance into v_after;

  insert into public.treasury_ledger (asset_symbol, entry_type, amount, balance_before, balance_after, performed_by, reason)
  values (p_asset_symbol,
          case when p_direction = 'add' then 'adjustment' else 'admin_withdrawal' end,
          p_amount, v_before, v_after, null,
          format('[Console admin — %s] %s', v_actor, v_reason));

  perform public.fn_admin_audit_write(
    v_actor, v_actor_id, v_role,
    case when p_direction = 'add' then 'liquidity.topup' else 'liquidity.withdraw' end,
    format('Réserve %s : %s %s (motif : %s)', p_asset_symbol, case when p_direction = 'add' then '+' else '-' end || p_amount, p_asset_symbol, v_reason),
    'treasury_wallets#' || p_asset_symbol,
    jsonb_build_array(jsonb_build_object('field', 'balance', 'before', v_before, 'after', v_after))
  );

  return jsonb_build_object('success', true, 'balance_before', v_before, 'balance_after', v_after);
end;
$function$;

revoke all on function public.fn_admin_adjust_liquidity(text, text, numeric, text, text) from public, anon, authenticated;
grant execute on function public.fn_admin_adjust_liquidity(text, text, numeric, text, text) to service_role;
