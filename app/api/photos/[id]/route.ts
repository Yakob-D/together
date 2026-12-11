import { route } from "@/lib/http";
import { requireUserFromHeaders } from "@/lib/session";
import { getPhotoKeyForUser } from "@/lib/strips";
import { storage } from "@/lib/storage";
import { notFound } from "@/lib/errors";

type Ctx = { params: Promise<{ id: string }> };

/** Photos are only ever served through here, after checking pair membership. */
export const GET = route<Ctx>(async (req, { params }) => {
  const user = await requireUserFromHeaders(req.headers);
  const key = await getPhotoKeyForUser(user.id, (await params).id);
  const body = await storage()
    .get(key)
    .catch(() => null);
  if (!body) throw notFound();
  return new Response(body, {
    headers: {
      "Content-Type": "image/jpeg",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'",
    },
  });
});
