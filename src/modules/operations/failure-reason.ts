/**
 * Pourquoi une transaction a échoué, en français, avec quoi faire.
 *
 * L'application écrit la cause brute dans `transactions.metadata` (failure_reason, failure_code, technical_detail,
 * closed_reason…). Ce module la lit, la reconnaît (PawaPay, CamPay, nœud Polygon, trésorerie…) et propose une action.
 * Seuls quelques champs sont lus : jamais les en-têtes ni le corps de requête que certaines lignes contiennent.
 */

export type FailureOwner = "plateforme" | "fournisseur" | "utilisateur" | "technique" | "inconnu";

export interface FailureInfo {
  /** Phrase courte, affichée sous le statut. */
  title: string;
  /** Que vérifier ou faire. */
  advice: string;
  owner: FailureOwner;
  /** Message brut enregistré par l'application (tronqué), tel quel. */
  raw: string | null;
  /** Détail technique complémentaire, s'il diffère du message brut. */
  technical: string | null;
  code: string | null;
  provider: string | null;
  reference: string | null;
  stage: string | null;
  /** Date de remboursement enregistrée dans la transaction (rolled_back_at), sinon null. */
  refundedAt: string | null;
  /** Vrai si l'application n'a rien enregistré sur la cause. */
  unknown: boolean;
}

export const OWNER_LABELS: Record<FailureOwner, string> = {
  plateforme: "Réglage ou compte de la plateforme",
  fournisseur: "Fournisseur de paiement",
  utilisateur: "Côté utilisateur",
  technique: "Problème technique",
  inconnu: "Cause inconnue"
};

const MAX_RAW = 400;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function text(v: unknown): string | null {
  if (typeof v === "string" && v.trim() !== "") return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
}
function clip(s: string | null): string | null {
  if (!s) return null;
  return s.length > MAX_RAW ? `${s.slice(0, MAX_RAW)}…` : s;
}

type Rule = { test: RegExp; build: (m: RegExpMatchArray) => { title: string; advice: string; owner: FailureOwner } };

