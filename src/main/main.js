// The window, the menu and the lifecycle. `createApp` is also what the e2e tests start.
// Share links are secrets: nothing here logs a URL or puts one in an error.
const fs = require('node:fs');
const path = require('node:path');
const {
  app, BrowserWindow, Menu, clipboard, dialog, safeStorage: systemSafeStorage, shell,
} = require('electron');
const { parseBoardUrl, boardUrl, cleanTitle } = require('../core/urls');
const { recordBoard, revealBoard, addFolder, setSidebar } = require('../core/library');
const store = require('../core/store');
const { createVault } = require('../core/vault');
const { readOfficial } = require('../core/importer');
const { createMiroView } = require('./miro-view');
const { registerIpc } = require('./ipc');

const HOME = 'https://miro.com/app/';
const HEADER_HEIGHT = 36; // matches the top bar in src/ui/style.css

// Unless the action is harmless, Return is Cancel, so that a stray key press destroys nothing.
async function askUser(win, { message, detail, action, harmless = false }) {
  const { response } = await dialog.showMessageBox(win, {
    type: harmless ? 'question' : 'warning',
    message,
    detail,
    buttons: [action, 'Cancel'],
    defaultId: harmless ? 0 : 1,
    cancelId: 1,
  });
  return response === 0;
}

// The official app's file is only ever read. Without a usable one there is nothing to import.
function readSettings(file) {
  if (!file) return [];
  try {
    return readOfficial(fs.readFileSync(file, 'utf8'));
  } catch {
    return [];
  }
}

const showContextMenu = (template, win) => Menu.buildFromTemplate(template).popup({ window: win });

// Call once Electron is ready. The e2e tests replace `confirm` and `popupMenu`, which are native.
function createApp({
  userDataDir, partition, handleHttps, show = true, safeStorage = systemSafeStorage,
  confirm, popupMenu = showContextMenu, officialSettings,
}) {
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
    minWidth: 760, // leaves room for the top bar beside the widest sidebar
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
    if (win.isDestroyed()) return;
    const [width, height] = win.getContentSize();
    const x = state.sidebarCollapsed ? 0 : state.sidebarWidth;
    view.setBounds({
      x,
      y: HEADER_HEIGHT,
      width: Math.max(0, width - x),
      height: Math.max(0, height - HEADER_HEIGHT),
    });
  }
  win.on('resize', layout);
  layout();

  function notify() {
    if (!win.isDestroyed()) win.webContents.send('state', ipc.uiState(), activeBoardId);
  }

  function commit() {
    store.save(file, state);
    notify();
  }

  // The vault answers later; one chain keeps the links in the order they were seen.
  function keepLink(boardId, link) {
    sealing = sealing.then(async () => {
      const sealed = await vault.seal(link);
      if (!sealed || !Object.hasOwn(state.boards, boardId)) return;
      recordBoard(state, { id: boardId, link: sealed });
      commit();
    }).catch(() => console.error('Boardkeeper: could not save a board link'));
  }

  // `title` is null after a navigation, when the page still carries the previous one.
  function track(url, title) {
    const parsed = parseBoardUrl(url);
    // A title alone never adds a board: the page of a removed one may still be closing.
    if (parsed && title !== null && !Object.hasOwn(state.boards, parsed.boardId)) return;
    const switched = parsed?.boardId !== activeBoardId;
    activeBoardId = parsed?.boardId ?? null;
    if (parsed) {
      const { boardId } = parsed;
      recordBoard(state, { id: boardId, title: title && cleanTitle(title) });
      state.lastBoardId = boardId;
      let { shareLink } = parsed;
      const asked = pasted?.boardId === boardId;
      // Only on arrival, so that a folder closed by hand stays closed while the board is shown.
      if (switched || asked) revealBoard(state, boardId);
      if (asked) {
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

  function changeSidebar(change) {
    setSidebar(state, change);
    layout();
    commit();
  }

  const ask = confirm ?? ((question) => askUser(win, question));

  // Offers the official app's saved boards, once. Boards already known are left alone.
  async function offerImport() {
    if (state.importOffered) return;
    const entries = readSettings(officialSettings);
    if (entries.length === 0) return;
    const unknown = () => entries.filter(({ id }) => !Object.hasOwn(state.boards, id));
    const count = unknown().length;
    const yes = count > 0 && await ask({
      message: `Import ${count} ${count === 1 ? 'board' : 'boards'} from the Miro app?`,
      detail: 'They are added to a folder named “Imported”. The Miro app is not changed.',
      action: 'Import',
      harmless: true,
    });
    // Only share links are worth keeping; without encryption they are not kept.
    const links = new Map();
    for (const { id, url } of yes ? unknown() : []) {
      const shareLink = parseBoardUrl(url)?.shareLink;
      if (shareLink) links.set(id, await vault.seal(shareLink));
    }
    // Asked again: a board may have been opened in the meantime.
    const added = yes ? unknown() : [];
    if (added.length > 0) {
      const folderId = addFolder(state, 'Imported');
      for (const { id, title } of added) recordBoard(state, { id, title, link: links.get(id), folderId });
    }
    state.importOffered = true;
    commit();
  }

  const ipc = registerIpc({
    win,
    getState: () => state,
    openBoard,
    openLink,
    home,
    setSidebar: changeSidebar,
    overlay: (on) => view.setVisible(!on),
    commit,
    vault,
    confirm: ask,
    popupMenu: (template) => popupMenu(template, win),
    isShown: (boardId) => parseBoardUrl(view.webContents.getURL())?.boardId === boardId,
  });

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [{
        label: 'Toggle Sidebar',
        accelerator: 'Shift+CmdOrCtrl+B', // plain ⌘B is bold in Miro
        click: () => changeSidebar({ collapsed: !state.sidebarCollapsed }),
      }],
    },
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

  // The error could quote a link, so it is dropped.
  const imported = offerImport().catch(() => console.error('Boardkeeper: could not import boards'));

  return { win, view, getState: () => structuredClone(state), openBoard, openLink, imported };
}

function start() {
  // Two instances would overwrite each other's library.
  if (!app.requestSingleInstanceLock()) return app.quit();
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => {
    const { win } = createApp({
      userDataDir: app.getPath('userData'),
      partition: 'persist:boardkeeper',
      officialSettings: path.join(app.getPath('appData'), 'RealtimeBoard', 'settings.json'),
    });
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
