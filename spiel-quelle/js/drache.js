// Glutdrache: Flugsteuerung, Landen/Laufen, Animationen aus dem GLB, Maulposition für den Feueratem.
import * as THREE from 'three';
import { WELT } from './welt.js';
import { vereinfacht, alleDreiecke, stufenIndex } from './lod.js';

const SKALA = 8; // Modell ist 2 m lang -> 16 m Drache
export const KIEFER = { winkel: 0.38 };
let KIEFER_WINKEL = 0.38;

export class Drache {
  static bodenhalt = true;   // nur Tests schalten das ab
  constructor(scene, welt) {
    this.scene = scene; this.welt = welt;
    this.pos = new THREE.Vector3(); this.yaw = 0; this.pitch = 0; this.bank = 0;
    this.tempo = 22; this.boden = false; this.vy = 0; this.flatter = 0;
    this.maul = new THREE.Vector3(); this.maulRichtung = new THREE.Vector3();
    this.kieferAuf = 0; this._q = new THREE.Quaternion();
    this.pitchZiel = 0; this.pitchTempo = 0; this.yawRate = 0; this.zielen = 0; this.blickZiel = null; this.gewicht = {}; this.abhebZeit = 0;
    this.hub = 0; this.hangX = 0; this.hangZ = 0; this._p = new THREE.Vector3();
  }

