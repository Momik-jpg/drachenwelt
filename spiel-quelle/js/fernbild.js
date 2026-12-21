// Ferne Bäume als Bilder: jeder Baum wird beim Laden aus 32 Richtungen vom vollen Modell fotografiert (Farbe und
// Oberflächenrichtung). Weit weg reicht dann eine Karte aus zwei Dreiecken. Licht, Dunst und Brandfarbe rechnen weiter echt.
import * as THREE from 'three';

const RI = 8, HO = 4, KACHEL = 128;                 // 8 Himmelsrichtungen x 4 Höhen, Bildpunkte je Ansicht
const HOEHEN = [0, 22, 45, 68].map(g => g * Math.PI / 180);

const BACK_VS = 'varying vec2 vUv; varying vec3 vN; void main(){ vUv = uv; vN = normal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const BACK_FS = `uniform sampler2D tBild; uniform vec3 uFarbe; uniform float uSchnitt, uArt, uHat; varying vec2 vUv; varying vec3 vN;
void main(){
  vec4 t = uHat > 0.5 ? texture2D(tBild, vUv) : vec4(1.0);
  if (t.a < uSchnitt) discard;
  vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
  gl_FragColor = vec4(uArt < 0.5 ? sqrt(clamp(t.rgb * uFarbe, 0.0, 1.0)) : n * 0.5 + 0.5, 1.0);
}`;

/** baeume: [{ name, teile: [{ g, mat }] }] */
export function fernbilder(renderer, baeume) {
  const B = RI * HO * KACHEL / 2, H = baeume.length * 2 * KACHEL;      // je Baum zwei Zeilen zu 16 Ansichten
  const machZiel = () => new THREE.WebGLRenderTarget(B, H, { samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 2 });
  const ziele = [machZiel(), machZiel()], alt = renderer.getRenderTarget(), auto = renderer.autoClear, sch = renderer.shadowMap.autoUpdate, farbe = renderer.getClearColor(new THREE.Color()), alpha = renderer.getClearAlpha();
  const kam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), mitten = [], sz = new THREE.Scene(), d = new THREE.Vector3();
  renderer.autoClear = false; renderer.shadowMap.autoUpdate = false;
  for (const z of ziele) z.scissorTest = true;
  baeume.forEach((b, nr) => {
    const box = new THREE.Box3(); for (const t of b.teile) { t.g.computeBoundingBox(); box.union(t.g.boundingBox); }
    const m = box.getCenter(new THREE.Vector3()); let r = 0; const p = new THREE.Vector3();
    for (const t of b.teile) { const a = t.g.attributes.position; for (let i = 0; i < a.count; i++) r = Math.max(r, p.fromBufferAttribute(a, i).distanceToSquared(m)); }
    r = Math.sqrt(r) * 1.03; mitten.push([m, r]);
    const teile = b.teile.map(t => { const u = { tBild: { value: t.mat.map }, uFarbe: { value: t.mat.color }, uSchnitt: { value: t.mat.alphaTest || 0 }, uArt: { value: 0 }, uHat: { value: t.mat.map ? 1 : 0 } };
      const x = new THREE.Mesh(t.g, new THREE.ShaderMaterial({ uniforms: u, vertexShader: BACK_VS, fragmentShader: BACK_FS, side: t.mat.side })); x.frustumCulled = false; sz.add(x); return x; });
    kam.left = -r; kam.right = r; kam.top = r; kam.bottom = -r; kam.near = 0; kam.far = 4 * r; kam.updateProjectionMatrix();
    for (let art = 0; art < 2; art++) {
      const z = ziele[art]; for (const t of teile) t.material.uniforms.uArt.value = art;
      for (let h = 0; h < HO; h++) for (let a = 0; a < RI; a++) {
        const w = a / RI * 2 * Math.PI, c = Math.cos(HOEHEN[h]); d.set(Math.sin(w) * c, Math.sin(HOEHEN[h]), Math.cos(w) * c);
        kam.position.copy(m).addScaledVector(d, 2 * r); kam.up.set(0, 1, 0); kam.lookAt(m); kam.updateMatrixWorld();
        const x = ((h % 2) * RI + a) * KACHEL, y = (nr * 2 + (h >> 1)) * KACHEL;
        z.viewport.set(x, y, KACHEL, KACHEL); z.scissor.set(x, y, KACHEL, KACHEL); renderer.setRenderTarget(z);
        renderer.setClearColor(0, 0);
        renderer.clear(); renderer.render(sz, kam);
      }
    }
    for (const t of teile) { sz.remove(t); t.material.dispose(); }
  });
  renderer.setRenderTarget(alt); renderer.setClearColor(farbe, alpha); renderer.autoClear = auto; renderer.shadowMap.autoUpdate = sch;

  const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, alphaTest: 0.4, side: THREE.DoubleSide }); mat.alphaToCoverage = true; mat.defines = { FERNBILD: '' };
  mat.onBeforeCompile = (s) => {
    s.uniforms.tFarbe = { value: ziele[0].texture }; s.uniforms.tRichtung = { value: ziele[1].texture };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 iMitte; attribute float iBaum; varying vec2 vK; varying vec4 vAns, vGew; varying vec3 vR, vO, vZ; varying float vBaum;`)
      .replace('#include <begin_vertex>', `
  vec3 transformed; { mat3 im = mat3(instanceMatrix); vec3 M = (instanceMatrix * vec4(iMitte.xyz, 1.0)).xyz; float gr = length(im[0]);
  vec3 dw = cameraPosition - M; vec3 dl = normalize(dw * im / gr + vec3(1e-4, 0.0, 1e-4));       // Blickrichtung im Baum
  float az = atan(dl.x, dl.z) / 6.2831853 * ${RI}.0; az = az < 0.0 ? az + ${RI}.0 : az; float a0 = mod(floor(az), ${RI}.0), at = smoothstep(0.25, 0.75, fract(az));
  float el = clamp(asin(clamp(dl.y, -1.0, 1.0)) / ${(HOEHEN[1]).toFixed(5)}, 0.0, ${HO - 1}.0); float e0 = min(floor(el), ${HO - 2}.0), et = smoothstep(0.25, 0.75, el - e0);
  vAns = vec4(a0, mod(a0 + 1.0, ${RI}.0), e0, e0 + 1.0); vGew = vec4((1.0-at)*(1.0-et), at*(1.0-et), (1.0-at)*et, at*et);
  vec3 re = normalize(cross(vec3(0.0, 1.0, 0.0), dl)), ob = cross(dl, re);
  transformed = iMitte.xyz + (re * position.x + ob * position.y) * iMitte.w; vK = position.xy * 0.5 + 0.5; vBaum = iBaum;
  mat3 nm = mat3(viewMatrix) * im / gr; vR = nm[0]; vO = nm[1]; vZ = nm[2]; }`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D tFarbe, tRichtung; varying vec2 vK; varying vec4 vAns, vGew; varying vec3 vR, vO, vZ; varying float vBaum; vec3 fnR;
vec2 fk(float a, float e){ vec2 k = clamp(vK, 0.012, 0.988); return vec2((mod(e, 2.0) * ${RI}.0 + a + k.x) / ${RI * 2}.0, (vBaum * 2.0 + floor(e * 0.5) + k.y) / ${baeume.length * 2}.0); }`)
      .replace('#include <map_fragment>', `
  vec2 gx = dFdx(vK) / vec2(${RI * 2}.0, ${baeume.length * 2}.0), gy = dFdy(vK) / vec2(${RI * 2}.0, ${baeume.length * 2}.0); vec4 fc = vec4(0.0); fnR = vec3(0.0); 
  { vec2 u; vec4 t; 
    #define ANS(A,E,G) if (G > 0.003) { u = fk(A, E); t = textureGrad(tFarbe, u, gx, gy); fc += t * G; t = textureGrad(tRichtung, u, gx, gy); fnR += (t.xyz - 0.5 * t.a) * G; }
    ANS(vAns.x, vAns.z, vGew.x) ANS(vAns.y, vAns.z, vGew.y) ANS(vAns.x, vAns.w, vGew.z) ANS(vAns.y, vAns.w, vGew.w) }
  float stufe = max(0.0, 0.5 * log2(max(dot(gx, gx) * ${B * B}.0, dot(gy, gy) * ${H * H}.0) + 1e-9));
  vec3 fg = fc.rgb / max(fc.a, 1e-3); diffuseColor = vec4(diffuseColor.rgb * fg * fg, clamp(fc.a * (1.0 + 0.18 * stufe), 0.0, 1.0));`)
      .replace('#include <normal_fragment_begin>', `float faceDirection = 1.0; vec3 fnl = normalize(fnR + 1e-4); vec3 normal = normalize(vR * fnl.x + vO * fnl.y + vZ * fnl.z); vec3 nonPerturbedNormal = normal;`);
  };
  // je Baumart eine Karte mit eigener Mitte und Nummer
  const karte = (nr) => {
    const [m, r] = mitten[nr], g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    g.setAttribute('iMitte', new THREE.Float32BufferAttribute([0, 1, 2, 3].flatMap(() => [m.x, m.y, m.z, r]), 4)); g.setAttribute('iBaum', new THREE.Float32BufferAttribute([nr, nr, nr, nr], 1)); g.setIndex([0, 1, 2, 0, 2, 3]);
    return g;
  };
  return { mat, karte, radius: (nr) => mitten[nr][1], ziele };
}

// Horizont rund um die Kamera: was ganz hinter einem Hügel steht, wird nicht gezeichnet.
const SEKT = 256, SCHR = 60, WEITE = 1500;
export class Horizont {
  constructor(welt) { this.welt = welt; this.t = new Float32Array(SEKT * SCHR); this.x = 1e9; this.y = 0; this.z = 0; this.s = new Float32Array(SEKT); this.c = new Float32Array(SEKT); for (let i = 0; i < SEKT; i++) { const w = i / SEKT * 2 * Math.PI; this.s[i] = Math.sin(w); this.c[i] = Math.cos(w); } }
  // Entfernung zum Schritt i: nahe dicht, ferne weit
  static weite(i) { return 12 + (WEITE - 12) * (i / (SCHR - 1)) ** 1.6; }
  setze(cam) {
    if ((cam.x - this.x) ** 2 + (cam.z - this.z) ** 2 < 1 && Math.abs(cam.y - this.y) < 1) return;
    this.x = cam.x; this.y = cam.y; this.z = cam.z; const auge = cam.y + 5, W = this.welt, T = this.t;      // 5 m Reserve bis zur nächsten Rechnung
    this.d ||= Float32Array.from({ length: SCHR }, (_, i) => Horizont.weite(i));
    for (let a = 0; a < SEKT; a++) { let st = -9; const s = this.s[a], c = this.c[a]; for (let i = 0; i < SCHR; i++) { const d = this.d[i], x = cam.x + s * d, z = cam.z + c * d; if (x >= 0 && z >= 0 && x <= 2000 && z <= 2000) { const h = (W.hoehe(x, z) - 3 - auge) / d; if (h > st) st = h; } T[a * SCHR + i] = st; } }
  }
  // Kasten ganz hinter dem Gelände?
  verdeckt(b) {
    const mx = (b.min.x + b.max.x) / 2 - this.x, mz = (b.min.z + b.max.z) / 2 - this.z, r = Math.hypot(b.max.x - b.min.x, b.max.z - b.min.z) / 2, d = Math.hypot(mx, mz), nah = d - r - 4;
    if (nah < 40) return false;
    const o = b.max.y - (this.y + 5) + 5, st = o / (o > 0 ? nah : d + r), i = Math.floor((SCHR - 1) * ((Math.min(nah, WEITE) - 12) / (WEITE - 12)) ** (1 / 1.6)); if (i < 1) return false;
    const w = Math.atan2(mx, mz) / (2 * Math.PI) * SEKT, br = Math.asin(Math.min(1, (r + 4) / d)) / (2 * Math.PI) * SEKT + 1;
    for (let a = Math.floor(w - br); a <= Math.ceil(w + br); a++) if (this.t[((a % SEKT + SEKT) % SEKT) * SCHR + i] <= st + 0.002) return false;
    return true;
  }
}
