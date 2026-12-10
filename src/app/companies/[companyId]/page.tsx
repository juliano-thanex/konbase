import { Suspense } from "react";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { loadNav } from "@/lib/nav";
import { AppShell } from "@/components/app-shell";
import { BackLink } from "@/components/ui";
import type { CompanyRole, Role } from "@/lib/roles";
import { CompanyView, type Access, type CompanyInvite, type CompanyPerson } from "./company-view";

export const metadata: Metadata = { title: "Company · Konbase" };

export default function CompanyPage({ params }: PageProps<"/companies/[companyId]">) {
  return (
    <Suspense fallback={<div className="m-5 h-11 w-40 animate-pulse rounded-full bg-cream" />}>
      <Company params={params} />
    </Suspense>
  );
}

async function Company({ params }: { params: Promise<{ companyId: string }> }) {
  const { companyId } = await params;
  const supabase = await createClient();
  const nav = await loadNav(supabase);
  const company = nav.companies.find((c) => c.id === companyId);
  if (!company || company.role !== "admin") {
    return (
      <main className="mx-auto w-full max-w-[640px] px-5 pt-[52px]">
        <BackLink href="/projects" />
        <h1 className="mt-[22px] text-[30px] font-extrabold tracking-[-0.7px]">Only company admins can open this</h1>
        <p className="mt-1.5 text-base text-muted">Ask your company admin if you need access to more projects.</p>
      </main>
    );
  }
  const projectIds = company.projects.map((p) => p.id);
  const [{ data: people }, { data: access }, { data: invites }, { data: projectInvites }] = await Promise.all([
    supabase.rpc("company_people", { p_company_id: companyId }),
    projectIds.length ? supabase.from("project_members").select("project_id, user_id, role").in("project_id", projectIds) : Promise.resolve({ data: [] }),
    supabase.from("company_invites").select("id, email, role, created_at").eq("company_id", companyId).order("created_at"),
    projectIds.length ? supabase.from("project_invites").select("project_id, email, role").in("project_id", projectIds) : Promise.resolve({ data: [] }),
  ]);

  return (
    <AppShell nav={nav} companyId={companyId} projectId={null} active="company">
      <div className="mx-auto flex w-full max-w-[760px] flex-col px-5 pb-10 lg:pt-10">
        <CompanyView
          companyId={companyId}
          companyName={company.name}
          projects={company.projects}
          people={(people ?? []) as CompanyPerson[]}
          access={(access ?? []) as Access[]}
          invites={((invites ?? []) as { id: string; email: string; role: CompanyRole; created_at: string }[]).map((i) => ({
            ...i,
            projects: ((projectInvites ?? []) as { project_id: string; email: string; role: Role }[]).filter((p) => p.email === i.email),
          })) as CompanyInvite[]}
        />
      </div>
    </AppShell>
  );
}
