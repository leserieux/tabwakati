import type { ComponentProps } from "react";
import type { Icon } from "@/components/ui";
import { canAccess } from "@/core/auth/page-access";

type IconName = ComponentProps<typeof Icon>["name"];

/** Compteur affiché à côté d'un onglet (calculé côté serveur : core/nav-badges.ts). */
export type BadgeKey = "alerts" | "deposits";
export type SectionKey = "home" | "clients" | "movements" | "treasury" | "products" | "finance" | "system";

/**
 * Un onglet = une page. `keywords` ne s'affiche pas : il sert à la recherche de page (Ctrl+K), pour retrouver
 * une page avec un ancien mot (« sweep », « balayage ») ou un synonyme. `exact` : l'onglet n'est actif que sur cette URL.
 */
export interface SubPage { href: string; label: string; keywords?: string; exact?: boolean }
/**
 * `subpages` : pages filles d'un onglet. Elles n'ont pas d'onglet propre dans la rubrique (la page affiche ses propres
 * sous-onglets) mais restent trouvables par la recherche de page (Ctrl+K).
 */
export interface Tab { href: string; label: string; badge?: BadgeKey; keywords?: string; exact?: boolean; subpages?: readonly SubPage[] }
export interface Section { key: SectionKey; label: string; icon: IconName; tabs: readonly Tab[] }

/**
 * Pages du jeton interne WAKATI. Le WAKATI est un actif comme les autres : il n'a plus de rubrique à lui dans la barre
 * latérale, mais un seul onglet dans Trésorerie (« WAKATI »). Ses pages propres (prix interne, burns, détenteurs…)
 * s'affichent dans des sous-onglets (voir app/dashboard/wakati/layout.tsx).
 */
export const WAKATI_PAGES: readonly SubPage[] = [
  { href: "/dashboard/wakati", label: "Vue d'ensemble", exact: true, keywords: "token wakati tokenomics repartition" },
  { href: "/dashboard/wakati/prix", label: "Prix & réserve", keywords: "cours reserve wakati valorisation" },
  { href: "/dashboard/wakati/offre", label: "Offre", keywords: "supply emission circulation total wakati" },
  { href: "/dashboard/wakati/ventes", label: "Ventes & caisse", keywords: "achats ventes wakati caisse" },
  { href: "/dashboard/wakati/burns", label: "Burns", keywords: "bruler destruction burn wakati" },
  { href: "/dashboard/wakati/detenteurs", label: "Détenteurs", keywords: "holders baleines concentration wakati" }
];

/**
 * Menu (refonte du 4 décembre 2026). Deux niveaux seulement, jamais plus :
 *   1. la barre latérale : une ligne par RUBRIQUE (8 au maximum) ;
 *   2. les onglets en haut de la page : les pages de la rubrique (7 au maximum).
 * Les URLs n'ont pas changé. Règle : une page = une seule place. Le test `tests/nav-config.test.ts` vérifie que
 * chaque page du dashboard est atteignable par le menu et que ces limites sont respectées.
 */
