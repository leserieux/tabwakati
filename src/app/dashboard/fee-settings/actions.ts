"use server";

import { assertCanWrite } from "@/core/auth/session";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSupabaseAdmin } from "@/core/db/data";
import { diffFields, getCurrentActor, logAdminAction, type AuditChange } from "@/core/audit";
import { gateForm, gateRedirect } from "@/core/approvals/gate";

const PATH = "/dashboard/fee-settings";

/** Nombre obligatoire : NaN si vide ou illisible (jamais 0 par défaut, pour ne pas écrire un frais à 0 par accident). */
function num(fd: FormData, key: string): number {
  const raw = String(fd.get(key) ?? "").trim().replace(",", ".");
  if (raw === "") return NaN;
  const n = Number(raw);
  return Number.isFinite(n) ? n : NaN;
}
/** Nombre facultatif : vide = null (pas de frais). */
function numOrNull(fd: FormData, key: string): number | null {
  const raw = String(fd.get(key) ?? "").trim().replace(",", ".");
  if (raw === "") return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : NaN;
}
function str(fd: FormData, key: string): string { return String(fd.get(key) ?? "").trim(); }

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Contrôle une valeur : définie, comprise entre min et max. Ajoute un message lisible sinon. */
function range(errors: string[], label: string, v: number | null, min: number, max: number, unit = "%", optional = false) {
  if (v === null && optional) return;
  if (!isNum(v)) { errors.push(`${label} : nombre attendu.`); return; }
  if (v < min || v > max) errors.push(`${label} : entre ${min} ${unit} et ${max} ${unit} (valeur saisie : ${v}).`);
}

/** Section de la page (ancre) où revenir après l'enregistrement. */
const ANCHOR: Record<string, string> = {
  fx: "change", asset: "actifs", spread: "marges", country: "mobile-money", level: "niveaux", pool: "staking",
  stake_loan: "prets-staking", collateral: "prets-garantis", borrow: "prets-garantis",
  score_config: "prets-score", score_asset: "prets-score", futures: "futures"
};

type Plan = {
  table: string;
  keyCol: string;
  keyVal: string | number;
  patch: Record<string, unknown>;
  summary: string;
  stamp?: "updated_at" | "updated_at+by" | "none";
  /** Mise à jour spéciale (fonction SQL) à la place d'un simple update. */
  rpc?: { fn: string; args: Record<string, unknown> };
  /** Ligne « avant » à comparer (par défaut : la ligne de `table`). */
  beforeOverride?: Record<string, any> | null;
  /** Valeurs réellement écrites, si elles diffèrent de `patch` (qui sert alors seulement au journal d'audit). */
  writePatch?: Record<string, unknown>;
  errors: string[];
};

async function fetchOne(table: string, column: string, value: string | number): Promise<Record<string, any> | null> {
  const { data } = await getSupabaseAdmin().from(table).select("*").eq(column, value).maybeSingle();
  return data;
}

