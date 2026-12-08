const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createLibrary, recordBoard, addFolder, setFavorite, move } = require('../../src/core/library');
const { treeRows: rowsIn, initials } = require('../../src/ui/tree');
const { createT } = require('../../src/core/i18n');

// What main pushes besides the library, with nothing loaded.
const VIEW = { query: '', recent: [], loading: null, unlocked: [] };
const treeRows = (state, view = {}) => rowsIn(state, { ...VIEW, t: createT('en'), ...view });

// `kind label @depth`
const outline = (rows) => rows.map((row) => `${row.kind} ${row.label} @${row.depth}`);
const kinds = (rows, kind) => rows.filter((row) => row.kind === kind);

function board(state, id, title, folderId) {
  recordBoard(state, { id, title, folderId });
}

// Five boards in two levels, as in the concept's figure.
function demo() {
  const s = createLibrary();
  const work = addFolder(s, 'Workshops');
  const q4 = addFolder(s, '2026 Q4', work);
  board(s, 'retro', 'Retro Sprint 48', q4);
  board(s, 'stake', 'Stakeholder-Map', q4);
  board(s, 'tpl', 'Retro-Vorlage', work);
  const product = addFolder(s, 'Produkt');
  board(s, 'road', 'Roadmap 2027', product);
  board(s, 'note', 'Notes');
  s.boards.stake.protected = true;
  s.boards.road.protected = true;
  s.expanded = [work, q4, product, 'inbox'];
  return { s, work, q4, product };
}

test('an empty library shows the All boards section and the Inbox, closed and counted', () => {
  assert.deepEqual(outline(treeRows(createLibrary())), ['section All boards @0', 'folder Inbox @0']);
  const [, inbox] = treeRows(createLibrary());
  assert.equal(inbox.open, false);
  assert.equal(inbox.count, 0);
});

test('Recent comes first, is exactly the boards in memory, current first, with ⌃1 to ⌃5', () => {
  const { s } = demo();
  const rows = treeRows(s, { recent: ['road', 'retro', 'note'] });
  assert.deepEqual(outline(rows.slice(0, 5)), [
    'section Recent @0', 'recent Roadmap 2027 @0', 'recent Retro Sprint 48 @0', 'recent Notes @0', 'section All boards @0',
  ]);
  assert.deepEqual(kinds(rows, 'recent').map((row) => [row.id, row.shortcut]), [['road', '⌃1'], ['retro', '⌃2'], ['note', '⌃3']]);
  assert.equal(rows[0].hint, 'ready now');
  assert.ok(kinds(rows, 'recent').every((row) => row.cached));
});

test('without boards in memory there is no Recent section; unknown ids are left out', () => {
  const { s } = demo();
  assert.deepEqual(kinds(treeRows(s), 'section').map((row) => row.id), ['all']);
  assert.deepEqual(kinds(treeRows(s, { recent: ['gone', 'note'] }), 'recent').map((row) => [row.id, row.shortcut]),
    [['note', '⌃2']]);
});

test('there is no favorites section; the stored flag stays', () => {
  const { s } = demo();
  setFavorite(s, 'retro', true);
  const rows = treeRows(s);
  assert.equal(rows.filter((row) => row.id === 'retro').length, 1);
  assert.ok(rows.every((row) => row.kind !== 'heading' && !/favorite/i.test(row.label)));
  assert.equal(s.boards.retro.favorite, true);
});

test('the dot and Recent always agree', () => {
  const { s } = demo();
  for (const recent of [[], ['retro'], ['note', 'road', 'stake', 'tpl', 'retro']]) {
    const rows = treeRows(s, { recent });
    const dotted = rows.filter((row) => row.kind === 'board' && row.cached).map((row) => row.id).sort();
    assert.deepEqual(dotted, [...recent].sort());
    assert.deepEqual(kinds(rows, 'recent').map((row) => row.id), recent);
    assert.ok(rows.filter((row) => row.kind === 'folder').every((row) => row.cached === false));
  }
});

