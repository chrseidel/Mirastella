const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readOfficial } = require('../../src/core/importer.js');

const url = (id) => `https://miro.com/app/board/${id}/`;
const read = (titles, tabs) => readOfficial(JSON.stringify({ SAVED_TAB_TITLES: titles, SAVED_TABS_KEY: tabs }));

test('titles and tabs are joined by board id', () => {
  const shared = `${url('a=')}?share_link_id=1`;
  assert.deepEqual(read({ 'a=': 'Retro', 'b=': 'Roadmap' }, { 'a=': shared, 'c=': url('c=') }), [
    { id: 'a=', title: 'Retro', url: shared },
    { id: 'b=', title: 'Roadmap', url: null },
    { id: 'c=', title: null, url: url('c=') },
  ]);
});
test('either key alone is enough', () => {
  assert.deepEqual(read({ 'a=': 'Retro' }), [{ id: 'a=', title: 'Retro', url: null }]);
  assert.deepEqual(read(undefined, { 'a=': url('a=') }), [{ id: 'a=', title: null, url: url('a=') }]);
});
test('titles are cleaned like page titles', () => {
  assert.deepEqual(read({ 'a=': ' Retro - Miro ', 'b=': 'Sign in | Miro' }, { 'b=': url('b=') }), [
    { id: 'a=', title: 'Retro', url: null },
    { id: 'b=', title: null, url: url('b=') },
  ]);
});
test('unreadable or unexpected files give nothing', () => {
  for (const text of ['', 'not json', '{}', 'null', '7', '"text"', '[]', undefined,
    '{"SAVED_TAB_TITLES":null,"SAVED_TABS_KEY":null}',
    '{"SAVED_TAB_TITLES":"abc","SAVED_TABS_KEY":["x"]}']) {
    assert.deepEqual(readOfficial(text), [], String(text));
  }
});
test('wrong-typed values are dropped, and entries with nothing left are skipped', () => {
  assert.deepEqual(read({ 'a=': 7, 'b=': { x: 1 }, 'c=': '  ' }, { 'a=': url('a='), 'b=': null, 'c=': 7 }), [
    { id: 'a=', title: null, url: url('a=') },
  ]);
});
test('only an https miro.com URL of the same board is kept', () => {
  for (const bad of [
    'http://miro.com/app/board/a=/', 'https://evil.example/app/board/a=/', 'https://miro.com.evil.example/app/board/a=/',
    'https://miro.com/app/board/other=/', 'https://miro.com/app/', 'blob:https://miro.com/app/board/a=/',
    'https://user:pw@miro.com/app/board/a=/', 'javascript:alert(1)', 'file:///etc/passwd', 'not a url',
  ]) {
    assert.deepEqual(read({ 'a=': 'Retro' }, { 'a=': bad }), [{ id: 'a=', title: 'Retro', url: null }], bad);
    assert.deepEqual(read({}, { 'a=': bad }), [], bad);
  }
});
test('ids that cannot be a board are skipped', () => {
  const ids = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', '', '.', '..', '\ud800'];
  // Written by hand: an object literal would treat __proto__ as the prototype.
  const map = (value) => `{${ids.map((id) => `${JSON.stringify(id)}:${JSON.stringify(value)}`).join(',')}}`;
  assert.deepEqual(readOfficial(`{"SAVED_TAB_TITLES":${map('Evil')},"SAVED_TABS_KEY":${map(url('x='))}}`), []);
});
