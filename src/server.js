const http = require('node:http');
const crypto = require('node:crypto');
const path = require('node:path');
const express = require('express');
const { WebSocketServer, WebSocket } = require('ws');
const { db, initDb } = require('./db');
const {
  pickAvatarColor,
  hashPassword,
  verifyPassword,
  validateUsername,
  validatePassword,
  isReservedUsername,
  createSession,
  getUserByToken,
  deleteSession,
  DUMMY_PASSWORD_HASH,
} = require('./auth');

const PORT = Number(process.env.PORT) || 3000;
const app = express();
app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader(
    'Content-Security-Policy',
    [
      "default-src 'self'",
      "script-src 'self' https://www.youtube.com https://s.ytimg.com",
      "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "img-src 'self' data: https:",
      "media-src 'self' data: blob: https:",
      "connect-src 'self' ws: wss: https://devotees-connect.onrender.com wss://devotees-connect.onrender.com https://www.youtube.com",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
      "form-action 'self'",
    ].join('; ')
  );
  next();
});
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: '8mb' }));
app.get('/healthz', async (req, res) =>
  res.json({ ok: true, database: process.env.TURSO_DATABASE_URL ? 'turso' : 'local', admin_configured: Boolean(String(process.env.ADMIN_USERNAME || '').trim()), admin_username_length: String(process.env.ADMIN_USERNAME || '').trim().replace(/\s+/g, ' ').length })
);
app.use(express.static(path.join(__dirname, '..', 'public')));

// Map<userId, Set<WebSocket>>
const onlineSockets = new Map();

function isUserOnline(userId) {
  const set = onlineSockets.get(userId);
  return Boolean(set && set.size > 0);
}

function sendToUser(userId, payload) {
  const set = onlineSockets.get(userId);
  if (!set || set.size === 0) return;
  const data = JSON.stringify(payload);
  for (const ws of set) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(data);
    }
  }
}

function broadcastAll(payload, excludeUserId = null) {
  const data = JSON.stringify(payload);
  for (const [uid, set] of onlineSockets.entries()) {
    if (excludeUserId !== null && uid === excludeUserId) continue;
    for (const ws of set) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(data);
      }
    }
  }
}

function extractToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return null;
}

// --- Rate limiting (in-memory; generous limits, stops brute force/spam) ---
const rateBuckets = new Map();
function rateLimit({ windowMs, max, keyPrefix }) {
  return (req, res, next) => {
    const key = `${keyPrefix}:${req.ip || 'unknown'}`;
    const now = Date.now();
    let bucket = rateBuckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs };
      rateBuckets.set(key, bucket);
    }
    bucket.count += 1;
    if (bucket.count > max) {
      return res
        .status(429)
        .json({ error: 'Too many attempts. Please wait a few minutes and try again.' });
    }
    return next();
  };
}
const registerLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, keyPrefix: 'register' });
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, keyPrefix: 'login' });
const writeLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 600, keyPrefix: 'write' });
app.use('/api', (req, res, next) => {
  if (req.method === 'GET' || req.path === '/login' || req.path === '/register') return next();
  return writeLimiter(req, res, next);
});
const rateCleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of rateBuckets.entries()) {
    if (now >= bucket.resetAt) rateBuckets.delete(key);
  }
}, 10 * 60 * 1000);
rateCleanup.unref();

function parsePositiveId(raw) {
  const id = Number(raw);
  return Number.isInteger(id) && id > 0 ? id : null;
}

async function isBlockedEither(userA, userB) {
  if (userA === userB) return false;
  const row = await db
    .prepare(
      `SELECT 1 FROM blocks
       WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)`
    )
    .get(userA, userB, userB, userA);
  return Boolean(row);
}

// The browser sends replyToId: null for a normal (non-reply) message.
// Number(null) is 0, and inserting reply_to_id = 0 violates the foreign key,
// which used to fail every normal message and crash the WebSocket handler.
// Only a positive id of a message that actually exists is a valid reply target.
async function parseReplyToId(raw, context) {
  if (raw === null || raw === undefined || raw === '') return null;
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0 || !context) return null;
  // The replied-to message must belong to this same conversation, otherwise
  // its preview would leak a private message from another chat.
  let row = null;
  if (context.type === 'dm') {
    row = await db
      .prepare(
        `SELECT id FROM messages
         WHERE id = ? AND group_id IS NULL
           AND ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))`
      )
      .get(id, context.userId, context.otherId, context.otherId, context.userId);
  } else if (context.type === 'group') {
    row = await db
      .prepare('SELECT id FROM messages WHERE id = ? AND group_id = ?')
      .get(id, context.groupId);
  }
  return row ? id : null;
}

// --- Chat/story media attachments ---
// Media is stored as a base64 data URL in the existing image_data column
// (backward compatible with old photo rows); media_type/media_name describe
// it. Only an allowlist of MIME types is accepted — the data URL prefix is
// validated server-side and the filename is never trusted for the type.
// Dangerous/active types (html, svg, js, exe, sh, bat, ...) are blocked.
const MAX_MEDIA_BYTES = 4 * 1024 * 1024; // 4 MB original file (~5.4 MB base64)
const MEDIA_MIME_TYPES = {
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/gif': 'image',
  'image/webp': 'image',
  'image/bmp': 'image',
  'image/avif': 'image',
  'video/mp4': 'video',
  'video/webm': 'video',
  'video/quicktime': 'video',
  'audio/mpeg': 'audio',
  'audio/mp3': 'audio',
  'audio/wav': 'audio',
  'audio/x-wav': 'audio',
  'audio/ogg': 'audio',
  'audio/mp4': 'audio',
  'audio/x-m4a': 'audio',
  'audio/aac': 'audio',
  'application/pdf': 'pdf',
  'text/plain': 'file',
  'application/msword': 'file',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'file',
  'application/vnd.ms-excel': 'file',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'file',
  'application/vnd.ms-powerpoint': 'file',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'file',
  'application/zip': 'file',
  'application/x-zip-compressed': 'file',
};

function sanitizeMediaName(raw) {
  if (typeof raw !== 'string') return null;
  const base = raw.split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120);
  return base || null;
}

function mediaPreviewLabel(mediaType, mediaName) {
  if (mediaType === 'video') return '🎥 Video';
  if (mediaType === 'audio') return '🎵 Audio';
  if (mediaType === 'pdf') return mediaName ? `📄 ${mediaName}` : '📄 PDF';
  if (mediaType === 'file') return mediaName ? `📎 ${mediaName}` : '📎 File';
  if (mediaType === 'image') return '📷 Photo';
  return '';
}

// Returns { data, type, name } (all null when no media), or { error, status }.
function parseMediaAttachment(body) {
  const raw =
    body?.mediaData ?? body?.media_data ?? body?.imageData ?? body?.image_data ?? null;
  if (raw === null || raw === undefined || raw === '') {
    return { data: null, type: null, name: null };
  }
  if (typeof raw !== 'string') {
    return { error: 'Invalid media file.', status: 400 };
  }
  const match = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(raw);
  if (!match) {
    return { error: 'Invalid media file.', status: 400 };
  }
  const mime = match[1].toLowerCase();
  const type = MEDIA_MIME_TYPES[mime];
  if (!type) {
    return {
      error: 'This file type is not allowed. Send image, GIF, video, audio, PDF, document or ZIP files only.',
      status: 400,
    };
  }
  const b64 = match[2].replace(/\s/g, '');
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  const byteLength = Math.floor((b64.length * 3) / 4) - padding;
  if (byteLength <= 0) return { error: 'Invalid media file.', status: 400 };
  if (byteLength > MAX_MEDIA_BYTES) {
    return { error: 'File is too large. Maximum size is 4 MB.', status: 413 };
  }
  return {
    data: raw,
    type,
    name: sanitizeMediaName(body?.mediaName ?? body?.media_name),
  };
}

async function requireAuth(req, res, next) {
  const token = extractToken(req);
  const user = await getUserByToken(db, token);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized. Please sign in.' });
  }
  req.user = user;
  req.token = token;
  next();
}

async function getReactionsForMessage(messageId, viewerId) {
  const rows = await db
    .prepare('SELECT emoji, user_id FROM message_reactions WHERE message_id = ?')
    .all(messageId);
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.emoji)) {
      map.set(r.emoji, { emoji: r.emoji, count: 0, me: false });
    }
    const item = map.get(r.emoji);
    item.count += 1;
    if (r.user_id === viewerId) item.me = true;
  }
  return Array.from(map.values());
}

async function formatMessageRow(row, viewerId = null) {
  if (!row) return null;
  const isDeleted = Boolean(row.deleted_at);
  return {
    id: row.id,
    sender_id: row.sender_id,
    sender_username: row.sender_username,
    sender_avatar_color: row.sender_avatar_color,
    receiver_id: row.receiver_id,
    group_id: row.group_id,
    content: isDeleted ? '' : row.content,
    image_data: isDeleted ? null : row.image_data || null,
    media_type: isDeleted ? null : row.media_type || (row.image_data ? 'image' : null),
    media_name: isDeleted ? null : row.media_name || null,
    deleted_at: row.deleted_at || null,
    reply_to_id: row.reply_to_id,
    reply_preview: row.reply_to_id
      ? {
          id: row.reply_to_id,
          sender_username: row.reply_sender_username || 'Unknown',
          content: row.reply_deleted_at ? 'Message unsent' : row.reply_content || mediaPreviewLabel(row.reply_media_type || (row.reply_image_data ? 'image' : null), row.reply_media_name) || '📷 Photo',
        }
      : null,
    reactions: isDeleted ? [] : await getReactionsForMessage(row.id, viewerId),
    created_at: row.created_at,
    read_at: row.read_at,
  };
}

async function getMessageById(messageId, viewerId = null) {
  const row = await db
    .prepare(
      `SELECT m.*,
              u.username AS sender_username,
              u.avatar_color AS sender_avatar_color,
              rm.content AS reply_content,
              rm.image_data AS reply_image_data,
              rm.media_type AS reply_media_type,
              rm.media_name AS reply_media_name,
              rm.deleted_at AS reply_deleted_at,
              ru.username AS reply_sender_username
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       LEFT JOIN messages rm ON rm.id = m.reply_to_id
       LEFT JOIN users ru ON ru.id = rm.sender_id
       WHERE m.id = ?`
    )
    .get(messageId);
  return await formatMessageRow(row, viewerId);
}

