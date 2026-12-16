"use client";

import { Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import { createClient } from "@/lib/supabase/client";
import { extOf, fetchDrawing, signedUrls } from "@/lib/storage";
import { openPdf } from "@/lib/pdf";
import { bbox, shapesOf, toPage, type Layer, type Mark, type PageViewport, type Pt, type Shape } from "@/lib/marks";

/**
 * Download as a ZIP: one mark, one layer or the whole drawing, laid out as
 *   {ZIP name}/            (Location, Location - Layer, or Location - Layer - Reference)
 *     {ZIP name} - all marks.csv
 *     {Layer}/{Location} - {Layer}.pdf   (the drawing with only that layer's marks)
 *     {Layer}/{Reference}/{Reference} - card.pdf
 *     {Layer}/{Reference}/Photos/{Reference} - 1.jpg
 *     {Layer}/{Reference}/Documents/{Reference} - QA form.pdf
 * Everything is built on the device from files the person can already open.
 */

export type ExportScope = { kind: "mark"; markId: string } | { kind: "layer"; layerId: string } | { kind: "drawing" };
export type ExportProgress = { text: string; done: number; total: number };
export type ExportInput = {
  projectId: string;
  projectName: string;
  markup: { id: string; reference: string; pdf_path: string; page_number: number };
  layers: Layer[];
  marks: Mark[];
  scope: ExportScope;
};

type MarkRow = Mark & { created_by: string | null; status_changed_at: string | null; status_changed_by: string | null };
type PhotoRow = { mark_id: string; storage_path: string; taken_at: string | null; created_at: string };
type FileRow = { mark_id: string; name: string; storage_path: string; mime_type: string | null; created_at: string };

const ORANGE = rgb(0xf0 / 255, 0x8a / 255, 0x3e / 255);
const GREEN = rgb(0x2e / 255, 0x9d / 255, 0x5b / 255);
const INDIGO = rgb(0x4b / 255, 0x4f / 255, 0xd6 / 255);
const INK = rgb(0x1a / 255, 0x19 / 255, 0x17 / 255);
const MUTED = rgb(0x5e / 255, 0x5a / 255, 0x52 / 255);
const CREAM = rgb(0xff / 255, 0xfd / 255, 0xf8 / 255);

/** Safe for Windows, Mac and phones. */
export const cleanName = (s: string) =>
  s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").replace(/\s+/g, " ").trim().slice(0, 80) || "Untitled";

const when = (iso: string | null | undefined, time = true) =>
  iso
    ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        ...(time && iso.length > 10 ? { hour: "2-digit", minute: "2-digit" } : {}),
      })
    : "";

const statusText = (s: Mark["status"]) => (s === "done" ? "Completed" : "In progress");

/** The ZIP's file name for a scope, without ".zip". */
export function exportName(input: Pick<ExportInput, "markup" | "layers" | "marks" | "scope">) {
  const loc = cleanName(input.markup.reference);
  const { scope } = input;
  if (scope.kind === "drawing") return loc;
  if (scope.kind === "layer") return `${loc} - ${cleanName(input.layers.find((l) => l.id === scope.layerId)?.name ?? "Layer")}`;
  const m = input.marks.find((x) => x.id === scope.markId);
  const l = input.layers.find((x) => x.id === m?.layer_id);
  return `${loc} - ${cleanName(l?.name ?? "Layer")} - ${cleanName(m?.name ?? "Mark")}`;
}

/** Fetch with a few retries: site signal comes and goes. */
async function getBytes(url: string, tries = 3): Promise<Uint8Array> {
  let last: unknown = null;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Download failed: ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    } catch (e) {
      last = e;
      if (i < tries - 1) await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
    }
  }
  throw last;
}

/** Run jobs a few at a time. */
async function pool<T>(items: T[], n: number, job: (item: T) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length) await job(items[i++]);
    }),
  );
}

