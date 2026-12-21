// Gelände: Höhenfeld aus nexus-terrain (Alpen), Splat-Schichten mit echten Bodentexturen aus nexus-assets,
// Fels triplanar (kein Strecken an Steilhängen), Brand-/Magma-Zustand aus dem Feuerfeld.
import * as THREE from 'three';

export const WELT = 2000;          // Meter
export const N = 1025;             // Höhenpunkte pro Seite
export const ZELLE = WELT / (N - 1);

export class Welt {
  constructor() { this.h = null; this.maxH = 0; this.wasser = 0; }

  async laden(base, lader) {
    const [buf, info] = await Promise.all([
      lader.binaer(base + 'hoehe.json'),
      lader.json(base + 'welt.json'),
    ]);
    this.info = info;
    const m = info.manifest;
    this.maxH = m.hoehe_m;
    this.wasser = m.hat_wasser ? m.wasserspiegel_m : -1;
    const u = new Uint16Array(buf);
    this.h = new Float32Array(N * N);
    for (let i = 0; i < N * N; i++) this.h[i] = u[i] / 65535 * this.maxH;

    const tl = (url, lin = true) => lader.textur(url).then(t => {
      t.flipY = false; t.colorSpace = lin ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 4; t.needsUpdate = true; return t;
    });
    [this.splat0, this.splat1, this.normalW, this.farbe] = await Promise.all([
      tl(base + 'splat0.webp'), tl(base + 'splat1.webp'), tl(base + 'normal.webp'), tl(base + 'farbe.jpg', false),
    ]);
    // Höhe als Gleitkomma-Textur (für Gras im Vertex-Shader)
    this.hoeheTex = new THREE.DataTexture(this.h, N, N, THREE.RedFormat, THREE.FloatType);
    this.hoeheTex.minFilter = this.hoeheTex.magFilter = THREE.NearestFilter;
    this.hoeheTex.needsUpdate = true;
  }

  async bodenLaden(texBase, lader) {
    const namen = ['gras', 'wald', 'fels', 'geroell', 'sand', 'schnee', 'asche', 'lava'];
    const bilder = await Promise.all(namen.flatMap(n => [lader.bild(texBase + n + '_albedo.jpg'), lader.bild(texBase + n + '_normal.jpg')]));
    const S = 1024;
    const mach = (off, srgb) => {
      const data = new Uint8Array(S * S * 4 * namen.length);
      const cv = document.createElement('canvas'); cv.width = cv.height = S;
      const cx = cv.getContext('2d', { willReadFrequently: true });
      namen.forEach((_, i) => {
        cx.drawImage(bilder[i * 2 + off], 0, 0, S, S);
        data.set(cx.getImageData(0, 0, S, S).data, i * S * S * 4);
      });
      const t = new THREE.DataArrayTexture(data, S, S, namen.length);
      t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
      t.generateMipmaps = true; t.anisotropy = 8;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.needsUpdate = true;
      return t;
    };
    this.alb = mach(0, true);
    this.nrm = mach(1, false);
  }

  hoehe(x, z) {
    let fx = x / ZELLE, fz = z / ZELLE;
    fx = Math.min(Math.max(fx, 0), N - 1.001); fz = Math.min(Math.max(fz, 0), N - 1.001);
    const ix = fx | 0, iz = fz | 0, tx = fx - ix, tz = fz - iz, h = this.h, i = iz * N + ix;
    const a = h[i] + (h[i + 1] - h[i]) * tx, b = h[i + N] + (h[i + N + 1] - h[i + N]) * tx;
    return a + (b - a) * tz;
  }

  // Strahl gegen Gelände (für Zielen); gibt Punkt oder null
  treffer(o, d, max = 400) {
    let t = 0, step = 2;
    const p = new THREE.Vector3();
    while (t < max) {
      p.copy(o).addScaledVector(d, t);
      if (p.x < 0 || p.z < 0 || p.x > WELT || p.z > WELT) return null;
      const g = Math.max(this.hoehe(p.x, p.z), this.wasser);
      if (p.y < g) {
        let a = t - step, b = t;
        for (let k = 0; k < 8; k++) {
          const m = (a + b) / 2; p.copy(o).addScaledVector(d, m);
          if (p.y < Math.max(this.hoehe(p.x, p.z), this.wasser)) b = m; else a = m;
        }
        return p.copy(o).addScaledVector(d, b);
      }
      t += step; step = Math.min(step * 1.04, 8);
    }
    return null;
  }

