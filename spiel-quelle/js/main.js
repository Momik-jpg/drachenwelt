// Drachenflug Testwelt: Start, Laden, Himmel/Licht, Eingabe, Kamera, Spielschleife.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Welt, wasser, WELT } from './welt.js';
import { Vegetation, wind } from './vegetation.js';
import { Drache } from './drache.js';
import { Feuer } from './feuer.js';
import { Voegel } from './voegel.js';

const TEST = new URLSearchParams(location.search).has('test');
const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------ Lader mit Fortschritt
class Lader {
  constructor(gesamt) { this.gesamt = gesamt; this.fertig = 0; this.gltfL = new GLTFLoader(); }
  schritt(name) { this.fertig++; const p = Math.min(1, this.fertig / this.gesamt); $('balken').firstElementChild.style.width = (p * 100).toFixed(0) + '%'; $('status').textContent = `Lade ${name} … ${(p * 100).toFixed(0)} %`; }
  // Binärdaten liegen als Base64 in JSON (der Artefakt-Server liefert nur Web-Dateitypen aus)
  async b64(u) { const r = await fetch(u); if (!r.ok) throw new Error(u); const j = await r.json(); const s = atob(j.daten); const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a.buffer; }
  async binaer(u) { const b = await this.b64(u); this.schritt('Gelände'); return b; }
  async json(u) { const r = await fetch(u); if (!r.ok) throw new Error(u); const j = await r.json(); this.schritt('Weltdaten'); return j; }
  textur(u) { return new Promise((ok, f) => new THREE.TextureLoader().load(u, t => { this.schritt('Texturen'); ok(t); }, undefined, f)); }
  bild(u) { return new Promise((ok, f) => { const i = new Image(); i.onload = () => { this.schritt('Böden'); ok(i); }; i.onerror = f; i.src = u; }); }
  async gltf(u) { const b = await this.b64(u.replace(/\.glb$/, '.json')); return new Promise((ok, f) => this.gltfL.parse(b, '', g => { this.schritt(u.includes('drache') ? 'Glutdrache' : 'Bäume'); ok(g); }, f)); }
}

// ------------------------------------------------------------ Szene
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: TEST });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const kamera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.5, 6000);

