"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import { signedUrls } from "@/lib/storage";
import { getQueueSnapshot, getServerQueueSnapshot, itemUrl, subscribeQueue } from "@/lib/upload-queue";
import { datedLabel, dayMonth, longDate, shapesOf, type Mark, type Status } from "@/lib/marks";
import { ButtonDots } from "@/components/loading-logo";
import { ErrorText } from "@/components/ui";
import { StatusSwitch } from "./status-switch";
import { DocRows, FileIcon } from "./mark-form";
import { DotsMenu, ICONS } from "@/components/dots-menu";
import { readClipboardImages, usePastedImages } from "@/lib/paste";
import { DownloadIcon } from "./download-panel";
import { PhotoViewer } from "./photo-viewer";
import { pendingDocs, pendingPhotos, queueUploads, photoStamp, type PendingDoc } from "./uploads";
import { Camera, type Shot } from "./camera";
import { deleteFile, deleteMark, deletePhoto } from "@/lib/remove";
import { useOnRefresh } from "@/lib/refresh";

type Photo = { id: string; url: string | null; path?: string; waiting?: boolean };
type FileRow = { id: string; name: string; storage_path: string; mime_type: string | null; created_at: string; waiting?: boolean };

/** A titled block of the Mark card. */
function Section({ title, count, action, children }: { title: string; count?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="mt-3 rounded-[22px] border border-line-soft bg-cream p-4">
      <div className="flex min-h-11 items-center gap-2">
        <h3 className="text-[13px] font-extrabold tracking-[0.4px] text-muted uppercase">{title}</h3>
        {count ? <span className="text-sm text-muted">{count}</span> : null}
        {action ? <span className="ml-auto flex items-center gap-1.5">{action}</span> : null}
      </div>
      {children}
    </section>
  );
}

