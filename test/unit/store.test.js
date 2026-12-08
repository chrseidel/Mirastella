const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { createLibrary, recordBoard, addFolder, children } = require('../../src/core/library');
const { load, save } = require('../../src/core/store');

function tempFile(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'boardkeeper-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return { dir, file: path.join(dir, 'library.json') };
}

// The file must load as an empty library and its content must survive, set aside.
function assertKeptAside({ dir, file }, content) {
  writeFileSync(file, content);
  assert.deepEqual(load(file), createLibrary());
  const names = readdirSync(dir);
  assert.equal(names.length, 1);
  assert.match(names[0], /\.damaged-/);
  assert.equal(readFileSync(path.join(dir, names[0]), 'utf8'), content);
}

function withFolders(folders) {
  return JSON.stringify({ ...createLibrary(), folders: { ...createLibrary().folders, ...folders } });
}

test('missing file gives an empty library', (t) => {
  const { file } = tempFile(t);
  assert.deepEqual(load(file), createLibrary());
});

test('round trip, owner-only', (t) => {
  const { dir, file } = tempFile(t);
  const state = createLibrary();
  const child = addFolder(state, 'Child', addFolder(state, 'Parent'));
  recordBoard(state, { id: 'b1', title: 'Plan', link: 'sealed', folderId: child });
  save(file, state);
  assert.deepEqual(load(file), state);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.deepEqual(readdirSync(dir), ['library.json']);
});

test('a leftover temp file does not widen the permissions', (t) => {
  const { file } = tempFile(t);
  writeFileSync(`${file}.tmp`, 'old', { mode: 0o644 });
  save(file, createLibrary());
  assert.equal(statSync(file).mode & 0o777, 0o600);
});

test('damaged file is kept aside', (t) => {
  assertKeptAside(tempFile(t), '{"version":1,');
});

test('wrong shape counts as damaged', (t) => {
  for (const content of ['null', '[]', '{}', '{"folders":{}}', '{"boards":{}}', '{"folders":[],"boards":{}}', withFolders({ a: null })]) {
    assertKeptAside(tempFile(t), content);
  }
});

test('cyclic folder chain counts as damaged', (t) => {
  assertKeptAside(tempFile(t), withFolders({ a: { id: 'a', name: 'A', parentId: 'a' } }));
  assertKeptAside(tempFile(t), withFolders({
    a: { id: 'a', name: 'A', parentId: 'b' },
    b: { id: 'b', name: 'B', parentId: 'a' },
  }));
});

test('missing parent folder counts as damaged', (t) => {
  assertKeptAside(tempFile(t), withFolders({ a: { id: 'a', name: 'A', parentId: 'gone' } }));
  assertKeptAside(tempFile(t), withFolders({ a: { id: 'a', name: 'A', parentId: 'toString' } }));
});

test('an unreadable file is an error, not an empty library', (t) => {
  const { dir } = tempFile(t);
  assert.throws(() => load(dir), { code: 'EISDIR' });
});

// A saved library with some top-level keys replaced; `undefined` leaves a key out.
function withKeys(keys) {
  return JSON.stringify({ ...createLibrary(), ...keys });
}

function loadContent(t, content) {
  const { dir, file } = tempFile(t);
  writeFileSync(file, content);
  const state = load(file);
  assert.deepEqual(readdirSync(dir), ['library.json']);
  return state;
}

test('a missing Inbox counts as damaged', (t) => {
  assertKeptAside(tempFile(t), withKeys({ folders: {} }));
});

test('an Inbox below another folder counts as damaged', (t) => {
  assertKeptAside(tempFile(t), withFolders({
    a: { id: 'a', name: 'A', parentId: null },
    inbox: { id: 'inbox', name: 'Inbox', parentId: 'a' },
  }));
});

test('a folder that is not an object counts as damaged', (t) => {
  for (const folder of [null, 'A', []]) assertKeptAside(tempFile(t), withFolders({ a: folder }));
});

test('a board that is not an object counts as damaged', (t) => {
  for (const board of [null, 'B', []]) assertKeptAside(tempFile(t), withKeys({ boards: { b: board } }));
});

test('a folder name that is not a string counts as damaged', (t) => {
  assertKeptAside(tempFile(t), withFolders({ a: { id: 'a', parentId: null } }));
  assertKeptAside(tempFile(t), withFolders({ a: { id: 'a', name: 7, parentId: null } }));
});

test('a board title that is not a string counts as damaged', (t) => {
  assertKeptAside(tempFile(t), withKeys({ boards: { b: { id: 'b', folderId: 'inbox' } } }));
  assertKeptAside(tempFile(t), withKeys({ boards: { b: { id: 'b', title: 7, folderId: 'inbox' } } }));
});

