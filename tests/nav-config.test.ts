import { describe, it, expect } from "vitest";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { SECTIONS, WAKATI_PAGES, filterNav, pageIndex, resolveNav } from "@/core/nav-config";

/** Pages du dashboard trouvées sur le disque (`page.tsx`), sous forme d'URL ; un segment dynamique [x] est retiré (la page fille garde la rubrique de sa mère). */
function dashboardRoutes(dir = join(process.cwd(), "src/app/dashboard"), prefix = "/dashboard"): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      out.push(...dashboardRoutes(full, name.startsWith("[") ? prefix : `${prefix}/${name}`));
    } else if (name === "page.tsx") {
      out.push(prefix);
    }
  }
  return out;
}

/** Pages volontairement absentes du menu. */
const OUTSIDE_MENU = new Set(["/dashboard/forbidden", "/dashboard/activity"]);

describe("menu : limites de conception (voir README, section Navigation)", () => {
  it("8 rubriques au plus dans la barre latérale, 7 onglets au plus par rubrique", () => {
    expect(SECTIONS.length).toBeLessThanOrEqual(8);
    for (const s of SECTIONS) expect(s.tabs.length, s.label).toBeLessThanOrEqual(7);
  });

  it("chaque URL du menu n'apparaît qu'une seule fois (une page = une seule place)", () => {
    const hrefs = SECTIONS.flatMap((s) => s.tabs.map((t) => t.href));
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("chaque rubrique a une clé et un libellé uniques", () => {
    expect(new Set(SECTIONS.map((s) => s.key)).size).toBe(SECTIONS.length);
    expect(new Set(SECTIONS.map((s) => s.label)).size).toBe(SECTIONS.length);
  });
});

describe("menu : aucune page du dashboard n'est orpheline", () => {
  it("toute page du disque est atteignable par un onglet", () => {
    const orphans = [...new Set(dashboardRoutes())].filter((r) => !OUTSIDE_MENU.has(r) && resolveNav(r).tab === null);
    expect(orphans).toEqual([]);
  });

  it("tout onglet du menu pointe vers une page qui existe", () => {
    const routes = new Set(dashboardRoutes());
    const missing = SECTIONS.flatMap((s) => s.tabs.map((t) => t.href)).filter((h) => !routes.has(h));
    expect(missing).toEqual([]);
  });
});

describe("menu : une URL appartient à une seule rubrique", () => {
  it("l'état du jour est dans Accueil, et seul /dashboard l'active", () => {
    expect(resolveNav("/dashboard").section?.key).toBe("home");
    expect(resolveNav("/dashboard").tab?.label).toBe("État du jour");
    expect(resolveNav("/dashboard/forbidden").section).toBeNull();
  });

  it("l'ancienne page /activity retombe sur l'état du jour", () => {
    expect(resolveNav("/dashboard/activity").tab?.href).toBe("/dashboard");
  });

  it("le WAKATI est traité comme un actif : pas de rubrique à lui, un seul onglet dans Trésorerie", () => {
    expect(SECTIONS.map((s) => s.key)).not.toContain("wakati");
    expect(resolveNav("/dashboard/staking").section?.key).toBe("products");
    expect(resolveNav("/dashboard/wakati").section?.key).toBe("treasury");
    expect(resolveNav("/dashboard/wakati").tab?.label).toBe("WAKATI");
    expect(resolveNav("/dashboard/wakati/prix").section?.key).toBe("treasury");
    expect(resolveNav("/dashboard/wakati/burns").tab?.label).toBe("WAKATI");
  });

  it("les pages propres au WAKATI restent trouvables par la recherche de page", () => {
    const entries = pageIndex("super_admin").map((p) => p.href);
    for (const p of WAKATI_PAGES) expect(entries).toContain(p.href);
  });

  it("les pages de /pnl se rangent chacune à leur place", () => {
    expect(resolveNav("/dashboard/pnl").section?.key).toBe("finance");
    expect(resolveNav("/dashboard/pnl/depots").section?.key).toBe("finance");
    expect(resolveNav("/dashboard/pnl/acquisition").section?.key).toBe("clients");
    expect(resolveNav("/dashboard/pnl/utilisateurs").section?.key).toBe("clients");
    expect(resolveNav("/dashboard/pnl/roue").section?.key).toBe("products");
  });

  it("une sous-page garde l'onglet de sa page mère", () => {
    expect(resolveNav("/dashboard/users/123").tab?.href).toBe("/dashboard/users");
    expect(resolveNav("/dashboard/assets/BTC").section?.key).toBe("treasury");
  });

  it("les pages d'argent sont rangées : dépôts et collecte dans Mouvements, coffre dans Trésorerie", () => {
    expect(resolveNav("/dashboard/deposits").section?.key).toBe("movements");
    expect(resolveNav("/dashboard/sweep").section?.key).toBe("movements");
    expect(resolveNav("/dashboard/custody").section?.key).toBe("treasury");
    expect(resolveNav("/dashboard/staking-plan").section?.key).toBe("treasury");
  });

  it("les validations et les contrôles sont dans Accueil (ce qui demande une action)", () => {
    expect(resolveNav("/dashboard/approvals").section?.key).toBe("home");
    expect(resolveNav("/dashboard/controls").section?.key).toBe("home");
    expect(resolveNav("/dashboard/admins").section?.key).toBe("system");
  });
});

describe("menu filtré par rôle", () => {
  it("le super-admin voit toutes les rubriques et toutes les pages", () => {
    expect(filterNav("super_admin").map((s) => s.key)).toEqual(SECTIONS.map((s) => s.key));
    expect(pageIndex("super_admin").length).toBe(SECTIONS.reduce((n, s) => n + s.tabs.reduce((m, t) => m + 1 + (t.subpages?.length ?? 0), 0), 0));
  });

  it("le support n'a ni trésorerie (WAKATI compris), ni produits, ni finance", () => {
    const keys = filterNav("support").map((s) => s.key);
    for (const k of ["treasury", "products", "finance"]) expect(keys).not.toContain(k);
    expect(keys).toContain("clients");
    expect(keys).toContain("home");
  });

  it("un rôle sans accès n'a aucun menu", () => {
    expect(filterNav(null)).toEqual([]);
    expect(pageIndex("inconnu")).toEqual([]);
  });
});
