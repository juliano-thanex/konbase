import { Suspense } from "react";
import type { Metadata } from "next";
import { HomeSkeleton, ProjectNotFound } from "./home-parts";
import { loadProjectHome } from "./load-home";
import { DashboardView } from "./markups-home";

export const metadata: Metadata = { title: "Dashboard · Konbase" };

export default function ProjectPage({ params }: PageProps<"/projects/[projectId]">) {
  return (
    <Suspense fallback={<HomeSkeleton />}>
      <Home params={params} />
    </Suspense>
  );
}

async function Home({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const home = await loadProjectHome(projectId);
  if (!home) return <ProjectNotFound />;
  return <DashboardView {...home} />;
}
