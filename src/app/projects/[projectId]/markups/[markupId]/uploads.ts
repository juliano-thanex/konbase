"use client";

import { prepareImage, type PhotoStamp } from "@/lib/images";
import { enqueue, type QueueItem } from "@/lib/upload-queue";
import { extOf } from "@/lib/storage";

/** What a mark's documents can be: a PDF or a photo of the paper copy. */
export const DOC_ACCEPT = "application/pdf,.pdf,image/*";

/** Suggested document names (CLAUDE.md). */
export const DOC_NAMES = ["QA form", "Cube results", "Delivery ticket"];

export type PendingPhoto = { key: string; url: string; file: File; note?: string | null };
/** url: a preview for pictures (picked or pasted). */
export type PendingDoc = { key: string; file: File; name: string; url?: string };

/** Picked photos with a preview straight away. They are shrunk and stamped when saved, with the final reference. */
export const pendingPhotos = (list: FileList | File[] | null): PendingPhoto[] =>
  [...(list ?? [])].map((file) => ({ key: crypto.randomUUID(), url: URL.createObjectURL(file), file }));

/** The stamp on each photo: site, date and time, Block A › Level 2, then Columns · C4. */
/** site: "Project name · address", the first row of the stamp. */
/** Stamp rows: site, date and time, location, "Layer · Mark", then the note. */
export const photoStamp = (site: string, location: string, layer: string, reference: string): PhotoStamp => ({
  site,
  location: location.trim(),
  // Layer and mark share a row (16 Dec 2026, BUG-007).
  reference: [layer.trim(), reference.trim()].filter(Boolean).join(" · "),
});

/** Picked or pasted documents; pictures get a preview. */
export const pendingDocs = (list: FileList | File[] | null): PendingDoc[] =>
  [...(list ?? [])].map((file) => ({ key: crypto.randomUUID(), file, name: "", url: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined }));

/** Put photos and documents for a saved mark in the offline-safe upload queue. */
export async function queueUploads(
  where: { projectId: string; markupId: string; markId: string },
  photos: PendingPhoto[],
  docs: PendingDoc[],
  stamp?: PhotoStamp,
) {
  const { projectId, markupId, markId } = where;
  const items: QueueItem[] = [];
  for (const p of photos) {
    const note = p.note?.trim() || null;
    const img = await prepareImage(p.file, 2000, stamp ? { ...stamp, note } : undefined);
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
