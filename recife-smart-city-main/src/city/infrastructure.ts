import * as THREE from 'three';
import {
  NET_META, TURBINES, WNODES, WLINKS, linkRoute,
  type NetKind, type TurbineDef, type WNode,
} from './waterNetwork';
import { GeoBatch, box, cylinder, hipRoof, pad, paint, vcMaterial } from '../core/geo';
import { terrainHeight } from '../core/heightmap';
import type { CitySimulation } from '../sim/simulation';

type Snapshot = ReturnType<CitySimulation['snapshot']>;

const NETS: NetKind[] = ['bruta', 'potavel', 'esgoto', 'pluvial', 'reuso'];

/* ------------------------------------------------------------------ */
/* Tubulações com fluxo animado                                        */
/* ------------------------------------------------------------------ */

interface FlowMat {
  mat: THREE.MeshStandardMaterial;
  shader?: { uniforms: Record<string, { value: number }> };
}

function flowMaterial(color: number): FlowMat {
  const fm: FlowMat = {
    mat: new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.35,
      metalness: 0.45,
      emissive: new THREE.Color(color),
      emissiveIntensity: 0.55,
    }),
  };
  fm.mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.uniforms.uSpeed = { value: 0.18 };
    shader.vertexShader = `varying float vDist;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\n  vDist = uv.y;',
    );
    shader.fragmentShader = `varying float vDist;\nuniform float uTime;\nuniform float uSpeed;\n${shader.fragmentShader}`.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
       float f = fract(vDist * 0.16 - uTime * uSpeed);
       float p = smoothstep(0.62, 1.0, f) * (1.0 - smoothstep(0.94, 1.0, f));
       totalEmissiveRadiance += vColor * p * 2.6;`,
    );
    fm.shader = shader as unknown as FlowMat['shader'];
  };
  return fm;
}

