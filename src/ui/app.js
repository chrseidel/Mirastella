// The sidebar and the top bar. Titles come from the web: set text with textContent only.
const sidebar = document.querySelector('aside');
const resizer = document.querySelector('#resizer');
const crumbs = document.querySelector('#breadcrumb');
const backButton = document.querySelector('#back');
const forwardButton = document.querySelector('#forward');
const tree = document.querySelector('#tree');
const search = document.querySelector('#search');
const copyInvite = document.querySelector('#copy-invite');
const editPassword = document.querySelector('#edit-password');
const status = document.querySelector('#status');
const boardArea = document.querySelector('main');
const saveOffer = document.querySelector('#save-offer');
const recentList = document.querySelector('#recent');
const rail = document.querySelector('#rail');
const resultsSection = document.querySelector('#results-section');
const searchHint = document.querySelector('#search-hint');
const boardState = document.querySelector('#board-state');
const languageButton = document.querySelector('#language');
const themeButton = document.querySelector('#theme');
const toggleButton = document.querySelector('#toggle-sidebar');
const addButton = document.querySelector('#add');
const treeArea = document.querySelector('.tree-area');
const darkScheme = window.matchMedia('(prefers-color-scheme: dark)');

let state = null;
let language = null; // of the texts on the page
// Windows shows Ctrl where the Mac shows ⌘, and has its window controls where the Mac has its traffic lights.
const platform = /Windows/.test(navigator.userAgent) ? 'win32' : 'darwin';
document.documentElement.classList.toggle('win', platform === 'win32');
let t = createT('en', platform); // replaced by the first state
let statusKey = null; // the top bar's message, kept as a key to follow the language
let activeBoardId = null;
// What is typed in the tree, or null: `{mode: 'rename', id}`, `{mode: 'folder', parentId}` (a new
// folder) or `{mode: 'board', folderId}` (a board by link).
let edit = null;
let focusWanted = null; // the key of the row that takes the focus once it is drawn
let scrolledTo = null; // the active board already scrolled into view
let drag = null; // { offset, width, start } while the sidebar's edge is held
let offerBoardId = null; // the board whose typed password main offers to save; the password stays there
// What main says about the boards in memory: { recent: ids, in a stable order; loading: id|null; unlocked: ids }.
let memory = { recent: [], loading: null, unlocked: [] };
let results = []; // the search results shown, and the index of the one Enter opens
let selected = 0;
let searchWanted = false; // ⌘K or the rail's search while collapsed: focus the field once it is there
const tabStops = new Map(); // container -> the key of the row that takes Tab in it

function span(className, text = '') {
  const element = document.createElement('span');
  element.className = className;
  element.textContent = text;
  return element;
}

// `Folder / … / Title`, the title in bold. Empty for no board.
function breadcrumb(boardId) {
  if (!Object.hasOwn(state.boards, boardId)) return [];
  const board = state.boards[boardId];
  const names = [];
  for (let at = board.folderId; Object.hasOwn(state.folders, at); at = state.folders[at].parentId) {
    names.unshift(folderName(t, state.folders[at]));
  }
  const parts = names.flatMap((name) => [span('folder-name', name), span('separator', ' / ')]);
  parts.at(-1)?.classList.add('last');
  return [...parts, span('title', boardTitle(t, board))];
}

// Puts the icon named by `data-icon` into each such element.
for (const element of document.querySelectorAll('[data-icon]')) element.append(icon(element.dataset.icon));

// The field of `edit`. Enter keeps what is typed, Esc discards it; leaving a name field keeps it,
// leaving the link field discards it. A blank name is refused.
function editInput() {
  const current = edit;
  const input = document.createElement('input');
  input.className = current.mode === 'board' ? 'add-link' : 'rename';
  input.spellcheck = false;
  input.setAttribute('aria-describedby', 'edit-hint');
  if (current.mode === 'rename') input.value = state.folders[current.id].name;
  else if (current.mode === 'folder') input.value = t('folder.new');
  else input.placeholder = t('add.placeholder');
  input.setAttribute('aria-label', t({ rename: 'context.rename', folder: 'folder.new', board: 'add.board' }[current.mode]));
  let done = false; // removing the input blurs it, which must not finish a second time

  function end(focusKey) {
    done = true;
    edit = null;
    focusWanted = focusKey;
    input.remove();
    render();
  }

  async function finish(keep, byKey) {
    if (done) return;
    const value = input.value.trim();
    if (current.mode === 'board') {
      if (!keep || !value) return end(byKey ? 'add' : null);
      done = true; // until main has answered
      let added = false;
      try {
        added = await window.keeper.addBoard(input.value, current.folderId);
      } catch {
        // Refused, as for no link: the field stays and can be changed or left with Esc.
      } finally {
        if (!added) done = false; // else the field, and with it the tree, would never let go
      }
      if (added) return end(null);
      input.setAttribute('aria-invalid', 'true');
      document.querySelector('#edit-hint')?.replaceChildren(t('add.invalid'));
      return;
    }
    if (current.mode === 'rename') {
      if (keep && value && value !== state.folders[current.id]?.name) window.keeper.renameFolder(current.id, value);
      return end(byKey ? `folder:${current.id}` : null);
    }
    if (!keep || !value) return end(byKey ? 'add' : null);
    end(null);
    const id = await window.keeper.addFolder(current.parentId, value);
    if (byKey && id) {
      focusWanted = `folder:${id}`;
      render();
    }
  }
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return; // Enter ends the composition, not the editing
    if (event.key === 'Enter') finish(true, true);
    else if (event.key === 'Escape') finish(false, true);
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
  input.addEventListener('input', () => {
    if (input.getAttribute('aria-invalid') !== 'true') return;
    input.removeAttribute('aria-invalid');
    document.querySelector('#edit-hint')?.replaceChildren(...editHint());
  });
  input.addEventListener('blur', () => finish(current.mode !== 'board', false));
  input.addEventListener('click', (event) => event.stopPropagation());
  return input;
}

