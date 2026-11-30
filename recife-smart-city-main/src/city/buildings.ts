import * as THREE from 'three';
import { BLOCKS, type BlockDef } from './layout';
import { GeoBatch, box, cylinder, hipRoof, pad, vcMaterial } from '../core/geo';
import { PAL } from '../core/palette';
import { rng, terrainHeight } from '../core/heightmap';

export interface BuildingStats {
  /** potência fotovoltaica instalada nos telhados (kWp) */
  pvKwp: number;
  /** pegada de cada edifício, para a vegetação não crescer dentro dele */
  occupied: { x0: number; z0: number; x1: number; z1: number }[];
}

interface Ctx {
  body: GeoBatch;
  glass: GeoBatch;
  /** janelas acesas à noite (material sem iluminação, acionado pelo ciclo dia/noite) */
  lit: GeoBatch;
  roof: GeoBatch;
  solar: GeoBatch;
  detail: GeoBatch;
  stats: BuildingStats;
  rnd: () => number;
}

const FACADES = PAL.facade;

function pick(rnd: () => number, arr: number[]) {
  return arr[Math.floor(rnd() * arr.length) % arr.length];
}

/** transforma coordenada local (fachada em +Z) para o mundo */
function local(cx: number, cz: number, rot: number, lx: number, lz: number): [number, number] {
  return [cx + lx * Math.cos(rot) + lz * Math.sin(rot), cz - lx * Math.sin(rot) + lz * Math.cos(rot)];
}

function reserve(ctx: Ctx, cx: number, cz: number, w: number, d: number) {
  ctx.stats.occupied.push({ x0: cx - w / 2, z0: cz - d / 2, x1: cx + w / 2, z1: cz + d / 2 });
}

/* ------------------------------------------------------------------ */
/* Estilos arquitetônicos                                              */
/* ------------------------------------------------------------------ */

function colonial(ctx: Ctx, cx: number, cz: number, w: number, d: number, rot: number, floors: number) {
  const { body, glass, lit, roof, detail, solar } = ctx;
  const base = terrainHeight(cx, cz);
  const floorH = 3.4;
  const h = floors * floorH;
  const color = pick(ctx.rnd, FACADES);
  const trim = 0xf4efe2;

  body.add(box(w, h, d, color, cx, base - 0.2, cz, rot));
  body.add(box(w + 0.12, 0.55, d + 0.12, 0x6f6357, cx, base - 0.2, cz, rot));
  // cornija
  body.add(box(w + 0.7, 0.4, d + 0.7, trim, cx, base + h - 0.45, cz, rot));
  roof.add(hipRoof(w + 0.9, d + 0.9, 1.9, ctx.rnd() < 0.5 ? PAL.roofTile : PAL.roofTileDark, cx, base + h - 0.05, cz, rot));

  const cols = Math.max(2, Math.round(w / 4.2));
  for (let f = 0; f < floors; f++) {
    const y = base + f * floorH + 1.0;
    for (let c = 0; c < cols; c++) {
      const lx = -w / 2 + (w / cols) * (c + 0.5);
      const [wx, wz] = local(cx, cz, rot, lx, d / 2 + 0.04);
      const isDoor = f === 0 && c === Math.floor(cols / 2);
      if (isDoor) {
        const [dx, dz] = local(cx, cz, rot, lx, d / 2 + 0.06);
        glass.add(box(1.5, 2.5, 0.16, 0x3a2a22, dx, base, dz, rot));
        body.add(box(1.9, 0.26, 0.5, trim, dx, base + 2.6, dz, rot));
        detail.add(box(2.6, 0.14, 1.3, pick(ctx.rnd, [0xb8503f, 0x2f7f76, 0xd9a13c]), dx, base + 2.9, dz, rot));
      } else {
        glass.add(box(1.05, 1.75, 0.14, 0x33455a, wx, y, wz, rot));
        if (ctx.rnd() < 0.5) lit.add(box(0.92, 1.6, 0.1, pick(ctx.rnd, PAL.windowLight), wx, y, wz, rot));
        const [s1x, s1z] = local(cx, cz, rot, lx - 0.75, d / 2 + 0.07);
        const [s2x, s2z] = local(cx, cz, rot, lx + 0.75, d / 2 + 0.07);
        detail.add(box(0.36, 1.8, 0.1, pick(ctx.rnd, [0xf4efe2, 0x2f6f66, 0x8a5a3b]), s1x, y, s1z, rot));
        detail.add(box(0.36, 1.8, 0.1, pick(ctx.rnd, [0xf4efe2, 0x2f6f66, 0x8a5a3b]), s2x, y, s2z, rot));
        body.add(box(1.35, 0.14, 0.3, trim, wx, y - 0.14, wz, rot));
      }
    }
    // esquadrias laterais (só a face voltada para a rua)
    for (const s of [-1, 1]) {
      const [lx2, lz2] = local(cx, cz, rot, s * (w / 2 + 0.04), 0);
      glass.add(box(0.13, 1.4, Math.min(2.2, d * 0.3), 0x33455a, lx2, base + f * floorH + 1.1, lz2, rot));
    }
  }

  // caixa d'água e painel solar (retrofit sustentável)
  const [tx, tz] = local(cx, cz, rot, w * 0.28, -d * 0.2);
  detail.add(cylinder(0.62, 0.62, 1.35, 8, 0x2f7fb5, tx, base + h + 1.2, tz));
  if (ctx.rnd() < 0.35) {
    const [px, pz] = local(cx, cz, rot, -w * 0.2, -d * 0.1);
    solar.add(box(2.6, 0.08, 1.7, PAL.solar, px, base + h + 1.3, pz, rot, 1));
    ctx.stats.pvKwp += 0.5;
  }
  reserve(ctx, cx, cz, w, d);
}


