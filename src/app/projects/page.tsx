import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { AccountButton } from "@/components/account-button";
import { ChevronRight, Logo, PlusIcon, btnPrimary } from "@/components/ui";

export const metadata: Metadata = { title: "Your projects · Konbase" };

export default function ProjectsPage() {
  return (
    <main className="mx-auto flex w-full max-w-[1040px] flex-1 flex-col px-5 pt-14 lg:px-10 lg:pt-12">
      <div className="flex items-center justify-between">
        <Logo />
        <Suspense fallback={<div className="size-tap" />}>
          <Account />
        </Suspense>
      </div>

      <div className="mt-7 lg:flex lg:items-end lg:justify-between lg:gap-6">
        <div>
          <h1 className="text-[32px] font-extrabold tracking-[-0.8px]">Your projects</h1>
          <p className="mt-1.5 text-base text-muted">Tap a project to open its drawings.</p>
        </div>
        <Link href="/projects/new" className={`${btnPrimary} hidden lg:flex lg:w-auto lg:px-8`}>
          <PlusIcon />
          New project
        </Link>
      </div>

      <Suspense fallback={<ListSkeleton />}>
        <ProjectList />
      </Suspense>

      <div className="grow" />
      {/* Phone: main action stays in reach at the bottom */}
      <div className="sticky bottom-0 -mx-5 mt-6 bg-gradient-to-t from-paper from-70% to-transparent px-5 pt-4 pb-7 lg:hidden">
        <Link href="/projects/new" className={btnPrimary}>
          <PlusIcon />
          New project
        </Link>
      </div>
    </main>
  );
}

async function Account() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const email = typeof data?.claims?.email === "string" ? data.claims.email : "";
  return <AccountButton email={email} />;
}

type ProjectRow = { id: string; name: string; location: string | null; markups: { count: number }[] };
type ProgressRow = { project_id: string; done_count: number; in_progress_count: number };

async function ProjectList() {
  const supabase = await createClient();
  // Anyone invited to a project by email joins it the first time they see their projects.
  await supabase.rpc("accept_invites");
  const [projectsRes, progressRes] = await Promise.all([
    supabase.from("projects").select("id, name, location, markups(count)").order("created_at", { ascending: false }),
    supabase.from("markup_progress").select("project_id, done_count, in_progress_count"),
  ]);

  if (projectsRes.error) {
    return (
      <p role="alert" className="mt-6 rounded-card border border-orange bg-orange-tint px-4 py-3 text-[15px] text-orange-dark">
        Could not load your projects. Check your signal and pull down to try again.
      </p>
    );
  }

  const projects = (projectsRes.data ?? []) as ProjectRow[];
  const totals = new Map<string, { done: number; inProgress: number }>();
  for (const row of (progressRes.data ?? []) as ProgressRow[]) {
    const t = totals.get(row.project_id) ?? { done: 0, inProgress: 0 };
    t.done += Number(row.done_count);
    t.inProgress += Number(row.in_progress_count);
    totals.set(row.project_id, t);
  }

  return (
    <div className="mt-6 grid gap-3.5 lg:grid-cols-2">
      {projects.map((p) => {
        const t = totals.get(p.id) ?? { done: 0, inProgress: 0 };
        return (
          <ProjectCard
            key={p.id}
            id={p.id}
            name={p.name}
            location={p.location}
            drawings={p.markups?.[0]?.count ?? 0}
            done={t.done}
            inProgress={t.inProgress}
          />
        );
      })}
      <div className="flex flex-col items-center justify-center gap-1.5 rounded-card-lg border-2 border-dashed border-line p-[22px] text-center">
        <span className="text-[17px] font-bold">{projects.length ? "Starting a new job?" : "No projects yet"}</span>
        <span className="text-[15px] leading-[1.45] text-muted">
          Give it a name, then add your drawings with your own references.
        </span>
      </div>
    </div>
  );
}

function ProjectCard(props: {
  id: string;
  name: string;
  location: string | null;
  drawings: number;
  done: number;
  inProgress: number;
}) {
  const { id, name, location, drawings, done, inProgress } = props;
  const status =
    inProgress > 0
      ? { dot: "bg-orange", text: `${inProgress} ${inProgress === 1 ? "mark" : "marks"} in progress` }
      : done > 0
        ? { dot: "bg-green", text: "All marks done" }
        : { dot: "bg-line", text: drawings ? "No marks yet" : "No drawings yet" };

  return (
    <Link
      href={`/projects/${id}`}
      className="flex flex-col gap-3.5 rounded-card-lg border border-line-soft bg-cream p-5 text-ink no-underline hover:border-indigo hover:text-ink"
    >
      <div>
        <div className="flex items-center justify-between gap-3">
          <span className="truncate text-[21px] font-extrabold">{name}</span>
          <ChevronRight />
        </div>
        {location ? <span className="mt-1.5 block text-[15px] text-muted">{location}</span> : null}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Stat value={drawings} label={drawings === 1 ? "Drawing" : "Drawings"} />
        <Stat value={done} label="Done" valueClass="text-green-dark" />
        <Stat value={inProgress} label="In progress" valueClass="text-[#B5560F]" />
      </div>
      <div className="flex items-center gap-2 text-sm text-muted">
        <span className={`size-2.5 rounded-full ${status.dot}`} />
        {status.text}
      </div>
    </Link>
  );
}

function Stat({ value, label, valueClass = "" }: { value: number; label: string; valueClass?: string }) {
  return (
    <div className="rounded-[14px] bg-paper px-3 py-2.5">
      <div className={`text-xl font-extrabold ${valueClass}`}>{value}</div>
      <div className="text-[13px] text-muted">{label}</div>
    </div>
  );
}

function ListSkeleton() {
  return (
    <div className="mt-6 grid gap-3.5 lg:grid-cols-2" aria-busy="true" aria-label="Loading projects">
      {[0, 1].map((i) => (
        <div key={i} className="h-[178px] animate-pulse rounded-card-lg border border-line-soft bg-cream" />
      ))}
    </div>
  );
}
