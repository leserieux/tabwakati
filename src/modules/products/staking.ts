import { getSupabaseAdmin, q, fetchAll } from "@/core/db/data";

/** Une ligne de la table staking_pools (colonnes utiles). */
export interface PoolDb {
  id: string;
  name: string | null;
  asset_symbol: string;
  base_apy: number | string | null;
  min_stake: number | string | null;
  total_staked: number | string | null;
  max_pool_capacity: number | string | null;
  total_rewards_distributed: number | string | null;
  staking_type: string | null;
  lock_period_days: number | string | null;
  is_active: boolean | null;
}

export interface StakingPoolRow {
  id: string;
  name: string;
  asset: string;
  type: "flexible" | "locked";
  lockDays: number;
  apr: number;
  minStake: number;
  totalStaked: number;
  capacity: number | null;
  rewardsDistributed: number;
  isActive: boolean;
  /** Comptes distincts avec une mise active sur ce pool. */
  stakers: number;
  /** Valeur de la mise au cours actuel (null si l'actif n'a pas de prix valide). */
  valueUsd: number | null;
  /** Récompenses annuelles estimées au taux actuel du pool, en quantité de l'actif et en USD. */
  yearlyCost: number;
  yearlyCostUsd: number | null;
}

export interface StakingOverview {
  pools: StakingPoolRow[];
  totalPools: number;
  activePools: number;
  /** Comptes distincts avec au moins une mise active, tous pools confondus. */
  stakersTotal: number;
  valueUsd: number;
  yearlyCostUsd: number;
  /** Actifs de pools sans prix valide : exclus des totaux en USD. */
  unpriced: string[];
  /** Pools qui portent exactement le même nom et le même actif : seuls la durée et le taux les distinguent. */
  duplicateNames: string[];
  error?: string;
}

const num = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** Calcul pur (testable) : tous les pools, pas seulement celui du WAKATI. */
export function buildStakingOverview(pools: PoolDb[], stakes: { pool_id: string; user_id: string }[], prices: Map<string, number>): StakingOverview {
  const usersByPool = new Map<string, Set<string>>();
  const allUsers = new Set<string>();
  for (const s of stakes) {
    if (!usersByPool.has(s.pool_id)) usersByPool.set(s.pool_id, new Set());
    usersByPool.get(s.pool_id)!.add(s.user_id);
    allUsers.add(s.user_id);
  }
  const unpriced = new Set<string>();
  const rows: StakingPoolRow[] = pools.map((p) => {
    const asset = String(p.asset_symbol);
    const totalStaked = num(p.total_staked);
    const apr = num(p.base_apy);
    const price = prices.get(asset);
    const priced = price !== undefined && price > 0;
    if (!priced && totalStaked > 0) unpriced.add(asset);
    const yearlyCost = totalStaked * (apr / 100);
    return {
      id: p.id,
      name: p.name || asset,
      asset,
      type: p.staking_type === "locked" ? "locked" : "flexible",
      lockDays: num(p.lock_period_days),
      apr,
      minStake: num(p.min_stake),
      totalStaked,
      capacity: p.max_pool_capacity === null || p.max_pool_capacity === undefined ? null : num(p.max_pool_capacity),
      rewardsDistributed: num(p.total_rewards_distributed),
      isActive: !!p.is_active,
      stakers: usersByPool.get(p.id)?.size ?? 0,
      valueUsd: priced ? totalStaked * (price as number) : null,
      yearlyCost,
      yearlyCostUsd: priced ? yearlyCost * (price as number) : null
    };
  });
  const seen = new Map<string, number>();
  for (const r of rows) seen.set(`${r.name}|${r.asset}`, (seen.get(`${r.name}|${r.asset}`) ?? 0) + 1);
  return {
    pools: rows,
    totalPools: rows.length,
    activePools: rows.filter((r) => r.isActive).length,
    stakersTotal: allUsers.size,
    valueUsd: rows.reduce((s, r) => s + (r.valueUsd ?? 0), 0),
    yearlyCostUsd: rows.reduce((s, r) => s + (r.yearlyCostUsd ?? 0), 0),
    unpriced: [...unpriced],
    duplicateNames: [...seen.entries()].filter(([, n]) => n > 1).map(([k]) => k.split("|")[0])
  };
}

export async function loadStakingOverview(prices: Map<string, number>): Promise<StakingOverview> {
  const db = getSupabaseAdmin();
  const [pools, stakes] = await Promise.all([
    q<PoolDb>(db.from("staking_pools").select("id, name, asset_symbol, base_apy, min_stake, total_staked, max_pool_capacity, total_rewards_distributed, staking_type, lock_period_days, is_active").order("sort_order").order("created_at")),
    fetchAll<{ pool_id: string; user_id: string }>((from, to) => db.from("user_stakes").select("pool_id, user_id").eq("status", "active").order("id").range(from, to))
  ]);
  const overview = buildStakingOverview(pools.rows, stakes.rows, prices);
  const error = [pools.error, stakes.error].filter(Boolean).join(" · ");
  return error ? { ...overview, error } : overview;
}
