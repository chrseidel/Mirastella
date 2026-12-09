const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startApp, waitFor, inPage, close, xor } = require('./helpers');
const { createLibrary, recordBoard } = require('../../src/core/library');
const store = require('../../src/core/store');

const RIGHT = 'open sesame'; // what the fixture accepts
const link = (id) => `https://miro.com/app/board/${id}/`;
const seal = (text) => xor(Buffer.from(text)).toString('base64');
const unseal = (sealed) => xor(Buffer.from(sealed, 'base64')).toString();
const testid = (name) => `[data-testid="${name}"]`;
const INPUT = testid('rtb-password-access-input__input');
const SUBMIT = testid('rtb-password-access-input__set-btn');
const STATUS = testid('rtb-password-access-input__status');
const READY = testid('board-title');
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

exports.tests = (temp) => {
  const dir = path.join(temp, 'prompt');
  let keeper;
  const ui = (code) => inPage(keeper.win.webContents, code);
  const call = (name, ...args) => ui(`window.keeper.${name}(...${JSON.stringify(args)})`);
  const shown = () => keeper.view.webContents;
  const board = (id) => keeper.getState().boards[id];
  const file = () => fs.readFileSync(path.join(dir, 'library.json'), 'utf8');
  const has = (contents, selector) => inPage(contents, `Boolean(document.querySelector('${selector}'))`);
  const submitted = (contents) => inPage(contents, 'window.submitted');
  const offered = () => ui('!document.querySelector("#save-offer").hidden');
  const status = () => ui('document.querySelector("#status").textContent');
  const showsStatus = (text) => waitFor(async () => await status() === text, `the status “${text}”`);

  async function opened(contents) {
    await waitFor(() => has(contents, READY), 'the opened board');
  }

  // Without a saved password the unlock card covers Miro's prompt: this sets it aside first.
  async function toMiro() {
    await waitFor(() => ui('document.querySelector("#card")?.dataset.type === "unlock"'), 'the unlock card');
    await ui('document.querySelector("#unlock-miro").click(); null');
    await waitFor(async () => keeper.view.getVisible() && !(await ui('Boolean(document.querySelector("#card"))')), 'Miro\'s prompt');
  }

  // Typed as a person would: the page sees trusted input events. `card`: the unlock card is set aside first.
  async function typeAndSubmit(contents, text, { card = false } = {}) {
    await waitFor(() => has(contents, SUBMIT), 'the prompt');
    if (card) await toMiro();
    await inPage(contents, `{ const input = document.querySelector('${INPUT}'); input.focus(); input.select(); } null`);
    await contents.insertText(text);
    // A hidden page gets no key or mouse events, so the click is the page's own.
    await inPage(contents, `document.querySelector('${SUBMIT}').click(); null`);
    await waitFor(async () => !(await has(contents, SUBMIT)), 'the check to start');
  }

  async function show(id) {
    await call('openBoard', id);
    await waitFor(() => keeper.boardOf(shown()) === id && shown().getURL() === link(id), `board ${id}`);
    return shown();
  }

  // Board `id` gets a typed password and opens, which leaves the offer on screen.
  async function unlockByHand(id) {
    await keeper.openLink(link(id));
    const contents = shown();
    await typeAndSubmit(contents, RIGHT, { card: true });
    await opened(contents);
    await waitFor(offered, 'the save offer');
    return contents;
  }

  return [
    ['a saved password is filled and submitted once', async () => {
      const state = createLibrary();
      const ids = ['lockedA=', 'lockedB=', 'lockedC=', 'lockedD=', 'lockedE=', 'framed=', 'b=',
        'lockedstatus=', 'lockedremount=', 'lockedearly=', 'lockedslow=', 'lockedslowpath='];
      for (const id of ids) {
        recordBoard(state, { id, title: id });
      }
      state.boards['lockedA='].secret = seal(RIGHT);
      state.boards['lockedB='].secret = seal('wrong');
      state.boards['framed='].secret = seal(RIGHT);
      state.boards['lockedstatus='].secret = seal(RIGHT);
      state.boards['lockedremount='].secret = seal(RIGHT);
      state.boards['lockedearly='].secret = seal('wrong');
      state.boards['lockedslowpath='].secret = seal(RIGHT);
      state.lastBoardId = 'lockedA=';
      store.save(path.join(dir, 'library.json'), state);

      keeper = await startApp(dir);
      await opened(shown());
      assert.deepEqual(await submitted(shown()), [RIGHT]);
      await pause(300);
      assert.deepEqual(await submitted(shown()), [RIGHT]);
      assert.equal(await offered(), false);
      assert.equal(await status(), '');
    }],

    ['a board that opened is filled again when its page reloads', async () => {
      shown().reload();
      await waitFor(async () => (await submitted(shown()))?.length === 1, 'a new fill');
      await opened(shown());
      assert.deepEqual(await submitted(shown()), [RIGHT]);
    }],

    ['a rejected saved password is not filled again; the user is told', async () => {
      const contents = await show('lockedB=');
      await waitFor(() => has(contents, STATUS), 'the wrong-password message');
      await showsStatus('Saved password was rejected');
      await pause(300);
      assert.deepEqual(await submitted(contents), ['wrong']);
      assert.equal(await offered(), false);
    }],

    ['a replacement is offered; without encryption the saved password stays and the user is told', async () => {
      const contents = shown();
      await typeAndSubmit(contents, RIGHT);
      await opened(contents);
      await waitFor(offered, 'the save offer');
      assert.match(await ui('document.querySelector("#save-offer").textContent'), /Save password for this board\?/);
      keeper.safeStorage.available = false;
      await ui('document.querySelector("#save-offer-save").click()');
      await showsStatus('Encryption unavailable, password not saved');
      keeper.safeStorage.available = true;
      assert.equal(unseal(board('lockedB=').secret), 'wrong');
      assert.equal(await offered(), false);
    }],

    ['a typed password is offered once the board opens; Save stores it sealed', async () => {
      await keeper.openLink(link('lockedC='));
      const contents = shown();
      await typeAndSubmit(contents, 'a guess', { card: true });
      await waitFor(() => has(contents, STATUS), 'the wrong-password message');
      assert.equal(await offered(), false);
      await typeAndSubmit(contents, RIGHT);
      await opened(contents);
      await waitFor(offered, 'the save offer');
      assert.deepEqual(await submitted(contents), ['a guess', RIGHT]);
      assert.ok(!(await ui('document.documentElement.outerHTML')).includes('sesame'));
      assert.ok(!JSON.stringify(await call('getState')).includes('sesame'));
      assert.equal(board('lockedC=').secret, null);
      await ui('document.querySelector("#save-offer-save").click()');
      await showsStatus('Password saved');
      assert.equal(unseal(board('lockedC=').secret), RIGHT);
      assert.ok(!file().includes('sesame'));
      assert.ok(!file().includes('guess'));
      assert.equal(await offered(), false);
    }],

    ['the offer stays with its board and is never saved to another', async () => {
      await unlockByHand('lockedD=');
      await show('b=');
      await waitFor(async () => !(await offered()), 'no offer on another board');
      assert.equal(await call('answerOffer', 'b=', true), false);
      assert.equal(await call('answerOffer', 'lockedD=', true), false); // not the shown board
      await pause(100);
      assert.equal(board('b=').secret, null);
      assert.equal(board('lockedD=').secret, null);

      await show('lockedD=');
      await waitFor(offered, 'the offer back with its board');
      await ui('document.querySelector("#save-offer-dismiss").click()');
      await waitFor(async () => !(await offered()), 'the offer dismissed');
      assert.equal(await call('answerOffer', 'lockedD=', true), false);
      assert.equal(board('lockedD=').secret, null);
    }],

    ['an offer goes with its view', async () => {
      const contents = await unlockByHand('lockedE=');
      await show('b=');
      contents.forcefullyCrashRenderer();
      await waitFor(() => contents.isDestroyed(), 'the crashed view destroyed');
      const again = await show('lockedE=');
      await waitFor(() => has(again, SUBMIT), 'a new prompt');
      await pause(200);
      assert.equal(await offered(), false);
      assert.equal(await call('answerOffer', 'lockedE=', true), false);
      assert.equal(board('lockedE=').secret, null);
    }],

    ['a status shown with the prompt before any submit is no rejection', async () => {
      const contents = await show('lockedstatus=');
      await opened(contents);
      await pause(300);
      assert.deepEqual(await submitted(contents), [RIGHT]);
      assert.equal(await status(), '');
      assert.equal(await offered(), false);
    }],

    ['an input re-created while checking is no rejection', async () => {
      const contents = await show('lockedremount=');
      await opened(contents);
      await pause(300);
      assert.deepEqual(await submitted(contents), [RIGHT]);
      assert.equal(await status(), '');
      assert.equal(await offered(), false);
    }],

    ['a board title shown while the prompt is still there is no opened board', async () => {
      const contents = await show('lockedearly=');
      await waitFor(() => has(contents, STATUS), 'the wrong-password message');
      await showsStatus('Saved password was rejected');
      await pause(400);
      assert.deepEqual(await submitted(contents), ['wrong']);
      assert.equal(await offered(), false);
    }],

    ['the offer holds the password as submitted, not as edited while checking', async () => {
      await keeper.openLink(link('lockedslow='));
      const contents = shown();
      await typeAndSubmit(contents, RIGHT, { card: true });
      await waitFor(() => has(contents, testid('rtb-password-access-input__spinner')), 'the check');
      await contents.insertText(' and more');
      await opened(contents);
      await waitFor(offered, 'the save offer');
      await ui('document.querySelector("#save-offer-save").click()');
      await showsStatus('Password saved');
      assert.equal(unseal(board('lockedslow=').secret), RIGHT);
    }],

    ['Enter while the check runs is no new submit', async () => {
      await keeper.openLink(link('lockedslowenter='));
      const contents = shown();
      await typeAndSubmit(contents, RIGHT, { card: true });
      await waitFor(() => has(contents, testid('rtb-password-access-input__spinner')), 'the check');
      await contents.insertText(' and more');
      await inPage(contents, `document.querySelector('${INPUT}')
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); null`);
      await opened(contents);
      await waitFor(offered, 'the save offer');
      await ui('document.querySelector("#save-offer-save").click()');
      await showsStatus('Password saved');
      assert.equal(unseal(board('lockedslowenter=').secret), RIGHT);
    }],

    ['a new address for the same board is no new prompt', async () => {
      const contents = await show('lockedslowpath=');
      await waitFor(() => has(contents, testid('rtb-password-access-input__spinner')), 'the check');
      // The page keeps changing, as Miro's does, so the preload looks again at the new address.
      await inPage(contents, `history.replaceState(null, '', '/app/board/lockedslowpath=');
        document.body.append(document.createElement('div')); null`);
      await opened(contents);
      await pause(300);
      assert.deepEqual(await submitted(contents), [RIGHT]);
      assert.equal(await status(), '');
    }],

    ['a prompt in a frame of another origin triggers nothing', async () => {
      const contents = await show('framed=');
      const frame = () => contents.mainFrame.frames[0];
      await waitFor(() => frame() && frame().executeJavaScript(`Boolean(document.querySelector('${SUBMIT}'))`), 'the framed prompt');
      await pause(500);
      assert.equal(await frame().executeJavaScript(`document.querySelector('${INPUT}').value`), '');
      assert.deepEqual(await frame().executeJavaScript('window.submitted'), []);
      // A wrong password in the frame: were the frame heard, the saved one would count as rejected.
      await frame().executeJavaScript(`document.querySelector('${INPUT}').value = 'wrong'; document.querySelector('${SUBMIT}').click(); null`);
      await waitFor(() => frame().executeJavaScript(`Boolean(document.querySelector('${STATUS}'))`), 'the framed wrong-password message');
      await pause(300);
      assert.equal(await offered(), false);
      assert.equal(await status(), '');
      await close(keeper);
    }],
  ];
};
