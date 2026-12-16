"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createClient } from "@/lib/supabase/client";
import { readClipboardImages, usePastedImages } from "@/lib/paste";
import { signedUrls } from "@/lib/storage";
import { getQueueSnapshot, getServerQueueSnapshot, itemUrl, subscribeQueue } from "@/lib/upload-queue";
import { queueRfiFiles } from "@/lib/rfi-files";
import { PhotoViewer } from "../markups/[markupId]/photo-viewer";
import { D, Icon, btnPrimary, btnSecondary } from "./rfi-ui";

/** A file waiting in the update box, before Save. */
export type DraftFile = { id: string; file: File; url: string | null };
export type Draft = { text: string; files: DraftFile[] };
export const EMPTY_DRAFT: Draft = { text: "", files: [] };

export const draftFiles = (files: File[]): DraftFile[] =>
  files.map((file) => ({ id: crypto.randomUUID(), file, url: file.type.startsWith("image/") ? URL.createObjectURL(file) : null }));

type Update = { id: string; number: number; body: string; editedAt: string | null; by: string | null; at: string };
type Stored = { id: string; updateId: string; name: string; path: string; mime: string | null; url: string | null };

const COLUMNS = "id, number, body, edited_at, created_by, created_at";
const toUpdate = (u: { id: string; number: number; body: string; edited_at: string | null; created_by: string | null; created_at: string }): Update => ({
  id: u.id,
  number: u.number,
  body: u.body,
  editedAt: u.edited_at,
  by: u.created_by,
  at: u.created_at,
});
const isPicture = (mime: string | null) => !!mime && mime.startsWith("image/");

/** What the files bucket takes: PDFs and pictures. Anything else is turned away before Save, not after. */
const ACCEPT = ".pdf,application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif";
const allowed = (f: File) => /^(application\/pdf|image\/(jpeg|png|webp|heic|heif))$/.test(f.type) || /\.(pdf|jpe?g|png|webp|heic|heif)$/i.test(f.name);

