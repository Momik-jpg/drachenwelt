// Baut aus spiel-quelle/ (die Browser-Version) das Offline-Spiel in spiel/:
// three.js und alle Module in eine Datei gebündelt, Schriften lokal, Update-Anzeige eingehängt.
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const WURZEL = path.resolve(import.meta.dirname, '..');
const QUELLE = path.join(WURZEL, 'spiel-quelle');
const ZIEL = path.join(WURZEL, 'spiel');

fs.rmSync(ZIEL, { recursive: true, force: true });
fs.mkdirSync(ZIEL, { recursive: true });
fs.cpSync(path.join(QUELLE, 'assets'), path.join(ZIEL, 'assets'), { recursive: true });

// 1) Alle Spielmodule + three.js zu einer Datei
await build({
  entryPoints: [path.join(QUELLE, 'js/main.js')],
  bundle: true,
  format: 'esm',
  target: 'chrome130',
  minify: true,
  sourcemap: false,
  outfile: path.join(ZIEL, 'spiel.js'),
  logLevel: 'warning',
});

// 2) Schriften lokal statt Google Fonts
const schriften = [
  ['cinzel', 'Cinzel', [600, 800]],
  ['figtree', 'Figtree', [400, 600, 800]],
];
fs.mkdirSync(path.join(ZIEL, 'schrift'), { recursive: true });
let css = '';
for (const [paket, name, gewichte] of schriften) {
  for (const g of gewichte) {
    const datei = `${paket}-latin-${g}-normal.woff2`;
    fs.copyFileSync(path.join(WURZEL, 'node_modules/@fontsource', paket, 'files', datei), path.join(ZIEL, 'schrift', datei));
    css += `@font-face{font-family:${name};font-style:normal;font-weight:${g};font-display:swap;src:url(schrift/${datei}) format("woff2")}\n`;
  }
}
fs.writeFileSync(path.join(ZIEL, 'schrift.css'), css);

// 3) index.html anpassen
let html = fs.readFileSync(path.join(QUELLE, 'index.html'), 'utf8');
const vorher = html;
html = html.replace(/<link rel="preconnect"[^>]*>\s*/g, '');
html = html.replace(/<link href="https:\/\/fonts\.googleapis\.com[^>]*>/, '<link href="schrift.css" rel="stylesheet">');
html = html.replace(/<script type="importmap">[\s\S]*?<\/script>\s*/, '');
html = html.replace(/<script type="module" src="js\/main\.js"><\/script>/, '<script type="module" src="spiel.js"></script>\n<script src="app-update.js"></script>\n<script src="app-leistung.js"></script>\n<script src="app-unity.js"></script>');
html = html.replace(/<meta name="claude:search"[^>]*>\s*/, '');
if (html === vorher || !html.includes('spiel.js') || html.includes('importmap') || html.includes('googleapis')) {
  throw new Error('index.html hat sich verändert: spiel-bauen.mjs anpassen');
}
fs.writeFileSync(path.join(ZIEL, 'index.html'), html);
for (const d of ['app-update.js', 'app-leistung.js', 'app-unity.js']) fs.copyFileSync(path.join(WURZEL, 'app', d), path.join(ZIEL, d));

// 4) Lizenzen der verwendeten Fremd-Bausteine mitliefern
const liz = path.join(ZIEL, 'lizenzen');
fs.mkdirSync(liz, { recursive: true });
fs.copyFileSync(path.join(WURZEL, 'node_modules/three/LICENSE'), path.join(liz, 'three.js-MIT.txt'));
fs.copyFileSync(path.join(WURZEL, 'app/lizenz-meshoptimizer.txt'), path.join(liz, 'meshoptimizer-MIT.txt'));
fs.copyFileSync(path.join(WURZEL, 'node_modules/@fontsource/cinzel/LICENSE'), path.join(liz, 'Cinzel-OFL.txt'));
fs.copyFileSync(path.join(WURZEL, 'node_modules/@fontsource/figtree/LICENSE'), path.join(liz, 'Figtree-OFL.txt'));
fs.copyFileSync(path.join(WURZEL, 'DRITTANBIETER.md'), path.join(liz, 'LIESMICH.md'));

console.log('Spiel gebaut in', path.relative(WURZEL, ZIEL));
