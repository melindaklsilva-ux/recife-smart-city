/**
 * Plano urbano — malha viária, quadras e bairros.
 * Coordenadas em metros. Eixo X: oeste(-) → leste(+) / mar. Eixo Z: norte(-) → sul(+).
 */

export type DistrictKind = 'antigo' | 'tech' | 'parque' | 'habitacao' | 'misto' | 'hidrico' | 'lazer' | 'orla';

export interface RoadDef {
  dir: 'ns' | 'ew';
  at: number;
  width: number;
  from: number;
  to: number;
  name?: string;
  main?: boolean;
}

export interface BlockDef {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  kind: DistrictKind;
  variant?: string;
}

export const ROADS: RoadDef[] = [
  // vias norte-sul
  { dir: 'ns', at: -150, width: 15, from: -150, to: 190, name: 'Av. Capibaribe', main: true },
  { dir: 'ns', at: -98, width: 9, from: -150, to: -45, name: 'Rua do Bom Jesus' },
  { dir: 'ns', at: -50, width: 15, from: -150, to: -37.5, name: 'Av. Central', main: true },
  { dir: 'ns', at: -50, width: 15, from: 42.5, to: 190, name: 'Av. Central', main: true },
  { dir: 'ns', at: 55, width: 15, from: -150, to: 190, name: 'Av. Boa Vista', main: true },
  { dir: 'ns', at: 95, width: 9, from: -145.5, to: -37.5, name: 'Rua da Aurora' },
  { dir: 'ns', at: 128, width: 15, from: -150, to: 190, name: 'Av. Beira-Mar', main: true },
  // vias leste-oeste
  { dir: 'ew', at: -138, width: 15, from: -200, to: 140, name: 'Av. do Porto', main: true },
  { dir: 'ew', at: -105, width: 9, from: -200, to: -52.5, name: 'Rua do Imperador' },
  { dir: 'ew', at: -45, width: 15, from: -200, to: 140, name: 'Av. Recife Antigo', main: true },
  { dir: 'ew', at: 50, width: 15, from: -200, to: 140, name: 'Av. Agamenon Magalhães', main: true },
  { dir: 'ew', at: 90, width: 9, from: 57.5, to: 140, name: 'Rua da Harmonia' },
  { dir: 'ew', at: 132, width: 15, from: -200, to: 140, name: 'Av. Sul', main: true },
];

export const BLOCKS: BlockDef[] = [
  // —— orla norte / Recife Antigo ——
  { x0: -200, z0: -130.5, x1: -157.5, z1: -109.5, kind: 'hidrico', variant: 'eta' },
  { x0: -200, z0: -100.5, x1: -157.5, z1: -52.5, kind: 'hidrico', variant: 'lab' },
  { x0: -142.5, z0: -130.5, x1: -102.5, z1: -109.5, kind: 'antigo', variant: 'n' },
  { x0: -142.5, z0: -100.5, x1: -102.5, z1: -52.5, kind: 'antigo', variant: 'praça' },
  { x0: -93.5, z0: -130.5, x1: -57.5, z1: -52.5, kind: 'antigo', variant: 'igreja' },
  { x0: -42.5, z0: -130.5, x1: 47.5, z1: -52.5, kind: 'tech' },
  { x0: 62.5, z0: -130.5, x1: 90.5, z1: -52.5, kind: 'misto' },
  { x0: 99.5, z0: -130.5, x1: 120.5, z1: -52.5, kind: 'misto' },

  // —— centro ——
  { x0: -200, z0: -37.5, x1: -157.5, z1: 42.5, kind: 'hidrico', variant: 'reservatorio' },
  { x0: -142.5, z0: -37.5, x1: 47.5, z1: 42.5, kind: 'parque' },
  { x0: 62.5, z0: -37.5, x1: 120.5, z1: 42.5, kind: 'habitacao', variant: 'torres' },

  // —— sul ——
  { x0: -200, z0: 57.5, x1: -157.5, z1: 124.5, kind: 'habitacao' },
  { x0: -142.5, z0: 57.5, x1: -102.5, z1: 124.5, kind: 'habitacao' },
  { x0: -93.5, z0: 57.5, x1: -57.5, z1: 124.5, kind: 'habitacao' },
  { x0: -42.5, z0: 57.5, x1: 47.5, z1: 124.5, kind: 'misto', variant: 'escola' },
  { x0: 62.5, z0: 57.5, x1: 90.5, z1: 85.5, kind: 'misto' },
  { x0: 99.5, z0: 57.5, x1: 120.5, z1: 85.5, kind: 'misto' },
  { x0: 62.5, z0: 94.5, x1: 90.5, z1: 124.5, kind: 'misto' },
  { x0: 99.5, z0: 94.5, x1: 120.5, z1: 124.5, kind: 'misto' },
];

export interface DistrictLabel {
  name: string;
  sub: string;
  x: number;
  z: number;
  y?: number;
}

export const DISTRICTS: DistrictLabel[] = [
  { name: 'Recife Antigo', sub: 'patrimônio · comércio', x: -100, z: -92 },
  { name: 'Centro Tecnológico', sub: 'inovação · energia solar', x: 2, z: -96 },
  { name: 'Complexo Hídrico', sub: 'ETA · elevatórias', x: -178, z: -78 },
  { name: 'Parque Central', sub: 'estufa hidropônica 7.140 m²', x: -46, z: -20 },
  { name: 'Boa Vista', sub: 'habitação popular', x: -100, z: 88 },
  { name: 'Habitação Sustentável', sub: 'torres · reúso', x: 92, z: 4 },
  { name: 'Orla de Boa Viagem', sub: 'praia · mobilidade ativa', x: 136, z: 56 },
  { name: 'Parque Linear Sul', sub: 'lazer · drenagem', x: -10, z: 164 },
];

/** Estações do bonde elétrico no perímetro */
export const TRAM_STATIONS = [
  { x: -98, z: -138, name: 'Estação Porto' },
  { x: 10, z: -138, name: 'Estação Antigo' },
  { x: 128, z: -40, name: 'Estação Tecnológica' },
  { x: 128, z: 62, name: 'Estação Orla' },
  { x: 12, z: 132, name: 'Estação Boa Vista' },
  { x: -150, z: 58, name: 'Estação Oeste' },
];

export const PARK = { x0: -142.5, z0: -37.5, x1: 47.5, z1: 42.5 };

/** Estufa hidropônica: 102 m × 70 m = 7.140 m² */
export const GREENHOUSE = { x: -48, z: 2, w: 102, d: 70 };

export const POPULATION_TARGET = 22400;
