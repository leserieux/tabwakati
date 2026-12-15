import { describe, it, expect, vi, beforeEach } from "vitest";

const created: Array<{ url: string; key: string; opts: any }> = [];
vi.mock("@supabase/supabase-js", () => ({
  createClient: (url: string, key: string, opts: any) => { created.push({ url, key, opts }); return { fake: true }; }
}));

describe("client Supabase", () => {
  beforeEach(() => { created.length = 0; vi.resetModules(); process.env.SUPABASE_URL = "http://db.test"; process.env.SUPABASE_SERVICE_ROLE_KEY = "k"; });

  it("ne met jamais les lectures de la base en cache (chiffres toujours frais)", async () => {
    const { getSupabaseAdmin } = await import("@/core/db/supabase");
    getSupabaseAdmin();
    const calls: any[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: any, init: any) => { calls.push({ input, init }); return new Response("{}"); }) as any;
    try {
      await created[0].opts.global.fetch("http://db.test/rest/v1/users", { method: "HEAD", headers: { a: "b" } });
    } finally { globalThis.fetch = original; }
    expect(calls).toHaveLength(1);
    expect(calls[0].init.cache).toBe("no-store");
    expect(calls[0].init.method).toBe("HEAD");
    expect(calls[0].init.headers).toEqual({ a: "b" });
  });
});
