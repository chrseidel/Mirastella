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
const dialog = document.querySelector('#password-dialog');
const passwordInput = document.querySelector('#password');
const passwordStatus = document.querySelector('#password-status');
const revealButton = document.querySelector('#reveal-password');
const copyButton = document.querySelector('#copy-password');
const deleteButton = document.querySelector('#delete-password');
const saveButton = document.querySelector('#save-password');
const saveOffer = document.querySelector('#save-offer');
const recentList = document.querySelector('#recent');
const rail = document.querySelector('#rail');
const resultsSection = document.querySelector('#results-section');
const searchHint = document.querySelector('#search-hint');
const boardState = document.querySelector('#board-state');
const languageButton = document.querySelector('#language');
const themeButton = document.querySelector('#theme');
const toggleButton = document.querySelector('#toggle-sidebar');
const darkScheme = window.matchMedia('(prefers-color-scheme: dark)');

const BOARD_DRAG = 'application/x-boardkeeper-board';
const FOLDER_DRAG = 'application/x-boardkeeper-folder';

let state = null;
let language = null; // of the texts on the page
let t = createT('en'); // replaced by the first state
let statusKey = null; // the top bar's message and the dialog's, kept as keys to follow the language
let passwordStatusKey = null;
let activeBoardId = null;
let renamingId = null; // the folder being renamed, or about to be
let scrolledTo = null; // the active board already scrolled into view
let drag = null; // { offset, width, start } while the sidebar's edge is held
// The open password dialog, or null. It names the board, so that nothing goes to the one shown later;
// each opening makes a new object, so that a late answer can tell that its dialog is gone.
let editing = null;
let offerBoardId = null; // the board whose typed password main offers to save; the password stays there
// What main says about the boards in memory: { recent: ids, current first; loading: id|null; unlocked: ids }.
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

function renameInput(folderId) {
  const input = document.createElement('input');
  input.className = 'rename';
  input.value = state.folders[folderId].name;
  input.spellcheck = false;
  let done = false; // removing the input blurs it, which must not save a second time
  function finish(keep) {
    if (done) return;
    done = true;
    renamingId = null;
    const name = input.value.trim();
    if (keep && name && name !== state.folders[folderId]?.name) window.keeper.renameFolder(folderId, name);
    input.remove();
    render();
  }
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return; // Enter ends the composition, not the renaming
    if (event.key === 'Enter') finish(true);
    else if (event.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', (event) => event.stopPropagation());
  return input;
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

// `dropId` is the folder that something dropped on this row moves to.
function rowElement(row, dropId) {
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
  if (dropId) element.dataset.drop = dropId;
  if (row.kind === 'folder') {
    element.classList.toggle('open', row.open);
    element.setAttribute('aria-expanded', row.open);
  }
  const isBoard = row.kind !== 'folder';
  const active = isBoard && row.id === activeBoardId;
  element.classList.toggle('active', active);
  if (active && row.kind !== 'result') element.setAttribute('aria-selected', 'true');

  const renaming = row.kind === 'folder' && row.id === renamingId;
  const lead = span('twisty');
  if (row.kind === 'recent') lead.append(span(row.loading ? 'dot pending' : 'dot'));
  else lead.append(icon(row.kind === 'folder' ? 'chevron' : 'board'));
  let name = renaming ? renameInput(row.id) : labelWithMatch(row.label, row.kind === 'result' ? search.value : '');
  if (row.kind === 'result') {
    const text = span('text');
    text.append(name, span('path', row.path));
    name = text;
  }
  element.append(lead, name, signalsOf(row));
  if (row.loading) element.append(span('loading-bar'));
  element.draggable = !renaming && (row.kind === 'folder' || row.kind === 'board') && row.id !== 'inbox';
  element.title = renaming ? '' : row.label;
  return element;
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
    const element = rowElement(row, null);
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
  recentList.replaceChildren(...recentRows.map((row) => rowElement(row, null)));
  document.body.classList.toggle('no-recent', recentRows.length === 0);
  const elements = rows.filter((row) => row.kind === 'folder' || row.kind === 'board').map((row) => {
    const dropId = row.kind === 'folder' ? row.id : state.boards[row.id].folderId;
    return rowElement(row, dropId);
  });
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
  // Redrawing would throw away what is being typed; the end of renaming redraws.
  if (!state || tree.querySelector('input.rename')) return;
  const focused = document.activeElement?.classList.contains('row') ? rowKey(document.activeElement) : null;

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

  const input = tree.querySelector('input.rename');
  if (input) {
    input.scrollIntoView({ block: 'nearest' });
    input.focus();
    input.select();
  } else if (focused) {
    treeItems().find((row) => rowKey(row) === focused)?.focus();
  }
}

function startRename(folderId) {
  search.value = ''; // search results show no folders
  tree.querySelector('input.rename')?.blur();
  renamingId = folderId;
  render();
}

// A long message is cut off; the tooltip has all of it. `key` null clears it.
function showStatus(key) {
  statusKey = key;
  status.textContent = key ? t(key) : '';
  status.title = status.textContent;
}

function showPasswordStatus(key) {
  passwordStatusKey = key;
  passwordStatus.textContent = key ? t(key) : '';
}

// Puts every text of the page into `next`. The tree and the breadcrumb are redrawn by the caller.
function applyLanguage(next) {
  if (next === language) return;
  language = next;
  t = createT(language);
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
  showPasswordStatus(passwordStatusKey);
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
  window.keeper.overlay(Boolean(editing));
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

// The top bar's buttons and the dialog act on the shown board.
function updateActions() {
  const known = Object.hasOwn(state.boards, activeBoardId);
  copyInvite.disabled = !known;
  editPassword.disabled = !known;
  if (!editing) return;
  if (editing.boardId !== activeBoardId || !known) closeDialog();
  else updateDialog();
}

function updateDialog() {
  const board = state.boards[editing.boardId];
  const { hasPassword } = board;
  document.querySelector('#password-title').textContent = t('password.title', { title: boardTitle(t, board) });
  passwordInput.placeholder = hasPassword ? t('password.saved') : t('password.none');
  for (const button of [revealButton, copyButton, deleteButton]) button.disabled = !hasPassword;
  saveButton.disabled = passwordInput.value === '';
}

function openDialog() {
  editing = { boardId: activeBoardId };
  showStatus(null);
  updateDialog();
  window.keeper.overlay(true); // the Miro view would cover the dialog
  dialog.showModal();
}

// Runs at once on our own closing, and again on the `close` event, which also reports Escape.
function dialogClosed() {
  if (!editing || dialog.open) return;
  editing = null;
  passwordInput.value = '';
  passwordInput.type = 'password';
  showPasswordStatus(null);
  window.keeper.overlay(false);
}

function closeDialog() {
  dialog.close();
  dialogClosed();
}

dialog.addEventListener('close', dialogClosed);
editPassword.addEventListener('click', openDialog);
document.querySelector('#close-password').addEventListener('click', closeDialog);
passwordInput.addEventListener('input', updateDialog);

revealButton.addEventListener('click', async () => {
  const session = editing;
  const password = await window.keeper.revealPassword(session.boardId);
  if (editing !== session) return;
  if (password === null) {
    showPasswordStatus('status.notShown');
    return;
  }
  passwordInput.type = 'text';
  passwordInput.value = password;
  updateDialog();
});

copyButton.addEventListener('click', async () => {
  const session = editing;
  const copied = await window.keeper.copyPassword(session.boardId);
  if (editing !== session) return;
  showPasswordStatus(copied ? 'status.passwordCopied' : 'status.passwordNotCopied');
});

deleteButton.addEventListener('click', async () => {
  const session = editing;
  const deleted = await window.keeper.setPassword(session.boardId, null);
  if (editing === session && deleted) closeDialog(); // Cancel leaves the dialog open
});

dialog.querySelector('form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const session = editing;
  if (!session || passwordInput.value === '') return;
  const saved = await window.keeper.setPassword(session.boardId, passwordInput.value);
  if (editing !== session) return;
  if (saved) closeDialog();
  else showPasswordStatus('status.notSaved');
});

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
// `frame` is what surrounds the boards: `{canBack, canForward, fullScreen}`.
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
  updateActions();
  showBoardState();
  updateFooter();
  render();
  if (searchWanted && !state.sidebarCollapsed) focusSearch();
});
window.keeper.onRename(startRename);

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

