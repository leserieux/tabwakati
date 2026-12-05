import { describe, it, expect } from "vitest";
import { computeFlows, CATS, type PnlGroup } from "@/modules/revenue/pnl";

const NOW = Date.parse("2026-12-06T12:00:00.000Z");
const valuer = { priceAtEx: (asset: string) => ({ price: asset === "WAKATI" ? 0.001 : 1, basis: "day" as const }) };
// Pour periodDays = 30 les bornes sont [now-60j, now-30j, now+1] : un flux des 30 derniers jours est dans le segment 2.
const g = (cat: string, asset: string, amount: number, cnt = 1): PnlGroup => ({ cat: cat as any, asset_symbol: asset, day: "2026-12-04", seg: 2, cnt, amount_sum: amount });

describe("résultat : bonus du canal et dettes récupérées", () => {
  it("les dettes récupérées s'ajoutent (+) et compensent les prêts en défaut (−)", () => {
    expect(CATS.recovered.sign).toBe(1);
    const r = computeFlows([g("defaults", "WAKATI", 1000), g("recovered", "WAKATI", 400)], valuer, NOW, 30);
    expect(r.current.byCat.defaults.usd).toBeCloseTo(-1, 8);
    expect(r.current.byCat.recovered.usd).toBeCloseTo(0.4, 8);
    expect(r.current.net).toBeCloseTo(-0.6, 8);
  });

  it("le bonus du canal compte comme un coût dans la ligne des bonus", () => {
    const r = computeFlows([g("fees", "FCFA", 10), g("referral", "WAKATI", 5000, 3)], valuer, NOW, 30);
    expect(r.current.byCat.referral.usd).toBeCloseTo(-5, 8);
    expect(r.current.byCat.referral.count).toBe(3);
    expect(r.current.net).toBeCloseTo(5, 8);
  });
});
