import * as THREE from 'three';
import { GREENHOUSE, PARK } from './layout';
import { GeoBatch, box, cylinder, paint, pad, pathRibbon, vcMaterial } from '../core/geo';
import { terrainHeight, rng } from '../core/heightmap';

/**
 * Praça central — moldura monumental da estufa hidropônica.
 *
 * A estufa ocupa quase toda a quadra do Parque Central; este módulo cria a
 * praça que a valoriza: eixo pavimentado a leste, rotunda com fonte, canteiros
 * formais, alameda arborizada e um jardim florido a oeste, tudo com iluminação
 * cênica que acende junto com os postes da cidade.
 */

const G = GREENHOUSE;
const GX0 = G.x - G.w / 2;
const GX1 = G.x + G.w / 2;
const GZ0 = G.z - G.d / 2;
const GZ1 = G.z + G.d / 2;

/** rotunda da praça, no eixo leste da estufa */
const ROUND = { x: 27, z: 2, r: 11.5 };
/** faixa pavimentada entre a estufa e a Av. Boa Vista */
const EAST = { x0: GX1 + 6, x1: PARK.x1 - 2, z0: GZ0 - 3, z1: GZ1 + 3 };
/** faixa ajardinada a oeste da estufa */
const WEST = { x0: PARK.x0 + 2, x1: GX0 - 6 };
/** espelho d'água existente (terrain.ts) — usado só para manter a mata livre */
const POND = { x: -108, z: -18, r: 13 };

/* ------------------------------------------------------------------ */
/* primitivas conformadas ao relevo                                     */
/* ------------------------------------------------------------------ */

/** disco plano acompanhando o terreno */
function disc(cx: number, cz: number, r: number, lift: number, color: number, seg = 44) {
  const pos: number[] = [cx, terrainHeight(cx, cz) + lift, cz];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    const x = cx + Math.cos(a) * r;
    const z = cz + Math.sin(a) * r;
    pos.push(x, terrainHeight(x, z) + lift, z);
  }
  const idx: number[] = [];
  for (let i = 1; i <= seg; i++) idx.push(0, i + 1, i);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return paint(g, color);
}

/** anel plano (bordas de piso, faixas decorativas) */
function ring(cx: number, cz: number, r0: number, r1: number, lift: number, color: number, seg = 64) {
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    for (const r of [r0, r1]) {
      const x = cx + ca * r;
      const z = cz + sa * r;
      pos.push(x, terrainHeight(x, z) + lift, z);
    }
  }
  for (let i = 0; i < seg; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return paint(g, color);
}

/** textura radial para halos e poças de luz */
function glowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(226,255,246,1)');
  g.addColorStop(0.34, 'rgba(150,232,214,0.40)');
  g.addColorStop(1, 'rgba(110,205,190,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface CentralParkResult {
  group: THREE.Group;
  /** 0 = dia (luzes apagadas), 1 = noite (luminárias, fonte e halos acesos) */
  setNight(night: number): void;
}

