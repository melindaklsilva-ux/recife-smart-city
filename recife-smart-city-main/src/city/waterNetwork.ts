/**
 * Rede hidráulica — definição única (usada pela simulação e pela renderização).
 * Quatro redes separadas: água bruta/potável, esgoto sanitário, drenagem
 * pluvial e água de reúso. Cada uma com cor, profundidade e qualidade próprias.
 */

export type NetKind = 'bruta' | 'potavel' | 'esgoto' | 'pluvial' | 'reuso';

export type NodeKind = 'source' | 'tank' | 'plant' | 'pump' | 'junction' | 'demand' | 'outfall';

export interface WNode {
  id: string;
  label: string;
  short: string;
  x: number;
  z: number;
  kind: NodeKind;
  /** altura da base da estrutura acima do terreno (m) */
  padY?: number;
  capM3?: number;
  tankH?: number;
  tankD?: number;
  /** fração da população atendida (nós de demanda) */
  popShare?: number;
  net: NetKind;
}

export interface WLink {
  id: string;
  from: string;
  to: string;
  net: NetKind;
  /** diâmetro nominal (mm) */
  dMm: number;
  /** comprimento (m) — calculado do traçado */
  length?: number;
  pump?: string;
  turbine?: string;
  label?: string;
}

export interface TurbineDef {
  id: string;
  name: string;
  link: string;
  /** altura máxima extraída (m) */
  maxExtract: number;
  /** vazão de projeto (L/s) — usada na curva de eficiência */
  qDesign: number;
  eta: number;
  /** espaço necessário a jusante (m c.a.) */
  minDownstream: number;
  site: { x: number; z: number };
  note: string;
}

export interface PumpDef {
  id: string;
  name: string;
  link: string;
  eta: number;
  capLps: number;
  site: { x: number; z: number };
}

export const NET_META: Record<NetKind, { label: string; color: number; depth: number; quality: string; css: string }> = {
  bruta: {
    label: 'Água bruta (adutora)',
    color: 0x5b9bd5,
    depth: -4.6,
    quality: 'não potável · captação superficial',
    css: '#5b9bd5',
  },
  potavel: {
    label: 'Água potável',
    color: 0x2f6fd0,
    depth: -3.2,
    quality: 'potável · cloro residual 0,8 mg/L · turbidez < 1 NTU',
    css: '#2f6fd0',
  },
  esgoto: {
    label: 'Esgoto sanitário',
    color: 0xb4653a,
    depth: -5.8,
    quality: 'residual · DBO 280 mg/L na entrada da ETE',
    css: '#b4653a',
  },
  pluvial: {
    label: 'Drenagem pluvial',
    color: 0x35b8d8,
    depth: -7.2,
    quality: 'não potável · apenas drenagem e irrigação após filtragem',
    css: '#35b8d8',
  },
  reuso: {
    label: 'Água de reúso',
    color: 0x2fae7e,
    depth: -8.6,
    quality: 'reúso classe 1 · irrigação e hidroponia controlada',
    css: '#2fae7e',
  },
};

