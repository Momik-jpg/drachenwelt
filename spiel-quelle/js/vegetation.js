// Bäume (nexus-assets, 4 Arten x 3 Varianten + Totholz), Felsen, Farn/Beeren, Gras.
// Alles instanziert. Nahe Bäume volle Detailstufe, ferne LOD1. Wind im Vertex-Shader.
// Brennende Bäume dunkeln ab und werden am Ende gegen verkohlte Stämme getauscht.
import * as THREE from 'three';
import { WELT, N } from './welt.js';
import { fernbilder } from './fernbild.js';
import { vereinfacht, alleDreiecke, stufenIndex, kompakt, karten, laub } from './lod.js';

const VOLL = 45;  // m, bis hier das volle Modell
const NAH = 110; // m, bis hier das volle Modell leicht vereinfacht, dahinter LOD1
const WEIT = 420; // m, dahinter LOD1 vereinfacht (ein Baum ist dann noch etwa 30 Pixel hoch)
const RASTER = 40, RN = Math.ceil(WELT / RASTER); // Zellen für die Sichtprüfung
const FERN = 1300; // m, dahinter (im Dunst) keine Bäume mehr

export const wind = { zeit: { value: 0 }, staerke: { value: 1 }, drache: { value: new THREE.Vector4(0, -999, 0, 0) } };

function windPatch(mat, blatt) {
  mat.onBeforeCompile = (s) => {
    s.uniforms.uZeit = wind.zeit; s.uniforms.uWind = wind.staerke; s.uniforms.uDrache = wind.drache;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uZeit, uWind; uniform vec4 uDrache;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
#ifdef USE_INSTANCING
  vec3 ip = instanceMatrix[3].xyz;
  float hh = max(position.y - 1.0, 0.0);
  float ph = ip.x*0.043 + ip.z*0.061;
  float sw = sin(uZeit*1.1 + ph)*0.7 + sin(uZeit*2.3 + ph*2.7)*0.3;
  vec2 dw = vec2(0.0);
  float dd = distance(ip.xz, uDrache.xz);
  if (dd < 45.0 && abs(uDrache.y - ip.y) < 60.0) dw = normalize(ip.xz - uDrache.xz + 0.01) * (1.0 - dd/45.0) * uDrache.w * (0.6+0.4*sin(uZeit*9.0+ph));
  float k = hh*hh*0.0016;
  transformed.x += (sw*uWind*0.6 + dw.x*2.5) * k;
  transformed.z += (sw*uWind*0.35 + dw.y*2.5) * k;
  ${blatt ? 'transformed += vec3(sin(uZeit*7.0 + position.x*4.0 + ph), sin(uZeit*6.1 + position.z*3.0), cos(uZeit*7.7 + position.y*3.0)) * 0.035 * min(hh,8.0) * (uWind*0.5+length(dw));' : ''}
#endif`);
  };
}

// quantisierte GLB-Attribute (int16 normalisiert) in Float32 wandeln, sonst klemmt applyMatrix4 auf [-1,1]
function entquant(src) {
  const g = new THREE.BufferGeometry();
  for (const n in src.attributes) {
    const a = src.attributes[n];
    if (a.array instanceof Float32Array && !a.isInterleavedBufferAttribute) { g.setAttribute(n, a.clone()); continue; }
    const f = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) f[i * a.itemSize + k] = a.getComponent(i, k);
    g.setAttribute(n, new THREE.BufferAttribute(f, a.itemSize));
  }
  if (src.index) g.setIndex(src.index.clone());
  return g;
}

export class Vegetation {
  constructor(scene, welt) { this.scene = scene; this.welt = welt; this.klassen = {}; this.vorrat = {}; }

  async laden(base, lader) {
    const namen = [];
    for (const a of ['fichte', 'kiefer', 'laubbaum', 'birke']) for (let v = 0; v < 3; v++) namen.push(`${a}_${v}`, `${a}_${v}_lod1`);
    for (let v = 0; v < 2; v++) namen.push(`totholz_${v}`, `totholz_${v}_lod1`, `verkohlt_${v}`, `verkohlt_${v}_lod1`);
    for (let v = 0; v < 4; v++) namen.push(`fels_${v}`, `fels_${v}_lod1`);
    namen.push('farn_0', 'beerenbusch_0');
    const modelle = await Promise.all(namen.map(n => lader.gltf(base + n + '.glb')));
    this.modelle = {};
    namen.forEach((n, i) => this.modelle[n] = modelle[i].scene);
  }

