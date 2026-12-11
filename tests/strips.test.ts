import { beforeEach, describe, expect, it } from "vitest";
import { freshApp, signUp, req, poses, poseForm, params, makeJpeg, type TestUser } from "./helpers";
import { createInvite, joinWithCode } from "@/lib/pairs";
import { isStripComplete, createStrip, addPartnerPhotos, getOpenStrip, listMemories, updateNote } from "@/lib/strips";
import { POST as stripsPost, GET as stripsGet } from "@/app/api/strips/route";
import { POST as photosPost } from "@/app/api/strips/[id]/photos/route";
import { PATCH as stripPatch } from "@/app/api/strips/[id]/route";
import { isJpeg } from "@/lib/images";

export async function pairUp(): Promise<[TestUser, TestUser]> {
  const a = await signUp("Alex");
  const b = await signUp("Sam");
  const inv = await createInvite(a.id);
  if (inv.status !== "waiting") throw new Error();
  await joinWithCode(b.id, inv.code);
  return [a, b];
}

describe("session-complete logic", () => {
  const A = "a";
  const B = "b";
  const four = (u: string) => [0, 1, 2, 3].map((pose) => ({ userId: u, pose }));
  it("is complete only when both have all four poses", () => {
    expect(isStripComplete([...four(A), ...four(B)], [A, B])).toBe(true);
    expect(isStripComplete(four(A), [A, B])).toBe(false);
    expect(isStripComplete([...four(A), ...four(B).slice(0, 3)], [A, B])).toBe(false);
    expect(isStripComplete([...four(A), ...four(A)], [A, B])).toBe(false);
    expect(isStripComplete([...four(A), ...four(B)], [A])).toBe(false);
  });

  const n = (u: string, count: number) => Array.from({ length: count }, (_, pose) => ({ userId: u, pose }));
  it("follows the session's pose count", () => {
    expect(isStripComplete([...n(A, 2), ...n(B, 2)], [A, B], 2)).toBe(true);
    expect(isStripComplete([...n(A, 6), ...n(B, 6)], [A, B], 6)).toBe(true);
    expect(isStripComplete([...n(A, 6), ...n(B, 5)], [A, B], 6)).toBe(false);
    expect(isStripComplete([...four(A), ...four(B)], [A, B], 6)).toBe(false);
    // An out-of-range count never counts as complete.
    expect(isStripComplete([], [A, B], 0)).toBe(false);
    expect(isStripComplete([...n(A, 7), ...n(B, 7)], [A, B], 7)).toBe(false);
  });
});

