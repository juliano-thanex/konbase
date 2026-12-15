"use client";

import { useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import type { Nav } from "@/lib/nav";
import { dayMonth } from "@/lib/marks";
import type { Tree } from "@/lib/tree";
import { DrawingTree } from "@/components/drawing-tree";

export type MarkupCard = { id: string; reference: string; layers: string[]; done: number; inProgress: number; previewUrl: string | null };
export type FeedItem = {
  id: string; name: string; done: boolean; pourDate: string | null; at: string;
  layerId: string; layerName: string; markupId: string; reference: string;
  photoUrl: string | null; photos: number; files: number;
};

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

type HomeProps = { nav: Nav; companyId: string; projectId: string; cards: MarkupCard[]; feed: FeedItem[]; tree: Tree; canEdit: boolean; isAdmin: boolean };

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
      <span className="text-[15px] text-muted">In Markups, make a folder for the location, like A1. Then use its dots to upload the drawing.</span>
    </Link>
  ) : (
    <p className="mt-6 text-[15px] text-muted">No drawings on this project yet.</p>
  );
}

/** Dashboard: totals and the latest marks across every drawing, newest first. */
export function DashboardView({ nav, companyId, projectId, cards, feed, tree, canEdit, isAdmin }: HomeProps) {
  const [more, setMore] = useState(false);
  const { markHref, statusPill, thumb, feedMeta } = useParts(projectId);
  const totals = cards.reduce((t, c) => ({ done: t.done + c.done, ip: t.ip + c.inProgress }), { done: 0, ip: 0 });
  const lastPour = feed.map((f) => f.pourDate).filter((d): d is string => !!d).sort().pop() ?? null;
  const where = (f: FeedItem) => (
    <span className="truncate text-[13px] text-muted"><b className="font-bold text-ink">{f.reference}</b> · {f.layerName}</span>
  );

  return (
    <AppShell nav={nav} companyId={companyId} projectId={projectId} active="dashboard" tree={tree} canEdit={canEdit} isAdmin={isAdmin}>
      <div className="flex w-full flex-col px-5 pb-16 lg:mx-auto lg:max-w-[1180px] lg:px-10 lg:pt-9 lg:pb-12">
        <h1 className="mt-[22px] text-[32px] font-extrabold tracking-[-0.8px] lg:mt-0 lg:text-[34px]">Dashboard</h1>

        {!cards.length ? <FirstDrawing projectId={projectId} canEdit={canEdit} /> : (
          <div className="mt-4 grid grid-cols-3 gap-2.5 lg:mt-6 lg:gap-3.5">
            <Stat value={String(totals.done)} label="Done" cls="text-green-dark" />
            <Stat value={String(totals.ip)} label="In progress" cls="text-[#B5560F]" />
            <Stat value={lastPour ? dayMonth(lastPour) : "None"} label="Last date" />
          </div>
        )}

        {feed.length ? (
          <section className="mt-6 lg:mt-9">
            <div className="flex items-baseline justify-between">
              <h2 className="text-[19px] font-extrabold lg:text-[22px]">Latest</h2>
              <span className="text-sm text-muted">Newest first</span>
            </div>
            <div className="mt-2.5 flex flex-col rounded-[22px] border border-line-soft bg-cream px-3.5 py-1 lg:hidden">
              {feed.slice(0, more ? feed.length : 6).map((f) => (
                <Link key={f.id} href={markHref(f)} className="flex items-center gap-3 border-b border-[#EEE9DF] py-3 text-ink no-underline last:border-b-0 hover:text-ink">
                  {thumb(f, "size-14 shrink-0 rounded-[14px]")}
                  <span className="flex min-w-0 grow flex-col gap-[3px]">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-[17px] font-extrabold">{f.name}</span>
                      {statusPill(f.done)}
                    </span>
                    {where(f)}
                    {feedMeta(f)}
                  </span>
                </Link>
              ))}
              {feed.length > 6 ? (
                <button type="button" onClick={() => setMore((m) => !m)} className="h-12 border-t border-[#EEE9DF] text-[15px] font-bold text-indigo">
                  {more ? "Show fewer" : "Show more"}
                </button>
              ) : null}
            </div>
            <div className="mt-3 hidden grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3.5 lg:grid">
              {feed.slice(0, more ? feed.length : 12).map((f) => (
                <Link key={f.id} href={markHref(f)} className="flex flex-col overflow-hidden rounded-[22px] border border-line-soft bg-cream text-ink no-underline hover:border-indigo hover:text-ink">
                  {thumb(f, "h-[120px] w-full")}
                  <span className="flex flex-col gap-1 p-3.5">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-[17px] font-extrabold">{f.name}</span>
                      {statusPill(f.done)}
                    </span>
                    {where(f)}
                    {feedMeta(f)}
                  </span>
                </Link>
              ))}
            </div>
            {feed.length > 12 ? (
              <button type="button" onClick={() => setMore((m) => !m)} className="mt-3 hidden h-11 rounded-full border-2 border-line bg-cream px-5 text-[15px] font-bold hover:border-indigo lg:inline-flex lg:items-center">
                {more ? "Show fewer" : "Show more"}
              </button>
            ) : null}
          </section>
        ) : cards.length ? (
          <p className="mt-6 text-[15px] text-muted">No marks yet. Open a drawing in Markups and add your first one.</p>
        ) : null}
      </div>
    </AppShell>
  );
}

