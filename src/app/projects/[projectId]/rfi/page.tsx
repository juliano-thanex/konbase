import { Suspense } from "react";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { myRole } from "@/lib/supabase/role";
import { canEdit } from "@/lib/roles";
import { loadNav, companyOf } from "@/lib/nav";
import { loadTree } from "@/lib/tree-load";
import type { Priority, RfiRow } from "@/lib/rfi";
import { HomeSkeleton, ProjectNotFound } from "../home-parts";
import { RfiList } from "./rfi-list";

export const metadata: Metadata = { title: "RFI · Konbase" };

export default function RfiPage({ params }: PageProps<"/projects/[projectId]/rfi">) {
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <Rfis params={params} />
    </Suspense>
  );
}

async function Rfis({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const supabase = await createClient();
  const [{ data: project }, { data: rows }, nav, role, tree] = await Promise.all([
    supabase.from("projects").select("id").eq("id", projectId).maybeSingle(),
    supabase
      .from("rfi_list")
      .select("id, ref, subject, description, with_party, priority, issued_on, required_on, closed_on, update_count, latest_body, latest_at")
      .eq("project_id", projectId),
    loadNav(supabase),
    myRole(supabase, projectId),
    loadTree(supabase, projectId),
  ]);
  const company = companyOf(nav, projectId);
  if (!project || !company) return <ProjectNotFound />;
  // Names for who wrote each update.
  const [{ data: team }, { data: claims }] = await Promise.all([
    supabase.rpc("company_people", { p_company_id: company.id }),
    supabase.auth.getClaims(),
  ]);
  const me = (claims?.claims?.sub as string | undefined) ?? null;
  const people = Object.fromEntries(((team ?? []) as { user_id: string; email: string; full_name: string | null }[]).map((p) => [p.user_id, p.full_name ?? p.email]));

  const rfis: RfiRow[] = (rows ?? []).map((r) => ({
    id: r.id!,
    ref: r.ref!,
    subject: r.subject!,
    description: r.description,
    withParty: r.with_party,
    priority: r.priority as Priority | null,
    issued: r.issued_on!,
    required: r.required_on,
    closed: r.closed_on,
    updateCount: Number(r.update_count ?? 0),
    latestBody: r.latest_body,
    latestAt: r.latest_at,
  }));
  return <RfiList nav={nav} companyId={company.id} projectId={projectId} tree={tree} rfis={rfis} people={people} me={me} canEdit={canEdit(role)} isAdmin={role === "owner"} />;
}
