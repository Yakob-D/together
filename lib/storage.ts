import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { onVercel, photosDir } from "./config";

/**
 * Where photo files live. Two backends behind one small interface:
 * - Vercel Blob (a private store) when the project has one connected.
 * - A folder on disk (DATA_DIR/photos) otherwise: local runs and your own server.
 * Photos are only ever read by the server and streamed through /api/photos/[id]
 * after a pair check, so neither backend hands out public URLs.
 */
export interface PhotoStorage {
  put(key: string, data: Buffer): Promise<void>;
  /** The photo's bytes as a stream, or null if it doesn't exist. */
  get(key: string): Promise<ReadableStream<Uint8Array> | null>;
  /** Deletes a file; a file that's already gone counts as deleted. */
  remove(key: string): Promise<void>;
  exists(key: string): Promise<boolean>;
}

const KEY_RE = /^[0-9a-f]{2}\/[0-9a-f-]{36}\.jpg$/;

/** Storage keys are always made here, never taken from the client. */
export function newStorageKey(): string {
  const id = crypto.randomUUID();
  return `${id.slice(0, 2)}/${id}.jpg`;
}

function checkKey(key: string): string {
  if (!KEY_RE.test(key)) throw new Error("Invalid storage key");
  return key;
}

export function keyToPath(key: string): string {
  checkKey(key);
  const full = path.join(photosDir(), key);
  if (!full.startsWith(photosDir() + path.sep)) throw new Error("Invalid storage key");
  return full;
}

export const diskStorage: PhotoStorage = {
  async put(key, data) {
    const full = keyToPath(key);
    fs.mkdirSync(path.dirname(full), { recursive: true, mode: 0o700 });
    // Write to a temp name first so a crash never leaves a half-written photo.
    const tmp = `${full}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, data, { mode: 0o600 });
    fs.renameSync(tmp, full);
  },
  async get(key) {
    try {
      const data = fs.readFileSync(keyToPath(key));
      return new Blob([new Uint8Array(data)]).stream();
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  },
  async remove(key) {
    try {
      fs.unlinkSync(keyToPath(key));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
  },
  async exists(key) {
    return fs.existsSync(keyToPath(key));
  },
};

const BLOB_PREFIX = "photos/";

export const blobStorage: PhotoStorage = {
  async put(key, data) {
    const { put } = await import("@vercel/blob");
    await put(BLOB_PREFIX + checkKey(key), data, {
      access: "private",
      contentType: "image/jpeg",
      addRandomSuffix: false,
      allowOverwrite: false,
    });
  },
  async get(key) {
    const { get } = await import("@vercel/blob");
    const res = await get(BLOB_PREFIX + checkKey(key), { access: "private" });
    if (!res || res.statusCode !== 200) return null;
    return res.stream;
  },
  async remove(key) {
    const { del } = await import("@vercel/blob");
    await del(BLOB_PREFIX + checkKey(key)); // deleting a missing blob is not an error
  },
  async exists(key) {
    const { head, BlobNotFoundError } = await import("@vercel/blob");
    try {
      await head(BLOB_PREFIX + checkKey(key));
      return true;
    } catch (e) {
      if (e instanceof BlobNotFoundError) return false;
      throw e;
    }
  },
};

export function usingBlob(): boolean {
  return Boolean(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
}

let override: PhotoStorage | null = null;
/** For tests. */
export function setStorageForTests(s: PhotoStorage | null): void {
  override = s;
}

export function storage(): PhotoStorage {
  if (override) return override;
  if (usingBlob()) return blobStorage;
  if (onVercel()) {
    throw new Error("No photo storage configured. On Vercel, add a private Blob store (Storage > Blob, access Private) to this project, then redeploy.");
  }
  return diskStorage;
}
