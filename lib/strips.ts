import crypto from "node:crypto";
import { getDb } from "./db";
import { AppError, notFound } from "./errors";
import { NOTE_MAX } from "./config";
import { DEFAULT_POSES, MAX_POSES, MIN_POSES, isValidPoseCount } from "./poses";
import { requirePair, getMembers, getPairIdForUser, type Member } from "./pairs";
import { newStorageKey, removeFile, writeFile } from "./storage";

type StripRow = {
  id: string;
  pair_id: string;
  started_by: string;
  created_at: number;
  completed_at: number | null;
  poses: number;
  note: string;
  note_updated_at: number | null;
  note_updated_by: string | null;
};
type PhotoRow = { id: string; user_id: string; pose: number; storage_key: string };

export type StripView = {
  id: string;
  createdAt: number;
  completedAt: number | null;
  note: string;
  noteUpdatedAt: number | null;
  status: "waiting" | "complete";
  /** How many poses each person takes; chosen by whoever started the session. */
  poses: number;
  /** Left column is whoever started the session, right column is their partner. */
  left: { member: Member; photoIds: (string | null)[] };
  right: { member: Member; photoIds: (string | null)[] };
  startedByMe: boolean;
  myTurn: boolean;
};

/** The session is complete once every pair member has a photo for every one of its poses. */
export function isStripComplete(photos: { userId: string; pose: number }[], memberIds: string[], poseCount = DEFAULT_POSES): boolean {
  if (memberIds.length !== 2 || !isValidPoseCount(poseCount)) return false;
  return memberIds.every((uid) => {
    const poses = new Set(photos.filter((p) => p.userId === uid).map((p) => p.pose));
    for (let i = 0; i < poseCount; i++) if (!poses.has(i)) return false;
    return true;
  });
}

function loadStripForUser(userId: string, stripId: string): StripRow {
  const pairId = getPairIdForUser(userId);
  if (!pairId || typeof stripId !== "string") throw notFound();
  const row = getDb().prepare("SELECT * FROM strips WHERE id = ? AND pair_id = ?").get(stripId, pairId) as StripRow | undefined;
  if (!row) throw notFound();
  return row;
}

function photosOf(stripId: string): PhotoRow[] {
  return getDb()
    .prepare("SELECT id, user_id, pose, storage_key FROM photos WHERE strip_id = ? ORDER BY pose")
    .all(stripId) as PhotoRow[];
}

function toView(row: StripRow, userId: string): StripView {
  const members = getMembers(row.pair_id);
  const a = members.find((m) => m.id === row.started_by) ?? { id: row.started_by, name: "?" };
  const b = members.find((m) => m.id !== row.started_by) ?? { id: "", name: "Partner" };
  const photos = photosOf(row.id);
  const column = (uid: string) =>
    Array.from({ length: row.poses }, (_, i) => photos.find((p) => p.user_id === uid && p.pose === i)?.id ?? null);
  const complete = row.completed_at !== null;
  return {
    id: row.id,
    createdAt: row.created_at,
    completedAt: row.completed_at,
    note: row.note,
    noteUpdatedAt: row.note_updated_at,
    status: complete ? "complete" : "waiting",
    poses: row.poses,
    left: { member: a, photoIds: column(a.id) },
    right: { member: b, photoIds: column(b.id) },
    startedByMe: row.started_by === userId,
    myTurn: !complete && row.started_by !== userId,
  };
}

export function getStrip(userId: string, stripId: string): StripView {
  return toView(loadStripForUser(userId, stripId), userId);
}

/** The one session waiting for a partner, if any. */
export function getOpenStrip(userId: string): StripView | null {
  const pairId = getPairIdForUser(userId);
  if (!pairId) return null;
  const row = getDb().prepare("SELECT * FROM strips WHERE pair_id = ? AND completed_at IS NULL").get(pairId) as StripRow | undefined;
  return row ? toView(row, userId) : null;
}

/** Completed strips, newest first. */
export function listMemories(userId: string): StripView[] {
  const pairId = getPairIdForUser(userId);
  if (!pairId) return [];
  const rows = getDb()
    .prepare("SELECT * FROM strips WHERE pair_id = ? AND completed_at IS NOT NULL ORDER BY completed_at DESC")
    .all(pairId) as StripRow[];
  return rows.map((r) => toView(r, userId));
}

/** Writes the files, then runs `commit`. If commit fails, the files are removed again. */
function storeThenCommit<T>(images: Buffer[], commit: (keys: string[]) => T): T {
  const keys: string[] = [];
  try {
    for (const img of images) {
      const key = newStorageKey();
      writeFile(key, img);
      keys.push(key);
    }
    return commit(keys);
  } catch (err) {
    for (const key of keys) {
      try {
        removeFile(key);
      } catch {
        queueOrphan(key);
      }
    }
    throw err;
  }
}

function checkPoses(images: Buffer[], expected: number) {
  if (images.length !== expected) throw new AppError(400, "wrong_pose_count", `Please take all ${expected} poses before saving.`);
}

/**
 * Person A: starts a session. The number of photos they send (2 to 6) sets the
 * pose count for the session; their partner must match it.
 */
