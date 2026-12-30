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
