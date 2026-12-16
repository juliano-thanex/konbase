"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getQueueSnapshot, subscribeQueue } from "@/lib/upload-queue";
import { REFRESH_EVENT, isHeld, onFree } from "@/lib/refresh";

/** Away for at least this long before coming back reloads the data. */
const AWAY_MS = 15_000;
const VERSION = process.env.KB_BUILD ?? "dev";

const typing = () => {
  const el = document.activeElement;
  return el instanceof HTMLElement && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.isContentEditable);
};
// Drawing, a form, a text field in use, or photos still going up: wait.
const busy = () => isHeld() || typing() || getQueueSnapshot().items.length > 0;

/**
 * BUG-009: the home-screen app shows the latest without being closed and opened again.
 * - Back to the front (after a short time away) or back online: load the page data again.
 * - Each time, ask the server which version it runs; if it is newer, offer "New version, tap to update".
 * Nothing reloads by itself while someone is drawing, typing or uploading; it waits until they finish.
 */
export function AppRefresh() {
  const router = useRouter();
  const [newVersion, setNewVersion] = useState(false);
  const pending = useRef(false);
  const hiddenAt = useRef<number | null>(null);

  useEffect(() => {
    const refresh = () => {
      if (busy()) {
        pending.current = true;
        return;
      }
      pending.current = false;
      router.refresh();
      window.dispatchEvent(new Event(REFRESH_EVENT));
    };
    const checkVersion = async () => {
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        const { version } = (await res.json()) as { version?: string };
        if (version && version !== VERSION) setNewVersion(true);
      } catch {
        // No signal or signed out: try again next time.
      }
      navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
    };
    const back = () => {
      refresh();
      void checkVersion();
    };

    const onVisible = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt.current = Date.now();
        return;
      }
      const away = hiddenAt.current ? Date.now() - hiddenAt.current : 0;
      hiddenAt.current = null;
      if (away >= AWAY_MS) back();
    };
    // Coming back from the browser's back/forward cache.
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) back(); };
    // A refresh that had to wait goes ahead once the person is done.
    const later = () => { if (pending.current) setTimeout(refresh, 300); };
    const offFree = onFree(later);
    const offQueue = subscribeQueue(later);
    const onBlur = (e: FocusEvent) => { if (e.target instanceof HTMLElement && e.target.matches("input,textarea,select,[contenteditable]")) later(); };

    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", back);
    window.addEventListener("pageshow", onShow);
    document.addEventListener("focusout", onBlur);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", back);
      window.removeEventListener("pageshow", onShow);
      document.removeEventListener("focusout", onBlur);
      offFree();
      offQueue();
    };
  }, [router]);

  if (!newVersion) return null;
  return (
    <div className="fixed inset-x-0 top-[max(env(safe-area-inset-top),8px)] z-[55] flex justify-center px-4">
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="flex min-h-12 items-center gap-2 rounded-full bg-indigo px-5 text-[15px] font-bold text-white shadow-[0_6px_20px_rgba(26,25,23,0.25)]"
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5" />
        </svg>
        New version, tap to update
      </button>
    </div>
  );
}
