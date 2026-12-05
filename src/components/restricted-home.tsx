import Link from "next/link";
import { currentRole } from "@/core/auth/session";
import { filterNav } from "@/core/nav-config";
import { ROLE_LABELS } from "@/core/auth/permissions";
import { PageHeader, Section } from "@/components/ui";

/** Accueil des rôles sans accès aux chiffres financiers (support, risque…) : leurs rubriques, rien d'autre. */
export default function RestrictedHome() {
  const role = currentRole();
  // On retire la page courante (l'état du jour) : on est déjà dessus.
  const sections = filterNav(role)
    .map((s) => ({ ...s, tabs: s.tabs.filter((t) => t.href !== "/dashboard") }))
    .filter((s) => s.tabs.length > 0);
  return (
    <div>
      <PageHeader title="Accueil" subtitle={`Rôle : ${ROLE_LABELS[role ?? ""] ?? role ?? "inconnu"}`} />
      <Section title="Tes rubriques">
        <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6 }}>
          {sections.map((s) => (
            <li key={s.key}>
              <Link href={s.tabs[0].href}>{s.label}</Link>
              <span className="wk-asset-sub"> : {s.tabs.map((t) => t.label).join(", ")}</span>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
