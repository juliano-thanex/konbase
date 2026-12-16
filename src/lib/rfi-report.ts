"use client";

import { Zip, ZipPassThrough } from "fflate";
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage, type RGB } from "pdf-lib";
import { createClient } from "@/lib/supabase/client";
import { signedUrls } from "@/lib/storage";
import { isPhoto } from "@/lib/rfi-files";
import { PRIORITY_LABEL, STATUS_LABEL, daysOpen, fmtDay, inView, rfiCounts, rfiStatus, sortRfis, type RfiRow, type RfiStatus } from "@/lib/rfi";

/**
 * The RFI report: a branded A4 PDF and the same report as plain text for an email.
 * Someone outside the project must be able to follow it, so each RFI carries its question (description),
 * dates, status and the update (or the whole trail), with small pictures of attached photos.
 */

export type ReportScope = "all" | "open" | "overdue";
export type ReportDepth = "latest" | "full";
export const SCOPE_LABEL: Record<ReportScope, string> = { all: "All RFIs", open: "Open RFIs, including overdue", overdue: "Overdue RFIs" };
export const DEPTH_LABEL: Record<ReportDepth, string> = { latest: "Latest update", full: "Full trail" };

type Attachment = { name: string; path: string; mime: string | null };
export type ReportUpdate = { number: number; body: string; by: string; at: string; files: Attachment[] };
/** Updates of every RFI on the project, newest first, loaded once when the report opens. */
export type ReportData = Record<string, ReportUpdate[]>;

export type ReportInput = {
  company: string;
  project: string;
  rfis: RfiRow[];
  data: ReportData;
  scope: ReportScope;
  depth: ReportDepth;
  today: string;
  /** Small pictures of attached photos, by storage path. */
  thumbs?: Map<string, Uint8Array | null>;
  /** One RFI on its own (its download): titled with its ref, no project totals. */
  single?: boolean;
};

const chunks = <T,>(list: T[], n: number) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

export async function loadReportData(rfiIds: string[], people: Record<string, string>): Promise<ReportData> {
  const supabase = createClient();
  type U = { id: string; rfi_id: string; number: number; body: string; created_by: string | null; created_at: string };
  type F = { update_id: string; name: string; storage_path: string; mime_type: string | null; created_at: string };
  const updates: U[] = [];
  for (const ids of chunks(rfiIds, 150)) {
    const { data, error } = await supabase.from("rfi_updates").select("id, rfi_id, number, body, created_by, created_at").in("rfi_id", ids);
    if (error) throw error;
    updates.push(...(data ?? []));
  }
  const files: F[] = [];
  for (const ids of chunks(updates.map((u) => u.id), 150)) {
    const { data, error } = await supabase.from("rfi_files").select("update_id, name, storage_path, mime_type, created_at").in("update_id", ids).order("created_at");
    if (error) throw error;
    files.push(...(data ?? []));
  }
  const out: ReportData = {};
  for (const u of updates.sort((a, b) => b.number - a.number)) {
    (out[u.rfi_id] ??= []).push({
      number: u.number,
      body: u.body,
      by: (u.created_by && people[u.created_by]) || "Someone",
      at: u.created_at,
      files: files.filter((f) => f.update_id === u.id).map((f) => ({ name: f.name, path: f.storage_path, mime: f.mime_type })),
    });
  }
  return out;
}

/** The RFIs in the report, in the list's default order: overdue, open, then closed, oldest first in each. */
export function reportRfis(input: Pick<ReportInput, "rfis" | "scope" | "today">) {
  return sortRfis(input.rfis.filter((r) => inView(r, input.scope, input.today)), null, input.today);
}

const shown = (input: ReportInput, r: RfiRow) => {
  const all = input.data[r.id] ?? [];
  return input.depth === "full" ? all : all.slice(0, 1);
};

/** "16 Dec 2026, 19:58", UK time. */
export function when(at: string) {
  const d = new Date(at);
  const tz = { timeZone: "Europe/London" } as const;
  return `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", ...tz })}, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", ...tz })}`;
}

