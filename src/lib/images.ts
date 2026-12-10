"use client";

/** Photo prep on the device: shrink to about 2000px on the long edge and read the EXIF date. */

export type PreparedImage = { blob: Blob; type: string; width: number | null; height: number | null; takenAt: string | null };

export async function prepareImage(file: File, longEdge = 2000): Promise<PreparedImage> {
  const takenAt = await readExifDate(file).catch(() => null);
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, longEdge / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.82));
    if (!blob) throw new Error("encode failed");
    return { blob, type: "image/jpeg", width: w, height: h, takenAt };
  } catch {
    // The browser cannot read this image (for example HEIC on some desktops): send it as it is.
    return { blob: file, type: file.type || "image/jpeg", width: null, height: null, takenAt };
  }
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
