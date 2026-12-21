// Vereinfachte Detailstufen aus den vorhandenen Modellen (beim Laden berechnet, keine Zusatzdateien).
// Grundsatz: nah bleibt das volle Modell, erst wo Dreiecke kleiner als ein Pixel werden, wird vereinfacht.
import * as THREE from 'three';
import { MeshoptSimplifier } from './meshopt_simplifier.module.js';

// Falls eine Seite WebAssembly verbietet: ohne Zwischenstufen weiterspielen statt gar nicht laden
let geht = false;
export const lodBereit = MeshoptSimplifier.supported ? MeshoptSimplifier.ready.then(() => { geht = true; }, () => {}) : Promise.resolve();

function indexVon(g) {
  if (g.index) return new Uint32Array(g.index.array);
  const a = new Uint32Array(g.attributes.position.count); for (let i = 0; i < a.length; i++) a[i] = i; return a;
}
function positionen(g) {
  const p = g.attributes.position;
  if (p.array instanceof Float32Array && !p.isInterleavedBufferAttribute) return p.array;
  const f = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) { f[i * 3] = p.getX(i); f[i * 3 + 1] = p.getY(i); f[i * 3 + 2] = p.getZ(i); }
  return f;
}
// Index auf einen Anteil der Dreiecke vereinfachen (Eckpunkte bleiben dieselben)
export function vereinfacht(g, anteil, fehler) {
  const idx = indexVon(g);
  if (!geht) return idx;
  return MeshoptSimplifier.simplify(idx, positionen(g), 3, Math.max(3, Math.floor(idx.length * anteil / 3) * 3), fehler)[0];
}
// Nur die benutzten Eckpunkte behalten
export function kompakt(g, idx) {
  const neu = new Int32Array(g.attributes.position.count).fill(-1), alt = [], ix = new Uint32Array(idx.length);
  for (let i = 0; i < idx.length; i++) { let n = neu[idx[i]]; if (n < 0) { n = neu[idx[i]] = alt.length; alt.push(idx[i]); } ix[i] = n; }
  const o = new THREE.BufferGeometry();
  for (const n in g.attributes) {
    const a = g.attributes[n], s = a.itemSize, f = new Float32Array(alt.length * s);
    for (let i = 0; i < alt.length; i++) for (let k = 0; k < s; k++) f[i * s + k] = a.getComponent(alt[i], k);
    o.setAttribute(n, new THREE.BufferAttribute(f, s));
  }
  o.setIndex(new THREE.BufferAttribute(alt.length < 65536 ? new Uint16Array(ix) : ix, 1));
  return o;
}
// Mehrere Stufen in einen Index hintereinander; umgeschaltet wird über drawRange
export function stufenIndex(g, listen) {
  let n = 0; for (const l of listen) n += l.length;
  const ix = g.attributes.position.count < 65536 ? new Uint16Array(n) : new Uint32Array(n), bereiche = [];
  let o = 0; for (const l of listen) { ix.set(l, o); bereiche.push([o, l.length]); o += l.length; }
  g.setIndex(new THREE.BufferAttribute(ix, 1));
  return bereiche;
}
export const alleDreiecke = indexVon;

// Laubkarten: zusammenhängende Dreiecke finden. Doppelte Rückseiten fallen weg (das Material ist beidseitig).
export function karten(g) {
  const idx = indexVon(g), p = positionen(g), n = p.length / 3, id = new Int32Array(n), map = new Map();
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(p[i * 3] * 2000)},${Math.round(p[i * 3 + 1] * 2000)},${Math.round(p[i * 3 + 2] * 2000)}`;
    let v = map.get(k); if (v === undefined) map.set(k, v = i); id[i] = v;
  }
  const el = new Int32Array(n); for (let i = 0; i < n; i++) el[i] = i;
  const wurzel = (a) => { while (el[a] !== a) a = el[a] = el[el[a]]; return a; };
  const gesehen = new Set(), tri = [];
  // von hinten: bei doppelten Flächen war bisher die zuletzt gezeichnete zu sehen, genau die bleibt (gleiche Beleuchtung)
  for (let i = idx.length - 3; i >= 0; i -= 3) {
    const a = id[idx[i]], b = id[idx[i + 1]], c = id[idx[i + 2]];
    if (a === b || b === c || a === c) continue;
    const s = [a, b, c].sort((x, y) => x - y).join();
    if (gesehen.has(s)) continue;
    gesehen.add(s); tri.push(i); el[wurzel(a)] = wurzel(b); el[wurzel(b)] = wurzel(c);
  }
  const gr = new Map(); tri.reverse();
  for (const i of tri) { const w = wurzel(id[idx[i]]); let l = gr.get(w); if (!l) gr.set(w, l = []); l.push(idx[i], idx[i + 1], idx[i + 2]); }
  return [...gr.values()];
}
// Weniger, dafür entsprechend grössere Laubkarten: gleiche Kronendichte aus der Ferne
export function laub(g, kn, anteil) {
  if (anteil >= 1) return kompakt(g, kn.flat());
  const wahl = []; let rest = 0;
  for (const k of kn) { rest += anteil; if (rest >= 1) { rest -= 1; wahl.push(k); } }
  const o = kompakt(g, wahl.flat()), p = o.attributes.position, ix = o.index.array, f = Math.sqrt(1 / anteil);
  let i0 = 0; const fertig = new Uint8Array(p.count);
  for (const k of wahl) {
    const v = new Set(); for (let i = 0; i < k.length; i++) v.add(ix[i0 + i]); i0 += k.length;
    let x = 0, y = 0, z = 0; for (const i of v) { x += p.getX(i); y += p.getY(i); z += p.getZ(i); }
    x /= v.size; y /= v.size; z /= v.size;
    for (const i of v) if (!fertig[i]) { fertig[i] = 1; p.setXYZ(i, x + (p.getX(i) - x) * f, y + (p.getY(i) - y) * f, z + (p.getZ(i) - z) * f); }
  }
  return o;
}
