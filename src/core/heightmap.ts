/**
 * Função de altura do terreno — fonte única de verdade.
 * Toda a cidade (ruas, edifícios, tubulações, NPCs) consulta este módulo,
 * garantindo que nada flutue ou afunde.
 *
 * Modelo: planície costeira com inclinação suave para leste (mar), dois
 * altos topográficos a oeste (onde ficam os reservatórios elevados),
 * praia e leito do rio ao norte.
 */

export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function smoothstep(edge0: number, edge1: number, x: number) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Altura do terreno em metros, no sistema de coordenadas do mundo. */
export function terrainHeight(x: number, z: number): number {
  const t = clamp((130 - x) / 330, 0, 1);

  // inclinação regional oeste -> leste
  let h = 0.9 + 4.6 * Math.pow(t, 1.25);

  // ondulações suaves
  h += 1.05 * Math.sin(x * 0.013 + 0.7) * Math.cos(z * 0.011 + 0.3) * smoothstep(0, 0.22, t);
  h += 0.28 * Math.sin(x * 0.047 + 1.9) * Math.cos(z * 0.041);

  // Alto do Recife (oeste) — suporta o reservatório elevado de água bruta
  h += 9.6 * Math.exp(-(((x + 176) ** 2) / 2600 + ((z - 4) ** 2) / 5200));

  // Morro do Parque — suporta o reservatório de pluviais
  h += 3.4 * Math.exp(-(((x + 122) ** 2) / 2400 + ((z - 12) ** 2) / 1800));

  // praia larga (areia entre o calçadão e a arrebentação) e fundo do mar
  if (x > 126) {
    const b = smoothstep(126, 220, x);
    h = lerp(h, -2.2, b);
  }

  // leito do rio ao norte
  const r = smoothstep(-150, -168, z);
  if (r > 0) h = lerp(h, Math.min(h, -0.8), r);

  // margem norte (manguezal) volta a subir
  if (z < -180) {
    const m = smoothstep(-180, -206, z);
    h = lerp(h, 1.5, m);
  }

  return h;
}

/** Deterministic pseudo-random (mulberry32) */
export function rng(seed: number) {
  let a = seed >>> 0;
  return function () {
    a += 0x6d2b79f5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
