import * as THREE from 'three';
import { BLOCKS, GREENHOUSE, PARK, ROADS } from './layout';
import { terrainHeight, rng } from '../core/heightmap';
import { GeoBatch, mergeParts, pad, vcMaterial } from '../core/geo';
import { PAL } from '../core/palette';

const POND = { x: -108, z: -18, r: 13 };

interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

function inRect(x: number, z: number, r: Rect, m = 1.5) {
  return x > r.x0 - m && x < r.x1 + m && z > r.z0 - m && z < r.z1 + m;
}

function palmGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.16, 0.28, 7.2, 6);
  trunk.translate(0, 3.6, 0);
  parts.push(trunk);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const frond = new THREE.BoxGeometry(0.28, 0.1, 3.4);
    frond.translate(0, 0, 1.7);
    frond.rotateX(-0.42);
    frond.rotateY(a);
    frond.translate(0, 7.2, 0);
    parts.push(frond);
  }
  return white(parts);
}

function treeGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.18, 0.3, 2.6, 5);
  trunk.translate(0, 1.3, 0);
  parts.push(trunk);
  const c1 = new THREE.IcosahedronGeometry(2.6, 0);
  c1.translate(0, 4.2, 0);
  parts.push(c1);
  const c2 = new THREE.IcosahedronGeometry(1.9, 0);
  c2.translate(1.1, 5.4, -0.6);
  parts.push(c2);
  const c3 = new THREE.IcosahedronGeometry(1.7, 0);
  c3.translate(-1.2, 5.0, 0.7);
  parts.push(c3);
  return white(parts);
}

function mangroveGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const g = new THREE.IcosahedronGeometry(1.5 + (i % 2) * 0.5, 0);
    g.translate(Math.cos(a) * 1.2, 1.5 + (i % 2) * 0.5, Math.sin(a) * 1.2);
    parts.push(g);
  }
  return white(parts);
}

/** Uma geometria por tipo de planta; a cor vem da instância (setColorAt). */
function white(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return mergeParts(list.map((g) => ({ g, c: 0xffffff })));
}

