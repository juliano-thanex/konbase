"use client";

import { DotsMenu } from "@/components/dots-menu";

/**
 * Status, the same on every feature (agreed 16 Dec 2026): a coloured pill. Tap it and a small menu lists
 * the statuses that can be picked, the current one ticked. People who can only view see the pill alone.
 *   Marks: In progress | Done.  RFIs: Open | Closed (Overdue shows on the pill, but comes from the dates).
 */
export type StatusChoice<T extends string> = { value: T; label: string; swatch: string };

const PILL = "inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full px-4 text-[15px] font-extrabold whitespace-nowrap";

export function StatusPick<T extends string>({
  shown,
  value,
  choices,
  onPick,
  canEdit = true,
}: {
  /** What the pill says and its colours, e.g. { label: "Overdue", cls: "bg-[#B4372A] text-white" }. */
  shown: { label: string; cls: string };
  /** The choice that is current (ticked in the menu). */
  value: T;
  choices: StatusChoice<T>[];
  onPick: (v: T) => void;
  canEdit?: boolean;
}) {
  if (!canEdit) return <span className={`${PILL} ${shown.cls}`}>{shown.label}</span>;
  return (
    <DotsMenu
      label={`Status: ${shown.label}. Change`}
      align="left"
      trigger={{
        className: `${PILL} ${shown.cls} hover:brightness-95`,
        content: (
          <>
            {shown.label}
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </>
        ),
      }}
      items={choices.map((c) => ({ label: c.label, swatch: c.swatch, checked: c.value === value, onClick: () => c.value !== value && onPick(c.value) }))}
    />
  );
}

/** Marks: In progress (orange) or Done (green). */
export const MARK_CHOICES: StatusChoice<"in_progress" | "done">[] = [
  { value: "in_progress", label: "In progress", swatch: "bg-orange" },
  { value: "done", label: "Completed", swatch: "bg-green" },
];
export const markShown = (s: "in_progress" | "done") =>
  s === "done" ? { label: "Completed", cls: "bg-green text-white" } : { label: "In progress", cls: "bg-orange text-white" };
