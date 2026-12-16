import React from "react";
import { updateAssetLogo } from "./logo-actions";

export function AssetLogos({ assets }: { assets: { symbol: string; name: string; icon_url: string | null }[] }) {
  // Les actifs sans logo d'abord : ce sont ceux à compléter.
  const sorted = [...assets].sort((a, b) => Number(!!a.icon_url) - Number(!!b.icon_url));
  return (
    <div className="wk-settings-card">
      <div className="wk-settings-head">
        <div>
          <h3 className="wk-settings-title">Logos des actifs</h3>
          <p className="wk-settings-hint">Colle un lien https ou envoie une image (PNG, JPG, WEBP, carrée de préférence, 512 Ko max).</p>
        </div>
      </div>
      {sorted.map((a) => (
        <form key={a.symbol} action={updateAssetLogo} style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", padding: "8px 0" }}>
          <input type="hidden" name="symbol" value={a.symbol} />
          {a.icon_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={a.icon_url} alt={`Logo ${a.symbol}`} width={32} height={32} style={{ borderRadius: "50%", objectFit: "contain" }} />
          ) : (
            <span aria-label="Pas de logo" style={{ width: 32, height: 32, borderRadius: "50%", border: "1px dashed currentColor", opacity: 0.4 }} />
          )}
          <strong style={{ width: 90 }}>{a.symbol}</strong>
          <input type="url" name="icon_url" placeholder="https://…" aria-label={`Lien du logo ${a.symbol}`} className="wk-input-sm" style={{ flex: "1 1 220px", textAlign: "left" }} />
          <input type="file" name="icon_file" accept="image/png,image/jpeg,image/webp" aria-label={`Image du logo ${a.symbol}`} />
          <button type="submit" className="wk-submit-sm">Enregistrer le logo</button>
        </form>
      ))}
    </div>
  );
}
