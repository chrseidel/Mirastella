// The folder tree. All functions mutate `state`; unknown ids are ignored.
// A board's `link` and `secret` are vault ciphertext: keep them out of logs.
const crypto = require('node:crypto');

const INBOX = 'inbox';
const UNTITLED = 'Untitled board';
const MIN_SIDEBAR = 232;
const MAX_SIDEBAR = 320;
const THEMES = ['system', 'light', 'dark'];

function createLibrary() {
  return {
    version: 1,
    folders: { [INBOX]: { id: INBOX, name: 'Inbox', parentId: null, order: 0 } },
    boards: {},
    expanded: [],
    lastBoardId: null,
    importOffered: false,
    sidebarWidth: null, // null: a tenth of the window, within the limits
    sidebarCollapsed: false,
    language: null, // null follows the system
    theme: 'system',
  };
}

const itemOf = (state, { kind, id }) => (kind === 'folder' ? state.folders : state.boards)[id];

// What is directly in a folder, or at the root for null, as `{kind, id}` in the sidebar's order.
// Folders and boards share one sequence of `order`; the Inbox is always last at the root.
function children(state, parentId) {
  const folders = Object.values(state.folders).filter((folder) => folder.parentId === parentId)
    .map((folder) => ({ kind: 'folder', id: folder.id }));
  const boards = Object.values(state.boards).filter((board) => board.folderId === parentId)
    .map((board) => ({ kind: 'board', id: board.id }));
  return [...folders, ...boards].sort((a, b) => (a.id === INBOX) - (b.id === INBOX)
    || itemOf(state, a).order - itemOf(state, b).order);
}

// The siblings that an `order` places. The Inbox's own is never looked at.
const placed = (state, parentId) => children(state, parentId)
  .filter((child) => child.id !== INBOX).map((child) => itemOf(state, child));

const endOf = (state, parentId) => Math.max(-1, ...placed(state, parentId).map((item) => item.order)) + 1;

// Frees `order` in a folder: if someone has taken it, they and all behind move up.
function makeWay(state, parentId, order) {
  const siblings = placed(state, parentId);
  if (!siblings.some((item) => item.order === order)) return;
  for (const item of siblings) if (item.order >= order) item.order += 1;
}

// A known board stays in its folder; only a new title or link replaces the old one.
function recordBoard(state, { id, title, link, folderId }) {
  if (!Object.hasOwn(state.boards, id)) {
    const into = Object.hasOwn(state.folders, folderId) ? folderId : INBOX;
    state.boards[id] = {
      id,
      title: UNTITLED,
      folderId: into,
      favorite: false,
      link: null,
      secret: null,
      order: endOf(state, into),
      protected: false, // whether Miro asks for a password
    };
  }
  const board = state.boards[id];
  if (title) board.title = title;
  if (link) board.link = link;
  return board;
}

function addFolder(state, name, parentId = null) {
  const id = crypto.randomUUID();
  const into = Object.hasOwn(state.folders, parentId) ? parentId : null;
  state.folders[id] = { id, name, parentId: into, order: endOf(state, into) };
  return id;
}

function renameFolder(state, id, name) {
  if (id === INBOX || !Object.hasOwn(state.folders, id)) return;
  state.folders[id].name = name;
}

// The folder's ids from the root down to the folder itself.
function folderPath(state, id) {
  const path = [];
  for (let at = id; Object.hasOwn(state.folders, at); at = state.folders[at].parentId) path.unshift(at);
  return path;
}

// The number of boards in the folder and all its subfolders.
function countBoards(state, folderId) {
  return Object.values(state.boards).filter((board) => folderPath(state, board.folderId).includes(folderId)).length;
}

// Puts a folder or board into `parentId` (null: the root, which holds folders only) before the
// sibling `before` (null: at the end). False, with nothing changed, when that cannot be done.
function move(state, item, parentId, before) {
  const { kind, id } = item ?? {};
  if (kind !== 'folder' && kind !== 'board') return false;
  if (!Object.hasOwn(kind === 'folder' ? state.folders : state.boards, id)) return false;
  if (parentId === null ? kind !== 'folder' : !Object.hasOwn(state.folders, parentId)) return false;
  if (kind === 'folder' && (id === INBOX || folderPath(state, parentId).includes(id))) return false;
  const siblings = children(state, parentId);
  if (before !== null && !siblings.some((sibling) => sibling.id === before)) return false;
  if (before === id) return true;
  const sequence = siblings.filter((sibling) => sibling.id !== id);
  const at = before === null ? sequence.length : sequence.findIndex((sibling) => sibling.id === before);
  sequence.splice(at, 0, { kind, id });
  itemOf(state, item)[kind === 'folder' ? 'parentId' : 'folderId'] = parentId;
  sequence.forEach((sibling, order) => { itemOf(state, sibling).order = order; });
  return true;
}

