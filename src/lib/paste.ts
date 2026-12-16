"use client";

/**
 * Pasting pictures (BUG-005): a screenshot of cube results, a screen copy from Bluebeam.
 * Built once so other screens (the RFI tracker later) can use it too.
 */
import { useEffect, useRef } from "react";

/** A pasted picture as a File with a readable name, for example "Pasted image 16 Dec 14.05.png". */
export function namePasted(blob: Blob, i = 0): File {
  const d = new Date();
  const when = `${d.getDate()} ${d.toLocaleString("en-GB", { month: "short" })} ${String(d.getHours()).padStart(2, "0")}.${String(d.getMinutes()).padStart(2, "0")}`;
  const ext = blob.type === "image/jpeg" ? "jpg" : blob.type.split("/")[1] || "png";
  return new File([blob], `Pasted image ${when}${i ? ` (${i + 1})` : ""}.${ext}`, { type: blob.type || "image/png" });
}

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);

/**
 * Ctrl+V or Cmd+V anywhere on the page adds the pictures on the clipboard. Text pasted into a name
 * or a note is left alone, and so is anything with no picture in it.
 */
export function usePastedImages(onImages: (files: File[]) => void, enabled = true) {
  const cb = useRef(onImages);
  useEffect(() => {
    cb.current = onImages;
  });
  useEffect(() => {
    if (!enabled) return;
    const onPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented || !e.clipboardData) return;
      if (isTyping(e.target) && e.clipboardData.types.includes("text/plain")) return;
      const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
      if (!files.length) return;
      e.preventDefault();
      cb.current(files.map((f, i) => namePasted(f, i)));
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, [enabled]);
}

/**
 * For the Paste button: read pictures from the clipboard. Returns [] when there are none, or null when
 * the browser does not allow it (then Ctrl+V or Cmd+V still works).
 */
export async function readClipboardImages(): Promise<File[] | null> {
  if (!navigator.clipboard?.read) return null;
  try {
    const items = await navigator.clipboard.read();
    const out: File[] = [];
    for (const item of items) {
      const type = item.types.find((t) => t.startsWith("image/"));
      if (type) out.push(namePasted(await item.getType(type), out.length));
    }
    return out;
  } catch {
    return null;
  }
}
