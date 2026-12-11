import crypto from "node:crypto";
import { getDb } from "./db";
import { AppError } from "./errors";
import { INVITE_TTL_MS } from "./config";

// No 0/O, 1/I/L, so codes are easy to read aloud.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LEN = 8;

export function generateInviteCode(): string {
  let out = "";
  for (let i = 0; i < CODE_LEN; i++) out += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return out;
}

export function normalizeCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function formatCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export type Member = { id: string; name: string };
export type PairState =
  | { status: "none" }
  | { status: "waiting"; pairId: string; code: string; expiresAt: number; hoursLeft: number }
  | { status: "paired"; pairId: string; me: Member; partner: Member };

type PairRow = {
  id: string;
  created_by: string;
  invite_code: string | null;
  invite_expires_at: number | null;
  joined_at: number | null;
};

function pairRowForUser(userId: string): PairRow | undefined {
  return getDb()
    .prepare(
      `SELECT p.id, p.created_by, p.invite_code, p.invite_expires_at, p.joined_at
       FROM pair_members m JOIN pairs p ON p.id = m.pair_id WHERE m.user_id = ?`,
    )
    .get(userId) as PairRow | undefined;
}

export function getMembers(pairId: string): Member[] {
  return getDb()
    .prepare(
      `SELECT u.id, u.name FROM pair_members m JOIN user u ON u.id = m.user_id
       WHERE m.pair_id = ? ORDER BY m.joined_at, u.id`,
    )
    .all(pairId) as Member[];
}

export function getPairState(userId: string, now = Date.now()): PairState {
  const row = pairRowForUser(userId);
  if (!row) return { status: "none" };
  const members = getMembers(row.id);
  if (members.length === 2) {
    const me = members.find((m) => m.id === userId)!;
    const partner = members.find((m) => m.id !== userId)!;
    return { status: "paired", pairId: row.id, me, partner };
  }
  if (!row.invite_code || !row.invite_expires_at || row.invite_expires_at <= now) {
    // Expired invite: hand out a fresh code so the screen always has one to share.
    return refreshInvite(userId, row.id, now);
  }
  return { status: "waiting", pairId: row.id, code: row.invite_code, expiresAt: row.invite_expires_at, hoursLeft: Math.round((row.invite_expires_at - now) / 3600000) };
}

function refreshInvite(userId: string, pairId: string, now: number): PairState {
  const db = getDb();
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateInviteCode();
    try {
      db.prepare("UPDATE pairs SET invite_code = ?, invite_expires_at = ? WHERE id = ? AND created_by = ?").run(
        code,
        now + INVITE_TTL_MS,
        pairId,
        userId,
      );
      return { status: "waiting", pairId, code, expiresAt: now + INVITE_TTL_MS, hoursLeft: Math.round(INVITE_TTL_MS / 3600000) };
    } catch (e) {
      if (!String(e).includes("UNIQUE")) throw e;
    }
  }
  throw new AppError(500, "code_failed", "Couldn't make an invite code. Please try again.");
}

/** Pair id for a fully linked user, or null. Used by every pair-scoped query. */
export function getPairIdForUser(userId: string): string | null {
  const row = getDb()
    .prepare(
      `SELECT m.pair_id FROM pair_members m
       WHERE m.user_id = ? AND (SELECT COUNT(*) FROM pair_members x WHERE x.pair_id = m.pair_id) = 2`,
    )
    .get(userId) as { pair_id: string } | undefined;
  return row?.pair_id ?? null;
}

export function requirePair(userId: string): { pairId: string; members: Member[] } {
  const row = pairRowForUser(userId);
  if (!row) throw new AppError(409, "no_pair", "Link up with your person first.");
  const members = getMembers(row.id);
  if (members.length !== 2) throw new AppError(409, "partner_not_joined", "Your partner hasn't joined yet.");
  return { pairId: row.id, members };
}

/** Creates a pending pair with an invite code (or returns the existing one). */
export function createInvite(userId: string, now = Date.now()): PairState {
  const db = getDb();
  const existing = pairRowForUser(userId);
  if (existing) return getPairState(userId, now);
  const pairId = crypto.randomUUID();
  db.transaction(() => {
    db.prepare("INSERT INTO pairs (id, created_by, created_at) VALUES (?, ?, ?)").run(pairId, userId, now);
    db.prepare("INSERT INTO pair_members (user_id, pair_id, joined_at) VALUES (?, ?, ?)").run(userId, pairId, now);
  })();
  return refreshInvite(userId, pairId, now);
}

/** Cancels a pending invite that nobody has used yet. */
export function cancelInvite(userId: string): void {
  const db = getDb();
  const row = pairRowForUser(userId);
  if (!row) return;
  if (getMembers(row.id).length > 1) throw new AppError(409, "already_paired", "You're already linked, so there's no invite to cancel.");
  db.prepare("DELETE FROM pairs WHERE id = ?").run(row.id);
}

export function joinWithCode(userId: string, rawCode: string, now = Date.now()): PairState {
  const code = normalizeCode(rawCode);
  if (code.length !== CODE_LEN) throw new AppError(400, "bad_code", "That code doesn't look right. It has 8 letters and numbers.");
  const db = getDb();
  db.transaction(() => {
    const target = db
      .prepare("SELECT id, created_by, invite_expires_at FROM pairs WHERE invite_code = ?")
      .get(code) as { id: string; created_by: string; invite_expires_at: number } | undefined;
    if (!target || target.invite_expires_at <= now) {
      throw new AppError(404, "bad_code", "That code isn't valid or has expired. Ask your person for a fresh one.");
    }
    if (target.created_by === userId) throw new AppError(400, "own_code", "That's your own code. Send it to your person instead.");
    const count = (db.prepare("SELECT COUNT(*) AS n FROM pair_members WHERE pair_id = ?").get(target.id) as { n: number }).n;
    if (count !== 1) throw new AppError(404, "bad_code", "That code isn't valid or has expired. Ask your person for a fresh one.");

    const mine = pairRowForUser(userId);
    if (mine) {
      if (getMembers(mine.id).length > 1) throw new AppError(409, "already_paired", "You're already linked with someone.");
      // Drop the joiner's own unused invite.
      db.prepare("DELETE FROM pairs WHERE id = ?").run(mine.id);
    }
    db.prepare("INSERT INTO pair_members (user_id, pair_id, joined_at) VALUES (?, ?, ?)").run(userId, target.id, now);
    db.prepare("UPDATE pairs SET invite_code = NULL, invite_expires_at = NULL, joined_at = ? WHERE id = ?").run(now, target.id);
  })();
  return getPairState(userId, now);
}