const RULES: Rule[] = [
  {
    test: /has not been configured to make payouts using '([A-Z0-9_]+)'/i,
    build: (m) => ({
      owner: "plateforme",
      title: `Opérateur ${m[1]} non activé pour les retraits chez PawaPay`,
      advice: `Ton compte PawaPay n'est pas configuré pour envoyer de l'argent vers ${m[1]}. Active les retraits (payouts) pour cet opérateur dans le tableau de bord PawaPay, ou coupe les retraits de ce pays dans Paramètres › Pays de paiement le temps de régler ça.`
    })
  },
  {
    test: /has not been configured to make deposits using '([A-Z0-9_]+)'/i,
    build: (m) => ({
      owner: "plateforme",
      title: `Opérateur ${m[1]} non activé pour les dépôts chez PawaPay`,
      advice: `Ton compte PawaPay n'est pas configuré pour recevoir des dépôts via ${m[1]}. Active les dépôts pour cet opérateur dans le tableau de bord PawaPay.`
    })
  },
  {
    test: /demo system.*maximum amount is ([\d.,]+)\s*([A-Z]{3})|CAMPAY_DEMO_LIMIT/i,
    build: (m) => ({
      owner: "plateforme",
      title: m[1] ? `CamPay est en mode démo : montant limité à ${m[1]} ${m[2] ?? ""}`.trim() : "CamPay est en mode démo : montant limité",
      advice: "Les clés CamPay utilisées sont celles du mode démo, qui plafonne chaque opération. Passe CamPay en production (clés de production dans les variables d'environnement) pour accepter les vrais montants."
    })
  },
  {
    test: /currently not able to process payments|PROVIDER_TEMPORARILY_UNAVAILABLE/i,
    build: () => ({
      owner: "fournisseur",
      title: "Opérateur momentanément indisponible chez PawaPay",
      advice: "Panne côté opérateur. Rien à corriger chez toi : l'utilisateur peut réessayer plus tard. Si cela dure, regarde la page d'état de PawaPay."
    })
  },
  {
    test: /user inactive/i,
    build: () => ({
      owner: "fournisseur",
      title: "CamPay a répondu « User inactive »",
      advice: "Soit le numéro n'est pas actif chez l'opérateur, soit ton compte CamPay n'est pas activé. Si plusieurs utilisateurs sont touchés, vérifie l'état de ton compte CamPay ; sinon fais vérifier le numéro."
    })
  },
  {
    test: /incorrect PIN|PIN_INCORRECT/i,
    build: () => ({ owner: "utilisateur", title: "Code PIN incorrect", advice: "L'utilisateur s'est trompé de code PIN sur son téléphone. Il peut réessayer." })
  },
  {
    test: /not have enough funds|INSUFFICIENT_BALANCE|WALLET_LIMIT_REACHED|PAYER_LIMIT_REACHED/i,
    build: () => ({ owner: "utilisateur", title: "Solde ou limite Mobile Money insuffisant", advice: "Le compte Mobile Money du payeur n'a pas assez d'argent ou a atteint une limite. L'utilisateur doit recharger ou essayer un montant plus faible." })
  },
  {
    test: /did not approve|timed out|PAYMENT_NOT_APPROVED|expired_no_confirmation/i,
    build: () => ({ owner: "utilisateur", title: "Paiement non validé à temps", advice: "L'utilisateur n'a pas confirmé la demande sur son téléphone dans le délai. Aucune action de ta part." })
  },
  {
    test: /MSISDN is too short|invalid phone|INVALID_PHONE_NUMBER|INVALID_PAYER_FORMAT|INVALID_RECIPIENT_FORMAT|PAYER_NOT_FOUND|RECIPIENT_NOT_FOUND/i,
    build: () => ({ owner: "utilisateur", title: "Numéro invalide ou sans compte Mobile Money", advice: "Le numéro saisi n'est pas accepté par l'opérateur. L'utilisateur doit vérifier son numéro et l'opérateur choisi." })
  },
  {
    test: /HTML au lieu de JSON|crash API CamPay/i,
    build: () => ({
      owner: "technique",
      title: "CamPay a renvoyé une page HTML au lieu d'une réponse",
      advice: "Panne ou maintenance côté CamPay, ou adresse de l'API CamPay incorrecte dans la configuration. Vérifie l'état de CamPay puis l'URL et les clés configurées. Les opérations touchées ont été annulées."
    })
  },
  {
    test: /refusé par Campay|Échec CamPay/i,
    build: () => ({
      owner: "fournisseur",
      title: "CamPay a refusé l'opération sans donner de raison",
      advice: "Ouvre ton tableau de bord CamPay et cherche l'opération avec la référence externe indiquée ci-dessous : le motif précis s'y trouve. Si cela se répète, contacte le support CamPay."
    })
  },
  {
    test: /polygon-rpc\.com|401 Unauthorized/i,
    build: () => ({
      owner: "technique",
      title: "Le nœud Polygon a refusé la connexion (401)",
      advice: "L'accès au réseau Polygon (RPC) est refusé : clé absente ou invalide, ou service public saturé. Configure un fournisseur RPC avec une clé valide (Alchemy, Infura, QuickNode…) dans les variables d'environnement."
    })
  },
  {
    test: /Treasury insufficient balance|insufficient funds/i,
    build: () => ({
      owner: "plateforme",
      title: "Trésorerie on-chain insuffisante pour ce retrait",
      advice: "Le portefeuille de la plateforme n'a pas assez de l'actif à envoyer ou pas assez de jetons pour payer les frais de réseau (gas). Approvisionne-le : Trésorerie › À approvisionner."
    })
  },
  {
    test: /invalid private key/i,
    build: () => ({
      owner: "technique",
      title: "Clé privée de trésorerie invalide",
      advice: "La clé qui signe les retraits on-chain est absente ou mal formée dans la configuration du serveur. Corrige la variable d'environnement concernée, sans jamais la coller dans un message ou un ticket."
    })
  },
  {
    test: /Buffer is not defined/i,
    build: () => ({
      owner: "technique",
      title: "Erreur dans le code du retrait (« Buffer is not defined »)",
      advice: "Bug de l'application : la fonction qui traite le retrait utilise un module indisponible dans son environnement d'exécution. À remonter au développeur ; l'utilisateur doit réessayer après correction."
    })
  },
  {
    test: /MERCHANT_BALANCE_LOW/i,
    build: () => ({ owner: "plateforme", title: "Solde marchand insuffisant chez le fournisseur", advice: "Le compte de la plateforme chez le fournisseur de paiement n'a pas assez de fonds pour payer ce retrait. Recharge-le." })
  },
  {
    test: /DEPOSIT_DISABLED|WITHDRAW_DISABLED|DEPOSITS_NOT_ALLOWED|PAYOUT_NOT_ALLOWED/i,
    build: () => ({ owner: "plateforme", title: "Opération suspendue pour ce pays ou cet opérateur", advice: "Les dépôts ou retraits sont coupés (ou non autorisés) pour ce pays ou cet opérateur. Vérifie Paramètres › Pays de paiement." })
  },
  {
    test: /ALL_PROVIDERS_FAILED/i,
    build: () => ({ owner: "fournisseur", title: "Tous les fournisseurs de paiement ont échoué", advice: "Aucun fournisseur n'a pu traiter l'opération. Regarde le détail technique ci-dessous : il liste la réponse de chacun." })
  }
];

