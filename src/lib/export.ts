"use client";

import { Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import { createClient } from "@/lib/supabase/client";
import { extOf, fetchDrawing, signedUrls } from "@/lib/storage";
import { openPdf } from "@/lib/pdf";
import { bbox, shapesOf, toPage, type Layer, type Mark, type PageViewport, type Pt, type Shape } from "@/lib/marks";

/**
 * Download as a ZIP: one mark, one layer or the whole drawing, laid out as
 *   {Location}/
 *     {Location} - all marks.csv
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
const LINE = rgb(0xe6 / 255, 0xe1 / 255, 0xd6 / 255);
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

const statusText = (s: Mark["status"]) => (s === "done" ? "Done" : "In progress");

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
  const fileName = `${exportName(input)}.zip`;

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
  const folderOf = (m: MarkRow) => `${loc}/${cleanName(layerOf.get(m.layer_id)?.name ?? "Layer")}/${cleanName(m.name)}`;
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

  const total = jobs.length + marks.length + new Set(marks.map((m) => m.layer_id)).size + 1;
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
  const add = (path: string, data: Uint8Array, compress = false) => {
    const entry = compress ? new ZipDeflate(path, { level: 6 }) : new ZipPassThrough(path);
    entry.mtime = new Date();
    zip.add(entry);
    entry.push(data, true);
  };

  // 5. One markup per layer, in that layer's folder, showing only that layer's marks.
  const drawingBytes = new Uint8Array(await fetchDrawing(markup.pdf_path));
  const layerIds = [...new Set(marks.map((m) => m.layer_id))];
  let src: PDFDocument | null = null;
  try {
    src = await PDFDocument.load(drawingBytes, { ignoreEncryption: true });
  } catch {
    src = null;
  }
  for (const lid of layerIds) {
    const lname = cleanName(layerOf.get(lid)?.name ?? "Layer");
    onProgress({ text: `Drawing the ${lname} markup`, done, total });
    const path = `${loc}/${lname}/${loc} - ${lname}.pdf`;
    try {
      if (!src) throw new Error("Unreadable drawing");
      add(path, await markedDrawing(src, markup.page_number, marks.filter((m) => m.layer_id === lid)));
    } catch {
      // A drawing pdf-lib cannot read still goes in, as it was uploaded.
      add(path, drawingBytes);
    }
    tick(`${lname} markup ready`);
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
    folderOf(m).slice(loc.length + 1),
  ]);
  const csv = "﻿" + [head, ...rows].map((r) => r.map((c) => (/[",\n\r]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\r\n");
  add(`${loc}/${loc} - all marks.csv`, new TextEncoder().encode(csv), true);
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
      const b = bbox(all);
      const name = `${m.name}${m.status === "done" ? " (done)" : ""}`;
      label(page, font, name, [b.x1 + b.w / 2, b.y1 + b.h / 2], lw * 8, turn, colour, true);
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
  const W = 595.28, H = 841.89, M = 40;
  let page = doc.addPage([W, H]);
  let y = H - M;

  const need = (h: number) => {
    if (y - h >= M + 20) return;
    footer();
    page = doc.addPage([W, H]);
    y = H - M;
  };
  const footer = () =>
    page.drawText(winAnsi(`Konbase · ${o.project} · ${o.location} · ${o.layer} · ${o.mark.name}`), { x: M, y: M - 14, size: 8, font: regular, color: MUTED });
  const text = (s: string, size: number, font: PDFFont, colour = INK, x = M) => {
    need(size + 4);
    y -= size;
    page.drawText(winAnsi(s), { x, y, size, font, color: colour });
    y -= 4;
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

  // Top line
  page.drawText("Konbase", { x: M, y: y - 12, size: 13, font: bold, color: INDIGO });
  const stamp = `Downloaded ${when(new Date().toISOString())}`;
  page.drawText(stamp, { x: W - M - regular.widthOfTextAtSize(stamp, 9), y: y - 11, size: 9, font: regular, color: MUTED });
  y -= 30;

  // Reference and status
  text(o.mark.name, 30, bold);
  y -= 4;
  const st = statusText(o.mark.status);
  const stW = bold.widthOfTextAtSize(st, 12) + 28;
  page.drawRectangle({ x: M, y: y - 24, width: stW, height: 24, color: o.mark.status === "done" ? GREEN : ORANGE });
  page.drawCircle({ x: M + 11, y: y - 12, size: 3.5, color: rgb(1, 1, 1) });
  page.drawText(st, { x: M + 20, y: y - 16.5, size: 12, font: bold, color: rgb(1, 1, 1) });
  y -= 40;

  // Details
  const rows: [string, string][] = [
    ["Location", o.location],
    ["Layer", o.layer],
    ["Project", o.project],
    ["Date", when(o.mark.pour_date, false)],
    ["Status", `${st}${o.mark.status_changed_at ? `, ${when(o.mark.status_changed_at)}` : ""}${o.statusBy ? ` by ${o.statusBy}` : ""}`],
    ["Added", `${when(o.mark.created_at)}${o.addedBy ? ` by ${o.addedBy}` : ""}`],
    ["Last changed", when(o.mark.updated_at)],
  ].filter((r): r is [string, string] => !!r[1]);
  const RH = 19;
  page.drawRectangle({ x: M, y: y - rows.length * RH - 8, width: W - 2 * M, height: rows.length * RH + 8, color: CREAM, borderColor: LINE, borderWidth: 1 });
  y -= 6;
  for (const [k, v] of rows) {
    page.drawText(k, { x: M + 14, y: y - 13, size: 10, font: bold, color: MUTED });
    page.drawText(winAnsi(v).slice(0, 90), { x: M + 110, y: y - 13, size: 10.5, font: regular, color: INK });
    y -= RH;
  }
  y -= 20;

  // Notes
  if (o.mark.notes?.trim()) {
    text("Notes", 13, bold);
    for (const line of wrap(o.mark.notes, 11, regular, W - 2 * M)) text(line, 11, regular);
    y -= 10;
  }

  // Where it is on the drawing
  if (o.crop) {
    const img = await doc.embedJpg(o.crop);
    const w = W - 2 * M;
    const h = (img.height / img.width) * w;
    need(h + 24);
    text("On the drawing", 13, bold);
    y -= 4;
    page.drawImage(img, { x: M, y: y - h, width: w, height: h });
    page.drawRectangle({ x: M, y: y - h, width: w, height: h, borderColor: LINE, borderWidth: 1 });
    y -= h + 14;
  }

  // Photos
  if (o.photos.length) {
    need(40);
    text(`Photos (${o.photos.length})`, 13, bold);
    y -= 4;
    const cols = 3, gap = 8;
    const cw = (W - 2 * M - gap * (cols - 1)) / cols;
    const shown: PDFImage[] = [];
    for (const p of o.photos.slice(0, 9)) {
      const t = await thumb(p);
      if (t) shown.push(await doc.embedJpg(t));
    }
    for (let i = 0; i < shown.length; i += cols) {
      const row = shown.slice(i, i + cols);
      const rh = Math.min(cw * 0.62, Math.max(...row.map((img) => (img.height / img.width) * cw)));
      need(rh + gap);
      row.forEach((img, j) => {
        const s = Math.min(cw / img.width, rh / img.height);
        const iw = img.width * s, ih = img.height * s;
        const x = M + j * (cw + gap) + (cw - iw) / 2;
        page.drawImage(img, { x, y: y - rh + (rh - ih) / 2, width: iw, height: ih });
      });
      y -= rh + gap;
    }
    text(o.photos.length > shown.length ? `All ${o.photos.length} photos, full size, are in the Photos folder.` : "Full size photos are in the Photos folder.", 9, regular, MUTED);
    y -= 6;
  }

  // Documents
  if (o.docs.length) {
    need(40);
    text(`Documents (${o.docs.length})`, 13, bold);
    for (const d of o.docs) text(`- ${d}`, 11, regular);
    text("In the Documents folder.", 9, regular, MUTED);
  }

  footer();
  return doc.save();
}

/** Hands the ZIP over: the share sheet on phones (Save to Files, email, WhatsApp), a download on computers. */
export async function saveZip(blob: Blob, fileName: string) {
  const file = new File([blob], fileName, { type: "application/zip" });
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
