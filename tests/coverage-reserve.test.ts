import { describe, it, expect } from "vitest";
import { computeCoverage } from "@/core/valuation";

describe("computeCoverage : couverture avec la réserve de la plateforme", () => {
  it("sans réserve, les deux lectures sont identiques", () => {
    const c = computeCoverage([{ asset: "FCFA", owed: 1000, held: 800, price: 0.002 }]);
    expect(c.coveragePct).toBeCloseTo(80, 5);
    expect(c.coverageWithReservePct).toBeCloseTo(80, 5);
    expect(c.missingWithReserveUsd).toBeCloseTo(c.missingUsd, 8);
  });

  it("cas réel FCFA : utilisateurs seuls ≈ 77 %, avec la réserve financée ≈ 64 %", () => {
    const c = computeCoverage([{ asset: "FCFA", owed: 3695.757, held: 2853.65, price: 0.00165024, reserve: 777.63 }]);
    expect(c.coveragePct).toBeCloseTo(77.2, 1);
    expect(c.coverageWithReservePct).toBeCloseTo(63.8, 1);
    expect(c.missingUsd).toBeCloseTo(1.39, 2);
    expect(c.missingWithReserveUsd).toBeCloseTo(2.67, 2);
  });

  it("un actif sans prix valide reste exclu des deux calculs", () => {
    const c = computeCoverage([{ asset: "XYZ", owed: 10, held: 0, price: null, reserve: 5 }]);
    expect(c.unpriced).toEqual(["XYZ"]);
    expect(Number.isNaN(c.coverageWithReservePct)).toBe(true);
  });

  it("un surplus sur un actif ne compense pas le manque d'un autre (réserve comprise)", () => {
    const c = computeCoverage([
      { asset: "A", owed: 100, held: 500, price: 1, reserve: 50 },
      { asset: "B", owed: 100, held: 0, price: 1, reserve: 0 }
    ]);
    expect(c.missingUsd).toBeCloseTo(100, 8);
    expect(c.missingWithReserveUsd).toBeCloseTo(100, 8);
  });
});
