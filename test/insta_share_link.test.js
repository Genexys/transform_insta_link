const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

// No database. Instagram's share links redirect as `redirects` says; every
// other request gets an empty 404.
delete process.env.DATABASE_URL;
let redirects = {};
let asked = [];
global.fetch = async (url, init = {}) => {
  const href = String(url);
  asked.push({ href, init });
  if (href in redirects) {
    const location = redirects[href];
    if (location instanceof Error) throw location;
    return new Response(null, {
      status: location ? 302 : 200,
      headers: location ? { location } : {},
    });
  }
  return new Response('{}', { status: 404 });
};

const {
  findsocialLinks,
  isInstagramShareLink,
  resolveInstagramShareLink,
} = require('../link_utils.js');
const { registerMessageHandlers } = require('../message_handlers.js');

const SHARE = 'https://www.instagram.com/share/F-rn7-MTj';
const REEL =
  'https://www.instagram.com/reel/DfE5ZLwPl-I/?jplx=NTc4MTIwNjQ2YQ%3D%3D&utm_source=ig_web_copy_link';

test('share links are recognised only when asked for', () => {
  for (const link of [
    SHARE,
    'https://www.instagram.com/share/F-rn7-MTj/',
    'instagram.com/share/reel/BAabc123',
    'https://www.instagram.com/share/p/BAabc123/?igsh=xyz',
  ]) {
    assert.equal(isInstagramShareLink(link), true, link);
  }
  assert.equal(
    isInstagramShareLink('https://www.instagram.com/reel/X/'),
    false
  );
  assert.equal(isInstagramShareLink('https://vxinstagram.com/share/X'), false);
  assert.equal(isInstagramShareLink('https://www.instagram.com/share/'), false);

  const text = `смотри ${SHARE} и https://x.com/a/status/1`;
  assert.deepEqual(findsocialLinks(text), ['https://x.com/a/status/1']);
  assert.deepEqual(findsocialLinks(text, { instagramShare: true }), [
    SHARE,
    'https://x.com/a/status/1',
  ]);
});

test('a share link resolves to the post, without the tracking query', async () => {
  redirects = { [SHARE]: REEL };
  asked = [];
  assert.equal(
    await resolveInstagramShareLink(SHARE),
    'https://www.instagram.com/reel/DfE5ZLwPl-I/'
  );
  assert.equal(asked[0].init.redirect, 'manual');
  assert.equal(asked[0].init.headers['user-agent'], 'Mozilla/5.0');

  redirects = {
    [SHARE]: '/p/BAabc123/',
    'https://www.instagram.com/share/reel/R1':
      'https://www.instagram.com/reels/R2/',
  };
  assert.equal(
    await resolveInstagramShareLink(SHARE),
    'https://www.instagram.com/p/BAabc123/'
  );
  assert.equal(
    await resolveInstagramShareLink('https://www.instagram.com/share/reel/R1'),
    'https://www.instagram.com/reel/R2/'
  );
});

test('a share link Instagram does not resolve gives null', async () => {
  for (const location of [
    'https://www.instagram.com/accounts/login/?next=%2Fshare%2FF-rn7-MTj%2F',
    'https://www.instagram.com/share/F-rn7-MTj/',
    'https://evil.example/reel/X/',
    '',
    new Error('timeout'),
  ]) {
    redirects = { [SHARE]: location };
    assert.equal(
      await resolveInstagramShareLink(SHARE),
      null,
      String(location)
    );
  }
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

let messageId = 10;
async function send(text, messages = 1) {
  messageId += 1;
  const bot = createBot();
  const fixed = [];
  registerMessageHandlers(
    bot,
    {
      getPreferredFixers: () => ({}),
      getWorkingInstaFixUrl: async url => {
        fixed.push(url);
        return url.replace('www.instagram.com', 'previewlinkbot.xyz');
      },
      getWorkingTikTokUrl: async url => url,
      getWorkingTwitterUrl: async url => url,
    },
    { downloadsEnabled: false, youtubeAvailable: () => true }
  );
  bot.emit('message', {
    message_id: messageId,
    chat: { id: 801, type: 'private' },
    from: { id: 801, language_code: 'ru' },
    text,
  });
  const sent = () => bot.calls.filter(c => c.name === 'sendMessage');
  for (let i = 0; i < 300 && sent().length < messages; i++) {
    await new Promise(resolve => setImmediate(resolve));
  }
  return { message: sent()[0], fixed, bot };
}

test('a share link in a message is answered with the post preview', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  redirects = { [SHARE]: REEL };
  const { message, fixed } = await send(SHARE);
  assert.deepEqual(fixed, ['https://www.instagram.com/reel/DfE5ZLwPl-I/']);
  assert.match(message.args[1], /previewlinkbot\.xyz\/reel\/DfE5ZLwPl-I\//);
});

test('a share link that does not resolve gets a note, once', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  redirects = { [SHARE]: '' };
  const { message, fixed, bot } = await send(SHARE);
  assert.deepEqual(fixed, []);
  assert.match(message.args[1], /^⚠️ Instagram не отдал пост/);
  assert.equal(message.args[2].reply_parameters.message_id, messageId);
  assert.equal(message.args[2].link_preview_options.is_disabled, true);

  // Editing the message does not repeat the note.
  bot.emit('edited_message', {
    message_id: messageId,
    chat: { id: 801, type: 'private' },
    from: { id: 801, language_code: 'ru' },
    text: `${SHARE} !`,
  });
  for (let i = 0; i < 100; i++) await new Promise(r => setImmediate(r));
  assert.equal(bot.calls.filter(c => c.name === 'sendMessage').length, 1);
});

test('a resolved link next to an unresolved one: both answered', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const other = 'https://www.instagram.com/share/OTHER1';
  redirects = { [SHARE]: REEL, [other]: '' };
  const { bot, fixed } = await send(`${SHARE} ${other}`, 2);
  assert.deepEqual(fixed, ['https://www.instagram.com/reel/DfE5ZLwPl-I/']);
  const texts = bot.calls
    .filter(c => c.name === 'sendMessage')
    .map(c => c.args[1]);
  assert.equal(texts.length, 2);
  assert.ok(texts.some(text => /^⚠️/.test(text)));
  assert.ok(
    texts.some(text => text.includes('previewlinkbot.xyz/reel/DfE5ZLwPl-I/'))
  );
  assert.ok(texts.some(text => text.includes(other)));
});
