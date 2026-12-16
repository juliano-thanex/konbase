import { Suspense } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { companyOf, loadNav } from "@/lib/nav";
import { BackLink } from "@/components/ui";
import type { CompanyRole, Perm } from "@/lib/roles";
import { TeamView, type Access, type TeamInvite, type TeamPerson } from "./team-view";

export const metadata: Metadata = { title: "Team · Konbase" };

/** One place for an admin to invite people, and see and change who can open which project. */
export default function TeamPage({ searchParams }: PageProps<"/team">) {
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-1 flex-col px-5 pt-[52px] pb-12 lg:pt-12">
      <Suspense fallback={<div className="h-11 w-11 animate-pulse rounded-full bg-cream" />}>
        <Team searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function Team({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const supabase = await createClient();
  const [nav, jar] = await Promise.all([loadNav(supabase), cookies()]);
  const adminOf = nav.companies.filter((c) => c.role === "admin");
  const last = companyOf(nav, jar.get("kb_project")?.value ?? "");
  const company =
    adminOf.find((c) => c.id === sp.company) ?? adminOf.find((c) => c.id === last?.id) ?? adminOf[0];

  if (!company) {
    return (
      <>
        <BackLink href="/projects" label="Back to markups" />
        <h1 className="mt-[22px] text-[30px] font-extrabold tracking-[-0.7px]">Team</h1>
        <p className="mt-1.5 text-base leading-[1.45] text-muted">Only the owner and admins can invite people. Ask your admin if you need another project.</p>
      </>
    );
  }

  const projectIds = company.projects.map((p) => p.id);
  const [{ data: people }, { data: access }, { data: invites }, { data: projectInvites }] = await Promise.all([
    supabase.rpc("company_people", { p_company_id: company.id }),
    projectIds.length ? supabase.from("project_members").select("project_id, user_id").in("project_id", projectIds) : Promise.resolve({ data: [] }),
    supabase.from("company_invites").select("id, email, role, perms, created_at").eq("company_id", company.id).order("created_at"),
    projectIds.length ? supabase.from("project_invites").select("project_id, email").in("project_id", projectIds) : Promise.resolve({ data: [] }),
  ]);

  return (
    <>
      <BackLink href="/projects" label="Back to markups" />
      {adminOf.length > 1 ? (
        <div className="mt-5 flex flex-wrap gap-2">
          {adminOf.map((c) => (
            <Link
              key={c.id}
              href={`/team?company=${c.id}`}
              aria-current={c.id === company.id ? "page" : undefined}
              className={`flex h-11 items-center rounded-full border-2 px-4 text-[15px] font-bold no-underline ${c.id === company.id ? "border-indigo bg-indigo text-white hover:text-white" : "border-line bg-cream text-ink hover:border-indigo hover:text-ink"}`}
            >
              {c.name}
            </Link>
          ))}
        </div>
      ) : null}
      <TeamView
        key={company.id}
        companyId={company.id}
        companyName={company.name}
        projects={company.projects}
        people={(people ?? []) as TeamPerson[]}
        access={(access ?? []) as Access[]}
        invites={((invites ?? []) as { id: string; email: string; role: CompanyRole; perms: Perm[]; created_at: string }[]).map((i) => ({
          ...i,
          projects: ((projectInvites ?? []) as { project_id: string; email: string }[]).filter((p) => p.email === i.email),
        })) as TeamInvite[]}
      />
    </>
  );
}
