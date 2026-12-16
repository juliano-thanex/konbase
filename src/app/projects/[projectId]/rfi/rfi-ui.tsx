"use client";

import { STATUS_LABEL, type RfiStatus } from "@/lib/rfi";

/** Buttons, icons and the status pill shared by the RFI list, panel and trail. */
export const btnPrimary = "flex h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-indigo px-5 text-[15px] font-bold text-white hover:bg-indigo-dark disabled:opacity-45";
export const btnSecondary = "flex h-12 shrink-0 items-center justify-center gap-2 rounded-full border-2 border-line bg-white px-5 text-[15px] font-bold text-ink hover:border-indigo disabled:opacity-45";
export const btnRound = "flex size-11 shrink-0 items-center justify-center rounded-full border-2 border-line bg-white text-ink hover:border-indigo";
export const field = "w-full border-2 border-line bg-white px-4 text-base text-ink outline-none placeholder:text-[#77726a] focus:border-indigo";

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

