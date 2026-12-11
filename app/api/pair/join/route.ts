import { route, json } from "@/lib/http";
import { requireUserFromHeaders } from "@/lib/session";
import { joinWithCode } from "@/lib/pairs";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { AppError } from "@/lib/errors";

export const POST = route(async (req) => {
  const user = await requireUserFromHeaders(req.headers);
  // Codes are guessable only by brute force, so cap attempts per account and per IP.
  await rateLimit(`join:user:${user.id}`, 10, 15 * 60 * 1000);
  await rateLimit(`join:ip:${clientIp(req.headers)}`, 30, 15 * 60 * 1000);
  const body = (await req.json().catch(() => null)) as { code?: unknown } | null;
  if (!body || typeof body.code !== "string") throw new AppError(400, "bad_code", "Please enter the invite code.");
  return json(await joinWithCode(user.id, body.code));
});
