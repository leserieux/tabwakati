"use client";

import { useMemo, useState } from "react";
import {
  REWARD_TYPE_LABELS, REWARD_TYPES, LIMITS, computeTheory, normalizeTo100, oddsLabel, parseNumber,
  type EditorRow, type WheelRewardType
} from "@/modules/products/wheel-settings";

/** Ligne en cours de saisie : les nombres restent du texte pour ne pas déformer ce que la personne est en train de taper. */
interface Row {
  key: string;
  id: number | null;
  label: string;
  type: WheelRewardType;
  asset: string;
  amount: string;
  spins: string;
  p: string;
  color: string;
  icon: string;
  active: boolean;
}

export interface Observed { hitsAll: number; hitsSince: number }

interface Props {
  initialRows: EditorRow[];
  observed: Record<string, Observed>;
  spinsSince: number;
  changedAtLabel: string | null;
  assets: { symbol: string; name: string }[];
  prices: Record<string, number | null>;
  cost: { amount: number; asset: string };
  canEdit: boolean;
  action: (formData: FormData) => void | Promise<void>;
}

const fmt = (n: number, max = 2) => n.toLocaleString("fr-FR", { maximumFractionDigits: max });
const num = (s: string) => { const n = parseNumber(s); return Number.isFinite(n) ? n : 0; };

function Pill({ tone, children }: { tone: "ok" | "warn" | "bad" | "info"; children: React.ReactNode }) {
  return <span className={`wk-pill wk-pill-${tone}`}><span className="wk-dot" />{children}</span>;
}

