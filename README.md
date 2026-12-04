# Wakati Admin

Console d'administration de Wakati (Next.js + Supabase), réservée à l'équipe.
**Nouvelle base du 4 décembre 2026** : l'ancienne console est nettoyée et reste en service pendant que la nouvelle est construite rubrique par rubrique.

| État de la base de code | Valeur |
|---|---|
| Fichiers `src/` | 157, dont **0 fichier mort** (vérifié par analyse des imports) |
| Pages (ancienne console `/dashboard/*`) | 48, à remplacer par 7 rubriques |
| Typecheck · Tests · Build | 0 erreur · 17 fichiers / 179 tests · build de production OK |
| Dépendances | 4 en production, 5 de développement |

> **Règle d'or de la refonte : la base de données d'abord.** Aucun nouvel écran ne s'écrit tant que les fonctions SQL dont il dépend ne sont pas solides (voir la [roadmap](#7-roadmap)).

---

## 1. Principes

1. **La base de données est le contrat.** La nouvelle console n'appelle que des fonctions `admin_*` / `fn_admin_*`. Elle ne lit ni n'écrit aucune table directement. Une action = une fonction SQL qui fait la validation, l'effet **et** l'écriture dans le journal d'audit, dans la même transaction.
2. **Simple à parcourir.** 7 rubriques, tout à 2 clics, une page = une question ou une tâche.
3. **L'argent demande deux personnes.** Pour les opérations d'argent, la base elle-même refuse d'agir sans une approbation valide : ce n'est plus une option du code de l'app.
4. **Un chiffre, une source.** Un chiffre indisponible s'affiche « non disponible », jamais `0` (règles dans [docs/CONVENTIONS.md](docs/CONVENTIONS.md)).
5. **Rien n'est appliqué en production sans relecture.** Chaque migration est écrite dans un fichier, relue, puis appliquée avec accord explicite.

## 2. Navigation cible

Un menu latéral de **7 entrées, sans sous-menu**. Les sous-pages sont des onglets dans la page (5 au maximum). Une recherche globale (`Ctrl/Cmd + K`) trouve un client, une transaction ou une page.

| # | Rubrique | Question à laquelle elle répond | Onglets | Remplace (pages actuelles) |
|---|---|---|---|---|
| 1 | **Accueil** | Qu'est-ce qui demande mon attention maintenant ? | À traiter · Alertes · État du jour | `/dashboard`, `operations`, `alerts`, `tasks` |
| 2 | **Clients** | Qui sont mes clients, et comment va celui-ci ? | Liste et fiche 360° · Croissance · Rétention et valeur | `users`, `users/[id]`, `analytics`, `analytics/cohortes`, `pnl/acquisition`, `pnl/utilisateurs` |
| 3 | **Argent** | Qu'est-ce qui rentre, qu'est-ce qui sort, suis-je couvert ? | Dépôts · Retraits · Transactions · Trésorerie | `deposits`, `sweep`, `transactions`, `treasury`, `custody`, `funding`, `liquidity`, `assets`, `assets/[symbol]`, `staking-plan` |
| 4 | **Produits** | Comment se portent staking, prêts, futures, jeux ? | Staking · Prêts · Futures · Jeux et roue · P2P et marchés | `wakati/staking`, `credit`, `futures`, `games`, `pnl/roue`, `p2p`, `markets` |
| 5 | **WAKATI** | Où en est le token ? | Vue d'ensemble (prix, réserve, offre) · Ventes · Burns · Détenteurs | `wakati`, `wakati/prix`, `wakati/offre`, `wakati/ventes`, `wakati/burns`, `wakati/detenteurs` |
| 6 | **Finance** | Combien je gagne ? | Résultat · Frais · Revenus des dépôts | `pnl`, `fees`, `pnl/depots` |
| 7 | **Système** | Qui peut quoi, qui a fait quoi, tout va-t-il bien ? | Validations · Journal d'audit · Équipe · Contrôles · Communication · Paramètres | `approvals`, `audit`, `admins`, `controls`, `notifications`, `telegram`, `app`, `settings` |

Notes : la page **Retraits** n'existe pas aujourd'hui (nouvelle page). `activity` est déjà redirigée vers l'accueil et disparaît. `login` et `forbidden` restent des pages techniques.

**Règles de navigation**

