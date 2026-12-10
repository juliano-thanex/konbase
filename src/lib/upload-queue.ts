"use client";

/**
 * Offline-safe upload queue for photos and files (build step 10).
 * Everything is written to IndexedDB first, then uploaded. If there is no signal it waits and
 * tries again when the phone is back online, even after the app is closed and reopened.
 */

import { createClient } from "@/lib/supabase/client";
import type { Bucket } from "@/lib/storage";

export type QueueItem = {
  id: string; // also the database row id, so a retry never adds the row twice
  markId: string;
  kind: "photo" | "file";
  bucket: Bucket;
  path: string;
  blob: Blob;
  contentType: string;
  row: Record<string, unknown>;
  createdAt: number;
  tries: number;
};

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
  });
}

const all = () => tx<QueueItem[]>("readonly", (s) => s.getAll() as IDBRequest<QueueItem[]>);
const put = (item: QueueItem) => tx("readwrite", (s) => s.put(item));
const remove = (id: string) => tx("readwrite", (s) => s.delete(id));

// ---- state shared with the UI ----
type Snapshot = { items: QueueItem[]; busy: boolean; offline: boolean };
let snapshot: Snapshot = { items: [], busy: false, offline: false };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function subscribeQueue(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
export const getQueueSnapshot = () => snapshot;
const EMPTY: Snapshot = { items: [], busy: false, offline: false };
export const getServerQueueSnapshot = () => EMPTY;

async function refresh(extra: Partial<Snapshot> = {}) {
  const items = await all().catch(() => [] as QueueItem[]);
  items.sort((a, b) => a.createdAt - b.createdAt);
  snapshot = { ...snapshot, ...extra, items };
  emit();
}

export async function enqueue(items: QueueItem[]) {
  for (const item of items) await put(item);
  await refresh();
  void processQueue();
}

function isPermanent(error: unknown) {
  const e = error as { status?: number; statusCode?: string | number; code?: string } | null;
  const status = Number(e?.status ?? e?.statusCode ?? 0);
  // 23503: the mark was removed. 4xx other than timeouts and rate limits will not get better.
  if (e?.code === "23503") return true;
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}

let running: Promise<void> | null = null;

export function processQueue(): Promise<void> {
  running ??= (async () => {
    try {
      await refresh({ busy: true });
      const supabase = createClient();
      for (const item of snapshot.items) {
        if (typeof navigator !== "undefined" && !navigator.onLine) break;
        try {
          const up = await supabase.storage.from(item.bucket).upload(item.path, item.blob, { contentType: item.contentType, upsert: true });
          if (up.error) throw up.error;
          const table = item.kind === "photo" ? "mark_photos" : "mark_files";
          const ins = await supabase.from(table).insert({ id: item.id, ...item.row });
          if (ins.error && ins.error.code !== "23505") throw ins.error; // 23505: already saved
          await remove(item.id);
          window.dispatchEvent(new CustomEvent("kb:uploaded", { detail: { markId: item.markId, kind: item.kind } }));
        } catch (error) {
          if (isPermanent(error)) {
            await remove(item.id);
          } else {
            await put({ ...item, tries: item.tries + 1 });
            break; // probably no signal: stop and try again later
          }
        }
        await refresh();
      }
    } finally {
      await refresh({ busy: false, offline: typeof navigator !== "undefined" && !navigator.onLine });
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
  const kick = () => void processQueue();
  window.addEventListener("online", () => { snapshot = { ...snapshot, offline: false }; kick(); });
  window.addEventListener("offline", () => { snapshot = { ...snapshot, offline: true }; emit(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") kick(); });
  setInterval(() => { if (snapshot.items.length) kick(); }, 30_000);
  kick();
}
