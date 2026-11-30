import * as THREE from 'three';
import { clamp } from './heightmap';

export type CamPreset = 'iso' | 'street' | 'tour';

const TOUR_AIM = new THREE.Vector3();

/**
 * Controlador orbital próprio (sem dependências): rotação, zoom, pan,
 * presets isométrico/rua e um passeio guiado em terceira pessoa.
 */
export class CameraRig {
  target = new THREE.Vector3(-20, 6, 10);
  private targetGoal = this.target.clone();
  private azimuth = 0.72;
  private azimuthGoal = 0.72;
  private polar = 0.92;
  private polarGoal = 0.92;
  private distance = 400;
  private distanceGoal = 400;

  preset: CamPreset = 'iso';
  private tourPath: THREE.CatmullRomCurve3;
  private tourT = 0;
  private tourSpeed = 9;

  private dragging: 0 | 1 | 2 = 0;
  private lastX = 0;
  private lastY = 0;
  private keys = new Set<string>();

  constructor(private camera: THREE.PerspectiveCamera, private dom: HTMLElement) {
    this.tourPath = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(-108, 9, -120),
        new THREE.Vector3(-30, 8, -116),
        new THREE.Vector3(60, 7, -110),
        new THREE.Vector3(112, 6, -40),
        new THREE.Vector3(110, 5, 40),
        new THREE.Vector3(60, 7, 96),
        new THREE.Vector3(-30, 8, 100),
        new THREE.Vector3(-120, 9, 92),
        new THREE.Vector3(-140, 10, 10),
        new THREE.Vector3(-130, 10, -70),
      ],
      true,
      'catmullrom',
      0.4,
    );

    dom.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement) return;
      this.keys.add(e.key.toLowerCase());
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
  }

  private onDown = (e: PointerEvent) => {
    this.dragging = e.button === 0 && !e.shiftKey ? 1 : 2;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.dom.setPointerCapture?.(e.pointerId);
    if (this.preset === 'tour') {
      this.preset = 'iso';
      this.onPresetChange?.('iso');
    }
  };

  private onMove = (e: PointerEvent) => {
    if (!this.dragging) return;
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    if (this.dragging === 1) {
      this.azimuthGoal -= dx * 0.0055;
      this.polarGoal = clamp(this.polarGoal - dy * 0.0045, 0.16, 1.44);
    } else {
      this.panPixels(dx, dy);
    }
  };

  private onUp = () => {
    this.dragging = 0;
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.distanceGoal = clamp(this.distanceGoal * (1 + Math.sign(e.deltaY) * 0.09), 42, 760);
  };

  private panPixels(dx: number, dy: number) {
    const speed = this.distanceGoal * 0.0016;
    const cos = Math.cos(this.azimuthGoal);
    const sin = Math.sin(this.azimuthGoal);
    this.targetGoal.x -= (dx * cos + dy * sin) * speed;
    this.targetGoal.z -= (-dx * sin + dy * cos) * speed;
    this.clampTarget();
  }

  private clampTarget() {
    this.targetGoal.x = clamp(this.targetGoal.x, -300, 320);
    this.targetGoal.z = clamp(this.targetGoal.z, -240, 320);
  }

  onPresetChange?: (p: CamPreset) => void;

  setPreset(p: CamPreset) {
    this.preset = p;
    if (p === 'iso') {
      this.azimuthGoal = 0.72;
      this.polarGoal = 0.92;
      this.distanceGoal = 400;
      this.targetGoal.set(-20, 8, 10);
    } else if (p === 'street') {
      this.polarGoal = 1.36;
      this.distanceGoal = 96;
      this.targetGoal.set(-20, 8, 10);
    } else if (p === 'tour') {
      this.tourT = 0;
      this.polarGoal = 1.28;
    }
    this.onPresetChange?.(p);
  }

  focus(x: number, z: number, dist = 90) {
    this.targetGoal.set(x, 8, z);
    this.distanceGoal = dist;
  }

  update(dt: number) {
    const k = 1 - Math.pow(0.0015, dt);

    if (this.preset === 'tour') {
      this.tourT = (this.tourT + (this.tourSpeed * dt) / this.tourPath.getLength()) % 1;
      const p = this.tourPath.getPointAt(this.tourT);
      const ahead = this.tourPath.getPointAt((this.tourT + 0.012) % 1);
      this.targetGoal.copy(p);
      this.target.lerp(TOUR_AIM.set(p.x, p.y + 4, p.z), k);
      this.azimuthGoal = Math.atan2(ahead.x - p.x, ahead.z - p.z) + Math.PI;
      this.distanceGoal = 44;
      this.polarGoal = 1.24;
    } else {
      // teclado
      const move = 90 * dt;
      const f = this.keys.has('w') || this.keys.has('arrowup') ? 1 : 0;
      const b = this.keys.has('s') || this.keys.has('arrowdown') ? 1 : 0;
      const l = this.keys.has('a') || this.keys.has('arrowleft') ? 1 : 0;
      const r = this.keys.has('d') || this.keys.has('arrowright') ? 1 : 0;
      const cos = Math.cos(this.azimuthGoal);
      const sin = Math.sin(this.azimuthGoal);
      if (f || b || l || r) {
        const dz = (f - b) * move;
        const dx = (r - l) * move;
        this.targetGoal.x += dx * cos + dz * sin;
        this.targetGoal.z += -dx * sin + dz * cos;
        this.clampTarget();
      }
      if (this.keys.has('q')) this.azimuthGoal += dt * 0.9;
      if (this.keys.has('e')) this.azimuthGoal -= dt * 0.9;
      if (this.keys.has('+') || this.keys.has('=')) this.distanceGoal = clamp(this.distanceGoal - 60 * dt, 42, 760);
      if (this.keys.has('-')) this.distanceGoal = clamp(this.distanceGoal + 60 * dt, 42, 760);
    }

    this.azimuth += (this.azimuthGoal - this.azimuth) * k;
    this.polar += (this.polarGoal - this.polar) * k;
    this.distance += (this.distanceGoal - this.distance) * k;
    this.target.lerp(this.targetGoal, k);

    const sp = Math.sin(this.polar);
    const cp = Math.cos(this.polar);
    const pos = this.camera.position;
    pos.set(
      this.target.x + this.distance * sp * Math.sin(this.azimuth),
      this.target.y + this.distance * cp,
      this.target.z + this.distance * sp * Math.cos(this.azimuth),
    );
    // nunca abaixo do relevo
    const groundY = 2;
    if (pos.y < groundY) pos.y = groundY;

    this.camera.lookAt(this.target);
  }
}
