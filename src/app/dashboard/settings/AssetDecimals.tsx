import React from "react";
import { updateAssetDecimals } from "./logo-actions";

export function AssetDecimals({ assets }: { assets: { symbol: string; decimals: number }[] }) {
  return (
    <div className="wk-settings-card">
      <div className="wk-settings-head">
        <div>
          <h3 className="wk-settings-title">Décimales des actifs</h3>
          <p className="wk-settings-hint">Reprends la valeur du contrat (visible sur l’explorateur du réseau). Verrouillé dès qu’un client a utilisé l’actif.</p>
        </div>
      </div>
      {assets.map((a) => (
        <form key={`${a.symbol}-${a.decimals}`} action={updateAssetDecimals} style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", padding: "6px 0" }}>
          <input type="hidden" name="symbol" value={a.symbol} />
          <strong style={{ width: 90 }}>{a.symbol}</strong>
          <input type="number" name="decimals" min={0} max={18} step={1} required defaultValue={a.decimals} aria-label={`Décimales ${a.symbol}`} className="wk-input-sm" style={{ width: 90 }} />
          <button type="submit" className="wk-submit-sm">Enregistrer</button>
        </form>
      ))}
    </div>
  );
}
