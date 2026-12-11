import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import jpeg from "jpeg-js";
import { closeDb } from "@/lib/db";
import { getAuth, ready, resetAuth } from "@/lib/auth";

export const ORIGIN = "http://localhost:3000";

/** Fresh data folder + database for each test. */
export async function freshApp(): Promise<string> {
  closeDb();
  resetAuth();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "halfway-test-"));
  process.env.DATA_DIR = dir;
  process.env.APP_URL = ORIGIN;
  process.env.BETTER_AUTH_SECRET = "test-secret-test-secret-test-secret-123";
  await ready();
  return dir;
}

export type TestUser = { id: string; email: string; cookie: string };

let n = 0;
export async function signUp(name = "User"): Promise<TestUser> {
  const email = `user${++n}-${Date.now()}@example.com`;
  const res = await getAuth().api.signUpEmail({
    body: { email, password: "correct-horse-battery", name },
    returnHeaders: true,
  });
  const setCookie = res.headers.getSetCookie();
  const cookie = setCookie.map((c) => c.split(";")[0]).join("; ");
  return { id: res.response.user.id, email, cookie };
}

/** A real (tiny) JPEG with a flat grey value. */
export function makeJpeg(shade = 128, size = 32): Buffer {
  const data = Buffer.alloc(size * size * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i + 1] = data[i + 2] = shade;
    data[i + 3] = 255;
  }
  return Buffer.from(jpeg.encode({ data, width: size, height: size }, 80).data);
}

export function poses(shadeBase = 50, count = 4): Buffer[] {
  return Array.from({ length: count }, (_, i) => makeJpeg(shadeBase + i * 30));
}

type Init = { method?: string; body?: BodyInit; json?: unknown; csrf?: boolean; origin?: string | null; headers?: Record<string, string> };

/** Builds a browser-like request with session cookie + CSRF header. */
export function req(user: TestUser | null, url: string, init: Init = {}): Request {
  const headers = new Headers(init.headers);
  if (user) headers.set("cookie", user.cookie);
  const method = init.method ?? "GET";
  if (method !== "GET") {
    if (init.csrf !== false) headers.set("x-halfway-csrf", "1");
    if (init.origin !== null) headers.set("origin", init.origin ?? ORIGIN);
    headers.set("sec-fetch-site", "same-origin");
  }
  let body = init.body;
  if (init.json !== undefined) {
    body = JSON.stringify(init.json);
    headers.set("content-type", "application/json");
  }
  return new Request(ORIGIN + url, { method, headers, body });
}

export function poseForm(images: Buffer[]): FormData {
  const fd = new FormData();
  images.forEach((img, i) => fd.append(`pose${i}`, new Blob([new Uint8Array(img)], { type: "image/jpeg" }), `pose${i}.jpg`));
  return fd;
}

export const params = (id: string) => ({ params: Promise.resolve({ id }) });
