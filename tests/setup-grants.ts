import { setRoleGrants } from "@/core/auth/role-grants";

/**
 * Les droits des rôles viennent de la table `admin_role_permissions` en production. Les tests n'ont pas de base :
 * ce jeu de droits reproduit son contenu pour vérifier le reste du code (menus, accès aux pages, actions).
 */
export const GRANTS_FIXTURE = {
  finance: ["dashboard.read", "users.read", "finance.read", "finance.write", "withdrawals.review", "audit.read", "exports.run", "alerts.read", "alerts.handle"],
  risk: ["dashboard.read", "users.read", "users.notes", "users.freeze", "users.limits", "risk.manage", "kyc.review", "withdrawals.review", "audit.read", "exports.run", "alerts.read", "alerts.handle"],
  support: ["dashboard.read", "users.read", "users.notes", "tasks.manage", "push.send"],
  viewer: ["dashboard.read", "users.read", "finance.read"],
  super_admin: ["*"]
} as const;

setRoleGrants(Object.fromEntries(Object.entries(GRANTS_FIXTURE).map(([k, v]) => [k, [...v]])), { pinned: true });
