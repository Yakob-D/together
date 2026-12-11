import { MAX_PHOTO_BYTES } from "./config";
import { AppError } from "./errors";

/**
 * Checks that an upload really is a JPEG: declared type, size, and the file's
 * own bytes (SOI marker at the start, EOI marker at the end, a frame header
 * with sane dimensions). The browser always sends canvas-made JPEGs.
 */
export async function validateJpeg(file: unknown): Promise<Buffer> {
  if (!(file instanceof Blob)) throw new AppError(400, "bad_upload", "A photo is missing. Please retake it.");
  if (file.size === 0) throw new AppError(400, "bad_upload", "A photo came through empty. Please retake it.");
  if (file.size > MAX_PHOTO_BYTES) throw new AppError(413, "too_large", "A photo is too large. Please retake it.");
  if (file.type && file.type !== "image/jpeg") throw new AppError(415, "bad_type", "Photos must be JPEG images.");
  const buf = Buffer.from(await file.arrayBuffer());
  if (!isJpeg(buf)) throw new AppError(415, "bad_type", "That file isn't a valid photo.");
  return buf;
}

export function isJpeg(buf: Buffer): boolean {
  if (buf.length < 128) return false;
  if (buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return false;
  // Allow trailing padding after EOI, but EOI must be near the end.
  const tail = buf.subarray(Math.max(0, buf.length - 32));
  if (tail.indexOf(Buffer.from([0xff, 0xd9])) === -1) return false;
  const dims = jpegSize(buf);
  return !!dims && dims.width > 0 && dims.height > 0 && dims.width <= 4096 && dims.height <= 4096;
}

/** Walks JPEG segments to find the SOF frame header. */
export function jpegSize(buf: Buffer): { width: number; height: number } | null {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1];
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      i += 2;
      continue;
    }
    const len = buf.readUInt16BE(i + 2);
    if (len < 2) return null;
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  return null;
}
