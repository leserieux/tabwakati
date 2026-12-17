import { describe, it, expect } from "vitest";
import {
  computeTheory, normalizeTo100, oddsLabel, parseConfigForm, parseNumber, parseSegmentsForm, spinsSince, toEditorRow,
  describePayload, type EditorRow
} from "@/modules/products/wheel-settings";

/** FormData minimal : suffisant pour les fonctions pures (elles ne lisent que `get`). */
const form = (values: Record<string, string>) => ({ get: (k: string) => (k in values ? values[k] : null) });
const ASSETS = new Set(["WAKATI", "FCFA", "USDC"]);

/** Formulaire de l'éditeur à partir de lignes [clé, libellé, type, devise, montant, tours, %, actif]. */
function segForm(rows: [string, string, string, string, string, string, string, boolean][]) {
  const v: Record<string, string> = { keys: rows.map((r) => r[0]).join(",") };
  for (const [k, label, type, asset, amount, spins, pct, active] of rows) {
    v[`label_${k}`] = label; v[`type_${k}`] = type; v[`asset_${k}`] = asset; v[`amount_${k}`] = amount;
    v[`spins_${k}`] = spins; v[`p_${k}`] = pct; v[`color_${k}`] = "#112233"; v[`icon_${k}`] = "";
    if (active) v[`act_${k}`] = "on";
  }
  return form(v);
}

const OK_ROWS: [string, string, string, string, string, string, string, boolean][] = [
  ["17", "25", "fixed_amount", "WAKATI", "25", "", "50", true],
  ["18", "100", "fixed_amount", "WAKATI", "100", "", "40", true],
  ["19", "Rejoue", "free_spins", "", "", "1", "10", true]
];

describe("parseNumber : jamais de zéro silencieux", () => {
  it("accepte la virgule et les espaces", () => { expect(parseNumber("12,5")).toBe(12.5); expect(parseNumber(" 3 ")).toBe(3); });
  it("vide, texte ou absent → NaN (et non 0)", () => { expect(parseNumber("")).toBeNaN(); expect(parseNumber("abc")).toBeNaN(); expect(parseNumber(null)).toBeNaN(); });
});

