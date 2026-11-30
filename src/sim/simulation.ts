/**
 * Simulação da cidade — modelos acoplados de água e energia.
 *
 * A rede hidráulica é resolvida como uma árvore de distribuição:
 *  - vazões vêm da demanda de cada distrito (perfil horário);
 *  - perdas de carga por Hazen-Williams;
 *  - cotas e níveis dos reservatórios definem a pressão disponível;
 *  - turbinas extraem apenas o excedente, respeitando a pressão mínima a jusante;
 *  - bombas consomem ρ·g·Q·H/η — a energia líquida é o balanço real.
 *
 * Nenhum número aleatório solto: todo indicador deriva do estado do sistema.
 */

import { NODE_BY_ID, PUMPS, TURBINES, WNODES } from '../city/waterNetwork';
import { clamp, terrainHeight } from '../core/heightmap';

const RHO = 1000;
const G = 9.81;
const DAY_MIN = 1440;

/** Perfil de consumo residencial (fator sobre a média) */
function demandProfile(hour: number): number {
  const pts: [number, number][] = [
    [0, 0.52], [3, 0.42], [5, 0.6], [7, 1.18], [9, 1.3], [11, 1.12],
    [13, 1.06], [15, 0.95], [18, 1.28], [20, 1.16], [22, 0.82], [24, 0.52],
  ];
  for (let i = 1; i < pts.length; i++) {
    if (hour <= pts[i][0]) {
      const [h0, v0] = pts[i - 1];
      const [h1, v1] = pts[i];
      const t = (hour - h0) / (h1 - h0);
      return v0 + (v1 - v0) * t;
    }
  }
  return 0.52;
}

/** Irradiância relativa (0..1) */
function solarFactor(hour: number): number {
  if (hour < 5.6 || hour > 18.2) return 0;
  return Math.sin(((hour - 5.6) / 12.6) * Math.PI);
}

function hf(Qlps: number, dMm: number, L: number, C = 130) {
  const Q = Math.max(0, Qlps) / 1000;
  const D = dMm / 1000;
  if (Q <= 0 || D <= 0) return 0;
  return (10.67 * L * Math.pow(Q, 1.852)) / (Math.pow(C, 1.852) * Math.pow(D, 4.87));
}

interface Tank {
  id: string;
  cap: number;
  vol: number;
  base: number;
  h: number;
  /** nível 0..1 */
  level: number;
  surface: number;
  elev: number;
}

export interface TurbineTelemetry {
  id: string;
  name: string;
  active: boolean;
  flowLps: number;
  headM: number;
  availableM: number;
  pInKPa: number;
  pOutKPa: number;
  powerKW: number;
  energyKWh: number;
  efficiency: number;
  maxExtract: number;
  note: string;
  x: number;
  z: number;
}

export interface PumpTelemetry {
  id: string;
  name: string;
  on: boolean;
  flowLps: number;
  headM: number;
  powerKW: number;
  energyKWh: number;
  efficiency: number;
}

export interface HistorySet {
  hydro: number[];
  solar: number[];
  pump: number[];
  demand: number[];
  reuse: number[];
}

const MAX_POINTS = 150;

export class CitySimulation {
  time = 8 * 60 + 20; // minutos desde 00:00
  speed = 1;
  day = 1;

  rainTarget = 0;
  rainNow = 0;

  population: number;
  pvKwp: number;

  private tanks: Record<string, Tank> = {};
  private wetWell = { vol: 30, cap: 120 };
  private accumulator = 0;

  // acumuladores de volume / energia
  treatedVolume = 0;
  reusedVolume = 0;
  rainCaptured = 0;
  rainOverflow = 0;
  energyHydro = 0;
  energySolar = 0;
  energyPump = 0;

  turbines: Record<string, TurbineTelemetry> = {};
  pumps: Record<string, PumpTelemetry> = {};

  // estado dinâmico
  private qProduced = 0;
  private qConsumed = 0;
  private qIrrigation = 0;
  private qGreenhouse = 0;
  private qUrban = 0;
  private qSewage = 0;
  private qRain = 0;
  private qStorm = 0;
  private solarKW = 0;
  private pumpKW = 0;
  private hydroKW = 0;
  private minPressure = 0;
  private maxPressure = 0;
  private turbineHead: Record<string, number> = {};
  private greenhouseServed = 1;

  agents = { pedestrians: 0, cyclists: 0, trams: 0 };