test('a board in a missing folder moves to the Inbox', (t) => {
  const board = { id: 'b', title: 'Plan', link: 'sealed', secret: 'sealed' };
  for (const folderId of ['gone', 'toString', undefined]) {
    const state = loadContent(t, withKeys({ boards: { b: { ...board, folderId } } }));
    assert.deepEqual(state.boards.b, { ...board, folderId: 'inbox', order: 0, protected: true });
  }
});

test('missing settings take their defaults', (t) => {
  const state = loadContent(t, withKeys({ expanded: undefined, lastBoardId: undefined, importOffered: undefined }));
  assert.deepEqual(state, createLibrary());
});

test('expanded that is not a list becomes empty', (t) => {
  for (const expanded of [null, 'inbox', {}]) {
    assert.deepEqual(loadContent(t, withKeys({ expanded })).expanded, []);
  }
});

test('another version counts as damaged', (t) => {
  for (const version of [2, '1', undefined]) assertKeptAside(tempFile(t), withKeys({ version }));
});

test('save creates the parent directory', (t) => {
  const { dir } = tempFile(t);
  const file = path.join(dir, 'a', 'b', 'library.json');
  save(file, createLibrary());
  assert.deepEqual(load(file), createLibrary());
});

test('a library saved without sidebar settings still loads', (t) => {
  const board = { id: 'b', title: 'Plan', folderId: 'inbox', favorite: true, link: 'sealed', secret: 'sealed' };
  const state = loadContent(t, withKeys({ boards: { b: board }, sidebarWidth: undefined, sidebarCollapsed: undefined }));
  assert.deepEqual(state, { ...createLibrary(), boards: { b: { ...board, order: 0, protected: true } } });
});

test('saved sidebar settings are kept', (t) => {
  const state = loadContent(t, withKeys({ sidebarWidth: 300, sidebarCollapsed: true }));
  assert.deepEqual([state.sidebarWidth, state.sidebarCollapsed], [300, true]);
});

test('a sidebar setting of the wrong type takes its default', (t) => {
  for (const value of [null, '300', {}, []]) {
    const state = loadContent(t, withKeys({ sidebarWidth: value, sidebarCollapsed: value }));
    assert.deepEqual(state, createLibrary());
  }
  assert.equal(loadContent(t, withKeys({ sidebarCollapsed: 1 })).sidebarCollapsed, false);
});

test('a saved sidebar width out of range is clamped', (t) => {
  assert.equal(loadContent(t, withKeys({ sidebarWidth: 50 })).sidebarWidth, 232);
  assert.equal(loadContent(t, withKeys({ sidebarWidth: 5000 })).sidebarWidth, 320);
});

test('the temp file is synced to disk before it replaces the library', (t) => {
  const fs = require('node:fs');
  const { file } = tempFile(t);
  const calls = [];
  const fsync = fs.fsyncSync;
  t.mock.method(fs, 'fsyncSync', (...args) => {
    calls.push('fsync');
    return fsync(...args);
  });
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (...args) => {
    calls.push('rename');
    return rename(...args);
  });
  save(file, createLibrary());
  assert.deepEqual(calls.slice(-2), ['fsync', 'rename']);
  assert.deepEqual(load(file), createLibrary());
});

test('a library saved without a language still loads and follows the system', (t) => {
  const board = { id: 'b', title: 'Plan', folderId: 'inbox', favorite: true, link: 'sealed', secret: 'sealed' };
  const state = loadContent(t, withKeys({ boards: { b: board }, language: undefined }));
  assert.deepEqual(state, { ...createLibrary(), boards: { b: { ...board, order: 0, protected: true } } });
});

test('a saved language is kept; an unknown one follows the system without counting as damage', (t) => {
  for (const language of ['de', 'en']) assert.equal(loadContent(t, withKeys({ language })).language, language);
  for (const language of ['fr', 7, {}, []]) assert.equal(loadContent(t, withKeys({ language })).language, null);
});

// A file as the app wrote it before the redesign: no order, no `protected`, no theme.
function oldLibrary() {
  const folder = (id, name, parentId) => ({ id, name, parentId });
  const board = (id, title, folderId, rest) => ({ id, title, folderId, favorite: false, link: null, secret: null, ...rest });
  return {
    version: 1,
    folders: Object.fromEntries([
      folder('inbox', 'Inbox', null), folder('w', 'work', null), folder('z', 'Zoo', null), folder('a', 'Archive', null),
      folder('s10', 'Sprint 10', 'w'), folder('s9', 'Sprint 9', 'w'), folder('in', 'In the Inbox', 'inbox'),
    ].map((f) => [f.id, f])),
    boards: Object.fromEntries([
      board('b=', 'beta', 'w', { favorite: true, link: 'sealed-link', secret: 'sealed-secret' }),
      board('a=', 'Aardvark', 'w', { link: 'other-link' }),
      board('d=', 'Deep', 's10', { secret: 'deep-secret' }),
      board('i2=', 'Item 10', 'inbox'),
      board('i1=', 'Item 9', 'inbox'),
    ].map((b) => [b.id, b])),
    expanded: ['w', 's10'],
    lastBoardId: 'b=',
    importOffered: true,
    sidebarWidth: 300,
    sidebarCollapsed: false,
    language: 'en',
  };
}
const ids = (state, parentId) => children(state, parentId).map((child) => child.id);

