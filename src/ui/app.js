// The sidebar, header and footer. Titles come from the web: set text with textContent only.
const header = document.querySelector('header');
const tree = document.querySelector('#tree');
const search = document.querySelector('#search');

const BOARD_DRAG = 'application/x-boardkeeper-board';
const FOLDER_DRAG = 'application/x-boardkeeper-folder';

let state = null;
let activeBoardId = null;
let renamingId = null; // the folder being renamed, or about to be
let scrolledTo = null; // the active board already scrolled into view

// `Folder / … / Title`
function breadcrumb(boardId) {
  if (!Object.hasOwn(state.boards, boardId)) return '';
  const board = state.boards[boardId];
  const names = [board.title];
  for (let at = board.folderId; Object.hasOwn(state.folders, at); at = state.folders[at].parentId) {
    names.unshift(state.folders[at].name);
  }
  return names.join(' / ');
}

function span(className, text = '') {
  const element = document.createElement('span');
  element.className = className;
  element.textContent = text;
  return element;
}

function renameInput(folderId) {
  const input = document.createElement('input');
  input.className = 'rename';
  input.value = state.folders[folderId].name;
  input.spellcheck = false;
  let done = false; // removing the input blurs it, which must not save a second time
  function finish(keep) {
    if (done) return;
    done = true;
    renamingId = null;
    const name = input.value.trim();
    if (keep && name && name !== state.folders[folderId]?.name) window.keeper.renameFolder(folderId, name);
    input.remove();
    render();
  }
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return; // Enter ends the composition, not the renaming
    if (event.key === 'Enter') finish(true);
    else if (event.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', (event) => event.stopPropagation());
  return input;
}

// `dropId` is the folder that something dropped on this row moves to.
function rowElement(row, dropId) {
  const element = document.createElement('div');
  element.className = row.kind === 'heading' ? 'row heading' : `row ${row.kind}`;
  element.dataset.kind = row.kind;
  element.dataset.depth = row.depth;
  element.style.setProperty('--depth', row.depth);
  if (row.id !== null) element.dataset.id = row.id;
  if (dropId) element.dataset.drop = dropId;
  if (row.kind === 'folder') {
    element.classList.toggle('open', row.open);
    element.setAttribute('aria-expanded', row.open);
  }

  const renaming = row.kind === 'folder' && row.id === renamingId;
  element.append(span('twisty'), renaming ? renameInput(row.id) : span('label', row.label));
  if (row.count) element.append(span('count', row.count));
  if (row.kind === 'board' && state.boards[row.id].hasPassword) {
    const key = span('key', '🔑');
    key.title = 'Password saved';
    element.append(key);
  }
  if (row.kind !== 'heading') {
    element.draggable = !renaming && row.id !== 'inbox';
    element.title = renaming ? '' : row.label;
  }
  return element;
}

function render() {
  // Redrawing would throw away what is being typed; the end of renaming redraws.
  if (!state || tree.querySelector('input.rename')) return;

  const searching = search.value.trim() !== '';
  const rows = treeRows(state, search.value);
  // A favorite appears twice: highlight its place in the tree, which comes last.
  const activeIndex = rows.findLastIndex((row) => row.kind === 'board' && row.id === activeBoardId);

  let inFavorites = false;
  const elements = rows.map((row, index) => {
    const endsFavorites = inFavorites && row.kind === 'folder';
    if (row.kind === 'heading') inFavorites = true;
    if (row.kind === 'folder') inFavorites = false;
    let dropId = null;
    if (!searching && !inFavorites) dropId = row.kind === 'folder' ? row.id : state.boards[row.id].folderId;
    const element = rowElement(row, dropId);
    element.classList.toggle('active', index === activeIndex);
    element.classList.toggle('after-favorites', endsFavorites);
    return element;
  });
  tree.replaceChildren(...elements);

  const input = tree.querySelector('input.rename');
  if (input) {
    input.scrollIntoView({ block: 'nearest' });
    input.focus();
    input.select();
  }
  if (activeIndex === -1) {
    scrolledTo = null;
  } else if (scrolledTo !== activeBoardId) {
    scrolledTo = activeBoardId;
    elements[activeIndex].scrollIntoView({ block: 'nearest' });
  }
}

function startRename(folderId) {
  search.value = ''; // search results show no folders
  tree.querySelector('input.rename')?.blur();
  renamingId = folderId;
  render();
}

window.keeper.onState((newState, boardId) => {
  state = newState;
  activeBoardId = boardId;
  header.textContent = breadcrumb(boardId);
  render();
});
window.keeper.onRename(startRename);

search.addEventListener('input', () => {
  scrolledTo = null;
  render();
});
search.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  search.value = '';
  scrolledTo = null;
  render();
});

document.querySelector('#new-folder').addEventListener('click', async () => {
  startRename(await window.keeper.addFolder(null));
});

tree.addEventListener('click', (event) => {
  const row = event.target.closest('.row');
  if (row?.dataset.kind === 'board') window.keeper.openBoard(row.dataset.id);
  if (row?.dataset.kind === 'folder') window.keeper.toggleFolder(row.dataset.id);
});

tree.addEventListener('contextmenu', (event) => {
  if (event.target.closest('input')) return;
  event.preventDefault();
  const row = event.target.closest('.row');
  if (!row) window.keeper.showMenu('root', null);
  else if (row.dataset.kind !== 'heading') window.keeper.showMenu(row.dataset.kind, row.dataset.id);
});

tree.addEventListener('dragstart', (event) => {
  const { kind, id } = event.target.dataset;
  event.dataTransfer.setData(kind === 'folder' ? FOLDER_DRAG : BOARD_DRAG, id);
  event.dataTransfer.effectAllowed = 'move';
});

// Where a drop at this point would go, or null if it would do nothing.
function dropTarget(event) {
  const { types } = event.dataTransfer;
  const folder = types.includes(FOLDER_DRAG);
  if (!folder && !types.includes(BOARD_DRAG)) return null;
  const row = event.target.closest('.row');
  // The empty space is the root, which holds folders only.
  if (!row) return folder && search.value.trim() === '' ? { folderId: null, element: tree } : null;
  const folderId = row.dataset.drop;
  if (!folderId) return null;
  return { folderId, element: tree.querySelector(`.folder[data-id="${CSS.escape(folderId)}"]`) };
}

function markDrop(element) {
  for (const marked of document.querySelectorAll('.drop')) marked.classList.remove('drop');
  element?.classList.add('drop');
}

tree.addEventListener('dragover', (event) => {
  const target = dropTarget(event);
  markDrop(target?.element);
  if (target) event.preventDefault();
});
tree.addEventListener('dragleave', (event) => {
  if (!tree.contains(event.relatedTarget)) markDrop(null);
});
tree.addEventListener('dragend', () => markDrop(null));
tree.addEventListener('drop', (event) => {
  const target = dropTarget(event);
  markDrop(null);
  if (!target) return;
  event.preventDefault();
  const folderId = event.dataTransfer.getData(FOLDER_DRAG);
  if (folderId) window.keeper.moveFolder(folderId, target.folderId);
  else window.keeper.moveBoard(event.dataTransfer.getData(BOARD_DRAG), target.folderId);
});