export function buildGreenery(occupied: Rect[]): { group: THREE.Group } {
  const rnd = rng(7721);
  const trees: { x: number; z: number; s: number; tone: number }[] = [];
  const palms: { x: number; z: number; s: number; tone: number }[] = [];
  const mangroves: { x: number; z: number; s: number }[] = [];

  const blocked: Rect[] = [
    { x0: GREENHOUSE.x - GREENHOUSE.w / 2, z0: GREENHOUSE.z - GREENHOUSE.d / 2, x1: GREENHOUSE.x + GREENHOUSE.w / 2, z1: GREENHOUSE.z + GREENHOUSE.d / 2 },
    // praça pavimentada a leste da estufa: fica livre de mata para destacar a rotunda
    { x0: GREENHOUSE.x + GREENHOUSE.w / 2 + 3, z0: PARK.z0 + 1, x1: PARK.x1 - 1, z1: PARK.z1 - 1 },
    ...occupied,
  ];
  const free = (x: number, z: number, m = 2) => !blocked.some((r) => inRect(x, z, r, m));

  // —— parque central: mata dispersa + alameda de palmeiras ——
  for (let i = 0; i < 240; i++) {
    const x = PARK.x0 + 4 + rnd() * (PARK.x1 - PARK.x0 - 8);
    const z = PARK.z0 + 4 + rnd() * (PARK.z1 - PARK.z0 - 8);
    if (Math.hypot(x - POND.x, z - POND.z) < POND.r + 3) continue;
    if (!free(x, z, 3)) continue;
    trees.push({ x, z, s: 0.8 + rnd() * 0.7, tone: rnd() });
    if (trees.length > 120) break;
  }
  for (let i = 0; i < 18; i++) {
    const x = PARK.x0 + 6 + i * 5.6;
    for (const z of [PARK.z0 + 5.5, PARK.z1 - 5.5]) {
      if (free(x, z, 2)) palms.push({ x, z, s: 0.85 + rnd() * 0.25, tone: rnd() });
    }
  }

  // —— pátios das quadras ——
  for (const b of BLOCKS) {
    if (b.kind === 'parque' || b.kind === 'hidrico' || b.kind === 'orla') continue;
    const cx = (b.x0 + b.x1) / 2;
    const cz = (b.z0 + b.z1) / 2;
    const n = b.kind === 'tech' ? 3 : 6;
    for (let i = 0; i < n; i++) {
      const x = cx + (rnd() - 0.5) * (b.x1 - b.x0 - 14);
      const z = cz + (rnd() - 0.5) * (b.z1 - b.z0 - 14);
      if (!free(x, z, 3.5)) continue;
      if (rnd() < 0.25) palms.push({ x, z, s: 0.8 + rnd() * 0.3, tone: rnd() });
      else trees.push({ x, z, s: 0.7 + rnd() * 0.5, tone: rnd() });
    }
  }

  // —— arborização de ruas locais (faixa entre pista e calçada) ——
  for (const r of ROADS) {
    if (r.main) continue;
    const len = r.to - r.from;
    const n = Math.floor(len / 17);
    for (let i = 0; i < n; i++) {
      const along = r.from + (i + 0.5) * (len / n);
      for (const s of [-1, 1]) {
        const off = r.width / 2 + 1.15;
        const x = r.dir === 'ns' ? r.at + s * off : along;
        const z = r.dir === 'ns' ? along : r.at + s * off;
        if (!free(x, z, 1.2)) continue;
        if (rnd() < 0.18) palms.push({ x, z, s: 0.75 + rnd() * 0.2, tone: rnd() });
        else trees.push({ x, z, s: 0.62 + rnd() * 0.3, tone: rnd() });
      }
    }
  }

  // —— coqueiral da orla ——
  for (let i = 0; i < 26; i++) {
    const z = -122 + i * 11.6;
    const x = 138.5 + (rnd() - 0.5) * 2.4;
    palms.push({ x, z, s: 0.95 + rnd() * 0.35, tone: rnd() });
  }

  // —— manguezal nas duas margens do Capibaribe ——
  for (let i = 0; i < 150; i++) {
    const x = -285 + rnd() * 420;
    const z = -152 + rnd() * 9; // margem sul, junto à cidade
    if (x > 118) continue;
    mangroves.push({ x, z, s: 0.7 + rnd() * 0.9 });
  }
  for (let i = 0; i < 240; i++) {
    const x = -290 + rnd() * 430;
    const z = -196 - rnd() * 24; // margem norte (manguezal)
    mangroves.push({ x, z, s: 0.75 + rnd() * 1.15 });
  }

  const group = new THREE.Group();
  group.name = 'vegetacao';

  const treeMesh = new THREE.InstancedMesh(
    treeGeometry(),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }),
    trees.length,
  );
  treeMesh.castShadow = true;
  treeMesh.receiveShadow = true;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const col = new THREE.Color();
  trees.forEach((t, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
    m.compose(
      new THREE.Vector3(t.x, terrainHeight(t.x, t.z), t.z),
      q,
      new THREE.Vector3(t.s, t.s * (0.9 + rnd() * 0.35), t.s),
    );
    treeMesh.setMatrixAt(i, m);
    col.setHex(PAL.leaf[Math.floor(t.tone * PAL.leaf.length) % PAL.leaf.length]);
    treeMesh.setColorAt(i, col);
  });
  treeMesh.instanceMatrix.needsUpdate = true;

  const palmMesh = new THREE.InstancedMesh(
    palmGeometry(),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
    palms.length,
  );
  palmMesh.castShadow = true;
  palms.forEach((p, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
    m.compose(
      new THREE.Vector3(p.x, terrainHeight(p.x, p.z), p.z),
      q,
      new THREE.Vector3(p.s, p.s, p.s),
    );
    palmMesh.setMatrixAt(i, m);
    col.setHex(p.tone < 0.5 ? PAL.palmLeaf : 0x8fb85a);
    palmMesh.setColorAt(i, col);
  });
  palmMesh.instanceMatrix.needsUpdate = true;

  const mangMesh = new THREE.InstancedMesh(
    mangroveGeometry(),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }),
    mangroves.length,
  );
  mangroves.forEach((mg, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
    m.compose(new THREE.Vector3(mg.x, terrainHeight(mg.x, mg.z) - 0.3, mg.z), q, new THREE.Vector3(mg.s, mg.s, mg.s));
    mangMesh.setMatrixAt(i, m);
    col.setHex(0x4a7a45);
    mangMesh.setColorAt(i, col);
  });
  mangMesh.instanceMatrix.needsUpdate = true;

  group.add(treeMesh, palmMesh, mangMesh);

  // canteiros e gramados
  const b = new GeoBatch();
  // o gramado termina antes da praça pavimentada a leste da estufa,
  // para não haver duas superfícies disputando a mesma cota
  const plazaEdge = GREENHOUSE.x + GREENHOUSE.w / 2 + 5.8;
  b.add(pad(PARK.x0 + 3, PARK.z0 + 3, plazaEdge, PARK.z1 - 3, 0.12, PAL.grass));
  b.add(pad(GREENHOUSE.x - GREENHOUSE.w / 2 - 6, GREENHOUSE.z - GREENHOUSE.d / 2 - 6, GREENHOUSE.x + GREENHOUSE.w / 2 + 6, GREENHOUSE.z + GREENHOUSE.d / 2 + 6, 0.06, 0x7fa86a));
  for (let i = 0; i < 5; i++) {
    const z = 58 + i * 14;
    b.add(pad(-146, z, -104, z + 6, 0.14, 0x86ab6c));
    b.add(pad(66, z, 118, z + 6, 0.14, 0x86ab6c));
  }
  // o calçadão da orla tem piso próprio em beachfront.ts
  group.add(b.mesh(vcMaterial({ roughness: 0.95 }), false, true));

  return { group };
}
