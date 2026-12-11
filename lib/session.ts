import { getAuth, ready } from "./auth";
import { AppError } from "./errors";

export type CurrentUser = { id: string; name: string; email: string };

/** Reads the session from request headers. Returns null when signed out. */
export async function getUserFromHeaders(headers: Headers): Promise<CurrentUser | null> {
  await ready();
  const session = await getAuth().api.getSession({ headers });
  if (!session?.user) return null;
  return { id: session.user.id, name: session.user.name, email: session.user.email };
}

export async function requireUserFromHeaders(headers: Headers): Promise<CurrentUser> {
  const user = await getUserFromHeaders(headers);
  if (!user) throw new AppError(401, "unauthorized", "Please log in first.");
  return user;
}
