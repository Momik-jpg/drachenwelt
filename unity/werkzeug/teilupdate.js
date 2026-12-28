// Teil-Updates: Eine neue Spielversion besteht zum grössten Teil aus denselben Daten wie die alte. Diese Datei beschreibt den Unterschied als
// Liste von Stücken: "aus der alten Version kopieren" oder "neu, gepackt in dieser Datei". So lädt die App oft nur ein paar hundert MB statt 4,2 GB.
// bauen() läuft beim Veröffentlichen (scripts/teilupdate-bauen.mjs), anwenden() in der App. Ohne Electron, damit es sich einzeln prüfen lässt.
// Aufbau der Datei: 9 Byte Kennung, 4 Byte Länge des Verzeichnisses (LE), Verzeichnis (JSON, gepackt), danach die neuen Stücke.
const path = require('node:path');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { promisify } = require('node:util');

const KENNUNG = Buffer.from('DFTEIL01\n');
const BLOCK = 4 << 20;                       // so viel liegt beim Kopieren höchstens auf einmal im Speicher
const auspacken = promisify(zlib.inflateRaw), entgzip = promisify(zlib.gunzip);

function liste(ordner) {
  const aus = [];
  const geh = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const r = rel ? rel + '/' + e.name : e.name; if (e.isDirectory()) geh(path.join(d, e.name), r); else if (e.isFile()) aus.push(r); } };
  geh(ordner, ''); return aus.sort();
}

// Schneidet eine Datei dort, wo der Inhalt es vorgibt. Kommt vorne etwas dazu, bleiben die Schnitte dahinter an denselben Stellen
const KLEIN = 1 << 13, GROSS = 1 << 18, MASKE = 0x7fff << 16;   // im Mittel rund 40 kB
const RAD = (() => { let z = 123456789; return Uint32Array.from({ length: 256 }, () => { z ^= z << 13; z ^= z >>> 17; z ^= z << 5; return z >>> 0; }); })();
function* stuecke(datei) {
  const h = fs.openSync(datei, 'r'), ganz = fs.fstatSync(h).size, buf = Buffer.allocUnsafe(1 << 25); let voll = 0, los = 0, ab = 0;
  try {
    while (los < ganz || voll > 0) {
      while (voll < buf.length && los < ganz) { const n = fs.readSync(h, buf, voll, Math.min(buf.length - voll, ganz - los), los); if (!n) throw new Error('Datei zu kurz: ' + datei); voll += n; los += n; }
      let p = 0;
      while (p < voll) {
        const ende = Math.min(p + GROSS, voll); if (voll - p < GROSS && los < ganz) break;
        let q = Math.min(p + KLEIN, ende), w = 0; while (q < ende) { w = ((w << 1) + RAD[buf[q++]]) | 0; if ((w & MASKE) === 0) break; }
        yield { ab, b: buf.subarray(p, q) }; ab += q - p; p = q;
      }
      buf.copy(buf, 0, p, voll); voll -= p;
    }
  } finally { fs.closeSync(h); }
}

const kurz = (b) => crypto.createHash('sha256').update(b).digest('latin1').slice(0, 20);
// Fingerabdruck eines Ordners: Prüfsummen aller Stücke. Damit lässt sich ein Unterschied bauen, ohne dass die alte Version daliegt.
function abdruck(ordner, ziel) {
  const alt = liste(ordner), dateien = [], teile = [], gesehen = new Set();
  alt.forEach((f, i) => { let g = 0; for (const s of stuecke(path.join(ordner, f))) { const k = kurz(s.b); g += s.b.length; if (gesehen.has(k)) continue; gesehen.add(k); const z = Buffer.alloc(34); z.write(k, 0, 'latin1'); z.writeUInt16LE(i, 20); z.writeUIntLE(s.ab, 22, 6); z.writeUInt32LE(s.b.length, 28); teile.push(z.subarray(0, 32)); } dateien.push({ name: f, groesse: g }); });
  const kopf = Buffer.from(JSON.stringify(dateien)), lang = Buffer.alloc(4); lang.writeUInt32LE(kopf.length); fs.writeFileSync(ziel, Buffer.concat([lang, kopf, ...teile])); return teile.length;
}
function abdruckLesen(datei) {
  const b = fs.readFileSync(datei), n = b.readUInt32LE(0), dateien = JSON.parse(b.subarray(4, 4 + n)), wo = new Map(); if ((b.length - 4 - n) % 32) throw new Error('Abdruck beschädigt');
  for (let p = 4 + n; p < b.length; p += 32) wo.set(b.latin1Slice(p, p + 20), [b.readUInt16LE(p + 20), b.readUIntLE(p + 22, 6), b.readUInt32LE(p + 28)]);
  return { dateien, wo };
}

