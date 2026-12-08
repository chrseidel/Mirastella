const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { Menu, clipboard } = require('electron');
const { startApp, waitFor, inPage, header, close } = require('./helpers');
const { launch } = require('../../src/main/main');

const BOARD = 'https://miro.com/app/board/a=/';
const OFFICIAL = path.join(__dirname, 'fixtures', 'official-settings.json');

exports.tests = (temp) => {
  const dir = path.join(temp, 'language');
  let keeper;
  const ui = (code) => inPage(keeper.win.webContents, code);
  const saved = () => JSON.parse(fs.readFileSync(path.join(dir, 'library.json'), 'utf8'));
  const text = (selector) => ui(`document.querySelector('${selector}').textContent`);
  const attribute = (selector, name) => ui(`document.querySelector('${selector}').getAttribute('${name}')`);
  const shows = (selector, expected) => waitFor(async () => await text(selector) === expected, expected);
  const click = (selector) => ui(`document.querySelector('${selector}').click()`);
  const labels = () => ui('[...document.querySelectorAll("#tree .label")].map((label) => label.textContent)');
  const topMenu = () => Menu.getApplicationMenu().items.map((item) => item.label);
  const allItems = (menu = Menu.getApplicationMenu()) => menu.items
    .flatMap((item) => [item, ...(item.submenu ? allItems(item.submenu) : [])]);
  const menuItem = (label) => allItems().find((item) => item.label === label);

  // Runs `work` with a stand-in clipboard and returns what was written to it.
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

  // The names a screen reader gets for the top bar's buttons, from Chromium's accessibility tree.
  async function buttonNames() {
    const tools = keeper.win.webContents.debugger;
    tools.attach();
    try {
      const { nodes } = await tools.sendCommand('Accessibility.getFullAXTree');
      return nodes.filter((node) => !node.ignored && node.role?.value === 'button').map((node) => node.name.value);
    } finally {
      tools.detach();
    }
  }

  // Makes the top bar's content box (what the style sheet's breakpoint measures) `content` wide,
  // with the save offer shown.
  async function barWidth(content) {
    const sidebar = 320; // so that the window stays above its minimum width
    const window = sidebar + content + 34; // the top bar's padding: 14px left, 20px right
    keeper.win.setContentSize(window, 700);
    await ui(`window.keeper.setSidebar({ width: ${sidebar} })`);
    await waitFor(async () => await ui('innerWidth') === window
      && await ui('document.querySelector("aside").getBoundingClientRect().width') === sidebar, 'the bar width');
    await ui('document.querySelector("#save-offer").hidden = false; null');
  }

  return [
    ['a first start follows the system language', async () => {
      keeper = await startApp(path.join(temp, 'language-system'), { locale: 'de-AT' });
      await shows('#copy-invite', 'Einladung kopieren');
      assert.ok(topMenu().includes('Darstellung'));
      assert.equal((await ui('window.keeper.getState()')).language, 'de');
      assert.equal(keeper.getState().language, null, 'not stored until it is chosen');
      await close(keeper);
    }],

    ['switching to German changes buttons, tooltips, the menu and a shown message at once', async () => {
      keeper = await startApp(dir);
      await shows('#copy-invite', 'Copy invite');
      await keeper.openLink(BOARD);
      await waitFor(async () => await header(keeper) === 'Inbox / Sprint Retro', 'the board');
      await copied(async () => {
        await click('#copy-invite');
        await shows('#status', 'Invite copied');
      });

      await ui('window.keeper.setLanguage("de")');
      await shows('#copy-invite', 'Einladung kopieren');
      await shows('#status', 'Einladung kopiert');
      assert.equal(await attribute('#status', 'title'), 'Einladung kopiert');
      assert.equal(await attribute('#back', 'title'), 'Zurück (⌥⌘←)');
      assert.equal(await attribute('#back', 'aria-label'), 'Zurück');
      assert.equal(await attribute('#search', 'placeholder'), 'Suchen');
      assert.equal(await attribute('html', 'lang'), 'de');
      assert.equal(await header(keeper), 'Eingang / Sprint Retro');
      assert.deepEqual(await labels(), ['Eingang', 'Sprint Retro']);
      assert.ok(menuItem('Darstellung').submenu.items.some((item) => item.label === 'Seitenleiste ein-/ausblenden'));
      assert.equal(menuItem('Zurück').accelerator, 'Alt+CmdOrCtrl+Left');
      assert.equal(saved().language, 'de');
      assert.equal(saved().folders.inbox.name, 'Inbox');
    }],

    ['the standard menus are translated and keep their roles', async () => {
      for (const label of ['Bearbeiten', 'Darstellung', 'Board', 'Fenster']) assert.ok(topMenu().includes(label), label);
      const roles = (label) => menuItem(label).role?.toLowerCase();
      assert.equal(roles('Bearbeiten'), 'editmenu');
      assert.equal(roles('Fenster'), 'windowmenu');
      for (const [label, role] of [['Ausschneiden', 'cut'], ['Kopieren', 'copy'], ['Einsetzen', 'paste'],
        ['Alles auswählen', 'selectall'], ['Widerrufen', 'undo'], ['Alle einblenden', 'unhide']]) {
        assert.equal(roles(label), role, label);
      }
      assert.ok(allItems().some((item) => item.role === 'quit' && item.label.endsWith(' beenden')));
    }],

    ['menus, dialogs, questions and the invite are German', async () => {
      const menu = () => ui(`[...document.querySelectorAll('#menu:not([hidden]) [role=menuitem]')]
        .map((item) => item.textContent)`);
      await ui('document.querySelector("#tree .board .more").click()');
      await waitFor(async () => (await menu()).length > 0, 'the menu');
      assert.deepEqual(await menu(), ['Verschieben nach …', 'Passwort festlegen', 'Löschen⌫']);
      assert.equal(await attribute('#tree .board .more', 'aria-label'), 'Weitere Aktionen für Sprint Retro');
      await ui('document.querySelector("#tree .folder .more")?.click()'); // Inbox has none
      await ui('document.querySelector("#add").click()');
      await waitFor(async () => (await menu())[0] === 'Neuer Ordner', 'the + menu');
      assert.deepEqual(await menu(), ['Neuer Ordner', 'Board per Link hinzufügen']);
      assert.equal(await attribute('#add', 'aria-label'), 'Neu');
      await ui('document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))');

      await click('#edit-password');
      await shows('#password-title', 'Passwort für „Sprint Retro“');
      assert.equal(await attribute('#password', 'placeholder'), 'Kein Passwort');
      assert.equal(await attribute('#password', 'aria-label'), 'Passwort');
      await click('#close-password');

      await ui('window.keeper.setPassword("a=", "geheim")');
      const written = await copied(() => ui('window.keeper.copyInvite("a=")'));
      assert.deepEqual(written, [`${BOARD}\nPasswort: geheim`]);

      await ui('window.keeper.setPassword("a=", null)');
      assert.deepEqual(keeper.native.asked.at(-1), {
        message: 'Gespeichertes Passwort für „Sprint Retro“ löschen?',
        detail: 'Es kann nicht wiederhergestellt werden. Das Board selbst bleibt unverändert.',
        action: 'Löschen',
      });

      await ui('window.keeper.remove("board", "a=")');
      await shows('#toast .toast-text', '„Sprint Retro“ gelöscht');
      assert.equal(await text('#toast-undo'), 'Rückgängig');
      await ui('window.keeper.setLanguage("en")');
      await shows('#toast .toast-text', '“Sprint Retro” deleted');
      await ui('window.keeper.setLanguage("de")');
      await shows('#toast-undo', 'Rückgängig');
      await ui('window.keeper.undo()');
      await waitFor(() => keeper.getState().boards['a='], 'the board back');
      await keeper.openLink(BOARD);
      await waitFor(async () => await header(keeper) === 'Eingang / Sprint Retro', 'the board again');
    }],

    ['an open dialog and its message follow a switch from the View menu', async () => {
      await click('#edit-password');
      keeper.safeStorage.available = false;
      await ui(`{
        const input = document.querySelector('#password');
        input.value = 'x';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        document.querySelector('#save-password').click();
      } null`);
      await shows('#password-status', 'Verschlüsselung nicht verfügbar, Passwort nicht gespeichert');
      keeper.safeStorage.available = true;
      const language = () => menuItem('Sprache') ?? menuItem('Language');
      assert.deepEqual(language().submenu.items.map((item) => [item.label, item.checked]),
        [['Deutsch', true], ['English', false]]);
      menuItem('English').click();
      await shows('#password-status', 'Encryption unavailable, password not saved');
      await shows('#password-title', 'Password for “Sprint Retro”');
      assert.deepEqual(language().submenu.items.map((item) => item.checked), [false, true]);
      await click('#close-password');
      await ui('window.keeper.setLanguage("fr")');
      assert.equal(saved().language, 'en');
      menuItem('Deutsch').click();
      await shows('#copy-invite', 'Einladung kopieren');
    }],

    ['the choice survives a restart, whatever the system says', async () => {
      await close(keeper);
      keeper = await startApp(dir, { locale: 'en-US' });
      await shows('#copy-invite', 'Einladung kopieren');
      assert.ok(topMenu().includes('Darstellung'));
      await close(keeper);
    }],

    ['in German every button stays in the top row at the minimum width', async () => {
      keeper = await startApp(path.join(temp, 'language-width'), { locale: 'de-DE' });
      await keeper.openLink(BOARD);
      await ui('document.querySelector("#save-offer").hidden = false; null');
      const [minWidth] = keeper.win.getMinimumSize();
      keeper.win.setContentSize(minWidth, 700);
      for (const [width, collapsed] of [[320, false], [232, false], [320, true]]) {
        await ui(`window.keeper.setSidebar({ width: ${width}, collapsed: ${collapsed} })`);
        await waitFor(async () => await ui('innerWidth') === minWidth
          && await ui('document.querySelector("aside").getBoundingClientRect().width') === (collapsed ? 52 : width), 'the size');
        await ui('document.querySelector("#save-offer").hidden = false; null');
        const wrong = await ui(`[...document.querySelectorAll('header button')].filter((button) => {
          const box = button.getBoundingClientRect();
          return box.width === 0 || box.right > innerWidth || box.height > 30 || button.scrollWidth > button.clientWidth;
        }).map((button) => button.id)`);
        assert.deepEqual(wrong, [], `sidebar ${collapsed ? 'collapsed' : width}`);
        // Narrow, a button takes its shorter label; the tooltip has the whole one.
        const label = () => ui('getComputedStyle(document.querySelector("#copy-invite"), "::after").content');
        const narrow = !collapsed; // beside the open sidebar, the bar is below the breakpoint
        assert.equal(await label(), narrow ? '"Einladung" / ""' : 'none');
        assert.equal(await attribute('#copy-invite', 'title'), 'Einladung kopieren');
      }
      await close(keeper);
    }],

    ['in German the top bar fits at every width around the narrow labels\' breakpoint', async () => {
      keeper = await startApp(path.join(temp, 'language-breakpoint'), { locale: 'de-DE' });
      await keeper.openLink(BOARD);
      for (const content of [540, 600, 640, 679, 680]) {
        await barWidth(content);
        const outside = await ui(`[...document.querySelectorAll('header button')]
          .filter((button) => button.getBoundingClientRect().right > innerWidth - 20 + 0.5)
          .map((button) => button.id)`);
        assert.deepEqual(outside, [], `a bar ${content} wide`);
        const asked = await ui('document.querySelector("#save-offer > span").getBoundingClientRect().width > 0');
        assert.equal(asked, content >= 680, `the question at ${content}`);
      }
      await close(keeper);
    }],

    ['narrow or wide, each button has its full label as its only name', async () => {
      keeper = await startApp(path.join(temp, 'language-names'), { locale: 'de-DE' });
      await keeper.openLink(BOARD);
      const narrowed = () => ui(`[...document.querySelectorAll('header button')]
        .filter((button) => getComputedStyle(button, '::after').content !== 'none').map((button) => button.id)`);
      for (const [content, expected] of [[540, ['save-offer-save', 'copy-invite']], [700, []]]) {
        await barWidth(content);
        assert.deepEqual(await narrowed(), expected, `narrowed at ${content}`);
        const names = await buttonNames();
        for (const name of ['Passwort speichern', 'Später', 'Einladung kopieren', 'Passwort…']) {
          assert.ok(names.includes(name), `${name} at ${content}, got ${names.join(' | ')}`);
        }
      }
      // An English label that is no shorter is left as it is.
      await ui('window.keeper.setLanguage("en")');
      await shows('#copy-invite', 'Copy invite');
      await barWidth(540);
      assert.deepEqual(await narrowed(), ['save-offer-save']);
      const names = await buttonNames();
      for (const name of ['Save password', 'Not now', 'Copy invite', 'Edit password']) {
        assert.ok(names.includes(name), `${name}, got ${names.join(' | ')}`);
      }
      await close(keeper);
    }],

    ['the import question and its folder are German', async () => {
      keeper = await startApp(path.join(temp, 'language-import'),
        { locale: 'de-DE', officialSettings: OFFICIAL, answer: true });
      await keeper.imported;
      assert.deepEqual(keeper.native.asked[0], {
        message: '3 Boards aus der Miro-App importieren?',
        detail: 'Der Import landet in einem Ordner namens „Importiert“. Die Miro-App wird nicht verändert.',
        action: 'Importieren',
        harmless: true,
      });
      assert.ok(Object.values(keeper.getState().folders).some((folder) => folder.name === 'Importiert'));
      await close(keeper);
    }],

    ['a failed start is reported in the system language', async () => {
      const app = Object.assign(new EventEmitter(), { quit() {} });
      const errors = [];
      const unreadable = () => { throw Object.assign(new Error('x'), { code: 'EACCES' }); };
      launch(app, unreadable, (...args) => errors.push(args), 'de-DE');
      assert.deepEqual(errors, [['Boardkeeper kann nicht starten',
        'Die Bibliothek konnte nicht gelesen werden (EACCES). Sie wurde nicht verändert.']]);
    }],
  ];
};