describe("booth flow", () => {
  beforeEach(async () => {
    await freshApp();
  });

  it("A shoots, B shoots, strip completes", async () => {
    const [a, b] = await pairUp();
    const r1 = await stripsPost(req(a, "/api/strips", { method: "POST", body: poseForm(poses()) }), undefined);
    expect(r1.status).toBe(201);
    const strip = await r1.json();
    expect(strip.status).toBe("waiting");
    expect(strip.left.member.id).toBe(a.id);
    expect(strip.left.photoIds.every(Boolean)).toBe(true);

    const open = (await getOpenStrip(b.id))!;
    expect(open.id).toBe(strip.id);
    expect(open.myTurn).toBe(true);
    expect((await getOpenStrip(a.id))!.myTurn).toBe(false);

    const r2 = await photosPost(req(b, `/api/strips/${strip.id}/photos`, { method: "POST", body: poseForm(poses(90)) }), params(strip.id));
    expect(r2.status).toBe(201);
    const done = await r2.json();
    expect(done.status).toBe("complete");
    expect(done.completedAt).toBeTypeOf("number");
    expect(done.right.member.id).toBe(b.id);
    expect(done.right.photoIds.every(Boolean)).toBe(true);
    expect((await getOpenStrip(a.id))).toBeNull();
    expect((await listMemories(a.id)).map((s) => s.id)).toEqual([strip.id]);
    const list = await (await stripsGet(req(b, "/api/strips"), undefined)).json();
    expect(list.memories).toHaveLength(1);
  });

  it("A can't add a second half, and nobody can add to a finished strip", async () => {
    const [a, b] = await pairUp();
    const s = await createStrip(a.id, poses());
    await expect(addPartnerPhotos(a.id, s.id, poses())).rejects.toThrow(/Waiting for your partner/);
    await addPartnerPhotos(b.id, s.id, poses());
    await expect(addPartnerPhotos(b.id, s.id, poses())).rejects.toThrow(/already finished/);
  });

  it("only one waiting session at a time", async () => {
    const [a, b] = await pairUp();
    await createStrip(a.id, poses());
    await expect(createStrip(b.id, poses())).rejects.toThrow(/already a session waiting/);
  });

  it("needs a partner before shooting", async () => {
    const a = await signUp();
    await expect(createStrip(a.id, poses())).rejects.toThrow(/Link up/);
    await createInvite(a.id);
    await expect(createStrip(a.id, poses())).rejects.toThrow(/hasn't joined/);
  });

  it("lets the starter pick 2 to 6 poses, and nothing outside that", async () => {
    const [a] = await pairUp();
    for (const count of [1, 7]) {
      const r = await stripsPost(req(a, "/api/strips", { method: "POST", body: poseForm(poses(50, count)) }), undefined);
      expect(r.status).toBe(400);
    }
    expect((await getOpenStrip(a.id))).toBeNull();
    const r = await stripsPost(req(a, "/api/strips", { method: "POST", body: poseForm(poses(50, 6)) }), undefined);
    expect(r.status).toBe(201);
    const strip = await r.json();
    expect(strip.poses).toBe(6);
    expect(strip.left.photoIds).toHaveLength(6);
    expect(strip.right.photoIds).toEqual([null, null, null, null, null, null]);
  });

  it("rejects a form with a gap in the pose numbers", async () => {
    const [a] = await pairUp();
    const fd = poseForm(poses(50, 2));
    fd.append("pose3", new Blob([new Uint8Array(makeJpeg())], { type: "image/jpeg" }), "pose3.jpg");
    const r = await stripsPost(req(a, "/api/strips", { method: "POST", body: fd }), undefined);
    expect(r.status).toBe(400);
  });

  it("partner must match the starter's pose count", async () => {
    const [a, b] = await pairUp();
    const s = await createStrip(a.id, poses(50, 2));
    expect(s.poses).toBe(2);
    expect((await getOpenStrip(b.id))!.poses).toBe(2);
    for (const count of [4, 3, 1]) {
      const r = await photosPost(req(b, `/api/strips/${s.id}/photos`, { method: "POST", body: poseForm(poses(90, count)) }), params(s.id));
      expect(r.status).toBe(400);
      expect((await r.json()).message).toMatch(/all 2 poses/);
    }
    expect((await getOpenStrip(b.id))!.status).toBe("waiting");
    const done = await addPartnerPhotos(b.id, s.id, poses(90, 2));
    expect(done.status).toBe("complete");
    expect(done.right.photoIds.every(Boolean)).toBe(true);
    expect(done.right.photoIds).toHaveLength(2);
  });

  it("defaults to four poses", async () => {
    const [a, b] = await pairUp();
    const s = await createStrip(a.id, poses());
    expect(s.poses).toBe(4);
    await expect(addPartnerPhotos(b.id, s.id, poses(90, 6))).rejects.toThrow(/all 4 poses/);
  });

  it("rejects files that aren't real JPEGs, even if they claim to be", async () => {
    const [a] = await pairUp();
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(500)]);
    const html = Buffer.from("<html><script>alert(1)</script></html>".padEnd(500, " "));
    for (const bad of [png, html]) {
      const imgs = poses();
      imgs[2] = bad;
      const r = await stripsPost(req(a, "/api/strips", { method: "POST", body: poseForm(imgs) }), undefined);
      expect(r.status).toBe(415);
    }
    expect(isJpeg(makeJpeg())).toBe(true);
  });

  it("rejects oversized photos", async () => {
    const [a] = await pairUp();
    const imgs = poses();
    imgs[0] = Buffer.concat([imgs[0], Buffer.alloc(5 * 1024 * 1024)]);
    const r = await stripsPost(req(a, "/api/strips", { method: "POST", body: poseForm(imgs) }), undefined);
    expect(r.status).toBe(413);
  });

  it("either person can edit the note", async () => {
    const [a, b] = await pairUp();
    const s = await createStrip(a.id, poses());
    await addPartnerPhotos(b.id, s.id, poses());
    await updateNote(a.id, s.id, "  first one!  ");
    const r = await stripPatch(req(b, `/api/strips/${s.id}`, { method: "PATCH", json: { note: "our first strip" } }), params(s.id));
    expect(r.status).toBe(200);
    expect((await r.json()).note).toBe("our first strip");
    await expect(updateNote(a.id, s.id, "x".repeat(281))).rejects.toThrow(/under 280/);
  });
});

describe("upload size cap without Content-Length", () => {
  beforeEach(async () => {
    await freshApp();
  });
  it("stops reading a streamed body past the cap", async () => {
    const [a] = await pairUp();
    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        if (sent++ > 25) c.close();
        else c.enqueue(chunk);
      },
    });
    const r = new Request("http://localhost:3000/api/strips", {
      method: "POST",
      body: stream,
      // @ts-expect-error duplex is needed for streamed bodies in Node
      duplex: "half",
      headers: { cookie: a.cookie, "x-halfway-csrf": "1", origin: "http://localhost:3000", "content-type": "multipart/form-data; boundary=x" },
    });
    const res = await stripsPost(r, undefined);
    expect(res.status).toBe(413);
    expect(sent).toBeLessThan(25);
  });
});
