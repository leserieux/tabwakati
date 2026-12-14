"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/ui";
import { filterNav, resolveNav, type BadgeKey } from "@/core/nav-config";

type Badges = Partial<Record<BadgeKey, number>>;

function Badge({ n }: { n: number }) {
  if (!n) return null;
  return <span className="wk-sb-badge" aria-label={`${n} à traiter`}>{n > 99 ? "99+" : n}</span>;
}

/** Barre latérale : une ligne par rubrique, rien d'autre. Les pages de la rubrique sont les onglets en haut de la page. */
export default function Nav({ collapsed = false, role = null, grants, badges = {}, onNavigate }: { collapsed?: boolean; role?: string | null; grants?: string[]; badges?: Badges; onNavigate?: () => void }) {
  const pathname = usePathname();
  const active = resolveNav(pathname).section;

  return (
    <nav className="wk-sb-nav" aria-label="Navigation principale">
      <ul className="wk-sb-list">
        {filterNav(role, grants).map((section) => {
          const isActive = active?.key === section.key;
          const n = section.tabs.reduce((sum, t) => sum + (t.badge ? badges[t.badge] ?? 0 : 0), 0);
          return (
            <li key={section.key}>
              <Link href={section.tabs[0].href} onClick={onNavigate} className={`wk-sb-item ${isActive ? "active" : ""}`} aria-current={isActive ? "page" : undefined} title={collapsed ? section.label : undefined}>
                <span className="wk-sb-icon"><Icon name={section.icon} size={18} /></span>
                <span className="wk-sb-label">{section.label}</span>
                <Badge n={n} />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
