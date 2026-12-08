const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startApp, waitFor, inPage, close } = require('./helpers');

const link = (id) => `https://miro.com/app/board/${id}/`;

exports.tests = (temp) => {
  const dir = path.join(temp, 'sidebar');
  let keeper;
  let outer;
  let inner;

  const ui = (code) => inPage(keeper.win.webContents, code);
  const page = (code) => inPage(keeper.view.webContents, code);
  const url = () => keeper.view.webContents.getURL();
  const state = () => keeper.getState();
  const saved = () => JSON.parse(fs.readFileSync(path.join(dir, 'library.json'), 'utf8'));

  // Every row as `label` indented by its depth.
  const rows = () => ui(`[...document.querySelectorAll('#tree .row')]
    .map((row) => '  '.repeat(row.dataset.depth) + (row.querySelector('input')?.value ?? row.querySelector('.label').textContent))`);
  const activeRows = () => ui(`[...document.querySelectorAll('.row.active .label')].map((label) => label.textContent)`);
  const showsRows = async (expected) => {
    let seen;
    await waitFor(async () => {
      seen = await rows();
      return JSON.stringify(seen) === JSON.stringify(expected);
    }, 'the rows').catch(() => assert.deepEqual(seen, expected));
  };

  const find = (label) => `[...document.querySelectorAll('#tree .row')]
    .find((row) => row.querySelector('.label')?.textContent === ${JSON.stringify(label)})`;
  const click = (label) => ui(`${find(label)}.click()`);

  // Right-clicks a row (or the empty space) and returns the menu the app wanted to show.
  async function menuFor(label) {
    keeper.native.menu = null;
    const target = label === null ? 'document.querySelector("#tree")' : find(label);
    await ui(`${target}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); null`);
    return waitFor(() => keeper.native.menu, 'a context menu');
  }
  const labels = (menu) => menu.map((item) => item.label);
  const choose = async (label, item) => (await menuFor(label)).find((entry) => entry.label === item).click();

  const renaming = () => ui('document.querySelector("input.rename")?.value ?? null');
  const type = (value, key) => ui(`{
    const input = document.querySelector('input.rename');
    input.value = ${JSON.stringify(value)};
    input.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', bubbles: true }));
  } null`);

  // Drags one row onto another, or onto the empty space of the tree.
  const drag = (from, to) => ui(`{
    const data = new DataTransfer();
    const fire = (element, name) => {
      const event = new DragEvent(name, { bubbles: true, cancelable: true, dataTransfer: data });
      element.dispatchEvent(event);
      return event.defaultPrevented;
    };
    const source = ${find(from)};
    const target = ${to === null ? 'document.querySelector("#tree")' : find(to)};
    fire(source, 'dragstart');
    const accepted = fire(target, 'dragover');
    if (accepted) fire(target, 'drop');
    fire(source, 'dragend');
    accepted;
  }`);

  return [
    ['opening a board in a closed nested folder reveals and highlights it', async () => {
      keeper = await startApp(dir);
      await keeper.openLink(link('deep='));
      outer = await ui('window.keeper.addFolder(null)');
      await ui(`window.keeper.renameFolder("${outer}", "Clients")`);
      inner = await ui(`window.keeper.addFolder("${outer}")`);
      await ui(`window.keeper.renameFolder("${inner}", "Acme")`);
      await ui(`window.keeper.moveBoard("deep=", "${inner}")`);
      await ui('window.keeper.home()');
      await ui(`window.keeper.toggleFolder("${outer}")`);
      await ui(`window.keeper.toggleFolder("${inner}")`);
      await showsRows(['Clients', 'Inbox']);
      assert.deepEqual(await activeRows(), []);

      await keeper.openLink(link('deep='));
      await showsRows(['Clients', '  Acme', '    Sprint Retro', 'Inbox']);
      assert.deepEqual(await activeRows(), ['Sprint Retro']);
      assert.deepEqual(saved().expanded.filter((id) => id !== 'inbox').sort(), [outer, inner].sort());
    }],

    ['a folder closed by hand stays closed while the same board is shown', async () => {
      await click('Clients');
      await showsRows(['Clients', 'Inbox']);
      assert.ok(!saved().expanded.includes(outer));
      await page('document.title = "Retro Two - Miro"');
      await waitFor(() => state().boards['deep='].title === 'Retro Two', 'the new title');
      await page('history.replaceState({}, "", "?moveToWidget=1")');
      await new Promise((resolve) => setTimeout(resolve, 200));
      await showsRows(['Clients', 'Inbox']);
      await keeper.openLink(link('deep=')); // asking for it reveals it again, without a reload
      await showsRows(['Clients', '  Acme', '    Retro Two', 'Inbox']);
      assert.equal(url(), `${link('deep=')}?moveToWidget=1`);
    }],

    ['a click opens a board; a favorite is listed twice and highlighted once', async () => {
      await ui('window.keeper.home()');
      await waitFor(async () => (await activeRows()).length === 0, 'no active row');
      await click('Retro Two');
      await waitFor(async () => url().startsWith(link('deep=')) && (await activeRows())[0] === 'Retro Two', 'the board');
      await page('document.title = "Sprint Retro - Miro"');
      await showsRows(['Clients', '  Acme', '    Sprint Retro', 'Inbox']);
      await choose('Sprint Retro', 'Favorite');
      await showsRows(['FAVORITES', 'Sprint Retro', 'Clients', '  Acme', '    Sprint Retro', 'Inbox']);
      assert.equal(saved().boards['deep='].favorite, true);
      await waitFor(async () => (await activeRows()).length === 1, 'one active row');
      assert.equal((await menuFor('Sprint Retro')).find((item) => item.label === 'Favorite').checked, true);
      await choose('Sprint Retro', 'Favorite');
      await showsRows(['Clients', '  Acme', '    Sprint Retro', 'Inbox']);
      await page('document.title = "Retro Two - Miro"');
      await showsRows(['Clients', '  Acme', '    Retro Two', 'Inbox']);
    }],

    ['each kind of row has its own context menu', async () => {
      assert.deepEqual(labels(await menuFor('Clients')), ['New Folder', 'Rename', 'Delete']);
      assert.deepEqual(labels(await menuFor('Inbox')), ['New Folder']);
      assert.deepEqual(labels(await menuFor('Retro Two')), ['Favorite', 'Remove from Boardkeeper']);
      assert.deepEqual(labels(await menuFor(null)), ['New Folder']);
    }],

    ['the button makes a folder that is renamed in place', async () => {
      await ui('document.querySelector("#new-folder").click()');
      await waitFor(async () => await renaming() === 'New Folder', 'the rename input');
      await type('  Internal  ', 'Enter');
      await showsRows(['Clients', '  Acme', '    Retro Two', 'Internal', 'Inbox']);
      assert.equal(await renaming(), null);
      assert.ok(Object.values(saved().folders).some((folder) => folder.name === 'Internal'));
    }],

    ['blank names are refused and Escape changes nothing', async () => {
      await choose('Internal', 'Rename');
      await waitFor(async () => await renaming() === 'Internal', 'the rename input');
      await type('   ', 'Enter');
      await waitFor(async () => await renaming() === null, 'the end of renaming');
      await choose('Internal', 'Rename');
      await waitFor(async () => await renaming() === 'Internal', 'the rename input');
      await type('Other', 'Escape');
      await waitFor(async () => await renaming() === null, 'the end of renaming');
      const id = Object.values(state().folders).find((folder) => folder.name === 'Internal').id;
      await ui(`window.keeper.renameFolder("${id}", "  ")`);
      await ui(`window.keeper.renameFolder("${id}")`);
      assert.equal(state().folders[id].name, 'Internal');
      await showsRows(['Clients', '  Acme', '    Retro Two', 'Internal', 'Inbox']);
    }],

    ['renaming survives a change from the page, and a subfolder can be made in the Inbox', async () => {
      await choose('Inbox', 'New Folder');
      await waitFor(async () => await renaming() === 'New Folder', 'the rename input');
      await ui('document.querySelector("input.rename").value = "Half typ"; null');
      await page('document.title = "Retro Three - Miro"');
      await waitFor(() => state().boards['deep='].title === 'Retro Three', 'the new title');
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(await renaming(), 'Half typ');
      await type('Later', 'Enter');
      await showsRows(['Clients', '  Acme', '    Retro Three', 'Internal', 'Inbox', '  Later']);
    }],

    ['drag and drop moves boards and folders', async () => {
      assert.equal(await drag('Retro Three', 'Internal'), true);
      await waitFor(() => state().boards['deep='].folderId !== inner, 'the board to move');
      await click('Internal');
      await showsRows(['Clients', '  Acme', 'Internal', '  Retro Three', 'Inbox', '  Later']);

      assert.equal(await drag('Acme', null), true); // empty space is the root
      await showsRows(['Clients', 'Internal', '  Retro Three', 'Acme', 'Inbox', '  Later']);
      assert.equal(saved().folders[inner].parentId, null);

      assert.equal(await drag('Acme', 'Retro Three'), true); // onto a board: into its folder
      await showsRows(['Clients', 'Internal', '  Retro Three', '  Acme', 'Inbox', '  Later']);

      await drag('Retro Three', 'Internal'); // where it already is: it keeps its place
      await drag('Retro Three', 'Acme'); // onto a folder beside it, and back to the end
      await waitFor(() => state().boards['deep='].folderId === inner, 'the board in Acme');
      await drag('Retro Three', 'Internal');
      await showsRows(['Clients', 'Internal', '  Acme', '  Retro Three', 'Inbox', '  Later']);
      await drag('Retro Three', 'Internal');
      await drag('Acme', 'Internal');
      await new Promise((resolve) => setTimeout(resolve, 100));
      await showsRows(['Clients', 'Internal', '  Acme', '  Retro Three', 'Inbox', '  Later']);

      assert.equal(await drag('Retro Three', null), false); // boards have no place at the root
      await drag('Internal', 'Acme'); // into its own subfolder
      await drag('Inbox', 'Clients');
      await new Promise((resolve) => setTimeout(resolve, 100));
      await showsRows(['Clients', 'Internal', '  Acme', '  Retro Three', 'Inbox', '  Later']);
    }],

    ['search lists matching boards; clearing it brings the tree back', async () => {
      const search = (text) => ui(`{
        const input = document.querySelector('#search');
        input.value = ${JSON.stringify(text)};
        input.dispatchEvent(new Event('input'));
      } null`);
      await search('three');
      await showsRows(['Retro Three']);
      assert.deepEqual(await activeRows(), ['Retro Three']);
      await search('');
      await showsRows(['Clients', 'Internal', '  Acme', '  Retro Three', 'Inbox', '  Later']);
    }],

    ['a title from the web is shown as text', async () => {
      const title = '<img src=x onerror="window.pwned=1"><b>bold</b>';
      await page(`document.title = ${JSON.stringify(title)}`);
      await waitFor(async () => (await activeRows())[0] === title, 'the title as text');
      assert.equal(await ui('document.querySelectorAll("#tree img, #tree b").length'), 0);
      await page('document.title = "Retro Three - Miro"');
      await waitFor(async () => (await activeRows())[0] === 'Retro Three', 'the title');
    }],

    ['deleting a folder asks first and moves its boards to the Inbox', async () => {
      keeper.native.answer = false;
      await choose('Internal', 'Delete');
      await waitFor(() => keeper.native.asked.length === 1, 'the question');
      assert.match(keeper.native.asked[0].message, /Internal/);
      await showsRows(['Clients', 'Internal', '  Acme', '  Retro Three', 'Inbox', '  Later']);
      keeper.native.answer = true;
      await choose('Internal', 'Delete');
      await showsRows(['Clients', 'Inbox', '  Later', '  Retro Three']);
      assert.equal(saved().boards['deep='].folderId, 'inbox');
      assert.equal(saved().folders[inner], undefined);
      assert.equal(await ui('document.querySelector("#tree .count").textContent'), '1');
    }],

    ['removing the shown board asks first, leaves it and keeps it removed', async () => {
      keeper.native.answer = false;
      await choose('Retro Three', 'Remove from Boardkeeper');
      await waitFor(() => keeper.native.asked.length === 3, 'the question');
      assert.ok(state().boards['deep=']);
      keeper.native.answer = true;
      await choose('Retro Three', 'Remove from Boardkeeper');
      await waitFor(() => url() === 'https://miro.com/app/' && !keeper.view.webContents.isLoading(), 'the home page');
      await showsRows(['Clients', 'Inbox', '  Later']);
      assert.equal(saved().boards['deep='], undefined);
    }],

    ['the tree is as it was after a restart', async () => {
      await close(keeper);
      keeper = await startApp(dir);
      await showsRows(['Clients', 'Inbox', '  Later']);
      await close(keeper);
    }],
  ];
};
