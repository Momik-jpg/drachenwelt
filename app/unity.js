// Starter für das Unity-Spiel: sucht die neueste Ausgabe (Release unity-vX.Y.Z, Vorabversion, damit sie das App-Update nicht stört),
// lädt sie, entpackt sie und startet sie. Das Spiel ist grösser als GitHub je Datei erlaubt (2 GB): Es liegt in Teilen
// (….zip.001, .002) bereit, die beim Laden wieder zu einer Zip-Datei werden. Beschrieben in unity/stand.json auf dem Zweig unity-build.
const { app, net } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const log = require('electron-log/main');
const extract = require('extract-zip');

const REPO = 'Momik-jpg/drachenwelt';
const ORDNER = () => path.join(app.getPath('userData'), 'unity');
const EXE = 'Drachenflug.exe';

function installiert() {
  try { return JSON.parse(fs.readFileSync(path.join(ORDNER(), 'installiert.json'), 'utf8')); } catch (_) { return null; }
}

// Inhalt von stand.json prüfen und in Adressen übersetzen; null, wenn etwas nicht stimmt
function ausStand(z) {
  if (!z || !/^\d+\.\d+\.\d+$/.test(z.version) || !/^[0-9a-f]{64}$/.test(z.sha256) || !(z.teile >= 1 && z.teile <= 9)) return null;
  const basis = `https://github.com/${REPO}/releases/download/unity-v${z.version}/Drachenflug-Unity-${z.version}.zip`;
  return { version: z.version, urls: Array.from({ length: z.teile }, (_, i) => `${basis}.${String(i + 1).padStart(3, '0')}`), groesse: Number(z.groesse) || 0, entpackt: Number(z.entpackt) || 0, sha256: z.sha256 };
}

// Neueste Spielversion laut stand.json auf dem Zweig unity-build (kein API-Limit). Klappt das nicht, startet das installierte Spiel.
async function neueste() {
  const r = await net.fetch(`https://raw.githubusercontent.com/${REPO}/unity-build/unity/stand.json?t=${Date.now()}`, { cache: 'no-store' });
  if (!r.ok) throw new Error('stand.json ' + r.status);
  const s = ausStand(await r.json());
  if (!s) throw new Error('stand.json ist ungültig');
  log.info('Unity-Version laut Stand', s.version, s.urls.length, 'Teile');
  return s;
}

async function stand() {
  const da = installiert();
  let neu = null, fehler = null;
  try { neu = await neueste(); } catch (e) { fehler = e.message; log.warn('Unity-Suche', e); }
  return {
    installiert: da && da.version, neu: neu && neu.version, groesse: neu && neu.groesse,
    windows: process.platform === 'win32', fehler,
    aktuell: !!(da && (!neu || da.version === neu.version)),
  };
}

// Vor dem Laden: passt Zip plus entpacktes Spiel auf die Platte? Unbekannte Grössen werden nicht geprüft.
function platzPruefen(neu) {
  if (!neu.groesse || !neu.entpackt) return;
  let frei; try { const f = fs.statfsSync(ORDNER()); frei = f.bavail * f.bsize; } catch (_) { return; }
  const braucht = neu.groesse + neu.entpackt + 5e8;
  if (frei < braucht) throw new Error(`Zu wenig Platz: Das Update braucht ${(braucht / 1e9).toFixed(1)} GB, frei sind ${(frei / 1e9).toFixed(1)} GB`);
}

