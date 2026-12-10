import { Suspense } from "react";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { myRole } from "@/lib/supabase/role";
import { BackLink } from "@/components/ui";
import { AppShell } from "@/components/app-shell";
import { loadNav, companyOf } from "@/lib/nav";
import { MembersView, type Invite, type Person } from "./members-view";

export const metadata: Metadata = { title: "People · Konbase" };

export default function MembersPage({ params }: PageProps<"/projects/[projectId]/members">) {
  return (
    <Suspense fallback={<div className="m-5 h-11 w-40 animate-pulse rounded-full bg-cream" />}>
      <Members params={params} />
    </Suspense>
  );
}

async function Members({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const supabase = await createClient();
  const [{ data: project }, { data: people }, { data: invites }, role, nav] = await Promise.all([
    supabase.from("projects").select("name").eq("id", projectId).maybeSingle(),
    supabase.rpc("project_people", { p_project_id: projectId }),
    supabase.from("project_invites").select("id, email, role, created_at").eq("project_id", projectId).order("created_at"),
    myRole(supabase, projectId),
    loadNav(supabase),
  ]);
  const company = companyOf(nav, projectId);

  if (!project || !role || !company) {
    return (
      <main className="mx-auto w-full max-w-[640px] px-5 pt-[52px]">
        <BackLink href="/projects" />
        <h1 className="mt-[22px] text-[30px] font-extrabold tracking-[-0.7px]">Project not found</h1>
      </main>
    );
  }

  return (
    <AppShell nav={nav} companyId={company.id} projectId={projectId} active="people">
      <div className="mx-auto flex w-full max-w-[680px] flex-col px-5 pb-10 lg:pt-10">
    <MembersView
      projectId={projectId}
      companyName={company.name}
      projectName={project.name}
      myRole={role}
      people={(people ?? []) as Person[]}
      invites={(invites ?? []) as Invite[]}
    />
      </div>
    </AppShell>
  );
}

