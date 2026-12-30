/* State of Devil Lake: draws every chart from the files in data/. */
(async () => {
  const $ = id => document.getElementById(id);
  const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const C = { teal: css('--teal'), dark: css('--dark'), soft: css('--soft'), rule: css('--rule'), paper: css('--paper'),
              spring: css('--spring'), summer: css('--summer'), fall: css('--fall') };
  const FILES = ['meta.json', 'devil_yearly.json', 'devil_readings.json', 'shield_lakes.json', 'peer_lakes.json', 'nearby_lakes.geojson',
                 'sites.geojson', 'lake_outline.geojson', 'bathymetry.geojson'];
  let meta, yearly, readings, shield, peers, nearbyGeo, sitesGeo, outline, depths;
  try {
    [meta, yearly, readings, shield, peers, nearbyGeo, sitesGeo, outline, depths] = await Promise.all(FILES.map(async f => {
      const r = await fetch('data/' + f);
      if (!r.ok) throw new Error(f + ' ' + r.status);
      return r.json();
    }));
  } catch (e) {
    console.error(e);
    $('error').hidden = false;
    return;
  }

  const P = meta.parameters;
  const CHEMISTRY = ['total_phosphorus', 'chloride', 'calcium', 'sulphate'];
  const ALL = ['secchi_depth', ...CHEMISTRY];
  const STEP = 2018;
  const fmt = d3.format('.1f');
  const withUnit = (v, p) => `${fmt(v)} ${P[p].unit}`;
  const escape = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const title = s => s.toLowerCase().replace(/(^|[\s(])\p{L}/gu, c => c.toUpperCase());
  readings.forEach(r => { r.when = new Date(r.date + 'T12:00:00'); r.year = +r.date.slice(0, 4); r.month = +r.date.slice(5, 7); });
  const series = p => yearly.filter(d => d.parameter === p);
  const siteName = new Map(sitesGeo.features.map(f => [f.properties.site_id, f.properties.name]));

  function mannKendall(values) {
    const n = values.length;
    let s = 0;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) s += Math.sign(values[j] - values[i]);
    const ties = d3.sum(d3.rollup(values, v => v.length, v => v).values(), t => t * (t - 1) * (2 * t + 5));
    const z = s === 0 ? 0 : (s - Math.sign(s)) / Math.sqrt((n * (n - 1) * (2 * n + 5) - ties) / 18);
    // Two-sided normal tail (Zelen and Severo approximation).
    const x = Math.abs(z), t = 1 / (1 + 0.2316419 * x);
    const tail = Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI) *
      t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
    return { s, p: Math.min(1, 2 * tail) };
  }
  const pText = p => p < 0.001 ? 'p < 0.001' : `p = ${p.toFixed(p < 0.1 ? 3 : 2)}`;

  function table(el, columns, rows) {
    el.innerHTML = `<table><thead><tr>${columns.map(c => `<th scope="col">${escape(c[0])}</th>`).join('')}</tr></thead><tbody>${
      rows.map(r => `<tr>${columns.map(c => `<td>${escape(c[1](r) ?? '–')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  }
  const plot = (el, options) => {
    const width = Math.floor(el.clientWidth);
    if (width) el.replaceChildren(Plot.plot({ width, style: { background: 'transparent', fontSize: '13px', color: C.soft }, ...options }));
  };
  const drawings = [];
  const draw = fn => { drawings.push(fn); fn(); };
  const yearAxis = { label: null, tickFormat: 'd', nice: false };

  /* Lake contours behind the header and the closing section. Decorative. */
  {
    const squash = Math.cos(44.58 * Math.PI / 180);
    const flat = c => typeof c[0] === 'number' ? [c[0] * squash, c[1]] : c.map(flat);
    const planar = f => ({ type: f.geometry.type, coordinates: flat(f.geometry.coordinates) });
    const lake = planar(outline.features[0]);
    const path = d3.geoPath(d3.geoIdentity().reflectY(true).fitExtent([[4, 4], [996, 596]], lake));
    const deepest = d3.max(depths.features, f => f.properties.depth_m);
    const byDepth = d3.sort(depths.features, f => f.properties.depth_m);
    const lines = byDepth.map(f => {
      const t = f.properties.depth_m / deepest;
      return `<path class="line" d="${path(planar(f))}" style="--t:${t.toFixed(2)}"/>`;
    }).join('');
    document.querySelectorAll('.contours').forEach(el => {
      el.innerHTML = `<svg viewBox="0 0 1000 600"><path class="shore" d="${path(lake)}"/>${lines}</svg>`;
    });
  }

  /* Tiles */
  const shieldRank = p => shield.find(d => d.parameter === p && d.station_id === meta.station_id)?.percentile;
  const verdict = {
    secchi_depth: v => v > 4 ? 'High clarity (over 4 m)' : v > 2 ? 'Moderate clarity (2 to 4 m)' : 'Low clarity (under 2 m)',
    total_phosphorus: v => v < 10 ? 'Low nutrients (under 10)' : v <= 20 ? 'Moderate nutrients (10 to 20)' : 'Above Ontario\'s objective of 20',
    chloride: v => v < 120 ? 'Far below Canada\'s guideline of 120' : 'Above Canada\'s guideline of 120',
    calcium: v => v > 1.5 ? 'Plenty for aquatic life (over 1.5)' : 'Low enough to harm Daphnia',
    sulphate: () => `Over the full record, higher than ${Math.round(shieldRank('sulphate'))}% of Shield lakes`,
  };
  $('tiles').innerHTML = ALL.map(p => {
    const d = series(p).at(-1);
    return `<div class="tile"><h3>${P[p].label}</h3><div class="value">${fmt(d.mean)} <small>${P[p].unit}</small></div><p>${verdict[p](d.mean)}. ${d.year} average.</p></div>`;
  }).join('');

  /* The Lake Partner report's results beside ours. Figures from the report, July 13, 2026. */
  const REPORT = {
    secchi_depth: { mean: 6.4, rank: 94, trend: 'Falling' }, total_phosphorus: { mean: 7.9, rank: 44, trend: 'No clear trend' },
    chloride: { mean: 3.7, rank: 62, trend: 'Falling' }, calcium: { mean: 22.4, rank: 87, trend: 'No clear trend' },
    sulphate: { mean: 5.4, rank: 88, trend: 'Falling' },
  };
  const trendOf = p => {
    const t = mannKendall(series(p).map(d => d.mean));
    return t.p >= 0.05 ? 'No clear trend' : t.s < 0 ? 'Falling' : 'Rising';
  };
  $('report-table').innerHTML = `<table class="report-table"><thead>
    <tr><th rowspan="2" scope="col">Measurement</th><th colspan="2" scope="colgroup">Average</th><th colspan="2" scope="colgroup">Shield lakes below</th><th colspan="2" scope="colgroup">Trend</th></tr>
    <tr>${'<th scope="col">Report</th><th scope="col">This page</th>'.repeat(3)}</tr></thead><tbody>${ALL.map(p => {
      const r = REPORT[p], us = shield.find(d => d.parameter === p && d.station_id === meta.station_id);
      return `<tr><th scope="row">${P[p].label}</th><td>${withUnit(r.mean, p)}</td><td>${withUnit(us.mean, p)}</td><td>${r.rank}%</td><td>${Math.round(us.percentile)}%</td><td>${r.trend}</td><td>${trendOf(p)}</td></tr>`;
    }).join('')}</tbody></table>`;

  /* Clarity */
  const clear = series('secchi_depth');
  const eras = [clear.filter(d => d.year < STEP), clear.filter(d => d.year >= STEP)].map(d => ({
    from: d[0].year, to: d.at(-1).year, mean: d3.mean(d, x => x.mean) }));
  $('clarity-text').textContent = `It averaged about ${withUnit(eras[0].mean, 'secchi_depth')} until ${eras[0].to}, then fell to about ${withUnit(eras[1].mean, 'secchi_depth')} and stayed there. That's still clear water. Over the full record, Devil Lake is clearer than ${Math.round(shieldRank('secchi_depth'))}% of Shield lakes.`;
  $('clarity-key').innerHTML = `<span><i class="dot" style="background:${C.teal}"></i>Yearly average</span><span><i class="dot" style="background:${C.rule}"></i>Single reading</span><span><i class="bar" style="background:${C.dark}"></i>Average before and since ${STEP}</span>`;
  const summerReadings = readings.filter(r => r.parameter === 'secchi_depth' && r.used && r.year >= clear[0].year && r.month >= 6 && r.month <= 9);
  draw(() => plot($('clarity-chart'), {
    height: 400, marginLeft: 44, marginTop: 28, marginRight: 24,
    x: yearAxis, y: { reverse: true, domain: [0, 9], label: 'Depth where the disk disappears (m)', labelArrow: 'none', grid: true },
    ariaLabel: 'Yearly average water clarity, 1997 to 2025',
    marks: [
      Plot.dot(summerReadings, { x: 'year', y: 'value', r: 2.2, fill: C.rule }),
      Plot.ruleX([STEP - 0.5], { y1: 0, y2: 7.9, stroke: C.soft, strokeDasharray: '3 4' }),
      Plot.text([STEP - 0.5], { x: d => d, y: () => 0.5, text: () => 'Drop in 2018', textAnchor: 'end', dx: -8, fill: C.soft, fontSize: 13 }),
      Plot.ruleY(eras, { y: 'mean', x1: 'from', x2: 'to', stroke: C.dark, strokeWidth: 1.5, strokeOpacity: 0.6 }),
      Plot.dot(clear, { x: 'year', y: 'mean', r: 5, fill: C.teal, stroke: C.paper, strokeWidth: 1.5 }),
      Plot.text(eras, { x: d => (d.from + d.to) / 2, y: () => 8.5, text: (d, i) => i ? `${fmt(d.mean)} m since ${STEP}` : `${fmt(d.mean)} m, ${d.from}–${d.to}`, fill: C.dark, fontWeight: 600, fontSize: 14 }),
      Plot.tip(clear, Plot.pointerX({ x: 'year', y: 'mean', title: d => `${d.year}\n${withUnit(d.mean, 'secchi_depth')} average\n${d.n} reading${d.n > 1 ? 's' : ''}, ${d.n_sites} site${d.n_sites > 1 ? 's' : ''}` })),
    ],
  }));
  table($('clarity-table'), [['Year', d => d.year], ['Average (m)', d => d.mean.toFixed(2)], ['Readings', d => d.n], ['Sites', d => d.n_sites]], clear);

  /* Chemistry trends */
  const yMax = { total_phosphorus: 24, chloride: 6, calcium: 30, sulphate: 8 };
  const shownLevels = { total_phosphorus: P.total_phosphorus.levels };
  const SO_WHAT = {
    total_phosphorus: "This is plant food. Too much and you get algae, then less oxygen in the deep water. It's been just over 10 since 2022, after years nearer 8. That may partly be which sites and months were sampled. It's also the number shoreline owners can do the most about.",
    chloride: "When this climbs in a lake, road salt is the usual reason. Levels here are low and falling. Tiny animals like Daphnia, which eat algae and feed small fish, can be hurt from about 5 mg/L in soft water, well before Canada's guideline of 120.",
    calcium: "Daphnia need calcium to build their shells, and some Shield lakes are running low. Devil Lake has plenty. The catch is that mussels need calcium for their shells too.",
    sulphate: "Acid rain loaded Ontario's lakes with this for decades, so falling is good news. It's a sign that cutting air pollution worked.",
  };
  for (const p of CHEMISTRY) {
    const d = series(p), t = mannKendall(d.map(x => x.mean)), result = trendOf(p);
    const cell = document.createElement('div');
    cell.className = 'cell';
    cell.innerHTML = `<h3>${P[p].label}</h3><p>${result} since ${d[0].year} (${pText(t.p)})</p><div class="chart"></div><p class="so"><strong>So what?</strong> ${SO_WHAT[p]}</p><details><summary>Show the numbers</summary><div class="table"></div></details>`;
    $('trend-charts').append(cell);
    draw(() => plot(cell.querySelector('.chart'), {
      height: 240, marginLeft: 36, marginTop: 24, marginRight: 16, x: { ...yearAxis, ticks: 6 },
      y: { domain: [0, yMax[p]], label: P[p].unit, labelArrow: 'none', grid: true, ticks: 5 },
      ariaLabel: `${P[p].label} by year`,
      marks: [
        Plot.ruleY(shownLevels[p] ?? [], { y: 'value', stroke: C.soft, strokeWidth: 1.5 }),
        Plot.text(shownLevels[p] ?? [], { y: 'value', x: () => 2013, text: 'label', dy: -9, fill: C.soft }),
        Plot.line(d, { x: 'year', y: 'mean', stroke: C.teal, strokeWidth: 2 }),
        Plot.dot(d, { x: 'year', y: 'mean', r: 4, fill: C.teal, stroke: C.paper, strokeWidth: 1.5 }),
        Plot.tip(d, Plot.pointerX({ x: 'year', y: 'mean', title: x => `${x.year}\n${withUnit(x.mean, p)} average\n${x.n} sample${x.n > 1 ? 's' : ''}, ${x.n_sites} site${x.n_sites > 1 ? 's' : ''}` })),
      ],
    }));
    table(cell.querySelector('.table'), [['Year', x => x.year], [`Average (${P[p].unit})`, x => x.mean.toFixed(2)], ['Samples', x => x.n], ['Sites', x => x.n_sites]], d);
  }

  /* 1974 survey (Ontario Ministry of the Environment) beside the Lake Partner record */
  const SURVEY_1974 = { secchi_depth: 5.5, total_phosphorus: 15, chloride: 1.8, sulphate: 10 };
  const lastYear = d3.max(yearly, d => d.year);
  $('then-table').innerHTML = `<table><thead><tr><th scope="col">Measurement</th><th scope="col">1974</th><th scope="col">Volunteer record, average</th><th scope="col">${lastYear}</th></tr></thead><tbody>${
    Object.entries(SURVEY_1974).map(([p, v]) => {
      const all = shield.find(d => d.parameter === p && d.station_id === meta.station_id), now = series(p).at(-1);
      return `<tr><th scope="row">${P[p].label}</th><td>${v} ${P[p].unit}</td><td>${withUnit(all.mean, p)}</td><td>${withUnit(now.mean, p)}</td></tr>`;
    }).join('')}<tr><th scope="row">Oxygen near the bottom, late September</th><td>5% of saturation</td><td>Not measured</td><td>Not measured</td></tr></tbody></table>`;

  /* Shield lakes */
  const bins = { secchi_depth: [0, 12, 0.5], total_phosphorus: [0, 40, 2], chloride: [0, 40, 2], calcium: [0, 60, 3], sulphate: [0, 20, 1] };
  for (const p of ALL) {
    const lakes = shield.filter(d => d.parameter === p), us = lakes.find(d => d.station_id === meta.station_id);
    const [lo, hi, step] = bins[p], beyond = lakes.filter(d => d.mean >= hi).length;
    const counts = d3.range(lo, hi, step).map(a => ({ a, b: a + step, n: lakes.filter(d => d.mean >= a && d.mean < a + step).length }));
    const top = d3.max(counts, d => d.n);
    const word = p === 'secchi_depth' ? 'Clearer than' : 'Higher than';
    const cell = document.createElement('div');
    cell.className = 'cell';
    cell.innerHTML = `<h3>${P[p].label}</h3><p>${word} ${Math.round(us.percentile)}% of ${lakes.length.toLocaleString('en-CA')} lakes.${beyond ? ` ${beyond} lake${beyond > 1 ? 's' : ''} above ${hi} not drawn.` : ''}</p><div class="chart"></div>`;
    $('shield-charts').append(cell);
    draw(() => plot(cell.querySelector('.chart'), {
      height: 210, marginLeft: 36, marginTop: 30, marginBottom: 38, marginRight: 12,
      x: { domain: [lo, hi], label: P[p].unit, labelAnchor: 'center', labelArrow: 'none', ticks: 6 },
      y: { domain: [0, top * 1.05], label: 'Lakes', labelArrow: 'none', ticks: 4, grid: true },
      ariaLabel: `Shield lakes by average ${P[p].label.toLowerCase()}`,
      marks: [
        Plot.rectY(counts, { x1: 'a', x2: 'b', y: 'n', fill: C.teal, fillOpacity: 0.55, insetLeft: 1, insetRight: 1 }),
        Plot.ruleX([us.mean], { stroke: C.dark, strokeWidth: 2.5 }),
        Plot.text([us], { x: 'mean', y: () => top * 1.05, text: () => `Devil Lake ${fmt(us.mean)}`, dy: -9, fill: C.dark, fontWeight: 600, textAnchor: us.mean > hi * 0.6 ? 'end' : us.mean < hi * 0.25 ? 'start' : 'middle' }),
        Plot.tip(counts, Plot.pointerX({ x: d => (d.a + d.b) / 2, y: 'n', title: d => `${d.a} to ${d.b} ${P[p].unit}\n${d.n} lakes` })),
      ],
    }));
  }

  /* Buttons that switch the measurement shown */
  function switcher(el, choices, start, onChange) {
    el.innerHTML = choices.map(p => `<button type="button" data-p="${p}" aria-pressed="${p === start}">${P[p].label}</button>`).join('');
    el.addEventListener('click', e => {
      const p = e.target.dataset?.p;
      if (!p) return;
      el.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.p === p));
      onChange(p);
    });
  }

  /* Nearby lakes */
  let nearbyP = 'secchi_depth';
  const nearby = nearbyGeo.features.map(f => f.properties).filter(d => d.km <= 25);
  const count = d => ({ secchi_depth: d.n_clarity, total_phosphorus: d.n_phosphorus })[nearbyP];
  function drawNearby() {
    const p = nearbyP, order = p === 'secchi_depth' ? d3.descending : d3.ascending;
    const rows = nearby.filter(d => d[p] != null).sort((a, b) => order(a[p], b[p]) || a.km - b.km)
      .map((d, i) => ({ ...d, id: String(d.station_id), name: d.lake === 'UNNAMED LAKE' ? `Unnamed (${d.station_id})` : title(d.lake), us: d.station_id === meta.station_id, i }));
    const names = new Map(rows.map(d => [d.id, d.name]));
    plot($('nearby-chart'), {
      height: rows.length * 19 + 50, marginLeft: 176, marginTop: 34, marginRight: 44, marginBottom: 8,
      x: { domain: [0, d3.max(rows, d => d[p]) * 1.04], axis: 'top', label: null, grid: true, tickFormat: d => `${d} ${P[p].unit}`, ticks: $('nearby-chart').clientWidth < 600 ? 3 : 7 },
      y: { domain: rows.map(d => d.id), label: null, axis: null },
      r: { type: 'identity' },
      ariaLabel: `${P[p].label} at lakes within 25 km`,
      marks: [
        Plot.ruleY(rows, { y: 'id', x1: 0, x2: p, stroke: d => d.us ? C.dark : C.rule, strokeWidth: d => d.us ? 2.5 : 1.5 }),
        Plot.dot(rows, { y: 'id', x: p, r: d => d.us ? 6 : 4.5, fill: d => d.us ? C.dark : C.teal, stroke: C.paper, strokeWidth: 1.5 }),
        Plot.text(rows.filter(d => !d.us), { y: 'id', x: 0, text: 'name', textAnchor: 'end', dx: -8, fill: C.soft }),
        Plot.text(rows.filter(d => d.us), { y: 'id', x: 0, text: 'name', textAnchor: 'end', dx: -8, fill: C.dark, fontWeight: 700 }),
        Plot.text(rows.filter(d => d.us), { y: 'id', x: p, text: d => fmt(d[p]), textAnchor: 'start', dx: 11, fill: C.dark, fontWeight: 700 }),
        Plot.tip(rows, Plot.pointerY({ y: 'id', x: p, title: d => `${names.get(d.id)}\n${withUnit(d[p], p)}\n${d.us ? '' : fmt(d.km) + ' km away'}${count(d) ? `\n${count(d)} reading${count(d) > 1 ? 's' : ''}` : ''}` })),
      ],
    });
    table($('nearby-table'), [['Lake', d => d.name], ['Distance (km)', d => fmt(d.km)], ...ALL.map(q => [`${P[q].label} (${P[q].unit})`, d => d[q]?.toFixed(1)])], rows);
  }
  switcher($('nearby-controls'), ALL, nearbyP, p => { nearbyP = p; drawNearby(); });
  draw(drawNearby);

  /* Devil, Buck and Wolfe: one line per site, so a change of sites can't pass for a trend */
  let peerP = 'secchi_depth';
  const peerTop = { secchi_depth: 10, total_phosphorus: 28, chloride: 10, calcium: 32, sulphate: 10 };
  const waters = new Map(['Devil Lake', 'Wolfe Lake', 'Buck Lake, north bay', 'Buck Lake, south bay'].map(name => {
    const cell = document.createElement('div');
    cell.className = 'cell';
    cell.innerHTML = `<h3>${name}</h3><p></p><div class="chart"></div>`;
    $('peer-charts').append(cell);
    return [name, cell];
  }));
  function drawPeers() {
    const p = peerP, rows = peers.filter(d => d.parameter === p), clarity = p === 'secchi_depth';
    for (const [name, cell] of waters) {
      // Two or more missing years break the line.
      const last = new Map(), d = rows.filter(r => r.water === name).map(r => {
        const prev = last.get(r.site), part = prev && r.year - prev.year <= 2 ? prev.part : (prev?.part ?? 0) + 1;
        last.set(r.site, { year: r.year, part });
        return { ...r, z: `${r.site}/${part}` };
      });
      const recent = d.filter(r => r.year >= 2021);
      cell.querySelector('p').textContent = `Averaged ${withUnit(d3.sum(recent, r => r.mean * r.n) / d3.sum(recent, r => r.n), p)} in 2021–25`;
      plot(cell.querySelector('.chart'), {
        height: 236, marginLeft: 28, marginTop: 30, marginRight: 12, x: { ...yearAxis, domain: d3.extent(rows, r => r.year), ticks: 4 },
        y: { domain: [0, peerTop[p]], reverse: clarity, clamp: true, label: P[p].unit, labelArrow: 'none', grid: true, ticks: 5 },
        ariaLabel: `${P[p].label} at each site in ${name}, by year`,
        marks: [
          clarity ? Plot.ruleX([STEP], { stroke: C.soft, strokeDasharray: '3 4' }) : null,
          Plot.line(d, { x: 'year', y: 'mean', z: 'z', stroke: C.teal, strokeWidth: 1.5, strokeOpacity: 0.6 }),
          Plot.dot(d, { x: 'year', y: 'mean', r: 3, fill: C.teal, stroke: C.paper, strokeWidth: 0.75 }),
          Plot.tip(d, Plot.pointer({ x: 'year', y: 'mean', title: r => `Site ${r.site}, ${r.year}\n${withUnit(r.mean, p)} average\n${r.n} reading${r.n > 1 ? 's' : ''}` })),
        ],
      });
    }
    $('peer-caption').textContent = `Each line is one sampling site, averaged by year.${clarity ? ' June to September readings. The dashed line marks 2018.' : ''}`;
    table($('peer-table'), [['Water', r => r.water], ['Site', r => r.site], ['Year', r => r.year], [`Average (${P[p].unit})`, r => r.mean.toFixed(2)], ['Readings', r => r.n]], rows);
  }
  switcher($('peer-controls'), ALL, peerP, p => { peerP = p; drawPeers(); });
  draw(drawPeers);

  /* Site charts */
  const seasonOf = m => m >= 4 && m <= 6 ? 'April–June' : m >= 7 && m <= 9 ? 'July–September' : 'October–December';
  const SEASONS = [['April–June', C.spring, 'circle'], ['July–September', C.summer, 'diamond'], ['October–December', C.fall, 'square']];
  $('season-key').innerHTML = SEASONS.map(([s, c, k]) => `<span><svg width="13" height="13" viewBox="-7 -7 14 14" aria-hidden="true"><path fill="${c}" d="${d3.symbol(k === 'circle' ? d3.symbolCircle : k === 'diamond' ? d3.symbolDiamond : d3.symbolSquare, 80)()}"/></svg>${s}</span>`).join('');
  let siteP = 'secchi_depth', chosen = null;
  const cells = new Map([...siteName].map(([id, name]) => {
    const cell = document.createElement('div');
    cell.className = 'cell site-cell';
    cell.innerHTML = `<h3>${id}. ${escape(name)}</h3><p></p><div class="chart"></div>`;
    $('site-charts').append(cell);
    return [id, cell];
  }));
  const siteTop = { secchi_depth: 10, total_phosphorus: 28, chloride: 6, calcium: 30, sulphate: 8 };
  function drawSites() {
    const p = siteP, rows = readings.filter(r => r.parameter === p), used = rows.filter(r => r.used);
    const extent = d3.extent(used, d => d.when), top = siteTop[p];
    for (const [id, cell] of cells) {
      const d = used.filter(r => r.site === id);
      cell.querySelector('p').textContent = d.length ? `${d.length} reading${d.length > 1 ? 's' : ''}, ${d[0].year}${d.at(-1).year > d[0].year ? '–' + d.at(-1).year : ''}` : 'No readings';
      plot(cell.querySelector('.chart'), {
        height: 180, marginLeft: 28, marginTop: 20, marginRight: 12, x: { type: 'time', domain: extent, label: null, ticks: 4 },
        y: { domain: [0, top], reverse: p === 'secchi_depth', clamp: true, label: P[p].unit, labelArrow: 'none', grid: true, ticks: 4 },
        symbol: { domain: SEASONS.map(s => s[0]), range: SEASONS.map(s => s[2]) },
        color: { domain: SEASONS.map(s => s[0]), range: SEASONS.map(s => s[1]) },
        ariaLabel: `${P[p].label} at ${siteName.get(id)}`,
        marks: [
          Plot.dot(d, { x: 'when', y: 'value', r: 3.2, fill: r => seasonOf(r.month), symbol: r => seasonOf(r.month) }),
          Plot.tip(d, Plot.pointer({ x: 'when', y: 'value', title: r => `${r.when.toLocaleDateString('en-CA', { year: 'numeric', month: 'short', day: 'numeric' })}\n${withUnit(r.value, p)}` })),
        ],
      });
    }
    const out = rows.filter(r => !r.used);
    $('site-note').textContent = (out.length ? `Not drawn: ${out.map(r => `${siteName.get(r.site)} ${fmt(r.value)} (${r.year}, ${r.excluded_because})`).join('; ')}.` : '')
      + (p === 'total_phosphorus' ? ' Buce Bay, Hays Bay and McCarthy Bay are now sampled in July to September and the others in May, so compare like seasons.' : '');
    table($('site-table'), [['Date', r => r.date], ['Site', r => siteName.get(r.site)], [`${P[p].label} (${P[p].unit})`, r => fmt(r.value)], ['Used', r => r.used ? 'Yes' : `No: ${r.excluded_because}`]], rows);
  }
  switcher($('site-controls'), ALL, siteP, p => { siteP = p; drawSites(); });
  draw(drawSites);
  function choose(id) {
    chosen = id;
    for (const [k, cell] of cells) cell.classList.toggle('chosen', k === chosen);
  }

  /* Map */
  try {
    const ring = outline.features[0].geometry.coordinates[0];
    const [w, e] = d3.extent(ring, c => c[0]), [s, n] = d3.extent(ring, c => c[1]);
    const map = new maplibregl.Map({
      container: 'map', bounds: [[w, s], [e, n]], fitBoundsOptions: { padding: 24 }, cooperativeGestures: true,
      maxBounds: [[w - 0.08, s - 0.06], [e + 0.08, n + 0.06]],
      attributionControl: { customAttribution: 'Lake outline and depths: Ontario GeoHub' },
      style: { version: 8, sources: { lake: { type: 'geojson', data: outline }, depth: { type: 'geojson', data: depths } }, layers: [
        { id: 'land', type: 'background', paint: { 'background-color': css('--paper2') } },
        { id: 'water', type: 'fill', source: 'lake', paint: { 'fill-color': '#d3e6ec' } },
        { id: 'depth', type: 'line', source: 'depth', paint: { 'line-width': 1, 'line-color': ['interpolate', ['linear'], ['get', 'depth_m'], 0, '#8fbfd0', 45, '#123f5a'] } },
        { id: 'shore', type: 'line', source: 'lake', paint: { 'line-color': '#3f5a66', 'line-width': 1.2 } },
      ] },
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }));
    map.addControl(new maplibregl.ScaleControl());
    const LABEL_LEFT = new Set([4, 7, 8]); // clear of neighbouring labels and the zoom buttons
    for (const f of sitesGeo.features) {
      const d = f.properties, unsure = d.coordinate_status === 'suspect';
      const el = document.createElement('button');
      el.type = 'button';
      const left = LABEL_LEFT.has(d.site_id);
      el.className = 'pin' + (unsure ? ' unsure' : '') + (left ? ' left' : '');
      el.innerHTML = `<i></i><span>${d.site_id}<span class="long">. ${escape(d.name)}</span></span>`;
      el.setAttribute('aria-label', `Site ${d.site_id}, ${d.name}`);
      const popup = new maplibregl.Popup({ offset: 14, maxWidth: '300px' }).setHTML(
        `<h3>${escape(d.name)}</h3>${unsure ? '<div>Position unconfirmed</div>' : ''}<div>Sampled ${d.first_sample_year}–${d.last_sample_year}</div><table>${
          ALL.filter(p => d.latest[p]).map(p => `<tr><td>${P[p].label}</td><td>${withUnit(d.latest[p].mean, p)}</td><td>${d.latest[p].year}</td></tr>`).join('')}</table>`);
      popup.on('open', () => choose(d.site_id));
      // The dot, not the label, sits on the coordinate.
      new maplibregl.Marker({ element: el, anchor: left ? 'right' : 'left', offset: [left ? 13 : -13, 0] }).setLngLat(f.geometry.coordinates).setPopup(popup).addTo(map);
    }
  } catch (err) {
    console.error(err);
    $('map').innerHTML = '<p style="padding:20px">The map couldn\'t be drawn in this browser. The site charts below still work.</p>';
  }

  /* Methods */
  const dropped = readings.filter(r => !r.used);
  const worst = d3.greatest(dropped.filter(r => r.parameter === 'total_phosphorus'), r => r.value);
  $('excluded-text').textContent = `${dropped.length} of ${readings.length.toLocaleString('en-CA')} Devil Lake readings were left out of the averages. The program flagged them, or they were far from the site's usual level. The most extreme was ${withUnit(worst.value, worst.parameter)} of phosphorus at ${siteName.get(worst.site)} in ${worst.year}. Each one is listed under the site charts.`;
  $('freshness').innerHTML = `<strong>Data through ${+meta.lpp_release}.</strong> The province posts new readings once a year. The next update is expected in summer ${+meta.lpp_release + 2}.`;
  $('updated').textContent = `Lake Partner Program ${meta.lpp_release} release. Data exported ${meta.exported}.`;

  let last = innerWidth, timer;
  addEventListener('resize', () => {
    if (innerWidth === last) return;
    last = innerWidth;
    clearTimeout(timer);
    timer = setTimeout(() => drawings.forEach(f => f()), 150);
  });
  document.documentElement.dataset.ready = 'true';
})();
