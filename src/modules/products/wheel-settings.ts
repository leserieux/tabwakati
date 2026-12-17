/**
 * Réglage de la roue de la fortune : lecture des formulaires, validation et calculs théoriques.
 * Fonctions pures (aucun accès base, aucun import serveur) : utilisées par l'action serveur, par l'éditeur à l'écran
 * (calcul en direct pendant la saisie) et par les tests.
 *
 * Règles issues du fonctionnement réel du tirage (Edge Function `spin-wheel` + `execute_wheel_spin`), voir docs/CONVENTIONS.md :
 *  - le tirage prend les cases ACTIVES triées par id et normalise leurs probabilités ; on exige quand même 100 % au total ;
 *  - types de case proposés : montant fixe (0 = case vide) et tours offerts. Les types « multiplicateur » et le jackpot ne sont
 *    pas proposés : ils enregistrent un gain faux dans les statistiques, et le jackpot est désactivé en base (une case jackpot ne paierait rien) ;
 *  - le niveau minimum d'une case et display_order ne sont pas lus par le tirage : ils ne sont pas proposés.
 * La base revalide tout dans `fn_admin_save_wheel_segments` : ces contrôles servent à donner un message clair avant l'envoi.
 */

export const REWARD_TYPES = ["fixed_amount", "free_spins"] as const;
export type WheelRewardType = (typeof REWARD_TYPES)[number];

export const REWARD_TYPE_LABELS: Record<WheelRewardType, string> = {
  fixed_amount: "Gain en montant",
  free_spins: "Tours offerts"
};

export const LIMITS = {
  labelMax: 20,
  amountMax: 1_000_000,
  freeSpinsMax: 100,
  probabilityTolerancePct: 0.01,
  freeSpinsDailyMax: 50,
  streakIntervalMax: 365,
  streakBonusMax: 20,
  messageMax: 160
} as const;

/** Une case telle qu'elle est lue en base (probabilité en fraction : 0,28 = 28 %). */
export interface StoredSegment {
  id: number;
  label: string;
  reward_type: string;
  asset_symbol: string | null;
  reward_amount: number | string | null;
  free_spins_reward: number | null;
  probability: number | string;
  color: string | null;
  icon: string | null;
  is_active: boolean;
}

/** Une case telle qu'elle est envoyée à la base (`fn_admin_save_wheel_segments`). */
export interface SegmentPayload {
  id: number | null;
  label: string;
  reward_type: WheelRewardType;
  asset_symbol: string | null;
  reward_amount: number;
  free_spins_reward: number;
  probability: number;
  color: string;
  icon: string | null;
  is_active: boolean;
}

/** Ligne de l'éditeur : probabilité en pourcentage, comme à l'écran. */
export interface EditorRow {
  key: string;
  id: number | null;
  label: string;
  reward_type: WheelRewardType;
  asset_symbol: string;
  reward_amount: number;
  free_spins_reward: number;
  probability_pct: number;
  color: string;
  icon: string;
  is_active: boolean;
}

export interface FormLike { get(name: string): unknown }

