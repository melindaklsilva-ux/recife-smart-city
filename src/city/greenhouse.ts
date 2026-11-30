import * as THREE from 'three';
import { GREENHOUSE } from './layout';
import { GeoBatch, box, cylinder, pad, paint, vcMaterial } from '../core/geo';
import { terrainHeight, rng } from '../core/heightmap';

export interface GreenhouseResult {
  group: THREE.Group;
  /** 0 = dia, 1 = noite: acende a lanterna central, o beiral e as luzes de cultivo */
  setNight(night: number): void;
}

/** Estufa hidropônica de 7.140 m² (102 × 70 m) */
export function buildGreenhouse(): GreenhouseResult {
  const { x: cx, z: cz, w, d } = GREENHOUSE;
  const base = terrainHeight(cx, cz);
  const group = new THREE.Group();
  group.name = 'estufa';

  const b = new GeoBatch();
  const glass = new GeoBatch();
  const plants = new GeoBatch();
  const lights = new GeoBatch();

  // laje e piso técnico
  b.add(pad(cx - w / 2 - 3, cz - d / 2 - 3, cx + w / 2 + 3, cz + d / 2 + 3, 0.14, 0xb9bdb2));
  b.add(box(w + 4, 0.5, d + 4, 0xc9ccc2, cx, base - 0.3, cz));

  // pilares e vigas
  const cols = 13;
  const rows = 9;
  const eaves = 4.6;
  const ridge = 8.2;
  for (let i = 0; i <= cols; i++) {
    const px = cx - w / 2 + (w / cols) * i;
    for (let j = 0; j <= rows; j++) {
      const pz = cz - d / 2 + (d / rows) * j;
      const edge = i === 0 || i === cols || j === 0 || j === rows;
      if (!edge && (i % 2 !== 0 || j % 2 !== 0)) continue;
      b.add(box(0.3, eaves, 0.3, 0xb0b6ae, px, base, pz));
    }
    b.add(box(0.22, 0.3, d, 0xb0b6ae, px, base + eaves, cz));
  }
  for (let j = 0; j <= rows; j++) {
    const pz = cz - d / 2 + (d / rows) * j;
    b.add(box(w, 0.24, 0.2, 0xb0b6ae, cx, base + eaves, pz));
  }
  // cumeeira
  b.add(box(w + 1, 0.4, 0.4, 0x9aa39a, cx, base + ridge, cz));

  // cobertura translúcida (duas águas)
  const slopePanel = (s: number) => {
    const x0 = cx - w / 2 - 1;
    const x1 = cx + w / 2 + 1;
    const zE = cz + (s * d) / 2;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([
      x0, base + eaves, zE,
      x1, base + eaves, zE,
      x1, base + ridge, cz,
      x0, base + ridge, cz,
    ], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.computeVertexNormals();
    return g;
  };
  for (const s of [-1, 1]) {
    const g = slopePanel(s);
    const c = new THREE.Color(0xd9f2ee);
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    glass.add(g);
  }
  // panos laterais translúcidos
  for (const s of [-1, 1]) {
    glass.add(box(w, eaves, 0.1, 0xe4f4f0, cx, base, cz + (s * d) / 2));
  }
  for (const s of [-1, 1]) {
    glass.add(box(0.1, eaves, d, 0xe4f4f0, cx + (s * w) / 2, base, cz));
  }


  // canteiros hidropônicos (fileiras ao longo de X)
  const rowCount = 16;
  const rnd = rng(4412);
  for (let r = 0; r < rowCount; r++) {
    const pz = cz - d / 2 + 6 + r * ((d - 12) / (rowCount - 1));
    b.add(box(w - 10, 0.5, 1.5, 0xd8dcd2, cx, base + 0.4, pz));
    // canaleta com solução nutritiva
    b.add(box(w - 11, 0.12, 0.92, 0xe6ebe2, cx, base + 0.95, pz));
    b.add(box(w - 11.3, 0.05, 0.62, 0x63b3c9, cx, base + 1.02, pz));
    // estrutura vertical (3 níveis)
    for (let k = 0; k < 3; k++) {
      const py = base + 1.3 + k * 1.25;
      b.add(box(w - 12, 0.1, 1.0, 0xd6dbd2, cx, py, pz + 0.4));
      b.add(box(w - 12.3, 0.06, 0.72, 0x63b3c9, cx, py + 0.05, pz + 0.4));
      // plantas por nível
      const n = 52;
      for (let p = 0; p < n; p++) {
        const px = cx - (w - 14) / 2 + (p / (n - 1)) * (w - 14);
        const hh = 0.34 + rnd() * 0.24;
        plants.add(box(0.7, hh, 0.62, rnd() < 0.5 ? 0x4f8f3e : 0x6fae4a, px, py + 0.08, pz + 0.4));
      }
    }
    // iluminação de cultivo
    if (r % 2 === 0) {
      lights.add(box(w - 13, 0.08, 0.16, 0xf2e6ff, cx, base + 5.6, pz));
    }
  }
  // tubulação principal de irrigação
  for (const s of [-1, 1]) {
    b.add(box(w - 6, 0.44, 0.44, 0x2fae7e, cx, base + 1.0, cz + s * (d / 2 - 3)));
  }

  // —— lanterna central: cúpula de vidro que identifica a estufa no skyline
  const domeR = 5.8;
  const drumY = base + ridge - 0.6;
  b.add(cylinder(domeR + 0.5, domeR + 0.9, 1.9, 24, 0xbcc9c3, cx, drumY, cz));
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    b.add(box(0.16, 1.9, 0.3, 0xa9b6b0, cx + Math.cos(a) * (domeR + 0.42), drumY, cz + Math.sin(a) * (domeR + 0.42), a));
  }
  const domeGeo = new THREE.SphereGeometry(domeR, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  domeGeo.translate(cx, drumY + 1.9, cz);
  glass.add(paint(domeGeo, 0xd6f2ee));
  // cupulim e mastro que fecham a composição
  b.add(cylinder(1.15, 1.5, 1.1, 10, 0xd9e9e3, cx, drumY + 1.9 + domeR - 0.2, cz));
  b.add(cylinder(0.07, 0.34, 2.4, 8, 0x9aa39a, cx, drumY + 2.9 + domeR, cz));
  b.add(cylinder(0.02, 0.02, 0.9, 6, 0x2f8f7f, cx, drumY + 5.2 + domeR - 0.2, cz));

  // —— portal de entrada voltado para a praça (face leste)
  const ex = cx + w / 2;
  b.add(box(6.4, 0.4, 13.4, 0xe3ebe4, ex + 2.6, base + 3.4, cz));
  for (const s of [-1, 1]) {
    b.add(cylinder(0.16, 0.2, 3.4, 8, 0xaebbb5, ex + 5.4, base, cz + s * 5.8));
  }
  b.add(box(0.4, 0.9, 13.8, 0x1f4f4a, ex + 5.8, base + 3.4, cz));
  glass.add(box(0.12, 3.2, 9.4, 0x9fdcd4, ex, base, cz));

  // módulo de controle / casa de nutrientes
  b.add(box(10, 4, 7, 0xe8e6da, cx + w / 2 - 10, base, cz - d / 2 + 2));
  b.add(box(10.6, 0.4, 7.6, 0x9aa39a, cx + w / 2 - 10, base + 4, cz - d / 2 + 2));
  b.add(box(0.2, 2.2, 0.2, 0x2fb3a6, cx + w / 2 - 15, base + 4, cz - d / 2 + 5));
  // caixas de nutrientes
  for (let i = 0; i < 3; i++) {
    b.add(cylinder(1.0, 1.0, 2.2, 10, 0xcfd4cc, cx - w / 2 + 5 + i * 3, base, cz + d / 2 - 3));
  }

  // —— sinalização luminosa: anel da cúpula, beirais e portal
  const glow = new GeoBatch();
  glow.add(cylinder(domeR + 0.35, domeR + 0.35, 0.24, 24, 0x8ff0e0, cx, drumY + 1.62, cz));
  glow.add(box(w + 2, 0.16, 0.34, 0x8ff0e0, cx, base + eaves - 0.35, cz - d / 2 - 0.2));
  glow.add(box(w + 2, 0.16, 0.34, 0x8ff0e0, cx, base + eaves - 0.35, cz + d / 2 + 0.2));
  glow.add(box(0.34, 0.16, d + 2, 0x8ff0e0, cx - w / 2 - 0.2, base + eaves - 0.35, cz));
  glow.add(box(0.34, 0.16, d + 2, 0x8ff0e0, cx + w / 2 - 0.2, base + eaves - 0.35, cz));
  glow.add(box(0.16, 0.34, 12.4, 0x8ff0e0, ex + 5.95, base + 3.55, cz));
  // coluna de luz interna, visível através do vidro da cúpula
  glow.add(cylinder(2.7, 3.2, 3.6, 16, 0xcafcf0, cx, base + 3.2, cz));

  const matFrame = vcMaterial({ roughness: 0.6, metalness: 0.3 });
  const matGlass = new THREE.MeshStandardMaterial({
    color: 0xbfe8e4, transparent: true, opacity: 0.26, roughness: 0.05, metalness: 0.1,
    side: THREE.DoubleSide, depthWrite: false,
    emissive: 0x000000, emissiveIntensity: 0,
  });
  const matGrow = new THREE.MeshStandardMaterial({
    color: 0xf6ecff, emissive: 0xd8b6ff, emissiveIntensity: 0.5,
  });
  const matGlow = new THREE.MeshStandardMaterial({
    color: 0xd9fff8, emissive: 0x7fe8d6, emissiveIntensity: 0.4,
    roughness: 0.35, vertexColors: true,
  });

  group.add(b.mesh(matFrame, true, true));
  const gm = glass.mesh(matGlass, false, false);
  gm.renderOrder = 1;
  group.add(gm);
  group.add(plants.mesh(vcMaterial({ roughness: 0.9 }), false, true));
  group.add(lights.mesh(matGrow, false, false));
  group.add(glow.mesh(matGlow, false, false));

  return {
    group,
    setNight(night: number) {
      const n = THREE.MathUtils.clamp(night, 0, 1);
      matGlow.emissiveIntensity = 0.4 + 2.8 * n;
      matGrow.emissiveIntensity = 0.5 + 2.4 * n;
      matGlass.emissive.setHex(0x4fd8c4);
      matGlass.emissiveIntensity = 0.04 + 0.4 * n;
    },
  };
}