// `Enter save  Esc cancel`, below the field.
function editHint() {
  const key = (name) => {
    const element = document.createElement('kbd');
    element.textContent = t(name);
    return element;
  };
  return [key('key.enter'), ` ${t('edit.save')} `, key('key.escape'), ` ${t('edit.cancel')}`];
}

function hintElement() {
  const hint = document.createElement('div');
  hint.id = 'edit-hint';
  hint.className = 'edit-hint';
  hint.setAttribute('role', 'none');
  hint.setAttribute('aria-live', 'polite');
  hint.append(...editHint());
  return hint;
}

const rowKey = (element) => `${element.dataset.kind}:${element.dataset.id}`;

// The title with the searched text marked. Text only: titles come from the web.
function labelWithMatch(label, query) {
  const element = span('label');
  const needle = query.trim().toLowerCase();
  const at = label.toLowerCase().length === label.length ? label.toLowerCase().indexOf(needle) : -1;
  if (!needle || at === -1) {
    element.textContent = label;
    return element;
  }
  const mark = document.createElement('mark');
  mark.textContent = label.slice(at, at + needle.length);
  element.append(label.slice(0, at), mark, label.slice(at + needle.length));
  return element;
}

function signalsOf(row) {
  const signals = span('signals');
  if (row.loading) signals.append(span('loading-text', t('signal.loading')));
  else if (row.cached && row.kind !== 'recent') signals.append(span('dot'));
  if (row.lock) {
    const lock = span('lock');
    lock.append(icon(row.lock === 'open' ? 'lockOpen' : 'lock'));
    signals.append(lock);
  }
  if (row.shortcut) signals.append(span('shortcut', row.shortcut));
  if (row.kind === 'folder') signals.append(span('count', row.count));
  return signals;
}

function rowElement(row) {
  const element = document.createElement('div');
  element.className = `row ${row.kind}`;
  element.dataset.kind = row.kind;
  element.dataset.id = row.id;
  element.dataset.depth = row.depth;
  element.style.setProperty('--depth', row.depth);
  element.setAttribute('aria-label', row.aria);
  if (row.kind === 'result') {
    element.setAttribute('role', 'option');
  } else {
    element.setAttribute('role', 'treeitem');
    element.setAttribute('aria-level', row.depth + 1);
    element.tabIndex = -1;
  }
  if (row.shortcut) element.setAttribute('aria-keyshortcuts', `Control+${row.shortcut.replace(/\D/g, '')}`);
  if (row.kind === 'folder') {
    element.classList.toggle('open', row.open);
    element.setAttribute('aria-expanded', row.open);
  }
  const isBoard = row.kind !== 'folder';
  const active = isBoard && row.id === activeBoardId;
  element.classList.toggle('active', active);
  if (active && row.kind !== 'result') element.setAttribute('aria-selected', 'true');

  const renaming = row.kind === 'folder' && edit?.mode === 'rename' && row.id === edit.id;
  const lead = span('twisty');
  if (row.kind === 'recent') lead.append(span(row.loading ? 'dot pending' : 'dot'));
  else lead.append(icon(row.kind === 'folder' ? 'chevron' : 'board'));
  let name = renaming ? editInput() : labelWithMatch(row.label, row.kind === 'result' ? search.value : '');
  if (row.kind === 'result') {
    const text = span('text');
    text.append(name, span('path', row.path));
    name = text;
  }
  element.append(lead, name, signalsOf(row));
  if (row.loading) element.append(span('loading-bar'));
  // The Inbox stays where it is, with its name.
  if ((row.kind === 'folder' || row.kind === 'board') && row.id !== 'inbox' && !renaming) {
    element.dataset.movable = 'true';
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'more';
    more.tabIndex = -1; // the row is the tab stop; Shift+F10 opens the menu from it
    more.setAttribute('aria-label', t('context.more', { name: row.label }));
    more.setAttribute('aria-haspopup', 'menu');
    more.append(icon('more'));
    element.append(more);
  }
  if (menuTarget?.id === row.id && row.kind !== 'result' && menu.isOpen()) element.classList.add('menu-open');
  element.title = renaming ? '' : row.label;
  return element;
}

