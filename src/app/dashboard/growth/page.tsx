import React from "react";
import { getSupabaseAdmin, q } from "@/core/db/data";
import { formatNumber, formatDateTime, formatUsd } from "@/core/format";
import { PageHeader, Section, TableWrap, Th, Td, Pill, Empty, ErrorNote } from "@/components/ui";
import { Field, TextField, Toggle, SettingsCard, SettingsMessages } from "@/components/settings-form";
import { updateGrowth } from "./actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type SP = { saved?: string; error?: string; msg?: string; pending?: string };

const DAY = 24 * 3600 * 1000;
const dayKey = (iso: string) => iso.slice(0, 10);
const fmt = (n: unknown, max = 2) => (typeof n === "number" && Number.isFinite(n) ? formatNumber(n, max) : "—");

const STATUS_LABEL: Record<string, { label: string; tone: "ok" | "warn" | "info" | "bad" }> = {
  completed: { label: "Terminé", tone: "ok" },
  expired: { label: "Expiré", tone: "info" },
  pending_post: { label: "À publier", tone: "warn" },
  posted: { label: "En cours", tone: "warn" },
  open: { label: "En cours", tone: "warn" },
  failed: { label: "Échec", tone: "bad" },
  cancelled: { label: "Annulé", tone: "info" }
};
const KIND_LABEL: Record<string, string> = { asset: "Jetons", spins: "Tours de roue" };