export const WNODES: WNode[] = [
  // captação
  { id: 'rio', label: 'Captação no Rio Capibaribe', short: 'Captação', x: -52, z: -164, kind: 'source', padY: 0, net: 'bruta' },
  { id: 'eea1', label: 'Elevatória de Água Bruta', short: 'EEAB-01', x: -78, z: -140, kind: 'pump', padY: 0.4, net: 'bruta' },

  // tratamento e reservação
  { id: 'resAlto', label: 'Reservatório Elevado de Água Bruta', short: 'REL-01', x: -176, z: 2, kind: 'tank', padY: 6, capM3: 640, tankH: 10, tankD: 9, net: 'bruta' },
  { id: 'eta', label: 'Estação de Tratamento de Água', short: 'ETA', x: -178, z: -120, kind: 'plant', padY: 0.4, net: 'potavel' },
  { id: 'resPot', label: 'Reservatório Elevado de Água Potável', short: 'REL-02', x: -164, z: -92, kind: 'tank', padY: 16, capM3: 420, tankH: 8, tankD: 8, net: 'potavel' },

  // distribuição
  { id: 'jOeste', label: 'Nó de distribuição Oeste', short: 'ND-01', x: -120, z: -70, kind: 'junction', net: 'potavel' },
  { id: 'jCentral', label: 'Nó de distribuição Central', short: 'ND-02', x: -16, z: -36, kind: 'junction', net: 'potavel' },
  { id: 'jSul', label: 'Nó de distribuição Sul', short: 'ND-03', x: 2, z: 88, kind: 'junction', net: 'potavel' },
  { id: 'jBoaVista', label: 'Nó de distribuição Boa Vista', short: 'ND-05', x: -178, z: 90, kind: 'junction', net: 'potavel' },
  { id: 'jOrla', label: 'Nó de distribuição Orla', short: 'ND-04', x: 100, z: 34, kind: 'junction', net: 'potavel' },
  { id: 'dOeste', label: 'Distrito Oeste (consumo)', short: 'DIS-O', x: -124, z: -46, kind: 'demand', popShare: 0.2, net: 'potavel' },
  { id: 'dNorte', label: 'Recife Antigo (consumo)', short: 'DIS-N', x: 34, z: -92, kind: 'demand', popShare: 0.17, net: 'potavel' },
  { id: 'dCentro', label: 'Centro / Tecnológico (consumo)', short: 'DIS-C', x: -16, z: -68, kind: 'demand', popShare: 0.27, net: 'potavel' },
  { id: 'dSul', label: 'Centro-Sul / Escola (consumo)', short: 'DIS-S', x: 2, z: 96, kind: 'demand', popShare: 0.15, net: 'potavel' },
  { id: 'dBoaVista', label: 'Boa Vista / Habitação (consumo)', short: 'DIS-BV', x: -122, z: 91, kind: 'demand', popShare: 0.12, net: 'potavel' },
  { id: 'dOrla', label: 'Orla (consumo)', short: 'DIS-E', x: 108, z: 44, kind: 'demand', popShare: 0.09, net: 'potavel' },

  // esgoto
  { id: 'esgotoRede', label: 'Coletor tronco de esgoto', short: 'CT-01', x: -58, z: -60, kind: 'junction', net: 'esgoto' },
  { id: 'eee', label: 'Elevatória de Esgoto', short: 'EEE-01', x: -6, z: -74, kind: 'pump', padY: 0.4, net: 'esgoto' },
  { id: 'ete', label: 'Estação de Tratamento de Esgoto', short: 'ETE', x: 108, z: -116, kind: 'plant', padY: 0.4, net: 'esgoto' },
  { id: 'outfall', label: 'Emissário submarino', short: 'EMI-01', x: 146, z: -158, kind: 'outfall', net: 'esgoto' },

  // reúso
  { id: 'resReuso', label: 'Reservatório de Água de Reúso', short: 'REL-03', x: 72, z: -72, kind: 'tank', padY: 10, capM3: 200, tankH: 7, tankD: 6.2, net: 'reuso' },
  { id: 'estufa', label: 'Estufa Hidropônica', short: 'ESTUFA', x: -20, z: 2, kind: 'demand', net: 'reuso' },
  { id: 'usosUrbanos', label: 'Usos urbanos (lavagem de vias)', short: 'UU-01', x: 20, z: -12, kind: 'demand', net: 'reuso' },

  // pluvial
  { id: 'captNorte', label: 'Galeria pluvial Norte', short: 'GP-N', x: 30, z: -136, kind: 'junction', net: 'pluvial' },
  { id: 'captParque', label: 'Galeria pluvial Parque', short: 'GP-P', x: -96, z: -30, kind: 'junction', net: 'pluvial' },
  { id: 'captBoaVista', label: 'Galeria pluvial Boa Vista', short: 'GP-BV', x: -98, z: 120, kind: 'junction', net: 'pluvial' },
  { id: 'resPluvAlto', label: 'Reservatório Pluvial Alto', short: 'RP-01', x: -125, z: 12, kind: 'tank', padY: 6, capM3: 300, tankH: 7.8, tankD: 7, net: 'pluvial' },
  { id: 'resPluvBaixo', label: 'Reservatório Pluvial Baixo', short: 'RP-02', x: 40, z: 28, kind: 'tank', padY: 0.5, capM3: 180, tankH: 5.4, tankD: 6.5, net: 'pluvial' },
  { id: 'outfallPluv', label: 'Extravasor pluvial', short: 'EXP-01', x: 148, z: 40, kind: 'outfall', net: 'pluvial' },
  { id: 'irrigacao', label: 'Irrigação do parque', short: 'IRR-01', x: 8, z: 26, kind: 'demand', net: 'reuso' },
];

