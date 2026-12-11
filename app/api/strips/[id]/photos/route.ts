import { route, json } from "@/lib/http";
import { requireUserFromHeaders } from "@/lib/session";
import { addPartnerPhotos, getStrip } from "@/lib/strips";
import { readPoses } from "@/lib/uploads";
import { rateLimit } from "@/lib/rate-limit";

type Ctx = { params: Promise<{ id: string }> };

/** Person B adds as many poses as A took; this completes the strip. */
export const POST = route<Ctx>(async (req, { params }) => {
  const user = await requireUserFromHeaders(req.headers);
  const { id } = await params;
  await getStrip(user.id, id); // 404 before reading the body if it's not theirs
  await rateLimit(`upload:${user.id}`, 30, 60 * 60 * 1000);
  const images = await readPoses(req);
  return json(await addPartnerPhotos(user.id, id, images), 201);
});
