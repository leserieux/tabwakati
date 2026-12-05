import type { PageEntry } from "@/core/nav-config";

/** Minuscules sans accents : « Dépôts » et « depots » se valent. */
export function normalize(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/**
 * Recherche de page. Tous les mots tapés doivent se retrouver dans le nom, la rubrique ou les mots-clés de la page.
 * Un mot qui commence le nom pèse plus qu'un mot trouvé seulement dans les mots-clés ; à égalité, l'ordre du menu est gardé.
 */
export function searchPages(query: string, pages: readonly PageEntry[], limit = 8): PageEntry[] {
  const tokens = normalize(query).trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const scored: Array<{ page: PageEntry; score: number; order: number }> = [];
  pages.forEach((page, order) => {
    const label = normalize(page.label);
    const section = normalize(page.section);
    const keywords = normalize(page.keywords);
    const haystack = `${label} ${section} ${keywords}`;
    if (!tokens.every((t) => haystack.includes(t))) return;
    let score = 0;
    for (const t of tokens) {
      if (label.startsWith(t)) score += 4;
      else if (label.split(/\s+/).some((w) => w.startsWith(t))) score += 3;
      else if (label.includes(t)) score += 2;
      else if (section.includes(t)) score += 1;
      else score += 0.5;
    }
    scored.push({ page, score, order });
  });
  return scored.sort((a, b) => b.score - a.score || a.order - b.order).slice(0, limit).map((s) => s.page);
}