export function buildCentralPark(): CentralParkResult {
  const rnd = rng(9817);
  const group = new THREE.Group();
  group.name = 'parque-central';

  const stone = new GeoBatch(); // mobiliário, meio-fios, estruturas
  const pave = new GeoBatch(); // laje base dos pisos
  const over = new GeoBatch(); // acabamentos apoiados na laje (com viés de profundidade)
  const accent = new GeoBatch(); // faixas decorativas sobre os acabamentos
  const heads = new GeoBatch(); // luminárias (material emissivo animado)
  const lampTips: [number, number, number][] = [];
  const blooms: { x: number; z: number; y: number; s: number; c: number }[] = [];

  const FLOWER_COLORS = [0xe4577a, 0xf2c14e, 0xf6f2e6, 0xb46bd6, 0xe8843f, 0xf0a7c0];

  /* ---------------- pisos ---------------- */
  // Laje base: uma única superfície por faixa, sem faces coplanares.
  pave.add(pad(EAST.x0, EAST.z0, EAST.x1, EAST.z1, 0.16, 0xe4dbc6));
  // alameda norte-sul que liga a rotunda às duas pontas do parque
  pave.add(pad(ROUND.x - 4, EAST.z0, ROUND.x + 4, ROUND.z - ROUND.r - 1, 0.17, 0xefe6d0));
  pave.add(pad(ROUND.x - 4, ROUND.z + ROUND.r + 1, ROUND.x + 4, EAST.z1, 0.17, 0xefe6d0));

  // Acabamentos ficam 8 cm acima da laje e com viés de profundidade próprio:
  // assim nenhum piso se sobrepõe a outro na mesma cota (sem cintilação).
  over.add(pad(GX1 + 1, ROUND.z - 5.5, EAST.x1, ROUND.z + 5.5, 0.24, 0xf2ead6));
  over.add(disc(ROUND.x, ROUND.z, ROUND.r, 0.26, 0xf0e7d2));
  accent.add(ring(ROUND.x, ROUND.z, ROUND.r, ROUND.r + 1.7, 0.34, 0xd6c5a1));
  accent.add(ring(ROUND.x, ROUND.z, ROUND.r * 0.63, ROUND.r * 0.63 + 0.7, 0.34, 0xdccdac));

  /* ---------------- fonte da rotunda ---------------- */
  const fy = terrainHeight(ROUND.x, ROUND.z) + 0.24;
  stone.add(cylinder(4.9, 5.1, 0.62, 40, 0xd9cfb7, ROUND.x, fy, ROUND.z));
  stone.add(cylinder(4.6, 4.6, 0.12, 40, 0xb9c7bd, ROUND.x, fy + 0.62, ROUND.z));
  stone.add(cylinder(1.1, 1.35, 0.8, 14, 0xd2c8b0, ROUND.x, fy + 0.66, ROUND.z));
  stone.add(cylinder(0.5, 0.62, 1.7, 12, 0xe8dfc8, ROUND.x, fy + 1.4, ROUND.z));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    stone.add(cylinder(0.34, 0.5, 0.7, 10, 0xe4dbc4,
      ROUND.x + Math.cos(a) * 3.1, fy + 0.66, ROUND.z + Math.sin(a) * 3.1));
  }

  const waterMat = new THREE.MeshStandardMaterial({
    color: 0x59b9b4, roughness: 0.08, metalness: 0.3, transparent: true, opacity: 0.94,
    emissive: 0x2e8f8c, emissiveIntensity: 0.3,
  });
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(4.55, 40).rotateX(-Math.PI / 2),
    waterMat,
  );
  water.position.set(ROUND.x, fy + 0.7, ROUND.z);
  group.add(water);

  const jetMat = new THREE.MeshBasicMaterial({
    color: 0xd7fff6, transparent: true, opacity: 0.42, depthWrite: false,
  });
  const jets = new GeoBatch();
  jets.add(cylinder(0.16, 0.3, 2.6, 8, 0xffffff, ROUND.x, fy + 1.5, ROUND.z));
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    jets.add(cylinder(0.12, 0.2, 1.2, 8, 0xffffff,
      ROUND.x + Math.cos(a) * 3.1, fy + 1.1, ROUND.z + Math.sin(a) * 3.1));
  }
  const jetMesh = jets.mesh(jetMat, false, false);
  jetMesh.name = 'jatos-da-fonte';
  group.add(jetMesh);

  /* ---------------- canteiros formais ---------------- */
  const bed = (x0: number, z0: number, x1: number, z1: number) => {
    // guia de pedra
    stone.add(box(x1 - x0 + 1, 0.34, 0.5, 0xcfc5ad, (x0 + x1) / 2, terrainHeight((x0 + x1) / 2, z0) + 0.02, z0));
    stone.add(box(x1 - x0 + 1, 0.34, 0.5, 0xcfc5ad, (x0 + x1) / 2, terrainHeight((x0 + x1) / 2, z1) + 0.02, z1));
    stone.add(box(0.5, 0.34, z1 - z0, 0xcfc5ad, x0, terrainHeight(x0, (z0 + z1) / 2) + 0.02, (z0 + z1) / 2));
    stone.add(box(0.5, 0.34, z1 - z0, 0xcfc5ad, x1, terrainHeight(x1, (z0 + z1) / 2) + 0.02, (z0 + z1) / 2));
    // terra e grama baixa
    over.add(pad(x0 + 0.5, z0 + 0.5, x1 - 0.5, z1 - 0.5, 0.27, 0x5d7f45));
    // renques de cerca-viva
    for (let z = z0 + 1.6; z < z1 - 1; z += 2.2) {
      stone.add(box(x1 - x0 - 2.2, 0.55, 0.8, 0x3f6f39, (x0 + x1) / 2, terrainHeight((x0 + x1) / 2, z) + 0.2, z));
    }
    // flores
    for (let i = 0; i < 96; i++) {
      const x = x0 + 1.4 + rnd() * (x1 - x0 - 2.8);
      const z = z0 + 1.4 + rnd() * (z1 - z0 - 2.8);
      blooms.push({
        x, z, y: terrainHeight(x, z) + 0.34,
        s: 0.7 + rnd() * 0.85,
        c: FLOWER_COLORS[Math.floor(rnd() * FLOWER_COLORS.length)],
      });
    }
  };
  bed(12, -33, 21, -16);
  bed(33, -33, 42, -16);
  bed(12, 20, 21, 37);
  bed(33, 20, 42, 37);

  /* ---------------- cerca-viva em volta da estufa ---------------- */
  for (let z = GZ0 + 2; z < GZ1 - 1; z += 6) {
    const h = 0.85 + rnd() * 0.2;
    stone.add(box(1.3, h, 5.2, 0x3f6f39, GX1 + 1.9, terrainHeight(GX1 + 1.9, z) + 0.1, z + 2.6));
    stone.add(box(1.3, h, 5.2, 0x3f6f39, GX0 - 1.9, terrainHeight(GX0 - 1.9, z) + 0.1, z + 2.6));
  }

  /* ---------------- bancos e lixeiras da praça ---------------- */
  const bench = (x: number, z: number, rot: number) => {
    const y = terrainHeight(x, z) + 0.28;
    const parts = [
      box(2.1, 0.12, 0.62, 0xb4834f, 0, 0.44, 0),
      box(2.1, 0.48, 0.12, 0xa06f42, 0, 0.52, -0.3),
      box(0.12, 0.44, 0.6, 0x6f7a7c, -0.82, 0, 0),
      box(0.12, 0.44, 0.6, 0x6f7a7c, 0.82, 0, 0),
    ];
    for (const p of parts) {
      p.rotateY(rot);
      p.translate(x, y, z);
      stone.add(p);
    }
  };
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.26;
    const r = ROUND.r + 3.6;
    const bx = ROUND.x + Math.cos(a) * r;
    const bz = ROUND.z + Math.sin(a) * r;
    bench(bx, bz, Math.atan2(ROUND.x - bx, ROUND.z - bz));
  }
  // bancos voltados para os canteiros
  for (const z of [-24.5, 28.5]) {
    bench(23.5, z, -Math.PI / 2);
    bench(30.5, z, Math.PI / 2);
  }

  /* ---------------- luminárias ---------------- */
  const bollard = (x: number, z: number) => {
    const y = terrainHeight(x, z) + 0.28;
    stone.add(cylinder(0.11, 0.15, 1.05, 8, 0x465053, x, y, z));
    heads.add(box(0.44, 0.2, 0.44, 0xf6e8c8, x, y + 1.02, z));
    lampTips.push([x, y + 1.15, z]);
  };
  const lantern = (x: number, z: number) => {
    const y = terrainHeight(x, z) + 0.28;
    stone.add(cylinder(0.1, 0.16, 3.1, 8, 0x3f484b, x, y, z));
    heads.add(box(0.34, 0.34, 0.34, 0xf8ecd0, x, y + 3.05, z));
    heads.add(box(0.62, 0.1, 0.62, 0x2f8f7f, x, y + 3.4, z));
    lampTips.push([x, y + 3.2, z]);
  };

  // balizas ao longo da alameda e do eixo monumental
  for (let z = EAST.z0 + 4; z < ROUND.z - ROUND.r - 2; z += 9) {
    bollard(ROUND.x - 5.2, z);
    bollard(ROUND.x + 5.2, z);
  }
  for (let z = ROUND.z + ROUND.r + 2; z < EAST.z1 - 3; z += 9) {
    bollard(ROUND.x - 5.2, z);
    bollard(ROUND.x + 5.2, z);
  }
  for (let x = GX1 + 6; x < ROUND.x - ROUND.r - 2; x += 8) {
    lantern(x, ROUND.z - 6.4);
    lantern(x, ROUND.z + 6.4);
  }
  // lanternas altas marcando a rotunda
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.13;
    lantern(ROUND.x + Math.cos(a) * (ROUND.r + 2.4), ROUND.z + Math.sin(a) * (ROUND.r + 2.4));
  }
  // balizas do jardim oeste
  for (let z = -30; z < 40; z += 10) {
    bollard(WEST.x0 + 9, z);
    bollard(WEST.x1 - 9, z);
  }

  /* ---------------- portal de entrada (leste) ---------------- */
  const px0 = EAST.x1 - 1.4;
  const py = terrainHeight(px0, ROUND.z) + 0.1;
  for (const s of [-1, 1]) {
    const pz = ROUND.z + s * 5.2;
    stone.add(box(1.5, 0.5, 1.5, 0xd6cbb2, px0, py, pz));
    stone.add(box(1.1, 5.2, 1.1, 0xe6ddc6, px0, py + 0.5, pz));
    stone.add(box(1.4, 0.35, 1.4, 0x2f8f7f, px0, py + 5.6, pz));
  }
  stone.add(box(1.0, 0.9, 12.0, 0x1f4f4a, px0, py + 5.4, ROUND.z));
  heads.add(box(0.4, 0.22, 10.4, 0x8ff0e0, px0 - 0.6, py + 5.2, ROUND.z));
  // placa luminosa do parque
  stone.add(box(0.25, 2.0, 3.6, 0x173f3b, px0 + 2.4, py + 1.2, ROUND.z - 4.4));
  heads.add(box(0.14, 1.4, 2.8, 0x7fe6d2, px0 + 2.56, py + 1.5, ROUND.z - 4.4));

  /* ---------------- jardim oeste: caminhos, quiosques, florada ---------------- */
  // caminho sinuoso ligando o portal oeste ao espelho d'água e às pontas
  over.add(pathRibbon(
    [[WEST.x1, 2], [-122, 8], [-131, -2], [-133, -16], [-125, -27]],
    4.4, 0.24, 0xefe6d0,
  ));
  over.add(pathRibbon(
    [[WEST.x1, 2], [-121, 12], [-130, 22], [-124, 34]],
    4.4, 0.24, 0xefe6d0,
  ));

  const kiosk = (x: number, z: number) => {
    const y = terrainHeight(x, z) + 0.1;
    stone.add(cylinder(4.6, 4.8, 0.28, 6, 0xd9cfb7, x, y, z));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      stone.add(cylinder(0.13, 0.16, 3.0, 6, 0x7d8588,
        x + Math.cos(a) * 4.0, y + 0.28, z + Math.sin(a) * 4.0));
    }
    stone.add(cylinder(0.3, 5.6, 1.5, 6, 0x2f8f7f, x, y + 3.2, z));
    stone.add(cylinder(0.06, 0.6, 0.7, 6, 0x9aa39a, x, y + 4.7, z));
    heads.add(cylinder(1.6, 1.9, 0.22, 12, 0xf6ecd2, x, y + 3.05, z));
    lampTips.push([x, y + 3.0, z]);
  };
  kiosk(-129, -27);
  kiosk(-127, 27);

  // florada do prado oeste (mantendo o espelho d'água livre)
  for (let i = 0; i < 520; i++) {
    const x = WEST.x0 + 2 + rnd() * (WEST.x1 - WEST.x0 - 4);
    const z = GZ0 - 2 + rnd() * (GZ1 - GZ0 + 4);
    if (Math.hypot(x - POND.x, z - POND.z) < POND.r + 2.5) continue;
    blooms.push({
      x, z, y: terrainHeight(x, z) + 0.22,
      s: 0.55 + rnd() * 0.95,
      c: FLOWER_COLORS[Math.floor(rnd() * FLOWER_COLORS.length)],
    });
  }

  /* ---------------- malhas ---------------- */
  group.add(pave.mesh(vcMaterial({ roughness: 0.92 }), false, true));
  group.add(over.mesh(vcMaterial({
    roughness: 0.9,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  }), false, true));
  group.add(accent.mesh(vcMaterial({
    roughness: 0.85,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
  }), false, true));
  group.add(stone.mesh(vcMaterial({ roughness: 0.78, metalness: 0.06 }), true, true));

  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfdf3dd,
    emissive: 0xffd9a0,
    emissiveIntensity: 0.3,
    roughness: 0.4,
    vertexColors: true,
  });
  const headMesh = heads.mesh(headMat, false, false);
  headMesh.name = 'luminarias-do-parque';
  group.add(headMesh);

  const flowerGeo = new THREE.IcosahedronGeometry(0.3, 0);
  const flowerMesh = new THREE.InstancedMesh(
    flowerGeo,
    vcMaterial({ roughness: 0.85 }),
    blooms.length,
  );
  flowerMesh.name = 'florada';
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const col = new THREE.Color();
  blooms.forEach((f, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
    m.compose(
      new THREE.Vector3(f.x, f.y, f.z),
      q,
      new THREE.Vector3(f.s, f.s * (0.7 + rnd() * 0.6), f.s),
    );
    flowerMesh.setMatrixAt(i, m);
    col.setHex(f.c);
    flowerMesh.setColorAt(i, col);
  });
  flowerMesh.instanceMatrix.needsUpdate = true;
  group.add(flowerMesh);

  /* ---------------- luzes cênicas ---------------- */
  const tex = glowTexture();
  const haloMat = new THREE.SpriteMaterial({
    map: tex, color: 0xa9f4e2, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const haloGroup = new THREE.Group();
  haloGroup.name = 'halos-do-parque';
  for (const [x, y, z] of lampTips) {
    const halo = new THREE.Sprite(haloMat);
    halo.position.set(x, y + 0.05, z);
    halo.scale.set(5.4, 5.4, 1);
    haloGroup.add(halo);
  }

  const pools = new GeoBatch();
  for (const [x, , z] of lampTips) {
    const d = new THREE.PlaneGeometry(11, 11);
    d.rotateX(-Math.PI / 2);
    d.translate(x, terrainHeight(x, z) + 0.19, z);
    pools.add(d);
  }
  const poolMat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const poolMesh = pools.mesh(poolMat, false, false);
  poolMesh.name = 'pocas-de-luz-do-parque';
  poolMesh.renderOrder = 3;
  haloGroup.add(poolMesh);
  haloGroup.visible = false;
  group.add(haloGroup);

  return {
    group,
    setNight(night: number) {
      const n = THREE.MathUtils.clamp(night, 0, 1);
      headMat.emissiveIntensity = 0.3 + 2.6 * n;
      waterMat.emissiveIntensity = 0.3 + 1.5 * n;
      jetMat.opacity = 0.42 + 0.22 * n;
      haloMat.opacity = 0.8 * n;
      poolMat.opacity = 0.55 * n;
      haloGroup.visible = n > 0.03;
    },
  };
}
