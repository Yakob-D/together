import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getUserFromHeaders, type CurrentUser } from "./session";

export async function currentUser(): Promise<CurrentUser | null> {
  return getUserFromHeaders(await headers());
}

/** For pages: signed-out visitors go to the login screen. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await currentUser();
  if (!user) redirect("/login");
  return user;
}
