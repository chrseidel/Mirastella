// Messages between the local UI and the main process.
const { clipboard, ipcMain } = require('electron');
const library = require('../core/library');
const { parseBoardUrl, boardUrl, inviteText } = require('../core/urls');
const { boardTitle } = require('../core/i18n');

const MIRO_ORIGIN = 'https://miro.com';
const PROMPT_CHANNEL = 'miro:prompt';
const PROMPT_KINDS = new Set(['shown', 'typed', 'ready']);
const MAX_TYPED = 1024; // longer is no password

// The library as the UI may see it: whether a link or password exists, never its value.
// `language` is the one in use, also while the library names none. `toast` is `{text, undo: true}` or null.
function toUiState(state, language, toast = null) {
  const boards = Object.fromEntries(Object.entries(state.boards).map(([id, { link, secret, ...board }]) => (
    [id, { ...board, hasLink: Boolean(link), hasPassword: Boolean(secret) }]
  )));
  return { ...state, boards, language, toast };
}

const TOAST_MS = 6000; // how long a deletion can be undone

// What the sidebar can do to the library. `commit` saves it and tells the UI; `notify` only tells.
function libraryActions({ getState, commit, notify, dropBoard, t }) {
  const has = (map, id) => typeof id === 'string' && Object.hasOwn(getState()[map], id);
  // The deletions made while the toast shows, oldest first: what `library.restore` takes for each,
  // and the toast's timer. Each new one joins them and starts the six seconds again; Undo restores
  // them all, so that a held or repeated delete loses nothing.
  let undoing = null;

  function forget() {
    clearTimeout(undoing?.timer);
    undoing = null;
  }

  // Returns the new folder's id, or null for a blank name. `parentId` null (or unknown) is the root.
  function addFolder(parentId, name = t('folder.new')) {
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (!trimmed) return null;
    const state = getState();
    const id = library.addFolder(state, trimmed, parentId ?? null);
    state.expanded = [...new Set([...state.expanded, ...library.folderPath(state, state.folders[id].parentId)])];
    commit();
    return id;
  }

  function renameFolder(id, name) {
    const trimmed = typeof name === 'string' ? name.trim() : '';
    if (!trimmed) return;
    library.renameFolder(getState(), id, trimmed);
    commit();
  }

  // `item` is `{kind, id}`; see `library.move`. False when it cannot go there.
  function move(item, parentId, before = null) {
    const moved = library.move(getState(), item, parentId, before);
    if (moved) commit();
    return moved;
  }

  // Puts a deletion on the toast; the caller commits.
  function offerUndo(value) {
    const undos = [...(undoing?.undos ?? []), value];
    forget();
    const timer = setTimeout(() => {
      undoing = null;
      notify();
    }, TOAST_MS);
    undoing = { undos, timer };
  }

  // Deletes at once; the toast offers Undo for six seconds. A folder's boards go to the Inbox.
  // False when there is nothing to delete (the Inbox cannot be).
  async function remove(kind, id) {
    const state = getState();
    let undo = null;
    if (kind === 'folder' && id !== 'inbox' && has('folders', id)) undo = library.deleteFolder(state, id);
    if (kind === 'board' && has('boards', id)) undo = library.removeBoard(state, id);
    if (!undo) return false;
    offerUndo(undo);
    commit();
    if (kind === 'board') await dropBoard(id); // its page would add the board again
    return true;
  }

  // Restores everything the shown toast counts, newest first, passwords included. False when there is
  // no toast.
  function undo() {
    if (!undoing) return false;
    const { undos } = undoing;
    forget();
    for (const value of [...undos].reverse()) library.restore(getState(), value);
    commit();
    return true;
  }

  // Its text follows the language; a name is as it was deleted.
  function toast() {
    if (!undoing) return null;
    const { undos } = undoing;
    if (undos.length > 1) return { text: t('toast.deletedMany', { count: undos.length }), undo: true };
    const [value] = undos;
    if (value.kind === 'password') return { text: t('toast.passwordDeleted', { name: boardTitle(t, value) }), undo: true };
    const name = value.kind === 'folder' ? value.folders[0].name : boardTitle(t, value.board);
    return { text: t('toast.deleted', { name }), undo: true };
  }

  const toggleFolder = (id) => {
    const state = getState();
    if (!has('folders', id)) return;
    state.expanded = state.expanded.includes(id)
      ? state.expanded.filter((other) => other !== id)
      : [...state.expanded, id];
    commit();
  };

  return { addFolder, renameFolder, move, remove, undo, toggleFolder, toast, offerUndo, dispose: forget };
}

