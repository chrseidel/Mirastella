// The folder tree. All functions mutate `state`; unknown ids are ignored.
// A board's `link` and `secret` are vault ciphertext: keep them out of logs.
const crypto = require('node:crypto');

const INBOX = 'inbox';
const UNTITLED = 'Untitled board';
const MIN_SIDEBAR = 200;
const MAX_SIDEBAR = 480;

function createLibrary() {
  return {
    version: 1,
    folders: { [INBOX]: { id: INBOX, name: 'Inbox', parentId: null } },
    boards: {},
    expanded: [],
    lastBoardId: null,
    importOffered: false,
    sidebarWidth: 280,
    sidebarCollapsed: false,
    language: null, // null follows the system
  };
}

// A known board stays in its folder; only a new title or link replaces the old one.
function recordBoard(state, { id, title, link, folderId }) {
  if (!Object.hasOwn(state.boards, id)) {
    state.boards[id] = {
      id,
      title: UNTITLED,
      folderId: Object.hasOwn(state.folders, folderId) ? folderId : INBOX,
      favorite: false,
      link: null,
      secret: null,
    };
  }
  const board = state.boards[id];
  if (title) board.title = title;
  if (link) board.link = link;
  return board;
}

function addFolder(state, name, parentId = null) {
  const id = crypto.randomUUID();
  state.folders[id] = { id, name, parentId: Object.hasOwn(state.folders, parentId) ? parentId : null };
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

// Removes the folder and its subfolders; their boards move to the Inbox.
function deleteFolder(state, id) {
  if (id === INBOX || !Object.hasOwn(state.folders, id)) return;
  const doomed = new Set(Object.keys(state.folders).filter((other) => folderPath(state, other).includes(id)));
  for (const board of Object.values(state.boards)) {
    if (doomed.has(board.folderId)) board.folderId = INBOX;
  }
  for (const folderId of doomed) delete state.folders[folderId];
  state.expanded = state.expanded.filter((folderId) => !doomed.has(folderId));
}

// A null parent is the root.
function moveFolder(state, id, parentId) {
  if (id === INBOX || !Object.hasOwn(state.folders, id)) return false;
  if (parentId !== null && !Object.hasOwn(state.folders, parentId)) return false;
  if (folderPath(state, parentId).includes(id)) return false;
  state.folders[id].parentId = parentId;
  return true;
}

function moveBoard(state, id, folderId) {
  if (!Object.hasOwn(state.boards, id) || !Object.hasOwn(state.folders, folderId)) return;
  state.boards[id].folderId = folderId;
}

function removeBoard(state, id) {
  delete state.boards[id];
  if (state.lastBoardId === id) state.lastBoardId = null;
}

function setFavorite(state, id, on) {
  if (!Object.hasOwn(state.boards, id)) return;
  state.boards[id].favorite = Boolean(on);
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

// Case-insensitive match on the title, across all folders.
function searchBoards(state, query) {
  const needle = query.toLowerCase();
  return Object.values(state.boards).filter((board) => board.title.toLowerCase().includes(needle));
}

module.exports = {
  createLibrary, recordBoard, addFolder, renameFolder, deleteFolder, moveFolder,
  moveBoard, removeBoard, setFavorite, revealBoard, searchBoards, folderPath,
  setSidebar, setLanguage,
};
