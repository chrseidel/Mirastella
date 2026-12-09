// `npm run shots`: pictures of the app with invented demo data (the concept's tree), offline, in a
// hidden window on a temporary directory. Writes PNGs to dist/shots/: light and dark, German and
// English, sidebar open and collapsed, at 1440x900 and at the minimum width, with five boards in
// memory as in figure 1 (Roadmap 2027 unlocked); then the password card, search results, organising as in figure 3
// (a row's menu, a drag in progress, a new folder in its row, the undo toast), the unlock card of a
// locked board as in figure 2 (empty, typed in, refused), and a board that is loading.
// The traffic lights are native and never in a capture: grey stand-ins mark where they are.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, nativeTheme } = require('electron');
const { createLibrary, addFolder, recordBoard } = require('../../src/core/library');
const store = require('../../src/core/store');
const { createApp } = require('../../src/main/main');

const OUT = path.join(__dirname, '../../dist/shots');
const HEIGHT = 900;
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'boardkeeper-shots-'));

app.setPath('userData', path.join(temp, 'electron'));
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND'); // nothing leaves the machine
app.commandLine.appendSwitch('use-mock-keychain');
app.dock?.hide();
app.on('window-all-closed', () => {});

function finish(code) {
  fs.rmSync(temp, { recursive: true, force: true });
  app.exit(code);
}
process.on('uncaughtException', (error) => {
  console.error(error);
  finish(1);
});
process.on('unhandledRejection', (error) => {
  console.error(error);
  finish(1);
});
setTimeout(() => {
  console.error('shots timed out');
  finish(1);
}, 120_000);

// The concept's tree. Boards marked `!` are protected.
const TREE = [
  ['Workshops', [
    ['2026 Q4', ['Kick-off Kunde Nordwerk', 'Retro Sprint 48', '!Stakeholder-Map', 'Brainstorm Namensfindung']],
    ['Vorlagen', ['Retro-Vorlage', 'Lean Canvas', 'Dot-Voting']],
  ]],
  ['Produkt', ['!Roadmap 2027', 'User Journey Onboarding', ['Architektur', ['Systemlandschaft', 'API-Übersicht']]]],
  ['Marketing', ['Kampagnenplan', 'Moodboard Messe']],
  ['Archiv', ['Retro Sprint 40', 'Q3 Planung']],
];
const OPEN = ['Workshops', '2026 Q4', 'Produkt'];
const SHOWN = 'Retro Sprint 48';
// Opened in this order, so that Recent is as in figure 1.
const RECENT = ['Moodboard Messe', 'Brainstorm Namensfindung', 'Roadmap 2027', 'Kick-off Kunde Nordwerk', SHOWN];
const PASSWORD = 'open sesame'; // what the locked stand-in page takes
const LOCKED_PAGE = fs.readFileSync(path.join(__dirname, 'fixtures', 'locked.html'), 'utf8');

function demoLibrary() {
  const state = createLibrary();
  const titles = new Map(); // board id -> title
  let count = 0;
  function add(entries, parentId) {
    for (const entry of entries) {
      if (typeof entry === 'string') {
        const title = entry.replace(/^!/, '');
        const id = `demo${++count}=`;
        recordBoard(state, { id, title, folderId: parentId });
        state.boards[id].protected = entry.startsWith('!');
        titles.set(id, title);
        if (title === SHOWN) state.lastBoardId = id;
      } else {
        const [name, children] = entry;
        const folderId = addFolder(state, name, parentId);
        if (OPEN.includes(name)) state.expanded.push(folderId);
        add(children, folderId);
      }
    }
  }
  for (const [name, children] of TREE) add([[name, children]], null);
  recordBoard(state, { id: 'demo-inbox=', title: 'Notizen Kundentermin' });
  titles.set('demo-inbox=', 'Notizen Kundentermin');
  state.importOffered = true;
  return { state, titles };
}