function housingTower(ctx: Ctx, cx: number, cz: number, w: number, d: number, rot: number, floors: number) {
  const { body, glass, lit, detail, solar } = ctx;
  const base = terrainHeight(cx, cz);
  const floorH = 2.95;
  const h = floors * floorH;
  const color = pick(ctx.rnd, [0xf0ece0, 0xe6ded0, 0xefe4d2]);

  body.add(box(w, h, d, color, cx, base - 0.3, cz, rot));
  body.add(box(w + 0.5, 0.35, d + 0.5, 0xc9c0ae, cx, base + h - 0.3, cz, rot));

  const units = Math.max(2, Math.round(w / 6));
  for (let f = 0; f < floors; f++) {
    const y = base + f * floorH + 1.0;
    for (let u = 0; u < units; u++) {
      const lx = -w / 2 + (w / units) * (u + 0.5);
      const [wx, wz] = local(cx, cz, rot, lx + 0.9, d / 2 + 0.05);
      glass.add(box(1.1, 1.3, 0.13, 0x2f4256, wx, y + 0.55, wz, rot));
      if (ctx.rnd() < 0.55) lit.add(box(1.0, 1.2, 0.1, pick(ctx.rnd, PAL.windowLight), wx, y + 0.55, wz, rot));
      // varanda
      const [bx, bz] = local(cx, cz, rot, lx - 1.2, d / 2 + 0.62);
      detail.add(box(2.6, 0.14, 1.3, 0xe4dccd, bx, base + f * floorH + 0.55, bz, rot));
      detail.add(box(2.6, 0.85, 0.1, pick(ctx.rnd, [0x8fb0b8, 0xd9b74a, 0xb8c6cc]), bx, base + f * floorH + 0.7, bz + 0.6, rot));
      body.add(box(1.7, 1.9, 0.1, 0xb85a45, wx, y + 2.4, wz, rot));
    }
  }

  // cobertura: caixa d'água + painéis
  for (let i = 0; i < 2; i++) {
    const [tx, tz] = local(cx, cz, rot, -w * 0.3 + i * 1.8, -d * 0.25);
    detail.add(cylinder(0.55, 0.55, 1.2, 8, 0x3b86b8, tx, base + h + 0.4, tz));
  }
  const pvCount = 4;
  for (let i = 0; i < pvCount; i++) {
    const [px, pz] = local(cx, cz, rot, -w * 0.25 + i * (w * 0.15), d * 0.15);
    solar.add(box(w * 0.12, 0.08, d * 0.4, PAL.solar, px, base + h + 0.5, pz, rot, 1));
    ctx.stats.pvKwp += 1.8;
  }
  reserve(ctx, cx, cz, w, d);
}