/** Transforme le formulaire en plan d'écriture, avec toutes les règles de cohérence. */
async function buildPlan(kind: string, fd: FormData): Promise<Plan | null> {
  const errors: string[] = [];
  switch (kind) {
    case "asset": {
      const symbol = str(fd, "symbol");
      const patch = {
        withdraw_fee: num(fd, "withdraw_fee"),
        withdraw_fee_percentage: numOrNull(fd, "withdraw_fee_percentage"),
        transfer_fee_percentage: num(fd, "transfer_fee_percentage"),
        swap_fee_percentage: num(fd, "swap_fee_percentage")
      };
      if (!symbol) errors.push("Actif manquant.");
      range(errors, "Retrait (fixe)", patch.withdraw_fee, 0, 1e12, "");
      range(errors, "Retrait (%)", patch.withdraw_fee_percentage, 0, 20, "%", true);
      range(errors, "Transfert P2P (%)", patch.transfer_fee_percentage, 0, 20);
      range(errors, "Swap (%)", patch.swap_fee_percentage, 0, 20);
      return { table: "supported_assets", keyCol: "symbol", keyVal: symbol, patch, summary: `Frais ${symbol}`, stamp: "none", errors };
    }
    case "spread": {
      const symbol = str(fd, "symbol");
      const patch = { achat_markup_pct: num(fd, "achat_markup_pct"), vente_markdown_pct: num(fd, "vente_markdown_pct") };
      range(errors, "Marge d'achat (%)", patch.achat_markup_pct, 0, 20);
      range(errors, "Marge de vente (%)", patch.vente_markdown_pct, 0, 20);
      return {
        table: "supported_assets", keyCol: "symbol", keyVal: symbol, patch, summary: `Marges de prix ${symbol}`, stamp: "none", errors,
        rpc: { fn: "fn_admin_set_spread", args: { p_symbol: symbol, p_achat_markup_pct: patch.achat_markup_pct, p_vente_markdown_pct: patch.vente_markdown_pct } }
      };
    }
    case "fx": {
      const patch = { fiat_buy_rate: num(fd, "fiat_buy_rate"), fiat_sell_rate: num(fd, "fiat_sell_rate") };
      range(errors, "Taux d'achat (FCFA pour 1 $)", patch.fiat_buy_rate, 1, 100000, "");
      range(errors, "Taux de vente (FCFA pour 1 $)", patch.fiat_sell_rate, 1, 100000, "");
      if (isNum(patch.fiat_buy_rate) && isNum(patch.fiat_sell_rate) && patch.fiat_sell_rate > patch.fiat_buy_rate) errors.push("Le taux de vente dépasse le taux d'achat : la plateforme perdrait de l'argent sur chaque aller-retour.");
      return { table: "supported_assets", keyCol: "symbol", keyVal: "FCFA", patch, summary: "Taux de change du FCFA", stamp: "none", errors };
    }
    case "country": {
      const iso = str(fd, "iso_code");
      const patch = { withdraw_fee: num(fd, "withdraw_fee"), withdraw_fee_percentage: numOrNull(fd, "withdraw_fee_percentage") };
      range(errors, "Retrait Mobile Money (fixe)", patch.withdraw_fee, 0, 1e9, "");
      range(errors, "Retrait Mobile Money (%)", patch.withdraw_fee_percentage, 0, 20, "%", true);
      return { table: "payment_countries", keyCol: "iso_code", keyVal: iso, patch, summary: `Retrait Mobile Money ${iso}`, stamp: "updated_at", errors };
    }
    case "level": {
      const level = Number(str(fd, "level"));
      const discount = num(fd, "withdrawal_fee_discount");
      range(errors, "Remise sur les frais de retrait (%)", discount, 0, 100);
      const row = await fetchOne("user_levels_config", "level", level);
      if (!row) errors.push("Niveau introuvable.");
      const benefits = { ...(row?.benefits ?? {}), withdrawal_fee_discount: discount };
      return {
        table: "user_levels_config", keyCol: "level", keyVal: level, summary: `Remise de retrait, niveau ${level}`, stamp: "none", errors,
        patch: { withdrawal_fee_discount: discount },
        writePatch: { benefits },
        beforeOverride: row ? { withdrawal_fee_discount: row.benefits?.withdrawal_fee_discount ?? null } : null
      };
    }
    case "pool": {
      const id = str(fd, "id");
      const patch = { instant_unstake_fee_percent: numOrNull(fd, "instant_unstake_fee_percent") };
      range(errors, "Frais de retrait anticipé (%)", patch.instant_unstake_fee_percent, 0, 50, "%", true);
      return { table: "staking_pools", keyCol: "id", keyVal: id, patch, summary: `Retrait anticipé, plan ${str(fd, "label") || id}`, stamp: "updated_at", errors };
    }
    case "stake_loan": {
      const patch = { origination_fee_pct: num(fd, "origination_fee_pct"), extension_fee_pct: num(fd, "extension_fee_pct") };
      range(errors, "Frais d'ouverture (%)", patch.origination_fee_pct, 0, 20);
      range(errors, "Frais de prolongation (%)", patch.extension_fee_pct, 0, 20);
      return { table: "stake_loan_config", keyCol: "id", keyVal: 1, patch, summary: "Frais des prêts sur staking", stamp: "updated_at+by", errors };
    }
    case "collateral": {
      const asset = str(fd, "asset_symbol");
      const patch = { fixed_fee_amount: num(fd, "fixed_fee_amount"), liquidation_penalty_pct: num(fd, "liquidation_penalty_pct") };
      range(errors, "Frais fixe", patch.fixed_fee_amount, 0, 1e12, "");
      range(errors, "Pénalité de liquidation (%)", patch.liquidation_penalty_pct, 0, 30);
      return { table: "lending_collateral_config", keyCol: "asset_symbol", keyVal: asset, patch, summary: `Frais de la garantie ${asset}`, stamp: "updated_at", errors };
    }
    case "borrow": {
      const asset = str(fd, "asset_symbol");
      const patch = { apr_rate_pct: num(fd, "apr_rate_pct") };
      range(errors, "Intérêt annuel (%)", patch.apr_rate_pct, 0, 200);
      return { table: "lending_borrow_config", keyCol: "asset_symbol", keyVal: asset, patch, summary: `Intérêt d'emprunt ${asset}`, stamp: "updated_at", errors };
    }
    case "score_config": {
      const patch = {
        extension_fee_pct: num(fd, "extension_fee_pct"),
        extension_apr_surcharge_pct: num(fd, "extension_apr_surcharge_pct"),
        cross_asset_repay_fee_pct: num(fd, "cross_asset_repay_fee_pct")
      };
      range(errors, "Frais de prolongation (%)", patch.extension_fee_pct, 0, 20);
      range(errors, "Surcoût d'intérêt en prolongation (points)", patch.extension_apr_surcharge_pct, 0, 100);
      range(errors, "Frais de remboursement en autre actif (%)", patch.cross_asset_repay_fee_pct, 0, 20);
      return { table: "score_credit_config", keyCol: "id", keyVal: 1, patch, summary: "Frais des prêts sur score", stamp: "updated_at", errors };
    }
    case "score_asset": {
      const asset = str(fd, "asset_symbol");
      const patch = { apr_rate_pct: num(fd, "apr_rate_pct"), fixed_fee_amount: num(fd, "fixed_fee_amount") };
      range(errors, "Intérêt annuel (%)", patch.apr_rate_pct, 0, 200);
      range(errors, "Frais fixe", patch.fixed_fee_amount, 0, 1e12, "");
      return { table: "score_loan_asset_config", keyCol: "asset_symbol", keyVal: asset, patch, summary: `Prêt sur score ${asset}`, stamp: "updated_at", errors };
    }
    case "futures": {
      const patch = {
        open_fee_pct: num(fd, "open_fee_pct"),
        close_fee_pct: num(fd, "close_fee_pct"),
        fee_rate_pct: num(fd, "fee_rate_pct"),
        fee_interval_seconds: num(fd, "fee_interval_seconds")
      };
      range(errors, "Frais d'ouverture (% de la taille)", patch.open_fee_pct, 0, 2);
      range(errors, "Frais de fermeture (% de la taille)", patch.close_fee_pct, 0, 2);
      range(errors, "Frais périodiques (% de la taille)", patch.fee_rate_pct, 0, 2);
      const s = patch.fee_interval_seconds;
      if (!Number.isInteger(s) || s < 0 || s > 604_800) errors.push("Intervalle des frais : un nombre entier de secondes, de 0 (désactivé) à 604 800 (7 jours).");
      else if (s > 0 && s < 60) errors.push("Intervalle des frais : 60 secondes minimum (ou 0 pour désactiver).");
      else if (s > 0 && isNum(patch.fee_rate_pct) && (patch.fee_rate_pct * 86_400) / s > 10) errors.push("Frais périodiques supérieurs à 10 % de la taille par jour : valeur refusée (probable erreur de saisie).");
      return { table: "futures_config", keyCol: "id", keyVal: 1, patch, summary: "Frais futures", stamp: "updated_at+by", errors };
    }
    default:
      return null;
  }
}

