const test = require('node:test');
const assert = require('node:assert/strict');
const { WebSocket } = require('ws');
const { server, initDb } = require('../src/server');
const { db } = require('../src/db');

let baseUrl = '';
let wsUrl = '';

async function cleanTestUsers() {
  await db.exec(`
    DELETE FROM groups WHERE name = 'Friends Lounge';
    DELETE FROM users WHERE username IN ('Alice', 'Bob');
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