test('the loading board is marked wherever it shows', () => {
  const { s } = demo();
  const rows = treeRows(s, { recent: ['road', 'retro'], loading: 'road' });
  assert.deepEqual(rows.filter((row) => row.loading).map((row) => `${row.kind} ${row.id}`), ['recent road', 'board road']);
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
  assert.deepEqual(outline(treeRows(s)).slice(1), [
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
  const rows = treeRows(s).slice(1);
  assert.deepEqual(outline(rows), ['folder A @0', 'folder Inbox @0']);
  assert.equal(rows[0].open, false);
  s.expanded = [a];
  const opened = treeRows(s).slice(1);
  assert.deepEqual(outline(opened), ['folder A @0', 'folder B @1', 'folder Inbox @0']);
  assert.deepEqual([opened[0].open, opened[1].open], [true, false]);
});

test('every folder counts the boards at all levels below it', () => {
  const { s, work, q4, product } = demo();
  const count = (id) => treeRows(s).find((row) => row.id === id).count;
  assert.deepEqual([count(work), count(q4), count(product), count('inbox')], [3, 2, 1, 1]);
  s.expanded = [];
  assert.equal(count(work), 3, 'also when closed');
});

test('the lock is closed when protected, open when unlocked in this run, and absent otherwise', () => {
  const { s } = demo();
  const lock = (rows, id) => rows.filter((row) => row.id === id).map((row) => row.lock);
  const rows = treeRows(s, { recent: ['road'], unlocked: ['road', 'retro'] });
  assert.deepEqual(lock(rows, 'stake'), ['closed']);
  assert.deepEqual(lock(rows, 'road'), ['open', 'open']);
  assert.deepEqual(lock(rows, 'retro'), [null], 'an unprotected board has none');
  assert.deepEqual(lock(rows, 'note'), [null]);
  assert.ok(kinds(rows, 'folder').every((row) => row.lock === null));
});

test('a query returns a flat list of the boards whose title or folder path matches, with the path', () => {
  const { s } = demo();
  s.expanded = [];
  const rows = treeRows(s, { query: ' RETRO ', recent: ['tpl'] });
  assert.deepEqual(rows.map((row) => [row.kind, row.id, row.label, row.depth, row.path]), [
    ['result', 'retro', 'Retro Sprint 48', 0, 'Workshops / 2026 Q4'],
    ['result', 'tpl', 'Retro-Vorlage', 0, 'Workshops'],
  ]);
  assert.deepEqual(rows.map((row) => row.cached), [false, true]);
  assert.deepEqual(treeRows(s, { query: 'q4' }).map((row) => row.id), ['retro', 'stake'], 'a folder name matches');
  assert.deepEqual(treeRows(s, { query: 'inbox' }).map((row) => [row.id, row.path]), [['note', 'Inbox']]);
  assert.deepEqual(treeRows(s, { query: 'nothing' }), []);
  assert.deepEqual(treeRows(s, { query: '   ' }), treeRows(s));
});

test('the accessible name says what the signals show', () => {
  const { s, work } = demo();
  const de = (view) => rowsIn(s, { ...VIEW, t: createT('de'), ...view });
  const aria = (rows, kind, id) => rows.find((row) => row.kind === kind && row.id === id).aria;
  const rows = de({ recent: ['road', 'note'], unlocked: ['road'], loading: 'note' });
  assert.equal(aria(rows, 'board', 'road'), 'Roadmap 2027, entsperrt, im Speicher');
  assert.equal(aria(rows, 'recent', 'road'), 'Roadmap 2027, entsperrt, im Speicher');
  assert.equal(aria(rows, 'board', 'stake'), 'Stakeholder-Map, passwortgeschützt');
  assert.equal(aria(rows, 'board', 'retro'), 'Retro Sprint 48');
  assert.equal(aria(rows, 'board', 'note'), 'Notes, lädt');
  assert.equal(aria(rows, 'folder', work), 'Workshops, 3 Boards');
  assert.equal(aria(de({ query: 'retro' }), 'result', 'retro'), 'Retro Sprint 48, Workshops / 2026 Q4');
  assert.equal(aria(treeRows(s, { recent: ['road'] }), 'board', 'road'), 'Roadmap 2027, password protected, in memory');
  assert.equal(aria(treeRows(s), 'folder', 'inbox'), 'Inbox, 1 board');
});

test('in German the sections, the Inbox and an untitled board are translated, also for the search', () => {
  const s = createLibrary();
  board(s, 'u');
  const de = createT('de');
  const view = { ...VIEW, t: de, recent: ['u'] };
  assert.deepEqual(outline(rowsIn(s, view)),
    ['section Zuletzt @0', 'recent Board ohne Titel @0', 'section Alle Boards @0', 'folder Eingang @0']);
  assert.deepEqual(outline(rowsIn(s, { ...view, query: 'ohne' })), ['result Board ohne Titel @0']);
  assert.equal(rowsIn(s, { ...view, query: 'ohne' })[0].path, 'Eingang');
  assert.deepEqual(rowsIn(s, { ...view, query: 'untitled' }), []);
  assert.equal(rowsIn(s, view)[0].hint, 'sofort bereit');
});

test('initials are two letters from the first two words', () => {
  assert.equal(initials('Retro Sprint 48'), 'RS');
  assert.equal(initials('Kick-off Kunde Nordwerk'), 'KK');
  assert.equal(initials('Roadmap 2027'), 'R2');
  assert.equal(initials('roadmap'), 'RO');
  assert.equal(initials('  Ä  b '), 'ÄB');
  assert.equal(initials('X'), 'X');
  assert.equal(initials('🙂 Party'), '🙂P');
});