  // InstancedMesh-Gruppe für ein Modell (je Primitive ein Mesh). stufe: 0 = Modell, 1 = vereinfachte Fassung davon
  klasse(name, max, schatten, stufe = 0) {
    const teile = [], ziel = stufe ? name + '_b' : name;
    let matrizen = null, farben = null;
    this.modelle[name].updateMatrixWorld(true);
    this.modelle[name].traverse(o => {
      if (!o.isMesh) return;
      const vor = this.vorrat[name + '/' + o.uuid] ||= this.vorbereiten(name, o);
      const { mat, blatt } = vor;
      let g, bereiche = null;
      if (blatt) g = laub(vor.g, vor.karten, stufe ? (/lod1/.test(name) ? 0.5 : 0.6) : 1);
      else if (stufe) g = kompakt(vor.g, vereinfacht(vor.g, 0.3, /lod1/.test(name) ? 0.08 : 0.02));
      else { g = vor.g; if (schatten) bereiche = stufenIndex(g, [alleDreiecke(g), vereinfacht(g, 0.3, 0.02)]); }
      const im = new THREE.InstancedMesh(g, mat, 1);
      // alle Teile eines Baums teilen sich Lage und Farbe (nur einmal hochladen)
      matrizen ||= new THREE.InstancedBufferAttribute(new Float32Array(max * 16), 16).setUsage(THREE.DynamicDrawUsage);
      farben ||= new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
      im.instanceMatrix = matrizen; im.instanceColor = farben;
      im.count = 0; im.visible = false; im.castShadow = schatten; im.receiveShadow = true; im.frustumCulled = false;
      if (bereiche) {
        const setze = (i) => g.setDrawRange(bereiche[i][0], bereiche[i][1]);
        setze(0); im.onBeforeShadow = () => setze(1); im.onAfterShadow = () => setze(0);
      }
      this.scene.add(im); teile.push(im);
    });
    return this.klassen[ziel] = { teile, n: 0, max, matrizen, farben };
  }
  vorbereiten(name, o) {
    const mat = o.material.clone();
    const blatt = mat.alphaTest > 0 || mat.transparent;
    if (blatt) { mat.transparent = false; mat.alphaTest = Math.max(mat.alphaTest, 0.4); mat.side = THREE.DoubleSide; mat.alphaToCoverage = true; }
    if (/fichte|kiefer|laubbaum|birke|totholz|verkohlt|farn|beeren/.test(name)) windPatch(mat, blatt);
    const g = entquant(o.geometry); g.applyMatrix4(o.matrixWorld);
    return { mat, blatt, g, karten: blatt ? karten(g) : null };
  }

