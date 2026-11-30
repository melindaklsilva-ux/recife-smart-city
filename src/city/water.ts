import * as THREE from 'three';

/**
 * Corpos d'água — mar da orla e rio Capibaribe com um mesmo shader.
 *
 * A cor vai do raso ao profundo, com ondulações que rolam, brilho do sol
 * (lua à noite) e uma franja de espuma animada na arrebentação. O rio usa o
 * mesmo material com outra paleta, ondas mais curtas e sem arrebentação.
 */

const VERT = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uNight;
  uniform vec3 uShallow;
  uniform vec3 uMid;
  uniform vec3 uDeep;
  uniform vec3 uSky;
  uniform vec3 uFoam;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;
  uniform float uShore;
  uniform float uFoamAmt;
  uniform float uWave;
  varying vec3 vWorld;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }

  // soma de trens de onda direcionais (altura relativa da superfície)
  float swell(vec2 p, float t) {
    float h = 0.0;
    h += sin(p.x * 0.14 + p.y * 0.03 + t * 1.05) * 0.34;
    h += sin(p.y * 0.085 - p.x * 0.05 - t * 0.75) * 0.26;
    h += sin((p.x + p.y) * 0.31 + t * 1.80) * 0.10;
    h += sin((p.x * 0.66 - p.y * 0.50) + t * 2.50) * 0.05;
    return h;
  }

  void main() {
    vec2 p = vWorld.xz;
    float t = uTime;

    // ondas + micro-ondulação: a normal fina é o que dá o brilho da água
    float e = 0.35;
    float h0 = swell(p, t);
    float hx = swell(p + vec2(e, 0.0), t);
    float hz = swell(p + vec2(0.0, e), t);
    float r0 = vnoise(p * 0.85 + vec2(t * 0.55, t * 0.22));
    float rx = vnoise((p + vec2(e, 0.0)) * 0.85 + vec2(t * 0.55, t * 0.22));
    float rz = vnoise((p + vec2(0.0, e)) * 0.85 + vec2(t * 0.55, t * 0.22));
    vec3 n = normalize(vec3(
      (((h0 - hx) / e) * 0.30 + (r0 - rx) * 0.9) * uWave,
      1.0,
      (((h0 - hz) / e) * 0.30 + (r0 - rz) * 0.9) * uWave
    ));

    vec3 V = normalize(cameraPosition - vWorld);
    vec3 L = normalize(vec3(0.42, 0.74, 0.34));

    // profundidade: raso junto à margem, cor cheia no fundo
    float depth = clamp((vWorld.x - uShore) / 42.0, 0.0, 1.0);
    vec3 base = mix(uShallow, uMid, smoothstep(0.0, 0.22, depth));
    base = mix(base, uDeep, smoothstep(0.35, 1.0, depth));

    // reflexo do céu nas faces inclinadas
    float fres = pow(1.0 - clamp(dot(n, V), 0.0, 1.0), 3.0);
    base = mix(base, uSky, fres * 0.38);

    // brilho do sol (ou da lua, à noite)
    vec3 H = normalize(L + V);
    float spec = pow(max(dot(n, H), 0.0), 46.0);
    vec3 glint = mix(vec3(1.0, 0.95, 0.82), vec3(0.66, 0.78, 1.0), uNight);
    base += glint * spec * mix(2.0, 1.6, uNight);

    // cristas dos vagalhões ficam mais claras que as depressões
    base *= 1.0 + smoothstep(0.08, 0.42, h0) * 0.12;

    // franja de espuma na arrebentação (fininha e quebrada pelo ruído)
    float shoreLine = uShore + sin(p.y * 0.055 + t * 0.7) * 1.8
                      + (vnoise(p * 0.06) - 0.5) * 3.0;
    float band = 1.0 - clamp(abs(vWorld.x - shoreLine) / 1.7, 0.0, 1.0);
    float grain = vnoise(p * 1.25 + vec2(t * 0.9, -t * 0.35));
    float foam = smoothstep(0.30, 0.85, band) * smoothstep(0.28, 0.72, grain);

    // linhas de espuma que correm para a margem
    float surfWave = sin((vWorld.x - uShore) * 0.55 + t * 2.4) * 0.5 + 0.5;
    float surf = pow(surfWave, 8.0)
               * (1.0 - smoothstep(2.0, 26.0, vWorld.x - uShore)) * 0.6;

    // cristas claras em alto-mar
    float crest = smoothstep(0.62, 0.95, h0) * 0.22;

    float white = clamp(foam + surf * (1.0 - uNight * 0.4) + crest, 0.0, 0.85) * uFoamAmt;
    base = mix(base, uFoam, white);
    base *= mix(1.0, 0.30, uNight);
    // luzes da orla refletidas na água rasa
    base += vec3(0.16, 0.12, 0.07) * uNight * (1.0 - smoothstep(0.0, 0.3, depth));

    float d = length(cameraPosition - vWorld);
    base = mix(base, uFogColor, smoothstep(uFogNear, uFogFar, d));

    gl_FragColor = vec4(base, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

interface SurfaceOpts {
  width: number;
  depth: number;
  x: number;
  z: number;
  y: number;
  shallow: number;
  mid: number;
  deep: number;
  sky: number;
  /** x da linha d'água de referência (raso → fundo) */
  shore: number;
  /** 0 = sem espuma (rio calmo), 1 = arrebentação do mar */
  foam: number;
  /** intensidade das ondulações */
  wave: number;
}

interface Surface {
  mesh: THREE.Mesh;
  uniforms: Record<string, THREE.IUniform>;
}

function makeSurface(o: SurfaceOpts): Surface {
  const uniforms: Record<string, THREE.IUniform> = {
    uTime: { value: 0 },
    uNight: { value: 0 },
    uShallow: { value: new THREE.Color(o.shallow) },
    uMid: { value: new THREE.Color(o.mid) },
    uDeep: { value: new THREE.Color(o.deep) },
    uSky: { value: new THREE.Color(o.sky) },
    uFoam: { value: new THREE.Color(0xf6fcff) },
    uFogColor: { value: new THREE.Color(0xbfd8e4) },
    uFogNear: { value: 420 },
    uFogFar: { value: 1150 },
    uShore: { value: o.shore },
    uFoamAmt: { value: o.foam },
    uWave: { value: o.wave },
  };

  const geo = new THREE.PlaneGeometry(o.width, o.depth, 1, 1).rotateX(-Math.PI / 2);
  geo.translate(o.x, o.y, o.z);

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERT,
    fragmentShader: FRAG,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.matrixAutoUpdate = false;
  return { mesh, uniforms };
}

export interface WaterResult {
  group: THREE.Group;
  /** `night` 0..1; `fogColor` é a cor do nevoeiro do céu, para o horizonte casar */
  update(dt: number, night: number, fogColor: THREE.Color): void;
}

export function buildWater(): WaterResult {
  const group = new THREE.Group();
  group.name = 'agua';

  // mar: bem maior que o mapa, para a borda do plano ficar dentro do nevoeiro
  const sea = makeSurface({
    width: 1300, depth: 1800, x: 800, z: 20, y: 0,
    shallow: 0x74dcd2, mid: 0x2c9fb4, deep: 0x124f7a, sky: 0xc6e2ec,
    shore: 158.5, foam: 1, wave: 1,
  });
  sea.mesh.name = 'mar';

  // rio Capibaribe (ao lado do Centro Tecnológico): corrente esverdeada e calma
  const river = makeSurface({
    width: 438, depth: 88, x: -68.5, z: -186, y: 0.62,
    shallow: 0x86d2bf, mid: 0x4a9a97, deep: 0x256a72, sky: 0xc3dfe2,
    shore: -520, foam: 0.12, wave: 0.45,
  });
  river.mesh.name = 'rio';

  group.add(sea.mesh, river.mesh);

  const surfaces = [sea, river];

  return {
    group,
    update(dt: number, night: number, fogColor: THREE.Color) {
      const n = THREE.MathUtils.clamp(night, 0, 1);
      for (const s of surfaces) {
        s.uniforms.uTime.value += dt;
        s.uniforms.uNight.value = n;
        (s.uniforms.uFogColor.value as THREE.Color).copy(fogColor);
      }
    },
  };
}
