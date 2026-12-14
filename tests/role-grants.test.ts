import { describe, it, expect, afterAll } from "vitest";
import { ensureRoleGrants, currentGrants, grantsOf, setRoleGrants } from "@/core/auth/role-grants";
import { hasPermission } from "@/core/auth/permissions";
import { GRANTS_FIXTURE } from "./setup-grants";

const rows = [
  { role: "support", permission: "dashboard.read" },
  { role: "support", permission: "users.read" },
  { role: "finance", permission: "finance.write" }
];
const okFetch = (data: unknown) => async () => ({ ok: true, json: async () => data });
const base = { supabaseUrl: "http://db.test", serviceKey: "k" };
const T0 = Date.now();

afterAll(() => setRoleGrants(Object.fromEntries(Object.entries(GRANTS_FIXTURE).map(([k, v]) => [k, [...v]])), { pinned: true }));

describe("droits des rôles lus en base", () => {
  it("charge les droits depuis la base et les range par rôle", async () => {
    setRoleGrants(null);
    await ensureRoleGrants({ ...base, now: T0, fetcher: okFetch(rows) });
    expect(currentGrants(T0).support).toEqual(["dashboard.read", "users.read"]);
    expect(hasPermission("support", "users.read")).toBe(true);
    expect(hasPermission("support", "finance.write")).toBe(false);
    expect(hasPermission("finance", "finance.write")).toBe(true);
  });

  it("une permission retirée en base est refusée dès le rechargement (pas de copie en dur)", async () => {
    setRoleGrants(null);
    await ensureRoleGrants({ ...base, now: T0, fetcher: okFetch(rows) });
    await ensureRoleGrants({ ...base, now: T0 + 30_000, fetcher: okFetch(rows.filter((r) => r.permission !== "users.read")) });
    expect(hasPermission("support", "users.read")).toBe(false);
    expect(hasPermission("support", "dashboard.read")).toBe(true);
  });

  it("base injoignable et jamais chargé : tout est refusé, sauf super-admin", async () => {
    setRoleGrants(null);
    await ensureRoleGrants({ ...base, fetcher: async () => { throw new Error("réseau"); } });
    expect(currentGrants()).toEqual({});
    expect(hasPermission("finance", "dashboard.read")).toBe(false);
    expect(hasPermission("viewer", "dashboard.read")).toBe(false);
    expect(hasPermission("super_admin", "finance.write")).toBe(true);
  });

  it("base injoignable : garde les droits connus 10 minutes, puis refuse tout", async () => {
    setRoleGrants(null);
    await ensureRoleGrants({ ...base, now: T0, fetcher: okFetch(rows) });
    await ensureRoleGrants({ ...base, now: T0 + 60_000, fetcher: async () => { throw new Error("réseau"); } });
    expect(currentGrants(T0 + 5 * 60_000).support).toBeDefined();
    expect(currentGrants(T0 + 11 * 60_000)).toEqual({});
  });

  it("une réponse d'erreur de la base ne remplace pas les droits connus", async () => {
    setRoleGrants(null);
    await ensureRoleGrants({ ...base, now: T0, fetcher: okFetch(rows) });
    await ensureRoleGrants({ ...base, now: T0 + 30_000, fetcher: async () => ({ ok: false, json: async () => [] }) });
    expect(hasPermission("support", "users.read")).toBe(true);
  });

  it("les composants client reçoivent les permissions de leur rôle", async () => {
    setRoleGrants(null);
    await ensureRoleGrants({ ...base, now: T0, fetcher: okFetch(rows) });
    expect(grantsOf("support", T0)).toEqual(["dashboard.read", "users.read"]);
    expect(grantsOf(null)).toEqual([]);
    expect(hasPermission("support", "users.read", ["dashboard.read"])).toBe(false);
    expect(hasPermission("support", "users.read", ["users.read"])).toBe(true);
  });
});
