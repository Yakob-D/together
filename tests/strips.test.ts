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
  const inv = createInvite(a.id);
  if (inv.status !== "waiting") throw new Error();
  joinWithCode(b.id, inv.code);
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

    const open = getOpenStrip(b.id)!;
    expect(open.id).toBe(strip.id);
    expect(open.myTurn).toBe(true);
    expect(getOpenStrip(a.id)!.myTurn).toBe(false);

    const r2 = await photosPost(req(b, `/api/strips/${strip.id}/photos`, { method: "POST", body: poseForm(poses(90)) }), params(strip.id));
    expect(r2.status).toBe(201);
    const done = await r2.json();
    expect(done.status).toBe("complete");
    expect(done.completedAt).toBeTypeOf("number");
    expect(done.right.member.id).toBe(b.id);
    expect(done.right.photoIds.every(Boolean)).toBe(true);
    expect(getOpenStrip(a.id)).toBeNull();
    expect(listMemories(a.id).map((s) => s.id)).toEqual([strip.id]);
    const list = await (await stripsGet(req(b, "/api/strips"), undefined)).json();
    expect(list.memories).toHaveLength(1);
  });

  it("A can't add a second half, and nobody can add to a finished strip", async () => {
    const [a, b] = await pairUp();
    const s = createStrip(a.id, poses());
    expect(() => addPartnerPhotos(a.id, s.id, poses())).toThrow(/Waiting for your partner/);
    addPartnerPhotos(b.id, s.id, poses());
    expect(() => addPartnerPhotos(b.id, s.id, poses())).toThrow(/already finished/);
  });

  it("only one waiting session at a time", async () => {
    const [a, b] = await pairUp();
    createStrip(a.id, poses());
    expect(() => createStrip(b.id, poses())).toThrow(/already a session waiting/);
  });

  it("needs a partner before shooting", async () => {
    const a = await signUp();
    expect(() => createStrip(a.id, poses())).toThrow(/Link up/);
    createInvite(a.id);
    expect(() => createStrip(a.id, poses())).toThrow(/hasn't joined/);
  });

  it("needs all four poses", async () => {
    const [a] = await pairUp();
    const r = await stripsPost(req(a, "/api/strips", { method: "POST", body: poseForm(poses().slice(0, 3)) }), undefined);
    expect(r.status).toBe(400);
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
    const s = createStrip(a.id, poses());
    addPartnerPhotos(b.id, s.id, poses());
    updateNote(a.id, s.id, "  first one!  ");
    const r = await stripPatch(req(b, `/api/strips/${s.id}`, { method: "PATCH", json: { note: "our first strip" } }), params(s.id));
    expect(r.status).toBe(200);
    expect((await r.json()).note).toBe("our first strip");
    expect(() => updateNote(a.id, s.id, "x".repeat(281))).toThrow(/under 280/);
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
