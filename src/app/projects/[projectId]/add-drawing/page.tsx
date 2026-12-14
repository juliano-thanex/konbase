import { Suspense } from "react";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { AddDrawingForm } from "./add-drawing-form";
import { myRole } from "@/lib/supabase/role";
import { canEdit } from "@/lib/roles";
import { BackLink } from "@/components/ui";

export const metadata: Metadata = { title: "Add a drawing · Konbase" };

export default function AddDrawingPage({ params }: PageProps<"/projects/[projectId]/add-drawing">) {
  return (
    <main className="flex flex-1 flex-col lg:items-center lg:justify-center lg:bg-[#E9E5DC] lg:px-8 lg:py-10">
      <div className="flex w-full flex-1 flex-col px-5 pt-[52px] lg:max-w-[640px] lg:flex-none lg:rounded-[32px] lg:bg-paper lg:p-8 lg:shadow-[0_24px_60px_rgba(26,25,23,0.18)]">
        <Suspense fallback={<FormSkeleton />}>
          <AddDrawing params={params} />
        </Suspense>
      </div>
    </main>
  );
}

async function AddDrawing({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const supabase = await createClient();
  if (!canEdit(await myRole(supabase, projectId))) {
    return (
      <>
        <BackLink href={`/projects/${projectId}/markups`} />
        <h1 className="mt-[22px] text-[28px] font-extrabold tracking-[-0.6px]">You can view this project</h1>
        <p className="mt-1.5 text-base text-muted">Ask an admin to change your access if you need to add drawings.</p>
      </>
    );
  }
  const { data } = await supabase
    .from("markups")
    .select("reference, created_at")
    .eq("project_id", projectId)
    .order("created_at", { ascending: false })
    .limit(50);

  // Earlier references, newest first, no repeats.
  const recent = [...new Set((data ?? []).map((m) => m.reference as string))].slice(0, 6);

  return <AddDrawingForm projectId={projectId} recentReferences={recent} />;
}

function FormSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading" className="flex flex-col gap-4">
      <div className="h-11 w-48 animate-pulse rounded-full bg-cream" />
      <div className="h-[60px] animate-pulse rounded-full bg-cream" />
      <div className="h-[60px] animate-pulse rounded-full bg-cream" />
    </div>
  );
}