describe("parseSegmentsForm", () => {
  it("accepte une roue valide (100 %) et convertit les % en fractions", () => {
    const r = parseSegmentsForm(segForm(OK_ROWS), ASSETS);
    expect(r.errors).toEqual([]);
    expect(r.rows.map((x) => x.probability)).toEqual([0.5, 0.4, 0.1]);
    expect(r.rows[0]).toMatchObject({ id: 17, reward_type: "fixed_amount", asset_symbol: "WAKATI", reward_amount: 25 });
    expect(r.rows[2]).toMatchObject({ id: 19, reward_type: "free_spins", free_spins_reward: 1, asset_symbol: null, reward_amount: 0 });
  });

  it("refuse une somme différente de 100 % avec le total actuel", () => {
    const rows = OK_ROWS.map((x) => [...x] as typeof x); rows[0][6] = "45";
    const r = parseSegmentsForm(segForm(rows), ASSETS);
    expect(r.errors.join(" ")).toMatch(/100 % au total \(actuellement 95 %\)/);
  });

  it("ignore les cases retirées dans la somme", () => {
    const rows = OK_ROWS.map((x) => [...x] as typeof x);
    rows.push(["1", "Ancienne", "fixed_amount", "WAKATI", "1", "", "38", false]);
    expect(parseSegmentsForm(segForm(rows), ASSETS).errors).toEqual([]);
  });

  it("refuse une roue sans case en jeu", () => {
    const rows = OK_ROWS.map((x) => [...x.slice(0, 7), false] as unknown as typeof x);
    expect(parseSegmentsForm(segForm(rows), ASSETS).errors.join(" ")).toMatch(/Au moins une case/);
  });

  it("refuse un gain vide, un montant négatif et une devise manquante", () => {
    const empty = OK_ROWS.map((x) => [...x] as typeof x); empty[0][4] = "";
    expect(parseSegmentsForm(segForm(empty), ASSETS).errors.join(" ")).toMatch(/gain entre 0 et/);
    const neg = OK_ROWS.map((x) => [...x] as typeof x); neg[0][4] = "-5";
    expect(parseSegmentsForm(segForm(neg), ASSETS).errors.join(" ")).toMatch(/gain entre 0 et/);
    const noAsset = OK_ROWS.map((x) => [...x] as typeof x); noAsset[0][3] = "";
    expect(parseSegmentsForm(segForm(noAsset), ASSETS).errors.join(" ")).toMatch(/choisis la devise/);
  });

  it("refuse une devise inconnue et un libellé vide ou trop long", () => {
    const a = OK_ROWS.map((x) => [...x] as typeof x); a[0][3] = "DOGE";
    expect(parseSegmentsForm(segForm(a), ASSETS).errors.join(" ")).toMatch(/devise inconnue \(DOGE\)/);
    const b = OK_ROWS.map((x) => [...x] as typeof x); b[0][1] = "";
    expect(parseSegmentsForm(segForm(b), ASSETS).errors.join(" ")).toMatch(/libellé/);
    const c = OK_ROWS.map((x) => [...x] as typeof x); c[0][1] = "x".repeat(21);
    expect(parseSegmentsForm(segForm(c), ASSETS).errors.join(" ")).toMatch(/libellé/);
  });

  it("refuse les types non proposés (multiplicateur, jackpot) et les tours offerts invalides", () => {
    const m = OK_ROWS.map((x) => [...x] as typeof x); m[0][2] = "multiplier";
    expect(parseSegmentsForm(segForm(m), ASSETS).errors.join(" ")).toMatch(/type de gain inconnu/);
    const f = OK_ROWS.map((x) => [...x] as typeof x); f[2][5] = "0";
    expect(parseSegmentsForm(segForm(f), ASSETS).errors.join(" ")).toMatch(/tours offerts/);
    const g = OK_ROWS.map((x) => [...x] as typeof x); g[2][5] = "1,5";
    expect(parseSegmentsForm(segForm(g), ASSETS).errors.join(" ")).toMatch(/tours offerts/);
  });

  it("refuse une probabilité à 0 % ou au-dessus de 100 %", () => {
    const z = OK_ROWS.map((x) => [...x] as typeof x); z[2][6] = "0";
    expect(parseSegmentsForm(segForm(z), ASSETS).errors.join(" ")).toMatch(/probabilité/);
    const o = OK_ROWS.map((x) => [...x] as typeof x); o[0][6] = "150";
    expect(parseSegmentsForm(segForm(o), ASSETS).errors.join(" ")).toMatch(/probabilité/);
  });

  it("normalise la couleur en majuscules (le sélecteur du navigateur envoie des minuscules)", () => {
    const r = parseSegmentsForm(segForm(OK_ROWS.map((x) => [...x] as typeof x)), ASSETS);
    expect(r.rows[0].color).toBe("#112233");
    const f = segForm(OK_ROWS.map((x) => [...x] as typeof x));
    const v = { get: (k: string) => (k === "color_17" ? "#aabbcc" : f.get(k)) };
    expect(parseSegmentsForm(v, ASSETS).rows[0].color).toBe("#AABBCC");
  });

  it("une nouvelle case (clé nX) n'a pas d'id", () => {
    const rows = OK_ROWS.map((x) => [...x] as typeof x);
    rows[2][0] = "n1";
    expect(parseSegmentsForm(segForm(rows), ASSETS).rows[2].id).toBeNull();
  });

  it("refuse des clés forgées ou en double", () => {
    expect(parseSegmentsForm(form({ keys: "1; drop table" }), ASSETS).errors.length).toBeGreaterThan(0);
    expect(parseSegmentsForm(form({ keys: "1,1" }), ASSETS).errors.join(" ")).toMatch(/double/);
    expect(parseSegmentsForm(form({}), ASSETS).errors.join(" ")).toMatch(/Aucune case/);
  });

  it("un gain à 0 donne une case vide sans devise", () => {
    const rows = OK_ROWS.map((x) => [...x] as typeof x); rows[0][4] = "0"; rows[0][3] = "";
    const r = parseSegmentsForm(segForm(rows), ASSETS);
    expect(r.errors).toEqual([]);
    expect(r.rows[0]).toMatchObject({ reward_amount: 0, asset_symbol: null });
    expect(describePayload(r.rows[0])).toMatch(/case vide/);
  });
});

