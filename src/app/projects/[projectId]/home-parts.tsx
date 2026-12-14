import { BackLink } from "@/components/ui";

export function ProjectNotFound() {
  return (
    <main className="mx-auto flex w-full max-w-[560px] flex-1 flex-col px-5 pt-[52px]">
      <BackLink href="/projects" />
      <h1 className="mt-[22px] text-[30px] font-extrabold tracking-[-0.7px]">Project not found</h1>
      <p className="mt-1.5 text-base text-muted">It may have been removed, or you are not on this project.</p>
    </main>
  );
}

export function HomeSkeleton() {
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

