const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('tokoDesktop', {
  isElectron: true,
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
  getPrinters: () => ipcRenderer.invoke('toko:get-printers'),
  printDocument: (options) => ipcRenderer.invoke('toko:print', options),
});