describe("normalizeTo100", () => {
  const row = (key: string, pct: number, active = true): EditorRow => ({ key, id: null, label: key, reward_type: "fixed_amount", asset_symbol: "WAKATI", reward_amount: 1, free_spins_reward: 0, probability_pct: pct, color: "#000000", icon: "", is_active: active });
  const total = (rows: EditorRow[]) => Math.round(rows.filter((r) => r.is_active).reduce((t, r) => t + r.probability_pct, 0) * 100) / 100;

  it("ramène exactement à 100 % en gardant les proportions", () => {
    const out = normalizeTo100([row("a", 30), row("b", 30), row("c", 30)]);
    expect(total(out)).toBe(100);
    expect(out.map((r) => r.probability_pct).sort()).toEqual([33.33, 33.33, 33.34]);
  });
  it("partage à égalité si tout est à 0 et ne touche pas aux cases retirées", () => {
    const out = normalizeTo100([row("a", 0), row("b", 0), row("old", 12, false)]);
    expect(out.find((r) => r.key === "a")!.probability_pct).toBe(50);
    expect(out.find((r) => r.key === "old")!.probability_pct).toBe(12);
  });
  it("garde une roue déjà à 100 % telle quelle", () => {
    expect(normalizeTo100([row("a", 60), row("b", 40)]).map((r) => r.probability_pct)).toEqual([60, 40]);
  });
});

describe("computeTheory", () => {
  const rows = [
    { is_active: true, reward_type: "fixed_amount" as const, reward_amount: 100, asset_symbol: "WAKATI", probability_pct: 50 },
    { is_active: true, reward_type: "fixed_amount" as const, reward_amount: 0, asset_symbol: "", probability_pct: 40 },
    { is_active: true, reward_type: "free_spins" as const, reward_amount: 0, asset_symbol: "", probability_pct: 10 },
    { is_active: false, reward_type: "fixed_amount" as const, reward_amount: 9999, asset_symbol: "WAKATI", probability_pct: 50 }
  ];
  it("calcule le gain moyen, le retour et la chance de tours offerts (case retirée ignorée)", () => {
    const t = computeTheory(rows, { amount: 25, asset: "FCFA" }, { WAKATI: 0.0002, FCFA: 0.0016 });
    expect(t.evByAsset.WAKATI).toBeCloseTo(50, 6);
    expect(t.evUsd).toBeCloseTo(0.01, 8);
    expect(t.costUsd).toBeCloseTo(0.04, 8);
    expect(t.rtpPct).toBeCloseTo(25, 6);
    expect(t.freeSpinPct).toBeCloseTo(10, 6);
    expect(t.activePct).toBe(100);
  });
  it("un prix absent ou ≤ 0 donne « non valorisé » (null), jamais 0", () => {
    expect(computeTheory(rows, { amount: 25, asset: "FCFA" }, { FCFA: 0.0016 }).rtpPct).toBeNull();
    expect(computeTheory(rows, { amount: 25, asset: "FCFA" }, { WAKATI: 0, FCFA: 0.0016 }).evUsd).toBeNull();
    expect(computeTheory(rows, { amount: 25, asset: "FCFA" }, { WAKATI: 0.0002 }).rtpPct).toBeNull();
  });
  it("normalise comme le tirage quand la somme n'est pas 100", () => {
    const t = computeTheory([{ is_active: true, reward_type: "fixed_amount", reward_amount: 10, asset_symbol: "WAKATI", probability_pct: 20 }], { amount: 1, asset: "FCFA" }, { WAKATI: 1, FCFA: 1 });
    expect(t.evByAsset.WAKATI).toBe(10);
    expect(t.rtpPct).toBe(1000);
  });
  it("aucune case en jeu : calcul impossible", () => {
    const t = computeTheory([], { amount: 25, asset: "FCFA" }, { FCFA: 1 });
    expect(t.valid).toBe(false);
    expect(t.rtpPct).toBeNull();
  });
});