- Une rubrique est masquée si le rôle n'a accès à aucune de ses pages.
- Toute valeur chiffrée est cliquable jusqu'à sa source (liste des lignes qui la composent).
- Une action dangereuse n'est jamais à un clic : un panneau latéral demande le **motif**, résume l'**effet**, et lance une demande de validation si de l'argent bouge.
- Une page = un résumé (3 à 4 chiffres) + un tableau principal + des détails repliés. Pas plus de 3 blocs visibles d'emblée.
- Sur mobile : consultation et alertes urgentes. Mode sombre dès le socle.
- Vocabulaire : un mot par concept, en français simple (table dans [docs/CONVENTIONS.md](docs/CONVENTIONS.md#6-interface)).

## 3. Démarrage rapide

Prérequis : Node.js ≥ 20.

```bash
npm install
cp .env.example .env.local     # puis renseigner les variables (section 4)
npm run dev                    # http://localhost:3000
```

| Commande | Rôle |
|---|---|
| `npm run check` | Typecheck + tests (à lancer avant tout commit) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Tests Vitest |
| `npm run build` | Build de production |

Comptes : les comptes nominatifs se gèrent dans la page **Administrateurs** (`/dashboard/admins`). Pour créer le tout premier compte, active temporairement `ADMIN_LEGACY_LOGIN=on` avec `ADMIN_PASSWORD`, crée les comptes nominatifs, puis remets `ADMIN_LEGACY_LOGIN=off`.

## 4. Variables d'environnement

Modèle complet : [`.env.example`](.env.example). Elles se renseignent dans `.env.local` (local) ou dans Vercel (Settings → Environment Variables).

| Variable | Obligatoire | Rôle |
|---|---|---|
| `SUPABASE_URL` | oui | URL du projet Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | oui | Clé serveur. Jamais exposée au navigateur, jamais importée dans un composant `"use client"` |
| `SESSION_SECRET` | oui | Secret de signature des sessions (`openssl rand -hex 32`) |
| `ADMIN_DUAL_CONTROL` | recommandé | `on` = double validation des opérations d'argent (nécessite 2 super-admins nominatifs) |
| `ADMIN_IP_ALLOWLIST` | non | IP autorisées, séparées par des virgules. Vide = pas de restriction |
| `ADMIN_LEGACY_LOGIN` | non | **Laisser `off`.** Avec `on`, l'ancien mot de passe partagé reste actif et n'importe quel nom saisi devient l'auteur du journal |
| `ADMIN_PASSWORD`, `ADMIN_VIEWER_PASSWORD` | non | Ancien accès partagé, **à supprimer** (phase 2) |
| `CRON_SECRET` | pour le cron | Protège `/api/cron/risk-and-performance` (voir `vercel.json`) |
| `DASHBOARD_API_SECRET` | pour PawaPay | Secret de l'edge function `dashboard-pawapay-balance` (en-tête `x-dashboard-secret`) |
| `TREASURY_EVM_ADDRESS`, `TREASURY_BTC_ADDRESS` | trésorerie | Adresses **publiques** de la trésorerie. Jamais de clé privée |
| `VAULT_EVM_ADDRESS`, `VAULT_BTC_ADDRESS` | non | Coffre / stockage à froid |
| `POLYGON_RPC_URL`, `BSC_RPC_URL`, `ETHEREUM_RPC_URL` | non | RPC blockchain (valeurs publiques par défaut) |

## 5. Structure du dépôt

```
src/
├── app/               Pages (dashboard/*), routes API (api/*), connexion (login)
├── components/        Briques d'interface partagées (ui.tsx, menu, formulaires)
├── core/              Socle transverse
│   ├── auth/          Jetons, sessions, permissions, comptes admin, accès par IP
│   ├── approvals/     Double validation (barrière, politique, exécuteur)
│   ├── db/            Clients Supabase (service_role, lecture paginée)
│   ├── audit.ts       Journal d'audit
│   └── nav-config.ts  Menu
└── modules/           Logique métier, un dossier par domaine
    metrics · operations · products · revenue · system · treasury · users · wakati
tests/                 17 fichiers, 179 tests (calculs, permissions, sessions, validation)
supabase/              Migrations SQL (incomplet, voir supabase/README.md)
docs/CONVENTIONS.md    Règles métier et conventions de code
vercel.json            Tâche planifiée quotidienne (risques et performance)
```

## 6. Sécurité : où on en est

**En place** : jeton de session signé (HMAC) vérifié dès le middleware, sessions révocables, mots de passe en scrypt, verrouillage de compte et limite par IP, permissions par rôle et par page, première ligne de chaque action serveur = contrôle d'autorisation (47 actions sur 48 ; la seule exception est un rafraîchissement de cache), journal d'audit chaîné par hash et vérifié toutes les heures, moteur d'alertes.

**Ce qui manque** (traité dans la roadmap) :

- Pas de **2FA** : les deux comptes super-admin n'en ont pas.
- La **double validation n'est pas imposée par la base** et n'a jamais été utilisée (0 demande).
- L'app lit et écrit les tables en direct avec la clé `service_role` (262 accès directs à des tables, dont 49 écritures, contre 49 appels de fonctions). Exemple : l'écriture de liquidité de trésorerie n'est pas atomique.
- L'audit est écrit à part de l'action et n'enregistre pas `actor_id` pour les actions courantes.
- Plusieurs fonctions SQL sensibles n'ont ni motif obligatoire, ni audit, ni approbation (`fn_admin_reclaim_user_balance`, `fn_burn_tokens`, `fn_admin_adjust_balance`).
- Les edge functions `sweep-deposits` et `treasury-status` acceptent n'importe quel JWT valide, y compris la clé `anon` publique.

## 7. Roadmap

Les phases se font **dans l'ordre**. Une phase est terminée quand son critère « Terminé quand » est rempli et que `npm run check` + `npm run build` passent.

### À faire tout de suite (hors phases)

- [ ] Mettre `ADMIN_LEGACY_LOGIN=off` dans Vercel (les 2 comptes nominatifs existent).
- [x] Crédit de **+973,245 WAKATI du 27/11/2026 à 11:39** (`balance_ledger.id = 277`) : expliqué, c'est un P2P légitime du wallet admin (voir 1.E, faux positif de l'alerte).

### Phase 0 — Nettoyage ✅

- [x] Suppression des doublons de l'ancienne structure (`lib/`, `components/`, `middleware.ts` à la racine).
- [x] Suppression de 13 fichiers de code mort (`metrics/` hors `rules` et `fee-aggregates`, `section-tabs`, `DeleteCountryButton`, `treasury/refusals`, `users/platform-analytics`).
- [x] Suppression des documents obsolètes (ancienne architecture, changelog, anciennes roadmaps).
- [x] Réparation de la chaîne d'outils : `package-lock.json` resynchronisé (`npm ci` échouait), scripts `lint` / `format` supprimés (aucune configuration ESLint ou Prettier n'existait, `npm run check` était cassé), 322 paquets inutiles retirés.
- [x] `.env.example` remis à zéro (il contenait l'URL du projet et les adresses réelles de la trésorerie).

### Phase 1 — Contrat base de données

> Rien d'appliqué à la base sans relecture et accord. Les migrations sont d'abord écrites dans `supabase/migrations/`.

**1.A Schéma versionné**
- [ ] `supabase db pull` : rapatrier le schéma réel (les migrations antérieures au 23/11 sont absentes du dépôt).
- [ ] Versionner les edge functions dans `supabase/functions/`.
- [ ] Générer les types TypeScript (`supabase gen types typescript`).

**1.B Sécurité des fonctions et des droits**
- [x] Helper `is_service_context()` / `assert_service_role()` (`auth.role()` + session postgres) ; appliqué à `transfer_between_users_safe` (4/12/2026, seule fonction exécutable par `authenticated` avec ce défaut ; elle ne fonctionne de toute façon pas : colonne `supported_assets.transfer_fee` absente, à supprimer ou réparer).
- [ ] Remplacer le test `current_role` dans les 9 autres fonctions (`fn_admin_adjust_balance`, `decrement_balance`, `increment_balance`, `execute_p2p_transfer`, `process_user_deposit*`, `admin_futures_*`). Elles ne sont pas exécutables par `anon` / `authenticated` : correctif groupé avec la 1.C. Attention : `initiate_airtime_purchase` (appelable par `authenticated`) appelle `decrement_balance`, donc ne pas durcir `decrement_balance` sans réécrire cet appelant.
- [x] Empêcher que de futures fonctions soient exécutables par `anon` / `authenticated` par défaut (4/12/2026). Toute nouvelle fonction appelée par l'app demande un `GRANT EXECUTE` explicite.
- [ ] `v_active_loans_health` : la vue filtre déjà `user_id = auth.uid()` (pas de fuite), mais reste signalée `SECURITY DEFINER` par le linter. Passer en `security_invoker` après vérification des politiques RLS de `loans` et `asset_prices`.
- [x] Retirer INSERT/UPDATE/DELETE à `authenticated` sur `treasury_ledger`, `treasury_wallets`, `platform_fees`, `user_kyc`, `user_risk_flags` (4/12/2026 ; `user_kyc` garde la lecture de sa propre ligne).
- [ ] Sortir les schémas `backups` et `ops_backup` de l'API, exporter puis supprimer.
- [ ] Protection contre les mots de passe compromis, expiration des OTP < 1 h, mise à jour Postgres.

**1.C Actions atomiques et double validation imposée**
- [x] Un patron unique : validation + effet + écriture dans `admin_audit_log` (avec `actor_id` et rôle) dans une seule transaction. Motif obligatoire, acteur vérifié dans `admin_users` (4/12/2026 : helpers `fn_admin_resolve_actor` et `fn_admin_audit_write`).
- [x] Appliquer ce patron à `fn_admin_adjust_balance`, `fn_admin_reclaim_user_balance` (refuse tant qu'un prêt est actif ou une position futures ouverte), `fn_burn_tokens` (montant NULL rejeté) (4/12/2026).
- [x] Nouvelle fonction de liquidité de trésorerie `fn_admin_adjust_liquidity`, qui remplace l'écriture directe de `liquidity/actions.ts` (4/12/2026).
- [ ] Approbation exigée par la base (`p_approval_id`) au-dessus d'un seuil, pour toute opération d'argent. **Seuil décidé : 100 USD. Reporté** (priorité du moment : une console claire et fiable ; la sécurité vient ensuite).
- [ ] Une approbation validée expire, une demande bloquée en `executing` est reprise.

**1.D Une lecture par écran**
- [ ] Une fonction `admin_*` par écran de la navigation cible (accueil, fiche client 360°, dépôts, retraits, trésorerie, produits, WAKATI, finance, système). La console n'a plus besoin de lire une table.

**1.E Corrections**
- [ ] `fn_daily_earnings_summary` : la ligne `v_lines := v_lines || '' || v_tip` échoue chaque jour (le cron `daily-earnings-summary` est en échec depuis au moins 4 jours).
- [ ] Gel de compte (`trg_enforce_account_controls`) : passer en **liste blanche** (aujourd'hui `staking` et `wakati_purchase` ne sont pas bloqués) et vérifier futures, roue, prédictions.
- [ ] `fn_admin_generate_alerts` : ne plus avaler les erreurs des contrôles risque et connexions ; seuil de connexions par nom et par IP ; l'alerte « solde modifié sans transaction » ne s'éteint plus seule.
- [ ] Alerte « solde modifié sans transaction » : compter aussi les P2P **reçus** (`transactions.counterparty_id`). Faux positif confirmé sur `balance_ledger.id = 277` : transfert P2P légitime du wallet admin, une seule ligne `transactions` au nom de l'émetteur.
- [ ] Appliquer les limites journalières et mensuelles aux retraits (aujourd'hui seuls l'airtime et le dépôt mobile money les consultent).

**1.F Edge functions**
- [ ] `sweep-deposits`, `treasury-status` : exiger le rôle service ou un secret (comme `dashboard-pawapay-balance`).
- [ ] `sweep-deposits` : journaliser chaque issue (aujourd'hui les `continue` sautent l'écriture dans `sweep_log`), verrou anti-concurrence, graine en cache (erreurs 546), montants en `BigInt`.
- [ ] Supprimer `get-treasury-addresses-temp` (déjà neutralisée, renvoie 410).
- [ ] Adresses de dépôt : l'index de dérivation ne dépend que des 4 premiers caractères de l'UUID (65 536 adresses possibles par réseau, risque de collision d'environ 50 % vers 300 utilisateurs). Contrôle d'unicité adresse → utilisateur + schéma v2 pour les nouveaux comptes.
- [ ] `withdraw_funds` : fusionner `metadata` (l'adresse de destination est effacée), ne plus rembourser automatiquement après un timeout ou une erreur de base une fois la transaction diffusée.

**Terminé quand** : toute action admin est une fonction SQL testée ; le schéma est entièrement versionné ; `get_advisors` ne signale aucune erreur de sécurité ; chaque écran de la navigation cible a sa fonction de lecture.

### Phase 2 — Socle de la nouvelle console

L'ancienne console `/dashboard/*` reste en service ; la nouvelle vit à côté et la remplace rubrique par rubrique.

- [ ] **Accès** : 2FA (TOTP) obligatoire, comptes nominatifs uniquement, suppression de `ADMIN_PASSWORD` / `ADMIN_VIEWER_PASSWORD` / `ADMIN_LEGACY_LOGIN`, rôle relu en base à chaque requête.
- [ ] **Outillage** : ESLint et Prettier réellement configurés, TypeScript strict avec les types générés, validation des entrées (zod), CI (typecheck, tests, build), tests de bout en bout (Playwright).
- [ ] **Accès aux données** : une seule fonction typée `adminRpc()`, appels directs `.from()` interdits par une règle de lint.
- [ ] **Interface** : système de design (jetons, mode sombre), menu latéral à 7 entrées, recherche globale, tableaux paginés côté serveur, graphiques, panneau d'action avec motif et validation, états vide / chargement / erreur uniformes.

**Terminé quand** : une page vide « Accueil » passe par le nouveau socle de bout en bout (connexion avec 2FA, menu, une fonction de lecture, un test).

### Phase 3 — Accueil et Clients
Accueil « À traiter » (alertes, dépôts à vérifier, retraits, validations en attente). Liste clients et fiche 360° (soldes, historique, risques, KYC, actions encadrées), puis croissance, rétention, rentabilité.

### Phase 4 — Argent
Dépôts (à vérifier, collecte), **Retraits** (nouvelle page de validation), Transactions avec export, Trésorerie (couverture actif par actif, réserve de retrait, à approvisionner, liquidité).

### Phase 5 — Produits
Staking, Prêts, Futures, Jeux et roue, P2P et marchés.

### Phase 6 — WAKATI et Finance
Prix et réserve, offre, ventes, burns, détenteurs ; résultat (P&L), frais, revenus des dépôts. Les règles de calcul testées de `modules/revenue` et `modules/metrics` sont reprises, pas réécrites.

### Phase 7 — Système
Validations, journal d'audit (avec vérification de la chaîne), équipe (comptes et sessions), contrôles, communication (notifications, Telegram, app), paramètres.

### Phase 8 — Bascule
- [ ] Les deux consoles tournent en parallèle une semaine : comparaison des chiffres clés.
- [ ] Suppression des anciennes pages `/dashboard/*`, de leurs modules devenus inutiles et de l'ancien accès partagé.
- [ ] Mise à jour de ce README.

### À décider
- Bibliothèque d'interface (proposition : Tailwind CSS + shadcn/ui, TanStack Table, Recharts).
- Version de Next.js : rester en 14.2 pendant la refonte, migrer ensuite.
- Qui est la seconde personne de la double validation ? Si les deux comptes super-admin actuels sont tenus par la même personne, la double validation n'apporte aucune séparation des rôles : un compte `finance` ou `risk` tenu par quelqu'un d'autre serait plus utile.

## 8. Règles de travail

- Une phase à la fois ; on ne commence pas la suivante tant que le « Terminé quand » n'est pas rempli.
- Avant tout commit : `npm run check`. Avant toute livraison : `npm run build`.
- Toute action serveur qui écrit commence par `assertCan(...)` ; toute route `/api/*` commence par `getRequestSession()`.
- Aucune clé privée dans le dépôt ni dans les variables du dashboard.
- Toute migration SQL : lire la définition en production (`pg_get_functiondef`) avant de la redéfinir ; jamais de modification directe en production hors migration versionnée.

## 9. Documentation

- [docs/CONVENTIONS.md](docs/CONVENTIONS.md) : règles métier (actifs, comptabilité, fiabilité des chiffres, sécurité, SQL, vocabulaire).
- [supabase/README.md](supabase/README.md) : migrations présentes et procédure pour rapatrier le schéma réel.
