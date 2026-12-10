"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { createClient } from "@/lib/supabase/client";
import { signedUrls } from "@/lib/storage";
import { getQueueSnapshot, getServerQueueSnapshot, subscribeQueue } from "@/lib/upload-queue";
import { datedLabel, dayMonth, longDate, shapesOf, type Mark, type Status } from "@/lib/marks";
import { StatusSwitch } from "./status-switch";
import { CameraIcon, FileIcon } from "./mark-form";

/** One preview address per queued photo, reused across renders. */
const blobUrls = new WeakMap<Blob, string>();
function blobUrl(blob: Blob) {
  let url = blobUrls.get(blob);
  if (!url) {
    url = URL.createObjectURL(blob);
    blobUrls.set(blob, url);
  }
  return url;
}

type Photo = { id: string; url: string | null; waiting?: boolean };
type FileRow = { id: string; name: string; storage_path: string; mime_type: string | null; created_at: string; waiting?: boolean };

/** One mark opened: status, date, photos, files. */
export function MarkSheet({
  mark, reference, layerName, onStatus, onEdit, onRedraw, compact, canEdit = true,
}: {
  mark: Mark;
  reference: string;
  layerName: string;
  onStatus: (s: Status) => void;
  onEdit: () => void;
  onRedraw: () => void;
  compact?: boolean;
  canEdit?: boolean;
}) {
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [files, setFiles] = useState<FileRow[] | null>(null);
  const [viewer, setViewer] = useState<number | null>(null);
  const queue = useSyncExternalStore(subscribeQueue, getQueueSnapshot, getServerQueueSnapshot);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [p, f] = await Promise.all([
      supabase.from("mark_photos").select("id, storage_path, taken_at, created_at").eq("mark_id", mark.id).order("taken_at", { ascending: false, nullsFirst: false }),
      supabase.from("mark_files").select("id, name, storage_path, mime_type, created_at").eq("mark_id", mark.id).order("created_at", { ascending: false }),
    ]);
    const rows = p.data ?? [];
    const urls = await signedUrls("photos", rows.map((r) => r.storage_path));
    setPhotos(rows.map((r) => ({ id: r.id, url: urls[r.storage_path] ?? null })));
    setFiles(f.data ?? []);
  }, [mark.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load() fetches first, then sets state
    void load();
    const onDone = (e: Event) => {
      if ((e as CustomEvent).detail?.markId === mark.id) void load();
    };
    window.addEventListener("kb:uploaded", onDone);
    return () => window.removeEventListener("kb:uploaded", onDone);
  }, [load, mark.id]);

  // Photos and files still waiting for signal show straight away from the device.
  const waiting = queue.items.filter((i) => i.markId === mark.id);
  const localPhotos: Photo[] = waiting
    .filter((i) => i.kind === "photo")
    .map((i) => {
      return { id: i.id, url: blobUrl(i.blob), waiting: true };
    });
  const localFiles: FileRow[] = waiting
    .filter((i) => i.kind === "file")
    .map((i) => ({ id: i.id, name: String(i.row.name), storage_path: i.path, mime_type: i.contentType, created_at: new Date(i.createdAt).toISOString(), waiting: true }));

  const allPhotos = [...localPhotos, ...(photos ?? []).filter((p) => !localPhotos.some((l) => l.id === p.id))];
  const allFiles = [...localFiles, ...(files ?? []).filter((f) => !localFiles.some((l) => l.id === f.id))];
  const shown = allPhotos.slice(0, compact ? 6 : 8);
  const extra = allPhotos.length - shown.length;

  async function openFile(f: FileRow) {
    if (f.waiting) return;
    const win = window.open("", "_blank");
    const url = (await signedUrls("files", [f.storage_path], 600))[f.storage_path];
    if (win && url) win.location.href = url;
    else if (url) window.location.assign(url);
    else win?.close();
  }

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="truncate text-[28px] font-extrabold tracking-[-0.6px]">{mark.name}</h2>
          <span className="truncate text-sm text-muted">{reference} · {layerName}</span>
        </div>
        {canEdit ? (
          <StatusSwitch value={mark.status} onChange={onStatus} />
        ) : (
          <span className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-extrabold text-white ${mark.status === "done" ? "bg-green" : "bg-orange"}`}>
            {mark.status === "done" ? "Done" : "In progress"}
          </span>
        )}
      </div>
      {shapesOf(mark)
        .filter((sh) => sh.type === "text" && sh.text)
        .map((sh, k) => (
          <p key={k} className="mt-2 text-base font-semibold">&ldquo;{sh.text}&rdquo;</p>
        ))}

      <div className="mt-3.5 flex items-center gap-3 rounded-card border border-line-soft bg-cream px-4 py-3.5">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#4B4FD6" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
          <rect x="3" y="5" width="18" height="16" rx="3" />
          <path d="M8 3v4M16 3v4M3 10h18" />
        </svg>
        <div className="flex flex-col">
          <span className="text-[13px] font-semibold text-muted">{datedLabel(layerName)}</span>
          <span className="text-[19px] font-extrabold">{mark.pour_date ? longDate(mark.pour_date) : "Not set"}</span>
        </div>
      </div>

      <div className="mt-3.5 flex items-baseline justify-between">
        <span className="text-base font-extrabold">Photos</span>
        <span className="text-sm text-muted">{photos === null ? "Loading" : `${allPhotos.length} photo${allPhotos.length === 1 ? "" : "s"}`}</span>
      </div>
      {allPhotos.length ? (
        <div className={`mt-2 grid gap-2 ${compact ? "grid-cols-3" : "grid-cols-4"}`}>
          {shown.map((p, i) => {
            const isMoreTile = extra > 0 && i === shown.length - 1;
            return (
              <button key={p.id} type="button" onClick={() => setViewer(i)} className="relative aspect-square overflow-hidden rounded-xl bg-[#CFC8B8]">
                {p.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={p.url} alt="" loading="lazy" className="size-full object-cover" />
                ) : null}
                {p.waiting ? <span className="absolute inset-x-1 bottom-1 rounded-full bg-ink/80 px-1 py-0.5 text-[10px] font-bold text-white">Waiting</span> : null}
                {isMoreTile ? <span className="absolute inset-0 flex items-center justify-center bg-ink/80 text-[17px] font-extrabold text-white">+{extra + 1}</span> : null}
              </button>
            );
          })}
        </div>
      ) : photos !== null ? (
        <p className="mt-1 text-sm text-muted">No photos yet.</p>
      ) : null}

      <div className="mt-3.5 flex items-baseline justify-between">
        <span className="text-base font-extrabold">Files</span>
        <span className="text-sm text-muted">{files === null ? "Loading" : `${allFiles.length} file${allFiles.length === 1 ? "" : "s"}`}</span>
      </div>
      {allFiles.length ? (
        <div className="mt-1.5 flex flex-col rounded-card border border-line-soft bg-cream px-4">
          {allFiles.map((f) => (
            <button key={f.id} type="button" onClick={() => openFile(f)} className="flex min-h-12 items-center gap-3 border-b border-[#EEE9DF] py-1.5 text-left last:border-b-0">
              <FileIcon />
              <span className="flex min-w-0 grow flex-col">
                <span className="truncate text-[15px] font-bold">{f.name}</span>
                <span className="text-xs text-muted">{f.mime_type === "application/pdf" ? "PDF" : "Photo"} · {dayMonth(f.created_at)}</span>
              </span>
              <span className={`text-sm font-bold ${f.waiting ? "text-muted" : "text-indigo"}`}>{f.waiting ? "Waiting" : "Open"}</span>
            </button>
          ))}
        </div>
      ) : files !== null ? (
        <p className="mt-1 text-sm text-muted">No files yet.</p>
      ) : null}

      {mark.notes ? (
        <>
          <span className="mt-3.5 text-base font-extrabold">Notes</span>
          <p className="mt-1 text-[15px] leading-snug whitespace-pre-wrap">{mark.notes}</p>
        </>
      ) : null}

      {canEdit ? (
        <>
          <div className="mt-4 grid grid-cols-2 gap-2.5">
            <button type="button" onClick={onEdit} className="flex h-btn items-center justify-center rounded-full border-2 border-line bg-cream text-base font-bold hover:border-indigo">
              Edit details
            </button>
            <button type="button" onClick={onEdit} className="flex h-btn items-center justify-center gap-2 rounded-full bg-indigo text-base font-bold text-white hover:bg-indigo-dark">
              <CameraIcon /> Add photo or file
            </button>
          </div>
          <button type="button" onClick={onRedraw} className="mt-2.5 flex h-12 items-center justify-center rounded-full text-[15px] font-bold text-indigo hover:text-indigo-dark">
            Change the shapes on the drawing
          </button>
        </>
      ) : null}

      {viewer !== null && allPhotos.length ? (
        <PhotoViewer photos={allPhotos} index={Math.min(viewer, allPhotos.length - 1)} onIndex={setViewer} onClose={() => setViewer(null)} />
      ) : null}
    </div>
  );
}

function PhotoViewer({ photos, index, onIndex, onClose }: { photos: Photo[]; index: number; onIndex: (i: number) => void; onClose: () => void }) {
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
        <button type="button" onClick={onClose} className="h-11 rounded-full bg-white/15 px-5 text-[15px] font-bold">Close</button>
      </div>
      <div className="flex min-h-0 grow items-center justify-center px-2">
        {p.url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={p.url} alt="" className="max-h-full max-w-full object-contain" />
        ) : null}
      </div>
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
