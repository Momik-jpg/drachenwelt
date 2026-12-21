// Feueratem als Naturkatastrophe (Port der Unity-Version "Drachenfeuer"):
// - Hitze steigt mit der Haltezeit bis blau
// - Strahl legt "flüssiges Feuer" aufs Gelände, das mit Schwung und hangabwärts fliesst
// - Gras und Wald fangen Feuer, Flächenbrand breitet sich mit Wind und bergauf aus, Bäume verkohlen
// - nur blaues Feuer staut Hitze im Fels -> Magma, das zäh bergab fliesst und abkühlt
import * as THREE from 'three';
import { WELT } from './welt.js';

const G = 512, C = WELT / G;            // Feuerraster 512x512, 3.9 m
export const ZEIT_BIS_BLAU = 5;

export function feuerFarbe(t, out = new THREE.Color()) {
  const ss = (a, b, x) => { x = Math.min(Math.max((x - a) / (b - a), 0), 1); return x * x * (3 - 2 * x); };
  const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  let c = mix([0.5, 0.04, 0.01], [1, 0.32, 0.04], ss(0, 0.35, t));
  c = mix(c, [1, 0.72, 0.28], ss(0.35, 0.6, t));
  c = mix(c, [1, 0.95, 0.85], ss(0.6, 0.8, t));
  c = mix(c, [0.42, 0.62, 1], ss(0.82, 0.97, t));
  return out.setRGB(c[0], c[1], c[2]);
}

// ---------------------------------------------------------------- Partikel (instanzierte Billboards mit Flipbook)
// Flipbooks (8x8, aus der Unity-Version): Flamme R = Hitze, G = Detail, A = Deckung; Rauch R = Licht, A = Deckung.
const P_VS = /* glsl */`
attribute vec3 iPos; attribute vec3 iVel; attribute vec4 iDat; attribute float iTyp; // iDat: Grösse, Temperatur, Alter 0..1, Zufall
uniform float uStreck;
varying vec2 vUv; varying vec4 vD; varying float vTyp;
void main(){
  vUv = position.xy + 0.5; vD = iDat; vTyp = iTyp;
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  vec3 vv = (modelViewMatrix * vec4(iVel, 0.0)).xyz;
  vec2 upV = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xy;
  float lu = length(upV);
  vec2 hoch = lu > 0.2 ? upV / lu : vec2(0.0, 1.0);
  vec2 q = position.xy, achse = hoch;
  float breite = iDat.x, hoehe = iDat.x, sp = length(vv.xy);
  if (iTyp < 0.5) {            // Atem: Flammenzunge zieht hinter dem Partikel her, steigt mit dem Alter auf
    vec2 rueck = sp > 0.5 ? -vv.xy / sp : hoch;
    achse = normalize(mix(rueck, hoch, smoothstep(0.35, 0.95, iDat.z)) + vec2(1e-4));
    float dw = (iDat.w - 0.5) * 1.1;                     // jede Zunge leicht anders geneigt
    achse = mat2(cos(dw), -sin(dw), sin(dw), cos(dw)) * achse;
    hoehe *= 1.1 + min(sp * uStreck, 2.6); breite *= 1.25;
    q.y += 0.3;
  } else if (iTyp < 1.5) {     // Boden-/Baumflamme: steht aufrecht, Fuss am Partikel
    hoehe *= 1.8; q.y += 0.42;
  } else if (iTyp < 2.5) {     // Funke: Strich in Flugrichtung
    achse = sp > 0.1 ? vv.xy / sp : hoch; hoehe *= 1.0 + min(sp * 0.06, 7.0);
  } else {                     // Rauch: zufällig gedreht
    float a = iDat.w * 6.283;
    q = mat2(cos(a), -sin(a), sin(a), cos(a)) * q;
  }
  vec2 rr = vec2(achse.y, -achse.x);
  mv.xy += rr * q.x * breite + achse * q.y * hoehe;
  gl_Position = projectionMatrix * mv;
}`;
const FLIPBOOK = /* glsl */`
uniform sampler2D uTex;
vec4 fbBild(float k, vec2 uv){ vec2 c = vec2(mod(k, 8.0), 7.0 - floor(k / 8.0)); return texture2D(uTex, (c + clamp(uv, 0.008, 0.992)) / 8.0); }
vec4 flipbook(float f, vec2 uv){ f = clamp(f, 0.0, 1.0) * 62.999; float k = floor(f); return mix(fbBild(k, uv), fbBild(k + 1.0, uv), f - k); }
`;
const P_FS_FEUER = /* glsl */`
varying vec2 vUv; varying vec4 vD; varying float vTyp; uniform float uZeit;
${FLIPBOOK}
vec3 feuerFarbe(float t){
  vec3 c = mix(vec3(0.5,0.04,0.01), vec3(1.0,0.32,0.04), smoothstep(0.0,0.35,t));
  c = mix(c, vec3(1.0,0.72,0.28), smoothstep(0.35,0.6,t));
  c = mix(c, vec3(1.0,0.95,0.85), smoothstep(0.6,0.8,t));
  return mix(c, vec3(0.42,0.62,1.0), smoothstep(0.82,0.97,t));
}
void main(){
  if (vTyp > 1.5) {            // Funke
    float d = length((vUv - 0.5) * vec2(2.0, 2.0));
    float a = smoothstep(1.0, 0.0, d); a *= a * (1.0 - vD.z);
    gl_FragColor = vec4(feuerFarbe(vD.y + 0.15) * 3.0 * a, a * 0.25);
    return;
  }
  vec2 uv = vUv; if (vD.w > 0.5) uv.x = 1.0 - uv.x;
  // jede Flamme startet in einem eigenen Abschnitt des Flipbooks
  vec4 t = flipbook(vD.z * 0.85 + fract(vD.w * 7.31) * 0.15, uv);
  float h = t.r, temp = vD.y;
  // heisser Kern, kühlere rote Ränder, russige Spitzen
  float T = temp * (0.5 + 0.62 * h) + (h - 0.5) * 0.1;
  float blau = smoothstep(0.8, 0.9, temp);
  T = mix(T, 0.985 - h * 0.13, blau);                  // Brenner: blauer Mantel, weiss-blauer Kern
  vec3 c = feuerFarbe(clamp(T, 0.0, 1.0));
  c = mix(c, mix(vec3(0.08, 0.25, 1.0), vec3(0.75, 0.88, 1.0), h * h), blau);   // tiefblauer Mantel, heller Kern
  float ein = smoothstep(0.0, 0.05, vD.z);
  float hell = (0.12 + 1.2 * h * h) * ein * (1.0 - 0.7 * blau);
  float deck = t.a * smoothstep(0.0, 0.8, t.a) * ein;
  float decken = vTyp < 0.5 ? 0.32 : 0.5;              // Atemstrahl leuchtet mehr, deckt weniger
  gl_FragColor = vec4(c * hell * deck, deck * decken * (1.0 - 0.5 * blau));
}`;
const P_FS_RAUCH = /* glsl */`
varying vec2 vUv; varying vec4 vD; varying float vTyp; uniform float uZeit; uniform vec3 uLicht;
${FLIPBOOK}
void main(){
  vec4 t = flipbook(vD.z * 0.9 + vD.w * 0.1, vUv);
  float alter = vD.z;
  float a = t.a * smoothstep(0.0, 0.12, alter) * (1.0 - smoothstep(0.55, 1.0, alter)) * 0.62;
  vec3 c = mix(vec3(0.045,0.045,0.05), vec3(0.36,0.35,0.35), t.r) * uLicht;
  c *= 0.75 + 0.35 * vUv.y;                                                   // oben heller (Himmel)
  c += vec3(1.0,0.36,0.08) * vD.y * (1.0 - alter) * (1.0 - alter) * 0.6 * (1.1 - vUv.y);   // von unten angestrahlt
  gl_FragColor = vec4(c, a);
}`;