function modernTower(ctx: Ctx, cx: number, cz: number, w: number, d: number, rot: number, floors: number) {
  const { body, glass, lit, detail, solar } = ctx;
  const base = terrainHeight(cx, cz);
  const floorH = 3.5;
  const h = floors * floorH;
  const glassy = ctx.rnd() < 0.5;
  const shell = glassy ? 0x9fb6c4 : 0xe7ebec;

  body.add(box(w, h, d, shell, cx, base - 0.4, cz, rot));
  body.add(box(w + 0.5, 0.5, d + 0.5, 0xcfd6d8, cx, base - 0.4, cz, rot));

  const bandSegs = Math.max(3, Math.round(w / 3.2));
  for (let f = 1; f < floors; f++) {
    const y = base + f * floorH;
    glass.add(box(w + 0.22, 1.85, d + 0.22, f % 3 === 0 ? PAL.glassDark : PAL.glass, cx, y + 0.7, cz, rot));
    // andares iluminados, em trechos (escritórios/apartamentos ocupados)
    if (ctx.rnd() < 0.6) {
      for (let s = 0; s < bandSegs; s++) {
        if (ctx.rnd() < 0.45) continue;
        const lx = -w / 2 + (w / bandSegs) * (s + 0.5);
        const [lxw, lzw] = local(cx, cz, rot, lx, d / 2 + 0.16);
        lit.add(box(w / bandSegs - 0.5, 1.45, 0.1, pick(ctx.rnd, PAL.windowLight), lxw, y + 0.7, lzw, rot));
      }
    }
  }
  // lobby
  glass.add(box(w + 0.3, 3.1, d + 0.3, PAL.glassDark, cx, base + 0.2, cz, rot));

  // lâminas verticais
  if (!glassy) {
    const fins = Math.max(3, Math.round(w / 4));
    for (let i = 0; i < fins; i++) {
      const lx = -w / 2 + (w / fins) * (i + 0.5);
      const [fx, fz] = local(cx, cz, rot, lx, d / 2 + 0.16);
      detail.add(box(0.22, h - 3, 0.3, 0xdfe4e6, fx, base + 3, fz, rot));
    }
  }

  // coroamento + cobertura verde + solar
  body.add(box(w + 0.8, 0.55, d + 0.8, 0xd7dcdd, cx, base + h - 0.3, cz, rot));
  const [gx, gz] = local(cx, cz, rot, 0, -d * 0.22);
  detail.add(box(w * 0.62, 0.3, d * 0.3, 0x5f9350, gx, base + h + 0.25, gz, rot));
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 2; j++) {
      const [px, pz] = local(cx, cz, rot, -w * 0.26 + i * (w * 0.2), d * 0.08 + j * 2.4);
      solar.add(box(w * 0.15, 0.08, 2.0, PAL.solar, px, base + h + 0.42, pz, rot, 1));
      ctx.stats.pvKwp += 2.6;
    }
  }
  reserve(ctx, cx, cz, w, d);
}

function mixedUse(ctx: Ctx, cx: number, cz: number, w: number, d: number, rot: number, floors: number) {
  const { body, glass, lit, detail, solar } = ctx;
  const base = terrainHeight(cx, cz);
  const floorH = 3.2;
  const h = floors * floorH;
  const color = pick(ctx.rnd, [0xe8e2d4, 0xdcd6c8, 0xf0e8da, 0xcfd4d2]);

  body.add(box(w, h, d, color, cx, base - 0.3, cz, rot));
  body.add(box(w + 0.6, 0.4, d + 0.6, 0xc4bcac, cx, base + h - 0.35, cz, rot));

  // térreo comercial
  glass.add(box(w - 0.6, 2.7, d + 0.14, PAL.glassDark, cx, base + 0.15, cz, rot));
  // vitrine do térreo acesa
  const [gfx, gfz] = local(cx, cz, rot, 0, d / 2 + 0.2);
  lit.add(box(w - 1.4, 2.1, 0.1, 0xffe3b0, gfx, base + 0.25, gfz, rot));
  for (let i = 0; i < 3; i++) {
    const [ax, az] = local(cx, cz, rot, -w * 0.3 + i * (w * 0.3), d / 2 + 1.0);
    detail.add(box(w * 0.24, 0.12, 1.9, pick(ctx.rnd, [0xb8503f, 0x2f7f76, 0xd9a13c, 0x3a6f9e]), ax, base + 3.1, az, rot));
  }
  for (let f = 1; f < floors; f++) {
    const y = base + f * floorH + 0.9;
    const cols = Math.max(3, Math.round(w / 3.6));
    for (let c = 0; c < cols; c++) {
      const lx = -w / 2 + (w / cols) * (c + 0.5);
      const [wx, wz] = local(cx, cz, rot, lx, d / 2 + 0.04);
      glass.add(box(w / cols - 0.7, 1.5, 0.14, 0x30485c, wx, y, wz, rot));
      if (ctx.rnd() < 0.5) lit.add(box(w / cols - 0.9, 1.35, 0.1, pick(ctx.rnd, PAL.windowLight), wx, y, wz, rot));
    }
    const [sx, sz] = local(cx, cz, rot, 0, d / 2 + 0.16);
    body.add(box(w + 0.1, 0.16, 0.2, 0xd8d2c4, sx, y - 0.3, sz, rot));
  }
  const [px, pz] = local(cx, cz, rot, 0, 0);
  solar.add(box(w * 0.55, 0.4, d * 0.4, PAL.solar, px, base + h + 0.05, pz, rot, 1));
  ctx.stats.pvKwp += 2.2;
  reserve(ctx, cx, cz, w, d);
}

