import { betterAuth, type BetterAuthOptions } from "better-auth";
import { APIError } from "better-auth/api";
import { getMigrations } from "better-auth/db/migration";
import { appUrl, authSecret, extraOrigins } from "./config";
import { getDb, migrateApp } from "./db";

/** Display names: trimmed, single-line, 1 to 40 characters. */
export function cleanName(name: unknown): string {
  const clean = String(name ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
  if (!clean) throw new APIError("BAD_REQUEST", { message: "Please enter your name." });
  return clean;
}

function buildOptions(): BetterAuthOptions {
  return {
    appName: "Together",
    baseURL: appUrl(),
    secret: authSecret(),
    database: { db: getDb(), type: "postgres", transaction: true },
    trustedOrigins: [
      appUrl(),
      ...extraOrigins(),
      // In development, any local port works (e.g. `next dev -p 3001`).
      ...(process.env.NODE_ENV === "production" ? [] : ["http://localhost:*", "http://127.0.0.1:*", "https://localhost:*"]),
    ],
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      minPasswordLength: 8,
      maxPasswordLength: 128,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 30, // 30 days
      updateAge: 60 * 60 * 24, // refresh daily
    },
    rateLimit: {
      enabled: process.env.DISABLE_RATE_LIMIT !== "1",
      storage: "database",
      window: 60,
      max: 100,
      customRules: {
        "/sign-in/email": { window: 60, max: 5 },
        "/sign-up/email": { window: 60 * 10, max: 5 },
      },
    },
    advanced: {
      // HttpOnly + SameSite=Lax are Better Auth defaults; Secure is on whenever APP_URL is https.
      useSecureCookies: appUrl().startsWith("https://"),
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax" },
      // Always enforce origin/CSRF checks (Better Auth skips them under NODE_ENV=test otherwise).
      disableOriginCheck: false,
      disableCSRFCheck: false,
      ipAddress: {
        ipAddressHeaders: (process.env.IP_HEADERS || "x-forwarded-for")
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      },
    },
    databaseHooks: {
      user: {
        create: { before: async (user) => ({ data: { ...user, name: cleanName(user.name) } }) },
        update: { before: async (user) => (user.name === undefined ? undefined : { data: { ...user, name: cleanName(user.name) } }) },
      },
    },
    telemetry: { enabled: false },
  } satisfies BetterAuthOptions;
}

function createAuth() {
  return betterAuth(buildOptions());
}

type Auth = ReturnType<typeof createAuth>;

const g = globalThis as unknown as { __togetherAuth?: Auth; __togetherReady?: Promise<void>; __togetherAuthDb?: unknown };

export function getAuth(): Auth {
  const db = getDb();
  if (!g.__togetherAuth || g.__togetherAuthDb !== db) {
    g.__togetherAuth = createAuth();
    g.__togetherAuthDb = db;
    g.__togetherReady = undefined;
  }
  return g.__togetherAuth;
}

/** Creates all tables on first use. Safe to call on every request. */
export function ready(): Promise<void> {
  getAuth();
  if (!g.__togetherReady) {
    g.__togetherReady = (async () => {
      const { runMigrations } = await getMigrations(buildOptions());
      await runMigrations();
      await migrateApp();
      const { sweepOrphanFiles } = await import("./strips");
      await sweepOrphanFiles();
    })().catch((err) => {
      g.__togetherReady = undefined;
      throw err;
    });
  }
  return g.__togetherReady;
}

/** For tests. */
export function resetAuth(): void {
  g.__togetherAuth = undefined;
  g.__togetherReady = undefined;
  g.__togetherAuthDb = undefined;
}
