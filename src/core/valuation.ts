/**
 * Valorisation centralisée (source unique) : prix valides, valeur USD, couverture.
 * Règle : un prix <= 0, NaN ou absent n'est PAS un prix. L'actif est "non valorisé"
 * et signalé, jamais compté silencieusement à 0 $ (ce qui masquerait un manque).
 */
export function isValidPrice(p: unknown): p is number {
  return typeof p === "number" && Number.isFinite(p) && p > 0;
}

export function valueUsd(quantity: number, price: number | null | undefined): number | null {
  return isValidPrice(price) ? quantity * price : null;
}

export interface CoverageInput {
  asset: string; owed: number; held: number; price: number | null | undefined;
  /** Argent RÉEL de la plateforme dans le même compte (frais encaissés, stock de swap financé), en unités de l'actif. Optionnel. */
  reserve?: number;
}
export interface CoverageResult {
  heldUsd: number;
  owedUsd: number;
  coveredUsd: number;
  missingUsd: number;
  coveragePct: number;
  /** Argent de la plateforme dans ses comptes (réserve financée), en USD. */
  reserveUsd: number;
  /** Même calcul en comptant aussi la réserve de la plateforme comme « à couvrir » : utilisateurs d'abord, puis son propre argent. */
  coveredWithReserveUsd: number;
  missingWithReserveUsd: number;
  coverageWithReservePct: number;
  /** Actifs avec solde/dû mais sans prix valide : exclus du calcul, à afficher en alerte. */
  unpriced: string[];
}

/** Couverture actif par actif (jamais de mélange de quantités), agrégée en USD. */
export function computeCoverage(lines: CoverageInput[]): CoverageResult {
  let heldUsd = 0, owedUsd = 0, coveredUsd = 0, reserveUsd = 0, coveredWithReserveUsd = 0;
  const unpriced: string[] = [];
  for (const l of lines) {
    if (!isValidPrice(l.price)) {
      if (l.owed > 0 || l.held > 0) unpriced.push(l.asset);
      continue;
    }
    const owe = l.owed * l.price, held = l.held * l.price, reserve = Math.max(0, l.reserve ?? 0) * l.price;
    heldUsd += held; owedUsd += owe; coveredUsd += Math.min(held, owe);
    reserveUsd += reserve; coveredWithReserveUsd += Math.min(held, owe + reserve);
  }
  const missingUsd = Math.max(owedUsd - coveredUsd, 0);
  const owedWithReserveUsd = owedUsd + reserveUsd;
  const missingWithReserveUsd = Math.max(owedWithReserveUsd - coveredWithReserveUsd, 0);
  // Pas de passif valorisable => couverture inconnue plutôt que 100 % trompeur si des actifs ne sont pas valorisés.
  const coveragePct = owedUsd > 0 ? (coveredUsd / owedUsd) * 100 : unpriced.length ? NaN : 100;
  const coverageWithReservePct = owedWithReserveUsd > 0 ? (coveredWithReserveUsd / owedWithReserveUsd) * 100 : unpriced.length ? NaN : 100;
  return { heldUsd, owedUsd, coveredUsd, missingUsd, coveragePct, reserveUsd, coveredWithReserveUsd, missingWithReserveUsd, coverageWithReservePct, unpriced };
}

export const DAY_MS = 24 * 3600 * 1000;

/** Fenêtre glissante de N jours UTC finissant aujourd'hui (inclus). */
export function lastDaysKeys(now: number, n: number): string[] {
  return Array.from({ length: n }, (_, i) => new Date(now - (n - 1 - i) * DAY_MS).toISOString().slice(0, 10));
}
