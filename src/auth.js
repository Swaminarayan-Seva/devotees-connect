const crypto = require('node:crypto');

const AVATAR_COLORS = [
  '#00a884',
  '#027eb5',
  '#7c3aed',
  '#d97706',
  '#db2777',
  '#059669',
  '#2563eb',
  '#dc2626',
  '#0d9488',
  '#9333ea',
];

function pickAvatarColor(username) {
  let hash = 0;
  for (let i = 0; i < username.length; i += 1) {
    hash = (hash * 31 + username.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  const parts = String(storedHash).split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function normalizeUsername(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\s+/g, ' ');
}

function validateUsername(raw) {
  const username = normalizeUsername(raw);
  if (username.length < 2 || username.length > 24) {
    return { ok: false, error: 'Username must be between 2 and 24 characters.' };
  }
  if (!/^[a-zA-Z0-9_.\- ]+$/.test(username)) {
    return {
      ok: false,
      error: 'Username can only contain letters, numbers, spaces, dots, hyphens, and underscores.',
    };
  }
  return { ok: true, username };
}

function validatePassword(raw) {
  if (typeof raw !== 'string' || raw.length < 8) {
    return { ok: false, error: 'Password must be at least 8 characters.' };
  }
  if (raw.length > 128) {
    return { ok: false, error: 'Password is too long.' };
  }
  return { ok: true, password: raw };
}

const RESERVED_USERNAMES = new Set([
  'admin', 'administrator', 'swamiji', 'maharaj', 'shreejimaharaj',
  'bhagwanswaminarayan', 'swaminarayan', 'system', 'support', 'moderator',
  'mod', 'devoteesconnect', 'official', 'root', 'owner', 'staff', 'help',
  'security', 'verified', 'team',
]);

function isReservedUsername(username) {
  const key = String(username || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return RESERVED_USERNAMES.has(key);
}

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

// Only a SHA-256 hash of the session token is stored, so a database leak
// does not hand out usable login tokens.
function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

async function createSession(db, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  await db.prepare('INSERT INTO sessions (token, user_id, created_at) VALUES (?, ?, ?)').run(
    hashToken(token),
    userId,
    now
  );
  return token;
}

async function getUserByToken(db, token) {
  if (!token || typeof token !== 'string') return null;
  const row = await db
    .prepare(
      `SELECT u.id, u.username, u.avatar_color, u.avatar_data, u.bio, u.last_seen, u.created_at,
              u.is_banned, s.created_at AS session_created_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token = ?`
    )
    .get(hashToken(token));
  if (!row) return null;
  // A banned/suspended account's existing token stops working at once.
  if (row.is_banned) return null;
  if (Date.now() - row.session_created_at > SESSION_TTL_MS) {
    await deleteSession(db, token);
    return null;
  }
  const { session_created_at, is_banned, ...user } = row;
  return user;
}

async function deleteSession(db, token) {
  if (!token) return;
  await db.prepare('DELETE FROM sessions WHERE token = ?').run(hashToken(token));
}

// Verified against when the username does not exist, so login timing does
// not reveal which usernames are registered.
const DUMMY_PASSWORD_HASH = hashPassword('dummy-password-for-login-timing');

module.exports = {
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
};
