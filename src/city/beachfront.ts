import * as THREE from 'three';
import { GeoBatch, box, cylinder, paint, pad, vcMaterial } from '../core/geo';
import { terrainHeight, rng } from '../core/heightmap';

/**
 * Orla de Boa Viagem — calçadão, mureta, barracas, guarda-sóis e posto
 * salva-vidas, com iluminação cênica que acende junto com a cidade.
 *
 * Tudo é mesclado (GeoBatch) ou instanciado: a orla inteira custa poucos
 * draw calls, mesmo com centenas de guarda-sóis, tufos de restinga e bancos.
 */

export interface BeachfrontResult {
  group: THREE.Group;
  /** 0 = dia, 1 = noite */
  setNight(night: number): void;
}

const Z0 = -126;
const Z1 = 188;
const PROM0 = 136.2; // início do calçadão (lado da cidade)
const PROM1 = 144.0; // fim do calçadão (lado da areia)
const WALL = 144.3; // mureta de proteção
const SAND0 = 145.6;
const SAND1 = 156.4;

/** cone com cor de vértice (toldos e coberturas) */
function cone(r: number, h: number, seg: number, color: number, x: number, y: number, z: number) {
  const g = new THREE.ConeGeometry(r, h, seg);
  g.translate(x, y + h / 2, z);
  return paint(g, color);
}

function glowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,244,222,1)');
  g.addColorStop(0.34, 'rgba(255,226,182,0.40)');
  g.addColorStop(1, 'rgba(255,214,160,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function buildBeachfront(): BeachfrontResult {
  const rnd = rng(5150);
  const group = new THREE.Group();
  group.name = 'orla';

  const pave = new GeoBatch(); // calçadão
  const accent = new GeoBatch(); // faixas do piso
  const stone = new GeoBatch(); // mureta, barracas, mobiliário
  const heads = new GeoBatch(); // luminárias
  const lampTips: [number, number, number][] = [];

  /* ---------------- calçadão ---------------- */
  pave.add(pad(PROM0, Z0, PROM1, Z1, 0.12, 0xe2d6bb));
  accent.add(pad(PROM0 + 0.7, Z0, PROM0 + 1.8, Z1, 0.18, 0xcbbb9b));
  accent.add(pad(PROM1 - 1.8, Z0, PROM1 - 0.7, Z1, 0.18, 0xcbbb9b));
  // ritmo transversal do piso (módulos de 11 m)
  for (let z = Z0 + 7; z < Z1 - 4; z += 11) {
    accent.add(pad(PROM0 + 2.4, z, PROM1 - 2.4, z + 1.4, 0.18, 0xd6c7a7));
  }

  /* ---------------- mureta e acesso à areia ---------------- */
  let seg = 0;
  for (let z = Z0 + 3; z < Z1 - 6; z += 7, seg++) {
    if (seg % 6 === 3) continue; // abertura de acesso à praia
    const y = terrainHeight(WALL, z + 3) + 0.1;
    stone.add(box(0.45, 0.68, 6.2, 0xe8dfca, WALL, y, z + 3));
    stone.add(box(0.62, 0.12, 6.3, 0xded2b6, WALL, y + 0.68, z + 3));
  }

  /* ---------------- luminárias do calçadão ---------------- */
  const lamp = (x: number, z: number) => {
    const y = terrainHeight(x, z) + 0.12;
    stone.add(cylinder(0.09, 0.13, 4.0, 8, 0x53595c, x, y, z));
    stone.add(box(1.0, 0.12, 0.12, 0x53595c, x + 0.5, y + 3.95, z));
    heads.add(box(0.62, 0.18, 0.34, 0xf8ecd0, x + 0.95, y + 3.82, z));
    lampTips.push([x + 0.95, y + 3.94, z]);
  };
  for (let z = Z0 + 8; z < Z1; z += 22) lamp(PROM0 + 1.3, z);

  /* ---------------- bancos voltados para o mar ---------------- */
  const bench = (z: number) => {
    const x = PROM1 - 2.6;
    const y = terrainHeight(x, z) + 0.18;
    const parts = [
      box(0.62, 0.12, 2.0, 0xb4834f, 0, 0.44, 0),
      box(0.12, 0.48, 2.0, 0xa06f42, -0.3, 0.52, 0),
      box(0.56, 0.44, 0.12, 0x6f7a7c, 0, 0, -0.82),
      box(0.56, 0.44, 0.12, 0x6f7a7c, 0, 0, 0.82),
    ];
    // encosto virado para a cidade: rotação leve para o mar
    for (const p of parts) {
      p.rotateY(Math.PI / 2);
      p.translate(x, y, z);
      stone.add(p);
    }
  };
  for (let z = Z0 + 20; z < Z1; z += 34) bench(z);

  /* ---------------- barracas de praia ---------------- */
  const kiosk = (x: number, z: number, color: number) => {
    const y = terrainHeight(x, z) + 0.05;
    stone.add(cylinder(3.4, 3.6, 0.24, 12, 0xe3d8bd, x, y, z));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      stone.add(cylinder(0.1, 0.13, 2.5, 6, 0xc9bda3,
        x + Math.cos(a) * 2.9, y + 0.24, z + Math.sin(a) * 2.9));
    }
    // balcão
    stone.add(box(3.0, 0.9, 1.0, 0xd9cbb0, x, y + 0.2, z - 2.1));
    stone.add(box(3.2, 0.1, 1.2, 0x9a8a6e, x, y + 1.1, z - 2.1));
    // toldo de palha em cone
    stone.add(cone(3.9, 1.7, 10, 0xc9a86a, x, y + 2.7, z));
    stone.add(cone(0.35, 0.5, 8, 0x8a6a42, x, y + 4.3, z));
    // faixa da barraca e placa
    stone.add(box(3.4, 0.35, 0.12, color, x, y + 2.2, z - 3.0));
    heads.add(box(2.4, 0.55, 0.14, 0xfff2d6, x, y + 1.6, z - 3.05));
    // banquetas
    for (const dx of [-1.6, 0, 1.6]) {
      stone.add(cylinder(0.34, 0.3, 0.55, 8, 0x2f8f7a, x + dx, y + 0.24, z - 3.4));
    }
  };
  const kiosks: [number, number][] = [
    [147.8, -112], [147.4, -58], [148.2, 4], [147.6, 66], [148.0, 126],
  ];
  const kioskColors = [0xe8a13c, 0xd9664f, 0x3f8f8a, 0xd9b74a, 0xe0a0aa];
  kiosks.forEach(([kx, kz], i) => kiosk(kx, kz, kioskColors[i % kioskColors.length]));

  /* ---------------- guarda-sóis e espreguiçadeiras ---------------- */
  const spots: { x: number; z: number; tone: number; rot: number }[] = [];
  for (let i = 0; i < 220 && spots.length < 34; i++) {
    const x = SAND0 + rnd() * (SAND1 - SAND0);
    const z = Z0 + 8 + rnd() * (Z1 - Z0 - 16);
    if (kiosks.some(([kx, kz]) => Math.hypot(kx - x, kz - z) < 7.5)) continue;
    if (Math.abs(z + 84) < 7 || Math.abs(z - 108) < 7) continue; // postos salva-vidas
    if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < 4.2)) continue;
    spots.push({ x, z, tone: rnd(), rot: rnd() * Math.PI * 2 });
  }

  const poleGeo = new THREE.CylinderGeometry(0.07, 0.09, 2.3, 6);
  poleGeo.translate(0, 1.15, 0);
  const poleMesh = new THREE.InstancedMesh(
    poleGeo,
    new THREE.MeshStandardMaterial({ color: 0xdcd6c6, roughness: 0.6, metalness: 0.2 }),
    spots.length,
  );
  const canopyGeo = new THREE.ConeGeometry(1.85, 0.8, 10);
  canopyGeo.translate(0, 2.35, 0);
  const canopyMesh = new THREE.InstancedMesh(
    canopyGeo,
    new THREE.MeshStandardMaterial({ roughness: 0.85 }),
    spots.length,
  );
  const UMBRELLA_COLORS = [0xe8552f, 0x2f9fb4, 0xf2c14e, 0x3f8f5a, 0xe0a0aa];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const col = new THREE.Color();
  spots.forEach((s, i) => {
    const y = terrainHeight(s.x, s.z) + 0.1;
    m.compose(new THREE.Vector3(s.x, y, s.z), q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.rot), one);
    poleMesh.setMatrixAt(i, m);
    canopyMesh.setMatrixAt(i, m);
    col.setHex(UMBRELLA_COLORS[Math.floor(s.tone * UMBRELLA_COLORS.length) % UMBRELLA_COLORS.length]);
    canopyMesh.setColorAt(i, col);
    // espreguiçadeira ao lado
    const lx = s.x + Math.cos(s.rot) * 2.3;
    const lz = s.z + Math.sin(s.rot) * 2.3;
    const ly = terrainHeight(lx, lz) + 0.06;
    const seat = box(2.0, 0.12, 0.68, 0xf0ead9, 0, 0.3, 0);
    const back = box(0.12, 0.55, 0.66, 0xe8e1cf, -0.95, 0.42, 0);
    for (const g of [seat, back]) {
      g.rotateY(-s.rot);
      g.translate(lx, ly, lz);
      stone.add(g);
    }
  });
  poleMesh.instanceMatrix.needsUpdate = true;
  canopyMesh.instanceMatrix.needsUpdate = true;
  group.add(poleMesh, canopyMesh);

  /* ---------------- postos salva-vidas ---------------- */
  const tower = (x: number, z: number) => {
    const y = terrainHeight(x, z) + 0.05;
    for (const [dx, dz] of [[-1.7, -1.7], [1.7, -1.7], [-1.7, 1.7], [1.7, 1.7]]) {
      stone.add(cylinder(0.1, 0.14, 2.6, 6, 0xd8d2c4, x + dx, y, z + dz));
    }
    stone.add(box(4.3, 0.2, 4.3, 0xe8eef0, x, y + 2.55, z));
    stone.add(box(3.1, 1.7, 3.1, 0x2f8f7a, x, y + 2.75, z));
    stone.add(box(3.3, 0.45, 0.14, 0xf4f1e6, x, y + 3.9, z - 1.5));
    stone.add(box(4.6, 0.18, 4.6, 0xf2f4ee, x, y + 4.6, z));
    stone.add(cylinder(0.05, 0.05, 2.2, 5, 0xb0b6ae, x + 1.9, y + 4.7, z));
    stone.add(box(1.2, 0.7, 0.06, 0xe8552f, x + 2.5, y + 6.1, z));
    // rampa de acesso
    for (let i = 0; i < 7; i++) {
      stone.add(box(1.3, 0.12, 0.7, 0xe4dcc6, x - 2.9 - i * 0.55, y + 0.2 + i * 0.33, z));
    }
  };
  tower(150.6, -84);
  tower(150.6, 108);

  /* ---------------- duchas e bebedouros ---------------- */
  for (const z of [-4, 92]) {
    const x = PROM0 + 3.4;
    stone.add(cylinder(0.1, 0.14, 2.3, 8, 0xb9c3c6, x, terrainHeight(x, z) + 0.12, z));
    stone.add(cylinder(0.3, 0.16, 0.18, 10, 0x8f9a9d, x, terrainHeight(x, z) + 2.36, z));
    stone.add(box(1.4, 0.14, 1.4, 0xd9d2c0, x, terrainHeight(x, z) + 0.12, z));
  }

  /* ---------------- restinga na areia ---------------- */
  const tufts: { x: number; z: number; s: number; c: number }[] = [];
  for (let i = 0; i < 260; i++) {
    const x = SAND0 - 0.8 + rnd() * (SAND1 - SAND0 + 1.6);
    const z = Z0 + 4 + rnd() * (Z1 - Z0 - 8);
    if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < 2.6)) continue;
    tufts.push({ x, z, s: 0.6 + rnd() * 0.9, c: rnd() < 0.5 ? 0x7fa05a : 0x93ab63 });
  }
  const tuftGeo = new THREE.ConeGeometry(0.24, 0.85, 5);
  tuftGeo.translate(0, 0.4, 0);
  const tuftMesh = new THREE.InstancedMesh(
    tuftGeo,
    new THREE.MeshStandardMaterial({ roughness: 0.95 }),
    tufts.length,
  );
  tufts.forEach((t, i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
    m.compose(
      new THREE.Vector3(t.x, terrainHeight(t.x, t.z) + 0.04, t.z),
      q,
      new THREE.Vector3(t.s, t.s * (0.8 + rnd() * 0.7), t.s),
    );
    tuftMesh.setMatrixAt(i, m);
    col.setHex(t.c);
    tuftMesh.setColorAt(i, col);
  });
  tuftMesh.instanceMatrix.needsUpdate = true;
  group.add(tuftMesh);

  /* ---------------- malhas ---------------- */
  group.add(pave.mesh(vcMaterial({ roughness: 0.92 }), false, true));
  group.add(accent.mesh(vcMaterial({
    roughness: 0.88,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  }), false, true));
  group.add(stone.mesh(vcMaterial({ roughness: 0.8, metalness: 0.05 }), true, true));

  const headMat = new THREE.MeshStandardMaterial({
    color: 0xfdf3dd, emissive: 0xffd9a0, emissiveIntensity: 0.3,
    roughness: 0.4, vertexColors: true,
  });
  const headMesh = heads.mesh(headMat, false, false);
  headMesh.name = 'luminarias-da-orla';
  group.add(headMesh);

  /* ---------------- luzes noturnas ---------------- */
  const tex = glowTexture();
  const haloMat = new THREE.SpriteMaterial({
    map: tex, color: 0xffe6c0, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const haloGroup = new THREE.Group();
  haloGroup.name = 'halos-da-orla';
  for (const [x, y, z] of lampTips) {
    const halo = new THREE.Sprite(haloMat);
    halo.position.set(x, y + 0.05, z);
    halo.scale.set(6.2, 6.2, 1);
    haloGroup.add(halo);
  }
  const pools = new GeoBatch();
  for (const [x, , z] of lampTips) {
    const d = new THREE.PlaneGeometry(12, 12);
    d.rotateX(-Math.PI / 2);
    d.translate(x, terrainHeight(x, z) + 0.16, z);
    pools.add(d);
  }
  const poolMat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const poolMesh = pools.mesh(poolMat, false, false);
  poolMesh.name = 'pocas-de-luz-da-orla';
  poolMesh.renderOrder = 3;
  haloGroup.add(poolMesh);
  haloGroup.visible = false;
  group.add(haloGroup);

  return {
    group,
    setNight(night: number) {
      const n = THREE.MathUtils.clamp(night, 0, 1);
      headMat.emissiveIntensity = 0.3 + 2.6 * n;
      haloMat.opacity = 0.8 * n;
      poolMat.opacity = 0.55 * n;
      haloGroup.visible = n > 0.03;
    },
  };
}
