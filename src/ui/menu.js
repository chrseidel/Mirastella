// The sidebar's own menu: the ⋯ menu of a row and the + menu. It is drawn inside the sidebar and
// kept within its width and height, since the Miro page is a separate layer that would cover
// anything beyond. Loaded by a <script> before app.js. Labels may come from the web: textContent only.
//
// `menu.show(entries, anchor, {label, returnFocus})`. An entry is 'separator' or
// `{label, key?, shortcut?, danger?, disabled?, depth?, keepOpen?, action}`: `key` is shown, `shortcut`
// is its aria-keyshortcuts; `keepOpen` leaves the menu open, for an action that shows other entries.
// `anchor` is `{x, y}` (a right-click: the menu opens there) or `{rect}` (a button: below it,
// right-aligned to it). Arrows, Home and End move, Enter and Space choose, Esc and Tab close.
function createMenu(host) {
  const MARGIN = 6; // kept free between the menu and the sidebar's edges
  const element = document.createElement('div');
  element.id = 'menu';
  element.className = 'menu';
  element.setAttribute('role', 'menu');
  element.hidden = true;
  host.append(element);
  let entries = [];
  let anchor = null;
  let returnFocus = null;

  const items = () => [...element.querySelectorAll('[role="menuitem"]')];
  const usable = () => items().filter((item) => item.getAttribute('aria-disabled') !== 'true');

  function build(entry, index) {
    if (entry === 'separator') {
      const separator = document.createElement('div');
      separator.className = 'menu-separator';
      separator.setAttribute('role', 'separator');
      return separator;
    }
    const item = document.createElement('div');
    item.className = `menu-item${entry.danger ? ' danger' : ''}`;
    item.setAttribute('role', 'menuitem');
    item.tabIndex = -1;
    item.dataset.index = index;
    if (entry.depth) {
      item.dataset.depth = entry.depth;
      item.style.setProperty('--depth', entry.depth);
    }
    if (entry.disabled) item.setAttribute('aria-disabled', 'true');
    if (entry.shortcut) item.setAttribute('aria-keyshortcuts', entry.shortcut);
    const label = document.createElement('span');
    label.className = 'menu-label';
    label.textContent = entry.label;
    item.append(label);
    if (entry.key) {
      const key = document.createElement('kbd');
      key.className = 'menu-key';
      key.setAttribute('aria-hidden', 'true');
      key.textContent = entry.key;
      item.append(key);
    }
    return item;
  }

  // Within the host, below the anchor or, without room, above it.
  function place() {
    const box = host.getBoundingClientRect();
    element.style.maxWidth = `${box.width - 2 * MARGIN}px`;
    element.style.maxHeight = `${box.height - 2 * MARGIN}px`;
    element.style.left = '0px';
    element.style.top = '0px';
    const { width, height } = element.getBoundingClientRect();
    const rect = anchor.rect ?? { left: anchor.x, right: anchor.x, top: anchor.y, bottom: anchor.y };
    let left = anchor.rect ? rect.right - width : rect.left;
    let top = anchor.rect ? rect.bottom + 2 : rect.top;
    if (top + height > box.bottom - MARGIN) top = (anchor.rect ? rect.top - 2 : rect.top) - height;
    left = Math.min(Math.max(left, box.left + MARGIN), box.right - MARGIN - width);
    top = Math.min(Math.max(top, box.top + MARGIN), box.bottom - MARGIN - height);
    element.style.left = `${left - box.left}px`;
    element.style.top = `${top - box.top}px`;
  }

  function show(list, at = anchor, { label = '', returnFocus: back = returnFocus } = {}) {
    entries = list;
    anchor = at;
    returnFocus = back;
    element.replaceChildren(...list.map(build));
    element.setAttribute('aria-label', label);
    element.hidden = false;
    place();
    usable()[0]?.focus();
  }

  // `restore` gives the focus back to where the menu was opened from.
  function close(restore = false) {
    if (element.hidden) return;
    element.hidden = true;
    element.replaceChildren();
    const back = returnFocus;
    entries = [];
    returnFocus = null;
    if (restore && back?.isConnected) back.focus();
  }

  function choose(item) {
    if (!item || item.getAttribute('aria-disabled') === 'true') return;
    const entry = entries[Number(item.dataset.index)];
    if (!entry.keepOpen) close(true);
    entry.action();
  }

  function step(by) {
    const list = usable();
    if (list.length === 0) return;
    const at = list.indexOf(document.activeElement);
    list[(at + by + list.length) % list.length].focus();
  }

  element.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    switch (event.key) {
      case 'ArrowDown': step(1); break;
      case 'ArrowUp': step(-1); break;
      case 'Home': usable()[0]?.focus(); break;
      case 'End': usable().at(-1)?.focus(); break;
      case 'Enter':
      case ' ': choose(document.activeElement.closest('[role="menuitem"]')); break;
      case 'Escape': close(true); break;
      case 'Tab': close(true); break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
  });
  element.addEventListener('click', (event) => choose(event.target.closest('[role="menuitem"]')));
  element.addEventListener('pointermove', (event) => {
    const item = event.target.closest('[role="menuitem"]');
    if (item && item.getAttribute('aria-disabled') !== 'true' && document.activeElement !== item) item.focus();
  });
  element.addEventListener('contextmenu', (event) => event.preventDefault());
  // A press anywhere else closes it, as does leaving the window.
  document.addEventListener('pointerdown', (event) => {
    if (!element.hidden && !element.contains(event.target)) close(false);
  }, true);
  window.addEventListener('blur', () => close(false));
  window.addEventListener('resize', () => close(false));

  return { show, close, isOpen: () => !element.hidden, element };
}
