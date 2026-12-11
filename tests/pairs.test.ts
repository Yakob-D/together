import { beforeEach, describe, expect, it } from "vitest";
import { freshApp, signUp, req } from "./helpers";
import { createInvite, joinWithCode, getPairState, cancelInvite, normalizeCode } from "@/lib/pairs";
import { INVITE_TTL_MS } from "@/lib/config";
import { POST as joinPost } from "@/app/api/pair/join/route";
import { POST as pairPost } from "@/app/api/pair/route";

describe("pair linking", () => {
  beforeEach(async () => {
    await freshApp();
  });

  it("links two people with an invite code", async () => {
    const a = await signUp("A");
    const b = await signUp("B");
    const invite = await createInvite(a.id);
    expect(invite.status).toBe("waiting");
    if (invite.status !== "waiting") return;
    expect(invite.code).toMatch(/^[A-Z2-9]{8}$/);
    const joined = await joinWithCode(b.id, invite.code.slice(0, 4).toLowerCase() + "-" + invite.code.slice(4));
    expect(joined.status).toBe("paired");
    const aState = await getPairState(a.id);
    expect(aState.status === "paired" && aState.partner.id).toBe(b.id);
  });

  it("creating an invite twice returns the same code", async () => {
    const a = await signUp();
    const one = await createInvite(a.id);
    const two = await createInvite(a.id);
    expect(one).toEqual(two);
  });

  it("won't let you use your own code", async () => {
    const a = await signUp();
    const inv = await createInvite(a.id);
    if (inv.status !== "waiting") throw new Error();
    await expect(joinWithCode(a.id, inv.code)).rejects.toThrow(/your own code/);
  });

  it("rejects unknown and expired codes", async () => {
    const a = await signUp();
    const b = await signUp();
    await expect(joinWithCode(b.id, "ABCDEFGH")).rejects.toThrow(/isn't valid/);
    const t0 = Date.now();
    const inv = await createInvite(a.id, t0);
    if (inv.status !== "waiting") throw new Error();
    await expect(joinWithCode(b.id, inv.code, t0 + INVITE_TTL_MS + 1)).rejects.toThrow(/isn't valid/);
  });

  it("a pair is only two people: a third person can't join, and paired people can't join others", async () => {
    const a = await signUp();
    const b = await signUp();
    const c = await signUp();
    const inv = await createInvite(a.id);
    if (inv.status !== "waiting") throw new Error();
    await joinWithCode(b.id, inv.code);
    await expect(joinWithCode(c.id, inv.code)).rejects.toThrow(/isn't valid/);
    const cInv = await createInvite(c.id);
    if (cInv.status !== "waiting") throw new Error();
    await expect(joinWithCode(a.id, cInv.code)).rejects.toThrow(/already linked/);
  });

  it("joining someone else's code drops your own unused invite", async () => {
    const a = await signUp();
    const b = await signUp();
    const bInv = await createInvite(b.id);
    const aInv = await createInvite(a.id);
    if (aInv.status !== "waiting" || bInv.status !== "waiting") throw new Error();
    await joinWithCode(b.id, aInv.code);
    const c = await signUp();
    await expect(joinWithCode(c.id, bInv.code)).rejects.toThrow(/isn't valid/);
  });

  it("can cancel an unused invite", async () => {
    const a = await signUp();
    await createInvite(a.id);
    await cancelInvite(a.id);
    expect((await getPairState(a.id)).status).toBe("none");
  });

  it("normalizes codes", () => {
    expect(normalizeCode(" abcd-efgh ")).toBe("ABCDEFGH");
  });

  it("rate limits code guessing on the join route", async () => {
    const a = await signUp();
    const statuses: number[] = [];
    for (let i = 0; i < 12; i++) {
      const r = await joinPost(req(a, "/api/pair/join", { method: "POST", json: { code: "ZZZZZZZZ" } }), undefined);
      statuses.push(r.status);
    }
    expect(statuses.slice(0, 10).every((s) => s === 404)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });

  it("the invite route needs the CSRF header", async () => {
    const a = await signUp();
    const r = await pairPost(req(a, "/api/pair", { method: "POST", csrf: false }), undefined);
    expect(r.status).toBe(403);
  });
});