// A row with a field for a new folder or board, at the end of where it will go.
function draftElement(depth) {
  const element = document.createElement('div');
  element.className = 'row draft';
  element.dataset.kind = 'draft';
  element.dataset.depth = depth;
  element.style.setProperty('--depth', depth);
  const lead = span('twisty');
  lead.append(icon(edit.mode === 'folder' ? 'chevron' : 'board'));
  element.append(lead, editInput());
  return element;
}

// Where the draft goes among the rows: the end of its folder, or of the top level, before the Inbox.
function insertDraft(elements) {
  const parentId = edit.mode === 'folder' ? edit.parentId : edit.folderId;
  let at;
  let depth = 0;
  if (parentId === null) {
    at = elements.findIndex((element) => element.dataset.kind === 'folder' && element.dataset.id === 'inbox');
    if (at === -1) at = elements.length;
  } else {
    const parent = elements.findIndex((element) => element.dataset.kind === 'folder' && element.dataset.id === parentId);
    if (parent === -1) return elements;
    depth = Number(elements[parent].dataset.depth) + 1;
    at = parent + 1;
    while (at < elements.length && Number(elements[at].dataset.depth) >= depth) at += 1;
  }
  return [...elements.slice(0, at), draftElement(depth), ...elements.slice(at)];
}

// One row of each container takes Tab: the one last focused there, else the active board, else the first.
function setTabStop(container) {
  const rows = [...container.querySelectorAll('.row[role="treeitem"]')];
  const wanted = tabStops.get(container);
  const stop = rows.find((row) => rowKey(row) === wanted) ?? rows.find((row) => row.classList.contains('active')) ?? rows[0];
  for (const row of rows) row.tabIndex = row === stop ? 0 : -1;
}

function focusRow(row) {
  if (!row) return;
  const container = row.parentElement;
  tabStops.set(container, rowKey(row));
  setTabStop(container);
  row.focus();
}

// The rows of both trees, Recent first, as ↑ and ↓ walk them.
const treeItems = () => [...recentList.querySelectorAll('.row'), ...tree.querySelectorAll('.row')];

function renderRail(recentRows) {
  rail.replaceChildren(...recentRows.map((row) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'rail-board';
    button.dataset.id = row.id;
    button.title = row.label;
    button.setAttribute('aria-label', row.aria);
    if (row.id === activeBoardId) {
      button.classList.add('active');
      button.setAttribute('aria-current', 'true');
    }
    button.append(span('initials', initials(row.label)), span(row.loading ? 'dot pending' : 'dot'));
    return button;
  }));
}

function renderResults() {
  tree.setAttribute('role', 'listbox');
  tree.setAttribute('aria-label', t('search.label'));
  selected = Math.max(0, Math.min(selected, results.length - 1));
  const elements = results.map((row, index) => {
    const element = rowElement(row);
    element.id = `result-${index}`;
    element.setAttribute('aria-selected', String(index === selected));
    element.classList.toggle('selected', index === selected);
    return element;
  });
  tree.replaceChildren(...elements);
  resultsSection.textContent = results.length === 1 ? t('search.resultOne') : t('search.results', { count: results.length });
  if (elements[selected]) {
    search.setAttribute('aria-activedescendant', elements[selected].id);
    elements[selected].scrollIntoView({ block: 'nearest' });
  } else {
    search.removeAttribute('aria-activedescendant');
  }
}

function renderTree(rows) {
  tree.setAttribute('role', 'tree');
  tree.setAttribute('aria-label', t('tree.all'));
  search.removeAttribute('aria-activedescendant');
  resultsSection.textContent = '';
  const recentRows = rows.filter((row) => row.kind === 'recent');
  recentList.replaceChildren(...recentRows.map((row) => rowElement(row)));
  document.body.classList.toggle('no-recent', recentRows.length === 0);
  let elements = rows.filter((row) => row.kind === 'folder' || row.kind === 'board').map((row) => rowElement(row));
  if (edit && edit.mode !== 'rename') elements = insertDraft(elements);
  const field = elements.find((element) => element.querySelector('input'));
  if (field) {
    const hint = hintElement();
    hint.style.setProperty('--depth', field.dataset.depth);
    elements.splice(elements.indexOf(field) + 1, 0, hint);
  }
  tree.replaceChildren(...elements);
  setTabStop(recentList);
  setTabStop(tree);

  const active = elements.find((element) => element.classList.contains('active'));
  if (!active) {
    scrolledTo = null;
  } else if (scrolledTo !== activeBoardId) {
    scrolledTo = activeBoardId;
    active.scrollIntoView({ block: 'nearest' });
  }
}

