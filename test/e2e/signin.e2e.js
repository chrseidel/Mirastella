// A board that asks a guest for its password: when Miro has signed the user out, a card offers to
// sign in again in place of the password card.
const assert = require('node:assert/strict');
const path = require('node:path');
const { startApp, waitFor, inPage, close } = require('./helpers');
const { createLibrary, recordBoard } = require('../../src/core/library');
const store = require('../../src/core/store');

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const PROMPT = '[data-testid="rtb-password-access-input__input"]';

exports.tests = (temp) => {
  const account = { signedOut: false };
  let keeper;
  const ui = (code) => inPage(keeper.win.webContents, code);
  const call = (name, ...args) => ui(`window.keeper.${name}(...${JSON.stringify(args)})`);
  const shown = () => keeper.view.webContents;
  const cardType = () => ui('document.querySelector("#card")?.dataset.type ?? null');
  const cardIs = (type) => waitFor(async () => await cardType() === type, `the ${type} card`);
  const click = (id) => ui(`document.querySelector("#${id}").click(); null`);
  const show = async (id) => {
    await call('openBoard', id);
    await waitFor(() => keeper.boardOf(shown()) === id, `board ${id}`);
  };
  const prompted = () => waitFor(() => inPage(shown(), `Boolean(document.querySelector('${PROMPT}'))`), 'the prompt');
  // Miro moves on from its sign-in page to the app.
  const finishSignIn = async () => {
    account.signedOut = false;
    await inPage(shown(), 'window.location.assign("https://miro.com/app/dashboard/"); null');
  };

  async function start(name) {
    const dir = path.join(temp, name);
    const state = createLibrary();
    for (const id of ['plain=', 'lockedA=', 'lockedB=']) recordBoard(state, { id, title: id });
    state.lastBoardId = 'plain=';
    store.save(path.join(dir, 'library.json'), state);
    keeper = await startApp(dir, { account });
  }

  return [
    ['signed in, a board that asks for a password gets the password card', async () => {
      account.signedOut = false;
      await start('signin-in');
      await show('lockedA=');
      await cardIs('unlock');
      await pause(500);
      assert.equal(await cardType(), 'unlock');
      await close(keeper);
    }],

    ['a check without an answer counts as signed in', async () => {
      account.signedOut = 'broken';
      await start('signin-broken');
      await show('lockedA=');
      await cardIs('unlock');
      await pause(500);
      assert.equal(await cardType(), 'unlock');
      await close(keeper);
    }],

    ['signed out, the card offers to sign in; it stays on returning, and the board is not marked protected', async () => {
      account.signedOut = true;
      await start('signin-out');
      await show('lockedA=');
      await cardIs('signin');
      assert.equal(keeper.view.getVisible(), false);
      assert.match(await ui('document.querySelector("#card-title").textContent'), /signed out of Miro/);
      assert.equal(keeper.getState().boards['lockedA='].protected, false);
      await waitFor(() => ui('document.activeElement.id === "signin-submit"'), 'the focus');
      await show('plain=');
      await waitFor(async () => await cardType() === null, 'no card');
      await show('lockedA=');
      await cardIs('signin');
      await close(keeper);
    }],

    ['"Enter the password instead" brings the password card, and it stays', async () => {
      account.signedOut = true;
      await start('signin-skip');
      await show('lockedA=');
      await cardIs('signin');
      await click('signin-password');
      await cardIs('unlock');
      await pause(500);
      assert.equal(await cardType(), 'unlock');
      await close(keeper);
    }],

    ['Esc on the sign-in card shows Miro’s prompt', async () => {
      account.signedOut = true;
      await start('signin-esc');
      await show('lockedA=');
      await cardIs('signin');
      await call('closeCard', 'lockedA=');
      await waitFor(async () => await cardType() === null && keeper.view.getVisible(), 'Miro’s prompt');
      await close(keeper);
    }],

    ['signing in returns to the board, which is loaded again, as are the other boards', async () => {
      account.signedOut = true;
      await start('signin-back');
      const plain = shown();
      await inPage(plain, 'window.before = true; null');
      await show('lockedA=');
      await cardIs('signin');
      await prompted();
      await inPage(shown(), 'window.before = true; null');
      await click('signin-submit');
      await waitFor(() => shown().getURL() === 'https://miro.com/login/', 'the sign-in page');
      assert.equal(await cardType(), null);
      assert.equal(keeper.view.getVisible(), true);
      await finishSignIn();
      await waitFor(() => keeper.boardOf(shown()) === 'lockedA=', 'the board again');
      await waitFor(async () => await inPage(shown(), 'window.before !== true'), 'a fresh page');
      await waitFor(async () => await inPage(plain, 'window.before !== true'), 'the other board loaded again');
      await cardIs('unlock'); // the fixture still asks: this one does have a password
      await close(keeper);
    }],

    ['a board opened while signing in is not taken away', async () => {
      account.signedOut = true;
      await start('signin-elsewhere');
      await show('lockedA=');
      await cardIs('signin');
      await click('signin-submit');
      await waitFor(() => shown().getURL() === 'https://miro.com/login/', 'the sign-in page');
      const login = shown();
      await show('plain=');
      account.signedOut = false;
      await inPage(login, 'window.location.assign("https://miro.com/app/dashboard/"); null');
      await pause(800);
      assert.equal(keeper.boardOf(shown()), 'plain=');
      await close(keeper);
    }],
  ];
};
