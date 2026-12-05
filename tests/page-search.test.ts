import { describe, it, expect } from "vitest";
import { pageIndex } from "@/core/nav-config";
import { normalize, searchPages } from "@/core/page-search";

const pages = pageIndex("super_admin");
const first = (q: string) => searchPages(q, pages)[0]?.href;

describe("recherche de page", () => {
  it("ignore les accents et la casse", () => {
    expect(normalize("Dépôts À VÉRIFIER")).toBe("depots a verifier");
    expect(first("DEPOTS")).toBe("/dashboard/deposits");
  });

  it("retrouve une page par un ancien mot (mots-clés)", () => {
    expect(first("sweep")).toBe("/dashboard/sweep");
    expect(first("balayage")).toBe("/dashboard/sweep");
    expect(first("custody")).toBe("/dashboard/custody");
  });

  it("un mot qui commence le nom passe avant un simple mot-clé", () => {
    expect(first("frais")).toBe("/dashboard/fees");
    expect(first("burn")).toBe("/dashboard/wakati/burns");
    expect(first("telegram")).toBe("/dashboard/telegram");
  });

  it("tous les mots tapés doivent correspondre", () => {
    expect(first("wakati prix")).toBe("/dashboard/wakati/prix");
    expect(searchPages("wakati zzzzz", pages)).toEqual([]);
  });

  it("trouve le P&L malgré le caractère spécial", () => {
    expect(first("p&l")).toBe("/dashboard/pnl");
  });

  it("une saisie vide ne renvoie rien (le composant propose alors les rubriques)", () => {
    expect(searchPages("   ", pages)).toEqual([]);
  });

  it("respecte la limite de résultats", () => {
    expect(searchPages("a", pages, 3).length).toBeLessThanOrEqual(3);
  });

  it("ne propose jamais une page que le rôle ne peut pas ouvrir", () => {
    const support = pageIndex("support");
    expect(searchPages("tresorerie", support)).toEqual([]);
    expect(searchPages("custody", support)).toEqual([]);
  });
});
