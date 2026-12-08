// The window, the menu and the lifecycle. `createApp` is also what the e2e tests start.
// Share links are secrets: nothing here logs a URL or puts one in an error.
const path = require('node:path');
const { app, BrowserWindow, Menu, clipboard, safeStorage: systemSafeStorage, shell } = require('electron');
const { parseBoardUrl, boardUrl, cleanTitle } = require('../core/urls');
const { recordBoard } = require('../core/library');
const store = require('../core/store');
const { createVault } = require('../core/vault');
const { createMiroView } = require('./miro-view');
const { registerIpc } = require('./ipc');

const HOME = 'https://miro.com/app/';
const SIDEBAR_WIDTH = 280;
const HEADER_HEIGHT = 36;
const FOOTER_HEIGHT = 48;

// Call once Electron is ready.
function createApp({ userDataDir, partition, handleHttps, show = true, safeStorage = systemSafeStorage }) {
  const file = path.join(userDataDir, 'library.json');
  const state = store.load(file);
  const vault = createVault(safeStorage);
  let activeBoardId = null;
  let request = 0; // counts requests to show something, so that a slow one cannot override a later one
  let pasted = null; // the link last asked for, in case a redirect drops its share_link_id
  let sealing = Promise.resolve();

  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 700,
    minHeight: 400,
    show,
    title: 'Boardkeeper',
    webPreferences: {
      preload: path.join(__dirname, '../preload/ui.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  // A dropped link must not replace the local UI: the new page would get window.keeper.
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  const view = createMiroView({ partition, handleHttps, show, onPage: track });
  win.contentView.addChildView(view);

  function layout() {
    const [width, height] = win.getContentSize();
    view.setBounds({
      x: SIDEBAR_WIDTH,
      y: HEADER_HEIGHT,
      width: Math.max(0, width - SIDEBAR_WIDTH),
      height: Math.max(0, height - HEADER_HEIGHT - FOOTER_HEIGHT),
    });
  }
  win.on('resize', layout);
  layout();

  function notify() {
    if (!win.isDestroyed()) win.webContents.send('state', ipc.uiState(), activeBoardId);
  }

  // The vault answers later; one chain keeps the links in the order they were seen.
  function keepLink(boardId, link) {
    sealing = sealing.then(async () => {
      const sealed = await vault.seal(link);
      if (!sealed || !Object.hasOwn(state.boards, boardId)) return;
      recordBoard(state, { id: boardId, link: sealed });
      store.save(file, state);
      notify();
    }).catch(() => console.error('Boardkeeper: could not save a board link'));
  }

  // `title` is null after a navigation, when the page still carries the previous one.
  function track(url, title) {
    const parsed = parseBoardUrl(url);
    activeBoardId = parsed?.boardId ?? null;
    if (parsed) {
      const { boardId } = parsed;
      recordBoard(state, { id: boardId, title: title && cleanTitle(title) });
      state.lastBoardId = boardId;
      let { shareLink } = parsed;
      if (pasted?.boardId === boardId) {
        shareLink ??= pasted.shareLink;
        pasted = null;
      }
      if (shareLink) keepLink(boardId, shareLink);
      store.save(file, state);
    }
    notify();
  }

  // The rejection names the URL, and a newer navigation causes one too, so it is dropped.
  const load = (url) => view.webContents.loadURL(url).catch(() => {});

  async function openBoard(boardId) {
    if (!Object.hasOwn(state.boards, boardId)) return;
    const turn = ++request;
    const { link } = state.boards[boardId];
    const shared = link ? await vault.open(link) : null;
    if (turn !== request) return;
    pasted = null;
    await load(parseBoardUrl(shared)?.boardId === boardId ? shared : boardUrl(boardId));
  }

  // False when the text is not a link to a Miro board.
  async function openLink(url) {
    const link = typeof url === 'string' ? url.trim() : '';
    const parsed = parseBoardUrl(link);
    if (!parsed) return false;
    request += 1;
    pasted = parsed;
    await load(link);
    await sealing;
    return true;
  }

  async function home() {
    request += 1;
    pasted = null;
    await load(HOME);
  }

  const ipc = registerIpc({
    win,
    getState: () => state,
    openBoard,
    openLink,
    home,
    overlay: (on) => view.setVisible(!on),
  });

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    { role: 'editMenu' },
    {
      label: 'Board',
      submenu: [
        {
          label: 'Open Link from Clipboard',
          accelerator: 'CmdOrCtrl+L',
          click: async () => {
            if (!(await openLink(await clipboard.readText()))) shell.beep();
          },
        },
        { label: 'Miro Home', accelerator: 'Shift+CmdOrCtrl+H', click: home },
      ],
    },
    { role: 'windowMenu' },
  ]));

  win.webContents.on('did-finish-load', notify);
  win.on('closed', () => {
    ipc.dispose();
    view.webContents.close();
  });
  win.loadFile(path.join(__dirname, '../ui/index.html'));

  if (Object.hasOwn(state.boards, state.lastBoardId)) openBoard(state.lastBoardId);
  else home();

  return { win, view, getState: () => structuredClone(state), openBoard, openLink };
}

function start() {
  // Two instances would overwrite each other's library.
  if (!app.requestSingleInstanceLock()) return app.quit();
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    const { win } = createApp({ userDataDir: app.getPath('userData'), partition: 'persist:boardkeeper' });
    app.on('second-instance', () => {
      if (win.isMinimized()) win.restore();
      win.focus();
    });
  });
}

module.exports = { createApp };

// Electron's own loader is `require.main`, so the app directory says whether we are the app.
// The e2e tests run from their own directory and only take `createApp`.
if (path.resolve(app.getAppPath()) === path.resolve(__dirname, '../..')) start();