/** The Mark card: Reference, Status, Photos, Documents, each in its own section. */
export function MarkSheet({
  mark, site, location, layerName, projectId, markupId, onStatus, onEdit, onRedraw, onDownload, onDeleted, compact, canEdit = true, isAdmin = false,
}: {
  mark: Mark;
  /** "Project name · address" for the photo stamp. */
  site: string;
  location: string;
  layerName: string;
  projectId: string;
  markupId: string;
  onStatus: (s: Status) => void;
  onEdit: () => void;
  onRedraw: () => void;
  onDownload: () => void;
  /** Called after an admin deleted this mark. */
  onDeleted?: () => void;
  compact?: boolean;
  canEdit?: boolean;
  isAdmin?: boolean;
}) {
  const [photos, setPhotos] = useState<Photo[] | null>(null);
  const [files, setFiles] = useState<FileRow[] | null>(null);
  const [viewer, setViewer] = useState<number | null>(null);
  const [docs, setDocs] = useState<PendingDoc[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileConfirm, setFileConfirm] = useState<string | null>(null);
  const [markConfirm, setMarkConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const library = useRef<HTMLInputElement>(null);
  const docInput = useRef<HTMLInputElement>(null);
  // Pictures from the clipboard (BUG-005): Ctrl+V or Cmd+V, or the Paste button.
  const addPasted = (files: File[]) => { setError(null); setDocs((d) => [...d, ...pendingDocs(files)]); };
  async function pasteDocs() {
    const got = await readClipboardImages();
    if (got === null) return setError("Konbase could not read the clipboard. Copy the picture again and tap Paste, or press Ctrl+V.");
    if (!got.length) return setError("There is no picture to paste. Copy a screenshot or picture first.");
    addPasted(got);
  }
  usePastedImages(addPasted, canEdit);

  const queue = useSyncExternalStore(subscribeQueue, getQueueSnapshot, getServerQueueSnapshot);
  const where = { projectId, markupId, markId: mark.id };

  const load = useCallback(async () => {
    const supabase = createClient();
    const [p, f] = await Promise.all([
      supabase.from("mark_photos").select("id, storage_path, taken_at, created_at").eq("mark_id", mark.id).order("taken_at", { ascending: false, nullsFirst: false }),
      supabase.from("mark_files").select("id, name, storage_path, mime_type, created_at").eq("mark_id", mark.id).order("created_at", { ascending: false }),
    ]);
    const rows = p.data ?? [];
    const urls = await signedUrls("photos", rows.map((r) => r.storage_path));
    setPhotos(rows.map((r) => ({ id: r.id, url: urls[r.storage_path] ?? null, path: r.storage_path })));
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
  // The app came back to the front (BUG-009): photos and documents added by others show too.
  useOnRefresh(() => void load());

  // Photos and documents still waiting for signal show straight away from the device.
  const waiting = queue.items.filter((i) => i.markId === mark.id);
  const localPhotos: Photo[] = waiting.filter((i) => i.kind === "photo").map((i) => ({ id: i.id, url: itemUrl(i), waiting: true }));
  const localFiles: FileRow[] = waiting
    .filter((i) => i.kind === "file")
    .map((i) => ({ id: i.id, name: String(i.row.name), storage_path: i.path, mime_type: i.contentType, created_at: new Date(i.createdAt).toISOString(), waiting: true }));

  const allPhotos = [...localPhotos, ...(photos ?? []).filter((p) => !localPhotos.some((l) => l.id === p.id))];
  const allFiles = [...localFiles, ...(files ?? []).filter((f) => !localFiles.some((l) => l.id === f.id))];
  const shown = allPhotos.slice(0, compact ? 6 : 8);
  const extra = allPhotos.length - shown.length;
  const notes = shapesOf(mark).filter((sh) => sh.type === "text" && sh.text);

  async function removeFile(f: FileRow) {
    setDeleting(true);
    setError(null);
    try {
      await deleteFile(f.id, f.storage_path);
      setFiles((fs) => (fs ?? []).filter((x) => x.id !== f.id));
      setFileConfirm(null);
    } catch {
      setError("Could not delete the document. Try again.");
    } finally {
      setDeleting(false);
    }
  }

  async function removePhoto(p: Photo) {
    if (p.waiting || !p.path) return;
    await deletePhoto(p.id, p.path);
    setPhotos((ps) => (ps ?? []).filter((x) => x.id !== p.id));
    if (allPhotos.length <= 1) setViewer(null);
  }

  async function removeMark() {
    setDeleting(true);
    setError(null);
    try {
      await deleteMark(markupId, mark.id);
      onDeleted?.();
    } catch {
      setDeleting(false);
      setError("Could not delete the mark. Try again.");
    }
  }

  async function addShots(shots: Shot[]) {
    setCameraOpen(false);
    if (!shots.length) return;
    setError(null);
    try {
      await queueUploads(where, shots.map((sh) => ({ key: sh.key, url: sh.url, file: sh.file, note: sh.note })), [], photoStamp(site, location, layerName, mark.name));
    } catch {
      setError("Could not add the photos. Try again.");
    } finally {
      shots.forEach((sh) => URL.revokeObjectURL(sh.url));
    }
  }

  async function addPhotos(list: FileList | null) {
    const picked = pendingPhotos(list);
    if (!picked.length) return;
    setError(null);
    try {
      await queueUploads(where, picked, [], photoStamp(site, location, layerName, mark.name));
    } catch {
      setError("Could not add the photo. Try again.");
    } finally {
      picked.forEach((p) => URL.revokeObjectURL(p.url));
    }
  }

  async function saveDocs() {
    if (docs.some((d) => !d.name.trim())) return setError("Pick or type what each document is, for example QA form.");
    setError(null);
    setBusy(true);
    try {
      await queueUploads(where, [], docs);
      setDocs([]);
    } catch {
      setError("Could not add the document. Try again.");
    }
    setBusy(false);
  }

  async function openFile(f: FileRow) {
    if (f.waiting) return;
    const win = window.open("", "_blank");
    const url = (await signedUrls("files", [f.storage_path], 600))[f.storage_path];
    if (win && url) win.location.href = url;
    else if (url) window.location.assign(url);
    else win?.close();
  }

  const addBtn = "flex h-12 items-center justify-center gap-2 rounded-full text-[15px] font-bold";

  return (
    <div className="flex flex-col">
      {/* Reference */}
      <Section title="Reference">
        <div className="mt-1 flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col">
            <h2 className="truncate text-[28px] leading-tight font-extrabold tracking-[-0.6px]">{mark.name}</h2>
            <span className="mt-1 flex flex-wrap items-center gap-1.5 text-[14px] text-muted">
              <span className="rounded-full bg-indigo-tint px-2.5 py-0.5 font-bold text-indigo-dark">{layerName}</span>
              on <b className="font-bold text-ink">{location}</b>
            </span>
          </div>
          {canEdit ? (
            <button type="button" onClick={onEdit} className="h-11 shrink-0 rounded-full border-2 border-line bg-white px-4 text-sm font-bold hover:border-indigo">
              Edit
            </button>
          ) : null}
        </div>
        {notes.map((sh, k) => (
          <p key={k} className="mt-2 text-base font-semibold">&ldquo;{sh.text}&rdquo;</p>
        ))}
        {mark.notes ? <p className="mt-2 text-[15px] leading-snug whitespace-pre-wrap">{mark.notes}</p> : null}
        {canEdit ? (
          <button type="button" onClick={onRedraw} className="mt-2 h-11 text-[15px] font-bold text-indigo hover:text-indigo-dark">
            Change the shapes on the drawing
          </button>
        ) : null}
      </Section>

      {/* Status */}
      <Section title="Status">
        <div className="mt-2">
          {canEdit ? (
            <StatusSwitch value={mark.status} onChange={onStatus} />
          ) : (
            <span className={`inline-block rounded-full px-3 py-1.5 text-sm font-extrabold text-white ${mark.status === "done" ? "bg-green" : "bg-orange"}`}>
              {mark.status === "done" ? "Done" : "In progress"}
            </span>
          )}
        </div>
        <div className="mt-3 flex items-baseline justify-between gap-3 border-t border-[#EEE9DF] pt-3">
          <span className="text-[14px] font-semibold text-muted">{datedLabel(layerName)}</span>
          <span className="text-base font-extrabold">{mark.pour_date ? longDate(mark.pour_date) : "No date"}</span>
        </div>
      </Section>

      {/* Photos */}
      <Section
        title="Photos"
        count={photos === null ? "Loading" : String(allPhotos.length)}
        action={
          canEdit ? (
            <>
              <button type="button" aria-label="Take photos" title="Take photos" onClick={() => setCameraOpen(true)} className={`${roundBtn} bg-indigo text-white hover:bg-indigo-dark`}>
                <Glyph d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1zM12 10.5v5M9.5 13h5" />
              </button>
              <button type="button" aria-label="Add photos from your gallery" title="Add from gallery" onClick={() => library.current?.click()} className={`${roundBtn} border-2 border-line bg-white text-ink hover:border-indigo`}>
                <Glyph d="M13 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8M4 17l5-5 4 4 2-2 5 5M18 2.5v6M15 5.5h6" />
              </button>
            </>
          ) : null
        }
      >
        {allPhotos.length ? (
          <div className={`mt-2.5 grid gap-2 ${compact ? "grid-cols-3" : "grid-cols-4"}`}>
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
          <p className="mt-1.5 text-[15px] text-muted">No photos yet.</p>
        ) : null}
        {canEdit ? (
          <>
            {cameraOpen ? <Camera title={mark.name} subtitle={`${layerName} · ${location}`} onDone={(sh) => void addShots(sh)} onClose={() => setCameraOpen(false)} /> : null}
            <input ref={library} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { void addPhotos(e.target.files); e.target.value = ""; }} />
          </>
        ) : null}
      </Section>

      {/* Documents */}
      <Section
        title="Documents"
        count={files === null ? "Loading" : String(allFiles.length)}
        action={
          canEdit ? (
            <DotsMenu
              label="Add a document"
              trigger={{ className: `${roundBtn} border-2 border-line bg-white text-ink hover:border-indigo`, content: <Glyph d="M12 5v14M5 12h14" /> }}
              items={[
                { label: "Upload a file", icon: ICONS.upload, onClick: () => docInput.current?.click() },
                { label: "Paste from clipboard", icon: ICONS.paste, onClick: () => void pasteDocs() },
              ]}
            />
          ) : null
        }
      >
        {allFiles.length ? (
          <div className="mt-1.5 flex flex-col">
            {allFiles.map((f) =>
              fileConfirm === f.id ? (
                <div key={f.id} className="flex min-h-[52px] flex-wrap items-center gap-2 border-b border-[#EEE9DF] py-1.5 last:border-b-0">
                  <span className="min-w-0 grow truncate text-[15px] font-bold text-[#7A2219]">Delete {f.name}? It cannot be undone.</span>
                  <button type="button" disabled={deleting} onClick={() => removeFile(f)} className="h-11 rounded-full bg-[#B4372A] px-4 text-[15px] font-extrabold text-white disabled:opacity-60">{deleting ? "Deleting" : "Delete"}</button>
                  <button type="button" disabled={deleting} onClick={() => setFileConfirm(null)} className="h-11 rounded-full border-2 border-line bg-white px-4 text-[15px] font-bold">Keep</button>
                </div>
              ) : (
                <div key={f.id} className="flex min-h-[52px] items-center gap-1 border-b border-[#EEE9DF] last:border-b-0">
                  <button type="button" onClick={() => openFile(f)} className="flex min-h-[52px] min-w-0 grow items-center gap-3 py-1.5 text-left">
                    <FileIcon />
                    <span className="flex min-w-0 grow flex-col">
                      <span className="truncate text-[15px] font-bold">{f.name}</span>
                      <span className="text-xs text-muted">{f.mime_type === "application/pdf" ? "PDF" : "Photo"} · {dayMonth(f.created_at)}</span>
                    </span>
                    <span className={`text-sm font-bold ${f.waiting ? "text-muted" : "text-indigo"}`}>{f.waiting ? "Waiting" : "Open"}</span>
                  </button>
                  {isAdmin && !f.waiting ? (
                    <button type="button" aria-label={`Delete ${f.name}`} onClick={() => setFileConfirm(f.id)} className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-[#FCE4E1] hover:text-[#B4372A]">
                      <BinIcon />
                    </button>
                  ) : null}
                </div>
              ),
            )}
          </div>
        ) : files !== null && !docs.length ? (
          <p className="mt-1.5 text-[15px] text-muted">No documents yet.</p>
        ) : null}
        {canEdit ? (
          <>
            <DocRows docs={docs} setDocs={setDocs} />
            {docs.length ? (
              <button type="button" onClick={saveDocs} disabled={busy} className={`${addBtn} mt-3 w-full bg-indigo text-white hover:bg-indigo-dark disabled:opacity-60`}>
                {busy ? <ButtonDots /> : null}
                Save
              </button>
            ) : null}
            <input ref={docInput} type="file" accept="application/pdf,.pdf,image/*" multiple className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { const picked = pendingDocs(e.target.files); setDocs((d) => [...d, ...picked]); e.target.value = ""; }} />
          </>
        ) : null}
      </Section>

      <div className="mt-3 flex gap-2">
        <button type="button" onClick={onDownload} className="flex h-12 grow basis-0 items-center justify-center gap-2 rounded-full border-2 border-line bg-white text-[15px] font-bold hover:border-indigo">
          <DownloadIcon /> Download
        </button>
        {isAdmin && onDeleted && !markConfirm ? (
          <button type="button" onClick={() => setMarkConfirm(true)} className="flex h-12 grow basis-0 items-center justify-center gap-2 rounded-full border-2 border-[#E9B4AD] bg-white text-[15px] font-bold text-[#B4372A] hover:border-[#B4372A]">
            <BinIcon /> Delete
          </button>
        ) : null}
      </div>

      {isAdmin && onDeleted && markConfirm ? (
        <div className="mt-3 rounded-[22px] border-2 border-[#E9B4AD] bg-[#FCE4E1] p-4">
          <p className="text-[17px] font-extrabold text-[#7A2219]">Delete {mark.name}?</p>
          <p className="mt-1 text-[15px] leading-snug text-[#7A2219]">The mark and every photo and document on it go for good. It cannot be undone.</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button type="button" disabled={deleting} onClick={removeMark} className="h-[52px] rounded-full bg-[#B4372A] text-base font-extrabold text-white disabled:opacity-60">{deleting ? "Deleting" : "Delete for good"}</button>
            <button type="button" disabled={deleting} onClick={() => setMarkConfirm(false)} className="h-[52px] rounded-full border-2 border-line bg-white text-base font-bold">Keep it</button>
          </div>
        </div>
      ) : null}

      {error ? <ErrorText>{error}</ErrorText> : null}

      {viewer !== null && allPhotos.length ? (
        <PhotoViewer photos={allPhotos} index={Math.min(viewer, allPhotos.length - 1)} onIndex={setViewer} onClose={() => setViewer(null)} onDelete={isAdmin ? removePhoto : undefined} />
      ) : null}
    </div>
  );
}

const roundBtn = "flex size-11 items-center justify-center rounded-full";

function Glyph({ d }: { d: string }) {
  return (
    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

function BinIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
    </svg>
  );
}
