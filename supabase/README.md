# Supabase : schéma et migrations

Règle du projet : **le schéma versionné ici est la source de vérité**. Le dashboard en dépend.

> ⚠️ **Ce dossier est incomplet.** Il ne contient que 10 migrations (23 au 27 novembre 2026). Les migrations plus anciennes, dont les 5 du 22 novembre (comptes admin et rôles, gel de compte, idempotence, grand livre des soldes, fonctions du dashboard), sont appliquées en base mais **absentes du dépôt**. Les rapatrier est la première tâche de la [phase 1](../README.md#phase-1--contrat-base-de-données).

## Migrations présentes

| Migration | Rôle |
|---|---|
| `20261123095557_phase2_sessions_audit_chain_permissions` | Sessions admin révocables, chaînage SHA-256 du journal d'audit, limitation de connexion par IP, permission `exports.run` |
| `20261123212649_phase2_dual_control_approvals` | Table `admin_approvals` et fonctions de la double validation (demande, validation, prise en charge, annulation, expiration) |
| `20261124094001_phase3_asset_gap_alerts` | Table `admin_alert_settings` (seuils) et première version du capteur d'écart par actif |
| `20261124094126_phase3_asset_gap_alerts_unexplained_movements` | Capteur remplacé : ajoute « solde modifié sans transaction » |
| `20261124094221_phase3_alerts_permissions` | Permissions `alerts.read` / `alerts.handle` |
| `20261124094410_phase3_admin_fees_aggregate` | `admin_fees_aggregate` : frais regroupés en base |
| `20261125025415_phase3_admin_pnl_aggregate` | `admin_pnl_aggregate` : flux du compte de résultat par catégorie, actif, jour et segment |
| `20261125025450_phase3_admin_pnl_aggregate_futures_asset_default` | La monnaie des futures est lue dans `futures_config` |
| `20261125232453_phase3_data_read_alerts` | Alertes « lecture de données » (`fn_admin_note_data_alert`) et fermeture automatique |
| `20261127232456_admin_adjust_balance` | `fn_admin_adjust_balance` : ajustement manuel d'un solde, motif obligatoire, anti double crédit d'un dépôt |
| `20261206120000_admin_pnl_extras` | `admin_pnl_extras` : flux du résultat absents de `admin_pnl_aggregate` (bonus du canal Telegram, dettes de prêts récupérées). **Appliquée** |
| `20261206125500_fix_daily_earnings_summary_blank_line_cast` | Correctif de `fn_daily_earnings_summary` (le cron `daily-earnings-summary` échouait : `malformed array literal`). **Appliquée** |
| `20261206130000_admin_pnl_by_product` | `admin_pnl_by_product` : mêmes flux que le P&L, avec le sous-type en plus (type de frais, jeu…) pour le « Résultat par produit » de l'accueil. **Appliquée** |

## Rapatrier le schéma réel

```bash
npm i -D supabase                       # ou installer la CLI Supabase
npx supabase login
npx supabase link --project-ref <ton-projet>
npx supabase db pull                    # écrit supabase/migrations/<horodatage>_remote_schema.sql
```

Les edge functions (`sweep-deposits`, `treasury-status`, `withdraw_funds`, `send-push`…) sont déployées séparément : les versionner dans `supabase/functions/`.

Règles d'écriture SQL : voir [../docs/CONVENTIONS.md](../docs/CONVENTIONS.md#5-sql-supabase).

## Roue de la fortune (décembre 2026)

- `20261217130000_wheel_protect_spin_history.sql` : l'historique des tours est protégé. Une case déjà tirée ne peut pas être supprimée (on la désactive, `is_active = false`), le lien d'un tour avec sa case ne se réécrit pas, et les ids de cases ne sont jamais réutilisés.
- `20261217140000_wheel_save_segments.sql` : `fn_admin_save_wheel_segments`, enregistrement atomique et validé des cases (100 % de probabilité, types `fixed_amount` et `free_spins` seulement). Appelée uniquement par le dashboard (service_role).
- `20261217150000_wheel_stats_since_change.sql` : `wheel_config.segments_changed_at` (mis à jour par trigger) et statistiques « depuis la dernière modification » dans `admin_wheel_segment_stats`, pour ne pas comparer des tours d'une ancienne roue à la configuration actuelle.

Le tirage lui-même est dans l'Edge Function `spin-wheel` (cases actives triées par id, probabilités normalisées) ; le niveau minimum d'une case et `display_order` ne sont pas lus par le tirage.

## Futures : suivi des frais (décembre 2026)

- `20261217160000_futures_fees_tracking.sql` : lecture seule, aucun mouvement d'argent modifié. Les frais futures sont calculés et encaissés correctement (ils coïncident au centime avec `platform_fees`) ; les frais périodiques s'accumulent à chaque intervalle dans `futures_positions.fees_funding` et ne sont versés à la plateforme qu'à la fermeture de la position (`fn_fut_book_settlement`).
  - `admin_futures_accrued_funding` / `admin_futures_accrued_daily` : frais périodiques **courus** sur les positions ouvertes, par période et par jour.
  - `admin_futures_money_period` / `admin_futures_money_daily` : frais lus dans `platform_fees` à la date d'**encaissement** (comme le P&L global) ; clés existantes conservées, ajout de `fees_funding_accrued` et `net_with_accrued`.
  - `admin_futures_money` : `pending.unrealized_net_of_funding` (PNL latent de la plateforme après frais courus).
  - `admin_futures_health` : `fees_expected` / `fees_booked` / `fees_diff` ; la page Futures alerte si un frais n'a pas été encaissé (`collect_fee_to_platform` renvoie NULL avec un simple WARNING en cas d'échec).

