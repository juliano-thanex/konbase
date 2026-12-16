"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import { dateLabel, todayIso, type Geometry, type Mark, type ShapeType, type Status } from "@/lib/marks";
import { ButtonDots } from "@/components/loading-logo";
import { ErrorText } from "@/components/ui";
import { StatusSwitch } from "./status-switch";
import { PhotoViewer } from "./photo-viewer";
import { DateField } from "./date-field";
import { DOC_NAMES, pendingDocs, pendingPhotos, queueUploads, photoStamp, type PendingDoc, type PendingPhoto } from "./uploads";
import { Camera, type Shot } from "./camera";
import { readClipboardImages, usePastedImages } from "@/lib/paste";
import { DotsMenu, ICONS } from "@/components/dots-menu";

export type NewMarkInput = { layerId: string; shapeType: ShapeType; geometry: () => Geometry; labelText: string | null };

type Props = {
  projectId: string;
  markupId: string;
  layerName: string;
  /** The drawing's location, e.g. Block A Level 2. With the reference it makes the mark unique. */
  /** "Project name · address", the first row of the photo stamp. */
  site: string;
  location: string;
  suggestedName: string;
  /** References already used on this layer of this drawing. */
  takenNames: string[];
  /** Either a new mark (from the drawing) or an existing one to edit. */
  create?: NewMarkInput | null;
  edit?: Mark | null;
  canSave?: boolean;
  onSaved: (mark: Mark) => void;
  onCancel: () => void;
  /** Shown above the reference on the first step (the drawing tools on desktop). */
  top?: ReactNode;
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

const STEPS = ["Reference", "Photos", "Documents"];
const clean = (s: string) => s.trim().replace(/\s+/g, " ");

/**
 * New mark: three short steps, Reference, Photos, Documents. Only the reference is needed.
 * Edit: reference, status, date and note on one screen (photos and documents are added from the Mark card).
 */
export function MarkForm({ projectId, markupId, layerName, site, location, suggestedName, takenNames, create, edit, canSave = true, onSaved, onCancel, top }: Props) {
  const isNew = !edit;
  const [step, setStep] = useState(0);
  const [status, setStatus] = useState<Status>(edit?.status ?? "in_progress");
  const [name, setName] = useState(edit?.name ?? suggestedName);
  const [date, setDate] = useState(edit ? edit.pour_date ?? "" : todayIso());
  const [notes, setNotes] = useState(edit?.notes ?? "");
  const [showNote, setShowNote] = useState(!!edit?.notes);
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [docs, setDocs] = useState<PendingDoc[]>([]);
  const [saving, setSaving] = useState(false);
  const [viewer, setViewer] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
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
  usePastedImages(addPasted, isNew && step === 2);

  const [newId] = useState(() => crypto.randomUUID());

  // Keep the suggestion in step with the layer until the person types their own.
  const typed = useRef(false);
  useEffect(() => {
    if (isNew && !typed.current) setName(suggestedName);
  }, [suggestedName, isNew]);

  // Free the preview images when the form closes.
  const photosRef = useRef(photos);
  useEffect(() => {
    photosRef.current = photos;
  }, [photos]);
  useEffect(() => () => photosRef.current.forEach((p) => URL.revokeObjectURL(p.url)), []);

  const taken = (n: string) => takenNames.some((t) => t.toLowerCase() === n.toLowerCase() && t.toLowerCase() !== edit?.name.toLowerCase());

  function checkReference() {
    const n = clean(name);
    if (!n) return "Type the reference, for example Column 4.";
    if (taken(n)) return `There is already a ${n} on ${location}. Use another reference.`;
    if (create === null || (isNew && !canSave)) return "Draw it on the drawing first.";
    return null;
  }

  function next() {
    setError(null);
    if (step === 0) {
      const problem = checkReference();
      if (problem) return setError(problem);
    }
    // Phones go straight into the camera after the reference: draw, name it, take the photos.
    if (step === 0 && !photos.length && window.matchMedia("(pointer: coarse)").matches) setCameraOpen(true);
    setStep((s) => Math.min(2, s + 1));
  }

  function addShots(shots: Shot[]) {
    setPhotos((p) => [...p, ...shots.map((sh) => ({ key: sh.key, url: sh.url, file: sh.file, note: sh.note }))]);
    setCameraOpen(false);
  }

  async function save() {
    setError(null);
    const problem = checkReference();
    if (problem) {
      setStep(0);
      return setError(problem);
    }
    if (docs.some((f) => !f.name.trim())) return setError("Give each document a name, for example QA form.");

    setSaving(true);
    try {
      const supabase = createClient();
      const fields = { name: clean(name), status, pour_date: date || null, notes: notes.trim() || null };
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
      await queueUploads({ projectId, markupId, markId: mark.id }, photos, docs, photoStamp(site, location, layerName, mark.name));
      onSaved(mark);
    } catch (e) {
      setSaving(false);
      const err = e as { code?: string; message?: string } | null;
      if (err?.code === "23505" && err.message?.includes("marks_reference_unique")) {
        setStep(0);
        setError(`There is already a ${clean(name)} on ${location}. Use another reference.`);
      } else setError("Could not save. Check your signal and try again.");
    }
  }

  const btnBack = "h-[56px] rounded-full border-2 border-line bg-cream px-6 text-base font-bold hover:border-indigo";
  const btnMain = "flex h-[56px] grow items-center justify-center gap-2 rounded-full bg-indigo px-5 text-base font-bold text-white hover:bg-indigo-dark disabled:opacity-60";

  // ---------- step 1: reference (also the whole edit screen) ----------
  const referenceStep = (
    <>
      {top}
      <label htmlFor="mark-ref" className="text-lg font-extrabold">Reference</label>
      <span className="mt-0.5 text-[14px] text-muted">What it is called on the drawing, like Column 4, Pour 7 or FC-12.</span>
      <input
        id="mark-ref"
        value={name}
        onChange={(e) => { typed.current = true; setName(e.target.value); }}
        onFocus={(e) => { if (isNew && !typed.current) e.currentTarget.select(); }}
        maxLength={60}
        autoComplete="off"
        className="mt-2 h-[60px] w-full rounded-full border-2 border-indigo bg-white px-5 text-[22px] font-extrabold outline-none"
      />
      <span className="mt-2 flex flex-wrap items-center gap-1.5 text-[14px] text-muted">
        <span className="rounded-full bg-indigo-tint px-2.5 py-0.5 font-bold text-indigo-dark">{layerName}</span>
        on <b className="font-bold text-ink">{location}</b>
      </span>

      <div className="mt-5 flex items-center justify-between gap-3">
        <span className="text-base font-extrabold">Status</span>
        <StatusSwitch value={status} onChange={setStatus} />
      </div>
      <span className="mt-4 mb-1.5 text-base font-extrabold">{dateLabel(layerName)}</span>
      <DateField value={date} onChange={setDate} label={dateLabel(layerName)} />

      {showNote ? (
        <label className="mt-4 flex flex-col gap-1.5">
          <span className="text-base font-extrabold">Note</span>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
            placeholder="Anything worth knowing"
            className="rounded-[20px] border-2 border-line bg-white px-4 py-3 text-base outline-none focus:border-indigo"
          />
        </label>
      ) : (
        <button type="button" onClick={() => setShowNote(true)} className="mt-3 h-11 self-start text-[15px] font-bold text-indigo hover:text-indigo-dark">
          + Add a note
        </button>
      )}
    </>
  );

  // ---------- step 2: photos ----------
  const photoStep = (
    <>
      <span className="text-lg font-extrabold">Photos of {clean(name)}</span>
      <span className="mt-0.5 text-[14px] text-muted">Take them now, or skip and add them later. Each photo is stamped with the date and time, {location} · {layerName}, its note and {clean(name)}.</span>
      <div className="mt-3 grid grid-cols-2 gap-2.5">
        <button type="button" onClick={() => setCameraOpen(true)} className="flex h-btn items-center justify-center gap-2 rounded-full bg-ink text-base font-bold text-white">
          <CameraIcon /> Take photos
        </button>
        <button type="button" onClick={() => library.current?.click()} className="flex h-btn items-center justify-center gap-2 rounded-full border-2 border-line bg-cream text-base font-bold hover:border-indigo">
          <ImageIcon /> <span className="lg:hidden">From phone</span><span className="hidden lg:inline">From computer</span>
        </button>
      </div>
      {cameraOpen ? <Camera title={clean(name) || suggestedName} subtitle={`${layerName} · ${location}`} onDone={addShots} onClose={() => setCameraOpen(false)} /> : null}
      <input ref={library} type="file" accept="image/*" multiple className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { const picked = pendingPhotos(e.target.files); setPhotos((p) => [...p, ...picked]); e.target.value = ""; }} />
      {photos.length ? (
        <div className="mt-3 grid grid-cols-3 gap-2">
          {photos.map((p, i) => (
            <span key={p.key} className="relative aspect-square overflow-hidden rounded-2xl bg-[#CFC8B8]">
              <button type="button" aria-label={`Look at photo ${i + 1}`} onClick={() => setViewer(i)} className="size-full">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt="" className="size-full object-cover" />
              </button>
              {p.note ? <span className="pointer-events-none absolute inset-x-0 bottom-0 truncate bg-ink/70 px-1.5 py-0.5 text-[11px] font-bold text-white">{p.note}</span> : null}
              <button type="button" aria-label="Remove photo" onClick={() => { URL.revokeObjectURL(p.url); setPhotos((ps) => ps.filter((x) => x.key !== p.key)); }} className="absolute top-1 right-1 flex size-8 items-center justify-center rounded-full bg-ink/80 text-white">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
              </button>
            </span>
          ))}
        </div>
      ) : (
        <div className="mt-3 flex h-28 items-center justify-center rounded-[22px] border-2 border-dashed border-[#C9C2B2] text-[15px] text-muted">No photos yet</div>
      )}
    </>
  );

  // ---------- step 3: documents ----------
  const docStep = (
    <>
      <span className="text-lg font-extrabold">Documents</span>
      <span className="mt-0.5 text-[14px] text-muted">QA forms, cube results, delivery tickets. A PDF or a photo of the paper copy.</span>
      <DocRows docs={docs} setDocs={setDocs} />
      <DotsMenu
        label="Add a document"
        trigger={{
          className: "mt-3 flex h-16 w-full items-center gap-3 rounded-full border-2 border-dashed border-[#C9C2B2] bg-cream px-[18px] text-left hover:border-indigo",
          content: (
            <>
              <FileAddIcon />
              <span className="text-base font-bold">Add a document</span>
            </>
          ),
        }}
        items={[
          { label: "Upload a file", icon: ICONS.upload, onClick: () => docInput.current?.click() },
          { label: "Paste from clipboard", icon: ICONS.paste, onClick: () => void pasteDocs() },
        ]}
      />
      <input ref={docInput} type="file" accept="application/pdf,.pdf,image/*" multiple className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => { const picked = pendingDocs(e.target.files); setDocs((d) => [...d, ...picked]); e.target.value = ""; }} />
    </>
  );

  return (
    <div className="flex flex-col">
      {isNew ? (
        <ol className="mb-5 grid grid-cols-3 gap-1.5" aria-label="Steps">
          {STEPS.map((s, i) => (
            <li key={s}>
              <button
                type="button"
                disabled={i > step}
                onClick={() => { setError(null); setStep(i); }}
                aria-current={i === step ? "step" : undefined}
                className="flex w-full flex-col items-start gap-1.5 text-left disabled:cursor-default"
              >
                <span className={`h-1.5 w-full rounded-full ${i <= step ? "bg-indigo" : "bg-line"}`} />
                <span className={`text-[13px] font-bold ${i === step ? "text-ink" : "text-muted"}`}>{i + 1}. {s}</span>
              </button>
            </li>
          ))}
        </ol>
      ) : null}

      <div className="flex flex-col">{!isNew || step === 0 ? referenceStep : step === 1 ? photoStep : docStep}</div>

      {error ? <ErrorText>{error}</ErrorText> : null}

      <div className="mt-6 flex gap-2.5">
        {isNew && step > 0 ? (
          <button type="button" onClick={() => { setError(null); setStep(step - 1); }} className={btnBack}>Back</button>
        ) : (
          <button type="button" onClick={onCancel} className={btnBack}>Cancel</button>
        )}
        {isNew && step < 2 ? (
          <button type="button" onClick={next} className={btnMain}>
            {step === 1 && !photos.length ? "Skip" : "Next"}
            <ArrowIcon />
          </button>
        ) : (
          <button type="button" onClick={save} disabled={saving} className={btnMain}>
            {saving ? <ButtonDots /> : <TickIcon />}
            {saving ? "Saving" : isNew ? "Save mark" : "Save"}
          </button>
        )}
      </div>

      {viewer !== null && photos.length ? (
        <PhotoViewer photos={photos.map((p) => ({ id: p.key, url: p.url }))} index={Math.min(viewer, photos.length - 1)} onIndex={setViewer} onClose={() => setViewer(null)} />
      ) : null}
    </div>
  );
}

