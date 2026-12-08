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
// `language` is the one in use, also while the library names none.
function toUiState(state, language) {
  const boards = Object.fromEntries(Object.entries(state.boards).map(([id, { link, secret, ...board }]) => (
    [id, { ...board, hasLink: Boolean(link), hasPassword: Boolean(secret) }]
  )));
  return { ...state, boards, language };
}

// What the sidebar can do to the library. `commit` saves it and tells the UI.
function libraryActions({ win, getState, commit, confirm, popupMenu, dropBoard, t }) {
  const has = (map, id) => Object.hasOwn(getState()[map], id);
  const changing = (change) => (...args) => {
    change(getState(), ...args);
    commit();
  };

  // Returns the new folder's id; `parentId` null is the root.
  function addFolder(parentId) {
    const state = getState();
    const id = library.addFolder(state, t('folder.new'), parentId);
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

  async function deleteFolder(id) {
    if (id === 'inbox' || !has('folders', id)) return;
    const sure = await confirm({
      message: t('confirm.deleteFolder', { name: getState().folders[id].name }),
      detail: t('confirm.deleteFolder.detail'),
      action: t('button.delete'),
    });
    if (sure) changing(library.deleteFolder)(id);
  }

  async function removeBoard(id) {
    if (!has('boards', id)) return;
    const sure = await confirm({
      message: t('confirm.removeBoard', { title: boardTitle(t, getState().boards[id]) }),
      detail: t('confirm.removeBoard.detail'),
      action: t('button.remove'),
    });
    if (!sure) return;
    changing(library.removeBoard)(id);
    await dropBoard(id); // its page would add the board again
  }

  const setFavorite = changing(library.setFavorite);

  // To the end of another folder. A drop on the folder it is already in changes nothing.
  const moveInto = (kind, map, parentKey) => changing((state, id, parentId) => {
    if (Object.hasOwn(state[map], id) && state[map][id][parentKey] === parentId) return;
    library.move(state, { kind, id }, parentId, null);
  });

  const toggleFolder = changing((state, id) => {
    if (!Object.hasOwn(state.folders, id)) return;
    state.expanded = state.expanded.includes(id)
      ? state.expanded.filter((other) => other !== id)
      : [...state.expanded, id];
  });

  const rename = (id) => win.webContents.send('rename', id);
  const newFolderItem = (parentId) => ({ label: t('folder.new'), click: () => rename(addFolder(parentId)) });

  // `kind` is 'folder', 'board' or 'root' (the empty space).
  function showMenu(kind, id) {
    if (kind === 'root') return popupMenu([newFolderItem(null)]);
    if (kind === 'folder' && has('folders', id)) {
      const own = id === 'inbox' ? [] : [
        { label: t('context.rename'), click: () => rename(id) },
        { label: t('button.delete'), click: () => deleteFolder(id) },
      ];
      return popupMenu([newFolderItem(id), ...own]);
    }
    if (kind === 'board' && has('boards', id)) {
      const { favorite } = getState().boards[id];
      return popupMenu([
        { label: t('context.favorite'), type: 'checkbox', checked: favorite, click: () => setFavorite(id, !favorite) },
        { label: t('context.remove'), click: () => removeBoard(id) },
      ]);
    }
  }

  return {
    addFolder,
    renameFolder,
    deleteFolder,
    moveFolder: moveInto('folder', 'folders', 'parentId'),
    moveBoard: moveInto('board', 'boards', 'folderId'),
    removeBoard,
    setFavorite,
    toggleFolder,
    showMenu,
  };
}

// Passwords and invites. A plain password leaves only through `revealPassword` and the clipboard,
// and nothing here logs one or puts one in an error.
function secretActions({ getState, commit, vault, confirm, t }) {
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
    const secret = text === null ? null : await vault.seal(text);
    // Without encryption the old password stays. The board may also have been removed meanwhile.
    if ((text !== null && secret === null) || find(id) !== board) return false;
    board.secret = secret;
    if (secret) board.protected = true;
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

  // What the UI calls: deleting a saved password is asked first, with Cancel the default.
  async function changePassword(id, text) {
    if (text === null) {
      const board = find(id);
      if (!board) return false;
      const sure = await confirm({
        message: t('confirm.deletePassword', { title: boardTitle(t, board) }),
        detail: t('confirm.deletePassword.detail'),
        action: t('button.delete'),
      });
      if (!sure) return false;
    }
    return setPassword(id, text);
  }

  return { revealPassword, copyPassword, copyInvite, setPassword, changePassword };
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
  openBoard, openLink, back, forward, overlay, setSidebar, setLanguage, setTheme, getLanguage, answerOffer, isView,
  onPrompt, ...context
}) {
  const { win, getState, home } = context;
  const uiState = () => toUiState(getState(), getLanguage());
  const secrets = secretActions(context);
  const handlers = {
    getState: uiState, openBoard, openLink, home, back, forward, overlay, setSidebar, setLanguage, setTheme, answerOffer,
    ...libraryActions(context),
    revealPassword: secrets.revealPassword,
    copyPassword: secrets.copyPassword,
    copyInvite: secrets.copyInvite,
    setPassword: secrets.changePassword,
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
      for (const name of Object.keys(handlers)) ipcMain.removeHandler(`keeper:${name}`);
      ipcMain.removeListener(PROMPT_CHANNEL, prompt);
    },
  };
}

module.exports = { registerIpc };
