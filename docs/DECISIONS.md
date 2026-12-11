# Decisions

## Stack

| Need | Choice | Why |
| --- | --- | --- |
| Framework | **Next.js 16.5 (App Router)**, React 19, TypeScript | Required. One app serves pages and the API (route handlers), so there's one process to run and deploy. The scaffold's `cacheComponents` and `partialPrefetching` settings are kept: pages render a static shell and stream the signed-in part behind `<Suspense>`. |
| Styling | **Tailwind CSS 4** | Required. Theme tokens (paper, ink, film) live in `app/globals.css`. |
| Database | **Postgres**, through Kysely and a tiny query helper (`lib/db.ts`) | Originally SQLite, which can't run on Vercel (read-only, temporary disk). Now one SQL dialect with two ways in: `DATABASE_URL` (Neon on Vercel, or any Postgres) uses a `pg` pool attached to Vercel's pool handling; without it, **PGlite** (real Postgres compiled to WebAssembly) stores the database in `DATA_DIR/pg`, so local runs and small servers still need zero setup. Better Auth shares the same Kysely instance. Tests run on in-memory PGlite and, with `TEST_DATABASE_URL`, on a real Postgres server. |
| Auth | **Better Auth** (email + password) | An established, actively maintained auth library that keeps users and sessions in our own database (no third-party service). It hashes passwords with scrypt, issues database-backed sessions in HttpOnly cookies, checks request origins, and has built-in rate limiting. Its tables are created automatically at startup with its migration API. |
| Photo storage | **Private Vercel Blob store** on Vercel, **files on disk** otherwise | Behind one small interface in `lib/storage.ts` (put, get, remove, exists). The Blob store is private, so photos have no public URL there either: the server fetches them with the SDK and streams them through `/api/photos/[id]` after the pair check, with `Cache-Control: private, no-store`. Chosen over S3 because it's a few clicks inside the Vercel project the person already uses. |
| Strip image | **Canvas in the browser** | As suggested in the brief. The same drawing code renders the strip on screen and makes the download, so what you see is what you save. No server image library needed. |
| Validation | Hand-written checks | Inputs are few (a code, a note, four files) and are checked where they are used. |
| Tests | **Vitest** for unit/integration, **Playwright** for the browser flow | Vitest calls the real route handlers and library functions against a temporary database. Playwright runs Chrome with a fake camera, so the whole two-person flow is tested without a webcam. |
| Fonts | Bricolage Grotesque (display), Geist and Geist Mono | Bold display type for the black-and-white look. Loaded with `next/font`, which self-hosts them. |

## Design

The name is **Together** (renamed from Halfway): two people in two places end up in the same booth, on one strip. The `x-halfway-csrf` header kept its old name so pages already open in a browser keep working. (The move to Postgres started every database fresh, so the old `halfway.db` file and demo password were renamed then.) The look is a warm off-white paper background (#F4EFE6), near-black ink, bold grotesque headlines, monospace labels, and black film strips with sprocket holes. The only colour is a muted red for destructive actions. The layout is mobile-first (the booth is a single column with a large square viewfinder and a big shutter button) and widens to two columns on larger screens.

## Assumptions and simplifications

- **One waiting session per pair.** Enforced by a partial unique index. It keeps the home screen simple ("your turn" or "waiting on them"). Either person can delete a waiting session.
- **A session is created when A saves**, not when A opens the booth. That way an abandoned booth leaves nothing behind, and each half is uploaded in one request that either fully succeeds or leaves no trace.
- **Photos are stored black and white**, square 720×720 JPEG, mirrored as in the selfie preview. The capture happens on a canvas in the browser, so no colour image ever reaches the server.
- **Complete** means both pair members have a photo for every one of the strip's poses. This is checked in the same database transaction that saves B's photos (`isStripComplete` in `lib/strips.ts`), so a strip can't be finished twice or half-finished.
- **Pose count is per session, chosen by the starter.** A picks 2 to 6 poses in the booth (4 preselected, matching the original design). The server takes the count from the number of photos A uploads and stores it on the strip (`strips.poses`); B must upload exactly that many. The picker locks after the first photo so a half-shot set can't change size. It isn't remembered between sessions: 4 is the default every time, which keeps the first-run experience the same. Six poses at the usual ~100-200 KB each stay far under the 20 MB upload cap, so the cap was left as it is.
- **Upgrading an existing database** happens on start-up (`upgradeForPoseCount` in `lib/db.ts`): the `poses` column is added with default 4, so old strips keep their shape, and the photos table is rebuilt in one transaction to allow poses 0-5. Running it again does nothing.
- **Same-booth look.** Each row of the strip is one frame: the two photos touch with no gap and blend over a 44 px seam, both are moved to a shared brightness and contrast (`lib/tone.ts`, contrast change capped at 0.67x-1.5x so flat photos aren't blown out), and one vignette and one film grain cover the whole frame. Rows keep a small gap, like a real booth strip. This is done when the strip is drawn, so stored photos are untouched and older strips get the new look too.
- **Date on the strip** = the day it was completed, shown as e.g. `11 DEC 2026`.
- **Invite codes**: 8 characters from an alphabet without look-alikes (no 0/O, 1/I/L), valid 48 hours, single use. Joining someone else's code drops your own unused invite. There is no unpairing.
- **Authorization returns 404**, not 403, for strips and photos that aren't yours, so IDs can't be probed for existence. Signed-out requests get 401.
- **Deletion** is "database first, then files", with a queue table (`orphan_files`) written in the same transaction. A crash or disk error between the two steps can never leave a photo reachable, and the leftover file is removed on the next delete or restart.
- **Rate limits** are kept in the database, as one atomic upsert per hit, so they hold across restarts and across Vercel's many instances.
- **Vercel-specific behaviour.** The app reads `VERCEL_PROJECT_PRODUCTION_URL` as its address when `APP_URL` isn't set, and also trusts the deployment's preview and branch URLs. If the database, Blob store or `BETTER_AUTH_SECRET` is missing on Vercel it fails with a message naming the missing setting, instead of trying to write to the read-only disk. Tables are created on the first request (behind a Postgres advisory lock, so parallel cold starts don't collide).
- **Existing local data isn't migrated.** Strips made with the old SQLite version stay in `data/halfway.db` but aren't read anymore; the app starts with an empty database. They were test data, so no importer was written.
- **Session secret**: taken from `BETTER_AUTH_SECRET`, or generated once into `DATA_DIR/.auth-secret`, so no manual setup is needed and it survives restarts.
- **Origins**: in production, only `APP_URL` and `TRUSTED_ORIGINS` may log in. In development any `localhost` port is accepted, so `next dev -p 3001` works too.
- **No email verification or password reset.** Neither was asked for, and both need an email-sending service, which goes against "minimal setup". Better Auth supports both if they're wanted later.
