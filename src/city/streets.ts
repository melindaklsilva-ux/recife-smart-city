import * as THREE from 'three';
import { ROADS, TRAM_STATIONS } from './layout';
import { GeoBatch, box, cylinder, paint, pathRibbon, ribbon, vcMaterial } from '../core/geo';
import { PAL } from '../core/palette';
import { terrainHeight } from '../core/heightmap';
import { NavGraph, buildBikeGraph, buildWalkGraph, addLeisurePaths } from './nav';

export interface NightGlow {
  /** 0 = dia (luzes apagadas), 1 = noite (postes acesos com halo e poça de luz) */
  setNight(night: number): void;
}

export interface StreetResult {
  group: THREE.Group;
  walkGraph: NavGraph;
  bikeGraph: NavGraph;
  bikeGroup: THREE.Group;
  tramGroup: THREE.Group;
  furnitureGroup: THREE.Group;
  tram: TramSystem;
  nightGlow: NightGlow;
}

/** textura radial usada nos halos dos postes e nas poças de luz no chão */
function glowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,231,190,1)');
  g.addColorStop(0.32, 'rgba(255,209,150,0.42)');
  g.addColorStop(1, 'rgba(255,196,130,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** percurso do bonde com cantos arredondados */
function tramLoop(): [number, number][] {
  const x0 = -150, x1 = 128, z0 = -138, z1 = 132, r = 14;
  const pts: [number, number][] = [];
  const line = (ax: number, az: number, bx: number, bz: number) => {
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(len / 3));
    for (let i = 0; i < n; i++) {
      const t = i / n;
      pts.push([ax + (bx - ax) * t, az + (bz - az) * t]);
    }
  };
  const arc = (cx: number, cz: number, a0: number, a1: number) => {
    const n = 8;
    for (let i = 0; i < n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]);
    }
  };
  line(x0, z0 + r, x0, z1 - r);
  arc(x0 + r, z1 - r, Math.PI, Math.PI / 2);
  line(x0 + r, z1, x1 - r, z1);
  arc(x1 - r, z1 - r, Math.PI / 2, 0);
  line(x1, z1 - r, x1, z0 + r);
  arc(x1 - r, z0 + r, 0, -Math.PI / 2);
  line(x1 - r, z0, x0 + r, z0);
  arc(x0 + r, z0 + r, -Math.PI / 2, -Math.PI);
  return pts;
}

export class TramSystem {
  cars: THREE.Group[] = [];
  private ts = [0, 0.28, 0.56, 0.78];
  private len: number;

  constructor(private curve: THREE.CatmullRomCurve3, private speed = 5.4) {
    this.len = curve.getLength();
    for (let i = 0; i < this.ts.length; i++) {
      this.cars.push(this.buildCar());
    }
  }

