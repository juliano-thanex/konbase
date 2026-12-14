"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { AccountButton } from "@/components/account-button";
import { Logo } from "@/components/ui";
import type { Nav, NavCompany } from "@/lib/nav";

type Active = "dashboard" | "markups";

/**
 * The frame around the project screens: on desktop a side menu, on phones a top switcher and a bottom bar.
 * The switcher shows company then project, and opens a panel to swap either or start a new one.
 */
export function AppShell({
  nav,
  companyId,
  projectId,
  active,
  phoneAction,
  children,
}: {
  nav: Nav;
  companyId: string;
  projectId: string | null;
  active: Active;
  phoneAction?: ReactNode;
  children: ReactNode;
}) {
  const company = nav.companies.find((c) => c.id === companyId) ?? null;
  const project = company?.projects.find((p) => p.id === projectId) ?? null;
  const admin = company?.role === "admin";
  // Remember the last project so konbase.com opens straight into it next time.
  useEffect(() => {
    if (projectId) document.cookie = `kb_project=${projectId}; path=/; max-age=31536000; samesite=lax`;
  }, [projectId]);

  return (
    <div className="flex min-h-dvh flex-1 lg:flex-row">
      {/* Desktop side menu */}
      <aside className="sticky top-0 hidden h-dvh w-[264px] shrink-0 flex-col border-r border-line-soft bg-cream px-4 py-6 lg:flex">
        <div className="mb-6 flex items-center gap-2.5 px-2">
          <Logo size={34} />
          <span className="text-xl font-extrabold">Konbase</span>
        </div>
        <Switcher nav={nav} companyName={company?.name ?? ""} projectName={project?.name ?? null} projectId={projectId} />
        {projectId ? (
          <nav className="mt-6 flex flex-col gap-1" aria-label="Main">
            {PAGES.map((pg) =>
              pg.id === active ? (
                <span key={pg.id} aria-current="page" className="flex h-12 items-center gap-3 rounded-full bg-indigo-tint px-4 text-[15px] font-bold text-indigo-dark">
                  <pg.Icon /> {pg.label}
                </span>
              ) : (
                <Link key={pg.id} href={pg.href(projectId)} className="flex h-12 items-center gap-3 rounded-full px-4 text-[15px] font-semibold text-muted no-underline hover:bg-paper hover:text-ink">
                  <pg.Icon /> {pg.label}
                </Link>
              ),
            )}
          </nav>
        ) : null}
        <div className="grow" />
        <div className="flex items-center gap-2.5 border-t border-line-soft px-1 pt-4">
          <AccountButton email={nav.email} up team={admin} />
          <span className="truncate text-sm text-muted">{nav.email}</span>
        </div>
      </aside>

      <main className="flex min-w-0 grow flex-col pb-10 lg:pb-0">
        {/* Phone top bar */}
        <div className="flex items-center gap-3 px-5 pt-[52px] lg:hidden">
          <div className="min-w-0 grow">
            <Switcher nav={nav} companyName={company?.name ?? ""} projectName={project?.name ?? null} projectId={projectId} compact />
          </div>
          {phoneAction}
          <AccountButton email={nav.email} team={admin} />
        </div>
        {/* Phone: Dashboard | Markups */}
        {projectId ? (
          <nav aria-label="Main" className="mx-5 mt-4 grid grid-cols-2 rounded-full bg-[#ECE7DC] p-1 lg:hidden">
            {PAGES.map((pg) =>
              pg.id === active ? (
                <span key={pg.id} aria-current="page" className="flex h-12 items-center justify-center gap-2 rounded-full bg-white text-base font-extrabold text-ink shadow-[0_1px_4px_rgba(26,25,23,0.12)]">
                  <pg.Icon size={20} /> {pg.label}
                </span>
              ) : (
                <Link key={pg.id} href={pg.href(projectId)} className="flex h-12 items-center justify-center gap-2 rounded-full text-base font-bold text-muted no-underline hover:text-ink">
                  <pg.Icon size={20} /> {pg.label}
                </Link>
              ),
            )}
          </nav>
        ) : null}
        {children}

      </main>
    </div>
  );
}

