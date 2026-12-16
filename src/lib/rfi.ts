/**
 * RFI tracker helpers. Status and days open are worked out from the dates, never stored.
 * "Today" is the UK date, so a phone abroad or a server in another zone agrees with site.
 */

export type RfiStatus = "overdue" | "open" | "closed";
export type RfiView = "all" | RfiStatus;
export type Priority = "high" | "medium" | "low";

export type RfiRow = {
  id: string;
  ref: string;
  subject: string;
  description: string | null;
  withParty: string | null;
  priority: Priority | null;
  issued: string; // yyyy-mm-dd
  required: string | null;
  closed: string | null;
  updateCount: number;
  latestBody: string | null;
  latestAt: string | null; // timestamp
};

export type RfiCounts = Record<RfiView, number>;

export const VIEWS: { id: RfiView; label: string; dot: string }[] = [
  { id: "all", label: "All", dot: "bg-indigo" },
  { id: "overdue", label: "Overdue", dot: "bg-[#B4372A]" },
  { id: "open", label: "Open", dot: "bg-orange" },
  { id: "closed", label: "Closed", dot: "bg-green" },
];

export const STATUS_LABEL: Record<RfiStatus, string> = { overdue: "Overdue", open: "Open", closed: "Closed" };
export const PRIORITY_LABEL: Record<Priority, string> = { high: "High", medium: "Medium", low: "Low" };

export const isView = (v: unknown): v is RfiView => v === "all" || v === "overdue" || v === "open" || v === "closed";

/** The UK date as yyyy-mm-dd, for a moment (default now). */
export function londonDay(at: Date | string = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));
}

/** Closed if it has a closed date. Overdue if not closed and past the required date (due today is still Open). */
export function rfiStatus(r: Pick<RfiRow, "closed" | "required">, today: string): RfiStatus {
  if (r.closed) return "closed";
  if (r.required && r.required < today) return "overdue";
  return "open";
}

const dayNumber = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86_400_000;

/** Days from the issue date to today, or to the closed date once closed. */
export function daysOpen(r: Pick<RfiRow, "issued" | "closed">, today: string): number {
  return Math.max(0, dayNumber(r.closed ?? today) - dayNumber(r.issued));
}

/** The Open view holds every RFI not closed, overdue ones included. */
export function inView(r: RfiRow, view: RfiView, today: string): boolean {
  const s = rfiStatus(r, today);
  return view === "all" || (view === "open" ? s !== "closed" : s === view);
}

export function rfiCounts(list: Pick<RfiRow, "closed" | "required">[], today: string): RfiCounts {
  const c: RfiCounts = { all: list.length, overdue: 0, open: 0, closed: 0 };
  for (const r of list) {
    const s = rfiStatus(r, today);
    if (s === "closed") c.closed++;
    else {
      c.open++;
      if (s === "overdue") c.overdue++;
    }
  }
  return c;
}

/** "5 May", with the year when it is not this year. */
export function fmtDay(d: string | null, today: string, withYear = false): string {
  if (!d) return "";
  const date = new Date(`${d}T12:00:00Z`);
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC", ...(withYear || d.slice(0, 4) !== today.slice(0, 4) ? { year: "numeric" } : {}) });
}

export type SortKey = "ref" | "subject" | "description" | "withParty" | "priority" | "issued" | "required" | "closed" | "days" | "status" | "note";
export type Sort = { key: SortKey; dir: 1 | -1 } | null;

const STATUS_RANK: Record<RfiStatus, number> = { overdue: 0, open: 1, closed: 2 };
const PRIORITY_RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2 };
const natural = (a: string, b: string) => a.localeCompare(b, "en-GB", { numeric: true, sensitivity: "base" });
const oldestFirst = (a: RfiRow, b: RfiRow) => a.issued.localeCompare(b.issued) || natural(a.ref, b.ref);

/**
 * Default order: overdue, then open, then closed, oldest first in each.
 * A chosen column sorts by that column; empty values always go last.
 */
