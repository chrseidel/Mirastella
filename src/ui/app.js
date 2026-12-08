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

// `dropId` is the folder that something dropped on this row moves to.
function rowElement(row, dropId) {
  const element = document.createElement('div');
  element.className = row.kind === 'heading' ? 'row heading' : `row ${row.kind}`;
  element.dataset.kind = row.kind;
  element.dataset.depth = row.depth;
  element.style.setProperty('--depth', row.depth);
  if (row.id !== null) element.dataset.id = row.id;
  if (dropId) element.dataset.drop = dropId;
  if (row.kind === 'folder') {
    element.classList.toggle('open', row.open);
    element.setAttribute('aria-expanded', row.open);
  }

  const renaming = row.kind === 'folder' && row.id === renamingId;
  const twisty = span('twisty');
  if (row.kind !== 'heading') twisty.append(icon(row.kind === 'folder' ? 'chevron' : 'board'));
  element.append(twisty, renaming ? renameInput(row.id) : span('label', row.label));
  if (row.count) element.append(span('count', row.count));
  if (row.kind === 'board' && state.boards[row.id].hasPassword) {
    const key = span('key');
    key.title = t('tree.passwordSaved');
    key.append(icon('lock'));
    element.append(key);
  }
  if (row.kind !== 'heading') {
    element.draggable = !renaming && row.id !== 'inbox';
    element.title = renaming ? '' : row.label;
  }
  return element;
}

function render() {
  // Redrawing would throw away what is being typed; the end of renaming redraws.
  if (!state || tree.querySelector('input.rename')) return;

  const searching = search.value.trim() !== '';
  document.body.classList.toggle('searching', searching);
  const rows = treeRows(state, search.value, t);
  // A favorite appears twice: highlight its place in the tree, which comes last.
  const activeIndex = rows.findLastIndex((row) => row.kind === 'board' && row.id === activeBoardId);

  let inFavorites = false;
  const elements = rows.map((row, index) => {
    const endsFavorites = inFavorites && row.kind === 'folder';
    if (row.kind === 'heading') inFavorites = true;
    if (row.kind === 'folder') inFavorites = false;
    let dropId = null;
    if (!searching && !inFavorites) dropId = row.kind === 'folder' ? row.id : state.boards[row.id].folderId;
    const element = rowElement(row, dropId);
    element.classList.toggle('active', index === activeIndex);
    element.classList.toggle('after-favorites', endsFavorites);
    return element;
  });
  tree.replaceChildren(...elements);

  const input = tree.querySelector('input.rename');
  if (input) {
    input.scrollIntoView({ block: 'nearest' });
    input.focus();
    input.select();
  }
  if (activeIndex === -1) {
    scrolledTo = null;
  } else if (scrolledTo !== activeBoardId) {
    scrolledTo = activeBoardId;
    elements[activeIndex].scrollIntoView({ block: 'nearest' });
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
document.querySelector('#toggle-sidebar').addEventListener('click', () => {
  window.keeper.setSidebar({ collapsed: !state?.sidebarCollapsed });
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
  render();
});
window.keeper.onRename(startRename);

search.addEventListener('input', () => {
  scrolledTo = null;
  render();
});
search.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  search.value = '';
  scrolledTo = null;
  render();
});

document.querySelector('#new-folder').addEventListener('click', async () => {
  startRename(await window.keeper.addFolder(null));
});

tree.addEventListener('click', (event) => {
  const row = event.target.closest('.row');
  if (row?.dataset.kind === 'board') window.keeper.openBoard(row.dataset.id);
  if (row?.dataset.kind === 'folder') window.keeper.toggleFolder(row.dataset.id);
});

tree.addEventListener('contextmenu', (event) => {
  if (event.target.closest('input')) return;
  event.preventDefault();
  const row = event.target.closest('.row');
  if (!row) window.keeper.showMenu('root', null);
  else if (row.dataset.kind !== 'heading') window.keeper.showMenu(row.dataset.kind, row.dataset.id);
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
