"use client";

import { createClient } from "@/lib/supabase/client";

/**
 * Deleting things (admins only; the database refuses anyone else).
 * The rows go first: layers, marks, photos and files under them follow by cascade.
 * Then the stored files are removed. If that part fails, nothing is left pointing at them.
 */

type Stored = { bucket: string; name: string };

async function removeStored(list: Stored[]) {
  const supabase = createClient();
  const byBucket = new Map<string, string[]>();
  for (const s of list) byBucket.set(s.bucket, [...(byBucket.get(s.bucket) ?? []), s.name]);
  for (const [bucket, names] of byBucket) {
    for (let i = 0; i < names.length; i += 100) {
      await supabase.storage.from(bucket).remove(names.slice(i, i + 100)).catch(() => {});
    }
  }
}

async function filesOf(markupId: string, markId?: string): Promise<Stored[]> {
  const { data } = await createClient().rpc("drawing_files", { p_markup_id: markupId, p_mark_id: markId ?? null });
  return (data ?? []) as Stored[];
}

/** Throws when the database removed nothing (no access, or already gone). */
async function deleteRows(table: string, column: string, values: string[]) {
  if (!values.length) return;
  const { data, error } = await createClient().from(table).delete().in(column, values).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("Not allowed");
}

export async function deleteDrawing(markupId: string) {
  const stored = await filesOf(markupId);
  await deleteRows("markups", "id", [markupId]);
  await removeStored(stored);
}

export async function deleteMark(markupId: string, markId: string) {
  const stored = await filesOf(markupId, markId);
  await deleteRows("marks", "id", [markId]);
  await removeStored(stored);
}

export async function deleteLayer(markupId: string, layerId: string, markIds: string[]) {
  const stored = (await Promise.all(markIds.map((id) => filesOf(markupId, id)))).flat();
  await deleteRows("layers", "id", [layerId]);
  await removeStored(stored);
}

export async function deletePhoto(id: string, path: string) {
  await deleteRows("mark_photos", "id", [id]);
  await removeStored([{ bucket: "photos", name: path }]);
}

export async function deleteFile(id: string, path: string) {
  await deleteRows("mark_files", "id", [id]);
  await removeStored([{ bucket: "files", name: path }]);
}
