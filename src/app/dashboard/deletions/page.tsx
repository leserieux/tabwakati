import React from "react";
import { getSupabaseAdmin, q } from "@/core/db/data";
import { formatDateTime, formatNumber, formatUsd, shortId } from "@/core/format";
import { PageHeader, Section, TableWrap, Th, Td, Pill, Empty, ErrorNote } from "@/components/ui";
import { resolveDeletion } from "./actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const DAY = 24 * 3600 * 1000;

type Req = { id: number; user_id: string; reason: string | null; status: string; requested_at: string; scheduled_for: string | null; resolved_at: string | null };

const STATUS: Record<string, { label: string; tone: "ok" | "warn" | "info" | "bad" }> = {
  pending: { label: "En attente", tone: "warn" },
  completed: { label: "Traitée", tone: "ok" },
  cancelled: { label: "Annulée", tone: "info" }
};

function dueLabel(iso: string | null, now: number): { text: string; tone: "ok" | "warn" | "bad" | "info" } {
  if (!iso) return { text: "Date non définie", tone: "info" };
  const days = Math.ceil((new Date(iso).getTime() - now) / DAY);
  if (days < 0) return { text: `En retard de ${-days} j`, tone: "bad" };
  if (days === 0) return { text: "À traiter aujourd'hui", tone: "warn" };
  return { text: `Dans ${days} j`, tone: days <= 7 ? "warn" : "info" };
}

