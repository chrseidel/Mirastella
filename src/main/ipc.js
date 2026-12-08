// Messages between the local UI and the main process.
const { clipboard, ipcMain } = require('electron');
const library = require('../core/library');
const { parseBoardUrl, boardUrl, inviteText } = require('../core/urls');

const NEW_FOLDER = 'New Folder';

// The library as the UI may see it: whether a link or password exists, never its value.
function toUiState(state) {
  const boards = Object.fromEntries(Object.entries(state.boards).map(([id, { link, secret, ...board }]) => (
    [id, { ...board, hasLink: Boolean(link), hasPassword: Boolean(secret) }]
  )));
  return { ...state, boards };
}

// What the sidebar can do to the library. `commit` saves it and tells the UI.
function libraryActions({ win, getState, commit, confirm, popupMenu, isShown, home }) {
  const has = (map, id) => Object.hasOwn(getState()[map], id);
  const changing = (change) => (...args) => {
    change(getState(), ...args);
    commit();
  };

  // Returns the new folder's id; `parentId` null is the root.
  function addFolder(parentId) {
    const state = getState();
    const id = library.addFolder(state, NEW_FOLDER, parentId);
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
      message: `Delete the folder “${getState().folders[id].name}”?`,
      detail: 'Its boards move to the Inbox. Its subfolders are deleted.',
      action: 'Delete',
    });
    if (sure) changing(library.deleteFolder)(id);
  }

  async function removeBoard(id) {
    if (!has('boards', id)) return;
    const sure = await confirm({
      message: `Remove “${getState().boards[id].title}” from Boardkeeper?`,
      detail: 'Its saved link and password are deleted from this app. The board stays in Miro.',
      action: 'Remove',
    });
    if (!sure) return;
    const shown = isShown(id);
    changing(library.removeBoard)(id);
    if (shown) await home(); // the open page would add the board again
  }

  const setFavorite = changing(library.setFavorite);

  const toggleFolder = changing((state, id) => {
    if (!Object.hasOwn(state.folders, id)) return;
    state.expanded = state.expanded.includes(id)
      ? state.expanded.filter((other) => other !== id)
      : [...state.expanded, id];
  });

  const rename = (id) => win.webContents.send('rename', id);
  const newFolderItem = (parentId) => ({ label: NEW_FOLDER, click: () => rename(addFolder(parentId)) });

  // `kind` is 'folder', 'board' or 'root' (the empty space).
  function showMenu(kind, id) {
    if (kind === 'root') return popupMenu([newFolderItem(null)]);
    if (kind === 'folder' && has('folders', id)) {
      const own = id === 'inbox' ? [] : [
        { label: 'Rename', click: () => rename(id) },
        { label: 'Delete', click: () => deleteFolder(id) },
      ];
      return popupMenu([newFolderItem(id), ...own]);
    }
    if (kind === 'board' && has('boards', id)) {
      const { favorite } = getState().boards[id];
      return popupMenu([
        { label: 'Favorite', type: 'checkbox', checked: favorite, click: () => setFavorite(id, !favorite) },
        { label: 'Remove from Boardkeeper', click: () => removeBoard(id) },
      ]);
    }
  }

  return {
    addFolder,
    renameFolder,
    deleteFolder,
    moveFolder: changing(library.moveFolder),
    moveBoard: changing(library.moveBoard),
    removeBoard,
    setFavorite,
    toggleFolder,
    showMenu,
  };
}

// Passwords and invites. A plain password leaves only through `revealPassword` and the clipboard,
// and nothing here logs one or puts one in an error.
function secretActions({ getState, commit, vault }) {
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
    await clipboard.writeText(inviteText(shared ? link : boardUrl(id), password));
    return true;
  }

  async function writePassword(id, text) {
    const board = find(id);
    if (!board) return false;
    const secret = text === null ? null : await vault.seal(text);
    // Without encryption the old password stays. The board may also have been removed meanwhile.
    if ((text !== null && secret === null) || find(id) !== board) return false;
    board.secret = secret;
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

function registerIpc({ openBoard, openLink, overlay, setSidebar, ...context }) {
  const { win, getState, home } = context;
  const uiState = () => toUiState(getState());
  const handlers = {
    getState: uiState, openBoard, openLink, home, overlay, setSidebar,
    ...libraryActions(context), ...secretActions(context),
  };

  for (const [name, handler] of Object.entries(handlers)) {
    ipcMain.handle(`keeper:${name}`, (event, ...args) => {
      if (event.senderFrame !== win.webContents.mainFrame) throw new Error('unknown sender');
      return handler(...args);
    });
  }

  return {
    uiState,
    dispose: () => {
      for (const name of Object.keys(handlers)) ipcMain.removeHandler(`keeper:${name}`);
    },
  };
}

module.exports = { registerIpc };
