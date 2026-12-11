// Backs up the database and photos of a local or self-hosted Together.
// Usage: npm run backup            -> ./backups/together-<timestamp>/
//        npm run backup -- /path   -> /path/together-<timestamp>/
//
// - Built-in database (no DATABASE_URL): stop the app first, then run this.
//   It copies DATA_DIR (database folder, photos and auth secret).
// - Postgres (DATABASE_URL set): runs pg_dump, and copies the photos folder if
//   photos are on disk. Photos in Vercel Blob and Neon databases have their own
//   backups in those services (see README).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const dataDir = path.resolve(process.env.DATA_DIR || "data");
const root = path.resolve(process.argv[2] || "backups");
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const dest = path.join(root, `together-${stamp}`);
const dbUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL;

fs.mkdirSync(dest, { recursive: true, mode: 0o700 });

if (dbUrl) {
  const out = path.join(dest, "database.sql");
  try {
    execFileSync("pg_dump", ["--no-owner", "--file", out, dbUrl], { stdio: "inherit" });
  } catch {
    console.error("pg_dump failed. Install the PostgreSQL client tools (pg_dump) and try again.");
    process.exit(1);
  }
} else {
  const pg = path.join(dataDir, "pg");
  if (!fs.existsSync(pg)) {
    console.error(`No database at ${pg}. Set DATA_DIR if your data lives elsewhere.`);
    process.exit(1);
  }
  if (fs.existsSync(path.join(pg, "postmaster.pid"))) {
    console.warn("Note: if the app is running, stop it first so the copy is consistent.");
  }
  fs.cpSync(pg, path.join(dest, "pg"), { recursive: true });
}

const photos = path.join(dataDir, "photos");
if (fs.existsSync(photos)) fs.cpSync(photos, path.join(dest, "photos"), { recursive: true });
const secret = path.join(dataDir, ".auth-secret");
if (fs.existsSync(secret)) fs.copyFileSync(secret, path.join(dest, ".auth-secret"));

const count = fs.existsSync(photos) ? fs.readdirSync(photos, { recursive: true }).filter((f) => String(f).endsWith(".jpg")).length : 0;
console.log(`Backed up the database and ${count} photo files to ${dest}`);
