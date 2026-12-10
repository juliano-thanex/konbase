"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { prepareImage, type PreparedImage } from "@/lib/images";
import { enqueue, type QueueItem } from "@/lib/upload-queue";
import { extOf } from "@/lib/storage";
import { dateLabel, nameLabel, todayIso, type Geometry, type Mark, type ShapeType, type Status } from "@/lib/marks";
import { ButtonDots } from "@/components/loading-logo";
import { ErrorText } from "@/components/ui";
import { StatusSwitch } from "./status-switch";
import { PhotoViewer } from "./photo-viewer";

const FILE_NAMES = ["QA form", "Cube results", "Delivery ticket"];

type PendingPhoto = { key: string; url: string; prep: Promise<PreparedImage> };
type PendingFile = { key: string; file: File; name: string };

export type NewMarkInput = { layerId: string; shapeType: ShapeType; geometry: () => Geometry; labelText: string | null };

type Props = {
  projectId: string;
  markupId: string;
  layerName: string;
  suggestedName: string;
  /** Either a new mark (from the drawing) or an existing one to edit. */
  create?: NewMarkInput | null;
  edit?: Mark | null;
  canSave?: boolean;
  onSaved: (mark: Mark) => void;
  /** Compact = inside the desktop side panel. */
  compact?: boolean;
  footer?: (save: React.ReactNode) => React.ReactNode;
};

async function withRetry<T>(fn: () => PromiseLike<{ data: T | null; error: unknown }>, tries = 3): Promise<T> {
  let last: unknown = null;
  for (let i = 0; i < tries; i++) {
    const { data, error } = await fn();
    if (!error && data) return data;
    last = error;
    const code = (error as { code?: string } | null)?.code;
    if (code && /^(23|42)/.test(code)) break; // a data problem, not the signal
    if (i < tries - 1) await new Promise((r) => setTimeout(r, 800 * 2 ** i));
  }
  throw last;
}

