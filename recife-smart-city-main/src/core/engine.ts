import * as THREE from 'three';
import { CameraRig } from './cameraRig';

/** Renderizador, cena, céu dinâmico e laço principal. */
export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly rig: CameraRig;
  readonly sun: THREE.DirectionalLight;
  readonly hemi: THREE.HemisphereLight;
  /** 0 = dia claro, 1 = noite fechada (usado para acender as luzes da cidade) */
  nightLevel = 0;
  private skyMat: THREE.ShaderMaterial;
  private clock = new THREE.Clock();
  private elapsed = 0;

  onFrame: (dt: number, t: number) => void = () => {};

  constructor(private canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene.fog = new THREE.Fog(0xbfd8e4, 520, 1500);

    this.camera = new THREE.PerspectiveCamera(46, 1, 0.5, 2600);
    this.camera.position.set(240, 210, 300);

    this.rig = new CameraRig(this.camera, canvas);

    /* céu */
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        top: { value: new THREE.Color(0x2f7fc4) },
        bottom: { value: new THREE.Color(0xd8ecf3) },
        offset: { value: 20 },
        exponent: { value: 0.75 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorld;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorld = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 top; uniform vec3 bottom; uniform float offset; uniform float exponent;
        varying vec3 vWorld;
        void main() {
          float h = normalize(vWorld + vec3(0.0, offset, 0.0)).y;
          float k = pow(max(h, 0.0), exponent);
          gl_FragColor = vec4(mix(bottom, top, k), 1.0);
        }
      `,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1800, 32, 16), this.skyMat);
    sky.frustumCulled = false;
    this.scene.add(sky);

    /* luzes */
    this.hemi = new THREE.HemisphereLight(0xdcefff, 0x6a6350, 0.85);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight(0xfff2d8, 2.1);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera as THREE.OrthographicCamera;
    sc.left = -260;
    sc.right = 260;
    sc.top = 260;
    sc.bottom = -260;
    sc.near = 1;
    sc.far = 900;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.6;
    this.scene.add(this.sun);
    this.sun.target.position.set(-20, 0, 10);
    this.scene.add(this.sun.target);

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Atualiza o céu e a posição do sol para a hora simulada (0..24). */
  setTimeOfDay(hour: number) {
    const a = ((hour - 6) / 12) * Math.PI;
    const elev = Math.sin(a);
    const day = THREE.MathUtils.clamp(elev * 1.6 + 0.22, 0, 1);

    const az = (hour / 24) * Math.PI * 2 - 0.9;
    const el = Math.max(elev, -0.25) * 1.15;
    const dir = new THREE.Vector3(
      Math.cos(az) * Math.cos(el),
      Math.sin(el),
      Math.sin(az) * Math.cos(el),
    ).normalize();
    this.sun.position.copy(dir).multiplyScalar(420).add(new THREE.Vector3(-20, 0, 10));
    // noite: 0 perto do pôr do sol, 1 quando o sol já está abaixo do horizonte
    this.nightLevel = THREE.MathUtils.clamp((0.22 - elev) * 5, 0, 1);

    // à noite o sol vira luar (azulado e fraco), para a cidade não ficar preta
    this.sun.intensity = 0.3 + 1.9 * day * day;
    this.sun.color.setHex(day > 0.55 ? 0xfff4e0 : day > 0.12 ? 0xffd0a0 : 0x9db4dd);

    this.hemi.intensity = 0.3 + 0.64 * day;
    this.hemi.color.setHex(day > 0.5 ? 0xdcefff : 0x4a5b7e);
    this.hemi.groundColor.setHex(day > 0.5 ? 0x6a6350 : 0x1c2331);

    const topDay = new THREE.Color(0x3c8fd0);
    const botDay = new THREE.Color(0xdcecf2);
    const topNight = new THREE.Color(0x081426);
    const botNight = new THREE.Color(0x1b2b40);
    const dusk = new THREE.Color(0xf0a06a);

    const topC = topNight.clone().lerp(topDay, day);
    const botC = botNight.clone().lerp(botDay, day);
    // tom alaranjado no amanhecer/entardecer
    const duskW = Math.max(0, 1 - Math.abs(elev) * 3.2) * 0.55;
    botC.lerp(dusk, duskW);

    this.skyMat.uniforms.top.value.copy(topC);
    this.skyMat.uniforms.bottom.value.copy(botC);
    (this.scene.fog as THREE.Fog).color.copy(botC).lerp(topC, 0.25);
    this.renderer.setClearColor(botC);
  }

  start() {
    this.renderer.setAnimationLoop(() => this.tick());
  }

  private tick() {
    const raw = this.clock.getDelta();
    const dt = Math.min(raw, 0.06);
    this.elapsed += dt;
    this.onFrame(dt, this.elapsed);
    this.renderer.render(this.scene, this.camera);
  }
}