export const WLINKS: WLink[] = [
  // —— água bruta ——
  { id: 'L1', from: 'rio', to: 'eea1', net: 'bruta', dMm: 500, label: 'Captação' },
  { id: 'L2', from: 'eea1', to: 'resAlto', net: 'bruta', dMm: 450, pump: 'P1', label: 'Adutora de água bruta' },
  { id: 'L3', from: 'resAlto', to: 'eta', net: 'bruta', dMm: 400, turbine: 'T1', label: 'Adutora de recalque → ETA' },
  { id: 'L4', from: 'eta', to: 'resPot', net: 'potavel', dMm: 400, pump: 'P0', label: 'Água tratada' },

  // —— distribuição de água potável (Lei de Murray) ——
  { id: 'L5', from: 'resPot', to: 'jOeste', net: 'potavel', dMm: 250, label: 'Tronco Oeste' },
  { id: 'L6', from: 'jOeste', to: 'dOeste', net: 'potavel', dMm: 150, label: 'Ramal Oeste' },
  { id: 'L7', from: 'jOeste', to: 'jCentral', net: 'potavel', dMm: 235, label: 'Tronco Central' },
  { id: 'L8', from: 'jCentral', to: 'dCentro', net: 'potavel', dMm: 150, label: 'Ramal Centro' },
  { id: 'L9', from: 'jCentral', to: 'dNorte', net: 'potavel', dMm: 150, label: 'Ramal Norte' },
  { id: 'L10', from: 'jCentral', to: 'jSul', net: 'potavel', dMm: 190, label: 'Tronco Sul' },
  { id: 'L11', from: 'jSul', to: 'dSul', net: 'potavel', dMm: 150, label: 'Ramal Sul' },
  { id: 'L12', from: 'jSul', to: 'jOrla', net: 'potavel', dMm: 190, turbine: 'T2', label: 'Tronco Orla (válvula redutora substituída)' },
  { id: 'L13', from: 'jOrla', to: 'dOrla', net: 'potavel', dMm: 150, label: 'Ramal Orla' },
  { id: 'L14', from: 'jOeste', to: 'jBoaVista', net: 'potavel', dMm: 250, label: 'Tronco Boa Vista' },
  { id: 'L15', from: 'jBoaVista', to: 'dBoaVista', net: 'potavel', dMm: 150, label: 'Distribuição Boa Vista' },

  // —— esgoto sanitário ——
  { id: 'L20', from: 'dOeste', to: 'esgotoRede', net: 'esgoto', dMm: 200, label: 'Coletor Oeste' },
  { id: 'L21', from: 'dCentro', to: 'esgotoRede', net: 'esgoto', dMm: 200, label: 'Coletor Centro' },
  { id: 'L22', from: 'dNorte', to: 'esgotoRede', net: 'esgoto', dMm: 200, label: 'Coletor Norte' },
  { id: 'L23', from: 'dSul', to: 'esgotoRede', net: 'esgoto', dMm: 250, label: 'Coletor Sul' },
  { id: 'L28', from: 'dBoaVista', to: 'esgotoRede', net: 'esgoto', dMm: 200, label: 'Coletor Boa Vista' },
  { id: 'L24', from: 'dOrla', to: 'eee', net: 'esgoto', dMm: 200, label: 'Coletor Orla' },
  { id: 'L25', from: 'esgotoRede', to: 'eee', net: 'esgoto', dMm: 300, label: 'Tronco interceptador' },
  { id: 'L26', from: 'eee', to: 'ete', net: 'esgoto', dMm: 350, pump: 'P2', label: 'Recalque para ETE' },
  { id: 'L27', from: 'ete', to: 'outfall', net: 'esgoto', dMm: 400, turbine: 'T4', label: 'Emissário (efluente tratado)' },

  // —— reúso ——
  { id: 'L30', from: 'ete', to: 'resReuso', net: 'reuso', dMm: 250, pump: 'P3', label: 'Polimento e recalque de reúso' },
  { id: 'L31', from: 'resReuso', to: 'estufa', net: 'reuso', dMm: 200, turbine: 'T3', label: 'Adutora de reúso — estufa' },
  { id: 'L32', from: 'resReuso', to: 'usosUrbanos', net: 'reuso', dMm: 150, label: 'Ramal de usos urbanos' },

  // —— drenagem pluvial ——
  { id: 'L40', from: 'captNorte', to: 'resPluvAlto', net: 'pluvial', dMm: 600, label: 'Galeria Norte' },
  { id: 'L41', from: 'captParque', to: 'resPluvAlto', net: 'pluvial', dMm: 400, label: 'Galeria Parque' },
  { id: 'L42', from: 'resPluvAlto', to: 'resPluvBaixo', net: 'pluvial', dMm: 500, turbine: 'T5', label: 'Gravidade entre reservatórios pluviais' },
  { id: 'L43', from: 'resPluvBaixo', to: 'outfallPluv', net: 'pluvial', dMm: 600, label: 'Extravasor' },
  { id: 'L45', from: 'captBoaVista', to: 'resPluvAlto', net: 'pluvial', dMm: 500, label: 'Galeria Boa Vista' },
  { id: 'L44', from: 'resReuso', to: 'irrigacao', net: 'reuso', dMm: 160, label: 'Irrigação do parque' },
];