// --- Auth Routes (Username + Password ONLY) ---

app.post('/api/register', registerLimiter, async (req, res) => {
  const uCheck = validateUsername(req.body?.username);
  if (!uCheck.ok) return res.status(400).json({ error: uCheck.error });

  const pCheck = validatePassword(req.body?.password);
  if (!pCheck.ok) return res.status(400).json({ error: pCheck.error });

  if (isReservedUsername(uCheck.username)) {
    return res.status(400).json({ error: 'That username is reserved. Please choose another one.' });
  }

  const inviteCode = process.env.INVITE_CODE;
  if (inviteCode && String(req.body?.invite_code || '').trim() !== inviteCode) {
    return res.status(403).json({ error: 'A valid invite code is required to create an account.' });
  }

  const existing = await db
    .prepare('SELECT id FROM users WHERE username = ?')
    .get(uCheck.username);
  if (existing) {
    return res.status(409).json({ error: 'That username is already taken. Try another one.' });
  }

  const now = Date.now();
  const avatarColor = pickAvatarColor(uCheck.username);
  const passwordHash = hashPassword(pCheck.password);

  let result;
  try {
    result = await db
      .prepare(
        `INSERT INTO users (username, password_hash, avatar_color, last_seen, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(uCheck.username, passwordHash, avatarColor, now, now);
  } catch (err) {
    if (/unique|constraint/i.test(String(err?.message || err))) {
      return res.status(409).json({ error: 'That username is already taken. Try another one.' });
    }
    throw err;
  }

  const userId = Number(result.lastInsertRowid);
  const token = await createSession(db, userId);
  const user = {
    id: userId,
    username: uCheck.username,
    avatar_color: avatarColor,
    avatar_data: null,
    bio: 'Jay Swaminarayan! Happy to connect.',
    last_seen: now,
    created_at: now,
    is_admin: isAdminUsername(uCheck.username),
  };

  broadcastAll({ type: 'user:joined', user: { ...user, is_admin: undefined } }, userId);
  res.status(201).json({ token, user });
});

app.post('/api/login', loginLimiter, async (req, res) => {
  const uCheck = validateUsername(req.body?.username);
  if (!uCheck.ok) {
    return res.status(400).json({ error: 'Please enter a valid username.' });
  }
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!password) {
    return res.status(400).json({ error: 'Please enter your password.' });
  }

  const row = await db
    .prepare('SELECT * FROM users WHERE username = ?')
    .get(uCheck.username);

  if (!row) {
    verifyPassword(password, DUMMY_PASSWORD_HASH);
    return res.status(401).json({ error: 'Incorrect username or password.' });
  }
  if (!verifyPassword(password, row.password_hash)) {
    return res.status(401).json({ error: 'Incorrect username or password.' });
  }
  if (row.is_banned) {
    return res.status(403).json({
      error: 'Your account has been suspended by the admin. Please contact the admin.',
    });
  }

  const now = Date.now();
  await db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now, row.id);
  const token = await createSession(db, row.id);

  const user = {
    id: row.id,
    username: row.username,
    avatar_color: row.avatar_color,
    avatar_data: row.avatar_data || null,
    bio: row.bio,
    last_seen: now,
    created_at: row.created_at,
    is_admin: isAdminUsername(row.username),
  };

  res.json({ token, user });
});

app.post('/api/logout', requireAuth, async (req, res) => {
  await deleteSession(db, req.token);
  res.json({ ok: true });
});

app.get('/api/me', requireAuth, async (req, res) => {
  res.json({ user: { ...req.user, is_admin: isAdminUsername(req.user.username) } });
});

app.patch('/api/me', requireAuth, async (req, res) => {
  const rawBio = typeof req.body?.bio === 'string' ? req.body.bio.trim() : req.user.bio;
  const bio = (rawBio || '').slice(0, 120) || 'Jay Swaminarayan! Happy to connect.';
  let avatarData = req.user.avatar_data || null;
  if (req.body?.avatar_data === null) {
    avatarData = null;
  } else if (typeof req.body?.avatar_data === 'string' && req.body.avatar_data.startsWith('data:image/')) {
    avatarData = req.body.avatar_data;
  }
  await db.prepare('UPDATE users SET bio = ?, avatar_data = ? WHERE id = ?').run(
    bio,
    avatarData,
    req.user.id
  );
  const updated = { ...req.user, bio, avatar_data: avatarData, is_admin: isAdminUsername(req.user.username) };
  broadcastAll({ type: 'user:updated', user: { ...updated, is_admin: undefined } }, req.user.id);
  res.json({ user: updated });
});

// --- Chats, Friends & Groups ---

app.get('/api/chats', requireAuth, async (req, res) => {
  const meId = req.user.id;

  const users = await db
    .prepare(
      `SELECT id, username, avatar_color, avatar_data, bio, last_seen, created_at
       FROM users
       WHERE id != ?
       ORDER BY username COLLATE NOCASE ASC`
    )
    .all(meId);

  const clearRows = await db
    .prepare('SELECT other_id, cleared_before_id FROM dm_clears WHERE user_id = ?')
    .all(meId);
  const clearedBeforeByOther = new Map(clearRows.map((r) => [r.other_id, r.cleared_before_id]));

  const lastDmStmt = db.prepare(
    `SELECT id, sender_id, receiver_id, content, image_data, media_type, media_name, deleted_at, created_at, read_at
     FROM messages
     WHERE group_id IS NULL AND id > ?
       AND ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))
     ORDER BY created_at DESC, id DESC
     LIMIT 1`
  );

  const unreadDmStmt = db.prepare(
    `SELECT COUNT(*) AS cnt
     FROM messages
     WHERE group_id IS NULL AND id > ? AND sender_id = ? AND receiver_id = ? AND read_at IS NULL AND deleted_at IS NULL`
  );

  const isFollowingStmt = db.prepare(
    'SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?'
  );

  const friends = await Promise.all(users.map(async (u) => {
    const clearedBefore = clearedBeforeByOther.get(u.id) || 0;
    const rawLast = (await lastDmStmt.get(clearedBefore, meId, u.id, u.id, meId)) || null;
    const lastMsg = rawLast
      ? {
          ...rawLast,
          content: rawLast.deleted_at
            ? 'Message unsent'
            : rawLast.content || mediaPreviewLabel(rawLast.media_type || (rawLast.image_data ? 'image' : null), rawLast.media_name),
        }
      : null;
    const unread = (await unreadDmStmt.get(clearedBefore, u.id, meId))?.cnt || 0;
    return {
      ...u,
      online: isUserOnline(u.id),
      is_following: Boolean(await isFollowingStmt.get(meId, u.id)),
      last_message: lastMsg,
      unread_count: unread,
    };
  }));

  const groupsRows = await db
    .prepare(
      `SELECT g.id, g.name, g.avatar_color, g.created_by, g.created_at
       FROM groups g
       JOIN group_members gm ON gm.group_id = g.id
       WHERE gm.user_id = ?
       ORDER BY g.created_at DESC`
    )
    .all(meId);

  const membersStmt = db.prepare(
    `SELECT u.id, u.username, u.avatar_color
     FROM group_members gm
     JOIN users u ON u.id = gm.user_id
     WHERE gm.group_id = ?
     ORDER BY u.username COLLATE NOCASE ASC`
  );

  const lastGroupMsgStmt = db.prepare(
    `SELECT m.id, m.sender_id, u.username AS sender_username, m.content, m.image_data, m.media_type, m.media_name, m.deleted_at, m.created_at
     FROM messages m
     JOIN users u ON u.id = m.sender_id
     WHERE m.group_id = ?
     ORDER BY m.created_at DESC, m.id DESC
     LIMIT 1`
  );

  const groups = await Promise.all(groupsRows.map(async (g) => {
    const rawLast = (await lastGroupMsgStmt.get(g.id)) || null;
    const lastMsg = rawLast
      ? {
          ...rawLast,
          content: rawLast.deleted_at
            ? 'Message unsent'
            : rawLast.content || mediaPreviewLabel(rawLast.media_type || (rawLast.image_data ? 'image' : null), rawLast.media_name),
        }
      : null;
    return {
      ...g,
      members: await membersStmt.all(g.id),
      last_message: lastMsg,
    };
  }));

  res.json({ friends, groups });
});

app.get('/api/messages/dm/:friendId', requireAuth, async (req, res) => {
  const meId = req.user.id;
  const friendId = Number(req.params.friendId);
  if (!Number.isInteger(friendId) || friendId <= 0) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }

  const friend = await db
    .prepare('SELECT id, username, avatar_color, avatar_data, bio, last_seen FROM users WHERE id = ?')
    .get(friendId);
  if (!friend) {
    return res.status(404).json({ error: 'User not found.' });
  }

  const now = Date.now();
  const updateInfo = await db
    .prepare(
      `UPDATE messages
       SET read_at = ?
       WHERE group_id IS NULL AND sender_id = ? AND receiver_id = ? AND read_at IS NULL`
    )
    .run(now, friendId, meId);

  if (updateInfo.changes > 0) {
    sendToUser(friendId, { type: 'dm:read', readerId: meId, readAt: now });
  }

  const beforeId =
    req.query.beforeId === undefined ? null : parsePositiveId(req.query.beforeId);
  if (req.query.beforeId !== undefined && beforeId === null) {
    return res.status(400).json({ error: 'Invalid beforeId.' });
  }
  const clearRow = await db
    .prepare('SELECT cleared_before_id FROM dm_clears WHERE user_id = ? AND other_id = ?')
    .get(meId, friendId);
  const clearedBefore = clearRow?.cleared_before_id || 0;

  const rowsDesc = await db
    .prepare(
      `SELECT m.*,
              u.username AS sender_username,
              u.avatar_color AS sender_avatar_color,
              rm.content AS reply_content,
              rm.image_data AS reply_image_data,
              rm.media_type AS reply_media_type,
              rm.media_name AS reply_media_name,
              rm.deleted_at AS reply_deleted_at,
              ru.username AS reply_sender_username
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       LEFT JOIN messages rm ON rm.id = m.reply_to_id
       LEFT JOIN users ru ON ru.id = rm.sender_id
       WHERE m.group_id IS NULL AND m.id > ?
         AND (? IS NULL OR m.id < ?)
         AND ((m.sender_id = ? AND m.receiver_id = ?) OR (m.sender_id = ? AND m.receiver_id = ?))
       ORDER BY m.id DESC
       LIMIT 300`
    )
    .all(clearedBefore, beforeId, beforeId, meId, friendId, friendId, meId);
  const rows = rowsDesc.reverse();

  res.json({
    friend: { ...friend, online: isUserOnline(friend.id) },
    messages: await Promise.all(rows.map((r) => formatMessageRow(r, meId))),
    has_more: rowsDesc.length === 300,
    oldest_id: rows.length ? rows[0].id : null,
  });
});

app.post('/api/messages/dm/:friendId', requireAuth, async (req, res) => {
  const meId = req.user.id;
  const friendId = Number(req.params.friendId);
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
  const media = parseMediaAttachment(req.body);
  if (media.error) return res.status(media.status).json({ error: media.error });
  if (!Number.isInteger(friendId) || friendId <= 0 || (!content && !media.data) || content.length > 4000) {
    return res.status(400).json({ error: 'Invalid message.' });
  }
  const receiver = await db.prepare('SELECT id FROM users WHERE id = ?').get(friendId);
  if (!receiver) return res.status(404).json({ error: 'User not found.' });
  if (await isBlockedEither(meId, friendId)) {
    return res.status(403).json({ error: 'You cannot message this user.' });
  }
  const replyToId = await parseReplyToId(req.body?.replyToId, {
    type: 'dm',
    userId: meId,
    otherId: friendId,
  });

  const ts = Date.now();
  const info = await db
    .prepare(
      `INSERT INTO messages (sender_id, receiver_id, group_id, content, image_data, media_type, media_name, reply_to_id, created_at)
       VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)`
    )
    .run(meId, friendId, content, media.data, media.type, media.name, replyToId, ts);

  const saved = await getMessageById(Number(info.lastInsertRowid), meId);
  if (friendId !== meId) {
    sendToUser(friendId, { type: 'dm:new', message: saved });
  }
  res.status(201).json({ message: saved });
});

app.post('/api/groups', requireAuth, async (req, res) => {
  const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (rawName.length < 2 || rawName.length > 40) {
    return res.status(400).json({ error: 'Group name must be between 2 and 40 characters.' });
  }

  if (!Array.isArray(req.body?.memberIds)) {
    return res.status(400).json({ error: 'Select at least 1 devotee to create a group.' });
  }
  const inputIds = req.body.memberIds.map(Number);
  if (inputIds.some((id) => !Number.isInteger(id) || id <= 0)) {
    return res.status(400).json({ error: 'Invalid member ID.' });
  }
  const memberIds = Array.from(new Set([req.user.id, ...inputIds]));

  if (memberIds.length < 2) {
    return res.status(400).json({ error: 'Select at least 1 devotee to create a group.' });
  }
  if (memberIds.length > 100) {
    return res.status(400).json({ error: 'A group can have at most 100 members.' });
  }
  const placeholders = memberIds.map(() => '?').join(', ');
  const existingMembers = await db
    .prepare(`SELECT id FROM users WHERE id IN (${placeholders})`)
    .all(...memberIds);
  if (existingMembers.length !== memberIds.length) {
    return res.status(400).json({ error: 'One or more selected devotees do not exist.' });
  }

  const now = Date.now();
  const avatarColor = pickAvatarColor(rawName);
  const gRes = await db
    .prepare(
      'INSERT INTO groups (name, avatar_color, created_by, created_at) VALUES (?, ?, ?, ?)'
    )
    .run(rawName, avatarColor, req.user.id, now);
  const groupId = Number(gRes.lastInsertRowid);

  const insertMember = db.prepare(
    'INSERT OR IGNORE INTO group_members (group_id, user_id, joined_at) VALUES (?, ?, ?)'
  );
  for (const uid of memberIds) {
    await insertMember.run(groupId, uid, now);
  }

  const members = await db
    .prepare(
      `SELECT u.id, u.username, u.avatar_color
       FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = ?
       ORDER BY u.username COLLATE NOCASE ASC`
    )
    .all(groupId);

  const group = {
    id: groupId,
    name: rawName,
    avatar_color: avatarColor,
    created_by: req.user.id,
    created_at: now,
    members,
    last_message: null,
  };

  for (const uid of memberIds) {
    sendToUser(uid, { type: 'group:created', group });
  }

  res.status(201).json({ group });
});

app.get('/api/messages/group/:groupId', requireAuth, async (req, res) => {
  const meId = req.user.id;
  const groupId = Number(req.params.groupId);
  if (!Number.isInteger(groupId) || groupId <= 0) {
    return res.status(400).json({ error: 'Invalid group ID.' });
  }

  const membership = await db
    .prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?')
    .get(groupId, meId);
  if (!membership) {
    return res.status(403).json({ error: 'You are not a member of this group.' });
  }

  const group = await db
    .prepare('SELECT id, name, avatar_color, created_by, created_at FROM groups WHERE id = ?')
    .get(groupId);

  const members = await db
    .prepare(
      `SELECT u.id, u.username, u.avatar_color
       FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = ?
       ORDER BY u.username COLLATE NOCASE ASC`
    )
    .all(groupId);

  const beforeId =
    req.query.beforeId === undefined ? null : parsePositiveId(req.query.beforeId);
  if (req.query.beforeId !== undefined && beforeId === null) {
    return res.status(400).json({ error: 'Invalid beforeId.' });
  }
  const rowsDesc = await db
    .prepare(
      `SELECT m.*,
              u.username AS sender_username,
              u.avatar_color AS sender_avatar_color,
              rm.content AS reply_content,
              rm.image_data AS reply_image_data,
              rm.media_type AS reply_media_type,
              rm.media_name AS reply_media_name,
              rm.deleted_at AS reply_deleted_at,
              ru.username AS reply_sender_username
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       LEFT JOIN messages rm ON rm.id = m.reply_to_id
       LEFT JOIN users ru ON ru.id = rm.sender_id
       WHERE m.group_id = ? AND (? IS NULL OR m.id < ?)
       ORDER BY m.id DESC
       LIMIT 300`
    )
    .all(groupId, beforeId, beforeId);
  const rows = rowsDesc.reverse();

  res.json({
    group: { ...group, members },
    messages: await Promise.all(rows.map((r) => formatMessageRow(r, meId))),
    has_more: rowsDesc.length === 300,
    oldest_id: rows.length ? rows[0].id : null,
  });
});

app.post('/api/messages/group/:groupId', requireAuth, async (req, res) => {
  const meId = req.user.id;
  const groupId = Number(req.params.groupId);
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
  const media = parseMediaAttachment(req.body);
  if (media.error) return res.status(media.status).json({ error: media.error });
  if (!Number.isInteger(groupId) || groupId <= 0 || (!content && !media.data) || content.length > 4000) {
    return res.status(400).json({ error: 'Invalid message.' });
  }
  const isMember = await db
    .prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?')
    .get(groupId, meId);
  if (!isMember) return res.status(403).json({ error: 'Not a member of this group.' });
  const replyToId = await parseReplyToId(req.body?.replyToId, { type: 'group', groupId });

  const ts = Date.now();
  const info = await db
    .prepare(
      `INSERT INTO messages (sender_id, receiver_id, group_id, content, image_data, media_type, media_name, reply_to_id, created_at)
       VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(meId, groupId, content, media.data, media.type, media.name, replyToId, ts);

  const saved = await getMessageById(Number(info.lastInsertRowid), meId);
  const members = await db.prepare('SELECT user_id FROM group_members WHERE group_id = ?').all(groupId);
  for (const m of members) {
    if (m.user_id !== meId) {
      sendToUser(m.user_id, { type: 'group:new', message: saved });
    }
  }
  res.status(201).json({ message: saved });
});

