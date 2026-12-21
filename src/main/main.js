// The window, the menu and the lifecycle. `createApp` is also what the e2e tests start.
// Share links are secrets: nothing here logs a URL or puts one in an error.
const fs = require('node:fs');
const path = require('node:path');
const {
  app, BrowserWindow, clipboard, dialog, nativeTheme, net, safeStorage: systemSafeStorage, shell,
} = require('electron');
const { parseBoardUrl, boardUrl, cleanTitle, isMiroOrigin } = require('../core/urls');
const {
  MIN_SIDEBAR, MAX_SIDEBAR, recordBoard, revealBoard, addFolder, setSidebar, setLanguage, setTheme,
} = require('../core/library');
const { createT, defaultLanguage } = require('../core/i18n');
const store = require('../core/store');
const { createVault } = require('../core/vault');
const { readOfficial } = require('../core/importer');
const { createPromptFlow } = require('../core/prompt-flow');
const { createHistory } = require('../core/history');
const { miroSession, createMiroView } = require('./miro-view');
const { createViewPool } = require('./view-pool');
const { registerIpc } = require('./ipc');
const { setApplicationMenu } = require('./menu');
const { isSquirrelEvent } = require('./squirrel');

const HOME = 'https://miro.com/app/';
const LOGIN = 'https://miro.com/login/';
// Where Miro sends a guest who asks for its app.
const GUEST_PATHS = /^\/(signup|login)(\/|$)/;
const SIGN_IN_CHECK_MS = 5000;
const HOME_KEY = Symbol('Miro home'); // the pool's key for every page that is no board
const MAX_LOADED = 5; // boards; Miro home is kept besides them
const HEADER_HEIGHT = 52; // --top-height in src/ui/tokens.css: the top bar, which stands in for the title bar
const RAIL_WIDTH = 52; // --nav-collapsed: the collapsed sidebar, below the top bar
const LIGHT_SIZE = 14; // the height of a traffic light button
// The style sheet keeps the top row clear to the right of these (--lights).
const TRAFFIC_LIGHTS = { x: 20, y: (HEADER_HEIGHT - LIGHT_SIZE) / 2 };
// The window controls on Windows follow the top bar's colours (--surface and --text in src/ui/tokens.css).
const overlayColors = () => (nativeTheme.shouldUseDarkColors
  ? { color: '#1C1C1B', symbolColor: '#EDEDE9' }
  : { color: '#FFFFFF', symbolColor: '#1E1E1B' });
// What the top bar says about a password prompt: keys, so that the UI can follow a language switch.
const REJECTED = 'status.rejected';
const SAVED = 'status.saved';
const NOT_SAVED = 'status.notSaved';
// How long the unlock card waits on Miro (to ask, or to answer a password) before it gives way to Miro's own prompt.
const UNLOCK_TIMEOUT_MS = 15000;
const MAX_PASSWORD = 1024; // longer is no password

