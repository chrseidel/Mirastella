// Messages between the local UI and the main process.
const { ipcMain } = require('electron');
const library = require('../core/library');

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

function registerIpc({ openBoard, openLink, overlay, ...context }) {
  const { win, getState, home } = context;
  const uiState = () => toUiState(getState());
  const handlers = { getState: uiState, openBoard, openLink, home, overlay, ...libraryActions(context) };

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
