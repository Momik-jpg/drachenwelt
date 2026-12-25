// Prüflauf unter Windows: 0.5.2 installieren, das Update auf den neuen Bau selbst laden lassen, dann das echte Spiel laden und starten.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';

const ALT = '0.5.2', NEU = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
const AUS = path.resolve('ergebnis'); fs.mkdirSync(AUS, { recursive: true });
const warte = (s) => new Promise((ok) => setTimeout(ok, s * 1000));
const zeile = (...t) => { const s = new Date().toISOString().slice(11, 19) + ' ' + t.join(' '); console.log(s); fs.appendFileSync(path.join(AUS, 'bericht.txt'), s + '\n'); };
const ps = (c) => (spawnSync('powershell', ['-NoProfile', '-Command', c], { encoding: 'utf8' }).stdout || '').trim();
const bild = (n) => zeile((spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'pruefung/bild.ps1', path.join(AUS, n + '.jpg')], { encoding: 'utf8' }).stdout || 'kein Bild').trim());
let fehler = 0;
const pruefe = (was, gut, mehr = '') => { zeile(gut ? 'GUT   ' : 'FEHLER', was, mehr); if (!gut) fehler++; };
async function bis(sek, fn, schritt = 2) { const ende = Date.now() + sek * 1000; for (;;) { const w = await fn(); if (w) return w; if (Date.now() > ende) return null; await warte(schritt); } }

const lokal = process.env.LOCALAPPDATA, roaming = process.env.APPDATA;
const ort = () => ['Drachenflug', 'drachenflug'].map((n) => path.join(lokal, 'Programs', n)).find((p) => fs.existsSync(path.join(p, 'Drachenflug.exe')));
const version = (exe) => ps(`(Get-Item '${exe}').VersionInfo.ProductVersion`);
const laeuft = (name) => Number(ps(`@(Get-Process -Name '${name}' -ErrorAction SilentlyContinue).Count`)) || 0;

// 1. alte App installieren
const setup = path.resolve(`Drachenflug-Setup-${ALT}.exe`);
const r = await fetch(`https://github.com/Momik-jpg/drachenwelt/releases/download/v${ALT}/Drachenflug-Setup-${ALT}.exe`);
fs.writeFileSync(setup, Buffer.from(await r.arrayBuffer()));
spawnSync(setup, ['/S'], { stdio: 'ignore' });
await bis(90, () => ort());
const ordner = ort(); pruefe('alte App installiert', !!ordner, ordner || '');
if (!ordner) process.exit(1);
const exe = path.join(ordner, 'Drachenflug.exe'); zeile('Version vorher', version(exe));

// 2. Update-Quelle auf den eigenen Bau zeigen lassen (nur hier, statt GitHub)
const server = http.createServer((q, a) => {
  const datei = path.join('dist', path.basename(decodeURIComponent(new URL(q.url, 'http://x').pathname)));
  zeile('Abruf', q.method, q.url, q.headers.range ? 'Teil' : '');
  if (!fs.existsSync(datei)) { a.writeHead(404); a.end(); return; }
  const g = fs.statSync(datei).size, m = /^bytes=(\d+)-(\d*)$/.exec(q.headers.range || '');
  if (m) { const von = +m[1], z = m[2] ? +m[2] : g - 1; a.writeHead(206, { 'content-length': z - von + 1, 'content-range': `bytes ${von}-${z}/${g}` }); fs.createReadStream(datei, { start: von, end: z }).pipe(a); } else { a.writeHead(200, { 'content-length': g }); fs.createReadStream(datei).pipe(a); }
}).listen(8123, '127.0.0.1');
const yml = path.join(ordner, 'resources', 'app-update.yml'); zeile('app-update.yml war:', fs.readFileSync(yml, 'utf8').replace(/\s+/g, ' '));
fs.writeFileSync(yml, 'provider: generic\nurl: http://127.0.0.1:8123\nupdaterCacheDirName: drachenflug-updater\n');