class Partikel {
  constructor(scene, max, rauch) {
    this.max = max; this.n = 0;
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3); this.dat = new Float32Array(max * 4);
    this.leben = new Float32Array(max); this.alter = new Float32Array(max); this.wachs = new Float32Array(max);
    this.typ = new Float32Array(max); this.auf = new Float32Array(max); this.reib = new Float32Array(max);
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-.5, -.5, 0, .5, -.5, 0, .5, .5, 0, -.5, .5, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.aPos = new THREE.InstancedBufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aVel = new THREE.InstancedBufferAttribute(this.vel, 3).setUsage(THREE.DynamicDrawUsage);
    this.aDat = new THREE.InstancedBufferAttribute(this.dat, 4).setUsage(THREE.DynamicDrawUsage);
    this.aTyp = new THREE.InstancedBufferAttribute(this.typ, 1).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', this.aPos); g.setAttribute('iVel', this.aVel); g.setAttribute('iDat', this.aDat); g.setAttribute('iTyp', this.aTyp);
    g.instanceCount = 0;
    this.uni = { uZeit: { value: 0 }, uStreck: { value: rauch ? 0 : 0.014 }, uLicht: { value: new THREE.Color(1, 1, 1) }, uTex: { value: null } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uni, vertexShader: P_VS, fragmentShader: rauch ? P_FS_RAUCH : P_FS_FEUER,
      transparent: true, depthWrite: false, blending: rauch ? THREE.NormalBlending : THREE.CustomBlending,
      blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(g, mat); this.mesh.frustumCulled = false; this.mesh.visible = false;
    this.mesh.renderOrder = rauch ? 2 : 3;
    scene.add(this.mesh); this.geo = g;
  }
  textur(t) { this.uni.uTex.value = t; }
  // typ 0 Atem (rollt am Boden weiter), 1 Flamme, 2 Funke, 3 Rauch
  neu(x, y, z, vx, vy, vz, gr, wachs, temp, leben, typ, auf = 0, reib = 0.6) {
    if (this.n >= this.max) return -1;
    const i = this.n++, i3 = i * 3, i4 = i * 4;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    this.dat[i4] = gr; this.dat[i4 + 1] = temp; this.dat[i4 + 2] = 0; this.dat[i4 + 3] = Math.random();
    this.leben[i] = leben; this.alter[i] = 0; this.wachs[i] = wachs; this.typ[i] = typ; this.auf[i] = auf; this.reib[i] = reib;
    return i;
  }
  weg(i) {
    const j = --this.n;
    if (i === j) return;
    this.pos.copyWithin(i * 3, j * 3, j * 3 + 3); this.vel.copyWithin(i * 3, j * 3, j * 3 + 3); this.dat.copyWithin(i * 4, j * 4, j * 4 + 4);
    this.leben[i] = this.leben[j]; this.alter[i] = this.alter[j]; this.wachs[i] = this.wachs[j]; this.typ[i] = this.typ[j]; this.auf[i] = this.auf[j]; this.reib[i] = this.reib[j];
  }
  hochladen(zeit) {
    this.geo.instanceCount = this.n; this.uni.uZeit.value = zeit; this.mesh.visible = this.n > 0 && !!this.uni.uTex.value;
    if (!this.n) return;          // sonst würde der ganze leere Puffer hochgeladen
    for (const a of [this.aPos, this.aVel, this.aDat, this.aTyp]) { a.clearUpdateRanges(); a.addUpdateRange(0, this.n * a.itemSize); a.needsUpdate = true; }
  }
}

