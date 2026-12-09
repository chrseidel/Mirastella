// Password editing: a card in the board area, with the Miro view out of the way. No dialog.
const assert = require('node:assert/strict');
const path = require('node:path');
const { clipboard } = require('electron');
const { startApp, waitFor, inPage, close, xor } = require('./helpers');

const A = 'https://miro.com/app/board/a=/';
const B = 'https://miro.com/app/board/b=/';
const PASSWORD = ' p&ss <w0rd> '; // spaces are part of a password
const unseal = (sealed) => xor(Buffer.from(sealed, 'base64')).toString();
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

exports.tests = (temp) => {
  const dir = path.join(temp, 'card');
  let keeper;
  const ui = (code) => inPage(keeper.win.webContents, code);
  const call = (name, ...args) => ui(`window.keeper.${name}(...${JSON.stringify(args)})`);
  const board = (id) => keeper.getState().boards[id];
  const secretOf = (id) => board(id).secret && unseal(board(id).secret);

  const click = (selector) => ui(`document.querySelector('${selector}').click()`);
  const text = (selector) => ui(`document.querySelector('${selector}')?.textContent ?? null`);
  const shows = (selector, expected) => waitFor(async () => await text(selector) === expected, `${selector}: ${expected}`);
  const disabled = (selector) => ui(`document.querySelector('${selector}').disabled`);
  const field = () => ui(`{
    const input = document.querySelector('#password');
    input && { type: input.type, value: input.value };
  }`);
  const type = (value) => ui(`{
    const input = document.querySelector('#password');
    input.value = ${JSON.stringify(value)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
  } null`);
  const isOpen = () => ui('Boolean(document.querySelector("#card"))');
  const key = (keyCode) => {
    // `char` is what makes Return submit a form.
    const kinds = keyCode === 'Return' ? ['keyDown', 'char', 'keyUp'] : ['keyDown', 'keyUp'];
    for (const kind of kinds) keeper.win.webContents.sendInputEvent({ type: kind, keyCode });
  };

  async function copied(work) {
    const real = clipboard.writeText;
    const written = [];
    clipboard.writeText = async (value) => { written.push(value); };
    try {
      await work();
    } finally {
      clipboard.writeText = real;
    }
    return written;
  }

  async function opened() {
    await waitFor(async () => await isOpen() && !keeper.view.getVisible(), 'a card and a hidden view');
  }
  async function openCard() {
    await click('#edit-password');
    await opened();
  }
  // Gone from the page altogether, so that no typed or revealed password stays in it.
  async function closed() {
    await waitFor(async () => !(await isOpen()) && keeper.view.getVisible(), 'no card and a visible view');
    assert.equal(await field(), null);
  }
  async function showBoard(url) {
    await keeper.openLink(url);
    await waitFor(async () => !(await disabled('#edit-password')), 'the top bar buttons');
  }

  // What main pushes, as the UI gets it.
  const record = () => ui(`window.pushed = []; window.keeper.onState((...args) => window.pushed.push(JSON.stringify(args))); null`);
  const pushed = () => ui('window.pushed.join("")');

  return [
    ['Edit password shows a card on the dotted canvas, with the view hidden and the field focused', async () => {
      keeper = await startApp(dir);
      await showBoard(A);
      await showBoard(B);
      await record();
      await openCard();
      assert.equal(await ui('document.querySelectorAll("dialog").length'), 0);
      assert.equal(await ui('document.querySelector("#card").closest("main") !== null'), true);
      assert.match(await ui('getComputedStyle(document.querySelector("main")).backgroundImage'), /radial-gradient/);
      assert.equal(await text('#card-title'), 'Password for “Sprint Retro”');
      await waitFor(() => ui('document.activeElement.id === "password"'), 'the focus');
      assert.deepEqual(await field(), { type: 'password', value: '' });
      for (const id of ['#reveal-password', '#copy-password', '#delete-password', '#save-password']) {
        assert.equal(await disabled(id), true, id);
      }
      const box = await ui(`{
        const card = document.querySelector('#card');
        const style = getComputedStyle(card);
        const main = document.querySelector('main').getBoundingClientRect();
        const rect = card.getBoundingClientRect();
        ({ width: rect.width, radius: style.borderTopLeftRadius, padding: style.paddingTop, gap: style.rowGap,
          off: Math.abs((rect.left + rect.right) / 2 - (main.left + main.right) / 2),
          input: document.querySelector('#password').getBoundingClientRect().height,
          primary: document.querySelector('#save-password').getBoundingClientRect().height });
      }`);
      assert.ok(box.off <= 1, 'centred');
      delete box.off;
      assert.deepEqual(box, { width: 320, radius: '12px', padding: '24px', gap: '12px', input: 36, primary: 36 });
    }],

    ['Enter saves and closes; the saved password is shown only on Reveal, and copied', async () => {
      await type(PASSWORD);
      assert.equal(await disabled('#save-password'), false);
      await waitFor(() => ui('document.activeElement.id === "password"'), 'the focus');
      key('Return');
      await closed();
      assert.equal(secretOf('b='), PASSWORD);
      // Now protected, but open in this run: an open lock, and the top bar does not say protected.
      // The stand-in page draws Miro's board controls, as an opened board does.
      await inPage(keeper.view.webContents, `{
        const controls = document.createElement('div');
        controls.dataset.testid = 'canvas-controls-wrapper';
        document.body.append(controls);
      } null`);
      await waitFor(() => ui('Boolean(document.querySelector(\'#tree .row[data-id="b="] .icon-lockOpen\'))'), 'the open lock');
      assert.equal(await ui('document.querySelector("#board-state").dataset.kind'), 'cached');

      await openCard();
      assert.deepEqual(await field(), { type: 'password', value: '' });
      assert.ok(!(await ui('document.documentElement.outerHTML')).includes('w0rd'));
      await click('#reveal-password');
      await waitFor(async () => (await field()).value === PASSWORD, 'the password');
      assert.equal((await field()).type, 'text');
      const written = await copied(async () => {
        await click('#copy-password');
        await shows('#password-status', 'Password copied');
      });
      assert.deepEqual(written, [PASSWORD]);
    }],

    ['the password is changed; it never travels in the pushed state', async () => {
      await type('changed w0rd');
      await click('#save-password');
      await closed();
      assert.equal(secretOf('b='), 'changed w0rd');
      assert.ok(!(await pushed()).includes('w0rd'));
      assert.ok((await pushed()).includes('"card":{"type":"edit","boardId":"b="}'));
    }],

    ['what is typed survives a state push and a language switch', async () => {
      await openCard();
      await type('half typ');
      await ui('document.querySelector("#password").dataset.mark = "same"; null');
      await call('addFolder', null, 'Meanwhile');
      await call('setLanguage', 'de');
      await shows('#card-title', 'Passwort für „Sprint Retro“');
      assert.deepEqual(await field(), { type: 'password', value: 'half typ' });
      assert.equal(await ui('document.querySelector("#password").dataset.mark'), 'same');
      await openCard(); // asked for again, it is the same card
      assert.equal((await field()).value, 'half typ');
      await call('setLanguage', 'en');
      await shows('#card-title', 'Password for “Sprint Retro”');
    }],

    ['Escape closes the card without saving; in a filled search it clears the search first', async () => {
      await ui(`{ const input = document.querySelector('#search'); input.focus(); input.value = 'x';
        input.dispatchEvent(new Event('input')); } null`);
      key('Escape');
      await waitFor(() => ui('document.querySelector("#search").value === ""'), 'an empty search');
      await pause(100);
      assert.equal(await isOpen(), true);
      await ui('document.querySelector("#password").focus(); null');
      key('Escape');
      await closed();
      assert.equal(secretOf('b='), 'changed w0rd');
      await waitFor(() => ui('document.activeElement.id === "edit-password"'), 'the focus back');
    }],

    ['the sidebar drag does not bring the view back over the card', async () => {
      await openCard();
      await call('overlay', true);
      await call('overlay', false);
      await pause(100);
      assert.equal(keeper.view.getVisible(), false);
      await click('#close-password');
      await closed();
    }],

    ['without encryption the old password stays and the card says so', async () => {
      await openCard();
      await type('new');
      keeper.safeStorage.available = false;
      await click('#save-password');
      await shows('#password-status', 'Encryption unavailable, the old password is kept');
      await call('setLanguage', 'de');
      await shows('#password-status', 'Verschlüsselung nicht verfügbar, das alte Passwort bleibt');
      await call('setLanguage', 'en');
      assert.equal((await field()).value, 'new');
      keeper.safeStorage.available = true;
      assert.equal(secretOf('b='), 'changed w0rd');
      await click('#close-password');
      await closed();
    }],

    ['Delete removes the password at once, with Undo in the toast; the card stays', async () => {
      await openCard();
      await click('#reveal-password');
      await waitFor(async () => (await field()).value === 'changed w0rd', 'the password');
      const asked = keeper.native.asked.length;
      await click('#delete-password');
      await shows('#toast .toast-text', 'Password deleted: “Sprint Retro”');
      assert.equal(keeper.native.asked.length, asked, 'no question');
      assert.equal(secretOf('b='), null);
      await waitFor(async () => await disabled('#delete-password'), 'nothing left to delete');
      assert.equal(await isOpen(), true);
      assert.deepEqual(await field(), { type: 'password', value: '' }, 'the revealed one is gone too');
      assert.equal(await ui('document.querySelector("#card-undo")'), null, 'the toast is enough');
      assert.ok(!(await pushed()).includes('w0rd'));
      await click('#toast-undo');
      await waitFor(async () => secretOf('b=') === 'changed w0rd' && !(await disabled('#delete-password')), 'it back');
    }],

    ['a deleted password and a deleted board are undone together', async () => {
      await call('setPassword', 'a=', 'for a');
      await click('#delete-password');
      await shows('#toast .toast-text', 'Password deleted: “Sprint Retro”');
      await call('remove', 'board', 'a=');
      await shows('#toast .toast-text', '2 items deleted');
      assert.equal(await isOpen(), true, 'another board went, not the card\'s');
      await call('undo');
      await waitFor(() => board('a=') && secretOf('b=') === 'changed w0rd', 'both back');
      assert.equal(secretOf('a='), 'for a');
    }],

    ['collapsed, where there is no toast, the card offers Undo itself', async () => {
      await call('setSidebar', { collapsed: true });
      await click('#delete-password');
      await shows('#card-undo .text', 'Password deleted: “Sprint Retro”');
      assert.equal(secretOf('b='), null);
      await click('#card-undo button');
      await waitFor(() => secretOf('b=') === 'changed w0rd', 'it back');
      await waitFor(() => ui('!document.querySelector("#card-undo")'), 'no offer left');
      await call('setSidebar', { collapsed: false });
      await click('#close-password');
      await closed();
    }],

    ['switching boards closes the card without saving', async () => {
      await openCard();
      await type('meant for b');
      await ui('window.form = document.querySelector("#card form"); null');
      await showBoard(A);
      await closed();
      await ui('window.form.requestSubmit(); null');
      await pause(100);
      assert.equal(secretOf('a='), 'for a');
      assert.equal(secretOf('b='), 'changed w0rd');
    }],

    ['the shown board chosen again, or Miro home, closes the card too', async () => {
      await openCard();
      await call('openBoard', 'a=');
      await closed();
      await openCard();
      await call('home'); // a new view, which has not reported itself yet
      await closed();
      await showBoard(A);
    }],

    ['a card for a board that is not shown changes that board alone', async () => {
      const barDisabled = async () => [await disabled('#copy-invite'), await disabled('#edit-password')];
      await call('openCard', 'b=');
      await opened();
      // The top bar acts on the shown board, A: beside B's card it could share the wrong password.
      await waitFor(async () => (await barDisabled()).every(Boolean), 'the top bar off');
      const written = await copied(async () => {
        await click('#copy-invite');
        await click('#edit-password');
        await pause(100);
      });
      assert.deepEqual(written, []);
      assert.equal(await text('#card-title'), 'Password for “Sprint Retro”');
      await type('typed for b');
      await call('openCard', 'a='); // another board: the field starts empty
      await waitFor(async () => (await field()).value === '', 'an empty field');
      // The shown board's own card leaves the buttons on.
      await waitFor(async () => !(await barDisabled()).some(Boolean), 'the top bar on');
      await call('openCard', 'b=');
      await type('new for b');
      await click('#save-password');
      await closed();
      assert.deepEqual(await barDisabled(), [false, false]);
      assert.equal(secretOf('b='), 'new for b');
      assert.equal(secretOf('a='), 'for a');
      await call('openCard', 'nope=');
      await call('openCard', 7);
      await pause(100);
      assert.equal(await isOpen(), false);
    }],

    ['removing the card\'s board closes it', async () => {
      await call('openCard', 'b=');
      await opened();
      await call('remove', 'board', 'b=');
      await closed();
      await call('undo');
      await waitFor(() => board('b='), 'it back');
    }],

    ['a password revealed too late is not put into another card', async () => {
      const real = keeper.safeStorage.decryptStringAsync;
      let release;
      keeper.safeStorage.decryptStringAsync = async (bytes) => {
        await new Promise((resolve) => { release = resolve; });
        return real(bytes);
      };
      await openCard();
      await click('#reveal-password');
      await waitFor(() => release, 'the decryption');
      await click('#close-password');
      await closed();
      await openCard();
      release();
      await pause(100);
      assert.deepEqual(await field(), { type: 'password', value: '' });

      // Nor over what has been typed since.
      release = null;
      await click('#reveal-password');
      await waitFor(() => release, 'the decryption');
      await type('typed meanwhile');
      release();
      await pause(100);
      assert.deepEqual(await field(), { type: 'password', value: 'typed meanwhile' });

      // Nor once the password has been deleted.
      release = null;
      await type('');
      await click('#reveal-password');
      await waitFor(() => release, 'the decryption');
      await click('#delete-password');
      await waitFor(async () => await disabled('#delete-password'), 'the password gone');
      release();
      await pause(100);
      keeper.safeStorage.decryptStringAsync = real;
      assert.deepEqual(await field(), { type: 'password', value: '' });
      await call('undo');
      await click('#close-password');
      await closed();
      await close(keeper);
    }],
  ];
};
