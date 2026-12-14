"use client";

import { prepareImage, type PreparedImage } from "@/lib/images";
import { enqueue, type QueueItem } from "@/lib/upload-queue";
import { extOf } from "@/lib/storage";

/** Suggested document names (CLAUDE.md). */
export const DOC_NAMES = ["QA form", "Cube results", "Delivery ticket"];

export type PendingPhoto = { key: string; url: string; prep: Promise<PreparedImage> };
export type PendingDoc = { key: string; file: File; name: string };

/** Start shrinking photos as soon as they are picked, with a preview straight away. */
export const pendingPhotos = (list: FileList | null): PendingPhoto[] =>
  [...(list ?? [])].map((f) => ({ key: crypto.randomUUID(), url: URL.createObjectURL(f), prep: prepareImage(f) }));

export const pendingDocs = (list: FileList | null): PendingDoc[] => [...(list ?? [])].map((file) => ({ key: crypto.randomUUID(), file, name: "" }));

/** Put photos and documents for a saved mark in the offline-safe upload queue. */
export async function queueUploads(
  where: { projectId: string; markupId: string; markId: string },
  photos: PendingPhoto[],
  docs: PendingDoc[],
) {
  const { projectId, markupId, markId } = where;
  const items: QueueItem[] = [];
  for (const p of photos) {
    const img = await p.prep;
    const id = crypto.randomUUID();
    const path = `${projectId}/${markupId}/${markId}/${id}.${img.type === "image/jpeg" ? "jpg" : extOf("", img.type)}`;
    items.push({
      id, markId, kind: "photo", bucket: "photos", path, blob: img.blob, contentType: img.type, createdAt: Date.now(), tries: 0,
      row: { mark_id: markId, storage_path: path, taken_at: img.takenAt ?? new Date().toISOString(), width: img.width, height: img.height },
    });
  }
  for (const f of docs) {
    const id = crypto.randomUUID();
    let blob: Blob = f.file;
    let type = f.file.type || "application/octet-stream";
    if (type.startsWith("image/")) {
      const img = await prepareImage(f.file, 2400);
      blob = img.blob;
      type = img.type;
    }
    const path = `${projectId}/${markupId}/${markId}/${id}.${type === "image/jpeg" ? "jpg" : extOf(f.file.name, type)}`;
    items.push({
      id, markId, kind: "file", bucket: "files", path, blob, contentType: type, createdAt: Date.now(), tries: 0,
      row: { mark_id: markId, name: f.name.trim(), storage_path: path, mime_type: type, size_bytes: blob.size },
    });
  }
  if (items.length) await enqueue(items);
}
