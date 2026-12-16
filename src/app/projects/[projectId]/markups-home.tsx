"use client";

import { useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import type { Nav } from "@/lib/nav";
import { dayMonth } from "@/lib/marks";
import type { Tree } from "@/lib/tree";
import { DrawingTree } from "@/components/drawing-tree";
import { MarkSpot, type Spot } from "@/components/mark-spot";
import { rfiHref, type RfiStatus } from "@/lib/rfi";
import { StatusPill } from "./rfi/rfi-ui";

export type MarkupCard = { id: string; reference: string; layers: string[]; done: number; inProgress: number; previewUrl: string | null };
export type FeedItem = {
  id: string; name: string; done: boolean; pourDate: string | null; at: string;
  layerId: string; layerName: string; markupId: string; reference: string;
  photoUrl: string | null; photos: number; files: number;
  /** The mark on its drawing, for the row's picture. */
  spot: Spot | null;
};

/** An RFI in the dashboard's Activity: its newest update, or when it was added. */
export type RfiFeedItem = { id: string; ref: string; subject: string; status: RfiStatus; at: string; updates: number; latest: string | null };
type RfiHome = { open: number; overdue: number; total: number; feed: RfiFeedItem[] };

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

type HomeProps = { rfi?: RfiHome; nav: Nav; companyId: string; projectId: string; cards: MarkupCard[]; feed: FeedItem[]; tree: Tree; canEdit: boolean; isAdmin: boolean };

/** Shared bits for the Dashboard and the Markups list. */
function useParts(projectId: string) {
  const markHref = (f: FeedItem) => `/projects/${projectId}/markups/${f.markupId}?layer=${f.layerId}&mark=${f.id}`;
  const statusPill = (done: boolean) => (
    <span className={`inline-flex h-6 items-center rounded-full px-[9px] text-xs font-extrabold whitespace-nowrap ${done ? "bg-green text-white" : "bg-orange-tint text-orange-dark"}`}>
      {done ? "Done" : "In progress"}
    </span>
  );

  const thumb = (f: FeedItem, cls: string) =>
    f.photoUrl ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={f.photoUrl} alt="" loading="lazy" className={`${cls} object-cover`} />
    ) : (
      <span className={`${cls} flex items-center justify-center bg-[#E6E1D6] text-muted`}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="4" width="18" height="16" rx="3" />
          <circle cx="9" cy="10" r="2" />
          <path d="m21 16-5-5-9 9" />
        </svg>
      </span>
    );

  const feedMeta = (f: FeedItem) => (
    <span className="text-[13px] text-muted">
      {dayMonth(f.pourDate ?? f.at)} · {plural(f.photos, "photo")} · <b className="font-bold text-ink">{f.files ? plural(f.files, "file") : "No files yet"}</b>
    </span>
  );

  const bar = (c: MarkupCard) => {
    const total = c.done + c.inProgress;
    return (
      <div className="flex items-center gap-2">
        <div className="flex h-2 grow overflow-hidden rounded-full bg-line-soft">
          <div className="bg-green" style={{ width: `${total ? (c.done / total) * 100 : 0}%` }} />
          <div className="bg-orange" style={{ width: `${total ? (c.inProgress / total) * 100 : 0}%` }} />
        </div>
        <span className="text-[13px] font-bold whitespace-nowrap">{total ? `${c.done} of ${total} done` : "No marks yet"}</span>
      </div>
    );
  };

  const preview = (c: MarkupCard, cls: string) =>
    c.previewUrl ? (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={c.previewUrl} alt="" loading="lazy" className={`${cls} border border-line-soft bg-white object-contain`} />
    ) : (
      <span className={`${cls} border border-line-soft bg-white`} />
    );

  return { markHref, statusPill, thumb, feedMeta, bar, preview };
}


function FirstDrawing({ projectId, canEdit }: { projectId: string; canEdit: boolean }) {
  return canEdit ? (
    <Link href={`/projects/${projectId}/markups`} className="mt-6 flex flex-col items-center gap-2 rounded-card-lg border-2 border-dashed border-[#C9C2B2] bg-cream px-6 py-10 text-center text-ink no-underline hover:border-indigo hover:text-ink">
      <span className="text-lg font-extrabold">Add your first drawing</span>
      <span className="text-[15px] text-muted">In Markups, make a folder, like A1. Then use its dots to upload the drawing.</span>
    </Link>
  ) : (
    <p className="mt-6 text-[15px] text-muted">No drawings on this project yet.</p>
  );
}

