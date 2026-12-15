const assert = require('node:assert/strict');
const path = require('node:path');
const { clipboard } = require('electron');
const { startApp, waitFor, inPage, close } = require('./helpers');

const link = (id) => `https://miro.com/app/board/${id}/`;

// The button beside the sidebar toggle, and the link field it shows under the top bar.
exports.tests = (temp) => {
  const dir = path.join(temp, 'openlink');
  let keeper;

  const ui = (code) => inPage(keeper.win.webContents, code);
  const state = () => keeper.getState();
  const fieldShown = () => ui('(() => { const row = document.querySelector("#open-link-row"); return Boolean(row) && !row.hidden && row.getClientRects().length > 0; })()');
  const waitForField = (shown) => waitFor(async () => (await fieldShown()) === shown, shown ? 'the link field' : 'the field to go');
  const field = (code) => ui(`(() => { const input = document.querySelector('#open-link-input'); return ${code}; })()`);
  const press = (key) => ui(`document.querySelector('#open-link-input').dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true })); null`);
  const enter = (text) => ui(`{ const input = document.querySelector('#open-link-input'); input.value = ${JSON.stringify(text)}; input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); } null`);

  return [
    ['the top bar has a button for opening a board by link, beside the sidebar toggle', async () => {
      keeper = await startApp(dir);
      clipboard.writeText('');
      assert.deepEqual(await ui(`(() => {
        const bar = document.querySelector('.titlebar');
        const button = document.querySelector('#open-link');
        return [bar.contains(button), button.nextElementSibling?.id, button.title, button.getAttribute('aria-label')];
      })()`), [true, 'toggle-sidebar', 'Open board by link', 'Open board by link']);
      assert.equal(await fieldShown(), false, 'no field until asked for');
    }],

    ['the button shows the field, filled with a board link from the clipboard and selected', async () => {
      clipboard.writeText(`${link('copied=')}\nPassword: secret`);
      await ui('document.querySelector("#open-link").click()');
      await waitForField(true);
      await waitFor(async () => (await field('input.value')) !== '', 'the clipboard link');
      assert.equal(await field('input.value'), link('copied='), 'only the first word');
      assert.deepEqual(await field('[document.activeElement === input, input.selectionStart, input.selectionEnd, input.placeholder]'),
        [true, 0, link('copied=').length, 'Paste a Miro link or invite']);
    }],

    ['the button again, or Esc, closes the field and keeps nothing', async () => {
      await ui('document.querySelector("#open-link").click()');
      await waitForField(false);
      await ui('document.querySelector("#open-link").click()');
      await waitForField(true);
      await press('Escape');
      await waitForField(false);
      assert.equal(Object.hasOwn(state().boards, 'copied='), false);
    }],

    ['Enter on a link opens the board, files a new one in the Inbox and closes the field', async () => {
      await ui('document.querySelector("#open-link").click()');
      await waitForField(true);
      await enter(`${link('typed=')} Password: secret`);
      await waitFor(() => state().boards['typed='], 'the board');
      assert.equal(state().boards['typed='].folderId, 'inbox');
      assert.equal(state().boards['typed='].secret, null, 'the password line goes nowhere');
      await waitFor(() => keeper.boardOf(keeper.view.webContents) === 'typed=', 'the board shown');
      await waitForField(false);
    }],

    ['something that is no board link is refused under the field, which stays open', async () => {
      clipboard.writeText('nothing to see');
      await ui('document.querySelector("#open-link").click()');
      await waitForField(true);
      assert.equal(await field('input.value'), '', 'no link on the clipboard, no prefill');
      const boards = Object.keys(state().boards).length;
      await enter('no link here');
      await waitFor(() => field('input.getAttribute("aria-invalid") === "true"'), 'the refusal');
      assert.equal(await ui('document.querySelector("#open-link-hint").textContent'), 'Not a link to a Miro board');
      assert.equal(await fieldShown(), true);
      assert.equal(Object.keys(state().boards).length, boards);
      await ui('{ const input = document.querySelector("#open-link-input"); input.value = "x"; input.dispatchEvent(new Event("input", { bubbles: true })); } null');
      assert.equal(await field('input.getAttribute("aria-invalid")'), null, 'typing clears the refusal');
      assert.equal(await ui('document.querySelector("#open-link-hint").textContent'), '');
      await press('Escape');
      await waitForField(false);
    }],

    ['a board that is known opens where it is filed', async () => {
      const id = Object.keys(state().boards)[0];
      const folderId = state().boards[id].folderId;
      await ui('document.querySelector("#open-link").click()');
      await waitForField(true);
      await enter(link(id));
      await waitForField(false);
      assert.equal(state().boards[id].folderId, folderId);
    }],

    ['collapsed, the rail has the button, and it opens the sidebar with the field', async () => {
      await ui('window.keeper.setSidebar({ collapsed: true })');
      await waitFor(() => state().sidebarCollapsed, 'the rail');
      assert.equal(await ui('document.querySelector("#rail-open-link").getClientRects().length > 0'), true, 'the rail button');
      assert.equal(await ui('document.querySelector("#open-link").getClientRects().length'), 0, 'the top bar button is for the sidebar');
      assert.equal(await fieldShown(), false);
      clipboard.writeText(link('rail='));
      await ui('document.querySelector("#rail-open-link").click()');
      await waitFor(() => !state().sidebarCollapsed, 'the sidebar');
      await waitForField(true);
      await waitFor(async () => (await field('input.value')) === link('rail='), 'the clipboard link');
      await press('Escape');
      await waitForField(false);
    }],

    ['the button names itself in both languages, in full at the narrowest sidebar', async () => {
      await ui('window.keeper.setSidebar({ width: 232 })');
      const label = () => ui('(() => { const l = document.querySelector("#open-link .open-link-label"); return [l.textContent, l.scrollWidth <= l.clientWidth]; })()');
      assert.deepEqual(await label(), ['Open board', true]);
      await ui('window.keeper.setLanguage("de")');
      await waitFor(async () => (await ui('document.querySelector("#open-link").title')) === 'Board per Link öffnen', 'the German title');
      assert.deepEqual(await label(), ['Board öffnen', true]);
      await ui('window.keeper.setLanguage("en")');
      await close(keeper);
    }],
  ];
};
