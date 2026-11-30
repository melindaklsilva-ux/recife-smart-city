import * as THREE from 'three';
import { ROADS } from './layout';
import { GeoBatch, box, cylinder, mergeParts, vcMaterial } from '../core/geo';
import { terrainHeight } from '../core/heightmap';

/**
 * Lixeiras inteligentes de calçada.
 * O sensor de calor (PIR térmico) na frente da lixeira identifica a aproximação
 * de pessoas e abre o tampo por alguns instantes, acendendo o painel indicador.
 */

export interface SmartBins {
  group: THREE.Group;
  /** número de lixeiras instaladas */
  count: number;
  /** aberturas acumuladas (telemetria urbana) */
  openings: number;
  /** pessoas: pares [x, z, x, z, ...] de quem circula pela cidade */
  update(dt: number, night: number, people: number[]): void;
}

/** alcance do sensor de calor, em metros */
const DETECT_RADIUS = 3.4;
/** ângulo de abertura do tampo (rad) */
const OPEN_ANGLE = -1.18;

const X_AXIS = new THREE.Vector3(1, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);

interface BinSpot {
  x: number;
  z: number;
  y: number;
  yaw: number;
}

/** pontos onde as vias se cruzam */
function crossings(): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (const a of ROADS.filter((r) => r.dir === 'ns')) {
    for (const b of ROADS.filter((r) => r.dir === 'ew')) {
      if (a.at < b.from || a.at > b.to) continue;
      if (b.at < a.from || b.at > a.to) continue;
      out.push({ x: a.at, z: b.at });
    }
  }
  return out;
}

