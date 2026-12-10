import { LoadingLogo } from "@/components/loading-logo";

// The proxy sends "/" to /projects or /sign-in; this only shows if that redirect has not happened yet.
export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center px-6 pb-10">
      <LoadingLogo />
      <span className="mt-5 text-[28px] font-extrabold tracking-[-0.6px]">Konbase</span>
      <span className="mt-1.5 text-base text-muted">Opening your drawings…</span>
    </main>
  );
}
