"use server";

import { assertCanWrite } from "@/core/auth/session";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSupabaseAdmin } from "@/core/db/data";
import { diffFields, getCurrentActor, logAdminAction, type AuditChange } from "@/core/audit";
import { gateForm, gateRedirect } from "@/core/approvals/gate";

const PATH = "/dashboard/advanced";

function num(fd: FormData, key: string): number {
  const raw = String(fd.get(key) ?? "").trim().replace(",", ".");
  if (raw === "") return NaN;
  const n = Number(raw);
  return Number.isFinite(n) ? n : NaN;
}
function str(fd: FormData, key: string): string { return String(fd.get(key) ?? "").trim(); }
function checked(fd: FormData, key: string): boolean { return fd.get(key) === "on"; }
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function range(errors: string[], label: string, v: number, min: number, max: number, opts: { int?: boolean; unit?: string } = {}) {
  const unit = opts.unit ?? "";
  if (!isNum(v)) { errors.push(`${label} : nombre attendu.`); return; }
  if (opts.int && !Number.isInteger(v)) { errors.push(`${label} : nombre entier attendu.`); return; }
  if (v < min || v > max) errors.push(`${label} : entre ${min}${unit} et ${max}${unit} (valeur saisie : ${v}).`);
}

const ANCHOR: Record<string, string> = {
  level: "niveaux", wheel: "roue", score_action: "score", score_calc: "score-calcul",
  alert: "alertes", burn_rule: "burn", pay_msg: "messages"
};

type Plan = {
  table: string;
  keyCol: string;
  keyVal: string | number;
  patch: Record<string, unknown>;
  summary: string;
  stamp: "none" | "updated_at" | "updated_at+by";
  errors: string[];
  beforeOverride?: Record<string, any> | null;
  writePatch?: Record<string, unknown>;
};

async function fetchOne(table: string, column: string, value: string | number): Promise<Record<string, any> | null> {
  const { data } = await getSupabaseAdmin().from(table).select("*").eq(column, value).maybeSingle();
  return data;
}

const BENEFIT_KEYS = ["daily_spins", "withdrawal_fee_discount", "staking_bonus_percentage", "referral_bonus_percentage"] as const;
const REWARD_KEYS = ["xp_bonus", "free_spins", "wakati_tokens"] as const;

