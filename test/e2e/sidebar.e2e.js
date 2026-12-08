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
  const activeRows = () => ui(`[...document.querySelectorAll('#tree .row.active .label')].map((label) => label.textContent)`);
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

  const renaming = () => ui('document.querySelector("input.rename")?.value ?? null');
  const type = (value, key) => ui(`{
    const input = document.querySelector('input.rename');
    input.value = ${JSON.stringify(value)};
    input.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', bubbles: true }));
  } null`);
  const rename = (label) => ui(`{
    const row = ${find(label)};
    row.focus();
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'F2', bubbles: true, cancelable: true }));
  } null`);
  const folderId = (name) => Object.values(state().folders).find((folder) => folder.name === name).id;
  const move = (kind, id, parentId, before = null) => ui(`window.keeper.move(${JSON.stringify({ kind, id })},
    ${JSON.stringify(parentId)}, ${JSON.stringify(before)})`);

  return [
    ['opening a board in a closed nested folder reveals and highlights it', async () => {
      keeper = await startApp(dir);
      await keeper.openLink(link('deep='));
      outer = await ui('window.keeper.addFolder(null)');
      await ui(`window.keeper.renameFolder("${outer}", "Clients")`);
      inner = await ui(`window.keeper.addFolder("${outer}")`);
      await ui(`window.keeper.renameFolder("${inner}", "Acme")`);
      await move('board', 'deep=', inner);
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

    ['a click opens a board, highlighted in Recent and in the tree; there are no favorites', async () => {
      await ui('window.keeper.home()');
      await waitFor(async () => (await activeRows()).length === 0, 'no active row');
      await click('Retro Two');
      await waitFor(async () => url().startsWith(link('deep=')) && (await activeRows())[0] === 'Retro Two', 'the board');
      await page('document.title = "Sprint Retro - Miro"');
      await showsRows(['Clients', '  Acme', '    Sprint Retro', 'Inbox']);
      await waitFor(async () => JSON.stringify(await ui(`[...document.querySelectorAll('#recent .row.active .label')]
        .map((label) => label.textContent)`)) === '["Sprint Retro"]', 'the active row in Recent');
      assert.equal(await ui('document.querySelectorAll("[aria-selected=true]").length'), 2);
      assert.equal(await ui('document.body.textContent.includes("FAVORIT")'), false);
      await page('document.title = "Retro Two - Miro"');
      await showsRows(['Clients', '  Acme', '    Retro Two', 'Inbox']);
    }],

    ['+ makes a folder that is named in place', async () => {
      await ui('document.querySelector("#add").click()');
      await waitFor(() => ui('Boolean(document.querySelector("#menu:not([hidden])"))'), 'the + menu');
      await ui(`[...document.querySelectorAll('#menu [role=menuitem]')].find((item) => item.textContent === 'New Folder').click()`);
      await waitFor(async () => await renaming() === 'New Folder', 'the name field');
      await type('  Internal  ', 'Enter');
      await showsRows(['Clients', '  Acme', '    Retro Two', 'Internal', 'Inbox']);
      assert.equal(await renaming(), null);
      assert.ok(Object.values(saved().folders).some((folder) => folder.name === 'Internal'));
    }],

    ['blank names are refused and Escape changes nothing', async () => {
      await rename('Internal');
      await waitFor(async () => await renaming() === 'Internal', 'the rename input');
      await type('   ', 'Enter');
      await waitFor(async () => await renaming() === null, 'the end of renaming');
      await rename('Internal');
      await waitFor(async () => await renaming() === 'Internal', 'the rename input');
      await type('Other', 'Escape');
      await waitFor(async () => await renaming() === null, 'the end of renaming');
      const id = folderId('Internal');
      await ui(`window.keeper.renameFolder("${id}", "  ")`);
      await ui(`window.keeper.renameFolder("${id}")`);
      assert.equal(state().folders[id].name, 'Internal');
      assert.equal(await ui('window.keeper.addFolder(null, "   ")'), null);
      await showsRows(['Clients', '  Acme', '    Retro Two', 'Internal', 'Inbox']);
    }],

    ['renaming survives a change from the page, and a subfolder can be made in the Inbox', async () => {
      await rename('Internal');
      await waitFor(async () => await renaming() === 'Internal', 'the rename input');
      await ui('document.querySelector("input.rename").value = "Half typ"; null');
      await page('document.title = "Retro Three - Miro"');
      await waitFor(() => state().boards['deep='].title === 'Retro Three', 'the new title');
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(await renaming(), 'Half typ');
      await type('Internal', 'Escape');
      await ui('window.keeper.addFolder("inbox", "Later")');
      await showsRows(['Clients', '  Acme', '    Retro Three', 'Internal', 'Inbox', '  Later']);
    }],

    ['moves keep to what the tree allows', async () => {
      assert.equal(await move('board', 'deep=', folderId('Internal')), true);
      await ui(`window.keeper.toggleFolder("${folderId('Internal')}")`);
      await showsRows(['Clients', '  Acme', 'Internal', '  Retro Three', 'Inbox', '  Later']);

      assert.equal(await move('folder', inner, null, folderId('Internal')), true);
      await showsRows(['Clients', 'Acme', 'Internal', '  Retro Three', 'Inbox', '  Later']);
      assert.equal(saved().folders[inner].parentId, null);
      assert.equal(await move('folder', inner, folderId('Internal')), true);
      await showsRows(['Clients', 'Internal', '  Retro Three', '  Acme', 'Inbox', '  Later']);
      assert.equal(await move('folder', inner, folderId('Internal'), 'deep='), true);
      await showsRows(['Clients', 'Internal', '  Acme', '  Retro Three', 'Inbox', '  Later']);

      assert.equal(await move('board', 'deep=', null), false); // boards have no place at the top level
      assert.equal(await move('folder', folderId('Internal'), inner), false); // into its own subfolder
      assert.equal(await move('folder', 'inbox', outer), false);
      assert.equal(await move('board', 'deep=', 'nowhere'), false);
      assert.equal(await move('folder', inner, folderId('Internal'), 'deep='), true); // where it is already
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

    ['deleting a folder asks nothing and moves its boards to the Inbox', async () => {
      assert.equal(await ui(`window.keeper.remove('folder', "${folderId('Internal')}")`), true);
      await showsRows(['Clients', 'Inbox', '  Later', '  Retro Three']);
      assert.equal(saved().boards['deep='].folderId, 'inbox');
      assert.equal(saved().folders[inner], undefined);
      assert.deepEqual(keeper.native.asked, []);
      assert.deepEqual(await ui(`[...document.querySelectorAll('#tree .folder')]
        .map((row) => row.querySelector('.count').textContent)`), ['0', '1', '0']); // Clients, Inbox, Later
      assert.equal(await ui(`window.keeper.remove('folder', 'inbox')`), false);
    }],

    ['removing the shown board leaves it and keeps it removed', async () => {
      assert.equal(await ui(`window.keeper.remove('board', 'deep=')`), true);
      await waitFor(() => url() === 'https://miro.com/app/' && !keeper.view.webContents.isLoading(), 'the home page');
      await showsRows(['Clients', 'Inbox', '  Later']);
      assert.equal(saved().boards['deep='], undefined);
      assert.equal(await ui(`window.keeper.remove('board', 'deep=')`), false);
    }],

    ['the tree is as it was after a restart', async () => {
      await close(keeper);
      keeper = await startApp(dir);
      await showsRows(['Clients', 'Inbox', '  Later']);
      await close(keeper);
    }],
  ];
};
