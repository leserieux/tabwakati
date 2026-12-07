"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { WAKATI_PAGES, matches } from "@/core/nav-config";

/** Sous-onglets des pages propres au jeton WAKATI (prix interne, offre, burns…). Le plus long href qui correspond est actif. */
export default function WakatiTabs() {
  const pathname = usePathname();
  const current = WAKATI_PAGES.filter((p) => matches(pathname, p.href, p.exact)).sort((a, b) => b.href.length - a.href.length)[0];
  return (
    <nav className="wk-sectiontabs" aria-label="Pages du WAKATI">
      <ul className="wk-sectiontabs-list">
        {WAKATI_PAGES.map((p) => {
          const isActive = current?.href === p.href;
          return (
            <li key={p.href}>
              <Link href={p.href} className={`wk-sectiontab ${isActive ? "active" : ""}`} aria-current={isActive ? "page" : undefined}>
                {p.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
