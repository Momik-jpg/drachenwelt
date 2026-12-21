const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('drachenApp', {
  stand: () => ipcRenderer.invoke('update-stand'),
  beiAenderung: (fn) => ipcRenderer.on('update-stand', (_e, s) => fn(s)),
  installieren: () => ipcRenderer.send('update-installieren'),
  pruefen: () => ipcRenderer.send('update-pruefen'),
  gpuMelden: (name) => ipcRenderer.send('gpu-name', String(name).slice(0, 300)),
});
