import fs from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { freshApp, req, poses, params } from "./helpers";
import { pairUp } from "./strips.test";
import { createStrip, addPartnerPhotos, getStrip, sweepOrphanFiles, listMemories } from "@/lib/strips";
import { DELETE as stripDelete } from "@/app/api/strips/[id]/route";
import { GET as photoGet } from "@/app/api/photos/[id]/route";
import { q } from "@/lib/db";
import { keyToPath } from "@/lib/storage";

async function keysFor(stripId: string): Promise<string[]> {
  return (await q().all<{ storage_key: string }>("SELECT storage_key FROM photos WHERE strip_id = ? ORDER BY pose, user_id", [stripId])).map((r) => r.storage_key);
}
const count = async (table: string) => (await q().get<{ n: number }>(`SELECT COUNT(*)::int AS n FROM ${table}`))!.n;

describe("delete", () => {
  beforeEach(async () => {
    await freshApp();
    vi.restoreAllMocks();
  });

  it("either person deletes the whole strip for both: rows and files", async () => {
    const [a, b] = await pairUp();
    const s = await createStrip(a.id, poses());
    const done = await addPartnerPhotos(b.id, s.id, poses());
    const keys = await keysFor(s.id);
    expect(keys).toHaveLength(8);
    keys.forEach((k) => expect(fs.existsSync(keyToPath(k))).toBe(true));

    const r = await stripDelete(req(b, `/api/strips/${s.id}`, { method: "DELETE" }), params(s.id));
    expect(r.status).toBe(200);
    keys.forEach((k) => expect(fs.existsSync(keyToPath(k))).toBe(false));
    expect(await count("photos")).toBe(0);
    expect(await count("strips")).toBe(0);
    expect(await count("orphan_files")).toBe(0);
    await expect(getStrip(a.id, s.id)).rejects.toThrow(/couldn't find/);
    expect((await listMemories(a.id))).toEqual([]);
    const pid = done.left.photoIds[0]!;
    expect((await photoGet(req(a, `/api/photos/${pid}`), params(pid))).status).toBe(404);
  });

  it("a waiting (unfinished) session can be deleted too", async () => {
    const [a, b] = await pairUp();
    const s = await createStrip(a.id, poses());
    const r = await stripDelete(req(b, `/api/strips/${s.id}`, { method: "DELETE" }), params(s.id));
    expect(r.status).toBe(200);
    // and a new one can start
    expect((await createStrip(b.id, poses())).status).toBe("waiting");
  });

  it("if a file can't be removed, the strip is still gone and the file is retried later", async () => {
    const [a, b] = await pairUp();
    const s = await createStrip(a.id, poses());
    await addPartnerPhotos(b.id, s.id, poses());
    const keys = await keysFor(s.id);
    const realUnlink = fs.unlinkSync;
    const spy = vi.spyOn(fs, "unlinkSync").mockImplementation((p) => {
      if (String(p) === keyToPath(keys[3])) throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
      return realUnlink(p);
    });
    const r = await stripDelete(req(a, `/api/strips/${s.id}`, { method: "DELETE" }), params(s.id));
    expect(r.status).toBe(200);
    await expect(getStrip(a.id, s.id)).rejects.toThrow(/couldn't find/);
    expect(fs.existsSync(keyToPath(keys[3]))).toBe(true);
    expect(await q().all("SELECT storage_key FROM orphan_files")).toEqual([{ storage_key: keys[3] }]);

    spy.mockRestore();
    expect((await sweepOrphanFiles())).toBe(0);
    expect(fs.existsSync(keyToPath(keys[3]))).toBe(false);
    expect(await count("orphan_files")).toBe(0);
  });

  it("if the database write fails during an upload, the written files are removed", async () => {
    const [a, b] = await pairUp();
    const s = await createStrip(a.id, poses());
    // Make B's insert fail: B already has a photo row in this strip.
    await q().run(
      "INSERT INTO photos (id, strip_id, user_id, pose, storage_key, bytes, created_at) VALUES ('p', ?, ?, 0, 'ab/00000000-0000-0000-0000-000000000000.jpg', 1, 0)",
      [s.id, b.id],
    );
    const before = fs.readdirSync(process.env.DATA_DIR + "/photos", { recursive: true }).filter((f) => String(f).endsWith(".jpg")).length;
    await expect(addPartnerPhotos(b.id, s.id, poses())).rejects.toThrow(/already saved/);
    const after = fs.readdirSync(process.env.DATA_DIR + "/photos", { recursive: true }).filter((f) => String(f).endsWith(".jpg")).length;
    expect(after).toBe(before);
  });

  it("an outsider's delete does nothing", async () => {
    const [a, b] = await pairUp();
    const [x] = await pairUp();
    const s = await createStrip(a.id, poses());
    await addPartnerPhotos(b.id, s.id, poses());
    const r = await stripDelete(req(x, `/api/strips/${s.id}`, { method: "DELETE" }), params(s.id));
    expect(r.status).toBe(404);
    expect((await getStrip(a.id, s.id)).status).toBe("complete");
    (await keysFor(s.id)).forEach((k) => expect(fs.existsSync(keyToPath(k))).toBe(true));
  });
});
