/**
 * Grafo de navegação (equivalente a NavMesh para uma cidade em grade).
 * Pedestres andam apenas em calçadas e faixas de travessia;
 * ciclistas apenas nas ciclovias. O grafo é construído a partir da
 * própria malha viária, de modo que a circulação nunca corta quadras.
 */

import type { RoadDef } from './layout';

export class NavGraph {
  nodes: { x: number; z: number }[] = [];
  adj: number[][] = [];

  add(x: number, z: number) {
    const id = this.nodes.length;
    this.nodes.push({ x, z });
    this.adj.push([]);
    return id;
  }

  link(a: number, b: number) {
    if (a === b) return;
    if (!this.adj[a].includes(b)) this.adj[a].push(b);
    if (!this.adj[b].includes(a)) this.adj[b].push(a);
  }

  /** liga nós que se cruzam (interseções de faixas) */
  weld(radius = 2.4) {
    const r2 = radius * radius;
    for (let i = 0; i < this.nodes.length; i++) {
      for (let j = i + 1; j < this.nodes.length; j++) {
        const dx = this.nodes[i].x - this.nodes[j].x;
        const dz = this.nodes[i].z - this.nodes[j].z;
        if (dx * dx + dz * dz < r2) this.link(i, j);
      }
    }
  }
}

/**
 * Calçadas da malha viária: duas calçadas por via, interrompidas nas
 * interseções, com quatro travessias ligando os cantos.
 */
export function buildWalkGraph(roads: RoadDef[]): NavGraph {
  const g = new NavGraph();
  const ns = roads.filter((r) => r.dir === 'ns').sort((a, b) => a.at - b.at);
  const ew = roads.filter((r) => r.dir === 'ew').sort((a, b) => a.at - b.at);
  const off = (r: RoadDef) => r.width / 2 + 4.0;
  const corners = new Map<string, number>();

  const key = (i: number, j: number, sx: number, sz: number) => `${i}|${j}|${sx}|${sz}`;
  const crosses = (rn: RoadDef, re: RoadDef) =>
    rn.at >= re.from && rn.at <= re.to && re.at >= rn.from && re.at <= rn.to;

  for (let i = 0; i < ns.length; i++) {
    const rn = ns[i];
    for (let j = 0; j < ew.length; j++) {
      const re = ew[j];
      if (!crosses(rn, re)) continue;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const x = rn.at + sx * off(rn);
          const z = re.at + sz * off(re);
          corners.set(key(i, j, sx, sz), g.add(x, z));
        }
      }
    }
  }

  const sampleLine = (x0: number, z0: number, x1: number, z1: number) => {
    const out: number[] = [];
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(len / 9));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      out.push(g.add(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t));
    }
    return out;
  };

  // trechos verticais (ao longo de vias N-S)
  for (let i = 0; i < ns.length; i++) {
    const rn = ns[i];
    for (const sx of [-1, 1]) {
      const x = rn.at + sx * off(rn);
      const js = ew.filter((re) => crosses(rn, re));
      for (let k = 0; k < js.length - 1; k++) {
        const jA = ew.indexOf(js[k]);
        const jB = ew.indexOf(js[k + 1]);
        const zA = js[k].at + off(js[k]);
        const zB = js[k + 1].at - off(js[k + 1]);
        const ids = [corners.get(key(i, jA, sx, 1))!, ...sampleLine(x, zA, x, zB), corners.get(key(i, jB, sx, -1))!];
        for (let q = 0; q < ids.length - 1; q++) g.link(ids[q], ids[q + 1]);
      }
    }
  }

  // trechos horizontais (ao longo de vias L-O)
  for (let j = 0; j < ew.length; j++) {
    const re = ew[j];
    for (const sz of [-1, 1]) {
      const z = re.at + sz * off(re);
      const is = ns.filter((rn) => crosses(rn, re));
      for (let k = 0; k < is.length - 1; k++) {
        const iA = ns.indexOf(is[k]);
        const iB = ns.indexOf(is[k + 1]);
        const xA = is[k].at + off(is[k]);
        const xB = is[k + 1].at - off(is[k + 1]);
        const ids = [corners.get(key(iA, j, 1, sz))!, ...sampleLine(xA, z, xB, z), corners.get(key(iB, j, -1, sz))!];
        for (let q = 0; q < ids.length - 1; q++) g.link(ids[q], ids[q + 1]);
      }
    }
  }

  // travessias (faixas de pedestres) nos quatro lados de cada interseção
  for (let i = 0; i < ns.length; i++) {
    for (let j = 0; j < ew.length; j++) {
      const a = corners.get(key(i, j, -1, -1));
      const b = corners.get(key(i, j, 1, -1));
      const c = corners.get(key(i, j, 1, 1));
      const d = corners.get(key(i, j, -1, 1));
      if (a == null || b == null || c == null || d == null) continue;
      // um anel fechado de travessias em volta da interseção
      for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) g.link(p, q);
    }
  }

  return g;
}

