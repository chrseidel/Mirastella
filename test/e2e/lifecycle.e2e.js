const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { BrowserWindow, Menu } = require('electron');
const { startApp, waitFor, inPage, close, xor } = require('./helpers');
const { createApp, launch } = require('../../src/main/main');
const { createLibrary, recordBoard } = require('../../src/core/library');
const store = require('../../src/core/store');

const seal = (text) => xor(Buffer.from(text)).toString('base64');
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Stands in for Electron's `app`, which the tests must not quit.
function fakeApp() {
  return Object.assign(new EventEmitter(), { quits: 0, quit() { this.quits += 1; } });
}

// A close event that records whether it was cancelled.
function closeEvent() {
  return { prevented: false, preventDefault() { this.prevented = true; } };
}

// Replaces what a window does to be seen, so that nothing shows on screen; the calls are recorded.
function watch(win, { fullScreen = false, minimized = false } = {}) {
  const calls = [];
  for (const name of ['hide', 'minimize', 'show', 'focus', 'restore']) win[name] = () => calls.push(name);
  win.isFullScreen = () => fullScreen;
  win.isMinimized = () => minimized;
  win.setFullScreen = (on) => calls.push(`fullScreen:${on}`);
  return calls;
}

exports.tests = (temp) => {
  let keeper;
  const board = (id) => keeper.getState().boards[id];

  return [
    ['when the window is destroyed the app quits, even with a popup open; a second launch then does nothing', async () => {
      keeper = await startApp(path.join(temp, 'lifecycle'));
      const app = fakeApp();
      assert.equal(launch(app, () => keeper), keeper);
      await inPage(keeper.view.webContents, 'window.open("https://login.example.com/", "signin", "width=500,height=600"); null');
      const popup = await waitFor(() => BrowserWindow.getAllWindows().find((win) => win !== keeper.win), 'a popup');
      await close(keeper);
      assert.equal(app.quits, 1);
      app.emit('second-instance'); // would throw on the destroyed window
      popup.destroy();
    }],

    ['on a Mac, closing the window hides it and the app keeps running with its boards loaded', async () => {
      keeper = await startApp(path.join(temp, 'hide'));
      const app = fakeApp();
      launch(app, () => keeper, undefined, undefined, 'darwin');
      const calls = watch(keeper.win);
      const loaded = keeper.views().length;
      const event = closeEvent();
      keeper.win.emit('close', event);
      assert.ok(event.prevented);
      assert.deepEqual(calls, ['hide']);
      assert.equal(app.quits, 0);
      assert.ok(!keeper.win.isDestroyed());
      assert.equal(keeper.views().length, loaded);
      await close(keeper);
    }],

    ['on Windows, closing the window minimizes it, so that it stays in the taskbar', async () => {
      keeper = await startApp(path.join(temp, 'minimize'));
      const app = fakeApp();
      launch(app, () => keeper, undefined, undefined, 'win32');
      const calls = watch(keeper.win);
      const event = closeEvent();
      keeper.win.emit('close', event);
      assert.ok(event.prevented);
      assert.deepEqual(calls, ['minimize']);
      assert.equal(app.quits, 0);
      await close(keeper);
    }],

    ['closing the window closes a sign-in popup with it', async () => {
      keeper = await startApp(path.join(temp, 'popup-close'));
      launch(fakeApp(), () => keeper, undefined, undefined, 'darwin');
      watch(keeper.win);
      await inPage(keeper.view.webContents, 'window.open("https://login.example.com/", "signin", "width=500,height=600"); null');
      const popup = await waitFor(() => BrowserWindow.getAllWindows().find((win) => win !== keeper.win), 'a popup');
      keeper.win.emit('close', closeEvent());
      await waitFor(() => popup.isDestroyed(), 'the popup to close');
      await close(keeper);
    }],

    ['a window closed in full screen leaves full screen first, then hides', async () => {
      keeper = await startApp(path.join(temp, 'full-screen'));
      launch(fakeApp(), () => keeper, undefined, undefined, 'darwin');
      const calls = watch(keeper.win, { fullScreen: true });
      keeper.win.emit('close', closeEvent());
      assert.deepEqual(calls, ['fullScreen:false']);
      keeper.win.emit('leave-full-screen');
      assert.deepEqual(calls, ['fullScreen:false', 'hide']);
      await close(keeper);
    }],

    ['once the app is quitting, closing the window goes through', async () => {
      for (const [platform, signal] of [['darwin', 'before-quit'], ['win32', 'before-quit'], ['win32', 'session-end']]) {
        keeper = await startApp(path.join(temp, `quitting-${platform}-${signal}`));
        const app = fakeApp();
        launch(app, () => keeper, undefined, undefined, platform);
        const calls = watch(keeper.win);
        (signal === 'session-end' ? keeper.win : app).emit(signal);
        const event = closeEvent();
        keeper.win.emit('close', event);
        assert.ok(!event.prevented, `${platform} ${signal}`);
        assert.deepEqual(calls, []);
        await close(keeper);
      }
    }],

    ['a Dock click or a second launch shows a hidden or minimized window again', async () => {
      keeper = await startApp(path.join(temp, 'reveal'));
      const app = fakeApp();
      launch(app, () => keeper, undefined, undefined, 'darwin');
      const calls = watch(keeper.win);
      app.emit('activate');
      assert.deepEqual(calls.splice(0), ['show', 'focus']);
      app.emit('second-instance');
      assert.deepEqual(calls.splice(0), ['show', 'focus']);
      keeper.win.isMinimized = () => true;
      app.emit('second-instance');
      assert.deepEqual(calls.splice(0), ['restore', 'show', 'focus']);
      await close(keeper);
    }],

    ['the Mac Window menu has Close Window, so that ⌘W hides the window', async () => {
      if (process.platform !== 'darwin') return;
      keeper = await startApp(path.join(temp, 'menu-close'));
      const items = (menu) => menu.items.flatMap((item) => [item, ...(item.submenu ? items(item.submenu) : [])]);
      const item = items(Menu.getApplicationMenu()).find((entry) => entry.label === 'Close Window');
      assert.equal(item?.role, 'close');
      await close(keeper);
    }],

    ['an unreadable library is reported, left alone, and the app quits', async () => {
      const dir = path.join(temp, 'unreadable');
      const file = path.join(dir, 'library.json');
      fs.mkdirSync(file, { recursive: true }); // reading it fails with EISDIR
      const app = fakeApp();
      const errors = [];
      const before = BrowserWindow.getAllWindows().length;
      const result = launch(app, () => createApp({ userDataDir: dir, partition: 'e2e-unreadable', show: false }),
        (title, detail) => errors.push({ title, detail }));
      assert.equal(result, null);
      assert.equal(app.quits, 1);
      assert.equal(errors.length, 1);
      assert.match(errors[0].detail, /EISDIR/);
      assert.equal(BrowserWindow.getAllWindows().length, before);
      assert.ok(fs.statSync(file).isDirectory());
      assert.deepEqual(fs.readdirSync(dir), ['library.json']);
    }],

    ['a board removed while its link is decrypted is not opened', async () => {
      const dir = path.join(temp, 'removed');
      const state = createLibrary();
      recordBoard(state, { id: 'gone=', title: 'Gone', link: seal('https://miro.com/app/board/gone=/?share_link_id=5') });
      store.save(path.join(dir, 'library.json'), state);
      keeper = await startApp(dir);
      const real = keeper.safeStorage.decryptStringAsync;
      let release;
      keeper.safeStorage.decryptStringAsync = async (bytes) => {
        await new Promise((resolve) => { release = resolve; });
        return real(bytes);
      };
      const opening = keeper.openBoard('gone=');
      await waitFor(() => release, 'the decryption');
      await inPage(keeper.win.webContents, 'window.keeper.remove("board", "gone=")');
      assert.equal(board('gone='), undefined);
      release();
      await opening;
      await pause(300);
      keeper.safeStorage.decryptStringAsync = real;
      assert.equal(board('gone='), undefined);
      assert.equal(keeper.boardOf(keeper.view.webContents), null);
      assert.ok(!keeper.views().some((view) => keeper.boardOf(view.webContents) === 'gone='));
      await close(keeper);
    }],
  ];
};