function pipeGeometry(pts: [number, number][], depth: number, radius: number, color: number, segs = 8) {
  // amostragem densa para acompanhar o relevo
  const line: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(len / 10));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const x = x0 + (x1 - x0) * t;
      const z = z0 + (z1 - z0) * t;
      line.push({ x, y: terrainHeight(x, z) + depth, z });
    }
  }
  const last = pts[pts.length - 1];
  line.push({ x: last[0], y: terrainHeight(last[0], last[1]) + depth, z: last[1] });

  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let run = 0;
  for (let i = 0; i < line.length; i++) {
    const p = line[i];
    const prev = line[Math.max(0, i - 1)];
    const next = line[Math.min(line.length - 1, i + 1)];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    let tz = next.z - prev.z;
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl; ty /= tl; tz /= tl;
    // lateral horizontal, perpendicular ao traçado
    let sx = -tz, sz = tx;
    const sl = Math.hypot(sx, sz) || 1;
    sx /= sl; sz /= sl;
    // "up" do tubo: t × lateral (a lateral não tem componente vertical)
    let upx = ty * sz;
    let upy = tz * sx - tx * sz;
    let upz = -ty * sx;
    const ul = Math.hypot(upx, upy, upz) || 1;
    upx /= ul; upy /= ul; upz /= ul;
    if (i > 0) run += Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z);
    for (let s = 0; s < segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      const ca = Math.cos(a) * radius;
      const sa = Math.sin(a) * radius;
      pos.push(p.x + sx * ca + upx * sa, p.y + upy * sa, p.z + sz * ca + upz * sa);
      uv.push(s / segs, run);
    }
  }
  for (let i = 0; i < line.length - 1; i++) {
    for (let s = 0; s < segs; s++) {
      const a = i * segs + s;
      const b = i * segs + ((s + 1) % segs);
      const c = (i + 1) * segs + s;
      const d = (i + 1) * segs + ((s + 1) % segs);
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return paint(g, color);
}

/* ------------------------------------------------------------------ */
/* Estruturas de superfície                                            */
/* ------------------------------------------------------------------ */

function buildTank(b: GeoBatch, n: WNode, water: THREE.Group) {
  const base = terrainHeight(n.x, n.z);
  const padY = n.padY ?? 0;
  const d = n.tankD ?? 8;
  const h = n.tankH ?? 8;
  const top = base + padY;

  if (padY > 1.5) {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        b.add(cylinder(0.42, 0.52, padY, 8, 0xb9c0c4, n.x + sx * d * 0.32, base, n.z + sz * d * 0.32));
      }
    }
    // contraventamento
    for (const sz of [-1, 1]) {
      b.add(box(d * 0.72, 0.28, 0.28, 0xa8b0b5, n.x, top - 2.4, n.z + sz * d * 0.32));
    }
    b.add(box(d * 0.88, 0.5, d * 0.88, 0xc7ced2, n.x, top - 0.5, n.z));
  } else {
    b.add(cylinder(d * 0.68, d * 0.72, 0.9, 14, 0xc7ced2, n.x, base - 0.4, n.z));
  }

  // casca (cilindro oco: paredes + fundo + tampa)
  b.add(cylinder(d / 2, d / 2, h, 16, 0xd9dee0, n.x, top, n.z));
  b.add(cylinder(d / 2 + 0.18, d / 2 + 0.18, 0.35, 16, 0xa8b2b8, n.x, top + h - 0.2, n.z));
  b.add(hipRoof(d + 0.6, d + 0.6, 1.1, 0x9aa5ab, n.x, top + h + 0.1, n.z));
  // escada
  b.add(box(0.7, h, 0.28, 0x8f989e, n.x + d / 2 + 0.2, top, n.z));
  // sensor de nível
  b.add(cylinder(0.09, 0.12, 1.1, 5, 0x2fb3a6, n.x + d * 0.3, top + h + 0.4, n.z));

  // espelho d'água dinâmico
  const r = d / 2 - 0.22;
  const wm = new THREE.Mesh(
    new THREE.CylinderGeometry(r, r, 1, 18),
    new THREE.MeshStandardMaterial({
      color: NET_META[n.net].color, roughness: 0.18, metalness: 0.35,
      emissive: new THREE.Color(NET_META[n.net].color), emissiveIntensity: 0.35,
      transparent: true, opacity: 0.9,
    }),
  );
  wm.position.set(n.x, top + h * 0.5, n.z);
  wm.userData.base = top;
  wm.userData.h = h;
  wm.name = `nivel-${n.id}`;
  water.add(wm);
}

function buildPlant(b: GeoBatch, n: WNode, rotors: THREE.Object3D[], color: number) {
  const base = terrainHeight(n.x, n.z);
  const dry = n.id === 'ete';
  // pátio
  b.add(pad(n.x - 34, n.z - 24, n.x + 34, n.z + 24, 0.12, 0x9aa3a0));
  // bacia de decantação
  b.add(cylinder(11, 11, 1.1, 20, 0xbfc7c4, n.x - 16, base, n.z - 4));
  b.add(cylinder(9.6, 9.6, 0.5, 20, color, n.x - 16, base + 0.75, n.z - 4));
  b.add(cylinder(11.3, 11.3, 0.5, 20, 0xd7dcda, n.x - 16, base + 1.25, n.z - 4));
  // ponte raspadora giratória
  const rotor = new THREE.Group();
  const arm = new THREE.Mesh(
    new THREE.BoxGeometry(19, 0.24, 0.5),
    new THREE.MeshStandardMaterial({ color: 0xcfd6d6, roughness: 0.6, metalness: 0.4 }),
  );
  arm.position.y = 0;
  rotor.add(arm);
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(1.1, 1.1, 0.9, 10),
    new THREE.MeshStandardMaterial({ color: 0x8f989e, roughness: 0.6 }),
  );
  rotor.add(hub);
  rotor.position.set(n.x - 16, base + 2.2, n.z - 4);
  rotors.push(rotor);

  // tanques de aeração / filtros
  for (let i = 0; i < 3; i++) {
    b.add(box(9, 3.4, 7, 0xc3cac8, n.x + 2 + i * 11, base, n.z - 6));
    b.add(box(9.6, 0.4, 7.6, 0x8f989e, n.x + 2 + i * 11, base + 3.4, n.z - 6));
  }
  // casa de química / controle
  b.add(box(16, 5.5, 9, 0xe8e4d8, n.x + 4, base, n.z + 10));
  b.add(hipRoof(16.8, 9.8, 1.4, 0x8d9499, n.x + 4, base + 5.5, n.z + 10));
  b.add(box(5.4, 2.3, 0.16, 0x33485c, n.x + 4, base + 1.4, n.z + 14.55));
  // tubulações aparentes
  for (let i = 0; i < 4; i++) {
    b.add(cylinder(0.35, 0.35, 12, 6, color, n.x - 8 + i * 6, base + 0.4, n.z + 3));
  }
  // chaminé / exaustão
  b.add(cylinder(0.8, 0.9, 6.5, 8, 0xa8b0b5, n.x + 12, base, n.z + 10));
  // placa
  b.add(box(0.18, 2.6, 0.18, 0x9aa3a8, n.x - 26, base, n.z - 18));
  b.add(box(4.6, 1.2, 0.14, dry ? 0x2f7f9e : 0x2f8f7e, n.x - 26, base + 2.2, n.z - 18));
}