/** Nombre saisi (virgule acceptée). Vide ou illisible → NaN : jamais 0 en silence. */
export function parseNumber(raw: unknown): number {
  const s = String(raw ?? "").trim().replace(/\s/g, "").replace(",", ".");
  if (s === "") return NaN;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

const isNum = (v: number): boolean => Number.isFinite(v);
const text = (fd: FormLike, name: string): string => String(fd.get(name) ?? "").trim();
const round = (n: number, digits: number): number => { const f = 10 ** digits; return Math.round(n * f) / f; };
const COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

export function isRewardType(v: string): v is WheelRewardType {
  return (REWARD_TYPES as readonly string[]).includes(v);
}

/** Convertit une case lue en base en ligne d'éditeur. */
export function toEditorRow(s: StoredSegment): EditorRow {
  return {
    key: String(s.id),
    id: s.id,
    label: s.label,
    reward_type: isRewardType(s.reward_type) ? s.reward_type : "fixed_amount",
    asset_symbol: s.asset_symbol ?? "",
    reward_amount: Number(s.reward_amount) || 0,
    free_spins_reward: Number(s.free_spins_reward) || 0,
    probability_pct: round(Number(s.probability) * 100, 4),
    color: s.color && COLOR_RE.test(s.color) ? s.color : "#3B82F6",
    icon: s.icon ?? "",
    is_active: !!s.is_active
  };
}

export interface ParsedSegments { rows: SegmentPayload[]; errors: string[] }

/**
 * Lit le formulaire de l'éditeur. Champs : `keys` (clés des lignes, séparées par des virgules : « 17 » pour une case existante,
 * « n1 » pour une nouvelle) puis, pour chaque clé k : label_k, type_k, asset_k, amount_k, spins_k, p_k (en %), color_k, icon_k, act_k.
 */
export function parseSegmentsForm(fd: FormLike, knownAssets: ReadonlySet<string>): ParsedSegments {
  const errors: string[] = [];
  const rows: SegmentPayload[] = [];
  const keys = text(fd, "keys").split(",").map((k) => k.trim()).filter(Boolean);
  if (keys.length === 0) return { rows, errors: ["Aucune case reçue : rafraîchis la page."] };
  if (new Set(keys).size !== keys.length) return { rows, errors: ["Formulaire invalide (case en double) : rafraîchis la page."] };

  for (const k of keys) {
    if (!/^(\d{1,9}|n\d{1,4})$/.test(k)) { errors.push("Formulaire invalide (identifiant de case) : rafraîchis la page."); continue; }
    const id = /^\d+$/.test(k) ? Number(k) : null;
    const label = text(fd, `label_${k}`);
    const name = label ? `Case « ${label} »` : id === null ? "Nouvelle case" : `Case n° ${id}`;
    const type = text(fd, `type_${k}`);
    const pct = parseNumber(fd.get(`p_${k}`));
    const active = fd.get(`act_${k}`) === "on";
    const color = text(fd, `color_${k}`) || "#3B82F6";
    const icon = text(fd, `icon_${k}`);

    if (label.length < 1 || label.length > LIMITS.labelMax) errors.push(`${name} : le libellé doit faire entre 1 et ${LIMITS.labelMax} caractères.`);
    if (!isRewardType(type)) { errors.push(`${name} : type de gain inconnu.`); continue; }
    if (!isNum(pct) || pct <= 0 || pct > 100) errors.push(`${name} : probabilité entre 0 % (exclu) et 100 %.`);
    if (!COLOR_RE.test(color)) errors.push(`${name} : couleur invalide.`);
    if (icon.length > 8) errors.push(`${name} : icône trop longue (8 caractères au plus).`);

    let amount = 0, spins = 0, asset: string | null = null;
    if (type === "fixed_amount") {
      amount = parseNumber(fd.get(`amount_${k}`));
      if (!isNum(amount) || amount < 0 || amount > LIMITS.amountMax) { errors.push(`${name} : gain entre 0 et ${LIMITS.amountMax.toLocaleString("fr-FR")} (0 = case vide).`); amount = 0; }
      const a = text(fd, `asset_${k}`);
      if (amount > 0) {
        if (!a) errors.push(`${name} : choisis la devise du gain.`);
        else if (!knownAssets.has(a)) errors.push(`${name} : devise inconnue (${a}).`);
        else asset = a;
      }
    } else {
      spins = parseNumber(fd.get(`spins_${k}`));
      if (!isNum(spins) || !Number.isInteger(spins) || spins < 1 || spins > LIMITS.freeSpinsMax) { errors.push(`${name} : tours offerts, nombre entier entre 1 et ${LIMITS.freeSpinsMax}.`); spins = 0; }
    }

    rows.push({
      id, label, reward_type: type, asset_symbol: asset, reward_amount: amount, free_spins_reward: spins,
      probability: isNum(pct) ? round(pct / 100, 8) : 0, color: color.toUpperCase(), icon: icon || null, is_active: active
    });
  }

  const active = rows.filter((r) => r.is_active);
  if (errors.length === 0) {
    if (active.length === 0) errors.push("Au moins une case doit rester en jeu.");
    else {
      const sumPct = active.reduce((t, r) => t + r.probability * 100, 0);
      if (Math.abs(sumPct - 100) > LIMITS.probabilityTolerancePct) errors.push(`Les probabilités des cases en jeu doivent faire 100 % au total (actuellement ${round(sumPct, 2).toLocaleString("fr-FR")} %).`);
    }
  }
  return { rows, errors };
}

/** Résumé lisible d'une case, pour le journal d'audit. */
export function describePayload(r: Pick<SegmentPayload, "label" | "reward_type" | "reward_amount" | "asset_symbol" | "free_spins_reward" | "probability" | "is_active">): string {
  const gain = r.reward_type === "free_spins" ? `${r.free_spins_reward} tour(s) offert(s)` : r.reward_amount > 0 ? `${r.reward_amount} ${r.asset_symbol ?? ""}`.trim() : "case vide";
  return `${gain}, ${round(r.probability * 100, 4)} %${r.is_active ? "" : ", retirée de la roue"}`;
}

/**
 * Répartit 100 % entre les cases en jeu en gardant leurs proportions (deux décimales ; le reste d'arrondi va à la plus grosse case).
 * Si toutes sont à 0, partage égal. Les cases retirées ne bougent pas.
 */
export function normalizeTo100(rows: EditorRow[]): EditorRow[] {
  const active = rows.filter((r) => r.is_active);
  if (active.length === 0) return rows;
  const total = active.reduce((t, r) => t + (Number.isFinite(r.probability_pct) ? Math.max(r.probability_pct, 0) : 0), 0);
  const raw = active.map((r) => (total > 0 ? (Math.max(r.probability_pct, 0) / total) * 100 : 100 / active.length));
  const cents = raw.map((v) => Math.floor(v * 100 + 1e-9));
  let remainder = 10000 - cents.reduce((t, c) => t + c, 0);
  const order = raw.map((v, i) => ({ i, frac: v * 100 - Math.floor(v * 100 + 1e-9) })).sort((a, b) => b.frac - a.frac);
  for (let n = 0; remainder > 0; n = (n + 1) % order.length) { cents[order[n].i] += 1; remainder -= 1; }
  const byKey = new Map(active.map((r, i) => [r.key, cents[i] / 100]));
  return rows.map((r) => (byKey.has(r.key) ? { ...r, probability_pct: byKey.get(r.key) as number } : r));
}

export interface Theory {
  /** Somme des probabilités des cases en jeu, en %. */
  activePct: number;
  /** Chance de gagner des tours offerts sur un tour, en % (parmi les probabilités normalisées). */
  freeSpinPct: number;
  /** Gain moyen par tour, par devise (hors tours offerts). */
  evByAsset: Record<string, number>;
  /** Gain moyen par tour en USD ; null si une devise de gain n'a pas de prix valide (jamais 0 par défaut). */
  evUsd: number | null;
  costUsd: number | null;
  /** Retour au joueur en % de sa mise, hors tours offerts ; null si non valorisable. */
  rtpPct: number | null;
  /** Une case prise avec 0 % ou une somme nulle : calcul impossible. */
  valid: boolean;
}

/**
 * Valeur théorique d'un tour payant. `prices` : prix USD par devise (prix ≤ 0 = non valorisé, convention du dashboard).
 * Comme le tirage, les probabilités sont normalisées par leur somme.
 */
export function computeTheory(
  rows: readonly Pick<EditorRow, "is_active" | "reward_type" | "reward_amount" | "asset_symbol" | "probability_pct">[],
  cost: { amount: number; asset: string },
  prices: Readonly<Record<string, number | null | undefined>>
): Theory {
  const active = rows.filter((r) => r.is_active && Number.isFinite(r.probability_pct) && r.probability_pct > 0);
  const sum = active.reduce((t, r) => t + r.probability_pct, 0);
  const valid = sum > 0;
  const price = (asset: string): number | null => { const p = prices[asset]; return typeof p === "number" && Number.isFinite(p) && p > 0 ? p : null; };

  const evByAsset: Record<string, number> = {};
  let evUsd: number | null = 0;
  let freeSpinPct = 0;
  for (const r of active) {
    const p = r.probability_pct / sum;
    if (r.reward_type === "free_spins") { freeSpinPct += p * 100; continue; }
    if (r.reward_amount <= 0) continue;
    evByAsset[r.asset_symbol] = (evByAsset[r.asset_symbol] ?? 0) + p * r.reward_amount;
    const usd = price(r.asset_symbol);
    if (usd === null) evUsd = null;
    else if (evUsd !== null) evUsd += p * r.reward_amount * usd;
  }
  const costPrice = price(cost.asset);
  const costUsd = costPrice === null || !(cost.amount > 0) ? null : cost.amount * costPrice;
  const rtpPct = valid && evUsd !== null && costUsd !== null ? (evUsd / costUsd) * 100 : null;
  return { activePct: sum, freeSpinPct, evByAsset, evUsd: valid ? evUsd : null, costUsd, rtpPct, valid };
}

/** « 1 chance sur 4 » à partir d'une probabilité normalisée en %. */
export function oddsLabel(probabilityPct: number, activeTotalPct: number): string {
  if (!(probabilityPct > 0) || !(activeTotalPct > 0)) return "—";
  const share = probabilityPct / activeTotalPct;
  const n = 1 / share;
  if (n < 1.05) return "à chaque tour";
  return `1 sur ${n >= 10 ? Math.round(n) : round(n, 1).toLocaleString("fr-FR")}`;
}

/** Tours joués depuis la dernière modification de la roue : seuls comparables à la configuration actuelle. */
export function spinsSince<T extends { created_at: string }>(spins: readonly T[], changedAtIso: string | null | undefined): T[] {
  const t = changedAtIso ? new Date(changedAtIso).getTime() : NaN;
  if (!Number.isFinite(t)) return [...spins];
  return spins.filter((s) => new Date(s.created_at).getTime() >= t);
}

/* ───────────── Réglages généraux (wheel_config) ───────────── */

export interface WheelConfigPatch {
  free_spins_daily: number;
  paid_spin_cost_amount: number;
  paid_spin_cost_asset: string;
  /** La contrainte wheel_config_jackpot_matches_spin_asset impose la même devise que le coût du tour. */
  jackpot_asset_symbol: string;
  streak_bonus_free_spins: number;
  streak_bonus_interval: number;
  is_active: boolean;
}
export interface WheelMessages { cta_no_spins: string; cta_ineligible: string; cta_next_free_spin: string }
export const MESSAGE_FIELDS: { key: keyof WheelMessages; label: string; hint: string }[] = [
  { key: "cta_next_free_spin", label: "Message : prochain tour gratuit", hint: "Doit contenir {countdown}, remplacé par le compte à rebours." },
  { key: "cta_no_spins", label: "Message : plus aucun tour", hint: "Affiché quand le joueur n'a plus de tour disponible." },
  { key: "cta_ineligible", label: "Message : tour gratuit non débloqué", hint: "Affiché au joueur qui n'a pas encore rempli la condition du tour gratuit (ex. une recharge minimale)." }
];

export function parseConfigForm(fd: FormLike, selectableAssets: ReadonlySet<string>): { patch: WheelConfigPatch | null; messages: WheelMessages | null; errors: string[] } {
  const errors: string[] = [];
  const freeSpins = parseNumber(fd.get("free_spins_daily"));
  const cost = parseNumber(fd.get("paid_spin_cost_amount"));
  const asset = text(fd, "paid_spin_cost_asset");
  const interval = parseNumber(fd.get("streak_bonus_interval"));
  const bonus = parseNumber(fd.get("streak_bonus_free_spins"));

  if (!isNum(freeSpins) || !Number.isInteger(freeSpins) || freeSpins < 0 || freeSpins > LIMITS.freeSpinsDailyMax) errors.push(`Tours gratuits par jour : nombre entier entre 0 et ${LIMITS.freeSpinsDailyMax}.`);
  if (!isNum(cost) || cost <= 0 || cost > LIMITS.amountMax) errors.push(`Prix d'un tour payant : supérieur à 0 et au plus ${LIMITS.amountMax.toLocaleString("fr-FR")} (un tour à 0 serait gratuit tout en versant des gains).`);
  if (!asset || !selectableAssets.has(asset)) errors.push("Devise du prix : choisis une devise active.");
  if (!isNum(interval) || !Number.isInteger(interval) || interval < 0 || interval > LIMITS.streakIntervalMax) errors.push(`Intervalle du bonus de série : nombre entier de jours entre 0 (désactivé) et ${LIMITS.streakIntervalMax}.`);
  if (!isNum(bonus) || !Number.isInteger(bonus) || bonus < 0 || bonus > LIMITS.streakBonusMax) errors.push(`Bonus de série : tours offerts, entier entre 0 et ${LIMITS.streakBonusMax}.`);

  const msg: Partial<WheelMessages> = {};
  for (const f of MESSAGE_FIELDS) {
    const v = text(fd, `msg_${f.key}`);
    if (v.length < 1 || v.length > LIMITS.messageMax) errors.push(`${f.label} : entre 1 et ${LIMITS.messageMax} caractères.`);
    msg[f.key] = v;
  }
  if (msg.cta_next_free_spin && !msg.cta_next_free_spin.includes("{countdown}")) errors.push("Message « prochain tour gratuit » : il doit contenir {countdown}.");

  if (errors.length) return { patch: null, messages: null, errors };
  return {
    patch: {
      free_spins_daily: freeSpins, paid_spin_cost_amount: cost, paid_spin_cost_asset: asset, jackpot_asset_symbol: asset,
      streak_bonus_free_spins: bonus, streak_bonus_interval: interval, is_active: fd.get("is_active") === "on"
    },
    messages: msg as WheelMessages,
    errors
  };
}