app.delete('/api/chats/dm/:friendId', requireAuth, async (req, res) => {
  const meId = req.user.id;
  const friendId = Number(req.params.friendId);
  if (!Number.isInteger(friendId) || friendId <= 0) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }
  const friend = await db.prepare('SELECT id FROM users WHERE id = ?').get(friendId);
  if (!friend) return res.status(404).json({ error: 'User not found.' });
  const lastRow = await db
    .prepare(
      `SELECT MAX(id) AS max_id FROM messages
       WHERE group_id IS NULL
         AND ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))`
    )
    .get(meId, friendId, friendId, meId);
  await db
    .prepare(
      `INSERT INTO dm_clears (user_id, other_id, cleared_before_id, cleared_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, other_id) DO UPDATE SET
         cleared_before_id = excluded.cleared_before_id,
         cleared_at = excluded.cleared_at`
    )
    .run(meId, friendId, lastRow?.max_id || 0, Date.now());
  res.json({ ok: true, clearedForMeOnly: true });
});

app.delete('/api/chats/group/:groupId', requireAuth, async (req, res) => {
  const meId = req.user.id;
  const groupId = Number(req.params.groupId);
  if (!Number.isInteger(groupId) || groupId <= 0) {
    return res.status(400).json({ error: 'Invalid group ID.' });
  }
  const group = await db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  if (!group) return res.status(404).json({ error: 'Group not found.' });

  const members = (
    await db.prepare('SELECT user_id FROM group_members WHERE group_id = ?').all(groupId)
  ).map((r) => r.user_id);
  if (!members.includes(meId)) {
    return res.status(403).json({ error: 'You are not a member of this group.' });
  }

  await db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(groupId, meId);
  const remaining = members.filter((uid) => uid !== meId);
  let groupDeleted = false;
  if (remaining.length === 0) {
    await db.prepare('DELETE FROM groups WHERE id = ?').run(groupId);
    groupDeleted = true;
  } else {
    for (const uid of remaining) {
      sendToUser(uid, { type: 'group:member-left', groupId, userId: meId });
    }
  }
  res.json({ ok: true, leftGroup: true, groupDeleted });
});

// Validate/clamp a chosen song trim portion (seconds inside the preview).
// No song -> no trim. Invalid start -> 0, invalid end -> null (play to end),
// values clamped to 0..600 and end forced after start.
function parseSongTrim(body, songId) {
  if (!songId) return { songStart: null, songEnd: null };
  const round = (n) => Math.round(n * 1000) / 1000;
  let start = Number(body?.song_start);
  if (!Number.isFinite(start)) start = 0;
  start = round(Math.min(599, Math.max(0, start)));
  let end = body?.song_end === null || body?.song_end === undefined ? null : Number(body.song_end);
  if (end !== null && !Number.isFinite(end)) end = null;
  if (end !== null) {
    end = round(Math.min(600, Math.max(0, end)));
    if (end <= start) end = Math.min(600, start + 1);
  }
  return { songStart: start, songEnd: end };
}