/** Photos to show as small pictures: shrunk on the device to keep the PDF light. Kept between previews. */
export async function loadThumbs(input: ReportInput, cache: Map<string, Uint8Array | null>) {
  const wanted = reportRfis(input)
    .flatMap((r) => shown(input, r))
    .flatMap((u) => u.files)
    .filter((f) => isPhoto(f.mime) && !cache.has(f.path))
    .map((f) => f.path);
  if (!wanted.length) return cache;
  const urls = await signedUrls("files", wanted);
  await Promise.all(
    wanted.map(async (path) => {
      try {
        const res = await fetch(urls[path]);
        if (!res.ok) throw new Error("download");
        const bitmap = await createImageBitmap(await res.blob(), { imageOrientation: "from-image" });
        // Cropped to 4:3 so every picture sits in the same box.
        const w = 360;
        const h = 270;
        const scale = Math.max(w / bitmap.width, h / bitmap.height);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        canvas.getContext("2d")!.drawImage(bitmap, (w - bitmap.width * scale) / 2, (h - bitmap.height * scale) / 2, bitmap.width * scale, bitmap.height * scale);
        bitmap.close();
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.78));
        cache.set(path, blob ? new Uint8Array(await blob.arrayBuffer()) : null);
      } catch {
        cache.set(path, null); // HEIC on some desktops, or gone: listed by name instead
      }
    }),
  );
  return cache;
}

// ---------------------------------------------------------------------------
// Plain text for an email
// ---------------------------------------------------------------------------

function updateLine(u: ReportUpdate) {
  const names = u.files.map((f) => f.name);
  return [u.body.replace(/\s*\n\s*/g, " ").trim(), names.length ? `(Attached: ${names.join(", ")})` : ""].filter(Boolean).join(" ");
}

export function reportText(input: ReportInput) {
  const { today } = input;
  const counts = rfiCounts(input.rfis, today);
  const list = reportRfis(input);
  const lines = [
    `${input.project}: RFI report`,
    `${SCOPE_LABEL[input.scope]}, ${DEPTH_LABEL[input.depth].toLowerCase()}, ${fmtDay(today, today, true)}`,
    input.company,
    "",
    `Open: ${counts.open} (${counts.overdue} overdue)`,
    `Closed: ${counts.closed}`,
  ];
  list.forEach((r, i) => {
    const s = rfiStatus(r, today);
    lines.push("", `${i + 1}. ${r.ref}: ${r.subject}`, `Status: ${STATUS_LABEL[s]}`);
    lines.push(
      [
        `Issued: ${fmtDay(r.issued, today, true)}`,
        `Required: ${r.required ? fmtDay(r.required, today, true) : "Not set"}`,
        r.closed ? `Closed: ${fmtDay(r.closed, today, true)}` : "",
        `Days open: ${daysOpen(r, today)}`,
      ]
        .filter(Boolean)
        .join(" | "),
    );
    const extra = [r.withParty ? `With: ${r.withParty}` : "", r.priority ? `Priority: ${PRIORITY_LABEL[r.priority]}` : ""].filter(Boolean).join(" | ");
    if (extra) lines.push(extra);
    if (r.description) lines.push(`Query: ${r.description.replace(/\s*\n\s*/g, " ").trim()}`);
    const ups = shown(input, r);
    if (!ups.length) lines.push("Update: None yet");
    else if (input.depth === "latest") lines.push(`Update, ${when(ups[0].at)}, ${ups[0].by}: ${updateLine(ups[0])}`);
    else {
      lines.push("Updates:");
      ups.forEach((u) => lines.push(`(${u.number}) ${when(u.at)}, ${u.by}: ${updateLine(u)}`));
    }
  });
  if (!list.length) lines.push("", "Nothing to report.");
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// PDF
// ---------------------------------------------------------------------------

const hex = (h: string) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);
const INK = hex("#1a1917");
const MUTED = hex("#5e5a52");
const LINE = hex("#ddd7ca");
const WHITE = rgb(1, 1, 1);
const CREAM = hex("#fffdf8");
const TONE: Record<RfiStatus, { tint: RGB; dark: RGB }> = {
  overdue: { tint: hex("#fce4e1"), dark: hex("#7a2219") },
  open: { tint: hex("#fde6d3"), dark: hex("#8a3f08") },
  closed: { tint: hex("#e3f3e9"), dark: hex("#1f7a44") },
};

