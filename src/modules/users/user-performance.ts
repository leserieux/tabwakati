import { getSupabaseAdmin, q, fetchAll, loadPriceRows } from "@/core/db/data";
import { valueUsd } from "@/core/valuation";
import { PENDING_STATUSES, SUCCESS_STATUSES } from "@/modules/operations/transactions";

/**
 * Bonus de bienvenue crédité à l'inscription (comptes créés d'octobre à décembre 2025) : il est inscrit dans le compteur
 * user_balances.total_deposited alors que ce n'est PAS un dépôt (aucune transaction, l'argent n'est jamais entré dans l'app).
 */
export const WELCOME_BONUS: Record<string, number> = { WAKATI: 500 };

/** Compteur total_deposited sans le bonus de bienvenue. Un compteur plus petit que le bonus ne peut pas le contenir : inchangé. */
export function depositCounterWithoutWelcomeBonus(asset: string, counter: number): number {
  const bonus = WELCOME_BONUS[asset] ?? 0;
  return bonus > 0 && counter >= bonus ? counter - bonus : counter;
}

export type UserPerformanceRow = {
  asset: string;
  deposited: number;
  withdrawn: number;
  current: number;
  netFlow: number;
  variation: number;
  depositsCount: number;
  withdrawalsCount: number;
  rewards: number;
  fees: number;
  gamesNet: number;
  transfersNet: number;
  swapsNet: number;
  loansNet: number;
  priceUsd: number | null;
  currentValueUsd: number | null;
  variationUsd: number | null;
  depositedUsd: number | null;
  withdrawnUsd: number | null;
  /** Retraits demandés mais pas encore terminés (en attente / en cours), en quantité et en USD. */
  withdrawalsPending: number;
  withdrawnPendingUsd: number | null;
};

type BalanceRow = {
  asset_symbol: string;
  available_balance: number | null;
  staking_balance: number | null;
  pending_balance: number | null;
  total_deposited: number | null;
  total_withdrawn: number | null;
};

type TransactionRow = {
  asset_symbol: string;
  type: string | null;
  amount: number | null;
  fee: number | null;
  status: string | null;
  metadata: { direction?: string } | null;
};

const INFLOWS = new Set([
  "staking_reward",
  "referral_bonus",
  "cashback",
  "refund",
  "loan_borrowed",
  "loan_disbursement",
  "score_loan_borrowed",
  "game_win",
  "lending_reward",
  "reward",
  "bonus",
  "admin_adjustment",
  "balance_correction",
]);

const OUTFLOWS = new Set([
  "fee",
  "game_bet",
  "airtime_purchase",
  "loan_repaid",
  "score_loan_repaid",
  "score_loan_fee",
  "loan_collateral_lock",
  "staking_lock",
  "stake",
  "staking",
]);

/** Types de transaction qui sont des retraits d'utilisateur (les retraits admin du grand livre trésorerie n'en font pas partie). */
const WITHDRAWAL_TYPES = new Set(["withdrawal", "withdraw"]);
/** Un retrait dans un de ces statuts n'a pas fait sortir d'argent : il ne compte pas. */
const NOT_SENT_STATUSES = new Set(["failed", "cancelled", "canceled", "rejected", "refunded", "expired", "reversed"]);
const PENDING_SET = new Set(PENDING_STATUSES);

const TRANSFER_TYPES = new Set(["transfer", "internal_transfer", "p2p_transfer", "transfer_in", "transfer_out"]);
const SWAP_IN_TYPES = new Set(["swap_in", "swap_credit"]);
const SWAP_OUT_TYPES = new Set(["swap_out", "swap_debit"]);

/**
 * Performance comptable d'un utilisateur, calculée actif par actif depuis les
 * soldes et les transactions réussies. Les quantités de différents actifs ne
 * sont jamais additionnées ; les agrégats multi-actifs sont valorisés en USD.
 */
