"use server";

import { assertCanWrite } from "@/core/auth/session";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSupabaseAdmin } from "@/core/db/data";
import { diffFields, logAdminAction, type AuditChange } from "@/core/audit";
import { gateForm, gateRedirect } from "@/core/approvals/gate";

const PATH = "/dashboard/growth";

function num(fd: FormData, key: string): number {
  const raw = String(fd.get(key) ?? "").trim().replace(",", ".");
  if (raw === "") return NaN;
  const n = Number(raw);
  return Number.isFinite(n) ? n : NaN;
}
function str(fd: FormData, key: string): string { return String(fd.get(key) ?? "").trim(); }
/** Case à cocher : cochée = « on », décochée = absente. */
function checked(fd: FormData, key: string): boolean { return fd.get(key) === "on"; }

const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function range(errors: string[], label: string, v: number, min: number, max: number, opts: { int?: boolean; unit?: string } = {}) {
  const unit = opts.unit ?? "";
  if (!isNum(v)) { errors.push(`${label} : nombre attendu.`); return; }
  if (opts.int && !Number.isInteger(v)) { errors.push(`${label} : nombre entier attendu.`); return; }
  if (v < min || v > max) errors.push(`${label} : entre ${min}${unit} et ${max}${unit} (valeur saisie : ${v}).`);
}

const ANCHOR: Record<string, string> = { drops: "drops", drops_auto: "drops", growth: "croissance", promo: "promos" };

type Plan = {
  table: string;
  keyCol: string;
  keyVal: string | number;
  patch: Record<string, unknown>;
  summary: string;
  stamp: boolean;
  errors: string[];
};

