import crypto from "node:crypto";
import { q, tx, isUniqueViolation, type Q } from "./db";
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

function pairRowForUser(userId: string, t: Q = q()): Promise<PairRow | undefined> {
  return t.get<PairRow>(
    `SELECT p.id, p.created_by, p.invite_code, p.invite_expires_at, p.joined_at
     FROM pair_members m JOIN pairs p ON p.id = m.pair_id WHERE m.user_id = ?`,
    [userId],
  );
}

export function getMembers(pairId: string, t: Q = q()): Promise<Member[]> {
  return t.all<Member>(
    `SELECT u.id, u.name FROM pair_members m JOIN "user" u ON u.id = m.user_id
     WHERE m.pair_id = ? ORDER BY m.joined_at, u.id`,
    [pairId],
  );
}

export async function getPairState(userId: string, now = Date.now()): Promise<PairState> {
  const row = await pairRowForUser(userId);
  if (!row) return { status: "none" };
  const members = await getMembers(row.id);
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

async function refreshInvite(userId: string, pairId: string, now: number): Promise<PairState> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateInviteCode();
    try {
      await q().run("UPDATE pairs SET invite_code = ?, invite_expires_at = ? WHERE id = ? AND created_by = ?", [
        code,
        now + INVITE_TTL_MS,
        pairId,
        userId,
      ]);
      return { status: "waiting", pairId, code, expiresAt: now + INVITE_TTL_MS, hoursLeft: Math.round(INVITE_TTL_MS / 3600000) };
    } catch (e) {
      if (!isUniqueViolation(e)) throw e;
    }
  }
  throw new AppError(500, "code_failed", "Couldn't make an invite code. Please try again.");
}

/** Pair id for a fully linked user, or null. Used by every pair-scoped query. */
export async function getPairIdForUser(userId: string): Promise<string | null> {
  const row = await q().get<{ pair_id: string }>(
    `SELECT m.pair_id FROM pair_members m
     WHERE m.user_id = ? AND (SELECT COUNT(*) FROM pair_members x WHERE x.pair_id = m.pair_id) = 2`,
    [userId],
  );
  return row?.pair_id ?? null;
}

export async function requirePair(userId: string): Promise<{ pairId: string; members: Member[] }> {
  const row = await pairRowForUser(userId);
  if (!row) throw new AppError(409, "no_pair", "Link up with your person first.");
  const members = await getMembers(row.id);
  if (members.length !== 2) throw new AppError(409, "partner_not_joined", "Your partner hasn't joined yet.");
  return { pairId: row.id, members };
}

/** Creates a pending pair with an invite code (or returns the existing one). */
export async function createInvite(userId: string, now = Date.now()): Promise<PairState> {
  const existing = await pairRowForUser(userId);
  if (existing) return getPairState(userId, now);
  const pairId = crypto.randomUUID();
  try {
    await tx(async (t) => {
      await t.run("INSERT INTO pairs (id, created_by, created_at) VALUES (?, ?, ?)", [pairId, userId, now]);
      await t.run("INSERT INTO pair_members (user_id, pair_id, joined_at) VALUES (?, ?, ?)", [userId, pairId, now]);
    });
  } catch (e) {
    // Two clicks at once: the other request already made the pair.
    if (isUniqueViolation(e)) return getPairState(userId, now);
    throw e;
  }
  return refreshInvite(userId, pairId, now);
}

/** Cancels a pending invite that nobody has used yet. */
export async function cancelInvite(userId: string): Promise<void> {
  const row = await pairRowForUser(userId);
  if (!row) return;
  if ((await getMembers(row.id)).length > 1) throw new AppError(409, "already_paired", "You're already linked, so there's no invite to cancel.");
  await q().run("DELETE FROM pairs WHERE id = ?", [row.id]);
}

export async function joinWithCode(userId: string, rawCode: string, now = Date.now()): Promise<PairState> {
  const code = normalizeCode(rawCode);
  if (code.length !== CODE_LEN) throw new AppError(400, "bad_code", "That code doesn't look right. It has 8 letters and numbers.");
  const invalid = () => new AppError(404, "bad_code", "That code isn't valid or has expired. Ask your person for a fresh one.");
  try {
    await tx(async (t) => {
      // Lock the invite row so two people can't both join the same pair.
      const target = await t.get<{ id: string; created_by: string; invite_expires_at: number }>(
        "SELECT id, created_by, invite_expires_at FROM pairs WHERE invite_code = ? FOR UPDATE",
        [code],
      );
      if (!target || target.invite_expires_at <= now) throw invalid();
      if (target.created_by === userId) throw new AppError(400, "own_code", "That's your own code. Send it to your person instead.");
      const { n } = (await t.get<{ n: number }>("SELECT COUNT(*)::int AS n FROM pair_members WHERE pair_id = ?", [target.id]))!;
      if (n !== 1) throw invalid();

      const mine = await pairRowForUser(userId, t);
      if (mine) {
        if ((await getMembers(mine.id, t)).length > 1) throw new AppError(409, "already_paired", "You're already linked with someone.");
        // Drop the joiner's own unused invite.
        await t.run("DELETE FROM pairs WHERE id = ?", [mine.id]);
      }
      await t.run("INSERT INTO pair_members (user_id, pair_id, joined_at) VALUES (?, ?, ?)", [userId, target.id, now]);
      await t.run("UPDATE pairs SET invite_code = NULL, invite_expires_at = NULL, joined_at = ? WHERE id = ?", [now, target.id]);
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw invalid();
    throw e;
  }
  return getPairState(userId, now);
}