export async function loadUserPerformance(userId: string): Promise<{ rows: UserPerformanceRow[]; error?: string }> {
  const db = getSupabaseAdmin();
  const [balances, transactions, prices] = await Promise.all([
    q<BalanceRow>(
      db
        .from("user_balances")
        .select("asset_symbol, available_balance, staking_balance, pending_balance, total_deposited, total_withdrawn")
        .eq("user_id", userId)
    ),
    // PostgREST plafonne chaque réponse à 1000 lignes : sans pagination, un compte actif voyait ses
    // dépôts/retraits tronqués (ici > 3000 transactions) et des totaux faux sans aucune erreur.
    fetchAll<TransactionRow>((from, to) =>
      db
        .from("transactions")
        .select("asset_symbol, type, amount, fee, status, metadata")
        .eq("user_id", userId)
        .order("id")
        .range(from, to)
    ),
    loadPriceRows(),
  ]);

  const priceOf = new Map(prices.rows.map((row) => [row.asset_symbol, row.price_usd]));
  const map = new Map<string, UserPerformanceRow>();

  const get = (asset: string) => {
    const existing = map.get(asset);
    if (existing) return existing;
    const row: UserPerformanceRow = {
      asset,
      deposited: 0,
      withdrawn: 0,
      current: 0,
      netFlow: 0,
      variation: 0,
      depositsCount: 0,
      withdrawalsCount: 0,
      rewards: 0,
      fees: 0,
      gamesNet: 0,
      transfersNet: 0,
      swapsNet: 0,
      loansNet: 0,
      priceUsd: priceOf.get(asset) ?? null,
      currentValueUsd: null,
      variationUsd: null,
      depositedUsd: null,
      withdrawnUsd: null,
      withdrawalsPending: 0,
      withdrawnPendingUsd: null,
    };
    map.set(asset, row);
    return row;
  };

  // Source de vérité des dépôts/retraits : les compteurs de user_balances.
  // Les transactions ne servent qu'au comptage et de repli si le compteur est vide
  // (sinon chaque dépôt était compté deux fois : compteur + transaction).
  const counterDeposited = new Map<string, number>();
  const counterWithdrawn = new Map<string, number>();
  const txDeposited = new Map<string, number>();
  const txWithdrawn = new Map<string, number>();
  const bump = (m: Map<string, number>, k: string, v: number) => m.set(k, (m.get(k) ?? 0) + v);

  for (const balance of balances.rows) {
    const asset = String(balance.asset_symbol);
    const row = get(asset);
    row.current += Number(balance.available_balance || 0) + Number(balance.staking_balance || 0) + Number(balance.pending_balance || 0);
    bump(counterDeposited, asset, depositCounterWithoutWelcomeBonus(asset, Number(balance.total_deposited || 0)));
    bump(counterWithdrawn, asset, Number(balance.total_withdrawn || 0));
  }

  for (const transaction of transactions.rows) {
    const type = String(transaction.type || "");
    const status = String(transaction.status || "").toLowerCase();
    const amount = Number(transaction.amount || 0);
    const fee = Number(transaction.fee || 0);
    const row = get(String(transaction.asset_symbol));

    // Retraits : on ne se limite pas à une liste blanche de statuts (un retrait « confirmed », « sent »,
    // « paid »… était ignoré) ; on exclut seulement ceux qui n'ont pas abouti. Les retraits en attente
    // sont comptés à part, ils ne sont pas encore sortis.
    if (WITHDRAWAL_TYPES.has(type)) {
      if (NOT_SENT_STATUSES.has(status)) continue;
      if (PENDING_SET.has(status)) {
        row.withdrawalsPending += amount;
        continue;
      }
      bump(txWithdrawn, row.asset, amount);
      row.withdrawalsCount += 1;
      continue;
    }

    // Tout le reste : uniquement les transactions réussies, comme avant.
    if (!SUCCESS_STATUSES.includes(status)) continue;

    if (type === "deposit") {
      bump(txDeposited, row.asset, amount);
      row.depositsCount += 1;
    }

    if (INFLOWS.has(type)) row.rewards += amount;
    if (OUTFLOWS.has(type)) row.rewards -= amount;
    if (type === "fee" || type.endsWith("_fee")) row.fees += amount || fee;

    if (type === "game_win") row.gamesNet += amount;
    if (type === "game_bet") row.gamesNet -= amount;

    if (TRANSFER_TYPES.has(type)) {
      const explicitDirection = transaction.metadata?.direction;
      const direction = explicitDirection || (type === "transfer_out" ? "out" : type === "transfer_in" ? "in" : "in");
      row.transfersNet += direction === "out" ? -amount : amount;
    }

    if (SWAP_IN_TYPES.has(type)) row.swapsNet += amount;
    if (SWAP_OUT_TYPES.has(type)) row.swapsNet -= amount;
    if (type === "loan_borrowed" || type === "loan_disbursement" || type === "score_loan_borrowed") row.loansNet += amount;
    if (type === "loan_repaid" || type === "score_loan_repaid") row.loansNet -= amount;
  }

  for (const row of map.values()) {
    const cd = counterDeposited.get(row.asset) ?? 0;
    const cw = counterWithdrawn.get(row.asset) ?? 0;
    // Compteur et transactions sont chacun une borne basse du vrai total (l'un ou l'autre peut manquer
    // une opération) : on prend le plus grand, sans jamais les additionner.
    row.deposited = Math.max(cd, txDeposited.get(row.asset) ?? 0);
    row.withdrawn = Math.max(cw, txWithdrawn.get(row.asset) ?? 0);
    row.netFlow = row.deposited - row.withdrawn;
    row.variation = row.current + row.withdrawn - row.deposited;
    row.currentValueUsd = valueUsd(row.current, row.priceUsd);
    row.variationUsd = valueUsd(row.variation, row.priceUsd);
    row.depositedUsd = valueUsd(row.deposited, row.priceUsd);
    row.withdrawnUsd = valueUsd(row.withdrawn, row.priceUsd);
    row.withdrawnPendingUsd = valueUsd(row.withdrawalsPending, row.priceUsd);
  }

  const rows = [...map.values()]
    .filter((row) => row.current !== 0 || row.deposited !== 0 || row.withdrawn !== 0 || row.withdrawalsPending !== 0)
    .sort((a, b) => a.asset.localeCompare(b.asset));
  const error = [balances.error, transactions.error, prices.error].filter(Boolean).join(" · ") || undefined;
  return { rows, error };
}
