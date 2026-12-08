// The only bridge into the local UI.
const { contextBridge, ipcRenderer } = require('electron');

const call = (name) => (...args) => ipcRenderer.invoke(`keeper:${name}`, ...args);
const listen = (channel) => (callback) => {
  ipcRenderer.on(channel, (_event, ...args) => callback(...args));
};

contextBridge.exposeInMainWorld('keeper', {
  getState: call('getState'),
  onState: listen('state'),
  onRename: listen('rename'),
  onFocusSearch: listen('focus-search'),
  openBoard: call('openBoard'),
  openLink: call('openLink'),
  home: call('home'),
  back: call('back'),
  forward: call('forward'),
  overlay: call('overlay'),
  setSidebar: call('setSidebar'),
  setLanguage: call('setLanguage'),
  setTheme: call('setTheme'),
  addFolder: call('addFolder'),
  renameFolder: call('renameFolder'),
  deleteFolder: call('deleteFolder'),
  moveFolder: call('moveFolder'),
  moveBoard: call('moveBoard'),
  removeBoard: call('removeBoard'),
  toggleFolder: call('toggleFolder'),
  showMenu: call('showMenu'),
  copyInvite: call('copyInvite'),
  copyPassword: call('copyPassword'),
  revealPassword: call('revealPassword'),
  setPassword: call('setPassword'),
  answerOffer: call('answerOffer'),
});
