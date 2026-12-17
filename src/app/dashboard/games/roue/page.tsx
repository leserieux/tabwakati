import { getSupabaseAdmin, q } from "@/core/db/data";
import { formatDateTime } from "@/core/format";
import { currentRole } from "@/core/auth/session";
import { isSuperAdmin } from "@/core/auth/permissions";
import { PageHeader, Section, Pill, Empty, ErrorNote } from "@/components/ui";
import { AssetSelect, Field, SettingsCard, SettingsMessages, TextField, Toggle } from "@/components/settings-form";
import { MESSAGE_FIELDS, toEditorRow, type StoredSegment } from "@/modules/products/wheel-settings";
import { updateWheelSettings } from "./actions";
import { WheelEditor, type Observed } from "./wheel-editor";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type SP = { saved?: string; error?: string; msg?: string; pending?: string };

export default async function WheelSettingsPage({ searchParams }: { searchParams: SP }) {
  const db = getSupabaseAdmin();
  const [segRes, statsRes, cfgRes, assetRes, priceRes, auditRes] = await Promise.all([
    q<StoredSegment>(db.from("wheel_segments").select("*").order("id")),
    q<any>(db.from("admin_wheel_segment_stats").select("segment_id, actual_hits, hits_since_change, spins_since_change, config_changed_at")),
    q<any>(db.from("wheel_config").select("*").eq("id", 1).limit(1)),
    q<{ symbol: string; name: string; is_active: boolean }>(db.from("supported_assets").select("symbol, name, is_active").order("symbol")),
    q<{ asset_symbol: string; price_usd: number | string | null }>(db.from("asset_prices_resolved").select("asset_symbol, price_usd")),
    q<any>(db.from("admin_audit_log").select("created_at, actor, summary, status").or("action.like.wheel.*,action.like.settings.wheel.*,action.like.advanced.wheel.*").order("created_at", { ascending: false }).limit(8))
  ]);

  const loadErrors = [segRes, statsRes, cfgRes, assetRes, priceRes].map((r) => r.error).filter(Boolean).join(" · ");
  const cfg = cfgRes.rows[0];
  const canEdit = isSuperAdmin(currentRole());

  const segments = segRes.rows;
  const rows = segments.map(toEditorRow);
  const usedAssets = new Set(segments.map((s) => s.asset_symbol).filter(Boolean) as string[]);
  const rewardAssets = assetRes.rows.filter((a) => a.is_active || usedAssets.has(a.symbol)).map((a) => ({ symbol: a.symbol, name: a.name }));
  const costAssets = assetRes.rows.filter((a) => a.is_active || a.symbol === cfg?.paid_spin_cost_asset);

  // Un prix ≤ 0 n'est pas un prix : null = « non valorisé » (jamais 0).
  const prices: Record<string, number | null> = {};
  for (const p of priceRes.rows) { const v = Number(p.price_usd); prices[p.asset_symbol] = Number.isFinite(v) && v > 0 ? v : null; }

  const observed: Record<string, Observed> = {};
  for (const s of statsRes.rows) observed[String(s.segment_id)] = { hitsAll: Number(s.actual_hits) || 0, hitsSince: Number(s.hits_since_change) || 0 };
  const spinsSince = Number(statsRes.rows[0]?.spins_since_change) || 0;
  const changedAt: string | null = statsRes.rows[0]?.config_changed_at ?? cfg?.segments_changed_at ?? null;
  const fmtDate = (iso?: string | null) => (iso ? formatDateTime(new Date(iso)) : null);

  const messages = (cfg?.messages ?? {}) as Record<string, string>;
  // L'éditeur repart de zéro après un enregistrement : sa clé change avec le contenu.
  const editorKey = JSON.stringify([rows.map((r) => [r.id, r.label, r.probability_pct, r.reward_amount, r.free_spins_reward, r.is_active, r.color, r.asset_symbol, r.reward_type]), cfg?.paid_spin_cost_amount, cfg?.paid_spin_cost_asset]);

  return (
    <div>
      <PageHeader
        title="Réglage de la roue"
        subtitle="Les cases (gains et probabilités), le prix d'un tour, les tours gratuits et les messages affichés aux joueurs. Chaque modification demande un motif, passe par la double validation si elle est activée, et est écrite dans le journal d'audit."
        updatedAt={formatDateTime(new Date())}
      />
      <div className="wk-hint" style={{ marginBottom: 12 }}>
        Résultats réels de la roue (RTP, équité du tirage) : <a className="wk-link" href="/dashboard/pnl/roue">Produits › Roue</a> · volumes et autres jeux : <a className="wk-link" href="/dashboard/games">Produits › Jeux</a>
      </div>
      <SettingsMessages searchParams={searchParams} />
      <ErrorNote text={loadErrors ? `Certaines données n'ont pas pu être lues : ${loadErrors}` : null} />
      {!canEdit && <div className="wk-alert-warn">Lecture seule : seuls les super-administrateurs peuvent modifier la roue.</div>}

      <div id="cases">
        <Section title="Cases de la roue" hint="Chaque case a un gain et une probabilité de sortir. Les probabilités des cases en jeu font 100 % ensemble : le total, le gain moyen et le retour au joueur se recalculent pendant la saisie.">
          {rows.length === 0 && !segRes.error ? (
            <Empty text="Aucune case. Ajoute une première case pour que la roue puisse tourner." />
          ) : null}
          <WheelEditor
            key={editorKey}
            initialRows={rows}
            observed={observed}
            spinsSince={spinsSince}
            changedAtLabel={fmtDate(changedAt)}
            assets={rewardAssets}
            prices={prices}
            cost={{ amount: Number(cfg?.paid_spin_cost_amount) || 0, asset: String(cfg?.paid_spin_cost_asset ?? "") }}
            canEdit={canEdit}
            action={updateWheelSettings}
          />
        </Section>
      </div>

      <div id="prix">
        <Section title="Prix, tours gratuits et messages" hint="Ce qui s'applique à tous les joueurs : combien coûte un tour payant, combien de tours gratuits par jour, le bonus de série, et les textes affichés dans l'application.">
          {cfg ? (
            <fieldset disabled={!canEdit} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
              <SettingsCard
                title="Réglages de la roue"
                hint="Le jackpot est désactivé (contribution de 0 %, imposé en base) : aucune case jackpot n'est proposée."
                updatedAt={fmtDate(cfg.updated_at)}
                action={updateWheelSettings}
                requireReason
              >
                <input type="hidden" name="kind" value="wheel_config" />
                <Toggle label="Roue active" name="is_active" defaultChecked={!!cfg.is_active} />
                <Field label="Prix d'un tour payant" name="paid_spin_cost_amount" defaultValue={cfg.paid_spin_cost_amount} hint="Doit être supérieur à 0." />
                <AssetSelect label="Devise du prix" name="paid_spin_cost_asset" defaultValue={cfg.paid_spin_cost_asset} assets={costAssets} />
                <Field label="Tours gratuits par jour" name="free_spins_daily" step="1" defaultValue={cfg.free_spins_daily} />
                <Field label="Bonus de série : tours offerts" name="streak_bonus_free_spins" step="1" defaultValue={cfg.streak_bonus_free_spins} hint="Offerts quand la série de jours atteint l'intervalle ci-dessous." />
                <Field label="Bonus de série : tous les (jours)" name="streak_bonus_interval" step="1" defaultValue={cfg.streak_bonus_interval} hint="0 = pas de bonus de série." />
                {MESSAGE_FIELDS.map((f) => (
                  <TextField key={f.key} label={f.label} name={`msg_${f.key}`} defaultValue={String(messages[f.key] ?? "")} hint={f.hint} />
                ))}
              </SettingsCard>
            </fieldset>
          ) : (
            <div className="wk-alert-bad">Aucune ligne trouvée dans wheel_config (id=1) : la roue ne peut pas être réglée.</div>
          )}
        </Section>
      </div>

      <details className="wk-details" style={{ marginTop: 18 }}>
        <summary>Dernières modifications de la roue</summary>
        <div className="wk-details-body">
          {auditRes.rows.length === 0 ? "Aucune modification faite depuis ce dashboard (le journal d'audit ne contient rien pour la roue)." : (
            <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
              {auditRes.rows.map((a: any, i: number) => (
                <li key={i}>{formatDateTime(new Date(a.created_at))} · {a.actor} · {a.summary} {a.status === "error" ? <Pill tone="bad">refusé</Pill> : null}</li>
              ))}
            </ul>
          )}
          <div style={{ marginTop: 8 }}>Détail avant/après de chaque champ : <a className="wk-link" href="/dashboard/audit">Système › Journal d'audit</a>.</div>
        </div>
      </details>
    </div>
  );
}
