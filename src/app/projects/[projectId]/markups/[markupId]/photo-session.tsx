"use client";

import { useEffect, useMemo } from "react";

/**
 * Shown after each camera photo so several can be taken in a row: Take another opens the camera again
 * (phones only open it from a tap), Done goes back to the mark. The photos are already added by then.
 */
export function PhotoSession({ files, onMore, onDone }: { files: File[]; onMore: () => void; onDone: () => void }) {
  const urls = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onDone();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [onDone]);

  const n = files.length;
  return (
    <div role="dialog" aria-modal="true" aria-label="Taking photos" className="fixed inset-0 z-[60] flex flex-col bg-ink text-white">
      <div className="px-5 pt-[max(env(safe-area-inset-top),24px)] pb-3">
        <p className="text-[26px] font-extrabold tracking-[-0.5px]">
          {n} {n === 1 ? "photo" : "photos"} taken
        </p>
        <p className="mt-1 text-[15px] text-white/70">Take another, or press Done when you have them all.</p>
      </div>
      <div className="min-h-0 grow overflow-y-auto px-5">
        <div className="grid grid-cols-3 gap-2 lg:grid-cols-6">
          {urls.map((u, i) => (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={u} src={u} alt={`Photo ${i + 1}`} className="aspect-square w-full rounded-xl bg-white/10 object-cover" />
          ))}
        </div>
      </div>
      <div className="grid gap-2.5 px-5 pt-4 pb-[max(env(safe-area-inset-bottom),20px)]">
        <button type="button" onClick={onMore} autoFocus className="flex h-[60px] items-center justify-center gap-2.5 rounded-full bg-indigo text-lg font-extrabold text-white hover:bg-indigo-dark">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
            <circle cx="12" cy="13" r="3.5" />
          </svg>
          Take another
        </button>
        <button type="button" onClick={onDone} className="h-14 rounded-full border-2 border-white/30 text-lg font-extrabold text-white hover:border-white">
          Done
        </button>
      </div>
    </div>
  );
}