// --- Stories (24h Instagram-style) ---

// Expired stories (including photo image_data) must not stay in Turso
// forever. Clean them up opportunistically on story list/create, throttled
// to at most once per hour per process so normal requests do not add
// writes. STORY_CLEANUP_INTERVAL_MS can override (tests set it to 0).
const STORY_CLEANUP_INTERVAL_MS = (() => {
  const parsed = Number(process.env.STORY_CLEANUP_INTERVAL_MS);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 60 * 60 * 1000;
})();
let lastStoryCleanupAt = 0;
let storyCleanupInFlight = null;

async function cleanupExpiredStories(now = Date.now()) {
  if (storyCleanupInFlight) return storyCleanupInFlight;
  if (now - lastStoryCleanupAt < STORY_CLEANUP_INTERVAL_MS) return;
  lastStoryCleanupAt = now;
  storyCleanupInFlight = (async () => {
    try {
      await db
        .prepare(
          'DELETE FROM story_views WHERE story_id IN (SELECT id FROM stories WHERE expires_at <= ?)'
        )
        .run(now);
      await db.prepare('DELETE FROM stories WHERE expires_at <= ?').run(now);
    } catch (err) {
      // Cleanup must never break the story response; retry on a later request.
      console.error('Expired story cleanup failed:', err);
      lastStoryCleanupAt = 0;
    } finally {
      storyCleanupInFlight = null;
    }
  })();
  return storyCleanupInFlight;
}

app.get('/api/stories', requireAuth, async (req, res) => {
  const meId = req.user.id;
  const now = Date.now();
  await cleanupExpiredStories(now);
  const rows = await db
    .prepare(
      `SELECT s.*, u.username, u.avatar_color, u.avatar_data,
              EXISTS(SELECT 1 FROM story_views sv WHERE sv.story_id = s.id AND sv.user_id = ?) AS viewed,
              (SELECT COUNT(*) FROM story_views sv WHERE sv.story_id = s.id) AS views_count
       FROM stories s
       JOIN users u ON u.id = s.user_id
       WHERE s.expires_at > ?
       ORDER BY s.created_at ASC`
    )
    .all(meId, now);

  const grouped = new Map();
  for (const row of rows) {
    if (!grouped.has(row.user_id)) {
      grouped.set(row.user_id, {
        user_id: row.user_id,
        username: row.username,
        avatar_color: row.avatar_color,
        avatar_data: row.avatar_data || null,
        has_unseen: false,
        items: [],
      });
    }
    const bucket = grouped.get(row.user_id);
    const viewed = Boolean(row.viewed);
    if (!viewed && row.user_id !== meId) {
      bucket.has_unseen = true;
    }
    bucket.items.push({
      id: row.id,
      text: row.text,
      bg_gradient: row.bg_gradient,
      image_data: row.image_data,
      media_type: row.media_type || (row.image_data ? 'image' : null),
      media_name: row.media_name || null,
      song_id: row.song_id || null,
      song_title: row.song_title || null,
      song_start: row.song_start ?? null,
      song_end: row.song_end ?? null,
      filter_name: row.filter_name || 'normal',
      created_at: row.created_at,
      expires_at: row.expires_at,
      viewed,
      views_count: row.views_count,
    });
  }

  // Put my own stories first if present
  const list = Array.from(grouped.values()).sort((a, b) => {
    if (a.user_id === meId) return -1;
    if (b.user_id === meId) return 1;
    if (a.has_unseen !== b.has_unseen) return a.has_unseen ? -1 : 1;
    return a.username.localeCompare(b.username);
  });

  res.json({ stories: list });
});

function normalizeSongId(raw) {
  if (typeof raw !== 'string' || !raw) return null;
  if (raw.startsWith('data:audio/')) {
    return raw.length <= 4 * 1024 * 1024 ? raw : null;
  }
  return raw.slice(0, 500);
}

