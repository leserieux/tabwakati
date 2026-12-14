/**
 * Droits des rôles admin : la source de vérité est la table `admin_role_permissions` (Supabase), pas le code.
 *
 * Ce module fonctionne dans le middleware (Edge) comme côté serveur (Node) : un simple `fetch` vers l'API REST de la base,
 * avec la clé de service, jamais exposée au navigateur. Les droits sont gardés 20 s en mémoire.
 *
 * Règle de sécurité : si les droits ne peuvent pas être lus (base injoignable, jamais chargés, ou trop anciens),
 * AUCUN rôle autre que super-admin n'a de droit. On refuse plutôt que d'autoriser sur des droits périmés.
 */

export type GrantMap = Record<string, readonly string[]>;

const TTL_MS = 20_000;
const STALE_MAX_MS = 10 * 60_000;

let grants: GrantMap | null = null;
let loadedAt = 0;
let pinned = false;
let inflight: Promise<void> | null = null;

type Fetcher = (url: string, init: { headers: Record<string, string>; cache: "no-store" }) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

/** Fixe les droits en mémoire (tests, ou hydratation). `pinned` : ne s'périme jamais. */
export function setRoleGrants(map: GrantMap | null, opts: { at?: number; pinned?: boolean } = {}): void {
  grants = map;
  loadedAt = opts.at ?? Date.now();
  pinned = opts.pinned ?? false;
}

/** Droits connus de ce processus. Vides (= tout refusé hors super-admin) s'ils n'ont jamais été lus ou sont trop anciens. */
export function currentGrants(now = Date.now()): GrantMap {
  if (!grants) return {};
  if (!pinned && now - loadedAt > STALE_MAX_MS) return {};
  return grants;
}

/** Permissions d'un rôle (pour les passer à un composant client, qui ne peut pas lire la base). */
export function grantsOf(role: string | null | undefined, now = Date.now()): string[] {
  if (!role) return [];
  return [...(currentGrants(now)[role] ?? [])];
}

function toMap(rows: unknown): GrantMap | null {
  if (!Array.isArray(rows)) return null;
  const map: Record<string, string[]> = {};
  for (const r of rows as Array<{ role?: unknown; permission?: unknown }>) {
    if (typeof r?.role !== "string" || typeof r?.permission !== "string") continue;
    (map[r.role] ??= []).push(r.permission);
  }
  return map;
}

/** Recharge les droits depuis la base si ceux en mémoire ont plus de 20 s. À appeler (await) avant tout contrôle de droits. */
export async function ensureRoleGrants(opts: { now?: number; supabaseUrl?: string; serviceKey?: string; fetcher?: Fetcher } = {}): Promise<void> {
  const now = opts.now ?? Date.now();
  if (pinned) return;
  if (grants && now - loadedAt < TTL_MS) return;
  if (inflight) return inflight;

  const url = opts.supabaseUrl ?? process.env.SUPABASE_URL;
  const key = opts.serviceKey ?? process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return; // pas de base configurée : on garde l'état (vide = tout refusé)
  const fetcher = opts.fetcher ?? (fetch as unknown as Fetcher);

  inflight = (async () => {
    try {
      const res = await fetcher(`${url}/rest/v1/admin_role_permissions?select=role,permission`, {
        headers: { apikey: key, Authorization: `Bearer ${key}` },
        cache: "no-store"
      });
      if (!res.ok) return;
      const map = toMap(await res.json());
      if (map) { grants = map; loadedAt = now; }
    } catch {
      /* base injoignable : on garde les droits précédents jusqu'à leur péremption (10 min), puis tout est refusé */
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}
