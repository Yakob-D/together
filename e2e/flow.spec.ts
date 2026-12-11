import { test, expect, type Page, type Browser } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const shots = process.env.E2E_SCREENSHOTS; // folder to save screenshots in, optional
async function snap(page: Page, name: string) {
  if (shots) {
    fs.mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true });
  }
}

async function newUser(browser: Browser, name: string, email: string) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto("/signup");
  await page.getByLabel("Your first name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct-horse-battery");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.waitForURL("**/home");
  return page;
}

async function shootPoses(page: Page, count: number, retakeSecond = false) {
  for (let i = 0; i < count; i++) {
    const shutter = page.getByRole("button", { name: `Take pose ${i + 1}` });
    await expect(shutter).toBeEnabled();
    await shutter.click();
    await expect(page.getByRole("button", { name: "Retake", exact: true })).toBeVisible({ timeout: 10_000 });
    if (retakeSecond && i === 1) {
      await page.getByRole("button", { name: "Retake", exact: true }).click();
      await page.getByRole("button", { name: `Take pose ${i + 1}` }).click();
      await expect(page.getByRole("button", { name: "Retake", exact: true })).toBeVisible({ timeout: 10_000 });
    }
    await page.getByRole("button", { name: /^Keep/ }).click();
  }
  await expect(page.getByText("Looking good.")).toBeVisible();
}

