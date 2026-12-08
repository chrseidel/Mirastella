// The library on disk. Links and secrets arrive here already sealed by the vault.
const fs = require('node:fs');
const path = require('node:path');
const { createLibrary, setSidebar, setLanguage, setTheme } = require('./library');
const { createT, defaultLanguage, boardTitle } = require('./i18n');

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

const compare = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

// Gives every folder and board without a place one behind its siblings: folders by name, then
// boards by title. For a file from before the redesign that is the order the sidebar showed.
function placeUnordered(state, locale) {
  const t = createT(state.language ?? defaultLanguage(locale)); // an untitled board's name is translated
  for (const parentId of [null, ...Object.keys(state.folders)]) {
    const siblings = [
      ...Object.values(state.folders).filter((folder) => folder.parentId === parentId)
        .sort((a, b) => compare(a.name, b.name)),
      ...Object.values(state.boards).filter((board) => board.folderId === parentId)
        .sort((a, b) => compare(boardTitle(t, a), boardTitle(t, b))),
    ];
    let next = Math.max(-1, ...siblings.map((item) => item.order).filter(Number.isFinite)) + 1;
    for (const item of siblings) {
      if (!Number.isFinite(item.order)) item.order = next++;
    }
  }
}

// Only a file from before the redesign has no theme.
const isOld = (parsed) => !Object.hasOwn(parsed, 'theme');
const OLD_SIDEBAR = 280; // the old app saved this width without any choice

// Fills in what can be restored without losing anything.
function repair(parsed, locale) {
  const state = { ...createLibrary(), ...parsed };
  // Starting from the defaults, only values of the right type are taken over.
  const { sidebarWidth: width, sidebarCollapsed: collapsed } = state;
  const defaults = createLibrary();
  state.sidebarWidth = defaults.sidebarWidth;
  state.sidebarCollapsed = defaults.sidebarCollapsed;
  setSidebar(state, { width: isOld(parsed) && width === OLD_SIDEBAR ? null : width, collapsed });
  const { language } = state;
  state.language = defaults.language;
  setLanguage(state, language);
  const { theme } = state;
  state.theme = defaults.theme;
  setTheme(state, theme);
  if (!Array.isArray(state.expanded)) state.expanded = [];
  for (const board of Object.values(state.boards)) {
    if (!Object.hasOwn(state.folders, board.folderId)) board.folderId = 'inbox';
    board.protected = board.protected === true || Boolean(board.secret);
  }
  placeUnordered(state, locale);
  return state;
}

// Writing aside and renaming means a crash never leaves half a file. Only the owner may read it.
function writeAtomic(file, data) {
  const temp = `${file}.tmp`;
  fs.rmSync(temp, { force: true }); // a leftover would keep its own mode
  const fd = fs.openSync(temp, 'wx', 0o600);
  try {
    fs.writeFileSync(fd, data);
    fs.fsyncSync(fd); // or a power loss after the rename could leave an empty file
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(temp, file);
}

// The library as it was before the redesign: copied once, never replaced.
function keepOld(file, bytes) {
  const copy = `${file}.before-redesign`;
  if (!fs.existsSync(copy)) writeAtomic(copy, bytes);
}

// A damaged file is renamed, not overwritten, so that it can still be recovered by hand.
// `locale` is the system's, for a library that names no language.
function load(file, locale = '') {
  let bytes;
  try {
    bytes = fs.readFileSync(file);
  } catch (error) {
    if (error.code === 'ENOENT') return createLibrary();
    throw error;
  }
  let parsed = null;
  try {
    parsed = JSON.parse(bytes.toString('utf8'));
  } catch {
    // Not JSON. The parser's message quotes the file, so it is dropped.
  }
  if (!isLibrary(parsed)) {
    fs.renameSync(file, `${file}.damaged-${Date.now()}`);
    return createLibrary();
  }
  // The next save replaces an old file, so a copy that cannot be written is an error.
  if (isOld(parsed)) keepOld(file, bytes);
  return repair(parsed, locale);
}

function save(file, state) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeAtomic(file, JSON.stringify(state));
}

module.exports = { load, save };
