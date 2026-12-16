"use client";

import { useRef, useSyncExternalStore, type ReactNode } from "react";
import { DotsMenu, ICONS } from "@/components/dots-menu";

const CAMERA = "M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 16a3 3 0 1 0 0-6 3 3 0 0 0 0 6z";
const GALLERY = "M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15.5 9.5h.01";

// Phones and tablets have a coarse pointer; computers a mouse or trackpad.
const coarse = "(pointer: coarse)";
const subscribe = (cb: () => void) => {
  const m = window.matchMedia(coarse);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};

/**
 * The one Add photos button (16 Dec 2026, BUG-006). On phones it opens a small menu: Take photo
 * (Konbase's own camera, several in a row with a note on each), Gallery and Files, because some
 * phones leave the camera out of their own picker. On computers it opens the file window.
 */
export function AddPhotos({ className, content, onCamera, onPicked }: { className: string; content: ReactNode; onCamera: () => void; onPicked: (files: File[]) => void }) {
  const phone = useSyncExternalStore(subscribe, () => window.matchMedia(coarse).matches, () => false);
  const gallery = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const picked = (list: FileList | null) => {
    // Files can offer anything; only pictures are photos.
    const images = [...(list ?? [])].filter((f) => f.type.startsWith("image/") || /\.(jpe?g|png|heic|heif|webp)$/i.test(f.name));
    if (images.length) onPicked(images);
  };
  const input = (ref: typeof gallery, accept: string) => (
    <input ref={ref} type="file" accept={accept} multiple className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { picked(e.target.files); e.target.value = ""; }} />
  );

  return (
    <>
      {phone ? (
        <DotsMenu
          label="Add photos"
          trigger={{ className, content }}
          items={[
            { label: "Take photo", icon: CAMERA, onClick: onCamera },
            { label: "Gallery", icon: GALLERY, onClick: () => gallery.current?.click() },
            { label: "Files", icon: ICONS.upload, onClick: () => files.current?.click() },
          ]}
        />
      ) : (
        <button type="button" aria-label="Add photos" onClick={() => gallery.current?.click()} className={className}>
          {content}
        </button>
      )}
      {input(gallery, "image/*")}
      {/* File types rather than image/*, so Android opens its file browser instead of the gallery. */}
      {input(files, ".jpg,.jpeg,.png,.heic,.heif,.webp")}
    </>
  );
}