async function buildPlan(kind: string, fd: FormData): Promise<Plan | null> {
  const errors: string[] = [];
  switch (kind) {
    case "level": {
      const level = Number(str(fd, "level"));
      const row = await fetchOne("user_levels_config", "level", level);
      const name = str(fd, "name");
      const xp = num(fd, "required_xp");
      const b = {
        daily_spins: num(fd, "daily_spins"),
        withdrawal_fee_discount: num(fd, "withdrawal_fee_discount"),
        staking_bonus_percentage: num(fd, "staking_bonus_percentage"),
        referral_bonus_percentage: num(fd, "referral_bonus_percentage")
      };
      const r = { xp_bonus: num(fd, "xp_bonus"), free_spins: num(fd, "free_spins"), wakati_tokens: num(fd, "wakati_tokens") };
      if (!row) errors.push("Niveau introuvable.");
      if (name.length < 2 || name.length > 40) errors.push("Nom du niveau : 2 à 40 caractères.");
      range(errors, "XP requise", xp, 0, 10_000_000, { int: true });
      range(errors, "Tours gratuits par jour", b.daily_spins, 0, 100, { int: true });
      range(errors, "Remise sur les frais de retrait (%)", b.withdrawal_fee_discount, 0, 100);
      range(errors, "Bonus de staking (%)", b.staking_bonus_percentage, 0, 200);
      range(errors, "Bonus de parrainage (%)", b.referral_bonus_percentage, 0, 200);
      range(errors, "XP offerte au passage de niveau", r.xp_bonus, 0, 1_000_000, { int: true });
      range(errors, "Tours offerts au passage de niveau", r.free_spins, 0, 1000, { int: true });
      range(errors, "WAKATI offerts au passage de niveau", r.wakati_tokens, 0, 1_000_000);
      if (level > 1 && isNum(xp)) {
        const prev = await fetchOne("user_levels_config", "level", level - 1);
        if (prev && xp <= Number(prev.required_xp)) errors.push(`XP requise : doit dépasser celle du niveau ${level - 1} (${prev.required_xp}).`);
      }
      const flatBefore: Record<string, any> | null = row
        ? { name: row.name, required_xp: row.required_xp, ...Object.fromEntries(BENEFIT_KEYS.map((k) => [k, row.benefits?.[k] ?? null])), ...Object.fromEntries(REWARD_KEYS.map((k) => [k, row.level_up_reward?.[k] ?? null])) }
        : null;
      return {
        table: "user_levels_config", keyCol: "level", keyVal: level, summary: `Niveau ${level} (${name || row?.name || "?"})`, stamp: "none", errors,
        patch: { name, required_xp: xp, ...b, ...r },
        writePatch: { name, required_xp: xp, benefits: { ...(row?.benefits ?? {}), ...b }, level_up_reward: { ...(row?.level_up_reward ?? {}), ...r } },
        beforeOverride: flatBefore
      };
    }
    case "score_action": {
      const action = str(fd, "action_type");
      const patch = { points_min: num(fd, "points_min"), points_max: num(fd, "points_max"), is_active: checked(fd, "is_active") };
      range(errors, "Points minimum", patch.points_min, 0, 100);
      range(errors, "Points maximum", patch.points_max, 0, 100);
      if (isNum(patch.points_min) && isNum(patch.points_max) && patch.points_min > patch.points_max) errors.push("Points minimum supérieur au maximum.");
      return { table: "score_action_config", keyCol: "action_type", keyVal: action, patch, summary: `Points de score « ${action} »`, stamp: "updated_at", errors };
    }
    case "score_calc": {
      const patch = {
        conversion_rate_step_pct: num(fd, "conversion_rate_step_pct"),
        fee_window_days: num(fd, "fee_window_days"),
        game_house_edge_weight_pct: num(fd, "game_house_edge_weight_pct"),
        default_fee_multiplier: num(fd, "default_fee_multiplier")
      };
      range(errors, "Pas de conversion (%)", patch.conversion_rate_step_pct, 0, 50);
      range(errors, "Fenêtre de frais pris en compte (jours)", patch.fee_window_days, 1, 365, { int: true });
      range(errors, "Poids de l'avantage maison des jeux (%)", patch.game_house_edge_weight_pct, 0, 100);
      range(errors, "Multiplicateur de frais par défaut", patch.default_fee_multiplier, 0, 20);
      return { table: "score_credit_config", keyCol: "id", keyVal: 1, patch, summary: "Calcul du plafond des prêts sur score", stamp: "updated_at", errors };
    }
    case "alert": {
      const key = str(fd, "key");
      const value = num(fd, "value");
      if (key === "asset_gap_tolerance") range(errors, "Écart toléré", value, 0, 1);
      else range(errors, "Durée (secondes)", value, 0, 86_400, { int: true });
      return { table: "admin_alert_settings", keyCol: "key", keyVal: key, patch: { value }, summary: `Seuil d'alerte « ${key} »`, stamp: "updated_at+by", errors };
    }
    case "burn_rule": {
      const key = str(fd, "rule_key");
      const pct = num(fd, "pct");
      range(errors, "Part brûlée (%)", pct, 0, 100);
      return { table: "burn_rules", keyCol: "rule_key", keyVal: key, patch: { pct }, summary: `Règle de burn « ${key} »`, stamp: "updated_at+by", errors };
    }
    case "pay_msg": {
      const code = str(fd, "failure_code");
      const message = str(fd, "message_fr");
      if (message.length < 5 || message.length > 300) errors.push("Message : 5 à 300 caractères.");
      return { table: "payment_error_messages", keyCol: "failure_code", keyVal: code, patch: { message_fr: message }, summary: `Message d'erreur « ${code} »`, stamp: "updated_at", errors };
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

/** La roue : toutes les cases d'un coup, car leurs probabilités doivent toujours faire 100 % ensemble. Écriture en une seule requête. */
async function updateWheel(fd: FormData): Promise<never> {
  const anchor = ANCHOR.wheel;
  const action = "advanced.wheel.update";
  const db = getSupabaseAdmin();
  const { data: rows } = await db.from("wheel_segments").select("*").order("display_order");
  const before = (rows ?? []) as Record<string, any>[];
  const errors: string[] = [];
  const changes: AuditChange[] = [];
  const next: Record<string, any>[] = [];

  for (const s of before) {
    const id = s.id;
    const pctV = num(fd, `p_${id}`);
    const amount = num(fd, `amt_${id}`);
    const spins = num(fd, `spins_${id}`);
    const lvl = num(fd, `lvl_${id}`);
    const active = checked(fd, `act_${id}`);
    const label = `Case « ${s.label} »`;
    range(errors, `${label} — probabilité (%)`, pctV, 0, 100);
    range(errors, `${label} — gain`, amount, 0, 1_000_000);
    range(errors, `${label} — tours offerts`, spins, 0, 100, { int: true });
    range(errors, `${label} — niveau minimum`, lvl, 1, 100, { int: true });
    const upd = { probability: isNum(pctV) ? Math.round(pctV * 1e6) / 1e8 : s.probability, reward_amount: amount, free_spins_reward: spins, min_user_level: lvl, is_active: active };
    for (const d of diffFields(s, upd)) changes.push({ ...d, field: `${s.label} · ${d.field}` });
    next.push({ ...s, ...upd });
  }
  const activeRows = next.filter((s) => s.is_active);
  const sum = activeRows.reduce((t, s) => t + (Number(s.probability) || 0), 0);
  if (activeRows.length === 0) errors.push("Au moins une case doit rester active.");
  else if (Math.abs(sum - 1) > 0.0001) errors.push(`Les probabilités des cases actives doivent faire 100 % au total (actuellement ${(sum * 100).toFixed(2)} %).`);

  const summary = "Cases de la roue";
  if (errors.length) {
    await logAdminAction({ action, summary: `${summary} refusé`, target: "wheel_segments", changes, status: "error", errorMessage: errors.join(" | ") });
    done("error", anchor, summary, errors.join(" "));
  }
  if (changes.length === 0) done("saved", anchor, `${summary} (aucun changement)`);

  const gate = await gateForm("advanced.update", fd, `Modifier ${summary.toLowerCase()}`, "advanced.wheel");
  if (gate.kind !== "proceed") gateRedirect(PATH, gate);

  const { error } = await db.from("wheel_segments").upsert(next, { onConflict: "id" });
  await logAdminAction({ action, summary, target: "wheel_segments", changes, status: error ? "error" : "success", errorMessage: error?.message });
  if (error) done("error", anchor, summary, error.message);
  done("saved", anchor, summary);
}

/**
 * Réglages avancés : niveaux et récompenses, cases de la roue, points de score, seuils d'alerte, règles de burn,
 * messages d'erreur de paiement. Même circuit que les autres réglages sensibles : motif, double validation, audit.
 */
export async function updateAdvanced(formData: FormData) {
  assertCanWrite();
  const kind = str(formData, "kind");
  const anchor = ANCHOR[kind] ?? "";
  if (kind === "wheel") return updateWheel(formData);

  const plan = await buildPlan(kind, formData);
  if (!plan) done("error", "", "Réglage", "Type de réglage inconnu.");

  const before = plan.beforeOverride !== undefined ? plan.beforeOverride : await fetchOne(plan.table, plan.keyCol, plan.keyVal);
  const target = `${plan.table}#${plan.keyVal}`;
  const action = `advanced.${kind}.update`;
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

  const gate = await gateForm("advanced.update", formData, `Modifier : ${plan.summary}`);
  if (gate.kind !== "proceed") gateRedirect(PATH, gate);

  const stamp =
    plan.stamp === "updated_at" ? { updated_at: new Date().toISOString() }
    : plan.stamp === "updated_at+by" ? { updated_at: new Date().toISOString(), updated_by: getCurrentActor() }
    : {};
  const { error } = await getSupabaseAdmin().from(plan.table).update({ ...(plan.writePatch ?? plan.patch), ...stamp }).eq(plan.keyCol, plan.keyVal);
  await logAdminAction({ action, summary: plan.summary, target, changes, status: error ? "error" : "success", errorMessage: error?.message });
  if (error) done("error", anchor, plan.summary, error.message);
  done("saved", anchor, plan.summary);
}