test('migration keeps everything in today\'s alphabetical order and keeps a copy', (t) => {
  const { dir, file } = tempFile(t);
  const old = oldLibrary();
  const bytes = `${JSON.stringify(old, null, 1)}\n`;
  writeFileSync(file, bytes, { mode: 0o644 });
  const state = load(file);

  const copy = `${file}.before-redesign`;
  assert.equal(readFileSync(copy, 'utf8'), bytes);
  assert.equal(statSync(copy).mode & 0o777, 0o600);
  assert.equal(readFileSync(file, 'utf8'), bytes);
  assert.deepEqual(readdirSync(dir).sort(), ['library.json', 'library.json.before-redesign']);

  // Nothing of the old file is changed or dropped; only the new fields are added.
  const without = (map, ...keys) => Object.fromEntries(Object.entries(map).map(([id, item]) => (
    [id, Object.fromEntries(Object.entries(item).filter(([key]) => !keys.includes(key)))])));
  assert.deepEqual({ ...state, folders: without(state.folders, 'order'), boards: without(state.boards, 'order', 'protected') },
    { ...old, theme: 'system' });
  assert.deepEqual(Object.values(state.boards).filter((board) => board.protected).map((board) => board.id), ['b=', 'd=']);

  assert.deepEqual(ids(state, null), ['a', 'w', 'z', 'inbox']);
  assert.deepEqual(ids(state, 'w'), ['s9', 's10', 'a=', 'b=']);
  assert.deepEqual(ids(state, 'inbox'), ['in', 'i1=', 'i2=']);
  assert.deepEqual(ids(state, 's10'), ['d=']);

  save(file, state);
  assert.deepEqual(load(file), state);
  writeFileSync(file, JSON.stringify(oldLibrary())); // an old file again: the first copy stays
  load(file);
  assert.equal(readFileSync(copy, 'utf8'), bytes);
});

test('untitled boards are sorted by the name they are shown with', (t) => {
  const board = (id, title) => ({ id, title, folderId: 'inbox' });
  const old = {
    ...oldLibrary(), boards: { u: board('u', 'Untitled board'), c: board('c', 'Czech'), m: board('m', 'Maps') },
    folders: { inbox: { id: 'inbox', name: 'Inbox', parentId: null } },
  };
  for (const [language, locale, order] of [
    ['de', 'en-US', ['u', 'c', 'm']], [null, 'de-DE', ['u', 'c', 'm']], [null, 'en-US', ['c', 'm', 'u']],
  ]) {
    const { file } = tempFile(t);
    writeFileSync(file, JSON.stringify({ ...old, language }));
    assert.deepEqual(ids(load(file, locale), 'inbox'), order, `${language} ${locale}`);
  }
});

test('if the copy cannot be written, loading fails and the old file stays as it was', (t) => {
  const { dir, file } = tempFile(t);
  const bytes = JSON.stringify(oldLibrary());
  writeFileSync(file, bytes);
  mkdirSync(`${file}.before-redesign.tmp`);
  assert.throws(() => load(file));
  assert.equal(readFileSync(file, 'utf8'), bytes);
  assert.ok(readdirSync(dir).every((name) => !name.includes('damaged')));
});

test('a library of today gets no copy, and items without a place go to the end', (t) => {
  const state = createLibrary();
  const folder = addFolder(state, 'Zulu');
  recordBoard(state, { id: 'p', title: 'Placed', folderId: folder });
  state.boards.late = { id: 'late', title: 'Added by an older version', folderId: folder, secret: 'sealed' };
  state.folders.new = { id: 'new', name: 'Also older', parentId: folder };
  state.theme = 'dark';
  const loaded = loadContent(t, JSON.stringify(state));
  assert.deepEqual(ids(loaded, folder), ['p', 'new', 'late']);
  assert.equal(loaded.boards.late.protected, true);
  assert.equal(loaded.theme, 'dark');
  assert.equal(loadContent(t, withKeys({ theme: 'pink' })).theme, 'system');
});

test('the width the old app saved unasked becomes the default; 280 chosen since stays', (t) => {
  const { file } = tempFile(t);
  writeFileSync(file, JSON.stringify({ ...oldLibrary(), sidebarWidth: 280 }));
  assert.equal(load(file).sidebarWidth, null);
  assert.equal(loadContent(t, withKeys({ sidebarWidth: 280 })).sidebarWidth, 280);
});
