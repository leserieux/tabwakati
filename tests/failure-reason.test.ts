import { describe, it, expect } from "vitest";
import { describeFailure, failureSummary } from "@/modules/operations/failure-reason";

describe("describeFailure", () => {
  it("reconnaît un opérateur non activé chez PawaPay (retrait) et nomme l'opérateur", () => {
    const f = describeFailure("withdrawal", { failure_reason: "PawaPay: Your pawaPay account has not been configured to make payouts using 'MTN_MOMO_CMR'.", rolled_back_at: "2026-12-11T12:41:02Z" });
    expect(f.title).toContain("MTN_MOMO_CMR");
    expect(f.owner).toBe("plateforme");
    expect(f.refundedAt).toBe("2026-12-11T12:41:02Z");
    expect(f.unknown).toBe(false);
  });

  it("reconnaît le mode démo CamPay et le plafond", () => {
    const f = describeFailure("deposit", { failure_reason: "This is a demo system. Maximum amount is 25.00 XAF" });
    expect(f.title).toContain("25.00 XAF");
  });

  it("classe les échecs côté utilisateur", () => {
    expect(describeFailure("deposit", { failure_reason: "The customer entered incorrect PIN to approve the payment." }).owner).toBe("utilisateur");
    expect(describeFailure("deposit", { closed_reason: "expired_no_confirmation" }).owner).toBe("utilisateur");
  });

  it("reconnaît les erreurs techniques de retrait on-chain", () => {
    expect(describeFailure("withdrawal", { failure_reason: "server response 401 Unauthorized (info={ \"requestUrl\": \"https://polygon-rpc.com\" })" }).title).toContain("Polygon");
    expect(describeFailure("withdrawal", { failure_reason: "Treasury insufficient balance. Available: 0.0 MATIC" }).owner).toBe("plateforme");
    expect(describeFailure("withdrawal", { failure_reason: "invalid private key (argument=\"privateKey\", value=\"[ REDACTED ]\")" }).title).toContain("Clé privée");
  });

  it("dit clairement quand aucune raison n'est enregistrée, sans rien inventer", () => {
    const f = describeFailure("staking_lock", {});
    expect(f.unknown).toBe(true);
    expect(f.title).toBe("Aucune raison enregistrée");
  });

  it("montre un message brut non reconnu au lieu de le cacher", () => {
    const f = describeFailure("deposit", { failure_reason: "Test technique, annule" });
    expect(f.unknown).toBe(false);
    expect(f.raw).toBe("Test technique, annule");
    expect(f.title).toContain("non reconnue");
  });

  it("ne reprend jamais les en-têtes ou le corps d'une requête", () => {
    const f = describeFailure("p2p_transfer", { body: "x", headers: { authorization: "SECRET" }, url: "u", method: "POST" });
    expect(JSON.stringify(f)).not.toContain("SECRET");
  });

  it("failureSummary donne une ligne pour le CSV", () => {
    expect(failureSummary("deposit", { failure_reason: "User inactive" })).toContain("User inactive");
    expect(failureSummary("p2p_transfer", {})).toBe("Aucune raison enregistrée");
  });
});
