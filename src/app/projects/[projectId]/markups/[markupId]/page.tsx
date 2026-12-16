import { Suspense } from "react";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { BackLink } from "@/components/ui";
import { LoadingLogo } from "@/components/loading-logo";
import type { Layer, Mark } from "@/lib/marks";
import { Workspace } from "./workspace";
import { myAccess } from "@/lib/supabase/role";
import { loadTree } from "@/lib/tree-load";

export const metadata: Metadata = { title: "Markup · Konbase" };

export default function MarkupPage({ params, searchParams }: PageProps<"/projects/[projectId]/markups/[markupId]">) {
  return (
    <Suspense
      fallback={
        <main className="flex flex-1 items-center justify-center">
          <LoadingLogo label="Loading the drawing" />
        </main>
      }
    >
      <Markup params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Markup({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string; markupId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ projectId, markupId }, sp] = await Promise.all([params, searchParams]);
  const supabase = await createClient();
  const { data: markup } = await supabase
    .from("markups")
    .select("id, reference, pdf_path, page_number, page_width, page_height, preview_path, projects(name, location), layers(id, name, sort_order)")
    .eq("id", markupId)
    .eq("project_id", projectId)
    .maybeSingle();

  if (!markup) {
    return (
      <main className="mx-auto flex w-full max-w-[560px] flex-1 flex-col px-5 pt-[52px]">
        <BackLink href={`/projects/${projectId}/markups`} />
        <h1 className="mt-[22px] text-[30px] font-extrabold tracking-[-0.7px]">Drawing not found</h1>
        <p className="mt-1.5 text-base text-muted">It may have been removed, or you are not on this project.</p>
      </main>
    );
  }

  const layers = [...((markup.layers ?? []) as Layer[])].sort((a, b) => a.sort_order - b.sort_order);
  const [{ data: marks }, preview, can, tree, { data: claims }] = await Promise.all([
    layers.length
      ? supabase.from("marks").select("*").in("layer_id", layers.map((l) => l.id)).order("created_at")
      : Promise.resolve({ data: [] as Mark[] }),
    markup.preview_path ? supabase.storage.from("drawings").createSignedUrl(markup.preview_path, 60 * 60) : Promise.resolve({ data: null }),
    myAccess(supabase, projectId),
    loadTree(supabase, projectId),
    supabase.auth.getClaims(),
  ]);

  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : null);
  const wantLayer = one("layer");
  const wantMark = one("mark");
  const markLayer = wantMark ? (marks ?? []).find((m) => m.id === wantMark)?.layer_id : null;
  const initialLayerId = markLayer ?? (layers.some((l) => l.id === wantLayer) ? wantLayer : null);
  const project = markup.projects as unknown as { name: string; location: string | null } | null;

  return (
    <Workspace
      projectId={projectId}
      projectName={project?.name ?? ""}
      projectSite={[project?.name, project?.location?.trim()].filter(Boolean).join(" · ")}
      markup={{
        id: markup.id,
        reference: markup.reference,
        pdf_path: markup.pdf_path,
        page_number: markup.page_number,
        page_width: Number(markup.page_width),
        page_height: Number(markup.page_height),
      }}
      previewUrl={preview.data?.signedUrl ?? null}
      layers={layers}
      marks={(marks ?? []) as Mark[]}
      initialLayerId={initialLayerId}
      initialMarkId={markLayer ? wantMark : null}
      can={can}
      me={(claims?.claims?.sub as string | undefined) ?? null}
      tree={tree}
    />
  );
}
