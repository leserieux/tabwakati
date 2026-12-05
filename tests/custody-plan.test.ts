import { describe, it, expect } from "vitest";
import { computePlan, DEFAULT_POLICY } from "@/modules/treasury/custody-plan";

const stat: any = { withdrawals_count: 30, total_out: 9000, max_single: 900, peak_day_out: 600, avg_day_out: 100, biggest_user_balance: 2500 };
const holding = (over: Record<string, unknown>): any => ({ asset: "USDT", label: "USDT (BSC)", kind: "crypto", owe: 10000, have: 12000, hot: 800, vault: 3000, onUsers: 200, priceUsd: 1, ...over });
const policy = { asset_symbol: "USDT", ...DEFAULT_POLICY };

describe("computePlan : réserve de retrait", () => {
  it("danger quand le portefeuille ne paie pas le plus gros solde", () => {
    const p = computePlan(holding({ hot: 800 }), policy, stat, 0);
    expect(p.state).toBe("danger");
    expect(p.move).toBeCloseTo(p.target - 800, 5);
  });

  it("la cible ne dépasse jamais ce qui est dû", () => {
    const p = computePlan(holding({ owe: 1000 }), policy, stat, 0);
    expect(p.target).toBeLessThanOrEqual(1000);
  });

  it("rien n'est dû : état « nothing »", () => {
    const p = computePlan(holding({ owe: 0, have: 0, hot: 0, vault: 0, onUsers: 0 }), policy, stat, 0);
    expect(p.state).toBe("nothing");
  });

  it("trop plein : état « excess » avec un montant à mettre au coffre", () => {
    const p = computePlan(holding({ hot: 6000, owe: 8000 }), policy, { ...stat, biggest_user_balance: 2000 }, 0);
    expect(p.state).toBe("excess");
    expect(p.move).toBeGreaterThan(0);
  });

  it("prêt à partir = tout ce qu'il y a dans le portefeuille de retrait, même avec un stock de swap", () => {
    const p = computePlan(holding({ hot: 3000 }), policy, stat, 1000, 400);
    expect(p.withdrawable).toBe(3000);
    expect(p.swapStock).toBe(1000);
    expect(p.ownFunds).toBe(400);
  });

  it("l'argent libre retire l'argent de la plateforme (réserve financée), pas le stock non financé", () => {
    const base = holding({ owe: 8000, have: 12000, hot: 6000 });
    const avecStockNonFinance = computePlan(base, policy, stat, 3000, 0);
    const avecReserve = computePlan(base, policy, stat, 3000, 1000);
    expect(avecReserve.freeSurplus).toBeCloseTo(avecStockNonFinance.freeSurplus - 1000, 5);
  });

  it("cas réel FCFA : le stock de swap ne vide plus le portefeuille, plus d'ordre « ajoute tout le dû »", () => {
    const fcfa = { asset: "FCFA", label: "FCFA (PawaPay)", kind: "mobile", owe: 3695.757, have: 2853.65, hot: 2853.65, vault: 0, onUsers: 0, priceUsd: 0.00165 };
    const st: any = { withdrawals_count: 10, total_out: 20000, max_single: 10000, peak_day_out: 12350, avg_day_out: 300, biggest_user_balance: 2032.49 };
    const p = computePlan(fcfa as any, { asset_symbol: "FCFA", ...DEFAULT_POLICY }, st, 2882.31, 777.63);
    expect(p.withdrawable).toBeCloseTo(2853.65, 5);
    expect(p.state).toBe("ok");
    expect(p.move).toBe(0);
  });

  it("solde illisible : état « unknown »", () => {
    const p = computePlan(holding({ have: null, hot: null }), policy, stat, 0);
    expect(p.state).toBe("unknown");
  });
});
