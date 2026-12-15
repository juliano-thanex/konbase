"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AccountButton } from "@/components/account-button";
import { Logo } from "@/components/ui";
import type { Nav } from "@/lib/nav";
import { rememberProject } from "@/lib/last-project";
import { NameGate } from "@/components/name-gate";
import { DrawingTree } from "@/components/drawing-tree";
import type { Tree } from "@/lib/tree";

type Active = "dashboard" | "markups";

/**
 * The frame around the project screens.
 * Top bar: Konbase, then the Company switcher, then the Project switcher, and the profile on the right.
 * Under it: Dashboard and Markups (a side menu on desktop, a two-way switch on phones).
 */
export function AppShell({
  nav,
  companyId,
  projectId,
  active,
  tree,
  canEdit = false,
  isAdmin = false,
  children,
}: {
  nav: Nav;
  companyId: string;
  projectId: string | null;
  active: Active;
  /** The project's locations, shown under Markups in the side menu on desktop. */
  tree?: Tree;
  canEdit?: boolean;
  isAdmin?: boolean;
  children: ReactNode;
}) {
  const company = nav.companies.find((c) => c.id === companyId) ?? null;
  const project = company?.projects.find((p) => p.id === projectId) ?? null;
  const admin = company?.role === "admin";
  // Remember the last project (and so its company) so konbase.com opens straight into it next time, on any device.
  useEffect(() => {
    if (projectId) rememberProject(projectId);
  }, [projectId]);

  const companyMenu = <CompanyMenu nav={nav} companyId={companyId} />;
  const projectMenu = <ProjectMenu nav={nav} companyId={companyId} projectId={projectId} projectName={project?.name ?? null} />;

  return (
    <div className="flex min-h-dvh flex-1 flex-col">
      {nav.name ? null : <NameGate />}
      <header className="sticky top-0 z-30 border-b border-line-soft bg-cream pt-[max(env(safe-area-inset-top),10px)] lg:pt-0">
        {/* Desktop: one row */}
        <div className="hidden h-[72px] items-center gap-3 px-6 lg:flex">
          <Link href="/projects" className="mr-3 flex shrink-0 items-center gap-2.5 text-ink no-underline hover:text-ink">
            <Logo size={34} />
            <span className="text-xl font-extrabold">Konbase</span>
          </Link>
          <div className="w-[240px]">{companyMenu}</div>
          <Slash />
          <div className="w-[280px]">{projectMenu}</div>
          <div className="grow" />
          <AccountButton email={nav.email} name={nav.name} team={admin} />
        </div>
        {/* Phone: logo and profile, then the two switchers side by side */}
        <div className="flex flex-col gap-2.5 px-4 pb-3 lg:hidden">
          <div className="flex items-center justify-between">
            <Link href="/projects" className="flex items-center gap-2 text-ink no-underline hover:text-ink">
              <Logo size={30} />
              <span className="text-lg font-extrabold">Konbase</span>
            </Link>
            <AccountButton email={nav.email} name={nav.name} team={admin} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            {companyMenu}
            {projectMenu}
          </div>
        </div>
      </header>

      <div className="flex flex-1 lg:flex-row">
        {projectId ? (
          tree ? (
            <aside className="sticky top-[72px] hidden h-[calc(100dvh-72px)] w-[320px] shrink-0 overflow-y-auto border-r border-line-soft bg-cream px-3 py-5 lg:block">
              <ProjectSideNav projectId={projectId} active={active} tree={tree} canEdit={canEdit} isAdmin={isAdmin} />
            </aside>
          ) : (
          <aside className="sticky top-[72px] hidden h-[calc(100dvh-72px)] w-[232px] shrink-0 border-r border-line-soft bg-cream px-3 py-6 lg:block">
            <nav className="flex flex-col gap-1" aria-label="Main">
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
          </aside>
          )
        ) : null}

        <main className="flex min-w-0 grow flex-col pb-10 lg:pb-0">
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
    </div>
  );
}

function Slash() {
  return <span className="shrink-0 text-2xl font-light text-[#C9C2B2]" aria-hidden="true">/</span>;
}

