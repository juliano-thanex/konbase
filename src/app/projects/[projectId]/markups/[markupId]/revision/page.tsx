import { Suspense } from "react";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { myAccess } from "@/lib/supabase/role";
import { BackLink } from "@/components/ui";
import { AddDrawingForm } from "../../../add-drawing/add-drawing-form";

export const metadata: Metadata = { title: "New revision · Konbase" };

export default function RevisionPage({ params }: PageProps<"/projects/[projectId]/markups/[markupId]/revision">) {
  return (
    <main className="flex flex-1 flex-col lg:items-center lg:justify-center lg:bg-[#E9E5DC] lg:px-8 lg:py-10">
      <div className="flex w-full flex-1 flex-col px-5 pt-[52px] lg:max-w-[640px] lg:flex-none lg:rounded-[32px] lg:bg-paper lg:p-8 lg:shadow-[0_24px_60px_rgba(26,25,23,0.18)]">
        <Suspense fallback={<div aria-busy="true" aria-label="Loading" className="h-[180px] animate-pulse rounded-[28px] bg-cream" />}>
          <Revision params={params} />
        </Suspense>
      </div>
    </main>
  );
}

async function Revision({ params }: { params: Promise<{ projectId: string; markupId: string }> }) {
  const { projectId, markupId } = await params;
  const supabase = await createClient();
  const back = `/projects/${projectId}/markups/${markupId}`;
  const [can, { data: markup }] = await Promise.all([
    myAccess(supabase, projectId),
    supabase.from("markups").select("id, reference, pdf_path, preview_path, page_width, page_height").eq("id", markupId).eq("project_id", projectId).maybeSingle(),
  ]);

  if (!can.drawings || !markup) {
    return (
      <>
        <BackLink href={back} />
        <h1 className="mt-[22px] text-[28px] font-extrabold tracking-[-0.6px]">{markup ? "You cannot upload drawings" : "Drawing not found"}</h1>
        <p className="mt-1.5 text-base text-muted">{markup ? "Ask an admin to upload the new revision, or to tick Add drawings for you." : "It may have been deleted."}</p>
      </>
    );
  }

  return (
    <AddDrawingForm
      projectId={projectId}
      recentReferences={[]}
      revision={{
        markupId,
        reference: markup.reference,
        pageWidth: Number(markup.page_width),
        pageHeight: Number(markup.page_height),
        oldPaths: [markup.pdf_path, markup.preview_path].filter(Boolean) as string[],
      }}
    />
  );
}