  laden(gltf) {
    this.root = new THREE.Group();
    const m = gltf.scene; m.scale.setScalar(SKALA);
    m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; if (o.material) o.material.envMapIntensity = 0.8; } });
    this.root.add(m); this.scene.add(this.root); this.modell = m;
    this.mixer = new THREE.AnimationMixer(m);
    this.clips = {};
    for (const c of gltf.animations) this.clips[c.name] = this.mixer.clipAction(c);
    this.spiele('gleiten', 0); this.gewicht.gleiten = 1;
    const kn = {};
    m.traverse(o => { if (o.isBone) { kn[o.name] = o; if (o.name === 'kopf') this.kopf = o; if (o.name === 'kiefer') this.kiefer = o; } });
    this.hals = ['hals1', 'hals2', 'hals3', 'kopf'].map(n => kn[n]).filter(Boolean);
    this.schwanz = ['schwanz1', 'schwanz2', 'schwanz3', 'schwanz4', 'schwanz5', 'schwanz6', 'schwanz7'].map(n => kn[n]).filter(Boolean);
    // Stützpunkte: Abstand der Knochen zum Boden in der Ruhehaltung
    if (this.clips.ruhe) {
      this.clips.ruhe.play(); this.mixer.update(0); this.root.updateMatrixWorld(true);
      this.stuetzen = Object.values(kn).filter(b => /^(fuss|zeh|huefte|brust|hals|kopf|kiefer|schwanz)/.test(b.name)).map(b => {
        const y = Math.max(0, new THREE.Vector3().setFromMatrixPosition(b.matrixWorld).y), fuss = /^(fuss|zeh)/.test(b.name);
        return { b, r: fuss ? y : y * 0.45, rumpf: fuss || /^(huefte|brust)/.test(b.name) };
      });
      this.clips.ruhe.stop();
    }
    this.maulLokal();
    // Detailstufen: das volle Netz (210'000 Dreiecke) nur ganz nah, der Schatten braucht viel weniger
    this.lod = [];
    m.traverse(o => {
      if (!o.isSkinnedMesh) return;
      const g = o.geometry, st = stufenIndex(g, [alleDreiecke(g), vereinfacht(g, 0.45, 0.002), vereinfacht(g, 0.2, 0.004), vereinfacht(g, 0.1, 0.01)]);
      const l = { g, st, n: 0 }; this.lod.push(l);
      const setze = (i) => g.setDrawRange(st[i][0], st[i][1]);
      setze(0);
      o.onBeforeShadow = () => setze(3); o.onAfterShadow = () => setze(l.n);
      l.setze = (i) => { l.n = i; setze(i); };
    });
  }
  stufe(kamera) {
    const d = kamera.distanceTo(this.pos), i = d < 26 ? 0 : d < 60 ? 1 : 2;
    for (const l of this.lod) if (l.n !== i) l.setze(i);
  }

  // Maul = vorderste Vertices, die am Kopf/Kiefer hängen (in Kopf-Knochen-Raum)
  maulLokal() {
    let mesh; this.modell.traverse(o => { if (o.isSkinnedMesh) mesh = o; });
    this.maulImKopf = new THREE.Vector3(0, 0, 0.12);
    if (!mesh || !this.kopf) return;
    const sk = mesh.skeleton, ki = sk.bones.indexOf(this.kopf), kj = sk.bones.indexOf(this.kiefer);
    const pos = mesh.geometry.attributes.position, si = mesh.geometry.attributes.skinIndex, sw = mesh.geometry.attributes.skinWeight;
    const v = new THREE.Vector3(), pts = [];
    for (let i = 0; i < pos.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) { const b = si.getComponent(i, k); if (b === ki || b === kj) w += sw.getComponent(i, k); }
      if (w > 0.6) { v.fromBufferAttribute(pos, i); pts.push(v.clone()); }
    }
    if (!pts.length) return;
    pts.sort((a, b) => b.z - a.z);
    const top = pts.slice(0, Math.max(5, pts.length / 60 | 0));
    const c = new THREE.Vector3(); top.forEach(p => c.add(p)); c.divideScalar(top.length);
    c.z -= 0.01;
    // Bind-Pose -> Kopf-Knochen-Raum
    this.maulImKopf = c.applyMatrix4(mesh.bindMatrix).applyMatrix4(sk.boneInverses[ki]);
    // Kiefer-Öffnungsachse: Querachse des Drachen (Modell-X) im Kiefer-Knochenraum der Bind-Pose
    if (kj >= 0) {
      const bw = sk.boneInverses[kj].clone().invert(), q = new THREE.Quaternion();
      bw.decompose(new THREE.Vector3(), q, new THREE.Vector3());
      this.kieferAchse = new THREE.Vector3(1, 0, 0).applyQuaternion(q.invert()).normalize();
    }
  }

  // Animationen weich mischen: jedes Bild Zielgewichte setzen, die Gewichte gleiten dorthin
  spiele(name, fade = 0.35, tempo = 1) { this.mischZiel = { [name]: [1, tempo] }; this.mischTempo = 1 / Math.max(fade, 0.05); }
  mische(dt) {
    const ziel = this.mischZiel || {}, k = Math.min(1, dt * (this.mischTempo || 3));
    let summe = 0;
    for (const [name, a] of Object.entries(this.clips)) {
      const z = ziel[name] ? ziel[name][0] : 0;
      let w = this.gewicht[name] || 0;
      w += (z - w) * k; if (w < 0.002 && z === 0) w = 0;
      this.gewicht[name] = w; summe += w;
      if (w > 0) {
        if (!a.isRunning()) { a.reset(); a.play(); }
        if (ziel[name]) a.timeScale += (ziel[name][1] - a.timeScale) * k;
      } else if (a.isRunning()) a.stop();
    }
    // normieren, damit die Pose nie "zwischen" zwei Posen einknickt
    for (const [name, a] of Object.entries(this.clips)) if (this.gewicht[name] > 0) a.setEffectiveWeight(this.gewicht[name] / Math.max(summe, 1e-3));
  }
  // Knochenkette zusätzlich um eine Weltachse drehen (nach der Animation)
  dreheKette(knochen, achse, winkel, anteile) {
    const qp = new THREE.Quaternion(), qa = new THREE.Quaternion();
    knochen.forEach((b, i) => {
      const w = winkel * (anteile ? anteile[i] : 1 / knochen.length);
      if (Math.abs(w) < 1e-4) return;
      b.parent.getWorldQuaternion(qp);
      qa.setFromAxisAngle(achse, w);
      b.quaternion.premultiply(qp.clone().invert().multiply(qa).multiply(qp));
      b.updateMatrixWorld(true);
    });
  }

  vorne(v = new THREE.Vector3()) {
    return v.set(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch));
  }

  update(dt, ein, kamYaw, feuert) {
    const W = this.welt, k = ein.tasten;
    const gh = Math.max(W.hoehe(this.pos.x, this.pos.z), W.wasser - 3);
    if (this.boden) this.amBoden(dt, ein, kamYaw, gh, feuert); else this.fliegen(dt, ein, gh, feuert);
    // Weltgrenze
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, 20, WELT - 20);
    this.pos.z = THREE.MathUtils.clamp(this.pos.z, 20, WELT - 20);
    if (this.pos.y > 900) this.pos.y = 900;

    this.neigen(dt);
    this.root.position.copy(this.pos); this.root.position.y += this.hub;
    this.root.rotation.set(0, 0, 0);
    this.root.rotation.order = 'YXZ';
    this.root.rotation.y = this.yaw;
    this.root.rotation.x = -this.pitch * (this.boden ? 0 : 0.85) + this.hangX;
    this.root.rotation.z = -this.bank + this.hangZ;
    // Kiefer-Versatz nicht aufsummieren: vor der Animation die unveränderte Lage wiederherstellen
    if (this.kiefer && this.kieferRoh) this.kiefer.quaternion.copy(this.kieferRoh);
    this.mische(dt);
    this.mixer.update(dt);
    if (this.kiefer) (this.kieferRoh ||= new THREE.Quaternion()).copy(this.kiefer.quaternion);
    this.root.updateMatrixWorld(true);
    this.heben(dt);
    // Schwanz schwingt gegen die Kurve und hängt beim Steigen etwas nach
    if (this.schwanz.length) {
      const hoch = new THREE.Vector3(0, 1, 0).applyQuaternion(this.root.quaternion);
      const quer = new THREE.Vector3(1, 0, 0).applyQuaternion(this.root.quaternion);
      const pend = Math.sin(performance.now() * 0.0016) * 0.06;
      this.dreheKette(this.schwanz, hoch, THREE.MathUtils.clamp(this.yawRate * 0.55, -0.9, 0.9) + pend, [0.1, 0.12, 0.14, 0.16, 0.16, 0.16, 0.16]);
      if (!this.boden) this.dreheKette(this.schwanz, quer, THREE.MathUtils.clamp(this.pitchTempo * 0.35, -0.4, 0.4), null);
    }
    // Hals und Kopf drehen sich zum Ziel, solange er Feuer speit
    this.zielen += ((feuert && this.blickZiel ? 1 : 0) - this.zielen) * Math.min(1, dt * 5);
    if (this.hals.length === 4 && this.zielen > 0.01) {
      const kp = new THREE.Vector3().setFromMatrixPosition(this.kopf.matrixWorld);
      const mund = this.maulImKopf.clone().applyMatrix4(this.kopf.matrixWorld);
      const ist = mund.sub(kp).normalize();
      const soll = this.blickZiel.clone().sub(kp).normalize();
      const vor = this.vorne(); if (this.boden) vor.setY(-0.25).normalize();
      const wv = soll.angleTo(vor); if (wv > 0.75) soll.copy(vor).lerp(soll, 0.75 / wv).normalize();
      const achse = new THREE.Vector3().crossVectors(ist, soll);
      const wink = Math.min(Math.asin(Math.min(1, achse.length())), 0.9);
      if (wink > 0.005) this.dreheKette(this.hals, achse.normalize(), wink * this.zielen, [0.2, 0.25, 0.25, 0.3]);
    }
    // Kiefer öffnen beim Feuern (nach der Animation)
    this.kieferAuf += ((feuert ? 1 : 0) - this.kieferAuf) * Math.min(1, dt * 10);
    if (this.kiefer && this.kieferAchse && this.kieferAuf > 0.01) this.kiefer.quaternion.multiply(this._q.setFromAxisAngle(this.kieferAchse, KIEFER_WINKEL * this.kieferAuf));
    this.root.updateMatrixWorld(true);
    if (this.kopf) {
      this.maul.copy(this.maulImKopf).applyMatrix4(this.kopf.matrixWorld);
    } else this.maul.copy(this.pos).addScaledVector(this.vorne(), 9);
    // Flügel-Abwind für Gras/Bäume
    this.abwind = this.boden ? 0 : THREE.MathUtils.clamp(1.5 - (this.pos.y - gh) / 30, 0, 1) * (this.flatter > 0.5 ? 1.4 : 0.6);
  }

  // Am Boden neigt sich der Drache mit dem Hang
  neigen(dt) {
    let x = 0, z = 0;
    if (this.boden && Drache.bodenhalt) {
      const s = Math.sin(this.yaw), c = Math.cos(this.yaw), L = 3, B = 1.6;
      const h = (q, l) => Math.max(this.welt.hoehe(this.pos.x + c * q + s * l, this.pos.z - s * q + c * l), this.welt.wasser - 2.5);
      const vr = h(B, L), vl = h(-B, L), hr = h(B, -L), hl = h(-B, -L);
      x = -THREE.MathUtils.clamp(Math.atan2((vr + vl - hr - hl) / 2, 2 * L), -0.56, 0.56);
      z = THREE.MathUtils.clamp(Math.atan2((vr + hr - vl - hl) / 2, 2 * B), -0.38, 0.38);
    }
    const k = 1 - Math.exp(-(this.boden ? 7 : 4) * dt);
    this.hangX += (x - this.hangX) * k; this.hangZ += (z - this.hangZ) * k;
  }
  // und wird so weit gehoben, dass Füsse und Rumpf (im Flug auch Kopf und Schwanz) nie im Gelände stecken
  heben(dt) {
    if (!Drache.bodenhalt || !this.stuetzen) { this.hub = 0; return; }
    let tief = 0; const p = this._p;
    for (const s of this.stuetzen) {
      if (this.boden && !s.rumpf) continue;
      p.setFromMatrixPosition(s.b.matrixWorld);
      tief = Math.max(tief, Math.max(this.welt.hoehe(p.x, p.z), this.welt.wasser - 3) + s.r - (p.y - this.hub));
    }
    const alt = this.hub;
    this.hub = tief > alt ? tief : alt + (tief - alt) * Math.min(1, dt * 5);
    this.root.position.y += this.hub - alt; this.root.updateMatrixWorld(true);
  }

  fliegen(dt, ein, gh, feuert) {
    const k = ein.tasten;
    // Lenken: Maus + A/D
    const dreh = (k.KeyA || k.ArrowLeft ? 1 : 0) - (k.KeyD || k.ArrowRight ? 1 : 0);
    // Maus setzt Ziele, der Körper folgt mit Trägheit (kein Zucken bei unruhiger Maus)
    const rohRate = ein.mx * 0.0024 / Math.max(dt, 1e-3) * -1 + dreh * 1.3;
    this.yawRate += (rohRate - this.yawRate) * Math.min(1, dt * 7);
    this.yaw += this.yawRate * dt;
    this.pitchZiel = THREE.MathUtils.clamp((this.pitchZiel ?? this.pitch) - ein.my * 0.0022 + ((k.ArrowUp ? 1 : 0) - (k.ArrowDown ? 1 : 0)) * dt * 1.2, -1.25, 1.05);
    const altP = this.pitch;
    this.pitch += (this.pitchZiel - this.pitch) * Math.min(1, dt * 6);
    this.pitchTempo = (this.pitch - altP) / Math.max(dt, 1e-3);
    this.bank += (THREE.MathUtils.clamp(-this.yawRate * 0.5, -0.95, 0.95) - this.bank) * Math.min(1, dt * 3);

    const schnell = k.ShiftLeft || k.ShiftRight;
    let schub = 0;
    if (k.KeyW) schub = schnell ? 26 : 15;
    if (k.KeyS) this.tempo -= 20 * dt;
    // Schwerkraft entlang der Flugbahn: stürzen beschleunigt, steigen bremst
    this.tempo += (schub - Math.sin(this.pitch) * 9.8 * 0.9) * dt;
    this.tempo -= this.tempo * this.tempo * 0.00028 * dt * 60 * 0.1;
    const max = schnell ? 95 : 60;
    this.tempo = THREE.MathUtils.clamp(this.tempo, 0, max);

    const v = this.vorne();
    const schweben = this.tempo < 9;
    let steig = 0;
    if (k.Space) steig += 11;
    if (k.KeyC || k.ControlLeft) steig -= 11;
    if (schweben) {
      // Schweben: Flügelschlag hält die Höhe
      this.pos.addScaledVector(v.setY(0).normalize(), this.tempo * dt);
      this.pos.y += steig * dt;
    } else {
      this.pos.addScaledVector(v, this.tempo * dt);
      this.pos.y += steig * 0.7 * dt;
      // ohne Schub langsam absinken
      if (!k.KeyW && !k.Space) this.pos.y -= Math.max(0, 14 - this.tempo) * 0.25 * dt;
    }
    // Animation: Gleiten, Flügelschlag und Sturzflug fliessend gemischt
    this.abhebZeit = Math.max(0, this.abhebZeit - dt);
    let schlag = (schweben || k.Space || this.abhebZeit > 0) ? 1 : (k.KeyW ? (this.pitch > -0.3 ? 0.85 : 0.3) : 0);
    if (this.pitch > 0.25 && this.tempo < 30) schlag = Math.max(schlag, 0.7);           // steigen kostet Kraft
    const sturz = THREE.MathUtils.clamp((-this.pitch - 0.45) * 3, 0, 1) * THREE.MathUtils.clamp((this.tempo - 25) / 15, 0, 1);
    this.flatter = schlag;
    const at = this.abhebZeit > 0 ? 1.5 : schweben ? 1.15 : 0.9 + this.tempo / 110 + (k.Space ? 0.25 : 0);
    this.mischZiel = {
      gleiten: [(1 - schlag) * (1 - sturz), 1],
      fliegen: [schlag * (1 - sturz) + 0.001, at],
      sturzflug: [sturz, 1],
    };
    this.mischTempo = 3;

    // Boden
    const fuss = gh + 0.2;
    if (this.pos.y < fuss) {
      if (this.tempo < 26 && this.pitch < 0.4) { this.landen(gh); return; }
      this.pos.y = fuss; this.pitch = Math.max(this.pitch, 0.12);
    }
  }

  landen(gh) {
    this.boden = true; this.pos.y = gh; this.pitch = this.pitchZiel = 0; this.bank = 0; this.tempo = 0; this.vy = 0; this.yawRate = 0;
    this.spiele('ruhe', 0.3);
  }

  abheben() {
    this.boden = false; this.tempo = 10; this.pitch = this.pitchZiel = 0.35; this.pos.y += 1.5; this.abhebZeit = 1.2;
    this.spiele('fliegen', 0.2, 1.5);
  }

  amBoden(dt, ein, kamYaw, gh, feuert) {
    const k = ein.tasten;
    if (k.Space) { this.abheben(); return; }
    const vor = (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0), seit = (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0);
    const renn = k.ShiftLeft || k.ShiftRight;
    let anim = 'ruhe', at = 1;
    const yaw0 = this.yaw;
    if (vor || seit) {
      const ziel = kamYaw + Math.atan2(-seit, vor);
      let d = ziel - this.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * Math.min(1, dt * 5);
      const v = renn ? 17 : 6.5;
      const nx = this.pos.x + Math.sin(this.yaw) * v * dt, nz = this.pos.z + Math.cos(this.yaw) * v * dt;
      const nh = this.welt.hoehe(nx, nz);
      if (nh > this.welt.wasser - 2.5 && nh - gh < v * dt * 1.6) { this.pos.x = nx; this.pos.z = nz; }
      anim = renn ? 'sprinten' : 'laufen'; at = renn ? 1 : 1.1;
    } else {
      // im Stand mit der Maus drehen
      this.yaw -= ein.mx * 0.0022;
    }
    this.pos.y += (Math.max(this.welt.hoehe(this.pos.x, this.pos.z), this.welt.wasser - 2.5) - this.pos.y) * Math.min(1, dt * 12);
    this.yawRate += ((this.yaw - yaw0) / Math.max(dt, 1e-3) - this.yawRate) * Math.min(1, dt * 6);
    this.pitchTempo = 0;
    this.spiele(anim, 0.3, at);
  }
}
