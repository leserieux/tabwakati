import React from "react";
import { getSupabaseAdmin, q } from "@/core/db/data";
import { formatNumber, formatDateTime, formatUsd } from "@/core/format";
import { PageHeader, Section, TableWrap, Th, Td, Pill, Empty, ErrorNote } from "@/components/ui";
import { Field, TextField, SettingsCard, SettingsMessages } from "@/components/settings-form";
import { NumCell, TextCell, CheckCell, SaveCell } from "@/components/row-form";
import { updateAdvanced } from "./actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type SP = { saved?: string; error?: string; msg?: string; pending?: string };
const fmt = (n: unknown, max = 2) => (typeof n === "number" && Number.isFinite(n) ? formatNumber(n, max) : "—");

const ALERT_HELP: Record<string, string> = {
  asset_gap_tolerance: "Écart toléré par actif, en unités de l'actif, avant qu'une alerte parte (soldes contre dettes, stakes, journal des soldes).",
  movement_match_window_seconds: "Un mouvement de solde est « expliqué » si une transaction du même utilisateur existe dans cette fenêtre (en secondes).",
  movement_grace_seconds: "Délai laissé avant de juger un mouvement (en secondes), pour qu'une transaction écrite plus tard puisse arriver."
};
const SCORE_ACTIONS: Record<string, string> = { swap: "Swap", deposit: "Dépôt", wheel_paid: "Tour de roue payant" };
const BURN_KIND: Record<string, string> = { game: "Jeux", sale: "Ventes de WAKATI", fee: "Frais" };

