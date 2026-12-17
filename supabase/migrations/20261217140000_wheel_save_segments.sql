-- Roue de la fortune : enregistrement atomique des cases depuis le dashboard.
--
-- Une seule fonction, une seule transaction : si une case est invalide, RIEN n'est écrit. Les règles vivent en base
-- (et pas seulement dans le dashboard) : un autre outil ne peut pas laisser une roue incohérente.
--
-- Règles :
--   - types de case acceptés : fixed_amount (un gain, ou 0 = case vide) et free_spins (tours offerts).
--     Les types multiplier / bet_multiplier et is_jackpot ne sont pas créables ici : execute_wheel_spin enregistre alors un
--     gain faux dans wheel_spins, et le jackpot est désactivé par la contrainte wheel_config_no_jackpot (une case jackpot ne paierait rien).
--   - les probabilités des cases ACTIVES font 100 % au total (tolérance 0,01 %), au moins une case active ;
--   - une case existante est modifiée sur place (son id ne change pas : l'ordre de la roue dans l'app suit l'id) ;
--   - une nouvelle case reçoit un nouvel id (la séquence ne réutilise jamais un ancien id) ;
--   - aucune suppression ici : on désactive (voir trigger wheel_segments_protect_history).
-- Appelable par service_role uniquement, comme les autres fn_admin_*.

create or replace function public.fn_admin_save_wheel_segments(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  r            jsonb;
  v_id         int;
  v_label      text;
  v_type       text;
  v_asset      text;
  v_amount     numeric;
  v_spins      int;
  v_prob       numeric;
  v_color      text;
  v_icon       text;
  v_active     boolean;
  v_found      boolean;
  v_count      int;
  v_inserted   int := 0;
  v_updated    int := 0;
  v_order      int;
  v_sum        numeric;
  v_active_n   int;
begin
  begin
    if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) = 0 then
      raise exception 'Aucune case reçue.';
    end if;

    -- Verrou : deux enregistrements simultanés ne se mélangent pas.
    perform 1 from public.wheel_segments for update;
    select coalesce(max(display_order), 0) into v_order from public.wheel_segments;

    for r in select value from jsonb_array_elements(p_rows) loop
      v_id     := nullif(r->>'id', '')::int;
      v_label  := btrim(coalesce(r->>'label', ''));
      v_type   := coalesce(r->>'reward_type', '');
      v_asset  := nullif(btrim(coalesce(r->>'asset_symbol', '')), '');
      v_amount := coalesce(nullif(r->>'reward_amount', '')::numeric, 0);
      v_spins  := coalesce(nullif(r->>'free_spins_reward', '')::int, 0);
      v_prob   := nullif(r->>'probability', '')::numeric;
      v_color  := coalesce(nullif(btrim(coalesce(r->>'color', '')), ''), '#3B82F6');
      v_icon   := nullif(btrim(coalesce(r->>'icon', '')), '');
      v_active := coalesce((r->>'is_active')::boolean, true);

      if char_length(v_label) < 1 or char_length(v_label) > 20 then
        raise exception 'Case « % » : le libellé doit faire entre 1 et 20 caractères.', v_label;
      end if;
      if v_type not in ('fixed_amount', 'free_spins') then
        raise exception 'Case « % » : type de gain non pris en charge (%).', v_label, v_type;
      end if;
      if v_prob is null or v_prob <= 0 or v_prob > 1 then
        raise exception 'Case « % » : la probabilité doit être supérieure à 0 %% et au plus 100 %%.', v_label;
      end if;
      if v_color !~ '^#[0-9A-Fa-f]{6}$' then
        raise exception 'Case « % » : couleur invalide (attendu : #RRGGBB).', v_label;
      end if;
      if v_icon is not null and char_length(v_icon) > 8 then
        raise exception 'Case « % » : l''icône doit faire 8 caractères au plus.', v_label;
      end if;

      if v_type = 'fixed_amount' then
        if v_amount < 0 or v_amount > 1000000 then
          raise exception 'Case « % » : le gain doit être compris entre 0 et 1 000 000.', v_label;
        end if;
        if v_amount > 0 and v_asset is null then
          raise exception 'Case « % » : choisis la devise du gain.', v_label;
        end if;
        if v_amount > 0 and not exists (select 1 from public.supported_assets where symbol = v_asset) then
          raise exception 'Case « % » : devise inconnue (%).', v_label, v_asset;
        end if;
        if v_amount = 0 then v_asset := null; end if;
        v_spins := 0;
      else
        if v_spins < 1 or v_spins > 100 then
          raise exception 'Case « % » : le nombre de tours offerts doit être compris entre 1 et 100.', v_label;
        end if;
        v_amount := 0;
        v_asset  := null;
      end if;

      if v_id is not null then
        select true into v_found from public.wheel_segments where id = v_id;
        if not coalesce(v_found, false) then
          raise exception 'Case « % » : introuvable (id %). Rafraîchis la page.', v_label, v_id;
        end if;
        update public.wheel_segments
           set label = v_label, reward_type = v_type, asset_symbol = v_asset, reward_amount = v_amount,
               free_spins_reward = v_spins, probability = v_prob, color = v_color, icon = v_icon, is_active = v_active
         where id = v_id
           and (label, reward_type, asset_symbol, reward_amount, free_spins_reward, probability, color, icon, is_active)
               is distinct from (v_label, v_type, v_asset, v_amount, v_spins, v_prob, v_color, v_icon, v_active);
        get diagnostics v_count = row_count;
        v_updated := v_updated + v_count;
      else
        v_order := v_order + 1;
        insert into public.wheel_segments
          (label, reward_type, asset_symbol, reward_amount, free_spins_reward, probability, color, icon, is_active, display_order)
        values (v_label, v_type, v_asset, v_amount, v_spins, v_prob, v_color, v_icon, v_active, v_order);
        v_inserted := v_inserted + 1;
      end if;
    end loop;

    select coalesce(sum(probability), 0), count(*) into v_sum, v_active_n from public.wheel_segments where is_active;
    if v_active_n = 0 then
      raise exception 'Au moins une case doit rester active.';
    end if;
    if abs(v_sum - 1) > 0.0001 then
      raise exception 'Les probabilités des cases actives doivent faire 100 %% au total (actuellement % %%).', round(v_sum * 100, 2);
    end if;

    return jsonb_build_object('success', true, 'inserted', v_inserted, 'updated', v_updated,
                              'active_count', v_active_n, 'probability_sum', v_sum);
  exception when others then
    -- Le bloc est annulé en entier : aucune écriture partielle.
    return jsonb_build_object('success', false, 'error', sqlerrm);
  end;
end;
$fn$;

revoke all on function public.fn_admin_save_wheel_segments(jsonb) from public, anon, authenticated;
grant execute on function public.fn_admin_save_wheel_segments(jsonb) to service_role;

comment on function public.fn_admin_save_wheel_segments(jsonb) is 'Dashboard : enregistre les cases de la roue en une transaction (validation en base). service_role uniquement.';