/** Picked documents, each with a name to type or pick. */
export function DocRows({ docs, setDocs }: { docs: PendingDoc[]; setDocs: (fn: (d: PendingDoc[]) => PendingDoc[]) => void }) {
  return (
    <>
      {docs.map((f) => (
        <div key={f.key} className="mt-3 rounded-[20px] border border-line-soft bg-cream p-3">
          {f.url ? (
            // eslint-disable-next-line @next/next/no-img-element -- a local preview of a picked or pasted picture
            <img src={f.url} alt={`Preview of ${f.file.name}`} className="mb-2 max-h-48 w-full rounded-[14px] border border-line-soft bg-white object-contain" />
          ) : null}
          <div className="flex items-center gap-2">
            <FileIcon />
            <span className="min-w-0 grow truncate text-sm text-muted">{f.file.name}</span>
            <button type="button" onClick={() => setDocs((fs) => fs.filter((x) => x.key !== f.key))} className="h-10 shrink-0 rounded-full px-3 text-sm font-bold text-muted hover:text-ink">
              Remove
            </button>
          </div>
          <span className="mt-2 block text-sm font-bold">What is it?</span>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {DOC_NAMES.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setDocs((fs) => fs.map((x) => (x.key === f.key ? { ...x, name: n } : x)))}
                className={`h-11 rounded-full border-2 px-3.5 text-sm font-bold ${f.name === n ? "border-indigo bg-indigo text-white" : "border-line bg-white hover:border-indigo"}`}
              >
                {n}
              </button>
            ))}
          </div>
          <input
            value={f.name}
            placeholder="Or type a name"
            aria-label="Document name"
            maxLength={60}
            onChange={(e) => setDocs((fs) => fs.map((x) => (x.key === f.key ? { ...x, name: e.target.value } : x)))}
            className="mt-2 h-12 w-full rounded-full border-2 border-line bg-white px-4 text-base font-bold outline-none focus:border-indigo"
          />
        </div>
      ))}
    </>
  );
}

function TickIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12l5 5L20 7" />
    </svg>
  );
}
function ArrowIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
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
export function ImageIcon() {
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
export function FileAddIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#4B4FD6" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
      <path d="M14 3v5h5" />
      <path d="M12 11v6M9 14h6" />
    </svg>
  );
}
