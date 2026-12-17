import { describe, it, expect } from "vitest";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { searchPages } from "@/core/page-search";
import { canAccess } from "@/core/auth/page-access";
import { SECTIONS, SETTING_LINKS, filterNav, pageIndex, resolveNav } from "@/core/nav-config";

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
// /dashboard/wakati/staking : simple redirection vers /dashboard/staking, gardée pour les anciens liens.
const OUTSIDE_MENU = new Set(["/dashboard/forbidden", "/dashboard/activity", "/dashboard/wakati/staking"]);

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

  it("le href le plus long gagne : /staking est dans Produits, /wakati/prix dans Token WAKATI", () => {
    expect(resolveNav("/dashboard/staking").section?.key).toBe("products");
    expect(resolveNav("/dashboard/wakati/prix").section?.key).toBe("wakati");
    expect(resolveNav("/dashboard/wakati").tab?.label).toBe("Tokenomics");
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
    expect(pageIndex("super_admin").length).toBe(SECTIONS.reduce((n, s) => n + s.tabs.length, 0) + SETTING_LINKS.length);
  });

  it("le support n'a ni trésorerie, ni produits, ni WAKATI, ni finance", () => {
    const keys = filterNav("support").map((s) => s.key);
    for (const k of ["treasury", "products", "wakati", "finance"]) expect(keys).not.toContain(k);
    expect(keys).toContain("clients");
    expect(keys).toContain("home");
  });

  it("un rôle sans accès n'a aucun menu", () => {
    expect(filterNav(null)).toEqual([]);
    expect(pageIndex("inconnu")).toEqual([]);
  });
});

describe("Réglage des frais", () => {
  it("la page de réglage des frais est dans Finance, distincte du suivi des revenus (Frais)", () => {
    const finance = SECTIONS.find((s) => s.key === "finance")!;
    const hrefs = finance.tabs.map((t) => t.href);
    expect(hrefs).toContain("/dashboard/fees");
    expect(hrefs).toContain("/dashboard/fee-settings");
    expect(resolveNav("/dashboard/fee-settings").tab?.label).toBe("Réglage des frais");
    expect(resolveNav("/dashboard/fees").tab?.label).toBe("Frais");
  });
});

describe("Distribution & croissance", () => {
  it("la page est dans Système, avec 7 onglets au plus", () => {
    const system = SECTIONS.find((x) => x.key === "system")!;
    expect(system.tabs.map((t) => t.href)).toContain("/dashboard/growth");
    expect(system.tabs.length).toBeLessThanOrEqual(7);
    expect(resolveNav("/dashboard/growth").tab?.label).toBe("Distribution & croissance");
    expect(resolveNav("/dashboard/telegram").tab?.label).toBe("Bot Telegram");
  });
});

describe("Suppressions de compte", () => {
  it("la page est dans Clients", () => {
    expect(resolveNav("/dashboard/deletions").section?.key).toBe("clients");
    expect(resolveNav("/dashboard/deletions").tab?.label).toBe("Suppressions de compte");
  });
});

describe("Réglages avancés", () => {
  it("la page est dans Finance", () => {
    expect(resolveNav("/dashboard/advanced").section?.key).toBe("finance");
    expect(resolveNav("/dashboard/advanced").tab?.label).toBe("Réglages avancés");
  });
});

describe("Réglages trouvables par la recherche", () => {
  const pages = pageIndex("super_admin");
  const find = (q: string) => searchPages(q, pages)[0]?.href;
  it("le prix du tour de roue se trouve en tapant « prix tour » ou « spin »", () => {
    expect(find("prix tour")).toBe("/dashboard/games/roue#prix");
    expect(find("spin")).toBe("/dashboard/games/roue#prix");
  });
  it("chaque réglage pointe vers une page existante et permise au rôle", () => {
    for (const l of SETTING_LINKS) expect(canAccess("super_admin", l.href.split("#")[0]), l.href).toBe(true);
  });
  it("un rôle sans accès à la trésorerie ne voit pas les réglages de frais", () => {
    const support = pageIndex("support").map((p) => p.href);
    expect(support.some((h) => h.startsWith("/dashboard/fee-settings"))).toBe(false);
  });
});
