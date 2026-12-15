import type { createClient } from "@/lib/supabase/server";
import type { CompanyRole } from "@/lib/roles";

export type NavProject = { id: string; name: string };
/** owner: this person owns the company (the creator, until they hand it over). */
export type NavCompany = { id: string; name: string; role: CompanyRole; owner: boolean; projects: NavProject[] };
/** name: the full name the person typed on first sign-in, null until then. */
export type Nav = { companies: NavCompany[]; email: string; name: string | null };

/** Companies the signed-in person is in, each with the projects they can open. */
export async function loadNav(supabase: Awaited<ReturnType<typeof createClient>>): Promise<Nav> {
  const { data: claims } = await supabase.auth.getClaims();
  const uid = claims?.claims?.sub;
  const email = typeof claims?.claims?.email === "string" ? claims.claims.email : "";
  if (!uid) return { companies: [], email, name: null };
  const [{ data: mine }, { data: projects }, { data: profile }] = await Promise.all([
    supabase.from("company_members").select("role, companies(id, name, owner_id)").eq("user_id", uid),
    supabase.from("projects").select("id, name, company_id").order("name"),
    supabase.from("profiles").select("full_name").maybeSingle(),
  ]);
  const companies: NavCompany[] = ((mine ?? []) as unknown as { role: CompanyRole; companies: { id: string; name: string; owner_id: string } | null }[])
    .filter((m) => m.companies)
    .map((m) => ({
      id: m.companies!.id,
      name: m.companies!.name,
      role: m.role,
      owner: m.companies!.owner_id === uid,
      projects: (projects ?? []).filter((p) => p.company_id === m.companies!.id).map((p) => ({ id: p.id, name: p.name })),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return { companies, email, name: profile?.full_name ?? null };
}

export const companyOf = (nav: Nav, projectId: string) => nav.companies.find((c) => c.projects.some((p) => p.id === projectId)) ?? null;
