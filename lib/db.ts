import Database from "better-sqlite3";
import path from "node:path";
import { dataDir, ensureDirs } from "./config";

type DB = Database.Database;

const globalForDb = globalThis as unknown as { __halfwayDb?: DB; __halfwayDbPath?: string };

/** One shared SQLite connection per process (survives dev hot reloads). */
export function getDb(): DB {
  const file = path.join(dataDir(), "halfway.db");
  if (globalForDb.__halfwayDb && globalForDb.__halfwayDbPath === file) return globalForDb.__halfwayDb;
  ensureDirs();
  const db = new Database(file);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  globalForDb.__halfwayDb = db;
  globalForDb.__halfwayDbPath = file;
  return db;
}

/** For tests: drop the cached connection so a new DATA_DIR is picked up. */
export function closeDb(): void {
  globalForDb.__halfwayDb?.close();
  globalForDb.__halfwayDb = undefined;
  globalForDb.__halfwayDbPath = undefined;
}

/** App tables. The auth tables (user, session, account, ...) are created by Better Auth. */
export function migrateApp(db: DB): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS pairs (
      id TEXT PRIMARY KEY,
      created_by TEXT NOT NULL REFERENCES user(id),
      invite_code TEXT UNIQUE,
      invite_expires_at INTEGER,
      created_at INTEGER NOT NULL,
      joined_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS pair_members (
      user_id TEXT PRIMARY KEY REFERENCES user(id),
      pair_id TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
      joined_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS pair_members_pair ON pair_members(pair_id);

    CREATE TABLE IF NOT EXISTS strips (
      id TEXT PRIMARY KEY,
      pair_id TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
      started_by TEXT NOT NULL REFERENCES user(id),
      created_at INTEGER NOT NULL,
      completed_at INTEGER,
      poses INTEGER NOT NULL DEFAULT 4 CHECK (poses BETWEEN 2 AND 6),
      note TEXT NOT NULL DEFAULT '',
      note_updated_at INTEGER,
      note_updated_by TEXT REFERENCES user(id)
    );
    CREATE INDEX IF NOT EXISTS strips_pair ON strips(pair_id, created_at);
    -- At most one waiting (incomplete) strip per pair.
    CREATE UNIQUE INDEX IF NOT EXISTS strips_one_open ON strips(pair_id) WHERE completed_at IS NULL;

    CREATE TABLE IF NOT EXISTS photos (
      id TEXT PRIMARY KEY,
      strip_id TEXT NOT NULL REFERENCES strips(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES user(id),
      pose INTEGER NOT NULL CHECK (pose BETWEEN 0 AND 5),
      storage_key TEXT NOT NULL UNIQUE,
      bytes INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE (strip_id, user_id, pose)
    );

    -- Files whose DB rows are gone but which still have to be removed from disk.
    CREATE TABLE IF NOT EXISTS orphan_files (
      storage_key TEXT PRIMARY KEY,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_rate_limits (
      key TEXT PRIMARY KEY,
      count INTEGER NOT NULL,
      reset_at INTEGER NOT NULL
    );
  `);
  upgradeForPoseCount(db);
}

/**
 * Databases made before the pose count was selectable have no strips.poses
 * column and only allow poses 0-3. Add the column (old strips keep 4) and
 * rebuild the photos table with the wider check. Safe to run on every start.
 */
function upgradeForPoseCount(db: DB): void {
  const cols = db.prepare("PRAGMA table_info(strips)").all() as { name: string }[];
  const photosSql = (db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'photos'").get() as { sql: string }).sql;
  const needsColumn = !cols.some((c) => c.name === "poses");
  const needsPhotos = photosSql.includes("BETWEEN 0 AND 3");
  if (!needsColumn && !needsPhotos) return;
  db.transaction(() => {
    if (needsColumn) db.exec("ALTER TABLE strips ADD COLUMN poses INTEGER NOT NULL DEFAULT 4 CHECK (poses BETWEEN 2 AND 6)");
    if (needsPhotos) {
      db.exec(`
        CREATE TABLE photos_new (
          id TEXT PRIMARY KEY,
          strip_id TEXT NOT NULL REFERENCES strips(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES user(id),
          pose INTEGER NOT NULL CHECK (pose BETWEEN 0 AND 5),
          storage_key TEXT NOT NULL UNIQUE,
          bytes INTEGER NOT NULL,
          created_at INTEGER NOT NULL,
          UNIQUE (strip_id, user_id, pose)
        );
        INSERT INTO photos_new SELECT id, strip_id, user_id, pose, storage_key, bytes, created_at FROM photos;
        DROP TABLE photos;
        ALTER TABLE photos_new RENAME TO photos;
      `);
    }
  })();
}
