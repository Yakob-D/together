import path from "node:path";
import fs from "node:fs";
import { Kysely, PostgresDialect, PGliteDialect, CompiledQuery, type Transaction } from "kysely";
import { dataDir, databaseUrl, onVercel } from "./config";

/**
 * One Postgres database, two ways to get it:
 * - DATABASE_URL set (Neon on Vercel, or any Postgres you run): a pg connection pool.
 * - Not set: PGlite, a real Postgres compiled to WebAssembly that keeps its files in
 *   DATA_DIR/pg. No setup at all for local use or a small single-process server.
 * Better Auth and the app share the same Kysely instance.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type DB = Kysely<any>;

const g = globalThis as unknown as { __togetherDb?: DB; __togetherDbKey?: string };

function dbKey(): string {
  return databaseUrl() ?? `pglite:${process.env.PGLITE_MEMORY === "1" ? "memory" : dataDir()}`;
}

/** The shared database handle (survives dev hot reloads). */
export function getDb(): DB {
  const key = dbKey();
  if (g.__togetherDb && g.__togetherDbKey === key) return g.__togetherDb;
  const db = databaseUrl() ? postgres(databaseUrl()!) : pglite();
  g.__togetherDb = db;
  g.__togetherDbKey = key;
  return db;
}

function postgres(url: string): DB {
  // Lazy-required so local runs never load pg, and PGlite never loads on Vercel.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const pg = require("pg") as typeof import("pg");
  // BIGINT (timestamps in ms) as numbers, not strings.
  pg.types.setTypeParser(20, (v) => Number(v));
  const pool = new pg.Pool({ connectionString: url, max: 10, min: 1, idleTimeoutMillis: 5000 });
  if (onVercel()) {
    // Lets Vercel close idle connections before an instance is suspended.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { attachDatabasePool } = require("@vercel/functions") as typeof import("@vercel/functions");
    attachDatabasePool(pool);
  }
  return new Kysely({ dialect: new PostgresDialect({ pool }) });
}

function pglite(): DB {
  if (onVercel()) {
    throw new Error(
      "No database configured. On Vercel, add a Postgres database (Storage > Neon) to this project so DATABASE_URL is set, then redeploy.",
    );
  }
  const memory = process.env.PGLITE_MEMORY === "1";
  const dir = path.join(dataDir(), "pg");
  if (!memory) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  return new Kysely({
    dialect: new PGliteDialect({
      pglite: async () => {
        const { PGlite } = await import("@electric-sql/pglite");
        return new PGlite(memory ? undefined : dir, { parsers: { 20: (v: string) => Number(v) } });
      },
    }),
  });
}

/** For tests: drop the cached handle so a fresh database is used next time. */
export async function closeDb(): Promise<void> {
  const db = g.__togetherDb;
  g.__togetherDb = undefined;
  g.__togetherDbKey = undefined;
  await db?.destroy();
}

type Runner = DB | Transaction<unknown>;

/** Turns `?` placeholders into Postgres `$1, $2, ...`. Our SQL never has a literal `?`. */
function numbered(text: string): string {
  let i = 0;
  return text.replace(/\?/g, () => `$${++i}`);
}

/** Small query helper with the same feel as before: all / get / run. */
export class Q {
  constructor(private runner: Runner) {}
  async all<T>(text: string, params: unknown[] = []): Promise<T[]> {
    const res = await this.runner.executeQuery<T>(CompiledQuery.raw(numbered(text), params));
    return res.rows;
  }
  async get<T>(text: string, params: unknown[] = []): Promise<T | undefined> {
    return (await this.all<T>(text, params))[0];
  }
  /** Returns the number of rows changed. */
  async run(text: string, params: unknown[] = []): Promise<number> {
    const res = await this.runner.executeQuery(CompiledQuery.raw(numbered(text), params));
    return Number(res.numAffectedRows ?? 0);
  }
}

export function q(): Q {
  return new Q(getDb());
}

/** Runs `fn` in one transaction: all of it happens, or none of it. */
export function tx<T>(fn: (t: Q) => Promise<T>): Promise<T> {
  return getDb()
    .transaction()
    .execute((trx) => fn(new Q(trx)));
}

/** Postgres "unique violation", e.g. a second waiting strip or a duplicate invite code. */
export function isUniqueViolation(e: unknown): boolean {
  return (e as { code?: string })?.code === "23505" || /duplicate key|unique constraint/i.test(String((e as Error)?.message ?? e));
}

/** App tables. The auth tables ("user", session, account, ...) are made by Better Auth first. */
export async function migrateApp(): Promise<void> {
  const statements = `
    CREATE TABLE IF NOT EXISTS pairs (
      id TEXT PRIMARY KEY,
      created_by TEXT NOT NULL REFERENCES "user"(id),
      invite_code TEXT UNIQUE,
      invite_expires_at BIGINT,
      created_at BIGINT NOT NULL,
      joined_at BIGINT
    );
    CREATE TABLE IF NOT EXISTS pair_members (
      user_id TEXT PRIMARY KEY REFERENCES "user"(id),
      pair_id TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
      joined_at BIGINT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS pair_members_pair ON pair_members(pair_id);

    CREATE TABLE IF NOT EXISTS strips (
      id TEXT PRIMARY KEY,
      pair_id TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
      started_by TEXT NOT NULL REFERENCES "user"(id),
      created_at BIGINT NOT NULL,
      completed_at BIGINT,
      poses INTEGER NOT NULL DEFAULT 4 CHECK (poses BETWEEN 2 AND 6),
      note TEXT NOT NULL DEFAULT '',
      note_updated_at BIGINT,
      note_updated_by TEXT REFERENCES "user"(id)
    );
    CREATE INDEX IF NOT EXISTS strips_pair ON strips(pair_id, created_at);
    -- At most one waiting (incomplete) strip per pair.
    CREATE UNIQUE INDEX IF NOT EXISTS strips_one_open ON strips(pair_id) WHERE completed_at IS NULL;

    CREATE TABLE IF NOT EXISTS photos (
      id TEXT PRIMARY KEY,
      strip_id TEXT NOT NULL REFERENCES strips(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES "user"(id),
      pose INTEGER NOT NULL CHECK (pose BETWEEN 0 AND 5),
      storage_key TEXT NOT NULL UNIQUE,
      bytes INTEGER NOT NULL,
      created_at BIGINT NOT NULL,
      UNIQUE (strip_id, user_id, pose)
    );

    -- Files whose DB rows are gone but which still have to be removed from storage.
    CREATE TABLE IF NOT EXISTS orphan_files (
      storage_key TEXT PRIMARY KEY,
      created_at BIGINT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_rate_limits (
      key TEXT PRIMARY KEY,
      count INTEGER NOT NULL,
      reset_at BIGINT NOT NULL
    );
  `
    .split(";")
    .map((s) => s.replace(/--.*$/gm, "").trim())
    .filter(Boolean);
  // Several cold starts can race to create tables; a lock keeps them in line.
  await tx(async (t) => {
    await t.run("SELECT pg_advisory_xact_lock(7340211)");
    for (const s of statements) await t.run(s);
  });
}
