"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import type { Nav } from "@/lib/nav";
import type { Tree } from "@/lib/tree";
import { createClient } from "@/lib/supabase/client";
import { removeStoredFiles, rfiStoredPaths } from "@/lib/rfi-files";
import { NewRfi, RfiPanel } from "./rfi-panel";
import { D, Icon, StatusPill, btnPrimary, btnSecondary } from "./rfi-ui";
import { RfiReport } from "./rfi-report";
import {
  PRIORITY_LABEL,
  RFI_COLUMNS,
  VIEWS,
  daysOpen,
  fmtDay,
  inView,
  isView,
  londonDay,
  matches,
  rfiCounts,
  rfiHref,
  rfiStatus,
  sortRfis,
  fromDb,
  toDb,
  type RfiPatch,
  type RfiRow,
  type RfiStatus,
  type RfiView,
  type Sort,
  type SortKey,
} from "@/lib/rfi";

type Props = { nav: Nav; companyId: string; projectId: string; tree: Tree; rfis: RfiRow[]; people: Record<string, string>; me: string | null; canEdit: boolean; isAdmin: boolean };
const TINT: Record<RfiStatus, string> = {
  overdue: "bg-[#FDF0EE]",
  open: "bg-[#FFF8EF]",
  closed: "bg-[#F2F9F4]",
};
const HOVER: Record<RfiStatus, string> = {
  overdue: "hover:bg-[#FBE6E3]",
  open: "hover:bg-[#FDF0E0]",
  closed: "hover:bg-[#E6F3EA]",
};

/** Columns. Narrower screens drop the less important ones (container widths); Priority and With, added to the brief, go first. With an RFI open, only Ref, Subject, Days and Status. */
const COLS: { key: SortKey; label: string; cls: string }[] = [
  { key: "ref", label: "Ref", cls: "w-[92px]" },
  { key: "subject", label: "Subject", cls: "" },
  { key: "description", label: "Description", cls: "hidden @min-[1000px]:table-cell" },
  { key: "withParty", label: "With", cls: "w-[110px] hidden @min-[1320px]:table-cell" },
  { key: "priority", label: "Priority", cls: "w-[84px] hidden @min-[1180px]:table-cell" },
  { key: "issued", label: "Issued", cls: "w-[88px] hidden @min-[760px]:table-cell" },
  { key: "required", label: "Required", cls: "w-[92px] hidden @min-[620px]:table-cell" },
  { key: "closed", label: "Closed", cls: "w-[88px] hidden @min-[760px]:table-cell" },
  { key: "days", label: "Days", cls: "w-[62px]" },
  { key: "status", label: "Status", cls: "w-[96px]" },
  { key: "note", label: "Note", cls: "hidden @min-[760px]:table-cell" },
];

// The UK date, checked again when the tab comes back so a list left open overnight moves on a day.
const subscribeDay = (cb: () => void) => {
  document.addEventListener("visibilitychange", cb);
  return () => document.removeEventListener("visibilitychange", cb);
};