export function createStrip(userId: string, images: Buffer[], now = Date.now()): StripView {
  if (!isValidPoseCount(images.length)) {
    throw new AppError(400, "wrong_pose_count", `A strip needs between ${MIN_POSES} and ${MAX_POSES} poses.`);
  }
  const { pairId } = requirePair(userId);
  const db = getDb();
  if (db.prepare("SELECT 1 FROM strips WHERE pair_id = ? AND completed_at IS NULL").get(pairId)) {
    throw new AppError(409, "open_session", "There's already a session waiting to be finished. Finish that one first.");
  }
  const id = crypto.randomUUID();
  storeThenCommit(images, (keys) =>
    db.transaction(() => {
      try {
        db.prepare("INSERT INTO strips (id, pair_id, started_by, created_at, poses) VALUES (?, ?, ?, ?, ?)").run(id, pairId, userId, now, images.length);
      } catch (e) {
        if (String(e).includes("UNIQUE")) {
          throw new AppError(409, "open_session", "There's already a session waiting to be finished. Finish that one first.");
        }
        throw e;
      }
      const ins = db.prepare(
        "INSERT INTO photos (id, strip_id, user_id, pose, storage_key, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      );
      keys.forEach((key, pose) => ins.run(crypto.randomUUID(), id, userId, pose, key, images[pose].length, now));
    })(),
  );
  return getStrip(userId, id);
}

/** Person B: adds their poses (as many as A took) to the waiting session, which completes it. */
export function addPartnerPhotos(userId: string, stripId: string, images: Buffer[], now = Date.now()): StripView {
  const row = loadStripForUser(userId, stripId);
  if (row.completed_at !== null) throw new AppError(409, "already_complete", "This strip is already finished.");
  if (row.started_by === userId) throw new AppError(409, "not_your_turn", "You've done your half. Waiting for your partner.");
  checkPoses(images, row.poses);
  const db = getDb();
  storeThenCommit(images, (keys) =>
    db.transaction(() => {
      const current = db.prepare("SELECT completed_at FROM strips WHERE id = ?").get(stripId) as { completed_at: number | null } | undefined;
      if (!current) throw notFound();
      if (current.completed_at !== null) throw new AppError(409, "already_complete", "This strip is already finished.");
      if (db.prepare("SELECT 1 FROM photos WHERE strip_id = ? AND user_id = ?").get(stripId, userId)) {
        throw new AppError(409, "already_shot", "Your photos are already saved for this strip.");
      }
      const ins = db.prepare(
        "INSERT INTO photos (id, strip_id, user_id, pose, storage_key, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
      );
      keys.forEach((key, pose) => ins.run(crypto.randomUUID(), stripId, userId, pose, key, images[pose].length, now));
      const all = (db.prepare("SELECT user_id, pose FROM photos WHERE strip_id = ?").all(stripId) as { user_id: string; pose: number }[]).map(
        (p) => ({ userId: p.user_id, pose: p.pose }),
      );
      const memberIds = getMembers(row.pair_id).map((m) => m.id);
      if (isStripComplete(all, memberIds, row.poses)) {
        db.prepare("UPDATE strips SET completed_at = ? WHERE id = ? AND completed_at IS NULL").run(now, stripId);
      }
    })(),
  );
  return getStrip(userId, stripId);
}

export function updateNote(userId: string, stripId: string, note: unknown, now = Date.now()): StripView {
  if (typeof note !== "string") throw new AppError(400, "bad_note", "The note must be text.");
  const clean = note.replace(/\r\n/g, "\n").trim();
  if (clean.length > NOTE_MAX) throw new AppError(400, "note_too_long", `Keep the note under ${NOTE_MAX} characters.`);
  loadStripForUser(userId, stripId);
  getDb()
    .prepare("UPDATE strips SET note = ?, note_updated_at = ?, note_updated_by = ? WHERE id = ?")
    .run(clean, now, userId, stripId);
  return getStrip(userId, stripId);
}

function queueOrphan(key: string) {
  getDb().prepare("INSERT OR IGNORE INTO orphan_files (storage_key, created_at) VALUES (?, ?)").run(key, Date.now());
}

/**
 * Deletes a strip for both people. The DB rows go first, in one transaction
 * that also records the photo files as "to delete". Then the files are removed.
 * If a file can't be removed (disk error, crash), it stays queued and is retried
 * by sweepOrphanFiles on the next start or delete. No photo is ever left
 * reachable, and no file is forgotten.
 */
export function deleteStrip(userId: string, stripId: string): { filesPending: number } {
  const row = loadStripForUser(userId, stripId);
  const db = getDb();
  db.transaction(() => {
    const keys = db.prepare("SELECT storage_key FROM photos WHERE strip_id = ?").all(row.id) as { storage_key: string }[];
    const q = db.prepare("INSERT OR IGNORE INTO orphan_files (storage_key, created_at) VALUES (?, ?)");
    for (const k of keys) q.run(k.storage_key, Date.now());
    db.prepare("DELETE FROM photos WHERE strip_id = ?").run(row.id);
    db.prepare("DELETE FROM strips WHERE id = ?").run(row.id);
  })();
  return { filesPending: sweepOrphanFiles() };
}

/** Removes queued files. Returns how many are still pending. */
export function sweepOrphanFiles(): number {
  const db = getDb();
  const rows = db.prepare("SELECT storage_key FROM orphan_files").all() as { storage_key: string }[];
  let pending = 0;
  for (const { storage_key } of rows) {
    try {
      removeFile(storage_key);
      db.prepare("DELETE FROM orphan_files WHERE storage_key = ?").run(storage_key);
    } catch (err) {
      pending++;
      console.error("Could not delete photo file, will retry later:", storage_key, err);
    }
  }
  return pending;
}

/** Storage key for a photo, only if the user belongs to the pair that owns it. */
export function getPhotoKeyForUser(userId: string, photoId: string): string {
  const pairId = getPairIdForUser(userId);
  if (!pairId || typeof photoId !== "string") throw notFound();
  const row = getDb()
    .prepare(
      `SELECT p.storage_key FROM photos p JOIN strips s ON s.id = p.strip_id
       WHERE p.id = ? AND s.pair_id = ?`,
    )
    .get(photoId, pairId) as { storage_key: string } | undefined;
  if (!row) throw notFound();
  return row.storage_key;
}