/** The standard PDF fonts only know Western characters: swap the common others, mark the rest. */
const safe = (t: string) =>
  t
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, "-")
    .replace(/…/g, "...")
    .replace(/\t/g, " ")
    .replace(/[^\n\x20-\x7E\xA0-\xFF€]/g, "?")
    .trim();

function wrap(text: string, size: number, font: PDFFont, width: number): string[] {
  const out: string[] = [];
  for (const para of safe(text).split("\n")) {
    let line = "";
    for (let word of para.split(/\s+/)) {
      // A word longer than the line (a long link or file name) is broken across lines.
      while (font.widthOfTextAtSize(word, size) > width) {
        let n = word.length;
        while (n > 1 && font.widthOfTextAtSize(word.slice(0, n), size) > width) n--;
        if (line) {
          out.push(line);
          line = "";
        }
        out.push(word.slice(0, n));
        word = word.slice(n);
      }
      const next = line ? `${line} ${word}` : word;
      if (line && font.widthOfTextAtSize(next, size) > width) {
        out.push(line);
        line = word;
      } else line = next;
    }
    out.push(line);
  }
  return out;
}

function box(page: PDFPage, x: number, top: number, w: number, h: number, r: number, fill: RGB, border?: RGB) {
  r = Math.min(r, w / 2, h / 2);
  page.drawSvgPath(`M ${r} 0 H ${w - r} A ${r} ${r} 0 0 1 ${w} ${r} V ${h - r} A ${r} ${r} 0 0 1 ${w - r} ${h} H ${r} A ${r} ${r} 0 0 1 0 ${h - r} V ${r} A ${r} ${r} 0 0 1 ${r} 0 Z`, {
    x,
    y: top,
    color: fill,
    borderColor: border,
    borderWidth: border ? 1 : 0,
  });
}

