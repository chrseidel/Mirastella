// The only bridge into the local UI.
const { contextBridge, ipcRenderer } = require('electron');

const call = (name) => (...args) => ipcRenderer.invoke(`keeper:${name}`, ...args);
const listen = (channel) => (callback) => {
  ipcRenderer.on(channel, (_event, ...args) => callback(...args));
};

contextBridge.exposeInMainWorld('keeper', {
  getState: call('getState'),
  onState: listen('state'),
  onFocusSearch: listen('focus-search'),
  openBoard: call('openBoard'),
  openLink: call('openLink'),
  addBoard: call('addBoard'),
  clipboardLink: call('clipboardLink'),
  home: call('home'),
  back: call('back'),
  forward: call('forward'),
  overlay: call('overlay'),
  openCard: call('openCard'),
  closeCard: call('closeCard'),
  setSidebar: call('setSidebar'),
  setLanguage: call('setLanguage'),
  setTheme: call('setTheme'),
  addFolder: call('addFolder'),
  renameFolder: call('renameFolder'),
  move: call('move'),
  remove: call('remove'),
  undo: call('undo'),
  toggleFolder: call('toggleFolder'),
  copyInvite: call('copyInvite'),
  copyPassword: call('copyPassword'),
  revealPassword: call('revealPassword'),
  setPassword: call('setPassword'),
  answerOffer: call('answerOffer'),
  unlock: call('unlock'),
  showMiroPrompt: call('showMiroPrompt'),
  signIn: call('signIn'),
  skipSignIn: call('skipSignIn'),
});
