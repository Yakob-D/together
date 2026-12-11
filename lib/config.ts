import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

/** Where the SQLite database and photo files live. */
export function dataDir(): string {
  return path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR || path.join(/*turbopackIgnore: true*/ process.cwd(), "data"));
}

export function photosDir(): string {
  return path.join(dataDir(), "photos");
}

export function ensureDirs(): void {
  fs.mkdirSync(photosDir(), { recursive: true, mode: 0o700 });
}

/** Public URL of the app, used by the auth library for origin checks. */
export function appUrl(): string {
  return (process.env.APP_URL || process.env.BETTER_AUTH_URL || "http://localhost:3000").replace(/\/$/, "");
}

/** Extra origins allowed to talk to the app (comma separated), e.g. a LAN address. */
export function extraOrigins(): string[] {
  return (process.env.TRUSTED_ORIGINS || "")
    .split(",")
    .map((s) => s.trim().replace(/\/$/, ""))
    .filter(Boolean);
}

/**
 * Secret for signing session cookies. Taken from the environment, or generated
 * once and stored in the data folder so `npm run dev` needs no setup.
 */
export function authSecret(): string {
  const fromEnv = process.env.BETTER_AUTH_SECRET;
  if (fromEnv && fromEnv.length >= 32) return fromEnv;
  ensureDirs();
  const file = path.join(dataDir(), ".auth-secret");
  try {
    const existing = fs.readFileSync(file, "utf8").trim();
    if (existing.length >= 32) return existing;
  } catch {
    // not created yet
  }
  const secret = crypto.randomBytes(32).toString("base64url");
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

export const MAX_PHOTO_BYTES = 4 * 1024 * 1024; // 4 MB per pose
export const POSES = 4;
export const INVITE_TTL_MS = 48 * 60 * 60 * 1000; // 48 hours
export const NOTE_MAX = 280;
