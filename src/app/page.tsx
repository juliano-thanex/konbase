import { LoadingLogo } from "@/components/loading-logo";

// Placeholder until sign in and projects are built (build step 3).
export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-6 pb-10">
      <LoadingLogo />
      <span className="mt-5 text-[28px] font-extrabold tracking-[-0.6px]">Konbase</span>
      <span className="mt-1.5 text-base text-muted">Opening your drawings…</span>
    </main>
  );
}
