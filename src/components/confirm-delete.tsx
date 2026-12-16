"use client";

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ButtonDots } from "@/components/loading-logo";

/**
 * Every delete asks in this pop-up (agreed 16 Dec 2026), the same everywhere:
 * "Delete X?", what goes with it, then Delete for good / Keep it.
 * onDelete does the work: return or throw an error message to stay open and show it;
 * return nothing and the pop-up closes and the success message shows.
 */
export function ConfirmDelete({
  title,
  body,
  done,
  onDelete,
  onClose,
}: {
  title: string;
  body?: ReactNode;
  /** The success message, like "A4030 deleted". */
  done: string;
  onDelete: () => Promise<string | void | null | undefined>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keep = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    keep.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      if (!busy) onClose();
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [busy, onClose]);

  async function go() {
    setBusy(true);
    setError(null);
    let failed: string | null = null;
    try {
      failed = (await onDelete()) || null;
    } catch (e) {
      failed = e instanceof Error && e.message ? e.message : "Could not delete it. Check your signal and try again.";
    }
    setBusy(false);
    if (failed) return setError(failed);
    notify(done);
    onClose();
  }

  if (typeof document === "undefined") return null;
  return createPortal(
    <>
      <div className="fixed inset-0 z-[70] bg-ink/50" aria-hidden="true" onClick={() => !busy && onClose()} />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-delete-title"
        className="fixed inset-x-4 top-1/2 z-[71] mx-auto max-w-[440px] -translate-y-1/2 rounded-[28px] bg-cream p-5 shadow-[0_16px_40px_rgba(26,25,23,0.25)] lg:p-6"
      >
        <span className="flex size-12 items-center justify-center rounded-full bg-[#FCE4E1] text-[#B4372A]" aria-hidden="true">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
        </span>
        <h2 id="confirm-delete-title" className="mt-3 text-[22px] leading-tight font-extrabold break-words">{title}</h2>
        <p className="mt-1.5 text-[15px] leading-snug text-muted">
          {body}
          {body ? " " : null}
          <strong className="text-ink">It cannot be undone.</strong>
        </p>
        {error ? <p role="alert" className="mt-3 rounded-2xl bg-[#FDF0EE] px-4 py-3 text-[15px] font-bold text-[#A02E22]">{error}</p> : null}
        <div className="mt-5 grid grid-cols-2 gap-2">
          <button ref={keep} type="button" disabled={busy} onClick={onClose} className="h-[52px] rounded-full border-2 border-line bg-white text-base font-bold hover:border-indigo disabled:opacity-60">
            Keep it
          </button>
          <button type="button" disabled={busy} onClick={go} className="flex h-[52px] items-center justify-center gap-2 rounded-full bg-[#B4372A] text-base font-extrabold text-white hover:bg-[#962c21] disabled:opacity-60">
            {busy ? <ButtonDots /> : null}
            {busy ? "Deleting" : "Delete for good"}
          </button>
        </div>
      </div>
    </>,
    document.body,
  );
}

/* The success message: a small green note at the bottom of the screen for a few seconds. */

let current: { id: number; text: string } | null = null;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
const emit = () => listeners.forEach((l) => l());

export function notify(text: string) {
  current = { id: Date.now(), text };
  emit();
  clearTimeout(timer);
  timer = setTimeout(() => {
    current = null;
    emit();
  }, 3500);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** Mounted once in the root layout. */
export function Notices() {
  const n = useSyncExternalStore(subscribe, () => current, () => null);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[calc(max(env(safe-area-inset-bottom),20px)+72px)] z-[80] flex justify-center px-4">
      {n ? (
        <p key={n.id} role="status" className="flex min-h-12 items-center gap-2.5 rounded-full bg-green-dark px-5 py-3 text-[15px] font-bold text-white shadow-[0_8px_24px_rgba(26,25,23,0.25)]">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7" /></svg>
          {n.text}
        </p>
      ) : null}
    </div>
  );
}
