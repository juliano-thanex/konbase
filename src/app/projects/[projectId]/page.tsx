import { Suspense } from "react";
import Link from "next/link";
import { BackLink, PlusIcon, btnPrimary } from "@/components/ui";
import { ProjectName } from "./project-name";

// Holding page. The Markups home (Latest feed and All markups) is build step 8.
export default function ProjectPage({ params }: PageProps<"/projects/[projectId]">) {
  return (
    <main className="mx-auto flex w-full max-w-[560px] flex-1 flex-col px-5 pt-[52px] pb-7 lg:pt-12">
      <BackLink href="/projects" />
      <h1 className="mt-[22px] text-[30px] font-extrabold tracking-[-0.7px]">
        <Suspense fallback="Project">
          <ProjectName params={params} />
        </Suspense>
      </h1>
      <p className="mt-1.5 text-base leading-[1.45] text-muted">Markups for this project show here soon.</p>
      <div className="grow" />
      <Suspense>
        <AddDrawingLink params={params} />
      </Suspense>
    </main>
  );
}

async function AddDrawingLink({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return (
    <Link href={`/projects/${projectId}/add-drawing`} className={btnPrimary}>
      <PlusIcon />
      Add a drawing
    </Link>
  );
}
