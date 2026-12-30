const http = require('node:http');
const path = require('node:path');
const express = require('express');
const { WebSocketServer, WebSocket } = require('ws');
const { db } = require('./db');
const {
  pickAvatarColor,
  hashPassword,
  verifyPassword,
  validateUsername,
  validatePassword,
  createSession,
  getUserByToken,
  deleteSession,
} = require('./auth');

const PORT = Number(process.env.PORT) || 3000;
const app = express();
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: '6mb' }));
app.get('/healthz', (req, res) => res.json({ ok: true }));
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

// The browser sends replyToId: null for a normal (non-reply) message.
// Number(null) is 0, and inserting reply_to_id = 0 violates the foreign key,
// which used to fail every normal message and crash the WebSocket handler.
// Only a positive id of a message that actually exists is a valid reply target.
function parseReplyToId(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) return null;
  const exists = db.prepare('SELECT id FROM messages WHERE id = ?').get(id);
  return exists ? id : null;
}

function requireAuth(req, res, next) {
  const token = extractToken(req);
  const user = getUserByToken(db, token);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized. Please sign in.' });
  }
  req.user = user;
  req.token = token;
  next();
}

function getReactionsForMessage(messageId, viewerId) {
  const rows = db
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

function formatMessageRow(row, viewerId = null) {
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
    deleted_at: row.deleted_at || null,
    reply_to_id: row.reply_to_id,
    reply_preview: row.reply_to_id
      ? {
          id: row.reply_to_id,
          sender_username: row.reply_sender_username || 'Unknown',
          content: row.reply_deleted_at ? 'Message unsent' : row.reply_content || '📷 Photo',
        }
      : null,
    reactions: isDeleted ? [] : getReactionsForMessage(row.id, viewerId),
    created_at: row.created_at,
    read_at: row.read_at,
  };
}

function getMessageById(messageId, viewerId = null) {
  const row = db
    .prepare(
      `SELECT m.*,
              u.username AS sender_username,
              u.avatar_color AS sender_avatar_color,
              rm.content AS reply_content,
              rm.deleted_at AS reply_deleted_at,
              ru.username AS reply_sender_username
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       LEFT JOIN messages rm ON rm.id = m.reply_to_id
       LEFT JOIN users ru ON ru.id = rm.sender_id
       WHERE m.id = ?`
    )
    .get(messageId);
  return formatMessageRow(row, viewerId);
}

// --- Auth Routes (Username + Password ONLY) ---

app.post('/api/register', (req, res) => {
  const uCheck = validateUsername(req.body?.username);
  if (!uCheck.ok) return res.status(400).json({ error: uCheck.error });

  const pCheck = validatePassword(req.body?.password);
  if (!pCheck.ok) return res.status(400).json({ error: pCheck.error });

  const existing = db
    .prepare('SELECT id FROM users WHERE username = ?')
    .get(uCheck.username);
  if (existing) {
    return res.status(409).json({ error: 'That username is already taken. Try another one.' });
  }

  const now = Date.now();
  const avatarColor = pickAvatarColor(uCheck.username);
  const passwordHash = hashPassword(pCheck.password);

  const result = db
    .prepare(
      `INSERT INTO users (username, password_hash, avatar_color, last_seen, created_at)
       VALUES (?, ?, ?, ?, ?)`
    )
    .run(uCheck.username, passwordHash, avatarColor, now, now);

  const userId = Number(result.lastInsertRowid);
  const token = createSession(db, userId);
  const user = {
    id: userId,
    username: uCheck.username,
    avatar_color: avatarColor,
    avatar_data: null,
    bio: 'Jay Swaminarayan! Happy to connect.',
    last_seen: now,
    created_at: now,
  };

  broadcastAll({ type: 'user:joined', user }, userId);
  res.status(201).json({ token, user });
});

