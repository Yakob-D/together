import { route, json } from "@/lib/http";
import { requireUserFromHeaders } from "@/lib/session";
import { cancelInvite, createInvite, getPairState } from "@/lib/pairs";

export const GET = route(async (req) => {
  const user = await requireUserFromHeaders(req.headers);
  return json(getPairState(user.id));
});

/** Make (or fetch) my invite code. */
export const POST = route(async (req) => {
  const user = await requireUserFromHeaders(req.headers);
  return json(createInvite(user.id), 201);
});

/** Cancel my unused invite. */
export const DELETE = route(async (req) => {
  const user = await requireUserFromHeaders(req.headers);
  cancelInvite(user.id);
  return json({ status: "none" });
});
