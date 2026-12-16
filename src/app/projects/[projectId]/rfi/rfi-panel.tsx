"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import { DateField } from "../markups/[markupId]/date-field";
import {
  PRIORITY_LABEL,
  STATUS_LABEL,
  addDays,
  daysOpen,
  nextRef,
  refTaken,
  rfiStatus,
  type Priority,
  type RfiPatch,
  type RfiRow,
  type RfiStatus,
} from "@/lib/rfi";

export const btnPrimary = "flex h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-indigo px-5 text-[15px] font-bold text-white hover:bg-indigo-dark disabled:opacity-45";
export const btnSecondary = "flex h-12 shrink-0 items-center justify-center gap-2 rounded-full border-2 border-line bg-white px-5 text-[15px] font-bold text-ink hover:border-indigo disabled:opacity-45";
const btnRound = "flex size-11 shrink-0 items-center justify-center rounded-full border-2 border-line bg-white text-ink hover:border-indigo";
const field = "w-full border-2 border-line bg-white px-4 text-base text-ink outline-none placeholder:text-[#77726a] focus:border-indigo";

export const PILL: Record<RfiStatus, string> = {
  overdue: "bg-[#B4372A] text-white",
  open: "bg-orange-tint text-orange-dark",
  closed: "bg-green-tint text-green-dark",
};

export function StatusPill({ s }: { s: RfiStatus }) {
  return <span className={`inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-xs font-extrabold whitespace-nowrap ${PILL[s]}`}>{STATUS_LABEL[s]}</span>;
}

export function Icon({ d, size = 20, w = 2.2 }: { d: string; size?: number; w?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d={d} />
    </svg>
  );
}

export const D = {
  x: "M6 6l12 12M18 6 6 18",
  back: "m15 6-6 6 6 6",
  tick: "M5 12l5 5L20 7",
  reopen: "M4 12a8 8 0 1 0 2.3-5.7M4 4v4h4",
  plus: "M12 5v14M5 12h14",
  bin: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
};

/** The side panel: beside the list on wide screens (over it between 1024 and 1280), the whole screen on phones. */
function Panel({ label, children }: { label: string; children: ReactNode }) {
  return (
    <aside
      aria-label={label}
      className="fixed inset-0 z-40 overflow-y-auto bg-paper px-4 pb-10 lg:sticky lg:inset-auto lg:top-[72px] lg:z-20 lg:h-[calc(100dvh-72px)] lg:w-[480px] lg:shrink-0 lg:border-l lg:border-line-soft lg:px-5 lg:max-xl:!fixed lg:max-xl:!top-[72px] lg:max-xl:!right-0 lg:max-xl:!bottom-0 lg:max-xl:shadow-[-16px_0_40px_rgba(26,25,23,0.16)]"
    >
      {children}
    </aside>
  );
}

