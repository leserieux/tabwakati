import { getSupabaseAdmin } from "@/core/db/supabase";
import { canAccess } from "@/core/auth/page-access";
import type { BadgeKey } from "@/core/nav-config";

/** Dépôts « en attente » depuis plus d'une heure : même règle que `isStuck` (modules/operations/deposit-review.ts). */
const STUCK_MINUTES = 60;

/**
 * Compteurs du menu. Uniquement des chiffres fiables : alertes actives (même requête que le bandeau d'alertes)
 * et dépôts bloqués. Silencieux en cas d'erreur (le menu s'affiche sans pastille, jamais avec un faux chiffre).
 * Calculé au chargement complet de la page ; le menu ne se rafraîchit pas à chaque navigation interne.
 */
export async function loadNavBadges(role: string | null): Promise<Partial<Record<BadgeKey, number>>> {
  const out: Partial<Record<BadgeKey, number>> = {};
  try {
    const db = getSupabaseAdmin();
    const jobs: Promise<void>[] = [];
    if (canAccess(role, "/dashboard/alerts")) {
      jobs.push((async () => {
        const { count, error } = await db.from("admin_alerts").select("id", { count: "exact", head: true }).in("status", ["open", "acknowledged"]);
        if (!error && typeof count === "number") out.alerts = count;
      })());
    }
    if (canAccess(role, "/dashboard/deposits")) {
      jobs.push((async () => {
        const before = new Date(Date.now() - STUCK_MINUTES * 60_000).toISOString();
        const { count, error } = await db.from("transactions").select("id", { count: "exact", head: true }).eq("type", "deposit").in("status", ["pending", "processing"]).lt("created_at", before);
        if (!error && typeof count === "number") out.deposits = count;
      })());
    }
    await Promise.all(jobs);
  } catch {
    return {};
  }
  return out;
}