  // Fernbilder der stehenden Bäume (vom vollen Modell fotografiert)
  fernbilder(renderer) {
    const namen = Object.keys(this.klassen).filter(k => /^(fichte|kiefer|laubbaum|birke)_\d$/.test(k));
    const f = this.fern = fernbilder(renderer, namen.map(k => ({ name: k, teile: this.klassen[k].teile.map(t => ({ g: t.geometry, mat: t.material })) })));
    namen.forEach((k, i) => {
      const max = this.klassen[k].max, im = new THREE.InstancedMesh(f.karte(i), f.mat, 1);
      const matrizen = new THREE.InstancedBufferAttribute(new Float32Array(max * 16), 16).setUsage(THREE.DynamicDrawUsage), farben = new THREE.InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3).setUsage(THREE.DynamicDrawUsage);
      im.instanceMatrix = matrizen; im.instanceColor = farben; im.count = 0; im.visible = false; im.frustumCulled = false; im.castShadow = false; im.receiveShadow = false; this.scene.add(im);
      this.klassen[k + '_bild'] = { teile: [im], n: 0, max, matrizen, farben };
    });
    this.kBaum.forEach(a => { a[4] ||= null; }); for (let i = 0; i < this.anzahl; i++) this.kBaum[i][4] = this.klassen[this.bKlasse[i] + '_bild'] || null;
    // ab hier ist ein Baum kleiner als sein Foto: der Wechsel kostet keine Schärfe
    this.dirty = true;
  }

  bauen() {
    const info = this.welt.info, W = this.welt;
    const arten = info.arten; // birke fichte kiefer laubbaum totholz
    const b = info.baeume, n = b.length;
    this.anzahl = n;
    this.bx = new Float32Array(n); this.bz = new Float32Array(n); this.by = new Float32Array(n);
    this.bs = new Float32Array(n); this.br = new Float32Array(n);
    this.bKlasse = []; this.bKohle = []; this.zustand = new Uint8Array(n); this.brennZeit = new Float32Array(n);
    const zaehl = {};
    for (let i = 0; i < n; i++) {
      const [x, z, rot, sk, ai] = b[i];
      const art = arten[ai];
      const v = art === 'totholz' ? i % 2 : i % 3;
      this.bx[i] = x; this.bz[i] = z; this.by[i] = W.hoehe(x, z) - 0.25; this.bs[i] = sk; this.br[i] = rot * Math.PI / 180;
      this.bKlasse[i] = `${art}_${v}`; this.bKohle[i] = `verkohlt_${i % 2}`;
      zaehl[this.bKlasse[i]] = (zaehl[this.bKlasse[i]] || 0) + 1;
    }
    for (const k in zaehl) {
      this.klasse(k, zaehl[k], true); this.klasse(k, zaehl[k], true, 1);
      this.klasse(k + '_lod1', zaehl[k], false); this.klasse(k + '_lod1', zaehl[k], false, 1);
    }
    for (let v = 0; v < 2; v++) { this.klasse(`verkohlt_${v}`, n, true); this.klasse(`verkohlt_${v}_lod1`, n, false); }

    // Felsen
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
    const fels = info.felsen;
    const fz = [0, 0, 0, 0]; fels.forEach((_, i) => fz[i % 4]++);
    for (let v = 0; v < 4; v++) { this.klasse(`fels_${v}`, fz[v], true); this.klasse(`fels_${v}_lod1`, fz[v], false); }
    this.felsen = fels.map(([x, z, rot, sk], i) => {
      const gr = sk * (2.2 + ((i * 7919) % 100) / 40);
      e.set(((i * 31) % 20 - 10) * 0.02, rot * Math.PI / 180, ((i * 17) % 20 - 10) * 0.02);
      return { x, z, r: gr * 2.5 + 8, k: `fels_${i % 4}`, m: new THREE.Matrix4().compose(p.set(x, W.hoehe(x, z) - gr * 0.25, z), q.setFromEuler(e), s.setScalar(gr)) };
    });
    // Farn und Beeren aus ressourcen.csv, dazu viele zusätzliche Farne im Wald
    const pfl = [];
    for (const [x, z, rot, sk, typ] of info.ressourcen) {
      if (typ === 'farn' || typ === 'beeren') pfl.push([x, z, rot, sk, typ === 'farn' ? 'farn_0' : 'beerenbusch_0']);
    }
    for (let i = 0; i < n; i += 3) {
      const a = (i * 2.399) % 6.283, r = 4 + (i % 7);
      const x = b[i][0] + Math.cos(a) * r, z = b[i][1] + Math.sin(a) * r;
      if (this.welt.hoehe(x, z) > this.welt.wasser + 1) pfl.push([x, z, i * 37 % 360, 0.8 + (i % 5) * 0.15, i % 4 ? 'farn_0' : 'beerenbusch_0']);
    }
    this.klasse('farn_0', pfl.length, false); this.klasse('beerenbusch_0', pfl.length, false);
    this.pflanzen = pfl.map(([x, z, rot, sk, k]) => ({ x, z, k, m: new THREE.Matrix4().compose(p.set(x, W.hoehe(x, z) - 0.1, z), q.setFromEuler(e.set(0, rot * Math.PI / 180, 0)), s.setScalar(sk * 1.3)) }));

    this.tmpM = m; this.tmpQ = q; this.tmpS = s; this.tmpP = p; this.tmpE = e; this.farbe = new THREE.Color();
    // feste Matrizen einmal berechnen
    this.mats = new Float32Array(n * 16);
    for (let i = 0; i < n; i++) { m.compose(p.set(this.bx[i], this.by[i], this.bz[i]), q.setFromEuler(e.set(0, this.br[i], 0)), s.setScalar(this.bs[i])); m.toArray(this.mats, i * 16); }
    const vier = (k) => [k, k + '_b', k + '_lod1', k + '_lod1_b'].map(x => this.klassen[x] || this.klassen[x.replace('_b', '')]);
    const merk = {}; this.kBaum = this.bKlasse.map(k => merk[k] ||= vier(k)); this.kKohle = this.bKohle.map(k => merk[k] ||= vier(k));
    this.kugel = new THREE.Sphere(); this.brennt = 0;
    this.lPos = new THREE.Vector3(1e9, 0, 0);
    this.letzte = -1;
    // Zellen für die Sichtprüfung: Bäume und Pflanzen je 40 m
    this.zellen = [];
    const zelle = (x, z) => {
      const i = Math.min(RN - 1, Math.max(0, x / RASTER | 0)), j = Math.min(RN - 1, Math.max(0, z / RASTER | 0)), k = j * RN + i;
      return this.zellen[k] ||= { baum: [], pfl: [], d: 0, box: new THREE.Box3(new THREE.Vector3(i * RASTER - 8, 1e9, j * RASTER - 8), new THREE.Vector3((i + 1) * RASTER + 8, -1e9, (j + 1) * RASTER + 8)) };
    };
    const hoch = (c, y, o) => { c.box.min.y = Math.min(c.box.min.y, y - 4); c.box.max.y = Math.max(c.box.max.y, y + o); };
    for (let i = 0; i < n; i++) { const c = zelle(this.bx[i], this.bz[i]); c.baum.push(i); hoch(c, this.by[i], 34 * this.bs[i]); }
    for (const f of this.pflanzen) { const c = zelle(f.x, f.z); c.pfl.push(f); hoch(c, f.m.elements[13], 4); }
    this.zellen = this.zellen.filter(Boolean);
    this.sicht = new THREE.Frustum(); this.sichtKam = new THREE.PerspectiveCamera(); this.lQuat = new THREE.Quaternion(0, 0, 0, 0);
    this.gras = new Gras(this.scene, this.welt);
  }

  setze(k, mat, farbe, arr, off) {
    if (!k || k.n >= k.max) return;
    const M = k.matrizen.array, o = k.n * 16;
    if (arr) for (let i = 0; i < 16; i++) M[o + i] = arr[off + i]; else mat.toArray(M, o);
    if (farbe) k.bunt = true;                    // Farbe nur führen, wo je etwas gebrannt hat
    if (k.bunt) { const a = k.farben.array, c = k.n * 3; a[c] = farbe ? farbe.r : 1; a[c + 1] = farbe ? farbe.g : 1; a[c + 2] = farbe ? farbe.b : 1; }
    k.n++;
  }

  update(kamera, zeit, feuerZellen, qualitaet, horizont) {
    const cam = kamera.position;
    wind.zeit.value = zeit;
    this.gras.update(kamera, zeit, qualitaet);
    // nur neu sortieren, wenn sich die Kamera spürbar gedreht/bewegt hat oder ein Baum brennt
    const brennt = this.brennt > 0;
    const bewegt = 1 - Math.abs(this.lQuat.dot(kamera.quaternion)) > 2e-4 || cam.distanceToSquared(this.lPos) > 9;   // ~2.3 Grad, 3 m
    if (!this.dirty && !bewegt && zeit - this.letzte < (brennt ? 0.1 : 0.5)) return;
    this.letzte = zeit; this.dirty = false; this.lQuat.copy(kamera.quaternion); this.lPos.copy(cam); this.brennt = 0;
    for (const k in this.klassen) this.klassen[k].n = 0;
    const m = this.tmpM, q = this.tmpQ, s = this.tmpS, p = this.tmpP, e = this.tmpE, c = this.farbe;
    const F = qualitaet ? 1 : 0.65;
    const voll2 = (VOLL * F) ** 2, nah2 = (NAH * F) ** 2, weit2 = (WEIT * F) ** 2, bild2 = Math.min(420, Math.max(200, innerHeight * 27 / (2 * Math.tan(kamera.fov * Math.PI / 360) * 128) * 1.1)) ** 2, fern = qualitaet ? FERN : FERN * 0.7, fern2 = fern ** 2;
    // Sichtpyramide mit etwas Rand (deckt die Bewegung bis zur nächsten Sortierung ab)
    const sk = this.sichtKam; sk.position.copy(cam); sk.quaternion.copy(kamera.quaternion);
    sk.fov = Math.min(150, kamera.fov + 7); sk.aspect = kamera.aspect * 1.08; sk.near = 0.1; sk.far = fern + 60; sk.updateProjectionMatrix(); sk.updateMatrixWorld();
    this.sicht.setFromProjectionMatrix(m.multiplyMatrices(sk.projectionMatrix, sk.matrixWorldInverse));
    const da = []; this.weg = 0; if (horizont) horizont.setze(cam);
    for (const z of this.zellen) {
      z.d = Math.hypot(Math.max(z.box.min.x - cam.x, 0, cam.x - z.box.max.x), Math.max(z.box.min.z - cam.z, 0, cam.z - z.box.max.z));
      if (z.d > fern) continue;
      if (z.d > 60 && !this.sicht.intersectsBox(z.box)) continue;     // ganz nahe immer: ihre Schatten fallen ins Bild
      if (z.d > 60 && horizont && horizont.verdeckt(z.box)) { this.weg++; continue; }   // ganz hinter einem Hügel
      da.push(z);
    }
    da.sort((a, b) => a.d - b.d);      // von vorne nach hinten: verdeckte Pixel werden gar nicht erst gerechnet
    const pf2 = (qualitaet ? 160 : 100) ** 2;
    for (const zl of da) for (const i of zl.baum) {
      const dx = this.bx[i] - cam.x, dz = this.bz[i] - cam.z, d2 = dx * dx + dz * dz;
      if (d2 > fern2) continue;
      const z = this.zustand[i], kl = z === 2 ? this.kKohle[i] : this.kBaum[i];
      const name = d2 > bild2 && kl[4] ? kl[4] : kl[d2 > weit2 ? 3 : d2 > nah2 ? 2 : d2 > voll2 ? 1 : 0];
      if (z === 1) {
        // brennende Bäume neigen sich leicht und werden dunkel
        this.brennt++;
        const t = Math.min(this.brennZeit[i] / 14, 1);
        m.compose(p.set(this.bx[i], this.by[i], this.bz[i]), q.setFromEuler(e.set(t * 0.08, this.br[i], 0)), s.setScalar(this.bs[i]));
        c.setRGB(1 - t * 0.88, 1 - t * 0.93, 1 - t * 0.95);
        this.setze(name, m, c);
      } else this.setze(name, null, null, this.mats, i * 16);
    }
    for (const f of this.felsen) {
      const dx = f.m.elements[12] - cam.x, dz = f.m.elements[14] - cam.z, d2 = dx * dx + dz * dz;
      if (d2 > fern2 * 0.5) continue;
      if (d2 > 3600 && !this.sicht.intersectsSphere(this.kugel.set(this.tmpP.set(f.m.elements[12], f.m.elements[13], f.m.elements[14]), f.r))) continue;
      this.setze(this.klassen[d2 > nah2 ? f.k + '_lod1' : f.k], f.m);
    }
    for (const zl of da) if (zl.d < 160) for (const f of zl.pfl) {
      const dx = f.x - cam.x, dz = f.z - cam.z;
      if (dx * dx + dz * dz > pf2) continue;
      if (feuerZellen && feuerZellen(f.x, f.z) > 0.35) continue; // verbrannt
      this.setze(this.klassen[f.k], f.m);
    }
    for (const name in this.klassen) {
      const k = this.klassen[name], n = k.n;
      for (const t of k.teile) { t.count = n; t.visible = n > 0; }
      if (!n) continue;            // leere Gruppen nicht hochladen
      k.matrizen.clearUpdateRanges(); k.matrizen.addUpdateRange(0, n * 16); k.matrizen.needsUpdate = true;
      if (k.bunt) { k.farben.clearUpdateRanges(); k.farben.addUpdateRange(0, n * 3); k.farben.needsUpdate = true; }
    }
  }
}

