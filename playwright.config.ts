import { defineConfig } from "@playwright/test";
import fs from "node:fs";

const port = process.env.E2E_PORT || "3100";
// Use a locally installed Chrome if there is one, else Playwright's own Chromium.
const chrome = ["/usr/bin/google-chrome", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => fs.existsSync(p));

export default defineConfig({
  testDir: "e2e",
  timeout: 120_000,
  expect: { timeout: 15_000 },
  workers: 1,
  reporter: "list",
  use: {
    baseURL: `http://localhost:${port}`,
    viewport: { width: 390, height: 844 },
    launchOptions: {
      executablePath: process.env.CHROME_PATH || chrome,
      // A fake camera so the booth can be tested without a webcam.
      args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"],
    },
    permissions: ["camera"],
    screenshot: "only-on-failure",
  },
  webServer: {
    command: "node scripts/e2e-server.mjs",
    url: `http://localhost:${port}/login`,
    timeout: 180_000,
    reuseExistingServer: false,
  },
});
