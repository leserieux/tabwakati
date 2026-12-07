import { describe, it, expect } from "vitest";
import { buildStakingOverview, type PoolDb } from "@/modules/products/staking";

const pool = (over: Partial<PoolDb> & { id: string; asset_symbol: string }): PoolDb => ({
  name: "Pool", base_apy: 10, min_stake: 1, total_staked: 0, max_pool_capacity: null, total_rewards_distributed: 0, staking_type: "flexible", lock_period_days: 0, is_active: true, ...over
});
const prices = new Map<string, number>([["WAKATI", 0.00015], ["FCFA", 0.00165], ["BTC", 41000], ["MATIC", 0.0566]]);

// Les 5 pools réels de la base au 7 décembre 2026.
const pools: PoolDb[] = [
  pool({ id: "w", name: "WAKATI Staking", asset_symbol: "WAKATI", base_apy: 12, total_staked: 2368530.5, total_rewards_distributed: 11391.84 }),
  pool({ id: "m", name: "Polygon Staking", asset_symbol: "MATIC", base_apy: 12, staking_type: "locked", lock_period_days: 365 }),
  pool({ id: "b1", name: "Bitcoin Earn", asset_symbol: "BTC", base_apy: 5, staking_type: "locked", lock_period_days: 90 }),
  pool({ id: "f", name: "Epargne Argent", asset_symbol: "FCFA", base_apy: 10, total_staked: 155, staking_type: "locked", lock_period_days: 365, max_pool_capacity: 100000 }),
  pool({ id: "b2", name: "Bitcoin Earn", asset_symbol: "BTC", base_apy: 8, staking_type: "locked", lock_period_days: 365 })
];
const stakes = [
  ...Array.from({ length: 42 }, (_, i) => ({ pool_id: "w", user_id: `u${i}` })),
  { pool_id: "f", user_id: "u0" }, { pool_id: "f", user_id: "u1" }
];

describe("vue d'ensemble du staking : tous les pools", () => {
  const o = buildStakingOverview(pools, stakes, prices);

  it("compte tous les pools actifs, pas seulement celui du WAKATI", () => {
    expect(o.totalPools).toBe(5);
    expect(o.activePools).toBe(5);
    expect(o.pools.map((p) => p.asset)).toEqual(["WAKATI", "MATIC", "BTC", "FCFA", "BTC"]);
  });

  it("un pool inactif n'est pas compté comme actif", () => {
    const r = buildStakingOverview([...pools, pool({ id: "x", asset_symbol: "BNB", is_active: false })], stakes, prices);
    expect(r.totalPools).toBe(6);
    expect(r.activePools).toBe(5);
  });

  it("compte les stakers distincts par pool et au total (un compte dans deux pools compte une fois)", () => {
    expect(o.pools.find((p) => p.id === "w")!.stakers).toBe(42);
    expect(o.pools.find((p) => p.id === "f")!.stakers).toBe(2);
    expect(o.stakersTotal).toBe(42); // u0 et u1 sont déjà dans le pool WAKATI
  });

  it("valorise chaque pool en USD au cours de son actif et additionne en USD", () => {
    expect(o.pools.find((p) => p.id === "w")!.valueUsd).toBeCloseTo(2368530.5 * 0.00015, 6);
    expect(o.pools.find((p) => p.id === "f")!.valueUsd).toBeCloseTo(155 * 0.00165, 8);
    expect(o.valueUsd).toBeCloseTo(2368530.5 * 0.00015 + 155 * 0.00165, 6);
  });

  it("estime le coût annuel au taux de chaque pool", () => {
    expect(o.pools.find((p) => p.id === "w")!.yearlyCost).toBeCloseTo(2368530.5 * 0.12, 4);
    expect(o.yearlyCostUsd).toBeCloseTo(2368530.5 * 0.12 * 0.00015 + 155 * 0.10 * 0.00165, 6);
  });

  it("signale les pools qui portent le même nom (les deux Bitcoin Earn)", () => {
    expect(o.duplicateNames).toEqual(["Bitcoin Earn"]);
  });

  it("un actif sans prix valide est exclu des totaux en USD et signalé, sans fausser les autres", () => {
    const r = buildStakingOverview([pool({ id: "z", asset_symbol: "ZZZ", total_staked: 50 }), pools[0]], [], prices);
    expect(r.unpriced).toEqual(["ZZZ"]);
    expect(r.pools[0].valueUsd).toBeNull();
    expect(r.valueUsd).toBeCloseTo(2368530.5 * 0.00015, 6);
  });
});
