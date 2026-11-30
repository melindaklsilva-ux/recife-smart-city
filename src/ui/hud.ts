import { DISTRICTS } from '../city/layout';
import { TURBINES, NET_META, type NetKind } from '../city/waterNetwork';
import type { CamPreset } from '../core/cameraRig';
import type { CitySimulation } from '../sim/simulation';
import { createDashboard } from './dashboard';

export type Mode = 'city' | 'infra' | 'monitor';
export type LayerKey = 'hidraulica' | 'energia' | 'mobilidade' | 'urbana';

type Snap = ReturnType<CitySimulation['snapshot']>;

export interface HudHooks {
  onMode(m: Mode): void;
  onLayer(k: LayerKey, on: boolean): void;
  onNet(n: NetKind, on: boolean): void;
  onRain(v: number): void;
  onSpeed(v: number): void;
  onHour(h: number): void;
  onPreset(p: CamPreset): void;
  onTurbine(id: string): void;
}

const NET_SHORT: Record<NetKind, string> = {
  potavel: 'Potável',
  bruta: 'Bruta',
  esgoto: 'Esgoto',
  pluvial: 'Pluvial',
  reuso: 'Reúso',
};

export class Hud {
  private root: HTMLElement;
  private timeEl!: HTMLElement;
  private dateEl!: HTMLElement;
  private labelLayer!: HTMLElement;
  private markerLayer!: HTMLElement;
  private inspector!: HTMLElement;
  private dash: ReturnType<typeof createDashboard>;
  private presetBtns: Partial<Record<CamPreset, HTMLElement>> = {};
  private markerEls: Record<string, HTMLElement> = {};
  private inspectorFields: Record<string, HTMLElement> = {};
  private inspectorTitle!: HTMLElement;
  private inspectorSite!: HTMLElement;
  private inspectorNote!: HTMLElement;
  private labelEls: HTMLElement[] = [];
  private lastTurbine: string | null = null;

  constructor(private hooks: HudHooks) {
    this.root = document.getElementById('app')!;
    this.build();
    this.dash = createDashboard();
    this.root.appendChild(this.dash.el);
  }

