import { describe, expect, it } from "vitest";
import Database from "better-sqlite3";
import { migrateApp } from "@/lib/db";

/** The schema as it was before the pose count could be chosen. */
const OLD_SCHEMA = `
  CREATE TABLE user (id TEXT PRIMARY KEY);
  CREATE TABLE pairs (id TEXT PRIMARY KEY, created_by TEXT NOT NULL, invite_code TEXT UNIQUE, invite_expires_at INTEGER, created_at INTEGER NOT NULL, joined_at INTEGER);
  CREATE TABLE strips (
    id TEXT PRIMARY KEY,
    pair_id TEXT NOT NULL REFERENCES pairs(id) ON DELETE CASCADE,
    started_by TEXT NOT NULL REFERENCES user(id),
    created_at INTEGER NOT NULL,
    completed_at INTEGER,
    note TEXT NOT NULL DEFAULT '',
    note_updated_at INTEGER,
    note_updated_by TEXT REFERENCES user(id)
  );
  CREATE TABLE photos (
    id TEXT PRIMARY KEY,
    strip_id TEXT NOT NULL REFERENCES strips(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES user(id),
    pose INTEGER NOT NULL CHECK (pose BETWEEN 0 AND 3),
    storage_key TEXT NOT NULL UNIQUE,
    bytes INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE (strip_id, user_id, pose)
  );
`;

describe("upgrading an older database", () => {
  it("keeps old strips at four poses and allows up to six on new ones", () => {
    const db = new Database(":memory:");
    db.pragma("foreign_keys = ON");
    db.exec(OLD_SCHEMA);
    db.exec(`
      INSERT INTO user VALUES ('a'), ('b');
      INSERT INTO pairs (id, created_by, created_at) VALUES ('p', 'a', 0);
      INSERT INTO strips (id, pair_id, started_by, created_at) VALUES ('s', 'p', 'a', 0);
      INSERT INTO photos VALUES ('ph0', 's', 'a', 0, 'k0', 1, 0), ('ph3', 's', 'a', 3, 'k3', 1, 0);
    `);
    expect(() => db.prepare("INSERT INTO photos VALUES ('x', 's', 'b', 5, 'kx', 1, 0)").run()).toThrow(/CHECK/);

    migrateApp(db);
    migrateApp(db); // running it again is harmless

    expect(db.prepare("SELECT poses FROM strips WHERE id = 's'").get()).toEqual({ poses: 4 });
    expect(db.prepare("SELECT id FROM photos ORDER BY pose").all()).toEqual([{ id: "ph0" }, { id: "ph3" }]);
    db.prepare("INSERT INTO photos VALUES ('x', 's', 'b', 5, 'kx', 1, 0)").run();
    expect(() => db.prepare("INSERT INTO photos VALUES ('y', 's', 'b', 6, 'ky', 1, 0)").run()).toThrow(/CHECK/);
    expect(() => db.prepare("INSERT INTO strips (id, pair_id, started_by, created_at, poses) VALUES ('t', 'p', 'a', 0, 7)").run()).toThrow(/CHECK/);
    // Deleting a strip still cascades to its photos after the rebuild.
    db.prepare("DELETE FROM strips WHERE id = 's'").run();
    expect(db.prepare("SELECT COUNT(*) AS n FROM photos").get()).toEqual({ n: 0 });
    expect(db.pragma("foreign_key_check")).toEqual([]);
  });
});
