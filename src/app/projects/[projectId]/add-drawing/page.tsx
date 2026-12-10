import { Suspense } from "react";
import { BackLink } from "@/components/ui";
import { ProjectName } from "../project-name";

// Holding page. Adding a drawing (PDF, page, reference, layers) is build step 4.
export default function AddDrawingPage({ params }: PageProps<"/projects/[projectId]/add-drawing">) {
  return (
    <main className="mx-auto flex w-full max-w-[560px] flex-1 flex-col px-5 pt-[52px] pb-7 lg:pt-12">
      <Suspense fallback={<div className="size-tap" />}>
        <Back params={params} />
      </Suspense>
      <h1 className="mt-[22px] text-[30px] font-extrabold tracking-[-0.7px]">Add a drawing</h1>
      <p className="mt-1.5 text-base leading-[1.45] text-muted">
        To{" "}
        <b className="text-ink">
          <Suspense fallback="this project">
            <ProjectName params={params} />
          </Suspense>
        </b>
        . Uploading a PDF comes in the next step of the build.
      </p>
    </main>
  );
}

async function Back({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return <BackLink href={`/projects/${projectId}`} />;
}
