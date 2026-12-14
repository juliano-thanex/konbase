import { Suspense } from "react";
import type { Metadata } from "next";
import { loadProjectHome } from "../load-home";
import { MarkupsView } from "../markups-home";
import { HomeSkeleton, ProjectNotFound } from "../home-parts";

export const metadata: Metadata = { title: "Markups · Konbase" };

export default function MarkupsPage({ params }: PageProps<"/projects/[projectId]/markups">) {
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <List params={params} />
    </Suspense>
  );
}

async function List({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const home = await loadProjectHome(projectId);
  if (!home) return <ProjectNotFound />;
  return <MarkupsView {...home} />;
}
