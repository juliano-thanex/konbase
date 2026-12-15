"use client";

import { useEffect, useState } from "react";

/** Full screen photo viewer with previous and next. */
type P = { id: string; url: string | null; path?: string; waiting?: boolean };

export function PhotoViewer({ photos, index, onIndex, onClose, onDelete }: { photos: P[]; index: number; onIndex: (i: number) => void; onClose: () => void; onDelete?: (p: P) => Promise<void> }) {
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [failed, setFailed] = useState(false);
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
            <button type="button" onClick={() => { setAsking(true); setFailed(false); }} className="h-11 rounded-full bg-white/15 px-4 text-[15px] font-bold text-[#FFB4A8]">Delete</button>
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
        <div className="mx-4 mt-3 rounded-[22px] bg-[#FCE4E1] p-4 text-[#7A2219]">
          <p className="text-[17px] font-extrabold">{failed ? "Could not delete it. Try again." : "Delete this photo? It cannot be undone."}</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={deleting}
              onClick={async () => {
                setDeleting(true);
                try {
                  await onDelete(p);
                  setAsking(false);
                  if (index > 0 && index >= photos.length - 1) onIndex(index - 1);
                } catch {
                  setFailed(true);
                } finally {
                  setDeleting(false);
                }
              }}
              className="h-[52px] rounded-full bg-[#B4372A] text-base font-extrabold text-white disabled:opacity-60"
            >
              {deleting ? "Deleting" : "Delete for good"}
            </button>
            <button type="button" disabled={deleting} onClick={() => setAsking(false)} className="h-[52px] rounded-full border-2 border-line bg-white text-base font-bold text-ink">Keep it</button>
          </div>
        </div>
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
