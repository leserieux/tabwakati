import { ensureRoleGrants } from "@/core/auth/role-grants";
import { getSupabaseAdmin, q } from "@/core/db/data";
import { can } from "@/core/auth/session";
import { ROLE_LABELS } from "@/core/auth/permissions";
import { currentGrants } from "@/core/auth/role-grants";
import { formatDateTime } from "@/core/format";
import { Empty, ErrorNote, PageHeader, Pill, Section, TableWrap, Td, Th } from "@/components/ui";
import { countActiveSessions } from "@/core/auth/sessions";
import { createAdmin, setAdminActive, resetAdminPassword, revokeAdminSessions } from "./actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PERMISSION_LABELS: Record<string, string> = {
  "dashboard.read": "Voir le tableau de bord",
  "users.read": "Voir les clients",
  "users.notes": "Écrire des notes sur un client",
  "users.freeze": "Geler ou rouvrir un compte",
  "users.limits": "Modifier les limites d'un client",
  "finance.read": "Voir la trésorerie, les produits et les revenus",
  "finance.write": "Ajuster un solde, traiter les dépôts",
  "withdrawals.review": "Examiner les retraits",
  "kyc.review": "Examiner les vérifications d'identité",
  "risk.manage": "Gérer les drapeaux de risque",
  "tasks.manage": "Gérer les tâches",
  "push.send": "Envoyer des notifications",
  "audit.read": "Lire le journal d'audit",
  "exports.run": "Exporter des données (CSV)",
  "alerts.read": "Voir les alertes",
  "alerts.handle": "Traiter les alertes",
  "approvals.decide": "Valider ou refuser les demandes sensibles",
  "admins.manage": "Gérer les administrateurs",
  "settings.manage": "Modifier les réglages"
};
const MATRIX_ROLES = ["finance", "risk", "support", "viewer"];

type Admin = { username: string; display_name: string | null; role: string; is_active: boolean; last_login_at: string | null; locked_until: string | null; created_by: string | null; created_at: string };

