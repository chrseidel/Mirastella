// The view that shows Miro, and what the pages in it and in its popups may do.
const { WebContentsView, session } = require('electron');
const { parseBoardUrl, isMiroOrigin } = require('../core/urls');

const PERMISSIONS = new Set(['clipboard-read', 'clipboard-sanitized-write', 'fullscreen']);
const WEB_PREFERENCES = { sandbox: true, contextIsolation: true, nodeIntegration: false };

const isHttps = (url) => URL.parse(url)?.protocol === 'https:';
// `isMiroOrigin` also accepts blob:https://miro.com URLs, hence the protocol check.
const allowed = (permission, url) => PERMISSIONS.has(permission) && isHttps(url) && isMiroOrigin(url);

// `onPage(url, title)` reports what the view shows; the title is null until the page sets one.
function createMiroView({ partition, handleHttps, show, onPage }) {
  const ses = session.fromPartition(partition);
  if (handleHttps) ses.protocol.handle('https', handleHttps);
  ses.setPermissionCheckHandler((_contents, permission, origin) => allowed(permission, origin));
  ses.setPermissionRequestHandler((_contents, permission, callback, details) => {
    callback(allowed(permission, details.requestingUrl));
  });

  const view = new WebContentsView({ webPreferences: { ...WEB_PREFERENCES, session: ses } });
  const contents = view.webContents;

  // The same rules hold for popups, and for their popups.
  function guard(target) {
    const httpsOnly = (details) => {
      if (details.isMainFrame && !isHttps(details.url)) details.preventDefault();
    };
    target.on('will-navigate', httpsOnly);
    target.on('will-redirect', httpsOnly);
    target.setWindowOpenHandler(({ url }) => {
      if (parseBoardUrl(url)) {
        contents.loadURL(url).catch(() => {}); // the rejection names the URL
        return { action: 'deny' };
      }
      if (!isHttps(url)) return { action: 'deny' };
      return { action: 'allow', overrideBrowserWindowOptions: { show, webPreferences: WEB_PREFERENCES } };
    });
    target.on('did-create-window', (popup) => guard(popup.webContents));
  }
  guard(contents);
  // Electron shows no "Leave site?" dialog: a beforeunload handler would silently stop a board switch.
  contents.on('will-prevent-unload', (event) => event.preventDefault());

  contents.on('did-navigate', (_event, url) => onPage(url, null));
  contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
    if (isMainFrame) onPage(url, null);
  });
  // Without an explicit title Electron makes one up from the URL.
  contents.on('page-title-updated', (_event, title, explicitSet) => {
    if (explicitSet) onPage(contents.getURL(), title);
  });

  return view;
}

module.exports = { createMiroView };