function buildPumpHouse(b: GeoBatch, x: number, z: number) {
  const base = terrainHeight(x, z);
  b.add(box(11, 4.4, 8, 0xdfe3e0, x, base, z));
  b.add(box(11.6, 0.4, 8.6, 0x9aa3a8, x, base + 4.4, z));
  b.add(box(3.4, 2.2, 0.14, 0x33485c, x - 2, base + 1.2, z + 4.05));
  b.add(cylinder(0.5, 0.6, 2.6, 8, 0x8f989e, x + 3.4, base + 4.4, z - 2));
  b.add(box(0.2, 3.4, 0.2, 0x2fb3a6, x - 4.6, base + 4.4, z + 2.4));
  b.add(box(0.9, 0.5, 0.9, 0x2fb3a6, x - 4.6, base + 7.5, z + 2.4));
}

function buildJunction(b: GeoBatch, n: WNode) {
  const base = terrainHeight(n.x, n.z);
  const depth = NET_META[n.net].depth;
  // câmara subterrânea
  b.add(box(4.2, 2.6, 4.2, 0x8c9498, n.x, base + depth - 1.3, n.z));
  // tampão / caixa de inspeção
  b.add(cylinder(1.1, 1.1, 0.35, 12, 0x6f777b, n.x, base + 0.02, n.z));
  b.add(box(0.16, 1.5, 0.16, 0x9aa3a8, n.x + 1.6, base, n.z + 1.2));
  b.add(box(0.7, 0.4, 0.5, 0x2fb3a6, n.x + 1.6, base + 1.4, n.z + 1.2));
}

function buildSource(b: GeoBatch, n: WNode) {
  const base = terrainHeight(n.x, n.z);
  b.add(box(9, 1.4, 7, 0x9aa3a0, n.x, base - 0.8, n.z));
  b.add(cylinder(2.2, 2.4, 4.2, 12, 0xbfc7c4, n.x + 3, base, n.z));
  b.add(box(6, 3.2, 4, 0xd9dcd8, n.x - 4, base, n.z));
  for (let i = 0; i < 3; i++) {
    b.add(box(0.5, 0.5, 3, 0x6f777b, n.x - 6 + i * 2.4, base + 1.2, n.z + 2.4));
  }
}

function buildOutfall(b: GeoBatch, n: WNode) {
  const base = terrainHeight(n.x, n.z);
  b.add(cylinder(1.7, 1.9, 3.2, 12, 0x8f989e, n.x, base - 0.6, n.z));
  b.add(box(5, 1.2, 5, 0x9aa3a0, n.x, base - 0.4, n.z));
  b.add(box(0.16, 2.2, 0.16, 0xc7ced2, n.x + 2, base, n.z + 2));
}

