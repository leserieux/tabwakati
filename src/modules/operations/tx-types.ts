import { getSupabaseAdmin } from "@/core/db/data";

/**
 * Types de transactions lus dans la table `transaction_types` (libellé français, catégorie, ancien type).
 * La console n'a donc plus sa propre liste : un nouveau type créé en base apparaît avec son libellé sans redéploiement.
 * Les libellés du code (TX_TYPE_LABELS) ne servent que de secours si la base est injoignable.
 */
export interface TxTypeInfo { code: string; label: string; category: string | null; isLegacy: boolean; isInformational: boolean }

const TTL_MS = 60_000;
let cache: Map<string, TxTypeInfo> | null = null;
let loadedAt = 0;
let inflight: Promise<void> | null = null;

export async function ensureTxTypes(now = Date.now()): Promise<void> {
  if (cache && now - loadedAt < TTL_MS) return;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const { data, error } = await getSupabaseAdmin().from("transaction_types").select("code, label_fr, category, is_legacy, is_informational");
      if (error || !data) return;
      const map = new Map<string, TxTypeInfo>();
      for (const r of data as Array<{ code: string; label_fr: string | null; category: string | null; is_legacy: boolean; is_informational: boolean }>) {
        if (r.code) map.set(r.code, { code: r.code, label: r.label_fr?.trim() || r.code, category: r.category, isLegacy: !!r.is_legacy, isInformational: !!r.is_informational });
      }
      cache = map;
      loadedAt = now;
    } catch {
      /* base injoignable : on garde le cache précédent, sinon les libellés de secours du code */
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** Libellé de la base si le type est connu, sinon undefined (le code applique alors son libellé de secours). */
export function txTypeInfo(code: string): TxTypeInfo | undefined {
  return cache?.get(code);
}

/** Liste pour un menu déroulant : tous les types de la base, triés par libellé ; les anciens sont signalés. */
export function txTypeOptionsFromDb(): Array<[string, string]> | null {
  if (!cache || cache.size === 0) return null;
  return [...cache.values()]
    .map((t) => [t.code, t.isLegacy ? `${t.label} (ancien)` : t.label] as [string, string])
    .sort((a, b) => a[1].localeCompare(b[1], "fr"));
}

/** Pour les tests. */
export function setTxTypesForTests(rows: TxTypeInfo[] | null): void {
  cache = rows ? new Map(rows.map((r) => [r.code, r])) : null;
  loadedAt = Date.now();
}