export function buildSmartBins(): SmartBins {
  /* ---------------------- instalação na calçada ---------------------- */
  const cross = crossings();
  const nearCrossing = (x: number, z: number) =>
    cross.some((c) => Math.hypot(c.x - x, c.z - z) < 12);

  const spots: BinSpot[] = [];
  for (const r of ROADS.filter((road) => road.main)) {
    const len = r.to - r.from;
    const n = Math.floor(len / 58);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.55) / n;
      const along = r.from + len * t;
      const side = i % 2 === 0 ? 1 : -1;
      const off = r.width / 2 + 3.3;
      const x = r.dir === 'ns' ? r.at + side * off : along;
      const z = r.dir === 'ns' ? along : r.at + side * off;
      if (nearCrossing(x, z)) continue;
      // a frente (sensor) fica voltada para a via
      const yaw = r.dir === 'ns' ? -side * (Math.PI / 2) : side > 0 ? Math.PI : 0;
      spots.push({ x, z, y: terrainHeight(x, z) + 0.24, yaw });
    }
  }

  const count = spots.length;

  /* --------------------------- geometria --------------------------- */
  const bodies = new GeoBatch();
  for (const s of spots) {
    const { x, y, z, yaw } = s;
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    bodies.add(cylinder(0.46, 0.5, 0.07, 14, 0x3a444b, x, y, z, yaw));
    bodies.add(cylinder(0.37, 0.34, 0.86, 14, 0x2f7f78, x, y + 0.07, z, yaw));
    bodies.add(cylinder(0.41, 0.41, 0.08, 14, 0x9aa3a8, x, y + 0.93, z, yaw));
    bodies.add(cylinder(0.33, 0.33, 0.03, 14, 0x101619, x, y + 0.96, z, yaw));
    // dobradiça no fundo e placa de reforço na frente (sensor)
    bodies.add(box(0.12, 0.16, 0.12, 0x8a9298, x - fx * 0.34, y + 0.9, z - fz * 0.34, yaw));
    bodies.add(box(0.3, 0.34, 0.05, 0x1b3a44, x + fx * 0.34, y + 0.5, z + fz * 0.34, yaw));
  }

  // tampo com pivô na borda traseira, placa fotovoltaica e puxador
  const lidGeo = mergeParts([
    { g: new THREE.BoxGeometry(0.8, 0.07, 0.8).translate(0, 0.035, 0.36), c: 0x2f7f78 },
    { g: new THREE.BoxGeometry(0.52, 0.02, 0.44).translate(0, 0.08, 0.34), c: 0x22304f },
    { g: new THREE.BoxGeometry(0.24, 0.035, 0.06).translate(0, 0.09, 0.68), c: 0x9aa3a8 },
  ]);

  const group = new THREE.Group();
  group.name = 'lixeiras-inteligentes';

  const bodyMesh = bodies.mesh(vcMaterial({ roughness: 0.62, metalness: 0.2 }), true, true);
  bodyMesh.name = 'lixeiras';
  group.add(bodyMesh);

  const lids = new THREE.InstancedMesh(lidGeo, vcMaterial({ roughness: 0.55, metalness: 0.18 }), count);
  lids.name = 'tampos-automaticos';
  lids.castShadow = true;
  lids.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(lids);

  // painel do sensor de calor — brilha à noite e muda de cor ao abrir
  const panelGeo = new THREE.BoxGeometry(0.17, 0.21, 0.03);
  const panels = new THREE.InstancedMesh(panelGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }), count);
  panels.name = 'sensores-de-calor';
  panels.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(panels);

  /* ------------------------- estado interno ------------------------- */
  const yawQuat = spots.map((s) => new THREE.Quaternion().setFromAxisAngle(UP, s.yaw));
  const lidPos = spots.map((s) => new THREE.Vector3(s.x, s.y + 0.98, s.z));
  const panelPos = spots.map(
    (s) => new THREE.Vector3(s.x + Math.sin(s.yaw) * 0.37, s.y + 0.57, s.z + Math.cos(s.yaw) * 0.37),
  );

  const open = new Float32Array(count);
  const qLid = new THREE.Quaternion();
  const qTilt = new THREE.Quaternion();
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  const COLOR_IDLE = new THREE.Color(0x2fb3a6);
  const COLOR_OPEN = new THREE.Color(0x9cf7d3);

  for (let i = 0; i < count; i++) {
    matrix.compose(lidPos[i], yawQuat[i], ONE);
    lids.setMatrixAt(i, matrix);
    matrix.compose(panelPos[i], yawQuat[i], ONE);
    panels.setMatrixAt(i, matrix);
    panels.setColorAt(i, COLOR_IDLE);
  }
  lids.instanceMatrix.needsUpdate = true;
  panels.instanceMatrix.needsUpdate = true;
  panels.instanceColor!.needsUpdate = true;

  let openings = 0;

  const bins: SmartBins = {
    group,
    count,
    get openings() {
      return openings;
    },
    update(dt: number, night: number, people: number[]) {
      const k = Math.min(1, dt * 6.5);
      const glow = 0.55 + 0.45 * THREE.MathUtils.clamp(night, 0, 1);
      const r2 = DETECT_RADIUS * DETECT_RADIUS;

      for (let i = 0; i < count; i++) {
        const s = spots[i];
        let near = false;
        for (let p = 0; p < people.length; p += 2) {
          const dx = people[p] - s.x;
          const dz = people[p + 1] - s.z;
          if (dx * dx + dz * dz < r2) {
            near = true;
            break;
          }
        }

        const target = near ? 1 : 0;
        const before = open[i];
        open[i] += (target - open[i]) * k;
        if (near && before < 0.5) openings += 1;

        qTilt.setFromAxisAngle(X_AXIS, OPEN_ANGLE * open[i]);
        qLid.copy(yawQuat[i]).multiply(qTilt);
        matrix.compose(lidPos[i], qLid, ONE);
        lids.setMatrixAt(i, matrix);

        const active = open[i] > 0.35;
        color.copy(active ? COLOR_OPEN : COLOR_IDLE).multiplyScalar(glow * (active ? 1 : 0.8));
        panels.setColorAt(i, color);
      }

      lids.instanceMatrix.needsUpdate = true;
      if (panels.instanceColor) panels.instanceColor.needsUpdate = true;
    },
  };

  return bins;
}