export async function buildExport(input: ExportInput, onProgress: (p: ExportProgress) => void): Promise<{ blob: Blob; fileName: string }> {
  const { scope, markup } = input;
  const supabase = createClient();
  const loc = cleanName(markup.reference);
  // The top folder has the ZIP's own name, so unzipping gives a folder called exactly that.
  const root = exportName(input);
  const fileName = `${root}.zip`;

  // 1. Which marks.
  const inScope = input.marks.filter((m) =>
    scope.kind === "drawing" ? true : scope.kind === "layer" ? m.layer_id === scope.layerId : m.id === scope.markId,
  );
  const layerOf = new Map(input.layers.map((l) => [l.id, l]));
  const order = new Map(input.layers.map((l, i) => [l.id, l.sort_order * 1000 + i]));
  inScope.sort((a, b) => (order.get(a.layer_id) ?? 0) - (order.get(b.layer_id) ?? 0) || a.name.localeCompare(b.name, "en-GB", { numeric: true }));
  const ids = inScope.map((m) => m.id);

  onProgress({ text: "Getting the list ready", done: 0, total: 1 });

  // 2. Fresh details, photos, documents and who did what.
  const [{ data: fresh }, { data: photos }, { data: files }, { data: project }] = await Promise.all([
    ids.length
      ? supabase.from("marks").select("id, name, status, pour_date, notes, created_at, updated_at, created_by, status_changed_at, status_changed_by").in("id", ids)
      : Promise.resolve({ data: [] }),
    ids.length ? supabase.from("mark_photos").select("mark_id, storage_path, taken_at, created_at").in("mark_id", ids) : Promise.resolve({ data: [] }),
    ids.length ? supabase.from("mark_files").select("mark_id, name, storage_path, mime_type, created_at").in("mark_id", ids) : Promise.resolve({ data: [] }),
    supabase.from("projects").select("company_id").eq("id", input.projectId).maybeSingle(),
  ]);
  const freshOf = new Map(((fresh ?? []) as Partial<MarkRow>[]).map((r) => [r.id!, r]));
  const marks: MarkRow[] = inScope.map((m) => ({ ...m, created_by: null, status_changed_at: null, status_changed_by: null, ...freshOf.get(m.id) }) as MarkRow);
  const photoRows = ((photos ?? []) as PhotoRow[]).sort((a, b) => (a.taken_at ?? a.created_at).localeCompare(b.taken_at ?? b.created_at));
  const fileRows = ((files ?? []) as FileRow[]).sort((a, b) => a.created_at.localeCompare(b.created_at));

  const people = new Map<string, string>();
  if (project?.company_id) {
    const { data: team } = await supabase.rpc("company_people", { p_company_id: project.company_id });
    for (const p of (team ?? []) as { user_id: string; email: string; full_name: string | null }[]) people.set(p.user_id, p.full_name ?? p.email);
  }
  const who = (uid: string | null) => (uid ? people.get(uid) ?? "" : "");

  // 3. Where each file goes.
  // Whole drawing: Layer/Reference. One layer: Reference. One mark: straight into the top folder.
  const folderOf = (m: MarkRow) =>
    scope.kind === "mark"
      ? root
      : scope.kind === "layer"
        ? `${root}/${cleanName(m.name)}`
        : `${root}/${cleanName(layerOf.get(m.layer_id)?.name ?? "Layer")}/${cleanName(m.name)}`;
  type Job = { url?: string; path: string; zipPath: string; bucket: "photos" | "files"; markId: string };
  const jobs: Job[] = [];
  const byMark = new Map<string, { photos: Job[]; docs: Job[] }>();
  for (const m of marks) byMark.set(m.id, { photos: [], docs: [] });
  for (const m of marks) {
    const ref = cleanName(m.name);
    photoRows
      .filter((p) => p.mark_id === m.id)
      .forEach((p, i) => {
        const job: Job = { path: p.storage_path, bucket: "photos", markId: m.id, zipPath: `${folderOf(m)}/Photos/${ref} - ${i + 1}.${extOf(p.storage_path, "image/jpeg")}` };
        jobs.push(job);
        byMark.get(m.id)!.photos.push(job);
      });
    const used = new Map<string, number>();
    for (const f of fileRows.filter((x) => x.mark_id === m.id)) {
      const base = `${ref} - ${cleanName(f.name)}`;
      const n = (used.get(base.toLowerCase()) ?? 0) + 1;
      used.set(base.toLowerCase(), n);
      const job: Job = { path: f.storage_path, bucket: "files", markId: m.id, zipPath: `${folderOf(m)}/Documents/${base}${n > 1 ? ` (${n})` : ""}.${extOf(f.storage_path, f.mime_type ?? "")}` };
      jobs.push(job);
      byMark.get(m.id)!.docs.push(job);
    }
  }

  // One marked-up drawing per layer, or one for a single mark (BUG-004).
  const drawingCount = scope.kind === "mark" ? (marks.length ? 1 : 0) : new Set(marks.map((m) => m.layer_id)).size;
  const total = jobs.length + marks.length + drawingCount + 1;
  let done = 0;
  const tick = (text: string) => onProgress({ text, done: ++done, total });

  // 4. The ZIP, written as we go so the phone holds as little as possible.
  const chunks: Uint8Array[] = [];
  let zipError: unknown = null;
  let resolveZip: () => void = () => {};
  const zipDone = new Promise<void>((r) => (resolveZip = r));
  const zip = new Zip((err, chunk, final) => {
    if (err) zipError = err;
    else chunks.push(chunk);
    if (final || err) resolveZip();
  });
  // No top folder inside the ZIP: unzipping then makes a folder named after the ZIP file itself,
  // so a name typed when saving ("Block A 222.zip") is the folder name too, on Mac, Windows and iPhone.
  const add = (fullPath: string, data: Uint8Array, compress = false) => {
    const path = fullPath.startsWith(`${root}/`) ? fullPath.slice(root.length + 1) : fullPath;
    const entry = compress ? new ZipDeflate(path, { level: 6 }) : new ZipPassThrough(path);
    entry.mtime = new Date();
    zip.add(entry);
    entry.push(data, true);
  };

  // 5. One markup per layer, in that layer's folder, showing only that layer's marks.
  //    For one mark: the full sheet with only that mark on it, so it is clear where it falls (BUG-004).
  const drawingBytes = new Uint8Array(await fetchDrawing(markup.pdf_path));
  const drawings: { label: string; path: string; marks: MarkRow[] }[] =
    scope.kind === "mark"
      ? marks.map((m) => ({ label: cleanName(m.name), path: `${root}/${loc} - ${cleanName(m.name)} on drawing.pdf`, marks: [m] }))
      : [...new Set(marks.map((m) => m.layer_id))].map((lid) => {
          const lname = cleanName(layerOf.get(lid)?.name ?? "Layer");
          return {
            label: lname,
            path: scope.kind === "layer" ? `${root}/${loc} - ${lname}.pdf` : `${root}/${lname}/${loc} - ${lname}.pdf`,
            marks: marks.filter((m) => m.layer_id === lid),
          };
        });
  let src: PDFDocument | null = null;
  try {
    src = await PDFDocument.load(drawingBytes, { ignoreEncryption: true });
  } catch {
    src = null;
  }
  for (const d of drawings) {
    onProgress({ text: `Drawing the ${d.label} markup`, done, total });
    try {
      if (!src) throw new Error("Unreadable drawing");
      add(d.path, await markedDrawing(src, markup.page_number, d.marks));
    } catch {
      // A drawing pdf-lib cannot read still goes in, as it was uploaded.
      add(d.path, drawingBytes);
    }
    tick(`${d.label} markup ready`);
  }

  // 6. Photos and documents.
  const urls = {
    photos: await signedUrls("photos", jobs.filter((j) => j.bucket === "photos").map((j) => j.path), 60 * 30),
    files: await signedUrls("files", jobs.filter((j) => j.bucket === "files").map((j) => j.path), 60 * 30),
  };
  const bytesOf = new Map<Job, Uint8Array>();
  const photoCount = jobs.filter((j) => j.bucket === "photos").length;
  let photosDone = 0;
  let docsDone = 0;
  await pool(jobs, 4, async (j) => {
    const url = urls[j.bucket][j.path];
    if (!url) throw new Error(`No access to ${j.zipPath}`);
    const data = await getBytes(url);
    bytesOf.set(j, data);
    add(j.zipPath, data);
    tick(j.bucket === "photos" ? `Photos ${++photosDone} of ${photoCount}` : `Documents ${++docsDone} of ${jobs.length - photoCount}`);
  });

  // 7. A card per mark.
  const pdfDoc = await openPdf(drawingBytes);
  const page = await pdfDoc.getPage(markup.page_number);
  const base = page.getViewport({ scale: 1 });
  const scale = 3200 / Math.max(base.width, base.height);
  const vp = page.getViewport({ scale }) as unknown as PageViewport;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(vp.width);
  canvas.height = Math.round(vp.height);
  await page.render({ canvas, viewport: page.getViewport({ scale }), background: "#FFFFFF" }).promise;

  let cardsDone = 0;
  for (const m of marks) {
    const mine = byMark.get(m.id)!;
    const card = await markCard({
      mark: m,
      location: markup.reference,
      layer: layerOf.get(m.layer_id)?.name ?? "",
      project: input.projectName,
      crop: await cropAround(canvas, vp, m),
      photos: mine.photos.map((j) => bytesOf.get(j)!).filter(Boolean),
      docs: mine.docs.map((j) => j.zipPath.split("/").pop()!),
      addedBy: who(m.created_by),
      statusBy: who(m.status_changed_by),
    });
    add(`${folderOf(m)}/${cleanName(m.name)} - card.pdf`, card);
    tick(`Cards ${++cardsDone} of ${marks.length}`);
  }
  canvas.width = canvas.height = 0;
  void pdfDoc.cleanup();

  // 8. One spreadsheet of every mark, for filling a QA platform.
  const head = ["Location", "Layer", "Reference", "Status", "Date", "Status changed", "Changed by", "Added", "Added by", "Last changed", "Notes", "Photos", "Documents", "Folder"];
  const rows = marks.map((m) => [
    markup.reference,
    layerOf.get(m.layer_id)?.name ?? "",
    m.name,
    statusText(m.status),
    when(m.pour_date, false),
    when(m.status_changed_at),
    who(m.status_changed_by),
    when(m.created_at),
    who(m.created_by),
    when(m.updated_at),
    m.notes ?? "",
    String(byMark.get(m.id)!.photos.length),
    byMark.get(m.id)!.docs.map((j) => j.zipPath.split("/").pop()).join("; "),
    folderOf(m).slice(root.length + 1) || ".",
  ]);
  const csv = "﻿" + [head, ...rows].map((r) => r.map((c) => (/[",\n\r]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\r\n");
  if (scope.kind !== "mark") add(`${root}/${root} - all marks.csv`, new TextEncoder().encode(csv), true);
  tick("Packing the ZIP");

  zip.end();
  await zipDone;
  if (zipError) throw zipError;
  return { blob: new Blob(chunks as BlobPart[], { type: "application/zip" }), fileName };
}

// ---------- drawing with marks ----------

const colourOf = (s: Mark["status"]) => (s === "done" ? GREEN : ORANGE);
const CLOSED = new Set(["box", "square", "circle", "shape"]);

/** SVG path in pdf-lib's flipped space (drawn at x 0, y 0), so PDF user-space points go straight in. */
function pathOf(sh: Shape): string {
  const p = sh.points;
  const pt = ([x, y]: Pt) => `${x} ${-y}`;
  if (sh.type === "box" || sh.type === "square") {
    const [[x1, y1], [x2, y2]] = p;
    return `M ${pt([x1, y1])} L ${pt([x2, y1])} L ${pt([x2, y2])} L ${pt([x1, y2])} Z`;
  }
  const d = `M ${p.map(pt).join(" L ")}`;
  return sh.type === "shape" ? `${d} Z` : d;
}

async function markedDrawing(src: PDFDocument, pageNumber: number, marks: MarkRow[]) {
  const out = await PDFDocument.create();
  const [page] = await out.copyPages(src, [pageNumber - 1]);
  out.addPage(page);
  const font = await out.embedFont(StandardFonts.HelveticaBold);
  const { width, height } = page.getSize();
  const lw = Math.max(width, height) / 700;
  const turn = page.getRotation().angle % 360;

  for (const m of marks) {
    const colour = colourOf(m.status);
    const dash = m.status === "done" ? undefined : [lw * 4, lw * 3];
    const all: Pt[] = [];
    for (const sh of shapesOf(m)) {
      if (!sh.points.length) continue;
      all.push(...sh.points);
      if (sh.type === "text") {
        label(page, font, sh.text ?? "", sh.points[0], lw * 9, turn, INK, false);
        continue;
      }
      if (sh.type === "circle" && sh.points.length >= 2) {
        const [[cx, cy], [ex, ey]] = sh.points;
        page.drawCircle({ x: cx, y: cy, size: Math.hypot(ex - cx, ey - cy), color: colour, opacity: m.status === "done" ? 0.42 : 0.5, borderColor: colour, borderWidth: lw, borderDashArray: dash });
        continue;
      }
      const closed = CLOSED.has(sh.type);
      page.drawSvgPath(pathOf(sh), {
        x: 0,
        y: 0,
        color: closed ? colour : undefined,
        opacity: m.status === "done" ? 0.42 : 0.5,
        borderColor: colour,
        borderWidth: closed ? lw : lw * 2,
        borderDashArray: closed ? dash : undefined,
      });
      if (sh.type === "arrow" && sh.points.length >= 2) {
        const [a, b] = sh.points.slice(-2);
        const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const len = lw * 9;
        for (const side of [-1, 1]) {
          const t = ang + Math.PI + side * 0.45;
          page.drawLine({ start: { x: b[0], y: b[1] }, end: { x: b[0] + len * Math.cos(t), y: b[1] + len * Math.sin(t) }, thickness: lw * 2, color: colour });
        }
      }
    }
    if (all.length) {
      const name = `${m.name}${m.status === "done" ? " (done)" : ""}`;
      const saved = m.geometry?.label;
      if (saved) {
        // Placed by hand on the drawing (BUG-002): same place and size as on screen.
        label(page, font, name, saved.at, saved.size, turn, colour, true);
      } else {
        // Same size as on screen (1/160 of the long edge). If it would cover the mark, it sits just above it.
        const size = Math.max(width, height) / 160;
        const b = bbox(all);
        const w = font.widthOfTextAtSize(winAnsi(name), size) + size * 0.7;
        const fits = w <= b.w * 0.9 && size * 1.6 <= b.h * 0.9;
        label(page, font, name, fits ? [b.x1 + b.w / 2, b.y1 + b.h / 2] : [b.x1 + b.w / 2, b.y2 + size * 1.1], size, turn, colour, true);
      }
    }
  }
  return out.save();
}

/** Words centred on a point, upright however the page is turned, on a white tag. */
function label(page: PDFPage, font: PDFFont, raw: string, at: Pt, size: number, turn: number, colour: RGB, tag: boolean) {
  const text = winAnsi(raw);
  if (!text) return;
  const w = font.widthOfTextAtSize(text, size);
  const h = size;
  const rad = (turn * Math.PI) / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  // Start of the baseline so the text sits centred on `at` once turned.
  const ox = -w / 2, oy = -h / 3;
  const x = at[0] + ox * cos - oy * sin;
  const y = at[1] + ox * sin + oy * cos;
  if (tag) {
    const pad = size * 0.35;
    const bx = -w / 2 - pad, by = -h / 2 - pad * 0.6;
    page.drawRectangle({
      x: at[0] + bx * cos - by * sin,
      y: at[1] + bx * sin + by * cos,
      width: w + pad * 2,
      height: h + pad * 1.2,
      rotate: degrees(turn),
      color: rgb(1, 1, 1),
      opacity: 0.9,
      borderColor: colour,
      borderWidth: size / 10,
    });
  }
  page.drawText(text, { x, y, size, font, color: tag ? INK : colour, rotate: degrees(turn) });
}

/** pdf-lib's built-in fonts only know Western characters. */
function winAnsi(s: string) {
  return s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/[^\n\x20-\x7E\xA0-\xFF€]/g, "?")
    .trim();
}

// ---------- crop of the drawing around one mark ----------

async function cropAround(canvas: HTMLCanvasElement, vp: PageViewport, m: Mark): Promise<Uint8Array | null> {
  const shapes = shapesOf(m).map((sh) => ({ ...sh, px: toPage(vp, sh.points) }));
  const all = shapes.flatMap((s) => s.px);
  if (!all.length) return null;
  const b = bbox(all);
  const ratio = 2.4; // width : height of the picture on the card
  // The mark with room around it, always the same shape, never bigger than the page.
  let w = Math.max(b.w * 1.6, b.h * 1.6 * ratio, 600);
  let h = w / ratio;
  if (w > canvas.width) { w = canvas.width; h = w / ratio; }
  if (h > canvas.height) { h = canvas.height; w = Math.min(canvas.width, h * ratio); }
  const x = Math.max(0, Math.min(canvas.width - w, b.x1 + b.w / 2 - w / 2));
  const y = Math.max(0, Math.min(canvas.height - h, b.y1 + b.h / 2 - h / 2));
  const outW = 1400;
  const k = outW / w;
  const c = document.createElement("canvas");
  c.width = outW;
  c.height = Math.round(h * k);
  const ctx = c.getContext("2d")!;
  ctx.drawImage(canvas, x, y, w, h, 0, 0, c.width, c.height);
  ctx.translate(-x * k, -y * k);
  ctx.scale(k, k);
  const colour = m.status === "done" ? "#2E9D5B" : "#F08A3E";
  ctx.lineWidth = 4 / k;
  ctx.strokeStyle = colour;
  ctx.setLineDash(m.status === "done" ? [] : [14 / k, 10 / k]);
  for (const sh of shapes) {
    const p = sh.px;
    if (sh.type === "text") continue;
    ctx.beginPath();
    if (sh.type === "circle" && p.length >= 2) ctx.arc(p[0][0], p[0][1], Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1]), 0, Math.PI * 2);
    else if ((sh.type === "box" || sh.type === "square") && p.length >= 2) ctx.rect(Math.min(p[0][0], p[1][0]), Math.min(p[0][1], p[1][1]), Math.abs(p[1][0] - p[0][0]), Math.abs(p[1][1] - p[0][1]));
    else p.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
    if (CLOSED.has(sh.type)) {
      if (sh.type === "shape") ctx.closePath();
      ctx.globalAlpha = m.status === "done" ? 0.42 : 0.5;
      ctx.fillStyle = colour;
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    ctx.stroke();
  }
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.85));
  c.width = c.height = 0;
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