const when = (at: string) => {
  const d = new Date(at);
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" })}, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" })}`;
};

export function DocIcon({ size = 22 }: { size?: number }) {
  return (
    <span className="text-indigo">
      <Icon d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4" size={size} />
    </span>
  );
}

async function download(path: string, name: string) {
  const { data } = await createClient().storage.from("files").createSignedUrl(path, 300, { download: name });
  if (!data?.signedUrl) return;
  const a = document.createElement("a");
  a.href = data.signedUrl;
  a.rel = "noopener";
  a.click();
}

/**
 * The notes trail: the update box on top (type, paste, upload, save), then the updates, newest first.
 * Only the latest shows; the rest fold under Earlier. Nothing is ever replaced: an edited update says "edited".
 */
export function Trail({
  projectId,
  rfiId,
  people,
  me,
  canEdit,
  draft,
  setDraft,
  onPosted,
  dropToRef,
}: {
  projectId: string;
  rfiId: string;
  people: Record<string, string>;
  me: string | null;
  canEdit: boolean;
  draft: Draft;
  setDraft: (fn: (d: Draft) => Draft) => void;
  onPosted: (latest: { body: string; at: string; count: number }) => void;
  /** Files dropped anywhere on the panel come here, through the same check as Upload. */
  dropToRef: { current: ((files: File[]) => void) | null };
}) {
  const [updates, setUpdates] = useState<Update[] | null>(null);
  const [files, setFiles] = useState<Stored[]>([]);
  const [earlier, setEarlier] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [viewer, setViewer] = useState<{ photos: { id: string; url: string | null }[]; index: number } | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const pick = useRef<HTMLInputElement>(null);
  const queue = useSyncExternalStore(subscribeQueue, getQueueSnapshot, getServerQueueSnapshot);

  const add = (list: File[]) => {
    if (!list.length) return;
    const ok = list.filter(allowed);
    const no = list.filter((f) => !allowed(f));
    setNote(no.length ? `${no.length === 1 ? no[0].name : `${no.length} files`} cannot be added. Use PDFs or pictures.` : null);
    if (ok.length) setDraft((d) => ({ ...d, files: [...d.files, ...draftFiles(ok)] }));
  };
  usePastedImages(add, canEdit);
  useEffect(() => {
    dropToRef.current = add;
  });

  async function loadFiles(ids: string[]) {
    if (!ids.length) return setFiles([]);
    const { data } = await createClient().from("rfi_files").select("id, update_id, name, storage_path, mime_type, created_at").in("update_id", ids).order("created_at");
    const rows = data ?? [];
    const urls = await signedUrls("files", rows.filter((f) => isPicture(f.mime_type)).map((f) => f.storage_path));
    setFiles(rows.map((f) => ({ id: f.id, updateId: f.update_id, name: f.name, path: f.storage_path, mime: f.mime_type, url: urls[f.storage_path] ?? null })));
  }

  useEffect(() => {
    let gone = false;
    (async () => {
      const { data } = await createClient().from("rfi_updates").select(COLUMNS).eq("rfi_id", rfiId).order("number", { ascending: false });
      if (gone) return;
      const list = (data ?? []).map(toUpdate);
      setUpdates(list);
      await loadFiles(list.map((u) => u.id));
    })();
    return () => {
      gone = true;
    };
  }, [rfiId]);

  // When a waiting attachment finishes uploading, show the stored copy.
  const ids = useRef<string[]>([]);
  useEffect(() => {
    ids.current = (updates ?? []).map((u) => u.id);
  });
  useEffect(() => {
    const done = (e: Event) => {
      const d = (e as CustomEvent<{ markId: string; table?: string }>).detail;
      if (d?.table === "rfi_files" && ids.current.includes(d.markId)) void loadFiles(ids.current);
    };
    window.addEventListener("kb:uploaded", done);
    return () => window.removeEventListener("kb:uploaded", done);
  }, []);

  const ready = !!draft.text.trim() || !!draft.files.length;
  async function save() {
    if (!ready || busy) return;
    setBusy(true);
    setNote(null);
    const supabase = createClient();
    const { data, error } = await supabase.from("rfi_updates").insert({ rfi_id: rfiId, body: draft.text.trim() }).select(COLUMNS).single();
    if (error || !data) {
      setBusy(false);
      return setNote(error?.code === "42501" ? "You cannot add updates on this project" : "Could not save. Check your signal and try again.");
    }
    const u = toUpdate(data);
    const sent = draft.files;
    setUpdates((list) => [u, ...(list ?? [])]);
    setDraft(() => EMPTY_DRAFT);
    onPosted({ body: u.body, at: u.at, count: (updates?.length ?? 0) + 1 });
    try {
      await queueRfiFiles({ projectId, rfiId, updateId: u.id }, sent.map((f) => f.file));
    } catch {
      setNote("The update is saved, but its files could not be added. Add them again.");
    }
    sent.forEach((f) => f.url && URL.revokeObjectURL(f.url));
    setBusy(false);
  }

  async function edit(u: Update, body: string): Promise<boolean> {
    const { data, error } = await createClient().from("rfi_updates").update({ body }).eq("id", u.id).select(COLUMNS).maybeSingle();
    if (error || !data) return false;
    const fresh = toUpdate(data);
    setUpdates((list) => (list ?? []).map((x) => (x.id === u.id ? fresh : x)));
    if (updates?.[0]?.id === u.id) onPosted({ body: fresh.body, at: fresh.at, count: updates.length });
    return true;
  }

  async function paste() {
    const got = await readClipboardImages();
    if (got === null) {
      box.current?.focus();
      return setNote(/Mac|iPhone|iPad/.test(navigator.userAgent) ? "Press Cmd+V to paste" : "Press Ctrl+V to paste");
    }
    if (!got.length) return setNote("No picture copied");
    add(got);
  }

  const card = (u: Update) => (
    <UpdateCard
      key={u.id}
      u={u}
      by={(u.by && people[u.by]) || "Someone"}
      mine={canEdit && !!me && u.by === me}
      files={files.filter((f) => f.updateId === u.id)}
      waiting={queue.items.filter((i) => i.markId === u.id)}
      onEdit={(body) => edit(u, body)}
      onView={(photos, index) => setViewer({ photos, index })}
    />
  );

  return (
    <section aria-label="Updates" className="mt-1">
      {canEdit ? (
        <div className="sticky top-[70px] z-10 -mx-1 bg-paper px-1 pt-3 pb-2.5">
          <div className="rounded-[22px] border border-line-soft bg-cream p-3">
            <div className="rounded-[18px] border-2 border-line bg-white focus-within:border-indigo">
              <textarea
                ref={box}
                rows={2}
                aria-label="New update"
                placeholder="Update"
                value={draft.text}
                maxLength={5000}
                onChange={(e) => {
                  const text = e.target.value;
                  setDraft((d) => ({ ...d, text }));
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    void save();
                  }
                }}
                className="block field-sizing-content max-h-40 min-h-[60px] w-full resize-none rounded-[18px] bg-transparent px-3.5 py-2.5 text-base outline-none placeholder:text-[#77726a]"
              />
              {draft.files.length ? (
                <div className="flex max-h-[140px] flex-wrap gap-2 overflow-y-auto px-3 pt-2.5 pb-3">
                  {draft.files.map((f) => (
                    <span key={f.id} className="relative flex items-center">
                      {f.url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={f.url} alt={f.file.name} className="size-14 rounded-xl object-cover" />
                      ) : (
                        <span className="flex h-11 max-w-[220px] items-center gap-2 rounded-xl bg-paper pr-9 pl-2.5 text-[13px] font-bold">
                          <DocIcon />
                          <span className="truncate">{f.file.name}</span>
                        </span>
                      )}
                      <button
                        type="button"
                        aria-label={`Remove ${f.file.name}`}
                        onClick={() => {
                          if (f.url) URL.revokeObjectURL(f.url);
                          setDraft((d) => ({ ...d, files: d.files.filter((x) => x.id !== f.id) }));
                        }}
                        className={`absolute flex size-7 items-center justify-center rounded-full bg-ink text-white ${f.url ? "-top-1.5 -right-1.5" : "right-1"}`}
                      >
                        <Icon d={D.x} size={13} w={3} />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
            <div className="mt-2 flex gap-1.5 lg:gap-2">
              <button type="button" onClick={paste} className={`${btnSecondary} h-11 !gap-1.5 !px-3 lg:!px-3.5`}>
                <Icon d="M8 4H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-1M9 3h6v3H9z" /> Paste
              </button>
              <button type="button" onClick={() => pick.current?.click()} className={`${btnSecondary} h-11 !gap-1.5 !px-3 lg:!px-3.5`}>
                <Icon d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" /> Upload
              </button>
              <input
                ref={pick}
                type="file"
                multiple
                accept={ACCEPT}
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(e) => {
                  add([...(e.target.files ?? [])]);
                  e.target.value = "";
                }}
              />
              <button type="button" onClick={save} disabled={!ready || busy} className={`${btnPrimary} ml-auto h-11 !gap-1.5 !px-3.5 lg:!px-4`}>
                <Icon d={D.tick} w={2.8} /> Save
              </button>
            </div>
            {note ? <p role="status" className="mt-2 px-1 text-[14px] font-bold text-muted">{note}</p> : null}
          </div>
        </div>
      ) : null}

      <h2 className="mt-2 mb-2 px-1 text-[17px] font-extrabold">Updates</h2>
      {updates === null ? (
        <div className="h-24 animate-pulse rounded-[20px] bg-cream" />
      ) : updates.length ? (
        <>
          <ol className="flex flex-col gap-2.5">{card(updates[0])}</ol>
          {updates.length > 1 ? (
            <button type="button" onClick={() => setEarlier((x) => !x)} aria-expanded={earlier} className="my-1 flex h-11 items-center gap-2 rounded-full px-3 text-[15px] font-bold text-indigo hover:bg-cream">
              <span className={`transition-transform ${earlier ? "rotate-90" : ""}`}><Icon d="m9 6 6 6-6 6" size={18} w={2.6} /></span>
              Earlier
              <span className="rounded-full bg-[#ECE7DC] px-2 py-0.5 text-xs font-extrabold text-muted tabular-nums">{updates.length - 1}</span>
            </button>
          ) : null}
          {earlier ? <ol className="flex flex-col gap-2.5">{updates.slice(1).map(card)}</ol> : null}
        </>
      ) : (
        <p className="py-6 text-center text-[15px] text-muted">No updates yet</p>
      )}

      {viewer ? <PhotoViewer photos={viewer.photos} index={viewer.index} onIndex={(index) => setViewer({ ...viewer, index })} onClose={() => setViewer(null)} /> : null}
    </section>
  );
}

function UpdateCard({
  u,
  by,
  mine,
  files,
  waiting,
  onEdit,
  onView,
}: {
  u: Update;
  by: string;
  mine: boolean;
  files: Stored[];
  waiting: ReturnType<typeof getQueueSnapshot>["items"];
  onEdit: (body: string) => Promise<boolean>;
  onView: (photos: { id: string; url: string | null }[], index: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const photos = files.filter((f) => isPicture(f.mime));
  const docs = files.filter((f) => !isPicture(f.mime));
  const canSave = draft !== null && (!!draft.trim() || files.length + waiting.length > 0);
  return (
    <li className="rounded-[20px] border border-line-soft bg-cream p-4 shadow-[0_1px_2px_rgba(26,25,23,0.04)]">
      <div className="flex min-h-7 items-center gap-2 text-[13px]">
        <span aria-label={`Update ${u.number}`} className="flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full bg-indigo-tint px-1.5 text-[13px] font-extrabold text-indigo-dark tabular-nums">
          {u.number}
        </span>
        <span className="min-w-0">
          <b className="text-[14px] font-extrabold">{by}</b> <span className="text-muted">{when(u.at)}{u.editedAt ? " · edited" : ""}</span>
        </span>
        {mine && draft === null ? (
          <button type="button" onClick={() => { setFailed(false); setDraft(u.body); }} className="-my-2 ml-auto flex h-11 shrink-0 items-center gap-1.5 rounded-full px-2.5 font-bold text-indigo hover:bg-paper">
            <Icon d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" size={15} /> Edit
          </button>
        ) : null}
      </div>
      {draft !== null ? (
        <div className="mt-1.5">
          <textarea
            autoFocus
            rows={3}
            aria-label="Edit update"
            value={draft}
            maxLength={5000}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                setDraft(null);
              }
            }}
            className="w-full rounded-[18px] border-2 border-line bg-white px-4 py-2.5 text-base text-ink outline-none focus:border-indigo"
          />
          {failed ? <p role="alert" className="mt-1 text-sm font-bold text-[#A02E22]">Could not save. Try again.</p> : null}
          <div className="mt-1.5 flex justify-end gap-2">
            <button type="button" onClick={() => setDraft(null)} className={`${btnSecondary} h-11`}>
              <Icon d={D.x} /> Cancel
            </button>
            <button
              type="button"
              disabled={!canSave}
              onClick={async () => {
                const body = draft.trim();
                if (body === u.body) return setDraft(null);
                if (await onEdit(body)) setDraft(null);
                else setFailed(true);
              }}
              className={`${btnPrimary} h-11`}
            >
              <Icon d={D.tick} w={2.8} /> Save
            </button>
          </div>
        </div>
      ) : u.body ? (
        <p className="mt-1 text-[15px] leading-[1.5] break-words whitespace-pre-wrap">{u.body}</p>
      ) : null}
      {photos.length || waiting.some((w) => w.kind === "photo") ? (
        <div className="mt-2.5 grid grid-cols-3 gap-2">
          {photos.map((p, i) => (
            <button
              key={p.id}
              type="button"
              aria-label={`Open ${p.name}`}
              onClick={() => onView(photos.map((x) => ({ id: x.id, url: x.url })), i)}
              className="aspect-[4/3] overflow-hidden rounded-xl bg-[#CFC8B8]"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {p.url ? <img src={p.url} alt="" className="size-full object-cover" /> : null}
            </button>
          ))}
          {waiting.filter((w) => w.kind === "photo").map((w) => {
            const url = itemUrl(w);
            return (
              <span key={w.id} className="relative aspect-[4/3] overflow-hidden rounded-xl bg-[#CFC8B8]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {url ? <img src={url} alt="" className="size-full object-cover opacity-60" /> : null}
                <span className="absolute inset-x-1 bottom-1 rounded-full bg-ink/80 px-2 py-0.5 text-center text-[11px] font-bold text-white">Uploading</span>
              </span>
            );
          })}
        </div>
      ) : null}
      {docs.map((f) => (
        <button key={f.id} type="button" onClick={() => download(f.path, f.name)} className="mt-2 flex min-h-11 w-full items-center gap-2.5 rounded-xl border border-line-soft bg-white px-3 text-left text-[14px] font-bold hover:border-indigo">
          <DocIcon />
          <span className="min-w-0 truncate">{f.name}</span>
        </button>
      ))}
      {waiting.filter((w) => w.kind === "file").map((w) => (
        <span key={w.id} className="mt-2 flex min-h-11 w-full items-center gap-2.5 rounded-xl border border-dashed border-line bg-white px-3 text-[14px] font-bold text-muted">
          <DocIcon />
          <span className="min-w-0 truncate">{String(w.row.name ?? "File")}</span>
          <span className="ml-auto shrink-0 text-[12px]">Uploading</span>
        </span>
      ))}
    </li>
  );
}