describe("oddsLabel et toEditorRow", () => {
  it("formule la chance en « 1 sur N »", () => {
    expect(oddsLabel(25, 100)).toBe("1 sur 4");
    expect(oddsLabel(1, 100)).toBe("1 sur 100");
    expect(oddsLabel(100, 100)).toBe("à chaque tour");
    expect(oddsLabel(0, 100)).toBe("—");
  });
  it("lit une case de la base (fraction → %) et retombe sur des valeurs sûres", () => {
    const r = toEditorRow({ id: 5, label: "x", reward_type: "multiplier", asset_symbol: null, reward_amount: "12.5", free_spins_reward: null, probability: "0.07000000", color: null, icon: null, is_active: true });
    expect(r).toMatchObject({ key: "5", probability_pct: 7, reward_amount: 12.5, color: "#3B82F6", reward_type: "fixed_amount", asset_symbol: "" });
  });
});

describe("spinsSince : seuls les tours de la configuration actuelle comptent", () => {
  const spins = [{ created_at: "2026-12-10T10:00:00Z" }, { created_at: "2026-12-16T22:37:43Z" }, { created_at: "2026-12-17T08:00:00Z" }];
  it("garde les tours à partir de la date de modification (incluse)", () => {
    expect(spinsSince(spins, "2026-12-16T22:37:43Z")).toHaveLength(2);
  });
  it("sans date connue, garde tout (on ne cache jamais de tours)", () => {
    expect(spinsSince(spins, null)).toHaveLength(3);
  });
});

describe("parseConfigForm", () => {
  const base = { free_spins_daily: "1", paid_spin_cost_amount: "25", paid_spin_cost_asset: "FCFA", streak_bonus_interval: "7", streak_bonus_free_spins: "1", is_active: "on", msg_cta_next_free_spin: "Prochain spin gratuit dans {countdown}", msg_cta_no_spins: "Aucun spin pour le moment.", msg_cta_ineligible: "Rechargez 500 FCFA pour débloquer votre spin." };
  it("accepte une configuration valide et aligne la devise du jackpot sur celle du prix", () => {
    const r = parseConfigForm(form(base), ASSETS);
    expect(r.errors).toEqual([]);
    expect(r.patch).toMatchObject({ free_spins_daily: 1, paid_spin_cost_amount: 25, paid_spin_cost_asset: "FCFA", jackpot_asset_symbol: "FCFA", is_active: true });
  });
  it("refuse un prix à 0 ou vide (un tour gratuit qui verse des gains)", () => {
    expect(parseConfigForm(form({ ...base, paid_spin_cost_amount: "0" }), ASSETS).errors.join(" ")).toMatch(/Prix d'un tour/);
    expect(parseConfigForm(form({ ...base, paid_spin_cost_amount: "" }), ASSETS).errors.join(" ")).toMatch(/Prix d'un tour/);
  });
  it("refuse les champs vides au lieu de les passer à 0", () => {
    expect(parseConfigForm(form({ ...base, free_spins_daily: "" }), ASSETS).errors.join(" ")).toMatch(/Tours gratuits/);
    expect(parseConfigForm(form({ ...base, streak_bonus_interval: "" }), ASSETS).errors.join(" ")).toMatch(/Intervalle/);
  });
  it("refuse une devise non sélectionnable", () => {
    expect(parseConfigForm(form({ ...base, paid_spin_cost_asset: "DOGE" }), ASSETS).errors.join(" ")).toMatch(/Devise/);
  });
  it("exige {countdown} dans le message du compte à rebours et borne la longueur", () => {
    expect(parseConfigForm(form({ ...base, msg_cta_next_free_spin: "Bientôt" }), ASSETS).errors.join(" ")).toMatch(/\{countdown\}/);
    expect(parseConfigForm(form({ ...base, msg_cta_no_spins: "x".repeat(161) }), ASSETS).errors.join(" ")).toMatch(/entre 1 et 160/);
  });
  it("une case « roue active » décochée désactive la roue", () => {
    const { is_active: _omit, ...rest } = base;
    expect(parseConfigForm(form(rest), ASSETS).patch?.is_active).toBe(false);
  });
});