/** Escape closes the panel, unless a calendar or menu is open (they close themselves first). */
function useEscape(fn: () => void) {
  const cb = useRef(fn);
  useEffect(() => {
    cb.current = fn;
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      cb.current();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
}

/** Text that turns into a box when clicked. Enter or clicking away saves, Escape cancels. */
function EditText({
  value,
  label,
  cls,
  multi,
  required,
  check,
  onSave,
  disabled,
  list,
}: {
  value: string;
  label: string;
  cls: string;
  multi?: boolean;
  required?: boolean;
  check?: (v: string) => string | null;
  onSave: (v: string) => Promise<string | null>;
  disabled?: boolean;
  list?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const done = useRef(false);
  if (draft === null) {
    if (disabled) return value ? <p className={`whitespace-pre-wrap ${cls}`}>{value}</p> : null;
    return (
      <button
        type="button"
        aria-label={`Edit ${label}: ${value || "empty"}`}
        onClick={() => {
          done.current = false;
          setError(null);
          setDraft(value);
        }}
        className={`-mx-2 block min-h-11 w-[calc(100%+16px)] rounded-xl px-2 py-1 text-left break-words whitespace-pre-wrap hover:bg-paper ${cls} ${value ? "" : "!text-[15px] !font-bold text-indigo"}`}
      >
        {value || `+ ${label}`}
      </button>
    );
  }
  const save = async () => {
    if (done.current) return;
    const v = draft.trim();
    if (v === value) return setDraft(null);
    const problem = !v && required ? "Cannot be empty" : check?.(v) ?? null;
    if (problem) return setError(problem);
    done.current = true;
    const failed = await onSave(v);
    if (failed) {
      done.current = false;
      return setError(failed);
    }
    setDraft(null);
  };
  const props = {
    autoFocus: true,
    "aria-label": label,
    value: draft,
    onBlur: save,
    onChange: (e: { target: { value: string } }) => {
      setError(null);
      setDraft(e.target.value);
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (e.key === "Escape") {
        e.preventDefault();
        done.current = true;
        setDraft(null);
      }
      if (e.key === "Enter" && (!multi || e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        void save();
      }
    },
    className: `-mx-2 w-[calc(100%+16px)] rounded-xl border-2 border-indigo bg-white px-1.5 py-1 outline-none ${cls}`,
  };
  return (
    <>
      {multi ? <textarea rows={4} {...props} /> : <input {...props} list={list} />}
      {error ? <p role="alert" className="mt-1 text-sm font-bold text-[#A02E22]">{error}</p> : null}
    </>
  );
}

/** High, Medium, Low as one switch. Tapping the chosen one again clears it. */
function PriorityPick({ value, onPick, disabled }: { value: Priority | null; onPick: (p: Priority | null) => void; disabled?: boolean }) {
  return (
    <div role="group" aria-label="Priority" className="grid grid-cols-3 rounded-full bg-[#ECE7DC] p-1">
      {(["high", "medium", "low"] as Priority[]).map((p) => (
        <button
          key={p}
          type="button"
          disabled={disabled}
          aria-pressed={p === value}
          onClick={() => onPick(p === value ? null : p)}
          className={`h-11 rounded-full px-2 text-[15px] font-bold ${p === value ? "bg-white text-ink shadow-[0_1px_4px_rgba(26,25,23,0.14)]" : "text-muted enabled:hover:text-ink"}`}
        >
          {PRIORITY_LABEL[p]}
        </button>
      ))}
    </div>
  );
}

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[13px] text-muted">{label}</p>
      {children}
    </div>
  );
}

type Update = { id: string; number: number; body: string; editedAt: string | null; by: string | null; at: string };

const when = (at: string) => {
  const d = new Date(at);
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" })}, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" })}`;
};

/** One open RFI: its details (click any to edit), Close or Reopen, then the updates. */
export function RfiPanel({
  r,
  rfis,
  today,
  people,
  withNames,
  canEdit,
  isAdmin,
  onChange,
  onDelete,
  onClose,
}: {
  r: RfiRow;
  rfis: RfiRow[];
  today: string;
  people: Record<string, string>;
  withNames: string[];
  canEdit: boolean;
  isAdmin: boolean;
  onChange: (patch: RfiPatch) => Promise<string | null>;
  onDelete: () => Promise<string | null>;
  onClose: () => void;
}) {
  const s = rfiStatus(r, today);
  const days = daysOpen(r, today);
  const [updates, setUpdates] = useState<Update[] | null>(null);
  const [earlier, setEarlier] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  useEscape(onClose);

  useEffect(() => {
    let gone = false;
    createClient()
      .from("rfi_updates")
      .select("id, number, body, edited_at, created_by, created_at")
      .eq("rfi_id", r.id)
      .order("number", { ascending: false })
      .then(({ data }) => {
        if (gone) return;
        setUpdates((data ?? []).map((u) => ({ id: u.id, number: u.number, body: u.body, editedAt: u.edited_at, by: u.created_by, at: u.created_at })));
      });
    return () => {
      gone = true;
      setUpdates(null);
      setEarlier(false);
      setConfirm(false);
      setProblem(null);
    };
  }, [r.id]);

  const change = async (patch: RfiPatch) => {
    setProblem(null);
    const failed = await onChange(patch);
    if (failed) setProblem(failed);
    return failed;
  };
  const update = (u: Update) => (
    <li key={u.id} className="rounded-[20px] border border-line-soft bg-cream p-4 shadow-[0_1px_2px_rgba(26,25,23,0.04)]">
      <div className="flex min-h-7 items-center gap-2 text-[13px]">
        <span aria-label={`Update ${u.number}`} className="flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full bg-indigo-tint px-1.5 text-[13px] font-extrabold text-indigo-dark tabular-nums">
          {u.number}
        </span>
        <span className="min-w-0">
          <b className="text-[14px] font-extrabold">{(u.by && people[u.by]) || "Someone"}</b>{" "}
          <span className="text-muted">{when(u.at)}{u.editedAt ? " · edited" : ""}</span>
        </span>
      </div>
      {u.body ? <p className="mt-1 text-[15px] leading-[1.5] break-words whitespace-pre-wrap">{u.body}</p> : null}
    </li>
  );

  return (
    <Panel label={r.ref}>
      <div className="sticky top-0 z-20 -mx-1 flex items-center gap-3 bg-paper px-1 pt-[max(env(safe-area-inset-top),14px)] pb-3">
        <button type="button" aria-label="Back to the list" onClick={onClose} className={btnRound}>
          <span className="lg:hidden"><Icon d={D.back} /></span>
          <span className="hidden lg:block"><Icon d={D.x} /></span>
        </button>
        <StatusPill s={s} />
        <span className="text-[15px] font-bold whitespace-nowrap">{days} {days === 1 ? "day" : "days"}</span>
        <span className="grow" />
        {canEdit ? (
          r.closed ? (
            <button type="button" onClick={() => change({ closed: null })} className={btnSecondary}>
              <Icon d={D.reopen} /> Reopen
            </button>
          ) : (
            <button type="button" onClick={() => change({ closed: today < r.issued ? r.issued : today })} className={`${btnPrimary} !bg-green-dark hover:!bg-[#17603a]`}>
              <Icon d={D.tick} w={2.8} /> Close
            </button>
          )
        ) : null}
      </div>

      {problem ? <p role="alert" className="mb-3 rounded-2xl bg-[#FDF0EE] px-4 py-3 text-[15px] font-bold text-[#A02E22]">{problem}</p> : null}

      <section className="rounded-[22px] border border-line-soft bg-cream p-4">
        <EditText label="Ref" value={r.ref} required disabled={!canEdit} check={(v) => refTaken(rfis, v, r.id)} onSave={(v) => change({ ref: v })} cls="text-[15px] font-extrabold text-indigo-dark" />
        <EditText label="Subject" value={r.subject} required disabled={!canEdit} onSave={(v) => change({ subject: v })} cls="text-[22px] leading-tight font-extrabold tracking-[-0.4px]" />
        <div className="mt-2.5 grid grid-cols-3 gap-3 border-y border-line-soft py-2.5">
          <Labelled label="Issued">
            {canEdit ? (
              <DateField plain label="Issued" value={r.issued} clear={false} max={r.closed ?? today} onChange={(v) => change({ issued: v })} />
            ) : <p className="min-h-11 py-2.5 text-[15px] font-bold">{fmt(r.issued)}</p>}
          </Labelled>
          <Labelled label="Required">
            {canEdit ? (
              <DateField
                plain
                label="Required"
                value={r.required ?? ""}
                min={r.issued}
                quick={[{ v: addDays(r.issued, 7), l: "7 days" }, { v: addDays(r.issued, 14), l: "14 days" }]}
                onChange={(v) => change({ required: v || null })}
              />
            ) : <p className="min-h-11 py-2.5 text-[15px] font-bold">{fmt(r.required) || "None"}</p>}
          </Labelled>
          {r.closed ? (
            <Labelled label="Closed">
              {canEdit ? (
                <DateField plain label="Closed" value={r.closed} clear={false} min={r.issued} max={today} onChange={(v) => change({ closed: v })} />
              ) : <p className="min-h-11 py-2.5 text-[15px] font-bold">{fmt(r.closed)}</p>}
            </Labelled>
          ) : null}
        </div>
        <div className="mt-2 grid grid-cols-[1fr_auto] items-start gap-3">
          <Labelled label="With">
            <EditText label="With" value={r.withParty ?? ""} disabled={!canEdit} list="rfi-with-names" onSave={(v) => change({ withParty: v || null })} cls="text-[15px] font-bold" />
          </Labelled>
        </div>
        <datalist id="rfi-with-names">
          {withNames.map((n) => <option key={n} value={n} />)}
        </datalist>
        <div className="mt-2">
          <p className="mb-1 text-[13px] text-muted">Priority</p>
          {canEdit ? <PriorityPick value={r.priority} onPick={(p) => change({ priority: p })} /> : <p className="text-[15px] font-bold">{r.priority ? PRIORITY_LABEL[r.priority] : "None"}</p>}
        </div>
        <div className="mt-3 border-t border-line-soft pt-2">
          <EditText multi label="Description" value={r.description ?? ""} disabled={!canEdit} onSave={(v) => change({ description: v || null })} cls="text-[15px] leading-[1.5]" />
        </div>
      </section>

      <section aria-label="Updates" className="mt-4">
        <h2 className="mb-2 px-1 text-[17px] font-extrabold">Updates</h2>
        {updates === null ? (
          <div className="h-24 animate-pulse rounded-[20px] bg-cream" />
        ) : updates.length ? (
          <>
            <ol className="flex flex-col gap-2.5">{update(updates[0])}</ol>
            {updates.length > 1 ? (
              <button type="button" onClick={() => setEarlier((x) => !x)} aria-expanded={earlier} className="my-1 flex h-11 items-center gap-2 rounded-full px-3 text-[15px] font-bold text-indigo hover:bg-cream">
                <span className={`transition-transform ${earlier ? "rotate-90" : ""}`}><Icon d="m9 6 6 6-6 6" size={18} w={2.6} /></span>
                Earlier
                <span className="rounded-full bg-[#ECE7DC] px-2 py-0.5 text-xs font-extrabold text-muted tabular-nums">{updates.length - 1}</span>
              </button>
            ) : null}
            {earlier ? <ol className="flex flex-col gap-2.5">{updates.slice(1).map(update)}</ol> : null}
          </>
        ) : (
          <p className="py-6 text-center text-[15px] text-muted">No updates yet</p>
        )}
      </section>

      {isAdmin ? (
        <div className="mt-8 border-t border-line-soft pt-4">
          {confirm ? (
            <div className="rounded-[20px] border border-[#E8B4AD] bg-[#FDF0EE] p-4">
              <p className="text-[15px] font-bold">Delete {r.ref} and all its updates? This cannot be undone.</p>
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={() => setConfirm(false)} className={btnSecondary}>Cancel</button>
                <button
                  type="button"
                  onClick={async () => {
                    const failed = await onDelete();
                    if (failed) {
                      setConfirm(false);
                      setProblem(failed);
                    }
                  }}
                  className={`${btnPrimary} !bg-[#B4372A] hover:!bg-[#8F2A20]`}
                >
                  <Icon d={D.bin} /> Delete
                </button>
              </div>
            </div>
          ) : (
            <button type="button" onClick={() => setConfirm(true)} className="flex h-11 items-center gap-2 rounded-full px-3 text-[15px] font-bold text-[#A02E22] hover:bg-cream">
              <Icon d={D.bin} /> Delete RFI
            </button>
          )}
        </div>
      ) : null}
    </Panel>
  );
}

