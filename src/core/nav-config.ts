import type { ComponentProps } from "react";
import type { Icon } from "@/components/ui";
import { canAccess } from "@/core/auth/page-access";

type IconName = ComponentProps<typeof Icon>["name"];

/** Compteur affiché à droite d'une entrée (calculé côté serveur : core/nav-badges.ts). */
export type BadgeKey = "alerts" | "deposits";
export type SectionKey = "overview" | "clients" | "treasury" | "movements" | "products" | "wakati" | "finance" | "system";

export interface Tab { href: string; label: string; badge?: BadgeKey }
export interface NavEntry { key: string; label: string; icon: IconName; href: string; section: SectionKey; badge?: BadgeKey; tabs?: Tab[] }

/**
 * Nouveau menu (2026-12-03). Principe : un menu = des RUBRIQUES (titres de groupe) qui suivent le métier de l'admin,
 * des ENTRÉES (une page ou un groupe dépliable) et des sous-pages. Plus d'onglets en haut de page : tout est dans le menu.
 * Les URLs n'ont pas changé : seul leur rangement change. Règle : une page = une seule place dans le menu.
 */
export const SECTIONS: ReadonlyArray<{ key: SectionKey; label: string }> = [
  { key: "overview", label: "Aperçu" },
  { key: "clients", label: "Clients" },
  { key: "treasury", label: "Trésorerie" },
  { key: "movements", label: "Mouvements" },
  { key: "products", label: "Produits" },
  { key: "wakati", label: "Token WAKATI" },
  { key: "finance", label: "Finance" },
  { key: "system", label: "Système" }
];

export const NAV: NavEntry[] = [
  // Aperçu : ce qui demande une action maintenant
  { key: "today", label: "Tableau de bord", icon: "grid", href: "/dashboard", section: "overview" },
  { key: "queue", label: "À traiter", icon: "clock", href: "/dashboard/operations", section: "overview" },
  { key: "alerts", label: "Alertes", icon: "alert", href: "/dashboard/alerts", section: "overview", badge: "alerts" },

  // Clients
  { key: "users", label: "Utilisateurs", icon: "users", href: "/dashboard/users", section: "clients" },
  { key: "insights", label: "Analyses clients", icon: "activity", href: "/dashboard/analytics", section: "clients", tabs: [
    { href: "/dashboard/analytics", label: "Croissance" },
    { href: "/dashboard/analytics/cohortes", label: "Rétention & valeur" },
    { href: "/dashboard/pnl/acquisition", label: "Acquisition" },
    { href: "/dashboard/pnl/utilisateurs", label: "Rentabilité" }
  ] },

  // Trésorerie : l'argent détenu, actif par actif
  { key: "assets", label: "Actifs", icon: "coin", href: "/dashboard/assets", section: "treasury" },
  { key: "funding", label: "À approvisionner", icon: "droplet", href: "/dashboard/funding", section: "treasury" },
  { key: "reserves", label: "Réserves", icon: "shield", href: "/dashboard/treasury", section: "treasury", tabs: [
    { href: "/dashboard/treasury", label: "Couverture" },
    { href: "/dashboard/custody", label: "Réserve de retrait" }
  ] },
  { key: "liquidity", label: "Liquidité des échanges", icon: "refresh", href: "/dashboard/liquidity", section: "treasury" },
  { key: "staking-plan", label: "Plan staking", icon: "layers", href: "/dashboard/staking-plan", section: "treasury" },

  // Mouvements : ce qui entre, ce qui sort, ce qui est bloqué
  { key: "deposits", label: "Dépôts", icon: "check", href: "/dashboard/deposits", section: "movements", tabs: [
    { href: "/dashboard/deposits", label: "À vérifier", badge: "deposits" },
    { href: "/dashboard/sweep", label: "Collecte des dépôts" }
  ] },
  { key: "transactions", label: "Transactions", icon: "log", href: "/dashboard/transactions", section: "movements" },
  { key: "tasks", label: "Tâches", icon: "check", href: "/dashboard/tasks", section: "movements" },

  // Produits
  { key: "futures", label: "Futures", icon: "price", href: "/dashboard/futures", section: "products" },
  { key: "staking", label: "Staking", icon: "layers", href: "/dashboard/wakati/staking", section: "products" },
  { key: "credit", label: "Prêts", icon: "percent", href: "/dashboard/credit", section: "products" },
  { key: "games", label: "Jeux & roue", icon: "activity", href: "/dashboard/games", section: "products", tabs: [
    { href: "/dashboard/games", label: "Jeux" },
    { href: "/dashboard/pnl/roue", label: "Roue" }
  ] },
  { key: "p2p", label: "P2P", icon: "users", href: "/dashboard/p2p", section: "products" },
  { key: "markets", label: "Marchés", icon: "price", href: "/dashboard/markets", section: "products" },

  // Token WAKATI
  { key: "wakati", label: "WAKATI", icon: "coin", href: "/dashboard/wakati", section: "wakati", tabs: [
    { href: "/dashboard/wakati", label: "Tokenomics" },
    { href: "/dashboard/wakati/prix", label: "Prix & réserve" },
    { href: "/dashboard/wakati/offre", label: "Offre" },
    { href: "/dashboard/wakati/ventes", label: "Ventes & caisse" },
    { href: "/dashboard/wakati/burns", label: "Burns" },
    { href: "/dashboard/wakati/detenteurs", label: "Détenteurs" }
  ] },

  // Finance
  { key: "results", label: "Résultats", icon: "price", href: "/dashboard/pnl", section: "finance", tabs: [
    { href: "/dashboard/pnl", label: "Résultat (P&L)" },
    { href: "/dashboard/fees", label: "Frais" },
    { href: "/dashboard/pnl/depots", label: "Revenus des dépôts" }
  ] },

  // Système
  { key: "controls", label: "Contrôles", icon: "check", href: "/dashboard/controls", section: "system" },
  { key: "security", label: "Sécurité", icon: "shield", href: "/dashboard/audit", section: "system", tabs: [
    { href: "/dashboard/audit", label: "Journal d'audit" },
    { href: "/dashboard/admins", label: "Administrateurs" },
    { href: "/dashboard/approvals", label: "Validations" }
  ] },
  { key: "comms", label: "Communication", icon: "log", href: "/dashboard/notifications", section: "system", tabs: [
    { href: "/dashboard/notifications", label: "Notifications" },
    { href: "/dashboard/telegram", label: "Bot Telegram" },
    { href: "/dashboard/app", label: "App mobile" }
  ] },
  { key: "settings", label: "Paramètres", icon: "gear", href: "/dashboard/settings", section: "system" }
];

