// Shared by the e2e files: an app on a temporary directory, with every https request served locally.
const fs = require('node:fs');
const path = require('node:path');
const { createApp } = require('../../src/main/main');

const fixture = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');
const BOARD_PAGE = fixture('board.html');
const UNLOAD_PAGE = fixture('unload.html'); // served for board `busy=`; board `fail=` fails to load
const LOCKED_PAGE = fixture('locked.html'); // served for boards whose id starts with `locked`
const SIDEBAR_PAGE = fixture('sidebar.html'); // served for boards whose id starts with `sidebar`
const SLOW_MS = 1500; // boards whose id starts with `slow` answer this late
// Board `framed=` holds the locked page in a frame of another origin.
const FRAMED_PAGE = '<title>Framed - Miro</title><iframe src="https://elsewhere.test/locked"></iframe>';
const html = (body) => new Response(body, { headers: { 'content-type': 'text/html' } });

// Reversible and visibly not the plain text; no Keychain involved.
const xor = (bytes) => Buffer.from(bytes.map((byte) => byte ^ 0x5a));
function fakeSafeStorage() {
  const storage = {
    available: true,
    isAsyncEncryptionAvailable: async () => storage.available,
    encryptStringAsync: async (text) => xor(Buffer.from(text)),
    decryptStringAsync: async (bytes) => ({ result: xor(bytes).toString(), shouldReEncrypt: false }),
  };
  return storage;
}

let partitions = 0;

// Resolves once the first page has loaded. Electron's `loadURL` may otherwise resolve on that
// page's `did-finish-load`, so an `openLink` called too early would look finished before it is.
// `answer` is what the confirmation gets; without `officialSettings` nothing is offered for import.
// The locale is fixed, so that the tests do not depend on the machine's language.
// `unlockTimeout` is how long the unlock card waits on Miro before it gives way to Miro's own prompt.
async function startApp(userDataDir, {
  officialSettings, answer = false, encryption = true, locale = 'en-US', unlockTimeout,
  // Whether Miro treats the user as a guest; a test changes it. `'broken'`: the check gets no answer.
  account = { signedOut: false },
} = {}) {
  const safeStorage = fakeSafeStorage();
  safeStorage.available = encryption;
  // A stand-in for the native confirmation, which would show on screen.
  const native = { answer, asked: [] };
  const browsed = []; // what was handed to the default browser, which stays closed
  const keeper = createApp({
    userDataDir,
    partition: `e2e-${++partitions}`, // no `persist:` prefix, so it lives in memory
    show: false,
    safeStorage,
    officialSettings,
    locale,
    unlockTimeout,
    openExternal: async (url) => { browsed.push(url); },
    confirm: async (question) => {
      native.asked.push(question);
      return native.answer;
    },
    handleHttps: (request) => {
      const url = new URL(request.url);
      if (url.origin !== 'https://miro.com') return html(url.pathname === '/locked' ? LOCKED_PAGE : '<title>Elsewhere</title>');
      // Miro sends a guest from its app to the signup page.
      if (url.pathname === '/app/' && account.signedOut === 'broken') return Response.error();
      if (url.pathname === '/app/' && account.signedOut) return Response.redirect(`${url.origin}/signup/`, 302);
      if (url.pathname === '/signup/' || url.pathname === '/login/') return html('<title>Sign up | Miro</title>');
      if (url.searchParams.has('redirect')) return Response.redirect(`${url.origin}${url.pathname}`, 302);
      if (url.pathname === '/app/board/fail=/') return Response.error();
      if (url.pathname.startsWith('/app/board/locked')) return html(LOCKED_PAGE);
      if (url.pathname.startsWith('/app/board/sidebar')) return html(SIDEBAR_PAGE);
      if (url.pathname === '/app/board/framed=/') return html(FRAMED_PAGE);
      if (url.pathname.startsWith('/app/board/slow')) {
        return new Promise((resolve) => setTimeout(() => resolve(html(BOARD_PAGE)), SLOW_MS));
      }
      return html(url.pathname === '/app/board/busy=/' ? UNLOAD_PAGE : BOARD_PAGE);
    },
  });
  // `view` is a getter for the shown view, so the app object itself is handed on.
  const shown = () => keeper.view?.webContents;
  await waitFor(() => shown() && shown().getURL() !== '' && !shown().isLoading(), 'the first page');
  return Object.assign(keeper, { safeStorage, native, browsed });
}

async function waitFor(check, what, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

const inPage = (contents, code) => contents.executeJavaScript(code, true);
const header = (keeper) => inPage(keeper.win.webContents, 'document.querySelector("#breadcrumb")?.textContent');

async function close(keeper) {
  const closed = new Promise((resolve) => keeper.win.once('closed', resolve));
  keeper.win.destroy();
  await closed;
}

module.exports = { startApp, waitFor, inPage, header, close, xor };