export default async function AdminsPage({ searchParams }: { searchParams?: { saved?: string; error?: string } }) {
  await ensureRoleGrants();
  if (!can("admins.manage")) {
    return (
      <div>
        <PageHeader title="Administrateurs" />
        <Empty text="Cette page est réservée aux super-administrateurs." />
      </div>
    );
  }
  const res = await q<Admin>(getSupabaseAdmin().from("admin_users").select("username, display_name, role, is_active, last_login_at, locked_until, created_by, created_at").order("created_at"));
  const grants = currentGrants();
  const sessions = await countActiveSessions().catch(() => ({} as Record<string, number>));

  return (
    <div>
      <PageHeader title="Administrateurs" subtitle="Un compte par personne, un rôle par compte. Chaque action du journal d'audit est rattachée à son auteur." updatedAt={formatDateTime(new Date())} />
      {searchParams?.saved && <div className="wk-alert-ok">{searchParams.saved}</div>}
      <ErrorNote text={searchParams?.error || res.error} />

      <Section title="Comptes" hint="Après avoir créé les comptes nominatifs, mets ADMIN_LEGACY_LOGIN=off sur Vercel pour couper l'ancien mot de passe partagé.">
        {res.rows.length === 0 ? <Empty text="Aucun compte nominatif : l'ancien mot de passe partagé est toujours le seul accès." /> : (
          <TableWrap>
            <thead><tr><Th>Identifiant</Th><Th>Rôle</Th><Th>État</Th><Th hideSm>Dernière connexion</Th><Th hideSm>Sessions actives</Th><Th>Actions</Th></tr></thead>
            <tbody>
              {res.rows.map((a) => {
                const locked = a.locked_until && new Date(a.locked_until).getTime() > Date.now();
                return (
                  <tr key={a.username}>
                    <Td label="Identifiant">{a.username}</Td>
                    <Td label="Rôle">{ROLE_LABELS[a.role] ?? a.role}</Td>
                    <Td label="État"><Pill tone={!a.is_active ? "bad" : locked ? "warn" : "ok"}>{!a.is_active ? "Désactivé" : locked ? "Verrouillé" : "Actif"}</Pill></Td>
                    <Td hideSm label="Dernière connexion">{a.last_login_at ? formatDateTime(new Date(a.last_login_at)) : "Jamais"}</Td>
                    <Td hideSm label="Sessions actives">{sessions[a.username] ?? 0}</Td>
                    <Td label="Actions">
                      <form action={revokeAdminSessions} style={{ display: "inline", marginRight: 8 }}>
                        <input type="hidden" name="username" value={a.username} />
                        <button type="submit" className="wk-submit-sm">Déconnecter partout</button>
                      </form>
                      <form action={setAdminActive} style={{ display: "inline" }}>
                        <input type="hidden" name="username" value={a.username} />
                        <input type="hidden" name="active" value={a.is_active ? "false" : "true"} />
                        <button type="submit" className="wk-submit-sm">{a.is_active ? "Désactiver" : "Réactiver"}</button>
                      </form>
                      <form action={resetAdminPassword} style={{ display: "inline-flex", gap: 6, marginLeft: 8 }}>
                        <input type="hidden" name="username" value={a.username} />
                        <input type="password" name="password" className="wk-input" placeholder="Nouveau mot de passe" autoComplete="new-password" style={{ width: 170 }} />
                        <button type="submit" className="wk-submit-sm">Réinitialiser</button>
                      </form>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        )}
      </Section>

      <Section title="Nouveau compte">
        <form action={createAdmin} className="wk-panel" style={{ display: "grid", gap: 8, maxWidth: 420 }}>
          <label className="wk-label" htmlFor="ad-user">Identifiant</label>
          <input id="ad-user" name="username" className="wk-input" placeholder="ex : aicha" autoComplete="off" />
          <label className="wk-label" htmlFor="ad-name">Nom affiché (optionnel)</label>
          <input id="ad-name" name="display_name" className="wk-input" />
          <label className="wk-label" htmlFor="ad-role">Rôle</label>
          <select id="ad-role" name="role" className="wk-input" defaultValue="viewer">
            <option value="viewer">Lecture seule</option>
            <option value="support">Support</option>
            <option value="finance">Finance</option>
            <option value="risk">Risque &amp; conformité</option>
            <option value="super_admin">Super-admin</option>
          </select>
          <label className="wk-label" htmlFor="ad-pass">Mot de passe initial (12 caractères min., lettres et chiffres)</label>
          <input id="ad-pass" name="password" type="password" className="wk-input" autoComplete="new-password" />
          <button type="submit" className="wk-submit-sm">Créer le compte</button>
        </form>
      </Section>

      <div id="droits" />
      <Section title="Droits par rôle" hint="Lus dans la table admin_role_permissions de la base : ce sont les droits réellement appliqués, et non une copie dans le code. Le super-administrateur a tous les droits. Pour changer un droit, modifie cette table dans Supabase ; le changement s'applique en moins d'une minute, sans redéploiement. Si la base ne peut pas être lue, tous les rôles sauf super-administrateur sont bloqués.">
        <TableWrap>
          <thead><tr><Th>Droit</Th>{MATRIX_ROLES.map((r) => <Th key={r}>{ROLE_LABELS[r] ?? r}</Th>)}</tr></thead>
          <tbody>
            {Object.entries(PERMISSION_LABELS).map(([perm, label]) => (
              <tr key={perm}>
                <Td label="Droit">{label}<div className="wk-asset-sub">{perm}</div></Td>
                {MATRIX_ROLES.map((r) => {
                  const has = (grants[r] ?? []).includes(perm) || (grants[r] ?? []).includes("*");
                  return <Td key={r} label={ROLE_LABELS[r] ?? r}>{has ? <Pill tone="ok">Oui</Pill> : <span className="wk-asset-sub">—</span>}</Td>;
                })}
              </tr>
            ))}
          </tbody>
        </TableWrap>
        {Object.keys(grants).length === 0 && <div className="wk-alert-bad">Les droits n'ont pas pu être lus dans la base : les rôles autres que super-administrateur sont bloqués.</div>}
      </Section>
    </div>
  );
}