document.querySelector('#new-folder').addEventListener('click', async () => {
  startRename(await window.keeper.addFolder(null));
});

function rowClick(event) {
  const row = event.target.closest('.row');
  if (!row) return;
  if (row.dataset.kind === 'folder') window.keeper.toggleFolder(row.dataset.id);
  else window.keeper.openBoard(row.dataset.id);
}
tree.addEventListener('click', rowClick);
recentList.addEventListener('click', rowClick);

function rowMenu(event) {
  if (event.target.closest('input')) return;
  event.preventDefault();
  const row = event.target.closest('.row');
  if (!row) window.keeper.showMenu('root', null);
  else window.keeper.showMenu(row.dataset.kind === 'folder' ? 'folder' : 'board', row.dataset.id);
}
tree.addEventListener('contextmenu', rowMenu);
recentList.addEventListener('contextmenu', (event) => {
  if (event.target.closest('.row')) rowMenu(event);
});

tree.addEventListener('dragstart', (event) => {
  const { kind, id } = event.target.dataset;
  event.dataTransfer.setData(kind === 'folder' ? FOLDER_DRAG : BOARD_DRAG, id);
  event.dataTransfer.effectAllowed = 'move';
});

// Where a drop at this point would go, or null if it would do nothing.
function dropTarget(event) {
  const { types } = event.dataTransfer;
  const folder = types.includes(FOLDER_DRAG);
  if (!folder && !types.includes(BOARD_DRAG)) return null;
  const row = event.target.closest('.row');
  // The empty space is the root, which holds folders only.
  if (!row) return folder && search.value.trim() === '' ? { folderId: null, element: tree } : null;
  const folderId = row.dataset.drop;
  if (!folderId) return null;
  return { folderId, element: tree.querySelector(`.folder[data-id="${CSS.escape(folderId)}"]`) };
}

function markDrop(element) {
  for (const marked of document.querySelectorAll('.drop')) marked.classList.remove('drop');
  element?.classList.add('drop');
}

tree.addEventListener('dragover', (event) => {
  const target = dropTarget(event);
  markDrop(target?.element);
  if (target) event.preventDefault();
});
tree.addEventListener('dragleave', (event) => {
  if (!tree.contains(event.relatedTarget)) markDrop(null);
});
tree.addEventListener('dragend', () => markDrop(null));
tree.addEventListener('drop', (event) => {
  const target = dropTarget(event);
  markDrop(null);
  if (!target) return;
  event.preventDefault();
  const folderId = event.dataTransfer.getData(FOLDER_DRAG);
  if (folderId) window.keeper.moveFolder(folderId, target.folderId);
  else window.keeper.moveBoard(event.dataTransfer.getData(BOARD_DRAG), target.folderId);
});
