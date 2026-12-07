import { describe, it, expect } from "vitest";
import { summarizeWindows, type Tx } from "@/modules/users/user-analytics";

const prices = new Map<string, number | null>([["FCFA", 0.00165], ["MATIC", 0.0566], ["XYZ", null]]);
const NOW = Date.parse("2026-12-06T12:00:00.000Z");
const day = (n: number) => new Date(NOW - n * 24 * 3600 * 1000).toISOString();
const t = (asset: string, type: string, amount: number, status: string, ageDays: number): Tx => ({ asset_symbol: asset, type, amount, fee: 0, status, created_at: day(ageDays), metadata: null });

describe("résumé 7/30/90 jours", () => {
  it("un dépôt échoué n'est pas un dépôt, mais il compte comme échec", () => {
    const r = summarizeWindows([t("FCFA", "deposit", 699036350, "failed", 2), t("FCFA", "deposit", 1000, "completed", 2)], prices, NOW);
    const w7 = r.rows.find((x) => x.window === "7d")!;
    expect(w7.deposits).toBeCloseTo(1000 * 0.00165, 8);
    expect(w7.depositCount).toBe(1);
    expect(w7.failedCount).toBe(1);
    expect(w7.transactionCount).toBe(2);
  });

  it("valorise en USD au lieu d'additionner des quantités d'actifs différents", () => {
    const r = summarizeWindows([t("FCFA", "deposit", 1000, "completed", 1), t("MATIC", "deposit", 10, "completed", 1)], prices, NOW);
    expect(r.rows.find((x) => x.window === "30d")!.deposits).toBeCloseTo(1000 * 0.00165 + 10 * 0.0566, 8);
  });

  it("signale un actif sans prix au lieu de l'additionner", () => {
    const r = summarizeWindows([t("XYZ", "deposit", 10, "completed", 1)], prices, NOW);
    expect(r.unpriced).toEqual(["XYZ"]);
    expect(r.rows.find((x) => x.window === "7d")!.deposits).toBe(0);
  });

  it("une transaction hors fenêtre n'entre pas dans la fenêtre", () => {
    const r = summarizeWindows([t("FCFA", "deposit", 1000, "completed", 20)], prices, NOW);
    expect(r.rows.find((x) => x.window === "7d")!.deposits).toBe(0);
    expect(r.rows.find((x) => x.window === "30d")!.deposits).toBeCloseTo(1.65, 8);
  });
});
