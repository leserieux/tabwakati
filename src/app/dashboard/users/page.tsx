import { getSupabaseAdmin, q, fetchAll } from "@/core/db/data";
import { loadUserAssetSummaries } from "@/modules/treasury/assets";
import { formatCompactNumber, formatDateTime, formatUsd, shortId } from "@/core/format";
import { Empty, ErrorNote, PageHeader, Pill, Section, TableWrap, Td, Th } from "@/components/ui";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PAGE_SIZE = 30;
const DAY = 24 * 3600 * 1000;

type UserRow = {
  id: string;
  username: string;
  email: string | null;
  country_code: string | null;
  is_verified: boolean;
  email_confirmed: boolean;
  profile_completed: boolean;
  created_at: string | null;
  updated_at: string | null;
  /** « web » (compte de l'app) ou « telegram » (créé par le bot, jamais lié à un compte de l'app). */
  account_origin: string | null;
};

type BalanceRow = { user_id: string; available_balance: number; staking_balance: number; pending_balance: number };

/** Filtre de la liste : tous les comptes, les comptes de l'app (liés à Telegram ou non), ou les comptes bot Telegram jamais liés. */
type Kind = "all" | "app" | "bot";

export default async function UsersPage({ searchParams }: { searchParams: { q?: string; page?: string; type?: string } }) {
  const db = getSupabaseAdmin();
  const page = Math.max(1, Number(searchParams.page) || 1);
  const from = (page - 1) * PAGE_SIZE;
  const to = from + PAGE_SIZE - 1;
  const term = (searchParams.q || "").trim();
  const kind: Kind = searchParams.type === "bot" ? "bot" : searchParams.type === "app" ? "app" : "all";

  let query = db
    .from("users")
    .select("id, username, email, country_code, is_verified, email_confirmed, profile_completed, created_at, updated_at, account_origin", { count: "exact" })
    .order("updated_at", { ascending: false, nullsFirst: false })
    .range(from, to);
  // account_origin est NOT NULL (défaut « web ») : eq / neq sont sûrs.
  if (kind === "bot") query = query.eq("account_origin", "telegram");
  if (kind === "app") query = query.neq("account_origin", "telegram");
  if (term) query = query.or(`username.ilike.%${term}%,email.ilike.%${term}%`);

  const since7dIso = new Date(Date.now() - 7 * DAY).toISOString();
  const [usersRes, balances, assets, allUsers, new7dRes, emailRes, kycRes, activeTx, botUsers, tgLinks, authRes] = await Promise.all([
    query,
    fetchAll<BalanceRow>((a, b) => db.from("user_balances").select("user_id, available_balance, staking_balance, pending_balance").order("id").range(a, b)),
    loadUserAssetSummaries(),
    // Indicateurs GLOBAUX : indépendants de la page affichée et de la recherche.
    db.from("users").select("id", { count: "exact", head: true }),
    db.from("users").select("id", { count: "exact", head: true }).gte("created_at", since7dIso),
    // Email confirmé : comptes de l'app seulement. Les comptes bot ont une fausse adresse (@telegram.invalid) marquée « confirmée ».
    db.from("users").select("id", { count: "exact", head: true }).eq("email_confirmed", true).neq("account_origin", "telegram"),
    db.from("user_kyc").select("user_id", { count: "exact", head: true }),
    fetchAll<{ user_id: string }>((a, b) => db.from("transactions").select("user_id").gte("created_at", since7dIso).order("id").range(a, b)),
    // Comptes créés par le bot Telegram et jamais liés à un compte de l'app (quand un compte est lié, il devient un compte « web »).
    q<{ id: string }>(db.from("users").select("id").eq("account_origin", "telegram")),
    // Liaisons Telegram (table minuscule) : pour marquer les comptes de l'app liés à Telegram et afficher @pseudo des comptes bot.
    q<{ user_id: string; telegram_username: string | null }>(db.from("telegram_links").select("user_id, telegram_username")),
    // Comptes d'authentification (Supabase Auth) : plus nombreux que les profils quand des inscrits n'ont pas fini leur inscription.
    db.auth.admin.listUsers({ page: 1, perPage: 1 }).then((r: { data: unknown; error: { message: string } | null }) => ({ total: (r.data as unknown as { total?: number } | null)?.total ?? null, error: r.error?.message })).catch((e: Error) => ({ total: null as number | null, error: e.message }))
  ]);

  // Dernière activité réelle (dernière transaction) des comptes affichés.
  const pageIds = ((usersRes.data || []) as UserRow[]).map((u) => u.id);
  const activityRes = pageIds.length ? await q<{ id: string; last_activity_at: string | null; portfolio_value_usd: number | null; assets_with_balance: number | null }>(db.from("admin_users_overview").select("id, last_activity_at, portfolio_value_usd, assets_with_balance").in("id", pageIds)) : { rows: [] as { id: string; last_activity_at: string | null; portfolio_value_usd: number | null; assets_with_balance: number | null }[], error: undefined };
  const lastActivity = new Map(activityRes.rows.map((r) => [r.id, r.last_activity_at]));
  const valueOf = new Map(activityRes.rows.map((r) => [r.id, r]));
  const tgByUser = new Map(tgLinks.rows.map((l) => [l.user_id, l.telegram_username]));

  const rows = (usersRes.data || []) as UserRow[];
  const total = usersRes.count ?? rows.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const balanceUsers = new Set<string>();
  for (const row of balances.rows) {
    if (Number(row.available_balance || 0) + Number(row.staking_balance || 0) + Number(row.pending_balance || 0) > 0) balanceUsers.add(row.user_id);
  }

  const now = Date.now();
  const globalTotal = allUsers.count ?? total;
  const botIds = new Set(botUsers.rows.map((r) => r.id));
  const botCount = botIds.size;
  const appCount = Math.max(0, globalTotal - botCount);
  const appLinked = tgLinks.rows.filter((l) => !botIds.has(l.user_id)).length;
  const activeIds = new Set(activeTx.rows.map((r) => r.user_id).filter(Boolean));
  const active7d = activeIds.size;
  const botActive7d = [...activeIds].filter((id) => botIds.has(id)).length;
  const new7d = new7dRes.count ?? 0;
  const emailConfirmed = emailRes.count ?? 0;
  const kycCount = kycRes.count ?? 0;
  const totalValueUsd = assets.rows.reduce((t, a) => t + (a.valueUsd ?? 0), 0);
  const authTotal = authRes.total;
  const withoutProfile = authTotal !== null ? Math.max(0, authTotal - globalTotal) : null;

  function pageHref(nextPage: number) {
    const params = new URLSearchParams();
    if (term) params.set("q", term);
    if (kind !== "all") params.set("type", kind);
    if (nextPage > 1) params.set("page", String(nextPage));
    const qs = params.toString();
    return `/dashboard/users${qs ? `?${qs}` : ""}`;
  }

  const kindHref = (k: Kind) => {
    const params = new URLSearchParams();
    if (term) params.set("q", term);
    if (k !== "all") params.set("type", k);
    const qs = params.toString();
    return `/dashboard/users${qs ? `?${qs}` : ""}`;
  };

  return (
    <div>
      <PageHeader title="Utilisateurs" subtitle="Comptes, vérification et soldes multi-actifs de la plateforme." updatedAt={formatDateTime(new Date())} />
      <ErrorNote text={usersRes.error || balances.error || assets.error || botUsers.error || tgLinks.error || activityRes.error ? `Certaines données sont indisponibles : ${[usersRes.error?.message, balances.error, assets.error, botUsers.error, tgLinks.error, activityRes.error].filter(Boolean).join(" · ")}` : null} />

      <div className="wk-strip">
        <StatCard label="Total comptes" value={formatCompactNumber(globalTotal)} sub={term ? `${total} résultat(s) pour cette recherche` : "App + bot Telegram seul"} />
        <StatCard label="Utilisateurs de l'app" value={formatCompactNumber(appCount)} sub={`dont ${appLinked} lié(s) à Telegram`} />
        <StatCard label="Bot Telegram seul" value={formatCompactNumber(botCount)} sub={`Compte non lié à l'app · ${botActive7d} actif(s) 7j`} />
        <StatCard label="Actifs 7j" value={formatCompactNumber(active7d)} sub={`Au moins une transaction (dont ${botActive7d} bot seul)`} />
        <StatCard label="Nouveaux 7j" value={formatCompactNumber(new7d)} sub="Comptes créés" />
        <StatCard label="Soldes des clients" value={formatUsd(totalValueUsd)} sub={`${balanceUsers.size} client(s) avec un solde · tous actifs valorisés`} />
        <StatCard label="Écart Auth − profils" value={withoutProfile === null ? "—" : formatCompactNumber(withoutProfile)} sub={authTotal === null ? "Comptes d'authentification indisponibles" : `${formatCompactNumber(authTotal)} comptes d'authentification pour ${formatCompactNumber(globalTotal)} profils`} />
        <StatCard label="Email confirmé" value={formatCompactNumber(emailConfirmed)} sub={`Comptes de l'app · KYC : ${kycCount} dossier(s)`} />
      </div>

      <Section title="Recherche">
        <form method="get" style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "flex-end" }}>
          <div style={{ flex: "1 1 260px" }}>
            <label className="wk-label" htmlFor="q">Nom ou email</label>
            <input id="q" name="q" type="text" defaultValue={term} placeholder="Rechercher un utilisateur" className="wk-input" />
          </div>
          <button type="submit" className="wk-btn">Rechercher</button>
          {kind !== "all" && <input type="hidden" name="type" value={kind} />}
          {term && <a href={kind !== "all" ? `/dashboard/users?type=${kind}` : "/dashboard/users"} className="wk-link">Réinitialiser</a>}
        </form>
        <div style={{ display: "flex", gap: 14, marginTop: 12, flexWrap: "wrap" }}>
          {([["all", `Tous (${globalTotal})`], ["app", `Utilisateurs de l'app (${appCount})`], ["bot", `Bot Telegram seul (${botCount})`]] as [Kind, string][]).map(([k, label]) => (
            <a key={k} href={kindHref(k)} className="wk-link" style={kind === k ? { fontWeight: 700, textDecoration: "underline" } : undefined}>{label}</a>
          ))}
        </div>
      </Section>

      <Section title="Comptes" hint={`${total} résultat(s).`}>
        {rows.length === 0 ? <Empty text="Aucun utilisateur trouvé." /> : (
          <>
            <TableWrap>
              <thead><tr><Th>Utilisateur</Th><Th>Pays</Th><Th>Créé le</Th><Th>Profil</Th><Th>Solde</Th><Th>Statut</Th></tr></thead>
              <tbody>{rows.map((user) => {
                const botOnly = user.account_origin === "telegram";
                const tgName = tgByUser.get(user.id);
                const last = lastActivity.get(user.id) ?? null;
                const recent = !!last && new Date(last).getTime() >= now - 30 * DAY;
                return <tr key={user.id}>
                  <Td label="Utilisateur"><a className="wk-link" href={`/dashboard/users/${user.id}`}><div className="wk-asset">{user.username}</div><div className="wk-asset-sub">{botOnly ? (tgName ? `Telegram @${tgName}` : "Bot Telegram") : user.email || shortId(user.id)}</div></a></Td>
                  <Td label="Pays">{user.country_code || "—"}</Td>
                  <Td label="Créé le">{user.created_at ? formatDateTime(new Date(user.created_at)) : "—"}</Td>
                  <Td label="Profil"><div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{botOnly && <Pill tone="warn">Bot seul</Pill>}{!botOnly && tgByUser.has(user.id) && <Pill tone="info">Lié Telegram</Pill>}{!botOnly && user.email_confirmed && <Pill tone="ok">Email</Pill>}{user.profile_completed && <Pill tone="info">Profil</Pill>}{user.is_verified && <Pill tone="ok">Vérifié</Pill>}</div></Td>
                  <Td label="Solde">{balanceUsers.has(user.id) ? <><div className="wk-asset">{formatUsd(Number(valueOf.get(user.id)?.portfolio_value_usd ?? 0))}</div><div className="wk-asset-sub">{valueOf.get(user.id)?.assets_with_balance ?? "?"} actif(s) détenu(s)</div></> : <span className="wk-asset-sub">Aucun solde</span>}</Td>
                  <Td label="Statut">{recent ? <Pill tone="ok">Actif</Pill> : <Pill tone="warn">Inactif</Pill>}<div className="wk-asset-sub">{last ? `Dernière transaction : ${formatDateTime(new Date(last))}` : "Aucune transaction"}</div></Td>
                </tr>;
              })}</tbody>
            </TableWrap>
            {totalPages > 1 && <div style={{ display: "flex", justifyContent: "space-between", marginTop: 16 }}><span className="wk-asset-sub">Page {page} sur {totalPages}</span><div style={{ display: "flex", gap: 10 }}>{page > 1 && <a href={pageHref(page - 1)} className="wk-link">← Précédent</a>}{page < totalPages && <a href={pageHref(page + 1)} className="wk-link">Suivant →</a>}</div></div>}
          </>
        )}
      </Section>
    </div>
  );
}

function StatCard({ label, value, sub }: { label: string; value: string; sub: string }) {
  return <div className="wk-strip-item"><div className="wk-strip-label">{label}</div><div className="wk-strip-value">{value}</div><div className="wk-strip-sub">{sub}</div></div>;
}