// Gras: feste Gitter-Halme um die Kamera, Höhe und Dichte im Vertex-Shader aus Höhenfeld/Splat,
// verbrannt (Kohle) -> weg, Wind und Abwind der Flügel.
class Gras {
  constructor(scene, welt) {
    const tex = new THREE.TextureLoader().load('assets/tex/detail_gras.png');
    tex.colorSpace = THREE.SRGBColorSpace;
    const blumen = new THREE.TextureLoader().load('assets/tex/detail_blumen.png');
    blumen.colorSpace = THREE.SRGBColorSpace;
    this.R = 70; this.A = 0.85;
    const K = 8, kn = Math.ceil(this.R * 2 / this.A / K), n = K * kn;   // 8x8 Kacheln, nur sichtbare werden gezeichnet
    this.n = n;
    const base = new THREE.BufferGeometry();
    // zwei gekreuzte Karten
    const P = [], U = [], I = [];
    for (const a of [0, Math.PI / 2, Math.PI / 4 * 1]) {
      if (a === Math.PI / 4) continue;
      const c = Math.cos(a) * 0.5, s = Math.sin(a) * 0.5;
      const o = P.length / 3;
      P.push(-c, 0, -s, c, 0, s, c, 1, s, -c, 1, -s);
      U.push(0, 0, 1, 0, 1, 1, 0, 1); I.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    g.setIndex(I);
    const off = new Float32Array(kn * kn * 2);
    for (let j = 0; j < kn; j++) for (let i = 0; i < kn; i++) { off[(j * kn + i) * 2] = i; off[(j * kn + i) * 2 + 1] = j; }
    g.setAttribute('iGitter', new THREE.InstancedBufferAttribute(off, 2));
    g.instanceCount = kn * kn;
    this.uni = {
      uH: { value: welt.hoeheTex }, uS0: { value: welt.splat0 }, uS1: { value: welt.splat1 }, uFeuer: { value: null },
      uTex: { value: tex }, uBlumen: { value: blumen }, uMitte: { value: new THREE.Vector2() }, uA: { value: this.A }, uN: { value: n },
      uZeit: wind.zeit, uDrache: wind.drache, uSonne: { value: new THREE.Vector3(0.5, 0.8, 0.3) }, uSonnenFarbe: { value: new THREE.Color(1, 0.95, 0.85) },
      uHimmel: { value: new THREE.Color(0.45, 0.55, 0.65) }, uWasser: { value: welt.wasser }, uR: { value: this.R }, uDichte: { value: 1 },
      ...THREE.UniformsLib.fog,
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uni, fog: true, side: THREE.DoubleSide, alphaToCoverage: true,
      vertexShader: GRAS_VS, fragmentShader: GRAS_FS,
    });
    this.welt = welt; this.kn = kn; this.box = new THREE.Box3(); this.sicht = new THREE.Frustum(); this.pv = new THREE.Matrix4();
    this.kacheln = [];
    for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) {
      const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.matrixAutoUpdate = false;
      m.matrix.makeTranslation(i * kn, 0, j * kn); m.matrixWorldNeedsUpdate = true;   // Versatz in Gitterzellen, im Shader gelesen
      m.userData = { i, j }; scene.add(m); this.kacheln.push(m);
    }
  }
  update(kamera, zeit, q) {
    const cam = kamera.position, A = this.A, kn = this.kn, W = this.welt;
    const mx = Math.floor(cam.x / A), mz = Math.floor(cam.z / A), h0 = Math.floor(this.n * 0.5);
    this.uni.uMitte.value.set(mx, mz);
    this.uni.uDichte.value = q ? 1 : 0.5;
    kamera.updateMatrixWorld();
    this.sicht.setFromProjectionMatrix(this.pv.multiplyMatrices(kamera.projectionMatrix, kamera.matrixWorldInverse));
    const zuHoch = cam.y - W.hoehe(cam.x, cam.z) > 320;
    for (const m of this.kacheln) {
      const x0 = (mx + m.userData.i * kn - h0) * A, z0 = (mz + m.userData.j * kn - h0) * A, s = kn * A;
      const d = Math.hypot(Math.max(x0 - cam.x, 0, cam.x - x0 - s), Math.max(z0 - cam.z, 0, cam.z - z0 - s));
      m.visible = false;
      if (d > this.R || zuHoch) continue;
      let lo = 1e9, hi = -1e9;
      for (let b = 0; b <= 4; b++) for (let a = 0; a <= 4; a++) { const h = W.hoehe(x0 + a * s / 4, z0 + b * s / 4); if (h < lo) lo = h; if (h > hi) hi = h; }
      this.box.min.set(x0 - 2, lo - 4, z0 - 2); this.box.max.set(x0 + s + 2, hi + 5, z0 + s + 2);
      m.visible = this.sicht.intersectsBox(this.box); m.renderOrder = 1 + d * 1e-3;
    }
  }
}