// ---------------------------------------------------------------- Feuerfeld
export class Feuer {
  constructor(scene, welt, veg) {
    this.scene = scene; this.welt = welt; this.veg = veg;
    const n = G * G;
    const f = () => new Float32Array(n);
    this.brennstoff = f(); this.brand = f(); this.kohle = f(); this.masse = f(); this.hitze = f();
    this.vx = f(); this.vz = f(); this.fels = f(); this.stau = f(); this.magma = f(); this.magmaT = f(); this.hz = f();
    this.n2 = { m: f(), px: f(), pz: f(), h: f() };
    this.zustand = new Uint8Array(n * 4); this.fluss = new Uint8Array(n * 4);
    this.texZustand = new THREE.DataTexture(this.zustand, G, G); this.texFluss = new THREE.DataTexture(this.fluss, G, G);
    for (const t of [this.texZustand, this.texFluss]) { t.magFilter = t.minFilter = THREE.LinearFilter; t.flipY = false; t.needsUpdate = true; }
    this.box = null; // aktives Rechteck [x0,z0,x1,z1]
    this.brennend = new Int32Array(n); this.nBrennend = 0;
    this.atemHitze = 0; this.feuert = false; this.akku = 0; this.zeit = 0;
    this.wind = new THREE.Vector2(0.8, 0.35).normalize();
    this.feuerP = new Partikel(scene, 16000, false);
    this.rauchP = new Partikel(scene, 5000, true);
    const tl = new THREE.TextureLoader();
    tl.load('assets/tex/flamme_fb.png', t => { t.anisotropy = 4; this.feuerP.textur(t); });
    tl.load('assets/tex/rauch_fb.png', t => this.rauchP.textur(t));
    this.lichter = [];
    for (let i = 0; i < 4; i++) { const l = new THREE.PointLight(0xff7a2a, 0, 140, 1.4); scene.add(l); this.lichter.push(l); }
    this.maulLicht = new THREE.PointLight(0xff8a3a, 0, 90, 1.3); scene.add(this.maulLicht);
    this.brennendeBaeume = new Set();
    this.spuren = { value: 0 };   // 1, sobald irgendwo Feuer, Kohle oder Magma liegt (Boden-Shader spart sonst alles)
    this.lichterAn(false);
  }
  lichterAn(an) { if (this.lichtAn === an) return; this.lichtAn = an; for (const l of this.lichter) l.visible = an; this.maulLicht.visible = an; }