/**
 * Menu visible pour un rôle : les sous-pages non permises disparaissent ; une entrée sans aucune page permise disparaît ;
 * l'entrée pointe vers sa première page permise. (L'accès réel est refusé par le middleware, ceci n'est que l'affichage.)
 */
export function filterNav(role: string | null | undefined): NavEntry[] {
  return NAV.flatMap((entry) => {
    if (!entry.tabs) return canAccess(role, entry.href) ? [entry] : [];
    const tabs = entry.tabs.filter((t) => canAccess(role, t.href));
    return tabs.length > 0 ? [{ ...entry, href: tabs[0].href, tabs }] : [];
  });
}

/** Menu filtré puis rangé par rubrique (une rubrique vide disparaît). */
export function navSections(role: string | null | undefined): Array<{ key: SectionKey; label: string; entries: NavEntry[] }> {
  const visible = filterNav(role);
  return SECTIONS.map((s) => ({ ...s, entries: visible.filter((e) => e.section === s.key) })).filter((s) => s.entries.length > 0);
}

export function matches(pathname: string, href: string, exact = false): boolean {
  return pathname === href || (!exact && pathname.startsWith(`${href}/`));
}

/**
 * Entrée et sous-page actives pour une URL : le href le plus long qui correspond gagne, toutes entrées confondues
 * (ex. /dashboard/wakati/staking appartient à « Staking », pas à « WAKATI » ; /dashboard/pnl/acquisition à « Analyses clients »).
 */
export function resolveNav(pathname: string): { entry: NavEntry | null; tab: string | null } {
  if (pathname === "/dashboard" || pathname === "/dashboard/activity") return { entry: NAV[0], tab: null };
  let best: { entry: NavEntry; href: string } | null = null;
  for (const entry of NAV) {
    if (entry.key === "today") continue;
    for (const t of entry.tabs ?? [{ href: entry.href, label: entry.label }]) {
      if (matches(pathname, t.href) && (!best || t.href.length > best.href.length)) best = { entry, href: t.href };
    }
  }
  return best ? { entry: best.entry, tab: best.href } : { entry: null, tab: null };
}

export function isEntryActive(pathname: string, entry: NavEntry): boolean {
  return resolveNav(pathname).entry?.key === entry.key;
}

/** Pour les sous-pages d'une entrée, le plus long href correspondant gagne. */
export function activeTab(pathname: string, tabs: Tab[]): string | null {
  const hit = tabs.filter((t) => matches(pathname, t.href)).sort((a, b) => b.href.length - a.href.length)[0];
  return hit ? hit.href : null;
}
