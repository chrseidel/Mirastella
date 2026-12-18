// The application menu. Electron would label the standard items in English only, so every item is
// listed here with its own label; the roles keep their behaviour and keys.
const { Menu } = require('electron');

const MAC = process.platform === 'darwin';
const APP_NAME = 'Mirastella';

const SEPARATOR = { type: 'separator' };

// `choices` are the checked ones: { language, theme }.
// `actions` are the app's own items: { toggleSidebar, focusSearch, openRecent, setLanguage, setTheme, back, forward,
// openClipboard, home }.
// Every shortcut holds ⌘ or ⌃: a plain or ⌥-typed character always reaches the Miro page.
function setApplicationMenu(t, choices, actions) {
  const role = (name, key) => ({ role: name, label: t(key, { name: APP_NAME }) });
  const languageItem = (lang, key) => ({
    label: t(key), type: 'radio', checked: choices.language === lang, click: () => actions.setLanguage(lang),
  });
  const themeItem = (theme, key) => ({
    label: t(key), type: 'radio', checked: choices.theme === theme, click: () => actions.setTheme(theme),
  });

  const appMenu = MAC ? {
    role: 'appMenu',
    label: APP_NAME,
    submenu: [
      role('about', 'menu.about'), SEPARATOR,
      role('services', 'menu.services'), SEPARATOR,
      role('hide', 'menu.hide'), role('hideOthers', 'menu.hideOthers'), role('unhide', 'menu.unhide'), SEPARATOR,
      role('quit', 'menu.quit'),
    ],
  } : {
    label: t('menu.file'),
    // Closing the window no longer ends the app, so Windows needs a key for quitting.
    submenu: [{ ...role('quit', 'menu.quit'), accelerator: 'Ctrl+Q' }],
  };

  Menu.setApplicationMenu(Menu.buildFromTemplate([
    appMenu,
    {
      role: 'editMenu',
      label: t('menu.edit'),
      submenu: [
        role('undo', 'menu.undo'), role('redo', 'menu.redo'), SEPARATOR,
        role('cut', 'menu.cut'), role('copy', 'button.copy'), role('paste', 'menu.paste'),
        role('pasteAndMatchStyle', 'menu.pasteAndMatchStyle'), role('delete', 'button.delete'),
        role('selectAll', 'menu.selectAll'),
        ...(MAC ? [
          SEPARATOR,
          {
            label: t('menu.substitutions'),
            submenu: [
              role('showSubstitutions', 'menu.showSubstitutions'), SEPARATOR,
              role('toggleSmartQuotes', 'menu.smartQuotes'), role('toggleSmartDashes', 'menu.smartDashes'),
              role('toggleTextReplacement', 'menu.textReplacement'),
            ],
          },
          {
            label: t('menu.speech'),
            submenu: [role('startSpeaking', 'menu.startSpeaking'), role('stopSpeaking', 'menu.stopSpeaking')],
          },
        ] : []),
      ],
    },
    {
      label: t('menu.view'),
      submenu: [
        {
          label: t('nav.sidebar'),
          accelerator: 'Shift+CmdOrCtrl+B', // plain ⌘B is bold in Miro
          click: actions.toggleSidebar,
        },
        { label: t('menu.search'), accelerator: 'CmdOrCtrl+K', click: actions.focusSearch },
        { label: t('menu.language'), submenu: [languageItem('de', 'language.de'), languageItem('en', 'language.en')] },
        {
          label: t('menu.theme'),
          submenu: [themeItem('system', 'theme.system'), themeItem('light', 'theme.light'), themeItem('dark', 'theme.dark')],
        },
      ],
    },
    {
      label: t('menu.board'),
      submenu: [
        // Not ⌘[ and ⌘]: some keyboards, the German one among them, need ⌥ for the brackets.
        // Whether Miro uses these keys itself is only partly checked (its public shortcut list).
        { label: t('nav.back'), accelerator: 'Alt+CmdOrCtrl+Left', click: actions.back },
        { label: t('nav.forward'), accelerator: 'Alt+CmdOrCtrl+Right', click: actions.forward },
        SEPARATOR,
        // ⌃, not ⌥: ⌥5 and ⌥6 type brackets on a German keyboard.
        ...[1, 2, 3, 4, 5].map((number) => ({
          label: t('menu.recent', { number }), accelerator: `Ctrl+${number}`, click: () => actions.openRecent(number),
        })),
        SEPARATOR,
        { label: t('menu.openClipboard'), accelerator: 'CmdOrCtrl+L', click: actions.openClipboard },
        { label: t('menu.home'), accelerator: 'Shift+CmdOrCtrl+H', click: actions.home },
      ],
    },
    {
      role: 'windowMenu',
      label: t('menu.window'),
      submenu: MAC
        ? [role('minimize', 'menu.minimize'), role('zoom', 'menu.zoom'), role('close', 'menu.close'), SEPARATOR, role('front', 'menu.front')]
        : [role('minimize', 'menu.minimizeWindow'), role('close', 'menu.close')],
    },
  ]));
}

module.exports = { setApplicationMenu };
