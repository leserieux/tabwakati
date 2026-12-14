import { ensureTxTypes } from "@/modules/operations/tx-types";
import { ensureRoleGrants } from "@/core/auth/role-grants";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/core/db/data";
import { getRequestSession, unauthorized, forbidden, sessionCan } from "@/core/auth/guards";
import { txStatusLabel, txStatusTone, txTypeLabel } from "@/modules/operations/transactions";
import { failureSummary } from "@/modules/operations/failure-reason";

export const runtime = "nodejs";
const MAX_ROWS = 5000;

function csvEscape(value: unknown): string {
  const text = value === null || value === undefined ? "" : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  await ensureTxTypes();
  const session = getRequestSession(req);
  if (!session) return unauthorized();
  await ensureRoleGrants();
  if (!sessionCan(session, "exports.run")) return forbidden("Ton rôle ne permet pas les exports.");

  const asset = req.nextUrl.searchParams.get("asset") || undefined;
  const db = getSupabaseAdmin();
  let query = db
    .from("transactions")
    .select("id, type, asset_symbol, amount, fee, status, network, tx_hash, created_at, metadata")
    .eq("user_id", params.id)
    .order("created_at", { ascending: false })
    .limit(MAX_ROWS);
  if (asset) query = query.eq("asset_symbol", asset);

  const { data, error } = await query;
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const header = ["date_utc", "id", "type", "actif", "montant", "frais", "statut", "reseau", "tx_hash", "raison_echec"];
  const lines = [header.join(",")];
  for (const row of (data || []) as any[]) {
    lines.push([
      row.created_at,
      row.id,
      txTypeLabel(row.type),
      row.asset_symbol,
      row.amount,
      row.fee ?? "",
      txStatusLabel(row.status),
      row.network ?? "",
      row.tx_hash ?? "",
      txStatusTone(row.status) === "bad" ? failureSummary(row.type, row.metadata) : ""
    ].map(csvEscape).join(","));
  }

  const suffix = asset ? `_${asset.toLowerCase()}` : "";
  return new NextResponse("\uFEFF" + lines.join("\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="user_${params.id}${suffix}_transactions.csv"`
    }
  });
}
