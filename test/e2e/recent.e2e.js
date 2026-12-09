// Recent, the dot and lock signals, the footer, the rail and the keyboard.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Menu } = require('electron');
const { startApp, waitFor, inPage, close } = require('./helpers');
const { createLibrary, recordBoard, addFolder } = require('../../src/core/library');
const store = require('../../src/core/store');

const TITLES = { 'a=': 'Alpha', 'b=': 'Bravo', 'c=': 'Charlie', 'd=': 'Delta', 'e=': 'Echo', 'f=': 'Foxtrot' };

exports.tests = (temp) => {
  const dir = path.join(temp, 'recent');
  let keeper;
  let work; // a closed folder holding board w1=

  const ui = (code) => inPage(keeper.win.webContents, code);
  const saved = () => JSON.parse(fs.readFileSync(path.join(dir, 'library.json'), 'utf8'));
  const ids = (selector) => ui(`[...document.querySelectorAll(${JSON.stringify(selector)})].map((row) => row.dataset.id)`);
  const recentIds = () => ids('#recent .row');
  const dotted = () => ids('#tree .row.board:has(.signals .dot)');
  const shownBoard = () => keeper.view && keeper.boardOf(keeper.view.webContents);
  const row = (id, where = '#tree') => `document.querySelector('${where} .row[data-id="${id}"]')`;
  const allItems = (menu = Menu.getApplicationMenu()) => menu.items
    .flatMap((item) => [item, ...(item.submenu ? allItems(item.submenu) : [])]);
  const menuItem = (label) => allItems().find((item) => item.label === label);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  async function shows(read, expected, what) {
    let seen;
    await waitFor(async () => same(seen = await read(), expected), what).catch(() => assert.deepEqual(seen, expected));
  }
  const collapsed = (on) => waitFor(async () => await ui('document.body.classList.contains("collapsed")') === on
    && keeper.getState().sidebarCollapsed === on, on ? 'a collapsed sidebar' : 'an open sidebar');

  async function open(id) {
    await ui(`window.keeper.openBoard(${JSON.stringify(id)})`);
    await waitFor(() => shownBoard() === id && !keeper.view.webContents.isLoading(), `board ${id}`);
    if (TITLES[id] && keeper.getState().boards[id].title !== TITLES[id]) {
      await inPage(keeper.view.webContents, `document.title = ${JSON.stringify(`${TITLES[id]} - Miro`)}`);
      await waitFor(() => keeper.getState().boards[id].title === TITLES[id], `the title of ${id}`);
    }
  }

  // Keys sent to a row, as the browser would: to the focused element, bubbling.
  const key = (target, name, extra = {}) => ui(`{
    const target = ${target};
    target.focus();
    target.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(name)}, bubbles: true, cancelable: true,
      ...${JSON.stringify(extra)} }));
  } null`);
  const focused = () => ui('document.activeElement?.dataset.id ?? document.activeElement?.id ?? null');

  return [
    ['Recent lists exactly the boards in memory, current first, with ⌃1 to ⌃5; the dots agree', async () => {
      const state = createLibrary();
      work = addFolder(state, 'Work');
      recordBoard(state, { id: 'w1=', title: 'Workshop Plan', folderId: work });
      for (const id of [...Object.keys(TITLES), 'slow=', 'locked=']) recordBoard(state, { id, title: TITLES[id] ?? id });
      state.expanded = ['inbox'];
      fs.mkdirSync(dir, { recursive: true });
      store.save(path.join(dir, 'library.json'), state);

      keeper = await startApp(dir);
      assert.deepEqual(await recentIds(), [], 'Miro home is no board');
      assert.equal(await ui('getComputedStyle(document.querySelector("#recent-section")).display'), 'none');
      for (const id of ['a=', 'b=', 'c=', 'd=', 'e=']) await open(id);
      await shows(recentIds, ['e=', 'd=', 'c=', 'b=', 'a='], 'Recent');
      assert.deepEqual(await ui('[...document.querySelectorAll("#recent .shortcut")].map((e) => e.textContent)'),
        ['⌃1', '⌃2', '⌃3', '⌃4', '⌃5']);
      assert.deepEqual(await ui('[...document.querySelectorAll("#recent .row")].map((e) => e.getAttribute("aria-keyshortcuts"))'),
        ['Control+1', 'Control+2', 'Control+3', 'Control+4', 'Control+5']);
      assert.deepEqual(await ui('document.querySelector("#recent-section").textContent.trim().split(/\\s+/)'), ['Recent', 'ready', 'now']);
      assert.deepEqual((await dotted()).sort(), ['a=', 'b=', 'c=', 'd=', 'e=']);
    }],

    ['a sixth board drops the oldest from Recent, and with it its dot', async () => {
      await open('f=');
      await shows(recentIds, ['f=', 'e=', 'd=', 'c=', 'b='], 'Recent without a');
      assert.deepEqual((await dotted()).sort(), ['b=', 'c=', 'd=', 'e=', 'f=']);
      assert.equal(await ui(`${row('a=')}.getAttribute('aria-label')`), 'Alpha');
      assert.equal(await ui(`${row('b=')}.getAttribute('aria-label')`), 'Bravo, in memory');
    }],

    ['a board in memory opens with no loading state, and keeps its place', async () => {
      await ui(`window.sawLoading = false;
        new MutationObserver(() => {
          if (document.body.classList.contains('loading') || document.querySelector('.row .loading-bar')) window.sawLoading = true;
        }).observe(document.body, { attributes: true, childList: true, subtree: true }); null`);
      await open('c=');
      await shows(recentIds, ['f=', 'e=', 'd=', 'c=', 'b='], 'Recent unchanged after opening c');
      assert.equal(await ui('window.sawLoading'), false);
      assert.equal(await ui('document.querySelector("#board-state").textContent'), 'In memory');
      assert.equal(await ui('getComputedStyle(document.querySelector("#board-state .dot")).display'), 'block');
    }],

    ['a board not in memory shows „lädt“ and the 2 px bar until it has loaded', async () => {
      await ui('window.keeper.setLanguage("de")');
      const opening = keeper.openBoard('slow='); // the UI's own call would hold its page until it returns
      await waitFor(() => ui('document.body.classList.contains("loading")'), 'the loading state');
      assert.equal(await ui('document.querySelector("#board-state").textContent'), 'Lädt …');
      assert.equal(await ui('document.querySelector("#breadcrumb").textContent'), 'Eingang / slow=');
      assert.equal(await ui('document.querySelector("#loading-bar").getBoundingClientRect().height'), 2);
      assert.equal(await ui(`${row('slow=')}.querySelector('.loading-text').textContent`), 'lädt');
      assert.equal(await ui(`${row('slow=')}.querySelector('.loading-bar').getBoundingClientRect().height`), 2);
      assert.equal(await ui(`${row('slow=')}.getAttribute('aria-label')`), 'slow=, lädt');
      assert.equal(await ui(`${row('slow=', '#recent')}.querySelector('.dot.pending') !== null`), true);
      await opening;
      await waitFor(() => ui('!document.body.classList.contains("loading")'), 'the end of loading');
      assert.equal(await ui(`${row('slow=')}.querySelector('.loading-bar')`), null);
      assert.equal(await ui(`${row('slow=')}.querySelector('.signals .dot') !== null`), true);
      assert.equal(await ui('document.querySelector("#board-state").textContent'), 'Im Speicher');
      assert.equal(await ui(`${row('slow=')}.getAttribute('aria-label')`), 'Sprint Retro, im Speicher');
      await shows(recentIds, ['slow=', 'f=', 'e=', 'd=', 'c='], 'Recent with the new board on top');
      await ui('window.keeper.setLanguage("en")');
    }],

    ['⌃1 to ⌃5 open Recent from the menu, and the order stays put', async () => {
      for (let n = 1; n <= 5; n += 1) assert.equal(menuItem(`Recent Board ${n}`).accelerator, `Ctrl+${n}`);
      menuItem('Recent Board 2').click();
      await waitFor(() => shownBoard() === 'f=', 'board f');
      await shows(recentIds, ['slow=', 'f=', 'e=', 'd=', 'c='], 'Recent after ⌃2');
      menuItem('Recent Board 1').click();
      await waitFor(() => shownBoard() === 'slow=', 'board slow');
      menuItem('Recent Board 5').click();
      await waitFor(() => shownBoard() === 'c=', 'board c');
      await shows(recentIds, ['slow=', 'f=', 'e=', 'd=', 'c='], 'Recent after ⌃5');
      assert.equal(await ui('document.body.classList.contains("loading")'), false);
    }],

    ['⌘K focuses the search and opens a collapsed sidebar; so does the rail\'s search', async () => {
      const item = menuItem('Search Boards');
      assert.equal(item.accelerator, 'CmdOrCtrl+K');
      await ui('window.keeper.setSidebar({ collapsed: true })');
      await collapsed(true);
      item.click();
      await collapsed(false);
      await waitFor(async () => await focused() === 'search', 'the focused search');
      await ui('document.activeElement.blur(); window.keeper.setSidebar({ collapsed: true })');
      await collapsed(true);
      await ui('document.querySelector("#rail-search").click()');
      await collapsed(false);
      await waitFor(async () => await focused() === 'search', 'the focused search');
    }],

    ['in the results ↑ ↓ choose, Enter opens and Esc brings the tree back', async () => {
      const type = (text) => ui(`{
        const input = document.querySelector('#search');
        input.value = ${JSON.stringify(text)};
        input.dispatchEvent(new Event('input'));
      } null`);
      await type('o'); // Bravo, Echo, Foxtrot, Workshop Plan, ...
      const results = await ids('#tree .row');
      assert.ok(results.length >= 3);
      assert.equal(await ui('document.querySelector("#tree").getAttribute("role")'), 'listbox');
      assert.equal(await ui('document.querySelector("#results-section").textContent'), `${results.length} results`);
      assert.equal(await ui('document.querySelector("#search-hint").textContent'), 'Esc');
      assert.equal(await ui('document.querySelector("#search").getAttribute("aria-activedescendant")'), 'result-0');
      assert.equal(await ui(`${row('w1=')}.querySelector('.path').textContent`), 'Work');
      await key('document.querySelector("#search")', 'ArrowDown');
      await key('document.querySelector("#search")', 'ArrowDown');
      await key('document.querySelector("#search")', 'ArrowUp');
      assert.equal(await ui('document.querySelector("#search").getAttribute("aria-activedescendant")'), 'result-1');
      assert.deepEqual(await ids('#tree .row.selected'), [results[1]]);
      assert.equal(await ui('document.querySelector("#result-1").getAttribute("aria-selected")'), 'true');
      await key('document.querySelector("#search")', 'Enter');
      await waitFor(() => shownBoard() === results[1], 'the chosen board');
      await key('document.querySelector("#search")', 'Escape');
      await waitFor(async () => await ui('document.querySelector("#tree").getAttribute("role")') === 'tree', 'the tree');
      assert.equal(await ui('document.querySelector("#search").value'), '');
      assert.equal(await ui('document.querySelector("#search").hasAttribute("aria-activedescendant")'), false);
      assert.ok((await ids('#tree .row')).includes(work));
    }],

    ['the tree is a tree with one tab stop; ← → ↑ ↓ and Enter move, open and close', async () => {
      assert.equal(await ui('document.querySelectorAll("#tree [tabindex=\\"0\\"]").length'), 1);
      assert.equal(await ui('document.querySelectorAll("#recent [tabindex=\\"0\\"]").length'), 1);
      assert.equal(await ui('document.querySelectorAll("#tree .row:not([role=treeitem])").length'), 0);
      assert.equal(await ui(`${row(work)}.getAttribute('aria-expanded')`), 'false');
      assert.equal(await ui(`${row(work)}.getAttribute('aria-level')`), '1');
      assert.equal(await ui(`${row('a=')}.getAttribute('aria-level')`), '2');
      await key(row(work), 'ArrowRight');
      await waitFor(async () => await ui(`${row(work)}.getAttribute('aria-expanded')`) === 'true', 'the open folder');
      assert.equal(await focused(), work, 'the folder keeps the focus');
      await key(row(work), 'ArrowRight');
      assert.equal(await focused(), 'w1=');
      await key(row('w1='), 'ArrowLeft');
      assert.equal(await focused(), work);
      await key(row(work), 'ArrowLeft');
      await waitFor(async () => await ui(`${row(work)}.getAttribute('aria-expanded')`) === 'false', 'the closed folder');
      await key(row(work), 'ArrowDown');
      assert.equal(await focused(), 'inbox');
      await key(row('inbox'), 'ArrowDown');
      assert.equal(await focused(), 'a=');
      assert.equal(await ui('document.querySelectorAll("#tree [tabindex=\\"0\\"]").length'), 1);
      assert.equal(await ui(`${row('a=')}.tabIndex`), 0);
      await key(row('a='), 'Enter');
      await waitFor(() => shownBoard() === 'a=', 'board a');
      await waitFor(async () => await ui(`${row('a=')}.getAttribute('aria-selected')`) === 'true', 'the selected board');
      await key(row(work), 'ArrowUp');
      assert.equal(await ui('document.activeElement.closest("#recent") !== null'), true, 'up from the tree into Recent');
    }],

    ['[ toggles the sidebar only from within it, and not while typing; ⌥ as on a German keyboard counts', async () => {
      const nothing = () => new Promise((resolve) => setTimeout(resolve, 200));
      await ui('document.activeElement.blur(); document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "[", bubbles: true })); null');
      await nothing();
      assert.equal(keeper.getState().sidebarCollapsed, false, 'focus outside the sidebar');
      await key('document.querySelector("#search")', '[');
      await nothing();
      assert.equal(keeper.getState().sidebarCollapsed, false, 'in the search field');
      await key(row('a='), '[', { metaKey: true });
      await nothing();
      assert.equal(keeper.getState().sidebarCollapsed, false, 'with ⌘');
      await key(row('a='), '[');
      await collapsed(true);
      assert.equal(await focused(), 'toggle-sidebar');
      await key('document.activeElement', '[', { altKey: true });
      await collapsed(false);
    }],

    ['with the Miro page focused, [ and ⌥-typed characters reach the page; no shortcut takes them', async () => {
      const page = keeper.view.webContents;
      await inPage(page, `window.keys = [];
        addEventListener('keydown', (event) => keys.push(event.key + (event.altKey ? '+alt' : '')), true); null`);
      page.debugger.attach(); // a hidden page gets no keys unless it is the front one
      try {
        await page.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
        await page.debugger.sendCommand('Page.bringToFront');
        page.focus();
        await waitFor(() => inPage(page, 'document.visibilityState === "visible" && document.hasFocus()'), 'a page in front');
        // Through the debugger: `sendInputEvent` needs the OS focus, which a hidden window may not get.
        const press = async (sent, text) => {
          await page.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyDown', text, ...sent });
          await page.debugger.sendCommand('Input.dispatchKeyEvent', { type: 'keyUp', ...sent });
        };
        // A page just brought to the front may drop its first keys: Shift until one arrives.
        await waitFor(async () => {
          await press({ key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 });
          return (await inPage(page, 'keys')).length > 0;
        }, 'a page that takes keys');
        await inPage(page, 'keys.length = 0');
        for (const modifiers of [0, 1]) { // 1 is Alt
          await press({ key: '[', code: 'BracketLeft', windowsVirtualKeyCode: 219, modifiers }, '[');
        }
        await waitFor(async () => (await inPage(page, 'keys')).length === 2, 'the keys in the page')
          .catch(async (error) => { throw new Error(`${error.message}: ${JSON.stringify(await inPage(page, 'keys'))}`); });
      } finally {
        page.debugger.detach();
      }
      assert.deepEqual(await inPage(page, 'keys'), ['[', '[+alt']);
      assert.equal(keeper.getState().sidebarCollapsed, false);
      // The debugger's keys pass `before-input-event` by, so a hook there is ruled out here.
      for (const view of keeper.views()) assert.equal(view.webContents.listenerCount('before-input-event'), 0);
      const shortcuts = allItems().filter((item) => item.accelerator).map((item) => item.accelerator);
      assert.ok(shortcuts.length >= 10);
      for (const shortcut of shortcuts) assert.match(shortcut, /\b(CmdOrCtrl|CommandOrControl|Cmd|Command|Ctrl|Control)\+/, shortcut);
    }],

    ['a board that asks for a password is protected; passing the prompt opens its lock until quit', async () => {
      await ui('window.keeper.setLanguage("de")');
      await ui('window.keeper.openBoard("locked=")');
      await waitFor(() => keeper.getState().boards['locked='].protected, 'the protection flag');
      assert.equal(saved().boards['locked='].protected, true);
      await waitFor(async () => await ui(`${row('locked=')}.querySelector('.lock .icon-lock') !== null`), 'a closed lock');
      assert.equal(await ui(`${row('locked=')}.getAttribute('aria-label')`), 'Locked Board, passwortgeschützt, im Speicher');
      assert.equal(await ui('document.querySelector("#board-state").textContent'), 'Passwortgeschützt');
      await inPage(keeper.view.webContents, `{
        document.querySelector('[data-testid="rtb-password-access-input__input"]').value = 'open sesame';
        document.querySelector('[data-testid="rtb-password-access-input__set-btn"]').click();
      } null`);
      await waitFor(async () => await ui(`${row('locked=')}.querySelector('.lock .icon-lockOpen') !== null`), 'an open lock');
      assert.equal(await ui(`${row('locked=')}.getAttribute('aria-label')`), 'Locked Board, entsperrt, im Speicher');
      assert.equal(await ui(`${row('locked=', '#recent')}.querySelector('.lock .icon-lockOpen') !== null`), true);
      assert.equal(await ui('document.querySelector("#board-state").textContent'), 'Im Speicher');
      assert.equal('unlocked' in saved(), false, 'never saved');
      assert.equal(await ui(`${row('a=')}.querySelector('.lock')`), null, 'an unprotected board has no lock');
      await ui('window.keeper.answerOffer("locked=", false)');
      await ui('window.keeper.setLanguage("en")');
    }],

    ['the footer has the legend, the language and the theme buttons', async () => {
      assert.equal(await ui('document.querySelector("footer .legend").textContent.replace(/\\s+/g, " ").trim()'),
        'in memory protected');
      assert.equal(await ui('document.querySelector("#language").textContent'), 'EN');
      assert.equal(await ui('document.querySelector("#language").getAttribute("aria-label")'), 'Switch to Deutsch');
      await ui('document.querySelector("#language").click()');
      await waitFor(async () => await ui('document.documentElement.lang') === 'de', 'German');
      assert.equal(await ui('document.querySelector("#language").textContent'), 'DE');
      assert.equal(await ui('document.querySelector("#language").getAttribute("aria-label")'), 'Auf English umstellen');
      assert.equal(saved().language, 'de');
      await ui('document.querySelector("#language").click()');
      await waitFor(async () => await ui('document.documentElement.lang') === 'en', 'English');

      const pressed = () => ui('document.querySelector("#theme").getAttribute("aria-pressed")');
      const before = await pressed();
      await ui('document.querySelector("#theme").click()');
      const chosen = before === 'true' ? 'light' : 'dark';
      await waitFor(() => keeper.getState().theme === chosen, `the ${chosen} theme`);
      await waitFor(async () => await pressed() === String(chosen === 'dark'), 'the pressed state');
      await ui('document.querySelector("#theme").click()');
      await waitFor(() => keeper.getState().theme === (chosen === 'dark' ? 'light' : 'dark'), 'the other theme');
      assert.equal(saved().theme, chosen === 'dark' ? 'light' : 'dark');
      await ui('window.keeper.setTheme("system")');
    }],

    ['collapsed, the rail keeps up to five boards as initials with their dot', async () => {
      await ui('window.keeper.setSidebar({ collapsed: true })');
      await collapsed(true);
      const rail = await ui(`[...document.querySelectorAll('#rail .rail-board')].map((button) => ({
        id: button.dataset.id, text: button.querySelector('.initials').textContent, title: button.title,
        dot: button.querySelector('.dot') !== null, width: button.getBoundingClientRect().width }))`);
      assert.deepEqual(rail.map((button) => button.id), await recentIds());
      assert.equal(rail.length, 5);
      assert.ok(rail.every((button) => button.dot && button.text.length === 2 && button.width > 0 && button.width <= 52));
      const c = rail.find((button) => button.id === 'c=');
      assert.deepEqual(c, { id: 'c=', text: 'CH', title: 'Charlie', dot: true, width: 32 });
      const other = rail[2].id;
      await ui(`document.querySelector('#rail .rail-board[data-id="${other}"]').click()`);
      await waitFor(() => shownBoard() === other, 'the board from the rail');
      assert.equal(await ui(`document.querySelector('#rail .rail-board[data-id="${other}"]').getAttribute('aria-current')`), 'true');
      // ⌃1 still opens the first board, with the sidebar collapsed, and the rail keeps its order.
      menuItem('Recent Board 1').click();
      await waitFor(() => shownBoard() === rail[0].id, 'the first board, from ⌃1');
      assert.deepEqual(await ui(`[...document.querySelectorAll('#rail .rail-board')].map((button) => button.dataset.id)`), rail.map((button) => button.id));
      assert.equal(keeper.getState().sidebarCollapsed, true);
      await ui('window.keeper.setSidebar({ collapsed: false })');
      await collapsed(false);
    }],

    ['a long name is cut off with an ellipsis and has the whole name as its tooltip', async () => {
      const long = 'A very long board name that does not fit into the sidebar at all';
      await open('e=');
      await inPage(keeper.view.webContents, `document.title = ${JSON.stringify(`${long} - Miro`)}`);
      await waitFor(() => keeper.getState().boards['e='].title === long, 'the long title');
      for (const where of ['#tree', '#recent']) {
        await waitFor(async () => await ui(`${row('e=', where)}.title`) === long, 'the tooltip');
        const label = `${row('e=', where)}.querySelector('.label')`;
        assert.equal(await ui(`${label}.scrollWidth > ${label}.clientWidth`), true, where);
        assert.equal(await ui(`getComputedStyle(${label}).textOverflow`), 'ellipsis');
        assert.ok(await ui(`${row('e=', where)}.getBoundingClientRect().right`) <= await ui('document.querySelector("aside").getBoundingClientRect().right'));
      }
    }],

    ['after a restart Recent is empty and every lock is closed again', async () => {
      await close(keeper);
      keeper = await startApp(dir);
      await waitFor(() => shownBoard() === 'e=', 'the last board');
      await shows(recentIds, ['e='], 'Recent with the last board only');
      assert.equal(await ui(`${row('locked=')}.querySelector('.lock .icon-lock') !== null`), true);
      await close(keeper);
    }],

    // A fresh app: the pool changing by itself must reach Recent, the dots and ⌃n.
    ['a crashed board leaves Recent and its dot at once; the shown one loses "In memory"', async () => {
      const other = path.join(temp, 'recent-pool');
      const state = createLibrary();
      for (const id of ['a=', 'b=', 'c=', 'locked=']) recordBoard(state, { id, title: TITLES[id] ?? id });
      state.expanded = ['inbox'];
      fs.mkdirSync(other, { recursive: true });
      store.save(path.join(other, 'library.json'), state);
      keeper = await startApp(other);
      await ui('window.lastFrame = null; window.keeper.onState((s, id, p, frame) => { window.lastFrame = frame; }); null');
      await open('a=');
      await open('b=');
      await shows(recentIds, ['b=', 'a='], 'Recent');
      const crashed = keeper.views().find((view) => keeper.boardOf(view.webContents) === 'a=').webContents;
      crashed.forcefullyCrashRenderer();
      await shows(recentIds, ['b='], 'Recent without the crashed board');
      assert.deepEqual(await dotted(), ['b=']);
      keeper.view.webContents.forcefullyCrashRenderer();
      await shows(recentIds, [], 'Recent without the shown crashed board');
      assert.equal(await ui('document.querySelector("#board-state").textContent'), '');
      assert.equal(await ui('document.body.classList.contains("loading")'), false);
      menuItem('Recent Board 1').click(); // nothing in memory: nothing happens
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.equal(keeper.views().filter((view) => !view.webContents.isDestroyed()).length >= 1, true);
    }],

    ['a hidden board whose page goes to Miro home leaves Recent', async () => {
      await open('a=');
      await open('c=');
      await shows(recentIds, ['c=', 'a='], 'Recent');
      const hidden = keeper.views().find((view) => keeper.boardOf(view.webContents) === 'a=').webContents;
      await inPage(hidden, 'history.pushState({}, "", "/app/")');
      await shows(recentIds, ['c='], 'Recent without the board that went home');
      assert.deepEqual(await dotted(), ['c=']);
      assert.deepEqual(await ui('window.lastFrame.recent'), ['c=']);
    }],

    ['a frame loading inside a board is no "loading"', async () => {
      await ui(`window.sawLoading = false;
        new MutationObserver(() => {
          if (document.body.classList.contains('loading') || document.querySelector('.row .loading-bar')) window.sawLoading = true;
        }).observe(document.body, { attributes: true, childList: true, subtree: true }); null`);
      await inPage(keeper.view.webContents, `{
        const frame = document.createElement('iframe');
        frame.src = 'https://miro.com/app/board/slowframe=/';
        document.body.append(frame);
      } null`);
      await new Promise((resolve) => setTimeout(resolve, 600));
      assert.equal(await ui('window.lastFrame.loading'), null);
      assert.equal(await ui('window.sawLoading'), false);
    }],

    ['a board is no longer unlocked once Miro asks again or once it is removed', async () => {
      const unlock = () => inPage(keeper.view.webContents, `{
        document.querySelector('[data-testid="rtb-password-access-input__input"]').value = 'open sesame';
        document.querySelector('[data-testid="rtb-password-access-input__set-btn"]').click();
      } null`);
      const prompt = () => waitFor(() => inPage(keeper.view.webContents,
        'Boolean(document.querySelector("[data-testid=rtb-password-access-input__input]"))'), 'the prompt');
      await ui('window.keeper.openBoard("locked=")');
      await prompt();
      await unlock();
      await waitFor(async () => same(await ui('window.lastFrame.unlocked'), ['locked=']), 'unlocked');
      keeper.view.webContents.reload();
      await prompt();
      await waitFor(async () => same(await ui('window.lastFrame.unlocked'), []), 'locked again');
      await waitFor(async () => await ui(`${row('locked=')}.querySelector('.lock .icon-lock') !== null`), 'a closed lock');
      await unlock();
      await waitFor(async () => same(await ui('window.lastFrame.unlocked'), ['locked=']), 'unlocked again');
      await ui('window.keeper.remove("board", "locked=")');
      await waitFor(async () => same(await ui('window.lastFrame.unlocked'), []), 'forgotten with the board');
      await close(keeper);
    }],
  ];
};