function bauen(altOrdner, neuOrdner, ziel, von, auf, melde = () => {}) {
  const { dateien: alt, wo } = abdruckLesen(altOrdner);   // hier: Datei mit dem Abdruck statt des Ordners
  const daten = ziel + '.daten', h = fs.openSync(daten, 'w'); let platz = 0; const dateien = [];
  for (const f of liste(neuOrdner)) {
    const teile = [], hash = crypto.createHash('sha256'); let groesse = 0, neu = 0, offen = [], offenLang = 0;
    const raus = () => { if (!offenLang) return; const roh = Buffer.concat(offen), p = zlib.deflateRawSync(roh, { level: 9 }); fs.writeSync(h, p); teile.push([-1, platz, roh.length, p.length]); platz += p.length; neu += roh.length; offen = []; offenLang = 0; };
    for (const s of stuecke(path.join(neuOrdner, f))) {
      hash.update(s.b); groesse += s.b.length; const a = wo.get(kurz(s.b));
      if (!a) { offen.push(Buffer.from(s.b)); offenLang += s.b.length; if (offenLang >= BLOCK) raus(); continue; }
      raus(); const l = teile[teile.length - 1];
      if (l && l[0] === a[0] && l[1] + l[2] === a[1]) l[2] += a[2]; else teile.push([...a]);
    }
    raus(); dateien.push({ name: f, groesse, sha256: hash.digest('hex'), teile }); if (groesse > 2e7) melde(`${f}: ${Math.round(groesse / 1e6)} MB, neu ${Math.round(neu / 1e6)} MB, ${teile.length} Teile`);
  }
  fs.closeSync(h);
  const kopf = zlib.gzipSync(JSON.stringify({ von, auf, alt, dateien }), { level: 9 }), lang = Buffer.alloc(4); lang.writeUInt32LE(kopf.length);
  const z = fs.openSync(ziel, 'w'); for (const b of [KENNUNG, lang, kopf]) fs.writeSync(z, b);
  const q = fs.openSync(daten, 'r'), buf = Buffer.allocUnsafe(BLOCK); for (;;) { const n = fs.readSync(q, buf, 0, BLOCK, null); if (!n) break; fs.writeSync(z, buf, 0, n); }
  fs.closeSync(q); fs.closeSync(z); fs.rmSync(daten); return fs.statSync(ziel).size;
}

// Namen aus dem Verzeichnis dürfen nur in den eigenen Ordner zeigen
function sicher(ordner, name) {
  const p = path.resolve(ordner, name); if (typeof name !== 'string' || !name || path.isAbsolute(name) || !p.startsWith(path.resolve(ordner) + path.sep)) throw new Error('Ungültiger Dateiname im Teil-Update');
  return p;
}

async function lesen(h, buf, lang, ab) { let n = 0; while (n < lang) { const { bytesRead } = await h.read(buf, n, lang - n, ab + n); if (!bytesRead) throw new Error('Datei zu kurz'); n += bytesRead; } }

// Baut in zielOrdner die neue Version aus der alten und der Update-Datei. Jede Datei wird mit ihrer Prüfsumme verglichen; stimmt etwas nicht, bricht es ab.
async function anwenden(datei, altOrdner, zielOrdner, von, auf, fortschritt = () => {}) {
  const u = await fsp.open(datei, 'r'), offen = new Map();
  try {
    const anfang = Buffer.alloc(KENNUNG.length + 4); await lesen(u, anfang, anfang.length, 0); if (!anfang.subarray(0, KENNUNG.length).equals(KENNUNG)) throw new Error('Unbekanntes Teil-Update');
    const lang = anfang.readUInt32LE(KENNUNG.length), roh = Buffer.alloc(lang); await lesen(u, roh, lang, anfang.length); const v = JSON.parse(await entgzip(roh)), basis = anfang.length + lang;
    if (v.von !== von || v.auf !== auf) throw new Error(`Teil-Update passt nicht: ${v.von} auf ${v.auf}`);
    for (const a of v.alt) { const s = await fsp.stat(sicher(altOrdner, a.name)); if (s.size !== a.groesse) throw new Error('Alte Datei verändert: ' + a.name); }
    const quelle = async (i) => { let h = offen.get(i); if (!h) offen.set(i, h = await fsp.open(sicher(altOrdner, v.alt[i].name), 'r')); return h; };
    const ganz = v.dateien.reduce((s, d) => s + d.groesse, 0), buf = Buffer.allocUnsafe(BLOCK); let fertig = 0;
    for (const d of v.dateien) {
      const p = sicher(zielOrdner, d.name); await fsp.mkdir(path.dirname(p), { recursive: true }); const h = await fsp.open(p, 'w'), hash = crypto.createHash('sha256'); let g = 0;
      const schreib = async (b) => { hash.update(b); let n = 0; while (n < b.length) n += (await h.write(b, n, b.length - n)).bytesWritten; g += b.length; fertig += b.length; fortschritt(fertig, ganz); };
      try {
        // kurze Kopien sammeln, sonst kostet jede einen eigenen Schreibvorgang
        let im = 0; const leeren = async () => { if (im) { await schreib(buf.subarray(0, im)); im = 0; } };
        for (const [q, ab, l, gepackt] of d.teile) {
          if (q < 0) { await leeren(); const b = Buffer.allocUnsafe(gepackt); await lesen(u, b, gepackt, basis + ab); const r = await auspacken(b, { maxOutputLength: BLOCK * 2 }); if (r.length !== l) throw new Error('Stück beschädigt'); await schreib(r); continue; }
          const s = await quelle(q); let n = 0; while (n < l) { const k = Math.min(BLOCK - im, l - n); await lesen(s, im ? buf.subarray(im) : buf, k, ab + n); im += k; n += k; if (im === BLOCK) await leeren(); }
        }
        await leeren();
      } finally { await h.close(); }
      if (g !== d.groesse || hash.digest('hex') !== d.sha256) throw new Error('Prüfsumme falsch: ' + d.name);
    }
    return v.dateien.length;
  } finally { await u.close(); for (const h of offen.values()) await h.close(); }
}

module.exports = { abdruck, abdruckLesen, bauen, anwenden, liste };
