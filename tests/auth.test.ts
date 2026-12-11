import { beforeEach, describe, expect, it } from "vitest";
import { freshApp, signUp, req, ORIGIN } from "./helpers";
import { getAuth } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { GET as pairGet } from "@/app/api/pair/route";
import { POST as authPost } from "@/app/api/auth/[...all]/route";

function authRequest(path: string, body: unknown, ip = "203.0.113.7") {
  return new Request(`${ORIGIN}/api/auth${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, "x-forwarded-for": ip },
    body: JSON.stringify(body),
  });
}

describe("auth", () => {
  beforeEach(async () => {
    await freshApp();
  });

  it("signs up, stores only a password hash, and sets a secure session cookie", async () => {
    const res = await authPost(authRequest("/sign-up/email", { email: "a@example.com", password: "correct-horse-battery", name: "A" }));
    expect(res.status).toBe(200);
    const cookie = res.headers.getSetCookie().find((c) => c.includes("session_token"))!;
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
    const row = getDb().prepare("SELECT password FROM account WHERE providerId = 'credential'").get() as { password: string };
    expect(row.password).not.toContain("correct-horse-battery");
    expect(row.password.length).toBeGreaterThan(40);
  });

  it("logs in with the right password and rejects the wrong one", async () => {
    await authPost(authRequest("/sign-up/email", { email: "b@example.com", password: "correct-horse-battery", name: "B" }));
    const bad = await authPost(authRequest("/sign-in/email", { email: "b@example.com", password: "nope-nope-nope" }, "198.51.100.1"));
    expect(bad.status).toBe(401);
    const good = await authPost(authRequest("/sign-in/email", { email: "b@example.com", password: "correct-horse-battery" }, "198.51.100.2"));
    expect(good.status).toBe(200);
  });

  it("rejects short passwords", async () => {
    const res = await authPost(authRequest("/sign-up/email", { email: "c@example.com", password: "short", name: "C" }));
    expect(res.status).toBe(400);
  });

  it("rate limits repeated login attempts", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) {
      const r = await authPost(authRequest("/sign-in/email", { email: "x@example.com", password: "whatever-123" }, "192.0.2.50"));
      statuses.push(r.status);
    }
    expect(statuses.slice(0, 5).every((s) => s === 401)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });

  it("rate limits sign-ups", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) {
      const r = await authPost(authRequest("/sign-up/email", { email: `s${i}@example.com`, password: "correct-horse-battery", name: "S" }, "192.0.2.60"));
      statuses.push(r.status);
    }
    expect(statuses.at(-1)).toBe(429);
  });

  it("refuses API calls without a session", async () => {
    const res = await pairGet(req(null, "/api/pair"), undefined);
    expect(res.status).toBe(401);
  });

  it("refuses a sign-in posted from another site", async () => {
    const r = await authPost(
      new Request(`${ORIGIN}/api/auth/sign-in/email`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://evil.example", cookie: "x=1", "x-forwarded-for": "192.0.2.70" },
        body: JSON.stringify({ email: "a@example.com", password: "correct-horse-battery" }),
      }),
    );
    expect(r.status).toBe(403);
  });

  it("session lookup returns the signed-up user", async () => {
    const u = await signUp("Dana");
    const s = await getAuth().api.getSession({ headers: new Headers({ cookie: u.cookie }) });
    expect(s?.user.id).toBe(u.id);
  });
});

describe("names", () => {
  beforeEach(async () => {
    await freshApp();
  });
  it("trims and caps display names, and rejects blank ones", async () => {
    const long = await authPost(authRequest("/sign-up/email", { email: "l@example.com", password: "correct-horse-battery", name: "  " + "x".repeat(200) }, "203.0.113.90"));
    expect(long.status).toBe(200);
    expect(((await long.json()).user.name as string).length).toBe(40);
    const blank = await authPost(authRequest("/sign-up/email", { email: "b2@example.com", password: "correct-horse-battery", name: "   " }, "203.0.113.91"));
    expect(blank.status).toBe(400);
  });
});
