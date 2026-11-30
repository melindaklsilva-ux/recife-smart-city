import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { terrainHeight } from './heightmap';

/** Cor por vértice — permite que centenas de geometrias compartilhem um único material. */
export function paint(g: THREE.BufferGeometry, hex: number, shade = 1): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r * shade;
    arr[i * 3 + 1] = c.g * shade;
    arr[i * 3 + 2] = c.b * shade;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

/** Normaliza a geometria para mesclagem (não indexada, com uv e color). */
function norm(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  if (!out.attributes.uv) {
    const n = out.attributes.position.count;
    out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  }
  if (!out.attributes.color) paint(out, 0xffffff);
  if (!out.attributes.normal) out.computeVertexNormals();
  out.clearGroups();
  return out;
}

/** Mescla geometrias avulsas, cada uma com sua cor de vértice. */
export function mergeParts(parts: { g: THREE.BufferGeometry; c: number }[]): THREE.BufferGeometry {
  const geos = parts.map((p) => norm(paint(p.g, p.c)));
  return mergeGeometries(geos, false) ?? new THREE.BufferGeometry();
}

/** Acumula geometrias e devolve uma única malha (1 draw call). */
export class GeoBatch {
  private geos: THREE.BufferGeometry[] = [];

  add(g: THREE.BufferGeometry) {
    this.geos.push(norm(g));
    return this;
  }

  mesh(material: THREE.Material, cast = true, receive = true): THREE.Mesh {
    const merged = this.geos.length ? mergeGeometries(this.geos, false) : new THREE.BufferGeometry();
    const m = new THREE.Mesh(merged ?? new THREE.BufferGeometry(), material);
    m.castShadow = cast;
    m.receiveShadow = receive;
    m.matrixAutoUpdate = false;
    return m;
  }
}

export function vcMaterial(opts: Partial<THREE.MeshStandardMaterialParameters> = {}) {
  return new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.02,
    flatShading: false,
    ...opts,
  });
}

/* ------------------------------------------------------------------ */
/* Primitivas posicionadas                                             */
/* ------------------------------------------------------------------ */

export function box(
  w: number, h: number, d: number, color: number,
  x: number, y: number, z: number, rotY = 0, shade = 1,
): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rotY) g.rotateY(rotY);
  g.translate(x, y + h / 2, z);
  return paint(g, color, shade);
}

export function cylinder(
  rTop: number, rBot: number, h: number, seg: number, color: number,
  x: number, y: number, z: number, rotY = 0,
): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBot, h, seg);
  if (rotY) g.rotateY(rotY);
  g.translate(x, y + h / 2, z);
  return paint(g, color);
}

/** Telhado de quatro águas (colonial) */
export function hipRoof(w: number, d: number, h: number, color: number, x: number, y: number, z: number, rotY = 0) {
  const hw = w / 2, hd = d / 2;
  const verts = [
    -hw, 0, -hd, hw, 0, -hd, hw, 0, hd, -hw, 0, hd,
    -hw * 0.62, h, 0, hw * 0.62, h, 0,
  ];
  const idx = [
    0, 1, 5, 0, 5, 4, 1, 2, 5, 2, 3, 4, 2, 4, 5, 3, 0, 4,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (rotY) g.rotateY(rotY);
  g.translate(x, y, z);
  return paint(g, color);
}

/* ------------------------------------------------------------------ */
/* Faixas conformadas ao terreno (ruas, calçadas, ciclovias)           */
/* ------------------------------------------------------------------ */

export interface RibbonOpts {
  step?: number;
  lift?: number;
  widthFn?: (t: number) => number;
}

/** Faixa reta ao longo de (x0,z0)-(x1,z1), ajustada ao relevo. */
export function ribbon(
  x0: number, z0: number, x1: number, z1: number,
  width: number, lift: number, color: number,
  opts: RibbonOpts = {},
): THREE.BufferGeometry {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const step = opts.step ?? 4;
  const n = Math.max(1, Math.ceil(len / step));
  const dx = (x1 - x0) / len;
  const dz = (z1 - z0) / len;
  const rx = -dz;
  const rz = dx;

  const pos: number[] = [];
  const uvs: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const cx = x0 + (x1 - x0) * t;
    const cz = z0 + (z1 - z0) * t;
    const w = (opts.widthFn ? opts.widthFn(t) : width) / 2;
    for (const s of [-1, 1]) {
      const px = cx + rx * w * s;
      const pz = cz + rz * w * s;
      pos.push(px, terrainHeight(px, pz) + lift, pz);
      uvs.push(s > 0 ? 1 : 0, t * len);
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = i * 2, b = i * 2 + 1, c = i * 2 + 2, d = i * 2 + 3;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return paint(g, color);
}

/** Faixa contínua ao longo de uma polilinha (trilhos, ciclovias, alamedas). */
export function pathRibbon(
  pts: [number, number][], width: number, lift: number, color: number, closed = false,
): THREE.BufferGeometry {
  const n = pts.length;
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  let run = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const prev = pts[(i - 1 + n) % n];
    const next = pts[(i + 1) % n];
    const usePrev = closed || i > 0;
    const useNext = closed || i < n - 1;
    const ax = usePrev ? p[0] - prev[0] : p[0] - next[0];
    const az = usePrev ? p[1] - prev[1] : p[1] - next[1];
    const bx = useNext ? next[0] - p[0] : p[0] - prev[0];
    const bz = useNext ? next[1] - p[1] : p[1] - prev[1];
    let dx = ax + bx;
    let dz = az + bz;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    const rx = -dz, rz = dx;
    const w = width / 2;
    if (i > 0) run += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    for (const s of [-1, 1]) {
      const px = p[0] + rx * w * s;
      const pz = p[1] + rz * w * s;
      pos.push(px, terrainHeight(px, pz) + lift, pz);
      uvs.push(s > 0 ? 1 : 0, run * 0.25);
    }
  }
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = i * 2, b = i * 2 + 1;
    const c = ((i + 1) % n) * 2, d = ((i + 1) % n) * 2 + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return paint(g, color);
}

/** Placa plana conformada ao relevo (praças, pátios). */
export function pad(
  x0: number, z0: number, x1: number, z1: number,
  lift: number, color: number, cell = 4,
): THREE.BufferGeometry {
  const w = x1 - x0, d = z1 - z0;
  const nx = Math.max(1, Math.ceil(w / cell));
  const nz = Math.max(1, Math.ceil(d / cell));
  const pos: number[] = [];
  const uvs: number[] = [];
  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = x0 + (w * i) / nx;
      const z = z0 + (d * j) / nz;
      pos.push(x, terrainHeight(x, z) + lift, z);
      uvs.push(i / nx, j / nz);
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const b = a + 1;
      const c = a + nx + 1;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return paint(g, color);
}