  /** Bonde articulado com carroceria arredondada, janelas, portas e truques. */
  private buildCar() {
    const g = new THREE.Group();
    const shell = new GeoBatch();
    const glass = new GeoBatch();
    const glow = new GeoBatch();

    const W = 2.52;
    const L = 13.2;
    const y0 = 0.55; // altura do piso
    const top = 2.42; // cinta do teto
    const hw = W / 2;

    // perfil lateral (comprimento × altura) extrudado na largura: dá os
    // para-brisas inclinados e o vinco do teto sem blocos serrados
    const prof = new THREE.Shape();
    prof.moveTo(L / 2 - 0.3, y0);
    prof.quadraticCurveTo(L / 2, y0, L / 2, y0 + 0.34);
    prof.lineTo(L / 2, 1.78);
    prof.quadraticCurveTo(L / 2, 2.12, L / 2 - 0.34, 2.34);
    prof.lineTo(-L / 2 + 0.34, 2.34);
    prof.quadraticCurveTo(-L / 2, 2.12, -L / 2, 1.78);
    prof.lineTo(-L / 2, y0 + 0.34);
    prof.quadraticCurveTo(-L / 2, y0, -L / 2 + 0.3, y0);
    prof.lineTo(L / 2 - 0.3, y0);
    const body = new THREE.ExtrudeGeometry(prof, {
      depth: W - 0.1, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05,
      bevelSegments: 2, curveSegments: 8,
    });
    body.rotateY(-Math.PI / 2);
    body.translate((W - 0.1) / 2, 0, 0);
    shell.add(paint(body, 0xf1f4f3));
    const topY = top;

    /** barra com inclinação em X (pantógrafo, para-brisas) */
    const bar = (w: number, hh2: number, d: number, color: number, x: number, y: number, z: number, rx = 0) => {
      const geo = new THREE.BoxGeometry(w, hh2, d);
      if (rx) geo.rotateX(rx);
      geo.translate(x, y, z);
      return paint(geo, color);
    };

    // saia estreita, estribo e para-choques (deixa os truques à mostra)
    shell.add(box(1.46, 0.66, L - 1.9, 0x2b3538, 0, 0.16, 0));
    shell.add(box(W + 0.06, 0.09, L - 0.2, 0xced6d4, 0, y0 - 0.1, 0));
    for (const s of [-1, 1]) {
      shell.add(box(W - 0.3, 0.34, 0.22, 0x3a4446, 0, y0 + 0.02, s * (L / 2 - 0.03)));
      shell.add(box(W - 0.5, 0.5, 0.16, 0x2b3538, 0, 0.24, s * (L / 2 - 0.06)));
    }

    // identidade visual: faixa turquesa e filete âmbar
    for (const s of [-1, 1]) {
      shell.add(box(0.05, 0.34, L - 1.0, 0x2f8f8a, s * (hw + 0.01), 0.98, 0));
      shell.add(box(0.05, 0.09, L - 1.0, 0xe8a13c, s * (hw + 0.01), 0.86, 0));
    }

    // faixa de janelas, montantes e portas
    for (const s of [-1, 1]) {
      glass.add(box(0.06, 0.74, L - 1.5, 0x243b47, s * (hw + 0.02), 1.55, 0));
      for (let z = -L / 2 + 1.3; z < L / 2 - 1.2; z += 1.55) {
        shell.add(box(0.07, 0.78, 0.1, 0xe7edec, s * (hw + 0.025), 1.53, z));
      }
      for (const z of [-3.35, 3.35]) {
        glass.add(box(0.07, 1.46, 1.12, 0x1d3038, s * (hw + 0.03), 0.68, z));
        shell.add(box(0.08, 1.56, 0.1, 0xd9e0de, s * (hw + 0.035), 0.62, z - 0.61));
        shell.add(box(0.08, 1.56, 0.1, 0xd9e0de, s * (hw + 0.035), 0.62, z + 0.61));
      }
    }

    // frente e traseira: para-brisas inclinados, letreiro e faróis
    const rake = 0.52;
    for (const s of [-1, 1]) {
      const zf = s * (L / 2 - 0.16);
      const ws = new THREE.BoxGeometry(W - 0.42, 0.86, 0.07);
      ws.rotateX(s * rake);
      ws.translate(0, 2.0, zf);
      glass.add(paint(ws, 0x243b47));
      const sign = new THREE.BoxGeometry(W - 0.86, 0.26, 0.06);
      sign.rotateX(s * rake);
      sign.translate(0, 2.3, zf - s * 0.03);
      glow.add(paint(sign, 0xf6e3b0));
      for (const x of [-0.78, 0.78]) {
        glow.add(box(0.32, 0.18, 0.07, 0xfff4d8, x, 1.06, s * (L / 2 + 0.01)));
      }
      shell.add(box(W - 0.7, 0.2, 0.1, 0x33403f, 0, 0.72, s * (L / 2 + 0.01)));
    }

    // teto: cinta clara, ar-condicionado e painéis fotovoltaicos
    shell.add(box(W - 0.34, 0.1, L - 1.5, 0xd7dedb, 0, topY - 0.02, 0));
    shell.add(box(1.42, 0.24, 2.4, 0x3c474a, 0, topY + 0.08, 1.9));
    for (const x of [-0.52, 0.52]) {
      shell.add(box(0.98, 0.05, 5.2, 0x1d2b47, x, topY + 0.08, -1.7));
    }

    // pantógrafo
    shell.add(box(1.1, 0.08, 0.5, 0x8a9294, 0, topY + 0.08, -3.8));
    for (const x of [-0.3, 0.3]) {
      shell.add(bar(0.05, 1.15, 0.05, 0x4a5356, x, topY + 0.36, -3.55, 0.55));
    }
    shell.add(box(1.4, 0.05, 0.06, 0x9aa3a5, 0, topY + 0.71, -3.8));

    // truques com rodas
    for (const bz of [-4.1, 4.1]) {
      shell.add(box(2.34, 0.34, 1.9, 0x2b3538, 0, 0.22, bz));
      for (const s of [-1, 1]) {
        for (const dz of [-0.6, 0.6]) {
          const wheel = new THREE.CylinderGeometry(0.4, 0.4, 0.16, 14);
          wheel.rotateZ(Math.PI / 2);
          wheel.translate(s * 1.14, 0.4, bz + dz);
          shell.add(paint(wheel, 0x23282a));
        }
      }
    }

    const matShell = vcMaterial({ roughness: 0.42, metalness: 0.25 });
    const matGlass = new THREE.MeshStandardMaterial({
      color: 0x2b4652, roughness: 0.1, metalness: 0.6,
    });
    const matGlow = new THREE.MeshStandardMaterial({
      color: 0xfff3d8, emissive: 0xffd9a0, emissiveIntensity: 1.3, roughness: 0.4,
    });

    g.add(shell.mesh(matShell, true, true));
    g.add(glass.mesh(matGlass, false, true));
    g.add(glow.mesh(matGlow, false, false));

    return g;
  }