export const TURBINES: TurbineDef[] = [
  {
    id: 'T1', name: 'MT-01 · Adutora do Reservatório Elevado', link: 'L3',
    maxExtract: 12, qDesign: 62, eta: 0.78, minDownstream: 4,
    site: { x: -178, z: -112 },
    note: 'Aproveita o desnível entre o reservatório elevado de água bruta e a ETA.',
  },
  {
    id: 'T2', name: 'MT-02 · Tronco da Orla', link: 'L12',
    maxExtract: 7, qDesign: 8, eta: 0.72, minDownstream: 10,
    site: { x: 62, z: 62 },
    note: 'Substitui a válvula redutora de pressão do ramal da orla.',
  },
  {
    id: 'T3', name: 'MT-03 · Adutora de Reúso', link: 'L31',
    maxExtract: 9, qDesign: 5, eta: 0.7, minDownstream: 6,
    site: { x: 22, z: -40 },
    note: 'Recupera a pressão excedente no abastecimento da estufa hidropônica.',
  },
  {
    id: 'T4', name: 'MT-04 · Emissário da ETE', link: 'L27',
    maxExtract: 4, qDesign: 38, eta: 0.68, minDownstream: 1,
    site: { x: 126, z: -132 },
    note: 'Aproveita o desnível do efluente tratado até o emissário.',
  },
  {
    id: 'T5', name: 'MT-05 · Galeria Pluvial', link: 'L42',
    maxExtract: 8, qDesign: 42, eta: 0.66, minDownstream: 3,
    site: { x: -40, z: 20 },
    note: 'Gera apenas com chuva: usa o desnível entre os reservatórios pluviais.',
  },
];

export const PUMPS: PumpDef[] = [
  { id: 'P1', name: 'EEAB-01 · Água bruta', link: 'L2', eta: 0.74, capLps: 78, site: { x: -78, z: -140 } },
  { id: 'P0', name: 'EEAT-01 · Água tratada', link: 'L4', eta: 0.76, capLps: 78, site: { x: -170, z: -106 } },
  { id: 'P2', name: 'EEE-01 · Esgoto', link: 'L26', eta: 0.72, capLps: 40, site: { x: -6, z: -74 } },
  { id: 'P3', name: 'EER-01 · Reúso', link: 'L30', eta: 0.7, capLps: 20, site: { x: 90, z: -94 } },
];

export const NODE_BY_ID: Record<string, WNode> = Object.fromEntries(WNODES.map((n) => [n.id, n]));

/** Traçado ortogonal (Manhattan) usado pelas tubulações. */
export function linkRoute(link: WLink): [number, number][] {
  const a = NODE_BY_ID[link.from];
  const b = NODE_BY_ID[link.to];
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const pts: [number, number][] = [[a.x, a.z]];
  if (Math.abs(dx) > 14 && Math.abs(dz) > 14) {
    // dobra em L pela via mais longa
    if (Math.abs(dx) > Math.abs(dz)) {
      pts.push([a.x + dx * 0.42, a.z], [a.x + dx * 0.42, b.z]);
    } else {
      pts.push([a.x, a.z + dz * 0.42], [b.x, a.z + dz * 0.42]);
    }
  }
  pts.push([b.x, b.z]);
  return pts;
}

function routeLength(pts: [number, number][]) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return L;
}

for (const l of WLINKS) l.length = routeLength(linkRoute(l));
