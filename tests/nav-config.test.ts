import { describe, it, expect } from "vitest";
import { NAV, SECTIONS, navSections, resolveNav } from "@/core/nav-config";

describe("navigation : une URL appartient à une seule entrée", () => {
  it("le tableau de bord n'a pas de sous-pages", () => {
    expect(resolveNav("/dashboard").entry?.key).toBe("today");
    expect(resolveNav("/dashboard").tab).toBeNull();
  });

  it("le href le plus long gagne : /dashboard/wakati/staking est dans Staking, pas dans WAKATI", () => {
    expect(resolveNav("/dashboard/wakati/staking").entry?.key).toBe("staking");
    expect(resolveNav("/dashboard/wakati/prix").entry?.key).toBe("wakati");
  });

  it("les pages de /pnl se rangent chacune à leur place", () => {
    expect(resolveNav("/dashboard/pnl").entry?.key).toBe("results");
    expect(resolveNav("/dashboard/pnl/acquisition").entry?.key).toBe("insights");
    expect(resolveNav("/dashboard/pnl/roue").entry?.key).toBe("games");
    expect(resolveNav("/dashboard/pnl/depots").entry?.key).toBe("results");
  });

  it("une sous-page garde l'entrée de sa page parente", () => {
    expect(resolveNav("/dashboard/assets/BTC").entry?.key).toBe("assets");
    expect(resolveNav("/dashboard/users/123").entry?.key).toBe("users");
    expect(resolveNav("/dashboard/custody").entry?.key).toBe("reserves");
    expect(resolveNav("/dashboard/admins").entry?.key).toBe("security");
  });

  it("chaque URL du menu n'apparaît qu'une seule fois", () => {
    const hrefs = NAV.flatMap((e) => (e.tabs ? e.tabs.map((t) => t.href) : [e.href]));
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("chaque entrée appartient à une rubrique qui existe", () => {
    const keys = new Set(SECTIONS.map((s) => s.key));
    expect(NAV.filter((e) => !keys.has(e.section))).toEqual([]);
  });

  it("le super-admin voit toutes les rubriques ; le support n'a ni trésorerie ni finance", () => {
    expect(navSections("super_admin").map((s) => s.key)).toEqual(SECTIONS.map((s) => s.key));
    const support = navSections("support").map((s) => s.key);
    expect(support).not.toContain("treasury");
    expect(support).not.toContain("finance");
    expect(support).toContain("clients");
  });
});