  update(dt: number) {
    for (let i = 0; i < this.cars.length; i++) {
      this.ts[i] = (this.ts[i] + (this.speed * dt) / this.len) % 1;
      const t = this.ts[i];
      const p = this.curve.getPointAt(t);
      const n = this.curve.getPointAt((t + 0.004) % 1);
      const car = this.cars[i];
      car.position.set(p.x, 0.02, p.z);
      car.lookAt(n.x, 0.02, n.z);
    }
  }
}

export function buildStreets(): StreetResult {
  const group = new THREE.Group();
  group.name = 'ruas';

  const bRoad = new GeoBatch();
  const bRoadEW = new GeoBatch();
  const bWalk = new GeoBatch();
  const bWalkEW = new GeoBatch();
  const bCurb = new GeoBatch();
  const bPaint = new GeoBatch();
  const bBike = new GeoBatch();
  const bFurn = new GeoBatch();
  const bTram = new GeoBatch();

  const main = ROADS.filter((r) => r.main);
  const intersections: { x: number; z: number; wNs: number; wEw: number }[] = [];
  for (const a of ROADS.filter((r) => r.dir === 'ns')) {
    for (const b of ROADS.filter((r) => r.dir === 'ew')) {
      if (a.at < b.from || a.at > b.to) continue;
      if (b.at < a.from || b.at > a.to) continue;
      intersections.push({ x: a.at, z: b.at, wNs: a.width, wEw: b.width });
    }
  }
  const nearCross = (x: number, z: number, r = 14) =>
    intersections.some((i) => Math.hypot(i.x - x, i.z - z) < r);

  /* ------------------------- vias ------------------------- */
  for (const r of ROADS) {
    const lift = r.dir === 'ns' ? 0.1 : 0.115;
    const batch = r.dir === 'ns' ? bRoad : bRoadEW;
    const x0 = r.dir === 'ns' ? r.at : r.from;
    const z0 = r.dir === 'ns' ? r.from : r.at;
    const x1 = r.dir === 'ns' ? r.at : r.to;
    const z1 = r.dir === 'ns' ? r.to : r.at;
    batch.add(ribbon(x0, z0, x1, z1, r.width, lift, PAL.asphalt));

    // guias / meios-fios
    const off = r.width / 2 + 0.16;
    for (const s of [-1, 1]) {
      const dx = r.dir === 'ns' ? s * off : 0;
      const dz = r.dir === 'ns' ? 0 : s * off;
      bCurb.add(ribbon(x0 + dx, z0 + dz, x1 + dx, z1 + dz, 0.34, 0.24, PAL.curb));
    }

    // calçadas
    const walkOff = r.width / 2 + 4.0;
    const wb = r.dir === 'ns' ? bWalk : bWalkEW;
    for (const s of [-1, 1]) {
      const dx = r.dir === 'ns' ? s * walkOff : 0;
      const dz = r.dir === 'ns' ? 0 : s * walkOff;
      wb.add(ribbon(x0 + dx, z0 + dz, x1 + dx, z1 + dz, 3.6, 0.235, PAL.sidewalk));
    }

    // ciclovia nas vias principais
    if (r.main) {
      const bikeOff = r.width / 2 + 1.2;
      for (const s of [-1, 1]) {
        const dx = r.dir === 'ns' ? s * bikeOff : 0;
        const dz = r.dir === 'ns' ? 0 : s * bikeOff;
        bBike.add(ribbon(x0 + dx, z0 + dz, x1 + dx, z1 + dz, 2.3, 0.2, PAL.bikeLane));
        const bx = r.dir === 'ns' ? s * (bikeOff + 0.62) : 0;
        const bz = r.dir === 'ns' ? 0 : s * (bikeOff + 0.62);
        bPaint.add(ribbon(x0 + bx, z0 + bz, x1 + bx, z1 + bz, 0.16, 0.215, PAL.paint));
      }

      // eixo central tracejado + faixas de bordo

      const len = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.floor(len / 9);
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const cx = x0 + (x1 - x0) * t;
        const cz = z0 + (z1 - z0) * t;
        if (nearCross(cx, cz, 12)) continue;
        const w = r.dir === 'ns' ? 0.34 : 3.6;
        const d = r.dir === 'ns' ? 3.6 : 0.34;
        bPaint.add(box(w, 0.02, d, PAL.paint, cx, terrainHeight(cx, cz) + 0.17, cz));
      }
      for (const s of [-1, 1]) {
        const dx = r.dir === 'ns' ? s * (r.width / 2 - 0.55) : 0;
        const dz = r.dir === 'ns' ? 0 : s * (r.width / 2 - 0.55);
        bPaint.add(ribbon(x0 + dx, z0 + dz, x1 + dx, z1 + dz, 0.14, 0.17, PAL.paint));
      }
    }
  }

  /* -------------------- travessias de pedestres -------------------- */
  for (const it of intersections) {
    const hw = it.wNs / 2 + 0.4;
    const hh = it.wEw / 2 + 0.4;
    const ewOff = it.wEw / 2 + 4.0;
    const nsOff = it.wNs / 2 + 4.0;
    for (const sz of [-1, 1]) {
      const zc = it.z + sz * ewOff;
      for (let x = it.x - hw + 0.5; x < it.x + hw - 0.2; x += 1.0) {
        bPaint.add(box(0.55, 0.02, 3.4, PAL.paint, x, terrainHeight(x, zc) + 0.185, zc));
      }
    }
    for (const sx of [-1, 1]) {
      const xc = it.x + sx * nsOff;
      for (let z = it.z - hh + 0.5; z < it.z + hh - 0.2; z += 1.0) {
        bPaint.add(box(3.4, 0.02, 0.55, PAL.paint, xc, terrainHeight(xc, z) + 0.185, z));
      }
    }
  }

  /* ------------------------- bonde ------------------------- */
  const loopPts = tramLoop();
  bTram.add(pathRibbon(loopPts, 5.2, 0.13, 0x6a6f74, true));
  const railL: [number, number][] = [];
  const railR: [number, number][] = [];
  for (let i = 0; i < loopPts.length; i++) {
    const p = loopPts[i];
    const nx = loopPts[(i + 1) % loopPts.length];
    const dx = nx[0] - p[0];
    const dz = nx[1] - p[1];
    const l = Math.hypot(dx, dz) || 1;
    const rx = -dz / l;
    const rz = dx / l;
    railL.push([p[0] + rx * 0.72, p[1] + rz * 0.72]);
    railR.push([p[0] - rx * 0.72, p[1] - rz * 0.72]);
  }
  bTram.add(pathRibbon(railL, 0.16, 0.22, PAL.tramRail, true));
  bTram.add(pathRibbon(railR, 0.16, 0.22, PAL.tramRail, true));

  // estações
  for (const st of TRAM_STATIONS) {
    // plataforma recuada do eixo do bonde, para o lado da cidade
    const sx = st.x > 100 ? st.x - 4.4 : st.x < -140 ? st.x + 4.4 : st.x;
    const sz = Math.abs(st.z) > 100 ? st.z + 4.4 : st.z;
    const y = terrainHeight(sx, sz);
    bFurn.add(box(15, 0.28, 4.2, 0xd9d3c4, sx, y + 0.22, sz));
    bFurn.add(box(15.4, 0.16, 4.6, 0x2f8f8a, sx, y + 3.5, sz));
    for (const dz of [-6.4, 6.4]) {
      for (const dx of [-1.6, 1.6]) {
        bFurn.add(cylinder(0.1, 0.1, 3.3, 5, 0xb9c3cc, sx + dx, y + 0.4, sz + dz));
      }
    }
    bFurn.add(box(5.2, 0.1, 0.6, 0x8a5a3b, sx, y + 0.8, sz - 1.2));
    bFurn.add(box(0.14, 2.4, 0.14, 0x9aa3a8, sx + 7.6, y + 0.5, sz));
    bFurn.add(box(1.5, 0.7, 0.1, 0x1b3a44, sx + 7.6, y + 2.6, sz));
  }

  /* ------------------- mobiliário e sensores ------------------- */
  const lampHeads = new GeoBatch();
  const lampTips: [number, number, number][] = [];
  for (const r of main) {
    const off = r.width / 2 + 3.9;
    const len = r.to - r.from;
    const n = Math.floor(len / 26);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const along = r.from + len * t;
      for (const s of [-1, 1]) {
        const x = r.dir === 'ns' ? r.at + s * off : along;
        const z = r.dir === 'ns' ? along : r.at + s * off;
        if (nearCross(x, z, 11)) continue;
        const y = terrainHeight(x, z) + 0.24;
        bFurn.add(cylinder(0.1, 0.14, 4.8, 6, 0x707a80, x, y, z));
        const ax = r.dir === 'ns' ? -s * 0.9 : 0;
        const az = r.dir === 'ns' ? 0 : -s * 0.9;
        bFurn.add(box(r.dir === 'ns' ? 1.9 : 0.12, 0.12, r.dir === 'ns' ? 0.12 : 1.9, 0x707a80, x + ax * 0.5, y + 4.75, z + az * 0.5));
        lampHeads.add(box(0.68, 0.16, 0.3, 0xf2e2bc, x + ax, y + 4.6, z + az));
        lampTips.push([x + ax, y + 4.68, z + az]);
        if (i % 3 === 1) {
          bFurn.add(cylinder(0.28, 0.24, 0.86, 8, 0x3b7f7a, x + 0.9, y, z + 0.9));
          bFurn.add(cylinder(0.3, 0.3, 0.08, 8, 0x2c4a48, x + 0.9, y + 0.86, z + 0.9));
        }
        if (i % 4 === 2) {
          const bx = x + 1.4, bz = z + 0.4;
          bFurn.add(box(1.5, 0.1, 0.45, 0x9a6a45, bx, y + 0.48, bz));
          bFurn.add(box(0.12, 0.45, 0.4, 0x7a522f, bx - 0.6, y, bz));
          bFurn.add(box(0.12, 0.45, 0.4, 0x7a522f, bx + 0.6, y, bz));
        }
      }
    }
  }
  // sensores IoT / qualidade do ar nas esquinas
  for (let i = 0; i < intersections.length; i++) {
    const it = intersections[i];
    if (i % 2) continue;
    const x = it.x + it.wNs / 2 + 4.6;
    const z = it.z + it.wEw / 2 + 4.6;
    const y = terrainHeight(x, z) + 0.24;
    bFurn.add(cylinder(0.07, 0.09, 3.2, 5, 0x8a949a, x, y, z));
    bFurn.add(box(0.42, 0.34, 0.28, 0x2fb3a6, x, y + 3.1, z));
    bFurn.add(box(0.3, 0.12, 0.2, 0x1b3a44, x, y + 2.62, z));
  }

  /* ------------------------- malhas ------------------------- */
  const asphaltMat = vcMaterial({ roughness: 0.94, metalness: 0.02 });
  const road = bRoad.mesh(asphaltMat, false, true);
  const roadEW = bRoadEW.mesh(
    vcMaterial({ roughness: 0.94, metalness: 0.02, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: 1 }),
    false, true,
  );
  group.add(road, roadEW);

  group.add(bWalk.mesh(vcMaterial({ roughness: 0.9 }), false, true));
  group.add(bWalkEW.mesh(
    vcMaterial({ roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: 1 }),
    false, true,
  ));
  group.add(bCurb.mesh(vcMaterial({ roughness: 0.85 }), true, true));
  group.add(bPaint.mesh(
    vcMaterial({ roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: 2 }),
    false, true,
  ));

  const bikeGroup = new THREE.Group();
  bikeGroup.name = 'mobilidade-ciclovias';
  const bikeMesh = bBike.mesh(vcMaterial({ roughness: 0.88 }), false, true);
  bikeMesh.name = 'ciclovias';
  bikeGroup.add(bikeMesh);

  const tramGroup = new THREE.Group();
  tramGroup.name = 'mobilidade-bonde';
  tramGroup.add(bTram.mesh(vcMaterial({ roughness: 0.55, metalness: 0.35 }), true, true));

  const furnitureGroup = new THREE.Group();
  furnitureGroup.name = 'infraestrutura-urbana';
  furnitureGroup.add(bFurn.mesh(vcMaterial({ roughness: 0.75, metalness: 0.1 }), true, true));
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xfff1cf, emissive: 0xffd9a0, emissiveIntensity: 0.25, roughness: 0.4,
  });
  const lampMesh = lampHeads.mesh(lampMat, false, false);
  lampMesh.name = 'luminarias';
  furnitureGroup.add(lampMesh);

  /* ------------- iluminação noturna dos postes ------------- */
  const tex = glowTexture();
  const nightGroup = new THREE.Group();
  nightGroup.name = 'iluminacao-noturna';

  const haloMat = new THREE.SpriteMaterial({
    map: tex, color: 0xffd9a0, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  for (const [x, y, z] of lampTips) {
    const halo = new THREE.Sprite(haloMat);
    halo.position.set(x, y + 0.1, z);
    halo.scale.set(7.5, 7.5, 1);
    nightGroup.add(halo);
  }

  // poças de luz projetadas no chão, sob cada luminária
  const pools = new GeoBatch();
  for (const [x, , z] of lampTips) {
    const disc = new THREE.PlaneGeometry(15, 15);
    disc.rotateX(-Math.PI / 2);
    disc.translate(x, terrainHeight(x, z) + 0.26, z);
    pools.add(disc);
  }
  const poolMat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, opacity: 0,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const poolMesh = pools.mesh(poolMat, false, false);
  poolMesh.name = 'pocas-de-luz';
  poolMesh.renderOrder = 3;
  nightGroup.add(poolMesh);
  furnitureGroup.add(nightGroup);

  group.add(bikeGroup, tramGroup, furnitureGroup);

  const curve = new THREE.CatmullRomCurve3(
    loopPts.map(([x, z]) => new THREE.Vector3(x, 0, z)), true, 'catmullrom', 0.2,
  );
  const tram = new TramSystem(curve);
  for (const car of tram.cars) tramGroup.add(car);

  /* ------------------------- grafos ------------------------- */
  const walkGraph = buildWalkGraph(ROADS);
  addLeisurePaths(walkGraph);
  const bikeGraph = buildBikeGraph(ROADS);

  const nightGlow: NightGlow = {
    setNight(night: number) {
      const n = THREE.MathUtils.clamp(night, 0, 1);
      lampMat.emissiveIntensity = 0.25 + 2.6 * n;
      haloMat.opacity = 0.9 * n;
      poolMat.opacity = 0.7 * n;
      nightGroup.visible = n > 0.03;
    },
  };

  return { group, walkGraph, bikeGraph, bikeGroup, tramGroup, furnitureGroup, tram, nightGlow };
}