// A stand-in for a Miro board: a dotted canvas with the board's name, and Miro's board controls (empty),
// by which an opened board is known.
function boardPage(title) {
  const text = title.replace(/[<&>]/g, (c) => `&#${c.charCodeAt(0)};`);
  return `<!doctype html><meta charset="utf-8"><title>${text} - Miro</title>
<style>
  :root { color-scheme: light dark; --bg: #FAFAF8; --dot: #DAD9D4; --text: #1E1E1B; --muted: #65645E; }
  @media (prefers-color-scheme: dark) { :root { --bg: #1F1F1D; --dot: #34342F; --text: #EDEDE9; --muted: #A09F98; } }
  body { margin: 0; height: 100vh; display: grid; place-content: center; text-align: center; font: 13px system-ui;
    color: var(--text); background: var(--bg) radial-gradient(circle, var(--dot) 1px, transparent 1.5px) 0 0 / 22px 22px; }
  small { display: block; margin-bottom: 6px; font-size: 9px; letter-spacing: .12em; color: var(--muted); }
  b { font-size: 17px; font-weight: 600; }
</style>
<small>MIRO-BOARD (STAND-IN)</small><b>${text}</b><div data-testid="canvas-controls-wrapper"></div>`;
}

// No encryption, but for the pictures of a saved password. Nothing is really encrypted.
const fakeSafeStorage = {
  available: false,
  isAsyncEncryptionAvailable: async () => fakeSafeStorage.available,
  encryptStringAsync: async (text) => Buffer.from(text),
  decryptStringAsync: async (bytes) => ({ result: bytes.toString(), shouldReEncrypt: false }),
};

