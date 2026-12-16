import { createClient } from "@/lib/supabase/server";
import { myRole } from "@/lib/supabase/role";
import { canEdit } from "@/lib/roles";
import { loadNav, companyOf } from "@/lib/nav";
import type { FeedItem, MarkupCard, RfiFeedItem } from "./markups-home";
import { londonDay, rfiCounts, rfiStatus } from "@/lib/rfi";
import { loadTree } from "@/lib/tree-load";
import { shapesOf, type Mark } from "@/lib/marks";

/** Everything the Dashboard and the Markups list show for one project. Null when the project is not found. */
export async function loadProjectHome(projectId: string) {
  const supabase = await createClient();
  const [{ data: project }, { data: markups }, { data: progress }, { data: latest }, nav, role, tree, { data: rfiRows }] = await Promise.all([
    supabase.from("projects").select("id, name").eq("id", projectId).maybeSingle(),
    supabase.from("markups").select("id, reference, preview_path, pdf_path, page_number, page_width, page_height, created_at, layers(name, sort_order)").eq("project_id", projectId).order("created_at", { ascending: false }),
    supabase.from("markup_progress").select("markup_id, done_count, in_progress_count, total_count").eq("project_id", projectId),
    supabase
      .from("latest_marks")
      .select("id, name, status, pour_date, last_activity_at, layer_id, layer_name, markup_id, reference, latest_photo_path, photo_count, file_count")
      .eq("project_id", projectId)
      .order("last_activity_at", { ascending: false })
      .limit(40),
    loadNav(supabase),
    myRole(supabase, projectId),
    loadTree(supabase, projectId),
    // Every RFI is small: the counts need them all, the Activity feed the newest.
    supabase.from("rfi_list").select("id, ref, subject, required_on, closed_on, created_at, update_count, latest_body, latest_at").eq("project_id", projectId),
  ]);

  const company = companyOf(nav, projectId);
  if (!project || !company) return null;

  const sign = async (bucket: "drawings" | "photos", paths: (string | null)[]) => {
    const list = [...new Set(paths.filter((p): p is string => !!p))];
    if (!list.length) return {} as Record<string, string>;
    const { data } = await supabase.storage.from(bucket).createSignedUrls(list, 60 * 60);
    return Object.fromEntries((data ?? []).filter((r) => r.path && r.signedUrl).map((r) => [r.path!, r.signedUrl]));
  };
  const [previews, photos, { data: shapes }] = await Promise.all([
    sign("drawings", (markups ?? []).map((m) => m.preview_path)),
    sign("photos", (latest ?? []).map((m) => m.latest_photo_path)),
    (latest ?? []).length
      ? supabase.from("marks").select("id, shape_type, geometry, label_text").in("id", (latest ?? []).map((k) => k.id))
      : Promise.resolve({ data: [] as { id: string; shape_type: string; geometry: unknown; label_text: string | null }[] }),
  ]);
  const shapeOf = new Map((shapes ?? []).map((k) => [k.id, k]));
  const sheetOf = new Map((markups ?? []).map((m) => [m.id, m]));

  const prog = new Map((progress ?? []).map((p) => [p.markup_id, p]));
  const cards: MarkupCard[] = (markups ?? []).map((m) => {
    const p = prog.get(m.id);
    const layers = [...((m.layers ?? []) as { name: string; sort_order: number }[])].sort((a, b) => a.sort_order - b.sort_order).map((l) => l.name);
    return {
      id: m.id,
      reference: m.reference,
      layers,
      done: Number(p?.done_count ?? 0),
      inProgress: Number(p?.in_progress_count ?? 0),
      previewUrl: m.preview_path ? previews[m.preview_path] ?? null : null,
    };
  });
  const feed: FeedItem[] = (latest ?? []).map((k) => ({
    id: k.id,
    name: k.name,
    done: k.status === "done",
    pourDate: k.pour_date,
    at: k.last_activity_at,
    layerId: k.layer_id,
    layerName: k.layer_name,
    markupId: k.markup_id,
    reference: k.reference,
    photoUrl: k.latest_photo_path ? photos[k.latest_photo_path] ?? null : null,
    spot: (() => {
      const m = sheetOf.get(k.markup_id);
      const g = shapeOf.get(k.id);
      if (!m || !g || !m.pdf_path || !m.page_width || !m.page_height) return null;
      const list = shapesOf(g as unknown as Pick<Mark, "shape_type" | "geometry" | "label_text">);
      if (!list.length) return null;
      return {
        pdfPath: m.pdf_path,
        page: m.page_number ?? 1,
        w: Number(m.page_width),
        h: Number(m.page_height),
        previewUrl: m.preview_path ? previews[m.preview_path] ?? null : null,
        shapes: list.map((sh) => ({ type: sh.type, points: sh.points })),
      };
    })(),
    photos: Number(k.photo_count ?? 0),
    files: Number(k.file_count ?? 0),
  }));

  const today = londonDay();
  const rfiList = (rfiRows ?? []).map((r) => ({ closed: r.closed_on, required: r.required_on, r }));
  const counts = rfiCounts(rfiList, today);
  const rfiFeed: RfiFeedItem[] = rfiList
    .map(({ r, closed, required }) => ({
      id: r.id!,
      ref: r.ref!,
      subject: r.subject!,
      status: rfiStatus({ closed, required }, today),
      at: r.latest_at ?? r.created_at!,
      updates: Number(r.update_count ?? 0),
      latest: r.latest_body,
    }))
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, 40);

  return { rfi: { open: counts.open, overdue: counts.overdue, total: counts.all, feed: rfiFeed }, nav, companyId: company.id, projectId, cards, feed, tree, canEdit: canEdit(role), isAdmin: role === "owner" };
}
