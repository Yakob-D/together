import { route } from "@/lib/http";
import { requireUserFromHeaders } from "@/lib/session";
import { getPhotoKeyForUser } from "@/lib/strips";
import { readFile } from "@/lib/storage";
import { notFound } from "@/lib/errors";

type Ctx = { params: Promise<{ id: string }> };

/** Photos are only ever served through here, after checking pair membership. */
export const GET = route<Ctx>(async (req, { params }) => {
  const user = await requireUserFromHeaders(req.headers);
  const key = getPhotoKeyForUser(user.id, (await params).id);
  let data: Buffer;
  try {
    data = readFile(key);
  } catch {
    throw notFound();
  }
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "image/jpeg",
      "Content-Length": String(data.length),
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
});
