"use client";

/**
 * Photo prep on the device: shrink to about 2000px on the long edge, read the EXIF date,
 * and stamp the bottom with project and address, date and time, location, reference and note.
 */

/** What goes on a photo stamp; the date and time are added from the photo. */
export type PhotoStamp = { site?: string; location: string; reference: string; note?: string | null };

export type PreparedImage = { blob: Blob; type: string; width: number | null; height: number | null; takenAt: string | null };

export async function prepareImage(file: File, longEdge = 2000, stamp?: PhotoStamp): Promise<PreparedImage> {
  const takenAt = await readExifDate(file).catch(() => null);
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, longEdge / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0, w, h);
    if (stamp) drawStamp(ctx, w, h, stamp, takenAt ? new Date(takenAt) : new Date());
    bitmap.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.82));
    if (!blob) throw new Error("encode failed");
    return { blob, type: "image/jpeg", width: w, height: h, takenAt };
  } catch {
    // The browser cannot read this image (for example HEIC on some desktops): send it as it is.
    return { blob: file, type: file.type || "image/jpeg", width: null, height: null, takenAt };
  }
}

/**
 * A dark strip along the bottom, one row each: project and address, date and time, location, layer and mark, then the note.
 * The Konbase logo sits bottom right. The note wraps within the left half so it never runs into the logo,
 * and any other line that shares height with the logo stops short of it.
 */
function drawStamp(ctx: CanvasRenderingContext2D, w: number, h: number, stamp: PhotoStamp, at: Date) {
  const size = Math.max(14, Math.round(Math.min(w, h) * 0.032));
  const pad = Math.round(size * 0.75);
  const gap = Math.round(size * 0.35);
  const font = '"Helvetica Neue", Helvetica, Arial, sans-serif';
  const when = `${at.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}, ${at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;

  // Logo: a tile two lines tall with the name beside it.
  const tile = Math.round(size * 2.2);
  const nameSize = Math.round(size * 1.45);
  ctx.font = `800 ${nameSize}px ${font}`;
  const nameGap = Math.round(size * 0.5);
  const brandW = tile + nameGap + ctx.measureText("Konbase").width;

  const lines: { text: string; weight: number }[] = [
    { text: stamp.site ?? "", weight: 700 },
    { text: when, weight: 500 },
    { text: stamp.location, weight: 500 },
    { text: stamp.reference, weight: 800 },
  ].filter((r) => r.text);
  const note = stamp.note?.trim().replace(/\s+/g, " ");
  if (note) {
    ctx.font = `600 ${size}px ${font}`;
    for (const text of wrap(ctx, `Note: ${note}`, w / 2 - pad, 5)) lines.push({ text, weight: 600 });
  }

  const textH = lines.length * size + Math.max(0, lines.length - 1) * gap;
  const band = Math.max(textH, tile) + pad * 2;
  ctx.fillStyle = "rgba(20, 20, 18, 0.62)";
  ctx.fillRect(0, h - band, w, band);

  const logoTop = h - pad - tile;
  const bx = w - pad - brandW;
  drawLogo(ctx, bx, logoTop, tile);
  ctx.fillStyle = "#FFFFFF";
  ctx.textBaseline = "middle";
  ctx.font = `800 ${nameSize}px ${font}`;
  ctx.fillText("Konbase", bx + tile + nameGap, logoTop + tile / 2);

  // Text sits at the bottom of the strip, lined up with the logo's bottom edge.
  ctx.textBaseline = "top";
  const full = w - pad * 2;
  const beside = bx - pad * 2;
  const first = h - pad - textH;
  lines.forEach((r, i) => {
    const top = first + i * (size + gap);
    const max = top + size > logoTop ? beside : full;
    ctx.font = `${r.weight} ${size}px ${font}`;
    ctx.fillText(fit(ctx, r.text, max), pad, top);
  });
}

/** Shorten with an ellipsis if it does not fit. */
function fit(ctx: CanvasRenderingContext2D, text: string, max: number) {
  if (ctx.measureText(text).width <= max) return text;
  let line = text;
  while (line.length > 1 && ctx.measureText(`${line}…`).width > max) line = line.slice(0, -1);
  return `${line.trimEnd()}…`;
}

/** Break text into lines no wider than max, at most `most` lines (the last one shortened if needed). */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, most: number) {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= max) { line = next; continue; }
    if (line) out.push(line);
    line = word;
    // A single word longer than the line: cut it.
    while (ctx.measureText(line).width > max && line.length > 1) {
      let cut = line.length - 1;
      while (cut > 1 && ctx.measureText(line.slice(0, cut)).width > max) cut--;
      out.push(line.slice(0, cut));
      line = line.slice(cut);
    }
  }
  if (line) out.push(line);
  if (out.length <= most) return out;
  const kept = out.slice(0, most);
  kept[most - 1] = fit(ctx, `${kept[most - 1]} ${out.slice(most).join(" ")}`, max);
  return kept;
}

/** The Konbase logo: indigo rounded tile, orange dot over two cream dots (public/logo.svg). */
function drawLogo(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  const k = size / 64;
  const r = 18 * k;
  ctx.fillStyle = "#4B4FD6";
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + size, y, x + size, y + size, r);
  ctx.arcTo(x + size, y + size, x, y + size, r);
  ctx.arcTo(x, y + size, x, y, r);
  ctx.arcTo(x, y, x + size, y, r);
  ctx.closePath();
  ctx.fill();
  const dot = (cx: number, cy: number, colour: string) => {
    ctx.fillStyle = colour;
    ctx.beginPath();
    ctx.arc(x + cx * k, y + cy * k, 8.5 * k, 0, Math.PI * 2);
    ctx.fill();
  };
  dot(32, 23, "#F08A3E");
  dot(22, 41, "#FFFDF8");
  dot(42, 41, "#FFFDF8");
}

/** DateTimeOriginal from a JPEG's EXIF block, as an ISO string (device local time). */
async function readExifDate(file: File): Promise<string | null> {
  if (!/jpe?g$/i.test(file.type) && !/\.jpe?g$/i.test(file.name)) return null;
  const view = new DataView(await file.slice(0, 128 * 1024).arrayBuffer());
  if (view.getUint16(0) !== 0xffd8) return null;
  let off = 2;
  while (off + 4 < view.byteLength) {
    const marker = view.getUint16(off);
    const size = view.getUint16(off + 2);
    if (marker === 0xffe1 && view.getUint32(off + 4) === 0x45786966) return readTiffDate(view, off + 10);
    if ((marker & 0xff00) !== 0xff00) return null;
    off += 2 + size;
  }
  return null;
}

function readTiffDate(view: DataView, tiff: number): string | null {
  const little = view.getUint16(tiff) === 0x4949;
  const u16 = (o: number) => view.getUint16(o, little);
  const u32 = (o: number) => view.getUint32(o, little);
  const findTag = (ifd: number, tag: number) => {
    const n = u16(ifd);
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      if (u16(e) === tag) return e;
    }
    return -1;
  };
  const ifd0 = tiff + u32(tiff + 4);
  const exifPtr = findTag(ifd0, 0x8769);
  let entry = -1;
  if (exifPtr >= 0) entry = findTag(tiff + u32(exifPtr + 8), 0x9003);
  if (entry < 0) entry = findTag(ifd0, 0x0132);
  if (entry < 0) return null;
  const at = tiff + u32(entry + 8);
  let s = "";
  for (let i = 0; i < 19; i++) s += String.fromCharCode(view.getUint8(at + i));
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(s);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  return isNaN(d.getTime()) ? null : d.toISOString();
}
