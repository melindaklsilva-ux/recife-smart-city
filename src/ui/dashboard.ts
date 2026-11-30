import type { CitySimulation } from '../sim/simulation';

type Snap = ReturnType<CitySimulation['snapshot']>;

const nf = (v: number, d = 0) =>
  v.toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });

function line(vals: number[], w: number, h: number, close = false, fixedMax = 0) {
  if (vals.length < 2) return '';
  const max = fixedMax > 0 ? fixedMax : Math.max(...vals, 0.0001) * 1.12;
  const sx = w / (vals.length - 1);
  const pts = vals.map((v, i) => {
    const y = h - Math.min(1, Math.max(0, v / max)) * h;
    return `${i === 0 ? 'M' : 'L'}${(i * sx).toFixed(1)},${y.toFixed(1)}`;
  });
  if (close) return `${pts.join(' ')} L${w},${h} L0,${h} Z`;
  return pts.join(' ');
}

export function createDashboard() {
  const el = document.createElement('section');
  el.className = 'dashboard';
  el.innerHTML = `
    <div class="dash-head">
      <h2>Monitoramento integrado</h2>
      <span class="tag">dados simulados</span>
    </div>
    <div class="dash-body">
      <div class="kpis" id="kpis"></div>

      <div class="sect">
        <h3>Balanço energético</h3>
        <div class="spark">
          <svg viewBox="0 0 380 54" preserveAspectRatio="none" id="chart-energy"></svg>
          <div class="cap"><span>hidráulica × recalque</span><span id="cap-energy">kW</span></div>
        </div>
        <div class="spark">
          <svg viewBox="0 0 380 54" preserveAspectRatio="none" id="chart-solar"></svg>
          <div class="cap"><span>geração fotovoltaica</span><span id="cap-solar">kW</span></div>
        </div>
        <div class="mini" id="energy-mini"></div>
      </div>

      <div class="sect">
        <h3>Sistema hídrico</h3>
        <div class="mini" id="water-mini"></div>
        <div class="spark">
          <svg viewBox="0 0 380 54" preserveAspectRatio="none" id="chart-water"></svg>
          <div class="cap"><span>demanda urbana × reúso</span><span id="cap-water">L/s</span></div>
        </div>
      </div>

      <div class="sect">
        <h3>Reservatórios</h3>
        <div class="bars" id="tanks"></div>
      </div>

      <div class="sect">
        <h3>Microturbinas</h3>
        <table class="tbl" id="turbines">
          <thead><tr><th>ID</th><th>Vazão</th><th>Queda</th><th>kW</th><th>kWh</th></tr></thead>
          <tbody></tbody>
        </table>
      </div>

      <div class="sect">
        <h3>Bombeamento</h3>
        <table class="tbl" id="pumps">
          <thead><tr><th>Estação</th><th>Vazão</th><th>AMT</th><th>kW</th><th>kWh</th></tr></thead>
          <tbody></tbody>
        </table>
      </div>

      <div class="sect">
        <h3>Estufa hidropônica · 7.140 m²</h3>
        <div class="mini" id="green"></div>
      </div>

      <div class="sect">
        <h3>Cidade</h3>
        <div class="mini" id="city"></div>
      </div>

      <p class="footnote">
        Indicadores calculados pelo solver hidráulico (Hazen-Williams, balanço de massa e
        energia). Volumes, produção agrícola e qualidade do ar são valores simulados,
        coerentes com as variáveis do modelo — não são medições reais.
      </p>
    </div>
  `;

  const q = (sel: string) => el.querySelector(sel) as HTMLElement;
  const kpis = q('#kpis');
  const energyMini = q('#energy-mini');
  const waterMini = q('#water-mini');
  const tanks = q('#tanks');
  const turbBody = q('#turbines tbody');
  const pumpBody = q('#pumps tbody');
  const green = q('#green');
  const city = q('#city');
  const chEnergy = q('#chart-energy');
  const chSolar = q('#chart-solar');
  const chWater = q('#chart-water');
  const capEnergy = q('#cap-energy');
  const capSolar = q('#cap-solar');
  const capWater = q('#cap-water');

  function update(s: Snap) {
    const e = s.energy;
    const p = s.potable;

    const balanceClass = e.netWaterKW >= 0 ? 'good' : 'warn';
    kpis.innerHTML = `
      <div class="kpi">
        <div class="lbl">Hidráulica</div>
        <div class="val">${nf(e.hydroKW, 1)}<u>kW</u></div>
        <div class="sub">${nf(e.hydroKWh, 0)} kWh acumulados</div>
      </div>
      <div class="kpi">
        <div class="lbl">Solar</div>
        <div class="val" style="color:#f0b64f">${nf(e.solarKW, 0)}<u>kW</u></div>
        <div class="sub">${nf(e.pvKwp, 0)} kWp · irr. ${nf(e.irradiance * 100, 0)}%</div>
      </div>
      <div class="kpi">
        <div class="lbl">Bombeamento</div>
        <div class="val" style="color:#e4634f">${nf(e.pumpKW, 1)}<u>kW</u></div>
        <div class="sub">${nf(e.pumpKWh, 0)} kWh consumidos</div>
      </div>
      <div class="kpi ${balanceClass}">
        <div class="lbl">Saldo do sistema</div>
        <div class="val">${e.netWaterKW >= 0 ? '+' : ''}${nf(e.netWaterKW, 1)}<u>kW</u></div>
        <div class="sub">cobre ${nf(e.coveragePct, 0)}% do recalque</div>
      </div>
    `;

    energyMini.innerHTML = `
      <div><span>Renovável na matriz</span><b>${nf(e.renewableShare, 1)}%</b></div>
      <div><span>Carga da cidade</span><b>${nf(e.cityLoadMW, 2)} MW</b></div>
      <div><span>Solar acumulada</span><b>${nf(e.solarKWh, 0)} kWh</b></div>
      <div><span>Saldo hídrico líq.</span><b>${e.netWaterKW >= 0 ? '+' : ''}${nf(e.netWaterKW, 1)} kW</b></div>
    `;

    // cada gráfico tem escala própria (hidro ~10 kW contra solar ~250 kW)
    const hMax = Math.max(10, ...s.history.hydro, ...s.history.pump) * 1.15;
    const sMax = Math.max(10, ...s.history.solar) * 1.15;
    const wMax = Math.max(10, ...s.history.demand, ...s.history.reuse) * 1.15;
    chEnergy.innerHTML = `
      <path d="${line(s.history.hydro, 380, 54, true, hMax)}" fill="rgba(63,216,196,0.13)" stroke="none"/>
      <path d="${line(s.history.hydro, 380, 54, false, hMax)}" fill="none" stroke="#3fd8c4" stroke-width="1.6"/>
      <path d="${line(s.history.pump, 380, 54, true, hMax)}" fill="rgba(228,99,79,0.10)" stroke="none"/>
      <path d="${line(s.history.pump, 380, 54, false, hMax)}" fill="none" stroke="#e4634f" stroke-width="1.2" stroke-dasharray="3 3"/>
    `;
    capEnergy.textContent = `0–${nf(hMax, 0)} kW`;
    chSolar.innerHTML = `
      <path d="${line(s.history.solar, 380, 54, true, sMax)}" fill="rgba(240,182,79,0.15)" stroke="none"/>
      <path d="${line(s.history.solar, 380, 54, false, sMax)}" fill="none" stroke="#f0b64f" stroke-width="1.4"/>
    `;
    capSolar.textContent = `0–${nf(sMax, 0)} kW`;

    waterMini.innerHTML = `
      <div><span>Captação</span><b>${nf(p.producedLps, 1)} L/s</b></div>
      <div><span>Consumo urbano</span><b>${nf(p.consumedLps, 1)} L/s</b></div>
      <div><span>Pressão mín.</span><b style="color:${p.minPressure < 12 ? '#f0b64f' : '#4fd88a'}">${nf(p.minPressure, 1)} m c.a.</b></div>
      <div><span>Pressão máx.</span><b>${nf(p.maxPressure, 1)} m c.a.</b></div>
      <div><span>Esgoto coletado</span><b>${nf(p.sewageLps, 1)} L/s</b></div>
      <div><span>Drenagem pluvial</span><b>${nf(p.stormLps, 1)} L/s</b></div>
      <div><span>Água tratada</span><b>${nf(p.treatedTotalM3, 0)} m³</b></div>
      <div><span>Água de reúso</span><b>${nf(p.reusedTotalM3, 0)} m³</b></div>
      <div><span>Chuva captada</span><b>${nf(p.rainCapturedM3, 0)} m³</b></div>
      <div><span>Extravasado</span><b>${nf(p.rainOverflowM3, 0)} m³</b></div>
    `;

    chWater.innerHTML = `
      <path d="${line(s.history.demand, 380, 54, true, wMax)}" fill="rgba(108,200,255,0.12)" stroke="none"/>
      <path d="${line(s.history.demand, 380, 54, false, wMax)}" fill="none" stroke="#6cc8ff" stroke-width="1.4"/>
      <path d="${line(s.history.reuse, 380, 54, false, wMax)}" fill="none" stroke="#2fae7e" stroke-width="1.3"/>
    `;
    capWater.textContent = `0–${nf(wMax, 0)} L/s`;

    const tk = p.tanks;
    const rows: [string, number, number, number, string][] = [
      ['REL-01 bruta', tk.alto.level, tk.alto.vol, tk.alto.cap, '#5b9bd5'],
      ['REL-02 potável', tk.pot.level, tk.pot.vol, tk.pot.cap, '#2f6fd0'],
      ['REL-03 reúso', tk.reuso.level, tk.reuso.vol, tk.reuso.cap, '#2fae7e'],
      ['RP-01 pluvial', tk.pluvAlto.level, tk.pluvAlto.vol, tk.pluvAlto.cap, '#35b8d8'],
      ['RP-02 pluvial', tk.pluvBaixo.level, tk.pluvBaixo.vol, tk.pluvBaixo.cap, '#35b8d8'],
    ];
    tanks.innerHTML = rows.map(([name, lvl, vol, cap, color]) => `
      <div class="bar">
        <span class="nm">${name}</span>
        <span class="track"><span class="fill" style="width:${Math.round(Math.min(1, lvl) * 100)}%;background:${color}"></span></span>
        <span class="v">${nf(vol, 0)}/${nf(cap, 0)}</span>
      </div>
    `).join('');

    turbBody.innerHTML = s.turbines.map((t) => `
      <tr class="${t.active ? '' : 'off'}">
        <td>${t.id}</td>
        <td>${nf(t.flowLps, 1)} L/s</td>
        <td>${nf(t.headM, 1)} m</td>
        <td>${nf(t.powerKW, 2)}</td>
        <td>${nf(t.energyKWh, 1)}</td>
      </tr>
    `).join('');

    pumpBody.innerHTML = s.pumps.map((p2) => `
      <tr class="${p2.on ? '' : 'off'}">
        <td>${p2.id}</td>
        <td>${nf(p2.flowLps, 1)} L/s</td>
        <td>${nf(p2.headM, 1)} m</td>
        <td>${nf(p2.powerKW, 2)}</td>
        <td>${nf(p2.energyKWh, 0)}</td>
      </tr>
    `).join('');

    const g = s.greenhouse;
    green.innerHTML = `
      <div><span>Água de reúso</span><b>${nf(g.waterLps, 1)} L/s</b></div>
      <div><span>Consumo diário</span><b>${nf(g.waterM3Day, 0)} m³/dia</b></div>
      <div><span>Produção</span><b>${nf(g.productionKgDay, 0)} kg/dia</b></div>
      <div><span>Produtividade</span><b>${nf(g.productionKgm2Day, 2)} kg/m²·dia</b></div>
      <div><span>pH</span><b>${nf(g.ph, 2)}</b></div>
      <div><span>Condutividade</span><b>${nf(g.ec, 2)} dS/m</b></div>
      <div><span>Temperatura</span><b>${nf(g.tempC, 1)} °C</b></div>
      <div><span>Umidade</span><b>${nf(g.humidity, 0)}%</b></div>
      <div><span>Atendimento hídrico</span><b>${nf(g.servedPct, 0)}%</b></div>
      <div><span>Iluminação</span><b>${nf(g.lightPct, 0)}%</b></div>
    `;

    const c = s.city;
    city.innerHTML = `
      <div><span>População</span><b>${nf(c.population, 0)}</b></div>
      <div><span>Qualidade do ar</span><b style="color:${c.aqi > 80 ? '#f0b64f' : '#4fd88a'}">AQI ${c.aqi}</b></div>
      <div><span>Viagens/dia</span><b>${nf(c.tripsDay, 0)}</b></div>
      <div><span>Área verde/hab.</span><b>${nf(c.greenAreaPerCap, 1)} m²</b></div>
      <div><span>Pedestres</span><b>${c.agents.pedestrians}</b></div>
      <div><span>Ciclistas</span><b>${c.agents.cyclists}</b></div>
      <div><span>Bondes</span><b>${c.agents.trams}</b></div>
      <div><span>A pé / bike / bonde</span><b>${c.modal.walk}/${c.modal.bike}/${c.modal.tram}%</b></div>
    `;
  }

  return { el, update };
}
