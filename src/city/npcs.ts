import * as THREE from 'three';
import type { NavGraph } from './nav';
import { terrainHeight, rng } from '../core/heightmap';
import { mergeParts } from '../core/geo';

interface Agent {
  a: number;
  b: number;
  t: number;
  v: number;
  lane: number;
  wait: number;
}

const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);
const FLOCK = new THREE.Vector3();
const P = new THREE.Vector3();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const M = new THREE.Matrix4();

const SHIRTS = [0xe4634f, 0x3f7fb8, 0xe4d24f, 0x4fa87a, 0xb46fb3, 0xe08a3c];

function personGeometry(): THREE.BufferGeometry {
  const parts: { g: THREE.BufferGeometry; c: number }[] = [];
  const legs = (dx: number) => {
    const g = new THREE.BoxGeometry(0.17, 0.8, 0.22);
    g.translate(dx, 0.4, 0);
    parts.push({ g, c: 0x2e3a48 });
  };
  legs(-0.12);
  legs(0.12);
  const torso = new THREE.BoxGeometry(0.46, 0.62, 0.27);
  torso.translate(0, 1.1, 0);
  parts.push({ g: torso, c: 0xffffff });
  for (const dx of [-0.3, 0.3]) {
    const arm = new THREE.BoxGeometry(0.13, 0.56, 0.16);
    arm.translate(dx, 1.12, 0);
    parts.push({ g: arm, c: 0xffffff });
  }
  const head = new THREE.SphereGeometry(0.135, 7, 6);
  head.translate(0, 1.56, 0);
  parts.push({ g: head, c: 0xe8c9a8 });
  const hair = new THREE.BoxGeometry(0.24, 0.1, 0.24);
  hair.translate(0, 1.66, 0);
  parts.push({ g: hair, c: 0x2b2118 });
  return mergeParts(parts);
}

function cyclistGeometry(): THREE.BufferGeometry {
  const parts: { g: THREE.BufferGeometry; c: number }[] = [];
  for (const dz of [-0.52, 0.52]) {
    const wheel = new THREE.CylinderGeometry(0.34, 0.34, 0.05, 12);
    wheel.rotateZ(Math.PI / 2);
    wheel.translate(0, 0.34, dz);
    parts.push({ g: wheel, c: 0x2a2f35 });
    const rim = new THREE.TorusGeometry(0.3, 0.03, 4, 12);
    rim.rotateY(Math.PI / 2);
    rim.translate(0, 0.34, dz);
    parts.push({ g: rim, c: 0x8a9298 });
  }
  const frame = new THREE.BoxGeometry(0.09, 0.09, 1.05);
  frame.translate(0, 0.62, 0);
  parts.push({ g: frame, c: 0x2fb3a6 });
  const seatPost = new THREE.BoxGeometry(0.08, 0.42, 0.08);
  seatPost.translate(0, 0.78, -0.32);
  parts.push({ g: seatPost, c: 0x2fb3a6 });
  const bar = new THREE.BoxGeometry(0.42, 0.06, 0.06);
  bar.translate(0, 0.95, 0.46);
  parts.push({ g: bar, c: 0x8a9298 });
  const torso = new THREE.BoxGeometry(0.42, 0.55, 0.26);
  torso.rotateX(-0.22);
  torso.translate(0, 1.2, -0.06);
  parts.push({ g: torso, c: 0xffffff });
  const head = new THREE.SphereGeometry(0.14, 7, 6);
  head.translate(0, 1.62, 0.05);
  parts.push({ g: head, c: 0xe8c9a8 });
  const legL = new THREE.BoxGeometry(0.14, 0.5, 0.16);
  legL.rotateX(0.5);
  legL.translate(-0.14, 0.75, 0.1);
  parts.push({ g: legL, c: 0x2e3a48 });
  const legR = new THREE.BoxGeometry(0.14, 0.5, 0.16);
  legR.rotateX(-0.5);
  legR.translate(0.14, 0.75, -0.15);
  parts.push({ g: legR, c: 0x2e3a48 });
  return mergeParts(parts);
}

function birdGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0, -0.5, 0.12, -0.28, -0.5, 0.12, 0.28,
    0, 0, 0, 0.5, 0.12, 0.28, 0.5, 0.12, -0.28,
  ], 3));
  g.computeVertexNormals();
  return mergeParts([{ g, c: 0x39404a }]);
}

export class Crowd {
  group = new THREE.Group();
  peds: Agent[] = [];
  bikes: Agent[] = [];
  private pedMeshes: THREE.InstancedMesh[] = [];
  private perMesh = 0;
  private bikeMesh!: THREE.InstancedMesh;
  private birdMesh!: THREE.InstancedMesh;
  private birds: { cx: number; cz: number; r: number; y: number; a: number; w: number; s: number }[] = [];
  private rnd = rng(9081);

  constructor(private walk: NavGraph, private bike: NavGraph, pedCount = 96, bikeCount = 30) {
    this.group.name = 'npcs';
    this.makeAgents(this.peds, walk, pedCount, 1.1, 1.6);
    this.makeAgents(this.bikes, bike, bikeCount, 4.2, 6.2);

    const pedGeo = personGeometry();
    this.perMesh = Math.ceil(pedCount / SHIRTS.length);
    for (const shirt of SHIRTS) {
      const mat = new THREE.MeshStandardMaterial({
        vertexColors: true, roughness: 0.85, color: shirt,
      });
      const m = new THREE.InstancedMesh(pedGeo, mat, this.perMesh);
      m.castShadow = true;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      this.pedMeshes.push(m);
      this.group.add(m);
    }

    this.bikeMesh = new THREE.InstancedMesh(
      cyclistGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.2 }),
      bikeCount,
    );
    this.bikeMesh.castShadow = true;
    this.bikeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.bikeMesh);

    // pássaros em pequenos bandos
    const birdCount = 44;
    this.birdMesh = new THREE.InstancedMesh(
      birdGeometry(),
      new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9 }),
      birdCount,
    );
    this.birdMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.group.add(this.birdMesh);
    const flocks = [
      { x: -100, z: -12, r: 24 },
      { x: -20, z: 20, r: 30 },
      { x: 138, z: 40, r: 22 },
      { x: -60, z: -100, r: 20 },
      { x: 40, z: 60, r: 26 },
    ];
    for (let i = 0; i < birdCount; i++) {
      const f = flocks[i % flocks.length];
      this.birds.push({
        cx: f.x + (this.rnd() - 0.5) * 6,
        cz: f.z + (this.rnd() - 0.5) * 6,
        r: f.r * (0.5 + this.rnd() * 0.6),
        y: 14 + this.rnd() * 12,
        a: this.rnd() * Math.PI * 2,
        w: 0.16 + this.rnd() * 0.12,
        s: 0.85 + this.rnd() * 0.4,
      });
    }
  }

  private makeAgents(list: Agent[], g: NavGraph, count: number, vMin: number, vMax: number) {
    for (let i = 0; i < count; i++) {
      const a = Math.floor(this.rnd() * g.nodes.length);
      const nbrs = g.adj[a];
      if (!nbrs || !nbrs.length) {
        i--;
        continue;
      }
      const b = nbrs[Math.floor(this.rnd() * nbrs.length)];
      list.push({
        a, b, t: this.rnd(), v: vMin + this.rnd() * (vMax - vMin),
        lane: (this.rnd() - 0.5) * 2.4, wait: 0,
      });
    }
  }

  private step(list: Agent[], g: NavGraph, dt: number) {
    for (const ag of list) {
      if (ag.wait > 0) {
        ag.wait -= dt;
        continue;
      }
      const A = g.nodes[ag.a];
      const B = g.nodes[ag.b];
      const len = Math.hypot(B.x - A.x, B.z - A.z) || 1;
      ag.t += (ag.v * dt) / len;
      while (ag.t >= 1) {
        ag.t -= 1;
        const from = ag.a;
        ag.a = ag.b;
        const nbrs = g.adj[ag.a];
        if (!nbrs.length) break;
        let pick = nbrs[Math.floor(this.rnd() * nbrs.length)];
        if (nbrs.length > 1 && this.rnd() < 0.72) {
          // 72% das vezes prefere seguir em frente (evita ficar indo e voltando)
          const cur = g.nodes[ag.a];
          const back = g.nodes[from];
          const heading = Math.atan2(cur.x - back.x, cur.z - back.z);
          let best = -2;
          for (const nid of nbrs) {
            const n = g.nodes[nid];
            const d = Math.atan2(n.x - cur.x, n.z - cur.z);
            let diff = Math.abs(heading - d);
            if (diff > Math.PI) diff = Math.PI * 2 - diff;
            const score = Math.cos(diff);
            if (score > best) {
              best = score;
              pick = nid;
            }
          }
        }
        ag.b = pick;
        if (this.rnd() < 0.03) ag.wait = 0.6 + this.rnd() * 1.8;
      }
    }
  }

  private writeInstances(list: Agent[], g: NavGraph, mesh: THREE.InstancedMesh) {
    for (let i = 0; i < list.length; i++) {
      const ag = list[i];
      const A = g.nodes[ag.a];
      const B = g.nodes[ag.b];
      const dx = B.x - A.x;
      const dz = B.z - A.z;
      const len = Math.hypot(dx, dz) || 1;
      const x = A.x + dx * ag.t - (dz / len) * ag.lane;
      const z = A.z + dz * ag.t + (dx / len) * ag.lane;
      P.set(x, terrainHeight(x, z) + 0.18, z);
      Q.setFromAxisAngle(UP, Math.atan2(dx, dz));
      M.compose(P, Q, ONE);
      mesh.setMatrixAt(i, M);
    }
    mesh.count = list.length;
  }

  /** Posições [x, z, x, z, ...] de pedestres e ciclistas — usadas pelos sensores urbanos. */
  peoplePositions(out: number[]) {
    out.length = 0;
    this.collectPositions(this.peds, this.walk, out);
    this.collectPositions(this.bikes, this.bike, out);
    return out;
  }

  private collectPositions(list: Agent[], g: NavGraph, out: number[]) {
    for (const ag of list) {
      const A = g.nodes[ag.a];
      const B = g.nodes[ag.b];
      const dx = B.x - A.x;
      const dz = B.z - A.z;
      const len = Math.hypot(dx, dz) || 1;
      out.push(A.x + dx * ag.t - (dz / len) * ag.lane, A.z + dz * ag.t + (dx / len) * ag.lane);
    }
  }

  update(dt: number, time: number) {
    this.step(this.peds, this.walk, dt);
    this.step(this.bikes, this.bike, dt);

    const per = this.perMesh;
    for (let c = 0; c < this.pedMeshes.length; c++) {
      const mesh = this.pedMeshes[c];
      const slice = this.peds.slice(c * per, (c + 1) * per);
      this.writeInstances(slice, this.walk, mesh);
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.writeInstances(this.bikes, this.bike, this.bikeMesh);
    this.bikeMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.birds.length; i++) {
      const b = this.birds[i];
      b.a += b.w * dt;
      P.set(b.cx + Math.cos(b.a) * b.r, b.y + Math.sin(time * 0.8 + i) * 0.9, b.cz + Math.sin(b.a) * b.r);
      E.set(0, -b.a, Math.sin(time * 7 + i * 1.7) * 0.35);
      Q.setFromEuler(E);
      M.compose(P, Q, FLOCK.set(b.s, b.s, b.s));
      this.birdMesh.setMatrixAt(i, M);
    }
    this.birdMesh.instanceMatrix.needsUpdate = true;
  }
}
