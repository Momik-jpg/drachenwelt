// Bildaufbau: Szene -> Leuchten (Bloom) -> Ausgabe. Gleiche Rechnung wie EffectComposer + UnrealBloom + OutputPass,
// aber ohne das zweite Schreiben ins 4x-geglättete Bildziel. Dazu die automatische Auflösung:
// nur wenn die Grafikkarte 60 Bilder/s nicht schafft, wird die 3D-Szene etwas kleiner gerechnet und
// scharf hochgezogen. Alle Effekte, Bäume und Schatten bleiben an.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

class Leuchten extends UnrealBloomPass {
  render(renderer, quelle) {
    const q = this.fsQuad, H = this.renderTargetsHorizontal, V = this.renderTargetsVertical;
    this.highPassUniforms.tDiffuse.value = quelle.texture;
    this.highPassUniforms.luminosityThreshold.value = this.threshold;
    q.material = this.materialHighPassFilter; renderer.setRenderTarget(this.renderTargetBright); q.render(renderer);
    let ein = this.renderTargetBright;
    for (let i = 0; i < this.nMips; i++) {
      const m = q.material = this.separableBlurMaterials[i];
      m.uniforms.colorTexture.value = ein.texture; m.uniforms.direction.value = UnrealBloomPass.BlurDirectionX;
      renderer.setRenderTarget(H[i]); q.render(renderer);
      m.uniforms.colorTexture.value = H[i].texture; m.uniforms.direction.value = UnrealBloomPass.BlurDirectionY;
      renderer.setRenderTarget(V[i]); q.render(renderer);
      ein = V[i];
    }
    const c = this.compositeMaterial; q.material = c;
    c.uniforms.bloomStrength.value = this.strength; c.uniforms.bloomRadius.value = this.radius; c.uniforms.bloomTintColors.value = this.bloomTintColors;
    renderer.setRenderTarget(H[0]); q.render(renderer);
    return H[0].texture;
  }
}

const AUSGABE = /* glsl */`
precision highp float;
uniform sampler2D tBild, tLeuchten; uniform vec2 uPixel; uniform float uSchaerfe, uLeuchten;
#include <tonemapping_pars_fragment>
#include <colorspace_pars_fragment>
varying vec2 vUv;
vec3 hole(vec2 uv, vec3 l){ return sRGBTransferOETF(vec4(ACESFilmicToneMapping(texture2D(tBild, uv).rgb + l), 1.0)).rgb; }
void main(){
  vec3 l = uLeuchten > 0.5 ? texture2D(tLeuchten, vUv).rgb : vec3(0.0);
  vec3 c = hole(vUv, l);
  if (uSchaerfe > 0.0) {       // nur bei verkleinertem 3D-Bild: Kanten nachschärfen, ohne Säume
    vec3 a = hole(vUv + vec2(uPixel.x, 0.0), l), b = hole(vUv - vec2(uPixel.x, 0.0), l);
    vec3 d = hole(vUv + vec2(0.0, uPixel.y), l), e = hole(vUv - vec2(0.0, uPixel.y), l);
    vec3 lo = min(c, min(min(a,b), min(d,e))), hi = max(c, max(max(a,b), max(d,e)));
    c = clamp(c + (c - (a+b+d+e)*0.25) * uSchaerfe, lo, hi);
  }
  gl_FragColor = vec4(c, 1.0);
}`;

export const STUFEN = [1, 0.85, 0.75, 0.67, 0.6];

