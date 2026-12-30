# Devotees Connect — Fix Notes (30 Dec 2026)

## Root cause found and fixed
The browser sends `replyToId: null` for a normal message. The server converted
that with `Number(null)`, which is `0`, then tried to save `reply_to_id = 0`.
No message with id 0 exists, so SQLite rejected it with
"FOREIGN KEY constraint failed".

- Over WebSocket this crashed the whole Node server on every normal message.
- Over the REST fallback it returned HTTP 500, which the page silently ignored.
- The sender still saw their optimistic message, but the other person never
  received it. Server crashes/restarts also broke login sessions.

## Changes
- `src/server.js`: proper `parseReplyToId()` (null/invalid/non-existent -> null),
  WebSocket handler wrapped so one bad message cannot crash the server,
  JSON error handler, `/healthz` endpoint.
- `src/db.js`: database location can be set with `DATA_DIR` / `DB_PATH`
  environment variables (for a persistent disk).
- `public/app.js`: failed messages are removed and shown as an error instead
  of looking sent.
- `tests/api.test.js`: login test + browser-exact `replyToId: null` DM tests.
- `render.yaml`: health check path `/healthz`.

Verified: `npm test` passes; two-user DM and group message delivery tested
locally with the exact browser payload.

## Deploy
Replace the project files in the GitHub repo connected to Render (or upload
these files the same way the site was deployed before), then let Render
redeploy / use Manual Deploy in the Render dashboard. The backend on Render
must be redeployed — updating only Vercel/Netlify frontend will not fix it.

Do NOT commit `data/chat.db` or `node_modules` to GitHub. The database file
contains user accounts and password hashes.

## Important: accounts disappearing on Render free plan
Accounts/messages are stored in a local SQLite file (`data/chat.db`).
Render free web services lose local files on every redeploy, restart, and
spin-down (after 15 minutes without traffic), and free services cannot use a
persistent disk. So on the free plan, accounts can disappear and login will
say "Incorrect username or password" even with the correct password.

Permanent options:
1. Paid Render service + persistent disk mounted at e.g. `/var/data`, and set
   environment variable `DATA_DIR=/var/data`.
2. Move the database to an external hosted database (bigger code change).

Until then, after each redeploy users may need to create accounts again.

## Free permanent accounts with Turso (added 30 Dec 2026)
The code now uses Turso (free, SQLite-compatible) when these Render
environment variables are set; otherwise it falls back to the local file.

1. Create a free account at turso.tech (no card on the Free plan:
   100 databases, 5 GB storage, 500M rows read / 10M rows written per month).
2. Create a database, for example `devotees-connect`.
3. Copy its database URL (`libsql://...turso.io`) and create a full-access
   auth token for that database.
4. In Render Dashboard -> devotees-connect -> Environment, add:
   - `TURSO_DATABASE_URL` = the libsql:// URL
   - `TURSO_AUTH_TOKEN` = the token (keep it secret; never commit it to GitHub
     or send it in chat)
5. Deploy the updated code (package.json, package-lock.json, src/, tests/,
   render.yaml). Tables are created automatically on first start.
6. Verify: open `/healthz` on the site. It must show
   `{"ok":true,"database":"turso"}`. If it shows `"local"`, the environment
   variables are not set on Render yet.
7. Create accounts again once. After that, accounts and messages survive
   Render restarts, redeploys and spin-downs.

Caveat: Turso free databases are archived after 10 days of inactivity.
Data is not deleted, but the database may need unarchiving in Turso if the
site is unused for 10+ days. Crossing free-plan limits blocks the database
until the next month instead of charging money.

## Must-fix audit update (30 Dec 2026, photo item skipped by Ravi)
Security/privacy fixes: stored-XSS escaping in the frontend, security headers
+ CSP, reply previews restricted to the same conversation, reaction/typing
authorization, rate limiting, password minimum 8 for new accounts, 30-day
sessions stored as SHA-256 hashes (everyone signs in once again after deploy),
reserved usernames, optional invite code, block/report, and optional admin.
Clear DM now clears only for the person who cleared it; leaving a group no
longer deletes it for everyone. Chat history loads the latest 300 messages
with a "Load older messages" button. Invalid IDs return 404 instead of 500.
Photo/image size and storage behavior was intentionally NOT changed.

Optional Render environment variables:
- `INVITE_CODE`: if set, new accounts must enter this code. If not set,
  registration stays open as before.
- `ADMIN_USERNAME`: if set to an existing username, that user can call
  `GET /api/admin/reports` and `DELETE /api/admin/users/:id`.
New tables (dm_clears, blocks, reports) are created automatically on start.
