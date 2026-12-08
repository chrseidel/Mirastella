// The only bridge into the local UI.
const { contextBridge, ipcRenderer } = require('electron');

const call = (name) => (...args) => ipcRenderer.invoke(`keeper:${name}`, ...args);

contextBridge.exposeInMainWorld('keeper', {
  getState: call('getState'),
  onState: (callback) => {
    ipcRenderer.on('state', (_event, state, activeBoardId) => callback(state, activeBoardId));
  },
  openBoard: call('openBoard'),
  openLink: call('openLink'),
  home: call('home'),
  overlay: call('overlay'),
});
