// Vogelschwärme: kreisen über dem Tal, flattern, weichen dem Drachen aus.
import * as THREE from 'three';

export class Voegel {
  constructor(scene, welt) {
    this.welt = welt;
    const g = new THREE.BufferGeometry();
    // Körper + zwei Flügel (Flügelspitzen x = ±1 werden im Shader bewegt)
    g.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, 0.5, -1, 0, -0.1, 0, 0, -0.3,
      0, 0, 0.5, 0, 0, -0.3, 1, 0, -0.1,
      0, 0, -0.3, -0.25, 0, -0.7, 0.25, 0, -0.7,
    ], 3));
    g.computeVertexNormals();
    this.schwaerme = [];
    const anz = 9, je = 14;
    this.mesh = new THREE.InstancedMesh(g, new THREE.MeshLambertMaterial({ color: 0x1d1c1e, side: THREE.DoubleSide }), anz * je);
    this.mesh.material.onBeforeCompile = (s) => {
      s.uniforms.uZeit = this.zeit = { value: 0 };
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uZeit;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
        float ph = instanceMatrix[3].x*0.37 + instanceMatrix[3].z*0.21;
        transformed.y += abs(position.x) * sin(uZeit*11.0 + ph) * 0.9;`);
    };
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    const zufall = (a, b) => a + Math.random() * (b - a);
    for (let s = 0; s < anz; s++) {
      const mx = zufall(300, 1700), mz = zufall(300, 1700);
      const sw = { mitte: new THREE.Vector3(mx, welt.hoehe(mx, mz) + zufall(60, 140), mz), r: zufall(60, 160), w: zufall(0.08, 0.16) * (Math.random() < 0.5 ? -1 : 1), ph: zufall(0, 6.28), voegel: [], flucht: new THREE.Vector3() };
      for (let v = 0; v < je; v++) sw.voegel.push({ o: new THREE.Vector3(zufall(-12, 12), zufall(-4, 4), zufall(-12, 12)), p: new THREE.Vector3(), alt: new THREE.Vector3() });
      this.schwaerme.push(sw);
    }
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.s = new THREE.Vector3(1.1, 1.1, 1.1);
  }
  update(dt, zeit, drachePos) {
    if (this.zeit) this.zeit.value = zeit;
    let i = 0;
    const dir = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), m4 = new THREE.Matrix4();
    for (const sw of this.schwaerme) {
      const a = sw.ph + zeit * sw.w;
      // Flucht vor dem Drachen
      const d = drachePos.distanceTo(sw.mitte);
      if (d < 90) sw.flucht.add(new THREE.Vector3().subVectors(sw.mitte, drachePos).setY(20).normalize().multiplyScalar(dt * 40));
      sw.flucht.multiplyScalar(Math.exp(-dt * 0.15));
      const zentrum = new THREE.Vector3(sw.mitte.x + Math.cos(a) * sw.r, sw.mitte.y + Math.sin(a * 2.3) * 8, sw.mitte.z + Math.sin(a) * sw.r).add(sw.flucht);
      for (const v of sw.voegel) {
        v.alt.copy(v.p);
        v.p.set(zentrum.x + v.o.x + Math.sin(zeit * 0.7 + v.o.z) * 3, zentrum.y + v.o.y + Math.sin(zeit * 1.3 + v.o.x) * 1.5, zentrum.z + v.o.z + Math.cos(zeit * 0.6 + v.o.x) * 3);
        dir.subVectors(v.p, v.alt);
        if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
        m4.lookAt(v.alt, v.p, up);
        this.q.setFromRotationMatrix(m4);
        // lookAt zeigt mit -Z auf das Ziel, Vogel fliegt +Z
        this.q.multiply(new THREE.Quaternion().setFromAxisAngle(up, Math.PI));
        this.m.compose(v.p, this.q, this.s);
        this.mesh.setMatrixAt(i++, this.m);
      }
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
