import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { verifySessionToken, getSessionActor, getSessionRole, SESSION_COOKIE_NAME } from "@/core/auth/auth";
import DashboardShell from "@/components/dashboard-shell";
import { loadNavBadges } from "@/core/nav-badges";
import AlertBanner from "@/components/alert-banner";
import { ensureRoleGrants, grantsOf } from "@/core/auth/role-grants";

export const dynamic = "force-dynamic";

export const runtime = "nodejs";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const token = cookies().get(SESSION_COOKIE_NAME)?.value;

  if (!verifySessionToken(token)) {
    redirect("/login");
  }

  const role = getSessionRole(token);
  await ensureRoleGrants(); // droits des rôles lus en base (jamais en dur dans le code)
  const badges = await loadNavBadges(role);
  return <DashboardShell actor={getSessionActor(token)} role={role} grants={grantsOf(role)} readOnly={role === "viewer"} badges={badges}><div><AlertBanner role={role} />{children}</div></DashboardShell>;
}
