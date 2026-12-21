const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('drachenApp', {
  stand: () => ipcRenderer.invoke('update-stand'),
  beiAenderung: (fn) => ipcRenderer.on('update-stand', (_e, s) => fn(s)),
  installieren: () => ipcRenderer.send('update-installieren'),
  pruefen: () => ipcRenderer.send('update-pruefen'),
  unityStand: () => ipcRenderer.invoke('unity-stand'),
  unityStarten: () => ipcRenderer.invoke('unity-starten'),
  unityFortschritt: (fn) => ipcRenderer.on('unity-fortschritt', (_e, f) => fn(f)),
  gpuMelden: (name) => ipcRenderer.send('gpu-name', String(name).slice(0, 300)),
});
