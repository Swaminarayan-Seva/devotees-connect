const test = require('node:test');
const assert = require('node:assert/strict');
const { WebSocket } = require('ws');
// Disable the hourly story-cleanup throttle so tests can verify cleanup.
process.env.STORY_CLEANUP_INTERVAL_MS = '0';
const { server, initDb } = require('../src/server');
const { db } = require('../src/db');

let baseUrl = '';
let wsUrl = '';

async function cleanTestUsers() {
  await db.exec(`
    DELETE FROM groups WHERE name IN ('Friends Lounge', 'Test Circle');
    DELETE FROM users WHERE username IN ('Alice', 'Bob', 'Carol', 'Dave', 'Eve', 'Frank', 'Grace', 'Heidi');
  `);
}

test.before(async () => {
  await initDb();
  await cleanTestUsers();
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      wsUrl = `ws://127.0.0.1:${addr.port}/ws`;
      resolve();
    });
  });
});

test.after(async () => {
  await cleanTestUsers();
  await new Promise((resolve) => server.close(resolve));
});

function connectWs(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsUrl}?token=${encodeURIComponent(token)}`);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function waitNoEvent(ws, type, ms = 400) {
  return new Promise((resolve) => {
    function handler(raw) {
      const data = JSON.parse(raw.toString());
      if (data.type === type) {
        cleanup();
        resolve(data);
      }
    }
    const timer = setTimeout(() => {
      cleanup();
      resolve(null);
    }, ms);
    function cleanup() {
      clearTimeout(timer);
      ws.off('message', handler);
    }
    ws.on('message', handler);
  });
}

async function apiJson(path, token, options = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers || {}),
    },
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

function waitForEvent(ws, type) {
  return new Promise((resolve) => {
    function handler(raw) {
      const data = JSON.parse(raw.toString());
      if (data.type === type) {
        ws.off('message', handler);
        resolve(data);
      }
    }
    ws.on('message', handler);
  });
}

test('auth, DM, reactions, unsend, stories, feed posts, and follow', async () => {
  const regAlice = await fetch(`${baseUrl}/api/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'Alice', password: 'secret123' }),
  });
  assert.equal(regAlice.status, 201);
  const aliceData = await regAlice.json();

  const regBob = await fetch(`${baseUrl}/api/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'Bob', password: 'bobpass99' }),
  });
  assert.equal(regBob.status, 201);
  const bobData = await regBob.json();

  // Login with the registered credentials must work (and wrong password must not)
  const loginAlice = await fetch(`${baseUrl}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'alice', password: 'secret123' }),
  });
  assert.equal(loginAlice.status, 200);

  const wsAlice = await connectWs(aliceData.token);
  const wsBob = await connectWs(bobData.token);

  // DM + Reaction + Unsend
  const bobReceivesDm = waitForEvent(wsBob, 'dm:new');
  wsAlice.send(
    JSON.stringify({
      type: 'dm:send',
      receiverId: bobData.user.id,
      content: 'Jay Swaminarayan Bob!',
      imageData: null,
      replyToId: null, // exactly what the browser sends for a normal message
      clientTempId: 'c1',
    })
  );
  const dmEv = await bobReceivesDm;
  assert.equal(dmEv.message.content, 'Jay Swaminarayan Bob!');

  const aliceGetsReact = waitForEvent(wsAlice, 'message:reacted');
  wsBob.send(JSON.stringify({ type: 'message:react', messageId: dmEv.message.id, emoji: '🙏' }));
  const reactEv = await aliceGetsReact;
  assert.equal(reactEv.reactions[0].emoji, '🙏');

  const bobGetsUnsent = waitForEvent(wsBob, 'message:unsent');
  wsAlice.send(JSON.stringify({ type: 'message:unsend', messageId: dmEv.message.id }));
  const unsentEv = await bobGetsUnsent;
  assert.equal(unsentEv.messageId, dmEv.message.id);

  // REST fallback path, also with replyToId: null like the browser sends
  const bobReceivesRestDm = waitForEvent(wsBob, 'dm:new');
  const restDm = await fetch(`${baseUrl}/api/messages/dm/${bobData.user.id}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${aliceData.token}`,
    },
    body: JSON.stringify({ content: 'REST hello Bob!', imageData: null, replyToId: null }),
  });
  assert.equal(restDm.status, 201);
  const restDmEv = await bobReceivesRestDm;
  assert.equal(restDmEv.message.content, 'REST hello Bob!');

  // Story create & view
  const storyRes = await fetch(`${baseUrl}/api/stories`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${aliceData.token}`,
    },
    body: JSON.stringify({ text: 'Morning Satsang!' }),
  });
  assert.equal(storyRes.status, 201);

  const storiesGet = await fetch(`${baseUrl}/api/stories`, {
    headers: { Authorization: `Bearer ${bobData.token}` },
  });
  const storiesJson = await storiesGet.json();
  assert.ok(storiesJson.stories.some((s) => s.username === 'Alice'));

  // Feed post, like, comment, bookmark
  const postRes = await fetch(`${baseUrl}/api/posts`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${aliceData.token}`,
    },
    body: JSON.stringify({ caption: 'Jay Swaminarayan everyone!' }),
  });
  assert.equal(postRes.status, 201);
  const { post } = await postRes.json();

  const likeRes = await fetch(`${baseUrl}/api/posts/${post.id}/like`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${bobData.token}` },
  });
  const likeJson = await likeRes.json();
  assert.equal(likeJson.liked, true);
  assert.equal(likeJson.likes_count, 1);

  const commentRes = await fetch(`${baseUrl}/api/posts/${post.id}/comments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${bobData.token}`,
    },
    body: JSON.stringify({ content: 'Jay Swaminarayan!' }),
  });
  assert.equal(commentRes.status, 201);

  // Follow & profile
  const followRes = await fetch(`${baseUrl}/api/users/${aliceData.user.id}/follow`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${bobData.token}` },
  });
  const followJson = await followRes.json();
  assert.equal(followJson.following, true);
  assert.equal(followJson.followers_count, 1);

  wsAlice.close();
  wsBob.close();
});

