"use client";

import { useRef, useSyncExternalStore, type ReactNode } from "react";
import { DotsMenu, ICONS } from "@/components/dots-menu";

const CAMERA = "M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6z";
export const PLUS = "M12 5v14M5 12h14";

const coarse = "(pointer: coarse)";
const subscribe = (cb: () => void) => {
  const m = window.matchMedia(coarse);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};

/** The round + button, the same on every feature. */
export const ADD_ROUND = "flex size-11 shrink-0 items-center justify-center rounded-full border-2 border-line bg-white text-ink hover:border-indigo";

/**
 * Adding files, the same on every feature (agreed 16 Dec 2026): one + button with a small menu.
 *   Take photo (phones only, the phone's own camera), Upload a file, Paste from clipboard.
 * Ctrl+V / Cmd+V and dropping files still work where the feature allows them.
 */
export function AddFiles({
  label,
  accept,
  onFiles,
  onPaste,
  trigger,
}: {
  label: string;
  /** What the file window offers. */
  accept: string;
  onFiles: (files: File[]) => void;
  onPaste: () => void;
  /** Defaults to the round + button. */
  trigger?: { className: string; content: ReactNode };
}) {
  const phone = useSyncExternalStore(subscribe, () => window.matchMedia(coarse).matches, () => false);
  const upload = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const input = (ref: typeof upload, props: { accept: string; capture?: "environment"; multiple?: boolean }) => (
    <input
      ref={ref}
      type="file"
      {...props}
      className="sr-only"
      tabIndex={-1}
      aria-hidden="true"
      onChange={(e) => {
        const list = [...(e.target.files ?? [])];
        e.target.value = "";
        if (list.length) onFiles(list);
      }}
    />
  );
  return (
    <>
      <DotsMenu
        label={label}
        trigger={
          trigger ?? {
            className: ADD_ROUND,
            content: (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
                <path d={PLUS} />
              </svg>
            ),
          }
        }
        items={[
          ...(phone ? [{ label: "Take photo", icon: CAMERA, onClick: () => camera.current?.click() }] : []),
          { label: "Upload a file", icon: ICONS.upload, onClick: () => upload.current?.click() },
          { label: "Paste from clipboard", icon: ICONS.paste, onClick: onPaste },
        ]}
      />
      {input(upload, { accept, multiple: true })}
      {input(camera, { accept: "image/*", capture: "environment" })}
    </>
  );
}
