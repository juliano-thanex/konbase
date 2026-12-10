import { Suspense } from "react";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { BackLink } from "@/components/ui";
import { myRole } from "@/lib/supabase/role";
import { canEdit } from "@/lib/roles";
import { loadNav, companyOf } from "@/lib/nav";
import { MarkupsHome, type FeedItem, type MarkupCard } from "./markups-home";

export const metadata: Metadata = { title: "Markups · Konbase" };

export default function ProjectPage({ params }: PageProps<"/projects/[projectId]">) {
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <Home params={params} />
    </Suspense>
  );
}

async function Home({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const supabase = await createClient();
  const [{ data: project }, { data: markups }, { data: progress }, { data: latest }, nav, role] = await Promise.all([
    supabase.from("projects").select("id, name").eq("id", projectId).maybeSingle(),
    supabase.from("markups").select("id, reference, preview_path, created_at, layers(name, sort_order)").eq("project_id", projectId).order("created_at", { ascending: false }),
    supabase.from("markup_progress").select("markup_id, done_count, in_progress_count, total_count").eq("project_id", projectId),
    supabase
      .from("latest_marks")
      .select("id, name, status, pour_date, last_activity_at, layer_id, layer_name, markup_id, reference, latest_photo_path, photo_count, file_count")
      .eq("project_id", projectId)
      .order("last_activity_at", { ascending: false })
      .limit(40),
    loadNav(supabase),
    myRole(supabase, projectId),
  ]);

  const company = companyOf(nav, projectId);
  if (!project || !company) {
    return (
      <main className="mx-auto flex w-full max-w-[560px] flex-1 flex-col px-5 pt-[52px]">
        <BackLink href="/projects" />
        <h1 className="mt-[22px] text-[30px] font-extrabold tracking-[-0.7px]">Project not found</h1>
        <p className="mt-1.5 text-base text-muted">It may have been removed, or you are not on this project.</p>
      </main>
    );
  }

  const sign = async (bucket: "drawings" | "photos", paths: (string | null)[]) => {
    const list = [...new Set(paths.filter((p): p is string => !!p))];
    if (!list.length) return {} as Record<string, string>;
    const { data } = await supabase.storage.from(bucket).createSignedUrls(list, 60 * 60);
    return Object.fromEntries((data ?? []).filter((r) => r.path && r.signedUrl).map((r) => [r.path!, r.signedUrl]));
  };
  const [previews, photos] = await Promise.all([
    sign("drawings", (markups ?? []).map((m) => m.preview_path)),
    sign("photos", (latest ?? []).map((m) => m.latest_photo_path)),
  ]);

  const prog = new Map((progress ?? []).map((p) => [p.markup_id, p]));
  const cards: MarkupCard[] = (markups ?? []).map((m) => {
    const p = prog.get(m.id);
    const layers = [...((m.layers ?? []) as { name: string; sort_order: number }[])].sort((a, b) => a.sort_order - b.sort_order).map((l) => l.name);
    return {
      id: m.id,
      reference: m.reference,
      layers,
      done: Number(p?.done_count ?? 0),
      inProgress: Number(p?.in_progress_count ?? 0),
      previewUrl: m.preview_path ? previews[m.preview_path] ?? null : null,
    };
  });
  const feed: FeedItem[] = (latest ?? []).map((k) => ({
    id: k.id,
    name: k.name,
    done: k.status === "done",
    pourDate: k.pour_date,
    at: k.last_activity_at,
    layerId: k.layer_id,
    layerName: k.layer_name,
    markupId: k.markup_id,
    reference: k.reference,
    photoUrl: k.latest_photo_path ? photos[k.latest_photo_path] ?? null : null,
    photos: Number(k.photo_count ?? 0),
    files: Number(k.file_count ?? 0),
  }));

  return <MarkupsHome nav={nav} companyId={company.id} projectId={projectId} cards={cards} feed={feed} canEdit={canEdit(role)} />;
}

function HomeSkeleton() {
  return (
    <main className="mx-auto flex w-full max-w-[560px] flex-1 flex-col gap-4 px-5 pt-[52px]">
      <div className="flex justify-between">
        <div className="h-11 w-40 animate-pulse rounded-full bg-cream" />
        <div className="h-12 w-36 animate-pulse rounded-full bg-cream" />
      </div>
      <div className="mt-4 h-9 w-40 animate-pulse rounded-full bg-cream" />
      <div className="h-12 animate-pulse rounded-full bg-cream" />
      <div className="h-64 animate-pulse rounded-[22px] bg-cream" />
    </main>
  );
}