app.post('/api/login', (req, res) => {
  const uCheck = validateUsername(req.body?.username);
  if (!uCheck.ok) {
    return res.status(400).json({ error: 'Please enter a valid username.' });
  }
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!password) {
    return res.status(400).json({ error: 'Please enter your password.' });
  }

  const row = db
    .prepare('SELECT * FROM users WHERE username = ?')
    .get(uCheck.username);

  if (!row || !verifyPassword(password, row.password_hash)) {
    return res.status(401).json({ error: 'Incorrect username or password.' });
  }

  const now = Date.now();
  db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now, row.id);
  const token = createSession(db, row.id);

  const user = {
    id: row.id,
    username: row.username,
    avatar_color: row.avatar_color,
    avatar_data: row.avatar_data || null,
    bio: row.bio,
    last_seen: now,
    created_at: row.created_at,
  };

  res.json({ token, user });
});

app.post('/api/logout', requireAuth, (req, res) => {
  deleteSession(db, req.token);
  res.json({ ok: true });
});

app.get('/api/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

app.patch('/api/me', requireAuth, (req, res) => {
  const rawBio = typeof req.body?.bio === 'string' ? req.body.bio.trim() : req.user.bio;
  const bio = (rawBio || '').slice(0, 120) || 'Jay Swaminarayan! Happy to connect.';
  let avatarData = req.user.avatar_data || null;
  if (req.body?.avatar_data === null) {
    avatarData = null;
  } else if (typeof req.body?.avatar_data === 'string' && req.body.avatar_data.startsWith('data:image/')) {
    avatarData = req.body.avatar_data;
  }
  db.prepare('UPDATE users SET bio = ?, avatar_data = ? WHERE id = ?').run(
    bio,
    avatarData,
    req.user.id
  );
  const updated = { ...req.user, bio, avatar_data: avatarData };
  broadcastAll({ type: 'user:updated', user: updated }, req.user.id);
  res.json({ user: updated });
});

// --- Chats, Friends & Groups ---

app.get('/api/chats', requireAuth, (req, res) => {
  const meId = req.user.id;

  const users = db
    .prepare(
      `SELECT id, username, avatar_color, avatar_data, bio, last_seen, created_at
       FROM users
       WHERE id != ?
       ORDER BY username COLLATE NOCASE ASC`
    )
    .all(meId);

  const lastDmStmt = db.prepare(
    `SELECT id, sender_id, receiver_id, content, image_data, deleted_at, created_at, read_at
     FROM messages
     WHERE group_id IS NULL
       AND ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))
     ORDER BY created_at DESC, id DESC
     LIMIT 1`
  );

  const unreadDmStmt = db.prepare(
    `SELECT COUNT(*) AS cnt
     FROM messages
     WHERE group_id IS NULL AND sender_id = ? AND receiver_id = ? AND read_at IS NULL AND deleted_at IS NULL`
  );

  const isFollowingStmt = db.prepare(
    'SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?'
  );

  const friends = users.map((u) => {
    const rawLast = lastDmStmt.get(meId, u.id, u.id, meId) || null;
    const lastMsg = rawLast
      ? {
          ...rawLast,
          content: rawLast.deleted_at
            ? 'Message unsent'
            : rawLast.content || (rawLast.image_data ? '📷 Photo' : ''),
        }
      : null;
    const unread = unreadDmStmt.get(u.id, meId)?.cnt || 0;
    return {
      ...u,
      online: isUserOnline(u.id),
      is_following: Boolean(isFollowingStmt.get(meId, u.id)),
      last_message: lastMsg,
      unread_count: unread,
    };
  });

  const groupsRows = db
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
    `SELECT m.id, m.sender_id, u.username AS sender_username, m.content, m.image_data, m.deleted_at, m.created_at
     FROM messages m
     JOIN users u ON u.id = m.sender_id
     WHERE m.group_id = ?
     ORDER BY m.created_at DESC, m.id DESC
     LIMIT 1`
  );

  const groups = groupsRows.map((g) => {
    const rawLast = lastGroupMsgStmt.get(g.id) || null;
    const lastMsg = rawLast
      ? {
          ...rawLast,
          content: rawLast.deleted_at
            ? 'Message unsent'
            : rawLast.content || (rawLast.image_data ? '📷 Photo' : ''),
        }
      : null;
    return {
      ...g,
      members: membersStmt.all(g.id),
      last_message: lastMsg,
    };
  });

  res.json({ friends, groups });
});