app.post('/api/stories', requireAuth, async (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 280) : '';
  const media = parseMediaAttachment(req.body);
  if (media.error) return res.status(media.status).json({ error: media.error });
  const imageData = media.data;
  const bgGradient =
    typeof req.body?.bg_gradient === 'string' && req.body.bg_gradient.length <= 120
      ? req.body.bg_gradient
      : 'linear-gradient(135deg, #007a64, #00a884)';
  const songId = normalizeSongId(req.body?.song_id);
  const songTitle = typeof req.body?.song_title === 'string' ? req.body.song_title.slice(0, 140) : null;
  const { songStart, songEnd } = parseSongTrim(req.body, songId);
  const filterName = typeof req.body?.filter_name === 'string' ? req.body.filter_name.slice(0, 24) : 'normal';

  if (!text && !imageData) {
    return res.status(400).json({ error: 'Add text, photo, video, audio or a file to share a story.' });
  }

  const now = Date.now();
  await cleanupExpiredStories(now);
  const expiresAt = now + 24 * 60 * 60 * 1000;
  const info = await db
    .prepare(
      `INSERT INTO stories (user_id, text, bg_gradient, image_data, media_type, media_name, song_id, song_title, song_start, song_end, filter_name, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(req.user.id, text, bgGradient, imageData, media.type, media.name, songId, songTitle, songStart, songEnd, filterName, now, expiresAt);

  broadcastAll({ type: 'story:new', userId: req.user.id, storyId: Number(info.lastInsertRowid) });
  res.status(201).json({
    id: Number(info.lastInsertRowid),
    story: {
      id: Number(info.lastInsertRowid),
      media_type: media.type,
      media_name: media.name,
      song_id: songId,
      song_title: songTitle,
      song_start: songStart,
      song_end: songEnd,
    },
    media_type: media.type,
    media_name: media.name,
    song_start: songStart,
    song_end: songEnd,
  });
});

app.post('/api/stories/:id/view', requireAuth, async (req, res) => {
  const storyId = Number(req.params.id);
  if (!Number.isInteger(storyId) || storyId <= 0) {
    return res.status(400).json({ error: 'Invalid story ID.' });
  }
  const story = await db.prepare('SELECT id FROM stories WHERE id = ?').get(storyId);
  if (!story) return res.status(404).json({ error: 'Story not found.' });
  await db.prepare(
    'INSERT OR IGNORE INTO story_views (story_id, user_id, viewed_at) VALUES (?, ?, ?)'
  ).run(storyId, req.user.id, Date.now());
  res.json({ ok: true });
});

app.delete('/api/stories/:id', requireAuth, async (req, res) => {
  const storyId = Number(req.params.id);
  if (!Number.isInteger(storyId) || storyId <= 0) {
    return res.status(400).json({ error: 'Invalid story ID.' });
  }
  const info = await db
    .prepare('DELETE FROM stories WHERE id = ? AND user_id = ?')
    .run(storyId, req.user.id);
  if (info.changes === 0) {
    return res.status(404).json({ error: 'Story not found or not yours.' });
  }
  broadcastAll({ type: 'story:deleted', storyId, userId: req.user.id });
  res.json({ ok: true });
});

// --- Community Feed (Posts, Likes, Comments, Bookmarks) ---

async function formatPostRow(row, meId) {
  const comments = await db
    .prepare(
      `SELECT c.id, c.content, c.created_at, u.id AS user_id, u.username, u.avatar_color
       FROM post_comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.post_id = ?
       ORDER BY c.created_at ASC`
    )
    .all(row.id);

  return {
    id: row.id,
    user_id: row.user_id,
    username: row.username,
    avatar_color: row.avatar_color,
    avatar_data: row.avatar_data || null,
    caption: row.caption,
    image_data: row.image_data,
    song_id: row.song_id || null,
    song_title: row.song_title || null,
    song_start: row.song_start ?? null,
    song_end: row.song_end ?? null,
    filter_name: row.filter_name || 'normal',
    created_at: row.created_at,
    likes_count: row.likes_count,
    liked_by_me: Boolean(row.liked_by_me),
    bookmarked_by_me: Boolean(row.bookmarked_by_me),
    comments,
  };
}

app.get('/api/posts', requireAuth, async (req, res) => {
  const meId = req.user.id;
  const savedOnly = req.query.saved === '1';
  const rows = await db
    .prepare(
      `SELECT p.*, u.username, u.avatar_color, u.avatar_data,
              (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) AS likes_count,
              EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = ?) AS liked_by_me,
              EXISTS(SELECT 1 FROM post_bookmarks pb WHERE pb.post_id = p.id AND pb.user_id = ?) AS bookmarked_by_me
       FROM posts p
       JOIN users u ON u.id = p.user_id
       ${savedOnly ? 'WHERE EXISTS(SELECT 1 FROM post_bookmarks pb2 WHERE pb2.post_id = p.id AND pb2.user_id = ?)' : ''}
       ORDER BY p.created_at DESC
       LIMIT 100`
    )
    .all(...(savedOnly ? [meId, meId, meId] : [meId, meId]));

  res.json({ posts: await Promise.all(rows.map((r) => formatPostRow(r, meId))) });
});

app.post('/api/posts', requireAuth, async (req, res) => {
  const caption = typeof req.body?.caption === 'string' ? req.body.caption.trim().slice(0, 1000) : '';
  const imageData =
    typeof req.body?.image_data === 'string' && req.body.image_data.startsWith('data:image/')
      ? req.body.image_data
      : null;
  const songId = normalizeSongId(req.body?.song_id);
  const songTitle = typeof req.body?.song_title === 'string' ? req.body.song_title.slice(0, 140) : null;
  const { songStart, songEnd } = parseSongTrim(req.body, songId);
  const filterName = typeof req.body?.filter_name === 'string' ? req.body.filter_name.slice(0, 24) : 'normal';

  if (!caption && !imageData) {
    return res.status(400).json({ error: 'Write a caption or attach a photo to post.' });
  }

  const now = Date.now();
  const info = await db
    .prepare(
      'INSERT INTO posts (user_id, caption, image_data, song_id, song_title, song_start, song_end, filter_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
    )
    .run(req.user.id, caption, imageData, songId, songTitle, songStart, songEnd, filterName, now);

  const post = {
    id: Number(info.lastInsertRowid),
    user_id: req.user.id,
    username: req.user.username,
    avatar_color: req.user.avatar_color,
    avatar_data: req.user.avatar_data || null,
    caption,
    image_data: imageData,
    song_id: songId,
    song_title: songTitle,
    song_start: songStart,
    song_end: songEnd,
    filter_name: filterName,
    created_at: now,
    likes_count: 0,
    liked_by_me: false,
    bookmarked_by_me: false,
    comments: [],
  };

  broadcastAll({ type: 'post:new', post }, req.user.id);
  res.status(201).json({ post });
});

app.post('/api/posts/:id/like', requireAuth, async (req, res) => {
  const postId = parsePositiveId(req.params.id);
  if (!postId) return res.status(400).json({ error: 'Invalid post ID.' });
  const post = await db.prepare('SELECT id FROM posts WHERE id = ?').get(postId);
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  const existing = await db
    .prepare('SELECT 1 FROM post_likes WHERE post_id = ? AND user_id = ?')
    .get(postId, req.user.id);
  let liked = false;
  if (existing) {
    await db.prepare('DELETE FROM post_likes WHERE post_id = ? AND user_id = ?').run(postId, req.user.id);
  } else {
    await db.prepare('INSERT INTO post_likes (post_id, user_id, created_at) VALUES (?, ?, ?)').run(
      postId,
      req.user.id,
      Date.now()
    );
    liked = true;
  }
  const count = (await db.prepare('SELECT COUNT(*) AS cnt FROM post_likes WHERE post_id = ?').get(postId))?.cnt || 0;
  res.json({ liked, likes_count: count });
});

app.post('/api/posts/:id/bookmark', requireAuth, async (req, res) => {
  const postId = parsePositiveId(req.params.id);
  if (!postId) return res.status(400).json({ error: 'Invalid post ID.' });
  const post = await db.prepare('SELECT id FROM posts WHERE id = ?').get(postId);
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  const existing = await db
    .prepare('SELECT 1 FROM post_bookmarks WHERE post_id = ? AND user_id = ?')
    .get(postId, req.user.id);
  let bookmarked = false;
  if (existing) {
    await db.prepare('DELETE FROM post_bookmarks WHERE post_id = ? AND user_id = ?').run(
      postId,
      req.user.id
    );
  } else {
    await db.prepare('INSERT INTO post_bookmarks (post_id, user_id, created_at) VALUES (?, ?, ?)').run(
      postId,
      req.user.id,
      Date.now()
    );
    bookmarked = true;
  }
  res.json({ bookmarked });
});

app.post('/api/posts/:id/comments', requireAuth, async (req, res) => {
  const postId = parsePositiveId(req.params.id);
  if (!postId) return res.status(400).json({ error: 'Invalid post ID.' });
  const post = await db.prepare('SELECT id FROM posts WHERE id = ?').get(postId);
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  const content = typeof req.body?.content === 'string' ? req.body.content.trim().slice(0, 400) : '';
  if (!content) {
    return res.status(400).json({ error: 'Comment cannot be empty.' });
  }
  const now = Date.now();
  const info = await db
    .prepare('INSERT INTO post_comments (post_id, user_id, content, created_at) VALUES (?, ?, ?, ?)')
    .run(postId, req.user.id, content, now);

  res.status(201).json({
    comment: {
      id: Number(info.lastInsertRowid),
      user_id: req.user.id,
      username: req.user.username,
      avatar_color: req.user.avatar_color,
      content,
      created_at: now,
    },
  });
});

app.delete('/api/posts/:id', requireAuth, async (req, res) => {
  const postId = parsePositiveId(req.params.id);
  if (!postId) return res.status(400).json({ error: 'Invalid post ID.' });
  const info = await db
    .prepare('DELETE FROM posts WHERE id = ? AND user_id = ?')
    .run(postId, req.user.id);
  if (info.changes === 0) {
    return res.status(404).json({ error: 'Post not found or not yours.' });
  }
  res.json({ ok: true });
});

// --- Devotee Profiles & Follow ---

app.get('/api/users/:id/profile', requireAuth, async (req, res) => {
  const targetId = parsePositiveId(req.params.id);
  if (!targetId) return res.status(400).json({ error: 'Invalid user ID.' });
  const meId = req.user.id;
  const user = await db
    .prepare('SELECT id, username, avatar_color, avatar_data, bio, last_seen, created_at FROM users WHERE id = ?')
    .get(targetId);
  if (!user) return res.status(404).json({ error: 'User not found.' });

  const followersCount =
    (await db.prepare('SELECT COUNT(*) AS cnt FROM follows WHERE following_id = ?').get(targetId))?.cnt || 0;
  const followingCount =
    (await db.prepare('SELECT COUNT(*) AS cnt FROM follows WHERE follower_id = ?').get(targetId))?.cnt || 0;
  const isFollowing = Boolean(
    await db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?').get(meId, targetId)
  );

  const postsRows = await db
    .prepare(
      `SELECT p.*, u.username, u.avatar_color, u.avatar_data,
              (SELECT COUNT(*) FROM post_likes pl WHERE pl.post_id = p.id) AS likes_count,
              EXISTS(SELECT 1 FROM post_likes pl WHERE pl.post_id = p.id AND pl.user_id = ?) AS liked_by_me,
              EXISTS(SELECT 1 FROM post_bookmarks pb WHERE pb.post_id = p.id AND pb.user_id = ?) AS bookmarked_by_me
       FROM posts p
       JOIN users u ON u.id = p.user_id
       WHERE p.user_id = ?
       ORDER BY p.created_at DESC`
    )
    .all(meId, meId, targetId);

  const blockedByMe = Boolean(
    await db
      .prepare('SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?')
      .get(meId, targetId)
  );

  res.json({
    user: { ...user, online: isUserOnline(targetId) },
    followers_count: followersCount,
    following_count: followingCount,
    is_following: isFollowing,
    is_blocked_by_me: blockedByMe,
    posts: await Promise.all(postsRows.map((r) => formatPostRow(r, meId))),
  });
});

app.post('/api/users/:id/follow', requireAuth, async (req, res) => {
  const targetId = parsePositiveId(req.params.id);
  if (!targetId) return res.status(400).json({ error: 'Invalid user ID.' });
  if (targetId === req.user.id) {
    return res.status(400).json({ error: 'You cannot follow yourself.' });
  }
  const target = await db.prepare('SELECT id FROM users WHERE id = ?').get(targetId);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  const existing = await db
    .prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?')
    .get(req.user.id, targetId);
  let following = false;
  if (existing) {
    await db.prepare('DELETE FROM follows WHERE follower_id = ? AND following_id = ?').run(
      req.user.id,
      targetId
    );
  } else {
    await db.prepare('INSERT INTO follows (follower_id, following_id, created_at) VALUES (?, ?, ?)').run(
      req.user.id,
      targetId,
      Date.now()
    );
    following = true;
  }
  const followersCount =
    (await db.prepare('SELECT COUNT(*) AS cnt FROM follows WHERE following_id = ?').get(targetId))?.cnt || 0;
  res.json({ following, followers_count: followersCount });
});

// --- Block, Report & Admin ---

app.post('/api/users/:id/block', requireAuth, async (req, res) => {
  const targetId = parsePositiveId(req.params.id);
  if (!targetId) return res.status(400).json({ error: 'Invalid user ID.' });
  if (targetId === req.user.id) {
    return res.status(400).json({ error: 'You cannot block yourself.' });
  }
  const target = await db.prepare('SELECT id FROM users WHERE id = ?').get(targetId);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  await db
    .prepare(
      'INSERT OR IGNORE INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)'
    )
    .run(req.user.id, targetId, Date.now());
  res.json({ ok: true, blocked: true });
});

app.delete('/api/users/:id/block', requireAuth, async (req, res) => {
  const targetId = parsePositiveId(req.params.id);
  if (!targetId) return res.status(400).json({ error: 'Invalid user ID.' });
  await db
    .prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?')
    .run(req.user.id, targetId);
  res.json({ ok: true, blocked: false });
});

app.post('/api/reports', requireAuth, async (req, res) => {
  const targetType = typeof req.body?.target_type === 'string' ? req.body.target_type : '';
  const targetId = parsePositiveId(req.body?.target_id);
  const reason =
    typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
  const tables = { user: 'users', post: 'posts', message: 'messages' };
  if (!tables[targetType] || !targetId || !reason) {
    return res.status(400).json({ error: 'Invalid report.' });
  }
  if (targetType === 'user' && targetId === req.user.id) {
    return res.status(400).json({ error: 'You cannot report yourself.' });
  }
  const target = await db.prepare(`SELECT id FROM ${tables[targetType]} WHERE id = ?`).get(targetId);
  if (!target) return res.status(404).json({ error: 'Reported item not found.' });
  const info = await db
    .prepare(
      'INSERT INTO reports (reporter_id, target_type, target_id, reason, created_at) VALUES (?, ?, ?, ?, ?)'
    )
    .run(req.user.id, targetType, targetId, reason, Date.now());
  res.status(201).json({ ok: true, id: Number(info.lastInsertRowid) });
});

// Admin is whoever's username matches the ADMIN_USERNAME environment
// variable on Render (case-insensitive, surrounding spaces ignored).
function isAdminUsername(username) {
  const adminUsername = String(process.env.ADMIN_USERNAME || '').replace(/\s+/g, '').toLowerCase();
  return Boolean(adminUsername) && String(username || '').replace(/\s+/g, '').toLowerCase() === adminUsername;
}

function requireAdmin(req, res, next) {
  if (!isAdminUsername(req.user.username)) {
    return res.status(403).json({ error: 'Admin access required.' });
  }
  return next();
}

app.get('/api/admin/users', requireAuth, requireAdmin, async (req, res) => {
  const rows = await db
    .prepare(
      `SELECT u.id, u.username, u.created_at, u.last_seen, u.is_banned,
              (SELECT COUNT(*) FROM messages m WHERE m.sender_id = u.id) AS message_count,
              (SELECT COUNT(*) FROM posts p WHERE p.user_id = u.id) AS post_count
       FROM users u
       ORDER BY u.id ASC`
    )
    .all();
  const users = rows.map((u) => ({
    id: u.id,
    username: u.username,
    created_at: u.created_at,
    last_seen: u.last_seen,
    message_count: Number(u.message_count) || 0,
    post_count: Number(u.post_count) || 0,
    is_banned: Boolean(u.is_banned),
    is_admin: isAdminUsername(u.username),
  }));
  res.json({ users });
});

app.get('/api/admin/reports', requireAuth, requireAdmin, async (req, res) => {
  const reports = await db
    .prepare(
      `SELECT r.id, r.target_type, r.target_id, r.reason, r.status, r.created_at,
              u.username AS reporter_username
       FROM reports r
       JOIN users u ON u.id = r.reporter_id
       ORDER BY r.id DESC
       LIMIT 200`
    )
    .all();
  res.json({ reports });
});


// Admin can reset (never view) another user's password. Existing passwords
// are scrypt-hashed and can never be shown. Resetting deletes all of that
// user's sessions, so they must sign in again with the temporary password
// given by the admin. A generated temporary password is returned ONCE to
// the admin only and is never stored in plaintext or logged.
async function applyAdminPasswordReset(req, res, password) {
  const targetId = parsePositiveId(req.params.id);
  if (!targetId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return null;
  }
  if (targetId === req.user.id) {
    res.status(400).json({ error: 'You cannot reset your own password here.' });
    return null;
  }
  const target = await db.prepare('SELECT id, username FROM users WHERE id = ?').get(targetId);
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return null;
  }
  if (isAdminUsername(target.username)) {
    res.status(400).json({ error: 'The admin account password cannot be reset here.' });
    return null;
  }
  await db
    .prepare('UPDATE users SET password_hash = ? WHERE id = ?')
    .run(hashPassword(password), targetId);
  await db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
  const sockets = onlineSockets.get(targetId);
  if (sockets) {
    for (const ws of sockets) {
      try { ws.close(4001, 'Password reset by admin'); } catch { /* already closed */ }
    }
    onlineSockets.delete(targetId);
  }
  return target;
}

function generateTemporaryPassword() {
  // Unambiguous alphabet (no 0/O, 1/l/I) so Ravi can read it out to a friend.
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const chars = Array.from({ length: 12 }, () => alphabet[crypto.randomInt(alphabet.length)]);
  return `${chars.slice(0, 4).join('')}-${chars.slice(4, 8).join('')}-${chars.slice(8, 12).join('')}`;
}

app.post('/api/admin/users/:id/reset-password', requireAuth, requireAdmin, async (req, res) => {
  const pCheck = validatePassword(req.body?.password ?? req.body?.new_password ?? req.body?.temp_password);
  if (!pCheck.ok) return res.status(400).json({ error: pCheck.error });
  const target = await applyAdminPasswordReset(req, res, pCheck.password);
  if (!target) return undefined;
  return res.json({ ok: true });
});

// One-tap help for a friend who forgot their password: the server creates
// a strong temporary password, saves only its hash, and shows it once to
// the admin so he can give it to that friend.
app.post('/api/admin/users/:id/generate-temp-password', requireAuth, requireAdmin, async (req, res) => {
  const temporaryPassword = generateTemporaryPassword();
  const target = await applyAdminPasswordReset(req, res, temporaryPassword);
  if (!target) return undefined;
  res.setHeader('Cache-Control', 'no-store');
  return res.json({ ok: true, username: target.username, temporary_password: temporaryPassword });
});

app.delete('/api/admin/users/:id', requireAuth, requireAdmin, async (req, res) => {
  const targetId = parsePositiveId(req.params.id);
  if (!targetId) return res.status(400).json({ error: 'Invalid user ID.' });
  if (targetId === req.user.id) {
    return res.status(400).json({ error: 'You cannot delete your own account.' });
  }
  const target = await db.prepare('SELECT id, username FROM users WHERE id = ?').get(targetId);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (isAdminUsername(target.username)) {
    return res.status(400).json({ error: 'The admin account cannot be deleted.' });
  }
  // Delete dependent rows explicitly in a safe order. Foreign-key cascades
  // are declared in the schema, but enforcement depends on the database
  // connection (Turso/libSQL), so do not rely on cascade alone.
  const del = (sql) => db.prepare(sql).run(targetId);
  await db
    .prepare(
      `DELETE FROM message_reactions
       WHERE user_id = ? OR message_id IN (SELECT id FROM messages WHERE sender_id = ? OR receiver_id = ?)`
    )
    .run(targetId, targetId, targetId);
  await db
    .prepare(
      `DELETE FROM reports
       WHERE reporter_id = ?
          OR (target_type = 'user' AND target_id = ?)
          OR (target_type = 'post' AND target_id IN (SELECT id FROM posts WHERE user_id = ?))
          OR (target_type = 'message' AND target_id IN (SELECT id FROM messages WHERE sender_id = ?))`
    )
    .run(targetId, targetId, targetId, targetId);
  await db
    .prepare('DELETE FROM post_likes WHERE user_id = ? OR post_id IN (SELECT id FROM posts WHERE user_id = ?)')
    .run(targetId, targetId);
  await db
    .prepare('DELETE FROM post_bookmarks WHERE user_id = ? OR post_id IN (SELECT id FROM posts WHERE user_id = ?)')
    .run(targetId, targetId);
  await db
    .prepare('DELETE FROM post_comments WHERE user_id = ? OR post_id IN (SELECT id FROM posts WHERE user_id = ?)')
    .run(targetId, targetId);
  await db
    .prepare('DELETE FROM story_views WHERE user_id = ? OR story_id IN (SELECT id FROM stories WHERE user_id = ?)')
    .run(targetId, targetId);
  await del('DELETE FROM stories WHERE user_id = ?');
  await del('DELETE FROM posts WHERE user_id = ?');
  await db
    .prepare(
      `UPDATE messages SET reply_to_id = NULL
       WHERE reply_to_id IN (SELECT id FROM messages WHERE sender_id = ? OR receiver_id = ?)`
    )
    .run(targetId, targetId);
  await db
    .prepare('DELETE FROM messages WHERE sender_id = ? OR receiver_id = ?')
    .run(targetId, targetId);
  // Groups the user created: hand ownership to the earliest remaining
  // member so the group survives; delete groups left with nobody in them.
  const createdGroups = await db
    .prepare('SELECT id FROM groups WHERE created_by = ?')
    .all(targetId);
  for (const g of createdGroups) {
    const nextOwner = await db
      .prepare(
        'SELECT user_id FROM group_members WHERE group_id = ? AND user_id != ? ORDER BY joined_at ASC LIMIT 1'
      )
      .get(g.id, targetId);
    if (nextOwner) {
      await db.prepare('UPDATE groups SET created_by = ? WHERE id = ?').run(nextOwner.user_id, g.id);
    } else {
      await db.prepare('DELETE FROM messages WHERE group_id = ?').run(g.id);
      await db.prepare('DELETE FROM group_members WHERE group_id = ?').run(g.id);
      await db.prepare('DELETE FROM groups WHERE id = ?').run(g.id);
    }
  }
  await del('DELETE FROM group_members WHERE user_id = ?');
  await db
    .prepare('DELETE FROM follows WHERE follower_id = ? OR following_id = ?')
    .run(targetId, targetId);
  await db
    .prepare('DELETE FROM blocks WHERE blocker_id = ? OR blocked_id = ?')
    .run(targetId, targetId);
  await db
    .prepare('DELETE FROM dm_clears WHERE user_id = ? OR other_id = ?')
    .run(targetId, targetId);
  await del('DELETE FROM sessions WHERE user_id = ?');
  await del('DELETE FROM users WHERE id = ?');
  // Kick any live sockets of the deleted user and tell everyone else.
  const sockets = onlineSockets.get(targetId);
  if (sockets) {
    for (const ws of sockets) {
      try { ws.close(4003, 'Account deleted'); } catch { /* already closed */ }
    }
    onlineSockets.delete(targetId);
  }
  broadcastAll({ type: 'user:deleted', userId: targetId }, req.user.id);
  res.json({ ok: true });
});

// ---------- Admin Power Pack: stats, ban, moderation, announcement ----------

function closeUserSockets(userId, code, reason) {
  const sockets = onlineSockets.get(userId);
  if (!sockets) return;
  for (const ws of sockets) {
    try { ws.close(code, reason); } catch { /* already closed */ }
  }
  onlineSockets.delete(userId);
}

app.get('/api/admin/stats', requireAuth, requireAdmin, async (req, res) => {
  const now = Date.now();
  const weekAgo = now - 7 * 24 * 60 * 60 * 1000;
  const row = await db
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM users) AS total_users,
         (SELECT COUNT(*) FROM messages) AS total_messages,
         (SELECT COUNT(*) FROM groups) AS total_groups,
         (SELECT COUNT(*) FROM posts) AS total_posts,
         (SELECT COUNT(*) FROM stories WHERE expires_at > ?) AS active_stories,
         (SELECT COUNT(*) FROM reports) AS total_reports,
         (SELECT COUNT(*) FROM users WHERE created_at >= ?) AS new_users_last_7_days,
         (SELECT COUNT(*) FROM users WHERE is_banned = 1) AS banned_users`
    )
    .get(now, weekAgo);
  const stats = {
    total_users: Number(row.total_users) || 0,
    total_messages: Number(row.total_messages) || 0,
    total_groups: Number(row.total_groups) || 0,
    total_posts: Number(row.total_posts) || 0,
    active_stories: Number(row.active_stories) || 0,
    total_reports: Number(row.total_reports) || 0,
    new_users_last_7_days: Number(row.new_users_last_7_days) || 0,
    banned_users: Number(row.banned_users) || 0,
  };
  res.json({ stats });
});

