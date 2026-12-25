// Selbsttest des Spiels unter Windows: node spiel.mjs "name|sekunden|teile|schalter|breite". Lädt die Teile der Version aus plan.json.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
const plan = JSON.parse(fs.readFileSync('pruefung/plan.json', 'utf8'));
const [name, sek, teile, schalter = '', breite = '960'] = process.argv[2].split('|');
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
  const j = path.join(dat, 'RuntimeInitializeOnLoads.json'), l = JSON.parse(fs.readFileSync(j, 'utf8'));
  if (!l.root.some((x) => x.className === 'SpeicherBericht')) l.root.push({ assemblyName: 'Assembly-CSharp', nameSpace: '', className: 'SpeicherBericht', methodName: 'Start0', loadTypes: 0, isUnityClass: false });
  fs.writeFileSync(j, JSON.stringify(l)); bericht('Messfassung eingesetzt, Vorlage ' + JSON.stringify(l.root.find((x) => x.className !== 'SpeicherBericht')));
}
const roh = path.join(process.env.RUNNER_TEMP, 'bilder'); fs.mkdirSync(roh);
const p = spawn(exe, ['-screen-fullscreen', '0', '-screen-width', breite, '-screen-height', String(Math.round(breite * 9 / 16)), ...(teile === 'start' ? [] : ['-nexusSpiel', roh, '-nexusNur', teile, '-nexusKurz']), ...schalter.split(' ').filter(Boolean), '-logFile', path.join(aus, 'log.txt')], { stdio: 'ignore' });
let hoch = 0, ende = null; p.on('exit', (c) => { ende = c; });
const t0 = Date.now();
while (ende === null && Date.now() - t0 < sek * 1000) {
  await new Promise((ok) => setTimeout(ok, 5000));
  const m = Number((spawnSync('powershell', ['-NoProfile', '-Command', `(Get-Process -Id ${p.pid} -ErrorAction SilentlyContinue).PeakWorkingSet64`], { encoding: 'utf8' }).stdout || '').trim()); if (m > hoch) hoch = m;
  if (teile === 'start' || name.startsWith('speicher')) bericht(spawnSync('powershell', ['-NoProfile', '-Command', `$p = Get-Process -Id ${p.pid} -ErrorAction SilentlyContinue; "belegt $([math]::Round($p.WorkingSet64/1MB)) privat $([math]::Round($p.PrivateMemorySize64/1MB)) MB"`], { encoding: 'utf8' }).stdout.trim());
}
if (ende === null) { bericht('Zeit um, beendet'); p.kill(); await new Promise((ok) => setTimeout(ok, 5000)); }
const log = fs.readFileSync(path.join(aus, 'log.txt'), 'utf8').split('\n');
bericht(`${name}: Endcode ${ende}, ${Math.round((Date.now() - t0) / 1000)} s, Speicher höchstens ${(hoch / 2 ** 30).toFixed(1)} GB, Ausnahmen ${log.filter((z) => z.includes('Exception')).length}, OK ${log.filter((z) => z.includes('OK  ')).length}`);
for (const z of log.filter((z) => /ENDE|FEHLER|Exception|Renderer:/.test(z)).slice(0, 30)) bericht(z.trim().slice(0, 220));
spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', 'pruefung/klein.ps1', roh, aus], { stdio: 'inherit' });
