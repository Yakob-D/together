import { tx } from "./db";
import { AppError } from "./errors";

/**
 * Fixed-window limiter stored in the database, so limits hold across restarts
 * and across serverless instances. Throws 429 once `max` hits happen inside `windowMs`.
 */
export async function rateLimit(key: string, max: number, windowMs: number, now = Date.now()): Promise<void> {
  // One atomic upsert: start a new window if the old one ran out, else count up.
  const hit = await tx((t) =>
    t.get<{ count: number; reset_at: number }>(
      `INSERT INTO app_rate_limits (key, count, reset_at) VALUES (?, 1, ?)
       ON CONFLICT (key) DO UPDATE SET
         count = CASE WHEN app_rate_limits.reset_at <= ? THEN 1 ELSE app_rate_limits.count + 1 END,
         reset_at = CASE WHEN app_rate_limits.reset_at <= ? THEN EXCLUDED.reset_at ELSE app_rate_limits.reset_at END
       RETURNING count, reset_at`,
      [key, now + windowMs, now, now],
    ),
  );
  if (hit!.count > max) {
    const mins = Math.max(1, Math.ceil((hit!.reset_at - now) / 60000));
    throw new AppError(429, "rate_limited", `Too many tries. Please wait ${mins} minute${mins === 1 ? "" : "s"} and try again.`);
  }
}

export function clientIp(headers: Headers): string {
  const fwd = headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return headers.get("x-real-ip") || "local";
}
