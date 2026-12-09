const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  createLibrary, recordBoard, addFolder, renameFolder, deleteFolder, move, children,
  countBoards, removeBoard, removePassword, restore, revealBoard, searchBoards, setSidebar, setLanguage,
} = require('../../src/core/library.js');

const moveFolder = (s, id, parentId) => move(s, {kind: 'folder', id}, parentId, null);
const moveBoard = (s, id, folderId) => move(s, {kind: 'board', id}, folderId, null);
const ids = (s, parentId) => children(s, parentId).map((child) => child.id);

test('new library holds only the Inbox', () => {
  assert.deepEqual(createLibrary(), {
    version: 1,
    folders: { inbox: { id: 'inbox', name: 'Inbox', parentId: null, order: 0 } },
    boards: {},
    expanded: [],
    lastBoardId: null,
    importOffered: false,
    sidebarWidth: null,
    sidebarCollapsed: false,
    language: null,
    theme: 'system',
  });
});
test('the language is German or English; anything else is ignored', () => {
  const s = createLibrary();
  setLanguage(s, 'de');
  assert.equal(s.language, 'de');
  for (const other of [null, undefined, 'fr', 7, {}]) setLanguage(s, other);
  assert.equal(s.language, 'de');
  setLanguage(s, 'en');
  assert.equal(s.language, 'en');
});
test('new board lands in Inbox; revisiting keeps its place, title and link', () => {
  const s = createLibrary();
  recordBoard(s, {id: 'a', title: 'Retro', link: 'L'});
  assert.equal(s.boards.a.folderId, 'inbox');
  const f = addFolder(s, 'Clients'); moveBoard(s, 'a', f);
  recordBoard(s, {id: 'a', title: null, link: null});
  assert.deepEqual([s.boards.a.folderId, s.boards.a.title, s.boards.a.link], [f, 'Retro', 'L']);
});
test('untitled board takes the real title and link once they are known', () => {
  const s = createLibrary();
  assert.deepEqual(recordBoard(s, {id: 'a'}),
    {id: 'a', title: 'Untitled board', folderId: 'inbox', favorite: false, link: null, secret: null, order: 0, protected: false});
  const board = recordBoard(s, {id: 'a', title: 'Retro', link: 'L'});
  assert.equal(board, s.boards.a);
  assert.deepEqual([board.title, board.link], ['Retro', 'L']);
});
test('folders are added, nested and renamed', () => {
  const s = createLibrary(); const a = addFolder(s, 'A'), b = addFolder(s, 'B', a);
  renameFolder(s, b, 'C');
  assert.deepEqual(s.folders[b], {id: b, name: 'C', parentId: a, order: 0});
  assert.equal(s.folders[a].parentId, null);
});
test('folder cannot move into itself or a descendant', () => {
  const s = createLibrary(); const a = addFolder(s, 'A'), b = addFolder(s, 'B', a);
  assert.equal(moveFolder(s, a, a), false);
  assert.equal(moveFolder(s, a, b), false);
  assert.equal(s.folders[a].parentId, null);
});
test('folder moves to another parent and back to the root', () => {
  const s = createLibrary(); const a = addFolder(s, 'A'), b = addFolder(s, 'B');
  assert.equal(moveFolder(s, b, a), true);
  assert.equal(s.folders[b].parentId, a);
  assert.equal(moveFolder(s, b, null), true);
  assert.equal(s.folders[b].parentId, null);
});
test('deleting a folder moves all nested boards to Inbox with secrets', () => {
  const s = createLibrary(); const a = addFolder(s, 'A'), b = addFolder(s, 'B', a);
  recordBoard(s, {id: 'x', folderId: b}); s.boards.x.secret = 'S';
  deleteFolder(s, a);
  assert.deepEqual([s.boards.x.folderId, s.boards.x.secret], ['inbox', 'S']);
  assert.equal(s.folders[b], undefined);
});
test('deleting a folder forgets that it and its subfolders were expanded', () => {
  const s = createLibrary(); const a = addFolder(s, 'A'), b = addFolder(s, 'B', a), c = addFolder(s, 'C');
  s.expanded = [a, b, c];
  deleteFolder(s, a);
  assert.deepEqual(s.expanded, [c]);
});
test('Inbox cannot be deleted, renamed or moved', () => {
  const s = createLibrary(); const a = addFolder(s, 'A');
  recordBoard(s, {id: 'x'});
  const inbox = {id: 'inbox', name: 'Inbox', parentId: null, order: 0};
  deleteFolder(s, 'inbox');
  assert.deepEqual(s.folders.inbox, inbox);
  renameFolder(s, 'inbox', 'Other');
  assert.deepEqual(s.folders.inbox, inbox);
  assert.equal(moveFolder(s, 'inbox', a), false);
  assert.deepEqual(s.folders.inbox, inbox);
});
test('unknown folders never orphan a board or folder', () => {
  const s = createLibrary(); const a = addFolder(s, 'A');
  recordBoard(s, {id: 'x', folderId: 'gone'});
  assert.equal(s.boards.x.folderId, 'inbox');
  moveBoard(s, 'x', 'gone');
  assert.equal(s.boards.x.folderId, 'inbox');
  assert.equal(moveFolder(s, a, 'gone'), false);
  assert.equal(s.folders[a].parentId, null);
  assert.equal(s.folders[addFolder(s, 'B', 'gone')].parentId, null);
});
test('favorites are gone; a stored flag is kept as it is', () => {
  const s = createLibrary();
  recordBoard(s, {id: 'x'});
  s.boards.x.favorite = true;
  recordBoard(s, {id: 'x', title: 'X'});
  assert.equal(s.boards.x.favorite, true);
  assert.equal(require('../../src/core/library').setFavorite, undefined);
});
test('removing a board also forgets it as the last board', () => {
  const s = createLibrary();
  recordBoard(s, {id: 'x'}); recordBoard(s, {id: 'y'});
  s.lastBoardId = 'x';
  removeBoard(s, 'y');
  assert.equal(s.lastBoardId, 'x');
  removeBoard(s, 'x');
  assert.deepEqual([s.boards, s.lastBoardId], [{}, null]);
});
test('reveal and search', () => {
  const s = createLibrary(); const a = addFolder(s, 'A'), b = addFolder(s, 'B', a);
  recordBoard(s, {id: 'x', title: 'Retro', folderId: b});
  recordBoard(s, {id: 'y', title: 'Sprint retro'});
  recordBoard(s, {id: 'z', title: 'Roadmap'});
  s.expanded = [a];
  assert.deepEqual(revealBoard(s, 'x'), [a, b]);
  assert.deepEqual(s.expanded, [a, b]);
  assert.deepEqual(revealBoard(s, 'gone'), []);
  assert.deepEqual(searchBoards(s, 'ret').map((board) => board.id), ['x', 'y']);
});
test('the sidebar width is kept between 232 and 320, in whole pixels', () => {
  const s = createLibrary();
  for (const [width, kept] of [[300, 300], [232, 232], [320, 320], [231, 232], [-5, 232], [321, 320], [Infinity, 320], [299.6, 300]]) {
    setSidebar(s, {width});
    assert.equal(s.sidebarWidth, kept, `${width}`);
  }
});
test('the sidebar takes only the values given, and only of the right type', () => {
  const s = createLibrary();
  setSidebar(s, {width: 300});
  setSidebar(s, {collapsed: true});
  assert.deepEqual([s.sidebarWidth, s.sidebarCollapsed], [300, true]);
  for (const change of [undefined, null, {}, {width: '250', collapsed: 'no'}, {width: NaN, collapsed: 0}, {width: null}]) {
    setSidebar(s, change);
  }
  assert.deepEqual([s.sidebarWidth, s.sidebarCollapsed], [300, true]);
  setSidebar(s, {collapsed: false});
  assert.deepEqual([s.sidebarWidth, s.sidebarCollapsed], [300, false]);
});

