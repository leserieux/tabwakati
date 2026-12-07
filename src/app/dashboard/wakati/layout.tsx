import { loadWakati } from "@/modules/wakati/wakati";
import { formatPrice, formatPct, formatDateTime } from "@/core/format";
import { Pill, Icon } from "@/components/ui";
import WakatiTabs from "./wakati-tabs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * En-tête volontairement discret : le WAKATI est un actif parmi d'autres (voir Trésorerie › Actifs), pas le centre de
 * la console. Une ligne d'identité + les sous-onglets de ses pages propres.
 */
export default async function WakatiLayout({ children }: { children: React.ReactNode }) {
  const w = await loadWakati();
  const atFloor = w.state ? w.price <= w.state.floorUsd * 1.0001 : false;

  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", margin: "0 0 12px" }}>
        <strong style={{ color: "var(--ink)", fontSize: 16 }}>WAKATI</strong>
        <span className="wk-hint">Jeton interne · suivi uniquement dans l'application</span>
        {atFloor && <Pill tone="warn">Prix au plancher</Pill>}
        <span className="wk-hint" style={{ marginLeft: "auto" }}>
          {formatPrice(w.price)} ({formatPct(w.change24h, 2)} sur 24 h) · actualisé le {formatDateTime(new Date())}
        </span>
        <a className="wk-btn" href="">
          <Icon name="refresh" size={15} />
          Actualiser
        </a>
      </div>
      <WakatiTabs />
      {children}
    </div>
  );
}
