// Turns the library into the rows of the sidebar. Loaded by a <script> and by the unit tests.
// `t` translates; the built-in names are sorted and searched as they are shown.
function treeRows(state, query, t) {
  const names = typeof module === 'undefined' ? window : require('../core/i18n');
  const byName = (key) => (a, b) => a[key].localeCompare(b[key], undefined, { numeric: true, sensitivity: 'base' });
  const boards = Object.values(state.boards)
    .map((board) => ({ ...board, title: names.boardTitle(t, board) }))
    .sort(byName('title'));
  const boardRow = (board, depth) => ({ kind: 'board', id: board.id, label: board.title, depth });

  const needle = query.trim().toLowerCase();
  if (needle) {
    return boards.filter((board) => board.title.toLowerCase().includes(needle)).map((board) => boardRow(board, 0));
  }

  const rows = [];
  const favorites = boards.filter((board) => board.favorite);
  if (favorites.length > 0) {
    rows.push({ kind: 'heading', id: null, label: t('tree.favorites'), depth: 0 });
    rows.push(...favorites.map((board) => boardRow(board, 0)));
  }

  const folders = Object.values(state.folders)
    .map((folder) => ({ ...folder, name: names.folderName(t, folder) }));
  const expanded = new Set(state.expanded);

  // Folders and boards share one order, as `children` in the library; the Inbox is always last.
  const inOrder = (parentId) => [
    ...folders.filter((folder) => folder.parentId === parentId),
    ...boards.filter((board) => board.folderId === parentId),
  ].sort((a, b) => (a.id === 'inbox') - (b.id === 'inbox') || a.order - b.order);

  function add(item, depth) {
    if ('folderId' in item) return rows.push(boardRow(item, depth));
    const open = expanded.has(item.id);
    const row = { kind: 'folder', id: item.id, label: item.name, depth, open };
    if (item.id === 'inbox') row.count = boards.filter((board) => board.folderId === 'inbox').length;
    rows.push(row);
    if (open) for (const child of inOrder(item.id)) add(child, depth + 1);
  }

  for (const folder of inOrder(null)) add(folder, 0);
  return rows;
}

if (typeof module !== 'undefined') module.exports = { treeRows };