app.get('/api/messages/dm/:friendId', requireAuth, (req, res) => {
  const meId = req.user.id;
  const friendId = Number(req.params.friendId);
  if (!Number.isInteger(friendId) || friendId <= 0) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }

  const friend = db
    .prepare('SELECT id, username, avatar_color, avatar_data, bio, last_seen FROM users WHERE id = ?')
    .get(friendId);
  if (!friend) {
    return res.status(404).json({ error: 'User not found.' });
  }

  const now = Date.now();
  const updateInfo = db
    .prepare(
      `UPDATE messages
       SET read_at = ?
       WHERE group_id IS NULL AND sender_id = ? AND receiver_id = ? AND read_at IS NULL`
    )
    .run(now, friendId, meId);

  if (updateInfo.changes > 0) {
    sendToUser(friendId, { type: 'dm:read', readerId: meId, readAt: now });
  }

  const rows = db
    .prepare(
      `SELECT m.*,
              u.username AS sender_username,
              u.avatar_color AS sender_avatar_color,
              rm.content AS reply_content,
              rm.deleted_at AS reply_deleted_at,
              ru.username AS reply_sender_username
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       LEFT JOIN messages rm ON rm.id = m.reply_to_id
       LEFT JOIN users ru ON ru.id = rm.sender_id
       WHERE m.group_id IS NULL
         AND ((m.sender_id = ? AND m.receiver_id = ?) OR (m.sender_id = ? AND m.receiver_id = ?))
       ORDER BY m.created_at ASC, m.id ASC
       LIMIT 300`
    )
    .all(meId, friendId, friendId, meId);

  res.json({
    friend: { ...friend, online: isUserOnline(friend.id) },
    messages: rows.map((r) => formatMessageRow(r, meId)),
  });
});

app.post('/api/messages/dm/:friendId', requireAuth, (req, res) => {
  const meId = req.user.id;
  const friendId = Number(req.params.friendId);
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
  const imageData =
    typeof req.body?.imageData === 'string' && req.body.imageData.startsWith('data:image/')
      ? req.body.imageData
      : null;
  const replyToId = parseReplyToId(req.body?.replyToId);
  if (!Number.isInteger(friendId) || friendId <= 0 || (!content && !imageData) || content.length > 4000) {
    return res.status(400).json({ error: 'Invalid message.' });
  }
  const receiver = db.prepare('SELECT id FROM users WHERE id = ?').get(friendId);
  if (!receiver) return res.status(404).json({ error: 'User not found.' });

  const ts = Date.now();
  const info = db
    .prepare(
      `INSERT INTO messages (sender_id, receiver_id, group_id, content, image_data, reply_to_id, created_at)
       VALUES (?, ?, NULL, ?, ?, ?, ?)`
    )
    .run(meId, friendId, content, imageData, replyToId, ts);

  const saved = getMessageById(Number(info.lastInsertRowid), meId);
  if (friendId !== meId) {
    sendToUser(friendId, { type: 'dm:new', message: saved });
  }
  res.status(201).json({ message: saved });
});