async function buildPlan(kind: string, fd: FormData): Promise<Plan | null> {
  const errors: string[] = [];
  switch (kind) {
    case "drops": {
      const username = str(fd, "channel_username").replace(/^@/, "");
      const patch = {
        channel_username: username,
        gate_enabled: checked(fd, "gate_enabled"),
        auto_enabled: checked(fd, "auto_enabled"),
        drops_per_day: num(fd, "drops_per_day"),
        min_gap_minutes: num(fd, "min_gap_minutes"),
        daily_budget_wakati: num(fd, "daily_budget_wakati"),
        amount_min: num(fd, "amount_min"),
        amount_max: num(fd, "amount_max"),
        winners_min: num(fd, "winners_min"),
        winners_max: num(fd, "winners_max"),
        spins_enabled: checked(fd, "spins_enabled"),
        spins_probability_pct: num(fd, "spins_probability_pct"),
        spins_min: num(fd, "spins_min"),
        spins_max: num(fd, "spins_max"),
        claim_minutes: num(fd, "claim_minutes"),
        window_start_hour: num(fd, "window_start_hour"),
        window_end_hour: num(fd, "window_end_hour"),
        promos_enabled: checked(fd, "promos_enabled"),
        promos_per_day: num(fd, "promos_per_day")
      };
      if (!/^[A-Za-z0-9_]{4,32}$/.test(username)) errors.push("Canal Telegram : 4 à 32 caractères (lettres, chiffres, _), sans espace.");
      range(errors, "Drops par jour", patch.drops_per_day, 0, 24, { int: true });
      range(errors, "Écart minimum entre deux drops (minutes)", patch.min_gap_minutes, 0, 1440, { int: true });
      range(errors, "Budget quotidien (WAKATI)", patch.daily_budget_wakati, 0, 10_000_000);
      range(errors, "Montant minimum par gagnant", patch.amount_min, 0, 1_000_000);
      range(errors, "Montant maximum par gagnant", patch.amount_max, 0, 1_000_000);
      range(errors, "Gagnants minimum", patch.winners_min, 1, 10_000, { int: true });
      range(errors, "Gagnants maximum", patch.winners_max, 1, 10_000, { int: true });
      range(errors, "Probabilité d'un drop de tours (%)", patch.spins_probability_pct, 0, 100, { int: true });
      range(errors, "Tours minimum", patch.spins_min, 0, 50, { int: true });
      range(errors, "Tours maximum", patch.spins_max, 0, 50, { int: true });
      range(errors, "Durée pour réclamer (minutes)", patch.claim_minutes, 1, 1440, { int: true });
      range(errors, "Début de la fenêtre (heure UTC)", patch.window_start_hour, 0, 23, { int: true });
      range(errors, "Fin de la fenêtre (heure UTC)", patch.window_end_hour, 1, 24, { int: true });
      range(errors, "Promos par jour", patch.promos_per_day, 0, 24, { int: true });
      if (isNum(patch.amount_min) && isNum(patch.amount_max) && patch.amount_min > patch.amount_max) errors.push("Montant minimum supérieur au maximum.");
      if (isNum(patch.winners_min) && isNum(patch.winners_max) && patch.winners_min > patch.winners_max) errors.push("Gagnants minimum supérieur au maximum.");
      if (isNum(patch.spins_min) && isNum(patch.spins_max) && patch.spins_min > patch.spins_max) errors.push("Tours minimum supérieur au maximum.");
      if (isNum(patch.window_start_hour) && isNum(patch.window_end_hour) && patch.window_start_hour >= patch.window_end_hour) errors.push("La fenêtre de publication doit finir après son début.");
      return { table: "channel_drop_config", keyCol: "id", keyVal: 1, patch, summary: "Distribution du canal Telegram", stamp: true, errors };
    }
    case "drops_auto": {
      const on = str(fd, "auto_enabled") === "1";
      return { table: "channel_drop_config", keyCol: "id", keyVal: 1, patch: { auto_enabled: on }, summary: on ? "Distribution automatique réactivée" : "Distribution automatique coupée", stamp: true, errors };
    }
    case "growth": {
      const patch = {
        proof_enabled: checked(fd, "proof_enabled"),
        proof_instant_min_profit: num(fd, "proof_instant_min_profit"),
        proof_max_instant_per_day: num(fd, "proof_max_instant_per_day"),
        proof_recap_enabled: checked(fd, "proof_recap_enabled"),
        proof_recap_hour_utc: num(fd, "proof_recap_hour_utc"),
        nudges_enabled: checked(fd, "nudges_enabled"),
        weekly_enabled: checked(fd, "weekly_enabled")
      };
      range(errors, "Bénéfice minimum d'une preuve instantanée", patch.proof_instant_min_profit, 0, 1_000_000_000);
      range(errors, "Preuves instantanées maximum par jour", patch.proof_max_instant_per_day, 0, 100, { int: true });
      range(errors, "Heure du récap (UTC)", patch.proof_recap_hour_utc, 0, 23, { int: true });
      return { table: "growth_config", keyCol: "id", keyVal: 1, patch, summary: "Preuves sociales et relances", stamp: true, errors };
    }
    case "promo": {
      const key = str(fd, "key");
      const active = str(fd, "active") === "1";
      if (!key) errors.push("Promo manquante.");
      return { table: "bot_promos", keyCol: "key", keyVal: key, patch: { active }, summary: `Promo « ${key} » ${active ? "activée" : "coupée"}`, stamp: false, errors };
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
 * Réglages de la distribution Telegram (drops de WAKATI et de tours) et de la croissance.
 * Ces réglages dépensent du WAKATI : motif obligatoire, double validation si activée, journal d'audit.
 */
export async function updateGrowth(formData: FormData) {
  assertCanWrite();
  const kind = str(formData, "kind");
  const anchor = ANCHOR[kind] ?? "";
  const plan = await buildPlan(kind, formData);
  if (!plan) done("error", "", "Réglage", "Type de réglage inconnu.");

  const db = getSupabaseAdmin();
  const { data: before } = await db.from(plan.table).select("*").eq(plan.keyCol, plan.keyVal).maybeSingle();
  const target = `${plan.table}#${plan.keyVal}`;
  const action = `growth.${kind}.update`;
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

  const gate = await gateForm("growth.update", formData, `Modifier la distribution et la croissance : ${plan.summary}`);
  if (gate.kind !== "proceed") gateRedirect(PATH, gate);

  const { error } = await db.from(plan.table).update({ ...plan.patch, ...(plan.stamp ? { updated_at: new Date().toISOString() } : {}) }).eq(plan.keyCol, plan.keyVal);
  await logAdminAction({ action, summary: plan.summary, target, changes, status: error ? "error" : "success", errorMessage: error?.message });
  if (error) done("error", anchor, plan.summary, error.message);
  done("saved", anchor, plan.summary);
}