export async function buildReport(input: ReportInput): Promise<Uint8Array> {
  const { today } = input;
  const doc = await PDFDocument.create();
  doc.setTitle(safe(input.single ? `${input.project}: RFI ${input.rfis[0]?.ref ?? ""}` : `${input.project}: RFI report, ${SCOPE_LABEL[input.scope]}`));
  doc.setAuthor(safe(input.company));
  doc.setCreator("Konbase");
  doc.setLanguage("en-GB");
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  const W = 595.28;
  const H = 841.89;
  const M = 42;
  const CW = W - 2 * M;
  const BOTTOM = 50;
  let page!: PDFPage;
  let y = 0;
  const text = (t: string, x: number, at: number, size: number, font: PDFFont, color: RGB = INK) => page.drawText(safe(t), { x, y: at, size, font, color });
  const right = (t: string, x: number, at: number, size: number, font: PDFFont, color: RGB = INK) => text(t, x - font.widthOfTextAtSize(safe(t), size), at, size, font, color);

  const newPage = (first = false) => {
    page = doc.addPage([W, H]);
    if (first) {
      text(input.company, M, H - 56, 15, bold);
      right(input.project, W - M, H - 50, 13, bold);
      right(fmtDay(today, today, true), W - M, H - 67, 10.5, regular, MUTED);
      y = H - 100;
    } else {
      text(input.company, M, H - 50, 9.5, bold, MUTED);
      right(`${input.project}  |  RFI report`, W - M, H - 50, 9.5, regular, MUTED);
      y = H - 82;
    }
  };

  newPage(true);
  if (input.single) {
    text(`RFI ${input.rfis[0]?.ref ?? ""}`, M, y - 20, 27, bold);
    text(DEPTH_LABEL.full, M, y - 40, 13, regular, MUTED);
    y -= 60;
  } else {
    text("RFI report", M, y - 20, 27, bold);
    text(`${SCOPE_LABEL[input.scope]}  ·  ${DEPTH_LABEL[input.depth]}`, M, y - 40, 13, regular, MUTED);
    y -= 56;
  }

  // Totals for the whole project, not on a single RFI.
  if (!input.single) {
  const counts = rfiCounts(input.rfis, today);
  const tiles: [string, number, string, RfiStatus][] = [
    ["Open", counts.open, "Includes overdue", "open"],
    ["Overdue", counts.overdue, "Past the required date", "overdue"],
    ["Closed", counts.closed, "", "closed"],
  ];
  const tw = (CW - 20) / 3;
  tiles.forEach(([label, n, sub, s], i) => {
    const x = M + i * (tw + 10);
    box(page, x, y, tw, 54, 10, TONE[s].tint);
    text(String(n), x + 13, y - 37, 27, bold, TONE[s].dark);
    const lx = x + 23 + bold.widthOfTextAtSize(String(n), 27);
    text(label, lx, sub ? y - 25 : y - 32, 12, bold, TONE[s].dark);
    if (sub) text(sub, lx, y - 38, 8.5, regular, TONE[s].dark);
  });
  y -= 76;
  }

  const thumbs = new Map<string, PDFImage>();
  for (const [path, bytes] of input.thumbs ?? []) if (bytes) thumbs.set(path, await doc.embedJpg(bytes));

  const PAD = 14;
  const X = M + PAD + 32; // left edge of the card's content, after the number
  const CWIDTH = W - M - PAD - X;
  const NUM = 34; // room for the update number
  const UW = CWIDTH - NUM - 10; // update text width
  const GAP = 10; // between RFI cards
  const UGAP = 6; // between update cards
  const TH_W = 92;
  const TH_H = 69;
  const perRow = Math.max(1, Math.floor((UW + 6) / (TH_W + 6)));
  const FULL = H - 82 - BOTTOM; // usable height of a continuation page

  type Part = { no: number; head: string; text: string[]; pics: PDFImage[]; names: string[]; h: number };
  const measure = (p: Omit<Part, "h">): Part => {
    const rows = Math.ceil(p.pics.length / perRow);
    return { ...p, h: 25 + p.text.length * 14 + (rows ? rows * (TH_H + 6) + 2 : 0) + p.names.length * 12 + 5 };
  };

  const list = reportRfis(input);
  if (!list.length) text("Nothing to report.", M, y - 14, 12, regular, MUTED);

  list.forEach((r, i) => {
    const s = rfiStatus(r, today);
    const label = STATUS_LABEL[s];
    const pillW = bold.widthOfTextAtSize(label, 9.5) + 18;
    const title = wrap(`${r.ref}  ${r.subject}`, 13, bold, CWIDTH - pillW - 8);
    const extra = [r.withParty ? ["With", r.withParty] : null, r.priority ? ["Priority", PRIORITY_LABEL[r.priority]] : null].filter(Boolean) as string[][];
    const desc = r.description ? wrap(r.description, 10.5, regular, CWIDTH) : [];

    // Each update, split into parts if one is taller than a page.
    const parts: Part[] = [];
    for (const u of shown(input, r)) {
      const pics = u.files.filter((f) => thumbs.has(f.path)).map((f) => thumbs.get(f.path)!);
      const others = u.files.filter((f) => !thumbs.has(f.path)).map((f) => f.name);
      const names = others.length ? wrap(`Attached: ${others.join(", ")}`, 9, regular, UW) : [];
      const head = `${when(u.at)}, ${u.by}`;
      let lines = u.body ? wrap(u.body, 10.5, regular, UW) : [];
      const room = Math.floor((FULL - PAD * 2 - 18 - 30) / 14);
      while (lines.length > room) {
        parts.push(measure({ no: u.number, head, text: lines.slice(0, room), pics: [], names: [] }));
        lines = lines.slice(room);
      }
      parts.push(measure({ no: u.number, head, text: lines, pics, names }));
    }

    const headH = PAD + title.length * 17 + 5 + 14 + (extra.length ? 14 : 0) + (desc.length ? desc.length * 14 + 6 : 0) + 4;
    const bodyH = (ps: Part[]) => (ps.length ? ps.reduce((a, p) => a + p.h + UGAP, 0) - UGAP : 12) + PAD;
    const room = () => y - BOTTOM;
    const whole = headH + bodyH(parts);
    // Start on a new page if the card (or at least its top and first update) does not fit.
    if (room() < (whole <= FULL ? whole : headH + bodyH(parts.slice(0, 1)))) newPage();

    let rest = parts;
    let first = true;
    do {
      const top = first ? headH : PAD + 18;
      let n = rest.length;
      while (n > 1 && top + bodyH(rest.slice(0, n)) > room()) n--;
      const these = rest.slice(0, n);
      const h = top + bodyH(these);
      box(page, M, y, CW, h, 14, CREAM, LINE);
      let at = y - PAD;
      if (first) {
        page.drawCircle({ x: M + PAD + 10, y: at - 8, size: 11, color: INK });
        const no = String(i + 1);
        text(no, M + PAD + 10 - bold.widthOfTextAtSize(no, 10) / 2, at - 11.6, 10, bold, WHITE);
        title.forEach((line, k) => text(line, X, at - 12.5 - k * 17, 13, bold));
        const px = X + bold.widthOfTextAtSize(title[title.length - 1], 13) + 8;
        const py = at + 1.5 - (title.length - 1) * 17;
        box(page, px, py, pillW, 19, 9.5, TONE[s].tint);
        text(label, px + 9, py - 13, 9.5, bold, TONE[s].dark);
        at -= title.length * 17 + 5;
        const meta = (items: [string, string, RGB][]) => {
          let x = X;
          items.forEach(([k, v, c], j) => {
            if (j) {
              text("·", x, at - 10, 10, bold, MUTED);
              x += 9;
            }
            text(k, x, at - 10, 10, regular, MUTED);
            x += regular.widthOfTextAtSize(k, 10) + 4;
            text(v, x, at - 10, 10, bold, c);
            x += bold.widthOfTextAtSize(safe(v), 10) + 7;
          });
          at -= 14;
        };
        meta([
          ["Issued", fmtDay(r.issued, today, true), INK],
          ["Required", r.required ? fmtDay(r.required, today, true) : "Not set", s === "overdue" ? TONE.overdue.dark : INK],
          ...(r.closed ? [["Closed", fmtDay(r.closed, today, true), INK] as [string, string, RGB]] : []),
          ["Days open", String(daysOpen(r, today)), INK],
        ]);
        if (extra.length) meta(extra.map(([k, v]) => [k, v, INK]));
        if (desc.length) {
          desc.forEach((line, k) => text(line, X, at - 14 - k * 14, 10.5, regular));
          at -= desc.length * 14 + 6;
        }
        at -= 4;
      } else {
        text(`${r.ref} continued`, X, at - 9, 10, bold, MUTED);
        at -= 18;
      }
      if (!parts.length) text("No updates yet", X, at - 10, 10.5, regular, MUTED);
      for (const p of these) {
        box(page, X, at, CWIDTH, p.h, 9, WHITE, LINE);
        const no = String(p.no);
        page.drawCircle({ x: X + 17, y: at - 16, size: 9, color: hex("#e7e7fb") });
        text(no, X + 17 - bold.widthOfTextAtSize(no, 9) / 2, at - 19.2, 9, bold, hex("#3a3db0"));
        text(p.head, X + NUM, at - 19, 9, bold, MUTED);
        let ly = at - 34;
        for (const line of p.text) {
          text(line, X + NUM, ly, 10.5, regular);
          ly -= 14;
        }
        if (p.pics.length) {
          p.pics.forEach((img, k) => {
            const cx = X + NUM + (k % perRow) * (TH_W + 6);
            const cy = ly + 9 - Math.floor(k / perRow) * (TH_H + 6) - TH_H;
            page.drawImage(img, { x: cx, y: cy, width: TH_W, height: TH_H });
          });
          ly -= Math.ceil(p.pics.length / perRow) * (TH_H + 6) + 2;
        }
        for (const line of p.names) {
          text(line, X + NUM, ly + 1, 9, regular, MUTED);
          ly -= 12;
        }
        at -= p.h + UGAP;
      }
      y -= h + GAP;
      rest = rest.slice(n);
      first = false;
      if (rest.length) newPage();
    } while (rest.length);
  });

  const pages = doc.getPages();
  pages.forEach((p, i) => {
    page = p;
    p.drawLine({ start: { x: M, y: 40 }, end: { x: W - M, y: 40 }, thickness: 0.75, color: LINE });
    text("Made with Konbase", M, 26, 8.5, regular, MUTED);
    right(`Page ${i + 1} of ${pages.length}`, W - M, 26, 8.5, regular, MUTED);
  });
  return doc.save();
}