const GRAS_VS = /* glsl */`
uniform sampler2D uH, uS0, uS1, uFeuer;
uniform vec2 uMitte; uniform float uA, uN, uZeit, uWasser, uR, uDichte; uniform vec4 uDrache;
attribute vec2 iGitter;
varying vec2 vUv; varying float vHell; varying vec3 vTint; varying float vBlume;
#include <fog_pars_vertex>
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float hoehe(vec2 w){
  vec2 f = w / (2000.0/1024.0); vec2 i = floor(f); vec2 t = f - i;
  ivec2 c = ivec2(clamp(i, vec2(0.0), vec2(1023.0)));
  float a = texelFetch(uH, c, 0).r, b = texelFetch(uH, c+ivec2(1,0), 0).r, d = texelFetch(uH, c+ivec2(0,1), 0).r, e = texelFetch(uH, c+ivec2(1,1), 0).r;
  return mix(mix(a,b,t.x), mix(d,e,t.x), t.y);
}
void main(){
  vec2 zelle = uMitte + iGitter + modelMatrix[3].xz - floor(uN*0.5);
  float r1 = h21(zelle), r2 = h21(zelle+17.3), r3 = h21(zelle*1.7+3.1);
  vec2 w = (zelle + vec2(r1, r2)) * uA;
  vec2 uv = w / 2000.0;
  vec3 s0 = texture(uS0, uv).rgb; vec3 s1 = texture(uS1, uv).rgb;
  float dichte = s0.r*1.0 + s0.g*0.45 - s0.b - s1.r*0.6 - s1.g - s1.b;
  vec4 F = texture(uFeuer, uv);
  float d = distance(w, cameraPosition.xz);
  float sk = (0.7 + 0.8*r3) * smoothstep(uR, uR*0.6, d);
  float h0 = hoehe(w);
  if (r3 > dichte*1.25*uDichte || F.g > 0.25 || h0 < uWasser + 0.6 || w.x<0.0||w.y<0.0||w.x>2000.0||w.y>2000.0) sk = 0.0;
  vBlume = step(0.93, h21(zelle*3.1)) * s0.r;
  float hoch = (vBlume > 0.5 ? 0.7 : 1.0) * (0.75 + 0.6*r1) * sk;
  float breit = 1.1 * sk;
  vec3 p = vec3(position.x*breit, position.y*hoch, position.z*breit);
  float ang = r2*6.283; float c = cos(ang), s = sin(ang);
  p.xz = mat2(c,-s,s,c)*p.xz;
  // Wind + Abwind des Drachen
  float wph = w.x*0.09 + w.y*0.07;
  vec2 wv = vec2(sin(uZeit*1.6+wph)*0.25 + sin(uZeit*3.7+wph*2.3)*0.1, cos(uZeit*1.3+wph)*0.15);
  float dd = distance(w, uDrache.xz);
  if (dd < 30.0 && uDrache.y - h0 < 40.0) wv += normalize(w - uDrache.xz + 0.01) * (1.0-dd/30.0) * uDrache.w * (0.9 + 0.3*sin(uZeit*14.0+wph));
  p.xz += wv * position.y * hoch;
  p.y -= length(wv)*0.25*position.y*hoch;
  vec3 wp = vec3(w.x, h0, w.y) + p;
  vUv = uv; vUv = vec2(position.x>0.0||position.z>0.0 ? 1.0 : 0.0, position.y);
  vHell = 0.65 + 0.35*position.y;
  vTint = mix(vec3(0.92,1.0,0.85), vec3(1.08,1.02,0.78), r1) * (1.0 - F.g*2.0);
  vec4 mv = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mv;
  vec4 mvPosition = mv;
  #include <fog_vertex>
}`;
const GRAS_FS = /* glsl */`
uniform sampler2D uTex, uBlumen; uniform vec3 uSonne, uSonnenFarbe, uHimmel;
varying vec2 vUv; varying float vHell; varying vec3 vTint; varying float vBlume;
#include <fog_pars_fragment>
void main(){
  vec4 t = vBlume > 0.5 ? texture(uBlumen, vUv) : texture(uTex, vUv);
  if (t.a < 0.45) discard;
  vec3 c = t.rgb * vTint;
  c *= (uHimmel*0.9 + uSonnenFarbe*0.75*max(uSonne.y,0.1)) * vHell;
  c = mix(c, vec3(dot(c, vec3(0.3, 0.59, 0.11))), 0.22) * vec3(0.62, 0.6, 0.55);   // weniger grell, passt zum Boden
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
