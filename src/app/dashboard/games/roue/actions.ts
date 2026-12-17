"use server";

import { assertCanWrite } from "@/core/auth/session";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSupabaseAdmin } from "@/core/db/data";
import { diffFields, logAdminAction, type AuditChange } from "@/core/audit";
import { gateForm, gateRedirect } from "@/core/approvals/gate";
import { MESSAGE_FIELDS, describePayload, parseConfigForm, parseSegmentsForm, type StoredSegment } from "@/modules/products/wheel-settings";

const PATH = "/dashboard/games/roue";

function done(kind: "saved" | "error", anchor: string, summary: string, msg?: string): never {
  revalidatePath(PATH);
  revalidatePath("/dashboard/games");
  revalidatePath("/dashboard/pnl/roue");
  const hash = anchor ? `#${anchor}` : "";
  if (kind === "error") redirect(`${PATH}?error=${encodeURIComponent(summary)}&msg=${encodeURIComponent(msg ?? "")}${hash}`);
  redirect(`${PATH}?saved=${encodeURIComponent(summary)}${hash}`);
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/**
 * Toutes les cases d'un coup : leurs probabilités doivent toujours faire 100 % ensemble. L'écriture est faite par
 * `fn_admin_save_wheel_segments` (une transaction : si une case est refusée, rien n'est écrit ; la base revalide les règles).
 */
async function saveSegments(fd: FormData): Promise<never> {
  const action = "wheel.segments.update";
  const summary = "Cases de la roue";
  const db = getSupabaseAdmin();

  const [segRes, assetRes] = await Promise.all([db.from("wheel_segments").select("*"), db.from("supported_assets").select("symbol")]);
  const loadError = segRes.error?.message ?? assetRes.error?.message;
  if (loadError) done("error", "cases", summary, `Lecture impossible : ${loadError}`);

  const before = new Map(((segRes.data ?? []) as StoredSegment[]).map((s) => [s.id, s]));
  const { rows, errors } = parseSegmentsForm(fd, new Set(((assetRes.data ?? []) as { symbol: string }[]).map((a) => a.symbol)));

  const changes: AuditChange[] = [];
  for (const r of rows) {
    if (r.id === null) { changes.push({ field: `Nouvelle case « ${r.label} »`, before: null, after: describePayload(r) }); continue; }
    const b = before.get(r.id);
    if (!b) { errors.push(`Case « ${r.label} » introuvable (id ${r.id}) : rafraîchis la page.`); continue; }
    const was = {
      label: b.label, reward_type: b.reward_type, asset_symbol: b.asset_symbol, reward_amount: Number(b.reward_amount) || 0,
      free_spins_reward: Number(b.free_spins_reward) || 0, probability_pct: round4(Number(b.probability) * 100),
      color: (b.color ?? "").toUpperCase(), is_active: !!b.is_active
    };
    const now = {
      label: r.label, reward_type: r.reward_type, asset_symbol: r.asset_symbol, reward_amount: r.reward_amount,
      free_spins_reward: r.free_spins_reward, probability_pct: round4(r.probability * 100), color: r.color, is_active: r.is_active
    };
    for (const d of diffFields(was, now)) changes.push({ ...d, field: `${b.label} · ${d.field}` });
  }

  if (errors.length) {
    await logAdminAction({ action, summary: `${summary} refusé`, target: "wheel_segments", changes, status: "error", errorMessage: errors.join(" | ") });
    done("error", "cases", summary, errors.join(" "));
  }
  if (changes.length === 0) done("saved", "cases", `${summary} (aucun changement)`);

  const gate = await gateForm("advanced.update", fd, "Modifier les cases de la roue");
  if (gate.kind !== "proceed") gateRedirect(PATH, gate);

  const { data, error } = await db.rpc("fn_admin_save_wheel_segments", { p_rows: rows });
  const res = data as { success?: boolean; error?: string } | null;
  const failure = error?.message ?? (res?.success ? null : res?.error ?? "Réponse inattendue de la base.");
  await logAdminAction({ action, summary, target: "wheel_segments", changes, status: failure ? "error" : "success", errorMessage: failure ?? undefined });
  if (failure) done("error", "cases", summary, failure);
  done("saved", "cases", summary);
}

/** Prix du tour, tours gratuits, bonus de série, activation et messages affichés aux joueurs. */
async function saveConfig(fd: FormData): Promise<never> {
  const action = "wheel.config.update";
  const summary = "Réglages de la roue";
  const db = getSupabaseAdmin();

  const [cfgRes, assetRes] = await Promise.all([
    db.from("wheel_config").select("*").eq("id", 1).maybeSingle(),
    db.from("supported_assets").select("symbol, is_active")
  ]);
  const before = cfgRes.data as Record<string, any> | null;
  if (cfgRes.error || assetRes.error || !before) done("error", "prix", summary, cfgRes.error?.message ?? assetRes.error?.message ?? "Configuration de la roue introuvable (wheel_config#1).");

  const selectable = new Set(((assetRes.data ?? []) as { symbol: string; is_active: boolean }[]).filter((a) => a.is_active).map((a) => a.symbol));
  selectable.add(String(before!.paid_spin_cost_asset)); // la devise actuelle reste valable même si elle a été désactivée depuis
  const { patch, messages, errors } = parseConfigForm(fd, selectable);

  if (!patch || !messages) {
    await logAdminAction({ action, summary: `${summary} refusé`, target: "wheel_config#1", status: "error", errorMessage: errors.join(" | ") });
    done("error", "prix", summary, errors.join(" "));
  }

  const oldMessages = (before!.messages ?? {}) as Record<string, unknown>;
  const changes: AuditChange[] = [
    ...diffFields(before, patch!),
    ...MESSAGE_FIELDS.flatMap((f) => diffFields({ [f.key]: oldMessages[f.key] }, { [f.key]: messages![f.key] }).map((d) => ({ ...d, field: `message · ${d.field}` })))
  ];
  if (changes.length === 0) done("saved", "prix", `${summary} (aucun changement)`);

  const gate = await gateForm("advanced.update", fd, "Modifier les réglages de la roue");
  if (gate.kind !== "proceed") gateRedirect(PATH, gate);

  // Les autres clés du champ messages (s'il y en a) sont conservées.
  const { error } = await db.from("wheel_config").update({ ...patch!, messages: { ...oldMessages, ...messages! }, updated_at: new Date().toISOString() }).eq("id", 1);
  await logAdminAction({ action, summary, target: "wheel_config#1", changes, status: error ? "error" : "success", errorMessage: error?.message });
  if (error) done("error", "prix", summary, error.message);
  done("saved", "prix", summary);
}

/**
 * Supprime une case créée par erreur. Refusée si la case est en jeu ou a déjà été tirée : on retire alors la case de la roue
 * (elle garde son historique). La base applique la même règle (trigger wheel_segments_protect_history).
 */
async function deleteSegment(fd: FormData): Promise<never> {
  const action = "wheel.segment.delete";
  const summary = "Suppression d'une case de la roue";
  const id = Number(String(fd.get("delete_id") ?? ""));
  if (!Number.isInteger(id) || id <= 0) done("error", "cases", summary, "Case invalide : rafraîchis la page.");

  const db = getSupabaseAdmin();
  const [segRes, spinRes] = await Promise.all([
    db.from("wheel_segments").select("id, label, is_active").eq("id", id).maybeSingle(),
    db.from("wheel_spins").select("id", { count: "exact", head: true }).eq("segment_id", id)
  ]);
  const seg = segRes.data as { id: number; label: string; is_active: boolean } | null;
  if (segRes.error || spinRes.error || !seg) done("error", "cases", summary, segRes.error?.message ?? spinRes.error?.message ?? "Case introuvable : rafraîchis la page.");
  if (seg!.is_active) done("error", "cases", summary, `La case « ${seg!.label} » est en jeu : retire-la de la roue (décoche « En jeu »), enregistre, puis supprime-la.`);
  if ((spinRes.count ?? 0) > 0) done("error", "cases", summary, `La case « ${seg!.label} » a déjà été tirée ${spinRes.count} fois : elle reste dans l'historique, retirée de la roue.`);

  const gate = await gateForm("advanced.update", fd, `Supprimer la case « ${seg!.label} » de la roue`);
  if (gate.kind !== "proceed") gateRedirect(PATH, gate);

  const { error } = await db.from("wheel_segments").delete().eq("id", id);
  await logAdminAction({ action, summary: `${summary} « ${seg!.label} »`, target: `wheel_segments#${id}`, changes: [{ field: "case", before: seg!.label, after: null }], status: error ? "error" : "success", errorMessage: error?.message });
  if (error) done("error", "cases", summary, error.message);
  done("saved", "cases", `Case « ${seg!.label} » supprimée`);
}

/**
 * Point d'entrée unique des formulaires de la page « Réglage de la roue ». C'est aussi ce que rejoue la double validation
 * (via `updateAdvanced`, type « advanced.update »).
 */
export async function updateWheelSettings(formData: FormData) {
  assertCanWrite();
  if (formData.get("delete_id")) return deleteSegment(formData);
  const kind = String(formData.get("kind") ?? "");
  if (kind === "wheel_segments") return saveSegments(formData);
  if (kind === "wheel_config") return saveConfig(formData);
  return done("error", "", "Réglage de la roue", "Type de réglage inconnu.");
}
