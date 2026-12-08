const assert = require('node:assert/strict');
const path = require('node:path');
const { startApp, waitFor, inPage, header, close } = require('./helpers');

const link = (id) => `https://miro.com/app/board/${id}/`;
const HOME = 'https://miro.com/app/';

exports.tests = (temp) => {
  const dir = path.join(temp, 'pool');
  let keeper;
  const contents = {}; // the webContents each board was first loaded in
  let loads = 0; // navigations started in board a's page

  const ui = (code) => inPage(keeper.win.webContents, code);
  const shown = () => keeper.view.webContents;
  const board = (id) => keeper.getState().boards[id];
  const children = () => keeper.win.contentView.children;
  const activeRows = () => ui(`[...document.querySelectorAll('#tree .row.active .label')].map((label) => label.textContent)`);
  const click = (label) => ui(`[...document.querySelectorAll('#tree .row')]
    .find((row) => row.querySelector('.label')?.textContent === ${JSON.stringify(label)}).click()`);
  const settled = (target) => waitFor(() => shown().getURL() === target && !shown().isLoading(), target);
  const gone = (id) => waitFor(() => contents[id].isDestroyed(), `the view of ${id} to be destroyed`);

  async function open(id, title) {
    await keeper.openLink(link(id));
    contents[id] = shown();
    if (title) {
      await inPage(contents[id], `document.title = ${JSON.stringify(`${title} - Miro`)}`);
      await waitFor(() => board(id).title === title, `the title of ${id}`);
    }
  }

  return [
    ['a loaded board is shown again from the sidebar without a new load', async () => {
      keeper = await startApp(dir);
      await settled(HOME);
      contents.home = shown();
      await open('a=', 'Alpha');
      await inPage(contents['a='], 'window.marker = "kept"');
      contents['a='].on('did-start-navigation', () => { loads += 1; });
      await open('b=', 'Bravo');
      assert.notEqual(contents['b='], contents['a=']);
      await click('Alpha');
      await waitFor(() => shown() === contents['a='], 'board a');
      assert.equal(await inPage(shown(), 'window.marker'), 'kept');
      assert.equal(loads, 0);
      assert.equal(keeper.getState().lastBoardId, 'a=');
      await waitFor(async () => await header(keeper) === 'Inbox / Alpha', 'the header');
      assert.deepEqual(await activeRows(), ['Alpha']);
      assert.equal(keeper.boardOf(contents['a=']), 'a=');
      assert.equal(keeper.boardOf(contents['b=']), 'b=');
      assert.equal(keeper.boardOf(contents.home), null);
    }],

    ['hidden views are invisible, out of the window and laid out like the shown one', async () => {
      assert.deepEqual(children(), [keeper.view]);
      assert.equal(keeper.view.getVisible(), true);
      keeper.win.setContentSize(1000, 700);
      await waitFor(() => keeper.view.getBounds().width === 1000 - 232, 'the new bounds');
      for (const id of ['home', 'b=']) {
        const view = keeper.views().find((other) => other.webContents === contents[id]);
        assert.equal(view.getVisible(), false, id);
        assert.deepEqual(view.getBounds(), keeper.view.getBounds(), id);
      }
      for (const view of keeper.views()) {
        const preferences = view.webContents.getLastWebPreferences();
        assert.equal(preferences.sandbox, true);
        assert.equal(preferences.contextIsolation, true);
        assert.equal(preferences.nodeIntegration, false);
        assert.equal(view.webContents.session, contents.home.session);
      }
      await ui('window.keeper.overlay(true)');
      await waitFor(() => !keeper.view.getVisible(), 'a hidden view');
      await ui('window.keeper.openBoard("b=")');
      await waitFor(() => shown() === contents['b='], 'board b');
      assert.equal(keeper.view.getVisible(), false, 'the overlay still hides the view');
      await ui('window.keeper.overlay(false)');
      await waitFor(() => keeper.view.getVisible(), 'a visible view');
    }],

    ['a pasted link with a query navigates the loaded board; a bare one only shows it', async () => {
      await inPage(contents['b='], 'window.marker = "kept"');
      await keeper.openLink(`${link('a=')}?moveToWidget=1`);
      assert.equal(shown(), contents['a=']);
      assert.equal(shown().getURL(), `${link('a=')}?moveToWidget=1`);
      assert.equal(await inPage(shown(), 'window.marker'), undefined);
      assert.ok(loads > 0);
      await keeper.openLink(link('b='));
      assert.equal(shown(), contents['b=']);
      assert.equal(await inPage(shown(), 'window.marker'), 'kept');
      assert.equal(keeper.getState().lastBoardId, 'b=');
      await ui('window.keeper.openBoard("a=")');
      await waitFor(() => shown() === contents['a='], 'board a');
      await inPage(contents['a='], 'window.marker = "kept"');
    }],

    ['a hidden board records only its own board, and never becomes the active board', async () => {
      await waitFor(async () => await header(keeper) === 'Inbox / Sprint Retro', 'the header of the reloaded a');
      const before = keeper.getState();
      await inPage(contents['b='], 'document.title = "Renamed - Miro"');
      await waitFor(() => board('b=').title === 'Renamed', 'the new title of b');
      await inPage(contents['b='], 'history.pushState({}, "", "/app/board/elsewhere=/")');
      await waitFor(() => keeper.boardOf(contents['b=']) === 'elsewhere=', 'the moved view');
      await inPage(contents['b='], 'history.pushState({}, "", "/app/board/b=/")');
      await waitFor(() => keeper.boardOf(contents['b=']) === 'b=', 'the view back on b');
      await new Promise((resolve) => setTimeout(resolve, 100));
      const after = keeper.getState();
      assert.equal(after.lastBoardId, 'a=');
      assert.equal(after.boards['elsewhere='].folderId, 'inbox'); // its page went there
      assert.deepEqual(after.expanded, before.expanded);
      assert.deepEqual(after.boards['a='], before.boards['a=']);
      assert.equal(await header(keeper), 'Inbox / Sprint Retro');
      assert.deepEqual(await activeRows(), ['Sprint Retro']);
      assert.equal(shown(), contents['a=']);
    }],

    ['opening a sixth board destroys the least recently shown; Miro home does not count', async () => {
      await open('c=');
      await open('d=');
      await open('e=');
      await ui('window.keeper.openBoard("a=")');
      await waitFor(() => shown() === contents['a='], 'board a');
      assert.equal(contents.home.isDestroyed(), false, 'home is kept besides five boards');
      await open('f='); // b is now the oldest
      await gone('b=');
      for (const id of ['home', 'a=', 'c=', 'd=', 'e=', 'f=']) assert.equal(contents[id].isDestroyed(), false, id);
      assert.equal(keeper.views().length, 6);
      await ui('window.keeper.openBoard("a=")');
      await waitFor(() => shown() === contents['a='], 'board a');
      assert.equal(await inPage(shown(), 'window.marker'), 'kept');
      await ui('window.keeper.openBoard("b=")');
      await waitFor(() => shown() !== contents['a='] && shown().getURL() === link('b='), 'a reloaded board b');
      await gone('c=');
      assert.equal(contents.home.isDestroyed(), false);
    }],

    ['removing a board destroys its view, shown or hidden', async () => {
      keeper.native.answer = true;
      await ui('window.keeper.removeBoard("d=")');
      await gone('d=');
      assert.equal(board('d='), undefined);
      contents['b='] = shown();
      await ui('window.keeper.removeBoard("b=")');
      await gone('b=');
      await settled(HOME);
      assert.equal(board('b='), undefined);
      assert.deepEqual(children(), [keeper.view]);
    }],

    ['a crashed view is discarded, so the next open reloads it', async () => {
      contents['e='].forcefullyCrashRenderer();
      await gone('e=');
      await ui('window.keeper.openBoard("e=")');
      await settled(link('e='));
      assert.notEqual(shown(), contents['e=']);
      contents['e='] = shown();
      shown().forcefullyCrashRenderer(); // the shown one stays until another is shown
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.equal(shown(), contents['e=']);
      await ui('window.keeper.openBoard("a=")');
      await waitFor(() => shown() === contents['a='], 'board a');
      await gone('e=');
    }],

    ['a view whose load failed is discarded, so the next open reloads it', async () => {
      await keeper.openLink(link('fail='));
      contents['fail='] = shown();
      await waitFor(() => !keeper.views().some((view) => view.webContents === contents['fail='])
        || keeper.boardOf(contents['fail=']) === null, 'the failed view to be forgotten');
      await ui('window.keeper.openBoard("a=")');
      await waitFor(() => shown() === contents['a='], 'board a');
      await gone('fail=');
    }],

    ['a board left before its page arrived is still recorded, but not made active', async () => {
      const late = `${link('late=')}?share_link_id=9`;
      const opening = keeper.openLink(late); // its view is made at once
      await ui('window.keeper.openBoard("a=")'); // and hidden before the page is there
      await opening;
      await waitFor(() => board('late=')?.title === 'Sprint Retro', 'the late board');
      assert.equal(keeper.getState().lastBoardId, 'a=');
      assert.equal(shown(), contents['a=']);
      await waitFor(() => board('late=').link, 'its share link');
    }],

    ['closing the window destroys every view', async () => {
      const all = keeper.views().map((view) => view.webContents);
      assert.ok(all.length > 1);
      await close(keeper);
      await waitFor(() => all.every((each) => each.isDestroyed()), 'every view destroyed');
    }],
  ];
};
