import type { createClient } from "@/lib/supabase/server";
import { sortMarks, type Tree, type TreeLayer } from "@/lib/tree";

type Client = Awaited<ReturnType<typeof createClient>>;
type Row = { id: string; name: string; sort_order: number; marks: { id: string; name: string; status: string }[] | null };

/** Folders, drawings, layers and marks of a project, for the side tree (Folder > Layer > Mark). */
export async function loadTree(supabase: Client, projectId: string): Promise<Tree> {
  const [{ data: folders }, { data: markups }] = await Promise.all([
    supabase.from("folders").select("id, parent_id, name, sort_order").eq("project_id", projectId),
    supabase.from("markups").select("id, reference, folder_id, sort_order, layers(id, name, sort_order, marks(id, name, status))").eq("project_id", projectId),
  ]);
  return {
    folders: (folders ?? []).map((f) => ({ id: f.id, parentId: f.parent_id, name: f.name, sort: f.sort_order })),
    drawings: (markups ?? []).map((m) => ({
      id: m.id,
      reference: m.reference,
      folderId: m.folder_id,
      sort: m.sort_order ?? 0,
      layers: ((m.layers ?? []) as Row[])
        .map((l): TreeLayer => {
          const marks = sortMarks((l.marks ?? []).map((k) => ({ id: k.id, name: k.name, done: k.status === "done" })));
          return { id: l.id, name: l.name, sort: l.sort_order, done: marks.filter((k) => k.done).length, total: marks.length, marks };
        })
        .sort((a, b) => a.sort - b.sort),
    })),
  };
}
