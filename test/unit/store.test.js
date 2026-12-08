const test = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { createLibrary, recordBoard, addFolder } = require('../../src/core/library');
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
    assert.deepEqual(state.boards.b, { ...board, folderId: 'inbox' });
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
  assert.deepEqual(state, { ...createLibrary(), boards: { b: board } });
});

test('saved sidebar settings are kept', (t) => {
  const state = loadContent(t, withKeys({ sidebarWidth: 333, sidebarCollapsed: true }));
  assert.deepEqual([state.sidebarWidth, state.sidebarCollapsed], [333, true]);
});

test('a sidebar setting of the wrong type takes its default', (t) => {
  for (const value of [null, '300', {}, []]) {
    const state = loadContent(t, withKeys({ sidebarWidth: value, sidebarCollapsed: value }));
    assert.deepEqual(state, createLibrary());
  }
  assert.equal(loadContent(t, withKeys({ sidebarCollapsed: 1 })).sidebarCollapsed, false);
});

test('a saved sidebar width out of range is clamped', (t) => {
  assert.equal(loadContent(t, withKeys({ sidebarWidth: 50 })).sidebarWidth, 200);
  assert.equal(loadContent(t, withKeys({ sidebarWidth: 5000 })).sidebarWidth, 480);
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
  assert.deepEqual(state, { ...createLibrary(), boards: { b: board } });
});

test('a saved language is kept; an unknown one follows the system without counting as damage', (t) => {
  for (const language of ['de', 'en']) assert.equal(loadContent(t, withKeys({ language })).language, language);
  for (const language of ['fr', 7, {}, []]) assert.equal(loadContent(t, withKeys({ language })).language, null);
});
