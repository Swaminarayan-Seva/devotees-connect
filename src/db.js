const fs = require('node:fs');
const path = require('node:path');
const { createClient } = require('@libsql/client');

// Permanent free storage: set TURSO_DATABASE_URL + TURSO_AUTH_TOKEN in Render
// environment variables and accounts/messages live in Turso (free plan),
// surviving Render restarts, redeploys and spin-downs.
// Without those variables it falls back to a local SQLite file, which is
// fine for local development but ephemeral on Render's free plan.
// DATA_DIR / DB_PATH can still point the local file at a persistent disk.
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, 'chat.db');
const TURSO_URL = process.env.TURSO_DATABASE_URL || '';

let client;
if (TURSO_URL) {
  client = createClient({ url: TURSO_URL, authToken: process.env.TURSO_AUTH_TOKEN || '' });
} else {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  client = createClient({ url: `file:${DB_PATH}` });
}

function normalizeArgs(args) {
  return args.map((a) => (a === undefined ? null : a));
}

// Small async wrapper keeping the old db.prepare(sql).get/all/run shape.
const db = {
  prepare(sql) {
    return {
      async get(...args) {
        const result = await client.execute({ sql, args: normalizeArgs(args) });
        return result.rows[0];
      },
      async all(...args) {
        const result = await client.execute({ sql, args: normalizeArgs(args) });
        return result.rows;
      },
      async run(...args) {
        const result = await client.execute({ sql, args: normalizeArgs(args) });
        return {
          changes: result.rowsAffected,
          lastInsertRowid: result.lastInsertRowid ? Number(result.lastInsertRowid) : 0,
        };
      },
    };
  },
  async exec(sql) {
    await client.executeMultiple(sql);
  },
};

let initPromise = null;
function initDb() {
  if (!initPromise) {
    initPromise = (async () => {
      await db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    avatar_color TEXT NOT NULL,
    bio TEXT NOT NULL DEFAULT 'Jay Swaminarayan! Happy to connect.',
    last_seen INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    is_banned INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT,
    updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS groups (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    avatar_color TEXT NOT NULL,
    created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS group_members (
    group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    joined_at INTEGER NOT NULL,
    PRIMARY KEY (group_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    receiver_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
    group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    image_data TEXT,
    media_type TEXT,
    media_name TEXT,
    reply_to_id INTEGER REFERENCES messages(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL,
    read_at INTEGER,
    deleted_at INTEGER
  );

  CREATE INDEX IF NOT EXISTS idx_messages_dm
    ON messages (sender_id, receiver_id, created_at);

  CREATE INDEX IF NOT EXISTS idx_messages_group
    ON messages (group_id, created_at);

  CREATE TABLE IF NOT EXISTS message_reactions (
    message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    emoji TEXT NOT NULL,
    PRIMARY KEY (message_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS stories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    text TEXT NOT NULL DEFAULT '',
    bg_gradient TEXT NOT NULL DEFAULT 'linear-gradient(135deg, #007a64, #00a884)',
    image_data TEXT,
    media_type TEXT,
    media_name TEXT,
    song_id TEXT,
    song_title TEXT,
    song_start REAL,
    song_end REAL,
    filter_name TEXT NOT NULL DEFAULT 'normal',
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_stories_expires_at
    ON stories (expires_at);

  CREATE TABLE IF NOT EXISTS story_views (
    story_id INTEGER NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    viewed_at INTEGER NOT NULL,
    PRIMARY KEY (story_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    caption TEXT NOT NULL DEFAULT '',
    image_data TEXT,
    song_id TEXT,
    song_title TEXT,
    song_start REAL,
    song_end REAL,
    filter_name TEXT NOT NULL DEFAULT 'normal',
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS post_likes (
    post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (post_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS post_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS post_bookmarks (
    post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (post_id, user_id)
  );

  CREATE TABLE IF NOT EXISTS follows (
    follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    following_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (follower_id, following_id)
  );

  CREATE TABLE IF NOT EXISTS dm_clears (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    other_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    cleared_before_id INTEGER NOT NULL DEFAULT 0,
    cleared_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, other_id)
  );

  CREATE TABLE IF NOT EXISTS blocks (
    blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (blocker_id, blocked_id)
  );

  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    target_type TEXT NOT NULL,
    target_id INTEGER NOT NULL,
    reason TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_at INTEGER NOT NULL
  );
`);

      // Safe migrations for existing databases
      const migrations = [
        ['messages', 'image_data', 'ALTER TABLE messages ADD COLUMN image_data TEXT'],
        ['messages', 'media_type', 'ALTER TABLE messages ADD COLUMN media_type TEXT'],
        ['messages', 'media_name', 'ALTER TABLE messages ADD COLUMN media_name TEXT'],
        ['stories', 'media_type', 'ALTER TABLE stories ADD COLUMN media_type TEXT'],
        ['stories', 'media_name', 'ALTER TABLE stories ADD COLUMN media_name TEXT'],
        ['messages', 'deleted_at', 'ALTER TABLE messages ADD COLUMN deleted_at INTEGER'],
        ['stories', 'song_id', 'ALTER TABLE stories ADD COLUMN song_id TEXT'],
        ['stories', 'song_title', 'ALTER TABLE stories ADD COLUMN song_title TEXT'],
        ['stories', 'song_start', 'ALTER TABLE stories ADD COLUMN song_start REAL'],
        ['stories', 'song_end', 'ALTER TABLE stories ADD COLUMN song_end REAL'],
        ['stories', 'filter_name', "ALTER TABLE stories ADD COLUMN filter_name TEXT NOT NULL DEFAULT 'normal'"],
        ['posts', 'song_id', 'ALTER TABLE posts ADD COLUMN song_id TEXT'],
        ['posts', 'song_title', 'ALTER TABLE posts ADD COLUMN song_title TEXT'],
        ['posts', 'song_start', 'ALTER TABLE posts ADD COLUMN song_start REAL'],
        ['posts', 'song_end', 'ALTER TABLE posts ADD COLUMN song_end REAL'],
        ['posts', 'filter_name', "ALTER TABLE posts ADD COLUMN filter_name TEXT NOT NULL DEFAULT 'normal'"],
        ['users', 'avatar_data', 'ALTER TABLE users ADD COLUMN avatar_data TEXT'],
        ['users', 'is_banned', 'ALTER TABLE users ADD COLUMN is_banned INTEGER NOT NULL DEFAULT 0'],
      ];
      const colsByTable = {};
      for (const [table, column, sql] of migrations) {
        if (!colsByTable[table]) {
          const rows = await db.prepare(`PRAGMA table_info(${table})`).all();
          colsByTable[table] = rows.map((c) => c.name);
        }
        if (!colsByTable[table].includes(column)) {
          await db.exec(sql);
        }
      }
      console.log(`Database ready (${TURSO_URL ? 'Turso permanent' : 'local file'})`);
    })();
  }
  return initPromise;
}

module.exports = { db, initDb, client };
