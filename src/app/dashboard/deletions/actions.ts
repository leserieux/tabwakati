"use server";

import { assertCanWrite } from "@/core/auth/session";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSupabaseAdmin } from "@/core/db/data";
import { logAdminAction } from "@/core/audit";
import { MIN_REASON, MAX_REASON } from "@/core/approvals/policy";

const PATH = "/dashboard/deletions";
const back = (kind: "saved" | "error", msg: string): never => redirect(`${PATH}?${kind}=1&msg=${encodeURIComponent(msg)}`);
const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

/**
 * Clôt une demande de suppression de compte dans la console : « traitée » (le compte a été supprimé à la main) ou
 * « annulée » (la suppression n'aura pas lieu). Cette action ne supprime rien : elle enregistre la décision.
 */
export async function resolveDeletion(fd: FormData) {
  assertCanWrite();
  const id = Number(str(fd, "id"));
  const decision = str(fd, "decision");
  const reason = str(fd, "reason");
  if (!Number.isInteger(id)) back("error", "Demande introuvable.");
  if (decision !== "completed" && decision !== "cancelled") back("error", "Décision inconnue.");
  if (reason.length < MIN_REASON) back("error", `Motif obligatoire (${MIN_REASON} caractères minimum).`);
  if (reason.length > MAX_REASON) back("error", `Motif trop long (${MAX_REASON} caractères maximum).`);

  const db = getSupabaseAdmin();
  const { data: before } = await db.from("account_deletion_requests").select("id, user_id, status, scheduled_for").eq("id", id).maybeSingle();
  if (!before) back("error", "Demande introuvable.");
  if (before!.status !== "pending") back("error", "Cette demande est déjà clôturée.");

  const resolvedAt = new Date().toISOString();
  const { error } = await db.from("account_deletion_requests").update({ status: decision, resolved_at: resolvedAt }).eq("id", id).eq("status", "pending");

  await logAdminAction({
    action: `account_deletion.${decision}`,
    summary: `Demande de suppression #${id} ${decision === "completed" ? "traitée" : "annulée"} — ${reason}`,
    target: `account_deletion_requests#${id}`,
    changes: [
      { field: "status", before: before!.status, after: decision },
      { field: "resolved_at", before: null, after: resolvedAt }
    ],
    status: error ? "error" : "success",
    errorMessage: error?.message
  });
  revalidatePath(PATH);
  if (error) back("error", error.message);
  back("saved", decision === "completed" ? `Demande #${id} marquée comme traitée.` : `Demande #${id} annulée.`);
}
