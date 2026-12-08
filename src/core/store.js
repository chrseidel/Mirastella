// The library on disk. Links and secrets arrive here already sealed by the vault.
const fs = require('node:fs');
const { createLibrary } = require('./library');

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

function isLibrary(state) {
  return isObject(state) && isObject(state.folders) && isObject(state.boards)
    && Object.keys(state.folders).every((id) => reachesRoot(state.folders, id));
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
    if (isLibrary(state)) return state;
  } catch {
    // Not JSON. The parser's message quotes the file, so it is dropped.
  }
  fs.renameSync(file, `${file}.damaged-${Date.now()}`);
  return createLibrary();
}

// Writing aside and renaming means a crash never leaves half a library.
function save(file, state) {
  const temp = `${file}.tmp`;
  fs.rmSync(temp, { force: true }); // a leftover would keep its own mode
  fs.writeFileSync(temp, JSON.stringify(state), { mode: 0o600, flag: 'wx' });
  fs.renameSync(temp, file);
}

module.exports = { load, save };