const fmt = (d: string | null) => (d ? new Date(`${d}T12:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "");

/** + RFI: only Ref, Subject and Issued are needed. The next ref is suggested, Issued starts on today. */
export function NewRfi({
  rfis,
  today,
  withNames,
  onSave,
  onCancel,
}: {
  rfis: RfiRow[];
  today: string;
  withNames: string[];
  onSave: (r: { ref: string; subject: string; issued: string; required: string | null; withParty: string | null; priority: Priority | null; description: string | null }) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [f, setF] = useState(() => ({ ref: nextRef(rfis), subject: "", issued: today, required: "", withParty: "", priority: null as Priority | null, description: "" }));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  useEscape(onCancel);
  const refProblem = !f.ref.trim() ? "Needed" : refTaken(rfis, f.ref, null);
  const subjectProblem = !f.subject.trim() ? "Needed" : null;
  const row = (label: string, el: ReactNode, error?: string | null) => (
    <div className="mt-4">
      <p className="mb-1.5 flex justify-between px-1 text-[14px] font-bold">
        <span>{label}</span>
        {error ? <span role="alert" className="text-[#A02E22]">{error}</span> : null}
      </p>
      {el}
    </div>
  );

  return (
    <Panel label="New RFI">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setTried(true);
          if (refProblem || subjectProblem || busy) return;
          setBusy(true);
          setProblem(null);
          const failed = await onSave({
            ref: f.ref.trim(),
            subject: f.subject.trim(),
            issued: f.issued,
            required: f.required || null,
            withParty: f.withParty.trim() || null,
            priority: f.priority,
            description: f.description.trim() || null,
          });
          setBusy(false);
          if (failed) setProblem(failed);
        }}
      >
        <div className="sticky top-0 z-20 -mx-1 flex items-center gap-3 bg-paper px-1 pt-[max(env(safe-area-inset-top),14px)] pb-3">
          <button type="button" aria-label="Cancel" onClick={onCancel} className={btnRound}>
            <Icon d={D.x} />
          </button>
          <h2 className="grow text-[22px] font-extrabold tracking-[-0.4px]">New RFI</h2>
          <button type="submit" disabled={busy} className={btnPrimary}>
            <Icon d={D.tick} w={2.8} /> Save
          </button>
        </div>
        {problem ? <p role="alert" className="mb-3 rounded-2xl bg-[#FDF0EE] px-4 py-3 text-[15px] font-bold text-[#A02E22]">{problem}</p> : null}
        <section className="rounded-[22px] border border-line-soft bg-cream p-4 pt-0.5">
          {row("Ref", <input aria-label="Ref" value={f.ref} onChange={(e) => set({ ref: e.target.value })} maxLength={30} className={`${field} h-[54px] rounded-full font-bold`} />, refProblem === "Needed" && !tried ? null : refProblem)}
          {row("Subject", <input autoFocus aria-label="Subject" value={f.subject} onChange={(e) => set({ subject: e.target.value })} maxLength={200} className={`${field} h-[54px] rounded-full font-bold`} />, tried ? subjectProblem : null)}
          {row("Issued", <DateField label="Issued" value={f.issued} clear={false} max={today} onChange={(v) => set({ issued: v, required: f.required && f.required < v ? "" : f.required })} />)}
          <div className="mt-6 border-t border-line-soft" />
          {row(
            "Required",
            <DateField label="Required" value={f.required} min={f.issued} quick={[{ v: addDays(f.issued, 7), l: "7 days" }, { v: addDays(f.issued, 14), l: "14 days" }]} onChange={(v) => set({ required: v })} />,
          )}
          {row("With", <input aria-label="With" list="rfi-new-with" value={f.withParty} onChange={(e) => set({ withParty: e.target.value })} maxLength={60} placeholder="Who owes the answer" className={`${field} h-[54px] rounded-full`} />)}
          <datalist id="rfi-new-with">
            {withNames.map((n) => <option key={n} value={n} />)}
          </datalist>
          {row("Priority", <PriorityPick value={f.priority} onPick={(p) => set({ priority: p })} />)}
          {row("Description", <textarea aria-label="Description" rows={4} value={f.description} maxLength={5000} onChange={(e) => set({ description: e.target.value })} className={`${field} block rounded-[20px] py-3`} />)}
        </section>
      </form>
    </Panel>
  );
}
