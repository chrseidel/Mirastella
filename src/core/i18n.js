// Every text of the app, in German and English. Loaded by a <script> and by `require`.
const STRINGS = {
  en: {
    'nav.back': 'Back',
    'nav.back.title': 'Back (⌥⌘←)',
    'nav.forward': 'Forward',
    'nav.forward.title': 'Forward (⌥⌘→)',
    'nav.sidebar': 'Toggle Sidebar',
    'nav.sidebar.title': 'Toggle Sidebar (⇧⌘B)',

    'sidebar.title': 'Boards',
    'search.placeholder': 'Search',
    'search.label': 'Search boards',
    'search.shortcut': '⌘K',
    'folder.new': 'New Folder',
    'folder.inbox': 'Inbox',
    // Also the placeholder that library.js stores for a board without a title.
    'board.untitled': 'Untitled board',
    'tree.all': 'All boards',
    'tree.recent': 'Recent',
    'tree.recentHint': 'ready now',
    'tree.count': '{count} boards',
    'tree.countOne': '1 board',
    'shortcut.recent': '⌃{number}',
    'search.results': '{count} results',
    'search.resultOne': '1 result',
    'search.escape': 'Esc',
    // What a screen reader hears of a board's signals, after its name.
    'signal.cached': 'in memory',
    'signal.loading': 'loading',
    'signal.locked': 'password protected',
    'signal.unlocked': 'unlocked',
    'legend.cached': 'in memory',
    'legend.protected': 'protected',
    'footer.language': 'Switch to {language}',
    'footer.dark': 'Dark appearance',
    'language.code': 'EN',

    'offer.question': 'Save password for this board?',
    'offer.save': 'Save',
    'offer.saveNarrow': 'Save password',
    'offer.dismiss': 'Not now',
    'top.copyInvite': 'Copy invite',
    'top.copyInviteNarrow': 'Copy invite',
    'top.editPassword': 'Edit password',
    'top.cached': 'In memory',
    'top.loading': 'Loading…',
    'top.protected': 'Password protected',

    'password.label': 'Password',
    'password.title': 'Password for “{title}”',
    'password.saved': 'Password saved',
    'password.none': 'No password',

    'button.reveal': 'Reveal',
    'button.copy': 'Copy',
    'button.delete': 'Delete',
    'button.close': 'Close',
    'button.save': 'Save',
    'button.cancel': 'Cancel',
    'button.remove': 'Remove',
    'button.import': 'Import',

    'status.rejected': 'Saved password was rejected',
    'status.saved': 'Password saved',
    'status.notSaved': 'Encryption unavailable, password not saved',
    'status.notShown': 'Could not decrypt, password not shown',
    'status.passwordCopied': 'Password copied',
    'status.passwordNotCopied': 'Could not decrypt, password not copied',
    'status.inviteCopied': 'Invite copied',
    'status.inviteNotCopied': 'Could not decrypt, invite not copied',

    'invite.password': 'Password: {password}',

    'context.rename': 'Rename',
    'context.remove': 'Remove from Boardkeeper',

    'confirm.deleteFolder': 'Delete the folder “{name}”?',
    'confirm.deleteFolder.detail': 'Its boards move to the Inbox. Its subfolders are deleted.',
    'confirm.removeBoard': 'Remove “{title}” from Boardkeeper?',
    'confirm.removeBoard.detail': 'Its saved link and password are deleted from this app. The board stays in Miro.',
    'confirm.deletePassword': 'Delete the saved password for “{title}”?',
    'confirm.deletePassword.detail': 'It cannot be restored. The board itself is not changed.',

    'import.one': 'Import 1 board from the Miro app?',
    'import.many': 'Import {count} boards from the Miro app?',
    'import.detail': 'The import goes into a folder named “{folder}”. The Miro app is not changed.',
    'import.folder': 'Imported',

    'start.failed': 'Boardkeeper cannot start',
    'start.detail': 'Its library could not be read ({reason}). It was left as it is.',
    'start.unknownReason': 'an unexpected error',

    'menu.about': 'About {name}',
    'menu.services': 'Services',
    'menu.hide': 'Hide {name}',
    'menu.hideOthers': 'Hide Others',
    'menu.unhide': 'Show All',
    'menu.quit': 'Quit {name}',
    'menu.edit': 'Edit',
    'menu.undo': 'Undo',
    'menu.redo': 'Redo',
    'menu.cut': 'Cut',
    'menu.paste': 'Paste',
    'menu.pasteAndMatchStyle': 'Paste and Match Style',
    'menu.selectAll': 'Select All',
    'menu.substitutions': 'Substitutions',
    'menu.showSubstitutions': 'Show Substitutions',
    'menu.smartQuotes': 'Smart Quotes',
    'menu.smartDashes': 'Smart Dashes',
    'menu.textReplacement': 'Text Replacement',
    'menu.speech': 'Speech',
    'menu.startSpeaking': 'Start Speaking',
    'menu.stopSpeaking': 'Stop Speaking',
    'menu.view': 'View',
    'menu.language': 'Language',
    'menu.theme': 'Theme',
    'theme.system': 'System',
    'theme.light': 'Light',
    'theme.dark': 'Dark',
    'menu.board': 'Board',
    'menu.search': 'Search Boards',
    'menu.recent': 'Recent Board {number}',
    'menu.openClipboard': 'Open Link from Clipboard',
    'menu.home': 'Miro Home',
    'menu.window': 'Window',
    'menu.minimize': 'Minimize',
    'menu.zoom': 'Zoom',
    'menu.front': 'Bring All to Front',
    // Each language is named in its own words.
    'language.de': 'Deutsch',
    'language.en': 'English',
  },

  de: {
    'nav.back': 'Zurück',
    'nav.back.title': 'Zurück (⌥⌘←)',
    'nav.forward': 'Vorwärts',
    'nav.forward.title': 'Vorwärts (⌥⌘→)',
    'nav.sidebar': 'Seitenleiste ein-/ausblenden',
    'nav.sidebar.title': 'Seitenleiste ein-/ausblenden (⇧⌘B)',

    'sidebar.title': 'Boards',
    'search.placeholder': 'Suchen',
    'search.label': 'Boards suchen',
    'search.shortcut': '⌘K',
    'folder.new': 'Neuer Ordner',
    'folder.inbox': 'Eingang',
    'board.untitled': 'Board ohne Titel',
    'tree.all': 'Alle Boards',
    'tree.recent': 'Zuletzt',
    'tree.recentHint': 'sofort bereit',
    'tree.count': '{count} Boards',
    'tree.countOne': '1 Board',
    'shortcut.recent': '⌃{number}',
    'search.results': '{count} Treffer',
    'search.resultOne': '1 Treffer',
    'search.escape': 'Esc',
    'signal.cached': 'im Speicher',
    'signal.loading': 'lädt',
    'signal.locked': 'passwortgeschützt',
    'signal.unlocked': 'entsperrt',
    'legend.cached': 'im Speicher',
    'legend.protected': 'geschützt',
    'footer.language': 'Auf {language} umstellen',
    'footer.dark': 'Dunkles Erscheinungsbild',
    'language.code': 'DE',

    'offer.question': 'Passwort für dieses Board speichern?',
    'offer.save': 'Speichern',
    'offer.saveNarrow': 'Passwort speichern',
    'offer.dismiss': 'Später',
    'top.copyInvite': 'Einladung kopieren',
    'top.copyInviteNarrow': 'Einladung',
    'top.editPassword': 'Passwort…',
    'top.cached': 'Im Speicher',
    'top.loading': 'Lädt …',
    'top.protected': 'Passwortgeschützt',

    'password.label': 'Passwort',
    'password.title': 'Passwort für „{title}“',
    'password.saved': 'Passwort gespeichert',
    'password.none': 'Kein Passwort',

    'button.reveal': 'Anzeigen',
    'button.copy': 'Kopieren',
    'button.delete': 'Löschen',
    'button.close': 'Schließen',
    'button.save': 'Speichern',
    'button.cancel': 'Abbrechen',
    'button.remove': 'Entfernen',
    'button.import': 'Importieren',

    'status.rejected': 'Gespeichertes Passwort wurde abgelehnt',
    'status.saved': 'Passwort gespeichert',
    'status.notSaved': 'Verschlüsselung nicht verfügbar, Passwort nicht gespeichert',
    'status.notShown': 'Entschlüsseln fehlgeschlagen, Passwort nicht angezeigt',
    'status.passwordCopied': 'Passwort kopiert',
    'status.passwordNotCopied': 'Entschlüsseln fehlgeschlagen, Passwort nicht kopiert',
    'status.inviteCopied': 'Einladung kopiert',
    'status.inviteNotCopied': 'Entschlüsseln fehlgeschlagen, Einladung nicht kopiert',

    'invite.password': 'Passwort: {password}',

    'context.rename': 'Umbenennen',
    'context.remove': 'Aus Boardkeeper entfernen',

    'confirm.deleteFolder': 'Ordner „{name}“ löschen?',
    'confirm.deleteFolder.detail': 'Die Boards darin werden in den Eingang verschoben. Unterordner werden gelöscht.',
    'confirm.removeBoard': '„{title}“ aus Boardkeeper entfernen?',
    'confirm.removeBoard.detail': 'Der gespeicherte Link und das Passwort werden aus dieser App gelöscht. Das Board bleibt in Miro erhalten.',
    'confirm.deletePassword': 'Gespeichertes Passwort für „{title}“ löschen?',
    'confirm.deletePassword.detail': 'Es kann nicht wiederhergestellt werden. Das Board selbst bleibt unverändert.',

    'import.one': '1 Board aus der Miro-App importieren?',
    'import.many': '{count} Boards aus der Miro-App importieren?',
    'import.detail': 'Der Import landet in einem Ordner namens „{folder}“. Die Miro-App wird nicht verändert.',
    'import.folder': 'Importiert',

    'start.failed': 'Boardkeeper kann nicht starten',
    'start.detail': 'Die Bibliothek konnte nicht gelesen werden ({reason}). Sie wurde nicht verändert.',
    'start.unknownReason': 'unerwarteter Fehler',

    'menu.about': 'Über {name}',
    'menu.services': 'Dienste',
    'menu.hide': '{name} ausblenden',
    'menu.hideOthers': 'Andere ausblenden',
    'menu.unhide': 'Alle einblenden',
    'menu.quit': '{name} beenden',
    'menu.edit': 'Bearbeiten',
    'menu.undo': 'Widerrufen',
    'menu.redo': 'Wiederholen',
    'menu.cut': 'Ausschneiden',
    'menu.paste': 'Einsetzen',
    'menu.pasteAndMatchStyle': 'Einsetzen und Stil anpassen',
    'menu.selectAll': 'Alles auswählen',
    'menu.substitutions': 'Ersetzungen',
    'menu.showSubstitutions': 'Ersetzungen einblenden',
    'menu.smartQuotes': 'Intelligente Anführungszeichen',
    'menu.smartDashes': 'Intelligente Bindestriche',
    'menu.textReplacement': 'Textersetzung',
    'menu.speech': 'Sprachausgabe',
    'menu.startSpeaking': 'Sprachausgabe starten',
    'menu.stopSpeaking': 'Sprachausgabe stoppen',
    'menu.view': 'Darstellung',
    'menu.language': 'Sprache',
    'menu.theme': 'Erscheinungsbild',
    'theme.system': 'System',
    'theme.light': 'Hell',
    'theme.dark': 'Dunkel',
    'menu.board': 'Board',
    'menu.search': 'Boards suchen',
    'menu.recent': 'Zuletzt-Board {number}',
    'menu.openClipboard': 'Link aus der Zwischenablage öffnen',
    'menu.home': 'Miro-Startseite',
    'menu.window': 'Fenster',
    'menu.minimize': 'Im Dock ablegen',
    'menu.zoom': 'Zoomen',
    'menu.front': 'Alle nach vorne bringen',
    'language.de': 'Deutsch',
    'language.en': 'English',
  },
};

// `t(key, params)` fills the `{name}` placeholders. An unknown key is a mistake, so it throws.
function createT(lang) {
  if (!Object.hasOwn(STRINGS, lang)) throw new Error(`unknown language: ${lang}`);
  const strings = STRINGS[lang];
  return (key, params = {}) => {
    if (!Object.hasOwn(strings, key)) throw new Error(`unknown string: ${key}`);
    // One pass with a function: a value is never read for placeholders or `$` patterns.
    return strings[key].replace(/\{(\w+)\}/g, (hole, name) => (Object.hasOwn(params, name) ? params[name] : hole));
  };
}

// The language of a first start. `locale` is such as `de-AT`.
function defaultLanguage(locale) {
  return /^de\b/i.test(locale) ? 'de' : 'en';
}

// The built-in names are shown in the chosen language; the library keeps them as they are.
function folderName(t, folder) {
  return folder.id === 'inbox' ? t('folder.inbox') : folder.name;
}

function boardTitle(t, board) {
  return board.title === STRINGS.en['board.untitled'] ? t('board.untitled') : board.title;
}

if (typeof module !== 'undefined') module.exports = { STRINGS, createT, defaultLanguage, folderName, boardTitle };
