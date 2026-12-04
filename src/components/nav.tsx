"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "@/components/ui";
import { navSections, resolveNav, type BadgeKey, type NavEntry } from "@/core/nav-config";

type Badges = Partial<Record<BadgeKey, number>>;

function Badge({ n }: { n: number | undefined }) {
  if (!n) return null;
  return <span className="wk-sb-badge" aria-label={`${n} à traiter`}>{n > 99 ? "99+" : n}</span>;
}

function groupBadge(entry: NavEntry, badges: Badges): number {
  return (entry.tabs ?? []).reduce((sum, t) => sum + (t.badge ? badges[t.badge] ?? 0 : 0), 0);
}

export default function Nav({ collapsed = false, role = null, badges = {}, onNavigate }: { collapsed?: boolean; role?: string | null; badges?: Badges; onNavigate?: () => void }) {
  const pathname = usePathname();
  const { entry: activeEntry, tab: activeTab } = resolveNav(pathname);
  const [open, setOpen] = useState<Record<string, boolean>>({});

  // Le groupe de la page courante s'ouvre tout seul ; les autres restent comme l'utilisateur les a laissés.
  useEffect(() => {
    if (activeEntry?.tabs) setOpen((o) => (o[activeEntry.key] ? o : { ...o, [activeEntry.key]: true }));
  }, [activeEntry]);

  return (
    <nav className="wk-sb-nav" aria-label="Navigation principale">
      {navSections(role).map((section) => (
        <div className="wk-sb-section" key={section.key}>
          <div className="wk-sb-caption">{section.label}</div>
          <ul className="wk-sb-list">
            {section.entries.map((entry) => {
              const active = activeEntry?.key === entry.key;
              const isOpen = !!open[entry.key] && !collapsed;
              if (!entry.tabs) {
                const n = entry.badge ? badges[entry.badge] : undefined;
                return (
                  <li key={entry.key}>
                    <Link href={entry.href} onClick={onNavigate} className={`wk-sb-item ${active ? "active" : ""}`} aria-current={active ? "page" : undefined} title={collapsed ? entry.label : undefined}>
                      <span className="wk-sb-icon"><Icon name={entry.icon} size={17} /></span>
                      <span className="wk-sb-label">{entry.label}</span>
                      <Badge n={n} />
                    </Link>
                  </li>
                );
              }
              const n = groupBadge(entry, badges);
              return (
                <li key={entry.key}>
                  {collapsed ? (
                    <Link href={entry.href} onClick={onNavigate} className={`wk-sb-item ${active ? "active" : ""}`} title={entry.label}>
                      <span className="wk-sb-icon"><Icon name={entry.icon} size={17} /></span>
                      <span className="wk-sb-label">{entry.label}</span>
                    </Link>
                  ) : (
                    <button type="button" className={`wk-sb-item wk-sb-group ${active ? "active" : ""}`} aria-expanded={isOpen} onClick={() => setOpen((o) => ({ ...o, [entry.key]: !o[entry.key] }))}>
                      <span className="wk-sb-icon"><Icon name={entry.icon} size={17} /></span>
                      <span className="wk-sb-label">{entry.label}</span>
                      {!isOpen && <Badge n={n} />}
                      <span className={`wk-sb-chevron ${isOpen ? "open" : ""}`} aria-hidden="true">›</span>
                    </button>
                  )}
                  {isOpen && (
                    <ul className="wk-sb-sub">
                      {entry.tabs.map((t) => (
                        <li key={t.href}>
                          <Link href={t.href} onClick={onNavigate} className={`wk-sb-subitem ${activeTab === t.href ? "active" : ""}`} aria-current={activeTab === t.href ? "page" : undefined}>
                            <span className="wk-sb-label">{t.label}</span>
                            <Badge n={t.badge ? badges[t.badge] : undefined} />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
