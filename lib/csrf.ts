import { appUrl, extraOrigins } from "./config";
import { AppError } from "./errors";

export const CSRF_HEADER = "x-halfway-csrf";

/**
 * CSRF defence for state-changing requests, in two layers:
 * 1. The request must come from our own origin (Sec-Fetch-Site / Origin check).
 * 2. It must carry a custom header, which browsers never let another site add
 *    to a cross-origin request without a CORS preflight that we never grant.
 * Session cookies are also SameSite=Lax.
 */
export function assertSameOrigin(req: Request): void {
  if (req.headers.get(CSRF_HEADER) !== "1") {
    throw new AppError(403, "csrf", "This request was blocked for your safety. Please reload the page.");
  }
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") {
    throw new AppError(403, "csrf", "This request was blocked for your safety. Please reload the page.");
  }
  const origin = req.headers.get("origin");
  if (!origin) {
    // Browsers always send Origin on POST/PATCH/DELETE fetches.
    throw new AppError(403, "csrf", "This request was blocked for your safety. Please reload the page.");
  }
  const allowed = new Set([appUrl(), ...extraOrigins()]);
  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  if (host) {
    const proto = req.headers.get("x-forwarded-proto") || new URL(req.url).protocol.replace(":", "");
    allowed.add(`${proto}://${host}`);
  }
  if (!allowed.has(origin)) {
    throw new AppError(403, "csrf", "This request was blocked for your safety. Please reload the page.");
  }
}