function render() {
  // Redrawing would throw away what is being typed; the end of editing redraws.
  if (!state || tree.querySelector('input')) return;
  // A folder being renamed, or the item of the open menu, may have gone meanwhile.
  if (edit?.mode === 'rename' && !Object.hasOwn(state.folders, edit.id)) edit = null;
  if (menuTarget && !Object.hasOwn(menuTarget.kind === 'folder' ? state.folders : state.boards, menuTarget.id)) {
    menu.close(false);
  }
  const focused = focusWanted ?? (document.activeElement?.classList.contains('row') ? rowKey(document.activeElement) : null);

  const searching = search.value.trim() !== '';
  document.body.classList.toggle('searching', searching);
  searchHint.textContent = t(searching ? 'search.escape' : 'search.shortcut');
  const view = { t, recent: memory.recent, loading: memory.loading, unlocked: memory.unlocked };
  const rows = treeRows(state, { ...view, query: '' });
  renderRail(rows.filter((row) => row.kind === 'recent'));
  if (searching) {
    results = treeRows(state, { ...view, query: search.value });
    renderResults();
  } else {
    results = [];
    renderTree(rows);
  }

  const input = tree.querySelector('input');
  if (input) {
    input.scrollIntoView({ block: 'nearest' });
    input.focus();
    input.select();
  } else if (focused === 'add') {
    focusWanted = null;
    addButton.focus();
  } else if (focused) {
    const row = treeItems().find((element) => rowKey(element) === focused);
    if (row) {
      focusWanted = null;
      row.focus();
    }
  }
  treeDrag.refresh();
}

// `next` is what `edit` becomes; a field still open is finished first.
function startEdit(next) {
  search.value = ''; // search results show no folders
  tree.querySelector('input')?.blur();
  edit = next;
  render();
}

// A long message is cut off; the tooltip has all of it. `key` null clears it.
function showStatus(key) {
  statusKey = key;
  status.textContent = key ? t(key) : '';
  status.title = status.textContent;
}

// Puts every text of the page into `next`. The tree and the breadcrumb are redrawn by the caller.
function applyLanguage(next) {
  if (next === language) return;
  language = next;
  t = createT(language, platform);
  document.documentElement.lang = language;
  for (const element of document.querySelectorAll('[data-i18n]')) element.textContent = t(element.dataset.i18n);
  // `data-i18n-<name>` holds the key of an attribute's text.
  for (const [name, attribute] of [['title', 'title'], ['aria-label', 'aria-label'],
    ['placeholder', 'placeholder'], ['narrow', 'data-narrow']]) {
    for (const element of document.querySelectorAll(`[data-i18n-${name}]`)) {
      element.setAttribute(attribute, t(element.getAttribute(`data-i18n-${name}`)));
    }
  }
  // A narrow label that says the same as the whole one is no use.
  for (const element of document.querySelectorAll('[data-narrow]')) {
    if (element.dataset.narrow === element.textContent) element.removeAttribute('data-narrow');
  }
  showStatus(statusKey);
}

// Null leaves the width to the style sheet.
function setSidebarWidth(width) {
  if (width === null) document.body.style.removeProperty('--sidebar-width');
  else document.body.style.setProperty('--sidebar-width', `${width}px`);
}

function applySidebar() {
  document.body.classList.toggle('collapsed', state.sidebarCollapsed);
  if (state.sidebarCollapsed) endDrag();
  if (!drag) setSidebarWidth(state.sidebarWidth);
}

// The style sheet and the main process keep the width within its limits.
function endDrag() {
  if (!drag) return;
  const { width, start } = drag;
  drag = null;
  document.body.classList.remove('resizing');
  // A mere click, or a drag back to where it began, keeps the default.
  if (width === start) setSidebarWidth(state.sidebarWidth);
  else window.keeper.setSidebar({ width });
  window.keeper.overlay(false); // a card still keeps the view hidden
}