function done(kind: "saved" | "error", anchor: string, summary: string, msg?: string): never {
  revalidatePath(PATH);
  const hash = anchor ? `#${anchor}` : "";
  if (kind === "error") redirect(`${PATH}?error=${encodeURIComponent(summary)}&msg=${encodeURIComponent(msg ?? "")}${hash}`);
  redirect(`${PATH}?saved=${encodeURIComponent(summary)}${hash}`);
}

/**
 * Point d'entrée unique de la page « Réglage des frais ». Le champ caché `kind` choisit quel frais est modifié.
 * Même circuit que les autres réglages sensibles : motif obligatoire, double validation si activée, journal d'audit.
 */
export async function updateFees(formData: FormData) {
  assertCanWrite();
  const kind = str(formData, "kind");
  const anchor = ANCHOR[kind] ?? "";
  const plan = await buildPlan(kind, formData);
  if (!plan) done("error", "", "Frais", "Type de frais inconnu.");

  const before = plan.beforeOverride !== undefined ? plan.beforeOverride : await fetchOne(plan.table, plan.keyCol, plan.keyVal);
  const target = `${plan.table}#${plan.keyVal}`;
  const action = `fees.${kind}.update`;
  const changes: AuditChange[] = diffFields(before, plan.patch);

  if (!before) {
    await logAdminAction({ action, summary: `${plan.summary} (ligne introuvable)`, target, changes, status: "error", errorMessage: "Ligne introuvable." });
    done("error", anchor, plan.summary, "Ligne introuvable : rafraîchis la page.");
  }
  if (plan.errors.length) {
    await logAdminAction({ action, summary: `${plan.summary} refusé`, target, changes, status: "error", errorMessage: plan.errors.join(" | ") });
    done("error", anchor, plan.summary, plan.errors.join(" "));
  }
  if (changes.length === 0) done("saved", anchor, `${plan.summary} (aucun changement)`);

  const gate = await gateForm("fees.update", formData, `Modifier les frais : ${plan.summary}`);
  if (gate.kind !== "proceed") gateRedirect(PATH, gate);

  const db = getSupabaseAdmin();
  let error: { message: string } | null = null;

  if (plan.rpc) {
    const { data, error: e } = await db.rpc(plan.rpc.fn, plan.rpc.args);
    const res = data as { success?: boolean; error?: string } | null;
    error = e ?? (res && res.success === false ? { message: res.error ?? "Refusé par la base." } : null);
  } else {
    const stamp =
      plan.stamp === "updated_at" ? { updated_at: new Date().toISOString() }
      : plan.stamp === "updated_at+by" ? { updated_at: new Date().toISOString(), updated_by: getCurrentActor() }
      : {};
    const res = await db.from(plan.table).update({ ...(plan.writePatch ?? plan.patch), ...stamp }).eq(plan.keyCol, plan.keyVal);
    error = res.error;
  }

  await logAdminAction({ action, summary: plan.summary, target, changes, status: error ? "error" : "success", errorMessage: error?.message });
  if (error) done("error", anchor, plan.summary, error.message);
  done("saved", anchor, plan.summary);
}