  private el<K extends keyof HTMLElementTagNameMap>(
    tag: K, cls?: string, html?: string, parent?: HTMLElement,
  ): HTMLElementTagNameMap[K] {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html != null) e.innerHTML = html;
    (parent ?? this.root).appendChild(e);
    return e;
  }

  private build() {
    /* ---------------- topo ---------------- */
    const top = this.el('header', 'topbar');
    const brand = this.el('div', 'brand', '', top);
    this.el('div', 'mark', '◈', brand);
    const bt = this.el('div', '', '', brand);
    this.el('h1', '', 'RECIFE <span>SMART CITY</span>', bt);
    this.el('p', '', 'Rede hidráulica urbana · microgeração', bt);

    const modes = this.el('nav', 'modes', '', top);
    const defs: [Mode, string][] = [
      ['city', 'Cidade'],
      ['infra', 'Infraestrutura'],
      ['monitor', 'Monitoramento'],
    ];
    for (const [m, label] of defs) {
      const b = this.el('button', m === 'city' ? 'active' : '', label, modes);
      b.dataset.mode = m;
      b.onclick = () => this.hooks.onMode(m);
    }

    const clock = this.el('div', 'clock', '', top);
    this.timeEl = this.el('div', 'time', '08:00', clock);
    this.dateEl = this.el('div', 'date', 'Dia 1', clock);

    /* ---------------- painel direito ---------------- */
    const panel = this.el('aside', 'panel right');

    this.el('h2', '', 'Camadas', panel);
    const layers: [LayerKey, string, boolean][] = [
      ['hidraulica', 'Rede hidráulica', true],
      ['energia', 'Energia (solar)', true],
      ['mobilidade', 'Mobilidade', true],
      ['urbana', 'Infraestrutura urbana', true],
    ];
    for (const [k, label, on] of layers) {
      this.switchRow(panel, label, on, (v) => this.hooks.onLayer(k, v));
    }

    const netBox = this.el('div', 'btnrow', '', panel);
    (Object.keys(NET_META) as NetKind[]).forEach((n) => {
      const c = this.el('button', 'chip on', NET_SHORT[n], netBox);
      c.style.color = NET_META[n].css;
      c.style.borderColor = `${NET_META[n].css}66`;
      c.dataset.on = '1';
      c.onclick = () => {
        const now = c.dataset.on === '1';
        c.dataset.on = now ? '0' : '1';
        c.classList.toggle('on', !now);
        c.style.color = now ? '#5a6d76' : NET_META[n].css;
        this.hooks.onNet(n, !now);
      };
    });

    this.el('div', 'divider', '', panel);
    this.el('h2', '', 'Simulação', panel);

    const hourRow = this.el('div', 'field', '', panel);
    const hr = this.el('div', 'row', '<span>Hora do dia</span><b>08:00</b>', hourRow);
    const hourOut = hr.querySelector('b') as HTMLElement;
    const hourInput = this.el('input', '', '', hourRow) as HTMLInputElement;
    hourInput.type = 'range';
    hourInput.min = '0';
    hourInput.max = '24';
    hourInput.step = '0.1';
    hourInput.value = '8';
    hourInput.oninput = () => {
      const v = parseFloat(hourInput.value);
      hourOut.textContent = fmtHour(v);
      hourInput.style.setProperty('--p', `${(v / 24) * 100}%`);
      this.hooks.onHour(v);
    };

    const rainRow = this.el('div', 'field', '', panel);
    const rr = this.el('div', 'row', '<span>Chuva</span><b>0%</b>', rainRow);
    const rainOut = rr.querySelector('b') as HTMLElement;
    const rainInput = this.el('input', '', '', rainRow) as HTMLInputElement;
    rainInput.type = 'range';
    rainInput.min = '0';
    rainInput.max = '100';
    rainInput.value = '0';
    rainInput.oninput = () => {
      const v = parseFloat(rainInput.value);
      rainOut.textContent = `${v.toFixed(0)}%`;
      rainInput.style.setProperty('--p', `${v}%`);
      this.hooks.onRain(v / 100);
    };

    const speedRow = this.el('div', 'field', '', panel);
    this.el('div', 'row', '<span>Velocidade</span>', speedRow);
    const speeds = this.el('div', 'btnrow', '', speedRow);
    const speedList: [number, string][] = [[0, 'Pausa'], [1, 'x1'], [2, 'x2'], [4, 'x4']];
    speedList.forEach(([v, label], i) => {
      const c = this.el('button', `chip${i === 1 ? ' on' : ''}`, label, speeds);
      c.onclick = () => {
        speeds.querySelectorAll('.chip').forEach((x) => x.classList.remove('on'));
        c.classList.add('on');
        this.hooks.onSpeed(v);
      };
    });

    const camRow = this.el('div', 'field', '', panel);
    this.el('div', 'row', '<span>Câmera</span>', camRow);
    const cams = this.el('div', 'btnrow', '', camRow);
    const camList: [CamPreset, string][] = [
      ['iso', 'Isométrica'], ['street', 'Rua'], ['tour', 'Passeio'],
    ];
    for (const [p, label] of camList) {
      const c = this.el('button', 'chip', label, cams);
      c.onclick = () => {
        this.syncPreset(p);
        this.hooks.onPreset(p);
      };
      this.presetBtns[p] = c;
    }
    this.syncPreset('iso');

    /* ---------------- legenda ---------------- */
    const legend = this.el('div', 'legend');
    this.el('div', 'item', '<b style="color:#d9f1f5;font-weight:600">Redes separadas</b>', legend).style.marginBottom = '3px';
    (['potavel', 'bruta', 'esgoto', 'pluvial', 'reuso'] as NetKind[]).forEach((n) => {
      const it = this.el('div', 'item', `<i class="swatch" style="background:${NET_META[n].css}"></i><span>${NET_META[n].label}</span>`, legend);
      it.title = NET_META[n].quality;
    });

    this.el(
      'div', 'hint',
      '<kbd>arrastar</kbd> orbitar · <kbd>scroll</kbd> zoom · <kbd>W A S D</kbd> mover · <kbd>Q</kbd><kbd>E</kbd> girar · <kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> modos',
      this.root,
    );

    this.labelLayer = this.el('div', 'labels');
    this.markerLayer = this.el('div', 'labels');
    for (const d of DISTRICTS) {
      const l = this.el('div', 'label', `${d.name}<small>${d.sub}</small>`, this.labelLayer);
      l.style.willChange = 'transform';
      this.labelEls.push(l);
    }
    for (const t of TURBINES) {
      const m = this.el('div', 'marker', t.id, this.markerLayer);
      m.onclick = () => this.hooks.onTurbine(t.id);
      m.title = t.name;
      this.markerEls[t.id] = m;
    }

    this.buildInspector();
    const loader = this.el('div', 'loader', 'construindo recife…');
    setTimeout(() => loader.classList.add('hide'), 60);
    setTimeout(() => loader.remove(), 1200);
  }

  private switchRow(parent: HTMLElement, label: string, on: boolean, cb: (v: boolean) => void) {
    const wrap = document.createElement('label');
    wrap.className = 'switch';
    wrap.innerHTML = `<span>${label}</span><input type="checkbox"${on ? ' checked' : ''}><i class="dot"></i>`;
    parent.appendChild(wrap);
    const input = wrap.querySelector('input') as HTMLInputElement;
    input.onchange = () => cb(input.checked);
  }

  /** Mantém o chip de câmera coerente quando o passeio é interrompido pelo mouse. */
  syncPreset(p: CamPreset) {
    for (const [k, b] of Object.entries(this.presetBtns)) b?.classList.toggle('on', k === p);
  }

  setMode(m: Mode) {
    document.body.classList.toggle('monitor', m === 'monitor');
    this.root.querySelectorAll('.modes button').forEach((b) => {
      b.classList.toggle('active', (b as HTMLElement).dataset.mode === m);
    });
    if (m === 'monitor') this.inspector.classList.remove('show');
  }

  /** Construído uma vez; a atualização só troca os textos. */
  private buildInspector() {
    this.inspector = this.el('div', 'inspector');
    this.inspector.innerHTML = `
      <button class="close">×</button>
      <h3></h3>
      <div class="site"></div>
      <div class="stat"><span>Vazão</span><b data-f="flow"></b></div>
      <div class="stat"><span>Queda aproveitada</span><b data-f="head"></b></div>
      <div class="stat"><span>Pressão a montante</span><b data-f="pin"></b></div>
      <div class="stat"><span>Pressão a jusante</span><b data-f="pout"></b></div>
      <div class="stat"><span>Queda disponível</span><b data-f="avail"></b></div>
      <div class="stat"><span>Potência</span><b data-f="power"></b></div>
      <div class="stat"><span>Rendimento</span><b data-f="eta"></b></div>
      <div class="stat"><span>Energia acumulada</span><b data-f="energy"></b></div>
      <div class="note"></div>`;
    this.inspector.querySelectorAll<HTMLElement>('[data-f]').forEach((b) => {
      this.inspectorFields[b.dataset.f as string] = b;
    });
    this.inspectorTitle = this.inspector.querySelector('h3')!;
    this.inspectorSite = this.inspector.querySelector<HTMLElement>('.site')!;
    this.inspectorNote = this.inspector.querySelector<HTMLElement>('.note')!;
    this.inspector.querySelector<HTMLElement>('.close')!.onclick = () => {
      this.inspector.classList.remove('show');
      this.lastTurbine = null;
    };
  }

  showTurbine(tel: Snap['turbines'][number]) {
    this.lastTurbine = tel.id;
    const on = tel.active;
    this.inspectorTitle.textContent = tel.name;
    this.inspectorSite.textContent =
      `${on ? 'em operação' : 'sem vazão suficiente'} · ${tel.maxExtract.toFixed(0)} m de queda máx.`;
    const f = this.inspectorFields;
    f.flow.textContent = `${tel.flowLps.toFixed(1)} L/s`;
    f.head.textContent = `${tel.headM.toFixed(2)} m`;
    f.pin.textContent = `${(tel.pInKPa / 9.81).toFixed(1)} m c.a.`;
    f.pout.textContent = `${(tel.pOutKPa / 9.81).toFixed(1)} m c.a.`;
    f.avail.textContent = `${tel.availableM.toFixed(1)} m`;
    f.power.textContent = `${tel.powerKW.toFixed(2)} kW`;
    f.power.style.color = on ? '#4fd88a' : '#8fa9b3';
    f.eta.textContent = `${tel.efficiency.toFixed(0)}%`;
    f.energy.textContent = `${tel.energyKWh.toFixed(1)} kWh`;
    this.inspectorNote.textContent = tel.note;
    this.inspector.classList.add('show');
  }

  refreshTurbine(snap: Snap) {
    if (!this.lastTurbine) return;
    const tel = snap.turbines.find((t) => t.id === this.lastTurbine);
    if (tel) this.showTurbine(tel);
  }

  update(
    snap: Snap,
    project: (x: number, y: number, z: number) => { x: number; y: number; ok: boolean },
  ) {
    this.timeEl.textContent = fmtHour(snap.hour);
    this.dateEl.textContent = `Dia ${snap.day}${snap.rain > 0.15 ? ' · chuva' : ''}`;
    this.dash.update(snap);

    for (let i = 0; i < DISTRICTS.length; i++) {
      const d = DISTRICTS[i];
      const p = project(d.x, (d.y ?? 0) + 26, d.z);
      const el = this.labelEls[i];
      el.style.left = `${p.x}px`;
      el.style.top = `${p.y}px`;
      el.style.opacity = p.ok ? '1' : '0';
    }
    for (const t of snap.turbines) {
      const el = this.markerEls[t.id];
      if (!el) continue;
      const p = project(t.x, 12, t.z);
      el.style.left = `${p.x}px`;
      el.style.top = `${p.y}px`;
      el.style.display = p.ok ? 'grid' : 'none';
      el.classList.toggle('idle', !t.active);
    }
  }
}

function fmtHour(h: number) {
  const hh = Math.floor(h) % 24;
  const mm = Math.floor((h - Math.floor(h)) * 60);
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
