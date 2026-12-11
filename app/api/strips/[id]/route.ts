import { route, json } from "@/lib/http";
import { requireUserFromHeaders } from "@/lib/session";
import { deleteStrip, getStrip, updateNote } from "@/lib/strips";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (req, { params }) => {
  const user = await requireUserFromHeaders(req.headers);
  return json(await getStrip(user.id, (await params).id));
});

/** Edit the memory note. Either person can. */
export const PATCH = route<Ctx>(async (req, { params }) => {
  const user = await requireUserFromHeaders(req.headers);
  const body = (await req.json().catch(() => null)) as { note?: unknown } | null;
  return json(await updateNote(user.id, (await params).id, body?.note));
});

/** Delete the whole strip for both people, permanently. */
export const DELETE = route<Ctx>(async (req, { params }) => {
  const user = await requireUserFromHeaders(req.headers);
  await deleteStrip(user.id, (await params).id);
  return json({ deleted: true });
});
