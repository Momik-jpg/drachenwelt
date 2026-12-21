// Starter für die Unity-Version (volle Leistung): sucht die neueste Unity-Ausgabe in den GitHub-Releases
// (Tag unity-vX.Y.Z, Vorabversion, damit sie das App-Update nicht stört), lädt sie, entpackt sie und startet sie.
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

// Zuerst die kleine Zeigerdatei auf dem Zweig unity-build (kein API-Limit), sonst die Release-Liste der API.
async function neueste() {
  const roh = `https://raw.githubusercontent.com/${REPO}/unity-build/unity`;
  try {
    const [v, h] = await Promise.all(['version.txt', 'sha256.txt'].map(async (n) => {
      const r = await net.fetch(`${roh}/${n}?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(n + ' ' + r.status);
      return (await r.text()).trim();
    }));
    if (/^\d+\.\d+\.\d+$/.test(v)) {
      const url = `https://github.com/${REPO}/releases/download/unity-v${v}/Drachenflug-Unity-${v}.zip`;
      log.info('Unity-Version laut Zeiger', v);
      return { version: v, url, groesse: await groesse(v), sha256: /^[0-9a-f]{64}$/.test(h) ? h : '' };
    }
  } catch (e) { log.warn('Unity-Zeiger nicht lesbar', e.message); }
  const r = await net.fetch(`https://api.github.com/repos/${REPO}/releases?per_page=30`, { cache: 'no-store', headers: { Accept: 'application/vnd.github+json' } });
  if (!r.ok) throw new Error('GitHub antwortet ' + r.status);
  const liste = await r.json();
  log.info('Releases gefunden', Array.isArray(liste) ? liste.map((x) => x.tag_name).join(',') : typeof liste);
  for (const rel of Array.isArray(liste) ? liste : []) {
    if (!String(rel.tag_name).startsWith('unity-v') || rel.draft) continue;
    const zip = (rel.assets || []).find((a) => a.name.endsWith('.zip'));
    if (!zip) continue;
    return { version: rel.tag_name.slice(7), url: zip.browser_download_url, groesse: zip.size, sha256: (zip.digest || '').replace(/^sha256:/, '') };
  }
  return null;
}

// Grösse aus der API (nur für die Anzeige); scheitert sie, bleibt sie 0
async function groesse(v) {
  try {
    const r = await net.fetch(`https://api.github.com/repos/${REPO}/releases/tags/unity-v${v}`, { cache: 'no-store', headers: { Accept: 'application/vnd.github+json' } });
    if (!r.ok) return 0;
    const z = ((await r.json()).assets || []).find((a) => a.name.endsWith('.zip'));
    return z ? z.size : 0;
  } catch (_) { return 0; }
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

async function laden(neu, fortschritt) {
  fs.mkdirSync(ORDNER(), { recursive: true });
  const ziel = path.join(ORDNER(), `download-${neu.version}.zip`);
  const r = await net.fetch(neu.url);
  if (!r.ok) throw new Error('Download fehlgeschlagen: ' + r.status);
  const gesamt = Number(r.headers.get('content-length')) || neu.groesse || 0;
  const datei = fs.createWriteStream(ziel);
  const hash = crypto.createHash('sha256');
  let bytes = 0, letzte = 0;
  const leser = r.body.getReader();
  for (;;) {
    const { done, value } = await leser.read();
    if (done) break;
    hash.update(value); bytes += value.length;
    if (!datei.write(value)) await new Promise((ok) => datei.once('drain', ok));
    const jetzt = Date.now();
    if (jetzt - letzte > 250) { letzte = jetzt; fortschritt({ schritt: 'laden', prozent: gesamt ? Math.round(bytes / gesamt * 100) : 0, mb: Math.round(bytes / 1048576) }); }
  }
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
  if (process.platform !== 'win32') throw new Error('Die Unity-Version gibt es nur für Windows');
  let da = installiert(), neu = null;
  try { neu = await neueste(); } catch (e) { if (!da) throw e; }
  if (neu && (!da || da.version !== neu.version)) { await laden(neu, fortschritt); da = installiert(); }
  if (!da) throw new Error('Keine Unity-Version gefunden');
  const exe = finde(path.join(ORDNER(), da.version));
  if (!exe) throw new Error('Spieldatei fehlt, bitte neu herunterladen');
  fortschritt({ schritt: 'start' });
  const p = spawn(exe, [], { cwd: path.dirname(exe), detached: false, stdio: 'ignore' });
  p.on('error', (e) => { log.warn('Unity-Start', e); fenster.show(); fortschritt({ schritt: 'fehler', text: e.message }); });
  setTimeout(() => fenster.hide(), 1500);
  p.on('exit', (code) => { log.info('Unity beendet', code); fenster.show(); fortschritt({ schritt: 'beendet' }); });
}

module.exports = { stand, starten };
