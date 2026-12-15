"use client";

/**
 * Photo prep on the device: shrink to about 2000px on the long edge, read the EXIF date,
 * and stamp the bottom with project and address, date and time, location and reference.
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

/** A dark strip along the bottom: project and address, date and time, location, the photo's note, reference, with the Konbase logo bottom right. */
function drawStamp(ctx: CanvasRenderingContext2D, w: number, h: number, stamp: PhotoStamp, at: Date) {
  const size = Math.max(14, Math.round(Math.min(w, h) * 0.032));
  const pad = Math.round(size * 0.75);
  const gap = Math.round(size * 0.35);
  const font = '"Helvetica Neue", Helvetica, Arial, sans-serif';
  const when = `${at.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}, ${at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
  const rows = [
    { text: stamp.site ?? "", weight: 700 },
    { text: when, weight: 500 },
    { text: stamp.location, weight: 500 },
    { text: stamp.note?.trim() ? `Note: ${stamp.note.trim()}` : "", weight: 600 },
    { text: stamp.reference, weight: 800 },
  ].filter((r) => r.text);
  const band = rows.length * size + (rows.length - 1) * gap + pad * 2;

  ctx.fillStyle = "rgba(20, 20, 18, 0.62)";
  ctx.fillRect(0, h - band, w, band);
  ctx.fillStyle = "#FFFFFF";
  ctx.textBaseline = "top";
  // Konbase logo and name, bottom right, on the same line as the reference (the last row).
  const lastTop = h - band + pad + (rows.length - 1) * (size + gap);
  const tile = Math.round(size * 1.2);
  ctx.font = `800 ${Math.round(size * 0.9)}px ${font}`;
  const nameW = ctx.measureText("Konbase").width;
  const brandW = tile + Math.round(size * 0.4) + nameW;
  const bx = w - pad - brandW;
  drawLogo(ctx, bx, lastTop + size / 2 - tile / 2, tile);
  ctx.fillStyle = "#FFFFFF";
  ctx.textBaseline = "middle";
  ctx.fillText("Konbase", bx + tile + Math.round(size * 0.4), lastTop + size / 2);
  ctx.textBaseline = "top";

  // Only the reference row shares its line with the logo, so only it stops short.
  const full = w - pad * 2;
  const beside = full - brandW - pad;
  rows.forEach((r, i) => {
    const top = h - band + pad + i * (size + gap);
    const max = i === rows.length - 1 ? beside : full;
    ctx.font = `${r.weight} ${size}px ${font}`;
    // Shorten with an ellipsis if it does not fit.
    let line = r.text;
    if (ctx.measureText(line).width > max) {
      while (line.length > 1 && ctx.measureText(`${line}…`).width > max) line = line.slice(0, -1);
      line = `${line.trimEnd()}…`;
    }
    ctx.fillText(line, pad, top);
  });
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