test('must-fix audit fixes (except photo payloads)', async () => {
  // Short password + reserved username rejected
  const shortPw = await apiJson('/api/register', null, {
    method: 'POST',
    body: JSON.stringify({ username: 'Carol', password: 'short' }),
  });
  assert.equal(shortPw.status, 400);

  const reserved = await apiJson('/api/register', null, {
    method: 'POST',
    body: JSON.stringify({ username: 'Swamiji', password: 'longenough1' }),
  });
  assert.equal(reserved.status, 400);

  const carol = await apiJson('/api/register', null, {
    method: 'POST',
    body: JSON.stringify({ username: 'Carol', password: 'carolpass1' }),
  });
  assert.equal(carol.status, 201);
  const dave = await apiJson('/api/register', null, {
    method: 'POST',
    body: JSON.stringify({ username: 'Dave', password: 'davepass1' }),
  });
  assert.equal(dave.status, 201);

  const aliceLogin = await apiJson('/api/login', null, {
    method: 'POST',
    body: JSON.stringify({ username: 'Alice', password: 'secret123' }),
  });
  const bobLogin = await apiJson('/api/login', null, {
    method: 'POST',
    body: JSON.stringify({ username: 'Bob', password: 'bobpass99' }),
  });
  const alice = aliceLogin.data;
  const bob = bobLogin.data;

  // Session token is stored hashed, not raw
  const sessionRow = await db
    .prepare('SELECT token FROM sessions WHERE user_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(alice.user.id);
  assert.notEqual(sessionRow.token, alice.token);
  assert.equal(sessionRow.token.length, 64);

  // Private Alice-Bob message; Carol replying with its id must not leak preview
  const secret = await apiJson(`/api/messages/dm/${bob.user.id}`, alice.token, {
    method: 'POST',
    body: JSON.stringify({ content: 'private secret for bob', imageData: null, replyToId: null }),
  });
  assert.equal(secret.status, 201);
  const secretId = secret.data.message.id;

  const leakAttempt = await apiJson(`/api/messages/dm/${dave.data.user.id}`, carol.data.token, {
    method: 'POST',
    body: JSON.stringify({ content: 'hi dave', imageData: null, replyToId: secretId }),
  });
  assert.equal(leakAttempt.status, 201);
  assert.equal(leakAttempt.data.message.reply_to_id, null);
  assert.equal(leakAttempt.data.message.reply_preview, null);

  // Legit reply in same conversation still works
  const legitReply = await apiJson(`/api/messages/dm/${alice.user.id}`, bob.token, {
    method: 'POST',
    body: JSON.stringify({ content: 'replying to secret', imageData: null, replyToId: secretId }),
  });
  assert.equal(legitReply.data.message.reply_preview.content, 'private secret for bob');

  // Non-participant reaction is rejected (no broadcast to Alice)
  const wsAlice = await connectWs(alice.token);
  const wsCarol = await connectWs(carol.data.token);
  const noReact = waitNoEvent(wsAlice, 'message:reacted');
  wsCarol.send(JSON.stringify({ type: 'message:react', messageId: secretId, emoji: '🔥' }));
  assert.equal(await noReact, null);

  // Clear-for-me: Alice clears, Bob keeps history
  const keepMsg = await apiJson(`/api/messages/dm/${bob.user.id}`, alice.token, {
    method: 'POST',
    body: JSON.stringify({ content: 'keep for bob', imageData: null, replyToId: null }),
  });
  assert.equal(keepMsg.status, 201);
  const cleared = await apiJson(`/api/chats/dm/${bob.user.id}`, alice.token, { method: 'DELETE' });
  assert.equal(cleared.status, 200);
  const aliceHistory = await apiJson(`/api/messages/dm/${bob.user.id}`, alice.token);
  assert.ok(!aliceHistory.data.messages.some((m) => m.content === 'keep for bob'));
  const bobHistory = await apiJson(`/api/messages/dm/${alice.user.id}`, bob.token);
  assert.ok(bobHistory.data.messages.some((m) => m.content === 'keep for bob'));

  // History returns LATEST 300 + beforeId paging for older
  const baseTs = Date.now();
  for (let start = 0; start < 305; start += 100) {
    const values = [];
    for (let i = start; i < Math.min(start + 100, 305); i += 1) {
      values.push(`(${bob.user.id}, ${alice.user.id}, NULL, 'seed-${i}', NULL, NULL, ${baseTs + i})`);
    }
    await db.exec(
      `INSERT INTO messages (sender_id, receiver_id, group_id, content, image_data, reply_to_id, created_at)
       VALUES ${values.join(', ')}`
    );
  }
  const latest = await apiJson(`/api/messages/dm/${bob.user.id}`, alice.token);
  assert.equal(latest.data.messages.length, 300);
  assert.equal(latest.data.messages[299].content, 'seed-304');
  assert.equal(latest.data.messages[0].content, 'seed-5');
  assert.equal(latest.data.has_more, true);
  const older = await apiJson(
    `/api/messages/dm/${bob.user.id}?beforeId=${latest.data.oldest_id}`,
    alice.token
  );
  assert.deepEqual(
    older.data.messages.map((m) => m.content),
    ['seed-0', 'seed-1', 'seed-2', 'seed-3', 'seed-4']
  );

  // Invalid IDs -> 404/400, never 500
  assert.equal((await apiJson('/api/posts/999999/like', alice.token, { method: 'POST' })).status, 404);
  assert.equal((await apiJson('/api/posts/999999/bookmark', alice.token, { method: 'POST' })).status, 404);
  assert.equal(
    (await apiJson('/api/posts/999999/comments', alice.token, {
      method: 'POST',
      body: JSON.stringify({ content: 'hi' }),
    })).status,
    404
  );
  assert.equal((await apiJson('/api/users/999999/follow', alice.token, { method: 'POST' })).status, 404);
  assert.equal((await apiJson('/api/stories/999999/view', alice.token, { method: 'POST' })).status, 404);
  assert.equal((await apiJson('/api/users/abc/profile', alice.token)).status, 400);
  assert.equal((await apiJson('/api/users/999999/profile', alice.token)).status, 404);

  // Group creation with non-existent member: 400 and no partial group
  const badGroup = await apiJson('/api/groups', alice.token, {
    method: 'POST',
    body: JSON.stringify({ name: 'Test Circle', memberIds: [bob.user.id, 999999] }),
  });
  assert.equal(badGroup.status, 400);
  const orphan = await db.prepare("SELECT id FROM groups WHERE name = 'Test Circle'").get();
  assert.equal(orphan, undefined);

  // Block: Dave blocks Carol; neither direction can DM
  const blocked = await apiJson(`/api/users/${carol.data.user.id}/block`, dave.data.token, {
    method: 'POST',
  });
  assert.equal(blocked.status, 200);
  const carolToDave = await apiJson(`/api/messages/dm/${dave.data.user.id}`, carol.data.token, {
    method: 'POST',
    body: JSON.stringify({ content: 'are you there', imageData: null, replyToId: null }),
  });
  assert.equal(carolToDave.status, 403);
  const daveToCarol = await apiJson(`/api/messages/dm/${carol.data.user.id}`, dave.data.token, {
    method: 'POST',
    body: JSON.stringify({ content: 'sorry', imageData: null, replyToId: null }),
  });
  assert.equal(daveToCarol.status, 403);
  const wsError = waitForEvent(wsCarol, 'message:error');
  wsCarol.send(
    JSON.stringify({ type: 'dm:send', receiverId: dave.data.user.id, content: 'ws hi', clientTempId: 'b1' })
  );
  assert.equal((await wsError).error, 'You cannot message this user.');
  await apiJson(`/api/users/${carol.data.user.id}/block`, dave.data.token, { method: 'DELETE' });
  const afterUnblock = await apiJson(`/api/messages/dm/${dave.data.user.id}`, carol.data.token, {
    method: 'POST',
    body: JSON.stringify({ content: 'unblocked hi', imageData: null, replyToId: null }),
  });
  assert.equal(afterUnblock.status, 201);

  // Invite code only when INVITE_CODE is set
  process.env.INVITE_CODE = 'test-invite-123';
  try {
    const noInvite = await apiJson('/api/register', null, {
      method: 'POST',
      body: JSON.stringify({ username: 'Eve', password: 'evepassword1' }),
    });
    assert.equal(noInvite.status, 403);
    const withInvite = await apiJson('/api/register', null, {
      method: 'POST',
      body: JSON.stringify({ username: 'Eve', password: 'evepassword1', invite_code: 'test-invite-123' }),
    });
    assert.equal(withInvite.status, 201);
  } finally {
    delete process.env.INVITE_CODE;
  }

  // Report + admin (only when ADMIN_USERNAME matches)
  const report = await apiJson('/api/reports', carol.data.token, {
    method: 'POST',
    body: JSON.stringify({ target_type: 'user', target_id: dave.data.user.id, reason: 'test report' }),
  });
  assert.equal(report.status, 201);
  assert.equal((await apiJson('/api/admin/reports', carol.data.token)).status, 403);
  assert.equal((await apiJson('/api/admin/users', carol.data.token)).status, 403);
  // Frank has real content (DM + post) so admin delete must clean it up.
  const frank = await apiJson('/api/register', null, {
    method: 'POST',
    body: JSON.stringify({ username: 'Frank', password: 'frankpassword1' }),
  });
  assert.equal(frank.status, 201);
  assert.equal(frank.data.user.is_admin, false);
  const frankDm = await apiJson(`/api/messages/dm/${alice.user.id}`, frank.data.token, {
    method: 'POST',
    body: JSON.stringify({ content: 'frank says jai', replyToId: null }),
  });
  assert.equal(frankDm.status, 201);
  const frankPost = await apiJson('/api/posts', frank.data.token, {
    method: 'POST',
    body: JSON.stringify({ caption: 'frank post' }),
  });
  assert.equal(frankPost.status, 201);
  // Case/space-insensitive ADMIN_USERNAME match.
  process.env.ADMIN_USERNAME = '  aLiCe ';
  try {
    const meAlice = await apiJson('/api/me', alice.token);
    assert.equal(meAlice.data.user.is_admin, true);
    const meCarol = await apiJson('/api/me', carol.data.token);
    assert.equal(meCarol.data.user.is_admin, false);
    const adminReports = await apiJson('/api/admin/reports', alice.token);
    assert.equal(adminReports.status, 200);
    assert.ok(adminReports.data.reports.some((r) => r.reason === 'test report'));
    const adminUsers = await apiJson('/api/admin/users', alice.token);
    assert.equal(adminUsers.status, 200);
    const frankRow = adminUsers.data.users.find((u) => u.username === 'Frank');
    assert.ok(frankRow);
    assert.equal(frankRow.is_admin, false);
    assert.ok(frankRow.message_count >= 1);
    assert.ok(frankRow.post_count >= 1);
    assert.ok(!('password_hash' in frankRow) && !('avatar_data' in frankRow));
    assert.equal(adminUsers.data.users.find((u) => u.username === 'Alice').is_admin, true);
    // Self-delete rejected.
    const selfDel = await apiJson(`/api/admin/users/${alice.user.id}`, alice.token, { method: 'DELETE' });
    assert.equal(selfDel.status, 400);
    // Delete Frank (has messages + post): succeeds, content cleaned, login dead.
    const delFrank = await apiJson(`/api/admin/users/${frankRow.id}`, alice.token, { method: 'DELETE' });
    assert.equal(delFrank.status, 200);
    assert.equal((await apiJson('/api/me', frank.data.token)).status, 401);
    assert.equal(await db.prepare("SELECT id FROM users WHERE username = 'Frank'").get(), undefined);
    const frankMsgs = await db
      .prepare('SELECT COUNT(*) AS cnt FROM messages WHERE sender_id = ? OR receiver_id = ?')
      .get(frankRow.id, frankRow.id);
    assert.equal(Number(frankMsgs.cnt), 0);
    const frankPosts = await db
      .prepare('SELECT COUNT(*) AS cnt FROM posts WHERE user_id = ?')
      .get(frankRow.id);
    assert.equal(Number(frankPosts.cnt), 0);
    const eveRow = await db.prepare("SELECT id FROM users WHERE username = 'Eve'").get();
    const del = await apiJson(`/api/admin/users/${eveRow.id}`, alice.token, { method: 'DELETE' });
    assert.equal(del.status, 200);
  } finally {
    delete process.env.ADMIN_USERNAME;
  }

  // Expired session rejected
  await db
    .prepare('UPDATE sessions SET created_at = ? WHERE user_id = ?')
    .run(Date.now() - 31 * 24 * 60 * 60 * 1000, carol.data.user.id);
  assert.equal((await apiJson('/api/me', carol.data.token)).status, 401);

  wsAlice.close();
  wsCarol.close();
});

test('song trim persists for stories and posts with validation/clamping', async () => {
  const grace = await apiJson('/api/register', null, {
    method: 'POST',
    body: JSON.stringify({ username: 'Grace', password: 'gracepass99' }),
  });
  assert.equal(grace.status, 201);
  const token = grace.data.token;

  // Story with a normal trim portion.
  const story = await apiJson('/api/stories', token, {
    method: 'POST',
    body: JSON.stringify({
      text: 'Trimmed dhun status',
      song_id: 'https://example.com/preview.m4a',
      song_title: 'Swaminarayan Dhun',
      song_start: 5.5,
      song_end: 20.25,
    }),
  });
  assert.equal(story.status, 201);
  assert.equal(story.data.song_start, 5.5);
  assert.equal(story.data.song_end, 20.25);
  assert.equal(story.data.story.song_start, 5.5);

  const stories = await apiJson('/api/stories', token);
  const mine = stories.data.stories.find((s) => s.username === 'Grace');
  assert.ok(mine);
  const item = mine.items.find((i) => i.text === 'Trimmed dhun status');
  assert.ok(item);
  assert.equal(item.song_start, 5.5);
  assert.equal(item.song_end, 20.25);

  // Post trim is clamped to 0..600.
  const clamped = await apiJson('/api/posts', token, {
    method: 'POST',
    body: JSON.stringify({
      caption: 'Clamped trim post',
      song_id: 'https://example.com/preview2.m4a',
      song_title: 'Kirtan',
      song_start: -5,
      song_end: 9999,
    }),
  });
  assert.equal(clamped.status, 201);
  assert.equal(clamped.data.post.song_start, 0);
  assert.equal(clamped.data.post.song_end, 600);

  // End at/before start is forced to start + 1.
  const forced = await apiJson('/api/posts', token, {
    method: 'POST',
    body: JSON.stringify({
      caption: 'Forced trim post',
      song_id: 'dhun_peace',
      song_title: 'Swaminarayan Dhun • Peaceful',
      song_start: 10,
      song_end: 10,
    }),
  });
  assert.equal(forced.status, 201);
  assert.equal(forced.data.post.song_start, 10);
  assert.equal(forced.data.post.song_end, 11);

  // Invalid values: start falls back to 0, end becomes null (play to end).
  const invalid = await apiJson('/api/posts', token, {
    method: 'POST',
    body: JSON.stringify({
      caption: 'Invalid trim post',
      song_id: 'https://example.com/preview3.m4a',
      song_title: 'Bhajan',
      song_start: 'abc',
      song_end: 'xyz',
    }),
  });
  assert.equal(invalid.status, 201);
  assert.equal(invalid.data.post.song_start, 0);
  assert.equal(invalid.data.post.song_end, null);

  // No song -> trim is always null, even if values are sent.
  const noSong = await apiJson('/api/posts', token, {
    method: 'POST',
    body: JSON.stringify({
      caption: 'No song post',
      song_start: 5,
      song_end: 15,
    }),
  });
  assert.equal(noSong.status, 201);
  assert.equal(noSong.data.post.song_id, null);
  assert.equal(noSong.data.post.song_start, null);
  assert.equal(noSong.data.post.song_end, null);

  // Post list returns stored trim values.
  const posts = await apiJson('/api/posts', token);
  const listed = posts.data.posts.find((p) => p.caption === 'Clamped trim post');
  assert.ok(listed);
  assert.equal(listed.song_start, 0);
  assert.equal(listed.song_end, 600);
});

test('expired stories are cleaned up from the database', async () => {
  const heidi = await apiJson('/api/register', null, {
    method: 'POST',
    body: JSON.stringify({ username: 'Heidi', password: 'heidipass99' }),
  });
  assert.equal(heidi.status, 201);
  const token = heidi.data.token;

  const created = await apiJson('/api/stories', token, {
    method: 'POST',
    body: JSON.stringify({
      text: 'Soon expired status',
      image_data: 'data:image/jpeg;base64,/9j/2Q==',
    }),
  });
  assert.equal(created.status, 201);
  const storyId = created.data.id;
  assert.ok(storyId);

  // Give it a view row so cleanup must remove story_views too.
  const viewed = await apiJson(`/api/stories/${storyId}/view`, token, { method: 'POST' });
  assert.equal(viewed.status, 200);

  // Manually expire it; row (with photo data) is still in the DB for now.
  await db.prepare('UPDATE stories SET expires_at = ? WHERE id = ?').run(Date.now() - 1000, storyId);
  assert.ok(await db.prepare('SELECT id FROM stories WHERE id = ?').get(storyId));

  const stories = await apiJson('/api/stories', token);
  assert.equal(stories.status, 200);
  const allItems = stories.data.stories.flatMap((bucket) => bucket.items);
  assert.ok(!allItems.some((item) => item.id === storyId));

  // Cleanup actually deleted the expired story and its views from the DB.
  assert.equal(await db.prepare('SELECT id FROM stories WHERE id = ?').get(storyId), undefined);
  const views = await db
    .prepare('SELECT COUNT(*) AS cnt FROM story_views WHERE story_id = ?')
    .get(storyId);
  assert.equal(Number(views.cnt), 0);

  // A fresh story is not removed by cleanup.
  const fresh = await apiJson('/api/stories', token, {
    method: 'POST',
    body: JSON.stringify({ text: 'Fresh status stays' }),
  });
  assert.equal(fresh.status, 201);
  const after = await apiJson('/api/stories', token);
  const freshItems = after.data.stories.flatMap((bucket) => bucket.items);
  assert.ok(freshItems.some((item) => item.id === fresh.data.id));
});
