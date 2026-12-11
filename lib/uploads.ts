import { POSES } from "./config";
import { AppError } from "./errors";
import { validateJpeg } from "./images";

/** Reads pose0..pose3 from a multipart form and validates each one. */
const MAX_BODY = 20 * 1024 * 1024;

/** Reads the body but stops at MAX_BODY, even when no Content-Length is sent. */
async function readCapped(req: Request): Promise<Uint8Array<ArrayBuffer>> {
  const len = Number(req.headers.get("content-length") || 0);
  if (len > MAX_BODY) throw new AppError(413, "too_large", "Those photos are too large to upload.");
  if (!req.body) return new Uint8Array(0);
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY) {
      await reader.cancel().catch(() => null);
      throw new AppError(413, "too_large", "Those photos are too large to upload.");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

export async function readPoses(req: Request): Promise<Buffer[]> {
  const body = await readCapped(req);
  let form: FormData;
  try {
    form = await new Response(body, { headers: { "content-type": req.headers.get("content-type") || "" } }).formData();
  } catch {
    throw new AppError(400, "bad_upload", "The upload didn't come through. Please try again.");
  }
  const out: Buffer[] = [];
  for (let i = 0; i < POSES; i++) out.push(await validateJpeg(form.get(`pose${i}`)));
  return out;
}
