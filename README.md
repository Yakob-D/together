# Together: a photo booth for two

Together is a private photo booth for two people in different places. You take a set of poses (two to six, four by default). Later, your person takes the same number, with yours shown faintly over their camera as a guide. Together puts you in the same frame, as if you were in one booth, on a black-and-white film strip that only the two of you can see.

Built with Next.js 16 (App Router), Tailwind CSS 4, TypeScript, Postgres and Better Auth. It runs on **Vercel** (with a Neon Postgres database and a private Vercel Blob store) or on **your own computer or server**, where it needs nothing extra: a built-in Postgres (PGlite) and a photo folder live in `./data`.

## Run it locally

You need Node.js 20.9 or newer (22 LTS recommended).

```bash
npm install
npm run dev
```

Open http://localhost:3000. There's nothing to configure: the database, the photo folder and the session secret are created on first run inside `./data`.

**Try it with demo accounts** (optional):

```bash
npm run seed
```

This makes `alex@example.com` and `sam@example.com` (both with password `together-demo`), already paired, with one finished strip. Log in as one in a normal window and the other in a private window to play both sides. Don't run the seed on a real server.

**Test the camera on your phone over Wi-Fi.** Browsers only allow the camera on `https://` or `localhost`. Use `npm run dev:https` (Next.js makes a self-signed certificate), open `https://<your-computer's-IP>:3000` on the phone, accept the certificate warning, and set `TRUSTED_ORIGINS=https://<your-computer's-IP>:3000` in `.env.local` so logins from that address are accepted.

## How it works

1. **Sign up** with a first name, email and password.
2. **Pair up.** One person taps *Make an invite code* and sends the 8-character code (valid 48 hours). The other enters it. Each person belongs to exactly one pair.
3. **Shoot.** Person A opens the booth, picks how many poses the strip has (2 to 6, 4 is preselected; the choice locks once the first photo is taken), takes them (3-second countdown, retake any pose) and saves.
4. **Your turn.** Person B sees the waiting session on their home screen, opens the booth with A's poses as a faint guide (it can be turned off) and takes the same number of poses. There's no picker for B: the count is A's choice.
5. **The strip.** When both halves are in, the strip is finished: one frame per pose, with A on the left and B on the right in the same frame (no gap between you, a soft blend where the photos meet, brightness and contrast matched, one shared vignette and grain), black and white, with the date and an optional note at the bottom. *Download strip* saves it as a JPEG.
6. **Memories** lists every finished strip. Either person can edit the note or delete a strip (after a confirmation). Deleting removes it for both, permanently, files included.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server on http://localhost:3000 |
| `npm run dev:https` | Same, over https with a self-signed certificate (for phones on your network) |
| `npm run build` / `npm start` | Production build and server |
| `npm run seed` | Demo accounts and one strip |
| `npm run backup` | Consistent backup of the database and photos (see below) |
| `npm test` | Unit and integration tests (Vitest, on the built-in Postgres) |
| `TEST_DATABASE_URL=postgres://… npm run test:pg` | The same tests against a real Postgres server (use an empty, throwaway database: tests wipe it) |
| `npm run test:e2e` | Browser test of the whole two-person flow (Playwright, fake camera) |
| `npm run typecheck` / `npm run lint` | TypeScript and ESLint |
| `npm run check` | Typecheck, lint and tests together |

The end-to-end test uses a locally installed Google Chrome if it finds one, else run `npx playwright install chromium` once.

## Configuration

Every setting has a working default; see `.env.example`. Copy it to `.env.local` (development) or `.env` / your service's environment (production) to change anything.

