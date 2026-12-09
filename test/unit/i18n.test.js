const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { STRINGS, createT, defaultLanguage, folderName, boardTitle } = require('../../src/core/i18n');
const { createLibrary, recordBoard } = require('../../src/core/library');

const source = (file) => fs.readFileSync(path.join(__dirname, '../../src', file), 'utf8');

test('both languages have the same keys and placeholders', () => {
  assert.deepEqual(Object.keys(STRINGS.de).sort(), Object.keys(STRINGS.en).sort());
  const holes = s => (s.match(/\{\w+\}/g) || []).sort().join();
  for (const k of Object.keys(STRINGS.en)) assert.equal(holes(STRINGS.de[k]), holes(STRINGS.en[k]), k);
});
test('default follows the system', () => {
  assert.equal(defaultLanguage('de-DE'), 'de'); assert.equal(defaultLanguage('de-AT'), 'de');
  assert.equal(defaultLanguage('fr-FR'), 'en'); assert.equal(defaultLanguage(''), 'en');
});

test('placeholders are filled once, and what is filled in is taken literally', () => {
  const t = createT('en');
  assert.equal(t('import.many', { count: 3 }), 'Import 3 boards from the Miro app?');
  assert.equal(t('invite.password', { password: '$& {password} ' }), 'Password: $& {password} ');
});

test('an unknown key or language throws', () => {
  for (const lang of ['de', 'en']) {
    assert.throws(() => createT(lang)('no.such.key'), /no\.such\.key/);
    assert.throws(() => createT(lang)('toString'));
  }
  assert.throws(() => createT('fr'));
});

test('the Inbox and an untitled board are shown translated, other names as stored', () => {
  const state = createLibrary();
  const untitled = recordBoard(state, { id: 'u' });
  const de = createT('de');
  assert.equal(folderName(de, state.folders.inbox), 'Eingang');
  assert.equal(folderName(createT('en'), state.folders.inbox), 'Inbox');
  assert.equal(folderName(de, { id: 'x', name: 'Inbox' }), 'Inbox');
  assert.equal(boardTitle(de, untitled), 'Board ohne Titel');
  assert.equal(boardTitle(createT('en'), untitled), 'Untitled board');
  assert.equal(boardTitle(de, { title: 'Retro' }), 'Retro');
  assert.equal(state.folders.inbox.name, 'Inbox');
});

test('every key the sources name exists', () => {
  const used = ['ui/app.js', 'ui/tree.js', 'ui/menu.js', 'ui/dnd.js', 'ui/toast.js', 'ui/card.js', 'main/main.js', 'main/ipc.js', 'main/menu.js', 'core/urls.js', 'core/i18n.js']
    .flatMap((file) => [...source(file).matchAll(/(?:\bt\(|showStatus\(|say\()'([\w.]+)'/g)])
    .concat([...source('ui/index.html').matchAll(/data-i18n(?:-\w+)?="([^"]*)"/g)])
    .map((match) => match[1]);
  assert.ok(used.length > 40, 'the scan finds them');
  for (const key of used) assert.ok(Object.hasOwn(STRINGS.en, key), key);
});

test('the page holds no text of its own', () => {
  const html = source('ui/index.html').replace(/<!--[\s\S]*?-->/g, '').replace(/<title>.*<\/title>/, '');
  assert.deepEqual([...html.matchAll(/\s(title|aria-label|placeholder)="/g)].map((match) => match[1]), []);
  const text = [...html.matchAll(/>([^<]+)</g)].map((match) => match[1].trim()).filter((part) => /\p{L}/u.test(part));
  assert.deepEqual(text, []);
  assert.doesNotMatch(source('ui/style.css'), /content:\s*['"][^'"]*\p{L}/u);
});

test('the German texts use German quotes and ellipses, and the import detail fits one board or many', () => {
  const de = createT('de');
  assert.equal(de('toast.deleted', { name: 'Retro' }), '„Retro“ gelöscht');
  assert.equal(de('context.moveTo'), 'Verschieben nach …');
  assert.equal(createT('en')('toast.deleted', { name: 'Retro' }), '“Retro” deleted');
  assert.equal(de('toast.deletedMany', { count: 3 }), '3 Elemente gelöscht');
  assert.equal(createT('en')('toast.deletedMany', { count: 3 }), '3 items deleted');
  assert.equal(de('context.newFolderInside'), 'Neuer Ordner darin');
  assert.equal(de('toast.passwordDeleted', { name: 'Retro' }), 'Passwort gelöscht: „Retro“');
  assert.equal(createT('en')('toast.passwordDeleted', { name: 'Retro' }), 'Password deleted: “Retro”');
  for (const key of ['confirm.removeBoard', 'confirm.deleteFolder', 'context.remove',
    'confirm.deletePassword', 'confirm.deletePassword.detail']) assert.ok(!Object.hasOwn(STRINGS.en, key), key);
  assert.equal(de('import.detail', { folder: 'F' }),
    'Der Import landet in einem Ordner namens „F“. Die Miro-App wird nicht verändert.');
  assert.equal(createT('en')('import.detail', { folder: 'F' }),
    'The import goes into a folder named “F”. The Miro app is not changed.');
});

test('on Windows the Mac key symbols read as Ctrl, Shift and Alt', () => {
  const t = createT('en', 'win32');
  assert.equal(t('nav.back.title'), 'Back (Ctrl+Alt+←)');
  assert.equal(t('nav.sidebar.title'), 'Toggle Sidebar (Ctrl+Shift+B)');
  assert.equal(t('search.shortcut'), 'Ctrl+K');
  assert.equal(t('shortcut.recent', { number: 2 }), 'Ctrl+2');
  assert.equal(createT('en')('search.shortcut'), '⌘K');
  for (const lang of Object.keys(STRINGS)) {
    for (const key of Object.keys(STRINGS[lang])) assert.doesNotMatch(createT(lang, 'win32')(key), /[⌘⌃⌥⇧]/, `${lang} ${key}`);
  }
});