export const reportFileName = (project: string, scope: ReportScope, today: string) =>
  `${project} - RFI report - ${{ all: "All", open: "Open", overdue: "Overdue" }[scope]} - ${fmtDay(today, today, true)}.pdf`.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-");

const clean = (t: string) => t.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").replace(/\s+/g, " ").trim().slice(0, 80) || "Untitled";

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

/**
 * Download one RFI, the same way as one mark: a ZIP with the RFI as a PDF (every detail, the full trail,
 * small pictures) and every attached file, named after its update, in a Files folder.
 *   {project} - {ref}.zip
 *     {ref} - RFI.pdf
 *     Files/Update 2 - Gully.jpg
 */
export async function buildRfiZip(input: Omit<ReportInput, "scope" | "depth" | "single" | "thumbs">): Promise<{ blob: Blob; fileName: string }> {
  const r = input.rfis[0];
  const one: ReportInput = { ...input, scope: "all", depth: "full", single: true };
  const thumbs = await loadThumbs(one, new Map());
  const pdf = await buildReport({ ...one, thumbs });

  const files = (input.data[r.id] ?? []).flatMap((u) => u.files.map((f) => ({ ...f, no: u.number })));
  const urls = files.length ? await signedUrls("files", files.map((f) => f.path)) : {};

  const chunks: Uint8Array[] = [];
  let failed: unknown = null;
  let finish: () => void = () => {};
  const done = new Promise<void>((res) => (finish = res));
  const zip = new Zip((err, chunk, final) => {
    if (err) failed = err;
    else chunks.push(chunk);
    if (final || err) finish();
  });
  const add = (path: string, data: Uint8Array) => {
    const entry = new ZipPassThrough(path);
    entry.mtime = new Date();
    zip.add(entry);
    entry.push(data, true);
  };
  add(`${clean(r.ref)} - RFI.pdf`, pdf);
  const used = new Set<string>();
  for (const f of files) {
    const dot = f.name.lastIndexOf(".");
    const base = clean(`Update ${f.no} - ${dot > 0 ? f.name.slice(0, dot) : f.name}`);
    const ext = dot > 0 ? f.name.slice(dot) : "";
    let name = `${base}${ext}`;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${base} (${n})${ext}`;
    used.add(name.toLowerCase());
    add(`Files/${name}`, await getBytes(urls[f.path]));
  }
  zip.end();
  await done;
  if (failed) throw failed;
  return { blob: new Blob(chunks as BlobPart[], { type: "application/zip" }), fileName: `${clean(`${input.project} - ${r.ref}`)}.zip` };
}