// Passwords and invites. A plain password leaves only through `revealPassword` and the clipboard,
// and nothing here logs one or puts one in an error.
function secretActions({ getState, commit, vault, offerUndo, t }) {
  const find = (id) => (Object.hasOwn(getState().boards, id) ? getState().boards[id] : null);
  let writing = Promise.resolve();

  async function revealPassword(id) {
    const secret = find(id)?.secret;
    return secret ? vault.open(secret) : null;
  }

  // False when there is no password or it cannot be decrypted.
  async function copyPassword(id) {
    const password = await revealPassword(id);
    if (password === null) return false;
    await clipboard.writeText(password);
    return true;
  }

  // False rather than an invite that lacks the saved link or password.
  async function copyInvite(id) {
    const board = find(id);
    if (!board) return false;
    const link = board.link ? await vault.open(board.link) : null;
    const password = board.secret ? await vault.open(board.secret) : null;
    if ((board.link && link === null) || (board.secret && password === null)) return false;
    const shared = parseBoardUrl(link)?.boardId === id;
    await clipboard.writeText(inviteText(shared ? link : boardUrl(id), password, t));
    return true;
  }

  async function writePassword(id, text) {
    const board = find(id);
    if (!board) return false;
    if (text === null) {
      // Deleted at once; the toast offers Undo.
      const undo = library.removePassword(getState(), id);
      if (!undo) return false;
      offerUndo(undo);
    } else {
      const secret = await vault.seal(text);
      // Without encryption the old password stays. The board may also have been removed meanwhile.
      if (secret === null || find(id) !== board) return false;
      board.secret = secret;
      board.protected = true;
    }
    commit();
    return true;
  }

  // `text` null deletes the password; false means nothing was changed.
  // Sealing takes a while: one chain keeps a later change from being overtaken.
  function setPassword(id, text) {
    if (text !== null && (typeof text !== 'string' || text === '')) return false;
    const done = writing.then(() => writePassword(id, text));
    writing = done.catch(() => {});
    return done;
  }

  return { revealPassword, copyPassword, copyInvite, setPassword };
}

// What the Miro preload reports about a board's password prompt. Only a view's own top frame on
// https://miro.com is heard, and the board is the one that frame shows, never one the message names.
// `onPrompt(contents, boardId, kind, value)`; `value` is the typed text, for `typed` only.
function promptListener({ isView, onPrompt }) {
  return (event, kind, value) => {
    const contents = event.sender;
    const frame = event.senderFrame;
    if (!isView(contents) || !frame || frame !== contents.mainFrame || frame.origin !== MIRO_ORIGIN) return;
    const boardId = parseBoardUrl(frame.url)?.boardId;
    if (!boardId || !PROMPT_KINDS.has(kind)) return;
    if (kind === 'typed' && (typeof value !== 'string' || value.length > MAX_TYPED)) return;
    onPrompt(contents, boardId, kind, kind === 'typed' ? value : undefined);
  };
}

function registerIpc({
  openBoard, openLink, addBoard, clipboardLink, back, forward, overlay, openCard, closeCard, setSidebar, setLanguage, setTheme,
  getLanguage, answerOffer, unlock, showMiroPrompt, signIn, skipSignIn, isView, onPrompt, ...context
}) {
  const { win, getState, home } = context;
  const { toast, offerUndo, dispose: forgetUndo, ...organise } = libraryActions(context);
  const uiState = () => toUiState(getState(), getLanguage(), toast());
  const secrets = secretActions({ ...context, offerUndo });
  const handlers = {
    getState: uiState, openBoard, openLink, addBoard, clipboardLink, home, back, forward, overlay, setSidebar, setLanguage, setTheme,
    answerOffer, openCard, closeCard, unlock, showMiroPrompt, signIn, skipSignIn,
    ...organise,
    revealPassword: secrets.revealPassword,
    copyPassword: secrets.copyPassword,
    copyInvite: secrets.copyInvite,
    setPassword: secrets.setPassword,
  };

  for (const [name, handler] of Object.entries(handlers)) {
    ipcMain.handle(`keeper:${name}`, (event, ...args) => {
      if (event.senderFrame !== win.webContents.mainFrame) throw new Error('unknown sender');
      return handler(...args);
    });
  }

  const prompt = promptListener({ isView, onPrompt });
  ipcMain.on(PROMPT_CHANNEL, prompt);

  return {
    uiState,
    setPassword: secrets.setPassword,
    dispose: () => {
      forgetUndo();
      for (const name of Object.keys(handlers)) ipcMain.removeHandler(`keeper:${name}`);
      ipcMain.removeListener(PROMPT_CHANNEL, prompt);
    },
  };
}

module.exports = { registerIpc };