// Himmel: eigener ruhiger Verlauf mit kleiner Sonnenscheibe (der three.js-Sky war viel zu hell -> Blendung durch Bloom)
const sonne = new THREE.Vector3();
const elev = 28, azim = 215;
sonne.setFromSphericalCoords(1, THREE.MathUtils.degToRad(90 - elev), THREE.MathUtils.degToRad(azim));
const HORIZONT = new THREE.Color().setRGB(0.58, 0.68, 0.82), ZENIT = new THREE.Color().setRGB(0.11, 0.28, 0.66);
function himmelMesh(r) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uSonne: { value: sonne }, uH: { value: HORIZONT }, uZ: { value: ZENIT } },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }',
    fragmentShader: `uniform vec3 uSonne, uH, uZ; varying vec3 vD;
      void main(){ vec3 d = normalize(vD);
        float h = max(d.y, 0.0);
        vec3 c = mix(uH, uZ, pow(h, 0.55));
        c = mix(c, uH * 0.85, smoothstep(0.0, -0.25, d.y));
        float s = max(dot(d, normalize(uSonne)), 0.0);
        c += vec3(1.0, 0.93, 0.8) * (pow(s, 1500.0) * 2.2 + pow(s, 60.0) * 0.12 + pow(s, 6.0) * 0.06);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  m.frustumCulled = false; m.renderOrder = -10;
  return m;
}
const himmel = himmelMesh(4000); scene.add(himmel);
scene.fog = new THREE.FogExp2(HORIZONT.clone(), 0.0003);
const sonnenLicht = new THREE.DirectionalLight(0xfff0dc, 2.3);
sonnenLicht.castShadow = true;
sonnenLicht.shadow.mapSize.set(2048, 2048);
const sc = sonnenLicht.shadow.camera; sc.left = -170; sc.right = 170; sc.top = 170; sc.bottom = -170; sc.near = 10; sc.far = 1400;
sonnenLicht.shadow.bias = -0.0006; sonnenLicht.shadow.normalBias = 0.6;
scene.add(sonnenLicht, sonnenLicht.target);
const himmelLicht = new THREE.HemisphereLight(0xb8cce6, 0x4a4230, 0.8); scene.add(himmelLicht);
// Umgebungslicht aus dem Himmel
const pmrem = new THREE.PMREMGenerator(renderer);
const envSzene = new THREE.Scene(); envSzene.add(himmelMesh(100));
scene.environment = pmrem.fromScene(envSzene, 0, 1, 1000).texture;
scene.environmentIntensity = 0.6;

// eigenes Bildziel mit 4x MSAA (Kantenglättung), bei 'schnell' ohne
const rtZiel = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rtZiel);
composer.addPass(new RenderPass(scene, kamera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.45, 0.45, 1.8);
composer.addPass(bloom);
composer.addPass(new OutputPass());

addEventListener('resize', () => {
  kamera.aspect = innerWidth / innerHeight; kamera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
});

// ------------------------------------------------------------ Eingabe
const ein = { tasten: {}, mx: 0, my: 0, maus: false, zoom: 34 };
addEventListener('keydown', e => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  ein.tasten[e.code] = true;
  if (e.code === 'KeyQ') { qualitaet = !qualitaet; setzeQualitaet(); meldung(qualitaet ? 'Grafik: hoch' : 'Grafik: schnell'); }
  if (e.code === 'KeyH') $('hilfe').classList.toggle('an');
  if (e.code === 'KeyR' && feuer) { feuer.zuruecksetzen(); meldung('Welt gelöscht, alles wächst nach'); }
});
addEventListener('keyup', e => { ein.tasten[e.code] = false; });
addEventListener('blur', () => { ein.tasten = {}; ein.maus = false; });
const leinwand = renderer.domElement;
let gefangen = false;
leinwand.addEventListener('mousedown', e => {
  if (e.button === 0) ein.maus = true;
  if (!gefangen) { try { const r = leinwand.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (_) { } }
});
addEventListener('mouseup', e => { if (e.button === 0) ein.maus = false; });
document.addEventListener('pointerlockchange', () => { gefangen = document.pointerLockElement === leinwand; if (!gefangen && gestartet) zeigePause(true); });
// ohne Mausfang: Ziehen mit gedrückter rechter Taste lenkt
let letzteMaus = null;
addEventListener('mousemove', e => {
  if (gefangen) { ein.mx += e.movementX; ein.my += e.movementY; }
  else if (e.buttons & 2 && letzteMaus) { ein.mx += e.clientX - letzteMaus[0]; ein.my += e.clientY - letzteMaus[1]; }
  letzteMaus = [e.clientX, e.clientY];
});
addEventListener('wheel', e => { ein.zoom = THREE.MathUtils.clamp(ein.zoom + Math.sign(e.deltaY) * 4, 18, 90); }, { passive: true });
leinwand.addEventListener('contextmenu', e => e.preventDefault());
function zeigePause(an) { $('pause').classList.toggle('an', an); }
$('pause').addEventListener('click', () => { zeigePause(false); try { const r = leinwand.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (_) { } });

let meldTimer;
function meldung(t) { const m = $('meldung'); m.textContent = t; m.style.opacity = 1; clearTimeout(meldTimer); meldTimer = setTimeout(() => m.style.opacity = 0, 2200); }

let qualitaet = true;
function setzeQualitaet() {
  renderer.setPixelRatio(qualitaet ? 1 : 0.75);
  composer.renderTarget1.samples = composer.renderTarget2.samples = qualitaet ? 4 : 0;
  renderer.shadowMap.enabled = qualitaet; sonnenLicht.castShadow = qualitaet;
  bloom.enabled = true;
  composer.setSize(innerWidth, innerHeight);
  scene.traverse(o => { if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(m => m.needsUpdate = true); } });
}

// ------------------------------------------------------------ Laden
const welt = new Welt();
let veg, drache, feuer, wasserObj, voegel, gestartet = false;

async function laden() {
  const L = new Lader(65);
  await welt.laden('assets/welt/', L);
  await welt.bodenLaden('assets/tex/', L);
  veg = new Vegetation(scene, welt);
  const [, drGltf] = await Promise.all([veg.laden('assets/models/', L), L.gltf('assets/models/drache.glb')]);
  $('status').textContent = 'Baue Welt …';
  await new Promise(r => setTimeout(r, 20));
  veg.bauen();
  feuer = new Feuer(scene, welt, veg);
  // Splat-Werte für das Feuerraster aus den Bildern lesen
  const sp = await splatLeser();
  feuer.init(sp);
  welt.bauen(scene, feuer);
  veg.gras.uni.uFeuer.value = feuer.texZustand;
  wasserObj = wasser(scene, welt.wasser);
  drache = new Drache(scene, welt);
  drache.laden(drGltf);
  voegel = new Voegel(scene, welt);
  // Start: über dem Glutdrachen-Punkt aus figuren.json, Blick ins Tal
  const f = { x: 1616, z: 1004 };
  drache.pos.set(f.x, welt.hoehe(f.x, f.z) + 70, f.z);
  drache.yaw = Math.atan2(1000 - f.x, 1000 - f.z) + 0.6; drache.pitch = -0.08; drache.tempo = 26;
  kamYaw = drache.yaw;
  karteVorbereiten();
  // Shader vorkompilieren
  renderer.compile(scene, kamera);
  $('status').textContent = 'Bereit. Klick auf Spielen, dann ins Bild klicken für Maussteuerung.';
  $('los').disabled = false;
  $('los').focus();
}

async function splatLeser() {
  const lade = (u) => new Promise((ok, f) => { const i = new Image(); i.onload = () => ok(i); i.onerror = f; i.src = u; });
  const [a, b] = await Promise.all([lade('assets/welt/splat0.webp'), lade('assets/welt/splat1.webp')]);
  const S = 512, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(a, 0, 0, S, S); const d0 = cx.getImageData(0, 0, S, S).data;
  cx.drawImage(b, 0, 0, S, S); const d1 = cx.getImageData(0, 0, S, S).data;
  return (x, z) => {
    const i = Math.min(S - 1, (x / WELT * S) | 0), j = Math.min(S - 1, (z / WELT * S) | 0), o = (j * S + i) * 4;
    return [d0[o] / 255, d0[o + 1] / 255, d0[o + 2] / 255, d1[o] / 255, d1[o + 1] / 255, d1[o + 2] / 255];
  };
}

// ------------------------------------------------------------ Minikarte
let kartenBild;
function karteVorbereiten() {
  kartenBild = new Image(); kartenBild.src = 'assets/welt/farbe.jpg';
}
function karteZeichnen() {
  const cv = $('karte'), cx = cv.getContext('2d'), S = cv.width, R = 380; // Sichtfeld 760 m
  cx.save(); cx.clearRect(0, 0, S, S);
  cx.translate(S / 2, S / 2); cx.rotate(Math.PI + kamYaw); // Blickrichtung nach oben
  const k = S / (2 * R);
  cx.scale(-k, k);
  cx.translate(-drache.pos.x, -drache.pos.z);
  if (kartenBild.complete) cx.drawImage(kartenBild, 0, 0, WELT, WELT);
  // Brände
  cx.fillStyle = '#ff6a1a';
  for (const t of feuer.brennendeBaeume) cx.fillRect(veg.bx[t] - 4, veg.bz[t] - 4, 8, 8);
  cx.restore();
  cx.fillStyle = '#ffd9a8'; cx.beginPath(); cx.moveTo(S / 2, S / 2 - 14); cx.lineTo(S / 2 - 9, S / 2 + 10); cx.lineTo(S / 2 + 9, S / 2 + 10); cx.fill();
}

// ------------------------------------------------------------ Kamera
let kamYaw = 0, kamPitch = 0.18, kameraBereit = false;
const kamPos = new THREE.Vector3(), blick = new THREE.Vector3(), ziel = new THREE.Vector3();
function kameraFolgen(dt) {
  const d = drache;
  if (d.boden) {
    kamYaw -= ein.mx * 0.0022 * (ein.tasten.KeyW || ein.tasten.KeyS || ein.tasten.KeyA || ein.tasten.KeyD ? 1 : 0);
    kamPitch = THREE.MathUtils.clamp(kamPitch + ein.my * 0.002, -0.3, 1.1);
    if (!(ein.tasten.KeyW || ein.tasten.KeyS || ein.tasten.KeyA || ein.tasten.KeyD)) kamYaw += (d.yaw - kamYaw) * Math.min(1, dt * 2);
  } else {
    let dy = d.yaw - kamYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    kamYaw += dy * Math.min(1, dt * 4);
    kamPitch += (THREE.MathUtils.clamp(-d.pitch * 0.6 + 0.28, -0.5, 0.9) - kamPitch) * Math.min(1, dt * 3);
  }
  const dist = ein.zoom * (d.boden ? 0.8 : 1) + (d.boden ? 0 : d.tempo * 0.08);
  const vorne = new THREE.Vector3(Math.sin(kamYaw), 0, Math.cos(kamYaw));
  ziel.copy(d.pos).add(new THREE.Vector3(0, d.boden ? 7 : 2, 0));
  kamPos.copy(ziel).addScaledVector(vorne, -dist * Math.cos(kamPitch));
  kamPos.y += dist * Math.sin(kamPitch) + 3;
  const g = Math.max(welt.hoehe(kamPos.x, kamPos.z), welt.wasser) + 2.5;
  if (kamPos.y < g) kamPos.y = g;
  if (!kameraBereit) { kamera.position.copy(kamPos); kameraBereit = true; }
  kamera.position.lerp(kamPos, Math.min(1, dt * 8));
  blick.copy(ziel).addScaledVector(vorne, 14);
  if (!d.boden) blick.y -= 6;
  kamera.lookAt(blick);
  // Sichtfeld weitet sich mit dem Tempo (Geschwindigkeitsgefühl)
  const fov = 62 + (d.boden ? 0 : Math.max(0, d.tempo - 30) * 0.22);
  if (Math.abs(fov - kamera.fov) > 0.05) { kamera.fov += (fov - kamera.fov) * Math.min(1, dt * 2); kamera.updateProjectionMatrix(); }
}

// ------------------------------------------------------------ Schleife
const uhr = new THREE.Clock();
let zeit = 0, fpsZ = 0, fpsN = 0, fps = 60;
const zielPunkt = new THREE.Vector3(), tmp = new THREE.Vector3();
function frame(dt) {
  zeit += dt;
  const feuert = gestartet && (ein.maus || ein.tasten.KeyF);
  drache.update(dt, ein, kamYaw, feuert);
  kameraFolgen(dt);
  ein.mx = 0; ein.my = 0;
  // Ziel: Bildmitte auf das Gelände
  tmp.set(0, 0, -1).applyQuaternion(kamera.quaternion);
  const tr = welt.treffer(kamera.position, tmp, 500);
  zielPunkt.copy(tr || tmp.multiplyScalar(300).add(kamera.position));
  if (tr && zielPunkt.distanceTo(drache.maul) < 12) zielPunkt.copy(drache.maul).addScaledVector(drache.vorne(), 40).setY(drache.maul.y - 10);
  drache.blickZiel = zielPunkt;
  feuer.feuert = feuert;
  feuer.update(dt, zeit, drache, zielPunkt, kamera.position);
  wind.drache.value.set(drache.pos.x, drache.pos.y, drache.pos.z, drache.abwind || 0);
  veg.update(kamera, zeit, (x, z) => feuer.kohleBei(x, z), qualitaet);
  welt.update(kamera.position, zeit, qualitaet);
  voegel.update(dt, zeit, drache.pos);
  if (wasserObj) wasserObj.update(zeit);
  // Schatten folgen dem Drachen
  const sp = drache.pos;
  sonnenLicht.position.set(Math.round(sp.x / 4) * 4, sp.y, Math.round(sp.z / 4) * 4).addScaledVector(sonne, 600);
  sonnenLicht.target.position.set(Math.round(sp.x / 4) * 4, sp.y - 20, Math.round(sp.z / 4) * 4);
  // Rauch dämpft das Licht leicht
  feuer.rauchP.uni.uLicht.value.setRGB(1, 0.97, 0.93);
  himmel.position.copy(kamera.position);
  autoQualitaet(dt);
  if (!window.__ohneBild) composer.render(dt);
  hud(dt);
}

// läuft es zu langsam, schaltet die Grafik einmal selbst auf schnell
let langsam = 0, autoGeschaltet = false;
function autoQualitaet(dt) {
  if (autoGeschaltet || TEST || !gestartet) return;
  langsam = dt > 1 / 28 ? langsam + dt : Math.max(0, langsam - dt * 0.5);
  if (langsam > 4) { autoGeschaltet = true; if (qualitaet) { qualitaet = false; setzeQualitaet(); meldung('Grafik auf schnell gestellt (Q für hoch)'); } }
}

function hud(dt) {
  fpsZ += dt; fpsN++;
  if (fpsZ > 0.5) { fps = fpsN / fpsZ; fpsZ = 0; fpsN = 0; }
  const d = drache, gh = welt.hoehe(d.pos.x, d.pos.z);
  $('werte').textContent = `${d.boden ? 'am Boden' : 'fliegt'} · ${(d.tempo * 3.6).toFixed(0)} km/h · ${(d.pos.y - gh).toFixed(0)} m über Grund · ${feuer.brennendeBaeume.size} Bäume brennen · ${fps.toFixed(0)} fps`;
  const h = feuer.atemHitze;
  $('hitzebar').style.width = (h * 100).toFixed(0) + '%';
  $('hitzetext').textContent = h > 0.85 ? 'Blaues Feuer! Schmilzt Stein' : h > 0.55 ? 'Weissglut' : h > 0.01 ? 'Feueratem: halten für mehr Hitze' : 'Feueratem bereit (linke Maus oder F)';
  if ((zeit * 10 | 0) % 2 === 0) karteZeichnen();
}

function schleife() {
  const dt = Math.min(uhr.getDelta(), 1 / 20);
  frame(dt);
  requestAnimationFrame(schleife);
}

$('los').addEventListener('click', () => {
  gestartet = true;
  $('start').classList.add('weg'); $('hud').classList.add('an');
  try { const r = leinwand.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (_) { }
  meldung('Fliege! Halte die linke Maustaste für Feuer');
});

laden().then(() => {
  if (TEST) { window.__bereit = true; return; }
  uhr.getDelta(); schleife();
}).catch(e => { console.error(e); $('status').textContent = 'Fehler beim Laden: ' + e.message; });

// Testzugang (nur ?test): Schritte ohne Echtzeit
window.__spiel = { bloom, scene, renderer, composer, frame, ein, get drache() { return drache; }, get feuer() { return feuer; }, kamera, welt, starte: () => { gestartet = true; $('start').classList.add('weg'); $('hud').classList.add('an'); } };