  material(feuer) {
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
    const U = this.uniforms = {
      uSplat0: { value: this.splat0 }, uSplat1: { value: this.splat1 }, uNW: { value: this.normalW },
      uFarbe: { value: this.farbe }, uAlb: { value: this.alb }, uNrm: { value: this.nrm },
      uFeuer: { value: feuer.texZustand }, uFluss: { value: feuer.texFluss }, uZeit: { value: 0 },
      uWasser: { value: this.wasser }, uFeuerDa: feuer.spuren,
    };
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, U);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vW;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix * vec4(position,1.0)).xyz;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\n' + TERRAIN_KOPF)
        .replace('#include <map_fragment>', TERRAIN_FARBE)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = tRau;')
        .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(tN,0.0)).xyz);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += tGlut;');
    };
    return mat;
  }

  // Gelände in Kacheln mit 4 Detailstufen und Schürzen (keine Risse zwischen Stufen)
  bauen(scene, feuer) {
    this.mat = this.material(feuer);
    const K = 16, Z = (N - 1) / K; // 64 Zellen pro Kachel
    this.kacheln = [];
    for (let kz = 0; kz < K; kz++) for (let kx = 0; kx < K; kx++) {
      const k = { x0: kx * Z, z0: kz * Z, stufen: [], aktiv: -1 };
      k.mitte = new THREE.Vector3((kx + 0.5) * Z * ZELLE, 0, (kz + 0.5) * Z * ZELLE);
      for (const step of [1, 2, 4, 8]) {
        const m = new THREE.Mesh(this.kachelGeo(k.x0, k.z0, Z, step), this.mat);
        m.receiveShadow = true; m.visible = false; m.matrixAutoUpdate = false;
        scene.add(m); k.stufen.push(m);
      }
      k.mitte.y = this.hoehe(k.mitte.x, k.mitte.z);
      this.kacheln.push(k);
    }
  }

  kachelGeo(x0, z0, Z, step) {
    const n = Z / step + 1, pos = [], nor = [], idx = [];
    const v = (ix, iz, tief) => {
      const gx = Math.min(x0 + ix * step, N - 1), gz = Math.min(z0 + iz * step, N - 1);
      pos.push(gx * ZELLE, this.h[gz * N + gx] - (tief ? 6 * step : 0), gz * ZELLE);
      nor.push(0, 1, 0);
      return pos.length / 3 - 1;
    };
    for (let iz = 0; iz < n; iz++) for (let ix = 0; ix < n; ix++) v(ix, iz, false);
    for (let iz = 0; iz < n - 1; iz++) for (let ix = 0; ix < n - 1; ix++) {
      const a = iz * n + ix, b = a + 1, c = a + n, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    // Schürzen
    const rand = [[0, 0, 1, 0], [0, n - 1, 1, 0], [0, 0, 0, 1], [n - 1, 0, 0, 1]];
    rand.forEach(([sx, sz, dx, dz], r) => {
      for (let i = 0; i < n - 1; i++) {
        const ax = sx + dx * i, az = sz + dz * i, bx = ax + dx, bz = az + dz;
        const a = az * n + ax, b = bz * n + bx, a2 = v(ax, az, true), b2 = v(bx, bz, true);
        if (r === 0 || r === 3) idx.push(a, b, a2, b, b2, a2); else idx.push(a, a2, b, b, a2, b2);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }

  update(cam, zeit, qualitaet, horizont) {
    this.uniforms.uZeit.value = zeit;
    const f = qualitaet ? 1 : 0.6;
    for (const k of this.kacheln) {
      const d = Math.hypot(cam.x - k.mitte.x, (cam.y - k.mitte.y) * 0.5, cam.z - k.mitte.z);
      for (const m of k.stufen) m.renderOrder = 2 + d * 1e-4;   // nach Bäumen und Gras, von vorne nach hinten
      const s = d < 260 * f ? 0 : d < 560 * f ? 1 : d < 1000 * f ? 2 : 3;
      if (s !== k.aktiv) {
        if (k.aktiv >= 0) k.stufen[k.aktiv].visible = false;
        k.stufen[s].visible = true; k.aktiv = s;
      }
      if (horizont) k.stufen[s].visible = !(d > 300 && horizont.verdeckt(k.box ||= k.stufen[0].geometry.boundingBox.clone()));
    }
  }
}

const TERRAIN_KOPF = /* glsl */`
varying vec3 vW;
uniform sampler2D uSplat0, uSplat1, uNW, uFarbe, uFeuer, uFluss;
uniform mediump sampler2DArray uAlb, uNrm;
uniform float uZeit, uWasser, uFeuerDa;
vec3 tN; float tRau; vec3 tGlut;
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<4;i++){ s+=a*vnoise(p); p*=2.03; a*=0.5; } return s; }
vec3 feuerFarbe(float t){
  vec3 c = mix(vec3(0.5,0.04,0.01), vec3(1.0,0.32,0.04), smoothstep(0.0,0.35,t));
  c = mix(c, vec3(1.0,0.72,0.28), smoothstep(0.35,0.6,t));
  c = mix(c, vec3(1.0,0.95,0.85), smoothstep(0.6,0.8,t));
  return mix(c, vec3(0.42,0.62,1.0), smoothstep(0.82,0.97,t));
}
// Ebene Projektion mit Anti-Kachel-Trick (zwei Massstäbe, verdreht)
float tDist, tWy; vec3 tPx, tPy; float tWx1, tWy1;   // Ableitungen vorab: so überspringt die Grafikkarte unnötige Schichten wirklich
vec4 lage(sampler2DArray t, vec2 uv, int L, vec2 dx, vec2 dy){ return textureGrad(t, vec3(uv, L), dx, dy); }
void planar(int L, float k, vec2 p, float w, inout vec3 alb, inout vec2 nt){
  vec2 uv = p / k;
  vec2 dx = tPx.xz / k, dy = tPy.xz / k;
  vec3 a = lage(uAlb, uv, L, dx, dy).rgb;
  if (tDist < 220.0) {   // Anti-Kachel-Mischung nur in der Nähe
    mat2 D = mat2(0.8,-0.6,0.6,0.8);
    vec2 uv2 = D * p / (k*2.7) + 0.37;
    float m = smoothstep(0.3,0.7,vnoise(p*0.035)) * 0.6 * (1.0 - tDist/220.0);
    if (m > 0.004) a = mix(a, lage(uAlb, uv2, L, D*dx/2.7, D*dy/2.7).rgb, m);
  }
  alb += a*w;
  if (tDist < 350.0) nt += (lage(uNrm, uv, L, dx, dy).xy*2.0-1.0)*w;
}
void triplanar(int L, float k, vec3 p, vec3 Ng, float w, inout vec3 alb, inout vec3 nw){
  vec3 b = pow(abs(Ng), vec3(4.0)); b /= (b.x+b.y+b.z);
  // Schichtung verbiegen und gegen eine zweite, gedrehte Lage mischen: keine geraden Zebrastreifen
  vec2 uX = vec2(p.z, p.y + tWy) / k, uZ = vec2(p.x, p.y + tWy) / k, uY = p.xz / k;
  vec2 Xx = vec2(tPx.z, tPx.y + tWx1) / k, Xy = vec2(tPy.z, tPy.y + tWy1) / k;
  vec2 Zx = vec2(tPx.x, tPx.y + tWx1) / k, Zy = vec2(tPy.x, tPy.y + tWy1) / k, Yx = tPx.xz / k, Yy = tPy.xz / k;
  mat2 R = mat2(0.6, -0.8, 0.8, 0.6);
  bool nah = tDist < 500.0;
  vec3 ax = vec3(0.0), ay = vec3(0.0), az = vec3(0.0); vec2 nx = vec2(0.0), ny = vec2(0.0), nz = vec2(0.0);
  if (b.x > 0.01) {
    ax = lage(uAlb, uX, L, Xx, Xy).rgb; nx = lage(uNrm, uX, L, Xx, Xy).xy*2.0-1.0;
    if (nah) ax = mix(ax, lage(uAlb, R*uX*0.43 + 0.3, L, R*Xx*0.43, R*Xy*0.43).rgb, 0.45);
  }
  if (b.y > 0.01) { ay = lage(uAlb, uY, L, Yx, Yy).rgb; ny = lage(uNrm, uY, L, Yx, Yy).xy*2.0-1.0; }
  if (b.z > 0.01) {
    az = lage(uAlb, uZ, L, Zx, Zy).rgb; nz = lage(uNrm, uZ, L, Zx, Zy).xy*2.0-1.0;
    if (nah) az = mix(az, lage(uAlb, R*uZ*0.43 + 0.6, L, R*Zx*0.43, R*Zy*0.43).rgb, 0.45);
  }
  alb += (ax*b.x + ay*b.y + az*b.z)*w;
  nw += (vec3(0.0, nx.y, nx.x)*b.x*0.6 + vec3(ny.x, 0.0, ny.y)*b.y + vec3(nz.x, nz.y, 0.0)*b.z*0.6)*w;
}
`;

const TERRAIN_FARBE = /* glsl */`
vec2 wuv = vW.xz / 2000.0;
tDist = distance(vW, cameraPosition);
tPx = dFdx(vW); tPy = dFdy(vW);
tWy = (vnoise(vW.xz*0.021) - 0.5) * 26.0 + (vnoise(vW.xz*0.07) - 0.5) * 6.0; tWx1 = dFdx(tWy); tWy1 = dFdy(tWy);
vec3 s0 = texture(uSplat0, wuv).rgb, s1 = texture(uSplat1, wuv).rgb;
vec3 Ng = normalize(texture(uNW, wuv).xyz*2.0-1.0);
float w[6]; w[0]=s0.r; w[1]=s0.g; w[2]=s0.b; w[3]=s1.r; w[4]=s1.g; w[5]=s1.b;
// Steilhang immer Fels, mit Rauschen am Übergang
float steil = smoothstep(0.72, 0.52, Ng.y + (vnoise(vW.xz*0.08)-0.5)*0.12);
w[2] = max(w[2], steil); w[0]*=1.0-steil; w[1]*=1.0-steil; w[4]*=1.0-steil;
// Ufer: Sand am Wasser
float ufer = (uWasser>0.0 && vW.y < uWasser+2.6) ? smoothstep(uWasser+2.5, uWasser+0.3, vW.y + vnoise(vW.xz*0.2)*1.2) : 0.0;
w[4] = max(w[4], ufer);
float sum = w[0]+w[1]+w[2]+w[3]+w[4]+w[5] + 1e-4;
float kach[6]; kach[0]=5.0; kach[1]=4.0; kach[2]=14.0; kach[3]=4.0; kach[4]=4.0; kach[5]=8.0;
vec3 alb = vec3(0.0); vec2 nt = vec2(0.0); vec3 nwT = vec3(0.0);
for (int i=0;i<6;i++){
  float wi = w[i]/sum;
  if (wi < 0.02) continue;
  if (i==2 && (tDist < 400.0 || Ng.y < 0.8)) triplanar(2, kach[2], vW, Ng, wi, alb, nwT);
  else planar(i, kach[i], vW.xz, wi, alb, nt);
}
// grossräumige Farbvariation
float var = vnoise(vW.xz*0.012)*0.6 + vnoise(vW.xz*0.031)*0.4;
alb *= 0.82 + 0.36*var;
alb = mix(alb, alb*vec3(1.08,1.0,0.86), smoothstep(0.55,0.75,vnoise(vW.xz*0.004+3.1))*(w[0]/sum));
tN = normalize(Ng + vec3(nt.x, 0.0, nt.y)*0.55 + nwT*0.55);
tRau = mix(0.93, 0.55, ufer*0.6) - (w[5]/sum)*0.25;

// Feuerzustand: r Flammen, g Kohle, b Magma-Glut, a Hitzestau im Fels
tGlut = vec3(0.0);
if (uFeuerDa > 0.5) {
vec2 aD = tPx.xz/7.0, aE = tPy.xz/7.0;
vec2 fuv = wuv + (vec2(vnoise(vW.xz*0.25), vnoise(vW.xz*0.25+7.7))-0.5)*0.0022;
vec4 F = textureLod(uFeuer, fuv, 0.0);
vec4 L = textureLod(uFluss, fuv, 0.0);
if (max(max(F.r, F.g), max(max(F.b, F.a), L.r)) > 0.003) {
vec3 asche = lage(uAlb, vW.xz/7.0, 6, aD, aE).rgb;
float kohle = F.g * (0.75 + 0.25*vnoise(vW.xz*0.6));
alb = mix(alb, asche*0.28, smoothstep(0.0, 0.8, kohle));
float glutRisse = smoothstep(0.62, 0.9, vnoise(vW.xz*0.9 + uZeit*0.05)) * F.g;
float fl = vnoise(vW.xz*0.45 - vec2(0.0, uZeit*1.8));
tGlut = feuerFarbe(0.38 + 0.25*fl) * F.r * (0.4 + 1.6*fl) * 2.2;
tGlut += feuerFarbe(0.3) * glutRisse * 0.6 * (1.0 - F.b);
// Magma: leuchtende Lava mit dunkler Kruste
float lavaN = vnoise(vW.xz*0.35 + vec2(uZeit*0.07, 0.0));
vec3 lavaA = lage(uAlb, vW.xz/10.0, 7, aD*0.7, aE*0.7).rgb;
alb = mix(alb, lavaA*0.5, smoothstep(0.02, 0.3, F.b));
tGlut += mix(vec3(1.0,0.22,0.02), vec3(1.0,0.62,0.15), lavaN) * pow(F.b, 1.3) * (0.7 + 1.8*smoothstep(0.4,0.8,lavaN)) * 4.5;
tGlut += vec3(0.9,0.08,0.01) * F.a * F.a * 1.4;   // Fels glüht rot vor dem Schmelzen
// fliessendes Feuer
float m = smoothstep(0.02, 0.5, L.r);
tGlut += feuerFarbe(L.g) * m * (0.6 + 0.8*fl) * 5.0;
tRau = mix(tRau, 0.6, smoothstep(0.02,0.3,F.b));
} }
diffuseColor.rgb = alb;
`;

// Wasser: leicht spiegelnd, wandernde Wellen (Normalkarte im Code erzeugt)
export function wasser(scene, hoehe) {
  if (hoehe <= 0) return null;
  const S = 256, d = new Uint8Array(S * S * 4);
  const h = new Float32Array(S * S);
  for (let o = 0; o < 6; o++) {
    const f = 2 ** o, a = 1 / f;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++)
      h[y * S + x] += a * Math.sin((x / S) * Math.PI * 2 * f * 3 + Math.sin((y / S) * Math.PI * 2 * f * 2 + o) * 1.7)
        * Math.cos((y / S) * Math.PI * 2 * f * 2 + o * 1.3);
  }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, dx = h[y * S + (x + 1) % S] - h[y * S + (x + S - 1) % S], dy = h[((y + 1) % S) * S + x] - h[((y + S - 1) % S) * S + x];
    const n = new THREE.Vector3(-dx * 2, -dy * 2, 1).normalize();
    d[i * 4] = (n.x * 0.5 + 0.5) * 255; d[i * 4 + 1] = (n.y * 0.5 + 0.5) * 255; d[i * 4 + 2] = (n.z * 0.5 + 0.5) * 255; d[i * 4 + 3] = 255;
  }
  const nt = new THREE.DataTexture(d, S, S); nt.wrapS = nt.wrapT = THREE.RepeatWrapping; nt.repeat.set(60, 60);
  nt.minFilter = THREE.LinearMipmapLinearFilter; nt.magFilter = THREE.LinearFilter; nt.generateMipmaps = true; nt.needsUpdate = true;
  const mat = new THREE.MeshStandardMaterial({ color: 0x1d4a55, roughness: 0.16, metalness: 0.0, transparent: true, opacity: 0.86, normalMap: nt, normalScale: new THREE.Vector2(0.35, 0.35) });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), mat);
  m.rotation.x = -Math.PI / 2; m.position.set(1000, hoehe, 1000); m.receiveShadow = true;
  scene.add(m);
  return { mesh: m, update: (t) => { nt.offset.set(t * 0.004, t * 0.0025); } };
}