resizer.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || drag) return;
  event.preventDefault(); // no text selection
  resizer.setPointerCapture(event.pointerId);
  const { width } = sidebar.getBoundingClientRect();
  drag = { offset: event.clientX - width, width, start: width };
  document.body.classList.add('resizing');
  // The Miro view is a native view of its own: hidden, it cannot take the pointer from us.
  window.keeper.overlay(true);
});
resizer.addEventListener('pointermove', (event) => {
  if (!drag) return;
  if (!(event.buttons & 1)) return endDrag(); // the release went elsewhere
  drag.width = event.clientX - drag.offset;
  setSidebarWidth(drag.width);
});
for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) resizer.addEventListener(name, endDrag);
window.addEventListener('blur', endDrag);

backButton.addEventListener('click', () => window.keeper.back());
forwardButton.addEventListener('click', () => window.keeper.forward());
toggleButton.addEventListener('click', () => {
  window.keeper.setSidebar({ collapsed: !state?.sidebarCollapsed });
});

// The link button: a field under the top bar, filled with the board link on the clipboard, if any.
// Enter opens the board (a new one goes to the Inbox), Esc or the button again closes the field.
const linkButton = document.querySelector('#open-link');
const linkRow = document.querySelector('#open-link-row');
const linkInput = document.querySelector('#open-link-input');
const linkHint = document.querySelector('#open-link-hint');

function clearLinkRefusal() {
  linkInput.removeAttribute('aria-invalid');
  linkHint.textContent = '';
}

function closeLinkField(focusButton) {
  linkRow.hidden = true;
  linkInput.value = '';
  clearLinkRefusal();
  if (focusButton) linkButton.focus();
}

async function showLinkField() {
  clearLinkRefusal();
  linkInput.value = '';
  linkRow.hidden = false;
  // Collapsed, the field has no room: the sidebar opens for it.
  if (state?.sidebarCollapsed) window.keeper.setSidebar({ collapsed: false });
  linkInput.focus();
  const copied = await window.keeper.clipboardLink().catch(() => null);
  if (copied && !linkInput.value && !linkRow.hidden) linkInput.value = copied;
  linkInput.focus();
  linkInput.select();
}

linkButton.addEventListener('click', () => (linkRow.hidden ? showLinkField() : closeLinkField(true)));
document.querySelector('#rail-open-link').addEventListener('click', showLinkField);
linkInput.addEventListener('input', clearLinkRefusal);
linkInput.addEventListener('keydown', async (event) => {
  if (event.isComposing) return; // Enter ends the composition, not the field
  if (event.key === 'Escape') {
    event.preventDefault(); // taken: an open card stays
    event.stopPropagation();
    closeLinkField(true);
  } else if (event.key === 'Enter') {
    event.preventDefault();
    const value = linkInput.value.trim();
    if (!value) return;
    let opened = false;
    try {
      opened = await window.keeper.addBoard(value, 'inbox');
    } catch {
      // Refused, as for no link: the field stays and can be changed.
    }
    if (opened) return closeLinkField(false);
    linkInput.setAttribute('aria-invalid', 'true');
    linkHint.textContent = t('add.invalid');
  }
});

// The shown board's signal in the top bar, and the loading bar along its lower edge.
function showBoardState() {
  const known = Object.hasOwn(state.boards, activeBoardId);
  let kind = null;
  if (known && memory.loading === activeBoardId) kind = 'loading';
  else if (known && state.boards[activeBoardId].protected && !memory.unlocked.includes(activeBoardId)) kind = 'protected';
  else if (known && memory.recent.includes(activeBoardId)) kind = 'cached';
  boardState.dataset.kind = kind ?? '';
  boardState.querySelector('.text').textContent = kind ? t(`top.${kind}`) : '';
  document.body.classList.toggle('loading', kind === 'loading');
}

const isDark = () => state.theme === 'dark' || (state.theme === 'system' && darkScheme.matches);

// The footer's buttons: the language to switch to, and whether the dark look is on.
function updateFooter() {
  const other = language === 'de' ? 'en' : 'de';
  const name = t('footer.language', { language: t(`language.${other}`) });
  languageButton.setAttribute('aria-label', name);
  languageButton.title = name;
  themeButton.setAttribute('aria-pressed', String(isDark()));
}

languageButton.addEventListener('click', () => window.keeper.setLanguage(language === 'de' ? 'en' : 'de'));
themeButton.addEventListener('click', () => window.keeper.setTheme(isDark() ? 'light' : 'dark'));
darkScheme.addEventListener('change', () => {
  if (state) updateFooter();
});

// The top bar's buttons act on the shown board. Beside another board's card they are off, so that
// nobody takes the shown board's password for the card's.
function updateActions(cardBoardId) {
  const usable = Object.hasOwn(state.boards, activeBoardId) && (cardBoardId ?? activeBoardId) === activeBoardId;
  copyInvite.disabled = !usable;
  editPassword.disabled = !usable;
}