export class Bild {
  constructor(renderer, scene, kamera) {
    this.renderer = renderer; this.scene = scene; this.kamera = kamera; this.skala = 1; this.b = innerWidth; this.h = innerHeight;
    this.ziel = new THREE.WebGLRenderTarget(this.b, this.h, { type: THREE.HalfFloatType, samples: 4, resolveDepthBuffer: false });
    this.bloom = new Leuchten(new THREE.Vector2(this.b, this.h), 0.45, 0.45, 1.8);
    this.aus = new FullScreenQuad(new THREE.RawShaderMaterial({
      uniforms: { tBild: { value: null }, tLeuchten: { value: null }, uPixel: { value: new THREE.Vector2() }, uSchaerfe: { value: 0 }, uLeuchten: { value: 1 }, toneMappingExposure: { value: 1 } },
      vertexShader: 'precision highp float; uniform mat4 modelViewMatrix, projectionMatrix; attribute vec3 position; attribute vec2 uv; varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: AUSGABE, depthTest: false, depthWrite: false,
    }));
    // Messung und Automatik
    this.auto = true; this.stufe = 0; this.gpuMs = 0; this.bildMs = 16.7; this.offen = [];
    this.gl = renderer.getContext(); this.tq = this.gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.zeit = 0; this.n = 0; this.proben = 0; this.ruhe = 0; this.warte = 4;
    this.masse();
  }
  masse() {
    const b = Math.max(1, Math.round(this.b * this.skala)), h = Math.max(1, Math.round(this.h * this.skala));
    this.ziel.setSize(b, h); this.bloom.setSize(b, h);
  }
  setSize(b, h) { this.b = b; this.h = h; this.masse(); }
  setSkala(s) { if (s === this.skala) return; this.skala = s; this.masse(); }
  setGlaettung(n) { if (this.ziel.samples !== n) { this.ziel.samples = n; this.ziel.dispose(); } }

  render() {
    const r = this.renderer, gl = this.gl; let q = null;
    if (this.tq && this.offen.length < 4) { q = gl.createQuery(); gl.beginQuery(this.tq.TIME_ELAPSED_EXT, q); }
    r.setRenderTarget(this.ziel); r.render(this.scene, this.kamera);
    const alt = r.autoClear; r.autoClear = false;
    const u = this.aus.material.uniforms;
    u.uLeuchten.value = this.bloom.enabled ? 1 : 0;
    if (this.bloom.enabled) u.tLeuchten.value = this.bloom.render(r, this.ziel);
    u.tBild.value = this.ziel.texture; u.uPixel.value.set(1 / this.ziel.width, 1 / this.ziel.height);
    u.uSchaerfe.value = this.skala < 1 ? 0.45 : 0; u.toneMappingExposure.value = r.toneMappingExposure;
    r.setRenderTarget(null); this.aus.render(r);
    r.autoClear = alt;
    if (q) { gl.endQuery(this.tq.TIME_ELAPSED_EXT); this.offen.push(q); }
    while (this.offen.length && gl.getQueryParameter(this.offen[0], gl.QUERY_RESULT_AVAILABLE)) {
      const a = this.offen.shift();
      if (!gl.getParameter(this.tq.GPU_DISJOINT_EXT)) { const ms = gl.getQueryParameter(a, gl.QUERY_RESULT) / 1e6; this.gpuMs = this.proben++ ? this.gpuMs * 0.85 + ms * 0.15 : ms; }
      gl.deleteQuery(a);
    }
  }

  // einmal je Bild mit der echten Bilddauer (Sekunden)
  regeln(dt) {
    if (dt > 1.8) return;                                    // Fenster war im Hintergrund
    this.zeit += dt; this.n++;
    if (this.zeit < 0.75 || this.n < 4) return;
    this.bildMs = this.zeit / this.n * 1000; this.ruhe += this.zeit; this.zeit = 0; this.n = 0;
    if (!this.auto) { if (this.stufe) { this.stufe = 0; this.setSkala(1); } return; }
    const gpu = this.tq && this.proben > 5 ? this.gpuMs : 0;
    let s = this.stufe;
    if (gpu) {
      if (gpu > 16.5) while (s < STUFEN.length - 1 && gpu * (STUFEN[s] / STUFEN[this.stufe]) ** 2 > 15) s++;
      else if (s > 0 && this.ruhe > 3 && gpu * (STUFEN[s - 1] / STUFEN[s]) ** 2 < 14) s--;
    } else if (this.bildMs > 19.5) { if (s < STUFEN.length - 1) { s++; if (this.hoch) this.warte = Math.min(60, this.warte * 2); } this.hoch = false; }
    else if (this.bildMs < 17.4 && s > 0 && this.ruhe > this.warte) { s--; this.hoch = true; }
    if (s !== this.stufe) { this.stufe = s; this.ruhe = 0; this.proben = 0; this.setSkala(STUFEN[s]); }
  }
}