/** A labelled button that opens a list: a sheet from the bottom on phones, a drop-down on desktop. */
function Dropdown({ label, value, title, children }: { label: string; value: string; title: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative min-w-0">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`${label}: ${value}. Change`}
        onClick={() => setOpen((o) => !o)}
        className={`flex min-h-[52px] w-full items-center gap-2 rounded-[16px] border-2 bg-white px-3.5 py-1 text-left hover:border-indigo ${open ? "border-indigo" : "border-line"}`}
      >
        <span className="flex min-w-0 grow flex-col leading-tight">
          <span className="text-[11px] font-bold tracking-[0.4px] text-muted uppercase">{label}</span>
          <span className="truncate text-base font-extrabold">{value}</span>
        </span>
        <ChevronDown />
      </button>
      {open ? (
        <>
          <div className="fixed inset-0 z-30 bg-ink/30 lg:hidden" aria-hidden="true" onClick={() => setOpen(false)} />
          <div
            role="dialog"
            aria-label={title}
            className="fixed inset-x-0 bottom-0 z-40 max-h-[80dvh] overflow-y-auto rounded-t-[28px] border border-line-soft bg-cream px-4 pt-3 pb-[max(env(safe-area-inset-bottom),20px)] shadow-[0_-12px_32px_rgba(26,25,23,0.14)] lg:absolute lg:inset-x-auto lg:top-[calc(100%+8px)] lg:bottom-auto lg:left-0 lg:w-[320px] lg:rounded-[22px] lg:px-3 lg:pb-3 lg:shadow-[0_12px_32px_rgba(26,25,23,0.14)]"
          >
            <span className="mx-auto mb-2 block h-1.5 w-10 rounded-full bg-line lg:hidden" aria-hidden="true" />
            <p className="px-3 pt-1 pb-2 text-lg font-extrabold lg:text-[15px]">{title}</p>
            {children(() => setOpen(false))}
          </div>
        </>
      ) : null}
    </div>
  );
}

const rowCls = (on: boolean) =>
  `flex min-h-12 items-center justify-between gap-2 rounded-full px-3 text-base no-underline ${on ? "bg-indigo-tint font-bold text-indigo-dark hover:text-indigo-dark" : "font-semibold text-ink hover:bg-paper hover:text-ink"}`;
const addCls = "mt-1 flex h-12 items-center gap-2.5 rounded-full px-3 text-[15px] font-bold text-indigo no-underline hover:bg-paper hover:text-indigo-dark";

function CompanyMenu({ nav, companyId }: { nav: Nav; companyId: string }) {
  const router = useRouter();
  const current = nav.companies.find((c) => c.id === companyId);
  return (
    <Dropdown label="Company" value={current?.name ?? "Pick one"} title="Your companies">
      {(close) => (
        <>
          {nav.companies.map((c) => {
            const on = c.id === companyId;
            const go = () => {
              close();
              if (on) return;
              router.push(c.projects[0] ? `/projects/${c.projects[0].id}` : `/projects/new?company=${c.id}`);
            };
            return (
              <div key={c.id} className="flex items-center gap-1">
                <button type="button" onClick={go} aria-current={on ? "true" : undefined} className={`${rowCls(on)} min-w-0 grow text-left`}>
                  <span className="flex min-w-0 flex-col py-1.5 leading-tight">
                    <span className="truncate">{c.name}</span>
                    <span className="text-xs font-semibold text-muted">
                      {c.owner ? "You own it" : c.role === "admin" ? "Admin" : "Member"} · {c.projects.length === 1 ? "1 project" : `${c.projects.length} projects`}
                    </span>
                  </span>
                  {on ? <TickIcon /> : null}
                </button>
                {c.role === "admin" ? (
                  <Link href={`/team?company=${c.id}`} onClick={close} className="flex h-11 shrink-0 items-center rounded-full px-3 text-sm font-bold text-indigo no-underline hover:bg-paper hover:text-indigo-dark">
                    Team
                  </Link>
                ) : null}
              </div>
            );
          })}
          <div className="mt-1 border-t border-line-soft pt-1">
            <Link href="/companies/new" onClick={close} className={addCls}>
              <PlusSmall /> New company
            </Link>
          </div>
        </>
      )}
    </Dropdown>
  );
}

