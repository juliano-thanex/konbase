"use client";

import { useEffect, useRef, useState } from "react";
import { todayIso } from "@/lib/marks";

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const parse = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

/** "Today, Mon 14 Dec" style. */
function friendly(value: string) {
  if (!value) return "No date";
  const today = todayIso();
  const y = new Date();
  y.setDate(y.getDate() - 1);
  const prefix = value === today ? "Today, " : value === iso(y) ? "Yesterday, " : "";
  const d = parse(value);
  return prefix + d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
}

/**
 * A date you can hit with a thumb: one big button that opens a big calendar
 * with Today and Yesterday on top. Replaces the browser's tiny date picker.
 */
export function DateField({ value, onChange, label = "Date" }: { value: string; onChange: (v: string) => void; label?: string }) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(() => {
    const d = value ? parse(value) : new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== "Escape") return;
        // Close only the calendar, not the mark being added.
        e.stopPropagation();
        setOpen(false);
      } else if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", close);
    };
  }, [open]);

  function toggle() {
    if (!open) {
      const d = value ? parse(value) : new Date();
      setMonth(new Date(d.getFullYear(), d.getMonth(), 1));
    }
    setOpen((o) => !o);
  }
  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
  };

  // Monday-first grid for the shown month.
  const start = new Date(month);
  start.setDate(1 - ((month.getDay() + 6) % 7));
  const cells = Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
  const today = todayIso();
  const yesterday = (() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return iso(d);
  })();
  const shift = (n: number) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1));

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`${label}: ${friendly(value)}`}
        onClick={toggle}
        className={`flex h-[54px] w-full items-center gap-2.5 rounded-full border-2 bg-white px-4 text-left text-base font-bold ${open ? "border-indigo" : "border-line hover:border-indigo"}`}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#4B4FD6" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
          <rect x="3" y="5" width="18" height="16" rx="3" />
          <path d="M8 3v4M16 3v4M3 10h18" />
        </svg>
        <span className="truncate">{friendly(value)}</span>
      </button>

      {open ? (
        <>
          <div className="fixed inset-0 z-40 bg-ink/30 lg:hidden" aria-hidden="true" onClick={() => setOpen(false)} />
          <div
            role="dialog"
            aria-label={`Pick the ${label.toLowerCase()}`}
            className="fixed inset-x-0 bottom-0 z-50 rounded-t-[28px] border border-line-soft bg-cream p-4 pb-[max(env(safe-area-inset-bottom),20px)] shadow-[0_-12px_32px_rgba(26,25,23,0.16)] lg:absolute lg:inset-x-auto lg:top-[calc(100%+8px)] lg:right-0 lg:bottom-auto lg:w-[360px] lg:rounded-[24px] lg:pb-4 lg:shadow-[0_12px_32px_rgba(26,25,23,0.16)]"
          >
            <div className="grid grid-cols-2 gap-2">
              {[
                { v: today, l: "Today" },
                { v: yesterday, l: "Yesterday" },
              ].map((q) => (
                <button
                  key={q.l}
                  type="button"
                  onClick={() => pick(q.v)}
                  className={`h-12 rounded-full border-2 text-base font-bold ${value === q.v ? "border-indigo bg-indigo text-white" : "border-line bg-white hover:border-indigo"}`}
                >
                  {q.l}
                </button>
              ))}
            </div>
            <div className="mt-3 flex items-center justify-between">
              <button type="button" aria-label="Previous month" onClick={() => shift(-1)} className="flex size-12 items-center justify-center rounded-full hover:bg-paper">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6" /></svg>
              </button>
              <span className="text-lg font-extrabold">{month.toLocaleDateString("en-GB", { month: "long", year: "numeric" })}</span>
              <button type="button" aria-label="Next month" onClick={() => shift(1)} className="flex size-12 items-center justify-center rounded-full hover:bg-paper">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
              </button>
            </div>
            <div className="mt-1 grid grid-cols-7 text-center text-[13px] font-bold text-muted">
              {DAYS.map((d) => <span key={d} className="py-1">{d}</span>)}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {cells.map((d) => {
                const v = iso(d);
                const inMonth = d.getMonth() === month.getMonth();
                const on = v === value;
                return (
                  <button
                    key={v}
                    type="button"
                    onClick={() => pick(v)}
                    aria-pressed={on}
                    aria-label={d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
                    className={`flex h-11 items-center justify-center rounded-full text-base font-bold ${on ? "bg-indigo text-white" : v === today ? "border-2 border-indigo text-indigo-dark" : inMonth ? "text-ink hover:bg-paper" : "text-[#B8B2A6] hover:bg-paper"}`}
                  >
                    {d.getDate()}
                  </button>
                );
              })}
            </div>
            {value ? (
              <button type="button" onClick={() => pick("")} className="mt-2 h-11 w-full rounded-full text-[15px] font-bold text-muted hover:text-ink">
                Clear the date
              </button>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
