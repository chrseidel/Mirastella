const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createLibrary, recordBoard, addFolder, setFavorite, move } = require('../../src/core/library');
const { treeRows: rowsIn } = require('../../src/ui/tree');
const { createT } = require('../../src/core/i18n');

const treeRows = (state, query) => rowsIn(state, query, createT('en'));

// `kind label @depth`
const outline = (rows) => rows.map((row) => `${row.kind} ${row.label} @${row.depth}`);

function board(state, id, title, folderId) {
  recordBoard(state, { id, title, folderId });
}

test('an empty library shows only the Inbox, closed and counted', () => {
  assert.deepEqual(treeRows(createLibrary(), ''), [
    { kind: 'folder', id: 'inbox', label: 'Inbox', depth: 0, open: false, count: 0 },
  ]);
});

test('favorites come first under their heading, alphabetical, and stay in their folder', () => {
  const s = createLibrary();
  board(s, 'z', 'Zeta');
  board(s, 'a', 'alpha');
  board(s, 'm', 'Middle');
  setFavorite(s, 'z', true);
  setFavorite(s, 'a', true);
  s.expanded = ['inbox'];
  const rows = treeRows(s, '');
  assert.deepEqual(rows.slice(0, 3), [
    { kind: 'heading', id: null, label: 'FAVORITES', depth: 0 },
    { kind: 'board', id: 'a', label: 'alpha', depth: 0 },
    { kind: 'board', id: 'z', label: 'Zeta', depth: 0 },
  ]);
  assert.deepEqual(outline(rows.slice(3)),
    ['folder Inbox @0', 'board Zeta @1', 'board alpha @1', 'board Middle @1']);
});

test('without favorites there is no heading', () => {
  const s = createLibrary();
  board(s, 'a', 'Alpha');
  assert.ok(treeRows(s, '').every((row) => row.kind !== 'heading'));
});

test('folders and boards come in their own order, mixed, the Inbox last at the root', () => {
  const s = createLibrary();
  const work = addFolder(s, 'work');
  const zoo = addFolder(s, 'Zoo');
  addFolder(s, 'Archive');
  board(s, 'b', 'beta', work);
  const sprint = addFolder(s, 'Sprint', work);
  board(s, 'a', 'Aardvark', work);
  board(s, 'd', 'Deep', sprint);
  move(s, { kind: 'folder', id: zoo }, null, work);
  s.expanded = [work, sprint];
  assert.deepEqual(outline(treeRows(s, '')), [
    'folder Zoo @0',
    'folder work @0',
    'board beta @1',
    'folder Sprint @1',
    'board Deep @2',
    'board Aardvark @1',
    'folder Archive @0',
    'folder Inbox @0',
  ]);
});

test('a closed folder hides its children, however far down', () => {
  const s = createLibrary();
  const a = addFolder(s, 'A'), b = addFolder(s, 'B', a);
  board(s, 'x', 'Hidden', b);
  s.expanded = [b];
  const rows = treeRows(s, '');
  assert.deepEqual(outline(rows), ['folder A @0', 'folder Inbox @0']);
  assert.equal(rows[0].open, false);
  s.expanded = [a];
  const opened = treeRows(s, '');
  assert.deepEqual(outline(opened), ['folder A @0', 'folder B @1', 'folder Inbox @0']);
  assert.deepEqual([opened[0].open, opened[1].open], [true, false]);
});

test('only the Inbox has a count, of the boards directly in it', () => {
  const s = createLibrary();
  const a = addFolder(s, 'A');
  const sub = addFolder(s, 'Sub', 'inbox');
  board(s, '1', 'One');
  board(s, '2', 'Two');
  board(s, '3', 'Three', sub);
  board(s, '4', 'Four');
  move(s, { kind: 'board', id: '4' }, a, null);
  const rows = treeRows(s, '');
  assert.equal(rows.at(-1).count, 2);
  assert.equal('count' in rows[0], false);
});

test('a query returns only the matching boards, flat', () => {
  const s = createLibrary();
  const a = addFolder(s, 'Retro folder'), b = addFolder(s, 'B', a);
  board(s, 'x', 'Sprint Retro', b);
  board(s, 'y', 'retro two');
  board(s, 'z', 'Roadmap');
  setFavorite(s, 'x', true);
  assert.deepEqual(treeRows(s, ' RETRO '), [
    { kind: 'board', id: 'y', label: 'retro two', depth: 0 },
    { kind: 'board', id: 'x', label: 'Sprint Retro', depth: 0 },
  ]);
  assert.deepEqual(treeRows(s, 'nothing'), []);
  assert.deepEqual(treeRows(s, '   '), treeRows(s, ''));
});

test('in German the Inbox, the heading and an untitled board are translated, also for the search', () => {
  const s = createLibrary();
  board(s, 'u');
  setFavorite(s, 'u', true);
  const de = createT('de');
  assert.deepEqual(outline(rowsIn(s, '', de)), ['heading FAVORITEN @0', 'board Board ohne Titel @0', 'folder Eingang @0']);
  assert.deepEqual(outline(rowsIn(s, 'ohne', de)), ['board Board ohne Titel @0']);
  assert.deepEqual(rowsIn(s, 'untitled', de), []);
});
