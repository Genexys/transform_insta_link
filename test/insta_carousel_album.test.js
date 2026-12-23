const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

// No database; the preview service answers /extract with a carousel.
delete process.env.DATABASE_URL;
let carousel = [];
global.fetch = async url => {
  const { pathname } = new URL(String(url));
  if (pathname === '/extract/MANY') {
    return Response.json({
      ok: true,
      data: { owner_username: 'author', caption: 'hello', media: carousel },
    });
  }
  return new Response('{}', { status: 404 });
};

const {
  registerMessageHandlers,
  splitIntoAlbums,
} = require('../message_handlers.js');

test('albums are near-equal, at most 10 and never a lone item', () => {
  const sizes = n =>
    splitIntoAlbums(Array.from({ length: n }, (_, i) => i)).map(a => a.length);
  assert.deepEqual(sizes(2), [2]);
  assert.deepEqual(sizes(10), [10]);
  assert.deepEqual(sizes(11), [6, 5]);
  assert.deepEqual(sizes(13), [7, 6]);
  assert.deepEqual(sizes(20), [10, 10]);
  assert.deepEqual(
    splitIntoAlbums(Array.from({ length: 13 }, (_, i) => i)).flat(),
    Array.from({ length: 13 }, (_, i) => i)
  );
});

function createBot() {
  const bot = new EventEmitter();
  bot.calls = [];
  for (const name of [
    'sendMessage',
    'deleteMessage',
    'editMessageText',
    'editMessageReplyMarkup',
    'sendChatAction',
    'sendMediaGroup',
  ]) {
    bot[name] = async (...args) => {
      bot.calls.push({ name, args });
      return name === 'sendMessage' ? { message_id: 9000 } : true;
    };
  }
  bot.getMe = async () => ({ id: 999, username: 'fix_bot' });
  bot.getChatMember = async () => ({
    status: 'administrator',
    can_delete_messages: true,
  });
  return bot;
}

test('a carousel of 13 is sent whole, as two albums', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  carousel = Array.from({ length: 13 }, (_, i) => ({
    type: i === 4 ? 'video' : 'image',
    url: `https://cdn.example/${i}.jpg`,
  }));
  const bot = createBot();
  registerMessageHandlers(
    bot,
    {
      getPreferredFixers: () => ({}),
      getWorkingInstaFixUrl: async url =>
        url.replace('www.instagram.com', 'previewlinkbot.xyz'),
      getWorkingTikTokUrl: async url => url,
      getWorkingTwitterUrl: async url => url,
    },
    { downloadsEnabled: false, youtubeAvailable: () => true }
  );
  bot.emit('message', {
    message_id: 11,
    chat: { id: 701, type: 'private' },
    from: { id: 701, language_code: 'ru' },
    text: 'https://www.instagram.com/p/MANY/',
  });
  const albums = () => bot.calls.filter(c => c.name === 'sendMediaGroup');
  for (let i = 0; i < 300 && albums().length < 2; i++) {
    await new Promise(resolve => setImmediate(resolve));
  }
  const sent = albums().map(c => c.args[1]);
  assert.deepEqual(
    sent.map(items => items.length),
    [7, 6]
  );
  assert.deepEqual(
    sent.flat().map(item => item.media),
    carousel.map(m => m.url)
  );
  assert.equal(sent[0][0].caption, '@author\n\nhello');
  assert.equal(sent.flat().filter(item => item.caption).length, 1);
  assert.equal(sent[0][4].type, 'video');
});