function ProjectMenu({ nav, companyId, projectId, projectName }: { nav: Nav; companyId: string; projectId: string | null; projectName: string | null }) {
  const company = nav.companies.find((c) => c.id === companyId);
  if (!company) return null;
  return (
    <Dropdown label="Project" value={projectName ?? "Pick one"} title={`Projects in ${company.name}`}>
      {(close) => (
        <>
          {company.projects.map((p) => (
            <Link key={p.id} href={`/projects/${p.id}`} onClick={close} aria-current={p.id === projectId ? "page" : undefined} className={rowCls(p.id === projectId)}>
              <span className="truncate">{p.name}</span>
              {p.id === projectId ? <TickIcon /> : null}
            </Link>
          ))}
          {!company.projects.length ? <p className="px-3 py-2 text-sm text-muted">No projects yet.</p> : null}
          {company.role === "admin" ? (
            <div className="mt-1 border-t border-line-soft pt-1">
              <Link href={`/projects/new?company=${company.id}`} onClick={close} className={addCls}>
                <PlusSmall /> New project
              </Link>
            </div>
          ) : null}
        </>
      )}
    </Dropdown>
  );
}

function ChevronDown() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#5E5A52" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d="m6 9 6 6 6-6" />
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

type SideNavProps = {
  projectId: string;
  active: Active | "drawing";
  tree: Tree;
  onTree?: (t: Tree) => void;
  current?: { markupId: string; layerId: string } | null;
  onPickLayer?: (layerId: string) => void;
  onDrawingChanged?: (markupId: string, deleted: boolean) => void;
  onNavigate?: () => void;
  canEdit: boolean;
  isAdmin: boolean;
};

/**
 * The project side menu: Dashboard, then Markups with every location under it
 * (Block > Level > layers). The open layer and the way down to it are highlighted.
 */
export function ProjectSideNav({ projectId, active, tree, onTree, current, onPickLayer, onDrawingChanged, onNavigate, canEdit, isAdmin }: SideNavProps) {
  const [own, setOwn] = useState(tree);
  const t = onTree ? tree : own;
  const [q, setQ] = useState("");
  const [topMenu, setTopMenu] = useState(false);
  const [topAdd, setTopAdd] = useState(false);
  const row = (on: boolean) =>
    `flex h-12 items-center gap-3 rounded-full px-4 text-[15px] no-underline ${on ? "bg-indigo-tint font-bold text-indigo-dark hover:text-indigo-dark" : "font-semibold text-muted hover:bg-paper hover:text-ink"}`;
  return (
    <nav className="flex flex-col gap-1" aria-label="Main">
      <Link href={`/projects/${projectId}`} onClick={onNavigate} aria-current={active === "dashboard" ? "page" : undefined} className={row(active === "dashboard")}>
        <DashboardIcon /> Dashboard
      </Link>
      <div className="flex items-center gap-1">
        <Link href={`/projects/${projectId}/markups`} onClick={onNavigate} aria-current={active === "markups" ? "page" : undefined} className={`${row(active === "markups")} min-w-0 grow`}>
          <MarkupsIcon /> Markups
        </Link>
        {canEdit ? (
          <button type="button" aria-label="More for Markups" aria-expanded={topMenu} onClick={() => setTopMenu((o) => !o)} className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-paper hover:text-ink">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
          </button>
        ) : null}
      </div>
      {topMenu ? (
        <div className="ml-3 grid grid-cols-3 gap-1.5">
          <button type="button" onClick={() => { setTopMenu(false); setTopAdd(true); }} aria-label="New top folder, like a block" className="flex h-[58px] flex-col items-center justify-center gap-1 rounded-2xl border-2 border-line bg-white text-[13px] font-bold text-ink hover:border-indigo">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5zM12 11v6M9 14h6" /></svg>
            Folder
          </button>
        </div>
      ) : null}
      <div className="mt-1 ml-3 flex flex-col border-l-2 border-line-soft pl-2">
        {t.drawings.length > 6 ? (
          <label className="mb-1 flex h-11 items-center gap-2 rounded-full border-2 border-line bg-white pr-1 pl-3 focus-within:border-indigo">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#5E5A52" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-4-4" />
            </svg>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search locations" placeholder="Search, like A1 level 7" className="min-w-0 grow bg-transparent text-[15px] outline-none [&::-webkit-search-cancel-button]:hidden" />
          </label>
        ) : null}
        <DrawingTree
          projectId={projectId}
          tree={t}
          onTree={onTree ?? setOwn}
          current={current}
          onPickLayer={onPickLayer}
          onDrawingChanged={onDrawingChanged}
          topAdd={topAdd}
          onTopAddDone={() => setTopAdd(false)}
          onNavigate={onNavigate}
          canEdit={canEdit}
          isAdmin={isAdmin}
          query={q}
        />
      </div>
    </nav>
  );
}