/** A small JPEG of a photo for the card. Unreadable photos (HEIC on some phones) are skipped. */
async function thumb(bytes: Uint8Array): Promise<Uint8Array | null> {
  try {
    const bmp = await createImageBitmap(new Blob([bytes as BlobPart]));
    const k = 600 / Math.max(bmp.width, bmp.height);
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * Math.min(1, k));
    c.height = Math.round(bmp.height * Math.min(1, k));
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.8));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

// ---------- the mark's card ----------

const hex = (h: string) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const C = {
  indigo: INDIGO,
  indigoDark: hex("#3a3db0"),
  indigoTint: hex("#e7e7fb"),
  orange: ORANGE,
  orangeTint: hex("#fde6d3"),
  orangeDark: hex("#8a3f08"),
  green: GREEN,
  greenTint: hex("#e3f3e9"),
  greenDark: hex("#1f7a44"),
  paper: hex("#f4f1ea"),
  cream: CREAM,
  line: hex("#e6e1d6"),
  ink: INK,
  muted: MUTED,
  white: rgb(1, 1, 1),
};

/** A rounded box. `top` is the box's top edge in PDF space (y up). */
function roundBox(page: PDFPage, x: number, top: number, w: number, h: number, r: number, o: { fill?: RGB; border?: RGB; borderWidth?: number }) {
  r = Math.min(r, w / 2, h / 2);
  const d = `M ${r} 0 H ${w - r} A ${r} ${r} 0 0 1 ${w} ${r} V ${h - r} A ${r} ${r} 0 0 1 ${w - r} ${h} H ${r} A ${r} ${r} 0 0 1 0 ${h - r} V ${r} A ${r} ${r} 0 0 1 ${r} 0 Z`;
  page.drawSvgPath(d, { x, y: top, color: o.fill, borderColor: o.border, borderWidth: o.border ? o.borderWidth ?? 1 : 0 });
}

