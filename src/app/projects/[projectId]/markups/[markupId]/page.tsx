import { Suspense } from "react";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { BackLink } from "@/components/ui";

export const metadata: Metadata = { title: "Markup · Konbase" };

// Holding page. The markup screen (pdf.js render, pan and zoom, layer tabs, marks) is build step 5.
export default function MarkupPage({ params }: PageProps<"/projects/[projectId]/markups/[markupId]">) {
  return (
    <main className="mx-auto flex w-full max-w-[720px] flex-1 flex-col px-5 pt-[52px] pb-7 lg:pt-12">
      <Suspense fallback={<div className="h-11 w-11 animate-pulse rounded-full bg-cream" />}>
        <Markup params={params} />
      </Suspense>
    </main>
  );
}

async function Markup({ params }: { params: Promise<{ projectId: string; markupId: string }> }) {
  const { projectId, markupId } = await params;
  const supabase = await createClient();
  const { data: markup } = await supabase
    .from("markups")
    .select("reference, page_number, preview_path, layers(name, sort_order)")
    .eq("id", markupId)
    .maybeSingle();

  if (!markup) {
    return (
      <>
        <BackLink href={`/projects/${projectId}`} />
        <h1 className="mt-[22px] text-[30px] font-extrabold tracking-[-0.7px]">Drawing not found</h1>
        <p className="mt-1.5 text-base text-muted">It may have been removed, or you are not on this project.</p>
      </>
    );
  }

  const layers = [...(markup.layers ?? [])].sort((a, b) => a.sort_order - b.sort_order).map((l) => l.name);
  const preview = markup.preview_path
    ? (await supabase.storage.from("drawings").createSignedUrl(markup.preview_path, 60 * 60)).data?.signedUrl
    : null;

  return (
    <>
      <BackLink href={`/projects/${projectId}`} />
      <h1 className="mt-[22px] text-[30px] font-extrabold tracking-[-0.7px]">{markup.reference}</h1>
      <p className="mt-1.5 text-base text-muted">
        Page {markup.page_number} · {layers.join(" · ")}
      </p>
      {preview ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={preview} alt={`Drawing ${markup.reference}`} className="mt-6 w-full rounded-card border border-line-soft bg-white" />
      ) : null}
      <p className="mt-4 text-sm text-muted">Marking up this drawing comes in the next step of the build.</p>
    </>
  );
}