// Unless the action is harmless, Return is Cancel, so that a stray key press destroys nothing.
async function askUser(win, cancel, { message, detail, action, harmless = false }) {
  const { response } = await dialog.showMessageBox(win, {
    type: harmless ? 'question' : 'warning',
    message,
    detail,
    buttons: [action, cancel],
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

// Call once Electron is ready. The e2e tests replace `confirm` and `openExternal`, which are native.
// `offscreen` renders the pages without a window on screen, so that `npm run shots` can capture them.
function createApp({
  userDataDir, partition, handleHttps, show = true, safeStorage = systemSafeStorage,
  confirm, officialSettings, locale = app.getLocale(), offscreen = false, unlockTimeout = UNLOCK_TIMEOUT_MS,
  openExternal = (url) => shell.openExternal(url),
}) {
  const file = path.join(userDataDir, 'library.json');
  const state = store.load(file, locale);
  const vault = createVault(safeStorage);
  const language = () => state.language ?? defaultLanguage(locale);
  const t = (key, params) => createT(language(), process.platform)(key, params);
  let activeBoardId = null; // the board of the shown view
  let overlaid = false; // the UI has asked for the Miro view to be out of its way
  // What the UI draws in the board area in the Miro view's place: `{type: 'edit', boardId}`,
  // `{type: 'unlock', boardId, status: 'ready'|'checking'|'wrong'}` or null.
  // It names its board, and never holds a password.
  let card = null;
  // What only main knows of the unlock card, while it is up: `{ view, password, save, timer }`.
  // `password` is one typed before Miro asked, until Miro does; it goes to `view` alone.
  let unlock = null;
  let declined = null; // the board whose card gave way to Miro's own prompt, until another one is shown
  let request = 0; // counts requests to show something, so that a slow one cannot override a later one
  let pasted = null; // the link last asked for, in case a redirect drops its share_link_id
  let sealing = Promise.resolve();
  let fullScreen = false; // then there are no traffic lights
  const history = createHistory();
  const guestBoards = new Set(); // boards that asked for a password while Miro had the user signed out
  const asGuest = new Set(); // of those, the ones to be opened with the password all the same
  // After "Sign in": `{view, boardId, turn, checking, again}` until Miro has the user signed in.
  let signingIn = null;
  nativeTheme.themeSource = state.theme; // the Miro pages follow it too

  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 880, // leaves room for the top bar's buttons beside the widest sidebar
    minHeight: 400,
    show,
    title: 'Mirastella',
    titleBarStyle: 'hidden',
    // The Mac puts its traffic lights over the top bar's left end; Windows its window controls over the right end.
    ...(process.platform === 'win32'
      ? { titleBarOverlay: { ...overlayColors(), height: HEADER_HEIGHT } }
      : { trafficLightPosition: TRAFFIC_LIGHTS }),
    webPreferences: {
      preload: path.join(__dirname, '../preload/ui.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      offscreen,
    },
  });
  // A dropped link must not replace the local UI: the new page would get window.keeper.
  if (process.platform === 'win32') {
    const recolour = () => { if (!win.isDestroyed()) win.setTitleBarOverlay(overlayColors()); };
    nativeTheme.on('updated', recolour);
    win.on('closed', () => nativeTheme.off('updated', recolour));
  }
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));

  // Each loaded page has its own view; only the shown one is in the window.
  const ses = miroSession({ partition, handleHttps });
  const releases = new Map(); // view -> its `release`
  const byContents = new Map(); // webContents -> view
  // view -> its password prompt: { flow, queue, offer: {boardId, password}|null, message: {boardId, key}|null,
  // prompted: the board whose prompt it showed and has not passed yet, or null,
  // opened: the board it showed open since, or null,
  // fromCard: {boardId, save} while the last password filled came from the unlock card,
  // checking: the board whose submitted password Miro has not answered yet, or null }.
  // A typed password waits here for Save; it never goes to the UI.
  const prompts = new Map();
  const busy = new Set(); // views whose page is loading, or has not started yet
  // Boards that opened in this run, past a prompt or without one, and have not asked since; never saved.
  // Pushed only for protected boards: their lock is open.
  const unlocked = new Set();

  function bounds() {
    const [width, height] = win.getContentSize();
    // Until the sidebar is dragged it takes a tenth of the window, as the style sheet has it.
    const sidebar = state.sidebarWidth ?? Math.min(MAX_SIDEBAR, Math.max(MIN_SIDEBAR, Math.round(width / 10)));
    const x = state.sidebarCollapsed ? RAIL_WIDTH : sidebar;
    return { x, y: HEADER_HEIGHT, width: Math.max(0, width - x), height: Math.max(0, height - HEADER_HEIGHT) };
  }

  // Every view is made here: behaviour that each view needs belongs in this function.
  function createView() {
    const { view, release } = createMiroView({
      session: ses,
      openExternal,
      show,
      offscreen,
      onPage: (url, title) => pageChanged(view, url, title),
      onBroken: () => {
        if (unlock?.view === view) showMiroPrompt(card.boardId);
        pool.discard(view);
        notify(); // Recent, the dots and ⌃n follow the pool
      },
      onLoading: (on) => {
        if (on) busy.add(view);
        else busy.delete(view);
        watchUnlock();
        if (view === pool.shown) notify();
      },
    });
    busy.add(view);
    view.setVisible(false);
    view.setBounds(bounds());
    releases.set(view, release);
    byContents.set(view.webContents, view);
    prompts.set(view, {
      flow: createPromptFlow(), queue: Promise.resolve(), offer: null, message: null, prompted: null, opened: null,
      fromCard: null, checking: null,
    });
    return view;
  }

  function destroyView(view) {
    if (!win.isDestroyed()) win.contentView.removeChildView(view);
    byContents.delete(view.webContents);
    prompts.delete(view); // and with it any offer
    busy.delete(view);
    releases.get(view)();
    releases.delete(view);
  }

  const viewVisible = () => !overlaid && card === null;

  // An unlock card that goes takes what was typed for it along.
  function setCard(next) {
    if (card?.type === 'unlock' && !(next?.type === 'unlock' && next.boardId === card.boardId)) {
      clearTimeout(unlock?.timer);
      unlock = null;
    }
    card = next;
    pool.shown?.setVisible(viewVisible());
    watchUnlock();
  }

  const unlocking = (view, boardId) => card?.type === 'unlock' && card.boardId === boardId && unlock?.view === view;

  // The shown board asks for a password that is not saved: the card takes the place of Miro's prompt.
  // On arrival (`asked` false) only for a board known to be protected; when Miro asks, for any.
  function offerUnlock(asked) {
    const view = pool.shown;
    const boardId = activeBoardId;
    const entry = view && prompts.get(view);
    if (card !== null || !entry || boardId === null || pool.keyOf(view) !== boardId) return;
    if (declined === boardId || unlocked.has(boardId) || !Object.hasOwn(state.boards, boardId)) return;
    if (guestBoards.has(boardId)) return offerSignIn(boardId);
    const board = state.boards[boardId];
    if (!asked && (!board.protected || board.secret || entry.opened === boardId)) return;
    unlock = { view, password: null, save: false, timer: null };
    // Back while Miro checks a password: the card waits for that answer and takes no new one.
    setCard({ type: 'unlock', boardId, status: entry.checking === boardId ? 'checking' : 'ready' });
    win.webContents.focus(); // the page may have had the keys
  }

  function offerSignIn(boardId) {
    setCard({ type: 'signin', boardId });
    win.webContents.focus(); // the page may have had the keys
  }

  // True when Miro treats the user as a guest, false when signed in, null when it cannot be told.
  // Redirects are looked at one by one: Electron's `fetch` does not say where it ended up.
  function isSignedOut() {
    return new Promise((resolve) => {
      const request = net.request({ url: HOME, session: ses, useSessionCookies: true, redirect: 'manual' });
      const answer = (value) => {
        clearTimeout(timer);
        resolve(value);
        request.abort();
      };
      const timer = setTimeout(() => answer(null), SIGN_IN_CHECK_MS);
      request.on('redirect', (_status, _method, url) => {
        const to = URL.parse(url);
        if (to && isMiroOrigin(url) && GUEST_PATHS.test(to.pathname)) answer(true);
        else request.followRedirect();
      });
      request.on('response', (response) => answer(response.statusCode === 200 ? false : null));
      request.on('error', () => answer(null));
      request.end();
    });
  }

  // The board of `view` asks for a password: a guest may only have to sign in, not know it.
  async function checkSignIn(view, boardId) {
    if (asGuest.has(boardId) || (await isSignedOut()) !== true) return;
    if (prompts.get(view)?.prompted !== boardId || !Object.hasOwn(state.boards, boardId)) return;
    guestBoards.add(boardId);
    // The prompt does not mean that the board has a password: asked again once signed in, it does.
    if (!state.boards[boardId].secret && state.boards[boardId].protected) {
      state.boards[boardId].protected = false;
      commit();
    }
    if (view !== pool.shown || activeBoardId !== boardId || declined === boardId) return;
    // A password already on its way is left to Miro's answer.
    if (card !== null && !(unlocking(view, boardId) && card.status === 'ready')) return;
    offerSignIn(boardId);
    notify();
  }

  // From the sign-in card: Miro's sign-in page, in the view of Miro home.
  function signIn(boardId) {
    if (card?.type !== 'signin' || card.boardId !== boardId) return false;
    setCard(null);
    request += 1;
    pasted = null;
    const { view } = showKey(HOME_KEY);
    signingIn = { view, boardId, turn: request, checking: false, again: false };
    view.webContents.focus();
    load(view, LOGIN);
    return true;
  }

  // From the sign-in card: the password card after all.
  function skipSignIn(boardId) {
    if (card?.type !== 'signin' || card.boardId !== boardId) return false;
    guestBoards.delete(boardId);
    asGuest.add(boardId);
    setCard(null);
    offerUnlock(true);
    notify();
    return true;
  }

  // Each page of the sign-in view may be the one after signing in.
  async function resumeAfterSignIn() {
    const pending = signingIn;
    if (pending.checking) {
      pending.again = true;
      return;
    }
    pending.checking = true;
    let out;
    do {
      pending.again = false;
      out = await isSignedOut();
    } while (out !== false && pending.again && signingIn === pending);
    pending.checking = false;
    if (out !== false || signingIn !== pending || win.isDestroyed()) return;
    signingIn = null;
    guestBoards.clear();
    asGuest.clear();
    // The loaded boards were loaded as a guest.
    for (const view of pool.all()) {
      if (typeof pool.keyOf(view) !== 'string') continue;
      Object.assign(prompts.get(view), {
        flow: createPromptFlow(), offer: null, message: null, prompted: null, opened: null, fromCard: null, checking: null,
      });
      view.webContents.reload();
    }
    // Back to the board, unless something else has been asked for meanwhile.
    if (request === pending.turn) await openBoard(pending.boardId);
  }

  function setUnlockStatus(status) {
    clearTimeout(unlock.timer);
    unlock.timer = null;
    card = { ...card, status };
    watchUnlock();
  }

  // While the card waits on Miro, to ask or to answer, a timer runs; not while the page loads. When it
  // ends the card gives way.
  function watchUnlock() {
    if (!unlock) return;
    const { view } = unlock;
    const asked = prompts.get(view)?.prompted === card.boardId;
    const waiting = !busy.has(view) && (card.status === 'checking' || !asked);
    if (!waiting) {
      clearTimeout(unlock.timer);
      unlock.timer = null;
      return;
    }
    if (unlock.timer) return;
    const session = unlock;
    const { boardId } = card;
    unlock.timer = setTimeout(() => {
      if (unlock === session) showMiroPrompt(boardId);
    }, unlockTimeout);
  }

  // The card gives way to Miro's own prompt, which then has the keys, until another board is shown.
  function showMiroPrompt(boardId) {
    if (!['unlock', 'signin'].includes(card?.type) || card.boardId !== boardId) return false;
    const view = card.type === 'unlock' ? unlock.view : pool.shown;
    declined = boardId;
    setCard(null);
    if (view === pool.shown && !view.webContents.isDestroyed()) view.webContents.focus();
    notify();
    return true;
  }

  // From the card. False unless the card is up for `boardId` and takes a password now.
  // Miro gets it when it asks, if it has not yet.
  function unlockBoard(boardId, password, save) {
    if (typeof password !== 'string' || password === '' || password.length > MAX_PASSWORD) return false;
    const view = pool.shown;
    if (!unlocking(view, boardId) || activeBoardId !== boardId || card.status === 'checking') return false;
    const session = unlock;
    const entry = prompts.get(view);
    session.save = save === true;
    setUnlockStatus('checking');
    // In the queue, so that it comes after what the page has reported so far.
    entry.queue = entry.queue.then(() => {
      if (unlock !== session) return;
      if (entry.prompted === boardId) fillFromCard(view, entry, boardId, password);
      else session.password = password;
    }).catch(() => console.error('Mirastella: password help failed'));
    notify();
    return true;
  }

  // Only into the page of the board it was typed for, as that page is now.
  function fillFromCard(view, entry, boardId, password) {
    unlock.password = null;
    if (prompts.get(view) !== entry || currentBoard(view) !== boardId || entry.checking === boardId) return;
    const decision = entry.flow.submitted(boardId, password);
    entry.fromCard = { boardId, save: unlock.save };
    entry.checking = boardId;
    view.webContents.mainFrame.send('miro:fill', decision.password, boardId);
    clearTimeout(unlock.timer); // the time for an answer starts now
    unlock.timer = null;
    watchUnlock();
  }

  // For any board, shown or not. It stays until closed, until another page is asked for or shown,
  // or until its board goes.
  function openCard(boardId) {
    if (typeof boardId !== 'string' || !Object.hasOwn(state.boards, boardId)) return;
    if (card?.type !== 'edit' || card.boardId !== boardId) setCard({ type: 'edit', boardId });
    win.webContents.focus(); // the page may have had the keys
    notify();
  }

  // With `boardId`, only that board's card: a late close does not take another one away. Closing the
  // unlock card that way shows Miro's prompt.
  function closeCard(boardId) {
    if (card === null || (boardId !== undefined && card.boardId !== boardId)) return;
    if (boardId !== undefined && card.type !== 'edit') return void showMiroPrompt(boardId);
    setCard(null);
    notify();
  }

  // Hidden views are out of the window as well as invisible, so they cannot take input.
  function showView(view, previous) {
    view.setVisible(viewVisible());
    win.contentView.addChildView(view);
    if (previous) {
      previous.setVisible(false);
      win.contentView.removeChildView(previous);
    }
  }

  const pool = createViewPool({
    max: MAX_LOADED, counts: (key) => key !== HOME_KEY, create: createView, destroy: destroyView, show: showView,
  });

  // The boards in memory: what "Recent" lists and the dots mark. The order is stable: showing a board
  // does not move it. A board that comes into memory goes on top; one that leaves just drops out.
  let recentOrder = [];
  function recent() {
    const inMemory = pool.keys().filter((key) => typeof key === 'string' && Object.hasOwn(state.boards, key));
    const kept = recentOrder.filter((key) => inMemory.includes(key));
    recentOrder = [...inMemory.filter((key) => !kept.includes(key)), ...kept];
    return recentOrder;
  }

  // The shown board while its page loads, or null.
  function loading() {
    const view = pool.shown;
    const key = view && busy.has(view) ? pool.keyOf(view) : null;
    return typeof key === 'string' && Object.hasOwn(state.boards, key) ? key : null;
  }

  // The board id a view's page shows, or null for Miro home and any other page.
  const boardOf = (contents) => {
    const key = pool.keyOf(byContents.get(contents));
    return typeof key === 'string' ? key : null;
  };

  function layout() {
    if (win.isDestroyed()) return;
    for (const view of pool.all()) view.setBounds(bounds());
  }
  win.on('resize', layout);

  // What the top bar shows of the shown view's prompt: whether saving is offered, and a message, once.
  function promptUi() {
    const entry = pool.shown && prompts.get(pool.shown);
    if (!entry || activeBoardId === null) return { offer: false, message: null };
    const message = entry.message?.boardId === activeBoardId ? entry.message.key : null;
    if (message) entry.message = null;
    return { offer: entry.offer?.boardId === activeBoardId, message };
  }

  function notify() {
    if (win.isDestroyed()) return;
    if (card && !Object.hasOwn(state.boards, card.boardId)) setCard(null);
    const frame = {
      canBack: history.canBack(),
      canForward: history.canForward(),
      fullScreen,
      recent: recent(),
      loading: loading(),
      unlocked: [...unlocked].filter((id) => Object.hasOwn(state.boards, id) && state.boards[id].protected),
      card,
    };
    win.webContents.send('state', ipc.uiState(), activeBoardId, promptUi(), frame);
  }

  for (const [name, on] of [['enter-full-screen', true], ['leave-full-screen', false]]) {
    win.on(name, () => {
      fullScreen = on;
      notify();
    });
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
    }).catch(() => console.error('Mirastella: could not save a board link'));
  }

  // A hidden view records its own board, as a navigation does, but it never changes which board
  // is active, which board opens at the next start, or the folders.
  function pageChanged(view, url, title) {
    if (signingIn?.view === view) resumeAfterSignIn().catch(() => console.error('Mirastella: could not resume after sign-in'));
    const parsed = parseBoardUrl(url);
    promptNavigated(view, parsed?.boardId ?? null);
    const key = parsed?.boardId ?? HOME_KEY;
    const moved = pool.keyOf(view) !== key;
    const kept = pool.rekey(view, key);
    if (view === pool.shown) {
      // The shown page went elsewhere by itself. A new title alone is no visit.
      if (kept && moved) history.visit(parsed?.boardId ?? null);
      return track(url, title);
    }
    // The pool may have changed even when nothing is recorded: Recent, the dots and ⌃n follow it.
    if (!kept || !parsed) return notify();
    const { boardId, shareLink } = parsed;
    // A title alone never adds a board: the page of a removed one may still be closing.
    if (title !== null && !Object.hasOwn(state.boards, boardId)) return notify();
    recordBoard(state, { id: boardId, title: title && cleanTitle(title) });
    if (shareLink && title === null) keepLink(boardId, shareLink);
    commit();
  }

  // The board a view's page shows now, or null.
  const currentBoard = (view) => (view.webContents.isDestroyed()
    ? null : parseBoardUrl(view.webContents.getURL())?.boardId ?? null);

  // What belongs to another board goes: an offer is never saved to a board it was not typed for.
  function promptNavigated(view, boardId) {
    const entry = prompts.get(view);
    if (!entry) return;
    entry.flow.navigated(boardId);
    if (entry.prompted !== boardId) entry.prompted = null;
    if (entry.offer?.boardId !== boardId) entry.offer = null;
    if (entry.message?.boardId !== boardId) entry.message = null;
    if (entry.opened !== boardId) entry.opened = null;
    if (entry.fromCard?.boardId !== boardId) entry.fromCard = null;
    if (entry.checking !== boardId) entry.checking = null;
  }

  // From the view's preload, through ipc.js, which vouches for the sender and the board.
  // One queue per view keeps the reports in order while a saved password is decrypted.
  function promptReported(contents, boardId, kind, value) {
    const view = byContents.get(contents);
    const entry = view && prompts.get(view);
    if (!entry) return;
    // Password help may fail; the board opens anyway. The error could quote a password.
    entry.queue = entry.queue.then(() => handlePrompt(view, entry, boardId, kind, value))
      .catch(() => console.error('Mirastella: password help failed'));
  }

  async function handlePrompt(view, entry, boardId, kind, value) {
    const current = () => prompts.get(view) === entry && currentBoard(view) === boardId;
    if (!current()) return;
    if (kind === 'typed') {
      if (value === '') return; // Enter on an empty field: Miro checks nothing
      entry.fromCard = null; // typed into Miro's own prompt: the top bar offers to save it
      entry.checking = boardId;
      return void entry.flow.typed(boardId, value);
    }
    if (kind === 'ready') {
      entry.opened = boardId;
      entry.checking = null;
      entry.prompted = null;
      unlocked.add(boardId);
      guestBoards.delete(boardId);
      if (card?.type === 'signin' && card.boardId === boardId) setCard(null);
      const decision = entry.flow.boardReady(boardId);
      const fromCard = entry.fromCard?.boardId === boardId ? entry.fromCard : null;
      entry.fromCard = null;
      if (unlocking(view, boardId)) setCard(null);
      notify();
      // From the card, it is saved if the box was ticked, and never offered.
      if (!fromCard) return answerPrompt(view, entry, boardId, decision);
      if (fromCard.save && decision?.type === 'offerSave') await saveUnlocked(view, entry, boardId, decision.password);
      return;
    }
    // A board that asks for a password is protected, whether or not one is saved, and locked again.
    entry.prompted = boardId;
    entry.opened = null;
    entry.checking = null; // a new prompt, or a refusal: the check is over
    if (unlocked.delete(boardId)) notify();
    const board = Object.hasOwn(state.boards, boardId) ? state.boards[boardId] : null;
    if (board && !board.protected) {
      board.protected = true;
      commit();
    }
    const secret = board?.secret ?? null;
    const saved = secret ? await vault.open(secret) : null;
    if (!current()) return;
    const decision = entry.flow.promptShown(boardId, saved);
    // A card waiting on the check says so itself, also for a saved password deleted meanwhile.
    // For the card's own password there is no top bar message: that one is about a saved one.
    if (decision?.type === 'rejected') {
      const waiting = unlocking(view, boardId) && card.status === 'checking';
      if (waiting) setUnlockStatus('wrong');
      if (waiting || entry.fromCard?.boardId === boardId) return notify();
    }
    if (decision === null && saved === null) {
      if (view === pool.shown && activeBoardId === boardId) offerUnlock(true);
      if (unlocking(view, boardId)) {
        if (unlock.password !== null) fillFromCard(view, entry, boardId, unlock.password);
        watchUnlock();
        notify();
      }
      checkSignIn(view, boardId).catch(() => console.error('Mirastella: could not check the sign-in'));
      return;
    }
    answerPrompt(view, entry, boardId, decision);
  }

  // The board opened with the card's password, and the box was ticked.
  async function saveUnlocked(view, entry, boardId, password) {
    const saved = await ipc.setPassword(boardId, password);
    if (prompts.get(view) === entry && currentBoard(view) === boardId) {
      entry.message = { boardId, key: saved ? SAVED : NOT_SAVED };
    }
    notify();
  }

  function answerPrompt(view, entry, boardId, decision) {
    if (!decision) return;
    if (decision.type === 'fill') {
      entry.fromCard = null;
      entry.checking = boardId;
      view.webContents.mainFrame.send('miro:fill', decision.password, boardId);
      return;
    }
    if (decision.type === 'rejected') entry.message = { boardId, key: REJECTED };
    if (decision.type === 'offerSave') {
      entry.offer = { boardId: decision.boardId, password: decision.password };
      entry.message = null;
    }
    notify();
  }

  // Save (`save` true) or Not now, for the offer on the shown board. False when there was none
  // for `boardId`, or saving failed: then a stored password stays as it was.
  async function answerOffer(boardId, save) {
    const view = pool.shown;
    const entry = view && prompts.get(view);
    const offer = entry?.offer;
    if (!offer || offer.boardId !== boardId || activeBoardId !== boardId) return false;
    entry.offer = null;
    if (save !== true) {
      notify();
      return true;
    }
    const saved = await ipc.setPassword(boardId, offer.password);
    if (prompts.get(view) === entry) entry.message = { boardId, key: saved ? SAVED : NOT_SAVED };
    notify();
    return saved;
  }

  // What the shown view reports. `title` is null after a navigation, when the page still carries
  // the previous one.
  function track(url, title) {
    const parsed = parseBoardUrl(url);
    // A title alone never adds a board: the page of a removed one may still be closing.
    if (parsed && title !== null && !Object.hasOwn(state.boards, parsed.boardId)) return;
    const switched = parsed?.boardId !== activeBoardId;
    if ((parsed?.boardId ?? null) !== activeBoardId) {
      setCard(null);
      declined = null;
    }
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
      offerUnlock(false);
    }
    notify();
  }

  // `boardId` (null: no board) is now the shown one.
  function arrive(boardId) {
    const switched = boardId !== activeBoardId;
    if (switched) {
      setCard(null);
      declined = null;
    }
    activeBoardId = boardId;
    if (boardId && Object.hasOwn(state.boards, boardId)) {
      state.lastBoardId = boardId;
      const asked = pasted?.boardId === boardId;
      if (switched || asked) revealBoard(state, boardId);
      if (asked) pasted = null;
      store.save(file, state);
      offerUnlock(false);
    }
    notify();
  }

  // A loaded view comes back as it was left: it is not reloaded, so no navigation reports it.
  const activate = (view) => arrive(parseBoardUrl(view.webContents.getURL())?.boardId ?? null);

  // Shows the view of `key`, made if need be. Returns `{view, created}`; a new view is still empty.
  // A known board is shown at once, loading; anything else once its page reports itself.
  function showKey(key) {
    const shown = pool.show(key);
    history.visit(key === HOME_KEY ? null : key);
    if (!shown.created) activate(shown.view);
    else if (typeof key === 'string' && Object.hasOwn(state.boards, key)) arrive(key);
    else notify();
    return shown;
  }

  // The rejection names the URL, and a newer navigation causes one too, so it is dropped.
  const load = (view, url) => view.webContents.loadURL(url).catch(() => {});

  async function openBoard(boardId) {
    if (!Object.hasOwn(state.boards, boardId)) return;
    const turn = ++request;
    pasted = null;
    const stays = unlocking(pool.shown, boardId) || (card?.type === 'signin' && card.boardId === boardId);
    if (!stays) closeCard(); // the shown board's unlock card stays, as typed
    if (pool.get(boardId)) return void showKey(boardId);
    const { link } = state.boards[boardId];
    const shared = link ? await vault.open(link) : null;
    // Removed meanwhile: its page would add it again.
    if (turn !== request || !Object.hasOwn(state.boards, boardId)) return;
    const { view, created } = showKey(boardId);
    if (created) await load(view, parseBoardUrl(shared)?.boardId === boardId ? shared : boardUrl(boardId));
  }

  // False when the text is not a link to a Miro board. A loaded board is only shown, unless the
  // link says more than which board it is (such as `moveToWidget` or a share link).
  // Only the first word counts: a copied invite has the password on its next line.
  async function openLink(text) {
    const [first] = typeof text === 'string' ? text.trim().split(/\s+/) : [];
    const parsed = parseBoardUrl(first);
    if (!parsed) return false;
    const link = new URL(first).href;
    request += 1;
    closeCard();
    pasted = parsed; // showing a loaded board reveals it as asked for
    const { view, created } = showKey(parsed.boardId);
    if (!created && !URL.parse(link).search) return true;
    pasted = parsed;
    await load(view, link);
    await sealing;
    return true;
  }

  // "Add board by link": a new board goes to the end of `folderId` (the Inbox if that is unknown); a
  // known one stays where it is filed. Then it opens, so that its title arrives and its folder opens
  // to show it. False when the text is no board link. Only the first word counts, as for `openLink`.
  function addBoard(text, folderId) {
    const [first] = typeof text === 'string' ? text.trim().split(/\s+/) : [];
    const parsed = parseBoardUrl(first);
    if (!parsed) return false;
    const into = typeof folderId === 'string' && Object.hasOwn(state.folders, folderId) ? folderId : 'inbox';
    recordBoard(state, { id: parsed.boardId, folderId: into });
    commit();
    openLink(first).catch(() => {}); // the error could quote the link
    return true;
  }

  // The board link on the clipboard, for the link field to start with; null when there is none.
  // Only the first word counts, as for `openLink`.
  async function clipboardLink() {
    const [first] = (await clipboard.readText()).trim().split(/\s+/);
    return parseBoardUrl(first) ? new URL(first).href : null;
  }

  // Shows the Miro home page at once; the returned promise settles once a new one has loaded.
  async function home() {
    request += 1;
    pasted = null;
    closeCard();
    const { view, created } = showKey(HOME_KEY);
    if (created) await load(view, HOME);
  }

  // `direction` is 'back' or 'forward'. A board that never got into the library is skipped.
  function step(direction) {
    let boardId = history[direction]();
    let skipped = false;
    while (boardId !== null && !Object.hasOwn(state.boards, boardId)) {
      history.remove(boardId);
      skipped = true;
      boardId = history[direction]();
    }
    // Nothing but skipped boards that way: the history returns to the shown board, if it is one.
    if (skipped && boardId === null && typeof pool.keyOf(pool.shown) === 'string') {
      history[direction === 'back' ? 'forward' : 'back']();
    }
    notify();
    if (boardId !== null) return openBoard(boardId);
  }
  // ⌃1 to ⌃5: the board at that place in Recent.
  function openRecent(number) {
    const boardId = recent()[number - 1];
    if (boardId) return openBoard(boardId);
  }

  // ⌘K: the search field, in a sidebar opened for it.
  function focusSearch() {
    if (state.sidebarCollapsed) changeSidebar({ collapsed: false });
    win.webContents.focus();
    win.webContents.send('focus-search');
  }

  const back = () => step('back');
  const forward = () => step('forward');

  // A removed board's page would add it again. Its view goes; the shown one makes way for home first.
  async function dropBoard(boardId) {
    history.remove(boardId);
    unlocked.delete(boardId);
    const { shown } = pool;
    const shownBoard = shown && (pool.keyOf(shown) ?? parseBoardUrl(shown.webContents.getURL())?.boardId);
    const leaving = shownBoard === boardId ? home() : null;
    const view = pool.get(boardId);
    if (view) pool.discard(view);
    notify(); // the arrows may have nowhere left to go
    await leaving;
  }

  function changeSidebar(change) {
    setSidebar(state, change);
    layout();
    commit();
  }

  const ask = confirm ?? ((question) => askUser(win, t('button.cancel'), question));

  function buildMenu() {
    setApplicationMenu(t, { language: language(), theme: state.theme }, {
      toggleSidebar: () => changeSidebar({ collapsed: !state.sidebarCollapsed }),
      focusSearch,
      openRecent,
      setLanguage: changeLanguage,
      setTheme: changeTheme,
      back,
      forward,
      openClipboard: async () => {
        if (!(await openLink(await clipboard.readText()))) shell.beep();
      },
      home,
    });
  }

  function changeLanguage(lang) {
    setLanguage(state, lang);
    buildMenu();
    commit();
  }

  // 'system', 'light' or 'dark'; anything else changes nothing.
  function changeTheme(theme) {
    setTheme(state, theme);
    nativeTheme.themeSource = state.theme;
    buildMenu();
    commit();
  }

  // Offers the official app's saved boards, once. Boards already known are left alone.
  async function offerImport() {
    if (state.importOffered) return;
    const entries = readSettings(officialSettings);
    if (entries.length === 0) return;
    const unknown = () => entries.filter(({ id }) => !Object.hasOwn(state.boards, id));
    const count = unknown().length;
    const yes = count > 0 && await ask({
      message: count === 1 ? t('import.one') : t('import.many', { count }),
      detail: t('import.detail', { folder: t('import.folder') }),
      action: t('button.import'),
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
      const folderId = addFolder(state, t('import.folder'));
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
    addBoard,
    clipboardLink,
    home,
    back,
    forward,
    setSidebar: changeSidebar,
    setLanguage: changeLanguage,
    setTheme: changeTheme,
    getLanguage: language,
    t,
    overlay: (on) => {
      overlaid = Boolean(on);
      pool.shown?.setVisible(viewVisible());
    },
    openCard,
    closeCard,
    signIn,
    skipSignIn,
    commit,
    notify,
    vault,
    confirm: ask,
    dropBoard,
    answerOffer,
    unlock: unlockBoard,
    showMiroPrompt,
    isView: (contents) => byContents.has(contents),
    onPrompt: promptReported,
  });

  buildMenu();

  win.webContents.on('did-finish-load', notify);
  win.on('closed', () => {
    ipc.dispose();
    pool.clear();
  });
  win.loadFile(path.join(__dirname, '../ui/index.html'));

  if (Object.hasOwn(state.boards, state.lastBoardId)) openBoard(state.lastBoardId);
  else home();

  // The error could quote a link, so it is dropped.
  const imported = offerImport().catch(() => console.error('Mirastella: could not import boards'));

  return {
    win,
    get view() {
      return pool.shown;
    },
    views: () => pool.all(),
    boardOf,
    getState: () => structuredClone(state),
    openBoard,
    openLink,
    imported,
  };
}

