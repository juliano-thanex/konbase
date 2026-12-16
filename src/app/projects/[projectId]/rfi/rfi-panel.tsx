"use client";

import type { Can } from "@/lib/roles";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { DateField } from "../markups/[markupId]/date-field";
import { D, Icon, PILL, btnPrimary, btnRound, field } from "./rfi-ui";
import { StatusPick, type StatusChoice } from "@/components/status-pick";

/** Open or Closed. Closed sets today's date (changeable below); Open clears it. Overdue comes from the dates. */
const RFI_CHOICES: StatusChoice<"open" | "closed">[] = [
  { value: "open", label: "Open", swatch: "bg-orange" },
  { value: "closed", label: "Closed", swatch: "bg-green" },
];
import { EMPTY_DRAFT, Trail, type Draft } from "./rfi-trail";
import { buildRfiZip, loadReportData } from "@/lib/rfi-report";
import { saveZip } from "@/lib/export";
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
} from "@/lib/rfi";

/** The side panel: beside the list on wide screens (over it between 1024 and 1280), the whole screen on phones. */
function Panel({ label, children, onFiles }: { label: string; children: ReactNode; onFiles?: (files: File[]) => void }) {
  const [over, setOver] = useState(false);
  return (
    <aside
      aria-label={label}
      onDragOver={(e) => {
        if (!onFiles || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false);
      }}
      onDrop={(e) => {
        if (!onFiles) return;
        e.preventDefault();
        setOver(false);
        onFiles([...e.dataTransfer.files]);
      }}
      className="fixed inset-0 z-40 overflow-y-auto bg-paper px-4 pb-10 lg:sticky lg:inset-auto lg:top-[72px] lg:z-20 lg:h-[calc(100dvh-72px)] lg:w-[480px] lg:shrink-0 lg:border-l lg:border-line-soft lg:px-5 lg:max-xl:!fixed lg:max-xl:!top-[72px] lg:max-xl:!right-0 lg:max-xl:!bottom-0 lg:max-xl:shadow-[-16px_0_40px_rgba(26,25,23,0.16)]"
    >
      {children}
      {over ? (
        <div className="pointer-events-none fixed inset-3 z-50 flex items-center justify-center rounded-card-lg border-[3px] border-dashed border-indigo bg-indigo-tint/90 text-xl font-extrabold text-indigo-dark lg:absolute">
          Drop
        </div>
      ) : null}
    </aside>
  );
}

/** Escape closes the panel, unless a calendar or menu is open (they close themselves first). */
function useEscape(fn: () => void, inFields = true) {
  const cb = useRef(fn);
  useEffect(() => {
    cb.current = fn;
  });
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      // In the RFI panel, Escape while typing never throws away a half-written update.
      if (!inFields && (e.target as HTMLElement | null)?.closest?.("input, textarea")) return;
      cb.current();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [inFields]);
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

