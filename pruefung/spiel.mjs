// Selbsttest des Spiels unter Windows: node spiel.mjs "name|sekunden|teile|schalter|breite". Lädt die Teile der Version aus plan.json.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
const plan = JSON.parse(fs.readFileSync('pruefung/plan.json', 'utf8'));
const [name, sek, teile, schalter = '', mass = '960'] = process.argv[2].split('|');
const [breite, zeilen = String(Math.round(mass * 9 / 16))] = mass.split('x');   // 1920 oder 1920x804
const aus = path.resolve('ergebnis', name); fs.mkdirSync(aus, { recursive: true });
const bericht = (t) => { const z = new Date().toISOString().slice(11, 19) + ' ' + t; console.log(z); fs.appendFileSync(path.join(aus, 'bericht.txt'), z + '\n'); };
const ort = path.join(process.env.RUNNER_TEMP, 'spiel'), zip = ort + '.zip'; fs.mkdirSync(ort, { recursive: true });
const hash = crypto.createHash('sha256'), datei = fs.openSync(zip, 'w');
for (let i = 1; i <= plan.anzahl; i++) {
  const r = await fetch(`https://github.com/Momik-jpg/drachenwelt/releases/download/unity-v${plan.version}/Drachenflug-Unity-${plan.version}.zip.${String(i).padStart(3, '0')}`);
  if (!r.ok) throw new Error('Laden ' + r.status);
  for await (const b of r.body) { hash.update(b); fs.writeSync(datei, b); }
}
fs.closeSync(datei); const gut = hash.digest('hex') === plan.sha256; bericht('Prüfsumme ' + (gut ? 'gut' : 'FALSCH')); if (!gut) process.exit(1);
spawnSync('C:\\Windows\\System32\\tar.exe', ['-xf', zip, '-C', ort], { stdio: 'inherit' }); fs.rmSync(zip);
const exe = fs.globSync(path.join(ort, '**/Drachenflug.exe'))[0]; bericht('entpackt ' + exe);
if (fs.existsSync('pruefung/Assembly-CSharp.dll')) {   // Messfassung der Skripte einsetzen
  const dat = path.join(path.dirname(exe), 'Drachenflug_Data'); fs.copyFileSync('pruefung/Assembly-CSharp.dll', path.join(dat, 'Managed', 'Assembly-CSharp.dll'));
  for (const f of ['pruef.bund', 'UnityEngine.AssetBundleModule.dll']) { const z = path.join(dat, 'Managed', f); if (fs.existsSync('pruefung/' + f) && !fs.existsSync(z)) { fs.copyFileSync('pruefung/' + f, z); bericht('dazu ' + f); } }
  const j = path.join(dat, 'RuntimeInitializeOnLoads.json'), l = JSON.parse(fs.readFileSync(j, 'utf8'));
  if (!l.root.some((x) => x.className === 'SpeicherBericht')) l.root.push({ assemblyName: 'Assembly-CSharp', nameSpace: '', className: 'SpeicherBericht', methodName: 'Start0', loadTypes: 0, isUnityClass: false });
  fs.writeFileSync(j, JSON.stringify(l)); bericht('Messfassung eingesetzt, Vorlage ' + JSON.stringify(l.root.find((x) => x.className !== 'SpeicherBericht')));
}
const roh = path.join(process.env.RUNNER_TEMP, 'bilder'); fs.mkdirSync(roh);
if (teile === 'ladezeit') {   // zwei Fassungen der Skripte im Wechsel auf demselben Rechner. schalter: Karte
  const ziel = path.join(path.dirname(exe), 'Drachenflug_Data', 'Managed', 'Assembly-CSharp.dll'), werte = { alt: [], neu: [] }, warte = (x) => new Promise((ok) => setTimeout(ok, x * 1000));
  for (const [i, f] of ['neu', 'alt', 'neu', 'neu', 'alt', 'alt', 'neu'].entries()) {   // der erste Lauf wärmt nur die Platte vor
    fs.copyFileSync(`pruefung/${f}.dll_`, ziel); const lg = path.join(aus, `l${i}_${f}.txt`), p = spawn(exe, ['-screen-fullscreen', '0', '-screen-width', '640', '-screen-height', '360', '-nexusKarte', schalter, '-logFile', lg], { stdio: 'ignore' }); let m = null;
    for (let k = 0; k < 180 && !m; k++) { await warte(1); m = fs.existsSync(lg) && fs.readFileSync(lg, 'utf8').match(/Karte da, seit dem Klick ([\d.]+) s/); }
    p.kill(); await warte(4); const teil = [...fs.readFileSync(lg, 'utf8').matchAll(/\+\s+(\d+) ms\s+(Dateien gelesen|Szene aufgestellt|Ozean|Wald: einordnen)$/gm)].map((x) => x[2] + ' ' + x[1]).join(', ');
    bericht(`Lauf ${i} ${f}: ${m ? m[1] : 'keine Karte'} s | ${teil}`); if (i && m) werte[f].push(Number(m[1]));
  }
  for (const f in werte) bericht(`LADEZEIT ${schalter} ${f}: Mitte ${werte[f].sort((x, y) => x - y)[1]} s aus ${werte[f].join(', ')}`); process.exit(0);
}
if (teile === 'huelle') {   // die echte App: hat die alte Spielversion, bekommt eine neue angeboten (pruefung/stand.json) und soll nur das Teil-Update laden. schalter: neue Version
  const daten = path.join(process.env.APPDATA, 'Drachenflug'), u = path.join(daten, 'unity'), warte = (x) => new Promise((ok) => setTimeout(ok, x * 1000)); let schlecht = 0; const P = (n, ok, m = '') => { bericht(`${ok ? 'OK ' : 'FEHLER'} ${n} ${m}`); if (!ok) schlecht++; };
  fs.mkdirSync(u, { recursive: true }); const alt = path.join(u, plan.version); fs.cpSync(ort, alt, { recursive: true }); fs.rmSync(ort, { recursive: true }); fs.writeFileSync(path.join(u, 'installiert.json'), JSON.stringify({ version: plan.version }));
  const js0 = fs.readFileSync('app/unity.js', 'utf8'), js1 = js0.replace('/unity-build/unity/stand.json', '/pruefung-spiel/pruefung/stand.json'); if (js0 === js1) throw new Error('Adresse nicht gefunden'); fs.writeFileSync('app/unity.js', js1);
  const sh = (c) => { const r = spawnSync(c, { shell: true, encoding: 'utf8', maxBuffer: 1e8 }); if (r.status) bericht(c + ': ' + (r.stdout + r.stderr).slice(-1500)); return r.status === 0; };
  P('App gebaut', sh('npm ci --no-audit --no-fund') && sh('npx electron-builder --win dir --publish never')); const huelle = path.resolve('dist/win-unpacked/Drachenflug.exe'); if (!fs.existsSync(huelle)) process.exit(1);
  spawn(huelle, ['--remote-debugging-port=9222'], { stdio: 'ignore', detached: true }).unref();
  const js = async (code) => { try { const t = (await (await fetch('http://127.0.0.1:9222/json')).json()).find((x) => x.type === 'page'); return await new Promise((ok) => { const w = new WebSocket(t.webSocketDebuggerUrl), uhr = setTimeout(() => { w.close(); ok(null); }, 15000); w.onopen = () => w.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: code, returnByValue: true } })); w.onmessage = (e) => { clearTimeout(uhr); ok(JSON.parse(e.data).result?.result?.value ?? null); w.close(); }; w.onerror = () => { clearTimeout(uhr); ok(null); }; }); } catch { return null; } };
  const info = () => js('document.getElementById("info").textContent'), foto = (n) => spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'pruefung/bild.ps1', path.join(aus, n + '.jpg')]);
  let t = null; for (let i = 0; i < 40 && !/Neu:/.test(t || ''); i++) { await warte(2); t = await info(); } P('bietet das kleine Update an', new RegExp('Neu: Spielversion ' + schalter.replaceAll('.', '\\.') + ', [\\d,]+ [MG]B').test(t || ''), t); foto('1_angebot');
  await js('document.getElementById("los").click()'); const t0 = Date.now(); let letzte = '', bildDa = false, da = false;
  while (Date.now() - t0 < 20 * 60000) { await warte(1); t = await info(); if (t && t.replace(/\d+/g, '') !== letzte) { letzte = t.replace(/\d+/g, ''); bericht('Anzeige: ' + t); } if (!bildDa && /Setze .* [3-9]\d %/.test(t || '')) { bildDa = true; foto('2_zusammensetzen'); } try { if (JSON.parse(fs.readFileSync(path.join(u, 'installiert.json'), 'utf8')).version === schalter) { da = true; break; } } catch { } if (/Fehler/.test(t || '')) break; }
  P('neue Version da', da, Math.round((Date.now() - t0) / 1000) + ' s'); P('Ordner aufgeräumt', fs.readdirSync(u).sort().join() === [schalter, 'installiert.json'].sort().join(), fs.readdirSync(u).join());
  const lg = path.join(daten, 'logs', 'main.log'); const l = fs.existsSync(lg) ? fs.readFileSync(lg, 'utf8') : ''; for (const q of l.split('\n').slice(-12)) if (q.trim()) bericht('Protokoll ' + q.trim()); P('über das Teil-Update', /Teil-Update .* Dateien/.test(l) && !/ging nicht/.test(l));
  await warte(60); const im = spawnSync('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='Drachenflug.exe'\" | Where-Object { $_.ExecutablePath -like '*\\unity\\*' } | ForEach-Object { $_.ExecutablePath }"], { encoding: 'utf8' }).stdout.trim(); P('Spiel läuft', im.includes(schalter), im); foto('3_spiel');
  process.exit(schlecht ? 1 : 0);
}
if (teile === 'vergleich') {   // wie viel müsste ein Update laden, wenn es nur geänderte Stücke holt? schalter: alte Version,Teile
  const [alt, zahl] = schalter.split(','), ortAlt = path.join(process.env.RUNNER_TEMP, 'alt'), zipAlt = ortAlt + '.zip'; fs.mkdirSync(ortAlt, { recursive: true }); const d2 = fs.openSync(zipAlt, 'w');
  for (let i = 1; i <= Number(zahl); i++) { const hole = async (u) => { for (let v = 0; ; v++) try { return await fetch(u); } catch (e) { if (v > 4) throw e; await new Promise((ok) => setTimeout(ok, 2000)); } }; const r = await hole(`https://github.com/Momik-jpg/drachenwelt/releases/download/unity-v${alt}/Drachenflug-Unity-${alt}.zip.${String(i).padStart(3, '0')}`); if (!r.ok) throw new Error('Laden ' + r.status); for await (const b of r.body) fs.writeSync(d2, b); }
  fs.closeSync(d2); spawnSync('C:\\Windows\\System32\\tar.exe', ['-xf', zipAlt, '-C', ortAlt], { stdio: 'inherit' }); fs.rmSync(zipAlt);
  if (schalter.includes('bauen')) { const b = spawnSync('node', ['scripts/teilupdate-bauen.mjs', ortAlt, ort, path.join(aus, 'x.teil'), alt, plan.version, path.join(process.env.RUNNER_TEMP, 'probe')], { encoding: 'utf8', maxBuffer: 1e8 }); for (const q of (b.stdout + b.stderr).split('\n')) if (q.trim()) bericht(q); fs.rmSync(path.join(aus, 'x.teil'), { force: true }); process.exit(b.status ?? 1); }
  const zlib = await import('node:zlib'); let z = 123456789; const gear = new Uint32Array(256).map(() => { z ^= z << 13; z ^= z >>> 17; z ^= z << 5; return z >>> 0; });
  const MIN = 1 << 17, MAX = 1 << 21, MASKE = ((1 << 19) - 1) << 12;   // im Mittel rund 0,6 MB
  const stuecke = function* (f) {
    const h = fs.openSync(f, 'r'), g = fs.fstatSync(h).size, buf = Buffer.allocUnsafe(1 << 26); let voll = 0, los = 0;
    while (los < g || voll > 0) {
      if (voll < buf.length && los < g) { const n = fs.readSync(h, buf, voll, Math.min(buf.length - voll, g - los), los); voll += n; los += n; }
      let p = 0; while (p < voll) { const ende = Math.min(p + MAX, voll); if (ende === voll && los < g) break; let q = Math.min(p + MIN, ende), w = 0; while (q < ende) { w = ((w << 1) + gear[buf[q++]]) | 0; if ((w & MASKE) === 0) break; } yield buf.subarray(p, q); p = q; }
      buf.copy(buf, 0, p, voll); voll -= p;
    } fs.closeSync(h);
  };
  const liste = (o) => fs.readdirSync(o, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath ?? e.path, e.name)), id = (b) => crypto.createHash('sha1').update(b).digest('base64');
  const da = new Set(); let t0 = Date.now(); for (const f of liste(ortAlt)) for (const b of stuecke(f)) da.add(id(b)); bericht(`alt ${alt}: ${da.size} Stücke, ${Math.round((Date.now() - t0) / 1000)} s`);
  let ges = 0, neu = 0, gepackt = 0; for (const f of liste(ort)) { let n = 0, g = 0; for (const b of stuecke(f)) { g += b.length; const k = id(b); if (da.has(k)) continue; da.add(k); n += b.length; gepackt += zlib.deflateRawSync(b, { level: 1 }).length; } ges += g; neu += n; if (g > 2e7) bericht(`${path.basename(f)}: ${(g / 1e6).toFixed(0)} MB, davon neu ${(n / 1e6).toFixed(0)} MB`); }
  bericht(`VERGLEICH ${alt} auf ${plan.version}: ${(ges / 1e6).toFixed(0)} MB, neu ${(neu / 1e6).toFixed(0)} MB, gepackt ${(gepackt / 1e6).toFixed(0)} MB, ${Math.round((Date.now() - t0) / 1000)} s`); process.exit(0);
}
if (teile === 'zeile') {   // die Messzeile für Spieler genau so ausführen, nur kleiner und ohne die langen Teile
  const ad = path.join(process.env.RUNNER_TEMP, 'appdata'), z = path.join(ad, 'Drachenflug', 'unity'); fs.mkdirSync(z, { recursive: true }); fs.renameSync(ort, path.join(z, plan.version));
  const t = fs.readFileSync('pruefung/messen.ps1', 'utf8').replace('$a -logFile', '$a -nexusNurBild -screen-fullscreen 0 -screen-width 640 -screen-height 360 -logFile'); fs.writeFileSync('messen_test.ps1', t + '\nWrite-Host "ZWISCHENABLAGE"; Get-Clipboard\n');
  const r = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'messen_test.ps1'], { encoding: 'utf8', env: { ...process.env, APPDATA: ad } }); for (const q of (r.stdout + '\n' + r.stderr).split('\n')) if (q.trim()) bericht(q.trim().slice(0, 240)); bericht('zeile: Endcode ' + r.status); process.exit(0);
}
const ps = (...a) => (spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', ...a], { encoding: 'utf8' }).stdout || '').trim();
const stand = path.join(process.env.USERPROFILE, 'AppData', 'LocalLow', 'Momik', 'Drachenflug');
if (name.startsWith('alt')) { fs.mkdirSync(stand, { recursive: true }); fs.copyFileSync('pruefung/spielstand_alt.json', path.join(stand, 'spielstand.json')); bericht('alter Spielstand eingesetzt'); }
if (/^vier/.test(name)) bericht('Bildschirm 4K ' + ps('-Command', 'Set-DisplayResolution -Width 3840 -Height 2160 -Force; Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Screen]::PrimaryScreen.Bounds.ToString()'));
if (/^(vk|blick)/.test(name)) bericht('Bildschirm ' + ps('-Command', 'Set-DisplayResolution -Width 1920 -Height 1080 -Force; Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.Screen]::PrimaryScreen.Bounds.ToString()'));   // sonst kürzt Windows das Fenster auf 1024x768
// normaler Start: Auswahl ansehen, mit Enter ins Spiel, jede Minute ein Bild vom Bildschirm, Pausenmenü, am Schluss Spielstand mitnehmen
const plan2 = teile === 'start' ? [[45, '', 'auswahl'], [50, '{ENTER}', ''], [140, '', 'spiel1'], [200, 'w', 'spiel2'], [230, '{ESC}', ''], [240, '', 'pause'], [250, '{ESC}', ''], [300, '', 'spiel3']] : [];
const p = spawn(exe, ['-screen-fullscreen', '0', '-screen-width', breite, '-screen-height', zeilen, ...(teile === 'start' ? [] : teile === 'mess' ? ['-nexusMess', roh] : ['-nexusSpiel', roh, '-nexusNur', teile, '-nexusKurz']), ...schalter.split(' ').filter(Boolean), '-logFile', path.join(aus, 'log.txt')], { stdio: 'ignore' });
let hoch = 0, ende = null; p.on('exit', (c) => { ende = c; });
const t0 = Date.now();
while (ende === null && Date.now() - t0 < sek * 1000) {
  await new Promise((ok) => setTimeout(ok, 5000));
  while (plan2.length && Date.now() - t0 > plan2[0][0] * 1000) { const [, taste, bild] = plan2.shift(); ps('-File', 'pruefung/taste.ps1', ...(taste ? ['-taste', taste] : []), ...(bild ? ['-bild', path.join(aus, bild + '.jpg')] : [])); bericht(`Taste ${taste} Bild ${bild}`); }
  const m = Number((spawnSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${p.pid} -ErrorAction SilentlyContinue).PeakWorkingSet64`], { encoding: 'utf8' }).stdout || '').trim()); if (m > hoch) hoch = m;
  if (teile === 'start' || name.startsWith('speicher')) bericht(spawnSync('powershell', ['-NoProfile', '-Command', `$p = Get-Process -Id ${p.pid} -ErrorAction SilentlyContinue; "belegt $([math]::Round($p.WorkingSet64/1MB)) privat $([math]::Round($p.PrivateMemorySize64/1MB)) MB"`], { encoding: 'utf8' }).stdout.trim());
}
if (name === 'reise') {   // die Weltreise startet das Spiel zweimal neu: warten, bis der letzte Lauf fertig ist
  const z = path.join(roh, 'reise_fertig.txt'); while (!fs.existsSync(z) && Date.now() - t0 < sek * 1000) await new Promise((ok) => setTimeout(ok, 5000));
  await new Promise((ok) => setTimeout(ok, 20000)); bericht(fs.existsSync(z) ? 'Reise bis zum Schluss' : 'FEHLER Reise nicht zu Ende'); const v = path.join(roh, 'reise.txt'); if (fs.existsSync(v)) for (const q of fs.readFileSync(v, 'utf8').split('\n').filter(Boolean)) bericht('REISE ' + q);
}
if (ende === null) { bericht('Zeit um, beendet'); p.kill(); await new Promise((ok) => setTimeout(ok, 5000)); }
if (fs.existsSync(stand)) for (const d of fs.readdirSync(stand)) if (d.endsWith('.json')) fs.copyFileSync(path.join(stand, d), path.join(aus, 'nachher_' + d));
const log = fs.readFileSync(path.join(aus, 'log.txt'), 'utf8').split('\n');
bericht(`${name}: Endcode ${ende}, ${Math.round((Date.now() - t0) / 1000)} s, Speicher höchstens ${(hoch / 2 ** 30).toFixed(1)} GB, Ausnahmen ${log.filter((z) => z.includes('Exception')).length}, OK ${log.filter((z) => z.includes('OK  ')).length}`);
if (name.startsWith('ende')) for (let i = 2; i <= 8; i++) {   // nur das Beenden prüfen: denselben kurzen Teil noch siebenmal
  const lg = path.join(aus, `log${i}.txt`), c = await new Promise((ok) => { const q = spawn(exe, ['-screen-fullscreen', '0', '-screen-width', breite, '-screen-height', zeilen, '-nexusSpiel', roh, '-nexusNur', teile, '-nexusKurz', '-logFile', lg], { stdio: 'ignore' }); const zu = setTimeout(() => q.kill(), 400000); q.on('exit', (x) => { clearTimeout(zu); ok(x); }); });
  bericht(`Lauf ${i}: Ende ${c}, ${fs.readFileSync(lg, 'utf8').includes('Spieltest: ENDE') ? 'bis zum Schluss' : 'NICHT bis zum Schluss'}`); if (c) ende = c;
}
if (ende) {   // Absturz: Modul und Stelle stehen im Ereignisprotokoll von Windows
  await new Promise((ok) => setTimeout(ok, 8000));
  const e = ps('-Command', "Get-WinEvent -FilterHashtable @{LogName='Application'; ProviderName='Application Error','Windows Error Reporting'} -MaxEvents 4 -ErrorAction SilentlyContinue | ForEach-Object { $_.Message }");
  for (const z of e.split('\n').filter((z) => z.trim()).slice(0, 40)) bericht('ABSTURZ ' + z.trim().slice(0, 200));
}
for (const z of log.filter((z) => /NEXUS (Start|Mess):/.test(z)).slice(0, 200)) bericht(z.trim().slice(0, 200));
for (const z of log.filter((z) => /ENDE|FEHLER|Renderer:/.test(z)).slice(0, 30)) bericht(z.trim().slice(0, 220));
const gesehen = new Set(); for (let i = 0; i < log.length && gesehen.size < 6; i++) if (log[i].includes('Exception')) { const t = log.slice(i, i + 9).map((z) => z.trim().slice(0, 200)).join(' | '); if (!gesehen.has(t)) { gesehen.add(t); bericht(`Ausnahme ${gesehen.size}: ${t}`); } }   // jede Ausnahme einmal, mit Fundstelle
spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'pruefung/klein.ps1', roh, aus], { stdio: 'inherit' });