export const SECTIONS: readonly Section[] = [
  { key: "home", label: "Accueil", icon: "grid", tabs: [
    { href: "/dashboard", label: "État du jour", exact: true, keywords: "accueil tableau de bord resume aujourd'hui chiffres cles kpi" },
    { href: "/dashboard/operations", label: "À traiter", keywords: "file d'attente operations retraits bloques en attente" },
    { href: "/dashboard/approvals", label: "Validations", keywords: "approbations double validation demandes seconde personne" },
    { href: "/dashboard/alerts", label: "Alertes", badge: "alerts", keywords: "anomalies incidents ecarts surveillance" },
    { href: "/dashboard/tasks", label: "Tâches", keywords: "todo suivi support a faire" },
    { href: "/dashboard/controls", label: "Contrôles", keywords: "sante coherence reconciliation verification integrite" }
  ] },
  { key: "clients", label: "Clients", icon: "users", tabs: [
    { href: "/dashboard/users", label: "Utilisateurs", keywords: "clients comptes fiche recherche utilisateur" },
    { href: "/dashboard/analytics", label: "Croissance", keywords: "inscriptions nouveaux utilisateurs actifs evolution" },
    { href: "/dashboard/analytics/cohortes", label: "Rétention & valeur", keywords: "cohortes retention ltv valeur client fidelite" },
    { href: "/dashboard/pnl/acquisition", label: "Acquisition", keywords: "parrainage cout d'acquisition cac origine" },
    { href: "/dashboard/pnl/utilisateurs", label: "Rentabilité", keywords: "rentabilite par client marge gain par utilisateur" }
  ] },
  { key: "movements", label: "Mouvements", icon: "activity", tabs: [
    { href: "/dashboard/deposits", label: "Dépôts", badge: "deposits", keywords: "depots a verifier bloques en attente credit" },
    { href: "/dashboard/sweep", label: "Collecte des dépôts", keywords: "sweep balayage collecte gas adresses de depot regrouper" },
    { href: "/dashboard/transactions", label: "Transactions", keywords: "historique mouvements retraits export operations" }
  ] },
  { key: "treasury", label: "Trésorerie", icon: "coin", tabs: [
    { href: "/dashboard/treasury", label: "Couverture", keywords: "reserves solvabilite tresorerie couvert passif" },
    { href: "/dashboard/assets", label: "Actifs", keywords: "btc eth usdt usdc bnb matic prix solde par actif" },
    { href: "/dashboard/custody", label: "Réserve de retrait", keywords: "custody coffre froid hot wallet portefeuille retraits" },
    { href: "/dashboard/funding", label: "À approvisionner", keywords: "financer manque recharger alimenter" },
    { href: "/dashboard/liquidity", label: "Liquidité des échanges", keywords: "swap echanges convertir liquidite" },
    { href: "/dashboard/staking-plan", label: "Plan staking", keywords: "recompenses staking reserve plan paiements" },
    { href: "/dashboard/wakati", label: "WAKATI", keywords: "token wakati jeton interne tokenomics prix reserve burns detenteurs", subpages: WAKATI_PAGES.slice(1) }
  ] },
  { key: "products", label: "Produits", icon: "layers", tabs: [
    { href: "/dashboard/staking", label: "Staking", keywords: "pools stakes rendement blocage" },
    { href: "/dashboard/credit", label: "Prêts", keywords: "credit loans liquidation collateral garantie score" },
    { href: "/dashboard/futures", label: "Futures", keywords: "positions levier marge liquidation derives" },
    { href: "/dashboard/games", label: "Jeux", keywords: "paris predictions casino mises" },
    { href: "/dashboard/pnl/roue", label: "Roue", keywords: "spin loterie tours gratuits free spins" },
    { href: "/dashboard/p2p", label: "P2P", keywords: "transferts entre utilisateurs envoi" },
    { href: "/dashboard/markets", label: "Marchés", keywords: "cours prix marches paires" }
  ] },
  { key: "finance", label: "Finance", icon: "percent", tabs: [
    { href: "/dashboard/pnl", label: "Résultat (P&L)", exact: true, keywords: "p&l pnl profit benefice revenus compte de resultat marge" },
    { href: "/dashboard/fees", label: "Frais", keywords: "commissions frais prelevements" },
    { href: "/dashboard/pnl/depots", label: "Revenus des dépôts", keywords: "marge depots revenus conversion" }
  ] },
  { key: "system", label: "Système", icon: "gear", tabs: [
    { href: "/dashboard/audit", label: "Journal d'audit", keywords: "audit historique actions admin qui a fait" },
    { href: "/dashboard/admins", label: "Administrateurs", keywords: "equipe comptes admin roles acces sessions" },
    { href: "/dashboard/notifications", label: "Notifications", keywords: "push messages envoyer annonce" },
    { href: "/dashboard/telegram", label: "Bot Telegram", keywords: "telegram bot liaison" },
    { href: "/dashboard/app", label: "App mobile", keywords: "application version maintenance" },
    { href: "/dashboard/settings", label: "Paramètres", keywords: "reglages configuration actifs pays frais limites" }
  ] }
];

export function matches(pathname: string, href: string, exact = false): boolean {
  return pathname === href || (!exact && pathname.startsWith(`${href}/`));
}

/**
 * Rubrique et onglet actifs pour une URL : le href le plus long qui correspond gagne, toutes rubriques confondues
 * (ex. /dashboard/wakati/burns appartient à « Trésorerie › WAKATI », /dashboard/staking à « Produits › Staking »).
 * Une page absente du menu (forbidden…) n'a ni rubrique ni onglet.
 */
export function resolveNav(pathname: string): { section: Section | null; tab: Tab | null } {
  if (pathname === "/dashboard/activity") pathname = "/dashboard"; // ancienne page, redirigée vers l'accueil
  let best: { section: Section; tab: Tab } | null = null;
  for (const section of SECTIONS) {
    for (const tab of section.tabs) {
      if (matches(pathname, tab.href, tab.exact) && (!best || tab.href.length > best.tab.href.length)) best = { section, tab };
    }
  }
  return best ?? { section: null, tab: null };
}

/**
 * Menu visible pour un rôle : les onglets non permis disparaissent, une rubrique sans aucun onglet permis disparaît.
 * (L'accès réel est refusé par le middleware ; ceci n'est que l'affichage.)
 */
export function filterNav(role: string | null | undefined): Section[] {
  return SECTIONS.flatMap((section) => {
    const tabs = section.tabs.filter((t) => canAccess(role, t.href));
    return tabs.length > 0 ? [{ ...section, tabs }] : [];
  });
}

/** Toutes les pages visibles pour un rôle, à plat : alimente la recherche de page (Ctrl+K). */
export interface PageEntry { href: string; label: string; section: string; keywords: string }
export function pageIndex(role: string | null | undefined): PageEntry[] {
  return filterNav(role).flatMap((s) => s.tabs.flatMap((t) => [
    { href: t.href, label: t.label, section: s.label, keywords: t.keywords ?? "" },
    ...(t.subpages ?? []).filter((p) => canAccess(role, p.href)).map((p) => ({ href: p.href, label: `${t.label} › ${p.label}`, section: s.label, keywords: p.keywords ?? "" }))
  ]));
}
