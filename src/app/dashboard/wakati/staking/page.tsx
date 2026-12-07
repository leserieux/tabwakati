import { loadWakati } from "@/modules/wakati/wakati";
import { getSupabaseAdmin, q, loadPrices } from "@/core/db/data";
import { loadStakingOverview } from "@/modules/products/staking";
import { formatDateTime } from "@/core/format";
import { ConfirmDeleteButton } from "@/app/dashboard/settings/ConfirmDeleteButton";
import { updateStakingPool, addStakingPool, deleteStakingPool } from "@/app/dashboard/settings/actions";
import { Field, TextField, AssetSelect, RadioGroup, Toggle, SettingsCard, SettingsMessages } from "@/components/settings-form";

const RETURN = "/dashboard/wakati/staking";
type SettingsParams = { saved?: string; error?: string; msg?: string };

import { formatToken, formatCompactNumber, formatPct, formatUsd, formatPrice } from "@/core/format";
import { Section, TableWrap, Th, Td, Pill, Empty, ErrorNote } from "@/components/ui";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default async function StakingPage({ searchParams }: { searchParams: SettingsParams }) {
  const db = getSupabaseAdmin();
  const prices = await loadPrices();
  const [w, assets, stakingPools, overview] = await Promise.all([
    loadWakati(),
    q<{ symbol: string; name: string; is_active: boolean }>(db.from("supported_assets").select("symbol, name, is_active").order("symbol")),
    q<any>(db.from("staking_pools").select("*").order("sort_order").order("created_at")),
    loadStakingOverview(prices)
  ]);
  const fmtUpdated = (iso?: string) => (iso ? formatDateTime(new Date(iso)) : null);

  const { pool, inApp } = w;
  const stakingRate = inApp.total > 0 ? inApp.staking / inApp.total : 0;
  const yearly = pool ? pool.totalStaked * (pool.apr / 100) : 0;

  const txMap = new Map(w.flows.tx.map((t) => [t.type, t]));
  const rows = [
    { label: "Mis en staking", t: txMap.get("stake") },
    { label: "Retirés du staking", t: txMap.get("unstake") },
    { label: "Récompenses versées", t: txMap.get("staking_reward") }
  ];

  return (
    <div>
      <SettingsMessages searchParams={searchParams} />
      {w.errors.length > 0 && <div className="wk-alert-bad">Certaines données n'ont pas pu être lues : {w.errors.join(" · ")}</div>}

      <ErrorNote text={overview.error ? `Pools illisibles : ${overview.error}` : null} />
      <div className="wk-strip">
        <div className="wk-strip-item">
          <div className="wk-strip-label">Pools actifs</div>
          <div className="wk-strip-value">{overview.activePools}</div>
          <div className="wk-strip-sub">sur {overview.totalPools} plan(s)</div>
        </div>
        <div className="wk-strip-item">
          <div className="wk-strip-label">Valeur en staking</div>
          <div className="wk-strip-value">{formatUsd(overview.valueUsd)}</div>
          <div className="wk-strip-sub">tous les pools, au cours actuel</div>
        </div>
        <div className="wk-strip-item">
          <div className="wk-strip-label">Stakers actifs</div>
          <div className="wk-strip-value">{overview.stakersTotal}</div>
          <div className="wk-strip-sub">comptes distincts, tous pools</div>
        </div>
        <div className="wk-strip-item">
          <div className="wk-strip-label">Coût annuel estimé</div>
          <div className="wk-strip-value">{formatUsd(overview.yearlyCostUsd)}</div>
          <div className="wk-strip-sub">récompenses au taux actuel</div>
        </div>
      </div>

      <Section title="Tous les pools" hint="Chaque plan de la base (staking_pools), actif ou non. Les chiffres du token WAKATI sont détaillés plus bas.">
        {overview.pools.length === 0 ? (
          <Empty text="Aucun plan trouvé dans staking_pools." />
        ) : (
          <TableWrap>
            <thead>
              <tr>
                <Th>Pool</Th>
                <Th>Type</Th>
                <Th right>Rendement</Th>
                <Th right>En staking</Th>
                <Th right hideSm>Valeur</Th>
                <Th right>Stakers</Th>
                <Th right hideSm>Versé</Th>
                <Th>Statut</Th>
              </tr>
            </thead>
            <tbody>
              {overview.pools.map((p) => (
                <tr key={p.id}>
                  <Td label="Pool"><strong style={{ color: "var(--ink)" }}>{p.name}</strong> <span className="wk-hint">{p.asset}</span></Td>
                  <Td label="Type">{p.type === "locked" ? `Bloqué ${p.lockDays} j` : "Flexible"}</Td>
                  <Td right label="Rendement">{formatPct(p.apr, 1)}</Td>
                  <Td right label="En staking">{formatToken(p.totalStaked)} {p.asset}{p.capacity !== null && p.capacity > 0 && <div className="wk-hint">sur {formatToken(p.capacity)} max</div>}</Td>
                  <Td right hideSm label="Valeur">{p.valueUsd === null ? "—" : formatUsd(p.valueUsd)}</Td>
                  <Td right label="Stakers">{p.stakers}</Td>
                  <Td right hideSm label="Versé">{formatToken(p.rewardsDistributed)} {p.asset}</Td>
                  <Td label="Statut">{p.isActive ? <Pill tone="ok">Actif</Pill> : <Pill tone="info">Inactif</Pill>}</Td>
                </tr>
              ))}
              <tr>
                <Td label="Pool"><strong>Total</strong></Td>
                <Td>{" "}</Td><Td right hideSm>{" "}</Td><Td right hideSm>{" "}</Td>
                <Td right hideSm label="Valeur"><strong>{formatUsd(overview.valueUsd)}</strong></Td>
                <Td right label="Stakers"><strong>{overview.stakersTotal}</strong></Td>
                <Td right hideSm>{" "}</Td><Td>{" "}</Td>
              </tr>
            </tbody>
          </TableWrap>
        )}
        {overview.duplicateNames.length > 0 && <p className="wk-hint" style={{ marginTop: 10 }}>Plusieurs pools portent le même nom ({overview.duplicateNames.join(", ")}) : seuls la durée et le rendement les distinguent.</p>}
        {overview.unpriced.length > 0 && <p className="wk-hint" style={{ marginTop: 10 }}>Actifs sans cours valide, exclus des montants en dollars : {overview.unpriced.join(", ")}.</p>}
      </Section>

      {!pool ? (
        <Empty text="Aucun pool de staking WAKATI." />
      ) : (
        <>
          <Section title="Staking du token WAKATI" hint="Détail du pool WAKATI : ce qu'il coûte en nouveaux WAKATI distribués aux stakers.">
          <div className="wk-strip" style={{ marginBottom: 16 }}>
            <div className="wk-strip-item">
              <div className="wk-strip-label">En staking</div>
              <div className="wk-strip-value">{formatCompactNumber(pool.totalStaked)}</div>
              <div className="wk-strip-sub">{formatUsd(pool.totalStaked * w.price)}</div>
            </div>
            <div className="wk-strip-item">
              <div className="wk-strip-label">Taux de staking</div>
              <div className="wk-strip-value">{formatPct(stakingRate * 100)}</div>
              <div className="wk-strip-sub">des WAKATI détenus en app</div>
            </div>
            <div className="wk-strip-item">
              <div className="wk-strip-label">Stakers actifs</div>
              <div className="wk-strip-value">{pool.stakers}</div>
              <div className="wk-strip-sub">sur {inApp.holders} détenteurs</div>
            </div>
            <div className="wk-strip-item">
              <div className="wk-strip-label">Rendement annuel</div>
              <div className="wk-strip-value">{formatPct(pool.apr, 1)}</div>
              <div className="wk-strip-sub">mise minimale {formatToken(pool.minStake)}</div>
            </div>
          </div>

            <div className="wk-grid-2">
              <div className="wk-panel">
                <div className="wk-kv">
                  <div className="wk-kv-row"><span>Émission annuelle estimée</span><span>{formatToken(yearly)} WAKATI</span></div>
                  <div className="wk-kv-row"><span>Par jour, environ</span><span>{formatToken(yearly / 365)} WAKATI</span></div>
                  <div className="wk-kv-row"><span>Valeur annuelle estimée</span><span>{formatUsd(yearly * w.price)}</span></div>
                  <div className="wk-kv-row"><span>Récompenses en attente</span><span>{formatToken(pool.pendingRewards)} WAKATI</span></div>
                  <div className="wk-kv-row"><span>Récompenses déjà versées</span><span>{formatToken(pool.rewardsDistributed)} WAKATI</span></div>
                </div>
              </div>
              <div className="wk-callout wk-callout-warn">
                Les récompenses de staking s'ajoutent à l'offre en app : plus le pool grossit, plus il distribue de nouveaux WAKATI. Au prix actuel ({formatPrice(w.price)}), cela représente {formatUsd(yearly * w.price)} par an.
              </div>
            </div>
          </Section>

          <Section title={`Mouvements sur ${w.flows.days} jours`}>
            <TableWrap>
              <thead>
                <tr>
                  <Th>Mouvement</Th>
                  <Th right>Opérations</Th>
                  <Th right>Quantité</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.label}>
                    <Td>{r.label}</Td>
                    <Td right label="Opérations">{r.t?.count ?? 0}</Td>
                    <Td right label="Quantité">{formatToken(r.t?.total ?? 0)}</Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </Section>
        </>
      )}

      <Section title="Réglages — plans de staking" hint="Plan flexible (retrait à tout moment) ou bloqué (durée fixe, retrait anticipé avec frais optionnel). Le blocage est appliqué côté serveur (fn_stake/fn_unstake).">
        {stakingPools.rows.length === 0 ? (
          <div className="wk-alert-bad">Aucun plan trouvé dans staking_pools.</div>
        ) : (
          stakingPools.rows.map((sp: any) => (
            <SettingsCard returnTo={RETURN}
              key={sp.id}
              title={`${sp.name} (${sp.asset_symbol})`}
              hint={`${sp.staking_type === "locked" ? `Bloqué ${sp.lock_period_days} jours` : "Flexible — retrait à tout moment"}. ${Number(sp.total_staked).toLocaleString("fr-FR")} ${sp.asset_symbol} actuellement en staking sur ce plan.`}
              updatedAt={fmtUpdated(sp.updated_at)}
              action={updateStakingPool}
              headerExtra={
                <ConfirmDeleteButton
                  action={deleteStakingPool}
                  hiddenFields={{ return_to: RETURN, id: sp.id, label: `${sp.name} (${sp.asset_symbol})` }}
                  confirmText={`Supprimer le plan « ${sp.name} » ? Impossible s'il reste des dépôts actifs dessus. Cette action est irréversible.`}
                />
              }
            >
              <input type="hidden" name="id" value={sp.id} />
              <input type="hidden" name="label" value={`${sp.name} (${sp.asset_symbol})`} />
              <TextField label="Nom" name="name" defaultValue={sp.name} />
              <RadioGroup
                label="Type"
                name="staking_type"
                defaultValue={sp.staking_type}
                options={[
                  { value: "flexible", label: "Flexible" },
                  { value: "locked", label: "Bloqué" }
                ]}
              />
              <Field label="Durée (jours)" name="lock_period_days" step="1" defaultValue={sp.lock_period_days} hint="Ignoré si le type est Flexible." />
              <Field label="APR (%)" name="base_apy" defaultValue={sp.base_apy} hint="Récompense/jour = montant × apr / 100 / 365, créditée chaque jour pour TOUS les plans. Plan bloqué : le taux est celui du stake (pris à l'ouverture ou au dernier ajout)." />
              <Field label="Dépôt min" name="min_stake" defaultValue={sp.min_stake} />
              <Field label="Dépôt max (par utilisateur)" name="max_stake" defaultValue={sp.max_stake ?? ""} hint="Vide = illimité." />
              <Field label="Capacité totale du plan" name="max_pool_capacity" defaultValue={sp.max_pool_capacity ?? ""} hint="Vide = illimité. Tous utilisateurs confondus." />
              <Toggle label="Retrait anticipé autorisé" name="instant_unstake_enabled" defaultChecked={sp.instant_unstake_enabled} />
              <Field label="Frais de retrait anticipé (%)" name="instant_unstake_fee_percent" defaultValue={sp.instant_unstake_fee_percent ?? ""} hint="Appliqué si retrait avant la fin du blocage." />
              <Field label="Ordre d'affichage" name="sort_order" step="1" defaultValue={sp.sort_order} />
              <Toggle label="Plan actif" name="is_active" defaultChecked={sp.is_active} />
              <TextField label="Description (visible des utilisateurs)" name="description" defaultValue={sp.description || ""} />
            </SettingsCard>
          ))
        )}

        <div className="wk-settings-card">
          <div className="wk-settings-head">
            <div>
              <h3 className="wk-settings-title">Ajouter un plan de staking</h3>
              <p className="wk-settings-hint">Le blocage est appliqué côté serveur — un plan « Bloqué » empêche vraiment le retrait avant la fin de la durée, sauf si « Retrait anticipé autorisé » est coché.</p>
            </div>
          </div>
          <form action={addStakingPool}>
            <input type="hidden" name="return_to" value={RETURN} />
            <div className="wk-form-grid">
              <TextField label="Nom" name="name" defaultValue="" />
              <AssetSelect label="Actif" name="asset_symbol" defaultValue="WAKATI" assets={assets.rows} />
              <RadioGroup
                label="Type"
                name="staking_type"
                defaultValue="flexible"
                options={[
                  { value: "flexible", label: "Flexible" },
                  { value: "locked", label: "Bloqué" }
                ]}
              />
              <Field label="Durée (jours)" name="lock_period_days" step="1" defaultValue={0} hint="Ignoré si le type est Flexible." />
              <Field label="APR (%)" name="base_apy" defaultValue={0} />
              <Field label="Dépôt min" name="min_stake" defaultValue={0} />
              <Field label="Dépôt max (par utilisateur)" name="max_stake" defaultValue="" hint="Vide = illimité." />
              <Field label="Capacité totale du plan" name="max_pool_capacity" defaultValue="" hint="Vide = illimité." />
              <Toggle label="Retrait anticipé autorisé" name="instant_unstake_enabled" defaultChecked={true} />
              <Field label="Frais de retrait anticipé (%)" name="instant_unstake_fee_percent" defaultValue="" hint="Appliqué si retrait avant la fin du blocage." />
              <Field label="Ordre d'affichage" name="sort_order" step="1" defaultValue={100} />
              <Toggle label="Plan actif" name="is_active" defaultChecked={false} />
              <TextField label="Description (visible des utilisateurs)" name="description" defaultValue="" />
            </div>
            <button type="submit" className="wk-submit-sm">Ajouter le plan</button>
          </form>
        </div>
      </Section>

    </div>
  );
}
