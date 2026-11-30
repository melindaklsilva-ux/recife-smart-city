import './ui/styles.css';
import * as THREE from 'three';
import { Engine } from './core/engine';
import { POPULATION_TARGET } from './city/layout';
import { buildTerrain } from './city/terrain';
import { buildStreets } from './city/streets';
import { buildSmartBins } from './city/smartBins';
import { buildBuildings } from './city/buildings';
import { buildGreenery } from './city/greenery';
import { buildGreenhouse } from './city/greenhouse';
import { buildCentralPark } from './city/centralPark';
import { buildBeachfront } from './city/beachfront';
import { buildWater } from './city/water';
import { buildInfrastructure } from './city/infrastructure';
import { Crowd } from './city/npcs';
import { CitySimulation } from './sim/simulation';
import { Hud, type LayerKey, type Mode } from './ui/hud';

const canvas = document.getElementById('c') as HTMLCanvasElement;
const engine = new Engine(canvas);

/* ------------------------------------------------------------------ */
/* cidade                                                              */
/* ------------------------------------------------------------------ */
const terrain = buildTerrain(engine.scene);

// mar com ondas, espuma e brilho animados
const water = buildWater();
engine.scene.add(water.group);

const streets = buildStreets();
engine.scene.add(streets.group);

const buildings = buildBuildings();
engine.scene.add(buildings.group, buildings.solarGroup);

const greenery = buildGreenery(buildings.stats.occupied);
engine.scene.add(greenery.group);

// estufa e praça central — o coração do projeto
const greenhouse = buildGreenhouse();
engine.scene.add(greenhouse.group);
const park = buildCentralPark();
engine.scene.add(park.group);

// orla: calçadão, mureta, barracas e guarda-sóis
const beach = buildBeachfront();
engine.scene.add(beach.group);

const infra = buildInfrastructure();
engine.scene.add(infra.group);

const crowd = new Crowd(streets.walkGraph, streets.bikeGraph, 96, 30);
engine.scene.add(crowd.group);

// lixeiras inteligentes (sensor de calor na calçada, ligadas à camada urbana)
const bins = buildSmartBins();
engine.scene.add(bins.group);

// buffer reaproveitado com as posições de quem circula (sensores das lixeiras)
const people: number[] = [];

/* ------------------------------------------------------------------ */
/* simulação                                                           */
/* ------------------------------------------------------------------ */
const sim = new CitySimulation({
  population: POPULATION_TARGET,
  pvKwp: buildings.stats.pvKwp + 120,
});
sim.agents = {
  pedestrians: crowd.peds.length,
  cyclists: crowd.bikes.length,
  trams: streets.tram.cars.length,
};

/* ------------------------------------------------------------------ */
/* interface                                                           */
/* ------------------------------------------------------------------ */
let mode: Mode = 'city';
let surfaceBlend = 1; // 1 = superfície, 0 = infraestrutura
let hudTimer = 0;
const layerState: Record<LayerKey, boolean> = {
  hidraulica: true, energia: true, mobilidade: true, urbana: true,
};

const CITY_VIEW = { x: -32, z: 8, dist: 370 };
const INFRA_VIEW = { x: -20, z: 6, dist: 215 };

function setMode(m: Mode) {
  mode = m;
  hud.setMode(m);
  greenery.group.visible = m !== 'infra';
  park.group.visible = m !== 'infra';
  beach.group.visible = m !== 'infra';
  const view = m === 'infra' ? INFRA_VIEW : m === 'city' ? CITY_VIEW : null;
  if (view) engine.rig.focus(view.x, view.z, view.dist);
}

const hud = new Hud({
  onMode: setMode,
  onLayer(k, on) {
    layerState[k] = on;
    if (k === 'hidraulica') infra.group.visible = on;
    if (k === 'energia') buildings.solarGroup.visible = on;
    if (k === 'mobilidade') {
      streets.bikeGroup.visible = on;
      streets.tramGroup.visible = on;
    }
    if (k === 'urbana') {
      streets.furnitureGroup.visible = on;
      bins.group.visible = on;
    }
  },
  onNet(n, on) {
    infra.setNetVisible(n, on);
  },
  onRain(v) {
    sim.rainTarget = v > 0.02 ? Math.min(1, 0.4 + v * 0.6) : 0;
  },
  onSpeed(v) {
    sim.speed = v;
  },
  onHour(h) {
    sim.time = h * 60;
  },
  onPreset(p) {
    engine.rig.setPreset(p);
  },
  onTurbine(id) {
    const tel = sim.turbines[id];
    if (!tel) return;
    hud.showTurbine(tel);
    engine.rig.focus(tel.x, tel.z, 96);
  },
});

engine.rig.onPresetChange = (p) => hud.syncPreset(p);

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if (e.key === '1') setMode('city');
  if (e.key === '2') setMode('infra');
  if (e.key === '3') setMode('monitor');
});

/* ------------------------------------------------------------------ */
/* projeção para rotulos e marcadores                                  */
/* ------------------------------------------------------------------ */
const tmp = new THREE.Vector3();
function project(x: number, y: number, z: number) {
  tmp.set(x, y, z).project(engine.camera);
  const w = canvas.clientWidth || window.innerWidth;
  const h = canvas.clientHeight || window.innerHeight;
  return {
    x: (tmp.x * 0.5 + 0.5) * w,
    y: (-tmp.y * 0.5 + 0.5) * h,
    ok: tmp.z < 1 && tmp.z > -1 && Math.abs(tmp.x) < 1.05 && Math.abs(tmp.y) < 1.05,
  };
}

/* ------------------------------------------------------------------ */
/* laço principal                                                      */
/* ------------------------------------------------------------------ */
engine.setTimeOfDay(sim.hour);
let frameError = false;
engine.onFrame = (dt, t) => {
  // uma exceção no laço interromperia o setAnimationLoop: mantém o quadro vivo e reporta uma vez
  try {
    frame(dt, t);
  } catch (err) {
    if (!frameError) {
      frameError = true;
      console.error('[laço]', err);
    }
  }
};

function frame(dt: number, t: number) {
  sim.update(dt);
  engine.rig.update(dt);
  streets.tram.update(dt * Math.max(0.15, Math.min(1, sim.speed)));
  crowd.update(dt * (sim.speed === 0 ? 0.15 : 1), t);
  crowd.peoplePositions(people);
  bins.update(dt, engine.nightLevel, people);

  const blendGoal = mode === 'infra' ? 0 : 1;
  surfaceBlend += (blendGoal - surfaceBlend) * Math.min(1, dt * 5);
  terrain.groundMat.opacity = 0.16 + 0.84 * surfaceBlend;
  terrain.groundMat.depthWrite = surfaceBlend > 0.98;

  const snap = sim.snapshot();
  infra.update(snap, dt, t);
  engine.setTimeOfDay(snap.hour);
  // acende janelas dos prédios e postes conforme anoitece
  buildings.setNight(engine.nightLevel);
  streets.nightGlow.setNight(engine.nightLevel);
  greenhouse.setNight(engine.nightLevel);
  park.setNight(engine.nightLevel);
  beach.setNight(engine.nightLevel);
  water.update(dt, engine.nightLevel, (engine.scene.fog as THREE.Fog).color);

  hudTimer += dt;
  if (hudTimer > 0.18) {
    hudTimer = 0;
    hud.update(snap, project);
    hud.refreshTurbine(snap);
  }
}

engine.start();

// foco inicial
engine.rig.focus(CITY_VIEW.x, CITY_VIEW.z, CITY_VIEW.dist);
