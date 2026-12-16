"use client";

import { ConfirmDelete } from "@/components/confirm-delete";
import { useEffect, useState } from "react";

/** Full screen photo viewer with previous and next. */
type P = { id: string; url: string | null; path?: string; waiting?: boolean };

export function PhotoViewer({ photos, index, onIndex, onClose, onDelete }: { photos: P[]; index: number; onIndex: (i: number) => void; onClose: () => void; onDelete?: (p: P) => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") onIndex(Math.min(photos.length - 1, index + 1));
      if (e.key === "ArrowLeft") onIndex(Math.max(0, index - 1));
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [index, photos.length, onIndex, onClose]);
  const p = photos[index];
  const nav = "flex size-14 items-center justify-center rounded-full bg-white/15 text-white disabled:opacity-30";
  return (
    <div role="dialog" aria-modal="true" aria-label="Photo" className="fixed inset-0 z-50 flex flex-col bg-ink">
      <div className="flex items-center justify-between px-4 pt-[max(env(safe-area-inset-top),16px)] pb-3 text-white">
        <span className="text-[15px] font-bold">Photo {index + 1} of {photos.length}</span>
        <span className="flex gap-2">
          {onDelete && !p.waiting && p.path ? (
            <button type="button" onClick={() => setAsking(true)} className="h-11 rounded-full bg-white/15 px-4 text-[15px] font-bold text-[#FFB4A8]">Delete</button>
          ) : null}
          <button type="button" onClick={onClose} className="h-11 rounded-full bg-white/15 px-5 text-[15px] font-bold">Close</button>
        </span>
      </div>
      <div className="flex min-h-0 grow items-center justify-center px-2">
        {p.url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.url} alt="" className="max-h-full max-w-full object-contain" />
        ) : null}
      </div>
      {asking && onDelete ? (
        <ConfirmDelete
          title="Delete this photo?"
          done="Photo deleted"
          onDelete={async () => {
            try {
              await onDelete(p);
            } catch {
              return "Could not delete the photo. Check your signal and try again.";
            }
            if (index > 0 && index >= photos.length - 1) onIndex(index - 1);
          }}
          onClose={() => setAsking(false)}
        />
      ) : null}
      <div className="flex justify-center gap-6 px-4 pt-3 pb-[max(env(safe-area-inset-bottom),20px)]">
        <button type="button" aria-label="Previous photo" disabled={index === 0} onClick={() => onIndex(index - 1)} className={nav}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6" /></svg>
        </button>
        <button type="button" aria-label="Next photo" disabled={index === photos.length - 1} onClick={() => onIndex(index + 1)} className={nav}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
        </button>
      </div>
    </div>
  );
}
