const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  createLibrary, recordBoard, addFolder, renameFolder, deleteFolder, moveFolder,
  moveBoard, removeBoard, setFavorite, revealBoard, searchBoards, setSidebar, setLanguage,
} = require('../../src/core/library.js');

test('new library holds only the Inbox', () => {
  assert.deepEqual(createLibrary(), {
    version: 1,
    folders: { inbox: { id: 'inbox', name: 'Inbox', parentId: null } },
    boards: {},
    expanded: [],
    lastBoardId: null,
    importOffered: false,
    sidebarWidth: 280,
    sidebarCollapsed: false,
    language: null,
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
    {id: 'a', title: 'Untitled board', folderId: 'inbox', favorite: false, link: null, secret: null});
  const board = recordBoard(s, {id: 'a', title: 'Retro', link: 'L'});
  assert.equal(board, s.boards.a);
  assert.deepEqual([board.title, board.link], ['Retro', 'L']);
});
test('folders are added, nested and renamed', () => {
  const s = createLibrary(); const a = addFolder(s, 'A'), b = addFolder(s, 'B', a);
  renameFolder(s, b, 'C');
  assert.deepEqual(s.folders[b], {id: b, name: 'C', parentId: a});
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
  const inbox = {id: 'inbox', name: 'Inbox', parentId: null};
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
test('favorite is switched on and off', () => {
  const s = createLibrary();
  recordBoard(s, {id: 'x'});
  setFavorite(s, 'x', true);
  assert.equal(s.boards.x.favorite, true);
  setFavorite(s, 'x', false);
  assert.equal(s.boards.x.favorite, false);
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
test('the sidebar width is kept between 200 and 480, in whole pixels', () => {
  const s = createLibrary();
  for (const [width, kept] of [[300, 300], [200, 200], [480, 480], [199, 200], [-5, 200], [481, 480], [Infinity, 480], [320.6, 321]]) {
    setSidebar(s, {width});
    assert.equal(s.sidebarWidth, kept, `${width}`);
  }
});
test('the sidebar takes only the values given, and only of the right type', () => {
  const s = createLibrary();
  setSidebar(s, {width: 300});
  setSidebar(s, {collapsed: true});
  assert.deepEqual([s.sidebarWidth, s.sidebarCollapsed], [300, true]);
  for (const change of [undefined, null, {}, {width: '400', collapsed: 'no'}, {width: NaN, collapsed: 0}, {width: null}]) {
    setSidebar(s, change);
  }
  assert.deepEqual([s.sidebarWidth, s.sidebarCollapsed], [300, true]);
  setSidebar(s, {collapsed: false});
  assert.deepEqual([s.sidebarWidth, s.sidebarCollapsed], [300, false]);
});