// Shared validation for ban/unban targets. Returns target or null (response sent).
async function adminBanTarget(req, res, action) {
  const targetId = parsePositiveId(req.params.id);
  if (!targetId) {
    res.status(400).json({ error: 'Invalid user ID.' });
    return null;
  }
  if (targetId === req.user.id) {
    res.status(400).json({ error: `You cannot ${action} your own account.` });
    return null;
  }
  const target = await db.prepare('SELECT id, username, is_banned FROM users WHERE id = ?').get(targetId);
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return null;
  }
  if (isAdminUsername(target.username)) {
    res.status(400).json({ error: `The admin account cannot be ${action === 'ban' ? 'banned' : 'unbanned'}.` });
    return null;
  }
  return target;
}

// Banning keeps the account (so the same username cannot simply
// re-register), deletes all sessions and closes live sockets. Login then
// returns a clear 403 and any old token is invalid via getUserByToken.
app.post('/api/admin/users/:id/ban', requireAuth, requireAdmin, async (req, res) => {
  const target = await adminBanTarget(req, res, 'ban');
  if (!target) return undefined;
  await db.prepare('UPDATE users SET is_banned = 1 WHERE id = ?').run(target.id);
  await db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
  closeUserSockets(target.id, 4003, 'Account suspended by admin');
  broadcastAll({ type: 'user:banned', userId: target.id }, req.user.id);
  return res.json({ ok: true, is_banned: true });
});

