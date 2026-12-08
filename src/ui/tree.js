// Turns the library into the rows of the sidebar. Loaded by a <script> and by the unit tests.
// `view` is what main pushes besides the library, and the translation:
// { t, query, recent: board ids in memory (current first), loading: board id|null, unlocked: board ids }.
// The built-in names are searched as they are shown.
function treeRows(state, view) {
  const names = typeof module === 'undefined' ? window : require('../core/i18n');
  const { t, query = '', recent = [], loading = null, unlocked = [] } = view;
  const inMemory = new Set(recent);
  const open = new Set(unlocked);
  const known = (id) => Object.hasOwn(state.boards, id);
  const title = (id) => names.boardTitle(t, state.boards[id]);
  const folderName = (id) => names.folderName(t, state.folders[id]);

  // The folders above a board, as shown: `Workshops / 2026 Q4`.
  function pathOf(folderId) {
    const parts = [];
    for (let at = folderId; Object.hasOwn(state.folders, at); at = state.folders[at].parentId) parts.unshift(folderName(at));
    return parts.join(' / ');
  }

  // A board's two signals, and what a screen reader hears of them.
  function boardRow(kind, id, depth, extra = {}) {
    const board = state.boards[id];
    let lock = null;
    if (board.protected) lock = open.has(id) ? 'open' : 'closed';
    const cached = inMemory.has(id);
    const isLoading = loading === id;
    const label = title(id);
    const said = [label];
    if (extra.path) said.push(extra.path);
    if (lock) said.push(t(lock === 'open' ? 'signal.unlocked' : 'signal.locked'));
    if (isLoading) said.push(t('signal.loading'));
    else if (cached) said.push(t('signal.cached'));
    return { kind, id, label, depth, ...extra, cached, lock, loading: isLoading, aria: said.join(', ') };
  }

  // Folders and boards share one order, as `children` in the library; the Inbox is always last.
  const inOrder = (parentId) => [
    ...Object.values(state.folders).filter((folder) => folder.parentId === parentId).map((folder) => ({ folder })),
    ...Object.values(state.boards).filter((board) => board.folderId === parentId).map((board) => ({ board })),
  ].sort((a, b) => ((a.folder?.id === 'inbox') - (b.folder?.id === 'inbox'))
    || (a.folder ?? a.board).order - (b.folder ?? b.board).order);

  // Every board in the tree's order, closed folders included.
  function allBoards(parentId = null) {
    return inOrder(parentId).flatMap((item) => (item.board ? [item.board.id] : allBoards(item.folder.id)));
  }

  const needle = query.trim().toLowerCase();
  if (needle) {
    return allBoards()
      .map((id) => ({ id, path: pathOf(state.boards[id].folderId) }))
      .filter(({ id, path }) => title(id).toLowerCase().includes(needle) || path.toLowerCase().includes(needle))
      .map(({ id, path }) => boardRow('result', id, 0, { path }));
  }

  const rows = [];
  const shown = recent.filter(known).map((id) => ({ id, number: recent.indexOf(id) + 1 }));
  if (shown.length > 0) {
    rows.push({ kind: 'section', id: 'recent', label: t('tree.recent'), hint: t('tree.recentHint'), depth: 0 });
    for (const { id, number } of shown) rows.push(boardRow('recent', id, 0, { shortcut: t('shortcut.recent', { number }) }));
  }
  rows.push({ kind: 'section', id: 'all', label: t('tree.all'), depth: 0 });

  const expanded = new Set(state.expanded);
  const count = (folderId) => allBoards(folderId).length;
  function add(item, depth) {
    if (item.board) return rows.push(boardRow('board', item.board.id, depth));
    const { id } = item.folder;
    const isOpen = expanded.has(id);
    const boards = count(id);
    const label = folderName(id);
    const aria = `${label}, ${boards === 1 ? t('tree.countOne') : t('tree.count', { count: boards })}`;
    rows.push({ kind: 'folder', id, label, depth, open: isOpen, count: boards, cached: false, lock: null, loading: false, aria });
    if (isOpen) for (const child of inOrder(id)) add(child, depth + 1);
  }
  for (const item of inOrder(null)) add(item, 0);
  return rows;
}

// Two letters for the collapsed rail: the first of each of the first two words, or the first two
// of a single word.
function initials(title) {
  const words = title.trim().split(/\s+/).filter(Boolean).map((word) => Array.from(word));
  if (words.length === 0) return '';
  const letters = words.length > 1 ? [words[0][0], words[1][0]] : words[0].slice(0, 2);
  return letters.join('').toLocaleUpperCase();
}

if (typeof module !== 'undefined') module.exports = { treeRows, initials };
