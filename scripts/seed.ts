/**
 * Demo data for trying Together locally:
 *   alex@example.com / together-demo  and  sam@example.com / together-demo
 * They're already paired and share one finished strip. Safe to run twice.
 * Don't run this on a real server.
 */
import jpeg from "jpeg-js";
import { getAuth, ready } from "../lib/auth";
import { q, closeDb } from "../lib/db";
import { createInvite, joinWithCode, getPairState } from "../lib/pairs";
import { addPartnerPhotos, createStrip, updateNote, getOpenStrip } from "../lib/strips";
import { dataDir, databaseUrl } from "../lib/config";

const PASSWORD = "together-demo";
const SIZE = 720;

/** A simple black-and-white "person" silhouette, posed a little differently each time. */
function poseImage(seed: number, pose: number): Buffer {
  const data = Buffer.alloc(SIZE * SIZE * 4);
  const headX = SIZE / 2 + Math.sin(pose * 1.7 + seed) * 120;
  const headY = 270 + Math.cos(pose * 2.3 + seed) * 40;
  const tilt = Math.sin(pose + seed) * 0.25;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      let v = 70 + (y / SIZE) * 90 + Math.sin((x + seed * 50) / 40) * 6; // backdrop
      const dh = Math.hypot(x - headX, y - headY);
      if (dh < 105) v = 215 - dh * 0.5; // head
      const bx = x - headX - (y - headY) * tilt;
      if (y > headY + 120 && Math.abs(bx) < 190 - (SIZE - y) * 0.15) v = 35; // shoulders
      if (pose === 2 && Math.hypot(x - headX - 170, y - headY + 20) < 50) v = 200; // waving hand
      const i = (y * SIZE + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = Math.max(0, Math.min(255, v));
      data[i + 3] = 255;
    }
  }
  return Buffer.from(jpeg.encode({ data, width: SIZE, height: SIZE }, 85).data);
}

async function user(name: string, email: string): Promise<string> {
  const existing = await q().get<{ id: string }>(`SELECT id FROM "user" WHERE email = ?`, [email]);
  if (existing) return existing.id;
  const res = await getAuth().api.signUpEmail({ body: { name, email, password: PASSWORD } });
  return res.user.id;
}

async function main() {
  await ready();
  const alex = await user("Alex", "alex@example.com");
  const sam = await user("Sam", "sam@example.com");
  if ((await getPairState(alex)).status !== "paired") {
    const inv = await createInvite(alex);
    if (inv.status === "waiting") await joinWithCode(sam, inv.code);
  }
  const { n } = (await q().get<{ n: number }>("SELECT COUNT(*)::int AS n FROM strips"))!;
  if (n === 0 && !(await getOpenStrip(alex))) {
    const s = await createStrip(alex, [0, 1, 2, 3].map((p) => poseImage(1, p)));
    await addPartnerPhotos(sam, s.id, [0, 1, 2, 3].map((p) => poseImage(4, p)));
    await updateNote(alex, s.id, "Our very first strip. Same pose, 600 km apart.");
  }
  await closeDb();
  console.log(`Demo ready in ${databaseUrl() ? "your Postgres database" : dataDir()}`);
  console.log(`  alex@example.com / ${PASSWORD}`);
  console.log(`  sam@example.com  / ${PASSWORD}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