  init(splatPixel) {
    // splatPixel(x,z) -> [gras, wald, fels, geroell, sand, schnee]
    const W = this.welt; this.splatPixel = splatPixel;
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const x = (i + 0.5) * C, z = (j + 0.5) * C, k = j * G + i;
      const s = splatPixel(x, z), h = W.hoehe(x, z);
      this.hz[k] = h;
      const nass = h < W.wasser + 0.3;
      this.brennstoff[k] = nass ? 0 : Math.min(1.2, s[0] * 1.0 + s[1] * 1.3 + s[3] * 0.08);
      this.fels[k] = nass ? 0 : Math.min(1, s[2] + s[3] * 0.7 + s[5] * 0.5);
    }
    // Bäume je Zelle (verkettete Liste)
    const V = this.veg;
    this.kopf = new Int32Array(G * G).fill(-1); this.naechster = new Int32Array(V.anzahl).fill(-1);
    for (let t = 0; t < V.anzahl; t++) {
      const k = this.zelle(V.bx[t], V.bz[t]);
      this.naechster[t] = this.kopf[k]; this.kopf[k] = t;
      this.brennstoff[k] = Math.min(1.5, this.brennstoff[k] + 0.25);
    }
  }

  zelle(x, z) {
    const i = Math.min(G - 1, Math.max(0, (x / C) | 0)), j = Math.min(G - 1, Math.max(0, (z / C) | 0));
    return j * G + i;
  }
  kohleBei(x, z) { return this.kohle[this.zelle(x, z)]; }

  zuruecksetzen() {
    this.brand.fill(0); this.kohle.fill(0); this.masse.fill(0); this.hitze.fill(0); this.vx.fill(0); this.vz.fill(0);
    this.stau.fill(0); this.magma.fill(0); this.magmaT.fill(0); this.zustand.fill(0); this.fluss.fill(0);
    this.texZustand.needsUpdate = this.texFluss.needsUpdate = true;
    this.init(this.splatPixel);
    this.veg.zustand.fill(0); this.veg.brennZeit.fill(0); this.veg.dirty = true; this.brennendeBaeume.clear();
    this.box = null; this.feuerP.n = 0; this.rauchP.n = 0; this.spuren.value = 0; this.nBrennend = 0;
  }

  markiere(i, j) {
    if (!this.box) this.box = [i, j, i, j];
    else { const b = this.box; if (i < b[0]) b[0] = i; if (j < b[1]) b[1] = j; if (i > b[2]) b[2] = i; if (j > b[3]) b[3] = j; }
  }

  // flüssiges Feuer an einer Weltposition ablegen (Schwung = Partikelgeschwindigkeit)
  ablegen(x, z, menge, hitze, vx, vz) {
    const i = (x / C) | 0, j = (z / C) | 0;
    if (i < 1 || j < 1 || i >= G - 1 || j >= G - 1) return;
    const k = j * G + i, m0 = this.masse[k], m1 = m0 + menge;
    this.vx[k] = (this.vx[k] * m0 + vx * menge) / m1;
    this.vz[k] = (this.vz[k] * m0 + vz * menge) / m1;
    this.hitze[k] = Math.max(this.hitze[k] * 0.97, (this.hitze[k] * m0 + hitze * menge) / m1);
    this.masse[k] = Math.min(m1, 3);
    this.markiere(i, j);
  }

  baumAnzuenden(t) {
    const V = this.veg;
    if (V.zustand[t] !== 0) return;
    V.zustand[t] = 1; V.brennZeit[t] = 0; this.brennendeBaeume.add(t); V.dirty = true;
  }

  // ---- Simulation, fest 10 Hz
  schritt(dt) {
    if (!this.box) return;
    this.spuren.value = 1;
    const b = this.box, x0 = Math.max(2, b[0] - 3), z0 = Math.max(2, b[1] - 3), x1 = Math.min(G - 3, b[2] + 3), z1 = Math.min(G - 3, b[3] + 3);
    this.box = null;
    const M = this.masse, VX = this.vx, VZ = this.vz, H = this.hitze, HZ = this.hz;
    const nm = this.n2.m, npx = this.n2.px, npz = this.n2.pz, nh = this.n2.h;
    // 1) fliessendes Feuer: Hangabtrieb + Reibung, dann Masse vorwärts verteilen (massenerhaltend)
    for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
      const k = j * G + i; nm[k] = 0; npx[k] = 0; npz[k] = 0; nh[k] = 0;
    }
    const rf = Math.exp(-dt * 0.55);
    for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
      const k = j * G + i, m = M[k];
      if (m < 1e-4) continue;
      const gx = (HZ[k + 1] - HZ[k - 1]) / (2 * C), gz = (HZ[k + G] - HZ[k - G]) / (2 * C);
      let vx = (VX[k] - gx * 9.8 * 1.4 * dt) * rf, vz = (VZ[k] - gz * 9.8 * 1.4 * dt) * rf;
      const sp = Math.hypot(vx, vz); if (sp > 32) { vx *= 32 / sp; vz *= 32 / sp; }
      let fx = i + vx * dt / C, fz = j + vz * dt / C;
      fx = Math.min(Math.max(fx, 1), G - 2.001); fz = Math.min(Math.max(fz, 1), G - 2.001);
      const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz;
      // Masse verbrennt mit der Zeit, auf Wasser sofort (Dampf)
      let mm = m * Math.exp(-dt * (0.28 + (HZ[k] < this.welt.wasser + 0.2 ? 4 : 0)));
      // seitliches Verlaufen: 10 % auf die Nachbarn
      const rest = mm * 0.9, seit = mm * 0.025;
      const ziel = [[iz * G + ix, (1 - tx) * (1 - tz)], [iz * G + ix + 1, tx * (1 - tz)], [(iz + 1) * G + ix, (1 - tx) * tz], [(iz + 1) * G + ix + 1, tx * tz]];
      for (const [q, w] of ziel) { const a = rest * w; nm[q] += a; npx[q] += a * vx; npz[q] += a * vz; nh[q] += a * H[k]; }
      for (const q of [k - 1, k + 1, k - G, k + G]) { nm[q] += seit; npx[q] += seit * vx * 0.5; npz[q] += seit * vz * 0.5; nh[q] += seit * H[k]; }
    }
    const xa = Math.max(1, x0 - 1), za = Math.max(1, z0 - 1), xb = Math.min(G - 2, x1 + 1), zb = Math.min(G - 2, z1 + 1);
    for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
      const k = j * G + i, m = nm[k];
      if (m > 1e-4) { M[k] = Math.min(m, 3); VX[k] = npx[k] / m; VZ[k] = npz[k] / m; H[k] = Math.max(0, nh[k] / m - dt * 0.02); }
      else { M[k] = 0; VX[k] = 0; VZ[k] = 0; }
    }

    // 2) Brand, Ausbreitung, Magma
    const BR = this.brand, BS = this.brennstoff, KO = this.kohle, FE = this.fels, ST = this.stau, MA = this.magma, MT = this.magmaT;
    const wx = this.wind.x, wz = this.wind.y, V = this.veg;
    let nb = 0;
    for (let j = za; j <= zb; j++) for (let i = xa; i <= xb; i++) {
      const k = j * G + i;
      const m = M[k], hz = H[k];
      // Feuerstrom zündet
      if (m > 0.04 && BS[k] > 0.05 && BR[k] < 0.6) BR[k] = 0.6;
      // Magma zündet auch
      const glut = MA[k] * MT[k];
      if (glut > 0.15 && BS[k] > 0.05 && BR[k] < 0.5) BR[k] = 0.5;
      // blaues Feuer staut Hitze im Fels
      if (m > 0.03 && hz > 0.8) ST[k] += dt * Math.min(m, 1.5) * (hz - 0.75) * 10 * (0.25 + FE[k]);
      else ST[k] = Math.max(0, ST[k] - dt * 0.06);
      if (ST[k] > 1) {
        ST[k] = 1;
        if (FE[k] > 0.15) { MA[k] = Math.min(2, MA[k] + dt * 0.9 * FE[k]); MT[k] = 1; KO[k] = 1; }
      }
      if (BR[k] > 0) {
        const b = BR[k];
        if (BS[k] > 0.02) { BS[k] -= dt * 0.05 * b; BR[k] = Math.min(1, b + dt * 0.35); }
        else BR[k] = Math.max(0, b - dt * 0.45);
        KO[k] = Math.min(1, KO[k] + dt * 0.14 * b);
        // Ausbreitung zu Nachbarn: Wind und bergauf schneller
        if (b > 0.35 && BS[k] > 0.02) {
          for (let q = 0; q < 4; q++) {
            const di = q === 0 ? 1 : q === 1 ? -1 : 0, dj = q === 2 ? 1 : q === 3 ? -1 : 0, kk = k + di + dj * G;
            if (BR[kk] > 0 || BS[kk] < 0.08) continue;
            const hang = (HZ[kk] - HZ[k]) / C;
            const p = dt * 0.32 * b * Math.max(0.15, 1 + (di * wx + dj * wz) * 0.7 + hang * 3.5) * BS[kk];
            if (Math.random() < p) { BR[kk] = 0.12; }
          }
        }
        if (b > 0.3) { if (nb < this.brennend.length) this.brennend[nb++] = k; }
        // Bäume in der Zelle fangen Feuer
        if (b > 0.45) for (let t = this.kopf[k]; t >= 0; t = this.naechster[t]) if (V.zustand[t] === 0 && Math.random() < dt * 0.9) this.baumAnzuenden(t);
      }
      if (m > 0.15) for (let t = this.kopf[k]; t >= 0; t = this.naechster[t]) this.baumAnzuenden(t);
      // Magma fliesst zäh zum tiefsten Nachbarn, kühlt in ~35 s ab
      if (MA[k] > 0.01) {
        if (MT[k] > 0) {
          let best = -1, bh = HZ[k] + MA[k] * 1.5;
          for (const kk of [k - 1, k + 1, k - G, k + G]) { const hh = HZ[kk] + MA[kk] * 1.5; if (hh < bh) { bh = hh; best = kk; } }
          if (best >= 0) {
            const f = Math.min(0.35, (HZ[k] + MA[k] * 1.5 - bh) * dt * 0.6) * MA[k] * MT[k];
            MA[k] -= f; MA[best] += f; MT[best] = Math.max(MT[best], MT[k]); KO[best] = 1;
          }
          MT[k] = Math.max(0, MT[k] - dt / 35);
        }
      }
      const aktiv = M[k] > 1e-4 || BR[k] > 0 || ST[k] > 0 || (MA[k] > 0.01 && MT[k] > 0);
      if (aktiv) this.markiere(i, j);
      // Texturen
      const o = k * 4;
      this.zustand[o] = Math.min(255, BR[k] * (BS[k] > 0.02 ? 255 : 90));
      this.zustand[o + 1] = KO[k] * 255;
      this.zustand[o + 2] = Math.min(1, MA[k] * MT[k] * 1.2) * 255;
      this.zustand[o + 3] = ST[k] * 255;
      this.fluss[o] = Math.min(1, M[k]) * 255;
      this.fluss[o + 1] = H[k] * 255;
    }
    this.nBrennend = nb;
    this.texZustand.needsUpdate = true; this.texFluss.needsUpdate = true;
  }

  // ---- pro Frame: Atem, Partikel, brennende Bäume, Lichter
  update(dt, zeit, drache, ziel, kamera) {
    this.zeit = zeit;
    const W = this.welt, FP = this.feuerP, RP = this.rauchP;
    // Atem-Hitze: steigt beim Halten, fällt beim Loslassen schnell
    if (this.feuert) this.atemHitze = Math.min(1, this.atemHitze + dt / ZEIT_BIS_BLAU);
    else this.atemHitze = Math.max(0, this.atemHitze - dt * 0.8);
    const temp = 0.5 + 0.47 * this.atemHitze; // 0.97 = tiefblau
    if (this.feuert) {
      const m = drache.maul;
      let dir = new THREE.Vector3().subVectors(ziel, m).normalize();
      // nie nach hinten speien: Richtung auf einen Kegel um die Blickrichtung des Drachen begrenzen
      const vor = drache.vorne(); if (drache.boden) vor.setY(-0.18).normalize();
      const wink = dir.angleTo(vor), KEGEL = 0.55;
      if (wink > KEGEL) dir = vor.clone().lerp(dir, KEGEL / wink).normalize();
      const tempo = 62 + 40 * this.atemHitze, streu = 0.085 - 0.04 * this.atemHitze;
      const anz = Math.round((650 + 450 * this.atemHitze) * dt);
      const dv = drache.boden ? new THREE.Vector3() : drache.vorne().multiplyScalar(drache.tempo * 0.8);
      for (let n = 0; n < anz; n++) {
        const s = Math.random() * dt;
        const ax = dir.x + (Math.random() - 0.5) * streu * 2, ay = dir.y + (Math.random() - 0.5) * streu * 2, az = dir.z + (Math.random() - 0.5) * streu * 2;
        const v = tempo * (0.85 + Math.random() * 0.3);
        FP.neu(m.x + ax * v * s, m.y + ay * v * s, m.z + az * v * s, ax * v + dv.x, ay * v + dv.y, az * v + dv.z,
          1.2 + Math.random() * 1.6, 3.5 + Math.random() * 4 + 2 * this.atemHitze, temp + (Math.random() - 0.5) * 0.08, 1.8 + Math.random() * 0.7, 0, -13, 0.45);
      }
      // heisser Innenkegel direkt am Maul (bei Blau scharf und weiss-blau wie ein Schweissbrenner)
      const kern = Math.round((60 + 140 * this.atemHitze) * dt);
      for (let n = 0; n < kern; n++) {
        const s = Math.random() * dt, v = tempo * 1.1;
        const ax = dir.x + (Math.random() - 0.5) * streu * 0.8, ay = dir.y + (Math.random() - 0.5) * streu * 0.8, az = dir.z + (Math.random() - 0.5) * streu * 0.8;
        FP.neu(m.x + ax * v * s, m.y + ay * v * s, m.z + az * v * s, ax * v + dv.x, ay * v + dv.y, az * v + dv.z,
          0.35 + Math.random() * 0.4, 2.5, Math.min(1, temp + 0.12), 0.16 + Math.random() * 0.12, 0, 0, 0.2);
      }
      // Funkenregen
      if (Math.random() < dt * 25) FP.neu(m.x, m.y, m.z, dir.x * tempo * 0.7 + (Math.random() - .5) * 12, dir.y * tempo * 0.7 + Math.random() * 6, dir.z * tempo * 0.7 + (Math.random() - .5) * 12, 0.14, 0, 0.7, 1.5 + Math.random(), 2, -9, 0.3);
      if (Math.random() < dt * 20 * Math.max(0, 1 - 2 * this.atemHitze)) RP.neu(m.x + dir.x * 6, m.y + dir.y * 6, m.z + dir.z * 6, dir.x * 18, dir.y * 18 + 2, dir.z * 18, 2, 3, 0.3, 2 + Math.random(), 3, 2);
      this.maulLicht.position.copy(m).addScaledVector(dir, 14);
      feuerFarbe(temp, this.maulLicht.color);
      this.maulLicht.intensity = 60 + 140 * this.atemHitze;
    } else this.maulLicht.intensity *= Math.exp(-dt * 12);

    // Partikel bewegen
    const P = FP.pos, Vv = FP.vel, D = FP.dat;
    for (let i = 0; i < FP.n; i++) {
      const i3 = i * 3, i4 = i * 4;
      FP.alter[i] += dt;
      const a = FP.alter[i] / FP.leben[i];
      if (a >= 1) { FP.weg(i); i--; continue; }
      D[i4 + 2] = a;
      D[i4] += FP.wachs[i] * dt;
      const ty = FP.typ[i];
      const rf = Math.exp(-dt * FP.reib[i]);
      Vv[i3] *= rf; Vv[i3 + 2] *= rf; Vv[i3 + 1] = Vv[i3 + 1] * rf + FP.auf[i] * dt;
      if (ty === 2) { Vv[i3] += this.wind.x * 3 * dt; Vv[i3 + 2] += this.wind.y * 3 * dt; }
      if (ty === 0) {  // Verwirbelung, wächst mit dem Alter
        const tb = 45 * a * dt;
        Vv[i3] += (Math.random() - 0.5) * tb; Vv[i3 + 1] += (Math.random() - 0.5) * tb; Vv[i3 + 2] += (Math.random() - 0.5) * tb;
        if (a > 0.6 && Math.random() < dt * 1.2 * (1.15 - D[i4 + 1])) this.rauchP.neu(P[i3], P[i3 + 1], P[i3 + 2], Vv[i3] * 0.3, Vv[i3 + 1] * 0.3 + 2, Vv[i3 + 2] * 0.3, 2.5, 3.5, 0.25, 3 + Math.random() * 2, 3, 1.5, 0.5);
      }
      P[i3] += Vv[i3] * dt; P[i3 + 1] += Vv[i3 + 1] * dt; P[i3 + 2] += Vv[i3 + 2] * dt;
      if (ty === 0) {
        const g = Math.max(W.hoehe(P[i3], P[i3 + 2]), W.wasser);
        if (P[i3 + 1] < g + 0.6) {
          // Aufprall: Feuer rollt flach weiter und legt Feuerstrom ab
          P[i3 + 1] = g + 0.6;
          const vy = Vv[i3 + 1];
          Vv[i3 + 1] = Math.abs(vy) * 0.08;
          Vv[i3] *= 0.92; Vv[i3 + 2] *= 0.92;
          FP.reib[i] = 1.4; FP.auf[i] = 0.6; D[i4] = Math.max(D[i4], 2.5); FP.wachs[i] = 4;
          this.ablegen(P[i3], P[i3 + 2], 0.011, D[i4 + 1], Vv[i3] * 0.75, Vv[i3 + 2] * 0.75);
          if (Math.random() < 0.02) FP.neu(P[i3], g + 1, P[i3 + 2], (Math.random() - .5) * 8, 6 + Math.random() * 8, (Math.random() - .5) * 8, 0.15, 0, 0.6, 1.5, 2, -6, 0.3);
        }
        // Strahl trifft Baumkronen
        if ((i & 7) === (FP.n & 7)) {
          const k = this.zelle(P[i3], P[i3 + 2]);
          if (this.kopf && P[i3 + 1] < g + 24) for (let t = this.kopf[k]; t >= 0; t = this.naechster[t]) this.baumAnzuenden(t);
        }
      }
    }

    // Simulation 10 Hz
    this.akku += dt;
    while (this.akku >= 0.1) { this.schritt(0.1); this.akku -= 0.1; }

    // Bodenflammen aus brennenden Zellen und Feuerstrom
    const nb = this.nBrennend;
    if (nb > 0) {
      const anz = Math.min(900, nb * 0.6 + 30) * dt * 8;
      for (let n = 0; n < anz; n++) {
        const k = this.brennend[(Math.random() * nb) | 0], i = k % G, j = (k / G) | 0;
        const x = (i + Math.random()) * C, z = (j + Math.random()) * C, g = this.hz[k];
        const b = this.brand[k];
        FP.neu(x, g + 0.4, z, this.wind.x * 1.5, 3 + Math.random() * 4, this.wind.y * 1.5, 1.6 + Math.random() * 2.2 * b, 1.6, 0.42 + Math.random() * 0.15, 0.7 + Math.random() * 0.8, 1, 2.5, 0.8);
        if (Math.random() < 0.09) RP.neu(x, g + 3, z, this.wind.x * 3, 4 + Math.random() * 3, this.wind.y * 3, 5 + Math.random() * 4, 4, 0.5, 7 + Math.random() * 6, 3, 1.2, 0.15);
        if (Math.random() < 0.05) FP.neu(x, g + 1, z, (Math.random() - .5) * 4, 5 + Math.random() * 7, (Math.random() - .5) * 4, 0.12, 0, 0.65, 2 + Math.random() * 2, 2, 1.0, 0.2);
      }
    }
    // Flammen aus dem Feuerstrom (Farbe je Hitze)
    if (this.box) {
      const b = this.box; let ver = 0;
      const flaeche = (b[2] - b[0] + 1) * (b[3] - b[1] + 1);
      const probe = Math.min(2500, flaeche) * dt * 6;
      for (let n = 0; n < probe && ver < 400 * dt * 60; n++) {
        const i = b[0] + ((Math.random() * (b[2] - b[0] + 1)) | 0), j = b[1] + ((Math.random() * (b[3] - b[1] + 1)) | 0), k = j * G + i;
        const m = this.masse[k];
        if (m < 0.03) continue;
        ver++;
        const x = (i + Math.random()) * C, z = (j + Math.random()) * C;
        FP.neu(x, this.hz[k] + 0.3, z, this.vx[k] * 0.6, 2 + Math.random() * 3, this.vz[k] * 0.6, 1.4 + Math.min(m, 1) * 2.5, 2, this.hitze[k], 0.5 + Math.random() * 0.5, 1, 2.2, 0.6);
      }
    }
    // brennende Bäume
    const V = this.veg;
    for (const t of this.brennendeBaeume) {
      V.brennZeit[t] += dt;
      const bt = V.brennZeit[t], s = V.bs[t];
      const hoehe = (V.bKlasse[t].startsWith('fichte') || V.bKlasse[t].startsWith('kiefer') ? 24 : 14) * s;
      const staerke = Math.min(1, bt / 2.5) * (bt > 11 ? Math.max(0, (16 - bt) / 5) : 1);
      const anz = staerke * 70 * dt;
      for (let n = 0; n < anz; n++) {
        const r = Math.random() * 3.2 * s, a = Math.random() * 6.283, y = (0.25 + Math.random() * 0.8) * hoehe;
        FP.neu(V.bx[t] + Math.cos(a) * r, V.by[t] + y, V.bz[t] + Math.sin(a) * r, this.wind.x * 2, 4 + Math.random() * 5, this.wind.y * 2,
          2.5 + Math.random() * 3, 2.2, 0.45 + Math.random() * 0.12, 0.6 + Math.random() * 0.7, 1, 3, 0.8);
      }
      if (Math.random() < staerke * dt * 6) RP.neu(V.bx[t], V.by[t] + hoehe, V.bz[t], this.wind.x * 3, 5, this.wind.y * 3, 6 + Math.random() * 5, 5, 0.6, 9 + Math.random() * 6, 3, 1.0, 0.12);
      if (Math.random() < staerke * dt * 8) FP.neu(V.bx[t], V.by[t] + hoehe * 0.7, V.bz[t], (Math.random() - .5) * 5, 6 + Math.random() * 8, (Math.random() - .5) * 5, 0.13, 0, 0.7, 2.5, 2, 1, 0.2);
      // Baum heizt seine Zelle und Nachbarn
      if (bt > 3 && Math.random() < dt * 2) {
        const k = this.zelle(V.bx[t] + (Math.random() - .5) * 14 + this.wind.x * 6, V.bz[t] + (Math.random() - .5) * 14 + this.wind.y * 6);
        if (this.brennstoff[k] > 0.05 && this.brand[k] < 0.3) { this.brand[k] = 0.4; this.markiere(k % G, (k / G) | 0); }
        for (let tt = this.kopf[k]; tt >= 0; tt = this.naechster[tt]) if (Math.random() < 0.35) this.baumAnzuenden(tt);
      }
      if (bt > 16) { V.zustand[t] = 2; this.brennendeBaeume.delete(t); V.dirty = true; }
    }
    // Rauch
    const RPp = RP.pos, RV = RP.vel, RD = RP.dat;
    for (let i = 0; i < RP.n; i++) {
      const i3 = i * 3, i4 = i * 4;
      RP.alter[i] += dt;
      const a = RP.alter[i] / RP.leben[i];
      if (a >= 1) { RP.weg(i); i--; continue; }
      RD[i4 + 2] = a; RD[i4] += RP.wachs[i] * dt;
      RV[i3] += this.wind.x * 2.2 * dt; RV[i3 + 2] += this.wind.y * 2.2 * dt;
      const rf = Math.exp(-dt * RP.reib[i]);
      RV[i3] *= rf; RV[i3 + 2] *= rf; RV[i3 + 1] = RV[i3 + 1] * rf + RP.auf[i] * dt;
      RPp[i3] += RV[i3] * dt; RPp[i3 + 1] += RV[i3 + 1] * dt; RPp[i3 + 2] += RV[i3 + 2] * dt;
    }
    FP.hochladen(zeit); RP.hochladen(zeit);

    // Lichter auf die nächsten grossen Brandherde
    if (((zeit * 4) | 0) !== this.lichtTakt) {
      this.lichtTakt = (zeit * 4) | 0;
      const kand = [];
      for (let n = 0; n < Math.min(nb, 200); n++) { const k = this.brennend[(Math.random() * nb) | 0]; kand.push(k); }
      for (const t of this.brennendeBaeume) { kand.push(-1 - t); if (kand.length > 400) break; }
      const pos = kand.map(k => k >= 0 ? [(k % G + 0.5) * C, this.hz[k] + 4, ((k / G | 0) + 0.5) * C] : [V.bx[-1 - k], V.by[-1 - k] + 8, V.bz[-1 - k]]);
      pos.sort((a, b) => Math.hypot(a[0] - kamera.x, a[2] - kamera.z) - Math.hypot(b[0] - kamera.x, b[2] - kamera.z));
      const gew = [];
      for (const p of pos) { if (gew.every(q => Math.hypot(q[0] - p[0], q[2] - p[2]) > 50)) gew.push(p); if (gew.length >= 4) break; }
      this.lichter.forEach((l, i) => { l.userData.ziel = gew[i] ? 420 : 0; if (gew[i]) l.position.set(gew[i][0], gew[i][1], gew[i][2]); });
    }
    this.lichter.forEach((l, i) => { const z = (l.userData.ziel || 0) * (0.8 + 0.25 * Math.sin(zeit * 13 + i * 2.1) * Math.sin(zeit * 7.3 + i)); l.intensity += (z - l.intensity) * Math.min(1, dt * 4); });
    this.lichterAn(this.feuert || this.maulLicht.intensity > 0.3 || this.lichter.some(l => l.intensity > 0.3 || l.userData.ziel > 0));
  }
}