// For the shown board, or from a row's menu for any board. Main hides the Miro view and says so.
function openCard(boardId) {
  showStatus(null);
  card.focus(); // already open: back to its field
  window.keeper.openCard(boardId);
}
editPassword.addEventListener('click', () => openCard(activeBoardId));

copyInvite.addEventListener('click', async () => {
  const boardId = activeBoardId;
  const copied = await window.keeper.copyInvite(boardId);
  if (boardId !== activeBoardId) return;
  showStatus(copied ? 'status.inviteCopied' : 'status.inviteNotCopied');
});

// Save or Not now. The answer names the board, so that it cannot go to one shown meanwhile.
function answerOffer(save) {
  const boardId = offerBoardId;
  if (!boardId) return;
  offerBoardId = null;
  saveOffer.hidden = true;
  window.keeper.answerOffer(boardId, save);
}
document.querySelector('#save-offer-save').addEventListener('click', () => answerOffer(true));
document.querySelector('#save-offer-dismiss').addEventListener('click', () => answerOffer(false));

// `prompt` is the shown board's password prompt: `{offer, message}`.
// `frame` is what surrounds the boards: `{canBack, canForward, fullScreen, card}` among others.
window.keeper.onState((newState, boardId, prompt, frame) => {
  memory = { recent: frame.recent ?? [], loading: frame.loading ?? null, unlocked: frame.unlocked ?? [] };
  if (boardId !== activeBoardId) showStatus(null);
  applyLanguage(newState.language);
  document.documentElement.dataset.theme = newState.theme;
  state = newState;
  activeBoardId = boardId;
  offerBoardId = prompt?.offer ? boardId : null;
  saveOffer.hidden = !offerBoardId;
  if (prompt?.message) showStatus(prompt.message);
  crumbs.replaceChildren(...breadcrumb(boardId));
  crumbs.title = crumbs.textContent; // it may be cut off
  backButton.disabled = !frame.canBack;
  forwardButton.disabled = !frame.canForward;
  document.body.classList.toggle('full-screen', frame.fullScreen);
  applySidebar();
  updateActions(frame.card?.boardId);
  showBoardState();
  updateFooter();
  toast.show(state.sidebarCollapsed ? null : state.toast);
  if (state.sidebarCollapsed) menu.close(false); // the rail has no menus
  render();
  // Last, so that a card that has just opened keeps the focus.
  card.show(frame.card ?? null, {
    t,
    board: frame.card ? state.boards[frame.card.boardId] : null,
    // The sidebar shows the toast; collapsed, it has no room for one.
    toast: state.sidebarCollapsed ? state.toast : null,
  });
  if (searchWanted && !state.sidebarCollapsed) focusSearch();
});

// ⌘K, from the menu: once the sidebar is open.
function focusSearch() {
  searchWanted = Boolean(state?.sidebarCollapsed);
  if (searchWanted) return;
  search.focus();
  search.select();
}
window.keeper.onFocusSearch(focusSearch);
document.querySelector('#rail-search').addEventListener('click', () => {
  searchWanted = true;
  window.keeper.setSidebar({ collapsed: false });
});
rail.addEventListener('click', (event) => {
  const button = event.target.closest('.rail-board');
  if (button) window.keeper.openBoard(button.dataset.id);
});

// `[` opens and closes the sidebar, but only from within it and never while typing. On a German
// keyboard it is typed with ⌥5. In the Miro page it is the page's own: this page never sees it.
document.addEventListener('keydown', (event) => {
  if (event.key !== '[' || event.metaKey || event.ctrlKey || event.isComposing || !state) return;
  const target = document.activeElement;
  if (!sidebar.contains(target) || target.matches('input, textarea, select') || target.isContentEditable) return;
  event.preventDefault();
  toggleButton.focus(); // the one control there in both states, so that `[` works again
  window.keeper.setSidebar({ collapsed: !state.sidebarCollapsed });
});

search.addEventListener('input', () => {
  scrolledTo = null;
  selected = 0;
  render();
});
// ↑ ↓ choose a result, Enter opens it, Esc clears the field and brings the tree back.
search.addEventListener('keydown', (event) => {
  if (event.isComposing) return;
  if (event.key === 'Escape') {
    if (search.value) event.preventDefault(); // taken: an open card stays
    search.value = '';
    scrolledTo = null;
    render();
    return;
  }
  if (results.length === 0) return;
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    selected += event.key === 'ArrowDown' ? 1 : -1;
    renderResults();
  } else if (event.key === 'Enter') {
    event.preventDefault();
    window.keeper.openBoard(results[selected].id);
  }
});

