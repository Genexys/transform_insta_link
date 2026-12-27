const test = require('node:test');
const assert = require('node:assert/strict');
const { createPlatformResolvers } = require('../platform_resolvers');

test('a preview service answering 404 counts as down: fallback host', async t => {
  const calls = [];
  t.mock.method(global, 'fetch', async url => {
    calls.push(String(url));
    if (String(url).startsWith('https://previewlinkbot.xyz/health')) {
      return { ok: false, status: 404 };
    }
    return { ok: true, status: 200 };
  });
  const resolvers = createPlatformResolvers(async () => {});
  const url = await resolvers.getWorkingInstaFixUrl(
    'https://www.instagram.com/p/ABC123/'
  );
  assert.equal(url, 'https://kkinstagram.com/p/ABC123/');
});

test('a preview service answering 200 is used', async t => {
  t.mock.method(global, 'fetch', async () => ({ ok: true, status: 200 }));
  const resolvers = createPlatformResolvers(async () => {});
  const url = await resolvers.getWorkingInstaFixUrl(
    'https://www.instagram.com/p/ABC123/'
  );
  assert.match(url, /previewlinkbot\.xyz/);
});