export function WheelEditor({ initialRows, observed, spinsSince, changedAtLabel, assets, prices, cost, canEdit, action }: Props) {
  const defaultAsset = assets.find((a) => a.symbol === "WAKATI")?.symbol ?? assets[0]?.symbol ?? "";
  const [rows, setRows] = useState<Row[]>(() => initialRows.map((r) => ({
    key: r.key, id: r.id, label: r.label, type: r.reward_type, asset: r.asset_symbol || defaultAsset,
    amount: String(r.reward_amount), spins: String(r.free_spins_reward || 1), p: String(r.probability_pct),
    color: r.color, icon: r.icon, active: r.is_active
  })));
  const [counter, setCounter] = useState(1);

  const patch = (key: string, change: Partial<Row>) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const remove = (key: string) => setRows((all) => all.filter((r) => r.key !== key));
  const add = () => {
    setRows((all) => [...all, { key: `n${counter}`, id: null, label: "", type: "fixed_amount", asset: defaultAsset, amount: "0", spins: "1", p: "0", color: "#3B82F6", icon: "", active: true }]);
    setCounter((c) => c + 1);
  };

  const calcRows: EditorRow[] = useMemo(() => rows.map((r) => ({
    key: r.key, id: r.id, label: r.label, reward_type: r.type, asset_symbol: r.asset, reward_amount: num(r.amount),
    free_spins_reward: Math.trunc(num(r.spins)), probability_pct: num(r.p), color: r.color, icon: r.icon, is_active: r.active
  })), [rows]);

  const spread = () => {
    const out = normalizeTo100(calcRows);
    setRows((all) => all.map((r) => { const n = out.find((o) => o.key === r.key); return n ? { ...r, p: String(n.probability_pct) } : r; }));
  };

  const theory = useMemo(() => computeTheory(calcRows, cost, prices), [calcRows, cost, prices]);
  const sumOk = Math.abs(theory.activePct - 100) <= LIMITS.probabilityTolerancePct;
  const active = rows.filter((r) => r.active);
  const retired = rows.filter((r) => !r.active);
  const evText = Object.entries(theory.evByAsset).map(([a, v]) => `${fmt(v, 1)} ${a}`).join(" + ") || "0";
  const rtpTone = theory.rtpPct === null ? "info" : theory.rtpPct > 110 ? "bad" : theory.rtpPct > 100 ? "warn" : "ok";
  const smallSample = spinsSince < 30;

  const rowView = (r: Row) => {
    const o = r.id === null ? null : observed[r.key];
    const probPct = num(r.p);
    const calc = calcRows.find((c) => c.key === r.key);
    return (
      <tr key={r.key} style={r.active ? undefined : { opacity: 0.75 }}>
        <td className="wk-td" data-label="Case">
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <input type="color" name={`color_${r.key}`} value={r.color.toLowerCase()} onChange={(e) => patch(r.key, { color: e.target.value })} aria-label={`Couleur de la case ${r.label || "nouvelle"}`} style={{ width: 28, height: 28, padding: 0, border: "none", background: "none", cursor: "pointer" }} />
            <input name={`label_${r.key}`} value={r.label} onChange={(e) => patch(r.key, { label: e.target.value })} maxLength={LIMITS.labelMax} placeholder="Nom affiché" aria-label="Nom affiché sur la roue" className="wk-input-sm" style={{ width: 110, textAlign: "left" }} />
            <input type="hidden" name={`icon_${r.key}`} value={r.icon} />
          </div>
        </td>
        <td className="wk-td" data-label="Gain">
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <select name={`type_${r.key}`} value={r.type} onChange={(e) => patch(r.key, { type: e.target.value as WheelRewardType })} aria-label="Type de gain" className="wk-input-sm" style={{ width: 130, textAlign: "left" }}>
              {REWARD_TYPES.map((t) => <option key={t} value={t}>{REWARD_TYPE_LABELS[t]}</option>)}
            </select>
            {r.type === "fixed_amount" ? (
              <>
                <input name={`amount_${r.key}`} type="number" step="any" min="0" value={r.amount} onChange={(e) => patch(r.key, { amount: e.target.value })} aria-label="Montant du gain (0 = case vide)" className="wk-input-sm" style={{ width: 90 }} />
                <select name={`asset_${r.key}`} value={r.asset} onChange={(e) => patch(r.key, { asset: e.target.value })} aria-label="Devise du gain" className="wk-input-sm" style={{ width: 100, textAlign: "left" }}>
                  {assets.map((a) => <option key={a.symbol} value={a.symbol}>{a.symbol}</option>)}
                </select>
              </>
            ) : (
              <>
                <input name={`spins_${r.key}`} type="number" step="1" min="1" max={LIMITS.freeSpinsMax} value={r.spins} onChange={(e) => patch(r.key, { spins: e.target.value })} aria-label="Nombre de tours offerts" className="wk-input-sm" style={{ width: 70 }} />
                <span className="wk-asset-sub">tour(s) offert(s)</span>
              </>
            )}
          </div>
          {r.type === "fixed_amount" && num(r.amount) === 0 && <div className="wk-asset-sub">Case vide : ne verse rien.</div>}
        </td>
        <td className="wk-td wk-right" data-label="Probabilité %">
          <input name={`p_${r.key}`} type="number" step="0.01" min="0" max="100" value={r.p} onChange={(e) => patch(r.key, { p: e.target.value })} aria-label={`Probabilité de la case ${r.label || "nouvelle"} en pourcentage`} className="wk-input-sm" />
          {r.active && calc && theory.valid && probPct > 0 && <div className="wk-asset-sub">{oddsLabel(probPct, theory.activePct)}</div>}
        </td>
        <td className="wk-td" data-label="Observé">
          {o === null ? <span className="wk-asset-sub">—</span> : r.active ? (
            <span>{o.hitsSince} sur {spinsSince}<div className="wk-asset-sub">{spinsSince > 0 ? `${fmt((o.hitsSince / spinsSince) * 100, 1)} %` : "—"} · {o.hitsAll} au total</div></span>
          ) : <span className="wk-asset-sub">{o.hitsAll} tour(s) au total</span>}
        </td>
        <td className="wk-td" data-label="En jeu">
          <input name={`act_${r.key}`} type="checkbox" checked={r.active} onChange={(e) => patch(r.key, { active: e.target.checked })} aria-label={`Case ${r.label || "nouvelle"} en jeu`} style={{ width: 16, height: 16 }} />
        </td>
        <td className="wk-td" data-label="">
          {r.id === null ? (
            <button type="button" className="wk-danger-link" onClick={() => remove(r.key)}>Retirer la ligne</button>
          ) : !r.active && o && o.hitsAll === 0 ? (
            <button type="submit" formAction={action} name="delete_id" value={r.id} className="wk-danger-link">Supprimer</button>
          ) : null}
        </td>
      </tr>
    );
  };

  const head = (
    <thead>
      <tr>
        <th className="wk-th">Case</th>
        <th className="wk-th">Gain</th>
        <th className="wk-th wk-right">Probabilité %</th>
        <th className="wk-th">Observé depuis la dernière modification</th>
        <th className="wk-th">En jeu</th>
        <th className="wk-th" />
      </tr>
    </thead>
  );

  return (
    <form action={action}>
      <input type="hidden" name="kind" value="wheel_segments" />
      <input type="hidden" name="keys" value={rows.map((r) => r.key).join(",")} />
      <fieldset disabled={!canEdit} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <div className="wk-strip" style={{ marginBottom: 12 }}>
          <div className="wk-strip-item">
            <div className="wk-strip-label">Total des probabilités</div>
            <div className="wk-strip-value">{fmt(theory.activePct)} %</div>
            <div className="wk-strip-sub">{sumOk ? <Pill tone="ok">100 %, prêt à enregistrer</Pill> : <Pill tone="bad">doit faire 100 %</Pill>}</div>
          </div>
          <div className="wk-strip-item">
            <div className="wk-strip-label">Gain moyen par tour</div>
            <div className="wk-strip-value">{theory.valid ? evText : "—"}</div>
            <div className="wk-strip-sub">{theory.evUsd !== null ? `≈ ${fmt(theory.evUsd, 5)} $` : "valeur non disponible (prix manquant)"}{theory.freeSpinPct > 0 ? ` · hors tours offerts (${fmt(theory.freeSpinPct, 1)} % des tours)` : ""}</div>
          </div>
          <div className="wk-strip-item">
            <div className="wk-strip-label">Retour au joueur (théorique)</div>
            <div className="wk-strip-value">{theory.rtpPct !== null ? `${fmt(theory.rtpPct, 1)} %` : "non disponible"}</div>
            <div className="wk-strip-sub">{theory.rtpPct !== null ? <Pill tone={rtpTone}>{theory.rtpPct > 100 ? "la plateforme perd" : "la plateforme gagne"} {fmt(Math.abs(100 - theory.rtpPct), 1)} %</Pill> : "—"} · tour payant : {fmt(cost.amount, 2)} {cost.asset}</div>
          </div>
        </div>

        {theory.valid && (
          <div className="wk-supply" role="img" aria-label="Répartition des probabilités des cases en jeu" style={{ marginBottom: 14 }}>
            {active.filter((r) => num(r.p) > 0).map((r) => <div key={r.key} className="wk-supply-seg" style={{ flexGrow: num(r.p), background: r.color }} title={`${r.label || "Nouvelle case"} : ${fmt(num(r.p))} %`} />)}
          </div>
        )}

        <div className="wk-hint" style={{ marginBottom: 8 }}>
          Cases en jeu. L'ordre sur la roue suit l'ordre de création des cases (l'application trie par identifiant). {changedAtLabel ? `Roue modifiée le ${changedAtLabel} : ${spinsSince} tour(s) joué(s) depuis.` : ""} {smallSample ? "Trop peu de tours pour comparer les sorties aux probabilités (il en faut au moins 30)." : ""}
        </div>
        <div className="wk-tablewrap">
          <table className="wk-table">
            {head}
            <tbody>{active.length === 0 ? <tr><td className="wk-td" colSpan={6}>Aucune case en jeu : la roue ne peut pas tourner.</td></tr> : active.map(rowView)}</tbody>
          </table>
        </div>

        {retired.length > 0 && (
          <details className="wk-details" style={{ marginTop: 14 }}>
            <summary style={{ cursor: "pointer", fontWeight: 600 }}>Cases retirées de la roue ({retired.length}) · leur historique est conservé</summary>
            <div className="wk-tablewrap" style={{ marginTop: 8 }}>
              <table className="wk-table">
                {head}
                <tbody>{retired.map(rowView)}</tbody>
              </table>
            </div>
            <div className="wk-hint" style={{ marginTop: 6 }}>Cocher « En jeu » remet une case sur la roue. Une case déjà tirée ne peut pas être supprimée, seulement retirée. « Supprimer » n'apparaît que pour une case jamais tirée.</div>
          </details>
        )}

        <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 14, flexWrap: "wrap" }}>
          <input name="reason" required minLength={5} maxLength={300} autoComplete="off" placeholder="Motif (obligatoire)" aria-label="Motif" className="wk-input-sm" style={{ width: 260, textAlign: "left" }} />
          <button type="submit" className="wk-submit-sm" disabled={!sumOk || !canEdit}>Enregistrer la roue</button>
          <button type="button" className="wk-btn" onClick={add}>Ajouter une case</button>
          <button type="button" className="wk-btn" onClick={spread} title="Garde les proportions actuelles et ramène le total à 100 %">Répartir à 100 %</button>
        </div>
        {!sumOk && <div className="wk-hint" style={{ marginTop: 8 }}>Le total fait {fmt(theory.activePct)} % : « Répartir à 100 % » garde les proportions et ramène le total à 100 %.</div>}
        <div className="wk-hint" style={{ marginTop: 8 }}>Les probabilités se saisissent en pourcentage (28 = 28 %). Une case se retire de la roue en décochant « En jeu » ; ses tirages passés restent rattachés à elle. Chaque enregistrement est écrit dans le journal d'audit et passe par la double validation si elle est activée.</div>
      </fieldset>
    </form>
  );
}