/* ------------------------------------------------------------------ */
/* Marcos urbanos                                                      */
/* ------------------------------------------------------------------ */

function church(ctx: Ctx, cx: number, cz: number) {
  const { body, glass, lit, roof, detail } = ctx;
  const base = terrainHeight(cx, cz);
  body.add(box(24, 12, 16, 0xf0e6d2, cx, base, cz));
  body.add(box(25, 0.5, 17, 0xe3d8c2, cx, base + 11.6, cz));
  roof.add(hipRoof(25, 17, 4.2, PAL.roofTileDark, cx, base + 12, cz));
  glass.add(box(2.6, 5.2, 0.3, 0x2f4256, cx, base + 4.2, cz + 8.05));
  glass.add(box(1.4, 3.4, 0.3, 0x2f4256, cx - 7, base + 5.4, cz + 8.05));
  glass.add(box(1.4, 3.4, 0.3, 0x2f4256, cx + 7, base + 5.4, cz + 8.05));
  lit.add(box(2.3, 4.7, 0.14, 0xffd9a0, cx, base + 4.2, cz + 8.2));
  lit.add(box(1.2, 3.0, 0.14, 0xffe3b0, cx - 7, base + 5.4, cz + 8.2));
  lit.add(box(1.2, 3.0, 0.14, 0xffe3b0, cx + 7, base + 5.4, cz + 8.2));
  for (const s of [-1, 1]) {
    body.add(box(6, 19, 6, 0xe9dfc9, cx + s * 11, base, cz + 5));
    roof.add(hipRoof(6.6, 6.6, 2.4, PAL.roofTileDark, cx + s * 11, base + 19, cz + 5));
    glass.add(box(1.1, 2.2, 0.2, 0x2a3f52, cx + s * 11, base + 15.5, cz + 8.1));
  }
  detail.add(box(0.35, 3.2, 0.35, 0xcfc7b5, cx, base + 16.3, cz - 1));
  reserve(ctx, cx, cz, 30, 20);
}

function school(ctx: Ctx, cx: number, cz: number) {
  const { body, glass, lit, roof, detail } = ctx;
  const base = terrainHeight(cx, cz);
  body.add(box(40, 8.5, 16, 0xefe8d8, cx, base, cz));
  body.add(box(41, 0.5, 17, 0xd9d0bc, cx, base + 8.2, cz));
  roof.add(hipRoof(41, 17, 2.6, 0x9c5a3c, cx, base + 8.6, cz));
  for (let i = 0; i < 7; i++) {
    glass.add(box(3.4, 2.1, 0.16, 0x30485c, cx - 17 + i * 5.6, base + 1.4, cz + 8.05));
    glass.add(box(3.4, 1.7, 0.16, 0x30485c, cx - 17 + i * 5.6, base + 5.2, cz + 8.05));
    if (ctx.rnd() < 0.55) {
      lit.add(box(3.1, 1.9, 0.1, pick(ctx.rnd, PAL.windowLight), cx - 17 + i * 5.6, base + 1.45, cz + 8.2));
      if (ctx.rnd() < 0.5) lit.add(box(3.1, 1.5, 0.1, pick(ctx.rnd, PAL.windowLight), cx - 17 + i * 5.6, base + 5.2, cz + 8.2));
    }
  }
  // quadra poliesportiva
  const qx = cx + 4, qz = cz + 20;
  detail.add(pad(qx - 15, qz - 10, qx + 15, qz + 10, 0.18, 0x4f7f8a));
  for (const z of [qz - 9.6, qz + 9.6]) detail.add(box(30, 0.06, 0.18, 0xf0efe8, qx, terrainHeight(qx, z) + 0.24, z));
  for (const x of [qx - 14.6, qx + 14.6]) detail.add(box(0.18, 0.06, 20, 0xf0efe8, x, terrainHeight(x, qz) + 0.24, qz));
  detail.add(box(0.16, 0.06, 20, 0xf0efe8, qx, terrainHeight(qx, qz) + 0.24, qz));
  for (const s of [-1, 1]) {
    detail.add(box(0.2, 2.9, 0.2, 0x9aa3a8, qx + s * 13, terrainHeight(qx + s * 13, qz) + 0.2, qz));
    detail.add(box(1.3, 0.9, 0.12, 0xe8e6d8, qx + s * 13, terrainHeight(qx + s * 13, qz) + 3.0, qz));
  }
  reserve(ctx, cx, cz, 46, 20);
}

