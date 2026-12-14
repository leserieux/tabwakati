/** Rôles admin et permissions. Les droits de chaque rôle viennent de la table admin_role_permissions (voir role-grants.ts). */
import { currentGrants } from "@/core/auth/role-grants";

export type Permission =
  | "dashboard.read" | "users.read" | "users.notes" | "users.freeze" | "users.limits"
  | "finance.read" | "finance.write" | "withdrawals.review" | "kyc.review" | "risk.manage"
  | "tasks.manage" | "push.send" | "audit.read" | "admins.manage" | "exports.run" | "settings.manage" | "approvals.decide" | "alerts.read" | "alerts.handle";

export const ROLE_LABELS: Record<string, string> = {
  super_admin: "Super-admin",
  admin: "Super-admin (ancien accès)",
  finance: "Finance",
  support: "Support",
  risk: "Risque & conformité",
  viewer: "Lecture seule"
};

/** Super-admin ou ancien accès « admin » (mot de passe partagé) : tout est permis. */
export function isSuperAdmin(role: string | null | undefined): boolean {
  return role === "admin" || role === "super_admin";
}

/**
 * `granted` : permissions déjà connues du rôle (composants client, qui ne peuvent pas lire la base). Sans lui, on lit les
 * droits chargés depuis la base (ensureRoleGrants). Rien de chargé = rien d'autorisé, hors super-admin.
 */
export function hasPermission(role: string | null | undefined, permission: Permission, granted?: readonly string[]): boolean {
  if (!role) return false;
  if (isSuperAdmin(role)) return true;
  const list = granted ?? currentGrants()[role] ?? [];
  return list.includes(permission) || list.includes("*");
}
