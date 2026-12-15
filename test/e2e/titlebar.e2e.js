const assert = require('node:assert/strict');
const path = require('node:path');
const { Menu } = require('electron');
const { startApp, waitFor, inPage, header, close } = require('./helpers');

const link = (id) => `https://miro.com/app/board/${id}/`;
const TOP = 52; // the height of the top row
const LIGHTS = 84; // the traffic lights lie left of this, in the top row
const RAIL = 52; // the collapsed sidebar
const HEIGHT = 700;

exports.tests = (temp) => {
  const dir = path.join(temp, 'titlebar');
  let keeper;
  const contents = {}; // the webContents each board was first loaded in
  let loads = 0; // navigations started in board a's page

  const ui = (code) => inPage(keeper.win.webContents, code);
  const shown = () => keeper.view.webContents;
  const menuItem = (label) => Menu.getApplicationMenu().items
    .flatMap((item) => item.submenu?.items ?? [])
    .find((item) => item.label === label);
  const click = (id) => ui(`document.querySelector('#${id}').click()`);
  const arrows = () => ui('[!document.querySelector("#back").disabled, !document.querySelector("#forward").disabled]');
  const arrowsAre = async (...expected) => {
    let seen;
    await waitFor(async () => {
      seen = await arrows();
      return String(seen) === String(expected);
    }, 'the arrows').catch(() => assert.deepEqual(seen, expected));
  };
  const showing = (id) => waitFor(async () => shown() === contents[id]
    && await ui(`document.querySelector('.row.active')?.dataset.id`) === id, `board ${id}`);

  async function open(id, title) {
    await keeper.openLink(link(id));
    contents[id] = shown();
    await inPage(contents[id], `document.title = ${JSON.stringify(`${title} - Miro`)}`);
    await waitFor(async () => await header(keeper) === `Inbox / ${title}`, `the title of ${id}`);
  }

  // What is on screen in the top row: every control and text, with its box.
  const topRow = () => ui(`[...document.querySelectorAll('button, input, #breadcrumb, #status, #save-offer > span')]
    .map((element) => ({ name: element.id || element.textContent, ...element.getBoundingClientRect().toJSON() }))
    .filter((box) => box.width > 0 && box.height > 0 && box.top < ${TOP})`);

  // Nothing under the traffic lights (unless `inset` is 0), nothing outside the window or on each other.
  async function clean(inset, what) {
    const boxes = await topRow();
    const width = await ui('innerWidth');
    for (const box of boxes) {
      assert.ok(box.left >= inset, `${what}: ${box.name} at x ${box.left}`);
      assert.ok(box.right <= width, `${what}: ${box.name} ends at ${box.right} of ${width}`);
      assert.ok(box.bottom <= TOP, `${what}: ${box.name} reaches y ${box.bottom}`);
    }
    boxes.sort((a, b) => a.left - b.left);
    boxes.reduce((before, box) => {
      assert.ok(box.left >= before.right - 0.5, `${what}: ${box.name} overlaps ${before.name}`);
      return box;
    });
    return boxes.map((box) => box.name);
  }

  async function size(width, sidebarWidth, collapsed = false) {
    keeper.win.setContentSize(width, HEIGHT);
    await ui(`window.keeper.setSidebar({ width: ${sidebarWidth}, collapsed: ${collapsed} })`);
    await waitFor(async () => await ui('innerWidth') === width
      && await ui('document.querySelector("aside").getBoundingClientRect().width') === (collapsed ? RAIL : sidebarWidth),
    'the new size');
  }

  const inHeader = (id) => ui(`document.querySelector('#${id}').closest('header') !== null`);
  const region = (selector) => ui(`getComputedStyle(document.querySelector('${selector}')).getPropertyValue('-webkit-app-region')`);

  return [
    ['the title bar is hidden, with the traffic lights centred in the top row', async () => {
      keeper = await startApp(dir);
      await size(1000, 280);
      const [, height] = keeper.win.getSize();
      assert.equal(height, keeper.win.getContentSize()[1], 'no title bar of its own');
      assert.deepEqual(keeper.win.getWindowButtonPosition(), { x: 20, y: (TOP - 14) / 2 });
      assert.equal(keeper.view.getBounds().y, TOP);
      for (const selector of ['aside .titlebar', 'header']) {
        const row = await ui(`document.querySelector('${selector}').getBoundingClientRect().toJSON()`);
        assert.deepEqual([row.top, row.height], [0, TOP], selector);
      }
    }],

    ['open, the sidebar\'s top row has its title and the toggle; the arrows lead the top bar', async () => {
      assert.equal(await inHeader('toggle-sidebar'), false);
      for (const id of ['back', 'forward']) assert.equal(await inHeader(id), true, id);
      const box = (id) => ui(`document.querySelector('#${id}').getBoundingClientRect().toJSON()`);
      const [back, forward, toggle] = [await box('back'), await box('forward'), await box('toggle-sidebar')];
      assert.ok(toggle.right <= 280 && toggle.right >= 280 - 12, 'the toggle at the right end');
      assert.ok(back.left >= 280 && back.left <= 280 + 16 && back.right <= forward.left, 'the arrows first, in this order');
      assert.equal(await ui('document.querySelector("#open-link").textContent'), 'Open board', 'the button says what it does');
      // Miro home: no breadcrumb.
      assert.deepEqual(await clean(LIGHTS, 'open'), ['open-link', 'toggle-sidebar', 'back', 'forward', 'copy-invite', 'edit-password']);
    }],

    ['only empty space and text drag the window; every control does not', async () => {
      assert.equal(await region('aside .titlebar'), 'drag');
      assert.equal(await region('header'), 'drag');
      for (const selector of ['#back', '#forward', '#toggle-sidebar', '#open-link', '#rail-open-link', '#copy-invite', '#edit-password',
        '#save-offer-save', '#save-offer-dismiss', '#search', '#add', '#resizer', '#status']) {
        assert.equal(await region(selector), 'no-drag', selector);
      }
    }],

    ['collapsed, the top bar spans the window, clear of the traffic lights; the toggle tops the rail', async () => {
      await click('toggle-sidebar');
      await waitFor(() => keeper.view.getBounds().x === RAIL, 'the rail beside the view');
      assert.equal(keeper.view.getBounds().y, TOP);
      const names = await clean(LIGHTS, 'collapsed');
      assert.deepEqual(names.slice(0, 2), ['back', 'forward']);
      const toggle = await ui('document.querySelector("#toggle-sidebar").getBoundingClientRect().toJSON()');
      assert.ok(toggle.top >= TOP && toggle.left >= 0 && toggle.right <= RAIL, 'the toggle in the rail');
      assert.equal(await region('aside .titlebar'), 'no-drag', 'the rail moves no window');
    }],

    ['in full screen there are no traffic lights and no inset', async () => {
      // A hidden window cannot go full screen without showing itself: only the events are sent.
      const left = () => ui('document.querySelector("#back").getBoundingClientRect().left');
      keeper.win.emit('enter-full-screen');
      await waitFor(async () => await left() < 16, 'no inset');
      await clean(0, 'full screen');
      keeper.win.emit('leave-full-screen');
      await waitFor(async () => await left() >= LIGHTS, 'the inset again');
      await clean(LIGHTS, 'after full screen');
      await click('toggle-sidebar');
      await waitFor(() => keeper.view.getBounds().x === 280, 'the sidebar open again');
    }],

    ['at the minimum width every button stays, with the save offer and a message', async () => {
      await keeper.openLink(link('lockedbar='));
      const page = shown();
      const has = (testid) => inPage(page, `Boolean(document.querySelector('[data-testid="${testid}"]'))`);
      await waitFor(() => has('rtb-password-access-input__set-btn'), 'the prompt');
      await inPage(page, `document.querySelector('[data-testid="rtb-password-access-input__input"]').select(); null`);
      await inPage(page, `document.querySelector('[data-testid="rtb-password-access-input__input"]').focus(); null`);
      await page.insertText('open sesame');
      await inPage(page, `document.querySelector('[data-testid="rtb-password-access-input__set-btn"]').click(); null`);
      await waitFor(() => ui('!document.querySelector("#save-offer").hidden'), 'the save offer');
      const [minWidth] = keeper.win.getMinimumSize();
      const buttons = ['back', 'forward', 'save-offer-save', 'save-offer-dismiss', 'copy-invite', 'edit-password'];
      const message = 'Encryption unavailable, password not saved';
      await ui(`document.querySelector('#status').textContent = '${message}'`);
      for (const [sidebarWidth, collapsed] of [[232, false], [320, false], [320, true]]) {
        await size(minWidth, sidebarWidth, collapsed);
        const what = `sidebar ${collapsed ? 'collapsed' : sidebarWidth}`;
        const names = await clean(LIGHTS, what);
        for (const id of buttons) assert.ok(names.includes(id), `${what}: ${id} is visible`);
        assert.ok(await ui('document.querySelector("#toggle-sidebar").getBoundingClientRect().width') > 0, `${what}: the toggle`);
        const clipped = await ui(`[...document.querySelectorAll('button')]
          .filter((button) => button.scrollWidth > button.clientWidth).map((button) => button.id)`);
        assert.deepEqual(clipped, [], what);
        if (sidebarWidth === 232) assert.ok(names.includes('status'), 'the message is there');
      }
      // Narrow, the question gives way to a button that asks on its own; wide, it is asked.
      const question = () => ui('document.querySelector("#save-offer > span").getBoundingClientRect().width');
      await size(minWidth, 320);
      assert.equal(await question(), 0);
      await size(1280, 280);
      assert.ok(await question() > 100);
      await click('save-offer-dismiss');
      await waitFor(() => ui('document.querySelector("#save-offer").hidden'), 'the offer dismissed');
      await close(keeper);
    }],

    ['back and forward step through the viewed boards without reloading them', async () => {
      keeper = await startApp(path.join(temp, 'arrows'));
      await arrowsAre(false, false);
      await open('a=', 'Alpha');
      await arrowsAre(false, false); // Miro home is no entry
      await inPage(contents['a='], 'window.marker = "kept"');
      contents['a='].on('did-start-navigation', () => { loads += 1; });
      await open('b=', 'Bravo');
      await arrowsAre(true, false);

      await click('back');
      await showing('a=');
      await arrowsAre(false, true);
      assert.equal(await header(keeper), 'Inbox / Alpha');
      assert.equal(await inPage(shown(), 'window.marker'), 'kept');
      assert.equal(loads, 0);
      assert.equal(keeper.getState().lastBoardId, 'a=');

      // A title change is no new visit.
      await inPage(contents['a='], 'document.title = "Alpha 2 - Miro"');
      await waitFor(async () => await header(keeper) === 'Inbox / Alpha 2', 'the new title');
      await arrowsAre(false, true);

      await click('forward');
      await showing('b=');
      await arrowsAre(true, false);
    }],

    ['the menu goes back and forward too', async () => {
      assert.equal(menuItem('Back').accelerator, 'Alt+CmdOrCtrl+Left');
      assert.equal(menuItem('Forward').accelerator, 'Alt+CmdOrCtrl+Right');
      assert.deepEqual(await ui('[document.querySelector("#back").title, document.querySelector("#forward").title]'),
        ['Back (⌥⌘←)', 'Forward (⌥⌘→)']);
      menuItem('Back').click();
      await showing('a=');
      menuItem('Forward').click();
      await showing('b=');
      menuItem('Forward').click(); // nowhere to go
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(shown(), contents['b=']);
    }],

    ['from Miro home, back returns to the last board; a board change inside a page counts', async () => {
      menuItem('Miro Home').click();
      await waitFor(async () => await header(keeper) === '', 'home');
      await arrowsAre(true, false);
      await click('back');
      await showing('b=');
      await arrowsAre(true, false);

      await inPage(contents['b='], 'history.pushState({}, "", "/app/board/c=/")');
      await waitFor(() => keeper.getState().lastBoardId === 'c=', 'board c');
      await click('back'); // b is no longer loaded: its view shows c now
      await waitFor(() => shown().getURL() === link('b=') && !shown().isLoading(), 'board b again');
      contents['b='] = shown();
      await arrowsAre(true, true);
    }],

    ['a removed board drops out of the history', async () => {
      // history is a, b, c; shown is b
      await ui('window.keeper.remove("board", "b=")');
      await waitFor(async () => !keeper.getState().boards['b='] && await header(keeper) === '', 'home');
      await arrowsAre(true, true);
      await click('back');
      await showing('a=');
      await arrowsAre(false, true);
      await click('forward');
      await waitFor(() => keeper.getState().lastBoardId === 'c=', 'board c');
      await ui('window.keeper.remove("board", "a=")'); // hidden
      await arrowsAre(false, false);
      await close(keeper);
    }],

    // Board `fail=` never loads, so it is in the history but not in the library.
    ['Forward over nothing but boards that never loaded leaves both arrows disabled', async () => {
      keeper = await startApp(path.join(temp, 'skip-forward'));
      await open('a=', 'Alpha');
      await keeper.openLink(link('fail='));
      await click('back');
      await showing('a=');
      await arrowsAre(false, true);
      await click('forward');
      await arrowsAre(false, false);
      assert.equal(shown(), contents['a=']);
      await close(keeper);
    }],

    ['Back over nothing but boards that never loaded leaves both arrows disabled', async () => {
      keeper = await startApp(path.join(temp, 'skip-back'));
      await keeper.openLink(link('fail='));
      await open('a=', 'Alpha');
      await arrowsAre(true, false);
      await click('back');
      await arrowsAre(false, false);
      assert.equal(shown(), contents['a=']);
      await close(keeper);
    }],
  ];
};