/** Estrutura de painéis solares (pérgula) */
function solarCanopy(ctx: Ctx, cx: number, cz: number, w: number, d: number) {
  const base = terrainHeight(cx, cz);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      ctx.detail.add(box(0.4, 5.2, 0.4, 0xa9b2b8, cx + sx * (w / 2 - 1), base, cz + sz * (d / 2 - 1)));
    }
  }
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      const px = cx - w / 2 + (w / 3) * (i + 0.5);
      const pz = cz - d / 2 + (d / 3) * (j + 0.5);
      ctx.solar.add(box(w / 3 - 0.6, 0.14, d / 3 - 0.6, 0x1d2b47, px, base + 5.2, pz));
      ctx.stats.pvKwp += 3.4;
    }
  }
  reserve(ctx, cx, cz, w, d);
}

/* ------------------------------------------------------------------ */
/* Gerador de quadras                                                  */
/* ------------------------------------------------------------------ */

function fillBlock(ctx: Ctx, b: BlockDef) {
  const W = b.x1 - b.x0;
  const cx = (b.x0 + b.x1) / 2;
  const cz = (b.z0 + b.z1) / 2;

  switch (b.kind) {
    case 'antigo':
      if (b.variant === 'igreja') {
        church(ctx, cx + 6, cz - 6);
        perimeter(ctx, b, 15); // casario ao redor
      } else if (b.variant === 'praça') {
        ctx.detail.add(pad(b.x0 + 2, b.z0 + 2, b.x1 - 2, b.z1 - 2, 0.16, PAL.plaza));
        ctx.detail.add(cylinder(3.2, 3.8, 0.8, 12, 0xd8d2c4, cx, terrainHeight(cx, cz), cz));
        ctx.detail.add(cylinder(0.5, 0.7, 2.6, 8, 0xc9c3b4, cx, terrainHeight(cx, cz) + 0.8, cz));
        perimeter(ctx, b, 13);
      } else {
        perimeter(ctx, b, 14);
      }
      return;
    case 'tech':
      modernTower(ctx, cx - 22, cz - 16, 26, 22, 0, 11);
      modernTower(ctx, cx + 18, cz - 20, 22, 20, 0, 15);
      modernTower(ctx, cx + 16, cz + 18, 24, 20, 0, 9);
      modernTower(ctx, cx - 24, cz + 20, 18, 18, 0, 7);
      solarCanopy(ctx, cx + 2, cz + 2, 22, 14);
      return;
    case 'habitacao':
      if (b.variant === 'torres') {
        housingTower(ctx, cx - 20, cz - 14, 20, 16, 0, 8);
        housingTower(ctx, cx + 18, cz - 16, 20, 16, 0, 10);
        housingTower(ctx, cx - 18, cz + 18, 22, 16, 0, 6);
        housingTower(ctx, cx + 20, cz + 16, 20, 16, 0, 9);
      } else {
        perimeter(ctx, b, 4);
      }
      return;
    case 'misto':
      if (b.variant === 'escola') school(ctx, cx, cz - 20);
      perimeter(ctx, b, W > 70 ? 6 : 5);
      return;
    default:
      return; // parque, hidrico, lazer e orla não têm quadras edificadas
  }
}