test('move places before a sibling and refuses cycles', () => {
  const s = createLibrary();
  const f = addFolder(s, 'F'), sub = addFolder(s, 'Sub', f);
  recordBoard(s, {id: 'a', folderId: f}); recordBoard(s, {id: 'b', folderId: f});
  assert.deepEqual(children(s, f), [{kind: 'folder', id: sub}, {kind: 'board', id: 'a'}, {kind: 'board', id: 'b'}]);
  assert.equal(move(s, {kind: 'board', id: 'b'}, f, 'a'), true);
  assert.deepEqual(ids(s, f), [sub, 'b', 'a']);
  assert.equal(move(s, {kind: 'board', id: 'a'}, f, sub), true); // one sequence for both kinds
  assert.deepEqual(ids(s, f), ['a', sub, 'b']);
  assert.equal(move(s, {kind: 'board', id: 'a'}, f, 'a'), true);
  assert.deepEqual(ids(s, f), ['a', sub, 'b']);
  assert.equal(move(s, {kind: 'folder', id: sub}, f, null), true);
  assert.deepEqual(ids(s, f), ['a', 'b', sub]);

  const before = structuredClone(s);
  for (const [item, parentId, next] of [
    [{kind: 'folder', id: f}, sub, null], [{kind: 'folder', id: f}, f, null], // into itself or a child
    [{kind: 'board', id: 'a'}, null, null], // the root holds folders only
    [{kind: 'folder', id: 'inbox'}, f, null],
    [{kind: 'board', id: 'gone'}, f, null], [{kind: 'folder', id: 'toString'}, f, null],
    [{kind: 'other', id: 'a'}, f, null], [{kind: 'board', id: 'a'}, 'gone', null],
    [{kind: 'board', id: 'a'}, f, 'gone'], [{kind: 'board', id: 'a'}, 'inbox', 'b'], // not a sibling there
  ]) {
    assert.equal(move(s, item, parentId, next), false, JSON.stringify([item, parentId, next]));
  }
  assert.deepEqual(s, before);
});
test('new items go to the end; the Inbox stays last at the root', () => {
  const s = createLibrary();
  const z = addFolder(s, 'Z'), a = addFolder(s, 'A');
  assert.deepEqual(ids(s, null), [z, a, 'inbox']);
  assert.equal(move(s, {kind: 'folder', id: z}, null, null), true);
  assert.deepEqual(ids(s, null), [a, z, 'inbox']);
  assert.equal(move(s, {kind: 'folder', id: z}, null, a), true);
  move(s, {kind: 'folder', id: a}, null, 'inbox');
  assert.deepEqual(ids(s, null), [z, a, 'inbox']);
  recordBoard(s, {id: 'y', title: 'Y'}); recordBoard(s, {id: 'x', title: 'X'});
  const sub = addFolder(s, 'Sub', 'inbox');
  recordBoard(s, {id: 'y', title: 'Renamed'}); // a revisit keeps the place
  assert.deepEqual(ids(s, 'inbox'), ['y', 'x', sub]);
});
test('boards are counted on all levels', () => {
  const s = createLibrary(); const a = addFolder(s, 'A'), b = addFolder(s, 'B', a), c = addFolder(s, 'C', b);
  recordBoard(s, {id: '1', folderId: a}); recordBoard(s, {id: '2', folderId: c}); recordBoard(s, {id: '3'});
  assert.deepEqual([a, b, c, 'inbox', 'gone'].map((id) => countBoards(s, id)), [2, 1, 1, 1, 0]);
});