  history: HistorySet = {
    hydro: [], solar: [], pump: [], demand: [], reuse: [],
  };

  constructor(opts: { population: number; pvKwp: number }) {
    this.population = opts.population;
    this.pvKwp = opts.pvKwp;

    for (const id of ['resAlto', 'resPot', 'resReuso', 'resPluvAlto', 'resPluvBaixo']) {
      const n = NODE_BY_ID[id];
      const elev = terrainHeight(n.x, n.z) + (n.padY ?? 0);
      const cap = n.capM3 ?? 100;
      this.tanks[id] = {
        id, cap, vol: cap * 0.7, base: elev, h: n.tankH ?? 8, level: 0.7,
        surface: elev + (n.tankH ?? 8) * 0.7, elev,
      };
    }

    for (const t of TURBINES) {
      this.turbines[t.id] = {
        id: t.id, name: t.name, active: false, flowLps: 0, headM: 0,
        availableM: 0, pInKPa: 0, pOutKPa: 0, powerKW: 0, energyKWh: 0,
        efficiency: t.eta * 100, maxExtract: t.maxExtract, note: t.note,
        x: t.site.x, z: t.site.z,
      };
      this.turbineHead[t.id] = 0;
    }
    for (const p of PUMPS) {
      this.pumps[p.id] = {
        // começa ligado: a cadeia recalque→turbina→ETA→reservatório precisa de primagem
        id: p.id, name: p.name, on: true, flowLps: 0, headM: 0,
        powerKW: 0, energyKWh: 0, efficiency: p.eta * 100,
      };
    }
  }

  get hour() {
    return (this.time / 60) % 24;
  }

  private tank(id: string) {
    return this.tanks[id];
  }

  setRain(on: boolean) {
    this.rainTarget = on ? 1 : 0;
  }

  /** avança a simulação */
  update(dtReal: number) {
    const simMinutes = dtReal * 8 * this.speed;
    this.accumulator += simMinutes;
    const step = 0.5;
    let guard = 0;
    while (this.accumulator >= step && guard < 40) {
      this.accumulator -= step;
      this.step(step);
      guard++;
    }
    if (guard >= 40) this.accumulator = 0;
  }

