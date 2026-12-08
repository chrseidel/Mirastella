const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startApp, waitFor, inPage, header, close, xor } = require('./helpers');
const { inviteText } = require('../../src/core/urls');
const { createT } = require('../../src/core/i18n');

const SHARED = 'https://miro.com/app/board/a=/?share_link_id=1';
const unseal = (sealed) => xor(Buffer.from(sealed, 'base64')).toString();

exports.tests = (temp) => {
  const dir = path.join(temp, 'tracking');
  let keeper;
  let link;
  const url = () => keeper.view.webContents.getURL();
  const board = (id) => keeper.getState().boards[id];

  return [
    ['an empty library opens the Miro home page', async () => {
      keeper = await startApp(dir);
      await waitFor(() => url() === 'https://miro.com/app/', 'the home page');
      assert.deepEqual(keeper.getState().boards, {});
    }],

    ['a share link is recorded in the Inbox with its title', async () => {
      assert.equal(await keeper.openLink(SHARED), true);
      const state = keeper.getState();
      assert.deepEqual(Object.keys(state.boards), ['a=']);
      assert.equal(board('a=').folderId, 'inbox');
      assert.equal(board('a=').title, 'Sprint Retro');
      assert.equal(state.lastBoardId, 'a=');
      link = board('a=').link;
      assert.ok(link);
      assert.ok(!link.includes('share_link_id'));
      assert.equal(unseal(link), SHARED);
      const file = fs.readFileSync(path.join(dir, 'library.json'), 'utf8');
      assert.ok(!file.includes('share_link_id'));
      assert.deepEqual(JSON.parse(file), state);
    }],

    ['the bare URL of a known board keeps the saved link', async () => {
      assert.equal(await keeper.openLink('https://miro.com/app/board/a=/'), true);
      assert.deepEqual(Object.keys(keeper.getState().boards), ['a=']);
      assert.equal(board('a=').link, link);
    }],

    ['a link that is no Miro board is refused', async () => {
      for (const other of ['https://example.com/', 'https://miro.com/app/dashboard/', 'blob:https://miro.com/app/board/z=/', '', undefined]) {
        assert.equal(await keeper.openLink(other), false);
      }
      assert.deepEqual(Object.keys(keeper.getState().boards), ['a=']);
    }],

    ['without encryption the stored link is kept', async () => {
      keeper.safeStorage.available = false;
      await keeper.openLink('https://miro.com/app/board/a=/?share_link_id=2');
      keeper.safeStorage.available = true;
      assert.equal(board('a=').link, link);
    }],

    ['an in-page navigation records the board without borrowing the old title', async () => {
      await inPage(keeper.view.webContents, 'history.pushState({}, "", "/app/board/b=/")');
      await waitFor(() => board('b='), 'board b=');
      assert.equal(keeper.getState().lastBoardId, 'b=');
      assert.equal(board('b=').title, 'Untitled board');
      await waitFor(async () => await header(keeper) === 'Inbox / Untitled board', 'the header');
    }],

    ['the name follows the page title, but not a generic one', async () => {
      await inPage(keeper.view.webContents, 'document.title = "Roadmap - Miro"');
      await waitFor(() => board('b=').title === 'Roadmap', 'the new title');
      await waitFor(async () => await header(keeper) === 'Inbox / Roadmap', 'the header');
      await inPage(keeper.view.webContents, 'document.title = "Sign in | Miro"');
      await waitFor(() => keeper.view.webContents.getTitle() === 'Sign in | Miro', 'the generic title');
      assert.equal(board('b=').title, 'Roadmap');
    }],

    ['a page inside an iframe is not tracked', async () => {
      await inPage(keeper.view.webContents, `new Promise((resolve) => {
        const frame = document.createElement('iframe');
        frame.onload = () => { frame.contentWindow.history.pushState({}, '', '/app/board/framed=/'); resolve(); };
        frame.src = '/app/';
        document.body.append(frame);
      })`);
      await inPage(keeper.view.webContents, 'history.pushState({}, "", "/app/board/c=/")');
      await waitFor(() => board('c='), 'board c=');
      assert.equal(board('framed='), undefined);
    }],

    ['a share link survives a redirect that drops it', async () => {
      const pasted = 'https://miro.com/app/board/r=/?share_link_id=3&redirect=1';
      await keeper.openLink(pasted);
      assert.equal(url(), 'https://miro.com/app/board/r=/');
      assert.equal(unseal(board('r=').link), pasted);
    }],

    ['a page that blocks unloading cannot stop a board switch', async () => {
      await keeper.openLink('https://miro.com/app/board/busy=/');
      const busy = keeper.view;
      // A link with a query navigates the loaded board's own view, whose page blocks unloading.
      await inPage(busy.webContents, 'null'); // a user gesture, without which Chromium ignores the handler
      const again = 'https://miro.com/app/board/busy=/?moveToWidget=1';
      keeper.openLink(again); // not awaited: a blocked load may never settle
      await waitFor(() => url() === again && !busy.webContents.isLoading(), 'the busy board again');
      assert.equal(keeper.view, busy);
      // So does a board link the page opens.
      await inPage(busy.webContents, 'null');
      const next = 'https://miro.com/app/board/next=/';
      await inPage(busy.webContents, `window.open(${JSON.stringify(next)}); null`);
      await waitFor(() => url() === next && !busy.webContents.isLoading() && board('next='), 'the next board');
      assert.equal(keeper.view, busy);
    }],

    ['a pasted invite opens its link; the password line goes nowhere', async () => {
      const invited = 'https://miro.com/app/board/invited=/?share_link_id=123';
      assert.equal(await keeper.openLink(inviteText(invited, 'hunter2', createT('de'))), true);
      await waitFor(() => url() === invited && !keeper.view.webContents.isLoading(), 'the invited board');
      await waitFor(() => board('invited=')?.link, 'its share link');
      assert.equal(unseal(board('invited=').link), invited);
      assert.equal(await keeper.openLink(` \n${invited}\t `), true); // surrounding whitespace is no matter
      assert.equal(unseal(board('invited=').link), invited);
      assert.equal(await keeper.openLink('https://user:pw@miro.com/app/board/invited=/?share_link_id=9'), false);
      assert.equal(unseal(board('invited=').link), invited);
    }],

    ['the next start shows the last board', async () => {
      await keeper.openLink(SHARED);
      await close(keeper);
      keeper = await startApp(dir);
      await waitFor(() => url() === SHARED, 'the last board');
      await waitFor(async () => await header(keeper) === 'Inbox / Sprint Retro', 'the header');
      await close(keeper);
    }],
  ];
};