/** Ciclovias: faixas nas vias principais, ligadas nas interseções. */
export function buildBikeGraph(roads: RoadDef[]): NavGraph {
  const g = new NavGraph();
  const ns = roads.filter((r) => r.dir === 'ns' && r.main).sort((a, b) => a.at - b.at);
  const ew = roads.filter((r) => r.dir === 'ew' && r.main).sort((a, b) => a.at - b.at);
  const off = (r: RoadDef) => r.width / 2 + 1.15;

  const lane = (x0: number, z0: number, x1: number, z1: number) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.round(len / 7));
    const ids: number[] = [];
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      ids.push(g.add(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t));
    }
    for (let q = 0; q < ids.length - 1; q++) g.link(ids[q], ids[q + 1]);
  };

  for (const r of ns) {
    for (const s of [-1, 1]) {
      lane(r.at + s * off(r), r.from + 6, r.at + s * off(r), r.to - 6);
    }
  }
  for (const r of ew) {
    for (const s of [-1, 1]) {
      lane(r.from + 6, r.at + s * off(r), r.to - 6, r.at + s * off(r));
    }
  }
  g.weld(3.0);
  return g;
}

/** Caminhos exclusivos de pedestres (parque e calçadão) acoplados à malha. */
export function addLeisurePaths(g: NavGraph) {
  const loops: [number, number][][] = [
    // contorno da estufa dentro do parque
    [[-79, -34], [37, -34], [37, 40], [-79, 40], [-79, -34]],
    // rotunda da praça central (contorna a fonte)
    [[12, -18], [42, -18], [42, 22], [12, 22], [12, -18]],
    // alameda do calçadão
    [[134, -120], [134, 186]],
    // alameda do parque linear sul
    [[-150, 162], [120, 162]],
  ];
  for (const poly of loops) {
    const ids: number[] = [];
    for (let i = 0; i < poly.length - 1; i++) {
      const [x0, z0] = poly[i];
      const [x1, z1] = poly[i + 1];
      const len = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.max(1, Math.round(len / 12));
      for (let k = i === 0 ? 0 : 1; k <= n; k++) {
        const t = k / n;
        ids.push(g.add(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t));
      }
    }
    for (let q = 0; q < ids.length - 1; q++) g.link(ids[q], ids[q + 1]);
    // liga às calçadas mais próximas
    for (const id of [ids[0], ids[ids.length - 1], ids[Math.floor(ids.length / 2)]]) {
      const p = g.nodes[id];
      let best = -1;
      let bd = 14 * 14;
      for (let k = 0; k < g.nodes.length; k++) {
        if (k === id) continue;
        const d = (g.nodes[k].x - p.x) ** 2 + (g.nodes[k].z - p.z) ** 2;
        if (d < bd) {
          bd = d;
          best = k;
        }
      }
      if (best >= 0) g.link(id, best);
    }
  }
}