export default async function DeletionsPage({ searchParams }: { searchParams: { saved?: string; error?: string; msg?: string } }) {
  const db = getSupabaseAdmin();
  const now = Date.now();
  const reqs = await q<Req>(db.from("account_deletion_requests").select("id, user_id, reason, status, requested_at, scheduled_for, resolved_at").order("requested_at", { ascending: false }).limit(200));
  const pending = reqs.rows.filter((r) => r.status === "pending");
  const history = reqs.rows.filter((r) => r.status !== "pending");
  const ids = [...new Set(reqs.rows.map((r) => r.user_id))];

  const [users, loans, scoreLoans, futures] = ids.length
    ? await Promise.all([
        q<any>(db.from("admin_users_overview").select("id, username, email, portfolio_value_usd, assets_with_balance, active_stakes, total_staked_usd").in("id", ids)),
        q<any>(db.from("loans").select("user_id").eq("status", "active").in("user_id", ids)),
        q<any>(db.from("score_loans").select("user_id").neq("status", "repaid").in("user_id", ids)),
        q<any>(db.from("futures_positions").select("user_id").eq("status", "open").in("user_id", ids))
      ])
    : [{ rows: [] as any[], error: null }, { rows: [] as any[], error: null }, { rows: [] as any[], error: null }, { rows: [] as any[], error: null }];
  const userOf = new Map<string, any>(users.rows.map((u: any) => [u.id, u]));
  const count = (rows: any[], id: string) => rows.filter((r) => r.user_id === id).length;

  const overdue = pending.filter((r) => r.scheduled_for && new Date(r.scheduled_for).getTime() < now).length;
  const soon = pending.filter((r) => r.scheduled_for && new Date(r.scheduled_for).getTime() - now <= 7 * DAY && new Date(r.scheduled_for).getTime() >= now).length;
  const errors = [reqs.error, users.error, loans.error, scoreLoans.error, futures.error].filter(Boolean).join(" · ");

  return (
    <div>
      <PageHeader title="Suppressions de compte" subtitle="Les utilisateurs peuvent demander la suppression de leur compte depuis l'application. Ici tu vois les demandes, ce qui bloque (solde, prêts, positions) et tu notes la décision." updatedAt={formatDateTime(new Date())} />
      {searchParams.saved && <div className="wk-alert-ok">{searchParams.msg || "Enregistré."}</div>}
      {searchParams.error && <div className="wk-alert-bad">{searchParams.msg || "Échec de l'enregistrement."}</div>}
      <ErrorNote text={errors ? `Certaines données sont indisponibles : ${errors}` : null} />

      <div className="wk-alert-warn">
        Aucune tâche automatique ne supprime les comptes : à la date prévue, rien ne se passe tout seul. La suppression doit être faite à la main (Supabase › Authentication, après avoir réglé le solde, les prêts et les positions), puis la demande marquée « Traitée » ici. Une demande en retard veut dire que la promesse faite à l'utilisateur n'est pas tenue.
      </div>

      <div className="wk-strip">
        <div className="wk-strip-item"><div className="wk-strip-label">En attente</div><div className="wk-strip-value">{pending.length}</div><div className="wk-strip-sub">demandes à traiter</div></div>
        <div className="wk-strip-item"><div className="wk-strip-label">Dans les 7 jours</div><div className="wk-strip-value">{soon}</div><div className="wk-strip-sub">échéance proche</div></div>
        <div className="wk-strip-item"><div className="wk-strip-label">En retard</div><div className="wk-strip-value">{overdue}</div><div className="wk-strip-sub">échéance dépassée</div></div>
      </div>

      <Section title="Demandes en attente" hint="La date prévue est celle annoncée à l'utilisateur lors de sa demande.">
        {pending.length === 0 ? <Empty text="Aucune demande en attente." /> : (
          <TableWrap>
            <thead><tr><Th>Utilisateur</Th><Th hideSm>Motif donné</Th><Th>Échéance</Th><Th>À régler avant</Th><Th>Décision</Th></tr></thead>
            <tbody>
              {pending.map((r) => {
                const u = userOf.get(r.user_id);
                const due = dueLabel(r.scheduled_for, now);
                const blockers: string[] = [];
                if (u && Number(u.portfolio_value_usd) > 0) blockers.push(`Solde ≈ ${formatUsd(Number(u.portfolio_value_usd))} sur ${u.assets_with_balance} actif${u.assets_with_balance > 1 ? "s" : ""}`);
                if (u && Number(u.active_stakes) > 0) blockers.push(`${u.active_stakes} stake${u.active_stakes > 1 ? "s" : ""} actif${u.active_stakes > 1 ? "s" : ""} (≈ ${formatUsd(Number(u.total_staked_usd) || 0)})`);
                const nl = count(loans.rows, r.user_id), ns = count(scoreLoans.rows, r.user_id), nf = count(futures.rows, r.user_id);
                if (nl) blockers.push(`${nl} prêt${nl > 1 ? "s" : ""} garanti${nl > 1 ? "s" : ""} en cours`);
                if (ns) blockers.push(`${ns} prêt${ns > 1 ? "s" : ""} sur score en cours`);
                if (nf) blockers.push(`${nf} position${nf > 1 ? "s" : ""} futures ouverte${nf > 1 ? "s" : ""}`);
                const f = `f-del-${r.id}`;
                return (
                  <tr key={r.id}>
                    <Td label="Utilisateur">
                      <a className="wk-link" href={`/dashboard/users/${r.user_id}`}>{u?.username || u?.email || shortId(r.user_id)}</a>
                      <div className="wk-asset-sub">Demandée le {formatDateTime(new Date(r.requested_at))}</div>
                    </Td>
                    <Td hideSm label="Motif donné">{r.reason ? r.reason : <span className="wk-asset-sub">aucun</span>}</Td>
                    <Td label="Échéance">
                      <Pill tone={due.tone}>{due.text}</Pill>
                      {r.scheduled_for && <div className="wk-asset-sub">{formatDateTime(new Date(r.scheduled_for))}</div>}
                    </Td>
                    <Td label="À régler avant">
                      {blockers.length === 0 ? <Pill tone="ok">Rien de bloquant</Pill> : (
                        <ul style={{ margin: 0, paddingLeft: 16, fontSize: 13, lineHeight: 1.4 }}>{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
                      )}
                    </Td>
                    <Td label="Décision">
                      <form id={f} action={resolveDeletion}><input type="hidden" name="id" value={r.id} /></form>
                      <input form={f} name="reason" required minLength={5} maxLength={300} autoComplete="off" placeholder="Motif (obligatoire)" aria-label="Motif" className="wk-input-sm" style={{ width: 190, textAlign: "left", marginBottom: 6 }} />
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        <button form={f} type="submit" name="decision" value="completed" className="wk-submit-sm">Marquer traitée</button>
                        <button form={f} type="submit" name="decision" value="cancelled" className="wk-btn">Annuler la demande</button>
                      </div>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        )}
      </Section>

      <Section title="Historique" hint="Demandes déjà clôturées (traitées ou annulées, y compris par l'utilisateur lui-même).">
        {history.length === 0 ? <Empty text="Aucune demande clôturée." /> : (
          <TableWrap>
            <thead><tr><Th>Utilisateur</Th><Th>Demandée le</Th><Th>Statut</Th><Th hideSm>Clôturée le</Th></tr></thead>
            <tbody>
              {history.map((r) => {
                const u = userOf.get(r.user_id);
                const st = STATUS[r.status] ?? { label: r.status, tone: "info" as const };
                return (
                  <tr key={r.id}>
                    <Td label="Utilisateur"><a className="wk-link" href={`/dashboard/users/${r.user_id}`}>{u?.username || u?.email || shortId(r.user_id)}</a></Td>
                    <Td label="Demandée le">{formatDateTime(new Date(r.requested_at))}</Td>
                    <Td label="Statut"><Pill tone={st.tone}>{st.label}</Pill></Td>
                    <Td hideSm label="Clôturée le">{r.resolved_at ? formatDateTime(new Date(r.resolved_at)) : "—"}</Td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        )}
      </Section>
    </div>
  );
}
