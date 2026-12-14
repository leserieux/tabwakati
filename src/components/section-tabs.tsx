"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { canAccess } from "@/core/auth/page-access";
import { resolveNav, type BadgeKey } from "@/core/nav-config";

/**
 * Onglets en haut de la page : les pages de la rubrique courante. Affichés seulement si la rubrique en compte
 * au moins deux pour ce rôle (une rubrique à page unique n'a rien à montrer).
 */
export default function SectionTabs({ role = null, grants, badges = {} }: { role?: string | null; grants?: string[]; badges?: Partial<Record<BadgeKey, number>> }) {
  const pathname = usePathname();
  const { section, tab: current } = resolveNav(pathname);
  if (!section) return null;
  const tabs = section.tabs.filter((t) => canAccess(role, t.href, grants));
  if (tabs.length < 2) return null;

  return (
    <nav className="wk-sectiontabs" aria-label={section.label}>
      <div className="wk-sectiontabs-label">{section.label}</div>
      <ul className="wk-sectiontabs-list">
        {tabs.map((t) => {
          const isActive = current?.href === t.href;
          const n = t.badge ? badges[t.badge] ?? 0 : 0;
          return (
            <li key={t.href}>
              <Link href={t.href} className={`wk-sectiontab ${isActive ? "active" : ""}`} aria-current={isActive ? "page" : undefined}>
                {t.label}
                {n > 0 && <span className="wk-sb-badge" aria-label={`${n} à traiter`}>{n > 99 ? "99+" : n}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
