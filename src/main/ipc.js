// Messages between the local UI and the main process.
const { ipcMain } = require('electron');

// The library as the UI may see it: whether a link or password exists, never its value.
function toUiState(state) {
  const boards = Object.fromEntries(Object.entries(state.boards).map(([id, { link, secret, ...board }]) => (
    [id, { ...board, hasLink: Boolean(link), hasPassword: Boolean(secret) }]
  )));
  return { ...state, boards };
}

function registerIpc({ win, getState, openBoard, openLink, home, overlay }) {
  const uiState = () => toUiState(getState());
  const handlers = { getState: uiState, openBoard, openLink, home, overlay };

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