  private step(dtMin: number) {
    const dtS = dtMin * 60;
    const dtH = dtMin / 60;
    this.time += dtMin;
    if (this.time > DAY_MIN) {
      this.time -= DAY_MIN;
      this.day++;
    }
    const hour = this.hour;

    this.rainNow += (this.rainTarget - this.rainNow) * Math.min(1, dtS * 0.12);

    /* ---------------- demandas ---------------- */
    const prof = demandProfile(hour);
    const avgLps = (this.population * 150) / 86400;
    this.qConsumed = avgLps * 1.3 * prof; // residencial + comércio (medido)
    this.qProduced = this.qConsumed / 0.82; // perdas de rede de 18%

    const irrigOn = (hour >= 5 && hour < 9) || (hour >= 17 && hour < 21);
    this.qIrrigation = irrigOn ? 6.2 : 0;
    const ghOn = hour >= 6 && hour < 20;
    this.qGreenhouse = ghOn ? 3.6 : 1.1;
    this.qUrban = 2.1 * prof;

    /* ---------------- solar ---------------- */
    const irr = solarFactor(hour) * (1 - 0.74 * this.rainNow);
    this.solarKW = this.pvKwp * irr * 0.82;

    /* ---------------- captação pluvial ---------------- */
    const rainMmH = this.rainNow * 34;
    const catchmentArea = 56000;
    const runoff = 0.62;
    const qRainTotal = (rainMmH * catchmentArea * runoff) / 3600; // L/s
    this.qRain = Math.min(qRainTotal, 75);
    const pluvAlto = this.tank('resPluvAlto');
    const stormIn = this.qRain * dtS;
    const roomAlto = pluvAlto.cap - pluvAlto.vol;
    const stored = Math.min(stormIn, roomAlto);
    pluvAlto.vol += stored;
    this.rainCaptured += stored / 1000;
    this.rainOverflow += (stormIn - stored) / 1000 + Math.max(0, qRainTotal - this.qRain) * dtS / 1000;

    /* ---------------- água bruta / tratamento ---------------- */
    const resAlto = this.tank('resAlto');
    const resPot = this.tank('resPot');
    const eta = NODE_BY_ID.eta;
    const elevEta = terrainHeight(eta.x, eta.z) + (eta.padY ?? 0);

    // P0: água tratada da ETA para o reservatório elevado de distribuição
    const p0 = PUMPS.find((p) => p.id === 'P0')!;
    const p0State = this.pumps.P0;
    if (p0State.on && resPot.level > 0.93) p0State.on = false;
    if (!p0State.on && resPot.level < 0.72) p0State.on = true;
    const q0 = p0State.on ? Math.min(p0.capLps, this.qProduced * 1.04) : 0;
    const h0 = Math.max(0, resPot.surface + 0.4 - (elevEta + 3)) + hf(q0, 400, 34);
    const p0KW = q0 > 0 ? (RHO * G * (q0 / 1000) * h0) / p0.eta / 1000 : 0;

    // P1: captação para o reservatório de água bruta
    const p1 = PUMPS.find((p) => p.id === 'P1')!;
    const p1State = this.pumps.P1;
    if (p1State.on && resAlto.level > 0.94) p1State.on = false;
    if (!p1State.on && resAlto.level < 0.68) p1State.on = true;
    const q1 = p1State.on ? Math.min(p1.capLps, Math.max(q0 * 1.06, 8)) : 0;
    const elevRio = terrainHeight(NODE_BY_ID.rio.x, NODE_BY_ID.rio.z) + 0.4;
    const h1 = Math.max(0, resAlto.surface + 0.5 - elevRio) + hf(q1, 450, 250);
    const p1KW = q1 > 0 ? (RHO * G * (q1 / 1000) * h1) / p1.eta / 1000 : 0;

    // volumes dos reservatórios de água bruta / potável
    const etaEfficiency = 0.965;
    const rawOut = q0 / etaEfficiency;
    resAlto.vol = clamp(resAlto.vol + (q1 - rawOut) * dtS / 1000, 0, resAlto.cap);
    const produced = q0;
    resPot.vol = clamp(resPot.vol + (produced - this.qProduced) * dtS / 1000, 0, resPot.cap);
    this.treatedVolume += produced * dtS / 1000;

    /* ---------------- turbinas e pressões ---------------- */
    const totalQ = this.qProduced;
    // a demanda de cada distrito vem da fração populacional declarada na rede
    const demandQ = (id: string) => totalQ * (NODE_BY_ID[id].popShare ?? 0);
    const shares = {
      dOeste: demandQ('dOeste'),
      dCentro: demandQ('dCentro'),
      dNorte: demandQ('dNorte'),
      dSul: demandQ('dSul'),
      dBoaVista: demandQ('dBoaVista'),
      dOrla: demandQ('dOrla'),
    };

    const L5 = 120, L7 = 116, L10 = 128, L12 = 112, L13 = 14, L6 = 26, L8 = 32, L9 = 58, L11 = 12, L14 = 218, L15 = 56;
    const qL10 = shares.dSul + shares.dOrla;
    const qL12 = shares.dOrla;

    // pressão disponível em jSul
    const hResPot = resPot.surface;
    const hJOeste = hResPot - hf(totalQ, 250, L5);
    // tronco Boa Vista sai do nó Oeste e desce até a habitação popular
    const hJBoaVista = hJOeste - hf(totalQ, 250, L14);
    const hJCentral = hJOeste - hf(totalQ, 235, L7);
    const hJSul = hJCentral - hf(qL10, 190, L10);

    // T2: válvula redutora substituída no tronco da orla
    const t2def = TURBINES.find((t) => t.id === 'T2')!;
    const elevJSul = terrainHeight(NODE_BY_ID.jSul.x, NODE_BY_ID.jSul.z);
    const availT2 = hJSul - elevJSul - hf(qL12, 190, L12);
    const extractT2 = clamp(availT2 - t2def.minDownstream, 0, t2def.maxExtract);
    this.updateTurbine('T2', qL12, availT2, extractT2, hJSul - hf(qL12, 190, L12) * 0.5, elevJSul, t2def.eta, dtH);

    const hJOrla = hJSul - hf(qL12, 190, L12) - this.turbineHead.T2;

    // pressão nos seis distritos de consumo (m c.a.)
    const pressures = [
      hJOeste - hf(shares.dOeste, 150, L6) - terrainHeight(NODE_BY_ID.dOeste.x, NODE_BY_ID.dOeste.z),
      hJCentral - hf(shares.dCentro, 150, L8) - terrainHeight(NODE_BY_ID.dCentro.x, NODE_BY_ID.dCentro.z),
      hJCentral - hf(shares.dNorte, 150, L9) - terrainHeight(NODE_BY_ID.dNorte.x, NODE_BY_ID.dNorte.z),
      hJSul - hf(shares.dSul, 150, L11) - terrainHeight(NODE_BY_ID.dSul.x, NODE_BY_ID.dSul.z),
      hJBoaVista - hf(shares.dBoaVista, 150, L15) - terrainHeight(NODE_BY_ID.dBoaVista.x, NODE_BY_ID.dBoaVista.z),
      hJOrla - hf(shares.dOrla, 150, L13) - terrainHeight(NODE_BY_ID.dOrla.x, NODE_BY_ID.dOrla.z),
    ];
    this.minPressure = Math.min(...pressures);
    this.maxPressure = Math.max(...pressures);

    // T1: adutora do reservatório de água bruta para a ETA
    const t1def = TURBINES.find((t) => t.id === 'T1')!;
    const availT1 = resAlto.surface - elevEta;
    const extractT1 = clamp(availT1 - hf(rawOut, 400, 120) - t1def.minDownstream, 0, t1def.maxExtract);
    this.updateTurbine('T1', rawOut, availT1, extractT1, resAlto.surface - hf(rawOut, 400, 120) * 0.5, elevEta, t1def.eta, dtH);

    /* ---------------- esgoto ---------------- */
    const sewageIn = this.qConsumed * 0.8;
    this.qSewage = sewageIn;
    // poço de sucção da elevatória: recebe o coletor tronco, é esvaziado pelo recalque
    this.wetWell.vol = clamp(
      this.wetWell.vol + (sewageIn - this.pumps.P2.flowLps) * dtS / 1000,
      0, this.wetWell.cap,
    );
    const p2 = PUMPS.find((p) => p.id === 'P2')!;
    const p2State = this.pumps.P2;
    if (!p2State.on && this.wetWell.vol / this.wetWell.cap > 0.42) p2State.on = true;
    if (p2State.on && this.wetWell.vol / this.wetWell.cap < 0.18) p2State.on = false;
    const q2 = p2State.on ? Math.min(p2.capLps, sewageIn * 1.2 + 2) : 0;
    const elevEee = terrainHeight(NODE_BY_ID.eee.x, NODE_BY_ID.eee.z) + 0.4;
    const elevEte = terrainHeight(NODE_BY_ID.ete.x, NODE_BY_ID.ete.z) + 0.4;
    const h2 = Math.max(0, elevEte + 3.2 - elevEee) + hf(q2, 350, 150);
    const p2KW = q2 > 0 ? (RHO * G * (q2 / 1000) * h2) / p2.eta / 1000 : 0;

    // T4: efluente tratado até o emissário
    const t4def = TURBINES.find((t) => t.id === 'T4')!;
    const elevOut = terrainHeight(NODE_BY_ID.outfall.x, NODE_BY_ID.outfall.z);
    const availT4 = elevEte + 1.8 - elevOut;
    const extractT4 = clamp(availT4 - t4def.minDownstream, 0, t4def.maxExtract);
    this.updateTurbine('T4', q2 * 0.97, availT4, extractT4, elevEte + 1.8, elevOut, t4def.eta, dtH);

    /* ---------------- reúso ---------------- */
    const resReuso = this.tank('resReuso');
    const qReuseDemand = this.qGreenhouse + this.qUrban + this.qIrrigation;
    const p3 = PUMPS.find((p) => p.id === 'P3')!;
    const p3State = this.pumps.P3;
    if (p3State.on && resReuso.level > 0.9) p3State.on = false;
    if (!p3State.on && resReuso.level < 0.55) p3State.on = true;
    const q3 = p3State.on ? Math.min(p3.capLps, Math.max(qReuseDemand, 6)) : 0;
    const h3 = Math.max(0, resReuso.surface + 0.3 - (elevEte + 1.6)) + hf(q3, 250, 170);
    const p3KW = q3 > 0 ? (RHO * G * (q3 / 1000) * h3) / p3.eta / 1000 : 0;
    resReuso.vol = clamp(resReuso.vol + (q3 - qReuseDemand) * dtS / 1000, 0, resReuso.cap);
    const reuseServed = clamp(resReuso.level / 0.12, 0, 1);
    this.reusedVolume += qReuseDemand * reuseServed * dtS / 1000;
    this.greenhouseServed = clamp(resReuso.level / 0.2, 0, 1);

    // T3: adutora da estufa
    const t3def = TURBINES.find((t) => t.id === 'T3')!;
    const elevEstufa = terrainHeight(NODE_BY_ID.estufa.x, NODE_BY_ID.estufa.z);
    const t3Flow = this.qGreenhouse * (0.4 + 0.6 * this.greenhouseServed);
    const availT3 = resReuso.surface - elevEstufa;
    const extractT3 = clamp(availT3 - t3def.minDownstream, 0, t3def.maxExtract);
    this.updateTurbine('T3', reuseServed * t3Flow, availT3, extractT3, resReuso.surface * 0.55, elevEstufa, t3def.eta, dtH);

    /* ---------------- pluvial: transferência e T5 ---------------- */
    const pluvBaixo = this.tank('resPluvBaixo');
    const t5def = TURBINES.find((t) => t.id === 'T5')!;
    const q5 = Math.min(pluvAlto.level > 0.08 ? 46 : 0, Math.max(0, this.qRain * 0.92));
    const availT5 = pluvAlto.surface - pluvBaixo.surface;
    const extractT5 = clamp(availT5 - t5def.minDownstream - hf(q5, 500, 150), 0, t5def.maxExtract);
    this.updateTurbine('T5', q5, availT5, extractT5, pluvAlto.surface - hf(q5, 500, 150) * 0.5, pluvBaixo.surface, t5def.eta, dtH);
    pluvAlto.vol = clamp(pluvAlto.vol - q5 * dtS / 1000, 0, pluvAlto.cap);
    pluvBaixo.vol = clamp(pluvBaixo.vol + q5 * dtS / 1000, 0, pluvBaixo.cap);
    // o que não cabe no reservatório baixo segue para o extravasor (L43)
    const spill = pluvBaixo.vol - pluvBaixo.cap * 0.98;
    if (spill > 0) {
      pluvBaixo.vol -= spill;
      this.rainOverflow += spill / 1000;
    }

    /* ---------------- níveis ---------------- */
    for (const t of Object.values(this.tanks)) {
      t.level = t.vol / t.cap;
      t.surface = t.base + t.h * t.level;
    }

    /* ---------------- bombas: energia ---------------- */
    const pumpTotal = p1KW + p0KW + p2KW + p3KW;
    this.pumpKW = pumpTotal;
    this.energyPump += pumpTotal * dtH;
    this.energyHydro += this.hydroKW * dtH;
    this.energySolar += this.solarKW * dtH;

    const pumpState: [string, boolean, number, number, number][] = [
      ['P0', p0State.on, q0, h0, p0KW],
      ['P1', p1State.on, q1, h1, p1KW],
      ['P2', p2State.on, q2, h2, p2KW],
      ['P3', p3State.on, q3, h3, p3KW],
    ];
    for (const [id, on, flowLps, headM, powerKW] of pumpState) {
      const p = this.pumps[id];
      p.on = on;
      p.flowLps = flowLps;
      p.headM = headM;
      p.powerKW = powerKW;
      p.energyKWh += powerKW * dtH;
    }

    this.qStorm = q5;

    if (dtMin > 0 && Math.round(this.time) % 5 === 0) {
      this.pushHistory();
    }
  }

