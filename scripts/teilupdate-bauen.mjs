// Teil-Update bauen und gleich anwenden: node scripts/teilupdate-bauen.mjs <alter Ordner> <neuer Ordner> <Datei> <alte Version> <neue Version> <Ordner für die Probe>
// Endet mit Fehler, wenn die Probe nicht Byte für Byte die neue Version ergibt.
import { createRequire } from 'node:module';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
const { bauen, anwenden, liste } = createRequire(import.meta.url)('../app/teilupdate.js');
const [alt, neu, ziel, von, auf, probe] = process.argv.slice(2);
const summe = (f) => { const h = crypto.createHash('sha256'), d = fs.openSync(f, 'r'), b = Buffer.allocUnsafe(1 << 22); for (;;) { const n = fs.readSync(d, b, 0, b.length, null); if (!n) break; h.update(b.subarray(0, n)); } fs.closeSync(d); return h.digest('hex'); };
let t = Date.now(); const zeit = () => { const s = Math.round((Date.now() - t) / 1000); t = Date.now(); return s + ' s'; };
const groesse = bauen(alt, neu, ziel, von, auf, console.log); console.log(`TEILUPDATE ${von} auf ${auf}: ${(groesse / 1e6).toFixed(1)} MB, gebaut in ${zeit()}`);
fs.mkdirSync(probe, { recursive: true }); await anwenden(ziel, alt, probe, von, auf); console.log('angewendet in ' + zeit());
const a = liste(neu), b = liste(probe); if (a.join('\n') !== b.join('\n')) throw new Error('andere Dateien');
for (const f of a) if (summe(path.join(neu, f)) !== summe(path.join(probe, f))) throw new Error('anders: ' + f);
console.log(`Probe gleich, ${a.length} Dateien, ${zeit()}`);
fs.writeFileSync(ziel + '.json', JSON.stringify({ [von]: { groesse, sha256: summe(ziel) } })); console.log(fs.readFileSync(ziel + '.json', 'utf8'));
