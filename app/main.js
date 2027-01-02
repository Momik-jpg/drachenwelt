// Drachenflug als Windows-App: Startseite, lädt und startet das Unity-Spiel, automatische Updates der App über GitHub Releases.
const { app, BrowserWindow, protocol, net, ipcMain, Menu, screen, shell } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const log = require('electron-log/main');
const { autoUpdater } = require('electron-updater');
const unity = require('./unity');

const SEITEN = path.join(__dirname, 'start');
const TEXTE = { '/LICENSE.md': path.join(__dirname, '..', 'LICENSE.md'), '/DRITTANBIETER.md': path.join(__dirname, '..', 'DRITTANBIETER.md') };

protocol.registerSchemesAsPrivileged([
  { scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

// Die Startseite braucht keine Grafikkarte. So gehört sie ganz dem Spiel.
app.disableHardwareAcceleration();

if (!app.requestSingleInstanceLock()) app.quit();

let fenster = null;
let updateStand = { zustand: 'start', version: app.getVersion() };

function sende(stand) {
  updateStand = { ...updateStand, ...stand };
  if (fenster && !fenster.isDestroyed()) fenster.webContents.send('update-stand', updateStand);
}

function fensterOeffnen() {
  // Zwei Drittel des Bildschirms: auf kleinen Laptops (1366 x 768 bei 125 %) war das feste Fenster breiter als der Platz, auf 4K winzig
  const platz = screen.getPrimaryDisplay().workAreaSize;
  const breit = Math.round(Math.min(platz.width * 0.92, Math.max(Math.min(platz.width * 0.67, platz.height * 1.2), 1280), (platz.height * 0.92 - 40) * 16 / 9));
  fenster = new BrowserWindow({
    width: breit,
    height: Math.round(breit * 9 / 16),
    useContentSize: true,
    minWidth: Math.min(960, breit),
    minHeight: Math.min(540, Math.round(breit * 9 / 16)),
    backgroundColor: '#0b0d10',
    title: 'Drachenflug',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
    },
  });
  // Schrift und Knöpfe wachsen mit dem Fenster mit
  const passen = () => { if (fenster.isDestroyed()) return; const [b, h] = fenster.getContentSize(); fenster.webContents.setZoomFactor(Math.min(3, Math.max(0.75, Math.min(b / 1280, h / 720)))); };
  fenster.on('resize', passen);
  fenster.webContents.on('did-finish-load', passen);
  fenster.once('ready-to-show', () => { fenster.show(); });
  fenster.webContents.on('before-input-event', (e, ein) => {
    if (ein.type !== 'keyDown') return;
    if (ein.key === 'F11') { fenster.setFullScreen(!fenster.isFullScreen()); e.preventDefault(); }
    if (ein.key === 'F12' && !app.isPackaged) fenster.webContents.toggleDevTools();
  });
  // Links nach aussen im normalen Browser öffnen, nie im Spielfenster.
  fenster.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  fenster.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) e.preventDefault(); });
  fenster.webContents.on('did-finish-load', () => sende({}));
  fenster.loadURL('app://start/index.html');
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
ipcMain.on('update-installieren', () => autoUpdater.quitAndInstall(false, true));
ipcMain.on('update-pruefen', () => { if (app.isPackaged) autoUpdater.checkForUpdates().catch(() => {}); });

app.on('second-instance', () => { if (fenster) { if (fenster.isMinimized()) fenster.restore(); fenster.focus(); } });

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  protocol.handle('app', (anfrage) => {
    const { pathname } = new URL(anfrage.url);
    const datei = TEXTE[pathname] || path.normalize(path.join(SEITEN, decodeURIComponent(pathname)));
    if (!TEXTE[pathname] && !datei.startsWith(SEITEN + path.sep)) return new Response('verboten', { status: 403 });
    return net.fetch(pathToFileURL(datei).toString());
  });
  fensterOeffnen();
  updatesEinrichten();
});

app.on('window-all-closed', () => app.quit());
