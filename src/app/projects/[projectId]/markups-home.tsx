"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { ChevronRight, PlusIcon } from "@/components/ui";
import type { Nav } from "@/lib/nav";
import { dayMonth } from "@/lib/marks";

export type MarkupCard = { id: string; reference: string; layers: string[]; done: number; inProgress: number; previewUrl: string | null };
export type FeedItem = {
  id: string; name: string; done: boolean; pourDate: string | null; at: string;
  layerId: string; layerName: string; markupId: string; reference: string;
  photoUrl: string | null; photos: number; files: number;
};

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function MarkupsHome({ nav, companyId, projectId, cards, feed, canEdit }: { nav: Nav; companyId: string; projectId: string; cards: MarkupCard[]; feed: FeedItem[]; canEdit: boolean }) {
  const [q, setQ] = useState("");
  const [more, setMore] = useState(false);
  const query = q.trim().toLowerCase();
  const shownCards = useMemo(() => (query ? cards.filter((c) => c.reference.toLowerCase().includes(query)) : cards), [cards, query]);
  const shownFeed = useMemo(() => (query ? feed.filter((f) => f.reference.toLowerCase().includes(query)) : feed), [feed, query]);
  const feedLimit = more ? shownFeed.length : 4;

  const totals = cards.reduce((t, c) => ({ done: t.done + c.done, ip: t.ip + c.inProgress }), { done: 0, ip: 0 });
  const lastPour = feed.map((f) => f.pourDate).filter((d): d is string => !!d).sort().pop() ?? null;
  const addHref = `/projects/${projectId}/add-drawing`;
  const markHref = (f: FeedItem) => `/projects/${projectId}/markups/${f.markupId}?layer=${f.layerId}&mark=${f.id}`;

  const search = (
    <label className="flex h-12 items-center gap-2.5 rounded-full border-2 border-line bg-white px-4 focus-within:border-indigo lg:w-80">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#5E5A52" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-4-4" />
      </svg>
      <input value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search markups" placeholder="Search your references" className="min-w-0 grow bg-transparent text-base outline-none" />
    </label>
  );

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

  const empty = !cards.length;
  const noMatch = !empty && query && !shownCards.length;

  const addButton = canEdit ? (
    <Link href={addHref} className="flex h-12 shrink-0 items-center gap-2 rounded-full bg-indigo px-[18px] text-base font-bold text-white no-underline hover:bg-indigo-dark hover:text-white">
      <PlusIcon /> <span className="max-[359px]:sr-only">Add drawing</span>
    </Link>
  ) : null;

  return (
    <AppShell nav={nav} companyId={companyId} projectId={projectId} active="markups" phoneAction={addButton}>
        <div className="flex w-full flex-col px-5 lg:mx-auto lg:max-w-[1180px] lg:px-10 lg:pt-9">
          <div className="mt-[22px] flex flex-wrap items-center gap-3.5 lg:mt-0">
            <h1 className="mr-auto text-[32px] font-extrabold tracking-[-0.8px] lg:text-[34px]">Markups</h1>
            <div className="hidden lg:block">{search}</div>
            {canEdit ? (
              <Link href={addHref} className="hidden h-12 items-center gap-2 rounded-full bg-indigo px-5 text-base font-bold text-white no-underline hover:bg-indigo-dark hover:text-white lg:flex">
                <PlusIcon /> Add drawing
              </Link>
            ) : null}
          </div>
          <div className="mt-3.5 lg:hidden">{search}</div>

          {/* Desktop totals */}
          {!empty ? (
            <div className="mt-6 hidden flex-wrap gap-3.5 lg:flex">
              <Stat value={String(totals.done)} label="Marks done" cls="text-green-dark" />
              <Stat value={String(totals.ip)} label="In progress" cls="text-[#B5560F]" />
              <Stat value={lastPour ? dayMonth(lastPour) : "None yet"} label="Last pour marked" />
            </div>
          ) : null}

          {empty && !canEdit ? <p className="mt-6 text-[15px] text-muted">No drawings on this project yet.</p> : null}
          {empty && canEdit ? (
            <Link href={addHref} className="mt-6 flex flex-col items-center gap-2 rounded-card-lg border-2 border-dashed border-[#C9C2B2] bg-cream px-6 py-10 text-center text-ink no-underline hover:border-indigo hover:text-ink">
              <span className="text-lg font-extrabold">Add your first drawing</span>
              <span className="text-[15px] text-muted">Upload the PDF, pick the page and start marking progress.</span>
            </Link>
          ) : null}

          {/* Latest */}
          {shownFeed.length ? (
            <section className="mt-[18px] lg:mt-8">
              <div className="flex items-baseline justify-between">
                <h2 className="text-[19px] font-extrabold lg:text-[22px]">Latest</h2>
                <span className="text-sm text-muted">Newest first</span>
              </div>
              <div className="mt-2.5 flex flex-col rounded-[22px] border border-line-soft bg-cream px-3.5 py-1 lg:hidden">
                {shownFeed.slice(0, feedLimit).map((f) => (
                  <Link key={f.id} href={markHref(f)} className="flex items-center gap-3 border-b border-[#EEE9DF] py-3 text-ink no-underline last:border-b-0 hover:text-ink">
                    {thumb(f, "size-14 shrink-0 rounded-[14px]")}
                    <span className="flex min-w-0 grow flex-col gap-[3px]">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-[17px] font-extrabold">{f.name}</span>
                        {statusPill(f.done)}
                      </span>
                      <span className="truncate text-[13px] text-muted">{f.layerName} · {f.reference}</span>
                      {feedMeta(f)}
                    </span>
                  </Link>
                ))}
                {shownFeed.length > 4 ? (
                  <button type="button" onClick={() => setMore((m) => !m)} className="h-12 border-t border-[#EEE9DF] text-[15px] font-bold text-indigo">
                    {more ? "Show fewer" : "Show more"}
                  </button>
                ) : null}
              </div>
              <div className="mt-3 hidden grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-3.5 lg:grid">
                {shownFeed.slice(0, more ? shownFeed.length : 8).map((f) => (
                  <Link key={f.id} href={markHref(f)} className="flex flex-col overflow-hidden rounded-[22px] border border-line-soft bg-cream text-ink no-underline hover:border-indigo hover:text-ink">
                    {thumb(f, "h-[120px] w-full")}
                    <span className="flex flex-col gap-1 p-3.5">
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-[17px] font-extrabold">{f.name}</span>
                        {statusPill(f.done)}
                      </span>
                      <span className="truncate text-[13px] text-muted">{f.layerName} · {f.reference}</span>
                      {feedMeta(f)}
                    </span>
                  </Link>
                ))}
              </div>
              {shownFeed.length > 8 ? (
                <button type="button" onClick={() => setMore((m) => !m)} className="mt-3 hidden h-11 rounded-full border-2 border-line bg-cream px-5 text-[15px] font-bold hover:border-indigo lg:inline-flex lg:items-center">
                  {more ? "Show fewer" : "Show more"}
                </button>
              ) : null}
            </section>
          ) : null}

          {/* All markups */}
          {!empty ? (
            <section className="mt-[22px] pb-28 lg:mt-9 lg:pb-12">
              <h2 className="text-[19px] font-extrabold lg:text-[22px]">All markups</h2>
              {noMatch ? <p className="mt-2 text-[15px] text-muted">No references match &ldquo;{q.trim()}&rdquo;.</p> : null}
              <div className="mt-2.5 flex flex-col gap-2.5 lg:mt-3 lg:grid lg:grid-cols-[repeat(auto-fill,minmax(280px,1fr))] lg:gap-4">
                {shownCards.map((c) => (
                  <Link key={c.id} href={`/projects/${projectId}/markups/${c.id}`} className="flex items-center gap-3.5 rounded-[20px] border border-line-soft bg-cream px-3 py-2.5 text-ink no-underline hover:border-indigo hover:text-ink lg:flex-col lg:items-stretch lg:gap-3 lg:rounded-[22px] lg:p-3.5">
                    {preview(c, "size-[72px] shrink-0 rounded-[14px] lg:h-[150px] lg:w-full")}
                    <span className="flex min-w-0 grow flex-col gap-[3px]">
                      <span className="truncate text-[19px] font-extrabold">{c.reference}</span>
                      <span className="truncate text-sm text-muted">{c.layers.join(" · ")}</span>
                      {bar(c)}
                    </span>
                    <span className="lg:hidden">
                      <ChevronRight />
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}
        </div>
    </AppShell>
  );
}

function Stat({ value, label, cls = "" }: { value: string; label: string; cls?: string }) {
  return (
    <div className="flex min-w-[180px] flex-1 flex-col gap-1 rounded-[22px] border border-line-soft bg-cream px-5 py-[18px]">
      <span className={`text-[30px] font-extrabold ${cls}`}>{value}</span>
      <span className="text-sm text-muted">{label}</span>
    </div>
  );
}