// The trees: ↑ ↓ move, → opens a folder or goes into it, ← closes it or goes up, Enter opens.
function treeKey(event) {
  const row = event.target.closest?.('.row');
  if (!row || event.target !== row || event.altKey || event.metaKey || event.ctrlKey) return;
  const items = treeItems();
  const at = items.indexOf(row);
  const { kind, id } = row.dataset;
  const depth = Number(row.dataset.depth);
  const isOpen = row.classList.contains('open');
  const siblingsAfter = [...row.parentElement.children].slice([...row.parentElement.children].indexOf(row) + 1);
  const before = [...row.parentElement.children].slice(0, [...row.parentElement.children].indexOf(row)).reverse();
  switch (event.key) {
    case 'ArrowDown': focusRow(items[at + 1]); break;
    case 'ArrowUp': focusRow(items[at - 1]); break;
    case 'Home': focusRow(items[0]); break;
    case 'End': focusRow(items.at(-1)); break;
    case 'ArrowRight':
      if (kind !== 'folder') break;
      if (!isOpen) window.keeper.toggleFolder(id);
      else if (Number(siblingsAfter[0]?.dataset.depth) > depth) focusRow(siblingsAfter[0]);
      break;
    case 'ArrowLeft':
      if (kind === 'folder' && isOpen) window.keeper.toggleFolder(id);
      else focusRow(before.find((other) => Number(other.dataset.depth) === depth - 1));
      break;
    case 'Enter':
      if (kind === 'folder') window.keeper.toggleFolder(id);
      else window.keeper.openBoard(id);
      break;
    case 'F2':
      if (kind === 'folder' && id !== 'inbox') startEdit({ mode: 'rename', id });
      break;
    // Only in the tree: Recent is a list of what is loaded, not a place to delete from (its menu still
    // can). A held key repeats, which would delete one row after the other.
    case 'Backspace':
    case 'Delete':
      if (event.shiftKey || row.parentElement !== tree || (kind === 'folder' && id === 'inbox')) return;
      if (!event.repeat) removeItem(kind, id, row);
      break;
    case 'F10':
    case 'ContextMenu':
      if (event.key === 'F10' && !event.shiftKey) return;
      openRowMenu(row, null);
      break;
    default:
      return;
  }
  event.preventDefault();
}
tree.addEventListener('keydown', treeKey);
recentList.addEventListener('keydown', treeKey);
for (const container of [tree, recentList]) {
  container.addEventListener('focusin', (event) => {
    const row = event.target.closest('.row');
    if (row && row.getAttribute('role') === 'treeitem') {
      tabStops.set(container, rowKey(row));
      setTabStop(container);
    }
  });
}

function rowClick(event) {
  const row = event.target.closest('.row');
  if (!row || row.classList.contains('draft')) return;
  const more = event.target.closest('.more');
  if (more) {
    openRowMenu(row, more);
    return;
  }
  if (row.dataset.kind === 'folder') window.keeper.toggleFolder(row.dataset.id);
  else window.keeper.openBoard(row.dataset.id);
}
tree.addEventListener('click', rowClick);
recentList.addEventListener('click', rowClick);

// The menus. They live in the sidebar, which they never leave; the rail has none.
const menu = createMenu(sidebar);
let menuTarget = null; // the {kind, id} the row menu is for

// Deletes at once; the toast offers Undo. A row that had the focus hands it to its neighbour.
function removeItem(kind, id, row) {
  if (row?.isConnected && (row === document.activeElement || menuTarget?.id === id)) {
    const rows = [...row.parentElement.querySelectorAll('.row[role="treeitem"]')];
    const at = rows.indexOf(row);
    const depth = Number(row.dataset.depth);
    const after = rows.slice(at + 1).find((other) => Number(other.dataset.depth) <= depth || kind !== 'folder');
    const next = after ?? rows[at - 1];
    focusWanted = next ? rowKey(next) : null;
  }
  window.keeper.remove(kind, id).then((removed) => {
    if (!removed) focusWanted = null;
  });
}

// The folders, in the tree's order, for Move to…: a folder never into itself or below itself.
function moveEntries(item) {
  const current = item.kind === 'folder' ? state.folders[item.id].parentId : state.boards[item.id].folderId;
  const go = (parentId) => () => window.keeper.move(item, parentId, null);
  const entries = item.kind === 'folder'
    ? [{ label: t('context.topLevel'), disabled: current === null, action: go(null) }] : [];
  const folders = Object.values(state.folders);
  const within = (parentId) => folders.filter((folder) => folder.parentId === parentId)
    .sort((a, b) => (a.id === 'inbox') - (b.id === 'inbox') || a.order - b.order);
  (function add(parentId, depth) {
    for (const folder of within(parentId)) {
      if (item.kind === 'folder' && folder.id === item.id) continue;
      entries.push({ label: folderName(t, folder), depth, disabled: folder.id === current, action: go(folder.id) });
      add(folder.id, depth + 1);
    }
  }(null, 0));
  return entries;
}