app.post('/api/admin/users/:id/unban', requireAuth, requireAdmin, async (req, res) => {
  const target = await adminBanTarget(req, res, 'unban');
  if (!target) return undefined;
  await db.prepare('UPDATE users SET is_banned = 0 WHERE id = ?').run(target.id);
  broadcastAll({ type: 'user:unbanned', userId: target.id }, req.user.id);
  return res.json({ ok: true, is_banned: false });
});

// Recent feed posts for moderation (never returns the image payload).
app.get('/api/admin/posts', requireAuth, requireAdmin, async (req, res) => {
  const rows = await db
    .prepare(
      `SELECT p.id, p.user_id, p.caption, p.created_at,
              (p.image_data IS NOT NULL) AS has_media,
              u.username AS author_username
       FROM posts p
       JOIN users u ON u.id = p.user_id
       ORDER BY p.created_at DESC, p.id DESC
       LIMIT 50`
    )
    .all();
  res.json({
    posts: rows.map((r) => ({
      id: r.id,
      user_id: r.user_id,
      author_username: r.author_username,
      caption: String(r.caption || '').slice(0, 140),
      has_media: Boolean(r.has_media),
      created_at: r.created_at,
    })),
  });
});

app.delete('/api/admin/posts/:id', requireAuth, requireAdmin, async (req, res) => {
  const postId = parsePositiveId(req.params.id);
  if (!postId) return res.status(400).json({ error: 'Invalid post ID.' });
  const post = await db.prepare('SELECT id, user_id FROM posts WHERE id = ?').get(postId);
  if (!post) return res.status(404).json({ error: 'Post not found.' });
  await db.prepare('DELETE FROM post_likes WHERE post_id = ?').run(postId);
  await db.prepare('DELETE FROM post_bookmarks WHERE post_id = ?').run(postId);
  await db.prepare('DELETE FROM post_comments WHERE post_id = ?').run(postId);
  await db
    .prepare("DELETE FROM reports WHERE target_type = 'post' AND target_id = ?")
    .run(postId);
  await db.prepare('DELETE FROM posts WHERE id = ?').run(postId);
  broadcastAll({ type: 'post:deleted', postId, userId: post.user_id });
  return res.json({ ok: true });
});

// Recent active stories for moderation (never returns the media payload).
app.get('/api/admin/stories', requireAuth, requireAdmin, async (req, res) => {
  const rows = await db
    .prepare(
      `SELECT s.id, s.user_id, s.text, s.media_type, s.media_name,
              s.created_at, s.expires_at,
              (s.image_data IS NOT NULL) AS has_media,
              u.username AS author_username
       FROM stories s
       JOIN users u ON u.id = s.user_id
       WHERE s.expires_at > ?
       ORDER BY s.created_at DESC, s.id DESC
       LIMIT 50`
    )
    .all(Date.now());
  res.json({
    stories: rows.map((r) => ({
      id: r.id,
      user_id: r.user_id,
      author_username: r.author_username,
      text: String(r.text || '').slice(0, 140),
      media_type: r.media_type || (r.has_media ? 'image' : null),
      media_name: r.media_name || null,
      has_media: Boolean(r.has_media),
      created_at: r.created_at,
      expires_at: r.expires_at,
    })),
  });
});

app.delete('/api/admin/stories/:id', requireAuth, requireAdmin, async (req, res) => {
  const storyId = parsePositiveId(req.params.id);
  if (!storyId) return res.status(400).json({ error: 'Invalid story ID.' });
  const story = await db.prepare('SELECT id, user_id FROM stories WHERE id = ?').get(storyId);
  if (!story) return res.status(404).json({ error: 'Story not found.' });
  await db.prepare('DELETE FROM story_views WHERE story_id = ?').run(storyId);
  await db.prepare('DELETE FROM stories WHERE id = ?').run(storyId);
  broadcastAll({ type: 'story:deleted', storyId, userId: story.user_id });
  return res.json({ ok: true });
});

// Dismiss (delete) a report once the admin has handled it.
app.delete('/api/admin/reports/:id', requireAuth, requireAdmin, async (req, res) => {
  const reportId = parsePositiveId(req.params.id);
  if (!reportId) return res.status(400).json({ error: 'Invalid report ID.' });
  const info = await db.prepare('DELETE FROM reports WHERE id = ?').run(reportId);
  if (!info.changes) return res.status(404).json({ error: 'Report not found.' });
  return res.json({ ok: true });
});

// Announcement banner shown to every signed-in user until dismissed.
app.get('/api/announcement', requireAuth, async (req, res) => {
  const row = await db
    .prepare("SELECT value, updated_at FROM settings WHERE key = 'announcement'")
    .get();
  res.json({
    announcement: row?.value || null,
    updated_at: row?.updated_at || null,
  });
});

app.put('/api/admin/announcement', requireAuth, requireAdmin, async (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
  if (!text) {
    return res.status(400).json({ error: 'Announcement text cannot be empty.' });
  }
  if (text.length > 300) {
    return res.status(400).json({ error: 'Announcement must be 300 characters or less.' });
  }
  const now = Date.now();
  await db
    .prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES ('announcement', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
    .run(text, now);
  broadcastAll({ type: 'announcement:updated', announcement: text, updated_at: now });
  return res.json({ ok: true, announcement: text, updated_at: now });
});

app.delete('/api/admin/announcement', requireAuth, requireAdmin, async (req, res) => {
  await db.prepare("DELETE FROM settings WHERE key = 'announcement'").run();
  broadcastAll({ type: 'announcement:updated', announcement: null, updated_at: null });
  return res.json({ ok: true, announcement: null });
});

function parseDurationText(str) {
  if (!str || typeof str !== 'string') return null;
  const parts = str.split(':').map((n) => Number(n));
  if (parts.some((n) => !Number.isFinite(n))) return null;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return null;
}

app.get('/api/music/search-yt', requireAuth, async (req, res) => {
  const q = typeof req.query.q === 'string' && req.query.q.trim() ? req.query.q.trim() : 'swaminarayan dhun';
  try {
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`;
    const r = await fetch(searchUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    const html = await r.text();
    const marker = 'ytInitialData = ';
    const idx = html.indexOf(marker);
    if (idx === -1) return res.json({ songs: [] });
    const sub = html.slice(idx + marker.length);
    const end = sub.indexOf(';</script>');
    if (end === -1) return res.json({ songs: [] });
    const data = JSON.parse(sub.slice(0, end));
    const sections = data?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
    const items = [];
    for (const sec of sections) {
      const list = sec?.itemSectionRenderer?.contents || [];
      for (const c of list) {
        const v = c?.videoRenderer;
        if (!v || !v.videoId || !v.lengthText?.simpleText) continue;
        const navUrl = v.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url || '';
        if (navUrl.startsWith('/shorts/')) continue;
        const dur = parseDurationText(v.lengthText.simpleText);
        if (dur && (dur < 45 || dur > 1200)) continue; // skip shorts (<45s) and >20min streams
        const title = v.title?.runs?.map((r2) => r2.text).join('') || 'Unknown Track';
        if (/#shorts\b/i.test(title)) continue;
        const author = v.ownerText?.runs?.[0]?.text || 'YouTube Music';
        items.push({
          id: `yt:${v.videoId}`,
          title,
          artist: `${author} • ${v.lengthText.simpleText}`,
          artwork: `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg`,
          duration: dur || 180,
          full: true,
        });
        if (items.length >= 20) break;
      }
      if (items.length >= 20) break;
    }
    res.json({ songs: items });
  } catch {
    res.json({ songs: [] });
  }
});

app.get('/api/music/search-full', requireAuth, async (req, res) => {
  const q = typeof req.query.q === 'string' && req.query.q.trim() ? req.query.q.trim() : 'swaminarayan';
  try {
    const searchUrl = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(
      `${q} AND mediatype:audio`
    )}&fl[]=identifier&fl[]=title&fl[]=creator&rows=10&output=json`;
    const sr = await fetch(searchUrl);
    const sdata = await sr.json();
    const docs = sdata?.response?.docs || [];

    const resolved = await Promise.all(
      docs.map(async (doc) => {
        try {
          const mr = await fetch(`https://archive.org/metadata/${encodeURIComponent(doc.identifier)}/files`);
          const mdata = await mr.json();
          const files = mdata?.result || [];
          const audioFile =
            files.find((f) => /\.mp3$/i.test(f.name || '') && (!f.size || Number(f.size) < 25 * 1024 * 1024)) ||
            files.find((f) => /\.(mp3|m4a|ogg)$/i.test(f.name || '') && f.source === 'original') ||
            files.find((f) => /\.(mp3|m4a|ogg)$/i.test(f.name || ''));
          if (!audioFile) return null;
          const fileUrl = `https://archive.org/download/${encodeURIComponent(doc.identifier)}/${encodeURIComponent(
            audioFile.name
          )}`;
          return {
            id: fileUrl,
            title: doc.title || audioFile.name,
            artist: doc.creator || 'Internet Archive (Full Song)',
            artwork: `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
            previewUrl: fileUrl,
            full: true,
          };
        } catch {
          return null;
        }
      })
    );
    res.json({ songs: resolved.filter(Boolean) });
  } catch {
    res.json({ songs: [] });
  }
});

app.get('/api/music/search', requireAuth, async (req, res) => {
  const q = typeof req.query.q === 'string' && req.query.q.trim() ? req.query.q.trim() : 'swaminarayan';
  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&media=music&entity=song&limit=25`;
    const r = await fetch(url);
    const data = await r.json();
    const songs = (data.results || [])
      .filter((item) => item.previewUrl)
      .map((item) => ({
        id: item.previewUrl,
        title: item.trackName || 'Unknown Track',
        artist: item.artistName || 'Unknown Artist',
        artwork: item.artworkUrl100 || item.artworkUrl60 || '',
        previewUrl: item.previewUrl,
      }));
    res.json({ songs });
  } catch {
    res.json({ songs: [] });
  }
});

// Return JSON errors (never an HTML stack page) and keep the server alive.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (res.headersSent) return;
  if (err.type === 'entity.too.large' || err.status === 413) {
    return res.status(413).json({ error: 'File is too large. Maximum size is 4 MB.' });
  }
  console.error('Request error:', err);
  res.status(err.status || 500).json({ error: 'Server error. Please try again.' });
});

// --- HTTP + WebSocket Server ---

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8 * 1024 * 1024 });

// Keep WebSocket connections alive behind cloud proxies (Render)
const wsHeartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.ping();
    }
  }
}, 25000);
wsHeartbeat.unref();