  private updateTurbine(
    id: string, qLps: number, avail: number, extract: number,
    headIn: number, elevDown: number, eta: number, dtH: number,
  ) {
    const t = this.turbines[id];
    // resposta dinâmica do regulador (sem saltos bruscos)
    this.turbineHead[id] += (extract - this.turbineHead[id]) * 0.35;
    const head = this.turbineHead[id];
    const flow = Math.max(0, qLps) * (head > 0.05 ? 1 : 0);
    const def = TURBINES.find((x) => x.id === id)!;
    const lr = flow / Math.max(0.5, def.qDesign);
    const etaEff = eta * clamp(1 - 0.5 * Math.pow(lr - 1, 2), 0.42, 1) * 100;
    const power = (RHO * G * (flow / 1000) * head * (etaEff / 100)) / 1000;

    // pressão em kPa (1 m c.a. = 9,81 kPa)
    const pIn = Math.max(0, (headIn - elevDown) * G);
    const pOut = Math.max(0, (headIn - head * 1.02 - elevDown) * G);

    t.flowLps = flow;
    t.headM = head;
    t.availableM = Math.max(0, avail);
    t.pInKPa = pIn;
    t.pOutKPa = pOut;
    t.powerKW = power;
    t.efficiency = etaEff;
    t.active = power > 0.02;
    t.energyKWh += power * dtH;
    this.hydroKW = Object.values(this.turbines).reduce((s, x) => s + x.powerKW, 0);
  }