test("two people pair, shoot, keep, edit and delete a strip", async ({ browser }) => {
  const stamp = Date.now();
  // Landing page
  const anon = await (await browser.newContext()).newPage();
  await anon.goto("/");
  await expect(anon.getByRole("heading", { name: /Two places/ })).toBeVisible();
  await snap(anon, "01-landing");
  await anon.setViewportSize({ width: 1280, height: 800 });
  await snap(anon, "01b-landing-desktop");

  // 1. Sign up both people
  const a = await newUser(browser, "Alex", `alex${stamp}@example.com`);
  await expect(a.getByText("Find your person.")).toBeVisible();
  await snap(a, "02-pair-setup");
  const b = await newUser(browser, "Sam", `sam${stamp}@example.com`);

  // 2. Pair with an invite code
  await a.getByRole("button", { name: "Make an invite code" }).click();
  await expect(a.getByText("Send them this code.")).toBeVisible();
  await snap(a, "03-invite-code");
  const code = (await a.locator("p.select-all").innerText()).trim();
  expect(code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);

  await b.getByPlaceholder("ABCD-EFGH").fill("ZZZZ-ZZZZ");
  await b.getByRole("button", { name: "Link up" }).click();
  await expect(b.getByText(/isn't valid or has expired/)).toBeVisible();
  await b.getByPlaceholder("ABCD-EFGH").fill(code.toLowerCase());
  await b.getByRole("button", { name: "Link up" }).click();
  await expect(b.getByRole("heading", { name: /Sam\s*&\s*Alex/ })).toBeVisible();
  // A's waiting page notices on its own
  await expect(a.getByRole("heading", { name: /Alex\s*&\s*Sam/ })).toBeVisible({ timeout: 15_000 });
  await expect(a.getByText("No strips yet.")).toBeVisible();
  await snap(a, "04-paired-home");

  // 3. A picks three poses (instead of the default four), shoots them (retaking pose 2) and saves
  await a.getByRole("link", { name: "Step into the booth" }).click();
  await a.waitForURL("**/booth");
  await expect(a.getByRole("button", { name: "Take pose 1" })).toBeEnabled({ timeout: 20_000 });
  await expect(a.getByRole("radio", { name: "4 poses" })).toHaveAttribute("aria-checked", "true");
  await expect(a.getByText("Pose 1 of 4")).toBeVisible();
  await a.getByRole("radio", { name: "3 poses" }).click();
  await expect(a.getByRole("radio", { name: "3 poses" })).toHaveAttribute("aria-checked", "true");
  await expect(a.getByText("Pose 1 of 3")).toBeVisible();
  await snap(a, "05-booth-live");
  await shootPoses(a, 3, true);
  // The picker locks once shooting has started
  await expect(a.getByRole("radiogroup")).toHaveCount(0);
  await snap(a, "06-booth-review");
  await a.getByRole("button", { name: "Save & send to Sam" }).click();
  await a.waitForURL(/\/strips\/[0-9a-f-]{36}$/);
  await expect(a.getByRole("heading", { name: "Sent. Now we wait." })).toBeVisible();
  const stripId = a.url().split("/").pop()!;
  await expect(a.locator("canvas")).toBeVisible();
  await snap(a, "07-strip-waiting");

  // A can't start a second session while one is waiting
  await a.goto("/booth");
  await a.waitForURL("**/home");
  await expect(a.getByText("Your three are in.")).toBeVisible();

  // 4. B sees the waiting session and shoots with the ghost guide
  await b.reload();
  await expect(b.getByText("Alex left you three poses.")).toBeVisible();
  await snap(b, "08-b-your-turn");
  await b.getByRole("link", { name: "Take your three" }).click();
  await b.waitForURL(`**/booth/${stripId}`);
  await expect(b.getByRole("button", { name: "Guide on" })).toBeVisible();
  await expect(b.getByRole("button", { name: "Take pose 1" })).toBeEnabled({ timeout: 20_000 });
  // B matches A's count and gets no picker
  await expect(b.getByText("Pose 1 of 3")).toBeVisible();
  await expect(b.getByRole("radiogroup")).toHaveCount(0);
  await snap(b, "09-b-booth-ghost");
  await shootPoses(b, 3);
  await b.getByRole("button", { name: "Save & finish the strip" }).click();
  await b.waitForURL(`**/strips/${stripId}?fresh=1`);
  await expect(b.getByRole("heading", { name: "It's a strip!" })).toBeVisible();
  const download = b.getByRole("button", { name: "Download strip" });
  await expect(download).toBeEnabled();
  await snap(b, "10-strip-complete");

  // Download works and is a real JPEG
  const [dl] = await Promise.all([b.waitForEvent("download"), download.click()]);
  expect(dl.suggestedFilename()).toMatch(/^together-\d{4}-\d{2}-\d{2}\.jpg$/);
  const file = await dl.path();
  const bytes = fs.readFileSync(file!);
  expect(bytes.subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  expect(bytes.length).toBeGreaterThan(50_000);

  // 5. B edits the note
  await b.getByLabel("Memory note").fill("First strip from two cities");
  await b.getByRole("button", { name: "Save note" }).click();
  await expect(b.getByRole("button", { name: "Saved ✓" })).toBeVisible();

  // 6. A sees it in Memories, with the note, and can edit it too
  await a.goto("/memories");
  await expect(a.getByText("1 strip")).toBeVisible();
  await expect(a.getByText("First strip from two cities")).toBeVisible();
  await snap(a, "11-memories");
  await a.getByText("First strip from two cities").click();
  await a.waitForURL(`**/strips/${stripId}`);
  await expect(a.getByLabel("Memory note")).toHaveValue("First strip from two cities");
  await a.getByLabel("Memory note").fill("First strip from two cities ♥");
  await a.getByRole("button", { name: "Save note" }).click();
  await expect(a.getByRole("button", { name: "Saved ✓" })).toBeVisible();

  // The finished strip has three rows on each side
  const shape = await a.evaluate(async (id) => {
    const r = await (await fetch(`/api/strips/${id}`)).json();
    return [r.poses, r.left.photoIds.length, r.right.photoIds.filter(Boolean).length];
  }, stripId);
  expect(shape).toEqual([3, 3, 3]);

  // 7. An outsider gets nothing
  const eve = await newUser(browser, "Eve", `eve${stamp}@example.com`);
  await eve.goto(`/strips/${stripId}`);
  await expect(eve.getByRole("heading", { name: "Nothing here." })).toBeVisible();
  const photoId = await a.evaluate(async (id) => {
    const r = await fetch(`/api/strips/${id}`);
    return (await r.json()).left.photoIds[0];
  }, stripId);
  const eveStatus = await eve.evaluate(async (pid) => (await fetch(`/api/photos/${pid}`)).status, photoId);
  expect(eveStatus).toBe(404);
  const anonStatus = await anon.evaluate(async (pid) => (await fetch(`/api/photos/${pid}`)).status, photoId);
  expect(anonStatus).toBe(401);
  const eveDelete = await eve.evaluate(
    async (id) => (await fetch(`/api/strips/${id}`, { method: "DELETE", headers: { "x-halfway-csrf": "1" } })).status,
    stripId,
  );
  expect(eveDelete).toBe(404);

  // 8. A deletes the strip, after confirming
  await a.getByRole("button", { name: "Delete this strip" }).click();
  await expect(a.getByRole("heading", { name: "Delete for both of you?" })).toBeVisible();
  await snap(a, "12-delete-dialog");
  await a.getByRole("button", { name: "Keep it" }).click();
  await expect(a.getByRole("heading", { name: "Delete for both of you?" })).toBeHidden();
  await a.getByRole("button", { name: "Delete this strip" }).click();
  await a.getByRole("button", { name: "Delete forever" }).click();
  await a.waitForURL("**/memories");
  await expect(a.getByText("The wall is empty.")).toBeVisible();
  await snap(a, "13-memories-empty");

  // Gone for B too, photos included
  await b.goto("/memories");
  await expect(b.getByText("The wall is empty.")).toBeVisible();
  const bPhoto = await b.evaluate(async (pid) => (await fetch(`/api/photos/${pid}`)).status, photoId);
  expect(bPhoto).toBe(404);
  const jpgs = fs.readdirSync("e2e-data/photos", { recursive: true }).filter((f) => String(f).endsWith(".jpg"));
  expect(jpgs).toEqual([]);
});

test("signed-out visitors are sent to log in", async ({ page }) => {
  await page.goto("/memories");
  await page.waitForURL("**/login");
  await expect(page.getByRole("heading", { name: "Welcome back." })).toBeVisible();
});
