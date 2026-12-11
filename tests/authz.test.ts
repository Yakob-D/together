import { beforeEach, describe, expect, it } from "vitest";
import { freshApp, signUp, req, poses, poseForm, params } from "./helpers";
import { pairUp } from "./strips.test";
import { createStrip, addPartnerPhotos, getStrip, deleteStrip, updateNote, getPhotoKeyForUser } from "@/lib/strips";
import { GET as stripGet, PATCH as stripPatch, DELETE as stripDelete } from "@/app/api/strips/[id]/route";
import { POST as photosPost } from "@/app/api/strips/[id]/photos/route";
import { GET as photoGet } from "@/app/api/photos/[id]/route";
import { GET as stripsGet } from "@/app/api/strips/route";

describe("authorization: other people get nothing", () => {
  beforeEach(async () => {
    await freshApp();
  });

  async function setup() {
    const [a, b] = await pairUp();
    const [x, y] = await pairUp(); // another couple
    const loner = await signUp("Loner");
    const s = await createStrip(a.id, poses());
    const done = await addPartnerPhotos(b.id, s.id, poses());
    const photoId = done.left.photoIds[0]!;
    return { a, b, x, y, loner, s, photoId };
  }

  it("members can read their strip and photos", async () => {
    const { a, b, s, photoId } = await setup();
    expect((await stripGet(req(a, `/api/strips/${s.id}`), params(s.id))).status).toBe(200);
    const img = await photoGet(req(b, `/api/photos/${photoId}`), params(photoId));
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/jpeg");
    expect(img.headers.get("cache-control")).toContain("private");
  });

  it("another pair and unpaired users get 404 on every strip route", async () => {
    const { x, loner, s, photoId } = await setup();
    for (const u of [x, loner]) {
      expect((await stripGet(req(u, `/api/strips/${s.id}`), params(s.id))).status).toBe(404);
      expect((await stripPatch(req(u, `/api/strips/${s.id}`, { method: "PATCH", json: { note: "hi" } }), params(s.id))).status).toBe(404);
      expect((await stripDelete(req(u, `/api/strips/${s.id}`, { method: "DELETE" }), params(s.id))).status).toBe(404);
      expect((await photoGet(req(u, `/api/photos/${photoId}`), params(photoId))).status).toBe(404);
      expect(
        (await photosPost(req(u, `/api/strips/${s.id}/photos`, { method: "POST", body: poseForm(poses()) }), params(s.id))).status,
      ).toBe(404);
      const list = await (await stripsGet(req(u, "/api/strips"), undefined)).json();
      expect(list.memories).toEqual([]);
    }
  });

  it("another pair can't join a waiting session either", async () => {
    const [a] = await pairUp();
    const [x] = await pairUp();
    const s = await createStrip(a.id, poses());
    await expect(addPartnerPhotos(x.id, s.id, poses())).rejects.toThrow(/couldn't find/);
  });

  it("the library functions refuse outsiders too", async () => {
    const { x, s, photoId } = await setup();
    await expect(getStrip(x.id, s.id)).rejects.toThrow(/couldn't find/);
    await expect(updateNote(x.id, s.id, "mine now")).rejects.toThrow(/couldn't find/);
    await expect(deleteStrip(x.id, s.id)).rejects.toThrow(/couldn't find/);
    await expect(getPhotoKeyForUser(x.id, photoId)).rejects.toThrow(/couldn't find/);
  });

  it("signed-out requests get 401", async () => {
    const { s, photoId } = await setup();
    expect((await stripGet(req(null, `/api/strips/${s.id}`), params(s.id))).status).toBe(401);
    expect((await photoGet(req(null, `/api/photos/${photoId}`), params(photoId))).status).toBe(401);
  });

  it("forged cookies get 401", async () => {
    const { s } = await setup();
    const fake = { id: "x", email: "x", cookie: "better-auth.session_token=forged.value" };
    expect((await stripGet(req(fake, `/api/strips/${s.id}`), params(s.id))).status).toBe(401);
  });

  it("writes need the CSRF header and our own origin", async () => {
    const { a, s } = await setup();
    const noHeader = await stripDelete(req(a, `/api/strips/${s.id}`, { method: "DELETE", csrf: false }), params(s.id));
    expect(noHeader.status).toBe(403);
    const evil = await stripDelete(req(a, `/api/strips/${s.id}`, { method: "DELETE", origin: "https://evil.example" }), params(s.id));
    expect(evil.status).toBe(403);
    const noOrigin = await stripPatch(req(a, `/api/strips/${s.id}`, { method: "PATCH", origin: null, json: { note: "x" } }), params(s.id));
    expect(noOrigin.status).toBe(403);
    expect((await getStrip(a.id, s.id)).id).toBe(s.id);
  });
});
