import { afterEach, describe, expect, it, vi } from "vitest";

// A stand-in for Vercel Blob that keeps files in memory.
const blobs = new Map<string, { data: Buffer; access: string }>();
vi.mock("@vercel/blob", () => {
  class BlobNotFoundError extends Error {}
  return {
    BlobNotFoundError,
    put: vi.fn(async (path: string, data: Buffer, opts: { access: string; allowOverwrite?: boolean }) => {
      if (blobs.has(path) && !opts.allowOverwrite) throw new Error("exists");
      blobs.set(path, { data, access: opts.access });
      return { pathname: path };
    }),
    get: vi.fn(async (path: string, opts: { access: string }) => {
      const b = blobs.get(path);
      if (!b || opts.access !== b.access) return null;
      return { statusCode: 200, stream: new Blob([new Uint8Array(b.data)]).stream(), blob: { contentType: "image/jpeg" } };
    }),
    del: vi.fn(async (path: string) => void blobs.delete(path)),
    head: vi.fn(async (path: string) => {
      if (!blobs.has(path)) throw new BlobNotFoundError();
      return {};
    }),
  };
});

import { blobStorage, diskStorage, newStorageKey, storage } from "@/lib/storage";
import { appUrl, authSecret, extraOrigins } from "@/lib/config";
import { closeDb, getDb } from "@/lib/db";

const saved = { ...process.env };
afterEach(() => {
  process.env = { ...saved };
});

describe("photo storage on Vercel Blob", () => {
  it("stores photos privately and reads, checks and deletes them", async () => {
    const key = newStorageKey();
    await blobStorage.put(key, Buffer.from("jpeg-bytes"));
    expect(blobs.get(`photos/${key}`)?.access).toBe("private");
    const stream = await blobStorage.get(key);
    expect(Buffer.from(await new Response(stream).arrayBuffer()).toString()).toBe("jpeg-bytes");
    expect(await blobStorage.exists(key)).toBe(true);
    await blobStorage.remove(key);
    expect(await blobStorage.exists(key)).toBe(false);
    expect(await blobStorage.get(key)).toBeNull();
    await blobStorage.remove(key); // already gone is fine
  });

  it("refuses keys it didn't make", async () => {
    await expect(blobStorage.put("../secrets.txt", Buffer.from("x"))).rejects.toThrow(/Invalid storage key/);
  });
});

describe("choosing backends", () => {
  it("uses Blob when a store is connected, disk otherwise", () => {
    delete process.env.VERCEL;
    delete process.env.BLOB_STORE_ID;
    delete process.env.BLOB_READ_WRITE_TOKEN;
    expect(storage()).toBe(diskStorage);
    process.env.BLOB_STORE_ID = "store_123";
    expect(storage()).toBe(blobStorage);
  });

  it("explains what's missing on Vercel instead of failing quietly", async () => {
    process.env.VERCEL = "1";
    delete process.env.BLOB_STORE_ID;
    delete process.env.BLOB_READ_WRITE_TOKEN;
    delete process.env.BETTER_AUTH_SECRET;
    delete process.env.DATABASE_URL;
    delete process.env.POSTGRES_URL;
    expect(() => storage()).toThrow(/Blob store/);
    expect(() => authSecret()).toThrow(/BETTER_AUTH_SECRET/);
    await closeDb();
    expect(() => getDb()).toThrow(/DATABASE_URL/);
  });

  it("knows its own address on Vercel", () => {
    delete process.env.APP_URL;
    delete process.env.BETTER_AUTH_URL;
    process.env.VERCEL_PROJECT_PRODUCTION_URL = "together.example.app";
    process.env.VERCEL_URL = "together-abc123.vercel.app";
    expect(appUrl()).toBe("https://together.example.app");
    expect(extraOrigins()).toContain("https://together-abc123.vercel.app");
  });
});