/** RFI: every RFI on the project in one list. Views from the side menu (or the chips on phones), search and sort. */
export function RfiList({ nav, companyId, projectId, tree, rfis: given, people, me, canEdit, isAdmin }: Props) {
  const today = useSyncExternalStore(subscribeDay, () => londonDay(), () => londonDay());
  const params = useSearchParams();
  const v = params.get("view");
  const view: RfiView = isView(v) ? v : "all";
  const openId = params.get("rfi");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>(null);
  const [sortOpen, setSortOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  // Changes show at once; fresh data from the server (BUG-009 refresh) replaces them.
  const [rfis, setRfis] = useState(given);
  const [seen, setSeen] = useState(given);
  if (seen !== given) {
    setSeen(given);
    setRfis(given);
  }
  const open = rfis.find((r) => r.id === openId) ?? null;
  const narrow = !!open || adding;
  // An empty Description column only takes room from Subject and Note (registers brought in from Excel often have none).
  const described = rfis.some((r) => r.description);
  const cols = narrow ? COLS.filter((c) => ["ref", "subject", "days", "status"].includes(c.key)) : COLS.filter((c) => c.key !== "description" || described);
  const withNames = [...new Set(rfis.map((r) => r.withParty).filter((w): w is string => !!w))].sort();

  const url = (x: RfiView, id: string | null) => {
    const base = rfiHref(projectId, x);
    return id ? `${base}${base.includes("?") ? "&" : "?"}rfi=${id}` : base;
  };
  const show = (id: string | null) => {
    setAdding(false);
    window.history.pushState(null, "", url(view, id));
  };
  useEffect(() => {
    if (openId) document.querySelector(`[data-row="${openId}"]`)?.scrollIntoView({ block: "nearest" });
  }, [openId]);

  const failure = (e: { code?: string; message?: string }) =>
    e.code === "23505" ? "That ref is already used" : e.code === "23514" ? "Check the dates: closed cannot be before issued" : e.code === "42501" ? "You cannot change RFIs on this project" : "Could not save. Check your signal and try again.";

  async function change(id: string, patch: RfiPatch): Promise<string | null> {
    const before = rfis.find((r) => r.id === id);
    if (!before) return null;
    setRfis((list) => list.map((r) => (r.id === id ? { ...r, ...patch } : r)));
    const { data, error } = await createClient().from("rfis").update(toDb(patch)).eq("id", id).select(RFI_COLUMNS).maybeSingle();
    if (error || !data) {
      setRfis((list) => list.map((r) => (r.id === id ? before : r)));
      return error ? failure(error) : "Could not save";
    }
    const fresh = fromDb(data);
    setRfis((list) => list.map((r) => (r.id === id ? { ...fresh, updateCount: r.updateCount, latestBody: r.latestBody, latestAt: r.latestAt } : r)));
    return null;
  }

  async function add(f: Parameters<Parameters<typeof NewRfi>[0]["onSave"]>[0]): Promise<string | null> {
    const { data, error } = await createClient()
      .from("rfis")
      .insert({ project_id: projectId, ...toDb(f) })
      .select(RFI_COLUMNS)
      .single();
    if (error || !data) return error ? failure(error) : "Could not save";
    const row = fromDb(data);
    setRfis((list) => [...list, row]);
    setAdding(false);
    window.history.pushState(null, "", url(inView(row, view, today) ? view : "all", row.id));
    return null;
  }

  async function remove(id: string): Promise<string | null> {
    // Read the stored attachments first; the rows go with the RFI, then the files are removed.
    const stored = await rfiStoredPaths(id);
    const { error, count } = await createClient().from("rfis").delete({ count: "exact" }).eq("id", id);
    if (error || !count) return error ? failure(error) : "Could not delete";
    await removeStoredFiles(stored);
    setRfis((list) => list.filter((r) => r.id !== id));
    show(null);
    return null;
  }

  const startAdding = () => {
    if (openId) window.history.pushState(null, "", url(view, null));
    setAdding(true);
  };

  const counts = rfiCounts(rfis, today);
  const shown = sortRfis(rfis.filter((r) => inView(r, view, today) && matches(r, query)), sort, today);
  const label = VIEWS.find((x) => x.id === view)!.label;
  const pick = (key: SortKey) => setSort((s) => (s?.key !== key ? { key, dir: 1 } : s.dir === 1 ? { key, dir: -1 } : null));
  const go = (x: RfiView) => window.history.pushState(null, "", url(x, openId));
  const [reporting, setReporting] = useState(false);
  const company = nav.companies.find((c) => c.id === companyId);
  const projectName = company?.projects.find((p) => p.id === projectId)?.name ?? "Project";

  return (
    <AppShell nav={nav} companyId={companyId} projectId={projectId} active="rfi" tree={tree} canEdit={canEdit} isAdmin={isAdmin} rfiCounts={counts}>
      <div className="flex grow">
      <div className="@container flex min-w-0 grow flex-col px-5 pb-28 lg:px-7 lg:pt-7 lg:pb-10">
        <div className="mt-[22px] flex flex-wrap items-center gap-x-3 gap-y-3.5 lg:mt-0">
          <h1 className="mr-auto text-[32px] leading-tight font-extrabold tracking-[-0.8px] lg:text-[34px]">
            RFI <span className="font-semibold text-muted">{label}</span>
          </h1>
          {rfis.length ? (
            <label className="relative order-last w-full @min-[760px]:order-none @min-[760px]:w-[260px]">
              <span className="sr-only">Search</span>
              <span className="pointer-events-none absolute top-1/2 left-4 -translate-y-1/2 text-muted">
                <Icon d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4" />
              </span>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search"
                className="h-12 w-full rounded-full border-2 border-line bg-white pr-4 pl-11 text-base text-ink outline-none placeholder:text-[#77726a] focus:border-indigo"
              />
            </label>
          ) : null}
          {rfis.length ? (
            <button type="button" onClick={() => setReporting(true)} className={`${btnSecondary} h-12`}>
              <Icon d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h6" /> Report
            </button>
          ) : null}
          {canEdit ? (
            <button
              type="button"
              onClick={startAdding}
              className={`${btnPrimary} fixed right-5 bottom-[max(env(safe-area-inset-bottom),20px)] z-30 h-btn px-6 text-base shadow-[0_8px_24px_rgba(26,25,23,0.28)] lg:static lg:z-auto lg:h-12 lg:px-5 lg:text-[15px] lg:shadow-none`}
            >
              <Icon d={D.plus} w={2.6} /> RFI
            </button>
          ) : null}
        </div>

        {/* Phones: the views as chips with their counts */}
        <div className="mt-3.5 -mx-5 flex gap-1 overflow-x-auto px-5 [scrollbar-width:none] lg:hidden">
          {VIEWS.map((x) => (
            <button
              key={x.id}
              type="button"
              onClick={() => go(x.id)}
              aria-pressed={x.id === view}
              className={`flex h-11 grow items-center justify-center gap-1 rounded-full border-2 px-2.5 text-[14px] font-bold whitespace-nowrap ${x.id === view ? "border-indigo bg-indigo text-white" : "border-line bg-cream text-ink"}`}
            >
              {x.label} <span className={`text-[13px] tabular-nums ${x.id === view ? "text-white/85" : "text-muted"}`}>{counts[x.id]}</span>
            </button>
          ))}
        </div>

        {!rfis.length ? (
          <div className="mt-6 flex flex-col items-center gap-2 rounded-card-lg border-2 border-dashed border-[#C9C2B2] bg-cream px-6 py-16 text-center">
            <span className="text-lg font-extrabold">No RFIs yet</span>
            {canEdit ? <span className="text-[15px] text-muted">Use + RFI to add the first one.</span> : null}
          </div>
        ) : !shown.length ? (
          <p className="mt-6 rounded-card-lg border border-line-soft bg-cream px-6 py-12 text-center text-[17px] font-bold text-muted">
            {query ? "Nothing found" : `None ${label.toLowerCase()}`}
          </p>
        ) : (
          <>
            {/* Desktop: a table, sort by any column */}
            <div className="mt-5 hidden overflow-hidden rounded-[22px] border border-line-soft bg-cream lg:block">
              <table className="w-full table-fixed border-collapse text-left">
                <thead>
                  <tr className="border-b border-line">
                    {cols.map((c) => {
                      const on = sort?.key === c.key;
                      return (
                        <th key={c.key} scope="col" aria-sort={on ? (sort.dir === 1 ? "ascending" : "descending") : undefined} className={`${c.cls} p-0 first:pl-2`}>
                          <button type="button" onClick={() => pick(c.key)} className={`flex h-11 w-full items-center gap-1 px-2 text-[13px] font-extrabold ${on ? "text-indigo" : "text-muted hover:text-ink"}`}>
                            {c.label}
                            {on ? <Arrow up={sort.dir === 1} /> : null}
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((r) => {
                    const s = rfiStatus(r, today);
                    const td = (key: SortKey) => `${COLS.find((c) => c.key === key)!.cls} px-2 py-3 align-top text-[14px] leading-[1.4]`;
                    const has = (key: SortKey) => cols.some((c) => c.key === key);
                    return (
                      <tr
                        key={r.id}
                        data-row={r.id}
                        onClick={() => show(r.id)}
                        className={`cursor-pointer border-b border-line-soft last:border-b-0 ${TINT[s]} ${HOVER[s]} ${r.id === openId ? "outline-2 -outline-offset-2 outline-indigo" : ""}`}
                      >
                        <td className={`${td("ref")} !pl-4 font-extrabold break-words`}>
                          <button type="button" className="text-left font-extrabold text-ink" aria-label={`Open ${r.ref}`}>{r.ref}</button>
                        </td>
                        <td className={td("subject")}>
                          <span className="line-clamp-2 font-bold">{r.subject}</span>
                          {r.description && !narrow ? <span className="mt-0.5 line-clamp-1 text-[13px] text-muted @min-[1000px]:hidden">{r.description}</span> : null}
                        </td>
                        {has("description") ? (
                          <td className={`${td("description")} text-muted`}>
                            <span className="line-clamp-2">{r.description}</span>
                          </td>
                        ) : null}
                        {has("withParty") ? <td className={`${td("withParty")} break-words`}>{r.withParty}</td> : null}
                        {has("priority") ? <td className={td("priority")}>{r.priority ? <PriorityTag p={r.priority} /> : null}</td> : null}
                        {has("issued") ? <td className={`${td("issued")} whitespace-nowrap`}>{fmtDay(r.issued, today)}</td> : null}
                        {has("required") ? <td className={`${td("required")} whitespace-nowrap ${s === "overdue" ? "font-bold text-[#A02E22]" : ""}`}>{fmtDay(r.required, today)}</td> : null}
                        {has("closed") ? <td className={`${td("closed")} whitespace-nowrap`}>{fmtDay(r.closed, today)}</td> : null}
                        <td className={`${td("days")} font-bold tabular-nums`}>{daysOpen(r, today)}</td>
                        <td className={`${td("status")} ${narrow ? "!pr-4" : ""}`}><StatusPill s={s} /></td>
                        {has("note") ? <td className={`${td("note")} !pr-4 text-muted`}><Note r={r} today={today} /></td> : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Phones: cards, with sort under a button */}
            <div className="mt-3 flex items-center justify-between lg:hidden">
              <button type="button" onClick={() => setSortOpen((o) => !o)} aria-expanded={sortOpen} className="flex h-11 items-center gap-1.5 text-[15px] font-bold text-indigo">
                <Icon d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4" size={18} /> {sort ? COLS.find((c) => c.key === sort.key)!.label : "Sort"}
                {sort ? <Arrow up={sort.dir === 1} /> : null}
              </button>
              <span className="text-sm text-muted">{shown.length === 1 ? "1 RFI" : `${shown.length} RFIs`}</span>
            </div>
            {sortOpen ? (
              <div className="mb-3 grid grid-cols-3 gap-2 lg:hidden">
                {COLS.map((c) => (
                  <button key={c.key} type="button" onClick={() => pick(c.key)} className={`flex h-11 items-center justify-center gap-1 rounded-full border-2 text-sm font-bold ${sort?.key === c.key ? "border-indigo bg-indigo text-white" : "border-line bg-cream"}`}>
                    {c.label}
                    {sort?.key === c.key ? <Arrow up={sort.dir === 1} /> : null}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="flex flex-col gap-2.5 lg:hidden">
              {shown.map((r) => {
                const s = rfiStatus(r, today);
                return (
                  <button key={r.id} type="button" data-row={r.id} onClick={() => show(r.id)} className={`flex flex-col gap-1.5 rounded-[20px] border border-line-soft p-4 text-left ${TINT[s]} ${HOVER[s]}`}>
                    <span className="flex items-center gap-2">
                      <span className="text-[15px] font-extrabold">{r.ref}</span>
                      <StatusPill s={s} />
                      {r.priority ? <PriorityTag p={r.priority} /> : null}
                      <span className="ml-auto text-[14px] font-bold whitespace-nowrap tabular-nums">{daysOpen(r, today)} days</span>
                    </span>
                    <span className="text-[17px] leading-snug font-bold">{r.subject}</span>
                    <span className="text-[14px] text-muted">
                      Issued {fmtDay(r.issued, today)}
                      {r.closed ? <> · Closed {fmtDay(r.closed, today)}</> : r.required ? <> · <span className={s === "overdue" ? "font-bold text-[#A02E22]" : ""}>Required {fmtDay(r.required, today)}</span></> : null}
                      {r.withParty ? <> · With {r.withParty}</> : null}
                    </span>
                    {r.latestBody !== null ? (
                      <span className="mt-0.5 border-t border-line pt-2 text-[14px] leading-snug text-muted"><Note r={r} today={today} /></span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
      {adding ? (
        <NewRfi rfis={rfis} today={today} withNames={withNames} onSave={add} onCancel={() => setAdding(false)} />
      ) : open ? (
        <RfiPanel
          key={open.id}
          projectId={projectId}
          me={me}
          onPosted={({ body, at, count }) => setRfis((list) => list.map((x) => (x.id === open.id ? { ...x, latestBody: body, latestAt: at, updateCount: count } : x)))}
          r={open}
          rfis={rfis}
          today={today}
          people={people}
          withNames={withNames}
          canEdit={canEdit}
          isAdmin={isAdmin}
          onChange={(patch) => change(open.id, patch)}
          onDelete={() => remove(open.id)}
          onClose={() => show(null)}
        />
      ) : null}
      </div>
      {reporting ? (
        <RfiReport company={company?.name ?? ""} project={projectName} rfis={rfis} people={people} today={today} start={view} onClose={() => setReporting(false)} />
      ) : null}
    </AppShell>
  );
}

function PriorityTag({ p }: { p: NonNullable<RfiRow["priority"]> }) {
  const cls = p === "high" ? "border-[#E8B4AD] text-[#A02E22]" : p === "medium" ? "border-[#F0C9A6] text-orange-dark" : "border-line text-muted";
  return <span className={`inline-flex h-6 shrink-0 items-center rounded-full border bg-white px-2 text-xs font-bold whitespace-nowrap ${cls}`}>{PRIORITY_LABEL[p]}</span>;
}

/** The latest update: its date in bold, then the text, cut to two lines. */
function Note({ r, today }: { r: RfiRow; today: string }) {
  if (!r.latestAt) return null;
  const text = r.latestBody?.trim() || "Files added";
  return (
    <span className="line-clamp-2 break-words">
      <b className="font-bold text-ink">{fmtDay(londonDay(r.latestAt), today)}</b> {text}
    </span>
  );
}

function Arrow({ up }: { up: boolean }) {
  return <Icon d={up ? "M12 19V5M6 11l6-6 6 6" : "M12 5v14M6 13l6 6 6-6"} size={14} w={3} />;
}
