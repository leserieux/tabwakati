import { describe, it, expect } from "vitest";
import { computeFlows, makeValuer, pnlCuts, type PnlGroup } from "@/modules/revenue/pnl";
import { computeProductPnl, productOf, type ProductGroup } from "@/modules/revenue/product-pnl";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 6, 15, 30, 12, 345);
const valuer = makeValuer({
  wakatiHistory: [], dailyPrices: {},
  prices: new Map<string, number>([["WAKATI", 0.0005], ["FCFA", 0.0016], ["USDT", 1]])
});

/** Segment d'un instant : nombre de coupes <= instant (comme la base). */
const segOf = (ts: number) => pnlCuts(NOW, 30).filter((c) => ts >= c).length;
const g = (cat: ProductGroup["cat"], sub: string, asset: string, daysAgo: number, amount: number, cnt = 1): ProductGroup => {
  const ts = NOW - daysAgo * DAY;
  return { cat, sub, asset_symbol: asset, day: new Date(ts).toISOString().slice(0, 10), seg: segOf(ts), cnt, amount_sum: amount };
};

const GROUPS: ProductGroup[] = [
  g("fees", "futures_open_fee", "WAKATI", 2, 1000, 5),
  g("fees", "futures_close_fee", "WAKATI", 3, 400, 2),
  g("game_bets", "futures", "WAKATI", 4, 5000),      // pertes de trading des joueurs
  g("game_wins", "futures", "WAKATI", 5, 1200),      // gains de trading des joueurs
  g("game_bets", "wheel", "WAKATI", 1, 20000, 40),
  g("game_wins", "wheel", "WAKATI", 1, 18000, 12),
  g("game_bets", "prediction", "FCFA", 6, 500),
  g("fees", "swap_fee", "FCFA", 7, 300, 8),
  g("fees", "withdraw_fee", "FCFA", 8, 150, 3),
  g("fees", "loan_interest", "WAKATI", 9, 800),
  g("fees", "score_loan_origination_fee", "WAKATI", 9, 200),
  g("fees", "wakati_purchase_fee", "FCFA", 10, 90),
  g("defaults", "score_loan_defaulted", "WAKATI", 11, 1324),
  g("recovered", "score_loan_debt_recovered", "WAKATI", 12, 300),
  g("staking", "staking_reward", "WAKATI", 2, 700),
  g("referral", "referral_bonus", "WAKATI", 3, 600),
  g("referral", "channel_bonus", "WAKATI", 3, 100),
  g("fees", "mystery_fee", "USDT", 4, 2),
  g("fees", "swap_fee", "FCFA", 45, 99999)            // hors période : ignoré
];

describe("productOf", () => {
  it("rattache chaque flux au bon produit", () => {
    expect(productOf("fees", "futures_funding_fee")).toBe("futures");
    expect(productOf("game_bets", "futures")).toBe("futures");
    expect(productOf("game_wins", "wheel")).toBe("wheel");
    expect(productOf("game_bets", "games")).toBe("games");
    expect(productOf("game_bets", "prediction")).toBe("games");
    expect(productOf("fees", "loan_interest")).toBe("loans");
    expect(productOf("fees", "score_loan_origination_fee")).toBe("loans");
    expect(productOf("defaults", "score_loan_defaulted")).toBe("loans");
    expect(productOf("recovered", "score_loan_debt_recovered")).toBe("loans");
    expect(productOf("fees", "swap_fee")).toBe("swap");
    expect(productOf("fees", "withdraw_fee")).toBe("withdrawals");
    expect(productOf("fees", "wakati_purchase_fee")).toBe("wakati_sales");
    expect(productOf("staking", "staking_reward")).toBe("staking");
    expect(productOf("referral", "channel_bonus")).toBe("referral");
    expect(productOf("fees", "type_inconnu")).toBe("other");
  });
});

describe("computeProductPnl", () => {
  const res = computeProductPnl(GROUPS, valuer, NOW, 30);
  const by = Object.fromEntries(res.rows.map((r) => [r.key, r]));
  const w = 0.0005, f = 0.0016;

  it("la somme des produits = le résultat net du P&L (aucun flux perdu ni compté deux fois)", () => {
    const pnlGroups: PnlGroup[] = GROUPS.map((x) => ({ cat: x.cat, asset_symbol: x.asset_symbol, day: x.day, seg: x.seg, cnt: x.cnt, amount_sum: x.amount_sum }));
    const pnl = computeFlows(pnlGroups, valuer, NOW, 30);
    expect(res.net).toBeCloseTo(pnl.current.net, 8);
  });

  it("futures : frais + PNL de trading (mises − gains)", () => {
    expect(by.futures.fees).toBeCloseTo(1400 * w, 8);
    expect(by.futures.trading).toBeCloseTo((5000 - 1200) * w, 8);
    expect(by.futures.net).toBeCloseTo(1400 * w + 3800 * w, 8);
  });

  it("roue et jeux séparés ; le futures n'est pas dans les jeux", () => {
    expect(by.wheel.trading).toBeCloseTo((20000 - 18000) * w, 8);
    expect(by.games.trading).toBeCloseTo(500 * f, 8);
  });

  it("prêts : frais, défauts et récupérations ensemble", () => {
    expect(by.loans.fees).toBeCloseTo(1000 * w, 8);
    expect(by.loans.costs).toBeCloseTo((-1324 + 300) * w, 8);
  });

  it("coûts : staking et parrainage en négatif ; hors période ignoré", () => {
    expect(by.staking.net).toBeCloseTo(-700 * w, 8);
    expect(by.referral.net).toBeCloseTo(-700 * w, 8);
    expect(by.swap.fees).toBeCloseTo(300 * f, 8);
  });
});
