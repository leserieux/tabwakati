import type { ComponentProps } from "react";
import type { Icon } from "@/components/ui";
import { canAccess } from "@/core/auth/page-access";

type IconName = ComponentProps<typeof Icon>["name"];

/** Compteur affiché à côté d'un onglet (calculé côté serveur : core/nav-badges.ts). */
export type BadgeKey = "alerts" | "deposits";
export type SectionKey = "home" | "clients" | "movements" | "treasury" | "products" | "wakati" | "finance" | "system";

/**
 * Un onglet = une page. `keywords` ne s'affiche pas : il sert à la recherche de page (Ctrl+K), pour retrouver
 * une page avec un ancien mot (« sweep », « balayage ») ou un synonyme. `exact` : l'onglet n'est actif que sur cette URL.
 */
export interface Tab { href: string; label: string; badge?: BadgeKey; keywords?: string; exact?: boolean }
export interface Section { key: SectionKey; label: string; icon: IconName; tabs: readonly Tab[] }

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
    { href: "/dashboard/pnl/utilisateurs", label: "Rentabilité", keywords: "rentabilite par client marge gain par utilisateur" },
    { href: "/dashboard/deletions", label: "Suppressions de compte", keywords: "suppression compte supprimer rgpd donnees personnelles demande effacement" }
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
    { href: "/dashboard/staking-plan", label: "Plan staking", keywords: "recompenses staking reserve plan paiements" }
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
  { key: "wakati", label: "Token WAKATI", icon: "price", tabs: [
    { href: "/dashboard/wakati", label: "Tokenomics", exact: true, keywords: "token wakati repartition vue d'ensemble" },
    { href: "/dashboard/wakati/prix", label: "Prix & réserve", keywords: "cours reserve wakati valorisation" },
    { href: "/dashboard/wakati/offre", label: "Offre", keywords: "supply emission circulation total" },
    { href: "/dashboard/wakati/ventes", label: "Ventes & caisse", keywords: "achats ventes wakati caisse" },
    { href: "/dashboard/wakati/burns", label: "Burns", keywords: "bruler destruction burn" },
    { href: "/dashboard/wakati/detenteurs", label: "Détenteurs", keywords: "holders baleines concentration" }
  ] },
  { key: "finance", label: "Finance", icon: "percent", tabs: [
    { href: "/dashboard/pnl", label: "Résultat (P&L)", exact: true, keywords: "p&l pnl profit benefice revenus compte de resultat marge" },
    { href: "/dashboard/fees", label: "Frais", keywords: "commissions frais prelevements" },
    { href: "/dashboard/advanced", label: "Réglages avancés", keywords: "niveaux xp recompenses score points alertes seuils burn regles messages erreurs paiement" },
    { href: "/dashboard/fee-settings", label: "Réglage des frais", keywords: "frais reglages commissions retrait swap p2p marge spread penalite interets taux modifier tarifs" },
    { href: "/dashboard/pnl/depots", label: "Revenus des dépôts", keywords: "marge depots revenus conversion" }
  ] },
  { key: "system", label: "Système", icon: "gear", tabs: [
    { href: "/dashboard/audit", label: "Journal d'audit", keywords: "audit historique actions admin qui a fait" },
    { href: "/dashboard/admins", label: "Administrateurs", keywords: "equipe comptes admin roles acces sessions" },
    { href: "/dashboard/notifications", label: "Notifications", keywords: "push messages envoyer annonce" },
    { href: "/dashboard/telegram", label: "Bot Telegram", keywords: "telegram bot liaison" },
    { href: "/dashboard/growth", label: "Distribution & croissance", keywords: "telegram drops canal distribution airdrop wakati budget promos preuves sociales relances croissance tours gratuits" },
    { href: "/dashboard/app", label: "App mobile", keywords: "application version maintenance" },
    { href: "/dashboard/settings", label: "Paramètres", keywords: "reglages configuration actifs pays frais limites" }
  ] }
];

export function matches(pathname: string, href: string, exact = false): boolean {
  return pathname === href || (!exact && pathname.startsWith(`${href}/`));
}

/**
 * Rubrique et onglet actifs pour une URL : le href le plus long qui correspond gagne, toutes rubriques confondues
 * (ex. /dashboard/staking appartient à « Produits › Staking », /dashboard/wakati/prix à « Token WAKATI »).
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
 * Réglages précis, trouvables par la recherche (Ctrl+K) même s'ils sont rangés dans une page de produit ou de réglages.
 * « Où change-t-on le prix du tour de roue ? » : on tape « prix tour » et on arrive à la carte, pas seulement à la page.
 */
