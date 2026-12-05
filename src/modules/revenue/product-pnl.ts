import { getSupabaseAdmin } from "@/core/db/data";
import { EXCLUDED_FEE_TYPES } from "@/modules/metrics/rules";
import { CATS, loadValuer, pnlCuts, type CatKey, type Valuer } from "@/modules/revenue/pnl";

/**
 * Résultat de la plateforme par produit (accueil). Point de vue de la PLATEFORME : + = elle gagne.
 * Mêmes flux, mêmes signes (CATS) et même valorisation que le compte de résultat (modules/revenue/pnl.ts) :
 * la somme des produits est donc égale au résultat net du P&L sur la même période.
 */

export type ProductKey = "futures" | "games" | "wheel" | "loans" | "swap" | "withdrawals" | "wakati_sales" | "p2p" | "staking" | "referral" | "other";

export const PRODUCTS: Record<ProductKey, { label: string; href: string }> = {
  futures: { label: "Futures", href: "/dashboard/futures" },
  games: { label: "Jeux", href: "/dashboard/games" },
  wheel: { label: "Roue", href: "/dashboard/pnl/roue" },
  loans: { label: "Prêts", href: "/dashboard/credit" },
  swap: { label: "Échanges (swap)", href: "/dashboard/liquidity" },
  withdrawals: { label: "Retraits (frais)", href: "/dashboard/fees" },
  wakati_sales: { label: "Achat WAKATI (frais)", href: "/dashboard/wakati/ventes" },
  p2p: { label: "P2P", href: "/dashboard/p2p" },
  staking: { label: "Staking", href: "/dashboard/wakati/staking" },
  referral: { label: "Parrainage et bonus", href: "/dashboard/pnl" },
  other: { label: "Autres frais", href: "/dashboard/fees" }
};

/** Rattache un flux (catégorie du P&L + sous-type renvoyé par la base) à un produit. */
export function productOf(cat: CatKey, sub: string): ProductKey {
  const s = String(sub || "").toLowerCase();
  switch (cat) {
    case "game_bets":
    case "game_wins":
      if (s === "futures") return "futures";
      if (/wheel|roue|spin/.test(s)) return "wheel";
      return "games";
    case "staking": return "staking";
    case "referral": return "referral";
    case "defaults":
    case "recovered": return "loans";
    case "fees":
      if (s.startsWith("futures_")) return "futures";
      if (s.includes("loan")) return "loans";
      if (s.includes("swap")) return "swap";
      if (s.includes("withdraw")) return "withdrawals";
      if (s.includes("wakati_purchase") || s.includes("buy_wakati")) return "wakati_sales";
      if (s.includes("p2p") || s.includes("transfer")) return "p2p";
      return "other";
  }
}

export interface ProductGroup { cat: CatKey; sub: string; asset_symbol: string; day: string; seg: number | string; cnt: number | string; amount_sum: number | string }

export interface ProductRow {
  key: ProductKey; label: string; href: string;
  /** Frais encaissés (USD). */
  fees: number;
  /** Mises − gains payés, ou PNL de trading réalisé (USD). */
  trading: number;
  /** Coûts versés aux utilisateurs et prêts en défaut nets des récupérations (USD, négatif = coût). */
  costs: number;
  net: number;
  count: number;
}

export interface ProductPnl {
  periodDays: number;
  rows: ProductRow[];
  net: number;
  unpriced: string[];
  error?: string;
}

const COST_CATS: CatKey[] = ["staking", "referral", "defaults", "recovered"];

/** Fonction pure (testable sans base) : valorise les groupes au prix du jour et les range par produit, sur la fenêtre [now - période, now]. */
export function computeProductPnl(groups: ProductGroup[], valuer: Pick<Valuer, "priceAtEx">, now: number, periodDays: number): Omit<ProductPnl, "error"> {
  const cuts = pnlCuts(now, periodDays);
  const segAfter = (t: number) => cuts.indexOf(t) + 1;
  const lo = segAfter(now - periodDays * 86_400_000);
  const hi = segAfter(now + 1) - 1;
  const rows = new Map<ProductKey, ProductRow>();
  const unpriced = new Set<string>();

  for (const g of groups) {
    const seg = Number(g.seg);
    if (seg < lo || seg > hi) continue;
    const amount = Number(g.amount_sum);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const { price } = valuer.priceAtEx(g.asset_symbol, Date.parse(`${g.day}T00:00:00.000Z`));
    if (price === null) { unpriced.add(g.asset_symbol); continue; }
    const signed = CATS[g.cat].sign * amount * price;
    const key = productOf(g.cat, g.sub);
    let r = rows.get(key);
    if (!r) { r = { key, ...PRODUCTS[key], fees: 0, trading: 0, costs: 0, net: 0, count: 0 }; rows.set(key, r); }
    if (g.cat === "fees") r.fees += signed;
    else if (g.cat === "game_bets" || g.cat === "game_wins") r.trading += signed;
    else if (COST_CATS.includes(g.cat)) r.costs += signed;
    r.net += signed;
    r.count += Number(g.cnt);
  }

  const list = [...rows.values()].sort((a, b) => b.net - a.net);
  return { periodDays, rows: list, net: list.reduce((s, r) => s + r.net, 0), unpriced: [...unpriced] };
}

/** Lit les flux par produit en base (fonction SQL admin_pnl_by_product) et les valorise. Ne lève jamais. */
export async function loadProductPnl(periodDays = 30, now = Date.now()): Promise<ProductPnl> {
  try {
    const db = getSupabaseAdmin();
    const cutsIso = pnlCuts(now, periodDays).map((t) => new Date(t).toISOString());
    const horizon = new Date(now - (periodDays + 1) * 86_400_000).toISOString();
    const [res, valuer] = await Promise.all([
      db.rpc("admin_pnl_by_product", { p_cuts: cutsIso, p_horizon: horizon, p_excluded_fee_types: [...EXCLUDED_FEE_TYPES] }),
      loadValuer()
    ]);
    if (res.error) return { periodDays, rows: [], net: 0, unpriced: [], error: `Résultat par produit indisponible : applique la migration 20261206130000_admin_pnl_by_product.sql (${res.error.message})` };
    return { ...computeProductPnl((res.data ?? []) as ProductGroup[], valuer, now, periodDays), error: valuer.error };
  } catch (e: any) {
    return { periodDays, rows: [], net: 0, unpriced: [], error: e?.message || "Erreur inconnue" };
  }
}
