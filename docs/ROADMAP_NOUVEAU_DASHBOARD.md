# Roadmap : nouveau dashboard Wakati (partir de zéro, façon Rushpay / Binance)

Principe : **une brique à la fois**, dans cet ordre. Chaque phase se termine quand `npm run check` + `npm run build` passent et que les chiffres affichés sont vérifiés contre la base. **La base passe avant l'interface** : un écran propre sur des données ambiguës reste faux.

Modèle de référence (captures Rushpay) : un menu à rubriques, des pages courtes à une seule tâche, un tableau de bord de 9 cartes + « derniers inscrits / derniers trades », une fiche utilisateur qui regroupe profil, soldes, actions (gel, ajustement, crédit manuel), un journal de portefeuille et un journal d'audit.

## Phase 0 : le menu ✅ (livré le 2026-12-03)

8 rubriques (Aperçu, Clients, Trésorerie, Mouvements, Produits, Token WAKATI, Finance, Système), 25 entrées, groupes dépliables, pastilles (alertes actives, dépôts bloqués), menu réduit en icônes (choix mémorisé), tiroir sur mobile, filtrage par rôle conservé. Les onglets du haut de page disparaissent (tout est dans le menu). Les URLs ne changent pas.

## Phase 1 : fondations base de données (PRIORITÉ, avant tout nouvel écran)

Constats faits aujourd'hui sur le projet `wakatiapp` :

| # | Constat | Pourquoi c'est bloquant | Action |
|---|---|---|---|
| 1 | **69 fonctions `SECURITY DEFINER` appelables par tout utilisateur connecté** via `/rest/v1/rpc/...` (ex. `execute_swap_realtime`, `buy_wakati_with_asset`, `fn_add_collateral` prennent un `p_user_id`) | Si une fonction ne vérifie pas `auth.uid()`, un utilisateur peut agir sur le compte d'un autre | Auditer les 69 une par une (`auth.uid() = p_user_id`), révoquer `EXECUTE` pour `authenticated` sur tout ce qui est réservé au serveur, noter le résultat dans `docs/SECURITE_FONCTIONS.md` |
| 2 | **Fonctions en double (surcharges)** : `fn_admin_set_spread` (2), `fn_fut_open` (2), `fn_fut_last_price` (2), `rollback_airtime_purchase` (2) | Même cause que ton erreur PGRST203 sur `fn_stake` : appel ambigu | Garder une seule signature par fonction, supprimer l'autre après vérification des appelants |
| 3 | **Types de transaction redondants** : `stake` / `staking` / `staking_lock`, `unstake` / `unstake_completed` / `unstake_request`, `deposit` ... | Chaque page doit connaître tous les synonymes, source d'erreurs de calcul | Créer un catalogue `transaction_types` (code, catégorie, sens, affecte le solde) et s'en servir partout ; migrer ou mapper l'historique |
| 4 | **Dépôts : 122 « failed » pour 115 « completed »**, sans marque « déjà traité » | La page « Dépôts à vérifier » ne peut pas savoir lesquels ont déjà été crédités à la main | Table `deposit_reviews` (transaction, décision, crédité par, motif, date) ; la pastille du menu et la page s'appuient dessus |
| 5 | **Aucun statut « en attente » sur les retraits** (seulement completed / failed) | Impossible de construire une file de validation des retraits | Définir le cycle de vie : `requested → approved → sent → completed / rejected`, avec remboursement automatique au rejet |
| 6 | **KYC : `user_kyc` est vide**, seul `users.is_verified` existe | Pas de file KYC possible | Modèle de données KYC (pièces, niveau, statut, motif de rejet, plafonds) avant tout écran |
| 7 | **Performance** : 7 politiques RLS recalculées par ligne, 180 cas de politiques multiples, 5 fonctions sans `search_path` fixé | Lenteur quand la base grossit, risque de détournement | Corriger via migration (`(select auth.uid())`, fusion des politiques, `SET search_path`) |
| 8 | **Réglages Supabase Auth** : protection contre les mots de passe compromis désactivée, expiration OTP trop longue ; **mise à jour Postgres** disponible | Sécurité | À régler dans le tableau de bord Supabase (pas de SQL) |
| 9 | **Agrégations lourdes encore en mémoire** (~28 lectures `fetchAll`) | Pages lentes et plafonnées à 200 000 lignes | Vues / fonctions `admin_*` pour : tableau de bord, utilisateurs, cohortes |
| 10 | **Schéma non versionné** (≈10 migrations dans le dépôt sur ~300+) | Impossible de recréer ou tester la base | `supabase db pull` |
| 11 | Beaucoup de tables de configuration à 0 ligne (`staking_config`, `prediction_config`, `payment_providers`, `campay_config`, `wheel_segments`…) | Peut-être du code mort, peut-être des réglages non initialisés | **À confirmer avec toi** avant de toucher à quoi que ce soit |

**Terminé quand** : plus aucune fonction en double, audit des 69 fonctions rédigé et appliqué, catalogue de types en place, `deposit_reviews` et cycle de vie des retraits créés, avertissements de performance à zéro.

## Phase 2 : Tableau de bord (accueil)

Une page de 9 cartes (comme « Operations Dashboard ») : utilisateurs (+ aujourd'hui), dépôts à vérifier, retraits en file, solde total dû aux clients, trésorerie réelle, écart, revenus 30 j, alertes actives, trades/paris 30 j ; puis « derniers inscrits » et « dernières opérations ». Chaque carte mène à sa page. Données via **une** fonction SQL `admin_home_summary()`.

## Phase 3 : Clients et fiche utilisateur

Liste avec recherche e-mail / nom / téléphone (`fn_admin_search_users`), fiche 360 (`fn_admin_user_360`) : profil, soldes par portefeuille, derniers mouvements, **gel de compte**, **ajustement de solde avec motif obligatoire** (`fn_admin_adjust_balance`), **crédit manuel de dépôt** (lié à `deposit_reviews`), notifications envoyées, notes internes.

## Phase 4 : Mouvements

Dépôts (à vérifier, historique), **Retraits** (file de validation, double approbation au-dessus d'un seuil), journal de portefeuille (`balance_ledger`), transactions filtrables et exportables.

## Phase 5 : Trésorerie

Revoir Actifs, À approvisionner, Réserves, Liquidité, Plan staking sur les nouvelles fondations (catalogue de types, écart par actif).

## Phase 6 : Produits

Futures, Staking, Prêts, Jeux & roue, P2P, Marchés : une page par produit avec les mêmes 4 blocs (volume, résultat, risque, utilisateurs actifs).

## Phase 7 : Finance · Phase 8 : Token WAKATI

Résultat, frais, revenus des dépôts ; tokenomics, prix et réserve, offre, ventes, burns, détenteurs.

## Phase 9 : Système

Contrôles, journal d'audit, administrateurs et rôles, validations, notifications, bot Telegram (jamais d'alertes internes dessus), app mobile, paramètres.

## Phase 10 : KYC / conformité

Seulement quand le modèle de données KYC (phase 1, point 6) existe.
