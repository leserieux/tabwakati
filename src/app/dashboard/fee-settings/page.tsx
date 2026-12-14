import React from "react";
import { getSupabaseAdmin, q } from "@/core/db/data";
import { formatNumber, formatDateTime } from "@/core/format";
import { PageHeader, Section, TableWrap, Th, Td, Pill, ErrorNote } from "@/components/ui";
import { Field, SettingsCard, SettingsMessages } from "@/components/settings-form";
import { updateFees } from "./actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type SP = { saved?: string; error?: string; msg?: string; pending?: string };

const fmt = (n: unknown, max = 4) => (typeof n === "number" && Number.isFinite(n) ? formatNumber(n, max) : "—");
const nums = (rows: any[], key: string): number[] => rows.map((r) => (r[key] == null ? null : Number(r[key]))).filter((v): v is number => v !== null && Number.isFinite(v));
function pctRange(values: number[]): string {
  if (!values.length) return "aucun";
  const mn = Math.min(...values), mx = Math.max(...values);
  return mn === mx ? `${fmt(mn)} %` : `${fmt(mn)} à ${fmt(mx)} %`;
}
const when = (iso?: string | null) => (iso ? formatDateTime(new Date(iso)) : null);

/** Champ numérique d'une ligne de tableau ; il appartient au formulaire `form` (déclaré dans la dernière cellule). */
function NumCell({ form, name, value, label, step = "any" }: { form: string; name: string; value: number | string | null | undefined; label: string; step?: string }) {
  return (
    <Td right label={label}>
      <input form={form} name={name} type="number" step={step} defaultValue={value ?? ""} aria-label={label} className="wk-input-sm" />
    </Td>
  );
}

/** Dernière cellule d'une ligne : le formulaire (champs cachés), le motif obligatoire et le bouton. */
function SaveCell({ form, kind, hidden }: { form: string; kind: string; hidden: Record<string, string | number> }) {
  return (
    <Td label="Enregistrer">
      <form id={form} action={updateFees}>
        <input type="hidden" name="kind" value={kind} />
        {Object.entries(hidden).map(([k, v]) => <input key={k} type="hidden" name={k} value={String(v)} />)}
      </form>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <input form={form} name="reason" required minLength={5} maxLength={300} autoComplete="off" placeholder="Motif (obligatoire)" aria-label="Motif" className="wk-input-sm" style={{ width: 170, textAlign: "left" }} />
        <button form={form} type="submit" className="wk-submit-sm">Enregistrer</button>
      </div>
    </Td>
  );
}

