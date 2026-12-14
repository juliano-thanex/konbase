"use client";

/**
 * Photo prep on the device: shrink to about 2000px on the long edge, read the EXIF date,
 * and stamp the bottom with where and when (location · layer · reference, date and time).
 */

export type PreparedImage = { blob: Blob; type: string; width: number | null; height: number | null; takenAt: string | null };

export async function prepareImage(file: File, longEdge = 2000, stamp?: string): Promise<PreparedImage> {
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

/** A dark strip along the bottom: the place on the first line, date and time on the second. */
function drawStamp(ctx: CanvasRenderingContext2D, w: number, h: number, title: string, at: Date) {
  const size = Math.max(14, Math.round(Math.min(w, h) * 0.034));
  const pad = Math.round(size * 0.75);
  const gap = Math.round(size * 0.35);
  const band = size * 2 + gap + pad * 2;
  const font = '"Helvetica Neue", Helvetica, Arial, sans-serif';
  const when = `${at.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}, ${at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;

  ctx.fillStyle = "rgba(20, 20, 18, 0.62)";
  ctx.fillRect(0, h - band, w, band);
  ctx.fillStyle = "#FFFFFF";
  ctx.textBaseline = "top";

  // Shorten the first line with an ellipsis if it does not fit.
  ctx.font = `700 ${size}px ${font}`;
  const max = w - pad * 2;
  let line = title;
  if (ctx.measureText(line).width > max) {
    while (line.length > 1 && ctx.measureText(`${line}…`).width > max) line = line.slice(0, -1);
    line = `${line.trimEnd()}…`;
  }
  ctx.fillText(line, pad, h - band + pad);
  ctx.font = `500 ${size}px ${font}`;
  ctx.fillText(when, pad, h - band + pad + size + gap);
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
