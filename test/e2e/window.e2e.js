const assert = require('node:assert/strict');
const path = require('node:path');
const { BrowserWindow, Menu, clipboard } = require('electron');
const { startApp, waitFor, inPage, header, close } = require('./helpers');

const SHARED = 'https://miro.com/app/board/a=/?share_link_id=1';

exports.tests = (temp) => {
  let keeper;
  const ui = (code) => inPage(keeper.win.webContents, code);
  const page = (code) => inPage(keeper.view.webContents, code);
  const url = () => keeper.view.webContents.getURL();
  const settled = (target) => waitFor(() => url() === target && !keeper.view.webContents.isLoading(), target);
  const popups = () => BrowserWindow.getAllWindows().filter((win) => win !== keeper.win);
  const menuItem = (label) => Menu.getApplicationMenu().items
    .flatMap((item) => item.submenu?.items ?? [])
    .find((item) => item.label === label);

  return [
    ['one sandboxed window, with the Miro view beside the sidebar', async () => {
      keeper = await startApp(path.join(temp, 'window'));
      await settled('https://miro.com/app/');
      assert.equal(BrowserWindow.getAllWindows().length, 1);
      for (const contents of [keeper.win.webContents, keeper.view.webContents]) {
        const preferences = contents.getLastWebPreferences();
        assert.equal(preferences.sandbox, true);
        assert.equal(preferences.contextIsolation, true);
        assert.equal(preferences.nodeIntegration, false);
      }
      // The sidebar was never dragged: a tenth of the window, within 232 and 320, in main and UI alike.
      for (const [width, height, x] of [[1000, 700, 232], [2563, 600, 256], [3400, 600, 320], [1100, 600, 232]]) {
        keeper.win.setContentSize(width, height);
        await waitFor(() => {
          const bounds = keeper.view.getBounds();
          return bounds.x === x && bounds.y === 52 && bounds.width === width - x && bounds.height === height - 52;
        }, `view bounds at ${width}x${height}`);
        await waitFor(async () => await ui('innerWidth') === width
          && await ui('document.querySelector("aside").getBoundingClientRect().width') === x, `the sidebar at ${width}`);
      }
      assert.equal(keeper.getState().sidebarWidth, null);
    }],

    ['the UI gets window.keeper and no secrets; Miro gets nothing', async () => {
      await keeper.openLink(SHARED);
      assert.deepEqual(await ui('Object.keys(window.keeper).sort()'),
        ['addBoard', 'addFolder', 'answerOffer', 'back', 'clipboardLink', 'closeCard', 'copyInvite', 'copyPassword', 'forward', 'getState', 'home', 'move',
          'onFocusSearch', 'onState', 'openBoard', 'openCard', 'openLink', 'overlay', 'remove', 'renameFolder', 'revealPassword',
          'setLanguage', 'setPassword', 'setSidebar', 'setTheme', 'showMiroPrompt', 'signIn', 'skipSignIn', 'toggleFolder', 'undo', 'unlock']);
      const state = await ui('window.keeper.getState()');
      assert.deepEqual(state.boards['a='],
        { id: 'a=', title: 'Sprint Retro', folderId: 'inbox', favorite: false, order: 0, protected: false, hasLink: true, hasPassword: false });
      assert.equal(await ui('typeof require'), 'undefined');
      assert.equal(await page('typeof window.keeper + typeof require'), 'undefinedundefined');
      assert.equal(await header(keeper), 'Inbox / Sprint Retro');
    }],

    ['the UI can open boards and the home page, and hide the view', async () => {
      await ui('window.keeper.home()');
      await settled('https://miro.com/app/');
      await waitFor(async () => await header(keeper) === '', 'an empty header');
      await ui('window.keeper.openBoard("a=")');
      await settled(SHARED);
      assert.equal(await ui('window.keeper.openLink("https://example.com/")'), false);
      assert.equal(await ui('window.keeper.openLink("https://miro.com/app/board/d=/")'), true);
      assert.equal(url(), 'https://miro.com/app/board/d=/');
      await ui('window.keeper.overlay(true)');
      await waitFor(() => !keeper.view.getVisible(), 'a hidden view');
      await ui('window.keeper.overlay(false)');
      await waitFor(() => keeper.view.getVisible(), 'a visible view');
    }],

    ['the UI window never leaves its own page', async () => {
      const before = keeper.win.webContents.getURL();
      await ui('location.href = "https://miro.com/app/"; null');
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.equal(keeper.win.webContents.getURL(), before);
    }],

    ['the menu opens the clipboard link and the home page', async () => {
      assert.equal(menuItem('Open Link from Clipboard').accelerator, 'CmdOrCtrl+L');
      assert.equal(menuItem('Miro Home').accelerator, 'Shift+CmdOrCtrl+H');
      assert.ok(Menu.getApplicationMenu().items.some((item) => item.role?.toLowerCase() === 'editmenu'));
      const real = clipboard.readText;
      clipboard.readText = async () => '  https://miro.com/app/board/e=/\n'; // the real clipboard stays untouched
      try {
        menuItem('Open Link from Clipboard').click();
        await settled('https://miro.com/app/board/e=/');
      } finally {
        clipboard.readText = real;
      }
      menuItem('Miro Home').click();
      await settled('https://miro.com/app/');
    }],

    ['only https pages are loaded', async () => {
      await page('location.href = "http://miro.com/app/board/plain=/"; null');
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.equal(url(), 'https://miro.com/app/');
    }],

    ['a board popup opens in the view', async () => {
      await page('window.open("https://miro.com/app/board/p=/"); null');
      await settled('https://miro.com/app/board/p=/');
      assert.equal(popups().length, 0);
    }],

    ['a link on a board opens in the default browser, not in the app', async () => {
      await page(`window.open("https://example.com/a"); window.open("http://example.com/b", "_blank", "noopener,noreferrer");
        window.open("mailto:someone@example.com"); null`);
      await page(`const link = Object.assign(document.createElement("a"), { href: "https://example.com/c", target: "_blank" });
        document.body.append(link); link.click(); link.remove(); null`);
      await waitFor(() => keeper.browsed.length === 4, 'four links in the browser');
      assert.deepEqual([...keeper.browsed].sort(),
        ['http://example.com/b', 'https://example.com/a', 'https://example.com/c', 'mailto:someone@example.com']);
      assert.equal(popups().length, 0);
    }],

    ['nothing else reaches the system', async () => {
      const before = keeper.browsed.length;
      await page('window.open("about:blank"); window.open("file:///etc/hosts"); window.open("vscode://x"); null');
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.equal(keeper.browsed.length, before);
      assert.equal(popups().length, 0);
    }],

    ['sized popups, as sign-in uses them, open in the app and share the session', async () => {
      const before = keeper.browsed.length;
      await page('window.open("https://login.example.com/", "signin", "width=500,height=600"); null');
      const popup = await waitFor(() => popups()[0], 'a popup');
      await waitFor(() => popup.webContents.getTitle() === 'Elsewhere', 'the popup page');
      assert.equal(popup.webContents.session, keeper.view.webContents.session);
      assert.equal(popup.webContents.getLastWebPreferences().sandbox, true);
      assert.equal(popup.webContents.getLastWebPreferences().nodeIntegration, false);
      await inPage(popup.webContents, 'window.open("https://miro.com/app/board/q=/"); null');
      await settled('https://miro.com/app/board/q=/');
      assert.equal(keeper.browsed.length, before);
      popup.destroy();
    }],

    ['only https://miro.com gets the clipboard and fullscreen, and nothing else', async () => {
      const query = (name) => `navigator.permissions.query({ name: "${name}" }).then((status) => status.state)`;
      assert.equal(await page(query('clipboard-read')), 'granted');
      assert.equal(await page(query('geolocation')), 'denied');
      assert.equal(await page(query('notifications')), 'denied');
      assert.equal(await page('Notification.requestPermission()'), 'denied');
      keeper.view.webContents.loadURL('https://example.com/').catch(() => {});
      await settled('https://example.com/');
      assert.equal(await page(query('clipboard-read')), 'denied');
      await close(keeper);
    }],

    ['the menu names the app Mirastella', async () => {
      keeper = await startApp(path.join(temp, 'window-menu'));
      assert.ok(menuItem('Quit Mirastella'));
      await close(keeper);
    }],
  ];
};
