"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/ui";
import { filterNav, pageIndex, type PageEntry } from "@/core/nav-config";
import { searchPages } from "@/core/page-search";

/**
 * Recherche de page (bouton du menu ou Ctrl/Cmd + K) : on tape quelques lettres, on va à la page.
 * Sans saisie, la liste propose les rubriques. Navigation au clavier : ↑ ↓ Entrée Échap.
 */
export default function PageSearch({ role = null, grants }: { role?: string | null; grants?: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const pages = useMemo(() => pageIndex(role, grants), [role, grants]);
  const sections = useMemo<PageEntry[]>(() => filterNav(role, grants).map((s) => ({ href: s.tabs[0].href, label: s.label, section: "Rubrique", keywords: "" })), [role, grants]);
  const typed = query.trim().length > 0;
  const results = typed ? searchPages(query, pages) : sections;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setOpen((v) => !v); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => { if (open) inputRef.current?.focus(); }, [open]);

  function close() { setOpen(false); setQuery(""); setCursor(0); triggerRef.current?.focus(); }
  function go(href: string) { setOpen(false); setQuery(""); setCursor(0); router.push(href); }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") { e.preventDefault(); setCursor((c) => Math.min(c + 1, Math.max(results.length - 1, 0))); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); const r = results[cursor]; if (r) go(r.href); }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
  }

  return (
    <>
      <button type="button" ref={triggerRef} className="wk-sb-search" onClick={() => setOpen(true)} aria-haspopup="dialog" title="Rechercher une page (Ctrl+K)">
        <span className="wk-sb-icon"><Icon name="search" size={16} /></span>
        <span className="wk-sb-label">Rechercher…</span>
        <kbd className="wk-sb-kbd">Ctrl K</kbd>
      </button>
      {open && createPortal(
        <div className="wk-search-scrim" onMouseDown={close}>
          <div className="wk-search" role="dialog" aria-modal="true" aria-label="Rechercher une page" onMouseDown={(e) => e.stopPropagation()}>
            <div className="wk-search-field">
              <Icon name="search" size={17} />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => { setQuery(e.target.value); setCursor(0); }}
                onKeyDown={onKeyDown}
                placeholder="Dépôts, frais, burns, Telegram…"
                aria-label="Nom de la page"
                role="combobox"
                aria-expanded="true"
                aria-controls="wk-search-list"
                aria-activedescendant={results[cursor] ? `wk-search-opt-${cursor}` : undefined}
                autoComplete="off"
                spellCheck={false}
              />
              <kbd>Échap</kbd>
            </div>
            {!typed && <div className="wk-search-hint">Rubriques</div>}
            <ul className="wk-search-list" id="wk-search-list" role="listbox">
              {results.map((r, i) => (
                <li key={`${r.href}-${i}`} role="option" id={`wk-search-opt-${i}`} aria-selected={i === cursor}>
                  <button type="button" className={`wk-search-item ${i === cursor ? "active" : ""}`} onMouseEnter={() => setCursor(i)} onClick={() => go(r.href)}>
                    <span className="wk-search-label">{r.label}</span>
                    <span className="wk-search-sec">{r.section}</span>
                  </button>
                </li>
              ))}
              {typed && results.length === 0 && <li className="wk-search-empty">Aucune page ne correspond à « {query.trim()} ».</li>}
            </ul>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
