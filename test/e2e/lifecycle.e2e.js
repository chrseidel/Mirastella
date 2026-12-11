const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { BrowserWindow } = require('electron');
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

exports.tests = (temp) => {
  let keeper;
  const board = (id) => keeper.getState().boards[id];

  return [
    ['closing the window quits, even with a popup open; a second launch then does nothing', async () => {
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