export interface SettingLink { href: string; label: string; keywords: string }
export const SETTING_LINKS: readonly SettingLink[] = [
  { href: "/dashboard/games/roue#prix", label: "Prix du spin (tour de roue payant)", keywords: "spin cout tour payant prix roue fortune tours gratuits par jour streak serie bonus messages" },
  { href: "/dashboard/games/roue#cases", label: "Cases de la roue : gains et probabilités", keywords: "roue segments cases gain probabilite recompense ajouter case retirer couleur rtp retour joueur" },
  { href: "/dashboard/games#reglages-prediction", label: "Gain des paris de prédiction", keywords: "prediction multiplicateur mise paris gain duree" },
  { href: "/dashboard/advanced#niveaux", label: "Niveaux : XP, avantages et cadeaux", keywords: "niveaux xp recompenses cadeau passage de niveau remise bonus" },
  { href: "/dashboard/fee-settings#actifs", label: "Frais de retrait, P2P et swap par actif", keywords: "frais retrait transfert p2p swap commission pourcentage fixe" },
  { href: "/dashboard/fee-settings#marges", label: "Marges d'achat et de vente", keywords: "spread marge achat vente prix markup" },
  { href: "/dashboard/fee-settings#change", label: "Taux de change du FCFA", keywords: "fcfa dollar taux achat vente change fiat" },
  { href: "/dashboard/fee-settings#mobile-money", label: "Frais de retrait Mobile Money par pays", keywords: "mobile money pays retrait frais campay pawapay" },
  { href: "/dashboard/fee-settings#niveaux", label: "Remise sur les frais de retrait par niveau", keywords: "remise niveau retrait frais reduction" },
  { href: "/dashboard/fee-settings#staking", label: "Frais de retrait anticipé du staking", keywords: "staking deblocage anticipe instant unstake pool bloque penalite" },
  { href: "/dashboard/fee-settings#prets-staking", label: "Frais des prêts sur staking", keywords: "pret staking ouverture prolongation origination" },
  { href: "/dashboard/fee-settings#prets-garantis", label: "Prêts garantis : pénalité de liquidation et intérêt", keywords: "pret garanti collateral liquidation penalite interet apr" },
  { href: "/dashboard/fee-settings#prets-score", label: "Prêts sur score : frais et intérêt", keywords: "pret score credit prolongation interet" },
  { href: "/dashboard/fee-settings#futures", label: "Frais des futures", keywords: "futures ouverture fermeture periodique funding" },
  { href: "/dashboard/growth#drops", label: "Drops Telegram : budget et montants en WAKATI", keywords: "telegram canal drops budget quotidien wakati gagnants airdrop distribution couper" },
  { href: "/dashboard/growth#croissance", label: "Preuves sociales et relances", keywords: "croissance preuves recap relances nudges hebdomadaire" },
  { href: "/dashboard/growth#promos", label: "Messages promo du bot Telegram", keywords: "promos bot messages canal" },
  { href: "/dashboard/advanced#burn", label: "Règles de burn par source", keywords: "burn bruler pourcentage jeux frais ventes" },
  { href: "/dashboard/advanced#score", label: "Points de score par action", keywords: "score points credit swap depot" },
  { href: "/dashboard/advanced#alertes", label: "Seuils des alertes", keywords: "alertes seuil tolerance ecart fenetre" },
  { href: "/dashboard/advanced#messages", label: "Messages d'erreur de paiement", keywords: "erreur paiement message utilisateur echec texte" },
  { href: "/dashboard/app#informations-publiques", label: "Email du support et liens légaux", keywords: "support email conditions confidentialite politique cgu legal" },
  { href: "/dashboard/admins#droits", label: "Droits par rôle", keywords: "roles permissions droits acces admin" }
];

/**
 * Menu visible pour un rôle : les onglets non permis disparaissent, une rubrique sans aucun onglet permis disparaît.
 * (L'accès réel est refusé par le middleware ; ceci n'est que l'affichage.)
 */
export function filterNav(role: string | null | undefined, granted?: readonly string[]): Section[] {
  return SECTIONS.flatMap((section) => {
    const tabs = section.tabs.filter((t) => canAccess(role, t.href, granted));
    return tabs.length > 0 ? [{ ...section, tabs }] : [];
  });
}

/** Toutes les pages visibles pour un rôle, à plat : alimente la recherche de page (Ctrl+K). */
export interface PageEntry { href: string; label: string; section: string; keywords: string }
export function pageIndex(role: string | null | undefined, granted?: readonly string[]): PageEntry[] {
  const tabs = filterNav(role, granted).flatMap((s) => s.tabs.map((t) => ({ href: t.href, label: t.label, section: s.label, keywords: t.keywords ?? "" })));
  const settings = SETTING_LINKS.filter((l) => canAccess(role, l.href.split("#")[0], granted)).map((l) => ({ href: l.href, label: l.label, section: "Réglage", keywords: l.keywords }));
  return [...tabs, ...settings];
}
