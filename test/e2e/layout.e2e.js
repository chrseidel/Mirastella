const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Menu } = require('electron');
const { startApp, waitFor, inPage, header, close } = require('./helpers');

const BOARD = 'https://miro.com/app/board/a=/';
const WIDTH = 1000;
const HEIGHT = 700;
const TOP = 52;
const RAIL = 52; // the collapsed sidebar

exports.tests = (temp) => {
  const dir = path.join(temp, 'layout');
  let keeper;
  const ui = (code) => inPage(keeper.win.webContents, code);
  const saved = () => JSON.parse(fs.readFileSync(path.join(dir, 'library.json'), 'utf8'));
  const sidebar = () => [saved().sidebarWidth, saved().sidebarCollapsed];
  const box = (selector) => ui(`document.querySelector('${selector}').getBoundingClientRect().toJSON()`);
  const asideWidth = async () => (await box('aside')).width;
  const toggleItem = () => Menu.getApplicationMenu().items
    .find((item) => item.label === 'View')?.submenu.items.find((item) => item.label === 'Toggle Sidebar');

  // The Miro view starts at `x` and fills the window to its right and bottom edges.
  async function viewStartsAt(x) {
    const expected = { x, y: TOP, width: WIDTH - x, height: HEIGHT - TOP };
    let seen;
    await waitFor(() => {
      seen = keeper.view.getBounds();
      return Object.entries(expected).every(([key, value]) => seen[key] === value);
    }, 'the view bounds').catch(() => assert.deepEqual(seen, expected));
  }

  async function start() {
    keeper = await startApp(dir);
    keeper.win.setContentSize(WIDTH, HEIGHT);
    await waitFor(async () => await ui('innerWidth') === WIDTH, 'the window size');
  }

  // Real input events, so that pointer capture is the browser's own.
  const mouse = (type, x, held = true) => keeper.win.webContents.sendInputEvent({
    type, x, y: 300, button: 'left', clickCount: 1, modifiers: held ? ['leftButtonDown'] : [],
  });
  const asideIs = (width) => waitFor(async () => await asideWidth() === width, `a sidebar ${width} wide`);
  async function grab() {
    const handle = await box('#resizer');
    const x = Math.round(handle.x + handle.width / 2);
    mouse('mouseDown', x);
    await waitFor(() => !keeper.view.getVisible(), 'a hidden view during the drag');
    return x - await asideWidth(); // how far the pointer is from the edge it drags
  }
  const released = () => waitFor(() => keeper.view.getVisible(), 'the view after the drag');

  return [
    ['the top bar has the breadcrumb at its left and the buttons at its right end; the footer is the sidebar\'s', async () => {
      await start();
      await viewStartsAt(232);
      assert.equal(await ui('document.querySelector("footer").parentElement.tagName'), 'ASIDE');
      assert.equal((await box('footer')).bottom, HEIGHT);
      for (const id of ['breadcrumb', 'status', 'copy-invite', 'edit-password']) {
        assert.equal(await ui(`document.querySelector('#${id}').closest('header') !== null`), true, id);
      }
      const bar = await box('header');
      const crumbs = await box('#breadcrumb');
      const invite = await box('#copy-invite');
      const password = await box('#edit-password');
      const forward = await box('#forward');
      assert.ok(crumbs.left - forward.right <= 12 && forward.left - bar.left <= 80, 'breadcrumb at the left, after the arrows');
      assert.ok(bar.right - password.right <= 20 && password.right <= bar.right, 'password button at the right end');
      assert.ok(invite.right <= password.left && password.left - invite.right <= 12, 'invite beside it');
      assert.equal((await box('aside')).height, HEIGHT);
    }],

    ['a long breadcrumb is cut off and the buttons stay, even when the top bar is narrowest', async () => {
      await keeper.openLink(BOARD);
      const title = 'A very long board title '.repeat(20).trim();
      await inPage(keeper.view.webContents, `document.title = ${JSON.stringify(title)}`);
      await waitFor(async () => (await header(keeper)).endsWith(title), 'the long title');
      const [minWidth] = keeper.win.getMinimumSize();
      keeper.win.setContentSize(minWidth, HEIGHT);
      await ui('window.keeper.setSidebar({ width: 320 })');
      await waitFor(async () => await ui('innerWidth') === minWidth && await asideWidth() === 320, 'the narrow bar');
      assert.equal(await ui('{ const e = document.querySelector("#breadcrumb"); e.scrollWidth > e.clientWidth }'), true);
      assert.ok((await box('#edit-password')).right <= minWidth);
      assert.ok((await box('#copy-invite')).left >= (await box('header')).left);
      assert.ok((await box('#edit-password')).height < TOP, 'one line');
      keeper.win.setContentSize(WIDTH, HEIGHT);
      await ui('window.keeper.setSidebar({ width: 280 })');
      await viewStartsAt(280);
    }],

    ['a click on the handle without a drag keeps the default width', async () => {
      await close(keeper);
      fs.rmSync(path.join(dir, 'library.json'));
      await start();
      const offset = await grab();
      mouse('mouseUp', 232 + offset, false);
      await released();
      assert.equal(keeper.getState().sidebarWidth, null);
      // Nor does a drag that ends where it began; the width goes on following the window.
      await grab();
      mouse('mouseMove', 300 + offset);
      await asideIs(300);
      mouse('mouseMove', 232 + offset);
      await asideIs(232);
      mouse('mouseUp', 232 + offset, false);
      await released();
      keeper.win.setContentSize(2600, HEIGHT);
      await asideIs(260);
      assert.equal(keeper.view.getBounds().x, 260);
      assert.equal(keeper.getState().sidebarWidth, null);
      keeper.win.setContentSize(WIDTH, HEIGHT);
      await asideIs(232);
      await keeper.openLink(BOARD);
    }],

    ['dragging the handle resizes the sidebar, within its limits, until the button is released', async () => {
      let offset = await grab();
      mouse('mouseMove', 300 + offset);
      await asideIs(300);
      mouse('mouseMove', 900); // far over the space of the Miro view
      await asideIs(320);
      mouse('mouseMove', 20);
      await asideIs(232);
      // A change from the page must not undo the width being dragged.
      await inPage(keeper.view.webContents, 'document.title = "Retro - Miro"');
      await waitFor(() => keeper.getState().boards['a='].title === 'Retro', 'the new title');
      assert.equal(await asideWidth(), 232);
      mouse('mouseMove', 310 + offset);
      await asideIs(310);
      mouse('mouseUp', 310 + offset, false);
      await released();
      await viewStartsAt(310);
      assert.deepEqual(sidebar(), [310, false]);
      mouse('mouseMove', 250, false);
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(await asideWidth(), 310);

      offset = await grab();
      mouse('mouseMove', 260 + offset);
      mouse('mouseUp', 260 + offset, false);
      await released();
      await viewStartsAt(260);
      assert.deepEqual(sidebar(), [260, false]);
    }],

    ['a drag whose release got lost ends at the next move without the button', async () => {
      const offset = await grab();
      mouse('mouseMove', 290 + offset);
      await asideIs(290);
      mouse('mouseMove', 450, false);
      await released();
      await viewStartsAt(290);
      assert.deepEqual(sidebar(), [290, false]);
      mouse('mouseUp', 450, false);
    }],

    ['collapsing leaves a 52 px rail beside the view; expanding restores the saved width', async () => {
      await ui('document.querySelector("#toggle-sidebar").click()');
      await viewStartsAt(RAIL);
      await waitFor(async () => await asideWidth() === RAIL, 'the rail');
      assert.ok((await box('#toggle-sidebar')).width > 0, 'the toggle stays');
      assert.equal((await box('header')).width, WIDTH);
      assert.deepEqual(sidebar(), [290, true]);
      await ui('document.querySelector("#toggle-sidebar").click()');
      await viewStartsAt(290);
      await asideIs(290);
      assert.deepEqual(sidebar(), [290, false]);
    }],

    ['View > Toggle Sidebar does the same, also in the middle of a drag', async () => {
      assert.equal(toggleItem().accelerator, 'Shift+CmdOrCtrl+B');
      await grab();
      toggleItem().click();
      await viewStartsAt(RAIL);
      await released();
      toggleItem().click();
      await viewStartsAt(290);
      mouse('mouseUp', 290, false);
    }],

    ['width and collapsed state survive a restart', async () => {
      toggleItem().click();
      await viewStartsAt(RAIL);
      await close(keeper);
      await start();
      await viewStartsAt(RAIL);
      await waitFor(async () => await asideWidth() === RAIL, 'the rail');
      await ui('window.keeper.setSidebar({ collapsed: false })');
      await viewStartsAt(290);
      await close(keeper);
      await start();
      await viewStartsAt(290);
      await asideIs(290);
      await close(keeper);
    }],
  ];
};