export function MarkForm({ projectId, markupId, layerName, suggestedName, create, edit, canSave = true, onSaved, compact, footer }: Props) {
  const [status, setStatus] = useState<Status>(edit?.status ?? "in_progress");
  const [name, setName] = useState(edit?.name ?? suggestedName);
  const [date, setDate] = useState(edit ? edit.pour_date ?? "" : todayIso());
  const [notes, setNotes] = useState(edit?.notes ?? "");
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [saving, setSaving] = useState(false);
  const [viewer, setViewer] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const camera = useRef<HTMLInputElement>(null);
  const library = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  // Keep the suggestion in step with the layer until the person types their own.
  const typed = useRef(false);
  useEffect(() => {
    if (!edit && !typed.current) setName(suggestedName);
  }, [suggestedName, edit]);

  // Free the preview images when the form closes.
  const photosRef = useRef(photos);
  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);
  useEffect(() => () => photosRef.current.forEach((p) => URL.revokeObjectURL(p.url)), []);
  const [newId] = useState(() => crypto.randomUUID());

  function addPhotos(list: FileList | null) {
    if (!list?.length) return;
    const next = [...list].map((f) => ({ key: crypto.randomUUID(), url: URL.createObjectURL(f), prep: prepareImage(f) }));
    setPhotos((p) => [...p, ...next]);
  }
  function addFiles(list: FileList | null) {
    if (!list?.length) return;
    setFiles((fs) => [...fs, ...[...list].map((file) => ({ key: crypto.randomUUID(), file, name: "" }))]);
  }

  async function save() {
    setError(null);
    const cleanName = name.trim().replace(/\s+/g, " ");
    if (!cleanName) return setError("Give this mark a name, for example Pour 7.");
    if (files.some((f) => !f.name.trim())) return setError("Give each file a name, for example QA form.");
    if (create && !canSave) return setError("Draw the mark on the drawing first.");

    setSaving(true);
    try {
      const supabase = createClient();
      const fields = { name: cleanName, status, pour_date: date || null, notes: notes.trim() || null };
      let mark: Mark;
      if (edit) {
        mark = await withRetry(() => supabase.from("marks").update(fields).eq("id", edit.id).select().single());
      } else if (create) {
        mark = await withRetry(() =>
          supabase
            .from("marks")
            .insert({ id: newId, layer_id: create.layerId, shape_type: create.shapeType, geometry: create.geometry(), label_text: create.labelText, ...fields })
            .select()
            .single(),
        );
      } else return;

      const items: QueueItem[] = [];
      for (const p of photos) {
        const img = await p.prep;
        const id = crypto.randomUUID();
        const ext = img.type === "image/jpeg" ? "jpg" : extOf("", img.type);
        const path = `${projectId}/${markupId}/${mark.id}/${id}.${ext}`;
        items.push({
          id, markId: mark.id, kind: "photo", bucket: "photos", path, blob: img.blob, contentType: img.type, createdAt: Date.now(), tries: 0,
          row: { mark_id: mark.id, storage_path: path, taken_at: img.takenAt ?? new Date().toISOString(), width: img.width, height: img.height },
        });
      }
      for (const f of files) {
        const id = crypto.randomUUID();
        let blob: Blob = f.file;
        let type = f.file.type || "application/octet-stream";
        if (type.startsWith("image/")) {
          const img = await prepareImage(f.file, 2400);
          blob = img.blob;
          type = img.type;
        }
        const path = `${projectId}/${markupId}/${mark.id}/${id}.${type === "image/jpeg" ? "jpg" : extOf(f.file.name, type)}`;
        items.push({
          id, markId: mark.id, kind: "file", bucket: "files", path, blob, contentType: type, createdAt: Date.now(), tries: 0,
          row: { mark_id: mark.id, name: f.name.trim(), storage_path: path, mime_type: type, size_bytes: blob.size },
        });
      }
      if (items.length) await enqueue(items);
      onSaved(mark);
    } catch {
      setSaving(false);
      setError("Could not save. Check your signal and try again.");
    }
  }
  const saveButton = (
    <button
      type="button"
      onClick={save}
      disabled={saving}
      className={`flex w-full items-center justify-center gap-2.5 rounded-full bg-indigo font-bold text-white hover:bg-indigo-dark disabled:opacity-60 ${compact ? "h-[54px] text-base" : "h-btn-lg text-lg"}`}
    >
      {saving ? <ButtonDots /> : <TickIcon />}
      {saving ? "Saving" : "Save mark"}
    </button>
  );

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[15px] font-bold">Status</span>
        <StatusSwitch value={status} onChange={setStatus} />
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <label className="flex min-w-0 flex-col gap-1.5">
          <span className="text-sm font-bold">
            {nameLabel(layerName)} {!edit ? <span className="font-medium text-muted">(next)</span> : null}
          </span>
          <input
            value={name}
            onChange={(e) => { typed.current = true; setName(e.target.value); }}
            maxLength={60}
            className="h-[54px] min-w-0 rounded-full border-2 border-line bg-white px-3.5 text-[17px] font-bold outline-none focus:border-indigo"
          />
        </label>
        <label className="flex min-w-0 flex-col gap-1.5">
          <span className="text-sm font-bold">{dateLabel(layerName)}</span>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="h-[54px] min-w-0 rounded-full border-2 border-indigo bg-white px-3 text-base font-bold text-ink outline-none"
          />
        </label>
      </div>

      <span className="mt-5 text-base font-extrabold">Photos</span>
      <div className="mt-2 grid grid-cols-2 gap-2.5">
        <button type="button" onClick={() => camera.current?.click()} className="flex h-btn items-center justify-center gap-2 rounded-full bg-ink text-base font-bold text-white">
          <CameraIcon /> Take photo
        </button>
        <button type="button" onClick={() => library.current?.click()} className="flex h-btn items-center justify-center gap-2 rounded-full border-2 border-line bg-cream text-base font-bold hover:border-indigo">
          <ImageIcon /> <span className="lg:hidden">From phone</span><span className="hidden lg:inline">From computer</span>
        </button>
      </div>
      <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }} />
      <input ref={library} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { addPhotos(e.target.files); e.target.value = ""; }} />
      {photos.length ? (
        <div className="mt-2.5 flex flex-wrap gap-2">
          {photos.map((p, i) => (
            <span key={p.key} className="relative size-[58px] overflow-hidden rounded-xl bg-[#CFC8B8]">
              <button type="button" aria-label={`Look at photo ${i + 1}`} onClick={() => setViewer(i)} className="size-full">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt="" className="size-full object-cover" />
              </button>
              <button type="button" aria-label="Remove photo" onClick={() => { URL.revokeObjectURL(p.url); setPhotos((ps) => ps.filter((x) => x.key !== p.key)); }} className="absolute top-0.5 right-0.5 flex size-6 items-center justify-center rounded-full bg-ink/80 text-white">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
              </button>
            </span>
          ))}
          <span className="flex size-[58px] items-center justify-center rounded-xl border-2 border-dashed border-[#C9C2B2] text-center text-xs font-bold text-muted">{photos.length} added</span>
        </div>
      ) : null}

      <span className="mt-5 text-base font-extrabold">Files</span>
      {files.map((f) => (
        <div key={f.key} className="mt-2 rounded-[20px] border border-line-soft bg-cream p-3">
          <div className="flex items-center gap-2">
            <FileIcon />
            <span className="min-w-0 grow truncate text-sm text-muted">{f.file.name}</span>
            <button type="button" onClick={() => setFiles((fs) => fs.filter((x) => x.key !== f.key))} className="h-9 shrink-0 rounded-full px-3 text-sm font-bold text-muted hover:text-ink">
              Remove
            </button>
          </div>
          <input
            value={f.name}
            placeholder="Name this file"
            aria-label="File name"
            maxLength={60}
            onChange={(e) => setFiles((fs) => fs.map((x) => (x.key === f.key ? { ...x, name: e.target.value } : x)))}
            className="mt-2 h-12 w-full rounded-full border-2 border-line bg-white px-4 text-base font-bold outline-none focus:border-indigo"
          />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {FILE_NAMES.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setFiles((fs) => fs.map((x) => (x.key === f.key ? { ...x, name: n } : x)))}
                className={`h-[38px] rounded-full border-2 px-3 text-[13px] font-bold ${f.name === n ? "border-indigo bg-indigo text-white" : "border-line bg-cream hover:border-indigo"}`}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      ))}
      <button
        type="button"
        onClick={() => fileInput.current?.click()}
        className="mt-2 flex h-16 w-full items-center gap-3 rounded-full border-2 border-dashed border-[#C9C2B2] bg-cream px-[18px] text-left hover:border-indigo"
      >
        <FileAddIcon />
        <span className="flex flex-col">
          <span className="text-base font-bold">Add a file</span>
          <span className="text-[13px] text-muted">PDF or a photo of the paper copy</span>
        </span>
      </button>
      <input ref={fileInput} type="file" accept="application/pdf,.pdf,image/*" multiple className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
      {!files.length ? (
        <span className="mt-2 text-[13px] text-muted">Then name it, for example QA form, Cube results or Delivery ticket.</span>
      ) : null}

      <label className="mt-5 flex flex-col gap-1.5">
        <span className="text-base font-extrabold">Notes</span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          placeholder="Anything worth knowing"
          className="rounded-[20px] border-2 border-line bg-white px-4 py-3 text-base outline-none focus:border-indigo"
        />
      </label>

      {viewer !== null && photos.length ? (
        <PhotoViewer
          photos={photos.map((p) => ({ id: p.key, url: p.url }))}
          index={Math.min(viewer, photos.length - 1)}
          onIndex={setViewer}
          onClose={() => setViewer(null)}
        />
      ) : null}
      {error ? <ErrorText>{error}</ErrorText> : null}
      {footer ? footer(saveButton) : <div className="mt-5">{saveButton}</div>}
    </div>
  );
}

function TickIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12l5 5L20 7" />
    </svg>
  );
}
export function CameraIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
      <circle cx="12" cy="13" r="3.5" />
    </svg>
  );
}
function ImageIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <circle cx="9" cy="10" r="2" />
      <path d="m21 16-5-5-9 9" />
    </svg>
  );
}
export function FileIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#4B4FD6" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
      <path d="M9 13h6M9 17h4" />
    </svg>
  );
}
function FileAddIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#4B4FD6" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
      <path d="M12 11v6M9 14h6" />
    </svg>
  );
}
