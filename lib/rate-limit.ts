import { getDb } from "./db";
import { AppError } from "./errors";

/**
 * Fixed-window limiter stored in SQLite, so limits survive restarts.
 * Throws 429 once `max` hits happen inside `windowMs`.
 */
export function rateLimit(key: string, max: number, windowMs: number, now = Date.now()): void {
  const db = getDb();
  const hit = db.transaction(() => {
    const row = db.prepare("SELECT count, reset_at FROM app_rate_limits WHERE key = ?").get(key) as
      | { count: number; reset_at: number }
      | undefined;
    if (!row || row.reset_at <= now) {
      db.prepare("INSERT OR REPLACE INTO app_rate_limits (key, count, reset_at) VALUES (?, 1, ?)").run(key, now + windowMs);
      return { count: 1, resetAt: now + windowMs };
    }
    db.prepare("UPDATE app_rate_limits SET count = count + 1 WHERE key = ?").run(key);
    return { count: row.count + 1, resetAt: row.reset_at };
  })();
  if (hit.count > max) {
    const mins = Math.max(1, Math.ceil((hit.resetAt - now) / 60000));
    throw new AppError(429, "rate_limited", `Too many tries. Please wait ${mins} minute${mins === 1 ? "" : "s"} and try again.`);
  }
}

export function clientIp(headers: Headers): string {
  const fwd = headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return headers.get("x-real-ip") || "local";
}
