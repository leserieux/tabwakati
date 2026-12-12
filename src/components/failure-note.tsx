import React from "react";
import { describeFailure, OWNER_LABELS } from "@/modules/operations/failure-reason";
import { txStatusTone, txTypeLabel } from "@/modules/operations/transactions";
import { formatDateTime } from "@/core/format";

/**
 * Raison d'un échec, à poser sous le statut d'une transaction. N'affiche rien si la transaction n'a pas échoué.
 * La ligne courte est toujours visible ; le détail (message brut, référence, que faire) se déplie.
 */
export function FailureNote({ type, status, metadata }: { type: string; status: string | null | undefined; metadata: unknown }) {
  if (txStatusTone(status) !== "bad") return null;
  const f = describeFailure(type, metadata);
  const refunded = f.refundedAt ? `Remboursement enregistré le ${formatDateTime(new Date(f.refundedAt))}` : "Aucune trace de remboursement dans la transaction";
  const refundable = type === "withdrawal" || type === "airtime_purchase";

  return (
    <div style={{ marginTop: 6, maxWidth: 340 }}>
      <div style={{ color: f.unknown ? "var(--warn)" : "var(--bad)", fontSize: 13, fontWeight: 600, lineHeight: 1.35 }}>{f.title}</div>
      <details style={{ marginTop: 2 }}>
        <summary className="wk-asset-sub" style={{ cursor: "pointer" }}>Détail et que faire</summary>
        <div style={{ fontSize: 13, lineHeight: 1.45, marginTop: 6 }}>
          <p style={{ margin: "0 0 6px" }}><strong>{OWNER_LABELS[f.owner]}.</strong> {f.advice}</p>
          {f.raw && !f.unknown && <p className="wk-asset-sub" style={{ margin: "0 0 4px", wordBreak: "break-word" }}>Message enregistré : {f.raw}</p>}
          {f.technical && <p className="wk-asset-sub" style={{ margin: "0 0 4px", wordBreak: "break-word" }}>Détail technique : {f.technical}</p>}
          {(f.provider || f.code || f.stage || f.reference) && (
            <p className="wk-asset-sub" style={{ margin: "0 0 4px", wordBreak: "break-word" }}>
              {[f.provider && `Fournisseur : ${f.provider}`, f.code && `Code : ${f.code}`, f.stage && `Étape : ${f.stage}`, f.reference && `Réf. externe : ${f.reference}`].filter(Boolean).join(" · ")}
            </p>
          )}
          {refundable && <p className="wk-asset-sub" style={{ margin: 0 }}>{txTypeLabel(type)} · {refunded}.</p>}
        </div>
      </details>
    </div>
  );
}