function buildDemand(b: GeoBatch, n: WNode) {
  const base = terrainHeight(n.x, n.z);
  b.add(box(2.2, 1.6, 1.4, 0xb8c2c4, n.x, base, n.z));
  b.add(box(2.4, 0.2, 1.6, 0x8f989e, n.x, base + 1.6, n.z));
  b.add(box(0.9, 0.28, 0.1, 0x2fb3a6, n.x, base + 1.9, n.z + 0.8));
}

/* ------------------------------------------------------------------ */
/* Turbinas                                                            */
/* ------------------------------------------------------------------ */

interface TurbineVis {
  rotor: THREE.Object3D;
  gate: THREE.Mesh;
}

function buildTurbine(b: GeoBatch, t: TurbineDef, units: TurbineVis[]) {
  const { x, z } = t.site;
  const base = terrainHeight(x, z);
  const net = WLINKS.find((l) => l.id === t.link)!.net;
  // casa de máquinas com frente de vidro
  b.add(pad(x - 9, z - 8, x + 9, z + 8, 0.1, 0xa7aeae));
  b.add(box(12, 6.2, 9, 0xe4e6e0, x, base, z));
  b.add(box(12.8, 0.5, 9.8, 0x9aa3a8, x, base + 6.2, z));
  b.add(box(7, 5, 9.4, 0x2c4a63, x, base + 0.6, z));
  b.add(box(0.5, 0.4, 9.8, 0x9aa3a8, x - 5.2, base + 5.2, z));
  // tubulação de entrada/saída
  b.add(box(9, 1.5, 1.5, NET_META[net].color, x - 8, base + 1.4, z + 2.6));

  // rotor (eixo vertical, visível de cima)
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color: 0xc9d2d4, metalness: 0.85, roughness: 0.28 });
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 0.3, 16), mat);
  g.add(disc);
  for (let i = 0; i < 8; i++) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.9, 0.16), mat);
    const a = (i / 8) * Math.PI * 2;
    blade.position.set(Math.cos(a) * 1.05, 0, Math.sin(a) * 1.05);
    blade.rotation.y = -a;
    g.add(blade);
  }
  const hub2 = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 1.1, 10), mat);
  g.add(hub2);
  g.position.set(x, base + 3.2, z);

  // indicador luminoso
  const gate = new THREE.Mesh(
    new THREE.SphereGeometry(0.55, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0x2fae7e, emissive: 0x2fae7e, emissiveIntensity: 1.6 }),
  );
  gate.position.set(x + 5.2, base + 7.4, z);
  units.push({ rotor: g, gate });
}

/* ------------------------------------------------------------------ */

export interface InfraResult {
  group: THREE.Group;
  update(snap: Snapshot, dt: number, time: number): void;
  setNetVisible(net: NetKind, on: boolean): void;
}