/** Analyse la cause d'un échec à partir du type et des métadonnées de la transaction. */
export function describeFailure(type: string, metadata: unknown): FailureInfo {
  const meta = isRecord(metadata) ? metadata : {};
  const failureReason = text(meta.failure_reason);
  const closedReason = text(meta.closed_reason);
  const code = text(meta.failure_code);
  const technicalDetail = text(meta.technical_detail);
  const errorText = text(meta.error) ?? text(meta.error_message) ?? text(meta.message);

  const raw = clip(failureReason ?? closedReason ?? errorText ?? code);
  const technicalRaw = technicalDetail && technicalDetail !== failureReason ? technicalDetail : null;
  const haystack = [failureReason, closedReason, code, technicalDetail, errorText].filter(Boolean).join(" | ");

  const base = {
    raw,
    technical: clip(technicalRaw),
    code,
    provider: text(meta.provider) ?? text(meta.operator),
    reference: text(meta.external_reference) ?? text(meta.provider_reference),
    stage: text(meta.failure_stage),
    refundedAt: text(meta.rolled_back_at)
  };

  for (const rule of RULES) {
    const m = haystack.match(rule.test);
    if (m) return { ...base, ...rule.build(m), unknown: false };
  }

  if (haystack) {
    return {
      ...base,
      owner: "inconnu",
      unknown: false,
      title: "Raison enregistrée, non reconnue",
      advice: "Cette cause n'est pas encore connue du diagnostic. Copie le message ci-dessous pour le chercher chez le fournisseur ou dans les journaux Supabase (Logs) à l'heure de la transaction."
    };
  }

  return {
    ...base,
    owner: "inconnu",
    unknown: true,
    title: "Aucune raison enregistrée",
    advice: `L'application n'a rien écrit sur la cause de cet échec (type « ${type} »). Ouvre les journaux Supabase (Logs › API et Edge Functions) à l'heure de la transaction, ou demande au développeur d'enregistrer la cause dans metadata.failure_reason pour ce type d'opération.`
  };
}

/** Une ligne pour les exports CSV : titre, puis le message brut s'il existe. */
export function failureSummary(type: string, metadata: unknown): string {
  const f = describeFailure(type, metadata);
  return f.raw && !f.unknown ? `${f.title} — ${f.raw}` : f.title;
}