/** Dashboard: marks done and in progress, RFIs open and overdue, then Activity: marks and RFIs together, newest first. */
export function DashboardView({ rfi, nav, companyId, projectId, cards, feed, tree, canEdit, isAdmin }: HomeProps) {
  const [more, setMore] = useState(false);
  const { markHref, statusPill, thumb, feedMeta } = useParts(projectId);
  const totals = cards.reduce((t, c) => ({ done: t.done + c.done, ip: t.ip + c.inProgress }), { done: 0, ip: 0 });
  const rfis = rfi ?? { open: 0, overdue: 0, total: 0, feed: [] };
  const where = (f: FeedItem) => (
    <span className="truncate text-[13px] text-muted"><b className="font-bold text-ink">{f.reference}</b> · {f.layerName}</span>
  );
  const activity = [
    ...feed.map((f) => ({ kind: "mark" as const, at: f.at, f })),
    ...rfis.feed.map((r) => ({ kind: "rfi" as const, at: r.at, r })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const row = "flex items-center gap-3 rounded-[20px] border border-line-soft bg-cream p-3 text-ink no-underline shadow-[0_1px_2px_rgba(26,25,23,0.04)] hover:border-indigo hover:text-ink lg:gap-4 lg:p-3.5";
  const chevron = (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="hidden shrink-0 text-muted lg:block">
      <path d="m9 6 6 6-6 6" />
    </svg>
  );

  return (
    <AppShell nav={nav} companyId={companyId} projectId={projectId} active="dashboard" tree={tree} canEdit={canEdit} isAdmin={isAdmin}>
      <div className="flex w-full flex-col px-5 pb-16 lg:mx-auto lg:max-w-[1180px] lg:px-10 lg:pt-9 lg:pb-12">
        <h1 className="mt-[22px] text-[32px] font-extrabold tracking-[-0.8px] lg:mt-0 lg:text-[34px]">Dashboard</h1>

        {!cards.length ? <FirstDrawing projectId={projectId} canEdit={isAdmin} /> : null}
        <div className="mt-4 grid grid-cols-2 gap-2.5 lg:mt-6 lg:grid-cols-4 lg:gap-3.5">
          <Stat value={totals.done} label="Marks done" cls="text-green-dark" href={`/projects/${projectId}/markups`} />
          <Stat value={totals.ip} label="Marks in progress" cls="text-[#B5560F]" href={`/projects/${projectId}/markups`} />
          <Stat value={rfis.open} label="Open RFIs" cls="text-[#B5560F]" href={rfiHref(projectId, "open")} />
          <Stat value={rfis.overdue} label="Overdue RFIs" cls={rfis.overdue ? "text-[#B4372A]" : ""} href={rfiHref(projectId, "overdue")} />
        </div>

        {activity.length ? (
          <section className="mt-6 lg:mt-9">
            <div className="flex items-baseline justify-between">
              <h2 className="text-[19px] font-extrabold lg:text-[22px]">Activity</h2>
              <span className="text-sm text-muted">Newest first</span>
            </div>
            <div className="mt-2.5 flex flex-col gap-2.5 lg:mt-3 lg:gap-3">
              {activity.slice(0, more ? activity.length : 10).map((a) =>
                a.kind === "mark" ? (
                  <Link key={`m${a.f.id}`} href={markHref(a.f)} className={row}>
                    {a.f.spot ? (
                      <MarkSpot spot={a.f.spot} done={a.f.done} className="size-16 shrink-0 overflow-hidden rounded-[14px] border border-line-soft lg:h-20 lg:w-32" />
                    ) : (
                      thumb(a.f, "size-16 shrink-0 rounded-[14px] lg:h-20 lg:w-32")
                    )}
                    <span className="flex min-w-0 grow flex-col gap-[3px]">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-[17px] font-extrabold">{a.f.name}</span>
                        {statusPill(a.f.done)}
                      </span>
                      {where(a.f)}
                      {feedMeta(a.f)}
                    </span>
                    {chevron}
                  </Link>
                ) : (
                  <Link key={`r${a.r.id}`} href={`${rfiHref(projectId)}?rfi=${a.r.id}`} className={row}>
                    <span className="flex size-16 shrink-0 flex-col items-center justify-center rounded-[14px] border border-line-soft bg-white text-indigo lg:h-20 lg:w-32">
                      <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <path d="M4 5h16v11H9l-5 4z" />
                        <path d="M10 9a2 2 0 1 1 2.6 1.9c-.4.1-.6.5-.6.9v.2M12 14h.01" />
                      </svg>
                      <span className="text-[11px] font-extrabold tracking-wide">RFI</span>
                    </span>
                    <span className="flex min-w-0 grow flex-col gap-[3px]">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-[17px] font-extrabold">{a.r.ref}</span>
                        <StatusPill s={a.r.status} />
                      </span>
                      <span className="truncate text-[13px] font-bold text-ink">{a.r.subject}</span>
                      <span className="truncate text-[13px] text-muted">
                        {dayMonth(a.r.at)} · {a.r.updates ? plural(a.r.updates, "update") : "No updates yet"}
                        {a.r.latest ? <> · <span className="text-ink">{a.r.latest}</span></> : null}
                      </span>
                    </span>
                    {chevron}
                  </Link>
                ),
              )}
              {activity.length > 10 ? (
                <button type="button" onClick={() => setMore((m) => !m)} className="h-12 rounded-full border-2 border-line bg-cream text-[15px] font-bold text-indigo hover:border-indigo">
                  {more ? "Show fewer" : "Show more"}
                </button>
              ) : null}
            </div>
          </section>
        ) : cards.length ? (
          <p className="mt-6 text-[15px] text-muted">Nothing yet. Add a mark in Markups or an RFI in RFI.</p>
        ) : null}
      </div>
    </AppShell>
  );
}

/** Markups: the drawings as a tree, Block > Level > layers. Tap a layer to open it. */
export function MarkupsView({ nav, companyId, projectId, cards, tree: initialTree, canEdit, isAdmin }: HomeProps) {
  const [tree, setTree] = useState(initialTree);
  // Fresh data from the server (BUG-009) replaces the tree.
  const [given, setGiven] = useState(initialTree);
  if (given !== initialTree) {
    setGiven(initialTree);
    setTree(initialTree);
  }

  return (
    <AppShell nav={nav} companyId={companyId} projectId={projectId} active="markups" tree={initialTree} canEdit={canEdit} isAdmin={isAdmin}>
      <div className="flex w-full flex-col px-5 pb-16 lg:mx-auto lg:max-w-[760px] lg:px-10 lg:pt-9 lg:pb-12">
        <div className="mt-[22px] flex flex-wrap items-center gap-3.5 lg:mt-0">
          <h1 className="mr-auto text-[32px] font-extrabold tracking-[-0.8px] lg:text-[34px]">Markups</h1>
        </div>
        <p className="mt-1 text-[15px] text-muted">Open a folder, then tap a layer or a mark. Use a folder&apos;s dots for everything else.</p>

        {!cards.length && !tree.folders.length ? (
          <p className="mt-4 text-[15px] text-muted">{isAdmin ? "Use + Folder to make your first folder, like A1 or Drainage. Then use its dots to upload a drawing." : "No drawings on this project yet."}</p>
        ) : null}

        <div className="mt-4 rounded-[22px] border border-line-soft bg-cream p-2 lg:hidden">
          <DrawingTree projectId={projectId} tree={tree} onTree={setTree} canEdit={canEdit} isAdmin={isAdmin} roomy />
        </div>
        {cards.length || tree.folders.length ? (
          <div className="mt-6 hidden items-center gap-4 rounded-[22px] border border-line-soft bg-cream p-6 lg:flex">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#4B4FD6" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
              <path d="M15 18l-6-6 6-6" />
            </svg>
            <p className="text-base text-muted">
              <b className="font-bold text-ink">Your folders are on the left, under Markups.</b> Open one, then tap a layer or a mark. Use a folder&apos;s dots, then Manage, for its name, drawings and layers.
            </p>
          </div>
        ) : null}

      </div>
    </AppShell>
  );
}


/** A total on the Dashboard. Tap it to see what it counts. */
function Stat({ value, label, cls = "", href }: { value: number; label: string; cls?: string; href: string }) {
  return (
    <Link href={href} className="flex min-w-0 flex-col gap-0.5 rounded-[20px] border border-line-soft bg-cream px-3.5 py-3 text-ink no-underline hover:border-indigo hover:text-ink lg:gap-1 lg:rounded-[22px] lg:px-5 lg:py-[18px]">
      <span className={`truncate text-[26px] font-extrabold lg:text-[30px] ${cls}`}>{value}</span>
      <span className="truncate text-[13px] text-muted lg:text-sm">{label}</span>
    </Link>
  );
}