/** Markups: the drawings as a tree, Block > Level > layers. Tap a layer to open it. */
export function MarkupsView({ nav, companyId, projectId, cards, tree: initialTree, canEdit, isAdmin }: HomeProps) {
  const [q, setQ] = useState("");
  const [tree, setTree] = useState(initialTree);
  const [topMenu, setTopMenu] = useState(false);
  const [topAdd, setTopAdd] = useState(false);

  return (
    <AppShell nav={nav} companyId={companyId} projectId={projectId} active="markups" tree={initialTree} canEdit={canEdit} isAdmin={isAdmin}>
      <div className="flex w-full flex-col px-5 pb-16 lg:mx-auto lg:max-w-[760px] lg:px-10 lg:pt-9 lg:pb-12">
        <div className="mt-[22px] flex flex-wrap items-center gap-3.5 lg:mt-0">
          <h1 className="mr-auto text-[32px] font-extrabold tracking-[-0.8px] lg:text-[34px]">Markups</h1>
          {canEdit ? (
            <button type="button" aria-label="More for Markups" aria-expanded={topMenu} onClick={() => setTopMenu((o) => !o)} className="flex size-12 items-center justify-center rounded-full border-2 border-line bg-white text-ink lg:hidden">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
            </button>
          ) : null}
        </div>
        {topMenu ? (
          <div className="mt-3 grid grid-cols-3 gap-1.5 lg:hidden">
            <button type="button" onClick={() => { setTopMenu(false); setTopAdd(true); }} aria-label="New top folder, like a block" className="flex h-[58px] flex-col items-center justify-center gap-1 rounded-2xl border-2 border-line bg-white text-[13px] font-bold text-ink">
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5zM12 11v6M9 14h6" /></svg>
              Folder
            </button>
          </div>
        ) : null}
        <p className="mt-1 text-[15px] text-muted">Open a location, then tap a layer. Use the dots for everything else.</p>

        {cards.length ? (
          <label className="mt-4 flex lg:hidden h-[52px] items-center gap-2.5 rounded-full border-2 border-line bg-white pr-1 pl-4 focus-within:border-indigo">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#5E5A52" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-4-4" />
            </svg>
            <input
              type="search"
              enterKeyHint="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-label="Search by block, level or location"
              placeholder="Search, like A1 level 7"
              className="min-w-0 grow bg-transparent text-base outline-none [&::-webkit-search-cancel-button]:hidden"
            />
            {q ? (
              <button type="button" onClick={() => setQ("")} aria-label="Clear search" className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-paper hover:text-ink">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden="true">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </button>
            ) : null}
          </label>
        ) : null}

        {!cards.length && !tree.folders.length ? (
          <p className="mt-4 text-[15px] text-muted">{canEdit ? "Use the dots to make your first folder, like A1 or Drainage. Then use its dots to upload a drawing." : "No drawings on this project yet."}</p>
        ) : null}

        <div className="mt-4 rounded-[22px] border border-line-soft bg-cream p-2 lg:hidden">
          <DrawingTree projectId={projectId} tree={tree} onTree={setTree} canEdit={canEdit} isAdmin={isAdmin} query={q} roomy topAdd={topAdd} onTopAddDone={() => setTopAdd(false)} />
        </div>
        {cards.length || tree.folders.length ? (
          <div className="mt-6 hidden items-center gap-4 rounded-[22px] border border-line-soft bg-cream p-6 lg:flex">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#4B4FD6" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
              <path d="M15 18l-6-6 6-6" />
            </svg>
            <p className="text-base text-muted">
              <b className="font-bold text-ink">Your locations are on the left, under Markups.</b> Open one and tap a layer. Use a location&apos;s dots to upload a drawing or manage its drawings and layers.
            </p>
          </div>
        ) : null}

      </div>
    </AppShell>
  );
}


function Stat({ value, label, cls = "" }: { value: string; label: string; cls?: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-[20px] border border-line-soft bg-cream px-3.5 py-3 lg:gap-1 lg:rounded-[22px] lg:px-5 lg:py-[18px]">
      <span className={`truncate text-[22px] font-extrabold lg:text-[30px] ${cls}`}>{value}</span>
      <span className="truncate text-[13px] text-muted lg:text-sm">{label}</span>
    </div>
  );
}