// 3. alte App starten, Update laden lassen, dann normal schliessen
spawn(exe, ['--remote-debugging-port=9222'], { stdio: 'ignore', detached: true }).unref();
const seite = () => bis(60, async () => { try { return (await (await fetch('http://127.0.0.1:9222/json')).json()).find((s) => s.type === 'page'); } catch { return null; } });
async function js(code) {
  const s = await seite(); if (!s) return null;
  return new Promise((ok) => {
    const w = new WebSocket(s.webSocketDebuggerUrl); const uhr = setTimeout(() => { ok(null); w.close(); }, 20000);
    w.onopen = () => w.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: code, awaitPromise: true, returnByValue: true } }));
    w.onmessage = (e) => { const d = JSON.parse(e.data); if (d.id === 1) { clearTimeout(uhr); ok(d.result?.result?.value ?? null); w.close(); } };
    w.onerror = () => { clearTimeout(uhr); ok(null); };
  });
}
const bereit = await bis(240, async () => { const s = JSON.parse(await js('drachenApp.stand().then(s=>JSON.stringify(s))') || '{}'); return s.zustand === 'bereit' && s; }, 5);
pruefe('alte App hat das Update geladen', !!bereit, JSON.stringify(bereit)); bild('1_alt');
const daten = ['Drachenflug', 'drachenflug'].map((n) => path.join(roaming, n)).find((p) => fs.existsSync(p)); zeile('Datenordner', daten);
fs.mkdirSync(path.join(daten, 'unity'), { recursive: true }); fs.writeFileSync(path.join(daten, 'unity', 'marke.txt'), 'bleibt');
ps("Get-Process -Name 'Drachenflug' | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { $_.CloseMainWindow() }");
const neuDa = await bis(180, () => version(exe).startsWith(NEU) && version(exe), 4);
pruefe('Update eingespielt', !!neuDa, version(exe)); await warte(15);
pruefe('Datenordner geblieben', fs.existsSync(path.join(daten, 'unity', 'marke.txt')));

// 4. neue App starten
spawn(exe, ['--remote-debugging-port=9222'], { stdio: 'ignore', detached: true }).unref();
const text = await bis(90, async () => { const t = await js('document.getElementById("los")?.textContent+" | "+document.getElementById("info")?.textContent+" | "+document.getElementById("app")?.textContent'); return t && /Spielversion/.test(t) && t; }, 3);
pruefe('neue Startseite kennt das Spiel', !!text, text || String(await js('document.body.innerText'))); bild('2_neu');
pruefe('richtige App-Version auf der Seite', (text || '').includes('App ' + NEU));

// 5. echtes Spiel laden und starten
await js('document.getElementById("los").click()');
let letzte = '';
const spielordner = path.join(daten, 'unity');
const da = await bis(45 * 60, async () => {
  const t = await js('document.getElementById("info").textContent'); if (t && t !== letzte) { letzte = t; if (!/[1-9] %/.test(t)) zeile('Anzeige:', t); }
  if (/Fehler/.test(t || '')) return 'fehler';
  return fs.existsSync(path.join(spielordner, 'installiert.json')) && 'da';
}, 10);
pruefe('Spiel geladen und entpackt', da === 'da', letzte);
if (da === 'da') {
  const im = () => ps("Get-CimInstance Win32_Process -Filter \"Name='Drachenflug.exe'\" | Where-Object { $_.ExecutablePath -like '*\\unity\\*' } | ForEach-Object { \"$($_.ProcessId) $([math]::Round($_.WorkingSetSize/1MB)) MB\" }");
  pruefe('Spiel läuft', !!(await bis(60, im)), im());
  for (let i = 1; i <= 8; i++) { await warte(45); zeile('Spiel', im() || 'NICHT MEHR DA'); bild('3_spiel_' + i); if (i === 3) { ps("$w = New-Object -ComObject WScript.Shell; $w.SendKeys('{ENTER}')"); } }
  pruefe('Spiel läuft nach 6 Minuten noch', !!im(), im());
  pruefe('Startseite ist versteckt', !(await js('document.visibilityState==="visible"')));
  const p = im().split(' ')[0]; if (p) ps(`Stop-Process -Id ${p} -Force`); await warte(10); bild('4_zurueck');
  pruefe('App ist nach dem Spiel wieder da', (await js('document.visibilityState')) === 'visible', String(await js('document.getElementById("info").textContent')));
}
for (const f of fs.globSync(path.join(process.env.USERPROFILE, 'AppData/LocalLow/*/*/Player*.log'))) fs.copyFileSync(f, path.join(AUS, path.basename(f)));
for (const f of fs.globSync(path.join(roaming, '*/logs/*.log'))) fs.copyFileSync(f, path.join(AUS, 'app_' + path.basename(f)));
zeile('Ende, Fehler:', fehler); server.close(); process.exit(fehler ? 1 : 0);
