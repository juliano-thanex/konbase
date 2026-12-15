import type { createClient } from "@/lib/supabase/server";
import type { Tree, TreeLayer } from "@/lib/tree";

type Client = Awaited<ReturnType<typeof createClient>>;

/** Folders, drawings and layers of a project, with marks done and in total per layer. */
export async function loadTree(supabase: Client, projectId: string): Promise<Tree> {
  const [{ data: folders }, { data: markups }, { data: progress }] = await Promise.all([
    supabase.from("folders").select("id, parent_id, name, sort_order").eq("project_id", projectId),
    supabase.from("markups").select("id, reference, folder_id, layers(id, name, sort_order)").eq("project_id", projectId),
    supabase.from("layer_progress").select("layer_id, done_count, total_count").eq("project_id", projectId),
  ]);
  const counts = new Map((progress ?? []).map((p) => [p.layer_id as string, p]));
  return {
    folders: (folders ?? []).map((f) => ({ id: f.id, parentId: f.parent_id, name: f.name, sort: f.sort_order })),
    drawings: (markups ?? []).map((m) => ({
      id: m.id,
      reference: m.reference,
      folderId: m.folder_id,
      layers: ((m.layers ?? []) as { id: string; name: string; sort_order: number }[])
        .map((l): TreeLayer => ({ id: l.id, name: l.name, sort: l.sort_order, done: Number(counts.get(l.id)?.done_count ?? 0), total: Number(counts.get(l.id)?.total_count ?? 0) }))
        .sort((a, b) => a.sort - b.sort),
    })),
  };
}
