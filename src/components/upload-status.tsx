"use client";

import { useEffect, useSyncExternalStore } from "react";
import { getQueueSnapshot, getServerQueueSnapshot, startQueue, subscribeQueue } from "@/lib/upload-queue";
import { ButtonDots } from "@/components/loading-logo";

/** Small pill that shows photos and files still waiting to upload. */
export function UploadStatus() {
  useEffect(() => startQueue(), []);
  const { items, busy, offline } = useSyncExternalStore(subscribeQueue, getQueueSnapshot, getServerQueueSnapshot);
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
