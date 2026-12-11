import { POSES } from "./config";
import { AppError } from "./errors";
import { validateJpeg } from "./images";

/** Reads pose0..pose3 from a multipart form and validates each one. */
export async function readPoses(req: Request): Promise<Buffer[]> {
  const len = Number(req.headers.get("content-length") || 0);
  if (len > 20 * 1024 * 1024) throw new AppError(413, "too_large", "Those photos are too large to upload.");
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new AppError(400, "bad_upload", "The upload didn't come through. Please try again.");
  }
  const out: Buffer[] = [];
  for (let i = 0; i < POSES; i++) out.push(await validateJpeg(form.get(`pose${i}`)));
  return out;
}
