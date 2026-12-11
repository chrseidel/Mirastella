// The views that show Miro, and what the pages in them and in their popups may do.
const path = require('node:path');
const { WebContentsView, session } = require('electron');
const { parseBoardUrl, isMiroOrigin } = require('../core/urls');

const PERMISSIONS = new Set(['clipboard-read', 'clipboard-sanitized-write', 'fullscreen']);
const WEB_PREFERENCES = { sandbox: true, contextIsolation: true, nodeIntegration: false };
// Only the views get the prompt preload; it acts in their top frame on https://miro.com alone.
const VIEW_PREFERENCES = { ...WEB_PREFERENCES, preload: path.join(__dirname, '../preload/miro.js') };
const ABORTED = -3; // net::ERR_ABORTED: a newer navigation took over, nothing failed
// All that a link may hand to the system: never files or other apps' own schemes.
const BROWSER_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

const isHttps = (url) => URL.parse(url)?.protocol === 'https:';
// `isMiroOrigin` also accepts blob:https://miro.com URLs, hence the protocol check.
const allowed = (permission, url) => PERMISSIONS.has(permission) && isHttps(url) && isMiroOrigin(url);

// Once per app: every Miro view shares this session and its rules.
function miroSession({ partition, handleHttps }) {
  const ses = session.fromPartition(partition);
  if (handleHttps) ses.protocol.handle('https', handleHttps);
  ses.setPermissionCheckHandler((_contents, permission, origin) => allowed(permission, origin));
  ses.setPermissionRequestHandler((_contents, permission, callback, details) => {
    callback(allowed(permission, details.requestingUrl));
  });
  return ses;
}

// `onPage(url, title)` reports what the view shows; the title is null until the page sets one.
// `onBroken()` reports a crashed renderer or a failed load: the view is no use any more.
// `onLoading(busy)` reports when the page (its main frame) starts and stops loading.
// `openExternal(url)` opens a link in the default browser.
// Returns the view and `release()`, which removes the listeners and closes the page.
// `offscreen` is for `npm run shots` only.
function createMiroView({
  session: ses, show, onPage, onBroken, openExternal, onLoading = () => {}, offscreen = false,
}) {
  const view = new WebContentsView({ webPreferences: { ...VIEW_PREFERENCES, session: ses, offscreen } });
  const contents = view.webContents;
  const listeners = [];
  const on = (name, listener) => {
    contents.on(name, listener);
    listeners.push([name, listener]);
  };

  // The same rules hold for popups, and for their popups.
  function guard(target) {
    const httpsOnly = (details) => {
      if (details.isMainFrame && !isHttps(details.url)) details.preventDefault();
    };
    target.on('will-navigate', httpsOnly);
    target.on('will-redirect', httpsOnly);
    target.setWindowOpenHandler(({ url, disposition }) => {
      if (parseBoardUrl(url)) {
        if (!contents.isDestroyed()) contents.loadURL(url).catch(() => {}); // the rejection names the URL
        return { action: 'deny' };
      }
      // Sign-in opens a sized window ('new-window'), which needs this app's session, as do Miro's
      // own pages. Anything else is a link, and goes to the browser.
      if (isHttps(url) && (disposition === 'new-window' || isMiroOrigin(url))) {
        return { action: 'allow', overrideBrowserWindowOptions: { show, webPreferences: WEB_PREFERENCES } };
      }
      // The rejection names the URL, so it is dropped.
      if (BROWSER_PROTOCOLS.has(URL.parse(url)?.protocol)) openExternal(url).catch(() => {});
      return { action: 'deny' };
    });
    target.on('did-create-window', (popup) => guard(popup.webContents));
  }
  guard(contents);
  // Electron shows no "Leave site?" dialog: a beforeunload handler would silently stop a board switch.
  on('will-prevent-unload', (event) => event.preventDefault());

  on('did-navigate', (_event, url) => onPage(url, null));
  on('did-navigate-in-page', (_event, url, isMainFrame) => {
    if (isMainFrame) onPage(url, null);
  });
  // Without an explicit title Electron makes one up from the URL.
  on('page-title-updated', (_event, title, explicitSet) => {
    if (explicitSet) onPage(contents.getURL(), title);
  });
  // Only the page itself: a frame loading inside a board is no loading board.
  on('did-start-loading', () => {
    if (contents.isLoadingMainFrame()) onLoading(true);
  });
  on('did-stop-loading', () => onLoading(false));
  on('render-process-gone', () => onBroken());
  on('did-fail-load', (_event, errorCode, _description, _url, isMainFrame) => {
    if (isMainFrame && errorCode !== ABORTED) onBroken();
  });

  function release() {
    if (contents.isDestroyed()) return;
    for (const [name, listener] of listeners) contents.removeListener(name, listener);
    // `close` does not wait for beforeunload, so a page cannot keep itself alive.
    contents.close();
  }

  return { view, release };
}

module.exports = { miroSession, createMiroView };