// A tree with a subfolder, boards among folders, and expanded folders in an order of their own.
function filled() {
  const s = createLibrary();
  const top = addFolder(s, 'Top'), a = addFolder(s, 'A', top), b = addFolder(s, 'B', a);
  const other = addFolder(s, 'Other');
  recordBoard(s, {id: 'kept'});
  recordBoard(s, {id: 'x', title: 'X', link: 'sealed-link', folderId: b});
  recordBoard(s, {id: 'y', folderId: a});
  recordBoard(s, {id: 'z', folderId: a});
  move(s, {kind: 'board', id: 'z'}, a, b);
  Object.assign(s.boards.x, {secret: 'sealed-secret', protected: true, favorite: true});
  s.expanded = [b, other, a, 'inbox'];
  s.lastBoardId = 'x';
  return {s, top, a, b, other};
}
test('undo restores a deleted folder with subfolders, board places, order and secrets', () => {
  const {s, a, b} = filled();
  const before = structuredClone(s);
  const undo = deleteFolder(s, a);
  assert.equal(s.folders[b], undefined);
  assert.deepEqual(ids(s, 'inbox'), ['kept', 'z', 'x', 'y']);
  restore(s, undo);
  assert.deepEqual(s, before);
  restore(s, undo); // a second time changes nothing
  assert.deepEqual(s, before);
});
test('undo of a root folder leaves the others, the Inbox included, as they were', () => {
  const {s, top, other} = filled();
  for (const id of [top, other]) {
    const before = structuredClone(s);
    restore(s, deleteFolder(s, id));
    assert.deepEqual(s, before);
  }
});
test('undo restores a removed board with its place, secret and being the last one', () => {
  const {s, b} = filled();
  const before = structuredClone(s);
  const undo = removeBoard(s, 'x');
  assert.equal(s.boards.x, undefined);
  restore(s, undo);
  assert.deepEqual(s, before);
});
test('there is nothing to undo for an unknown id or the Inbox', () => {
  const s = createLibrary();
  const before = structuredClone(s);
  for (const undo of [deleteFolder(s, 'inbox'), deleteFolder(s, 'gone'), removeBoard(s, 'gone'), removeBoard(s, 'toString')]) {
    assert.equal(undo, null);
    restore(s, undo);
  }
  assert.deepEqual(s, before);
});
test('undo into a vanished parent lands in Inbox', () => {
  const {s, top, a, b} = filled();
  const board = removeBoard(s, 'x');
  deleteFolder(s, b);
  restore(s, board);
  assert.deepEqual([s.boards.x.folderId, s.boards.x.secret], ['inbox', 'sealed-secret']);
  assert.equal(ids(s, 'inbox').at(-1), 'x');

  const folder = deleteFolder(s, a);
  deleteFolder(s, top);
  restore(s, folder);
  assert.equal(s.folders[a].parentId, 'inbox');
  assert.equal(ids(s, 'inbox').at(-1), a);
  assert.deepEqual([s.boards.y.folderId, s.boards.z.folderId], [a, a]);
});
test('undo takes the old place although the siblings have changed meanwhile', () => {
  const s = createLibrary(); const f = addFolder(s, 'F');
  for (const id of ['a', 'b', 'c']) recordBoard(s, {id, folderId: f});
  const undo = removeBoard(s, 'c');
  recordBoard(s, {id: 'd', folderId: f});
  restore(s, undo);
  assert.deepEqual(ids(s, f), ['a', 'b', 'c', 'd']);
  assert.equal(new Set(Object.values(s.boards).map((board) => board.order)).size, 4);
});
test('undoing a folder leaves a board that was moved elsewhere meanwhile', () => {
  const {s, a, other} = filled();
  const undo = deleteFolder(s, a);
  move(s, {kind: 'board', id: 'y'}, other, null);
  removeBoard(s, 'z');
  restore(s, undo);
  assert.equal(s.boards.y.folderId, other);
  assert.equal(s.boards.z, undefined);
});
test('undoing the removal of a board that was opened again keeps one, with its password and place', () => {
  const {s, b} = filled();
  const before = structuredClone(s.boards.x);
  const undo = removeBoard(s, 'x');
  recordBoard(s, {id: 'x', title: 'New title'});
  restore(s, undo);
  assert.deepEqual(s.boards.x, {...before, title: 'New title'});

  const again = removeBoard(s, 'x');
  recordBoard(s, {id: 'x', link: 'newer-link'}).secret = 'newer-secret';
  restore(s, again);
  assert.deepEqual([s.boards.x.title, s.boards.x.link, s.boards.x.secret, s.boards.x.folderId, s.boards.x.protected],
    ['New title', 'newer-link', 'newer-secret', b, true]);
});
test('deleting a password takes the secret alone, and undo puts it back', () => {
  const {s} = filled();
  const before = structuredClone(s);
  const undo = removePassword(s, 'x');
  assert.equal(s.boards.x.secret, null);
  assert.equal(s.boards.x.protected, before.boards.x.protected);
  assert.equal(undo.kind, 'password');
  assert.equal(undo.title, before.boards.x.title);
  restore(s, undo);
  assert.deepEqual(s, before);
  s.boards.x.secret = null;
  assert.equal(removePassword(s, 'x'), null);
  assert.equal(removePassword(s, 'gone'), null);
});
test('undoing a deleted password keeps one set meanwhile, and ignores a board that is gone', () => {
  const {s} = filled();
  const undo = removePassword(s, 'x');
  s.boards.x.secret = 'newer';
  restore(s, undo);
  assert.equal(s.boards.x.secret, 'newer');
  s.boards.x.secret = null;
  removeBoard(s, 'x');
  restore(s, undo);
  assert.equal(s.boards.x, undefined);
});
test('a password and then its board, undone newest first, come back whole', () => {
  const {s} = filled();
  const before = structuredClone(s);
  const undos = [removePassword(s, 'x'), removeBoard(s, 'x')];
  for (const undo of undos.reverse()) restore(s, undo);
  assert.deepEqual(s, before);
});
