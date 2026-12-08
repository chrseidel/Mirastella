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
