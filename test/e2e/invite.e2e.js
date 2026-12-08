const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { clipboard } = require('electron');
const { startApp, waitFor, inPage, close, xor } = require('./helpers');

const SHARED = 'https://miro.com/app/board/a=/?share_link_id=1';
const BARE = 'https://miro.com/app/board/b=/';
const PASSWORD = ' p&ss <w0rd> '; // spaces are part of a password
const unseal = (sealed) => xor(Buffer.from(sealed, 'base64')).toString();

exports.tests = (temp) => {
  const dir = path.join(temp, 'invite');
  let keeper;
  const ui = (code) => inPage(keeper.win.webContents, code);
  const call = (name, ...args) => ui(`window.keeper.${name}(...${JSON.stringify(args)})`);
  const board = (id) => keeper.getState().boards[id];
  const file = () => fs.readFileSync(path.join(dir, 'library.json'), 'utf8');

  // Runs `work` with a stand-in clipboard and returns what was written to it. The real one stays untouched.
  async function copied(work) {
    const real = clipboard.writeText;
    const written = [];
    clipboard.writeText = async (text) => { written.push(text); };
    try {
      await work(written);
    } finally {
      clipboard.writeText = real;
    }
    return written;
  }

  const click = (selector) => ui(`document.querySelector('${selector}').click()`);
  const text = (selector) => ui(`document.querySelector('${selector}').textContent`);
  const disabled = (selector) => ui(`document.querySelector('${selector}').disabled`);
  const field = () => ui(`{
    const input = document.querySelector('#password');
    ({ type: input.type, value: input.value });
  }`);
  const type = (value) => ui(`{
    const input = document.querySelector('#password');
    input.value = ${JSON.stringify(value)};
    input.dispatchEvent(new Event('input', { bubbles: true }));
  } null`);
  const isOpen = () => ui('document.querySelector("#password-dialog").open');
  const showsText = (selector, expected) => waitFor(async () => await text(selector) === expected, expected);

  async function openDialog() {
    await click('#edit-password');
    assert.equal(await isOpen(), true);
    await waitFor(() => !keeper.view.getVisible(), 'a hidden view');
  }
  async function closed() {
    await waitFor(async () => !(await isOpen()) && keeper.view.getVisible(), 'a closed dialog and a visible view');
    assert.deepEqual(await field(), { type: 'password', value: '' });
  }
  async function showBoard(url) {
    await keeper.openLink(url);
    await waitFor(async () => !(await disabled('#edit-password')), 'the top bar buttons');
  }

  return [
    ['setPassword then copyInvite puts the link and password on the clipboard', async () => {
      keeper = await startApp(dir);
      await keeper.openLink(BARE);
      await keeper.openLink(SHARED);
      assert.equal(await call('setPassword', 'a=', PASSWORD), true);
      const written = await copied(async () => {
        assert.equal(await call('copyInvite', 'a='), true);
      });
      assert.deepEqual(written, [`${SHARED}\nPassword: ${PASSWORD}`]);
    }],

    ['the password is stored sealed and reaches the UI only when asked for', async () => {
      assert.equal(unseal(board('a=').secret), PASSWORD);
      assert.deepEqual([board('a=').protected, board('b=').protected], [true, false]);
      assert.ok(!file().includes('w0rd'));
      assert.ok(!JSON.stringify(await call('getState')).includes('w0rd'));
      assert.equal((await call('getState')).boards['a='].hasPassword, true);
      assert.equal(await call('revealPassword', 'a='), PASSWORD);
      assert.equal(await call('revealPassword', 'b='), null);
      assert.equal(await call('revealPassword', 'nope='), null);
    }],

    ['without a share link the invite has the board URL, without a password the link alone', async () => {
      const written = await copied(async () => {
        assert.equal(await call('copyInvite', 'b='), true);
        assert.equal(await call('copyPassword', 'b='), false);
        assert.equal(await call('copyInvite', 'nope='), false);
        assert.equal(await call('copyPassword', 'a='), true);
      });
      assert.deepEqual(written, [BARE, PASSWORD]);
    }],

    ['without encryption the stored password is kept and nothing is copied', async () => {
      const { secret } = board('a=');
      keeper.safeStorage.available = false;
      const written = await copied(async () => {
        assert.equal(await call('setPassword', 'a=', 'other'), false);
        assert.equal(await call('copyInvite', 'a='), false);
        assert.equal(await call('copyPassword', 'a='), false);
        assert.equal(await call('revealPassword', 'a='), null);
      });
      keeper.safeStorage.available = true;
      assert.deepEqual(written, []);
      assert.equal(board('a=').secret, secret);
    }],

    ['null deletes the password; anything else that is no text changes nothing', async () => {
      const { secret } = board('a=');
      for (const other of ['', 7, {}]) await call('setPassword', 'a=', other);
      await ui('window.keeper.setPassword("a=")');
      await call('setPassword', 'nope=', 'x');
      assert.equal(board('a=').secret, secret);
      assert.equal(board('nope='), undefined);
      keeper.native.answer = false; // Cancel
      await call('setPassword', 'a=', null);
      assert.equal(board('a=').secret, secret);
      const question = keeper.native.asked.at(-1);
      assert.equal(question.action, 'Delete');
      assert.equal(question.harmless, undefined); // so Cancel is the default
      keeper.native.answer = true;
      await call('setPassword', 'a=', null);
      assert.equal(board('a=').secret, null);
      assert.equal(JSON.parse(file()).boards['a='].secret, null);
    }],

    ['changes are applied in the order they were made', async () => {
      const real = keeper.safeStorage.encryptStringAsync;
      keeper.safeStorage.encryptStringAsync = async (plain) => {
        await new Promise((resolve) => setTimeout(resolve, 100));
        return real(plain);
      };
      await ui('Promise.all([window.keeper.setPassword("a=", "slow"), window.keeper.setPassword("a=", null)])');
      keeper.safeStorage.encryptStringAsync = real;
      assert.equal(board('a=').secret, null);
    }],

    ['the top bar buttons need a board; Copy invite says what happened', async () => {
      await call('home');
      await waitFor(async () => await disabled('#copy-invite') && await disabled('#edit-password'), 'disabled buttons');
      await showBoard(BARE);
      assert.equal(await disabled('#copy-invite'), false);
      const written = await copied(async () => {
        await click('#copy-invite');
        await showsText('#status', 'Invite copied');
      });
      assert.deepEqual(written, [BARE]);
    }],

    ['the dialog saves a password and shows it only on Reveal', async () => {
      await openDialog();
      assert.deepEqual(await field(), { type: 'password', value: '' });
      for (const id of ['#reveal-password', '#copy-password', '#delete-password', '#save-password']) {
        assert.equal(await disabled(id), true, id);
      }
      await type(PASSWORD);
      await click('#save-password');
      await closed();
      assert.equal(unseal(board('b=').secret), PASSWORD);

      await openDialog();
      assert.deepEqual(await field(), { type: 'password', value: '' });
      assert.ok(!(await ui('document.documentElement.outerHTML')).includes('w0rd'));
      await click('#reveal-password');
      await waitFor(async () => (await field()).value === PASSWORD, 'the password');
      assert.equal((await field()).type, 'text');
      const written = await copied(async () => {
        await click('#copy-password');
        await showsText('#password-status', 'Password copied');
      });
      assert.deepEqual(written, [PASSWORD]);
      await click('#close-password');
      await closed();
    }],

    ['Escape closes the dialog and gives the view back', async () => {
      await openDialog();
      await type('half typ');
      for (const kind of ['keyDown', 'keyUp']) keeper.win.webContents.sendInputEvent({ type: kind, keyCode: 'Escape' });
      await closed();
      assert.equal(unseal(board('b=').secret), PASSWORD);
    }],

    ['the dialog says when a password could not be saved', async () => {
      await openDialog();
      await type('new');
      keeper.safeStorage.available = false;
      await click('#save-password');
      await showsText('#password-status', 'Encryption unavailable, password not saved');
      keeper.safeStorage.available = true;
      assert.equal(await isOpen(), true);
      assert.equal(unseal(board('b=').secret), PASSWORD);
      await click('#close-password');
      await closed();
    }],

    ['the dialog deletes the password once that is confirmed', async () => {
      await openDialog();
      keeper.native.answer = false;
      const asked = keeper.native.asked.length;
      await click('#delete-password');
      await waitFor(() => keeper.native.asked.length > asked, 'the question');
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(await isOpen(), true);
      assert.equal(unseal(board('b=').secret), PASSWORD);
      keeper.native.answer = true;
      await click('#delete-password');
      await closed();
      assert.equal(board('b=').secret, null);
    }],

    ['switching boards closes the dialog and leaves the other board alone', async () => {
      await call('setPassword', 'a=', 'for a');
      await openDialog();
      await type('meant for b');
      await keeper.openLink(SHARED);
      await closed();
      await ui('document.querySelector("#password-dialog form").requestSubmit(); null');
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.equal(unseal(board('a=').secret), 'for a');
      assert.equal(board('b=').secret, null);
    }],

    ['a password revealed too late is not put into another dialog', async () => {
      const real = keeper.safeStorage.decryptStringAsync;
      let release;
      keeper.safeStorage.decryptStringAsync = async (bytes) => {
        await new Promise((resolve) => { release = resolve; });
        return real(bytes);
      };
      await openDialog();
      await click('#reveal-password');
      await waitFor(() => release, 'the decryption');
      await click('#close-password');
      await showBoard(BARE);
      await openDialog();
      release();
      await new Promise((resolve) => setTimeout(resolve, 100));
      keeper.safeStorage.decryptStringAsync = real;
      assert.deepEqual(await field(), { type: 'password', value: '' });
      await click('#close-password');
      await closed();
      await close(keeper);
    }],
  ];
};
