import { route, json } from "@/lib/http";
import { requireUserFromHeaders } from "@/lib/session";
import { createStrip, getOpenStrip, listMemories } from "@/lib/strips";
import { readPoses } from "@/lib/uploads";
import { rateLimit } from "@/lib/rate-limit";

export const GET = route(async (req) => {
  const user = await requireUserFromHeaders(req.headers);
  return json({ open: getOpenStrip(user.id), memories: listMemories(user.id) });
});

/** Person A saves their poses (2 to 6, their choice) and starts a session. */
export const POST = route(async (req) => {
  const user = await requireUserFromHeaders(req.headers);
  rateLimit(`upload:${user.id}`, 30, 60 * 60 * 1000);
  const images = await readPoses(req);
  return json(createStrip(user.id, images), 201);
});