function Switcher({ nav, companyName, projectName, projectId, compact = false }: { nav: Nav; companyName: string; projectName: string | null; projectId: string | null; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((o) => !o)}
        className={`flex w-full items-center gap-2.5 rounded-[18px] border-2 bg-white text-left hover:border-indigo ${open ? "border-indigo" : "border-line"} ${compact ? "min-h-[52px] px-3.5 py-1.5" : "min-h-[60px] px-4 py-2"}`}
      >
        <span className="flex min-w-0 grow flex-col">
          <span className="truncate text-xs font-bold tracking-[0.2px] text-muted uppercase">{companyName}</span>
          <span className={`truncate font-extrabold ${compact ? "text-base" : "text-[17px]"}`}>{projectName ?? "Company"}</span>
        </span>
        <UpDownIcon />
      </button>

      {open ? (
        <>
          <div className="fixed inset-0 z-30 bg-ink/30 lg:hidden" aria-hidden="true" />
          <div
            role="dialog"
            aria-label="Switch project"
            className="fixed inset-x-0 bottom-0 z-40 max-h-[80dvh] overflow-y-auto rounded-t-[28px] border border-line-soft bg-cream px-4 pt-3 pb-[max(env(safe-area-inset-bottom),20px)] shadow-[0_-12px_32px_rgba(26,25,23,0.14)] lg:absolute lg:inset-x-auto lg:top-[calc(100%+8px)] lg:bottom-auto lg:left-0 lg:w-[320px] lg:rounded-[22px] lg:pb-3 lg:shadow-[0_12px_32px_rgba(26,25,23,0.14)]"
          >
            <span className="mx-auto mb-3 block h-1.5 w-10 rounded-full bg-line lg:hidden" aria-hidden="true" />
            {nav.companies.map((c) => (
              <CompanyGroup key={c.id} company={c} projectId={projectId} onPick={() => setOpen(false)} />
            ))}
            <Link
              href="/companies/new"
              onClick={() => setOpen(false)}
              className="mt-1 flex h-12 items-center gap-2.5 rounded-full px-3 text-[15px] font-bold text-muted no-underline hover:bg-paper hover:text-ink"
            >
              <PlusSmall /> New company
            </Link>
          </div>
        </>
      ) : null}
    </div>
  );
}

function CompanyGroup({ company, projectId, onPick }: { company: NavCompany; projectId: string | null; onPick: () => void }) {
  return (
    <div className="mb-2 border-b border-line-soft pb-2">
      <div className="flex items-center justify-between gap-2 px-3 pt-1 pb-1.5">
        <span className="truncate text-xs font-bold tracking-[0.2px] text-muted uppercase">{company.name}</span>
        {company.role === "admin" ? (
          <Link href={`/team?company=${company.id}`} onClick={onPick} className="shrink-0 text-[13px] font-bold text-indigo no-underline hover:text-indigo-dark">
            Team
          </Link>
        ) : null}
      </div>
      {company.projects.map((p) => (
        <Link
          key={p.id}
          href={`/projects/${p.id}`}
          onClick={onPick}
          aria-current={p.id === projectId ? "page" : undefined}
          className={`flex h-12 items-center justify-between gap-2 rounded-full px-3 text-base no-underline ${p.id === projectId ? "bg-indigo-tint font-bold text-indigo-dark hover:text-indigo-dark" : "font-semibold text-ink hover:bg-paper hover:text-ink"}`}
        >
          <span className="truncate">{p.name}</span>
          {p.id === projectId ? <TickIcon /> : null}
        </Link>
      ))}
      {!company.projects.length ? <p className="px-3 py-2 text-sm text-muted">No projects yet.</p> : null}
      {company.role === "admin" ? (
        <Link href={`/projects/new?company=${company.id}`} onClick={onPick} className="flex h-12 items-center gap-2.5 rounded-full px-3 text-[15px] font-bold text-indigo no-underline hover:bg-paper hover:text-indigo-dark">
          <PlusSmall /> New project
        </Link>
      ) : null}
    </div>
  );
}

function UpDownIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5E5A52" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d="m7 9 5-5 5 5M7 15l5 5 5-5" />
    </svg>
  );
}
function TickIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d="M5 12l5 5L20 7" />
    </svg>
  );
}
function PlusSmall() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}
export function DashboardIcon({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="3" width="7" height="9" rx="1.5" />
      <rect x="14" y="3" width="7" height="5" rx="1.5" />
      <rect x="14" y="12" width="7" height="9" rx="1.5" />
      <rect x="3" y="16" width="7" height="5" rx="1.5" />
    </svg>
  );
}

const PAGES: { id: Active; label: string; href: (projectId: string) => string; Icon: (p: { size?: number }) => ReactNode }[] = [
  { id: "dashboard", label: "Dashboard", href: (id) => `/projects/${id}`, Icon: DashboardIcon },
  { id: "markups", label: "Markups", href: (id) => `/projects/${id}/markups`, Icon: MarkupsIcon },
];

export function MarkupsIcon({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12.5 21H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10l4 4v4.5" />
      <path d="M8 8h6M8 12h4" />
      <path d="m14 21 .7-2.8 5.6-5.6a1.5 1.5 0 0 1 2.1 2.1l-5.6 5.6z" />
    </svg>
  );
}
