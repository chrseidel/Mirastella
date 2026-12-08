const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseBoardUrl, boardUrl, isMiroOrigin, cleanTitle, inviteText } = require('../../src/core/urls.js');

test('one id for every URL form', () => {
  for (const u of ['https://miro.com/app/board/uXjVabc123=/', 'https://miro.com/app/board/uXjVabc123=',
    'https://miro.com/app/board/uXjVabc123%3D/?moveToWidget=1'])
    assert.equal(parseBoardUrl(u).boardId, 'uXjVabc123=');
});
test('share link is kept only when present', () => {
  const u = 'https://miro.com/app/board/a=/?share_link_id=42';
  assert.equal(parseBoardUrl(u).shareLink, u);
  assert.equal(parseBoardUrl('https://miro.com/app/board/a=/').shareLink, null);
});
test('rejects non-boards', () => {
  for (const u of ['https://miro.com/app/dashboard/', 'http://miro.com/app/board/a=/',
    'https://miro.com.evil.test/app/board/a=/', 'not a url'])
    assert.equal(parseBoardUrl(u), null);
});
test('titles', () => {
  assert.equal(cleanTitle('Sprint Retro, Visual Workspace for Innovation'), 'Sprint Retro');
  assert.equal(cleanTitle('Sprint Retro - Miro'), 'Sprint Retro');
  for (const t of ['Miro', '', 'Sign in | Miro | The Visual Workspace for Innovation'])
    assert.equal(cleanTitle(t), null);
});
test('generic Miro page titles are rejected', () => {
  for (const t of ['Sign in | The Visual Workspace for Innovation', 'Miro | The Visual Workspace for Innovation',
    'Miro | Online Whiteboard for Visual Collaboration', 'Sign up, Visual Workspace for Innovation'])
    assert.equal(cleanTitle(t), null, t);
});
test('board titles resembling generic ones survive', () => {
  assert.equal(cleanTitle('Sign up flow'), 'Sign up flow');
  assert.equal(cleanTitle('Q3 | Miro rollout - Miro'), 'Q3 | Miro rollout');
});
test('board URL is built from an id and parses back to it', () => {
  assert.equal(boardUrl('uXjVabc123='), 'https://miro.com/app/board/uXjVabc123=/');
  assert.equal(parseBoardUrl(boardUrl('uXjVabc123=')).boardId, 'uXjVabc123=');
});
test('Miro origin is matched exactly', () => {
  assert.equal(isMiroOrigin('https://miro.com/app/dashboard/'), true);
  for (const u of ['http://miro.com/', 'https://miro.com.evil.test/', 'https://evil.test/https://miro.com/', 'not a url'])
    assert.equal(isMiroOrigin(u), false);
});
test('an invite is the link, with the password when there is one', () => {
  assert.equal(inviteText('L', 'pw'), 'L\nPassword: pw');
  assert.equal(inviteText('L', null), 'L');
});
