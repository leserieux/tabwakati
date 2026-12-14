"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import Nav from "@/components/nav";
import PageSearch from "@/components/page-search";
import SectionTabs from "@/components/section-tabs";
import LogoutButton from "@/components/logout-button";
import type { BadgeKey } from "@/core/nav-config";

export default function DashboardShell({ actor, role = null, grants = [], readOnly = false, badges = {}, children }: { actor: string | null; role?: string | null; grants?: string[]; readOnly?: boolean; badges?: Partial<Record<BadgeKey, number>>; children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();

  // Mémorise le choix « menu réduit » (sans bloquer le rendu serveur : lu après le premier affichage).
  useEffect(() => {
    try { if (localStorage.getItem("wk-sidebar") === "collapsed") setCollapsed(true); } catch { /* stockage indisponible */ }
  }, []);
  useEffect(() => { setMobileOpen(false); }, [pathname]);

  const toggle = () => setCollapsed((v) => { const next = !v; try { localStorage.setItem("wk-sidebar", next ? "collapsed" : "open"); } catch { /* ignoré */ } return next; });

  return (
    <div className={`wk-shell wk-shell-v2 ${collapsed ? "is-collapsed" : ""} ${mobileOpen ? "is-mobile-open" : ""}`}>
      <header className="wk-topbar">
        <button type="button" className="wk-topbar-btn" aria-label="Ouvrir le menu" aria-expanded={mobileOpen} onClick={() => setMobileOpen(true)}>☰</button>
        <div className="wk-mark">W</div>
        <span className="wk-topbar-title">Wakati</span>
      </header>
      <div className="wk-sb-scrim" onClick={() => setMobileOpen(false)} aria-hidden="true" />
      <aside className="wk-side wk-sb" aria-label="Console Wakati">
        <div className="wk-sb-brand">
          <div className="wk-mark">W</div>
          <div className="wk-sb-brandcopy"><div className="wk-brand-name">Wakati</div><div className="wk-brand-sub">Console d'administration</div></div>
          <button type="button" className="wk-sb-toggle" aria-label={collapsed ? "Développer le menu" : "Réduire le menu"} aria-expanded={!collapsed} onClick={toggle}>{collapsed ? "›" : "‹"}</button>
          <button type="button" className="wk-sb-close" aria-label="Fermer le menu" onClick={() => setMobileOpen(false)}>×</button>
        </div>
        <PageSearch role={role} grants={grants} />
        <Nav collapsed={collapsed} role={role} grants={grants} badges={badges} onNavigate={() => setMobileOpen(false)} />
        <div className="wk-sb-foot">
          {actor && <div className="wk-sb-user" title={actor}><span className="wk-sb-dot" /><span className="wk-sb-usercopy"><strong>{actor}</strong><small>{readOnly ? "Lecture seule" : "Connecté"}</small></span></div>}
          <LogoutButton />
        </div>
      </aside>
      <main className="wk-main"><div className="wk-page"><SectionTabs role={role} grants={grants} badges={badges} />{children}</div></main>
    </div>
  );
}
