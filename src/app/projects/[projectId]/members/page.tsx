import { Suspense } from "react";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { myRole } from "@/lib/supabase/role";
import { BackLink } from "@/components/ui";
import { MembersView, type Invite, type Person } from "./members-view";

export const metadata: Metadata = { title: "People · Konbase" };

export default function MembersPage({ params }: PageProps<"/projects/[projectId]/members">) {
  return (
    <main className="mx-auto flex w-full max-w-[640px] flex-1 flex-col px-5 pt-[52px] pb-10 lg:pt-12">
      <Suspense fallback={<div className="h-11 w-11 animate-pulse rounded-full bg-cream" />}>
        <Members params={params} />
      </Suspense>
    </main>
  );
}

async function Members({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const supabase = await createClient();
  const [{ data: project }, { data: people }, { data: invites }, role] = await Promise.all([
    supabase.from("projects").select("name").eq("id", projectId).maybeSingle(),
    supabase.rpc("project_people", { p_project_id: projectId }),
    supabase.from("project_invites").select("id, email, role, created_at").eq("project_id", projectId).order("created_at"),
    myRole(supabase, projectId),
  ]);

  if (!project || !role) {
    return (
      <>
        <BackLink href="/projects" />
        <h1 className="mt-[22px] text-[30px] font-extrabold tracking-[-0.7px]">Project not found</h1>
      </>
    );
  }

  return (
    <MembersView
      projectId={projectId}
      projectName={project.name}
      myRole={role}
      people={(people ?? []) as Person[]}
      invites={(invites ?? []) as Invite[]}
    />
  );
}

