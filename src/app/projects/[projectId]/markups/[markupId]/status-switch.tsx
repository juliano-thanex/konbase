"use client";

import type { Status } from "@/lib/marks";

/** In progress | Done. Orange and green, either way, any time. */
export function StatusSwitch({ value, onChange, disabled }: { value: Status; onChange: (s: Status) => void; disabled?: boolean }) {
  const btn = (s: Status, label: string, on: string) => (
    <button
      type="button"
      aria-pressed={value === s}
      disabled={disabled}
      onClick={() => value !== s && onChange(s)}
      className={`h-[38px] rounded-full px-3.5 text-sm font-extrabold transition-colors ${value === s ? `${on} text-white` : "bg-transparent text-muted hover:text-ink"}`}
    >
      {label}
    </button>
  );
  return (
    <div role="group" aria-label="Status" className="flex shrink-0 rounded-full bg-[#ECE7DC] p-[3px]">
      {btn("in_progress", "In progress", "bg-orange")}
      {btn("done", "Done", "bg-green")}
    </div>
  );
}
