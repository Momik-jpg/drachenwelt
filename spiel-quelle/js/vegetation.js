// Bäume (nexus-assets, 4 Arten x 3 Varianten + Totholz), Felsen, Farn/Beeren, Gras.
// Alles instanziert. Nahe Bäume volle Detailstufe, ferne LOD1. Wind im Vertex-Shader.
// Brennende Bäume dunkeln ab und werden am Ende gegen verkohlte Stämme getauscht.
import * as THREE from 'three';
import { WELT, N } from './welt.js';

const NAH = 110; // m, Grenze LOD0/LOD1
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
  constructor(scene, welt) { this.scene = scene; this.welt = welt; this.klassen = {}; }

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

  // InstancedMesh-Gruppe für ein Modell (je Primitive ein Mesh)
  klasse(name, max, schatten) {
    const teile = [];
    this.modelle[name].updateMatrixWorld(true);
    this.modelle[name].traverse(o => {
      if (!o.isMesh) return;
      const mat = o.material.clone();
      const blatt = mat.alphaTest > 0 || mat.transparent;
      if (blatt) { mat.transparent = false; mat.alphaTest = Math.max(mat.alphaTest, 0.4); mat.side = THREE.DoubleSide; mat.alphaToCoverage = true; }
      if (/fichte|kiefer|laubbaum|birke|totholz|verkohlt|farn|beeren/.test(name)) windPatch(mat, blatt);
      const g = entquant(o.geometry); g.applyMatrix4(o.matrixWorld);
      const im = new THREE.InstancedMesh(g, mat, max);
      im.count = 0; im.castShadow = schatten; im.receiveShadow = true; im.frustumCulled = false;
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.setColorAt(0, new THREE.Color(1, 1, 1));
      this.scene.add(im); teile.push(im);
    });
    return this.klassen[name] = { teile, n: 0 };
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
    for (const k in zaehl) { this.klasse(k, zaehl[k], true); this.klasse(k + '_lod1', zaehl[k], false); }
    for (let v = 0; v < 2; v++) { this.klasse(`verkohlt_${v}`, n, true); this.klasse(`verkohlt_${v}_lod1`, n, false); }

    // Felsen
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
    const fels = info.felsen;
    const fz = [0, 0, 0, 0]; fels.forEach((_, i) => fz[i % 4]++);
    for (let v = 0; v < 4; v++) { this.klasse(`fels_${v}`, fz[v], true); this.klasse(`fels_${v}_lod1`, fz[v], false); }
    this.felsen = fels.map(([x, z, rot, sk], i) => {
      const gr = sk * (2.2 + ((i * 7919) % 100) / 40);
      e.set(((i * 31) % 20 - 10) * 0.02, rot * Math.PI / 180, ((i * 17) % 20 - 10) * 0.02);
      return { x, z, k: `fels_${i % 4}`, m: new THREE.Matrix4().compose(p.set(x, W.hoehe(x, z) - gr * 0.25, z), q.setFromEuler(e), s.setScalar(gr)) };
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
    this.weiss = new THREE.Color(1, 1, 1); this.lYaw = 0; this.lPos = new THREE.Vector3(1e9, 0, 0);
    this.letzte = -1;
    // Zelle -> Bäume (für das Feuerfeld)
    this.gras = new Gras(this.scene, this.welt);
  }

  setze(name, mat, farbe, arr, off) {
    const k = this.klassen[name];
    if (!k) return;
    for (const t of k.teile) {
      if (arr) t.instanceMatrix.array.set(arr.subarray(off, off + 16), k.n * 16); else t.setMatrixAt(k.n, mat);
      if (farbe && t.instanceColor) { const a = t.instanceColor.array, o = k.n * 3; a[o] = farbe.r; a[o + 1] = farbe.g; a[o + 2] = farbe.b; }
    }
    k.n++;
  }

  update(kamera, zeit, feuerZellen, qualitaet) {
    const cam = kamera.position;
    wind.zeit.value = zeit;
    this.gras.update(cam, zeit, qualitaet);
    // nur neu sortieren, wenn sich die Kamera gedreht/bewegt hat oder ein Baum brennt
    const fw = this._fw || (this._fw = new THREE.Vector3());
    kamera.getWorldDirection(fw);
    const yaw = Math.atan2(fw.x, fw.z);
    let dy = Math.abs(yaw - this.lYaw); if (dy > Math.PI) dy = 2 * Math.PI - dy;
    const bewegt = dy > 0.12 || cam.distanceToSquared(this.lPos) > 64;
    if (!this.dirty && !bewegt && zeit - this.letzte < 0.5) return;
    if (!this.dirty && zeit - this.letzte < 0.08) return;
    this.letzte = zeit; this.dirty = false; this.lYaw = yaw; this.lPos.copy(cam);
    for (const k in this.klassen) this.klassen[k].n = 0;
    const m = this.tmpM, q = this.tmpQ, s = this.tmpS, p = this.tmpP, e = this.tmpE, c = this.farbe;
    const nah2 = (qualitaet ? NAH : NAH * 0.65) ** 2, fern2 = (qualitaet ? FERN : FERN * 0.7) ** 2;
    // Sichtkegel (waagrecht), grosszügig; beim steilen Blick nach unten aus
    const hl = Math.hypot(fw.x, fw.z), fx = fw.x / (hl || 1), fz = fw.z / (hl || 1);
    const halb = Math.atan(Math.tan(THREE.MathUtils.degToRad(kamera.fov / 2)) * kamera.aspect) + 0.45;
    const cosK = hl < 0.35 ? -2 : Math.cos(Math.min(halb, Math.PI));
    for (let i = 0; i < this.anzahl; i++) {
      const dx = this.bx[i] - cam.x, dz = this.bz[i] - cam.z, d2 = dx * dx + dz * dz;
      if (d2 > fern2) continue;
      if (d2 > 3600 && (dx * fx + dz * fz) < cosK * Math.sqrt(d2)) continue;
      const z = this.zustand[i];
      let name = z === 2 ? this.bKohle[i] : this.bKlasse[i];
      if (d2 > nah2) name += '_lod1';
      if (z === 1) {
        // brennende Bäume neigen sich leicht und werden dunkel
        const t = Math.min(this.brennZeit[i] / 14, 1);
        m.compose(p.set(this.bx[i], this.by[i], this.bz[i]), q.setFromEuler(e.set(t * 0.08, this.br[i], 0)), s.setScalar(this.bs[i]));
        c.setRGB(1 - t * 0.88, 1 - t * 0.93, 1 - t * 0.95);
        this.setze(name, m, c);
      } else this.setze(name, null, this.weiss, this.mats, i * 16);
    }
    for (const f of this.felsen) {
      const dx = f.m.elements[12] - cam.x, dz = f.m.elements[14] - cam.z, d2 = dx * dx + dz * dz;
      if (d2 > fern2 * 0.5) continue;
      this.setze(d2 > nah2 ? f.k + '_lod1' : f.k, f.m);
    }
    const pf2 = (qualitaet ? 160 : 100) ** 2;
    for (const f of this.pflanzen) {
      const dx = f.x - cam.x, dz = f.z - cam.z;
      if (dx * dx + dz * dz > pf2) continue;
      if (feuerZellen && feuerZellen(f.x, f.z) > 0.35) continue; // verbrannt
      this.setze(f.k, f.m);
    }
    for (const k in this.klassen) for (const t of this.klassen[k].teile) {
      const n = this.klassen[k].n; t.count = n;
      t.instanceMatrix.clearUpdateRanges(); t.instanceMatrix.addUpdateRange(0, n * 16); t.instanceMatrix.needsUpdate = true;
      if (t.instanceColor) { t.instanceColor.clearUpdateRanges(); t.instanceColor.addUpdateRange(0, n * 3); t.instanceColor.needsUpdate = true; }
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
    const n = Math.floor(this.R * 2 / this.A);
    this.n = n;
    const base = new THREE.BufferGeometry();
    // zwei gekreuzte Karten
    const P = [], U = [];
    for (const a of [0, Math.PI / 2, Math.PI / 4 * 1]) {
      if (a === Math.PI / 4) continue;
      const c = Math.cos(a) * 0.5, s = Math.sin(a) * 0.5;
      P.push(-c, 0, -s, c, 0, s, c, 1, s, -c, 0, -s, c, 1, s, -c, 1, -s);
      U.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
    const off = new Float32Array(n * n * 2);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { off[(j * n + i) * 2] = i; off[(j * n + i) * 2 + 1] = j; }
    g.setAttribute('iGitter', new THREE.InstancedBufferAttribute(off, 2));
    g.instanceCount = n * n;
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
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }
  update(cam, zeit, q) {
    this.uni.uMitte.value.set(Math.floor(cam.x / this.A), Math.floor(cam.z / this.A));
    this.uni.uDichte.value = q ? 1 : 0.5;
    // nur zeigen, wenn die Kamera tief genug ist
    this.mesh.visible = cam.y - 0 < 900;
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
  vec2 zelle = uMitte + iGitter - floor(uN*0.5);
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
