// The boards viewed in this session, in viewing order, for Back and Forward. Kept in memory only.
function createHistory() {
  let ids = [];
  let at = -1; // the current entry, -1 before the first
  let away = false; // something else than the current entry is shown, so Back returns to it

  const canBack = () => (away ? at >= 0 : at > 0);
  const canForward = () => at < ids.length - 1;

  // `id` null is a page that is no board: it is no entry.
  function visit(id) {
    away = id === null;
    if (away || id === ids[at]) return;
    ids = [...ids.slice(0, at + 1), id];
    at += 1;
  }

  function back() {
    if (!canBack()) return null;
    if (!away) at -= 1;
    away = false;
    return ids[at];
  }

  function forward() {
    if (!canForward()) return null;
    at += 1;
    away = false;
    return ids[at];
  }

  // Equal neighbours that the removal would leave become one entry.
  function remove(id) {
    if (id === ids[at]) away = true; // `at` moves to the entry before it
    const kept = [];
    let place = -1;
    ids.forEach((other, index) => {
      if (other !== id && other !== kept.at(-1)) kept.push(other);
      if (index === at) place = kept.length - 1;
    });
    ids = kept;
    at = place;
  }

  return { visit, back, forward, remove, canBack, canForward };
}

module.exports = { createHistory };