wss.on('connection', async (ws, req) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const token = url.searchParams.get('token');
  const user = await getUserByToken(db, token).catch(() => null);

  if (!user) {
    ws.close(4001, 'Unauthorized');
    return;
  }

  const userId = user.id;
  if (!onlineSockets.has(userId)) {
    onlineSockets.set(userId, new Set());
  }
  const userSet = onlineSockets.get(userId);
  const wasOffline = userSet.size === 0;
  userSet.add(ws);

  const now = Date.now();
  await db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now, userId);

  if (wasOffline) {
    broadcastAll({ type: 'presence', userId, online: true, last_seen: now }, userId);
  }

  const sendTimestamps = [];

  ws.on('message', async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    try {
    if (msg.type === 'dm:send' || msg.type === 'group:send') {
      const nowTs = Date.now();
      while (sendTimestamps.length && nowTs - sendTimestamps[0] > 60 * 1000) {
        sendTimestamps.shift();
      }
      if (sendTimestamps.length >= 120) {
        ws.send(
          JSON.stringify({
            type: 'message:error',
            clientTempId: msg.clientTempId || null,
            error: 'Too many messages. Please wait a minute and try again.',
          })
        );
        return;
      }
      sendTimestamps.push(nowTs);
    }
    if (msg.type === 'dm:send') {
      const receiverId = Number(msg.receiverId);
      const content = typeof msg.content === 'string' ? msg.content.trim() : '';
      const media = parseMediaAttachment(msg);
      if (media.error) {
        ws.send(JSON.stringify({ type: 'message:error', clientTempId: msg.clientTempId || null, error: media.error }));
        return;
      }
      if (!Number.isInteger(receiverId) || receiverId <= 0 || (!content && !media.data) || content.length > 4000) {
        return;
      }
      const receiver = await db.prepare('SELECT id FROM users WHERE id = ?').get(receiverId);
      if (!receiver) return;
      if (await isBlockedEither(userId, receiverId)) {
        ws.send(
          JSON.stringify({
            type: 'message:error',
            clientTempId: msg.clientTempId || null,
            error: 'You cannot message this user.',
          })
        );
        return;
      }
      const replyToId = await parseReplyToId(msg.replyToId, {
        type: 'dm',
        userId,
        otherId: receiverId,
      });

      const ts = Date.now();
      const info = await db
        .prepare(
          `INSERT INTO messages (sender_id, receiver_id, group_id, content, image_data, media_type, media_name, reply_to_id, created_at)
           VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?)`
        )
        .run(userId, receiverId, content, media.data, media.type, media.name, replyToId, ts);

      const saved = await getMessageById(Number(info.lastInsertRowid), userId);
      sendToUser(userId, { type: 'dm:new', message: saved, clientTempId: msg.clientTempId || null });
      if (receiverId !== userId) {
        sendToUser(receiverId, { type: 'dm:new', message: saved });
      }
    } else if (msg.type === 'dm:read') {
      const friendId = Number(msg.friendId);
      if (!Number.isInteger(friendId) || friendId <= 0) return;
      const ts = Date.now();
      const info = await db
        .prepare(
          `UPDATE messages
           SET read_at = ?
           WHERE group_id IS NULL AND sender_id = ? AND receiver_id = ? AND read_at IS NULL`
        )
        .run(ts, friendId, userId);
      if (info.changes > 0) {
        sendToUser(friendId, { type: 'dm:read', readerId: userId, readAt: ts });
      }
    } else if (msg.type === 'dm:typing') {
      const receiverId = Number(msg.receiverId);
      if (!Number.isInteger(receiverId) || receiverId <= 0) return;
      const receiver = await db.prepare('SELECT id FROM users WHERE id = ?').get(receiverId);
      if (!receiver) return;
      sendToUser(receiverId, {
        type: 'dm:typing',
        userId,
        isTyping: Boolean(msg.isTyping),
      });
    } else if (msg.type === 'group:send') {
      const groupId = Number(msg.groupId);
      const content = typeof msg.content === 'string' ? msg.content.trim() : '';
      const media = parseMediaAttachment(msg);
      if (media.error) {
        ws.send(JSON.stringify({ type: 'message:error', clientTempId: msg.clientTempId || null, error: media.error }));
        return;
      }
      if (!Number.isInteger(groupId) || groupId <= 0 || (!content && !media.data) || content.length > 4000) {
        return;
      }
      const isMember = await db
        .prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?')
        .get(groupId, userId);
      if (!isMember) return;
      const replyToId = await parseReplyToId(msg.replyToId, { type: 'group', groupId });

      const ts = Date.now();
      const info = await db
        .prepare(
          `INSERT INTO messages (sender_id, receiver_id, group_id, content, image_data, media_type, media_name, reply_to_id, created_at)
           VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(userId, groupId, content, media.data, media.type, media.name, replyToId, ts);

      const saved = await getMessageById(Number(info.lastInsertRowid), userId);
      const members = await db
        .prepare('SELECT user_id FROM group_members WHERE group_id = ?')
        .all(groupId);
      for (const m of members) {
        sendToUser(m.user_id, {
          type: 'group:new',
          message: saved,
          clientTempId: m.user_id === userId ? msg.clientTempId || null : null,
        });
      }
    } else if (msg.type === 'group:typing') {
      const groupId = Number(msg.groupId);
      if (!Number.isInteger(groupId) || groupId <= 0) return;
      const isMember = await db
        .prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?')
        .get(groupId, userId);
      if (!isMember) return;
      const members = await db
        .prepare('SELECT user_id FROM group_members WHERE group_id = ?')
        .all(groupId);
      for (const m of members) {
        if (m.user_id !== userId) {
          sendToUser(m.user_id, {
            type: 'group:typing',
            groupId,
            userId,
            username: user.username,
            isTyping: Boolean(msg.isTyping),
          });
        }
      }
    } else if (msg.type === 'message:react') {
      const messageId = Number(msg.messageId);
      const emoji = typeof msg.emoji === 'string' ? msg.emoji.trim().slice(0, 8) : '';
      if (!Number.isInteger(messageId) || !emoji) return;

      const m = await db.prepare('SELECT * FROM messages WHERE id = ? AND deleted_at IS NULL').get(messageId);
      if (!m) return;
      if (m.group_id) {
        const isMember = await db
          .prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?')
          .get(m.group_id, userId);
        if (!isMember) return;
      } else if (m.sender_id !== userId && m.receiver_id !== userId) {
        return;
      }

      const existing = await db
        .prepare('SELECT emoji FROM message_reactions WHERE message_id = ? AND user_id = ?')
        .get(messageId, userId);

      if (existing && existing.emoji === emoji) {
        await db.prepare('DELETE FROM message_reactions WHERE message_id = ? AND user_id = ?').run(
          messageId,
          userId
        );
      } else {
        await db.prepare(
          `INSERT INTO message_reactions (message_id, user_id, emoji)
           VALUES (?, ?, ?)
           ON CONFLICT(message_id, user_id) DO UPDATE SET emoji = excluded.emoji`
        ).run(messageId, userId, emoji);
      }

      const targetIds = m.group_id
        ? (await db.prepare('SELECT user_id FROM group_members WHERE group_id = ?').all(m.group_id)).map((r) => r.user_id)
        : Array.from(new Set([m.sender_id, m.receiver_id]));

      for (const tid of targetIds) {
        sendToUser(tid, {
          type: 'message:reacted',
          messageId,
          reactions: await getReactionsForMessage(messageId, tid),
        });
      }
    } else if (msg.type === 'message:unsend') {
      const messageId = Number(msg.messageId);
      if (!Number.isInteger(messageId)) return;
      const m = await db.prepare('SELECT * FROM messages WHERE id = ? AND sender_id = ?').get(messageId, userId);
      if (!m || m.deleted_at) return;

      const deletedAt = Date.now();
      await db.prepare('UPDATE messages SET content = ?, image_data = NULL, media_type = NULL, media_name = NULL, deleted_at = ? WHERE id = ?').run(
        '',
        deletedAt,
        messageId
      );

      const targetIds = m.group_id
        ? (await db.prepare('SELECT user_id FROM group_members WHERE group_id = ?').all(m.group_id)).map((r) => r.user_id)
        : Array.from(new Set([m.sender_id, m.receiver_id]));

      for (const tid of targetIds) {
        sendToUser(tid, { type: 'message:unsent', messageId, deleted_at: deletedAt });
      }
    }
    } catch (err) {
      // One bad message must never take the whole chat server down.
      console.error('WebSocket message error:', err);
      try {
        ws.send(
          JSON.stringify({
            type: 'message:error',
            clientTempId: msg.clientTempId || null,
            error: 'Message could not be sent. Please try again.',
          })
        );
      } catch {}
    }
  });

  ws.on('close', async () => {
    const set = onlineSockets.get(userId);
    if (!set) return;
    set.delete(ws);
    if (set.size === 0) {
      onlineSockets.delete(userId);
      const lastSeen = Date.now();
      try {
        await db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(lastSeen, userId);
      } catch {}
      broadcastAll({ type: 'presence', userId, online: false, last_seen: lastSeen });
    }
  });
});

if (require.main === module) {
  initDb()
    .then(() => {
      server.listen(PORT, () => {
        console.log(`Devotees Connect server running at http://localhost:${PORT}`);
      });
    })
    .catch((err) => {
      console.error('Database initialization failed:', err);
      process.exit(1);
    });
}

module.exports = { app, server, initDb };
