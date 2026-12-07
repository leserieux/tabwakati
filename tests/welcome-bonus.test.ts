import { describe, it, expect } from "vitest";
import { depositCounterWithoutWelcomeBonus } from "@/modules/users/user-performance";

describe("bonus de bienvenue : jamais un dépôt", () => {
  it("un compteur WAKATI qui ne contient que le bonus de 500 vaut 0 dépôt", () => {
    expect(depositCounterWithoutWelcomeBonus("WAKATI", 500)).toBe(0);
  });

  it("un vrai dépôt WAKATI garde son montant, bonus retiré (284 900 = 284 400 déposés + 500 de bienvenue)", () => {
    expect(depositCounterWithoutWelcomeBonus("WAKATI", 284900)).toBe(284400);
  });

  it("un compteur sans bonus n'est pas touché", () => {
    expect(depositCounterWithoutWelcomeBonus("WAKATI", 0)).toBe(0);
    expect(depositCounterWithoutWelcomeBonus("WAKATI", 300)).toBe(300); // trop petit pour contenir le bonus
  });

  it("ne touche que le WAKATI (500 FCFA ou 500 MATIC déposés restent des dépôts)", () => {
    expect(depositCounterWithoutWelcomeBonus("FCFA", 500)).toBe(500);
    expect(depositCounterWithoutWelcomeBonus("MATIC", 500)).toBe(500);
  });
});
