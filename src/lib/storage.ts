"use client";

import { createClient } from "@/lib/supabase/client";

export type Bucket = "drawings" | "photos" | "files";

/**
 * True when the upload failed only because the file is already there (an earlier try got through).
 * Paths are new every time, so that counts as success. Uploads never overwrite: only admins may replace files.
 */
export function alreadyThere(error: unknown) {
  const e = error as { status?: number; statusCode?: string | number; message?: string } | null;
  return Number(e?.statusCode ?? e?.status ?? 0) === 409 || /already exists|duplicate/i.test(e?.message ?? "");
}

/** Upload with a few retries: site signal comes and goes. */
export async function uploadWithRetry(bucket: Bucket, path: string, body: Blob, contentType: string, tries = 3) {
  const supabase = createClient();
  let lastError: unknown = null;
  for (let i = 0; i < tries; i++) {
    const { error } = await supabase.storage.from(bucket).upload(path, body, { contentType, upsert: false });
    if (!error || alreadyThere(error)) return;
    lastError = error;
    if (i < tries - 1) await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
  }
  throw lastError;
}

/** Signed URLs for many paths in one call. Returns a path -> url map. */
export async function signedUrls(bucket: Bucket, paths: string[], seconds = 60 * 60) {
  const out: Record<string, string> = {};
  const unique = [...new Set(paths.filter(Boolean))];
  if (!unique.length) return out;
  const { data } = await createClient().storage.from(bucket).createSignedUrls(unique, seconds);
  for (const row of data ?? []) if (row.path && row.signedUrl) out[row.path] = row.signedUrl;
  return out;
}

/** Drawings never change once uploaded, so keep a copy on the device for poor signal. */
export async function fetchDrawing(path: string): Promise<ArrayBuffer> {
  const key = `/_kb-drawings/${path}`;
  const cache = typeof caches !== "undefined" ? await caches.open("kb-drawings-v1").catch(() => null) : null;
  const hit = await cache?.match(key);
  if (hit) return hit.arrayBuffer();
  const url = (await signedUrls("drawings", [path]))[path];
  if (!url) throw new Error("No access to drawing");
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Drawing download failed: ${res.status}`);
  const buf = await res.arrayBuffer();
  cache?.put(key, new Response(buf.slice(0), { headers: { "content-type": "application/pdf" } })).catch(() => {});
  return buf;
}

export const extOf = (name: string, mime: string) => {
  const m = /\.([a-z0-9]{1,5})$/i.exec(name);
  if (m) return m[1].toLowerCase();
  if (mime === "application/pdf") return "pdf";
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  if (mime.startsWith("image/hei")) return "heic";
  return "jpg";
};
