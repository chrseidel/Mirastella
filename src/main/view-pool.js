// The Miro views kept loaded, by key: a board id, or the one key of Miro home.
// No Electron here: `create(key)` makes a view, `destroy(view)` releases it, and
// `show(view, previous)` puts it on screen in place of `previous` (null if there is none).
// At most `max` views whose key `counts(key)` are kept, the shown one included if it counts;
// the others (Miro home) are kept besides them.
function createViewPool({ max, create, destroy, show, counts = () => true }) {
  const entries = new Map(); // key -> view, least recently shown first
  let shown = null;
  let stale = false; // the shown view was discarded, but stays on screen until another is shown

  const keyOf = (view) => [...entries].find(([, other]) => other === view)?.[0];

  function drop(key) {
    const view = entries.get(key);
    entries.delete(key);
    destroy(view);
  }

  // Never the shown view: it is the most recently shown one.
  function trim() {
    let counted = [...entries.keys()].filter(counts).length;
    for (const [key, view] of [...entries]) {
      if (counted <= max) return;
      if (view !== shown && counts(key)) {
        drop(key);
        counted -= 1;
      }
    }
  }

  // Returns `{view, created}`.
  function showKey(key) {
    let view = entries.get(key);
    const created = view === undefined;
    if (created) view = create(key);
    entries.delete(key);
    entries.set(key, view);
    const previous = shown;
    if (view !== previous) {
      shown = view;
      show(view, previous);
      if (stale) destroy(previous);
      stale = false;
    }
    trim();
    return { view, created };
  }

  // The view's page now shows what `key` names. False when the view is gone (or was never here,
// or has to make way).
  function rekey(view, key) {
    const old = keyOf(view);
    if (old === undefined) return false;
    if (old === key) return true;
    const holder = entries.get(key);
    if (holder === shown) {
      drop(old); // the shown one keeps the board
      return false;
    }
    if (holder) drop(key);
    const order = [...entries].map(([other, value]) => (other === old ? [key, value] : [other, value]));
    entries.clear();
    for (const [other, value] of order) entries.set(other, value);
    trim(); // the view itself may be the one to go
    return entries.get(key) === view;
  }

  // Forgets a view, so that the next show of its key creates a new one.
  function discard(view) {
    const key = keyOf(view);
    if (key === undefined) return;
    entries.delete(key);
    if (view === shown) stale = true;
    else destroy(view);
  }

  function clear() {
    const views = all();
    entries.clear();
    shown = null;
    stale = false;
    for (const view of views) destroy(view);
  }

  // Every view that exists, the stale shown one included.
  function all() {
    const views = [...entries.values()];
    return stale ? [...views, shown] : views;
  }

  return {
    show: showKey,
    rekey,
    discard,
    clear,
    all,
    keyOf,
    get: (key) => entries.get(key),
    keys: () => [...entries.keys()].reverse(), // the most recently shown first
    get shown() {
      return shown;
    },
  };
}

module.exports = { createViewPool };