/** The Konbase logo: a rounded tile with the orange dot over two cream ones. */
function logo(page: PDFPage, x: number, top: number, size: number, tile: RGB, dots: RGB) {
  const k = size / 64;
  roundBox(page, x, top, size, size, 18 * k, { fill: tile });
  page.drawCircle({ x: x + 32 * k, y: top - 23 * k, size: 8.5 * k, color: C.orange });
  page.drawCircle({ x: x + 22 * k, y: top - 41 * k, size: 8.5 * k, color: dots });
  page.drawCircle({ x: x + 42 * k, y: top - 41 * k, size: 8.5 * k, color: dots });
}

async function markCard(o: {
  mark: MarkRow;
  location: string;
  layer: string;
  project: string;
  crop: Uint8Array | null;
  photos: Uint8Array[];
  docs: string[];
  addedBy: string;
  statusBy: string;
}) {
  const doc = await PDFDocument.create();
  doc.setTitle(`${o.mark.name} · ${o.location} · ${o.layer}`);
  doc.setCreator("Konbase");
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const W = 595.28, H = 841.89, M = 36;
  const CW = W - 2 * M;
  const done = o.mark.status === "done";
  let page = null as unknown as PDFPage; // set by newPage() straight away
  let y = 0;

  const footer = () => {
    page.drawLine({ start: { x: M, y: 34 }, end: { x: W - M, y: 34 }, thickness: 0.75, color: C.line });
    page.drawText(winAnsi(`${o.project}  ·  ${o.location}  ·  ${o.layer}  ·  ${o.mark.name}`), { x: M, y: 20, size: 8, font: regular, color: C.muted });
    const made = "Made with Konbase · konbase.com";
    page.drawText(made, { x: W - M - regular.widthOfTextAtSize(made, 8), y: 20, size: 8, font: bold, color: C.indigo });
  };
  const newPage = (first: boolean) => {
    page = doc.addPage([W, H]);
    page.drawRectangle({ x: 0, y: 0, width: W, height: H, color: C.cream });
    // Header band
    const band = first ? 64 : 44;
    page.drawRectangle({ x: 0, y: H - band, width: W, height: band, color: C.indigo });
    const ls = first ? 34 : 24;
    logo(page, M, H - (band - ls) / 2, ls, hex("#6b6fe0"), C.cream);
    page.drawText("Konbase", { x: M + ls + 10, y: H - band / 2 - (first ? 7 : 5), size: first ? 20 : 14, font: bold, color: C.cream });
    const right = first ? "Quality record" : `${winAnsi(o.mark.name)} continued`;
    page.drawText(right, { x: W - M - bold.widthOfTextAtSize(right, first ? 12 : 10), y: H - band / 2 + (first ? 1 : -4), size: first ? 12 : 10, font: bold, color: C.cream });
    if (first) {
      const stamp = `Downloaded ${when(new Date().toISOString())}`;
      page.drawText(stamp, { x: W - M - regular.widthOfTextAtSize(stamp, 8.5), y: H - band / 2 - 13, size: 8.5, font: regular, color: hex("#d4d5f6") });
    }
    y = H - band - 26;
  };
  const need = (h: number) => {
    if (y - h >= 52) return;
    footer();
    newPage(false);
  };
  const heading = (t: string, count?: number) => {
    need(30);
    page.drawText(t, { x: M, y: y - 13, size: 13, font: bold, color: C.ink });
    if (count !== undefined) {
      const tw = bold.widthOfTextAtSize(t, 13);
      const c = String(count);
      const cw = bold.widthOfTextAtSize(c, 9) + 12;
      roundBox(page, M + tw + 8, y - 1, cw, 16, 8, { fill: C.indigoTint });
      page.drawText(c, { x: M + tw + 14, y: y - 12, size: 9, font: bold, color: C.indigoDark });
    }
    y -= 22;
  };
  const wrap = (s: string, size: number, font: PDFFont, maxW: number) => {
    const out: string[] = [];
    for (const para of winAnsi(s).split("\n")) {
      let line = "";
      for (const word of para.split(/\s+/)) {
        const next = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(next, size) > maxW && line) {
          out.push(line);
          line = word;
        } else line = next;
      }
      out.push(line);
    }
    return out;
  };
  const fit = (s: string, size: number, font: PDFFont, maxW: number) => {
    const t = winAnsi(s);
    if (font.widthOfTextAtSize(t, size) <= maxW) return t;
    let cut = t;
    while (cut.length > 1 && font.widthOfTextAtSize(`${cut}...`, size) > maxW) cut = cut.slice(0, -1);
    return `${cut.trimEnd()}...`;
  };

  newPage(true);

  // Reference, with the status pill beside it
  const ref = winAnsi(o.mark.name);
  let refSize = 34;
  while (refSize > 18 && bold.widthOfTextAtSize(ref, refSize) > CW - 150) refSize -= 2;
  page.drawText(ref, { x: M, y: y - refSize * 0.78, size: refSize, font: bold, color: C.ink });
  const st = statusText(o.mark.status);
  const pw = bold.widthOfTextAtSize(st, 12) + 40;
  const px = W - M - pw;
  const ptop = y - refSize * 0.78 / 2 + 15;
  roundBox(page, px, ptop, pw, 30, 15, { fill: done ? C.green : C.orange });
  if (done) {
    page.drawSvgPath("M 0 5 L 4 9 L 11 0", { x: px + 13, y: ptop - 10.5, borderColor: C.white, borderWidth: 2.2 });
  } else page.drawCircle({ x: px + 17, y: ptop - 15, size: 4, color: C.white });
  page.drawText(st, { x: px + 29, y: ptop - 19.5, size: 12, font: bold, color: C.white });
  y -= refSize * 0.78 + 14;

  // Where: Location · Layer · Project
  const crumbs: [string, RGB][] = [[o.location, C.ink], [o.layer, C.indigo], [o.project, C.muted]];
  let cx = M;
  crumbs.forEach(([t, col], i) => {
    if (i) {
      page.drawText("/", { x: cx + 6, y: y - 12, size: 12, font: regular, color: C.line });
      cx += 20;
    }
    const s = winAnsi(t);
    page.drawText(s, { x: cx, y: y - 12, size: 12, font: i === 2 ? regular : bold, color: col });
    cx += bold.widthOfTextAtSize(s, 12);
  });
  y -= 34;

  // Key facts in three tiles
  const tiles: [string, string, string][] = [
    ["Date", when(o.mark.pour_date, false) || "Not set", ""],
    [done ? "Completed on" : "Status since", when(o.mark.status_changed_at ?? o.mark.created_at), o.statusBy || o.addedBy],
    ["Added", when(o.mark.created_at), o.addedBy],
  ];
  const gap = 10, tw = (CW - gap * 2) / 3, th = 58;
  tiles.forEach(([label, value, sub], i) => {
    const x = M + i * (tw + gap);
    roundBox(page, x, y, tw, th, 12, { fill: i === 1 ? (done ? C.greenTint : C.orangeTint) : C.white, border: i === 1 ? undefined : C.line });
    page.drawText(label.toUpperCase(), { x: x + 12, y: y - 17, size: 7.5, font: bold, color: i === 1 ? (done ? C.greenDark : C.orangeDark) : C.muted });
    page.drawText(fit(value, 12, bold, tw - 24), { x: x + 12, y: y - 33, size: 12, font: bold, color: C.ink });
    if (sub) page.drawText(fit(`by ${sub}`, 9, regular, tw - 24), { x: x + 12, y: y - 47, size: 9, font: regular, color: C.muted });
  });
  y -= th + 22;

  // Notes
  if (o.mark.notes?.trim()) {
    const lines = wrap(o.mark.notes, 10.5, regular, CW - 34);
    const nh = lines.length * 14 + 34;
    need(Math.min(nh, 200));
    roundBox(page, M, y, CW, nh, 12, { fill: C.white, border: C.line });
    page.drawRectangle({ x: M, y: y - nh + 10, width: 4, height: nh - 20, color: C.indigo });
    page.drawText("NOTES", { x: M + 17, y: y - 17, size: 7.5, font: bold, color: C.muted });
    let ny = y - 33;
    for (const l of lines) {
      page.drawText(l, { x: M + 17, y: ny, size: 10.5, font: regular, color: C.ink });
      ny -= 14;
    }
    y -= nh + 22;
  }

  // Where it is on the drawing
  if (o.crop) {
    const img = await doc.embedJpg(o.crop);
    const h = (img.height / img.width) * CW;
    need(h + 30);
    heading("On the drawing");
    page.drawImage(img, { x: M, y: y - h, width: CW, height: h });
    roundBox(page, M, y, CW, h, 10, { border: C.line, borderWidth: 1.5 });
    y -= h + 22;
  }

  // Photos
  if (o.photos.length) {
    heading("Photos", o.photos.length);
    const cols = 3, g = 8;
    const cw = (CW - g * (cols - 1)) / cols;
    const shown: PDFImage[] = [];
    for (const p of o.photos.slice(0, 9)) {
      const t = await thumb(p);
      if (t) shown.push(await doc.embedJpg(t));
    }
    for (let i = 0; i < shown.length; i += cols) {
      const rh = cw * 0.66;
      need(rh + g);
      shown.slice(i, i + cols).forEach((img, j) => {
        const x = M + j * (cw + g);
        roundBox(page, x, y, cw, rh, 8, { fill: C.paper });
        const sc = Math.min(cw / img.width, rh / img.height);
        const iw = img.width * sc, ih = img.height * sc;
        page.drawImage(img, { x: x + (cw - iw) / 2, y: y - rh + (rh - ih) / 2, width: iw, height: ih });
      });
      y -= rh + g;
    }
    need(16);
    const more = o.photos.length > shown.length ? `All ${o.photos.length} photos, full size, are in the Photos folder.` : "Full size photos are in the Photos folder.";
    page.drawText(more, { x: M, y: y - 9, size: 8.5, font: regular, color: C.muted });
    y -= 26;
  }

  // Documents
  if (o.docs.length) {
    heading("Documents", o.docs.length);
    for (const d of o.docs) {
      need(30);
      roundBox(page, M, y, CW, 26, 8, { fill: C.white, border: C.line });
      roundBox(page, M + 8, y - 5, 16, 16, 4, { fill: C.indigoTint });
      page.drawText("PDF", { x: M + 9.5, y: y - 16, size: 5.5, font: bold, color: C.indigoDark });
      page.drawText(fit(d, 10.5, bold, CW - 50), { x: M + 32, y: y - 17, size: 10.5, font: bold, color: C.ink });
      y -= 31;
    }
    page.drawText("In the Documents folder.", { x: M, y: y - 7, size: 8.5, font: regular, color: C.muted });
  }

  footer();
  return doc.save();
}

/** Hands the ZIP over: the share sheet on phones (Save to Files, email, WhatsApp), a download on computers. */
export async function saveZip(blob: Blob, fileName: string) {
  return saveFile(blob, fileName, "application/zip");
}

/** Phones get the share sheet (save to Files, send by email); computers download it. */
export async function saveFile(blob: Blob, fileName: string, type: string) {
  const file = new File([blob], fileName, { type });
  const phone = window.matchMedia("(pointer: coarse)").matches;
  if (phone && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: fileName });
      return;
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