export default async function FeeSettingsPage({ searchParams }: { searchParams: SP }) {
  const db = getSupabaseAdmin();
  const [fx, assets, countries, levels, pools, stakeLoan, collateral, borrow, scoreCfg, scoreAssets, futures, wheel, prediction] = await Promise.all([
    q<any>(db.from("supported_assets").select("symbol, fiat_buy_rate, fiat_sell_rate").eq("symbol", "FCFA").limit(1)),
    q<any>(db.from("supported_assets").select("symbol, name, is_active, withdraw_fee, withdraw_fee_percentage, transfer_fee_percentage, swap_fee_percentage, achat_markup_pct, vente_markdown_pct").order("symbol")),
    q<any>(db.from("payment_countries").select("iso_code, name, currency_code, withdraw_fee, withdraw_fee_percentage, withdraw_enabled, is_active").order("sort_order")),
    q<any>(db.from("user_levels_config").select("level, name, benefits").order("level")),
    q<any>(db.from("staking_pools").select("id, name, asset_symbol, lock_period_days, instant_unstake_enabled, instant_unstake_fee_percent, is_active").order("sort_order")),
    q<any>(db.from("stake_loan_config").select("*").eq("id", 1).limit(1)),
    q<any>(db.from("lending_collateral_config").select("asset_symbol, fixed_fee_amount, liquidation_penalty_pct, is_active").order("asset_symbol")),
    q<any>(db.from("lending_borrow_config").select("asset_symbol, apr_rate_pct, is_active").order("asset_symbol")),
    q<any>(db.from("score_credit_config").select("*").eq("id", 1).limit(1)),
    q<any>(db.from("score_loan_asset_config").select("asset_symbol, apr_rate_pct, fixed_fee_amount, is_active").order("asset_symbol")),
    q<any>(db.from("futures_config").select("*").eq("id", 1).limit(1)),
    q<any>(db.from("wheel_config").select("paid_spin_cost_amount, paid_spin_cost_asset, jackpot_contribution_pct").eq("id", 1).limit(1)),
    q<any>(db.from("prediction_config").select("win_multiplier, currency_symbol").eq("id", 1).limit(1))
  ]);

  const loadErrors = [assets, countries, levels, pools, stakeLoan, collateral, borrow, scoreCfg, scoreAssets, futures].map((r) => r.error).filter(Boolean);
  const fxRow = fx.rows[0];
  const fxSpread = fxRow && Number(fxRow.fiat_buy_rate) > 0 ? ((Number(fxRow.fiat_buy_rate) - Number(fxRow.fiat_sell_rate)) / Number(fxRow.fiat_buy_rate)) * 100 : null;
  const sk = stakeLoan.rows[0], sc = scoreCfg.rows[0], fu = futures.rows[0], wh = wheel.rows[0], pr = prediction.rows[0];
  const discounts = levels.rows.map((l) => Number(l.benefits?.withdrawal_fee_discount)).filter((v) => Number.isFinite(v));
  const dailyFee = fu && Number(fu.fee_interval_seconds) > 0 ? (Number(fu.fee_rate_pct) * 86400) / Number(fu.fee_interval_seconds) : 0;

  // Vue d'ensemble : un frais = une ligne, avec sa valeur actuelle et un lien vers son réglage.
  const overview: { name: string; when: string; value: string; href: string }[] = [
    { name: "Retrait (crypto et monnaies)", when: "À chaque retrait, selon l'actif : montant fixe + pourcentage", value: `Pourcentage : ${pctRange(nums(assets.rows, "withdraw_fee_percentage"))}`, href: "#actifs" },
    { name: "Retrait Mobile Money", when: "À chaque retrait par pays : montant fixe + pourcentage", value: `Pourcentage : ${pctRange(nums(countries.rows, "withdraw_fee_percentage"))}`, href: "#mobile-money" },
    { name: "Remise sur les frais de retrait", when: "Selon le niveau de l'utilisateur", value: discounts.length ? `${fmt(Math.min(...discounts))} à ${fmt(Math.max(...discounts))} %` : "aucune", href: "#niveaux" },
    { name: "Transfert P2P", when: "À chaque transfert entre utilisateurs", value: pctRange(nums(assets.rows, "transfer_fee_percentage")), href: "#actifs" },
    { name: "Swap (échange)", when: "À chaque échange entre deux actifs", value: pctRange(nums(assets.rows, "swap_fee_percentage")), href: "#actifs" },
    { name: "Taux de change du FCFA", when: "Échanges entre FCFA et les autres actifs : l'écart achat/vente est la marge", value: fxRow ? `Achat ${fmt(fxRow.fiat_buy_rate, 2)} · Vente ${fmt(fxRow.fiat_sell_rate, 2)} FCFA pour 1 $` : "—", href: "#change" },
    { name: "Marges d'achat et de vente", when: "Intégrées au prix quand l'utilisateur achète ou vend un actif", value: `Achat ${pctRange(nums(assets.rows, "achat_markup_pct"))} · Vente ${pctRange(nums(assets.rows, "vente_markdown_pct"))}`, href: "#marges" },
    { name: "Achat de WAKATI", when: "À chaque achat de WAKATI avec un autre actif", value: "0,5 % (fixé dans la base, non réglable ici)", href: "#non-reglables" },
    { name: "Retrait anticipé du staking", when: "Si l'utilisateur sort d'un plan avant la fin du blocage", value: pctRange(nums(pools.rows, "instant_unstake_fee_percent")), href: "#staking" },
    { name: "Prêts sur staking", when: "Ouverture et prolongation d'un prêt garanti par un stake", value: sk ? `Ouverture ${fmt(sk.origination_fee_pct)} % · Prolongation ${fmt(sk.extension_fee_pct)} %` : "—", href: "#prets-staking" },
    { name: "Prêts garantis (collatéral)", when: "Frais fixe à l'ouverture, pénalité si liquidation, intérêt annuel", value: `Pénalité ${pctRange(nums(collateral.rows, "liquidation_penalty_pct"))} · Intérêt ${pctRange(nums(borrow.rows, "apr_rate_pct"))}`, href: "#prets-garantis" },
    { name: "Prêts sur score", when: "Prolongation, remboursement en autre actif, intérêt et frais fixe", value: sc ? `Prolongation ${fmt(sc.extension_fee_pct)} % · Autre actif ${fmt(sc.cross_asset_repay_fee_pct)} % · Intérêt ${pctRange(nums(scoreAssets.rows, "apr_rate_pct"))}` : "—", href: "#prets-score" },
    { name: "Futures", when: "Ouverture, fermeture et frais périodiques sur la taille de la position", value: fu ? `Ouverture ${fmt(fu.open_fee_pct)} % · Fermeture ${fmt(fu.close_fee_pct)} % · Périodique ${fmt(fu.fee_rate_pct)} %` : "—", href: "#futures" },
    { name: "Jeux (avantage de la maison)", when: "Roue payante et paris de prédiction", value: `${wh ? `Tour payant ${fmt(wh.paid_spin_cost_amount)} ${wh.paid_spin_cost_asset}` : "—"} · ${pr ? `Gain ×${fmt(pr.win_multiplier)}` : "—"}`, href: "#non-reglables" }
  ];

  return (
    <div>
      <PageHeader title="Réglage des frais" subtitle="Tous les frais de la plateforme au même endroit. Chaque modification demande un motif, passe par la double validation si elle est activée, et est écrite dans le journal d'audit. Pour voir ce que les frais rapportent, ouvre Finance › Frais." />
      <SettingsMessages searchParams={searchParams} />
      <ErrorNote text={loadErrors.length ? `Certaines données n'ont pas pu être lues : ${loadErrors.join(" · ")}` : null} />

      <Section title="Vue d'ensemble" hint="Les valeurs actuelles, résumées. Clique sur « Régler » pour aller à la section.">
        <TableWrap>
          <thead><tr><Th>Frais</Th><Th>Quand il s'applique</Th><Th>Valeur actuelle</Th><Th>{" "}</Th></tr></thead>
          <tbody>
            {overview.map((o) => (
              <tr key={o.name}>
                <Td label="Frais"><strong>{o.name}</strong></Td>
                <Td label="Quand">{o.when}</Td>
                <Td label="Valeur actuelle">{o.value}</Td>
                <Td label=""><a className="wk-link" href={o.href}>Régler →</a></Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
      </Section>

      <div id="actifs">
        <Section title="Retrait, transfert P2P et swap — par actif" hint="Retrait : un montant fixe (dans l'unité de l'actif) plus un pourcentage facultatif (vide = aucun). P2P et swap : pourcentage du montant. Le WAKATI se règle ici comme les autres actifs.">
          <TableWrap>
            <thead><tr><Th>Actif</Th><Th right>Retrait fixe</Th><Th right>Retrait %</Th><Th right>P2P %</Th><Th right>Swap %</Th><Th>Enregistrer</Th></tr></thead>
            <tbody>
              {assets.rows.map((a) => {
                const f = `f-asset-${a.symbol}`;
                return (
                  <tr key={a.symbol}>
                    <Td label="Actif"><strong>{a.symbol}</strong>{!a.is_active && <> <Pill tone="info">Inactif</Pill></>}</Td>
                    <NumCell form={f} name="withdraw_fee" value={a.withdraw_fee} label="Retrait fixe" />
                    <NumCell form={f} name="withdraw_fee_percentage" value={a.withdraw_fee_percentage} label="Retrait %" />
                    <NumCell form={f} name="transfer_fee_percentage" value={a.transfer_fee_percentage} label="P2P %" />
                    <NumCell form={f} name="swap_fee_percentage" value={a.swap_fee_percentage} label="Swap %" />
                    <SaveCell form={f} kind="asset" hidden={{ symbol: a.symbol }} />
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        </Section>
      </div>

      <div id="change">
        <Section title="Taux de change du FCFA" hint="Utilisé quand un utilisateur échange du FCFA contre un autre actif, et inversement. Le taux d'achat est ce que paie l'utilisateur pour 1 $ ; le taux de vente est ce qu'il reçoit pour 1 $. L'écart entre les deux est la marge de la plateforme.">
          {fxRow ? (
            <SettingsCard title="FCFA ↔ dollar" hint={fxSpread !== null ? `Écart actuel : ${fmt(fxSpread)} % entre le taux d'achat et le taux de vente.` : undefined} action={updateFees} requireReason>
              <input type="hidden" name="kind" value="fx" />
              <Field label="Taux d'achat (FCFA pour 1 $)" name="fiat_buy_rate" defaultValue={fxRow.fiat_buy_rate} />
              <Field label="Taux de vente (FCFA pour 1 $)" name="fiat_sell_rate" defaultValue={fxRow.fiat_sell_rate} />
            </SettingsCard>
          ) : <div className="wk-empty">Actif FCFA introuvable.</div>}
        </Section>
      </div>

      <div id="marges">
        <Section title="Marges d'achat et de vente — par actif" hint="Pourcentage ajouté au prix quand l'utilisateur achète (marge d'achat) et retiré quand il vend (marge de vente). Entre 0 % et 20 %. Le changement s'applique à toutes les variantes d'un même actif (ex. USDC sur tous les réseaux).">
          <TableWrap>
            <thead><tr><Th>Actif</Th><Th right>Marge d'achat %</Th><Th right>Marge de vente %</Th><Th>Enregistrer</Th></tr></thead>
            <tbody>
              {assets.rows.map((a) => {
                const f = `f-spread-${a.symbol}`;
                return (
                  <tr key={a.symbol}>
                    <Td label="Actif"><strong>{a.symbol}</strong></Td>
                    <NumCell form={f} name="achat_markup_pct" value={a.achat_markup_pct} label="Marge d'achat %" />
                    <NumCell form={f} name="vente_markdown_pct" value={a.vente_markdown_pct} label="Marge de vente %" />
                    <SaveCell form={f} kind="spread" hidden={{ symbol: a.symbol }} />
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        </Section>
      </div>

      <div id="mobile-money">
        <Section title="Retrait Mobile Money — par pays" hint="Montant fixe (dans la monnaie du pays) plus un pourcentage facultatif (vide = aucun).">
          <TableWrap>
            <thead><tr><Th>Pays</Th><Th right>Frais fixe</Th><Th right>Frais %</Th><Th>Enregistrer</Th></tr></thead>
            <tbody>
              {countries.rows.map((c) => {
                const f = `f-country-${c.iso_code}`;
                return (
                  <tr key={c.iso_code}>
                    <Td label="Pays"><strong>{c.name}</strong> ({c.iso_code}) · {c.currency_code}{!c.withdraw_enabled && <> <Pill tone="info">Retraits coupés</Pill></>}</Td>
                    <NumCell form={f} name="withdraw_fee" value={c.withdraw_fee} label="Frais fixe" />
                    <NumCell form={f} name="withdraw_fee_percentage" value={c.withdraw_fee_percentage} label="Frais %" />
                    <SaveCell form={f} kind="country" hidden={{ iso_code: c.iso_code }} />
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        </Section>
      </div>

      <div id="niveaux">
        <Section title="Remise sur les frais de retrait — par niveau" hint="Pourcentage de remise accordé aux utilisateurs de ce niveau sur leurs frais de retrait (0 % à 100 %).">
          <TableWrap>
            <thead><tr><Th>Niveau</Th><Th right>Remise %</Th><Th>Enregistrer</Th></tr></thead>
            <tbody>
              {levels.rows.map((l) => {
                const f = `f-level-${l.level}`;
                return (
                  <tr key={l.level}>
                    <Td label="Niveau"><strong>{l.level}</strong> · {l.name}</Td>
                    <NumCell form={f} name="withdrawal_fee_discount" value={l.benefits?.withdrawal_fee_discount ?? 0} label="Remise %" />
                    <SaveCell form={f} kind="level" hidden={{ level: l.level }} />
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        </Section>
      </div>

      <div id="staking">
        <Section title="Staking — retrait anticipé" hint="Pourcentage retenu quand l'utilisateur sort d'un plan avant la fin du blocage (vide = aucun frais). Il ne s'applique que si le retrait anticipé est activé sur le plan (réglage dans Produits › Staking).">
          <TableWrap>
            <thead><tr><Th>Plan</Th><Th>Retrait anticipé</Th><Th right>Frais %</Th><Th>Enregistrer</Th></tr></thead>
            <tbody>
              {pools.rows.map((p) => {
                const f = `f-pool-${p.id}`;
                const label = `${p.name ?? p.asset_symbol} (${p.asset_symbol}, ${p.lock_period_days ?? 0} j)`;
                return (
                  <tr key={p.id}>
                    <Td label="Plan"><strong>{p.name ?? p.asset_symbol}</strong> · {p.asset_symbol} · blocage {p.lock_period_days ?? 0} j{!p.is_active && <> <Pill tone="info">Inactif</Pill></>}</Td>
                    <Td label="Retrait anticipé">{p.instant_unstake_enabled ? <Pill tone="ok">Activé</Pill> : <Pill tone="info">Désactivé</Pill>}</Td>
                    <NumCell form={f} name="instant_unstake_fee_percent" value={p.instant_unstake_fee_percent} label="Frais %" />
                    <SaveCell form={f} kind="pool" hidden={{ id: p.id, label }} />
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        </Section>
      </div>

      <div id="prets-staking">
        <Section title="Prêts sur staking" hint="Frais retenus sur le prêt garanti par un stake bloqué. Durées, plafonds et activation se règlent dans Produits › Prêts.">
          {sk ? (
            <SettingsCard title="Frais des prêts sur staking" hint="Pourcentages du montant emprunté, entre 0 % et 20 %." updatedAt={when(sk.updated_at)} action={updateFees} requireReason>
              <input type="hidden" name="kind" value="stake_loan" />
              <Field label="Frais d'ouverture (%)" name="origination_fee_pct" defaultValue={sk.origination_fee_pct} hint="Retenus sur le montant versé." />
              <Field label="Frais de prolongation (%)" name="extension_fee_pct" defaultValue={sk.extension_fee_pct} />
            </SettingsCard>
          ) : <div className="wk-empty">Configuration des prêts sur staking introuvable.</div>}
        </Section>
      </div>

      <div id="prets-garantis">
        <Section title="Prêts garantis par un actif — frais fixe et pénalité de liquidation" hint="Par actif donné en garantie : un frais fixe (dans l'unité de l'actif) à l'ouverture, et le pourcentage retenu si le prêt est liquidé.">
          <TableWrap>
            <thead><tr><Th>Garantie</Th><Th right>Frais fixe</Th><Th right>Pénalité de liquidation %</Th><Th>Enregistrer</Th></tr></thead>
            <tbody>
              {collateral.rows.map((c) => {
                const f = `f-coll-${c.asset_symbol}`;
                return (
                  <tr key={c.asset_symbol}>
                    <Td label="Garantie"><strong>{c.asset_symbol}</strong>{!c.is_active && <> <Pill tone="info">Inactif</Pill></>}</Td>
                    <NumCell form={f} name="fixed_fee_amount" value={c.fixed_fee_amount} label="Frais fixe" />
                    <NumCell form={f} name="liquidation_penalty_pct" value={c.liquidation_penalty_pct} label="Pénalité %" />
                    <SaveCell form={f} kind="collateral" hidden={{ asset_symbol: c.asset_symbol }} />
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        </Section>
        <Section title="Prêts garantis par un actif — intérêt annuel" hint="Taux annuel facturé sur l'actif emprunté (0 % à 200 %).">
          <TableWrap>
            <thead><tr><Th>Actif emprunté</Th><Th right>Intérêt annuel %</Th><Th>Enregistrer</Th></tr></thead>
            <tbody>
              {borrow.rows.map((b) => {
                const f = `f-borrow-${b.asset_symbol}`;
                return (
                  <tr key={b.asset_symbol}>
                    <Td label="Actif"><strong>{b.asset_symbol}</strong>{!b.is_active && <> <Pill tone="info">Inactif</Pill></>}</Td>
                    <NumCell form={f} name="apr_rate_pct" value={b.apr_rate_pct} label="Intérêt annuel %" />
                    <SaveCell form={f} kind="borrow" hidden={{ asset_symbol: b.asset_symbol }} />
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        </Section>
      </div>

      <div id="prets-score">
        <Section title="Prêts sur score de crédit" hint={sc && !sc.is_active ? "Ce produit est actuellement désactivé : les frais sont réglés d'avance et s'appliqueront à sa réouverture." : "Frais des prêts accordés selon le score de l'utilisateur."}>
          {sc ? (
            <SettingsCard title="Frais communs" hint="Prolongation, surcoût d'intérêt pendant une prolongation et remboursement dans un autre actif." updatedAt={when(sc.updated_at)} action={updateFees} requireReason>
              <input type="hidden" name="kind" value="score_config" />
              <Field label="Frais de prolongation (%)" name="extension_fee_pct" defaultValue={sc.extension_fee_pct} />
              <Field label="Surcoût d'intérêt en prolongation (points)" name="extension_apr_surcharge_pct" defaultValue={sc.extension_apr_surcharge_pct} hint="Ajouté au taux annuel pendant une prolongation." />
              <Field label="Remboursement en autre actif (%)" name="cross_asset_repay_fee_pct" defaultValue={sc.cross_asset_repay_fee_pct} />
            </SettingsCard>
          ) : <div className="wk-empty">Configuration des prêts sur score introuvable.</div>}
          <TableWrap>
            <thead><tr><Th>Actif prêté</Th><Th right>Intérêt annuel %</Th><Th right>Frais fixe</Th><Th>Enregistrer</Th></tr></thead>
            <tbody>
              {scoreAssets.rows.map((s) => {
                const f = `f-score-${s.asset_symbol}`;
                return (
                  <tr key={s.asset_symbol}>
                    <Td label="Actif"><strong>{s.asset_symbol}</strong>{!s.is_active && <> <Pill tone="info">Inactif</Pill></>}</Td>
                    <NumCell form={f} name="apr_rate_pct" value={s.apr_rate_pct} label="Intérêt annuel %" />
                    <NumCell form={f} name="fixed_fee_amount" value={s.fixed_fee_amount} label="Frais fixe" />
                    <SaveCell form={f} kind="score_asset" hidden={{ asset_symbol: s.asset_symbol }} />
                  </tr>
                );
              })}
            </tbody>
          </TableWrap>
        </Section>
      </div>

      <div id="futures">
        <Section title="Futures" hint="Marges, leviers et plafonds se règlent dans Produits › Futures. Les frais sont des pourcentages de la taille de la position (marge × levier).">
          {fu ? (
            <SettingsCard title="Frais futures" hint="Chaque frais : entre 0 % et 2 % de la taille. Les frais périodiques sont prélevés sur la marge à chaque intervalle." updatedAt={when(fu.updated_at) ? `${when(fu.updated_at)}${fu.updated_by ? ` par ${fu.updated_by}` : ""}` : null} action={updateFees} requireReason>
              <input type="hidden" name="kind" value="futures" />
              <Field label="Frais d'ouverture (%)" name="open_fee_pct" defaultValue={fu.open_fee_pct} />
              <Field label="Frais de fermeture (%)" name="close_fee_pct" defaultValue={fu.close_fee_pct} />
              <Field label="Frais périodiques (%)" name="fee_rate_pct" defaultValue={fu.fee_rate_pct} hint={dailyFee > 0 ? `Actuellement ≈ ${fmt(dailyFee)} % de la taille par jour.` : "Aucun frais périodique."} />
              <Field label="Intervalle des frais périodiques (secondes)" name="fee_interval_seconds" step="1" defaultValue={fu.fee_interval_seconds} hint="0 = désactivé, sinon 60 s minimum (3600 = 1 heure)." />
            </SettingsCard>
          ) : <div className="wk-empty">Configuration futures introuvable.</div>}
        </Section>
      </div>

      <div id="non-reglables">
        <Section title="Frais qui ne se règlent pas ici" hint="Pour être complet : ces frais existent mais leur réglage vit ailleurs.">
          <TableWrap>
            <thead><tr><Th>Frais</Th><Th>Valeur actuelle</Th><Th>Où le régler</Th></tr></thead>
            <tbody>
              <tr>
                <Td label="Frais"><strong>Achat de WAKATI</strong></Td>
                <Td label="Valeur actuelle">0,5 % du montant, en plus du prix</Td>
                <Td label="Où le régler">Valeur fixée dans la fonction SQL <code>buy_wakati_with_asset</code> : la rendre réglable demande une modification de la base.</Td>
              </tr>
              <tr>
                <Td label="Frais"><strong>Roue — tour payant</strong></Td>
                <Td label="Valeur actuelle">{wh ? `${fmt(wh.paid_spin_cost_amount)} ${wh.paid_spin_cost_asset} · part du jackpot ${fmt(wh.jackpot_contribution_pct)} %` : "—"}</Td>
                <Td label="Où le régler"><a className="wk-link" href="/dashboard/pnl/roue">Produits › Roue</a></Td>
              </tr>
              <tr>
                <Td label="Frais"><strong>Paris de prédiction</strong></Td>
                <Td label="Valeur actuelle">{pr ? `Gain ×${fmt(pr.win_multiplier)} (${pr.currency_symbol})` : "—"}</Td>
                <Td label="Où le régler"><a className="wk-link" href="/dashboard/games">Produits › Jeux</a></Td>
              </tr>
            </tbody>
          </TableWrap>
        </Section>
      </div>
    </div>
  );
}
