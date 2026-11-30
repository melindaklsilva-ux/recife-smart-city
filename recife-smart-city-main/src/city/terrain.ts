import * as THREE from 'three';
import { PAL } from '../core/palette';
import { vcMaterial } from '../core/geo';
import { smoothstep, terrainHeight } from '../core/heightmap';

/** Mapa de normais procedural para a água (ondulações suaves). */
function waterNormalMap(size = 128): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const h = (x: number, y: number) => {
    const u = (x / size) * Math.PI * 2;
    const v = (y / size) * Math.PI * 2;
    return (
      Math.sin(u * 3 + v * 2) * 0.5 +
      Math.sin(u * 7 - v * 4) * 0.25 +
      Math.sin(u * 11 + v * 9) * 0.12
    );
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = h(x + 1, y) - h(x - 1, y);
      const dy = h(x, y + 1) - h(x, y - 1);
      const n = new THREE.Vector3(-dx * 1.4, 1, -dy * 1.4).normalize();
      const i = (y * size + x) * 4;
      data[i] = (n.x * 0.5 + 0.5) * 255;
      data[i + 1] = (n.y * 0.5 + 0.5) * 255;
      data[i + 2] = (n.z * 0.5 + 0.5) * 255;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

export interface TerrainResult {
  groundMat: THREE.MeshStandardMaterial;
}

export function buildTerrain(scene: THREE.Scene): TerrainResult {
  const x0 = -400, x1 = 320, z0 = -340, z1 = 360;
  const step = 3.5;
  const nx = Math.ceil((x1 - x0) / step);
  const nz = Math.ceil((z1 - z0) / step);

  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const grass = new THREE.Color(PAL.grass);
  const park = new THREE.Color(PAL.park);
  const dark = new THREE.Color(PAL.grassDark);
  const sand = new THREE.Color(PAL.sand);
  const sandWet = new THREE.Color(PAL.sandWet);
  const mud = new THREE.Color(0x7b6a4e);
  const c = new THREE.Color();

  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const x = x0 + i * step;
      const z = z0 + j * step;
      const y = terrainHeight(x, z);
      pos.push(x, y, z);

      const n1 = Math.sin(x * 0.09 + z * 0.07) * 0.5 + Math.sin(x * 0.31 - z * 0.23) * 0.5;
      const noise = n1 * 0.5 + 0.5;

      if (x > 124) {
        const t = smoothstep(124, 143, x);
        c.copy(sand).lerp(sandWet, t * 0.75);
        if (y < -0.2) c.lerp(mud, 0.45);
        c.offsetHSL(0, 0, (noise - 0.5) * 0.03);
      } else if (z < -149) {
        c.copy(sandWet).lerp(mud, 0.65);
      } else {
        c.copy(grass).lerp(park, noise * 0.7).lerp(dark, noise * 0.25);
        if (x < -150) c.lerp(mud, 0.18);
        // área urbana mais seca/compactada
        if (x > -200 && x < 125 && z > -150 && z < 190) c.offsetHSL(-0.01, -0.06, -0.02);
      }
      col.push(c.r, c.g, c.b);
    }
  }
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const b = a + 1;
      const d = a + nx + 1;
      const e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();

  const groundMat = vcMaterial({ roughness: 0.97, metalness: 0, transparent: true, opacity: 1 });
  const ground = new THREE.Mesh(geo, groundMat);
  ground.receiveShadow = true;
  ground.castShadow = false;
  ground.name = 'terreno';
  scene.add(ground);

  /* ---------------- corpos d'água ---------------- */
  const normalMap = waterNormalMap();

  const waterMesh = (
    w: number, d: number, cx: number, cz: number, y: number,
    color: number, opacity: number, repX: number, repY: number, roughness: number,
  ) => {
    const g = new THREE.PlaneGeometry(w, d, 1, 1).rotateX(-Math.PI / 2);
    // metalness alto sem environment map deixaria a água preta
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness,
      metalness: 0.04,
      transparent: true,
      opacity,
      emissive: new THREE.Color(color).multiplyScalar(0.22),
      normalMap: normalMap.clone(),
      normalScale: new THREE.Vector2(0.35, 0.35),
    });
    mat.normalMap!.repeat.set(repX, repY);
    mat.normalMap!.needsUpdate = true;
    const m = new THREE.Mesh(g, mat);
    m.position.set(cx, y, cz);
    return m;
  };

  // mar
  scene.add(waterMesh(430, 760, 355, 20, 0, PAL.sea, 0.95, 30, 48, 0.22));
  // rio Capibaribe
  scene.add(waterMesh(420, 66, -70, -186, 0.72, PAL.river, 0.95, 24, 5, 0.3));
  // espelho d'água do parque
  const pond = new THREE.Mesh(
    new THREE.CircleGeometry(13, 28).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({
      color: PAL.pond, roughness: 0.1, metalness: 0.4, transparent: true, opacity: 0.92,
      normalMap: normalMap.clone(),
    }),
  );
  pond.material.normalMap!.repeat.set(4, 4);
  pond.position.set(-108, terrainHeight(-108, -18) + 0.35, -18);
  scene.add(pond);

  // espuma na arrebentação
  for (let i = 0; i < 2; i++) {
    const g = new THREE.PlaneGeometry(2.4 + i, 470, 1, 1).rotateX(-Math.PI / 2);
    const foam = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.42 - i * 0.15, depthWrite: false,
    }));
    foam.position.set(146.5 + i * 4.5, 0.06, 20);
    scene.add(foam);
  }

  return { groundMat };
}