export function buildInfrastructure(): InfraResult {
  const group = new THREE.Group();
  group.name = 'infraestrutura';

  /* ---------------- tubulações ---------------- */
  const pipes: Record<string, THREE.Object3D> = {};
  const flowMats: FlowMat[] = [];

  for (const net of NETS) {
    const b = new GeoBatch();
    const meta = NET_META[net];
    const links = WLINKS.filter((l) => l.net === net);
    for (const l of links) {
      // escala diagramática: tubos reais ficariam com ~1 px na vista aérea
      const r = (0.2 + (l.dMm / 1000) * 1.15) * 1.7;
      b.add(pipeGeometry(linkRoute(l), meta.depth, r, meta.color));
    }
    const fm = flowMaterial(meta.color);
    flowMats.push(fm);
    const mesh = b.mesh(fm.mat, false, false);
    mesh.name = `rede-${net}`;
    mesh.renderOrder = 2;
    pipes[net] = mesh;
    group.add(mesh);
  }

  /* ---------------- estruturas ---------------- */
  const bStruct = new GeoBatch();
  const bMark = new GeoBatch();
  const water = new THREE.Group();
  water.name = 'niveis';

  const rotors: THREE.Object3D[] = [];
  const turbUnits: TurbineVis[] = [];

  for (const n of WNODES) {
    const meta = NET_META[n.net];
    if (n.kind === 'tank') buildTank(bStruct, n, water);
    else if (n.kind === 'plant') buildPlant(bStruct, n, rotors, meta.color);
    else if (n.kind === 'pump') buildPumpHouse(bStruct, n.x, n.z);
    else if (n.kind === 'junction') buildJunction(bStruct, n);
    else if (n.kind === 'source') buildSource(bStruct, n);
    else if (n.kind === 'outfall') buildOutfall(bStruct, n);
    else buildDemand(bStruct, n);

    // marcador de rede
    const base = terrainHeight(n.x, n.z);
    bMark.add(box(0.14, 2.4, 0.14, 0x9aa3a8, n.x + 3, base + 0.2, n.z - 3));
    bMark.add(box(1.0, 0.55, 0.14, meta.color, n.x + 3, base + 2.5, n.z - 3));
  }

  for (const t of TURBINES) buildTurbine(bStruct, t, turbUnits);

  const structMesh = bStruct.mesh(vcMaterial({ roughness: 0.72, metalness: 0.12 }), true, true);
  structMesh.name = 'estruturas';
  group.add(structMesh);

  // holofotes nos pontos de turbina
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0x7ef2c6, transparent: true, opacity: 0.14, depthWrite: false,
  });
  for (const t of TURBINES) {
    const base = terrainHeight(t.site.x, t.site.z);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.4, 16, 12, 1, true), beamMat);
    beam.position.set(t.site.x, base + 8, t.site.z);
    beam.name = 'feixe-turbina';
    group.add(beam);
  }

  const markMesh = bMark.mesh(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, emissive: 0x111111 }),
    false, false,
  );
  group.add(markMesh);

  // grupos dinâmicos
  for (const g of rotors) group.add(g);
  for (const u of turbUnits) group.add(u.rotor, u.gate);
  group.add(water);

  const tmp = new THREE.Color();

  return {
    group,
    setNetVisible(net, on) {
      const p = pipes[net];
      if (p) p.visible = on;
    },
    update(snap, dt, time) {
      for (const fm of flowMats) {
        if (fm.shader) fm.shader.uniforms.uTime.value = time;
      }
      // níveis dos reservatórios
      const tankLevels: Record<string, number> = {
        resAlto: snap.potable.tanks.alto.level,
        resPot: snap.potable.tanks.pot.level,
        resReuso: snap.potable.tanks.reuso.level,
        resPluvAlto: snap.potable.tanks.pluvAlto.level,
        resPluvBaixo: snap.potable.tanks.pluvBaixo.level,
      };
      for (const w of water.children) {
        const id = w.name.replace('nivel-', '');
        const lvl = Math.max(0.02, tankLevels[id] ?? 0.4);
        const h = (w.userData.h as number) * lvl;
        w.scale.y = h;
        w.position.y = (w.userData.base as number) + h / 2;
      }
      // rotores de decantação (lentos)
      for (const r of rotors) r.rotation.y += dt * 0.12;
      // turbinas: giro proporcional à vazão
      for (let i = 0; i < turbUnits.length; i++) {
        const u = turbUnits[i];
        const tel = snap.turbines[i];
        const rpm = tel ? Math.min(14, tel.flowLps / Math.max(1, tel.maxExtract) * 9) : 0;
        u.rotor.rotation.y += dt * rpm * 0.6;
        tmp.setHex(tel?.active ? 0x2fae7e : 0x8a9298);
        const mat = u.gate.material as THREE.MeshStandardMaterial;
        mat.color.copy(tmp);
        mat.emissive.copy(tmp);
      }
    },
  };
}
