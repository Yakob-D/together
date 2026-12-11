import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { photosDir } from "./config";

const KEY_RE = /^[0-9a-f]{2}\/[0-9a-f-]{36}\.jpg$/;

/** Storage keys are always made here, never taken from the client. */
export function newStorageKey(): string {
  const id = crypto.randomUUID();
  return `${id.slice(0, 2)}/${id}.jpg`;
}

export function keyToPath(key: string): string {
  if (!KEY_RE.test(key)) throw new Error("Invalid storage key");
  const full = path.join(photosDir(), key);
  if (!full.startsWith(photosDir() + path.sep)) throw new Error("Invalid storage key");
  return full;
}

export function writeFile(key: string, data: Buffer): void {
  const full = keyToPath(key);
  fs.mkdirSync(path.dirname(full), { recursive: true, mode: 0o700 });
  // Write to a temp name first so a crash never leaves a half-written photo.
  const tmp = `${full}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, data, { mode: 0o600 });
  fs.renameSync(tmp, full);
}

export function readFile(key: string): Buffer {
  return fs.readFileSync(keyToPath(key));
}

/** Deletes a file; a file that's already gone counts as deleted. */
export function removeFile(key: string): void {
  try {
    fs.unlinkSync(keyToPath(key));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
}

export function fileExists(key: string): boolean {
  return fs.existsSync(keyToPath(key));
}