export default async function AdvancedPage({ searchParams }: { searchParams: SP }) {
  const db = getSupabaseAdmin();
  const [levels, segments, wheelCfg, scoreActions, scoreCfg, alerts, burn, messages, price] = await Promise.all([
    q<any>(db.from("user_levels_config").select("*").order("level")),
    q<any>(db.from("wheel_segments").select("*").order("display_order")),
    q<any>(db.from("wheel_config").select("paid_spin_cost_amount, paid_spin_cost_asset, free_spins_daily").eq("id", 1).limit(1)),
    q<any>(db.from("score_action_config").select("*").order("action_type")),
    q<any>(db.from("score_credit_config").select("*").eq("id", 1).limit(1)),
    q<any>(db.from("admin_alert_settings").select("*").order("key")),
    q<any>(db.from("burn_rules").select("*").order("sort_order")),
    q<any>(db.from("payment_error_messages").select("failure_code, message_fr, updated_at").order("failure_code")),
    q<any>(db.from("asset_prices").select("price_usd").eq("asset_symbol", "WAKATI").limit(1))
  ]);
  const loadErrors = [levels, segments, scoreActions, scoreCfg, alerts, burn, messages].map((r) => r.error).filter(Boolean);
  const wakatiUsd = Number(price.rows[0]?.price_usd) || 0;
  const sc = scoreCfg.rows[0];
  const wc = wheelCfg.rows[0];

  // Niveaux : repérer les incohérences (XP qui ne monte pas, niveaux sans avantages).
  const lv = levels.rows;
  const levelIssues: string[] = [];
  lv.forEach((l, i) => {
    if (i > 0 && Number(l.required_xp) <= Number(lv[i - 1].required_xp)) levelIssues.push(`Niveau ${l.level} (${l.name}) : XP requise ${l.required_xp}, pas plus élevée que celle du niveau ${lv[i - 1].level} (${lv[i - 1].required_xp}).`);
    if (!l.benefits || Object.keys(l.benefits).length === 0) levelIssues.push(`Niveau ${l.level} (${l.name}) : aucun avantage ni récompense défini.`);
  });

  // Roue : somme des probabilités et valeur moyenne d'un tour.
  const activeSeg = segments.rows.filter((s) => s.is_active);
  const probSum = activeSeg.reduce((t, s) => t + (Number(s.probability) || 0), 0);
  const evWakati = activeSeg.reduce((t, s) => t + (Number(s.probability) || 0) * (Number(s.reward_amount) || 0), 0);

  return (
    <div>
      <PageHeader title="Réglages avancés" subtitle="Niveaux et récompenses, cases de la roue, points de score, seuils d'alerte, règles de burn et messages d'erreur de paiement. Chaque modification demande un motif, passe par la double validation si elle est activée, et est écrite dans le journal d'audit." />
      <SettingsMessages searchParams={searchParams} />
      <ErrorNote text={loadErrors.length ? `Certaines données n'ont pas pu être lues : ${loadErrors.join(" · ")}` : null} />

      <div id="niveaux">
        <Section title="Niveaux et récompenses" hint="XP nécessaire pour chaque niveau, avantages permanents (tours par jour, remise sur les retraits, bonus de staking et de parrainage) et cadeau offert au passage de niveau (WAKATI, tours, XP).">
          {levelIssues.length > 0 && (
            <div className="wk-alert-warn">
              À corriger dans les niveaux :
              <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>{levelIssues.map((m) => <li key={m}>{m}</li>)}</ul>
              Corrige-les dans l'ordre (niveau 8, puis 9, puis 10) : l'XP d'un niveau doit dépasser celle du niveau précédent.
            </div>
          )}
          {lv.length === 0 ? <Empty text="Aucun niveau." /> : lv.map((l) => (
            <details key={l.level} style={{ marginBottom: 10 }}>
              <summary style={{ cursor: "pointer", fontWeight: 600, padding: "6px 0" }}>
                Niveau {l.level} · {l.name} · dès {fmt(Number(l.required_xp), 0)} XP
                <span className="wk-asset-sub"> · remise retrait {fmt(Number(l.benefits?.withdrawal_fee_discount ?? 0))} % · cadeau {fmt(Number(l.level_up_reward?.wakati_tokens ?? 0), 0)} WAKATI</span>
              </summary>
              <SettingsCard title={`Niveau ${l.level}`} hint="Les valeurs vides ou à 0 retirent l'avantage." action={updateAdvanced} requireReason>
                <input type="hidden" name="kind" value="level" />
                <input type="hidden" name="level" value={l.level} />
                <TextField label="Nom" name="name" defaultValue={l.name} />
                <Field label="XP requise" name="required_xp" step="1" defaultValue={l.required_xp} />
                <Field label="Tours gratuits par jour" name="daily_spins" step="1" defaultValue={l.benefits?.daily_spins ?? 0} />
                <Field label="Remise sur les frais de retrait (%)" name="withdrawal_fee_discount" defaultValue={l.benefits?.withdrawal_fee_discount ?? 0} />
                <Field label="Bonus de staking (%)" name="staking_bonus_percentage" defaultValue={l.benefits?.staking_bonus_percentage ?? 0} />
                <Field label="Bonus de parrainage (%)" name="referral_bonus_percentage" defaultValue={l.benefits?.referral_bonus_percentage ?? 0} />
                <Field label="Cadeau : WAKATI" name="wakati_tokens" defaultValue={l.level_up_reward?.wakati_tokens ?? 0} hint="Dépense réelle de WAKATI à chaque passage." />
                <Field label="Cadeau : tours de roue" name="free_spins" step="1" defaultValue={l.level_up_reward?.free_spins ?? 0} />
                <Field label="Cadeau : XP" name="xp_bonus" step="1" defaultValue={l.level_up_reward?.xp_bonus ?? 0} />
              </SettingsCard>
            </details>
          ))}
        </Section>
      </div>

      <div id="roue">
        <Section title="Cases de la roue" hint="Les gains sont versés en WAKATI. Les probabilités des cases actives doivent faire 100 % au total : tout est enregistré en une seule fois.">
          {segments.rows.length === 0 ? <Empty text="Aucune case." /> : (
            <form action={updateAdvanced}>
              <input type="hidden" name="kind" value="wheel" />
              <div className="wk-strip" style={{ marginBottom: 12 }}>
                <div className="wk-strip-item"><div className="wk-strip-label">Total des probabilités</div><div className="wk-strip-value">{fmt(probSum * 100, 2)} %</div><div className="wk-strip-sub">cases actives</div></div>
                <div className="wk-strip-item"><div className="wk-strip-label">Gain moyen par tour</div><div className="wk-strip-value">{fmt(evWakati, 1)} WAKATI</div><div className="wk-strip-sub">{wakatiUsd > 0 ? `≈ ${formatUsd(evWakati * wakatiUsd)}` : "valeur indisponible"}</div></div>
                <div className="wk-strip-item"><div className="wk-strip-label">Prix d'un tour payant</div><div className="wk-strip-value">{wc ? `${fmt(Number(wc.paid_spin_cost_amount), 0)} ${wc.paid_spin_cost_asset}` : "—"}</div><div className="wk-strip-sub">{wc ? `${wc.free_spins_daily} tour gratuit par jour` : ""}</div></div>
              </div>
              <TableWrap>
                <thead><tr><Th>Case</Th><Th right>Gain (WAKATI)</Th><Th right>Probabilité %</Th><Th right>Tours offerts</Th><Th right>Niveau min.</Th><Th>Active</Th></tr></thead>
                <tbody>
                  {segments.rows.map((s) => (
                    <tr key={s.id}>
                      <Td label="Case"><strong>{s.label}</strong>{s.is_jackpot && <> <Pill tone="warn">Jackpot</Pill></>}<div className="wk-asset-sub">{s.reward_type} · {s.asset_symbol ?? "—"}</div></Td>
                      <td data-label="Gain" style={{ textAlign: "right" }}><input name={`amt_${s.id}`} type="number" step="any" defaultValue={s.reward_amount ?? 0} aria-label={`Gain de la case ${s.label}`} className="wk-input-sm" /></td>
                      <td data-label="Probabilité %" style={{ textAlign: "right" }}><input name={`p_${s.id}`} type="number" step="0.01" defaultValue={Math.round(Number(s.probability) * 1e6) / 1e4} aria-label={`Probabilité de la case ${s.label}`} className="wk-input-sm" /></td>
                      <td data-label="Tours offerts" style={{ textAlign: "right" }}><input name={`spins_${s.id}`} type="number" step="1" defaultValue={s.free_spins_reward ?? 0} aria-label={`Tours offerts de la case ${s.label}`} className="wk-input-sm" /></td>
                      <td data-label="Niveau min." style={{ textAlign: "right" }}><input name={`lvl_${s.id}`} type="number" step="1" defaultValue={s.min_user_level ?? 1} aria-label={`Niveau minimum de la case ${s.label}`} className="wk-input-sm" /></td>
                      <td data-label="Active"><input name={`act_${s.id}`} type="checkbox" defaultChecked={!!s.is_active} aria-label={`Case ${s.label} active`} style={{ width: 16, height: 16 }} /></td>
                    </tr>
                  ))}
                </tbody>
              </TableWrap>
              <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 12, flexWrap: "wrap" }}>
                <input name="reason" required minLength={5} maxLength={300} autoComplete="off" placeholder="Motif (obligatoire)" aria-label="Motif" className="wk-input-sm" style={{ width: 260, textAlign: "left" }} />
                <button type="submit" className="wk-submit-sm">Enregistrer la roue</button>
              </div>
              <div className="wk-hint" style={{ marginTop: 8 }}>Les probabilités sont saisies en pourcentage (28 = 28 %). Le tour gratuit quotidien, le prix du tour payant et le jackpot se règlent dans Produits › Jeux.</div>
            </form>
          )}
        </Section>
      </div>

      <div id="score">
        <Section title="Points de score par action" hint="Points gagnés par l'utilisateur pour son score de crédit à chaque action. Le nombre exact est tiré entre le minimum et le maximum.">
          <TableWrap>
            <thead><tr><Th>Action</Th><Th right>Points min.</Th><Th right>Points max.</Th><Th>Active</Th><Th>Enregistrer</Th></tr></thead>
            <tbody>
              {scoreActions.rows.map((a) => {
                const f = `f-score-${a.action_type}`;
                return (
                  <tr key={a.action_type}>
                    <Td label="Action"><strong>{SCORE_ACTIONS[a.action_type] ?? a.action_type}</strong><div className="wk-asset-sub">{a.action_type}</div></Td>
                    <NumCell form={f} name="points_min" value={a.points_min} label="Points min." />
                    <NumCell form={f} name="points_max" value={a.points_max} label="Points max." />
                    <CheckCell form={f} name="is_active" checked={!!a.is_active} label="Active" />
                    <SaveCell form={f} action={updateAdvanced} kind="score_action" hidden={{ action_type: a.action_type }} />
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        </Section>
      </div>

      <div id="score-calcul">
        <Section title="Calcul du plafond des prêts sur score" hint={sc && !sc.is_active ? "Le produit est désactivé : ces réglages s'appliqueront à sa réouverture. Les frais, durées et plafonds se règlent dans Produits › Prêts et Finance › Réglage des frais." : "Les frais, durées et plafonds se règlent dans Produits › Prêts et Finance › Réglage des frais."}>
          {sc ? (
            <SettingsCard title="Paramètres de calcul" updatedAt={sc.updated_at ? formatDateTime(new Date(sc.updated_at)) : null} action={updateAdvanced} requireReason>
              <input type="hidden" name="kind" value="score_calc" />
              <Field label="Pas de conversion (%)" name="conversion_rate_step_pct" defaultValue={sc.conversion_rate_step_pct} hint="Hausse du taux de conversion par palier de score." />
              <Field label="Fenêtre de frais pris en compte (jours)" name="fee_window_days" step="1" defaultValue={sc.fee_window_days} />
              <Field label="Poids de l'avantage maison des jeux (%)" name="game_house_edge_weight_pct" defaultValue={sc.game_house_edge_weight_pct} />
              <Field label="Multiplicateur de frais par défaut" name="default_fee_multiplier" defaultValue={sc.default_fee_multiplier} />
            </SettingsCard>
          ) : <Empty text="Configuration introuvable." />}
        </Section>
      </div>

      <div id="alertes">
        <Section title="Seuils des alertes" hint="Règlent la sensibilité des alertes de cohérence (soldes, mouvements sans transaction). Trop bas : fausses alertes. Trop haut : des écarts réels passent inaperçus.">
          <TableWrap>
            <thead><tr><Th>Réglage</Th><Th right>Valeur</Th><Th>Enregistrer</Th></tr></thead>
            <tbody>
              {alerts.rows.map((a) => {
                const f = `f-alert-${a.key}`;
                return (
                  <tr key={a.key}>
                    <Td label="Réglage"><strong>{a.key}</strong><div className="wk-asset-sub">{ALERT_HELP[a.key] ?? a.description}</div>{a.updated_at && <div className="wk-asset-sub">Modifié le {formatDateTime(new Date(a.updated_at))}{a.updated_by ? ` par ${a.updated_by}` : ""}</div>}</Td>
                    <NumCell form={f} name="value" value={a.value} label="Valeur" />
                    <SaveCell form={f} action={updateAdvanced} kind="alert" hidden={{ key: a.key }} />
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        </Section>
      </div>

      <div id="burn">
        <Section title="Règles de burn par source" hint="Part de chaque source qui sert à brûler du WAKATI. Le seuil, le plafond et l'activation du burn se règlent dans la rubrique Token WAKATI › Burns.">
          {burn.rows.length === 0 ? <Empty text="Aucune règle." /> : (
            <TableWrap>
              <thead><tr><Th>Source</Th><Th>Famille</Th><Th right>Part brûlée %</Th><Th>Enregistrer</Th></tr></thead>
              <tbody>
                {burn.rows.map((b) => {
                  const f = `f-burn-${b.rule_key}`;
                  return (
                    <tr key={b.rule_key}>
                      <Td label="Source"><strong>{b.label ?? b.rule_key}</strong><div className="wk-asset-sub">{b.rule_key}{b.fee_type ? ` · ${b.fee_type}` : ""}</div></Td>
                      <Td label="Famille">{BURN_KIND[b.kind] ?? b.kind ?? "—"}</Td>
                      <NumCell form={f} name="pct" value={b.pct} label="Part brûlée %" />
                      <SaveCell form={f} action={updateAdvanced} kind="burn_rule" hidden={{ rule_key: b.rule_key }} />
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
          )}
        </Section>
      </div>

      <div id="messages">
        <Section title="Messages d'erreur de paiement" hint="Textes montrés à l'utilisateur quand un dépôt ou un retrait échoue. Le code est celui renvoyé par le fournisseur ; ne change que le texte.">
          <TableWrap>
            <thead><tr><Th>Code</Th><Th>Message affiché à l'utilisateur</Th><Th>Enregistrer</Th></tr></thead>
            <tbody>
              {messages.rows.map((m) => {
                const f = `f-msg-${m.failure_code}`;
                return (
                  <tr key={m.failure_code}>
                    <Td label="Code"><code>{m.failure_code}</code></Td>
                    <TextCell form={f} name="message_fr" value={m.message_fr} label="Message" width={420} />
                    <SaveCell form={f} action={updateAdvanced} kind="pay_msg" hidden={{ failure_code: m.failure_code }} />
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        </Section>
      </div>
    </div>
  );
}
