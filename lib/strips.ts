import crypto from "node:crypto";
import { q, tx, isUniqueViolation, type Q } from "./db";
import { AppError, notFound } from "./errors";
import { NOTE_MAX } from "./config";
import { DEFAULT_POSES, MAX_POSES, MIN_POSES, isValidPoseCount } from "./poses";
import { requirePair, getMembers, getPairIdForUser, type Member } from "./pairs";
import { newStorageKey, storage } from "./storage";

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

async function loadStripForUser(userId: string, stripId: string): Promise<StripRow> {
  const pairId = await getPairIdForUser(userId);
  if (!pairId || typeof stripId !== "string") throw notFound();
  const row = await q().get<StripRow>("SELECT * FROM strips WHERE id = ? AND pair_id = ?", [stripId, pairId]);
  if (!row) throw notFound();
  return row;
}

function photosOf(stripId: string): Promise<PhotoRow[]> {
  return q().all<PhotoRow>("SELECT id, user_id, pose, storage_key FROM photos WHERE strip_id = ? ORDER BY pose", [stripId]);
}

async function toView(row: StripRow, userId: string): Promise<StripView> {
  const [members, photos] = await Promise.all([getMembers(row.pair_id), photosOf(row.id)]);
  const a = members.find((m) => m.id === row.started_by) ?? { id: row.started_by, name: "?" };
  const b = members.find((m) => m.id !== row.started_by) ?? { id: "", name: "Partner" };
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

export async function getStrip(userId: string, stripId: string): Promise<StripView> {
  return toView(await loadStripForUser(userId, stripId), userId);
}

/** The one session waiting for a partner, if any. */
export async function getOpenStrip(userId: string): Promise<StripView | null> {
  const pairId = await getPairIdForUser(userId);
  if (!pairId) return null;
  const row = await q().get<StripRow>("SELECT * FROM strips WHERE pair_id = ? AND completed_at IS NULL", [pairId]);
  return row ? toView(row, userId) : null;
}

/** Completed strips, newest first. */
export async function listMemories(userId: string): Promise<StripView[]> {
  const pairId = await getPairIdForUser(userId);
  if (!pairId) return [];
  const rows = await q().all<StripRow>("SELECT * FROM strips WHERE pair_id = ? AND completed_at IS NOT NULL ORDER BY completed_at DESC", [pairId]);
  return Promise.all(rows.map((r) => toView(r, userId)));
}

/** Uploads the files, then runs `commit`. If commit fails, the files are removed again. */
async function storeThenCommit<T>(images: Buffer[], commit: (keys: string[]) => Promise<T>): Promise<T> {
  const keys = images.map(() => newStorageKey());
  try {
    await Promise.all(images.map((img, i) => storage().put(keys[i], img)));
    return await commit(keys);
  } catch (err) {
    for (const key of keys) {
      try {
        await storage().remove(key);
      } catch {
        await queueOrphan(key).catch(() => null);
      }
    }
    throw err;
  }
}

function checkPoses(images: Buffer[], expected: number) {
  if (images.length !== expected) throw new AppError(400, "wrong_pose_count", `Please take all ${expected} poses before saving.`);
}

const openSessionError = () => new AppError(409, "open_session", "There's already a session waiting to be finished. Finish that one first.");

async function insertPhotos(t: Q, stripId: string, userId: string, keys: string[], images: Buffer[], now: number) {
  for (let pose = 0; pose < keys.length; pose++) {
    await t.run("INSERT INTO photos (id, strip_id, user_id, pose, storage_key, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)", [
      crypto.randomUUID(),
      stripId,
      userId,
      pose,
      keys[pose],
      images[pose].length,
      now,
    ]);
  }
}

/**
 * Person A: starts a session. The number of photos they send (2 to 6) sets the
 * pose count for the session; their partner must match it.
 */
export async function createStrip(userId: string, images: Buffer[], now = Date.now()): Promise<StripView> {
  if (!isValidPoseCount(images.length)) {
    throw new AppError(400, "wrong_pose_count", `A strip needs between ${MIN_POSES} and ${MAX_POSES} poses.`);
  }
  const { pairId } = await requirePair(userId);
  if (await q().get("SELECT 1 FROM strips WHERE pair_id = ? AND completed_at IS NULL", [pairId])) throw openSessionError();
  const id = crypto.randomUUID();
  try {
    await storeThenCommit(images, (keys) =>
      tx(async (t) => {
        await t.run("INSERT INTO strips (id, pair_id, started_by, created_at, poses) VALUES (?, ?, ?, ?, ?)", [id, pairId, userId, now, images.length]);
        await insertPhotos(t, id, userId, keys, images, now);
      }),
    );
  } catch (e) {
    if (isUniqueViolation(e)) throw openSessionError();
    throw e;
  }
  return getStrip(userId, id);
}

/** Person B: adds their poses (as many as A took) to the waiting session, which completes it. */
export async function addPartnerPhotos(userId: string, stripId: string, images: Buffer[], now = Date.now()): Promise<StripView> {
  const row = await loadStripForUser(userId, stripId);
  if (row.completed_at !== null) throw new AppError(409, "already_complete", "This strip is already finished.");
  if (row.started_by === userId) throw new AppError(409, "not_your_turn", "You've done your half. Waiting for your partner.");
  checkPoses(images, row.poses);
  try {
    await storeThenCommit(images, (keys) =>
      tx(async (t) => {
        // Lock the strip so two saves can't both finish it.
        const current = await t.get<{ completed_at: number | null }>("SELECT completed_at FROM strips WHERE id = ? FOR UPDATE", [stripId]);
        if (!current) throw notFound();
        if (current.completed_at !== null) throw new AppError(409, "already_complete", "This strip is already finished.");
        if (await t.get("SELECT 1 FROM photos WHERE strip_id = ? AND user_id = ?", [stripId, userId])) {
          throw new AppError(409, "already_shot", "Your photos are already saved for this strip.");
        }
        await insertPhotos(t, stripId, userId, keys, images, now);
        const all = (await t.all<{ user_id: string; pose: number }>("SELECT user_id, pose FROM photos WHERE strip_id = ?", [stripId])).map((p) => ({
          userId: p.user_id,
          pose: p.pose,
        }));
        const memberIds = (await getMembers(row.pair_id, t)).map((m) => m.id);
        if (isStripComplete(all, memberIds, row.poses)) {
          await t.run("UPDATE strips SET completed_at = ? WHERE id = ? AND completed_at IS NULL", [now, stripId]);
        }
      }),
    );
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError(409, "already_shot", "Your photos are already saved for this strip.");
    throw e;
  }
  return getStrip(userId, stripId);
}

export async function updateNote(userId: string, stripId: string, note: unknown, now = Date.now()): Promise<StripView> {
  if (typeof note !== "string") throw new AppError(400, "bad_note", "The note must be text.");
  const clean = note.replace(/\r\n/g, "\n").trim();
  if (clean.length > NOTE_MAX) throw new AppError(400, "note_too_long", `Keep the note under ${NOTE_MAX} characters.`);
  await loadStripForUser(userId, stripId);
  await q().run("UPDATE strips SET note = ?, note_updated_at = ?, note_updated_by = ? WHERE id = ?", [clean, now, userId, stripId]);
  return getStrip(userId, stripId);
}

function queueOrphan(key: string): Promise<number> {
  return q().run("INSERT INTO orphan_files (storage_key, created_at) VALUES (?, ?) ON CONFLICT DO NOTHING", [key, Date.now()]);
}

/**
 * Deletes a strip for both people. The DB rows go first, in one transaction
 * that also records the photo files as "to delete". Then the files are removed.
 * If a file can't be removed (storage error, crash), it stays queued and is retried
 * by sweepOrphanFiles on the next start or delete. No photo is ever left
 * reachable, and no file is forgotten.
 */
export async function deleteStrip(userId: string, stripId: string): Promise<{ filesPending: number }> {
  const row = await loadStripForUser(userId, stripId);
  await tx(async (t) => {
    const now = Date.now();
    await t.run(
      "INSERT INTO orphan_files (storage_key, created_at) SELECT storage_key, ? FROM photos WHERE strip_id = ? ON CONFLICT DO NOTHING",
      [now, row.id],
    );
    await t.run("DELETE FROM photos WHERE strip_id = ?", [row.id]);
    await t.run("DELETE FROM strips WHERE id = ?", [row.id]);
  });
  return { filesPending: await sweepOrphanFiles() };
}

/** Removes queued files. Returns how many are still pending. */
export async function sweepOrphanFiles(): Promise<number> {
  const rows = await q().all<{ storage_key: string }>("SELECT storage_key FROM orphan_files");
  let pending = 0;
  for (const { storage_key } of rows) {
    try {
      await storage().remove(storage_key);
      await q().run("DELETE FROM orphan_files WHERE storage_key = ?", [storage_key]);
    } catch (err) {
      pending++;
      console.error("Could not delete photo file, will retry later:", storage_key, err);
    }
  }
  return pending;
}

/** Storage key for a photo, only if the user belongs to the pair that owns it. */
export async function getPhotoKeyForUser(userId: string, photoId: string): Promise<string> {
  const pairId = await getPairIdForUser(userId);
  if (!pairId || typeof photoId !== "string") throw notFound();
  const row = await q().get<{ storage_key: string }>(
    `SELECT p.storage_key FROM photos p JOIN strips s ON s.id = p.strip_id
     WHERE p.id = ? AND s.pair_id = ?`,
    [photoId, pairId],
  );
  if (!row) throw notFound();
  return row.storage_key;
}