export default async function GrowthPage({ searchParams }: { searchParams: SP }) {
  const db = getSupabaseAdmin();
  const since = new Date(Date.now() - 7 * DAY).toISOString();
  const [cfg, growth, promos, drops, claims, daily, price] = await Promise.all([
    q<any>(db.from("channel_drop_config").select("*").eq("id", 1).limit(1)),
    q<any>(db.from("growth_config").select("*").eq("id", 1).limit(1)),
    q<any>(db.from("bot_promos").select("key, emoji, sort, active, title_fr, body_fr, cta_kind, last_posted_at").order("sort")),
    q<any>(db.from("channel_drops").select("id, kind, asset, amount, spins, winners, claimed, source, status, created_at, posted_at, expires_at").order("created_at", { ascending: false }).limit(25)),
    q<any>(db.from("channel_drop_claims").select("created_at, amount, spins").gte("created_at", since).limit(5000)),
    q<any>(db.from("growth_daily").select("day, channel_subscribers, links_total, new_links").order("day", { ascending: false }).limit(8)),
    q<any>(db.from("asset_prices").select("price_usd").eq("asset_symbol", "WAKATI").limit(1))
  ]);

  const c = cfg.rows[0], g = growth.rows[0];
  const wakatiUsd = Number(price.rows[0]?.price_usd) || 0;
  const usd = (w: number) => (wakatiUsd > 0 ? formatUsd(w * wakatiUsd) : null);
  const loadErrors = [cfg, growth, promos, drops, claims, daily].map((r) => r.error).filter(Boolean);

  // Dépenses : réclamées (réellement versées) et réservées (drops lancés aujourd'hui = montant × gagnants).
  const todayKey = new Date().toISOString().slice(0, 10);
  const claimedByDay = new Map<string, { w: number; spins: number; n: number }>();
  for (const r of claims.rows) {
    const k = dayKey(r.created_at);
    const e = claimedByDay.get(k) ?? { w: 0, spins: 0, n: 0 };
    e.w += Number(r.amount) || 0; e.spins += Number(r.spins) || 0; e.n += 1;
    claimedByDay.set(k, e);
  }
  const dropsByDay = new Map<string, number>();
  for (const d of drops.rows) dropsByDay.set(dayKey(d.created_at), (dropsByDay.get(dayKey(d.created_at)) ?? 0) + 1);
  const reservedToday = drops.rows
    .filter((d) => dayKey(d.created_at) === todayKey && d.kind === "asset")
    .reduce((s, d) => s + (Number(d.amount) || 0) * (Number(d.winners) || 0), 0);
  const claimedToday = claimedByDay.get(todayKey)?.w ?? 0;
  const claimed7d = [...claimedByDay.values()].reduce((s, e) => s + e.w, 0);
  const days: string[] = [];
  for (let i = 0; i < 7; i++) days.push(new Date(Date.now() - i * DAY).toISOString().slice(0, 10));

  const maxPerDay = c ? Number(c.drops_per_day) * Number(c.amount_max) * Number(c.winners_max) : 0;
  const subs = daily.rows[0]?.channel_subscribers;
  const subs7 = daily.rows[7]?.channel_subscribers;

  return (
    <div>
      <PageHeader title="Distribution & croissance" subtitle="Tout ce qui fait sortir du WAKATI vers les utilisateurs depuis Telegram, et ce qui publie des preuves et des relances. Chaque modification demande un motif, passe par la double validation si elle est activée, et est écrite dans le journal d'audit." />
      <SettingsMessages searchParams={searchParams} />
      <ErrorNote text={loadErrors.length ? `Certaines données n'ont pas pu être lues : ${loadErrors.join(" · ")}` : null} />

      {c && (
        <div className="wk-strip">
          <div className="wk-strip-item">
            <div className="wk-strip-label">Distribution automatique</div>
            <div className="wk-strip-value">{c.auto_enabled ? "Active" : "Coupée"}</div>
            <div className="wk-strip-sub">{c.drops_per_day} drops par jour, de {c.window_start_hour} h à {c.window_end_hour} h UTC</div>
          </div>
          <div className="wk-strip-item">
            <div className="wk-strip-label">Réservé aujourd'hui</div>
            <div className="wk-strip-value">{fmt(reservedToday, 0)} WAKATI</div>
            <div className="wk-strip-sub">sur un budget de {fmt(Number(c.daily_budget_wakati), 0)}{usd(reservedToday) ? ` · ≈ ${usd(reservedToday)}` : ""}</div>
          </div>
          <div className="wk-strip-item">
            <div className="wk-strip-label">Réclamé aujourd'hui</div>
            <div className="wk-strip-value">{fmt(claimedToday, 0)} WAKATI</div>
            <div className="wk-strip-sub">7 jours : {fmt(claimed7d, 0)}{usd(claimed7d) ? ` · ≈ ${usd(claimed7d)}` : ""}</div>
          </div>
          <div className="wk-strip-item">
            <div className="wk-strip-label">Abonnés du canal</div>
            <div className="wk-strip-value">{fmt(subs, 0)}</div>
            <div className="wk-strip-sub">{typeof subs === "number" && typeof subs7 === "number" ? `${subs - subs7 >= 0 ? "+" : ""}${subs - subs7} sur 7 jours` : "évolution indisponible"}</div>
          </div>
        </div>
      )}

      {c && maxPerDay > Number(c.daily_budget_wakati) && (
        <div className="wk-alert-warn">
          Avec ces réglages, la dépense maximale théorique est de {fmt(maxPerDay, 0)} WAKATI par jour ({c.drops_per_day} drops × {c.amount_max} WAKATI × {c.winners_max} gagnants), au-dessus du budget quotidien de {fmt(Number(c.daily_budget_wakati), 0)}. Baisse le montant ou le nombre de gagnants maximum si tu veux que le budget soit la vraie limite.
        </div>
      )}

      <div id="drops">
        <Section title="Drops sur le canal Telegram" hint="Le bot publie des drops : une somme de WAKATI ou des tours de roue que les premiers abonnés réclament. Ces réglages décident combien, à quelle fréquence et pour qui.">
          {c ? (
            <>
              <form action={updateGrowth} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 14 }}>
                <input type="hidden" name="kind" value="drops_auto" />
                <input type="hidden" name="auto_enabled" value={c.auto_enabled ? "0" : "1"} />
                <Pill tone={c.auto_enabled ? "ok" : "info"}>{c.auto_enabled ? "Distribution automatique active" : "Distribution automatique coupée"}</Pill>
                <input name="reason" required minLength={5} maxLength={300} autoComplete="off" placeholder="Motif (obligatoire)" aria-label="Motif" className="wk-input-sm" style={{ width: 220, textAlign: "left" }} />
                <button type="submit" className={c.auto_enabled ? "wk-btn" : "wk-submit-sm"}>{c.auto_enabled ? "Tout couper maintenant" : "Réactiver"}</button>
              </form>

              <SettingsCard title="Réglages des drops" hint="Les heures sont en UTC. Le budget quotidien est en WAKATI." updatedAt={c.updated_at ? formatDateTime(new Date(c.updated_at)) : null} action={updateGrowth} requireReason>
                <input type="hidden" name="kind" value="drops" />
                <TextField label="Canal Telegram" name="channel_username" defaultValue={c.channel_username ?? ""} hint="Sans le @." />
                <Toggle label="Distribution automatique" name="auto_enabled" defaultChecked={!!c.auto_enabled} />
                <Toggle label="Réservé aux abonnés du canal (gate)" name="gate_enabled" defaultChecked={!!c.gate_enabled} />
                <Field label="Drops par jour" name="drops_per_day" step="1" defaultValue={c.drops_per_day} />
                <Field label="Écart minimum entre deux drops (minutes)" name="min_gap_minutes" step="1" defaultValue={c.min_gap_minutes} />
                <Field label="Budget quotidien (WAKATI)" name="daily_budget_wakati" defaultValue={c.daily_budget_wakati} hint="Plafond de WAKATI distribué par jour." />
                <Field label="Montant minimum par gagnant (WAKATI)" name="amount_min" defaultValue={c.amount_min} />
                <Field label="Montant maximum par gagnant (WAKATI)" name="amount_max" defaultValue={c.amount_max} />
                <Field label="Gagnants minimum" name="winners_min" step="1" defaultValue={c.winners_min} />
                <Field label="Gagnants maximum" name="winners_max" step="1" defaultValue={c.winners_max} />
                <Field label="Durée pour réclamer (minutes)" name="claim_minutes" step="1" defaultValue={c.claim_minutes} />
                <Field label="Début de la fenêtre (heure UTC)" name="window_start_hour" step="1" defaultValue={c.window_start_hour} />
                <Field label="Fin de la fenêtre (heure UTC)" name="window_end_hour" step="1" defaultValue={c.window_end_hour} hint="De 1 à 24." />
                <Toggle label="Drops de tours de roue" name="spins_enabled" defaultChecked={!!c.spins_enabled} />
                <Field label="Chance qu'un drop soit des tours (%)" name="spins_probability_pct" step="1" defaultValue={c.spins_probability_pct} />
                <Field label="Tours minimum" name="spins_min" step="1" defaultValue={c.spins_min} />
                <Field label="Tours maximum" name="spins_max" step="1" defaultValue={c.spins_max} />
                <Toggle label="Messages promo du bot" name="promos_enabled" defaultChecked={!!c.promos_enabled} />
                <Field label="Promos par jour" name="promos_per_day" step="1" defaultValue={c.promos_per_day} />
              </SettingsCard>
            </>
          ) : <Empty text="Configuration des drops introuvable." />}
        </Section>
      </div>

      <Section title="Dépenses des 7 derniers jours" hint="« Réclamé » = ce que les utilisateurs ont réellement reçu. Les jours s'arrêtent à minuit UTC.">
        <TableWrap>
          <thead><tr><Th>Jour</Th><Th right>Drops lancés</Th><Th right>Réclamations</Th><Th right>WAKATI réclamés</Th><Th right hideSm>Valeur</Th><Th right>Tours offerts</Th></tr></thead>
          <tbody>
            {days.map((d) => {
              const e = claimedByDay.get(d);
              return (
                <tr key={d}>
                  <Td label="Jour">{d}{d === todayKey ? " (aujourd'hui)" : ""}</Td>
                  <Td right label="Drops lancés">{dropsByDay.get(d) ?? 0}</Td>
                  <Td right label="Réclamations">{e?.n ?? 0}</Td>
                  <Td right label="WAKATI réclamés">{fmt(e?.w ?? 0, 0)}</Td>
                  <Td right label="Valeur" hideSm>{usd(e?.w ?? 0) ?? "—"}</Td>
                  <Td right label="Tours offerts">{e?.spins ?? 0}</Td>
                </tr>
              );
            })}
          </tbody>
        </TableWrap>
      </Section>

      <Section title="Derniers drops" hint="Les 25 plus récents. « Gagnants » est le nombre de places ; « Réclamés » combien les ont prises.">
        {drops.rows.length === 0 ? <Empty text="Aucun drop pour l'instant." /> : (
          <TableWrap>
            <thead><tr><Th>Date</Th><Th>Type</Th><Th right>Par gagnant</Th><Th right>Gagnants</Th><Th right>Réclamés</Th><Th>Statut</Th><Th hideSm>Origine</Th></tr></thead>
            <tbody>
              {drops.rows.map((d) => {
                const st = STATUS_LABEL[d.status] ?? { label: d.status, tone: "info" as const };
                return (
                  <tr key={d.id}>
                    <Td label="Date">{formatDateTime(new Date(d.created_at))}</Td>
                    <Td label="Type">{KIND_LABEL[d.kind] ?? d.kind}</Td>
                    <Td right label="Par gagnant">{d.kind === "spins" ? `${d.spins} tour${d.spins > 1 ? "s" : ""}` : `${fmt(Number(d.amount), 0)} ${d.asset ?? "WAKATI"}`}</Td>
                    <Td right label="Gagnants">{d.winners ?? "—"}</Td>
                    <Td right label="Réclamés">{d.claimed ?? 0}</Td>
                    <Td label="Statut"><Pill tone={st.tone}>{st.label}</Pill></Td>
                    <Td hideSm label="Origine">{d.source === "auto" ? "Automatique" : d.source === "manual" ? "Manuel" : d.source}</Td>
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        )}
      </Section>

      <div id="croissance">
        <Section title="Preuves sociales et relances" hint="Messages publiés pour montrer que l'app fonctionne (gains, récaps) et relances envoyées aux utilisateurs.">
          {g ? (
            <SettingsCard title="Réglages de croissance" hint="Heures en UTC. Les montants de preuve sont dans la monnaie de référence du bot." updatedAt={g.updated_at ? formatDateTime(new Date(g.updated_at)) : null} action={updateGrowth} requireReason>
              <input type="hidden" name="kind" value="growth" />
              <Toggle label="Publier des preuves de gains" name="proof_enabled" defaultChecked={!!g.proof_enabled} />
              <Field label="Bénéfice minimum pour une preuve instantanée" name="proof_instant_min_profit" defaultValue={g.proof_instant_min_profit} />
              <Field label="Preuves instantanées maximum par jour" name="proof_max_instant_per_day" step="1" defaultValue={g.proof_max_instant_per_day} />
              <Toggle label="Récap quotidien" name="proof_recap_enabled" defaultChecked={!!g.proof_recap_enabled} />
              <Field label="Heure du récap (UTC)" name="proof_recap_hour_utc" step="1" defaultValue={g.proof_recap_hour_utc} hint="De 0 à 23." />
              <Toggle label="Relances aux utilisateurs inactifs" name="nudges_enabled" defaultChecked={!!g.nudges_enabled} />
              <Toggle label="Récap hebdomadaire" name="weekly_enabled" defaultChecked={!!g.weekly_enabled} />
            </SettingsCard>
          ) : <Empty text="Configuration de croissance introuvable." />}
        </Section>
      </div>

      <div id="promos">
        <Section title="Messages promo du bot" hint="Messages publiés à tour de rôle sur le canal (si les promos sont activées plus haut). Tu peux en couper un sans toucher aux autres ; le texte se modifie côté base.">
          {promos.rows.length === 0 ? <Empty text="Aucune promo." /> : (
            <TableWrap>
              <thead><tr><Th>Promo</Th><Th hideSm>Texte</Th><Th hideSm>Dernier envoi</Th><Th>État</Th><Th>Action</Th></tr></thead>
              <tbody>
                {promos.rows.map((p) => {
                  const f = `f-promo-${p.key}`;
                  return (
                    <tr key={p.key}>
                      <Td label="Promo"><strong>{p.emoji} {p.title_fr}</strong><div className="wk-asset-sub">{p.key} · lien vers {p.cta_kind === "bot" ? "le bot" : "l'app"}</div></Td>
                      <Td hideSm label="Texte"><span className="wk-asset-sub">{p.body_fr}</span></Td>
                      <Td hideSm label="Dernier envoi">{p.last_posted_at ? formatDateTime(new Date(p.last_posted_at)) : "jamais"}</Td>
                      <Td label="État">{p.active ? <Pill tone="ok">Active</Pill> : <Pill tone="info">Coupée</Pill>}</Td>
                      <Td label="Action">
                        <form id={f} action={updateGrowth}>
                          <input type="hidden" name="kind" value="promo" />
                          <input type="hidden" name="key" value={p.key} />
                          <input type="hidden" name="active" value={p.active ? "0" : "1"} />
                        </form>
                        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                          <input form={f} name="reason" required minLength={5} maxLength={300} autoComplete="off" placeholder="Motif (obligatoire)" aria-label="Motif" className="wk-input-sm" style={{ width: 170, textAlign: "left" }} />
                          <button form={f} type="submit" className="wk-submit-sm">{p.active ? "Couper" : "Activer"}</button>
                        </div>
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          )}
        </Section>
      </div>
    </div>
  );
}
