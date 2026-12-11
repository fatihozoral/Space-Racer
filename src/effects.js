import * as THREE from 'three/webgpu';
import { vec3 } from 'three/tsl';

const SLOTS = 12, PIECES = 24;
const FLASH_LIFE = 0.35, PIECE_LIFE = 1.2;

export class Explosions {
  constructor(scene) {
    this.next = 0;                              // pool: the oldest slot is reused

    // flashes: one additive sphere per slot
    const flashGeo = new THREE.SphereGeometry(1, 16, 12);
    this.flashes = [];
    for (let s = 0; s < SLOTS; s++) {
      const mesh = new THREE.Mesh(flashGeo, new THREE.MeshBasicNodeMaterial({
        transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      mesh.material.colorNode = vec3(4, 3, 1.5);   // HDR white-yellow, blooms
      mesh.visible = false;
      scene.add(mesh);
      this.flashes.push({ mesh, age: 0, size: 1 });
    }

    // rock pieces: one InstancedMesh for all slots, slot s owns instances s·24 … s·24 + 23
    const n = SLOTS * PIECES;
    this.pieces = new THREE.InstancedMesh(new THREE.TetrahedronGeometry(1),
      new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 }), n);
    this.pieces.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pieces.frustumCulled = false;
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < n; i++) this.pieces.setColorAt(i, white);   // creates instanceColor
    scene.add(this.pieces);

    this.pPos = [], this.pVel = [], this.pQuat = [], this.pAxis = [];
    for (let i = 0; i < n; i++) {
      this.pPos.push(new THREE.Vector3()); this.pVel.push(new THREE.Vector3());
      this.pQuat.push(new THREE.Quaternion()); this.pAxis.push(new THREE.Vector3());
    }
    this.pSpin = new Float32Array(n);
    this.pSize = new Float32Array(n);
    this.slotAge = new Float32Array(SLOTS).fill(PIECE_LIFE);   // ≥ life: slot idle

    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3(); this._zero = new THREE.Vector3();
    this.update(0);
  }

  spawn(position, color, size) {
    const s = this.next; this.next = (this.next + 1) % SLOTS;

    const f = this.flashes[s];
    f.age = 0; f.size = size;
    f.mesh.position.copy(position);
    f.mesh.visible = true;

    this.slotAge[s] = 0;
    for (let k = 0; k < PIECES; k++) {
      const i = s * PIECES + k;
      const dir = randomUnit(this.pVel[i]);
      this.pPos[i].copy(position).addScaledVector(dir, size * 0.5 * Math.random());
      dir.multiplyScalar(8 + 17 * Math.random());   // 8–25 units/s
      randomUnit(this.pAxis[i]);
      this.pQuat[i].setFromAxisAngle(this.pAxis[i], Math.random() * 2 * Math.PI);
      this.pSpin[i] = 2 + 6 * Math.random();
      this.pSize[i] = size * (0.08 + 0.12 * Math.random());
      this.pieces.setColorAt(i, color);
    }
    this.pieces.instanceColor.needsUpdate = true;
  }

  reset() {
    for (const f of this.flashes) f.mesh.visible = false;
    this.slotAge.fill(PIECE_LIFE);              // every slot idle
    this.update(0);                             // pieces → scale 0
  }

  update(dt) {
    for (const f of this.flashes) {
      if (!f.mesh.visible) continue;
      f.age += dt;
      const t = f.age / FLASH_LIFE;
      if (t >= 1) { f.mesh.visible = false; continue; }
      f.mesh.scale.setScalar(f.size * (0.5 + 1.5 * t));   // grows to size · 2
      f.mesh.material.opacity = 1 - t;
    }

    for (let s = 0; s < SLOTS; s++) {
      const live = this.slotAge[s] < PIECE_LIFE;
      if (live) this.slotAge[s] += dt;
      const shrink = 1 - Math.min(1, this.slotAge[s] / PIECE_LIFE);
      for (let k = 0; k < PIECES; k++) {
        const i = s * PIECES + k;
        if (shrink <= 0) {                      // dead piece: scale 0
          this._m.compose(this.pPos[i], this.pQuat[i], this._zero);
        } else {
          this.pPos[i].addScaledVector(this.pVel[i], dt);
          this._q.setFromAxisAngle(this.pAxis[i], this.pSpin[i] * dt);
          this.pQuat[i].premultiply(this._q);
          this._m.compose(this.pPos[i], this.pQuat[i], this._s.setScalar(this.pSize[i] * shrink));
        }
        this.pieces.setMatrixAt(i, this._m);
      }
    }
    this.pieces.instanceMatrix.needsUpdate = true;
  }
}

function randomUnit(out) {
  const y = Math.random() * 2 - 1, a = Math.random() * 2 * Math.PI, s = Math.sqrt(1 - y * y);
  return out.set(s * Math.cos(a), y, s * Math.sin(a));
}
