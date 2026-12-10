"use client";

import { useEffect, useSyncExternalStore } from "react";
import { clearFailed, getQueueSnapshot, getServerQueueSnapshot, startQueue, subscribeQueue } from "@/lib/upload-queue";
import { ButtonDots } from "@/components/loading-logo";

/** Small pill that shows photos and files still waiting to upload. */
export function UploadStatus() {
  useEffect(() => startQueue(), []);
  const { items, busy, offline, failed } = useSyncExternalStore(subscribeQueue, getQueueSnapshot, getServerQueueSnapshot);
  if (!items.length && failed) {
    return (
      <div role="alert" className="fixed inset-x-0 top-[max(env(safe-area-inset-top),8px)] z-50 flex justify-center px-4">
        <span className="flex min-h-11 items-center gap-3 rounded-full bg-ink/90 py-1.5 pr-1.5 pl-4 text-sm font-semibold text-white shadow-lg">
          {failed === 1 ? "A photo or file could not be uploaded." : `${failed} photos or files could not be uploaded.`} Please add {failed === 1 ? "it" : "them"} again.
          <button type="button" onClick={clearFailed} className="h-9 rounded-full bg-white/20 px-4 font-bold">OK</button>
        </span>
      </div>
    );
  }
  if (!items.length) return null;

  const photos = items.filter((i) => i.kind === "photo").length;
  const files = items.length - photos;
  const what = [photos ? `${photos} photo${photos > 1 ? "s" : ""}` : "", files ? `${files} file${files > 1 ? "s" : ""}` : ""]
    .filter(Boolean)
    .join(" and ");
  const waiting = offline || (!busy && items.some((i) => i.tries > 0));

  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-0 top-[max(env(safe-area-inset-top),8px)] z-50 flex justify-center px-4"
    >
      <span className="flex min-h-10 items-center gap-2 rounded-full bg-ink/90 px-4 py-2 text-sm font-semibold text-white shadow-lg">
        {waiting ? (
          <span className="size-2.5 shrink-0 rounded-full bg-orange" aria-hidden="true" />
        ) : (
          <ButtonDots size={18} />
        )}
        {waiting ? `${what} waiting for signal. They upload by themselves.` : `Uploading ${what}`}
      </span>
    </div>
  );
}
