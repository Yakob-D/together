"use client";

import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient();

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

/** fetch wrapper for our API: adds the CSRF header and turns errors into friendly messages. */
export async function api<T = unknown>(path: string, init: { method?: string; json?: unknown; form?: FormData } = {}): Promise<T> {
  const headers: Record<string, string> = { "x-halfway-csrf": "1" };
  let body: BodyInit | undefined;
  if (init.json !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(init.json);
  } else if (init.form) {
    body = init.form;
  }
  let res: Response;
  try {
    res = await fetch(path, { method: init.method ?? "GET", headers, body, credentials: "same-origin" });
  } catch {
    throw new ApiError(0, "offline", "Couldn't reach Together. Check your connection and try again.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(res.status, data?.error ?? "error", data?.message ?? "Something went wrong. Please try again.");
  }
  return data as T;
}
