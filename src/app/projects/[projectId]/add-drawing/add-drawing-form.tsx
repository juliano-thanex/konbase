"use client";

import { useCallback, useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { createClient } from "@/lib/supabase/client";
import { uploadWithRetry } from "@/lib/storage";
import { canvasToBlob, openPdf, pageSize, renderPageToCanvas } from "@/lib/pdf";
import { DEFAULT_LAYERS, STANDARD_LAYERS } from "@/lib/layers";
import { ButtonDots } from "@/components/loading-logo";
import { CloseLink, ErrorText, btnPrimary, btnSecondary, chipClass, inputClass } from "@/components/ui";
import { folderOptions, folderPath, referenceFor, takenLayerNames, type Tree } from "@/lib/tree";

const MAX_PDF_BYTES = 100 * 1024 * 1024; // matches the drawings bucket limit
const PREVIEW_LONG_EDGE = 1600;
const THUMB_LONG_EDGE = 180;

type Loaded = { file: File; bytes: ArrayBuffer; doc: PDFDocumentProxy; numPages: number };

function pdfErrorMessage(err: unknown) {
  const name = (err as { name?: string })?.name ?? "";
  if (name === "PasswordException") return "This PDF is locked with a password. Save an unlocked copy and try again.";
  return "That file could not be opened as a PDF. Pick a different file.";
}

/** A new revision replaces the PDF of an existing drawing; marks, photos and files stay. Admins only. */
export type Revision = { markupId: string; reference: string; pageWidth: number; pageHeight: number; oldPaths: string[] };

const EMPTY_TREE: Tree = { folders: [], drawings: [] };

export function AddDrawingForm({ projectId, revision, tree: initialTree = EMPTY_TREE, initialFolderId = null }: { projectId: string; recentReferences: string[]; revision?: Revision; tree?: Tree; initialFolderId?: string | null }) {
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);

  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [opening, setOpening] = useState(false);
  const [pageNumber, setPageNumber] = useState(1);
  const [thumbs, setThumbs] = useState<Record<number, string>>({});
  const [dragging, setDragging] = useState(false);

  const [drawingName, setDrawingName] = useState("");
  const [layers, setLayers] = useState<string[]>(DEFAULT_LAYERS);
  const [customLayers, setCustomLayers] = useState<string[]>([]);
  const [addingOwn, setAddingOwn] = useState(false);
  const [ownName, setOwnName] = useState("");

  const [saving, setSaving] = useState<null | "upload" | "save">(null);
  const [error, setError] = useState<string | null>(null);
  const [sizeOk, setSizeOk] = useState(false);

  // Location: the folder the drawing goes in (Block > Level). That path is what photos are stamped with,
  // plus the drawing's own name if it is given one (like DR-101 in Drainage).
  const [tree, setTree] = useState(initialTree);
  const [folderId, setFolderId] = useState<string | null>(initialFolderId);
  const [picking, setPicking] = useState(!initialFolderId);
  const [newFolder, setNewFolder] = useState<string | null>(null);
  const reference = referenceFor(tree, folderId, drawingName);
  // A layer name is used once per location: names other drawings here already have cannot be picked.
  const taken = takenLayerNames(tree, folderId);
  const isTaken = (n: string) => taken.has(n.trim().toLowerCase());
  const chosen = layers.filter((n) => !isTaken(n));
  const [savedDrawing, setSavedDrawing] = useState<null | { id: string; reference: string; layers: number }>(null);

  async function addFolder() {
    const name = (newFolder ?? "").trim().replace(/\s+/g, " ");
    if (!name) return setNewFolder(null);
    setError(null);
    const id = crypto.randomUUID();
    const { error: e } = await createClient().from("folders").insert({ id, project_id: projectId, parent_id: folderId, name });
    if (e) return setError(e.code === "23505" ? `There is already a location called ${name} there.` : "Could not add the location. Check your signal and try again.");
    setTree({ ...tree, folders: [...tree.folders, { id, parentId: folderId, name, sort: 0 }] });
    setNewFolder(null);
    setFolderId(id);
  }

  // Coming back to this page after a drawing was saved starts a fresh form (the page can be kept in memory).
  const savedRef = useRef(false);
  useEffect(() => {
    if (!savedRef.current) return;
    savedRef.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reset when the page is shown again
    startAgain();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function startAgain() {
    thumbRun.current++;
    setLoaded(null);
    setThumbs({});
    setPageNumber(1);
    setSaving(null);
    setError(null);
    setSavedDrawing(null);
    setDrawingName("");
    setLayers(DEFAULT_LAYERS);
  }


  // Render small page thumbnails one by one, newest file only.
  const thumbRun = useRef(0);
  useEffect(() => {
    if (!loaded || loaded.numPages < 2) return;
    const run = ++thumbRun.current;
    (async () => {
      for (let n = 1; n <= loaded.numPages; n++) {
        if (thumbRun.current !== run) return;
        try {
          const page = await loaded.doc.getPage(n);
          const canvas = await renderPageToCanvas(page, THUMB_LONG_EDGE);
          if (thumbRun.current !== run) return;
          const url = canvas.toDataURL("image/jpeg", 0.7);
          setThumbs((t) => ({ ...t, [n]: url }));
        } catch {
          // A page that will not render just shows its number.
        }
      }
    })();
  }, [loaded]);

  const openFile = useCallback(async (file: File) => {
    setError(null);
    if (file.type && file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) {
      setError("Pick a PDF file. Drawings need to be PDFs.");
      return;
    }
    if (file.size > MAX_PDF_BYTES) {
      setError("That PDF is too big. The limit is 100 MB.");
      return;
    }
    setOpening(true);
    try {
      const bytes = await file.arrayBuffer();
      const doc = await openPdf(bytes);
      thumbRun.current++;
      await loaded?.doc.loadingTask.destroy();
      setThumbs({});
      setPageNumber(1);
      setSizeOk(false);
      setLoaded({ file, bytes, doc, numPages: doc.numPages });
    } catch (err) {
      setError(pdfErrorMessage(err));
    } finally {
      setOpening(false);
    }
  }, [loaded]);

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) openFile(file);
  }

  function toggleLayer(name: string) {
    if (isTaken(name)) return;
    setLayers((l) => (l.includes(name) ? l.filter((x) => x !== name) : [...l, name]));
  }

  function addOwnLayer() {
    const name = ownName.trim().replace(/\s+/g, " ");
    if (!name) {
      setAddingOwn(false);
      return;
    }
    if (isTaken(name)) {
      setError(`${name} is already a layer in this location. Give it another name, like ${name} 2.`);
      return;
    }
    const all = [...STANDARD_LAYERS, ...customLayers];
    const existing = all.find((x) => x.toLowerCase() === name.toLowerCase());
    if (existing) {
      setLayers((l) => (l.includes(existing) ? l : [...l, existing]));
    } else {
      setCustomLayers((c) => [...c, name]);
      setLayers((l) => [...l, name]);
    }
    setOwnName("");
    setAddingOwn(false);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!loaded) return setError("Pick the drawing PDF first.");
    if (revision) return saveRevision(revision, loaded);
    if (!reference) return setError("Pick where this drawing goes, like A1 then Level 7. Or give it a name.");
    if (chosen.length === 0) return setError("Pick at least one layer to mark.");

    const supabase = createClient();
    const markupId = crypto.randomUUID();
    const pdfPath = `${projectId}/${markupId}/drawing.pdf`;
    const previewPath = `${projectId}/${markupId}/preview.jpg`;

    try {
      setSaving("upload");
      const page = await loaded.doc.getPage(pageNumber);
      const size = pageSize(page);
      const previewBlob = await canvasToBlob(await renderPageToCanvas(page, PREVIEW_LONG_EDGE));

      await uploadWithRetry("drawings", pdfPath, new Blob([loaded.bytes], { type: "application/pdf" }), "application/pdf");
      await uploadWithRetry("drawings", previewPath, previewBlob, "image/jpeg");

      setSaving("save");
      const { error: markupError } = await supabase.from("markups").insert({
        id: markupId,
        project_id: projectId,
        reference,
        pdf_path: pdfPath,
        page_number: pageNumber,
        page_width: size.width,
        page_height: size.height,
        preview_path: previewPath,
        folder_id: folderId,
      });
      if (markupError) throw markupError;

      const order = [...STANDARD_LAYERS, ...customLayers];
      const rows = [...chosen]
        .sort((a, b) => order.indexOf(a as (typeof order)[number]) - order.indexOf(b as (typeof order)[number]))
        .map((name, i) => ({ markup_id: markupId, name, sort_order: i }));
      const { error: layersError } = await supabase.from("layers").insert(rows);
      if (layersError) {
        await supabase.from("markups").delete().eq("id", markupId);
        await supabase.storage.from("drawings").remove([pdfPath, previewPath]).catch(() => {});
        setSaving(null);
        return setError(layersError.code === "23505" ? "One of those layers is already in this location. Untick it and try again." : "Could not save the drawing. Check your signal and try again.");
      }

      savedRef.current = true;
      setSaving(null);
      setSavedDrawing({ id: markupId, reference, layers: rows.length });
      router.refresh();
    } catch {
      await supabase.storage.from("drawings").remove([pdfPath, previewPath]).catch(() => {});
      setSaving(null);
      setError("Could not save the drawing. Check your signal and try again.");
    }
  }

  async function saveRevision(rev: Revision, file: Loaded) {
    const supabase = createClient();
    const stamp = Date.now();
    const pdfPath = `${projectId}/${rev.markupId}/drawing-${stamp}.pdf`;
    const previewPath = `${projectId}/${rev.markupId}/preview-${stamp}.jpg`;
    try {
      const page = await file.doc.getPage(pageNumber);
      const size = pageSize(page);
      const off = (a: number, b: number) => Math.abs(a - b) / Math.max(a, b) > 0.02;
      if (!sizeOk && (off(size.width, rev.pageWidth) || off(size.height, rev.pageHeight))) {
        setSizeOk(true);
        setError("This page is a different size or shape from the old one, so the marks may not line up. Check it is the right page, then press the button again to use it anyway.");
        return;
      }
      setSaving("upload");
      const previewBlob = await canvasToBlob(await renderPageToCanvas(page, PREVIEW_LONG_EDGE));
      await uploadWithRetry("drawings", pdfPath, new Blob([file.bytes], { type: "application/pdf" }), "application/pdf");
      await uploadWithRetry("drawings", previewPath, previewBlob, "image/jpeg");
      setSaving("save");
      const { data, error: e } = await supabase
        .from("markups")
        .update({ pdf_path: pdfPath, page_number: pageNumber, page_width: size.width, page_height: size.height, preview_path: previewPath })
        .eq("id", rev.markupId)
        .select("id");
      if (e || !data?.length) throw e ?? new Error("Not allowed");
      // The old revision's files are no longer used.
      await supabase.storage.from("drawings").remove(rev.oldPaths.filter(Boolean)).catch(() => {});
      router.push(`/projects/${projectId}/markups/${rev.markupId}`);
      router.refresh();
    } catch {
      await supabase.storage.from("drawings").remove([pdfPath, previewPath]).catch(() => {});
      setSaving(null);
      setError("Could not save the new revision. Check your signal and try again.");
    }
  }

  const allLayers = [...STANDARD_LAYERS, ...customLayers];

  if (savedDrawing) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center py-10 text-center" role="status">
        <span className="flex size-20 items-center justify-center rounded-full bg-green text-white">
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12l5 5L20 7" />
          </svg>
        </span>
        <h1 className="mt-5 text-[28px] font-extrabold tracking-[-0.6px]">Drawing saved</h1>
        <p className="mt-1.5 max-w-[360px] text-base text-muted">
          <b className="font-bold text-ink">{savedDrawing.reference}</b> is uploaded with {savedDrawing.layers} {savedDrawing.layers === 1 ? "layer" : "layers"}, ready to mark up.
        </p>
        <div className="mt-8 flex w-full max-w-[400px] flex-col gap-2.5">
          <button type="button" onClick={() => router.push(`/projects/${projectId}/markups/${savedDrawing.id}`)} className={btnPrimary}>
            Open the drawing
          </button>
          <button type="button" onClick={startAgain} className={btnSecondary}>
            Add another drawing
          </button>
          <a href={`/projects/${projectId}/markups`} className="mt-1 flex h-11 items-center justify-center text-[15px] font-bold text-muted no-underline hover:text-ink">
            Back to Markups
          </a>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={save} className="flex flex-1 flex-col" noValidate>
      <div className="flex items-center gap-3">
        <CloseLink href={revision ? `/projects/${projectId}/markups/${revision.markupId}` : `/projects/${projectId}/markups`} />
        <h1 className="text-2xl font-extrabold tracking-[-0.5px] lg:text-[28px] lg:tracking-[-0.6px]">{revision ? `New revision of ${revision.reference}` : "Add a drawing"}</h1>
      </div>
      {revision ? (
        <p className="mt-2 text-[15px] leading-snug text-muted">Pick the newer PDF. Every mark, photo and document stays where it is, so use the same sheet at the same size.</p>
      ) : null}

      <input
        ref={fileInput}
        type="file"
        accept="application/pdf,.pdf"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) openFile(f);
          e.target.value = "";
        }}
      />

      {!loaded ? (
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          disabled={opening}
          className={`mt-[18px] flex min-h-[180px] flex-col items-center justify-center gap-2 rounded-card-lg border-2 border-dashed p-6 text-center transition-colors ${
            dragging ? "border-indigo bg-indigo-tint" : "border-line bg-cream hover:border-indigo"
          }`}
        >
          {opening ? (
            <ButtonDots size={40} onLight />
          ) : (
            <span className="flex size-14 items-center justify-center rounded-full bg-[#FCE4E1] text-sm font-extrabold text-[#B4372A]">PDF</span>
          )}
          <span className="text-lg font-bold">{opening ? "Opening the PDF" : "Pick the drawing PDF"}</span>
          <span className="text-[15px] text-muted">
            <span className="lg:hidden">From your phone or files</span>
            <span className="hidden lg:inline">Or drop it here</span>
          </span>
        </button>
      ) : (
        <div
          className="mt-[18px] flex flex-col gap-3 rounded-[22px] border border-line-soft bg-cream p-2 pl-2.5 lg:p-4"
          onDragOver={(e) => e.preventDefault()}
          onDrop={onDrop}
        >
          <div className="flex items-center gap-3">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[#FCE4E1] text-xs font-extrabold text-[#B4372A]">PDF</span>
            <div className="flex min-w-0 grow flex-col gap-0.5">
              <span className="truncate text-[15px] font-bold">{loaded.file.name}</span>
              <span className="text-[13px] text-muted">
                {loaded.numPages > 1 ? `Page ${pageNumber} of ${loaded.numPages}` : "1 page"}
              </span>
            </div>
            <button
              type="button"
              onClick={() => fileInput.current?.click()}
              disabled={!!saving || opening}
              className="h-10 shrink-0 rounded-full border-2 border-line px-3.5 text-sm font-bold hover:border-indigo"
            >
              {opening ? "Opening" : "Change"}
            </button>
          </div>

          {loaded.numPages > 1 ? (
            <div className="flex flex-col gap-2 pb-1">
              <span className="px-1 text-[13px] text-muted">Pick the page to mark</span>
              <div className="-mx-2 flex gap-2 overflow-x-auto px-2 pb-1 lg:-mx-4 lg:px-4" role="radiogroup" aria-label="Page">
                {Array.from({ length: loaded.numPages }, (_, i) => i + 1).map((n) => {
                  const on = n === pageNumber;
                  return (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      aria-label={`Page ${n}`}
                      onClick={() => { setPageNumber(n); setSizeOk(false); setError(null); }}
                      className={`flex w-[76px] shrink-0 flex-col items-center gap-1 rounded-[14px] bg-white p-1.5 ${
                        on ? "border-[3px] border-indigo text-[#2F31A0]" : "border-2 border-line-soft text-muted"
                      }`}
                    >
                      <span className="flex h-[60px] w-full items-center justify-center overflow-hidden">
                        {thumbs[n] ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={thumbs[n]} alt="" className="max-h-full max-w-full object-contain" />
                        ) : (
                          <span className="h-full w-full animate-pulse rounded bg-paper" />
                        )}
                      </span>
                      <span className="text-xs font-bold">Page {n}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </div>
      )}

      {revision ? null : (
      <>
      <span className="mt-[22px] text-lg font-extrabold lg:text-[17px]">Location</span>
      <span className="mt-1 text-sm text-muted">Where it goes under Markups, like A1, then Level 7.</span>
      <div className="mt-2 overflow-hidden rounded-[22px] border-2 border-line bg-white">
        <button type="button" onClick={() => setPicking((o) => !o)} aria-expanded={picking} className="flex min-h-[60px] w-full items-center gap-3 px-4 text-left">
          <FolderGlyph />
          <span className="flex min-w-0 grow flex-wrap items-center gap-x-1.5 text-[17px] font-extrabold">
            {folderId ? (
              folderPath(tree, folderId).map((f, i, a) => (
                <span key={f.id} className="flex items-center gap-1.5">
                  <span className={i === a.length - 1 ? "text-ink" : "text-muted"}>{f.name}</span>
                  {i < a.length - 1 ? <span className="text-muted">›</span> : null}
                </span>
              ))
            ) : (
              <span className="text-muted">Pick a location</span>
            )}
          </span>
          <span className="shrink-0 text-[15px] font-bold text-indigo">{picking ? "Done" : "Change"}</span>
        </button>
        {picking ? (
          <div className="border-t-2 border-line-soft p-1.5" role="radiogroup" aria-label="Location">
            <div className="max-h-[320px] overflow-y-auto">
              {folderOptions(tree).map((f) => {
                const on = f.id === folderId;
                return (
                  <button
                    key={f.id}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    aria-label={f.label}
                    onClick={() => { setFolderId(f.id); setPicking(false); setNewFolder(null); }}
                    className={`flex h-12 w-full items-center gap-2.5 rounded-xl pr-3 text-left text-base ${on ? "bg-indigo font-extrabold text-white" : "font-bold text-ink hover:bg-paper"}`}
                    style={{ paddingLeft: 12 + f.depth * 22 }}
                  >
                    <FolderGlyph on={on} />
                    <span className="min-w-0 grow truncate">{f.name}</span>
                    {on ? <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5L20 7" /></svg> : null}
                  </button>
                );
              })}
              {!tree.folders.length ? <p className="px-3 py-2 text-[15px] text-muted">No locations yet. Add the first one, like A1.</p> : null}
            </div>
            {newFolder === null ? (
              <button type="button" onClick={() => setNewFolder("")} className="flex h-12 w-full items-center gap-2 rounded-xl px-3 text-left text-[15px] font-bold text-indigo hover:bg-paper">
                <span className="text-lg leading-none">+</span> New location{folderId ? ` inside ${folderPath(tree, folderId).slice(-1)[0]?.name ?? ""}` : ""}
              </button>
            ) : (
              <div className="flex items-center gap-2 p-1.5">
                <input
                  autoFocus
                  aria-label="New location name"
                  placeholder={folderId ? "Like Level 2" : "Like A1 or Drainage"}
                  maxLength={60}
                  value={newFolder}
                  onChange={(e) => setNewFolder(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") { e.preventDefault(); void addFolder(); }
                    if (e.key === "Escape") setNewFolder(null);
                  }}
                  className={`${inputClass} h-12 min-w-0 grow text-base font-bold`}
                />
                <button type="button" onClick={addFolder} className="h-12 shrink-0 rounded-full bg-indigo px-5 text-base font-bold text-white">Add</button>
              </div>
            )}
          </div>
        ) : null}
      </div>

      <label htmlFor="dname" className="mt-[22px] text-lg font-extrabold lg:text-[17px]">
        Drawing name <span className="font-semibold text-muted">(if it needs one)</span>
      </label>
      <span className="mt-1 text-sm text-muted">Leave it empty when the location says it all. Use it for sheets, like DR-101.</span>
      <input
        id="dname"
        autoComplete="off"
        maxLength={60}
        placeholder={folderId ? "Leave empty, or like DR-101" : "Like Level 2 or DR-101"}
        className={`${inputClass} mt-2 h-14 text-[17px] font-bold`}
        value={drawingName}
        onChange={(e) => setDrawingName(e.target.value)}
      />
      {reference ? (
        <span className="mt-2 text-sm text-muted">
          Photos will say: <b className="font-bold text-ink">{reference}</b>
        </span>
      ) : null}

      <span className="mt-6 text-lg font-extrabold lg:text-[17px]">Layers on this drawing</span>
      <span className="mt-1 text-sm text-muted">
        Tap the ones you will mark. You can add more later.{taken.size ? " Greyed ones are already on another drawing here." : ""}
      </span>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {allLayers.map((name) => {
          const used = isTaken(name);
          const on = !used && layers.includes(name);
          return (
            <button
              key={name}
              type="button"
              aria-pressed={on}
              aria-disabled={used || undefined}
              aria-label={used ? `${name}, already in this location` : undefined}
              onClick={() => toggleLayer(name)}
              className={used ? "h-12 cursor-not-allowed rounded-full border-2 border-dashed border-line px-4 text-base font-bold text-[#A39D90] line-through" : chipClass(on)}
            >
              {name}
            </button>
          );
        })}
        {addingOwn ? (
          <span className="flex h-12 items-center gap-1 rounded-full border-2 border-indigo bg-white pr-1 pl-4">
            <input
              autoFocus
              aria-label="Your own layer name"
              placeholder="Layer name"
              maxLength={40}
              className="w-32 bg-transparent text-base font-bold outline-none"
              value={ownName}
              onChange={(e) => setOwnName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") { e.preventDefault(); addOwnLayer(); }
                if (e.key === "Escape") { setOwnName(""); setAddingOwn(false); }
              }}
              onBlur={addOwnLayer}
            />
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={addOwnLayer} className="h-9 rounded-full bg-indigo px-3.5 text-sm font-bold text-white">
              Add
            </button>
          </span>
        ) : (
          <button
            type="button"
            onClick={() => setAddingOwn(true)}
            className="h-12 rounded-full border-2 border-dashed border-[#BDB6A6] px-4 text-base font-bold hover:border-indigo"
          >
            + Your own
          </button>
        )}
      </div>
      </>
      )}

      {error ? <ErrorText>{error}</ErrorText> : null}

      <div className="grow" />
      <div className="sticky bottom-0 -mx-5 mt-6 bg-gradient-to-t from-paper from-70% to-transparent px-5 pt-4 pb-7 lg:static lg:mx-0 lg:flex lg:justify-end lg:gap-2.5 lg:bg-none lg:p-0 lg:pt-7">
        <a href={revision ? `/projects/${projectId}/markups/${revision.markupId}` : `/projects/${projectId}/markups`} className={`${btnSecondary} hidden lg:flex lg:h-[54px] lg:w-auto`}>
          Cancel
        </a>
        <button type="submit" disabled={!!saving || opening} className={`${btnPrimary} lg:h-[54px] lg:w-auto lg:px-7 lg:text-base`}>
          {saving ? <ButtonDots /> : null}
          {saving === "upload" ? "Uploading drawing" : saving === "save" ? "Saving" : revision ? (sizeOk && error ? "Use it anyway" : "Save new revision") : "Save drawing"}
        </button>
      </div>
    </form>
  );
}

function FolderGlyph({ on }: { on?: boolean }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill={on ? "rgba(255,255,255,0.25)" : "#E7E7FB"} stroke={on ? "#fff" : "#4B4FD6"} strokeWidth="2" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z" />
    </svg>
  );
}
