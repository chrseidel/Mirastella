// Organising in place: the ⋯ menu, renaming, the + menu, drag and drop, deleting with undo.
// Pointer and keys go in as real input events, so that :hover, focus and the drag work as for a user.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ipcMain } = require('electron');
const { startApp, waitFor, inPage, close } = require('./helpers');
const { createLibrary, recordBoard, addFolder } = require('../../src/core/library');
const store = require('../../src/core/store');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

exports.tests = (temp) => {
  const dir = path.join(temp, 'organise');
  let keeper;
  let work; // Workshops, open: Retro (r=), Canvas (c=), Voting (v=, has a password)
  let archive; // Archiv, closed: Old (o=)

  const ui = (code) => inPage(keeper.win.webContents, code);
  const saved = () => JSON.parse(fs.readFileSync(path.join(dir, 'library.json'), 'utf8'));
  const state = () => keeper.getState();
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  async function shows(read, expected, what) {
    let seen;
    await waitFor(async () => same(seen = await read(), expected), what).catch(() => assert.deepEqual(seen, expected));
  }

  // Every row of the tree as `label` indented by its depth; an input shows as [its value].
  const rows = () => ui(`[...document.querySelectorAll('#tree .row')].map((row) => '  '.repeat(row.dataset.depth)
    + (row.querySelector('input') ? '[' + row.querySelector('input').value + ']' : row.querySelector('.label').textContent))`);
  const row = (label) => `[...document.querySelectorAll('#tree .row')]
    .find((row) => row.querySelector('.label')?.textContent === ${JSON.stringify(label)})`;
  const rect = (selector) => ui(`(() => { const r = (${selector}).getBoundingClientRect();
    return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; })()`);
  const sidebarRect = () => rect('document.querySelector("aside")');
  const within = (inner, outer) => inner.left >= outer.left && inner.right <= outer.right
    && inner.top >= outer.top && inner.bottom <= outer.bottom;

  // A hidden window never has the focus, so that :focus would never match: the page is told it has.
  async function begin() {
    keeper = await startApp(dir);
    const tools = keeper.win.webContents.debugger;
    tools.attach();
    await tools.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
  }

  const send = (event) => keeper.win.webContents.sendInputEvent(event);
  const move = (x, y, down = false) => send({ type: 'mouseMove', x: Math.round(x), y: Math.round(y),
    ...(down ? { button: 'left', modifiers: ['leftButtonDown'] } : {}) });
  async function hover(label) {
    const r = await rect(row(label));
    move(r.left + 20, r.top + r.height / 2);
    await pause(60);
  }
  async function rightClick(label) {
    const r = await rect(row(label));
    const at = { x: Math.round(r.right - 4), y: Math.round(r.top + r.height / 2), button: 'right', clickCount: 1 };
    send({ type: 'mouseDown', ...at });
    send({ type: 'mouseUp', ...at });
    await pause(60);
  }
  async function clickAt(selector) {
    const r = await rect(selector);
    const at = { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), button: 'left', clickCount: 1 };
    move(at.x, at.y);
    send({ type: 'mouseDown', ...at });
    send({ type: 'mouseUp', ...at });
    await pause(60);
  }
  // A key to whatever has focus, as the keyboard would send it.
  async function press(keyCode, modifiers = []) {
    send({ type: 'keyDown', keyCode, modifiers });
    if (keyCode.length === 1) send({ type: 'char', keyCode, modifiers });
    send({ type: 'keyUp', keyCode, modifiers });
    await pause(40);
  }
  const focusRow = (label) => ui(`${row(label)}.focus(); null`);
  const focused = () => ui(`(() => { const e = document.activeElement;
    return e?.classList.contains('row') ? 'row:' + e.querySelector('.label').textContent
      : e?.getAttribute('role') === 'menuitem' ? 'item:' + e.querySelector('.menu-label').textContent : e?.id || e?.tagName; })()`);

  const menuOpen = () => ui('Boolean(document.querySelector("#menu:not([hidden])"))');
  const menuItems = () => ui(`[...document.querySelectorAll('#menu:not([hidden]) > *')].map((item) =>
    item.getAttribute('role') === 'separator' ? '---'
      : '  '.repeat(item.dataset.depth ?? 0) + item.querySelector('.menu-label').textContent + (item.querySelector('.menu-key')?.textContent ? ' ' + item.querySelector('.menu-key').textContent : ''))`);
  const chooseItem = (label) => clickAt(`[...document.querySelectorAll('#menu [role=menuitem]')]
    .find((item) => item.querySelector('.menu-label').textContent === ${JSON.stringify(label)})`);
  async function openMenuOf(label) {
    await hover(label);
    await clickAt(`${row(label)}.querySelector('.more')`);
    await waitFor(menuOpen, 'the menu');
  }

  const toast = () => ui(`(() => { const toast = document.querySelector('#toast');
    return toast && !toast.hidden ? toast.querySelector('.toast-text').textContent : null; })()`);

  return [
    ['⋯ shows on hover and on focus, and Inbox has none', async () => {
      const library = createLibrary();
      work = addFolder(library, 'Workshops');
      archive = addFolder(library, 'Archiv');
      recordBoard(library, { id: 'r=', title: 'Retro', folderId: work });
      recordBoard(library, { id: 'c=', title: 'Canvas', folderId: work });
      recordBoard(library, { id: 'v=', title: 'Voting', folderId: work });
      recordBoard(library, { id: 'o=', title: 'Old', folderId: archive });
      recordBoard(library, { id: 'n=', title: 'Note' });
      library.expanded = [work, 'inbox'];
      library.importOffered = true;
      fs.mkdirSync(dir, { recursive: true });
      store.save(path.join(dir, 'library.json'), library);
      await begin();
      await ui('window.keeper.setPassword("v=", "geheim")');
      await shows(rows, ['Workshops', '  Retro', '  Canvas', '  Voting', 'Archiv', 'Inbox', '  Note'], 'the tree');

      const visible = (label) => ui(`getComputedStyle(${row(label)}.querySelector('.more')).visibility === 'visible'`);
      assert.equal(await visible('Canvas'), false);
      await hover('Canvas');
      assert.equal(await visible('Canvas'), true);
      assert.equal(await visible('Retro'), false);
      move(5, 5);
      await pause(60);
      assert.equal(await visible('Canvas'), false);
      await focusRow('Archiv');
      assert.equal(await visible('Archiv'), true);
      assert.equal(await ui(`${row('Archiv')}.querySelector('.more').getAttribute('aria-label')`), 'More actions for Archiv');
      assert.equal(await ui(`${row('Inbox')}.querySelector('.more')`), null);
      assert.equal(await ui(`${row('Inbox')}.draggable`), false);
    }],

    ['the menu of a folder and of a board, entirely within the sidebar; no Duplicate', async () => {
      await openMenuOf('Workshops');
      assert.deepEqual(await menuItems(), ['Rename F2', 'New folder inside', 'Move to…', '---', 'Delete ⌫']);
      assert.ok(within(await rect('document.querySelector("#menu")'), await sidebarRect()), 'inside the sidebar');
      assert.equal(await ui(`getComputedStyle(document.querySelector('#menu .danger')).color`),
        await ui(`(() => { const probe = document.createElement('span'); probe.style.color = 'var(--danger)';
          document.body.append(probe); const color = getComputedStyle(probe).color; probe.remove(); return color; })()`));
      await press('Escape');
      assert.equal(await menuOpen(), false);

      await rightClick('Canvas'); // at the right edge: the menu still keeps inside
      await waitFor(menuOpen, 'the menu');
      assert.deepEqual(await menuItems(), ['Move to…', 'Set password', '---', 'Delete ⌫']);
      assert.ok(within(await rect('document.querySelector("#menu")'), await sidebarRect()), 'inside the sidebar');
      assert.equal(await ui('document.body.textContent.includes("Duplicate")'), false);
      await press('Escape');

      await rightClick('Inbox');
      await pause(100);
      assert.equal(await menuOpen(), false, 'Inbox has no menu');
    }],

    ['the menu works with arrows, Enter and Esc, and gives focus back to its row', async () => {
      await focusRow('Archiv');
      await press('F10', ['shift']);
      await waitFor(menuOpen, 'the menu');
      assert.equal(await focused(), 'item:Rename');
      await press('Down');
      assert.equal(await focused(), 'item:New folder inside');
      await press('Down');
      assert.equal(await focused(), 'item:Move to…');
      await press('Down');
      assert.equal(await focused(), 'item:Delete'); // the separator is skipped
      await press('Down');
      assert.equal(await focused(), 'item:Rename'); // and round again
      await press('Up');
      assert.equal(await focused(), 'item:Delete');
      await press('Escape');
      assert.equal(await menuOpen(), false);
      assert.equal(await focused(), 'row:Archiv');
      await press('F10', ['shift']);
      await waitFor(menuOpen, 'the menu');
      await press('Return'); // Rename
      await waitFor(async () => (await rows()).includes('[Archiv]'), 'the rename field');
      await press('Escape');
      await shows(rows, ['Workshops', '  Retro', '  Canvas', '  Voting', 'Archiv', 'Inbox', '  Note'], 'the tree');
    }],

    ['F2 renames a folder in its row, the name selected; Enter saves, Esc discards; boards and Inbox have no rename', async () => {
      await focusRow('Archiv');
      await press('F2');
      await waitFor(async () => (await rows()).includes('[Archiv]'), 'the rename field');
      assert.deepEqual(await ui('(() => { const input = document.querySelector("input.rename"); return [document.activeElement === input, input.selectionStart, input.selectionEnd]; })()'),
        [true, 0, 6]);
      await ui('document.querySelector("input.rename").value = "Archive"; null');
      await press('Escape');
      await shows(rows, ['Workshops', '  Retro', '  Canvas', '  Voting', 'Archiv', 'Inbox', '  Note'], 'Esc discards');
      assert.equal(await focused(), 'row:Archiv');

      await press('F2');
      await waitFor(async () => (await rows()).includes('[Archiv]'), 'the rename field');
      await ui('document.querySelector("input.rename").value = "Archive"; null');
      await press('Return');
      await shows(rows, ['Workshops', '  Retro', '  Canvas', '  Voting', 'Archive', 'Inbox', '  Note'], 'Enter saves');
      assert.equal(saved().folders[archive].name, 'Archive');
      assert.equal(await focused(), 'row:Archive');

      for (const label of ['Canvas', 'Inbox']) {
        await focusRow(label);
        await press('F2');
        await pause(100);
        assert.equal(await ui('document.querySelector("input.rename")'), null, label);
      }
    }],

    ['+ offers a new folder, made in its row; Esc leaves nothing behind', async () => {
      await clickAt('document.querySelector("#add")');
      await waitFor(menuOpen, 'the + menu');
      assert.deepEqual(await menuItems(), ['New Folder', 'Add board by link']);
      assert.ok(within(await rect('document.querySelector("#menu")'), await sidebarRect()), 'inside the sidebar');
      await chooseItem('New Folder');
      await shows(rows, ['Workshops', '  Retro', '  Canvas', '  Voting', 'Archive', '[New Folder]', 'Inbox', '  Note'], 'the field');
      assert.deepEqual(await ui('(() => { const input = document.querySelector("input.rename"); return [document.activeElement === input, input.selectionStart, input.selectionEnd]; })()'),
        [true, 0, 10]);
      assert.equal(await ui('document.querySelector(".edit-hint").textContent'), 'Enter save Esc cancel');
      const folders = Object.keys(state().folders).length;
      await press('Escape');
      await shows(rows, ['Workshops', '  Retro', '  Canvas', '  Voting', 'Archive', 'Inbox', '  Note'], 'nothing new');
      assert.equal(Object.keys(state().folders).length, folders);

      await clickAt('document.querySelector("#add")');
      await chooseItem('New Folder');
      await waitFor(() => ui('document.activeElement?.matches("input.rename")'), 'the field');
      await ui('document.querySelector("input.rename").value = "   "; null');
      await press('Return');
      await shows(rows, ['Workshops', '  Retro', '  Canvas', '  Voting', 'Archive', 'Inbox', '  Note'], 'a blank name is refused');
      assert.equal(Object.keys(state().folders).length, folders);

      await clickAt('document.querySelector("#add")');
      await chooseItem('New Folder');
      await waitFor(() => ui('document.activeElement?.matches("input.rename")'), 'the field');
      await ui('document.querySelector("input.rename").value = "  Kunden "; null');
      await press('Return');
      await shows(rows, ['Workshops', '  Retro', '  Canvas', '  Voting', 'Archive', 'Kunden', 'Inbox', '  Note'], 'the folder');
      assert.ok(Object.values(saved().folders).some((folder) => folder.name === 'Kunden' && folder.parentId === null));
    }],

    ['+ adds a board by link: invite text is taken, only its first word', async () => {
      await clickAt('document.querySelector("#add")');
      await chooseItem('Add board by link');
      await waitFor(() => ui('document.activeElement?.matches("input.add-link")'), 'the link field');
      assert.equal(await ui('document.querySelector("input.add-link").placeholder'), 'Paste a Miro link or invite');
      await ui('document.querySelector("input.add-link").value = "no link here"; null');
      await press('Return');
      await waitFor(() => ui('document.querySelector("input.add-link")?.getAttribute("aria-invalid") === "true"'), 'the refusal');
      assert.equal(await ui('document.querySelector(".edit-hint").textContent'), 'Not a link to a Miro board');
      await ui(`document.querySelector("input.add-link").value = ${JSON.stringify(
        'https://miro.com/app/board/added=/?share_link_id=42\nPassword: secret')}; null`);
      await press('Return');
      await waitFor(() => state().boards['added='], 'the board');
      assert.equal(state().boards['added='].folderId, 'inbox');
      assert.equal(state().boards['added='].secret, null, 'the password line goes nowhere');
      await waitFor(() => keeper.boardOf(keeper.view.webContents) === 'added=', 'the board shown');
      await waitFor(() => saved().boards['added='].link, 'its share link kept');
      await shows(rows, ['Workshops', '  Retro', '  Canvas', '  Voting', 'Archive', 'Kunden', 'Inbox', '  Note', '  Sprint Retro'],
        'the board in the Inbox');
      assert.equal(await ui('document.querySelector("input.add-link")'), null);
    }],

    ['Move to… lists the places a folder or board can go', async () => {
      await openMenuOf('Kunden');
      await chooseItem('Move to…');
      assert.deepEqual(await menuItems(), ['Top level', 'Workshops', 'Archive', 'Inbox']);
      assert.equal(await ui('document.querySelector("#menu [role=menuitem]").getAttribute("aria-disabled")'), 'true',
        'where it is already');
      await chooseItem('Workshops');
      await waitFor(() => Object.values(state().folders).find((folder) => folder.name === 'Kunden').parentId === work, 'the move');
      await shows(rows, ['Workshops', '  Retro', '  Canvas', '  Voting', '  Kunden', 'Archive', 'Inbox', '  Note', '  Sprint Retro'],
        'Kunden in Workshops');

      await openMenuOf('Workshops');
      await chooseItem('Move to…');
      assert.deepEqual(await menuItems(), ['Top level', 'Archive', 'Inbox'], 'not into itself');
      await press('Escape');

      await openMenuOf('Sprint Retro');
      await chooseItem('Move to…');
      assert.deepEqual(await menuItems(), ['Workshops', '  Kunden', 'Archive', 'Inbox']);
      await chooseItem('Kunden');
      await waitFor(() => state().boards['added='].folderId !== 'inbox', 'the move');
      await shows(rows, ['Workshops', '  Retro', '  Canvas', '  Voting', '  Kunden', 'Archive', 'Inbox', '  Note'], 'into a closed folder');
    }],

    ['New folder inside opens the folder and takes the name in its row', async () => {
      await openMenuOf('Archive');
      await chooseItem('New folder inside');
      await shows(rows, ['Workshops', '  Retro', '  Canvas', '  Voting', '  Kunden', 'Archive', '  Old', '  [New Folder]', 'Inbox',
        '  Note'], 'the field in Archive');
      await press('Escape');
      await shows(rows, ['Workshops', '  Retro', '  Canvas', '  Voting', '  Kunden', 'Archive', '  Old', 'Inbox', '  Note'], 'nothing new');
      await openMenuOf('Archive');
      await chooseItem('New folder inside');
      await waitFor(() => ui('document.activeElement?.matches("input.rename")'), 'the field');
      await ui('document.querySelector("input.rename").value = "2025"; null');
      await press('Return');
      await shows(rows, ['Workshops', '  Retro', '  Canvas', '  Voting', '  Kunden', 'Archive', '  Old', '  2025', 'Inbox', '  Note'],
        'the subfolder');
      const sub = Object.values(state().folders).find((folder) => folder.name === '2025');
      assert.equal(sub.parentId, archive);
      await ui(`window.keeper.remove('folder', ${JSON.stringify(sub.id)})`);
      await ui(`window.keeper.toggleFolder(${JSON.stringify(archive)})`);
      await shows(rows, ['Workshops', '  Retro', '  Canvas', '  Voting', '  Kunden', 'Archive', 'Inbox', '  Note'], 'as before');
    }],

    ['Set password opens the password card for that board, shown or not', async () => {
      await openMenuOf('Retro');
      await chooseItem('Set password');
      await waitFor(() => ui('document.querySelector("#card-title")?.textContent === "Password for “Retro”"'), 'the card');
      await waitFor(() => ui('document.activeElement.id === "password"'), 'the field focused');
      assert.equal(keeper.view.getVisible(), false);
      press('Escape');
      await waitFor(() => keeper.view.getVisible(), 'the view back');
      await waitFor(async () => await focused() === 'row:Retro', 'the focus back on the row');
    }],

    ['a drag dims its row, draws a line with a circle, keeps its preview in the sidebar and saves the order', async () => {
      const from = await rect(row('Voting'));
      const to = await rect(row('Retro'));
      const x = from.left + 40;
      move(x, from.top + from.height / 2);
      send({ type: 'mouseDown', x: Math.round(x), y: Math.round(from.top + from.height / 2), button: 'left', clickCount: 1 });
      move(x, from.top + 4, true);
      move(x, to.top + 4, true); // the upper part of Retro: before it
      await pause(60);
      assert.equal(await ui(`getComputedStyle(${row('Voting')}).opacity`), '0.35');
      const line = await rect('document.querySelector(".drop-line")');
      assert.equal(line.height, 2);
      assert.ok(Math.abs(line.top - to.top) <= 2, `the line at Retro's top (${line.top}, ${to.top})`);
      assert.equal(await ui('getComputedStyle(document.querySelector(".drop-line"), "::before").borderRadius'), '50%');
      move(2000, to.top + 4, true); // far over the Miro page
      await pause(60);
      assert.ok(within(await rect('document.querySelector(".drag-preview")'), await sidebarRect()), 'the preview stays inside');
      move(x, to.top + 4, true);
      send({ type: 'mouseUp', x: Math.round(x), y: Math.round(to.top + 4), button: 'left', clickCount: 1 });
      await shows(rows, ['Workshops', '  Voting', '  Retro', '  Canvas', '  Kunden', 'Archive', 'Inbox', '  Note'], 'the new order');
      assert.equal(await ui('document.querySelector(".drop-line:not([hidden])")'), null);
      assert.equal(await ui('document.querySelector(".drag-preview")'), null);
      assert.equal(await ui('document.querySelectorAll("#tree .row.dragging").length'), 0);
      assert.equal(keeper.boardOf(keeper.view.webContents), 'added=', 'a drag opens nothing');
    }],

    ['a folder held under a drag is outlined and opens after 600 ms; Esc cancels the drag', async () => {
      const from = await rect(row('Note'));
      const folder = await rect(row('Archive'));
      const x = from.left + 40;
      move(x, from.top + from.height / 2);
      send({ type: 'mouseDown', x: Math.round(x), y: Math.round(from.top + from.height / 2), button: 'left', clickCount: 1 });
      move(x, from.top + 4, true);
      move(x, folder.top + folder.height / 2, true);
      await pause(100);
      assert.equal(await ui(`${row('Archive')}.classList.contains('drop-into')`), true);
      assert.equal(await ui(`getComputedStyle(${row('Archive')}).outlineStyle`), 'solid');
      assert.equal(state().expanded.includes(archive), false, 'not yet');
      await waitFor(() => state().expanded.includes(archive), 'the folder to open', 1500);
      await shows(rows, ['Workshops', '  Voting', '  Retro', '  Canvas', '  Kunden', 'Archive', '  Old', 'Inbox', '  Note'], 'Archive open');
      await press('Escape');
      assert.equal(await ui('document.querySelectorAll("#tree .row.dragging, #tree .row.drop-into").length'), 0);
      send({ type: 'mouseUp', x: Math.round(x), y: Math.round(folder.top + folder.height / 2), button: 'left', clickCount: 1 });
      await pause(100);
      assert.equal(state().boards['n='].folderId, 'inbox', 'nothing moved');
    }],

    ['a drop into a folder puts it at the end; a board has no place at the top level', async () => {
      const dragTo = async (label, target, part) => {
        const from = await rect(row(label));
        const to = await rect(target);
        const x = from.left + 40;
        move(x, from.top + from.height / 2);
        send({ type: 'mouseDown', x: Math.round(x), y: Math.round(from.top + from.height / 2), button: 'left', clickCount: 1 });
        move(x, from.top + 4, true);
        const y = Math.round(to.top + to.height * part);
        move(x, y, true);
        await pause(60);
        const line = await ui('Boolean(document.querySelector(".drop-line:not([hidden])"))');
        send({ type: 'mouseUp', x: Math.round(x), y, button: 'left', clickCount: 1 });
        await pause(100);
        return line;
      };
      await dragTo('Note', row('Archive'), 0.5);
      await shows(rows, ['Workshops', '  Voting', '  Retro', '  Canvas', '  Kunden', 'Archive', '  Old', '  Note', 'Inbox'], 'into Archive');
      assert.equal(await dragTo('Note', row('Workshops'), 0.1), false, 'boards stay out of the top level');
      assert.equal(state().boards['n='].folderId, archive);
      await dragTo('Inbox', row('Workshops'), 0.1);
      await shows(rows, ['Workshops', '  Voting', '  Retro', '  Canvas', '  Kunden', 'Archive', '  Old', '  Note', 'Inbox'], 'Inbox stays');
      await dragTo('Archive', row('Workshops'), 0.1);
      await shows(rows, ['Archive', '  Old', '  Note', 'Workshops', '  Voting', '  Retro', '  Canvas', '  Kunden', 'Inbox'], 'Archive first');
    }],

    ['the order is as it was after a restart', async () => {
      await close(keeper);
      await begin();
      // The last board, in Kunden, is shown again, and its folder opened for it.
      await shows(rows, ['Archive', '  Old', '  Note', 'Workshops', '  Voting', '  Retro', '  Canvas', '  Kunden', '    Sprint Retro',
        'Inbox'], 'the order');
      await ui(`window.keeper.toggleFolder(${JSON.stringify(state().boards['added='].folderId)})`);
      await shows(rows, ['Archive', '  Old', '  Note', 'Workshops', '  Voting', '  Retro', '  Canvas', '  Kunden', 'Inbox'], 'Kunden closed');
    }],

    ['⌫ on a row deletes at once, with a toast inside the sidebar; Undo brings it back with its password', async () => {
      const asked = keeper.native.asked.length;
      await focusRow('Voting');
      await press('Backspace');
      await shows(rows, ['Archive', '  Old', '  Note', 'Workshops', '  Retro', '  Canvas', '  Kunden', 'Inbox'], 'Voting gone');
      assert.equal(keeper.native.asked.length, asked, 'no question');
      assert.equal(state().boards['v='], undefined);
      assert.equal(await toast(), '“Voting” deleted');
      assert.ok(within(await rect('document.querySelector("#toast")'), await sidebarRect()), 'inside the sidebar');
      assert.equal(await focused(), 'row:Retro', 'the next row takes focus');
      await clickAt('document.querySelector("#toast-undo")');
      await shows(rows, ['Archive', '  Old', '  Note', 'Workshops', '  Voting', '  Retro', '  Canvas', '  Kunden', 'Inbox'], 'Voting back');
      assert.equal(await toast(), null);
      assert.equal(await ui('window.keeper.revealPassword("v=")'), 'geheim');
      assert.equal(saved().boards['v='].order, 0);
    }],

    ['⌫ in a text field types; Inbox, Recent rows and a held key delete nothing', async () => {
      await ui('document.querySelector("#search").focus(); null');
      await press('Backspace');
      await focusRow('Inbox');
      await press('Backspace');
      await ui('document.querySelector("#recent .row").focus(); null');
      const recent = await ui('document.activeElement.dataset.id');
      await press('Backspace');
      await press('Delete');
      await focusRow('Canvas');
      send({ type: 'keyDown', keyCode: 'Backspace', modifiers: ['isAutoRepeat'] }); // held down: the repeats
      send({ type: 'keyUp', keyCode: 'Backspace' });
      await pause(150);
      assert.equal(await toast(), null);
      assert.ok(state().folders.inbox);
      assert.ok(state().boards[recent], 'the Recent board');
      assert.ok(state().boards['c='], 'Canvas');
    }],

    ['deleting a folder moves its boards to the Inbox; Undo puts them back', async () => {
      await openMenuOf('Workshops');
      await chooseItem('Delete');
      await shows(rows, ['Archive', '  Old', '  Note', 'Inbox', '  Voting', '  Retro', '  Canvas', '  Sprint Retro'], 'boards in Inbox');
      assert.equal(await toast(), '“Workshops” deleted');
      await clickAt('document.querySelector("#toast-undo")');
      await shows(rows, ['Archive', '  Old', '  Note', 'Workshops', '  Voting', '  Retro', '  Canvas', '  Kunden', 'Inbox'], 'all back');
      assert.equal(state().boards['added='].folderId, Object.values(state().folders).find((f) => f.name === 'Kunden').id);
    }],

    ['deletes while the toast shows add up; Undo restores them all, passwords included', async () => {
      await ui('window.keeper.setPassword("o=", "alt")');
      await focusRow('Old');
      await press('Backspace');
      await waitFor(async () => await toast() === '“Old” deleted', 'the first toast');
      await focusRow('Canvas');
      await press('Backspace');
      await waitFor(async () => await toast() === '2 items deleted', 'the count');
      await openMenuOf('Voting');
      await chooseItem('Delete');
      await waitFor(async () => await toast() === '3 items deleted', 'the count');
      assert.equal(await ui('document.querySelectorAll("#toast").length'), 1);
      await shows(rows, ['Archive', '  Note', 'Workshops', '  Retro', '  Kunden', 'Inbox'], 'all three gone');
      await clickAt('document.querySelector("#toast-undo")');
      await shows(rows, ['Archive', '  Old', '  Note', 'Workshops', '  Voting', '  Retro', '  Canvas', '  Kunden', 'Inbox'], 'all back');
      assert.equal(await ui('window.keeper.revealPassword("o=")'), 'alt');
      assert.equal(await ui('window.keeper.revealPassword("v=")'), 'geheim');
      assert.equal(await toast(), null);
      assert.equal(await ui('window.keeper.undo()'), false, 'nothing left to undo');
    }],

    ['deleting the shown board and undoing does not duplicate it', async () => {
      await ui('window.keeper.openBoard("r=")');
      await waitFor(() => keeper.boardOf(keeper.view.webContents) === 'r=' && !keeper.view.webContents.isLoading(), 'Retro shown');
      await ui('window.keeper.remove("board", "r=")');
      await waitFor(() => keeper.view.webContents.getURL() === 'https://miro.com/app/', 'Miro home');
      await ui('window.keeper.undo()');
      await pause(300);
      // The page's title, which the board took while shown.
      await shows(rows, ['Archive', '  Old', '  Note', 'Workshops', '  Voting', '  Sprint Retro', '  Canvas', '  Kunden', 'Inbox'],
        'Retro once');
      assert.equal(Object.keys(state().boards).filter((id) => id === 'r=').length, 1);
      assert.equal(await ui('document.querySelectorAll("#recent .row[data-id=\\"r=\\"]").length'), 0);
    }],

    ['the toast goes 6 seconds after the last delete, and with it the undo', async () => {
      await ui('window.keeper.remove("board", "n=")');
      await waitFor(async () => await toast() === '“Note” deleted', 'the toast');
      await pause(3000);
      await ui('window.keeper.remove("board", "o=")'); // starts the 6 seconds again
      await waitFor(async () => await toast() === '2 items deleted', 'the count');
      const start = Date.now();
      await pause(5400);
      assert.equal(await toast(), '2 items deleted', 'still there 5.4 s after the last delete');
      await waitFor(async () => await toast() === null, 'the toast to go', 1500);
      assert.ok(Date.now() - start < 6800);
      assert.equal(await ui('window.keeper.undo()'), false);
      assert.equal(state().boards['n='], undefined);
      assert.equal(state().boards['o='], undefined);
    }],

    ['the collapsed rail has no menus', async () => {
      await openMenuOf('Canvas');
      await ui('window.keeper.setSidebar({ collapsed: true })');
      await waitFor(() => ui('document.body.classList.contains("collapsed")'), 'the rail');
      assert.equal(await menuOpen(), false);
      const button = await rect('document.querySelector(".rail-board")');
      const at = { x: Math.round(button.left + 8), y: Math.round(button.top + 8), button: 'right', clickCount: 1 };
      send({ type: 'mouseDown', ...at });
      send({ type: 'mouseUp', ...at });
      await pause(100);
      assert.equal(await menuOpen(), false);
      await ui('window.keeper.setSidebar({ collapsed: false })');
      await close(keeper);
    }],

    ['adding a board filed elsewhere shows it where it is; a failed add leaves the field usable', async () => {
      const other = path.join(temp, 'organise-add');
      const library = createLibrary();
      const kept = addFolder(library, 'Kept');
      recordBoard(library, { id: 'filed=', title: 'Filed', folderId: kept });
      library.importOffered = true;
      fs.mkdirSync(other, { recursive: true });
      store.save(path.join(other, 'library.json'), library);
      keeper = await startApp(other);
      const addLink = async (text) => {
        await ui('document.querySelector("#add").click()');
        await waitFor(menuOpen, 'the + menu');
        await ui(`[...document.querySelectorAll('#menu [role=menuitem]')].find((item) => item.textContent === 'Add board by link').click()`);
        await waitFor(() => ui('Boolean(document.querySelector("input.add-link"))'), 'the link field');
        await ui(`{ const input = document.querySelector('input.add-link'); input.value = ${JSON.stringify(text)};
          input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); } null`);
      };
      await addLink('https://miro.com/app/board/filed=/');
      await waitFor(() => keeper.boardOf(keeper.view.webContents) === 'filed=', 'the board shown');
      assert.equal(keeper.getState().boards['filed='].folderId, kept, 'not moved to the Inbox');
      await waitFor(() => keeper.getState().expanded.includes(kept), 'its folder opened');
      await waitFor(async () => (await rows()).includes('  Sprint Retro'), 'the board in Kept');

      // A failure in main must not leave the field stuck, with the tree no longer drawn.
      ipcMain.removeHandler('keeper:addBoard');
      ipcMain.handle('keeper:addBoard', () => { throw new Error('broken'); });
      await addLink('https://miro.com/app/board/new=/');
      await waitFor(() => ui('document.querySelector("input.add-link")?.getAttribute("aria-invalid") === "true"'), 'the refusal');
      await ui(`document.querySelector('input.add-link').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); null`);
      await waitFor(() => ui('document.querySelector("input.add-link") === null'), 'the field gone');
      await ui(`window.keeper.addFolder(null, 'Later')`);
      await waitFor(async () => (await rows()).includes('Later'), 'the tree drawn again');
      await close(keeper);
    }],
  ];
};
