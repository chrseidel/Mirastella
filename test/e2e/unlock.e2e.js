// The unlock card: a board that asks for a password that is not saved gets a card in the board area,
// in front of Miro's own prompt. What is typed there goes to that board's page alone.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { startApp, waitFor, inPage, close, xor } = require('./helpers');
const { createLibrary, recordBoard } = require('../../src/core/library');
const store = require('../../src/core/store');

const RIGHT = 'open sesame'; // what the fixture accepts
const TIMEOUT = 3000; // in place of 15 s; longer than a `late` prompt takes
const link = (id) => `https://miro.com/app/board/${id}/`;
const seal = (text) => xor(Buffer.from(text)).toString('base64');
const unseal = (sealed) => xor(Buffer.from(sealed, 'base64')).toString();
const testid = (name) => `[data-testid="${name}"]`;
const INPUT = testid('rtb-password-access-input__input');
const SUBMIT = testid('rtb-password-access-input__set-btn');
const STATUS = testid('rtb-password-access-input__status');
const SPINNER = testid('rtb-password-access-input__spinner');
const READY = testid('board-title');
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Marked protected without a saved password: the card shows at once.
const PROTECTED = ['lockedtick=', 'lockedlate=', 'lockednoprompt=', 'lockedhang=', 'lockedmiro=', 'lockedesc=',
  'lockedlateswitch=', 'lockedother=', 'lockedslowerA=', 'lockedslowerB=', 'lockedempty='];

