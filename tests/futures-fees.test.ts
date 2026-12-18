import { describe, it, expect } from "vitest";
import { buildAlerts, type FuturesHealth } from "@/modules/products/futures";

const health = (over: Partial<FuturesHealth> = {}): FuturesHealth => ({
  stale_markets: null, price: 45000, price_age_s: 2, cron_found: true, cron_active: true, cron_schedule: "5 seconds",
  cron_last_run: "2026-12-17T22:00:00Z", cron_last_age_s: 3, cron_last_status: "succeeded", cron_last_message: "1 row",
  stale_open_positions: 0, ledger_expected_net: 100, ledger_actual_net: 100, ledger_diff: 0,
  fees_expected: 281.35, fees_booked: 281.35, fees_diff: 0, ...over
});

describe("rapprochement des frais futures (positions ↔ registre platform_fees)", () => {
  it("aucune alerte quand les frais versés à la plateforme correspondent aux frais dus", () => {
    expect(buildAlerts(null, health())).toEqual([]);
  });

  it("alerte critique quand un frais n'a pas été encaissé (versé < dû)", () => {
    const a = buildAlerts(null, health({ fees_booked: 270, fees_diff: -11.35 }));
    expect(a).toHaveLength(1);
    expect(a[0].tone).toBe("bad");
    expect(a[0].text).toMatch(/Frais futures non rapprochés/);
    expect(a[0].text).toMatch(/pas été encaissé/);
  });

  it("alerte critique quand un frais a été encaissé en trop (versé > dû)", () => {
    const a = buildAlerts(null, health({ fees_booked: 290, fees_diff: 8.65 }));
    expect(a[0].tone).toBe("bad");
    expect(a[0].text).toMatch(/en trop/);
  });

  it("tolère un écart d'arrondi inférieur à 0,01", () => {
    expect(buildAlerts(null, health({ fees_diff: 0.004 }))).toEqual([]);
  });

  it("l'écart de frais est indépendant du rapprochement des transactions", () => {
    const a = buildAlerts(null, health({ ledger_diff: 3, ledger_actual_net: 103 }));
    expect(a).toHaveLength(1);
    expect(a[0].text).toMatch(/ledger/);
  });
});
