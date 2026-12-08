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
    .map((folder) => ({ ...folder, name: names.folderName(t, folder) }))
    .sort(byName('name'));
  const expanded = new Set(state.expanded);

  function addFolder(folder, depth) {
    const open = expanded.has(folder.id);
    const row = { kind: 'folder', id: folder.id, label: folder.name, depth, open };
    if (folder.id === 'inbox') row.count = boards.filter((board) => board.folderId === 'inbox').length;
    rows.push(row);
    if (!open) return;
    for (const child of folders) {
      if (child.parentId === folder.id) addFolder(child, depth + 1);
    }
    rows.push(...boards.filter((board) => board.folderId === folder.id).map((board) => boardRow(board, depth + 1)));
  }

  const roots = folders.filter((folder) => folder.parentId === null);
  for (const folder of roots.filter((root) => root.id !== 'inbox')) addFolder(folder, 0);
  for (const folder of roots.filter((root) => root.id === 'inbox')) addFolder(folder, 0);
  return rows;
}

if (typeof module !== 'undefined') module.exports = { treeRows };
