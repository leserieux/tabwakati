import { describe, it, expect, vi } from "vitest";

const balances = [
  { asset_symbol: "USDT", available_balance: 5, staking_balance: 0, pending_balance: 0, total_deposited: 100, total_withdrawn: 0 },
  { asset_symbol: "XAF", available_balance: 39000, staking_balance: 0, pending_balance: 0, total_deposited: 39000, total_withdrawn: 0 },
];
let txs: any[] = [
  { asset_symbol: "USDT", type: "deposit", amount: 100, fee: 0, status: "completed", metadata: null },
  { asset_symbol: "XAF", type: "deposit", amount: 39000, fee: 0, status: "completed", metadata: null },
];
vi.mock("@/core/db/data", () => ({
  getSupabaseAdmin: () => ({ from: (t: string) => ({ select: () => ({ eq: () => (t === "user_balances" ? balances : Object.assign([...txs], { in: () => txs })) }) }) }),
  q: async (rows: any) => ({ rows }),
  fetchAll: async () => ({ rows: txs }),
  loadPriceRows: async () => ({ rows: [{ asset_symbol: "USDT", price_usd: 1 }, { asset_symbol: "XAF", price_usd: 0.0017 }] }),
}));

import { loadUserPerformance } from "@/modules/users/user-performance";

describe("loadUserPerformance", () => {
  it("ne compte pas un dépôt deux fois (compteur + transaction)", async () => {
    const { rows } = await loadUserPerformance("u");
    const usdt = rows.find((r) => r.asset === "USDT")!;
    expect(usdt.deposited).toBe(100);
    expect(usdt.depositsCount).toBe(1);
  });
  it("valorise chaque actif en USD", async () => {
    const { rows } = await loadUserPerformance("u");
    const xaf = rows.find((r) => r.asset === "XAF")!;
    expect(xaf.depositedUsd).toBeCloseTo(66.3, 1);
  });
  it("compte un retrait au statut 'confirmed', ignore 'failed', sépare 'pending'", async () => {
    txs = [
      { asset_symbol: "USDT", type: "withdrawal", amount: 3, fee: 0, status: "confirmed", metadata: null },
      { asset_symbol: "USDT", type: "withdrawal", amount: 50, fee: 0, status: "failed", metadata: null },
      { asset_symbol: "USDT", type: "withdrawal", amount: 2, fee: 0, status: "pending", metadata: null },
    ];
    const { rows } = await loadUserPerformance("u");
    const usdt = rows.find((r) => r.asset === "USDT")!;
    expect(usdt.withdrawn).toBe(3);
    expect(usdt.withdrawalsPending).toBe(2);
    expect(usdt.withdrawalsCount).toBe(1);
  });
});
