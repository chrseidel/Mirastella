// Reads the saved tabs from the official Miro app's settings file. Everything in it is untrusted.
// The URLs may be share links: nothing here logs one or puts one in an error.
const { parseBoardUrl, boardUrl, cleanTitle } = require('./urls');

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// `__proto__` and the like would not behave as keys of the library.
// The rest must survive the trip into a board URL and back.
function isBoardId(id) {
  if (id in Object.prototype) return false;
  try {
    return parseBoardUrl(boardUrl(id))?.boardId === id;
  } catch {
    return false; // not encodable
  }
}

function boardLink(value, id) {
  const url = typeof value === 'string' ? URL.parse(value) : null;
  // `parseBoardUrl` checks the origin, which a blob: URL or one with credentials would also pass.
  if (url?.protocol !== 'https:' || url.username || url.password) return null;
  return parseBoardUrl(url.href)?.boardId === id ? url.href : null;
}

// One entry per board with a usable title or URL. Never throws.
function readOfficial(jsonText) {
  let settings;
  try {
    settings = JSON.parse(jsonText);
  } catch {
    return []; // the parser's message quotes the file, so it is dropped
  }
  const section = (key) => (isObject(settings?.[key]) ? settings[key] : {});
  const titles = section('SAVED_TAB_TITLES');
  const tabs = section('SAVED_TABS_KEY');

  return [...new Set([...Object.keys(titles), ...Object.keys(tabs)])].filter(isBoardId).map((id) => ({
    id,
    title: (typeof titles[id] === 'string' && cleanTitle(titles[id])) || null,
    url: boardLink(tabs[id], id),
  })).filter(({ title, url }) => title || url);
}

module.exports = { readOfficial };