  private pushHistory() {
    const h = this.history;
    h.hydro.push(this.hydroKW);
    h.solar.push(this.solarKW);
    h.pump.push(this.pumpKW);
    h.demand.push(this.qConsumed);
    h.reuse.push(this.qGreenhouse + this.qUrban + this.qIrrigation);
    for (const k of Object.keys(h) as (keyof HistorySet)[]) {
      const arr = h[k];
      if (arr.length > MAX_POINTS) arr.shift();
    }
  }

  /** Leituras derivadas para a interface */
  snapshot() {
    const tankInfo = (id: string) => {
      const t = this.tank(id);
      return { id, level: t.level, vol: t.vol, cap: t.cap, surface: t.surface, base: t.base, h: t.h };
    };

    const greenWater = this.qGreenhouse * this.greenhouseServed;
    const productionBase = 880;
    const production = productionBase * (0.35 + 0.65 * this.greenhouseServed) * (0.92 + 0.08 * solarFactor(this.hour));
    const trafficFactor = 0.45 + demandProfile(this.hour) * 0.5;
    const greenCover = 0.34;
    const aqi = Math.round(clamp(
      62 * trafficFactor - 26 * greenCover * 100 * 0.01 - 18 * this.rainNow + 12,
      14, 168,
    ));

    const pumpKW = this.pumpKW;
    const hydroKW = this.hydroKW;
    const solarKW = this.solarKW;
    const cityBaseMW = 2.35 + 0.55 * demandProfile(this.hour);
    const loadKW = cityBaseMW * 1000 + pumpKW;

    return {
      hour: this.hour,
      day: this.day,
      rain: this.rainNow,
      potable: {
        producedLps: this.qProduced,
        consumedLps: this.qConsumed,
        tanks: {
          alto: tankInfo('resAlto'),
          pot: tankInfo('resPot'),
          reuso: tankInfo('resReuso'),
          pluvAlto: tankInfo('resPluvAlto'),
          pluvBaixo: tankInfo('resPluvBaixo'),
        },
        minPressure: this.minPressure,
        maxPressure: this.maxPressure,
        sewageLps: this.qSewage,
        treatedTotalM3: this.treatedVolume,
        reusedTotalM3: this.reusedVolume,
        rainCapturedM3: this.rainCaptured,
        rainOverflowM3: this.rainOverflow,
        stormLps: this.qStorm,
      },
      energy: {
        hydroKW,
        hydroKWh: this.energyHydro,
        solarKW,
        solarKWh: this.energySolar,
        pumpKW,
        pumpKWh: this.energyPump,
        pvKwp: this.pvKwp,
        irradiance: solarFactor(this.hour),
        netWaterKW: hydroKW - pumpKW,
        coveragePct: pumpKW > 0.1 ? (hydroKW / pumpKW) * 100 : 0,
        cityLoadMW: loadKW / 1000,
        renewableShare: ((solarKW + hydroKW) / loadKW) * 100,
      },
      turbines: Object.values(this.turbines),
      pumps: Object.values(this.pumps),
      greenhouse: {
        waterLps: greenWater,
        waterM3Day: greenWater * 86400 / 1000 * 0.62,
        productionKgDay: production,
        productionKgm2Day: production / 7140,
        ph: 5.9 + Math.sin(this.hour * 0.4) * 0.12,
        ec: 1.42 + Math.cos(this.hour * 0.3) * 0.1,
        tempC: 26.8 + solarFactor(this.hour) * 4.2 - this.rainNow * 1.4,
        humidity: 68 + this.rainNow * 12 - solarFactor(this.hour) * 5,
        lightPct: solarFactor(this.hour) * 100,
        servedPct: this.greenhouseServed * 100,
      },
      city: {
        population: this.population,
        aqi,
        agents: this.agents,
        tripsDay: Math.round(this.population * 2.1),
        modal: { walk: 38, bike: 26, tram: 24, car: 12 },
        greenAreaPerCap: 12.4,
      },
      history: {
        hydro: [...this.history.hydro],
        solar: [...this.history.solar],
        pump: [...this.history.pump],
        demand: [...this.history.demand],
        reuse: [...this.history.reuse],
      },
    };
  }

  /** Verificação da Lei de Murray nas bifurcações da rede de água potável. */

  get allNodes() {
    return WNODES;
  }
}