/** One open RFI: its details (click any to edit), Close or Reopen, then the updates. */
export function RfiPanel({
  company,
  project,
  projectId,
  me,
  onPosted,
  r,
  rfis,
  today,
  people,
  withNames,
  can,
  onChange,
  onDelete,
  onClose,
}: {
  company: string;
  project: string;
  projectId: string;
  me: string | null;
  onPosted: (latest: { body: string; at: string; count: number }) => void;
  r: RfiRow;
  rfis: RfiRow[];
  today: string;
  people: Record<string, string>;
  withNames: string[];
  /** What the signed-in person may do on this project. */
  can: Can;
  onChange: (patch: RfiPatch) => Promise<string | null>;
  onDelete: () => Promise<string | null>;
  onClose: () => void;
}) {
  const s = rfiStatus(r, today);
  const days = daysOpen(r, today);
  const [draft, setDraftState] = useState<Draft>(EMPTY_DRAFT);
  const setDraft = (fn: (d: Draft) => Draft) => setDraftState(fn);
  const dropToRef = useRef<((files: File[]) => void) | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  useEscape(onClose, false);
  const canEdit = can.rfiEdit;

  async function download() {
    setDownloading(true);
    setProblem(null);
    try {
      const data = await loadReportData([r.id], people);
      const { blob, fileName } = await buildRfiZip({ company, project, rfis: [r], data, today });
      await saveZip(blob, fileName);
    } catch (e) {
      console.error("Konbase RFI download failed", e);
      setProblem("Could not make the download. Check your signal and try again.");
    } finally {
      setDownloading(false);
    }
  }

  const change = async (patch: RfiPatch) => {
    setProblem(null);
    const failed = await onChange(patch);
    if (failed) setProblem(failed);
    return failed;
  };
  return (
    <Panel label={r.ref} onFiles={can.rfiUpdate ? (list) => dropToRef.current?.(list) : undefined}>
      <div className="@container sticky top-0 z-20 -mx-1 flex items-center gap-3 bg-paper px-1 pt-[max(env(safe-area-inset-top),14px)] pb-3">
        <button type="button" aria-label="Back to the list" onClick={onClose} className={btnRound}>
          <span className="lg:hidden"><Icon d={D.back} /></span>
          <span className="hidden lg:block"><Icon d={D.x} /></span>
        </button>
        <StatusPick
          shown={{ label: STATUS_LABEL[s], cls: PILL[s] }}
          value={r.closed ? "closed" : "open"}
          choices={RFI_CHOICES}
          onPick={(v) => change({ closed: v === "closed" ? (today < r.issued ? r.issued : today) : null })}
          canEdit={can.rfiStatus}
        />
        <span className="text-[15px] font-bold whitespace-nowrap">{days} {days === 1 ? "day" : "days"}</span>
        {/* Download and Delete top right, as on a mark (16 Dec 2026). Icons only on phones. */}
        <span className="ml-auto flex shrink-0 gap-2">
          {can.rfiDownload ? (
            <button type="button" aria-label={`Download ${r.ref}`} disabled={downloading} onClick={download} className="flex h-11 min-w-11 items-center justify-center gap-2 rounded-full border-2 bg-white text-[15px] font-bold @[34rem]:px-4 border-line hover:border-indigo disabled:opacity-60">
              <Icon d="M12 4v11M7 10l5 5 5-5M5 20h14" /> <span className="hidden @[34rem]:inline">{downloading ? "Preparing" : "Download"}</span>
            </button>
          ) : null}
          {can.rfiDelete ? (
            <button type="button" aria-label={`Delete ${r.ref}`} aria-expanded={confirm} onClick={() => setConfirm(true)} className="flex h-11 min-w-11 items-center justify-center gap-2 rounded-full border-2 bg-white text-[15px] font-bold @[34rem]:px-4 border-[#E9B4AD] text-[#B4372A] hover:border-[#B4372A]">
              <Icon d={D.bin} /> <span className="hidden @[34rem]:inline">Delete</span>
            </button>
          ) : null}
        </span>
      </div>
      {can.rfiDelete && confirm ? (
        <div className="mb-3 rounded-[22px] border-2 border-[#E9B4AD] bg-[#FCE4E1] p-4">
          <p className="text-[17px] font-extrabold text-[#7A2219]">Delete {r.ref}?</p>
          <p className="mt-1 text-[15px] leading-snug text-[#7A2219]">The RFI and every update and file on it go for good. It cannot be undone.</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={deleting}
              onClick={async () => {
                setDeleting(true);
                const failed = await onDelete();
                setDeleting(false);
                if (failed) {
                  setConfirm(false);
                  setProblem(failed);
                }
              }}
              className="h-[52px] rounded-full bg-[#B4372A] text-base font-extrabold text-white disabled:opacity-60"
            >
              {deleting ? "Deleting" : "Delete for good"}
            </button>
            <button type="button" disabled={deleting} onClick={() => setConfirm(false)} className="h-[52px] rounded-full border-2 border-line bg-white text-base font-bold">Keep it</button>
          </div>
        </div>
      ) : null}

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

      <Trail projectId={projectId} rfiId={r.id} people={people} me={me} canEdit={can.rfiUpdate} draft={draft} setDraft={setDraft} onPosted={onPosted} dropToRef={dropToRef} />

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
