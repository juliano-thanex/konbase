/**
 * The drawing tree (16 Dec 2026): folders (usually Block > Level) hold drawings, drawings hold layers.
 * Plain data and helpers, safe on the server and in the browser.
 */

export type TreeFolder = { id: string; parentId: string | null; name: string; sort: number };
export type TreeLayer = { id: string; name: string; sort: number; done: number; total: number };
export type TreeDrawing = { id: string; reference: string; folderId: string | null; layers: TreeLayer[] };
export type Tree = { folders: TreeFolder[]; drawings: TreeDrawing[] };

const byName = (a: string, b: string) => a.localeCompare(b, "en-GB", { numeric: true, sensitivity: "base" });

export const subFolders = (tree: Tree, parentId: string | null) =>
  tree.folders.filter((f) => f.parentId === parentId).sort((a, b) => a.sort - b.sort || byName(a.name, b.name));

export const drawingsIn = (tree: Tree, folderId: string | null) =>
  tree.drawings.filter((d) => d.folderId === folderId).sort((a, b) => byName(a.reference, b.reference));

/** Folders from the top down to this one. */
export function folderPath(tree: Tree, folderId: string | null): TreeFolder[] {
  const out: TreeFolder[] = [];
  let id = folderId;
  for (let i = 0; id && i < 25; i++) {
    const f = tree.folders.find((x) => x.id === id);
    if (!f) break;
    out.unshift(f);
    id = f.parentId;
  }
  return out;
}

/** Marks done and in total under a drawing or a folder. */
export function drawingCount(d: TreeDrawing) {
  return d.layers.reduce((t, l) => ({ done: t.done + l.done, total: t.total + l.total }), { done: 0, total: 0 });
}
export function folderCount(tree: Tree, folderId: string): { done: number; total: number } {
  const t = { done: 0, total: 0 };
  for (const d of drawingsIn(tree, folderId)) {
    const c = drawingCount(d);
    t.done += c.done;
    t.total += c.total;
  }
  for (const f of subFolders(tree, folderId)) {
    const c = folderCount(tree, f.id);
    t.done += c.done;
    t.total += c.total;
  }
  return t;
}

/** A folder that holds just one drawing and nothing else shows that drawing's layers straight under it. */
export function soleDrawing(tree: Tree, folderId: string): TreeDrawing | null {
  if (subFolders(tree, folderId).length) return null;
  const ds = drawingsIn(tree, folderId);
  return ds.length === 1 ? ds[0] : null;
}

/** Names to show for a drawing: its folders, then (if it differs) its own location. */
export function drawingTrail(tree: Tree, d: TreeDrawing): string[] {
  const names = folderPath(tree, d.folderId).map((f) => f.name);
  const joined = names.join(" - ").toLowerCase();
  return joined && joined === d.reference.toLowerCase() ? names : [...names, d.reference].filter((n, i, a) => a.indexOf(n) === i);
}

/** Every folder in tree order, each with its full path, for a "which folder" picker. */
export function folderOptions(tree: Tree): { id: string; label: string; depth: number }[] {
  const out: { id: string; label: string; depth: number }[] = [];
  const walk = (parentId: string | null, trail: string[]) => {
    for (const f of subFolders(tree, parentId)) {
      const path = [...trail, f.name];
      out.push({ id: f.id, label: path.join(" › "), depth: trail.length });
      walk(f.id, path);
    }
  };
  walk(null, []);
  return out;
}