exports.tests = (temp) => {
  const dir = path.join(temp, 'unlock');
  let keeper;
  const ui = (code) => inPage(keeper.win.webContents, code);
  const call = (name, ...args) => ui(`window.keeper.${name}(...${JSON.stringify(args)})`);
  const shown = () => keeper.view.webContents;
  const board = (id) => keeper.getState().boards[id];
  const secretOf = (id) => board(id).secret && unseal(board(id).secret);
  const file = () => fs.readFileSync(path.join(dir, 'library.json'), 'utf8');
  const has = (contents, selector) => inPage(contents, `Boolean(document.querySelector('${selector}'))`);
  const submitted = (contents) => inPage(contents, 'window.submitted');
  const text = (selector) => ui(`document.querySelector('${selector}')?.textContent ?? null`);
  const shows = (selector, expected, ms) => waitFor(async () => await text(selector) === expected, `${selector}: ${expected}`, ms);
  const offered = () => ui('!document.querySelector("#save-offer").hidden');
  const status = () => ui('document.querySelector("#status").textContent');
  const cardType = () => ui('document.querySelector("#card")?.dataset.type ?? null');
  const key = (keyCode) => {
    const kinds = keyCode === 'Return' ? ['keyDown', 'char', 'keyUp'] : ['keyDown', 'keyUp'];
    for (const kind of kinds) keeper.win.webContents.sendInputEvent({ type: kind, keyCode });
  };
  const type = (value) => ui(`{
    const input = document.querySelector('#unlock-password');
    input.focus();
    input.value = ${JSON.stringify(value)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
  } null`);
  const lockOf = (id) => ui(`{
    const row = document.querySelector('#tree .row[data-id="${id}"]');
    row?.querySelector('.icon-lockOpen') ? 'open' : row?.querySelector('.icon-lock') ? 'locked' : null;
  }`);

  async function cardUp() {
    await waitFor(async () => await cardType() === 'unlock' && !keeper.view.getVisible(), 'the unlock card');
  }
  async function cardGone() {
    await waitFor(async () => await cardType() === null && keeper.view.getVisible(), 'no card and a visible view');
    assert.equal(await ui('document.querySelector("#unlock-password")'), null);
  }
  async function opened(contents) {
    await waitFor(() => has(contents, READY), 'the opened board');
  }
  async function show(id) {
    await call('openBoard', id);
    await waitFor(() => keeper.boardOf(shown()) === id, `board ${id}`);
    return shown();
  }
  // The saved password of `id` is being checked; it is deleted in the edit card, and the board left and
  // shown again.
  async function deletedWhileChecking(id) {
    const contents = await show(id);
    await waitFor(() => has(contents, SPINNER), 'the check of the saved password');
    await call('openCard', id);
    await waitFor(() => ui('document.querySelector("#delete-password")?.disabled === false'), 'the edit card');
    await ui('document.querySelector("#delete-password").click(); null');
    await waitFor(() => board(id).secret === null, 'the password deleted');
    await show('plain=');
    await show(id);
    await cardUp();
    return contents;
  }
  // What main pushes, as the UI gets it.
  const record = () => ui(`window.pushed = []; window.keeper.onState((...args) => window.pushed.push(JSON.stringify(args))); null`);
  const pushed = () => ui('window.pushed.join("")');

  return [
    ['a saved password is filled without a card', async () => {
      const state = createLibrary();
      for (const id of ['plain=', 'lockedsaved=', 'lockedslowfresh=', ...PROTECTED]) recordBoard(state, { id, title: id });
      state.boards['lockedsaved='].secret = seal(RIGHT);
      state.boards['lockedsaved='].protected = true;
      for (const [id, password] of [['lockedslowerauto=', RIGHT], ['lockedslowerstale=', 'stale']]) {
        recordBoard(state, { id, title: id });
        Object.assign(state.boards[id], { secret: seal(password), protected: true });
      }
      for (const id of PROTECTED) state.boards[id].protected = true;
      state.lastBoardId = 'plain=';
      store.save(path.join(dir, 'library.json'), state);

      keeper = await startApp(dir, { unlockTimeout: TIMEOUT });
      await record();
      const contents = await show('lockedsaved=');
      await opened(contents);
      assert.deepEqual(await submitted(contents), [RIGHT]);
      assert.ok(!(await pushed()).includes('"unlock"'), 'no card was pushed');
      assert.equal(await cardType(), null);
      assert.equal(await lockOf('lockedsaved='), 'open');
    }],

    ['a prompt without a saved password brings the card, focused, with the box ticked', async () => {
      await record();
      const contents = await show('lockedslowfresh=');
      assert.equal(await cardType(), null, 'not yet known to be protected');
      await cardUp();
      assert.equal(await has(contents, INPUT), true);
      await waitFor(() => ui('document.activeElement.id === "unlock-password"'), 'the focus');
      assert.match(await text('#card-title'), /^“.+” is protected$/);
      assert.equal(await ui('document.querySelector("#unlock-save").checked'), true);
      assert.equal(await text('label[for="unlock-save"]'), 'Save password');
      assert.equal(await text('#unlock-submit'), 'Unlock');
      assert.equal(await text('#unlock-miro'), 'Show Miro’s prompt');
      assert.equal(await ui('document.querySelector("#close-password")'), null, 'the link is the way out');
      await call('setLanguage', 'de');
      await waitFor(async () => /^„.+“ ist geschützt$/.test(await text('#card-title')), 'the German title');
      assert.equal(await text('#unlock-submit'), 'Entsperren');
      assert.equal(await text('label[for="unlock-save"]'), 'Passwort speichern');
      assert.equal(await text('#unlock-miro'), 'Miros Abfrage zeigen');
      await call('setLanguage', 'en');
      await shows('#unlock-submit', 'Unlock');
    }],

    ['a wrong password: red border and a message, no shake; the view stays hidden', async () => {
      const contents = shown();
      await type('a guess');
      key('Return');
      await waitFor(async () => (await submitted(contents)).length === 1, 'the submit');
      assert.deepEqual(await submitted(contents), ['a guess']);
      await waitFor(() => has(contents, STATUS), 'Miro\'s wrong-password message');
      await shows('#unlock-status', 'Wrong password');
      const look = await ui(`{
        const input = document.querySelector('#unlock-password');
        ({ invalid: input.getAttribute('aria-invalid'), border: getComputedStyle(input).borderTopColor,
          danger: getComputedStyle(document.querySelector('#unlock-status')).color,
          animations: [input, document.querySelector('#card')].map((e) => getComputedStyle(e).animationName),
          focused: document.activeElement === input });
      }`);
      assert.equal(look.invalid, 'true');
      assert.equal(look.border, look.danger);
      assert.deepEqual(look.animations, ['none', 'none']);
      assert.equal(look.focused, true);
      assert.equal(keeper.view.getVisible(), false);
      assert.equal(await status(), '', 'no top-bar message about a saved password');
      await call('setLanguage', 'de');
      await shows('#unlock-status', 'Passwort stimmt nicht');
      await call('setLanguage', 'en');
    }],

    ['the right one opens the board; it is saved only then, sealed, and never pushed', async () => {
      const contents = shown();
      await type(RIGHT);
      await ui('document.querySelector("#unlock-submit").click(); null');
      await waitFor(() => has(contents, SPINNER), 'the check');
      assert.equal(await ui('document.querySelector("#unlock-submit").disabled'), true);
      assert.equal(board('lockedslowfresh=').secret, null, 'not before the board opens');
      await opened(contents);
      await cardGone();
      await waitFor(() => secretOf('lockedslowfresh=') === RIGHT, 'the saved password');
      assert.deepEqual(await submitted(contents), ['a guess', RIGHT]);
      assert.equal(await offered(), false, 'no second question');
      assert.ok(!(await pushed()).includes('sesame'));
      assert.ok(!(await pushed()).includes('guess'));
      assert.ok(!file().includes('sesame'));
      assert.equal(await lockOf('lockedslowfresh='), 'open');
    }],

    ['unticked, nothing is saved or offered', async () => {
      const contents = await show('lockedtick=');
      await cardUp(); // at once: the board is known to be protected
      await ui('document.querySelector("#unlock-save").click(); null');
      await type(RIGHT);
      key('Return');
      await opened(contents);
      await cardGone();
      await pause(300);
      assert.equal(board('lockedtick=').secret, null);
      assert.equal(await offered(), false);
      assert.equal(await lockOf('lockedtick='), 'open');
    }],

    ['a protected board shows the card at once; a password typed before Miro asks is filled when it does', async () => {
      const contents = await show('lockedlate=');
      await cardUp();
      assert.equal(await has(contents, INPUT), false, 'Miro has not asked yet');
      await type(RIGHT);
      key('Return');
      await waitFor(() => ui('document.querySelector("#unlock-submit").disabled'), 'the card waiting');
      assert.deepEqual(await submitted(contents), []);
      await opened(contents);
      await cardGone();
      assert.deepEqual(await submitted(contents), [RIGHT]);
      await waitFor(() => secretOf('lockedlate=') === RIGHT, 'the saved password');
    }],

    ['a board that opens without asking takes the card away', async () => {
      const contents = await show('lockednoprompt=');
      await cardUp();
      await opened(contents);
      await cardGone();
      assert.equal(board('lockednoprompt=').secret, null);
      // Open in this run, so its lock is open and the top bar does not say it is protected.
      await waitFor(async () => await lockOf('lockednoprompt=') === 'open', 'the open lock');
      assert.equal(await ui('document.querySelector("#board-state").dataset.kind'), 'cached');
    }],

    ['without an answer from Miro the card gives way to Miro\'s prompt', async () => {
      const contents = await show('lockedhang=');
      await cardUp();
      await waitFor(() => has(contents, INPUT), 'the prompt');
      await type(RIGHT);
      key('Return');
      await waitFor(() => has(contents, SPINNER), 'the check');
      const start = Date.now();
      await cardGone();
      assert.ok(Date.now() - start > TIMEOUT / 2, 'not before the time is up');
      assert.equal(await status(), '');
      // Miro's own prompt keeps the card away now, as long as the board is shown.
      await call('openBoard', 'lockedhang=');
      await pause(200);
      assert.equal(await cardType(), null);
    }],

    ['"Show Miro\'s prompt" reveals the view; the top-bar offer still works for what is typed there', async () => {
      const contents = await show('lockedmiro=');
      await cardUp();
      await waitFor(() => has(contents, SUBMIT), 'the prompt');
      await ui('document.querySelector("#unlock-miro").click(); null');
      await cardGone();
      const typeInMiro = async (value) => {
        await waitFor(() => has(contents, SUBMIT), 'the prompt');
        await inPage(contents, `{ const input = document.querySelector('${INPUT}'); input.focus(); input.select(); } null`);
        await contents.insertText(value);
        await inPage(contents, `document.querySelector('${SUBMIT}').click(); null`);
      };
      await typeInMiro('wrong');
      await waitFor(() => has(contents, STATUS), 'the wrong-password message');
      await pause(200);
      assert.equal(await cardType(), null, 'a rejection there does not bring the card back');
      await typeInMiro(RIGHT);
      await opened(contents);
      await waitFor(offered, 'the save offer');
      await ui('document.querySelector("#save-offer-save").click()');
      await waitFor(() => secretOf('lockedmiro=') === RIGHT, 'the saved password');
    }],

    ['Escape gives way to Miro\'s prompt as well', async () => {
      const contents = await show('lockedesc=');
      await cardUp();
      await waitFor(() => ui('document.activeElement.id === "unlock-password"'), 'the focus');
      key('Escape');
      await cardGone();
      await waitFor(() => has(contents, SUBMIT), 'Miro\'s prompt');
      assert.deepEqual(await submitted(contents), []);
    }],

    ['switching boards while the card is filled in sends nothing to the other board', async () => {
      const first = await show('lockedlateswitch=');
      await cardUp();
      await type('meant for the first');
      key('Return');
      await waitFor(() => ui('document.querySelector("#unlock-submit").disabled'), 'the card waiting');
      const other = await show('lockedother=');
      await cardUp();
      assert.equal(await ui('document.querySelector("#unlock-password").value'), '', 'a new card');
      assert.equal(await call('unlock', 'lockedlateswitch=', 'late', true), false, 'not for a board not shown');
      await waitFor(() => has(other, SUBMIT), 'the other prompt');
      // The first board's page asks later, hidden: nothing is filled there either.
      await waitFor(() => has(first, SUBMIT), 'the first prompt', 4000);
      await pause(300);
      assert.deepEqual(await submitted(other), []);
      assert.deepEqual(await submitted(first), []);
      assert.equal(await inPage(first, `document.querySelector('${INPUT}').value`), '');
      assert.equal(await inPage(other, `document.querySelector('${INPUT}').value`), '');
      // Back again: a fresh card, still for that board alone.
      const again = await show('lockedlateswitch=');
      assert.equal(again, first);
      await cardUp();
      assert.equal(await ui('document.querySelector("#unlock-password").value'), '');
      await type('a guess');
      key('Return');
      await waitFor(async () => (await submitted(first)).length === 1, 'the submit');
      await shows('#unlock-status', 'Wrong password');
      assert.deepEqual(await submitted(other), []);
      assert.equal(board('lockedother=').secret, null);
      assert.equal(board('lockedlateswitch=').secret, null);
    }],

    ['the card only takes a password for its own board', async () => {
      assert.equal(await call('unlock', 'lockedother=', RIGHT, true), false);
      assert.equal(await call('unlock', 'lockedlateswitch=', '', true), false);
      assert.equal(await call('unlock', 'lockedlateswitch=', 'x'.repeat(2000), true), false);
      assert.equal(await call('unlock', 'lockedlateswitch=', 7, true), false);
      assert.equal(await call('showMiroPrompt', 'lockedother='), false);
      await pause(200);
      assert.deepEqual(await submitted(shown()), ['a guess']);
    }],

    ['back while Miro checks: the card waits, takes no new password, and the first one is saved', async () => {
      const contents = await show('lockedslowerA=');
      await cardUp();
      await waitFor(() => has(contents, SUBMIT), 'the prompt');
      await type(RIGHT);
      key('Return');
      await waitFor(() => has(contents, SPINNER), 'the check');
      // The page itself takes no fill while it checks.
      contents.mainFrame.send('miro:fill', 'sent anyway', 'lockedslowerA=');
      await pause(200);
      assert.equal(await inPage(contents, `document.querySelector('${INPUT}').value`), RIGHT);
      await show('plain=');
      await show('lockedslowerA=');
      await cardUp();
      assert.equal(await text('#unlock-submit'), 'Checking…', 'shown as checking');
      await type('second');
      key('Return');
      assert.equal(await call('unlock', 'lockedslowerA=', 'second', true), false);
      // Miro's prompt is still a click away.
      await ui('document.querySelector("#unlock-miro").click(); null');
      await cardGone();
      await opened(contents);
      await waitFor(() => secretOf('lockedslowerA=') === RIGHT, 'the first password saved');
      assert.deepEqual(await submitted(contents), [RIGHT]);
      assert.equal(await offered(), false);
    }],

    ['back while Miro checks a wrong one: "wrong" shows, then the next one is taken', async () => {
      const contents = await show('lockedslowerB=');
      await cardUp();
      await waitFor(() => has(contents, SUBMIT), 'the prompt');
      await type('first guess');
      key('Return');
      await waitFor(() => has(contents, SPINNER), 'the check');
      await show('plain=');
      await show('lockedslowerB=');
      await cardUp();
      assert.equal(await text('#unlock-submit'), 'Checking…', 'shown as checking');
      assert.equal(await call('unlock', 'lockedslowerB=', 'second', true), false);
      await shows('#unlock-status', 'Wrong password', 6000);
      await type(RIGHT);
      key('Return');
      await opened(contents);
      await cardGone();
      await waitFor(() => secretOf('lockedslowerB=') === RIGHT, 'the saved password');
      assert.deepEqual(await submitted(contents), ['first guess', RIGHT]);
    }],

    ['a saved password deleted while Miro checks it: the card waits and takes no other one', async () => {
      const contents = await deletedWhileChecking('lockedslowerauto=');
      assert.equal(await text('#unlock-submit'), 'Checking…', 'shown as checking');
      await type('P2');
      key('Return');
      assert.equal(await call('unlock', 'lockedslowerauto=', 'P2', true), false);
      await opened(contents);
      await cardGone();
      await pause(300);
      assert.deepEqual(await submitted(contents), [RIGHT]);
      assert.equal(board('lockedslowerauto=').secret, null, 'nothing is saved');
      assert.equal(await offered(), false);
    }],

    ['and when Miro rejects the deleted one, the card takes the next', async () => {
      const contents = await deletedWhileChecking('lockedslowerstale=');
      assert.equal(await text('#unlock-submit'), 'Checking…', 'shown as checking');
      await shows('#unlock-status', 'Wrong password', 2500); // before the card would give way
      await type(RIGHT);
      key('Return');
      await opened(contents);
      await cardGone();
      await waitFor(() => secretOf('lockedslowerstale=') === RIGHT, 'the saved password');
      assert.deepEqual(await submitted(contents), ['stale', RIGHT]);
    }],

    ['Enter on an empty field in Miro\'s prompt starts no check', async () => {
      const contents = await show('lockedempty=');
      await cardUp();
      await waitFor(() => has(contents, SUBMIT), 'the prompt');
      await ui('document.querySelector("#unlock-miro").click(); null');
      await cardGone();
      await inPage(contents, `document.querySelector('${INPUT}')
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); null`);
      await pause(200);
      await show('plain=');
      await show('lockedempty=');
      await cardUp();
      assert.equal(await text('#unlock-submit'), 'Unlock', 'ready for a password');
      assert.deepEqual(await submitted(contents), []);
    }],

    ['an unlocked board stays open until quit', async () => {
      await show('plain=');
      await show('lockedtick=');
      await pause(200);
      assert.equal(await cardType(), null);
      assert.equal(await lockOf('lockedtick='), 'open');
      await close(keeper);
      keeper = await startApp(dir, { unlockTimeout: TIMEOUT });
      await show('lockedtick=');
      await cardUp();
      assert.equal(await lockOf('lockedtick='), 'locked');
      await close(keeper);
    }],
  ];
};