async function laden(neu, fortschritt) {
  fs.mkdirSync(ORDNER(), { recursive: true });
  const ziel = path.join(ORDNER(), `download-${neu.version}.zip`);
  const gesamt = neu.groesse || 0;
  platzPruefen(neu);
  const datei = fs.createWriteStream(ziel);
  let schreibfehler = null; datei.on('error', (e) => { schreibfehler = e; });
  const hash = crypto.createHash('sha256');
  let bytes = 0, letzte = 0;
  try {
    for (const url of neu.urls) {
      const r = await net.fetch(url);
      if (!r.ok) throw new Error('Download fehlgeschlagen: ' + r.status);
      const soll = gesamt || Number(r.headers.get('content-length')) || 0;
      const leser = r.body.getReader();
      for (;;) {
        const { done, value } = await leser.read();
        if (done) break;
        if (schreibfehler) throw schreibfehler;
        hash.update(value); bytes += value.length;
        if (!datei.write(value)) await new Promise((ok, err) => { const auf = () => { datei.off('error', ab); ok(); }, ab = (e) => { datei.off('drain', auf); err(e); }; datei.once('drain', auf); datei.once('error', ab); });
        const jetzt = Date.now();
        if (jetzt - letzte > 250) { letzte = jetzt; fortschritt({ schritt: 'laden', prozent: soll ? Math.min(100, Math.round(bytes / soll * 100)) : 0, mb: Math.round(bytes / 1048576) }); }
      }
    }
  } catch (e) { datei.destroy(); fs.rmSync(ziel, { force: true }); throw e; }
  await new Promise((ok, err) => datei.end((e) => (e ? err(e) : ok())));
  if (neu.sha256 && hash.digest('hex') !== neu.sha256) { fs.rmSync(ziel, { force: true }); throw new Error('Download beschädigt (Prüfsumme), bitte nochmal versuchen'); }
  fortschritt({ schritt: 'entpacken', prozent: 100 });
  const zielOrdner = path.join(ORDNER(), neu.version);
  fs.rmSync(zielOrdner, { recursive: true, force: true });
  await extract(ziel, { dir: zielOrdner });
  fs.rmSync(ziel, { force: true });
  // alte Versionen wegräumen
  const alt = installiert();
  if (alt && alt.version !== neu.version) fs.rmSync(path.join(ORDNER(), alt.version), { recursive: true, force: true });
  fs.writeFileSync(path.join(ORDNER(), 'installiert.json'), JSON.stringify({ version: neu.version, zeit: new Date().toISOString() }));
}

function finde(ordner) {
  if (fs.existsSync(path.join(ordner, EXE))) return path.join(ordner, EXE);
  for (const n of fs.readdirSync(ordner, { withFileTypes: true })) if (n.isDirectory()) { const p = path.join(ordner, n.name, EXE); if (fs.existsSync(p)) return p; }
  return null;
}

// Lädt bei Bedarf die neueste Version und startet sie. fenster wird versteckt, solange das Spiel läuft.
async function starten(fenster, fortschritt) {
  if (process.platform !== 'win32') throw new Error('Das Spiel gibt es nur für Windows');
  let da = installiert(), neu = null;
  try { neu = await neueste(); } catch (e) { if (!da) throw e; }
  if (neu && (!da || da.version !== neu.version)) { await laden(neu, fortschritt); da = installiert(); }
  if (!da) throw new Error('Keine Unity-Version gefunden');
  const exe = finde(path.join(ORDNER(), da.version));
  if (!exe) throw new Error('Spieldatei fehlt, bitte neu herunterladen');
  fortschritt({ schritt: 'start' });
  // Das Spiel kann um einen Neustart mit DirectX 11 oder 12 bitten (Grafikweg.cs): Es endet dann mit Code 211 oder 212.
  const weg = setTimeout(() => fenster.hide(), 1500);
  const los = (args) => {
    const p = spawn(exe, args, { cwd: path.dirname(exe), detached: false, stdio: 'ignore', env: { ...process.env, DRACHENFLUG_STARTER: '1' } });
    p.on('error', (e) => { log.warn('Unity-Start', e); clearTimeout(weg); fenster.show(); fortschritt({ schritt: 'fehler', text: e.message }); });
    p.on('exit', (code) => {
      log.info('Unity beendet', code);
      if (code === 211 || code === 212) return los([code === 212 ? '-force-d3d12' : '-force-d3d11', '-nexusWeg']);
      clearTimeout(weg); fenster.show(); fortschritt({ schritt: 'beendet' });
    });
  };
  los([]);
}

module.exports = { stand, starten, ausStand, laden, neueste };