| Variable | Default | Meaning |
| --- | --- | --- |
| `APP_URL` | `http://localhost:3000` | The exact address people use. **Set this in production** (`https://booth.example.com`). Logins from other origins are refused. |
| `TRUSTED_ORIGINS` | empty | Extra allowed origins, comma separated |
| `DATA_DIR` | `./data` | Where the built-in database and photos live (when the two settings below aren't used) |
| `DATABASE_URL` | empty | A Postgres connection string. If set, it's used instead of the built-in database. The Neon integration on Vercel sets it for you. |
| `BLOB_STORE_ID` / `BLOB_READ_WRITE_TOKEN` | empty | Set by Vercel when a Blob store is connected. Then photos go to that (private) store instead of `DATA_DIR/photos`. |
| `BETTER_AUTH_SECRET` | generated | Session signing secret. If unset, a random one is created in `DATA_DIR/.auth-secret`. **Required on Vercel.** |
| `IP_HEADERS` | `x-forwarded-for` | Header with the real client IP, for rate limiting behind a proxy |

## Where your data lives

**On Vercel:** accounts, sessions, pairs, strips and notes are in your Neon Postgres database. Photos are in your private Vercel Blob store under `photos/`. Neither is public.

**Locally or on your own server** (no `DATABASE_URL`, no Blob store), everything is in `DATA_DIR` (default `./data`):

```
data/
├── pg/               built-in Postgres (PGlite): accounts, password hashes, sessions, pairs, strips, notes
├── .auth-secret      session signing secret (only if BETTER_AUTH_SECRET isn't set)
└── photos/
    └── 3f/3f2c…-….jpg  one file per pose, names are random and made by the server
```

Photos are never in `public/` and have no public URL, wherever they're stored. The only way to get one is `GET /api/photos/<id>`, which checks that you are logged in and belong to the pair that owns it. Anyone else gets a 404.

## Back up and restore

**On Vercel:** Neon keeps point-in-time restore history for your database (see your Neon project's settings for how far back), and Blob files stay until deleted. For your own copy, run `DATABASE_URL=<your Neon URL> npm run backup` (needs `pg_dump`); it saves the database as SQL.

**Locally or on your own server:**

```bash
npm run backup                     # writes ./backups/together-<date>/
npm run backup -- /mnt/backup-disk # or anywhere else
```

With the built-in database, **stop the app first**, then run it: it copies the database folder, photos and secret. With `DATABASE_URL` it runs `pg_dump` instead, so the app can keep running. To keep copies off the server, sync that folder somewhere else, for example nightly with cron:

```cron
15 3 * * * cd /srv/together && DATA_DIR=/srv/together/data npm run backup -- /srv/backups && rclone sync /srv/backups remote:together-backups
```

Backups contain private photos and password hashes, so keep them somewhere private (an encrypted disk, or `rclone` with an encrypted remote).

**Restore:** stop the app, replace the contents of `DATA_DIR` with a backup folder's contents (`pg/`, `photos/`, `.auth-secret`), start the app. For a `pg_dump` backup, load `database.sql` into an empty database with `psql`.

## Deploy on Vercel

Vercel's servers can't keep files, so on Vercel the app uses a Postgres database and a Blob store instead of `./data`. Both have free tiers that easily cover two people. In your Vercel project:

1. **Add the database.** In the project's **Storage** tab, choose **Create Database** and pick **Neon** (Postgres). The free plan is enough. Connect it to this project for Production and Preview. This sets `DATABASE_URL`.
2. **Add photo storage.** In **Storage** again, choose **Create Storage** > **Blob** > **Continue**, set access to **Private**, and connect it to this project. This lets the app store photos (it sets `BLOB_STORE_ID`).
3. **Add the session secret.** Go to **Settings** > **Environment Variables** and add `BETTER_AUTH_SECRET` with 32 or more random characters (for example the output of `openssl rand -base64 32`).
4. **Optional:** if you use your own domain, also add `APP_URL=https://your-domain`. Without it, the app uses the project's main `vercel.app` address, and also accepts its preview addresses.
5. **Redeploy** (Deployments > ⋯ > Redeploy) so the new settings are picked up.

Tables are created on the first request. If something's still missing, the page shows "That didn't develop." and the function log in Vercel says exactly which setting to add.

Vercel accepts request bodies up to 4.5 MB, and a set of six booth photos is about 1 MB, so uploads fit.

## Deploy on your own server (with HTTPS)

The camera needs HTTPS, and with the built-in database the app needs a persistent disk (database folder plus photos). A small VPS or any host with a persistent volume works. You can also point `DATABASE_URL` at a Postgres server.

A simple path, about €4 to $6 a month: a small Ubuntu VPS (Hetzner, DigitalOcean, Vultr, etc.), a domain name, and [Caddy](https://caddyserver.com) for automatic HTTPS.

1. **Point a domain** (for example `booth.example.com`) at the server's IP with an A record.
2. **Install Node.js 22:**
   ```bash
   curl -fsSL https://deb.nodesource.com/setup_22.x | sudo bash -
   sudo apt-get install -y nodejs
   ```
3. **Get the app and build it:**
   ```bash
   sudo useradd --system --create-home --home-dir /srv/together together
   sudo -u together git clone <your-repo-url> /srv/together/app
   cd /srv/together/app
   sudo -u together npm ci
   sudo -u together npm run build
   ```
4. **Run it as a service.** Create `/etc/systemd/system/together.service`:
   ```ini
   [Unit]
   Description=Together photo booth
   After=network.target

   [Service]
   User=together
   WorkingDirectory=/srv/together/app
   Environment=NODE_ENV=production
   Environment=PORT=3000
   Environment=HOSTNAME=127.0.0.1
   Environment=APP_URL=https://booth.example.com
   Environment=DATA_DIR=/srv/together/data
   ExecStart=/usr/bin/npm start
   Restart=always

   [Install]
   WantedBy=multi-user.target
   ```
   Then `sudo systemctl enable --now together`.
5. **HTTPS with Caddy.** Install Caddy (`sudo apt install caddy`) and put this in `/etc/caddy/Caddyfile`:
   ```
   booth.example.com {
       reverse_proxy 127.0.0.1:3000
   }
   ```
   Run `sudo systemctl reload caddy`. Caddy gets and renews the certificate on its own and sets `X-Forwarded-For`, which the rate limiter uses.
6. **Back up** with the cron line above.

To update: `git pull && npm ci && npm run build && sudo systemctl restart together`. Tables are created or updated automatically on start.

## Security and privacy

- Passwords are hashed by Better Auth (scrypt). Sessions are random tokens stored in the database, in `HttpOnly`, `SameSite=Lax` cookies that are also `Secure` when `APP_URL` is https.
- Every API route and page checks the session, and every query about strips or photos is scoped to the caller's pair. Guessing another pair's IDs returns 404 (IDs are random UUIDs anyway).
- CSRF: auth endpoints use Better Auth's origin checks. The app's own write endpoints require same-origin `Origin`/`Sec-Fetch-Site` and a custom `x-halfway-csrf` header that other sites cannot send.
- Rate limits (stored in the database, so they hold across restarts and across Vercel's instances): log in 5 per minute and sign up 5 per 10 minutes per IP; invite codes 10 tries per 15 minutes per account and 30 per IP; uploads 30 per hour per account.
- Uploads: 2 to 6 `image/jpeg` files per request (for B, exactly as many as A took), each up to 4 MB, checked by their actual bytes (JPEG markers and a valid frame header) and the whole body capped at 20 MB. Storage names are generated on the server.
- Deleting a strip removes the database rows and records the photo files to delete in the same transaction, then removes the files. If removing a file fails, it is retried automatically on the next delete or restart, so nothing is left behind and nothing deleted stays viewable.
- Security headers: no framing, `nosniff`, same-origin referrer, camera allowed only for this site. Photos are served with `Cache-Control: private, no-store`.

## Choices made where the brief was open

See [docs/DECISIONS.md](docs/DECISIONS.md) for the stack and the reasoning. The short list of assumptions:

- Photos are stored already black and white, square (720×720), and mirrored like the preview. The strip is drawn in the browser from those photos.
- Only one session can wait for a partner at a time. Either person can delete a waiting session to start over.
- One internal name still says "halfway": the `x-halfway-csrf` header, so pages already open in someone's browser keep working after the rename.
- The strip's date is the day it was finished (when the second person saved).
- Invite codes last 48 hours, and a fresh one is made automatically after that. A pending invite can be cancelled. Once paired, there's no unpairing (not asked for, and it would raise questions about shared strips).
- The note is up to 280 characters and can be edited before or after the strip is finished.
- Names are first names (up to 40 characters) and are printed on the strip.
