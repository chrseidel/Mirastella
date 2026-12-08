// Drag and drop in the tree. It follows the pointer itself rather than the system's drag, so that the
// preview is drawn in the sidebar and kept within its width: the Miro page is a separate layer that
// would cover anything beyond. Loaded by a <script> before app.js.
//
// The dragged row stays at 35 % opacity; a 2 px line with a circle shows where it would go, and a
// folder that would take it is outlined, and opened after 600 ms. Esc cancels.
// Rows carry `data-kind`, `data-id`, `data-depth`; those with `data-movable` can be dragged.
// `getState()` is the library as the UI has it; `onDrop({kind, id}, parentId, before)` and
// `onOpen(folderId)` act on it. `refresh()` puts the marks back after the tree was redrawn.
function createTreeDrag({ tree, area, sidebar, getState, onDrop, onOpen, onStart }) {
  const THRESHOLD = 4; // px the pointer moves before a press becomes a drag
  const OPEN_MS = 600;
  const EDGE = 24; // px at the top and bottom of the area that scroll it
  const line = document.createElement('div');
  line.className = 'drop-line';
  line.hidden = true;
  area.append(line);

  let press = null; // { row: its key, x, y } between pointerdown and the start of a drag
  let drag = null; // { item, key, preview, x, y, place, timer, folder }
  let swallowClick = false;

  const key = (row) => `${row.dataset.kind}:${row.dataset.id}`;
  const rowOf = (wanted) => [...tree.querySelectorAll('.row')].find((row) => key(row) === wanted) ?? null;
  const depth = (row) => Number(row.dataset.depth);

  function parentOf(state, { kind, id }) {
    if (kind === 'folder') return Object.hasOwn(state.folders, id) ? state.folders[id].parentId : undefined;
    return Object.hasOwn(state.boards, id) ? state.boards[id].folderId : undefined;
  }

  // The folders from `folderId` up to the root.
  function pathOf(state, folderId) {
    const path = [];
    for (let at = folderId; Object.hasOwn(state.folders, at); at = state.folders[at].parentId) path.push(at);
    return path;
  }

  // The row after `row` that is not inside it, or null.
  function nextOutside(row) {
    for (let next = row.nextElementSibling; next; next = next.nextElementSibling) {
      if (next.classList.contains('row') && depth(next) <= depth(row)) return next;
    }
    return null;
  }

  // Where a drop at `y` over `row` would go: `{parentId, before, line: {row, edge, depth}|null, into}`.
  function placeAt(row, y) {
    const state = getState();
    const rect = row.getBoundingClientRect();
    const part = (y - rect.top) / rect.height;
    const item = { kind: row.dataset.kind, id: row.dataset.id };
    const isFolder = item.kind === 'folder';
    const zone = isFolder ? (part < 0.25 ? 'before' : part > 0.75 ? 'after' : 'into') : (part < 0.5 ? 'before' : 'after');
    if (zone === 'into') return { parentId: item.id, before: null, into: row };
    if (zone === 'before') return { parentId: parentOf(state, item), before: item.id, line: { row, edge: 'top', depth: depth(row) } };
    const next = row.nextElementSibling?.classList.contains('row') ? row.nextElementSibling : null;
    if (isFolder && row.classList.contains('open') && next && depth(next) > depth(row)) {
      return { parentId: item.id, before: next.dataset.id, line: { row, edge: 'bottom', depth: depth(row) + 1 } };
    }
    const sibling = nextOutside(row);
    return {
      parentId: parentOf(state, item),
      before: sibling && depth(sibling) === depth(row) ? sibling.dataset.id : null,
      line: { row, edge: 'bottom', depth: depth(row) },
    };
  }

  // Below the last row: the end of the top level, which holds folders only.
  function placeBelow() {
    const last = [...tree.querySelectorAll('.row')].at(-1);
    if (!last) return null;
    return { parentId: null, before: null, line: { row: last, edge: 'bottom', depth: 0 } };
  }

  // Whether the drop would change something and is allowed.
  function allowed(item, place) {
    const state = getState();
    if (!place || place.parentId === undefined) return false;
    if (place.before === item.id) return false;
    const current = parentOf(state, item);
    if (place.into && place.parentId === current) return false; // already in there
    if (item.kind === 'board') return place.parentId !== null;
    if (item.id === 'inbox') return false;
    return place.parentId === null || !pathOf(state, place.parentId).includes(item.id);
  }

  function findPlace(x, y) {
    const box = sidebar.getBoundingClientRect();
    if (x < box.left || x > box.right) return null;
    const under = document.elementFromPoint(x, y);
    const row = under?.closest('#tree .row');
    if (row && !row.classList.contains('draft')) return placeAt(row, y);
    if (under && (under === tree || under === area) && y > (tree.lastElementChild?.getBoundingClientRect().bottom ?? 0)) {
      return placeBelow();
    }
    return null;
  }

  function drawLine(place) {
    if (!place?.line) {
      line.hidden = true;
      return;
    }
    const areaBox = area.getBoundingClientRect();
    const rect = place.line.row.getBoundingClientRect();
    const y = place.line.edge === 'top' ? rect.top : rect.bottom;
    const indent = 10 + place.line.depth * 16; // the rows' padding: 10px and --indent per level
    line.hidden = false;
    line.style.top = `${y - areaBox.top + area.scrollTop - 1}px`;
    line.style.left = `${rect.left - areaBox.left + indent}px`;
    line.style.width = `${Math.max(0, rect.right - rect.left - indent - 8)}px`;
  }

  function mark() {
    for (const row of tree.querySelectorAll('.row.dragging, .row.drop-into')) row.classList.remove('dragging', 'drop-into');
    if (!drag) {
      line.hidden = true;
      return;
    }
    rowOf(drag.key)?.classList.add('dragging');
    const ok = allowed(drag.item, drag.place);
    if (ok && drag.place.into) drag.place.into.classList.add('drop-into');
    drawLine(ok && !drag.place.into ? drag.place : null);
  }

  // A closed folder held under the pointer opens after a while.
  function holdOpen() {
    const folder = drag.place?.into && allowed(drag.item, drag.place) && !drag.place.into.classList.contains('open')
      ? drag.place.into.dataset.id : null;
    if (folder === drag.folder) return;
    clearTimeout(drag.timer);
    drag.folder = folder;
    if (folder) drag.timer = setTimeout(() => onOpen(folder), OPEN_MS);
  }

  // Below the pointer and a little to the right, so that the line stays in sight.
  function movePreview() {
    const box = sidebar.getBoundingClientRect();
    const { preview } = drag;
    preview.style.maxWidth = `${box.width - 16}px`;
    const { width, height } = preview.getBoundingClientRect();
    const left = Math.min(Math.max(drag.x - drag.grab.x + 16, box.left + 8), box.right - 8 - width);
    const top = Math.min(Math.max(drag.y + 10, box.top), box.bottom - height);
    preview.style.left = `${left - box.left}px`;
    preview.style.top = `${top - box.top}px`;
  }

  function update() {
    drag.place = findPlace(drag.x, drag.y);
    mark();
    holdOpen();
    movePreview();
  }

  function start(row) {
    const rect = row.getBoundingClientRect();
    const preview = document.createElement('div');
    preview.className = 'drag-preview';
    preview.setAttribute('aria-hidden', 'true');
    const label = document.createElement('span');
    label.className = 'label';
    label.textContent = row.querySelector('.label')?.textContent ?? '';
    preview.append(row.querySelector('.twisty').cloneNode(true), label);
    sidebar.append(preview);
    drag = {
      item: { kind: row.dataset.kind, id: row.dataset.id },
      key: key(row),
      preview,
      grab: { x: press.x - rect.left, y: press.y - rect.top },
      x: press.x,
      y: press.y,
      place: null,
      timer: null,
      folder: null,
    };
    press = null;
    document.body.classList.add('tree-dragging');
    onStart?.();
  }

  function end(dropIt) {
    press = null;
    if (!drag) return;
    const { item, place, preview, timer } = drag;
    clearTimeout(timer);
    preview.remove();
    drag = null;
    document.body.classList.remove('tree-dragging');
    mark();
    swallowClick = true; // the release would otherwise click the row it ends on
    setTimeout(() => { swallowClick = false; }, 0);
    if (dropIt && allowed(item, place)) onDrop(item, place.parentId, place.before);
  }

  tree.addEventListener('pointerdown', (event) => {
    const row = event.target.closest('.row');
    if (event.button !== 0 || !row?.dataset.movable || event.target.closest('input, button')) return;
    press = { row: key(row), x: event.clientX, y: event.clientY };
  });
  window.addEventListener('pointermove', (event) => {
    if (!press && !drag) return;
    if (!(event.buttons & 1)) return end(false); // released where we could not see it
    if (press) {
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < THRESHOLD) return;
      const row = rowOf(press.row);
      if (!row) {
        press = null;
        return;
      }
      start(row);
    }
    drag.x = event.clientX;
    drag.y = event.clientY;
    const areaBox = area.getBoundingClientRect();
    if (drag.y < areaBox.top + EDGE) area.scrollTop -= 8;
    else if (drag.y > areaBox.bottom - EDGE) area.scrollTop += 8;
    update();
  });
  window.addEventListener('pointerup', () => end(true));
  window.addEventListener('pointercancel', () => end(false));
  window.addEventListener('blur', () => end(false));
  document.addEventListener('keydown', (event) => {
    if (!drag || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    end(false);
  }, true);
  document.addEventListener('click', (event) => {
    if (!swallowClick) return;
    swallowClick = false;
    event.preventDefault();
    event.stopPropagation();
  }, true);

  return {
    refresh: () => {
      if (drag) update();
    },
    cancel: () => end(false),
    active: () => Boolean(drag),
  };
}