app.post('/api/groups', requireAuth, (req, res) => {
  const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (rawName.length < 2 || rawName.length > 40) {
    return res.status(400).json({ error: 'Group name must be between 2 and 40 characters.' });
  }

  const inputIds = Array.isArray(req.body?.memberIds) ? req.body.memberIds : [];
  const memberIds = Array.from(
    new Set([req.user.id, ...inputIds.map(Number).filter((id) => Number.isInteger(id) && id > 0)])
  );

  if (memberIds.length < 2) {
    return res.status(400).json({ error: 'Select at least 1 devotee to create a group.' });
  }

  const now = Date.now();
  const avatarColor = pickAvatarColor(rawName);
  const gRes = db
    .prepare(
      'INSERT INTO groups (name, avatar_color, created_by, created_at) VALUES (?, ?, ?, ?)'
    )
    .run(rawName, avatarColor, req.user.id, now);
  const groupId = Number(gRes.lastInsertRowid);

  const insertMember = db.prepare(
    'INSERT OR IGNORE INTO group_members (group_id, user_id, joined_at) VALUES (?, ?, ?)'
  );
  for (const uid of memberIds) {
    insertMember.run(groupId, uid, now);
  }

  const members = db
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

app.get('/api/messages/group/:groupId', requireAuth, (req, res) => {
  const meId = req.user.id;
  const groupId = Number(req.params.groupId);
  if (!Number.isInteger(groupId) || groupId <= 0) {
    return res.status(400).json({ error: 'Invalid group ID.' });
  }

  const membership = db
    .prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?')
    .get(groupId, meId);
  if (!membership) {
    return res.status(403).json({ error: 'You are not a member of this group.' });
  }

  const group = db
    .prepare('SELECT id, name, avatar_color, created_by, created_at FROM groups WHERE id = ?')
    .get(groupId);

  const members = db
    .prepare(
      `SELECT u.id, u.username, u.avatar_color
       FROM group_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.group_id = ?
       ORDER BY u.username COLLATE NOCASE ASC`
    )
    .all(groupId);

  const rows = db
    .prepare(
      `SELECT m.*,
              u.username AS sender_username,
              u.avatar_color AS sender_avatar_color,
              rm.content AS reply_content,
              rm.deleted_at AS reply_deleted_at,
              ru.username AS reply_sender_username
       FROM messages m
       JOIN users u ON u.id = m.sender_id
       LEFT JOIN messages rm ON rm.id = m.reply_to_id
       LEFT JOIN users ru ON ru.id = rm.sender_id
       WHERE m.group_id = ?
       ORDER BY m.created_at ASC, m.id ASC
       LIMIT 300`
    )
    .all(groupId);

  res.json({
    group: { ...group, members },
    messages: rows.map((r) => formatMessageRow(r, meId)),
  });
});

app.post('/api/messages/group/:groupId', requireAuth, (req, res) => {
  const meId = req.user.id;
  const groupId = Number(req.params.groupId);
  const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
  const imageData =
    typeof req.body?.imageData === 'string' && req.body.imageData.startsWith('data:image/')
      ? req.body.imageData
      : null;
  const replyToId = parseReplyToId(req.body?.replyToId);
  if (!Number.isInteger(groupId) || groupId <= 0 || (!content && !imageData) || content.length > 4000) {
    return res.status(400).json({ error: 'Invalid message.' });
  }
  const isMember = db
    .prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?')
    .get(groupId, meId);
  if (!isMember) return res.status(403).json({ error: 'Not a member of this group.' });

  const ts = Date.now();
  const info = db
    .prepare(
      `INSERT INTO messages (sender_id, receiver_id, group_id, content, image_data, reply_to_id, created_at)
       VALUES (?, NULL, ?, ?, ?, ?, ?)`
    )
    .run(meId, groupId, content, imageData, replyToId, ts);

  const saved = getMessageById(Number(info.lastInsertRowid), meId);
  const members = db.prepare('SELECT user_id FROM group_members WHERE group_id = ?').all(groupId);
  for (const m of members) {
    if (m.user_id !== meId) {
      sendToUser(m.user_id, { type: 'group:new', message: saved });
    }
  }
  res.status(201).json({ message: saved });
});

app.delete('/api/chats/dm/:friendId', requireAuth, (req, res) => {
  const meId = req.user.id;
  const friendId = Number(req.params.friendId);
  if (!Number.isInteger(friendId) || friendId <= 0) {
    return res.status(400).json({ error: 'Invalid user ID.' });
  }
  db.prepare(
    `DELETE FROM messages
     WHERE group_id IS NULL
       AND ((sender_id = ? AND receiver_id = ?) OR (sender_id = ? AND receiver_id = ?))`
  ).run(meId, friendId, friendId, meId);

  sendToUser(friendId, { type: 'chat:cleared', chatType: 'dm', otherId: meId });
  res.json({ ok: true });
});

app.delete('/api/chats/group/:groupId', requireAuth, (req, res) => {
  const meId = req.user.id;
  const groupId = Number(req.params.groupId);
  if (!Number.isInteger(groupId) || groupId <= 0) {
    return res.status(400).json({ error: 'Invalid group ID.' });
  }
  const group = db.prepare('SELECT * FROM groups WHERE id = ?').get(groupId);
  if (!group) return res.status(404).json({ error: 'Group not found.' });

  const members = db
    .prepare('SELECT user_id FROM group_members WHERE group_id = ?')
    .all(groupId)
    .map((r) => r.user_id);

  if (group.created_by === meId) {
    db.prepare('DELETE FROM groups WHERE id = ?').run(groupId);
    for (const uid of members) {
      sendToUser(uid, { type: 'group:deleted', groupId });
    }
    return res.json({ ok: true, deletedGroup: true });
  }

  db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(groupId, meId);
  res.json({ ok: true, deletedGroup: true });
});

// --- Stories (24h Instagram-style) ---

app.get('/api/stories', requireAuth, (req, res) => {
  const meId = req.user.id;
  const now = Date.now();
  const rows = db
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
      song_id: row.song_id || null,
      song_title: row.song_title || null,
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

app.post('/api/stories', requireAuth, (req, res) => {
  const text = typeof req.body?.text === 'string' ? req.body.text.trim().slice(0, 280) : '';
  const imageData =
    typeof req.body?.image_data === 'string' && req.body.image_data.startsWith('data:image/')
      ? req.body.image_data
      : null;
  const bgGradient =
    typeof req.body?.bg_gradient === 'string' && req.body.bg_gradient.length <= 120
      ? req.body.bg_gradient
      : 'linear-gradient(135deg, #007a64, #00a884)';
  const songId = typeof req.body?.song_id === 'string' ? req.body.song_id.slice(0, 500) : null;
  const songTitle = typeof req.body?.song_title === 'string' ? req.body.song_title.slice(0, 140) : null;
  const filterName = typeof req.body?.filter_name === 'string' ? req.body.filter_name.slice(0, 24) : 'normal';

  if (!text && !imageData) {
    return res.status(400).json({ error: 'Add text or a photo to share a story.' });
  }

  const now = Date.now();
  const expiresAt = now + 24 * 60 * 60 * 1000;
  const info = db
    .prepare(
      `INSERT INTO stories (user_id, text, bg_gradient, image_data, song_id, song_title, filter_name, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(req.user.id, text, bgGradient, imageData, songId, songTitle, filterName, now, expiresAt);

  broadcastAll({ type: 'story:new', userId: req.user.id, storyId: Number(info.lastInsertRowid) });
  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

app.post('/api/stories/:id/view', requireAuth, (req, res) => {
  const storyId = Number(req.params.id);
  if (!Number.isInteger(storyId) || storyId <= 0) {
    return res.status(400).json({ error: 'Invalid story ID.' });
  }
  db.prepare(
    'INSERT OR IGNORE INTO story_views (story_id, user_id, viewed_at) VALUES (?, ?, ?)'
  ).run(storyId, req.user.id, Date.now());
  res.json({ ok: true });
});

app.delete('/api/stories/:id', requireAuth, (req, res) => {
  const storyId = Number(req.params.id);
  if (!Number.isInteger(storyId) || storyId <= 0) {
    return res.status(400).json({ error: 'Invalid story ID.' });
  }
  const info = db
    .prepare('DELETE FROM stories WHERE id = ? AND user_id = ?')
    .run(storyId, req.user.id);
  if (info.changes === 0) {
    return res.status(404).json({ error: 'Story not found or not yours.' });
  }
  broadcastAll({ type: 'story:deleted', storyId, userId: req.user.id });
  res.json({ ok: true });
});

// --- Community Feed (Posts, Likes, Comments, Bookmarks) ---

function formatPostRow(row, meId) {
  const comments = db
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
    filter_name: row.filter_name || 'normal',
    created_at: row.created_at,
    likes_count: row.likes_count,
    liked_by_me: Boolean(row.liked_by_me),
    bookmarked_by_me: Boolean(row.bookmarked_by_me),
    comments,
  };
}

app.get('/api/posts', requireAuth, (req, res) => {
  const meId = req.user.id;
  const savedOnly = req.query.saved === '1';
  const rows = db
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

  res.json({ posts: rows.map((r) => formatPostRow(r, meId)) });
});

app.post('/api/posts', requireAuth, (req, res) => {
  const caption = typeof req.body?.caption === 'string' ? req.body.caption.trim().slice(0, 1000) : '';
  const imageData =
    typeof req.body?.image_data === 'string' && req.body.image_data.startsWith('data:image/')
      ? req.body.image_data
      : null;
  const songId = typeof req.body?.song_id === 'string' ? req.body.song_id.slice(0, 500) : null;
  const songTitle = typeof req.body?.song_title === 'string' ? req.body.song_title.slice(0, 140) : null;
  const filterName = typeof req.body?.filter_name === 'string' ? req.body.filter_name.slice(0, 24) : 'normal';

  if (!caption && !imageData) {
    return res.status(400).json({ error: 'Write a caption or attach a photo to post.' });
  }

  const now = Date.now();
  const info = db
    .prepare(
      'INSERT INTO posts (user_id, caption, image_data, song_id, song_title, filter_name, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
    )
    .run(req.user.id, caption, imageData, songId, songTitle, filterName, now);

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

app.post('/api/posts/:id/like', requireAuth, (req, res) => {
  const postId = Number(req.params.id);
  const existing = db
    .prepare('SELECT 1 FROM post_likes WHERE post_id = ? AND user_id = ?')
    .get(postId, req.user.id);
  let liked = false;
  if (existing) {
    db.prepare('DELETE FROM post_likes WHERE post_id = ? AND user_id = ?').run(postId, req.user.id);
  } else {
    db.prepare('INSERT INTO post_likes (post_id, user_id, created_at) VALUES (?, ?, ?)').run(
      postId,
      req.user.id,
      Date.now()
    );
    liked = true;
  }
  const count = db.prepare('SELECT COUNT(*) AS cnt FROM post_likes WHERE post_id = ?').get(postId)?.cnt || 0;
  res.json({ liked, likes_count: count });
});

app.post('/api/posts/:id/bookmark', requireAuth, (req, res) => {
  const postId = Number(req.params.id);
  const existing = db
    .prepare('SELECT 1 FROM post_bookmarks WHERE post_id = ? AND user_id = ?')
    .get(postId, req.user.id);
  let bookmarked = false;
  if (existing) {
    db.prepare('DELETE FROM post_bookmarks WHERE post_id = ? AND user_id = ?').run(
      postId,
      req.user.id
    );
  } else {
    db.prepare('INSERT INTO post_bookmarks (post_id, user_id, created_at) VALUES (?, ?, ?)').run(
      postId,
      req.user.id,
      Date.now()
    );
    bookmarked = true;
  }
  res.json({ bookmarked });
});

app.post('/api/posts/:id/comments', requireAuth, (req, res) => {
  const postId = Number(req.params.id);
  const content = typeof req.body?.content === 'string' ? req.body.content.trim().slice(0, 400) : '';
  if (!content) {
    return res.status(400).json({ error: 'Comment cannot be empty.' });
  }
  const now = Date.now();
  const info = db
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

app.delete('/api/posts/:id', requireAuth, (req, res) => {
  const postId = Number(req.params.id);
  const info = db
    .prepare('DELETE FROM posts WHERE id = ? AND user_id = ?')
    .run(postId, req.user.id);
  if (info.changes === 0) {
    return res.status(404).json({ error: 'Post not found or not yours.' });
  }
  res.json({ ok: true });
});

// --- Devotee Profiles & Follow ---

app.get('/api/users/:id/profile', requireAuth, (req, res) => {
  const targetId = Number(req.params.id);
  const meId = req.user.id;
  const user = db
    .prepare('SELECT id, username, avatar_color, avatar_data, bio, last_seen, created_at FROM users WHERE id = ?')
    .get(targetId);
  if (!user) return res.status(404).json({ error: 'User not found.' });

  const followersCount =
    db.prepare('SELECT COUNT(*) AS cnt FROM follows WHERE following_id = ?').get(targetId)?.cnt || 0;
  const followingCount =
    db.prepare('SELECT COUNT(*) AS cnt FROM follows WHERE follower_id = ?').get(targetId)?.cnt || 0;
  const isFollowing = Boolean(
    db.prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?').get(meId, targetId)
  );

  const postsRows = db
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

  res.json({
    user: { ...user, online: isUserOnline(targetId) },
    followers_count: followersCount,
    following_count: followingCount,
    is_following: isFollowing,
    posts: postsRows.map((r) => formatPostRow(r, meId)),
  });
});

app.post('/api/users/:id/follow', requireAuth, (req, res) => {
  const targetId = Number(req.params.id);
  if (targetId === req.user.id) {
    return res.status(400).json({ error: 'You cannot follow yourself.' });
  }
  const existing = db
    .prepare('SELECT 1 FROM follows WHERE follower_id = ? AND following_id = ?')
    .get(req.user.id, targetId);
  let following = false;
  if (existing) {
    db.prepare('DELETE FROM follows WHERE follower_id = ? AND following_id = ?').run(
      req.user.id,
      targetId
    );
  } else {
    db.prepare('INSERT INTO follows (follower_id, following_id, created_at) VALUES (?, ?, ?)').run(
      req.user.id,
      targetId,
      Date.now()
    );
    following = true;
  }
  const followersCount =
    db.prepare('SELECT COUNT(*) AS cnt FROM follows WHERE following_id = ?').get(targetId)?.cnt || 0;
  res.json({ following, followers_count: followersCount });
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
  console.error('Request error:', err);
  if (res.headersSent) return;
  res.status(err.status || 500).json({ error: 'Server error. Please try again.' });
});

// --- HTTP + WebSocket Server ---

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

// Keep WebSocket connections alive behind cloud proxies (Render)
const wsHeartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.ping();
    }
  }
}, 25000);
wsHeartbeat.unref();

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const token = url.searchParams.get('token');
  const user = getUserByToken(db, token);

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
  db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now, userId);

  if (wasOffline) {
    broadcastAll({ type: 'presence', userId, online: true, last_seen: now }, userId);
  }

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    try {
    if (msg.type === 'dm:send') {
      const receiverId = Number(msg.receiverId);
      const content = typeof msg.content === 'string' ? msg.content.trim() : '';
      const imageData =
        typeof msg.imageData === 'string' && msg.imageData.startsWith('data:image/')
          ? msg.imageData
          : null;
      const replyToId = parseReplyToId(msg.replyToId);
      if (!Number.isInteger(receiverId) || receiverId <= 0 || (!content && !imageData) || content.length > 4000) {
        return;
      }
      const receiver = db.prepare('SELECT id FROM users WHERE id = ?').get(receiverId);
      if (!receiver) return;

      const ts = Date.now();
      const info = db
        .prepare(
          `INSERT INTO messages (sender_id, receiver_id, group_id, content, image_data, reply_to_id, created_at)
           VALUES (?, ?, NULL, ?, ?, ?, ?)`
        )
        .run(userId, receiverId, content, imageData, replyToId, ts);

      const saved = getMessageById(Number(info.lastInsertRowid), userId);
      sendToUser(userId, { type: 'dm:new', message: saved, clientTempId: msg.clientTempId || null });
      if (receiverId !== userId) {
        sendToUser(receiverId, { type: 'dm:new', message: saved });
      }
    } else if (msg.type === 'dm:read') {
      const friendId = Number(msg.friendId);
      if (!Number.isInteger(friendId) || friendId <= 0) return;
      const ts = Date.now();
      const info = db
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
      sendToUser(receiverId, {
        type: 'dm:typing',
        userId,
        isTyping: Boolean(msg.isTyping),
      });
    } else if (msg.type === 'group:send') {
      const groupId = Number(msg.groupId);
      const content = typeof msg.content === 'string' ? msg.content.trim() : '';
      const imageData =
        typeof msg.imageData === 'string' && msg.imageData.startsWith('data:image/')
          ? msg.imageData
          : null;
      const replyToId = parseReplyToId(msg.replyToId);
      if (!Number.isInteger(groupId) || groupId <= 0 || (!content && !imageData) || content.length > 4000) {
        return;
      }
      const isMember = db
        .prepare('SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?')
        .get(groupId, userId);
      if (!isMember) return;

      const ts = Date.now();
      const info = db
        .prepare(
          `INSERT INTO messages (sender_id, receiver_id, group_id, content, image_data, reply_to_id, created_at)
           VALUES (?, NULL, ?, ?, ?, ?, ?)`
        )
        .run(userId, groupId, content, imageData, replyToId, ts);

      const saved = getMessageById(Number(info.lastInsertRowid), userId);
      const members = db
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
      const members = db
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

      const m = db.prepare('SELECT * FROM messages WHERE id = ? AND deleted_at IS NULL').get(messageId);
      if (!m) return;

      const existing = db
        .prepare('SELECT emoji FROM message_reactions WHERE message_id = ? AND user_id = ?')
        .get(messageId, userId);

      if (existing && existing.emoji === emoji) {
        db.prepare('DELETE FROM message_reactions WHERE message_id = ? AND user_id = ?').run(
          messageId,
          userId
        );
      } else {
        db.prepare(
          `INSERT INTO message_reactions (message_id, user_id, emoji)
           VALUES (?, ?, ?)
           ON CONFLICT(message_id, user_id) DO UPDATE SET emoji = excluded.emoji`
        ).run(messageId, userId, emoji);
      }

      const targetIds = m.group_id
        ? db.prepare('SELECT user_id FROM group_members WHERE group_id = ?').all(m.group_id).map((r) => r.user_id)
        : Array.from(new Set([m.sender_id, m.receiver_id]));

      for (const tid of targetIds) {
        sendToUser(tid, {
          type: 'message:reacted',
          messageId,
          reactions: getReactionsForMessage(messageId, tid),
        });
      }
    } else if (msg.type === 'message:unsend') {
      const messageId = Number(msg.messageId);
      if (!Number.isInteger(messageId)) return;
      const m = db.prepare('SELECT * FROM messages WHERE id = ? AND sender_id = ?').get(messageId, userId);
      if (!m || m.deleted_at) return;

      const deletedAt = Date.now();
      db.prepare('UPDATE messages SET content = ?, image_data = NULL, deleted_at = ? WHERE id = ?').run(
        '',
        deletedAt,
        messageId
      );

      const targetIds = m.group_id
        ? db.prepare('SELECT user_id FROM group_members WHERE group_id = ?').all(m.group_id).map((r) => r.user_id)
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

  ws.on('close', () => {
    const set = onlineSockets.get(userId);
    if (!set) return;
    set.delete(ws);
    if (set.size === 0) {
      onlineSockets.delete(userId);
      const lastSeen = Date.now();
      db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(lastSeen, userId);
      broadcastAll({ type: 'presence', userId, online: false, last_seen: lastSeen });
    }
  });
});

if (require.main === module) {
  server.listen(PORT, () => {
    console.log(`Devotees Connect server running at http://localhost:${PORT}`);
  });
}

module.exports = { app, server };
