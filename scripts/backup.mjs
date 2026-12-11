// Makes a consistent backup of the database and photos while the app is running.
// Usage: npm run backup            -> ./backups/together-<timestamp>/
//        npm run backup -- /path   -> /path/together-<timestamp>/
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";

const dataDir = path.resolve(process.env.DATA_DIR || "data");
const root = path.resolve(process.argv[2] || "backups");
const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
const dest = path.join(root, `together-${stamp}`);

const dbFile = path.join(dataDir, "halfway.db");
if (!fs.existsSync(dbFile)) {
  console.error(`No database at ${dbFile}. Set DATA_DIR if your data lives elsewhere.`);
  process.exit(1);
}
fs.mkdirSync(dest, { recursive: true, mode: 0o700 });

// SQLite's online backup API: safe while the app is writing.
const db = new Database(dbFile, { readonly: true });
await db.backup(path.join(dest, "halfway.db"));
db.close();

const photos = path.join(dataDir, "photos");
if (fs.existsSync(photos)) fs.cpSync(photos, path.join(dest, "photos"), { recursive: true });
const secret = path.join(dataDir, ".auth-secret");
if (fs.existsSync(secret)) fs.copyFileSync(secret, path.join(dest, ".auth-secret"));

const count = fs.existsSync(photos) ? fs.readdirSync(photos, { recursive: true }).filter((f) => String(f).endsWith(".jpg")).length : 0;
console.log(`Backed up database and ${count} photos to ${dest}`);
