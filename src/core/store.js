// The library on disk. Links and secrets arrive here already sealed by the vault.
const fs = require('node:fs');
const path = require('node:path');
const { createLibrary, setSidebar, setLanguage } = require('./library');

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Every parent chain must end at the root: the library walks it without further checks.
function reachesRoot(folders, id) {
  const seen = new Set();
  for (let at = id; at !== null; at = folders[at].parentId) {
    if (seen.has(at) || !Object.hasOwn(folders, at) || !isObject(folders[at])) return false;
    seen.add(at);
  }
  return true;
}

// What cannot be repaired without guessing. `reachesRoot` also rejects folders that are not objects.
function isLibrary(state) {
  return isObject(state) && state.version === 1 && isObject(state.folders) && isObject(state.boards)
    && state.folders.inbox?.parentId === null
    && Object.keys(state.folders).every((id) => reachesRoot(state.folders, id)
      && typeof state.folders[id].name === 'string')
    && Object.values(state.boards).every((board) => isObject(board) && typeof board.title === 'string');
}

// Fills in what can be restored without losing anything.
function repair(parsed) {
  const state = { ...createLibrary(), ...parsed };
  // Starting from the defaults, only values of the right type are taken over.
  const { sidebarWidth: width, sidebarCollapsed: collapsed } = state;
  const defaults = createLibrary();
  state.sidebarWidth = defaults.sidebarWidth;
  state.sidebarCollapsed = defaults.sidebarCollapsed;
  setSidebar(state, { width, collapsed });
  const { language } = state;
  state.language = defaults.language;
  setLanguage(state, language);
  if (!Array.isArray(state.expanded)) state.expanded = [];
  for (const board of Object.values(state.boards)) {
    if (!Object.hasOwn(state.folders, board.folderId)) board.folderId = 'inbox';
  }
  return state;
}

// A damaged file is renamed, not overwritten, so that it can still be recovered by hand.
function load(file) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return createLibrary();
    throw error;
  }
  try {
    const state = JSON.parse(text);
    if (isLibrary(state)) return repair(state);
  } catch {
    // Not JSON. The parser's message quotes the file, so it is dropped.
  }
  fs.renameSync(file, `${file}.damaged-${Date.now()}`);
  return createLibrary();
}

// Writing aside and renaming means a crash never leaves half a library.
function save(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  fs.rmSync(temp, { force: true }); // a leftover would keep its own mode
  const fd = fs.openSync(temp, 'wx', 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify(state));
    fs.fsyncSync(fd); // or a power loss after the rename could leave an empty library
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(temp, file);
}

module.exports = { load, save };