function rowEntries(item, row) {
  const moveTo = {
    label: t('context.moveTo'),
    keepOpen: true,
    action: () => menu.show(moveEntries(item), undefined, { label: t('context.moveTo') }),
  };
  const remove = {
    label: t('context.delete'), key: t('key.backspace'), shortcut: 'Backspace', danger: true,
    action: () => removeItem(item.kind, item.id, row),
  };
  if (item.kind === 'folder') {
    const rename = {
      label: t('context.rename'), key: t('key.f2'), shortcut: 'F2', action: () => startEdit({ mode: 'rename', id: item.id }),
    };
    const inside = { label: t('context.newFolderInside'), action: () => startNewFolder(item.id) };
    return [rename, inside, moveTo, 'separator', remove];
  }
  // A board's name is Miro's: a new one would be overwritten by the next title, so there is no Rename.
  return [moveTo, { label: t('context.setPassword'), action: () => openCard(item.id) }, 'separator', remove];
}

// `at` is the ⋯ button, a `{x, y}` point, or null for the row's own ⋯ (from the keyboard).
function openRowMenu(row, at) {
  if (state.sidebarCollapsed || row.classList.contains('result')) return;
  const item = { kind: row.dataset.kind === 'folder' ? 'folder' : 'board', id: row.dataset.id };
  if (item.id === 'inbox' || !Object.hasOwn(item.kind === 'folder' ? state.folders : state.boards, item.id)) return;
  menuTarget = item;
  const button = at?.x === undefined ? (at ?? row.querySelector('.more') ?? row) : null;
  row.classList.add('menu-open');
  menu.show(rowEntries(item, row), button ? { rect: button.getBoundingClientRect() } : at, {
    label: row.getAttribute('aria-label'), returnFocus: row,
  });
}

function openAddMenu(at) {
  if (state.sidebarCollapsed) return;
  menuTarget = null;
  menu.show([
    { label: t('folder.new'), action: () => startEdit({ mode: 'folder', parentId: null }) },
    { label: t('add.board'), action: () => startAdd('inbox') },
  ], at ?? { rect: addButton.getBoundingClientRect() }, { label: t('add.menu'), returnFocus: addButton });
}

// The link field goes at the end of the folder, which opens for it.
async function startAdd(folderId) {
  if (!state.expanded.includes(folderId)) await window.keeper.toggleFolder(folderId);
  startEdit({ mode: 'board', folderId });
}

// So does the name field of a new folder inside another.
async function startNewFolder(parentId) {
  if (!state.expanded.includes(parentId)) await window.keeper.toggleFolder(parentId);
  startEdit({ mode: 'folder', parentId });
}

addButton.addEventListener('click', () => openAddMenu(null));

function rowMenu(event) {
  if (event.target.closest('input')) return;
  event.preventDefault();
  const row = event.target.closest('.row');
  const at = { x: event.clientX, y: event.clientY };
  if (!row) openAddMenu(at); // the empty space
  else openRowMenu(row, at);
}
tree.addEventListener('contextmenu', rowMenu);
recentList.addEventListener('contextmenu', (event) => {
  if (event.target.closest('.row')) rowMenu(event);
});
new MutationObserver(() => {
  if (menu.isOpen()) return;
  menuTarget = null;
  for (const row of document.querySelectorAll('.row.menu-open')) row.classList.remove('menu-open');
}).observe(menu.element, { attributes: true, attributeFilter: ['hidden'] });

const toast = createToast(sidebar.querySelector('footer'), {
  undoLabel: () => t('toast.undo'),
  onUndo: () => window.keeper.undo(),
});

const card = createCard(boardArea, {
  keeper: window.keeper,
  // Where the focus goes when a card that had it closes: back to what had it before. A row is found
  // again by its key, as the tree is redrawn meanwhile.
  remember: () => {
    const opener = document.activeElement;
    if (!opener.classList.contains('row')) return () => opener;
    const key = rowKey(opener);
    return () => treeItems().find((row) => rowKey(row) === key);
  },
  fallback: () => (editPassword.disabled ? search : editPassword),
});

// Esc closes the card, unless a field, a menu or a drag has taken it.
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
  card.close();
});

// Dragging rows: the order a drop gives is saved at once.
const treeDrag = createTreeDrag({
  tree,
  area: treeArea,
  sidebar,
  getState: () => state,
  onDrop: (item, parentId, before) => window.keeper.move(item, parentId, before),
  onOpen: (folderId) => {
    if (!state.expanded.includes(folderId)) window.keeper.toggleFolder(folderId);
  },
  onStart: () => menu.close(false),
});
