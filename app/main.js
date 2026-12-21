// Drachenflug als Windows-App: Fenster, lokales Spiel über app://, automatische Updates über GitHub Releases.
const { app, BrowserWindow, protocol, net, ipcMain, Menu, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const log = require('electron-log/main');
const { autoUpdater } = require('electron-updater');
const unity = require('./unity');

const SPIEL = path.join(__dirname, '..', 'spiel');

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

// Spiel soll die starke Grafikkarte nehmen und nicht auf 60 fps gedrosselt werden, wenn der Monitor mehr kann.
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('ignore-gpu-blocklist');

if (!app.requestSingleInstanceLock()) app.quit();

let fenster = null;
let updateStand = { zustand: 'start', version: app.getVersion() };

function sende(stand) {
  updateStand = { ...updateStand, ...stand };
  if (fenster && !fenster.isDestroyed()) fenster.webContents.send('update-stand', updateStand);
}

function fensterOeffnen() {
  fenster = new BrowserWindow({
    width: 1600,
    height: 900,
    minWidth: 960,
    minHeight: 540,
    backgroundColor: '#0b0d10',
    title: 'Drachenflug',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  fenster.once('ready-to-show', () => { fenster.maximize(); fenster.show(); });
  fenster.webContents.on('before-input-event', (e, ein) => {
    if (ein.type !== 'keyDown') return;
    if (ein.key === 'F11') { fenster.setFullScreen(!fenster.isFullScreen()); e.preventDefault(); }
    if (ein.key === 'F12' && !app.isPackaged) fenster.webContents.toggleDevTools();
  });
  // Links nach aussen im normalen Browser öffnen, nie im Spielfenster.
  fenster.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  fenster.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) e.preventDefault(); });
  fenster.webContents.on('did-finish-load', () => sende({}));
  fenster.loadURL('app://spiel/index.html');
}

function updatesEinrichten() {
  if (!app.isPackaged) { sende({ zustand: 'entwicklung' }); return; }
  log.transports.file.level = 'info';
  autoUpdater.logger = log;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => sende({ zustand: 'suche' }));
  autoUpdater.on('update-not-available', () => sende({ zustand: 'aktuell' }));
  autoUpdater.on('update-available', (i) => sende({ zustand: 'laedt', neu: i.version, prozent: 0 }));
  autoUpdater.on('download-progress', (p) => sende({ zustand: 'laedt', prozent: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (i) => sende({ zustand: 'bereit', neu: i.version }));
  autoUpdater.on('error', (e) => { log.warn('Update-Fehler', e); sende({ zustand: 'fehler' }); });
  const pruefen = () => autoUpdater.checkForUpdates().catch((e) => log.warn(e));
  pruefen();
  setInterval(pruefen, 30 * 60 * 1000);
}

ipcMain.handle('update-stand', () => updateStand);
ipcMain.handle('unity-stand', () => unity.stand());
ipcMain.handle('unity-starten', async () => {
  try {
    await unity.starten(fenster, (f) => fenster && !fenster.isDestroyed() && fenster.webContents.send('unity-fortschritt', f));
    return { ok: true };
  } catch (e) { log.warn('Unity', e); return { ok: false, fehler: e.message }; }
});
ipcMain.on('gpu-name', (_e, name) => {
  log.info('WebGL-Grafikkarte:', name);
  log.info('GPU-Status:', JSON.stringify(app.getGPUFeatureStatus()));
});
ipcMain.on('update-installieren', () => autoUpdater.quitAndInstall(false, true));
ipcMain.on('update-pruefen', () => { if (app.isPackaged) autoUpdater.checkForUpdates().catch(() => {}); });

app.on('second-instance', () => { if (fenster) { if (fenster.isMinimized()) fenster.restore(); fenster.focus(); } });

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  protocol.handle('app', (anfrage) => {
    const { pathname } = new URL(anfrage.url);
    const datei = path.normalize(path.join(SPIEL, decodeURIComponent(pathname)));
    if (!datei.startsWith(SPIEL)) return new Response('verboten', { status: 403 });
    return net.fetch(pathToFileURL(datei).toString());
  });
  fensterOeffnen();
  updatesEinrichten();
});

app.on('window-all-closed', () => app.quit());
