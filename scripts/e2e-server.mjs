// Starts a throwaway server for the end-to-end test with its own empty data folder.
import fs from "node:fs";
import { spawn } from "node:child_process";

const dir = "e2e-data";
fs.rmSync(dir, { recursive: true, force: true });
const port = process.env.E2E_PORT || "3100";
const mode = process.env.E2E_MODE === "start" ? ["start", "-p", port] : ["dev", "-p", port];
const child = spawn("npx", ["next", ...mode], {
  stdio: "inherit",
  env: { ...process.env, DATA_DIR: dir, APP_URL: `http://localhost:${port}` },
});
process.on("SIGTERM", () => child.kill("SIGTERM"));
process.on("SIGINT", () => child.kill("SIGINT"));
child.on("exit", (code) => process.exit(code ?? 0));