// Removes the folder and its subfolders; their boards move to the end of the Inbox.
// Returns what `restore` needs to undo it, or null if there was nothing to delete.
function deleteFolder(state, id) {
  if (id === INBOX || !Object.hasOwn(state.folders, id)) return null;
  const folders = []; // parents before their subfolders
  const boards = []; // each with the place it had
  const walk = (folderId) => {
    folders.push({ ...state.folders[folderId] });
    for (const child of children(state, folderId)) {
      if (child.kind === 'folder') walk(child.id);
      else boards.push({ id: child.id, folderId, order: state.boards[child.id].order });
    }
  };
  walk(id);
  const doomed = new Set(folders.map((folder) => folder.id));
  const expanded = state.expanded.map((folderId, index) => ({ folderId, index }))
    .filter(({ folderId }) => doomed.has(folderId));
  for (const board of boards) {
    Object.assign(state.boards[board.id], { order: endOf(state, INBOX), folderId: INBOX });
  }
  for (const folderId of doomed) delete state.folders[folderId];
  state.expanded = state.expanded.filter((folderId) => !doomed.has(folderId));
  return { kind: 'folder', folders, boards, expanded };
}

// Returns what `restore` needs to undo it, link and secret included, or null for an unknown board.
function removeBoard(state, id) {
  if (!Object.hasOwn(state.boards, id)) return null;
  const undo = { kind: 'board', board: { ...state.boards[id] }, wasLast: state.lastBoardId === id };
  delete state.boards[id];
  if (undo.wasLast) state.lastBoardId = null;
  return undo;
}

// Takes a board's saved password; `protected` stays, as Miro still asks for it.
// Returns what `restore` needs to undo it, or null if there was none to delete.
function removePassword(state, id) {
  if (!Object.hasOwn(state.boards, id) || !state.boards[id].secret) return null;
  const { title, secret } = state.boards[id];
  state.boards[id].secret = null;
  return { kind: 'password', id, title, secret };
}

// A password saved meanwhile wins.
function restorePassword(state, { id, secret }) {
  if (Object.hasOwn(state.boards, id)) state.boards[id].secret ??= secret;
}

function restoreFolder(state, { folders, boards, expanded }) {
  for (const folder of folders) {
    if (Object.hasOwn(state.folders, folder.id)) continue;
    const back = { ...folder };
    if (back.parentId === null || Object.hasOwn(state.folders, back.parentId)) {
      makeWay(state, back.parentId, back.order);
    } else {
      Object.assign(back, { order: endOf(state, INBOX), parentId: INBOX });
    }
    state.folders[back.id] = back;
  }
  // A board that has been removed or filed elsewhere meanwhile is left as it is.
  for (const { id, folderId, order } of boards) {
    if (!Object.hasOwn(state.boards, id) || state.boards[id].folderId !== INBOX) continue;
    Object.assign(state.boards[id], { folderId, order });
  }
  for (const { folderId, index } of expanded) {
    if (!state.expanded.includes(folderId)) state.expanded.splice(index, 0, folderId);
  }
}

function restoreBoard(state, { board, wasLast }) {
  const back = { ...board };
  // Opened again meanwhile: it stays one board, and what it has learnt since wins.
  const again = Object.hasOwn(state.boards, back.id) ? state.boards[back.id] : null;
  if (again) {
    if (again.title !== UNTITLED) back.title = again.title;
    back.link = again.link ?? back.link;
    back.secret = again.secret ?? back.secret;
    back.protected = again.protected || back.protected;
    delete state.boards[back.id]; // so that it does not stand in its own way
  }
  if (Object.hasOwn(state.folders, back.folderId)) makeWay(state, back.folderId, back.order);
  else Object.assign(back, { order: endOf(state, INBOX), folderId: INBOX });
  // The same object, so that a password being saved to it still arrives.
  state.boards[back.id] = again ? Object.assign(again, back) : back;
  if (wasLast && state.lastBoardId === null) state.lastBoardId = back.id;
}

// Undoes a `deleteFolder`, `removeBoard` or `removePassword`. What has lost its folder meanwhile goes to the Inbox.
function restore(state, undo) {
  if (undo?.kind === 'folder') restoreFolder(state, undo);
  if (undo?.kind === 'board') restoreBoard(state, undo);
  if (undo?.kind === 'password') restorePassword(state, undo);
}

// Expands every folder above the board and returns them, root first.
function revealBoard(state, id) {
  if (!Object.hasOwn(state.boards, id)) return [];
  const path = folderPath(state, state.boards[id].folderId);
  state.expanded = [...new Set([...state.expanded, ...path])];
  return path;
}

// Values of the wrong type are ignored.
function setSidebar(state, change) {
  const { width, collapsed } = change ?? {};
  if (typeof width === 'number' && !Number.isNaN(width)) {
    state.sidebarWidth = Math.round(Math.min(MAX_SIDEBAR, Math.max(MIN_SIDEBAR, width)));
  }
  if (typeof collapsed === 'boolean') state.sidebarCollapsed = collapsed;
}

// Anything but 'de' or 'en' is ignored.
function setLanguage(state, language) {
  if (language === 'de' || language === 'en') state.language = language;
}

// Anything but 'system', 'light' or 'dark' is ignored.
function setTheme(state, theme) {
  if (THEMES.includes(theme)) state.theme = theme;
}

// Case-insensitive match on the title, across all folders.
function searchBoards(state, query) {
  const needle = query.toLowerCase();
  return Object.values(state.boards).filter((board) => board.title.toLowerCase().includes(needle));
}

module.exports = {
  MIN_SIDEBAR, MAX_SIDEBAR, createLibrary, children, countBoards, recordBoard, addFolder, renameFolder,
  deleteFolder, move, removeBoard, removePassword, restore, revealBoard, searchBoards, folderPath,
  setSidebar, setLanguage, setTheme,
};