export function sortRfis(list: RfiRow[], sort: Sort, today: string): RfiRow[] {
  if (!sort) return [...list].sort((a, b) => STATUS_RANK[rfiStatus(a, today)] - STATUS_RANK[rfiStatus(b, today)] || oldestFirst(a, b));
  const value = (r: RfiRow): string | number => {
    switch (sort.key) {
      case "days": return daysOpen(r, today);
      case "status": return STATUS_RANK[rfiStatus(r, today)];
      case "priority": return r.priority ? PRIORITY_RANK[r.priority] : "";
      case "note": return r.latestAt ?? "";
      default: return r[sort.key] ?? "";
    }
  };
  return [...list].sort((a, b) => {
    const x = value(a);
    const y = value(b);
    if (x === "" || y === "") return x === y ? oldestFirst(a, b) : x === "" ? 1 : -1;
    const c = typeof x === "number" && typeof y === "number" ? x - y : natural(String(x), String(y));
    return c * sort.dir || oldestFirst(a, b);
  });
}

/** Search words must all appear somewhere in the RFI. */
export function matches(r: RfiRow, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = [r.ref, r.subject, r.description, r.withParty, r.latestBody, r.priority].join(" ").toLowerCase();
  return words.every((w) => text.includes(w));
}

export const rfiHref = (projectId: string, view: RfiView = "all") => `/projects/${projectId}/rfi${view === "all" ? "" : `?view=${view}`}`;

/** Columns read for one RFI, the same from the list view and the table. */
export const RFI_COLUMNS = "id, ref, subject, description, with_party, priority, issued_on, required_on, closed_on";

type DbRfi = { id: string; ref: string; subject: string; description: string | null; with_party: string | null; priority: string | null; issued_on: string; required_on: string | null; closed_on: string | null; update_count?: number | null; latest_body?: string | null; latest_at?: string | null };

export function fromDb(r: DbRfi): RfiRow {
  return {
    id: r.id,
    ref: r.ref,
    subject: r.subject,
    description: r.description,
    withParty: r.with_party,
    priority: (r.priority as Priority | null) ?? null,
    issued: r.issued_on,
    required: r.required_on,
    closed: r.closed_on,
    updateCount: Number(r.update_count ?? 0),
    latestBody: r.latest_body ?? null,
    latestAt: r.latest_at ?? null,
  };
}

export type RfiPatch = Partial<Pick<RfiRow, "ref" | "subject" | "description" | "withParty" | "priority" | "issued" | "required" | "closed">>;

export function toDb(p: RfiPatch) {
  const out: Record<string, string | null> = {};
  if (p.ref !== undefined) out.ref = p.ref;
  if (p.subject !== undefined) out.subject = p.subject;
  if (p.description !== undefined) out.description = p.description || null;
  if (p.withParty !== undefined) out.with_party = p.withParty || null;
  if (p.priority !== undefined) out.priority = p.priority;
  if (p.issued !== undefined) out.issued_on = p.issued;
  if (p.required !== undefined) out.required_on = p.required || null;
  if (p.closed !== undefined) out.closed_on = p.closed || null;
  return out;
}

/**
 * The next ref: the series of the most recently issued RFI, one past the highest number in that series.
 * AC-025 was the last raised, so AC-026, even if older refs like RFI-105 have bigger numbers.
 */
export function nextRef(list: RfiRow[]): string {
  const latest = [...list].sort((a, b) => b.issued.localeCompare(a.issued) || natural(b.ref, a.ref)).find((r) => /\d+$/.test(r.ref));
  if (!latest) return "RFI-001";
  const head = latest.ref.match(/^(.*?)(\d+)$/)![1];
  let n = 0;
  let len = 1;
  for (const r of list) {
    const m = r.ref.match(/^(.*?)(\d+)$/);
    if (m && m[1].toLowerCase() === head.toLowerCase() && +m[2] >= n) {
      n = +m[2];
      len = m[2].length;
    }
  }
  const taken = new Set(list.map((r) => r.ref.trim().toLowerCase()));
  let ref = "";
  do ref = head + String(++n).padStart(len, "0");
  while (taken.has(ref.toLowerCase()));
  return ref;
}

/** yyyy-mm-dd plus some days. */
export function addDays(d: string, n: number): string {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

/** "Ref AC-003 is already used" style message for the unique ref rule, or null. */
export function refTaken(list: RfiRow[], ref: string, exceptId: string | null): string | null {
  const k = ref.trim().toLowerCase();
  return list.some((r) => r.id !== exceptId && r.ref.trim().toLowerCase() === k) ? `${ref.trim()} is already used` : null;
}