async function waitFor(check, what, ms = 10_000) {
  const end = Date.now() + ms;
  for (;;) {
    if (await check()) return;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Offscreen, a view is laid out at the size of the window, not of its bounds: emulation sets its size,
// and its picture is the top left part of the capture.
async function captureView(view) {
  // A page still on its way has nothing to capture: the board area shows through.
  if (!view || !view.getVisible() || view.webContents.getURL() === '') return null;
  const { width, height } = view.getBounds();
  view.webContents.enableDeviceEmulation({
    screenPosition: 'desktop', screenSize: { width, height }, viewPosition: { x: 0, y: 0 },
    deviceScaleFactor: 0, viewSize: { width, height }, scale: 1,
  });
  await pause(400);
  return view.webContents.capturePage();
}

// Draws the UI, the Miro view at its place, and stand-ins for the traffic lights into one PNG.
async function compose(painter, keeper) {
  const [width, height] = keeper.win.getContentSize();
  const ui = await keeper.win.webContents.capturePage();
  const view = await captureView(keeper.view);
  const layers = {
    width,
    height,
    ui: ui.toDataURL(),
    view: view?.toDataURL() ?? null,
    bounds: keeper.view?.getBounds() ?? null,
    lights: keeper.win.isFullScreen() ? null : keeper.win.getWindowButtonPosition(),
  };
  const data = await painter.webContents.executeJavaScript(`(async (layers) => {
    const load = (url) => new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = url;
    });
    const ui = await load(layers.ui);
    const scale = ui.naturalWidth / layers.width;
    const canvas = document.createElement('canvas');
    canvas.width = ui.naturalWidth;
    canvas.height = Math.round(layers.height * scale);
    const g = canvas.getContext('2d');
    g.drawImage(ui, 0, 0);
    if (layers.view) {
      const { x, y, width, height } = layers.bounds;
      const image = await load(layers.view);
      const own = image.naturalWidth / layers.width; // the view's own scale
      g.drawImage(image, 0, 0, width * own, height * own, x * scale, y * scale, width * scale, height * scale);
    }
    if (layers.lights) {
      g.fillStyle = 'rgba(128, 128, 128, 0.45)';
      for (let i = 0; i < 3; i += 1) {
        g.beginPath();
        g.arc((layers.lights.x + 7 + i * 20) * scale, (layers.lights.y + 7) * scale, 6 * scale, 0, Math.PI * 2);
        g.fill();
      }
    }
    return canvas.toDataURL('image/png');
  })(${JSON.stringify(layers)})`);
  return Buffer.from(data.split(',')[1], 'base64');
}

async function main() {
  await app.whenReady();
  fs.mkdirSync(OUT, { recursive: true });
  const dir = path.join(temp, 'library');
  fs.mkdirSync(dir);
  const { state, titles } = demoLibrary();
  store.save(path.join(dir, 'library.json'), state);

  const ids = new Map([...titles].map(([id, title]) => [title, id]));
  const locked = new Set(['Roadmap 2027', 'Stakeholder-Map']); // these show a password prompt
  let releaseSlow = null; // holds back the page of the board that is shown loading
  const keeper = createApp({
    userDataDir: dir,
    partition: 'shots', // in memory
    show: false,
    offscreen: true, // a hidden window cannot be captured otherwise
    safeStorage: fakeSafeStorage,
    locale: 'de-DE',
    confirm: async () => false,
    handleHttps: (request) => {
      const match = /^\/app\/board\/([^/]+)\/$/.exec(new URL(request.url).pathname);
      const title = match && titles.get(decodeURIComponent(match[1]));
      const page = (html) => new Response(html, { headers: { 'content-type': 'text/html' } });
      if (locked.has(title)) return page(LOCKED_PAGE.replace('Locked Board - Miro', `${title} - Miro`));
      if (title === 'Kampagnenplan') return new Promise((resolve) => { releaseSlow = () => resolve(page(boardPage(title))); });
      return page(boardPage(title ?? 'Miro'));
    },
  });
  const ui = (code) => keeper.win.webContents.executeJavaScript(code, true);
  await waitFor(() => keeper.view && !keeper.view.webContents.isLoading() && keeper.view.webContents.getURL() !== '',
    'the board');
  await waitFor(() => ui('Boolean(document.querySelector("#breadcrumb .title"))'), 'the first state');

  // Fills Recent as in figure 1. Roadmap 2027 is unlocked on the way, as a user would.
  const shownTitle = () => keeper.view && titles.get(keeper.boardOf(keeper.view.webContents));
  const settled = (title) => waitFor(() => shownTitle() === title && !keeper.view.webContents.isLoading(), title);
  for (const title of RECENT) {
    await keeper.openBoard(ids.get(title));
    await settled(title);
    if (!locked.has(title)) continue;
    const view = keeper.view.webContents;
    await waitFor(() => view.executeJavaScript('Boolean(document.querySelector("[data-testid=rtb-password-access-input__input]"))'),
      'the password prompt');
    await view.executeJavaScript(`{
      document.querySelector('[data-testid="rtb-password-access-input__input"]').value = ${JSON.stringify(PASSWORD)};
      document.querySelector('[data-testid="rtb-password-access-input__set-btn"]').click();
    } null`);
    await waitFor(() => ui(`Boolean(document.querySelector('#recent .row[data-id="${ids.get(title)}"] .icon-lockOpen'))`),
      'the open lock');
    await ui(`window.keeper.answerOffer(${JSON.stringify(ids.get(title))}, false)`);
  }

  const painter = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
  await painter.loadURL('about:blank');

  const [minWidth] = keeper.win.getMinimumSize();
  const written = [];
  for (const language of ['de', 'en']) {
    for (const theme of ['light', 'dark']) {
      for (const collapsed of [false, true]) {
        for (const width of [1440, minWidth]) {
          keeper.win.setContentSize(width, HEIGHT);
          await ui(`Promise.all([window.keeper.setLanguage('${language}'), window.keeper.setTheme('${theme}'),
            window.keeper.setSidebar({ collapsed: ${collapsed} })])`);
          await waitFor(async () => await ui(`innerWidth === ${width}
            && document.documentElement.lang === '${language}'
            && document.documentElement.dataset.theme === '${theme}'
            && document.body.classList.contains('collapsed') === ${collapsed}`), 'the setting');
          await ui('document.fonts.ready.then(() => true)');
          await pause(400); // a frame or two for both pages to repaint
          const name = `${language}-${theme}-${collapsed ? 'collapsed' : 'open'}-${width}.png`;
          fs.writeFileSync(path.join(OUT, name), await compose(painter, keeper));
          written.push(name);
        }
      }
    }
  }
  // A state the loops do not reach: the save offer with a message.
  // The offer is unhidden by hand; for real it follows a typed password that Miro accepted.
  keeper.win.setContentSize(1440, HEIGHT);
  for (const theme of ['light', 'dark']) {
    await ui(`Promise.all([window.keeper.setLanguage('de'), window.keeper.setTheme('${theme}'),
      window.keeper.setSidebar({ collapsed: false })])`);
    await waitFor(async () => await ui(`innerWidth === 1440 && document.documentElement.dataset.theme === '${theme}'
      && !document.body.classList.contains('collapsed')`), 'the setting');
    await ui(`document.querySelector('#save-offer').hidden = false;
      document.querySelector('#status').textContent = ${JSON.stringify('Passwort gespeichert')}; null`);
    await pause(400);
    fs.writeFileSync(path.join(OUT, `de-${theme}-offer-1440.png`), await compose(painter, keeper));
    await ui(`document.querySelector('#save-offer').hidden = true;
      document.querySelector('#status').textContent = ''; null`);
    written.push(`de-${theme}-offer-1440.png`);
  }

  // The password card in the board area: without a password; refused without encryption; with a saved
  // one, revealed; and just deleted, with the toast (collapsed: with Undo in the card).
  const [minWidth0, minHeight] = keeper.win.getMinimumSize();
  const card = async (name) => {
    await pause(400);
    fs.writeFileSync(path.join(OUT, name), await compose(painter, keeper));
    written.push(name);
  };
  const press = (id) => ui(`document.querySelector('${id}').click(); null`);
  const fill = (value) => ui(`{ const input = document.querySelector('#password'); input.value = ${JSON.stringify(value)};
    input.dispatchEvent(new Event('input')); input.focus(); } null`);
  const says = () => waitFor(() => ui('Boolean(document.querySelector("#password-status")?.textContent)'), 'the message');
  const shownId = ids.get(SHOWN);
  for (const [language, theme] of [['de', 'light'], ['de', 'dark'], ['en', 'light']]) {
    keeper.win.setContentSize(1440, HEIGHT);
    await ui(`Promise.all([window.keeper.setLanguage('${language}'), window.keeper.setTheme('${theme}')])`);
    await waitFor(async () => await ui(`innerWidth === 1440 && document.documentElement.lang === '${language}'`), 'the setting');
    await press('#edit-password');
    await waitFor(() => !keeper.view.getVisible() && ui('Boolean(document.querySelector("#card"))'), 'the card');
    await card(`${language}-${theme}-card-empty-1440.png`);
    await fill('geheim');
    await press('#save-password');
    await says();
    await card(`${language}-${theme}-card-refused-1440.png`);
    fakeSafeStorage.available = true;
    await ui(`window.keeper.setPassword(${JSON.stringify(shownId)}, 'Nordwerk-2026!')`);
    await fill('');
    await press('#reveal-password');
    await waitFor(() => ui('document.querySelector("#password").type === "text"'), 'the password');
    await card(`${language}-${theme}-card-saved-1440.png`);
    keeper.win.setContentSize(minWidth0, minHeight);
    await waitFor(async () => await ui(`innerWidth === ${minWidth0}`), 'the width');
    await card(`${language}-${theme}-card-saved-${minWidth0}x${minHeight}.png`);
    keeper.win.setContentSize(1440, HEIGHT);
    await press('#delete-password');
    await waitFor(() => ui('!document.querySelector("#toast").hidden'), 'the toast');
    await card(`${language}-${theme}-card-deleted-1440.png`);
    await ui('window.keeper.setSidebar({ collapsed: true })');
    await waitFor(() => ui('Boolean(document.querySelector("#card-undo"))'), 'the undo in the card');
    await card(`${language}-${theme}-card-deleted-collapsed-1440.png`);
    await ui('window.keeper.undo()');
    await ui(`window.keeper.setPassword(${JSON.stringify(shownId)}, null)`);
    await ui('Promise.all([window.keeper.closeCard(), window.keeper.setSidebar({ collapsed: false })])');
    await waitFor(() => keeper.view.getVisible(), 'the card closed');
    fakeSafeStorage.available = false;
  }
  await ui("window.keeper.setLanguage('de')");

  // Search results, as in figure 3.
  for (const theme of ['light', 'dark']) {
    await ui(`window.keeper.setTheme('${theme}')`);
    await ui(`{ const input = document.querySelector('#search'); input.value = 'retro';
      input.dispatchEvent(new Event('input')); input.focus(); } null`);
    await pause(400);
    fs.writeFileSync(path.join(OUT, `de-${theme}-search-1440.png`), await compose(painter, keeper));
    await ui(`{ const input = document.querySelector('#search'); input.value = '';
      input.dispatchEvent(new Event('input')); input.blur(); } null`);
    written.push(`de-${theme}-search-1440.png`);
  }
  // Organising, as in figure 3. Pointer events go in as input, so that the drag is the real one.
  const rowOf = (title) => `[...document.querySelectorAll('#tree .row')]
    .find((row) => row.querySelector('.label')?.textContent === ${JSON.stringify(title)})`;
  const rectOf = (selector) => ui(`(${selector}).getBoundingClientRect().toJSON()`);
  const send = (event) => keeper.win.webContents.sendInputEvent(event);
  const shoot = async (name) => {
    await pause(400);
    fs.writeFileSync(path.join(OUT, name), await compose(painter, keeper));
    written.push(name);
  };
  for (const theme of ['dark', 'light']) {
    for (const width of [1440, minWidth]) {
      keeper.win.setContentSize(width, HEIGHT);
      await ui(`window.keeper.setTheme('${theme}')`);
      await waitFor(async () => await ui(`innerWidth === ${width}`), 'the width');
      await pause(300); // a late resize event would close the menu again
      // The menu of a row, opened from its ⋯.
      await ui(`${rowOf('User Journey Onboarding')}.querySelector('.more').click(); null`);
      await waitFor(() => ui('Boolean(document.querySelector("#menu:not([hidden])"))'), 'the menu');
      await shoot(`de-${theme}-menu-${width}.png`);
      await ui('document.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); null');
    }
    keeper.win.setContentSize(1440, HEIGHT);
    await waitFor(async () => await ui('innerWidth === 1440'), 'the width');

    // A drag: Brainstorm Namensfindung held between Kick-off and Retro Sprint 48, then over a folder.
    const from = await rectOf(rowOf('Brainstorm Namensfindung'));
    const to = await rectOf(rowOf('Retro Sprint 48'));
    const folder = await rectOf(rowOf('Produkt'));
    const x = Math.round(from.left + 60);
    const at = (y) => ({ x, y: Math.round(y), button: 'left', modifiers: ['leftButtonDown'] });
    send({ type: 'mouseMove', x, y: Math.round(from.top + 15) });
    send({ type: 'mouseDown', ...at(from.top + 15), clickCount: 1 });
    send({ type: 'mouseMove', ...at(from.top + 8) });
    send({ type: 'mouseMove', ...at(to.top + 5) });
    await waitFor(() => ui('Boolean(document.querySelector(".drop-line:not([hidden])"))'), 'the drop line');
    await shoot(`de-${theme}-drag-1440.png`);
    send({ type: 'mouseMove', ...at(folder.top + folder.height / 2) });
    await waitFor(() => ui('Boolean(document.querySelector(".row.drop-into"))'), 'the folder outlined');
    await shoot(`de-${theme}-drag-folder-1440.png`);
    send({ type: 'keyDown', keyCode: 'Escape' }); // cancels: nothing moves
    send({ type: 'mouseUp', x, y: Math.round(folder.top + folder.height / 2), button: 'left', clickCount: 1 });

    // A new folder, named in its row.
    await pause(1100); // dnd.js swallows a click until a timer runs, which a hidden page may do a second late
    await ui('document.querySelector("#add").click(); null');
    await waitFor(() => ui('Boolean(document.querySelector("#menu:not([hidden])"))'), 'the + menu');
    await shoot(`de-${theme}-add-1440.png`);
    await ui(`[...document.querySelectorAll('#menu [role=menuitem]')][0].click(); null`);
    await waitFor(() => ui('Boolean(document.querySelector("input.rename"))'), 'the field');
    await shoot(`de-${theme}-new-folder-1440.png`);
    await ui(`document.querySelector('input.rename').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); null`);

    // Deleted at once, with Undo for six seconds.
    await ui(`window.keeper.remove('board', ${JSON.stringify(ids.get('Q3 Planung'))})`);
    await waitFor(() => ui('!document.querySelector("#toast").hidden'), 'the toast');
    await shoot(`de-${theme}-toast-1440.png`);
    await ui('window.keeper.undo()');
  }

  // A protected board that is not unlocked, as in figure 2: the unlock card in Miro's place.
  await ui("window.keeper.setTheme('dark')");
  await keeper.openBoard(ids.get('Stakeholder-Map'));
  await settled('Stakeholder-Map');
  await waitFor(() => ui('document.querySelector("#card")?.dataset.type === "unlock"'), 'the unlock card');
  await shoot('de-dark-unlock-1440.png');
  await ui(`{ const input = document.querySelector('#unlock-password'); input.value = 'sesame';
    input.dispatchEvent(new Event('input')); input.focus(); } null`);
  await shoot('de-dark-unlock-typed-1440.png');
  const prompt = keeper.view.webContents;
  await waitFor(() => prompt.executeJavaScript('Boolean(document.querySelector("[data-testid=rtb-password-access-input__set-btn]"))'),
    'Miro\'s prompt behind the card');
  await ui('document.querySelector("#unlock-submit").click(); null');
  await waitFor(() => ui('Boolean(document.querySelector("#unlock-status")?.textContent)'), 'the refusal');
  await shoot('de-dark-unlock-wrong-1440.png');
  for (const [language, theme] of [['de', 'light'], ['en', 'light'], ['en', 'dark']]) {
    await ui(`Promise.all([window.keeper.setLanguage('${language}'), window.keeper.setTheme('${theme}')])`);
    await waitFor(async () => await ui(`document.documentElement.lang === '${language}'`), 'the setting');
    await shoot(`${language}-${theme}-unlock-wrong-1440.png`);
  }
  await ui("window.keeper.setLanguage('de')");
  await waitFor(async () => await ui(`document.documentElement.lang === 'de'`), 'the setting');
  // A board that is loading: the oldest board falls out of Recent.
  for (const theme of ['dark', 'light']) {
    await ui(`window.keeper.setTheme('${theme}')`);
    if (theme === 'dark') keeper.openBoard(ids.get('Kampagnenplan'));
    await waitFor(() => ui('document.body.classList.contains("loading")'), 'the loading state');
    await pause(400);
    fs.writeFileSync(path.join(OUT, `de-${theme}-loading-1440.png`), await compose(painter, keeper));
    written.push(`de-${theme}-loading-1440.png`);
  }
  releaseSlow?.();

  nativeTheme.themeSource = 'system';
  console.log(`wrote ${written.length} pictures to ${OUT}:\n${written.join('\n')}`);
  painter.destroy();
  keeper.win.destroy();
  finish(0);
}

main();