/** Casario ao longo do perímetro da quadra (fachadas voltadas para a rua) */
function perimeter(ctx: Ctx, b: BlockDef, floors: number) {
  const setback = 3.0;
  const rows: { x0: number; z0: number; x1: number; z1: number; rot: number }[] = [
    { x0: b.x0 + setback, z0: b.z0 + setback, x1: b.x1 - setback, z1: b.z0 + setback, rot: Math.PI },
    { x0: b.x0 + setback, z0: b.z1 - setback, x1: b.x1 - setback, z1: b.z1 - setback, rot: 0 },
    { x0: b.x0 + setback, z0: b.z0 + setback, x1: b.x0 + setback, z1: b.z1 - setback, rot: Math.PI / 2 },
    { x0: b.x1 - setback, z0: b.z0 + setback, x1: b.x1 - setback, z1: b.z1 - setback, rot: -Math.PI / 2 },
  ];

  const placed: { x: number; z: number; r: number }[] = [];
  for (const row of rows) {
    const horizontal = Math.abs(row.z1 - row.z0) < 1;
    const len = horizontal ? row.x1 - row.x0 : row.z1 - row.z0;
    let t = 0;
    while (t < len - 9) {
      const depth = 11 + ctx.rnd() * 5;
      const width = 10 + ctx.rnd() * 6;
      const centre = t + width / 2;
      if (centre + width / 2 > len) break;
      const px = horizontal ? row.x0 + centre : row.x0 + (row.rot > 0 ? depth / 2 + 0.2 : -depth / 2 - 0.2);
      const pz = horizontal ? row.z0 + (row.rot === 0 ? -depth / 2 - 0.2 : depth / 2 + 0.2) : row.z0 + centre;
      const tooClose = placed.some((p) => Math.hypot(p.x - px, p.z - pz) < Math.max(p.r, depth) * 0.92);
      const hw = (horizontal ? width : depth) / 2;
      const hd = (horizontal ? depth : width) / 2;
      const clash = ctx.stats.occupied.some(
        (o) => !(px + hw < o.x0 || px - hw > o.x1 || pz + hd < o.z0 || pz - hd > o.z1),
      );
      if (!tooClose && !clash && px > b.x0 + 2 && px < b.x1 - 2 && pz > b.z0 + 2 && pz < b.z1 - 2) {
        placed.push({ x: px, z: pz, r: Math.max(width, depth) });
        if (b.kind === 'antigo') colonial(ctx, px, pz, width, depth, row.rot, Math.min(4, floors + Math.floor(ctx.rnd() * 2) - 1));
        else if (b.kind === 'misto') mixedUse(ctx, px, pz, width, depth, row.rot, floors + Math.floor(ctx.rnd() * 3));
        else housingTower(ctx, px, pz, width, depth, row.rot, Math.max(3, floors));
      }
      t += width + 1.5 + ctx.rnd() * 2.5;
    }
  }
  // interior: pátio com árvores é preenchido em greenery
}

export interface BuildingsResult {
  group: THREE.Group;
  stats: BuildingStats;
  solarGroup: THREE.Group;
  /** acende/apaga as janelas conforme a noite avança (0 = dia, 1 = noite) */
  setNight(night: number): void;
}

export function buildBuildings(): BuildingsResult {
  const group = new THREE.Group();
  group.name = 'edificios';

  const ctx: Ctx = {
    body: new GeoBatch(),
    glass: new GeoBatch(),
    lit: new GeoBatch(),
    roof: new GeoBatch(),
    solar: new GeoBatch(),
    detail: new GeoBatch(),
    stats: { pvKwp: 0, occupied: [] },
    rnd: rng(20261129),
  };

  for (const b of BLOCKS) fillBlock(ctx, b);

  const matBody = vcMaterial({ roughness: 0.82, metalness: 0.04 });
  const matGlass = vcMaterial({ roughness: 0.22, metalness: 0.55 });
  const matRoof = vcMaterial({ roughness: 0.88 });
  const matDetail = vcMaterial({ roughness: 0.8, metalness: 0.05 });

  group.add(ctx.body.mesh(matBody));
  group.add(ctx.glass.mesh(matGlass, false, true));
  group.add(ctx.roof.mesh(matRoof));
  group.add(ctx.detail.mesh(matDetail));

  const matLit = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false,
  });
  const litMesh = ctx.lit.mesh(matLit, false, false);
  litMesh.name = 'janelas-iluminadas';
  litMesh.renderOrder = 1;
  litMesh.visible = false;
  group.add(litMesh);

  const solarGroup = new THREE.Group();
  solarGroup.name = 'energia-solar';
  solarGroup.add(ctx.solar.mesh(vcMaterial({ roughness: 0.25, metalness: 0.65 })));

  ctx.stats.pvKwp = Math.round(ctx.stats.pvKwp);

  return {
    group,
    stats: ctx.stats,
    solarGroup,
    setNight(night: number) {
      const n = THREE.MathUtils.clamp(night, 0, 1);
      matLit.opacity = n;
      litMesh.visible = n > 0.03;
    },
  };
}
