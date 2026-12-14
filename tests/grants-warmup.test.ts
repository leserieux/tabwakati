import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/** Parcourt src/ et renvoie tous les fichiers .ts/.tsx. */
function sources(dir = join(process.cwd(), "src")): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sources(p));
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

describe("droits des rôles lus en base", () => {
  it("tout contrôle de droit (assertCan, sessionCan) est précédé du chargement des droits (ensureRoleGrants)", () => {
    const missing: string[] = [];
    for (const file of sources()) {
      const lines = readFileSync(file, "utf8").split("\n");
      lines.forEach((line, i) => {
        if (!/\b(assertCan|sessionCan)\(/.test(line) || /export function|^import/.test(line.trim())) return;
        const before = lines.slice(Math.max(0, i - 3), i).join("\n");
        if (!before.includes("ensureRoleGrants")) missing.push(`${file.replace(process.cwd() + "/", "")}:${i + 1}`);
      });
    }
    expect(missing).toEqual([]);
  });

  it("les droits ne sont plus écrits en dur dans le code", () => {
    const src = readFileSync(join(process.cwd(), "src/core/auth/permissions.ts"), "utf8");
    expect(src).not.toMatch(/const MAP\b/);
    expect(src).not.toMatch(/finance:\s*\[/);
  });
});