// Makes the app with `create` and ties `electronApp`'s life to its window. Closing the window does not
// end the app: on a Mac it hides the window, which the Dock icon shows again; on Windows it minimizes
// it, so that its taskbar button stays. Sign-in popups close with it. Only quitting (⌘Q, the
// Quit item, the end of the Windows session) closes the window for good, and destroying it quits.
// If the app cannot be made (an unreadable library, say), `showError` says so and the app quits;
// nothing has been written. Returns the app, or null.
// The library may be what cannot be read, so the message follows the system language.
function launch(electronApp, create, showError = dialog.showErrorBox, locale = app.getLocale(), platform = process.platform) {
  let keeper;
  try {
    keeper = create();
  } catch (error) {
    // Only the code: a message could quote more than a file name.
    const t = createT(defaultLanguage(locale));
    const reason = typeof error?.code === 'string' ? error.code : t('start.unknownReason');
    showError(t('start.failed'), t('start.detail', { reason }));
    electronApp.quit();
    return null;
  }
  const { win } = keeper;
  let quitting = false;
  const quit = () => { quitting = true; };
  electronApp.on('before-quit', quit);
  win.on('session-end', quit); // Windows: logging off or shutting down must not be held up

  const putAway = () => {
    if (win.isDestroyed()) return;
    if (platform === 'darwin') win.hide();
    else win.minimize();
  };
  win.on('close', (event) => {
    if (quitting) return;
    event.preventDefault();
    for (const other of BrowserWindow.getAllWindows()) if (other !== win) other.close();
    // A window hidden in full screen would leave its black Space behind.
    if (win.isFullScreen()) {
      win.once('leave-full-screen', putAway);
      win.setFullScreen(false);
    } else putAway();
  });
  win.on('closed', () => electronApp.quit());

  const reveal = () => {
    if (win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  };
  electronApp.on('second-instance', reveal);
  electronApp.on('activate', reveal); // the Dock icon
  return keeper;
}

function start() {
  // The installer runs the app only to have it quit.
  if (isSquirrelEvent(process.argv)) return app.quit();
  // Two instances would overwrite each other's library.
  if (!app.requestSingleInstanceLock()) return app.quit();
  app.on('window-all-closed', () => app.quit());
  app.whenReady().then(() => launch(app, () => createApp({
    userDataDir: app.getPath('userData'),
    partition: 'persist:mirastella',
    officialSettings: path.join(app.getPath('appData'), 'RealtimeBoard', 'settings.json'),
  })));
}

module.exports = { createApp, launch, UNLOCK_TIMEOUT_MS };

// Electron's own loader is `require.main`, so the app directory says whether we are the app.
// The e2e tests run from their own directory and only take `createApp`.
if (path.resolve(app.getAppPath()) === path.resolve(__dirname, '../..')) start();
