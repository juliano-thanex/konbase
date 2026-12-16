"use client";

/**
 * Offline-safe upload queue for photos and files (build step 10).
 * Everything is written to IndexedDB first, then uploaded. If there is no signal it waits and
 * tries again when the phone is back online, even after the app is closed and reopened.
 *
 * The bytes are stored as an ArrayBuffer, not a Blob: Safari often cannot read a Blob back out of
 * IndexedDB ("WebKitBlobResource error"), which would leave uploads stuck forever.
 */

import { createClient } from "@/lib/supabase/client";
import { alreadyThere, type Bucket } from "@/lib/storage";

type Meta = {
  id: string; // also the database row id, so a retry never adds the row twice
  /** The mark it belongs to; for RFI attachments, the update's id. */
  markId: string;
  kind: "photo" | "file";
  /** Where the row goes. Left out by marks and by items saved before RFIs existed: then it follows kind. */
  table?: "mark_photos" | "mark_files" | "rfi_files";
  bucket: Bucket;
  path: string;
  contentType: string;
  row: Record<string, unknown>;
  createdAt: number;
  tries: number;
};
/** What callers hand in. */
export type QueueItem = Meta & { blob: Blob };
/** What is kept on the device. `blob` only on items saved by the first version. */
export type StoredItem = Meta & { data?: ArrayBuffer; blob?: Blob };

const DB = "konbase";
const STORE = "uploads";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); resolve(req.result); };
    t.onerror = () => { db.close(); reject(t.error); };
    t.onabort = () => { db.close(); reject(t.error); };
  });
}

const all = () => tx<StoredItem[]>("readonly", (s) => s.getAll() as IDBRequest<StoredItem[]>);
const put = (item: StoredItem) => tx("readwrite", (s) => s.put(item));
const remove = (id: string) => tx("readwrite", (s) => s.delete(id));

// ---- state shared with the UI ----
type Snapshot = { items: StoredItem[]; busy: boolean; offline: boolean; failed: number };
let snapshot: Snapshot = { items: [], busy: false, offline: false, failed: 0 };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function subscribeQueue(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export const getQueueSnapshot = () => snapshot;
const EMPTY: Snapshot = { items: [], busy: false, offline: false, failed: 0 };
export const getServerQueueSnapshot = () => EMPTY;
export function clearFailed() {
  snapshot = { ...snapshot, failed: 0 };
  emit();
}

async function refresh(extra: Partial<Snapshot> = {}) {
  const items = await all().catch(() => [] as StoredItem[]);
  items.sort((a, b) => a.createdAt - b.createdAt);
  snapshot = { ...snapshot, ...extra, items };
  emit();
}

/** A preview address for a waiting photo, made once per item. */
const urls = new Map<string, string>();
export function itemUrl(item: StoredItem) {
  let url = urls.get(item.id);
  if (!url) {
    const blob = item.data ? new Blob([item.data], { type: item.contentType }) : item.blob ?? null;
    if (!blob) return null;
    url = URL.createObjectURL(blob);
    urls.set(item.id, url);
  }
  return url;
}

export async function enqueue(items: QueueItem[]) {
  for (const { blob, ...meta } of items) {
    await put({ ...meta, data: await blob.arrayBuffer() });
  }
  await refresh();
  void processQueue();
}

function isPermanent(error: unknown) {
  const e = error as { status?: number; statusCode?: string | number; code?: string; message?: string } | null;
  const status = Number(e?.status ?? e?.statusCode ?? 0);
  if (e?.code === "23503") return true; // the mark was removed
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

let running: Promise<void> | null = null;

export function processQueue(): Promise<void> {
  running ??= (async () => {
    let failed = 0;
    try {
      await refresh({ busy: true });
      const supabase = createClient();
      for (const item of snapshot.items) {
        if (typeof navigator !== "undefined" && !navigator.onLine) break;
        // Items from the first version kept a Blob; turn it into bytes, or give up if Safari lost it.
        let body: ArrayBuffer | null = item.data ?? null;
        if (!body && item.blob) body = await item.blob.arrayBuffer().catch(() => null);
        if (!body) {
          await remove(item.id);
          failed++;
          continue;
        }
        try {
          const up = await supabase.storage
            .from(item.bucket)
            .upload(item.path, new Blob([body], { type: item.contentType }), { contentType: item.contentType, upsert: false });
          if (up.error && !alreadyThere(up.error)) throw up.error;
          const table = item.table ?? (item.kind === "photo" ? "mark_photos" : "mark_files");
          const ins = await supabase.from(table).insert({ id: item.id, ...item.row });
          if (ins.error && ins.error.code !== "23505") throw ins.error; // 23505: already saved
          await remove(item.id);
          window.dispatchEvent(new CustomEvent("kb:uploaded", { detail: { markId: item.markId, kind: item.kind, table } }));
        } catch (error) {
          console.warn("Konbase upload failed", item.path, error);
          if (isPermanent(error)) {
            await remove(item.id);
            failed++;
          } else {
            await put({ ...item, data: body, blob: undefined, tries: item.tries + 1 });
            break; // probably no signal: stop and try again later
          }
        }
        await refresh();
      }
    } finally {
      await refresh({
        busy: false,
        offline: typeof navigator !== "undefined" && !navigator.onLine,
        failed: snapshot.failed + failed,
      });
      running = null;
    }
  })();
  return running;
}

let started = false;
/** Start the background retries once per page. */
export function startQueue() {
  if (started || typeof window === "undefined") return;
  started = true;
  if (process.env.NODE_ENV !== "production") Object.assign(window, { __kbQueue: { enqueue, processQueue, getQueueSnapshot } });
  const kick = () => void processQueue();
  window.addEventListener("online", () => { snapshot = { ...snapshot, offline: false }; kick(); });
  window.addEventListener("offline", () => { snapshot = { ...snapshot, offline: true }; emit(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") kick(); });
  setInterval(() => { if (snapshot.items.length) kick(); }, 30_000);
  kick();
}
