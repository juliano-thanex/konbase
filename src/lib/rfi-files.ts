"use client";

import { createClient } from "@/lib/supabase/client";
import { prepareImage } from "@/lib/images";
import { extOf } from "@/lib/storage";
import { enqueue, type QueueItem } from "@/lib/upload-queue";

/** What the files bucket takes, by file ending. Browsers often give no type for DWG and Outlook emails, so the ending decides. */
const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  dwg: "image/vnd.dwg",
  msg: "application/vnd.ms-outlook",
  eml: "message/rfc822",
};
const KNOWN = new Set(Object.values(TYPES));

/** For the file picker. */
export const RFI_ACCEPT = Object.keys(TYPES).map((e) => `.${e}`).join(",");

/** The type to store a file as, or null when the bucket would refuse it. */
export function rfiFileType(file: File): string | null {
  const ending = /\.([a-z0-9]{1,5})$/i.exec(file.name)?.[1]?.toLowerCase();
  if (ending && TYPES[ending]) return TYPES[ending];
  return KNOWN.has(file.type) ? file.type : null;
}

/** Photos that show as thumbnails. A DWG is "image/vnd.dwg" but is a drawing file, not a picture. */
export const isPhoto = (mime: string | null | undefined) => !!mime && /^image\/(jpeg|png|webp|heic|heif)$/.test(mime);

/**
 * RFI attachments: photos and documents on an update. They go through the same offline-safe queue as
 * mark photos, into the files bucket under {project}/rfi/{rfi}/{update}/. Pictures are shrunk on the
 * device first (long edge 2000px), with no stamp: they are often screenshots.
 */
export async function queueRfiFiles(where: { projectId: string; rfiId: string; updateId: string }, files: File[]) {
  const { projectId, rfiId, updateId } = where;
  const items: QueueItem[] = [];
  for (const file of files) {
    const id = crypto.randomUUID();
    let blob: Blob = file;
    let type = rfiFileType(file);
    if (!type) continue; // turned away before Save; never sent
    let name = file.name || "File";
    const picture = isPhoto(type);
    if (picture) {
      const img = await prepareImage(file, 2000);
      blob = img.blob;
      if (img.type !== type) name = name.replace(/\.[a-z0-9]{1,5}$/i, "") + ".jpg";
      type = img.type;
    }
    const path = `${projectId}/rfi/${rfiId}/${updateId}/${id}.${type === "image/jpeg" ? "jpg" : extOf(file.name, type)}`;
    items.push({
      id,
      markId: updateId,
      kind: picture ? "photo" : "file",
      table: "rfi_files",
      bucket: "files",
      path,
      blob,
      contentType: type,
      createdAt: Date.now(),
      tries: 0,
      row: { update_id: updateId, name: name.slice(0, 200), storage_path: path, mime_type: type, size_bytes: blob.size },
    });
  }
  if (items.length) await enqueue(items);
}

/** Stored attachments of one RFI, read before the RFI is deleted so they can be removed after. */
export async function rfiStoredPaths(rfiId: string): Promise<string[]> {
  const { data } = await createClient().from("rfi_files").select("storage_path, rfi_updates!inner(rfi_id)").eq("rfi_updates.rfi_id", rfiId);
  return (data ?? []).map((r) => r.storage_path as string);
}

export async function removeStoredFiles(paths: string[]) {
  const supabase = createClient();
  for (let i = 0; i < paths.length; i += 100) await supabase.storage.from("files").remove(paths.slice(i, i + 100)).catch(() => {});
}
