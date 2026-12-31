/**
 * FIRE Forecast page. Carried over from the Toolkit for Liquid Budget extension
 * (fire-ui.js) without the Goals page or the parts that lived inside Liquid
 * Budget's own pages. The math is in lib/fire-math.js, unchanged. The Monte Carlo
 * page (monte.js) works on the same plan, so it shares this page's data,
 * assumptions, charts and form fields through LBWFireKit at the bottom.
 */
(() => {
  'use strict';
  const M = globalThis.LBTFire;
  const { DEFAULTS, isLiability, buildModel } = M;
  const { el, esc, clamp, money, compact, pct, MONTHS, dateAfterMonths, fmtMonthDate, yrs, yrsMos, debounce } = M.util;

  // ───────────────────────────── charts (inline SVG) ─────────────────────────────
  const CH = ['hsl(var(--chart-1))', 'hsl(var(--chart-2))', 'hsl(var(--chart-3))', 'hsl(var(--chart-4))', 'hsl(var(--chart-5))', 'hsl(var(--primary))', 'hsl(var(--chart-6))', 'hsl(var(--muted-foreground))'];
  const CAT = ['hsl(var(--chart-1))', 'hsl(var(--chart-4))', 'hsl(var(--chart-3))', 'hsl(var(--chart-2))', 'hsl(var(--chart-5))', 'hsl(var(--warning))', 'hsl(var(--chart-3) / .5)', 'hsl(var(--chart-1) / .45)'];
  const svgEl = (tag, attrs, children) => {
    const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) if (v !== null && v !== undefined) n.setAttribute(k, v);
    if (children) for (const c of [].concat(children)) if (c) n.append(c);
    return n;
  };
  const niceTicks = (max, count = 5) => {
    if (!(max > 0)) return [0, 1];
    const raw = max / count, p = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map(x => x * p).find(x => x >= raw) || p * 10;
    const ticks = []; for (let v = 0; v <= max + 1e-9; v += step) ticks.push(v);
    if (ticks[ticks.length - 1] < max) ticks.push(ticks[ticks.length - 1] + step);
    return ticks;
  };

  /** Line chart: series = [{name,color,values:[y...],dash,area,width}], x labels by index. */
  function lineChart(container, cfg) {
    container.innerHTML = '';
    const W = Math.max(320, container.clientWidth || 800), H = cfg.height || 300;
    const P = { l: 54, r: 16, t: 14, b: 30 };
    const n = cfg.n;
    const allY = [...cfg.series.map(s => s.values), ...(cfg.fan || []).map(f => f.hi)].flat().filter(v => isFinite(v));
    const ymax = Math.max(1, ...allY, ...(cfg.markers || []).map(m => m.y || 0));
    const ticks = niceTicks(cfg.yMax || ymax * 1.04);
    const ymaxT = ticks[ticks.length - 1];
    const x = i => P.l + (W - P.l - P.r) * (n <= 1 ? 0 : i / (n - 1));
    const y = v => P.t + (H - P.t - P.b) * (1 - v / ymaxT);
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H });
    const grid = svgEl('g', { class: 'lbr-grid' }), axis = svgEl('g', { class: 'lbr-axis' });
    for (const tv of ticks) {
      grid.append(svgEl('line', { x1: P.l, x2: W - P.r, y1: y(tv), y2: y(tv) }));
      axis.append(svgEl('text', { x: P.l - 8, y: y(tv) + 4, 'text-anchor': 'end' }, document.createTextNode(cfg.yFmt(tv))));
    }
    svg.append(grid, axis);
    const xl = svgEl('g', { class: 'lbr-axis' });
    const cands = []; for (let i = 0; i < n; i++) if (cfg.xLabel(i)) cands.push(i);
    const step = Math.max(1, Math.ceil(cands.length / Math.max(1, Math.floor((W - P.l - P.r) / 60))));
    cands.forEach((i, k) => { if (k % step === 0) xl.append(svgEl('text', { x: x(i), y: H - 10, 'text-anchor': 'middle' }, document.createTextNode(cfg.xLabel(i)))); });
    svg.append(xl);
    if (cfg.bands) for (const b of cfg.bands) svg.append(svgEl('rect', { x: x(b.from), y: P.t, width: Math.max(0, x(b.to) - x(b.from)), height: H - P.t - P.b, fill: b.color, opacity: b.opacity || .08 }));
    // Filled ribbons between two percentile lines — the fan on the Monte Carlo page.
    if (cfg.fan) for (const f of cfg.fan) {
      const cap = v => y(Math.min(Math.max(v, 0), ymaxT * 1.2));
      let up = '', down = '';
      for (let i = 0; i < n; i++) up += (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + cap(f.hi[i]).toFixed(1);
      for (let i = n - 1; i >= 0; i--) down += 'L' + x(i).toFixed(1) + ' ' + cap(f.lo[i]).toFixed(1);
      svg.append(svgEl('path', { d: up + down + 'Z', fill: f.color, opacity: f.opacity || .14, stroke: 'none' }));
    }
    for (const s of cfg.series) {
      let d = '', started = false;
      s.values.forEach((v, i) => { if (!isFinite(v)) { started = false; return; } d += (started ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(Math.min(v, ymaxT * 1.2)).toFixed(1); started = true; });
      if (s.area && d) {
        let first = s.values.findIndex(v => isFinite(v)); let last = s.values.length - 1; while (last > first && !isFinite(s.values[last])) last--;
        svg.append(svgEl('path', { d: d + `L${x(last)} ${y(0)}L${x(first)} ${y(0)}Z`, fill: s.color, opacity: s.areaOpacity || .12 }));
      }
      svg.append(svgEl('path', { d, fill: 'none', stroke: s.color, 'stroke-width': s.width || 2.25, 'stroke-dasharray': s.dash || null, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
    }
    if (cfg.todayIndex !== undefined && cfg.todayIndex !== null) {
      const g = svgEl('g', { class: 'lbr-today' });
      g.append(svgEl('line', { x1: x(cfg.todayIndex), x2: x(cfg.todayIndex), y1: P.t, y2: H - P.b }));
      g.append(svgEl('text', { x: x(cfg.todayIndex) + 4, y: P.t + 10 }, document.createTextNode('today')));
      svg.append(g);
    }
    for (const m of cfg.markers || []) {
      if (m.i === null || m.i === undefined || m.i >= n) continue;
      const g = svgEl('g');
      g.append(svgEl('line', { x1: x(m.i), x2: x(m.i), y1: P.t, y2: H - P.b, stroke: m.color, 'stroke-dasharray': '3 3', opacity: .8 }));
      g.append(svgEl('circle', { cx: x(m.i), cy: y(Math.min(m.y, ymaxT)), r: 5, fill: m.color, stroke: 'hsl(var(--card))', 'stroke-width': 2 }));
      const anchor = m.anchor || (x(m.i) > W * .75 ? 'end' : 'start');
      g.append(svgEl('text', { x: x(m.i) + (anchor === 'end' ? -8 : 8), y: Math.max(P.t + 24, y(Math.min(m.y, ymaxT)) - 10), 'text-anchor': anchor, fill: m.color, 'font-size': 11, 'font-weight': 600, class: 'lbr-mark' }, document.createTextNode(m.label)));
      svg.append(g);
    }
    // hover
    const hover = svgEl('g', { style: 'display:none' });
    const hl = svgEl('line', { y1: P.t, y2: H - P.b, stroke: 'hsl(var(--foreground))', opacity: .25 });
    hover.append(hl);
    const dots = cfg.series.map(s => { const c = svgEl('circle', { r: 4, fill: s.color, stroke: 'hsl(var(--card))', 'stroke-width': 2 }); hover.append(c); return c; });
    svg.append(hover);
    const tip = el('div', { class: 'lbr-tip' });
    container.append(svg, tip);
    const onMove = e => {
      const r = svg.getBoundingClientRect(); const sx = (e.clientX - r.left) * (W / r.width);
      const i = clamp(Math.round((sx - P.l) / (W - P.l - P.r) * (n - 1)), 0, n - 1);
      hover.style.display = ''; hl.setAttribute('x1', x(i)); hl.setAttribute('x2', x(i));
      cfg.series.forEach((s, k) => { const v = s.values[i]; if (isFinite(v)) { dots[k].style.display = ''; dots[k].setAttribute('cx', x(i)); dots[k].setAttribute('cy', y(Math.min(v, ymaxT))); } else dots[k].style.display = 'none'; });
      tip.style.display = 'block';
      tip.innerHTML = `<div class="lbr-tip-t">${esc(cfg.xTitle ? cfg.xTitle(i) : cfg.xLabel(i))}</div>` + cfg.series.map(s => isFinite(s.values[i]) ? `<div class="lbr-tip-r"><span><i style="background:${s.color}"></i>${esc(s.name)}</span><b>${esc(cfg.yTip ? cfg.yTip(s.values[i]) : cfg.yFmt(s.values[i]))}</b></div>` : '').join('') + (cfg.extraTip ? cfg.extraTip(i) : '');
      const left = (e.clientX - r.left) + 14, tw = tip.offsetWidth || 160;
      tip.style.left = (left + tw > r.width ? (e.clientX - r.left) - tw - 14 : left) + 'px';
      tip.style.top = Math.max(0, (e.clientY - r.top) - 20) + 'px';
    };
    svg.addEventListener('mousemove', onMove);
    svg.addEventListener('mouseleave', () => { hover.style.display = 'none'; tip.style.display = 'none'; });
  }

  /** Stacked bar chart: stacks=[{name,color,values}], optional lines=[{name,color,values,dash}] */
  function barChart(container, cfg) {
    container.innerHTML = '';
    const W = Math.max(320, container.clientWidth || 800), H = cfg.height || 260;
    const P = { l: 54, r: cfg.rightLines ? 44 : 16, t: 14, b: 30 };
    const n = cfg.n;
    const tops =Array.from({ length: n }, (_, i) => cfg.stacks.reduce((a, s) => a + Math.max(0, s.values[i] || 0), 0));
    const ymax = Math.max(1, ...tops, ...(cfg.lines || []).flatMap(l => l.values.filter(isFinite)));
    const ticks = niceTicks(ymax * 1.04), ymaxT = ticks[ticks.length - 1];
    const bw = (W - P.l - P.r) / n, bar = Math.max(4, bw * .62);
    const x = i => P.l + bw * i + bw / 2;
    const y = v => P.t + (H - P.t - P.b) * (1 - v / ymaxT);
    const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H });
    const grid = svgEl('g', { class: 'lbr-grid' }), axis = svgEl('g', { class: 'lbr-axis' });
    for (const tv of ticks) { grid.append(svgEl('line', { x1: P.l, x2: W - P.r, y1: y(tv), y2: y(tv) })); axis.append(svgEl('text', { x: P.l - 8, y: y(tv) + 4, 'text-anchor': 'end' }, document.createTextNode(cfg.yFmt(tv)))); }
    svg.append(grid, axis);
    const xl = svgEl('g', { class: 'lbr-axis' });
    const step = Math.max(1, Math.ceil(n / Math.floor((W - P.l - P.r) / 64)));
    for (let i = 0; i < n; i += step) xl.append(svgEl('text', { x: x(i), y: H - 10, 'text-anchor': 'middle' }, document.createTextNode(cfg.xLabel(i))));
    svg.append(xl);
    const groups = [];
    for (let i = 0; i < n; i++) {
      let acc = 0; const g = svgEl('g');
      for (const s of cfg.stacks) {
        const v = Math.max(0, s.values[i] || 0); if (!v) continue;
        g.append(svgEl('rect', { x: x(i) - bar / 2, y: y(acc + v), width: bar, height: Math.max(0, y(acc) - y(acc + v)), fill: s.color, rx: 2, opacity: cfg.faded && cfg.faded(i) ? .45 : 1 }));
        acc += v;
      }
      svg.append(g); groups.push(g);
    }
    for (const l of cfg.lines || []) {
      let d = '', started = false;
      l.values.forEach((v, i) => { if (!isFinite(v)) { started = false; return; } d += (started ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(Math.min(v, ymaxT)).toFixed(1); started = true; });
      svg.append(svgEl('path', { d, fill: 'none', stroke: l.color, 'stroke-width': l.width || 2, 'stroke-dasharray': l.dash || null, 'stroke-linejoin': 'round' }));
    }
    if (cfg.rightLines) { // 0..1 values on a right-hand percent axis
      const ra = svgEl('g', { class: 'lbr-axis' });
      for (const p of [0, .25, .5, .75, 1]) ra.append(svgEl('text', { x: W - P.r + 8, y: y(p * ymaxT) + 4 }, document.createTextNode(Math.round(p * 100) + '%')));
      svg.append(ra);
      for (const l of cfg.rightLines) {
        let d = '', started = false;
        l.values.forEach((v, i) => { if (!isFinite(v)) { started = false; return; } d += (started ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(clamp(v, 0, 1) * ymaxT).toFixed(1); started = true; });
        svg.append(svgEl('path', { d, fill: 'none', stroke: l.color, 'stroke-width': l.width || 2, 'stroke-dasharray': l.dash || null, 'stroke-linejoin': 'round' }));
      }
    }
    const tip = el('div', { class: 'lbr-tip' });
    const hl = svgEl('rect', { y: P.t, height: H - P.t - P.b, width: bw, fill: 'hsl(var(--foreground))', opacity: 0 });
    svg.append(hl);
    container.append(svg, tip);
    svg.addEventListener('mousemove', e => {
      const r = svg.getBoundingClientRect(); const sx = (e.clientX - r.left) * (W / r.width);
      const i = clamp(Math.floor((sx - P.l) / bw), 0, n - 1);
      hl.setAttribute('x', P.l + bw * i); hl.setAttribute('opacity', .05);
      tip.style.display = 'block';
      const rows = [...cfg.stacks].reverse().filter(s => (s.values[i] || 0) > 0).map(s => `<div class="lbr-tip-r"><span><i style="background:${s.color}"></i>${esc(s.name)}</span><b>${esc(cfg.yTip(s.values[i]))}</b></div>`).join('');
      const lines = (cfg.lines || []).filter(l => isFinite(l.values[i])).map(l => `<div class="lbr-tip-r"><span><i style="background:${l.color}"></i>${esc(l.name)}</span><b>${esc(cfg.yTip(l.values[i]))}</b></div>`).join('')
        + (cfg.rightLines || []).filter(l => isFinite(l.values[i])).map(l => `<div class="lbr-tip-r"><span><i style="background:${l.color}"></i>${esc(l.name)}</span><b>${esc(pct(l.values[i]))}</b></div>`).join('');
      tip.innerHTML = `<div class="lbr-tip-t">${esc(cfg.xTitle ? cfg.xTitle(i) : cfg.xLabel(i))}${cfg.totalLabel ? ` · ${esc(cfg.yTip(tops[i]))}` : ''}</div>${rows}${lines}${cfg.extraTip ? cfg.extraTip(i) : ''}`;
      const left = (e.clientX - r.left) + 14, tw = tip.offsetWidth || 160;
      tip.style.left = (left + tw > r.width ? (e.clientX - r.left) - tw - 14 : left) + 'px';
      tip.style.top = Math.max(0, (e.clientY - r.top) - 20) + 'px';
    });
    svg.addEventListener('mouseleave', () => { hl.setAttribute('opacity', 0); tip.style.display = 'none'; });
  }

  // ───────────────────────────── page ─────────────────────────────
  const state = { budgetId: null, data: null, settings: null, model: null, root: null, draw: null, showAssumptions: false };

  /**
   * The model picks out cash and cards by account group ("Liquid", "Credit
   * Cards"), as the extension does. A budget without those groups falls back to
   * the account types instead, so cash is never counted as zero.
   */
  function modelSettings(s) {
    const has = name => state.data.accounts.some(a => a.state === 'ACTIVE' && String(a.accountGroup || '').trim().toLowerCase() === name.toLowerCase());
    return Object.assign({}, s, { bufferCards: true, bufferGroup: has('Liquid') ? 'Liquid' : '', bufferCardsGroup: has('Credit Cards') ? 'Credit Cards' : '' });
  }
  const redraw = () => { if (state.draw) state.draw(); }; // whichever of the two pages is on screen
  const recompute = () => { state.model = buildModel(state.data, modelSettings(state.settings)); };
  // Typing in one field and clicking straight into the next can land two changes inside the delay, so they add up.
  let pending = {};
  const applyPending = () => {
    if (!Object.keys(pending).length) return;
    Object.assign(state.settings, pending); pending = {};
    globalThis.LBWStore.set('fire', state.budgetId, state.settings);
    recompute(); redraw();
  };
  const flush = debounce(applyPending, 150);
  const update = patch => { Object.assign(pending, patch); flush(); };

  function card(title, help, controls, body, extraClass) {
    const c = el('div', { class: 'lbr-card' + (extraClass ? ' ' + extraClass : '') });
    const head = el('div', { class: 'lbr-card-head' });
    const h3 = el('h3', { text: title });
    if (help) h3.append(el('span', { class: 'lbr-help', text: '?', title: help }));
    head.append(el('div', null, h3));
    if (controls) head.append(el('div', { class: 'lbr-controls' }, controls));
    c.append(head);
    if (body) c.append(body);
    return c;
  }
  const stat = (k, v, sub, cls) => el('div', { class: 'lbr-stat' }, [el('div', { class: 'lbr-k', text: k }), el('div', { class: 'lbr-v' + (cls ? ' ' + cls : ''), text: v }), sub ? el('div', { class: 'lbr-sub', html: sub }) : null]);
  const seg = (options, value, onChange) => {
    const s = el('div', { class: 'lbr-seg' });
    for (const o of options) s.append(el('button', { class: o.value === value ? 'on' : '', text: o.label, onclick: () => onChange(o.value) }));
    return s;
  };
  const numField = (label, key, unit, hint, opts = {}) => {
    const inp = el('input', { class: 'lbr-input', type: 'number', step: opts.step || 'any', placeholder: opts.placeholder || '', value: state.settings[key] === null || state.settings[key] === undefined ? '' : state.settings[key] });
    inp.addEventListener('change', () => update({ [key]: inp.value === '' ? (opts.nullable ? null : 0) : Number(inp.value) }));
    const wrap = el('div', { class: 'lbr-input-wrap' }, [inp, unit ? el('span', { text: unit }) : null]);
    return el('div', { class: 'lbr-field' }, [el('div', null, [el('label', { text: label }), hint ? el('div', { class: 'lbr-hint', html: hint }) : null]), wrap]);
  };
  const monthField = (label, key, hint) => {
    const sel = el('select', { class: 'lbr-input' });
    sel.append(el('option', { value: '', text: '—' }));
    MONTHS.forEach((name, i) => { const o = el('option', { value: String(i + 1), text: name }); if (Number(state.settings[key]) === i + 1) o.selected = true; sel.append(o); });
    sel.addEventListener('change', () => update({ [key]: sel.value === '' ? null : Number(sel.value) }));
    return el('div', { class: 'lbr-field' }, [el('div', null, [el('label', { text: label }), hint ? el('div', { class: 'lbr-hint', html: hint }) : null]), el('div', { class: 'lbr-input-wrap' }, [sel])]);
  };
  const pickField = (label, key, choices, hint) => { // choices: [[value, text], …]; '' is null
    const sel = el('select', { class: 'lbr-input' });
    for (const [v, text] of choices) { const o = el('option', { value: v, text }); if ((state.settings[key] || '') === v) o.selected = true; sel.append(o); }
    sel.addEventListener('change', () => update({ [key]: sel.value === '' ? null : sel.value }));
    return el('div', { class: 'lbr-field' }, [el('div', null, [el('label', { text: label }), hint ? el('div', { class: 'lbr-hint', html: hint }) : null]), el('div', { class: 'lbr-input-wrap' }, [sel])]);
  };
  const toggle = (label, key) => {
    const inp = el('input', { type: 'checkbox' }); inp.checked = !!state.settings[key];
    inp.addEventListener('change', () => update({ [key]: inp.checked }));
    return el('label', { class: 'lbr-toggle' }, [inp, label]);
  };

  /** Open Assumptions and scroll to it, from this page or the Monte Carlo one. */
  function openAssumptions() {
    state.showAssumptions = true;
    location.hash = '#fire';
    update({ assumptionsOpen: true });
  }

  /** What the API can't tell us, asked for once at the top until it's filled in. */
  function setupNotice(s) {
    const need = [];
    if (!s.age) need.push('your age');
    if (s.outsideMonthly === null || s.outsideMonthly === undefined) need.push('what you save outside the budget, such as payroll contributions (0 if none)');
    if (!need.length) return null;
    return el('div', { class: 'lbr-card lbw-notice' }, [
      el('div', { text: `Add ${need.join(' and ')} for an accurate forecast. Liquid Budget's API doesn't include ${need.length > 1 ? 'these' : 'this'}.` }),
      s.assumptionsOpen ? null : el('button', { class: 'lbr-btn primary', type: 'button', text: 'Open Assumptions', onclick: openAssumptions })
    ]);
  }

  function renderPage() {
    const root = state.root; if (!root || !state.model) return;
    const old = root.querySelector('.lbr-scroll');
    const keep = old ? old.scrollTop : 0;
    const m = state.model, s = state.settings;
    const header = el('div', { class: 'lbr-header' }, [
      el('h1', { text: 'FIRE Forecast' }),
      el('div', { class: 'lbr-header-right' }, [
        seg([{ label: "Today's $", value: false }, { label: 'Nominal $', value: true }], !!s.showNominal, v => update({ showNominal: v })),
        el('button', { class: 'lbr-btn', type: 'button', text: 'Assumptions', 'aria-expanded': String(!!s.assumptionsOpen), onclick: () => update({ assumptionsOpen: !state.settings.assumptionsOpen }) })
      ])
    ]);
    const scroll = el('div', { class: 'lbr-scroll' });
    const content = el('div', { class: 'lbr-content' });
    scroll.append(content); root.replaceChildren(header, scroll);
    const infl = t => s.showNominal ? Math.pow(1 + m.inf, t / 12) : 1;
    const notice = setupNotice(s);
    if (notice) content.append(notice);
    content.append(heroCard(m, s));
    content.append(stopCard(m, s));
    if (s.assumptionsOpen) content.append(assumptionsCard(m, s));
    content.append(growthCard(m, s, infl));
    content.append(scenarioCard(m, s));
    content.append(spendingCard(m, s));
    content.append(savingsCard(m, s));
    content.append(runwayCard(m, s));
    if (m.debts.length) content.append(debtCard(m, s));
    content.append(sensitivityCard(m, s));
    content.append(el('div', { class: 'lbr-foot', text: 'Unofficial, not made or supported by Liquid Budget · projections are estimates in today\'s dollars unless "Nominal $" is selected · not financial advice' }));
    drawCharts();
    scroll.scrollTop = keep;
    if (state.showAssumptions && s.assumptionsOpen) {
      state.showAssumptions = false;
      scroll.querySelector('.lbr-assumptions').scrollIntoView();
    }
  }

  // ── Hero
  function heroCard(m, s) {
    const b = m.base;
    const c = el('div', { class: 'lbr-card' });
    const left = el('div', null, [
      el('div', { class: 'lbr-k', text: 'To financial independence' }),
      el('div', { class: 'lbr-big', text: pct(Math.min(1, m.progress)) }),
      el('div', { class: 'lbr-bigsub', text: `${compact(m.invested)} of ${compact(b.targetNow)} · ${(b.targetNow / Math.max(1, m.spendFI * 12)).toFixed(1)}× annual spending` })
    ]);
    const prog = el('div', { class: 'lbr-progress' }, [el('span', { style: `width:${clamp(m.progress * 100, 0, 100)}%` })]);
    const leanP = b.targetNow > 0 ? m.lean.targetNow / b.targetNow : 0, fatP = b.targetNow > 0 ? m.fat.targetNow / b.targetNow : 0;
    if (leanP > 0 && leanP < 1) prog.append(el('i', { style: `left:${leanP * 100}%`, title: 'Lean FI (essentials only)' }));
    left.append(prog, el('div', { class: 'lbr-milestones' }, [el('span', { text: `Lean FI ${compact(m.lean.targetNow)}` }), el('span', { text: `FI ${compact(b.targetNow)}` }), el('span', { text: `Fat FI ${compact(m.fat.targetNow)}` })]));
    const kv = el('div', { class: 'lbr-kv' });
    const row = (k, v, cls) => kv.append(el('span', { text: k }), el('span', { class: 'lbr-dots' }), el('span', { class: 'lbr-val' + (cls ? ' ' + cls : ''), text: v }));
    row(`${s.wr}% withdrawal today`, `${money(m.withdrawNow)}/mo · ${money(m.withdrawNow * 12)}/yr`);
    row('Spending', `${money(m.spendFI)}/mo`);
    row('Saving', `${money(m.saving)}/mo · ${pct(m.savingsRate)} rate`);
    row('FI in', b.fiMonth !== null ? `${yrs(b.fiMonth)} · ${fmtMonthDate(b.fiDate)}${m.age ? ' · age ' + Math.round(m.age + b.fiMonth / 12) : ''}` : 'not within horizon', b.fiMonth !== null ? 'lbr-pos' : 'lbr-neg');
    row('Coasting (stop saving)', b.coastMonth !== null ? `${yrs(b.coastMonth)} · ${fmtMonthDate(b.coastDate)}` : 'never');
    row('Lean FI (essentials)', m.lean.fiMonth !== null ? `${yrs(m.lean.fiMonth)} · ${fmtMonthDate(m.lean.fiDate)}` : '—');
    row('Fat FI (×' + (s.fatMultiple || 1.25) + ')', m.fat.fiMonth !== null ? `${yrs(m.fat.fiMonth)} · ${fmtMonthDate(m.fat.fiDate)}` : '—');
    c.append(el('div', { class: 'lbr-hero' }, [left, kv]));

    // verdict
    let cls = 'ok', badge = 'On track', text;
    if (b.fiMonth === null) { cls = 'err'; badge = 'Not yet'; text = `At ${money(m.saving)}/mo saved and ${pct(m.realAnnual, 1)} real growth, your invested balance doesn't reach the ${compact(b.targetNow)} target within ${Math.round(b.horizon / 12)} years. Raising savings or lowering the spending counted as retirement spending moves this fastest.`; }
    else if (m.age && s.retireAge && m.age + b.fiMonth / 12 > Number(s.retireAge)) { cls = 'warn'; badge = 'Behind goal'; text = `Financial independence lands around ${fmtMonthDate(b.fiDate)} (age ${Math.round(m.age + b.fiMonth / 12)}), after your target of ${s.retireAge}. See the what-if sliders below for what closes the gap.`; }
    else if (b.fiMonth === 0) { badge = 'FI reached'; text = `Your invested ${compact(m.invested)} already covers ${money(m.spendFI)}/mo at a ${s.wr}% withdrawal rate. ${m.fat.fiMonth !== null && m.fat.fiMonth > 0 ? 'Fat FI arrives ' + fmtMonthDate(m.fat.fiDate) + '.' : ''}`; }
    else text = `Saving ${money(m.saving)}/mo${m.windfallMonth !== null ? ` plus a ${compact(m.windfallAmount)} windfall in ${s.windfallYear}${m.plan.payoff ? ' that clears the mortgage' : ''}` : ''}${m.plan.sellMonth !== null ? `, selling the house in ${s.homeSellYear}` : ''}${m.debts.some(d => d.inSpending && d.months !== null) && s.debtAware ? ', with loan payments redirected to savings as each is paid off,' : ''} reaches ${compact(b.targetAtFI)} around ${fmtMonthDate(b.fiDate)}${m.age ? ' (age ' + Math.round(m.age + b.fiMonth / 12) + ')' : ''}. If you stopped saving today, growth alone would get you there ${b.coastMonth !== null ? 'by ' + fmtMonthDate(b.coastDate) : 'never'}.`;
    c.append(el('div', { class: 'lbr-verdict ' + cls }, [el('span', { class: 'lbr-verdict-badge', text: badge }), el('div', { class: 'lbr-verdict-text', text })]));

    const stats = el('div', { class: 'lbr-stats' });
    stats.append(stat('Invested', compact(m.invested), `${m.investedIds.size} accounts counted`, 'green'));
    stats.append(stat('FI target', compact(b.targetNow), b.owedNow > 1 ? `${(s.fiMultiple ? Number(s.fiMultiple) : 1 / m.wr).toFixed(1)}× spending + ${compact(b.owedNow)} to clear loans` : (s.fiMultiple ? `${s.fiMultiple}× spending` : `${s.wr}% rule · ${(1 / m.wr).toFixed(1)}× spending`)));
    stats.append(stat('Money lasts', yrsMos(m.lastsGrowth), `if income stopped · ${pct(m.realAnnual, 1)} real growth on what's left`));
    stats.append(stat('With no growth', yrsMos(m.lastsNoGrowth), `${compact(m.total)} ÷ ${money(m.spendFI)}/mo, nothing earned on it`));
    c.append(stats);
    return c;
  }

  /** The leaving date the plan gives, with or without the rule of 55; null if there isn't one. */
  const stopDate = (m, s) => (s.rule55 !== false ? m.stop.r55 || m.stop.strict : m.stop.strict);

  // ── When can you stop working
  // The hero answers "is the pile big enough". This answers "can I reach it" —
  // the earliest month you could stop earning and still cover every month after.
  function stopCard(m, s) {
    const st = m.stop;
    const c = el('div', { class: 'lbr-card lbr-stop' });
    const head = el('div', { class: 'lbr-card-head' }, el('div', null, el('h3', { text: 'When can you stop working?' })));
    head.querySelector('h3').append(el('span', { class: 'lbr-help', text: '?', title: 'The FI target asks whether the pile is big enough. This asks whether you can reach it: the earliest month you could stop earning and still cover every month to 100, given that a governmental 457 opens on separation at any age, an employer 401(k)/403(b)/ORP only if you leave in or after the year you turn 55, and IRAs wait for 59½. Pre-tax withdrawals are grossed up for tax and retiree health premiums run until Medicare.' }));
    c.append(head);
    if (!m.age) {
      c.append(el('div', { class: 'lbr-verdict warn' }, [el('span', { class: 'lbr-verdict-badge', text: 'Set your age' }), el('div', { class: 'lbr-verdict-text', text: 'Every access date comes from your age. Fill in Current age — and your birth month, so the dates land on the right month — under You in Assumptions.' })]));
      return c;
    }
    const D = t => t === null || t === undefined || !isFinite(t) ? '—' : fmtMonthDate(dateAfterMonths(t));
    const useR55 = s.rule55 !== false;   // whether your plan actually allows it
    const strict = st.strict, viaR55 = st.r55;
    const best = stopDate(m, s);
    const today = useR55 ? st.today : st.todayStrict;
    const gain = viaR55 && strict ? strict.q - viaR55.q : null;
    const unconfirmed = !useR55 && st.helps;

    const left = el('div', null, [el('div', { class: 'lbr-k', text: best ? 'You can stop working in' : 'You can stop working' })]);
    if (best && best.q === 0) left.append(el('div', { class: 'lbr-big', text: 'Now' }), el('div', { class: 'lbr-stop-date', text: 'on these assumptions, today' }));
    else if (best) left.append(el('div', { class: 'lbr-big', text: yrsMos(best.q) }), el('div', { class: 'lbr-stop-date', text: D(best.q) + ' · age ' + m.ageAt(best.q) }));
    else left.append(el('div', { class: 'lbr-big lbr-neg', text: 'not yet' }), el('div', { class: 'lbr-stop-date', text: 'not within ' + Math.round(st.cap / 12) + ' years at these assumptions' }));
    if (best && unconfirmed) left.append(el('div', { class: 'lbr-stop-flag', text: 'Without the rule of 55. Confirm your plan allows it and this moves ' + yrsMos(gain) + ' earlier.' }));
    const kv = el('div', { class: 'lbr-kv' });
    const row = (k, v, cls) => kv.append(el('span', { text: k }), el('span', { class: 'lbr-dots' }), el('span', { class: 'lbr-val' + (cls ? ' ' + cls : ''), text: v }));
    row('If you stopped today', today.ok ? 'it already works' : 'money you can reach runs out ' + D(today.failAt), today.ok ? 'lbr-pos' : 'lbr-neg');
    if (useR55) row('Without the rule of 55', strict ? yrsMos(strict.q) + ' · ' + D(strict.q) : 'not within ' + Math.round(st.cap / 12) + ' years');
    else row('If the rule of 55 applies', viaR55 ? yrsMos(viaR55.q) + ' · ' + D(viaR55.q) : '—');
    row('You turn 55 in', st.year55 !== null ? String(st.year55) : '—');
    row('Everything unlocks (59½)', D(st.m59));
    row(m.ssMonthly > 0 ? 'Social Security / pension' : 'Social Security', m.ssMonth !== null ? D(m.ssMonth) + ' · ' + money(m.ssMonthly) + '/mo' : 'not set');
    row('Health cover', money(st.input.healthPremium) + '/mo until ' + st.medicareAge);
    row('Tax on pre-tax withdrawals', pct(st.input.withdrawTax));
    c.append(el('div', { class: 'lbr-hero' }, [left, kv]));

    let cls = 'ok', badge = 'Reachable', text;
    if (!best) { cls = 'err'; badge = 'Not yet'; text = `Stopping at any point in the next ${Math.round(st.cap / 12)} years runs the reachable money out before the horizon. Lowering the spending this page counts, saving more, or pushing Social Security later are the levers.`; }
    else if (best.q === 0) { text = `You could stop now: ${compact(st.pots0.now.free + st.pots0.now.tax)} is reachable straight away, enough to carry ${money(best.firstDraw)}/mo until the rest opens up.`; }
    else {
      const why = today.ok ? '' : today.lockedAtFail > 1000 ? ` Stopping today doesn't fail because the money runs out — it fails in ${D(today.failAt)} with ${compact(today.lockedAtFail)} still locked away.` : ` Stopping today runs the money out in ${D(today.failAt)}.`;
      const r55 = !gain ? '' : useR55
        ? ` Leaving in or after ${st.year55} is what moves it: the rule of 55 opens your employer plans and brings the date forward by ${yrsMos(gain)}.`
        : ` Your employer plans are waiting for 59½ here. If they allow withdrawals after you separate at 55 or later, tick the rule of 55 in Assumptions and this comes forward by ${yrsMos(gain)}.`;
      text = `Stopping in ${D(best.q)} covers ${money(best.firstDraw)}/mo — spending, loan payments while they last, and ${money(st.input.healthPremium)}/mo of health cover — with pre-tax withdrawals grossed up ${pct(st.input.withdrawTax)} for tax.${why}${r55}`;
      if (unconfirmed) { cls = 'warn'; badge = 'Check the rule of 55'; }
    }
    c.append(el('div', { class: 'lbr-verdict ' + cls }, [el('span', { class: 'lbr-verdict-badge', text: badge }), el('div', { class: 'lbr-verdict-text', text })]));

    const pot = k => st.pots0[k].free + st.pots0[k].tax;
    const stats = el('div', { class: 'lbr-stats' });
    stats.append(stat('Reachable at any age', compact(pot('now')), 'taxable, cash and a 457', 'green'));
    stats.append(stat('Waits until 55', compact(pot('r55')), 'employer 401(k), 403(b), ORP'));
    stats.append(stat('Waits until 59½', compact(pot('a59')), 'IRAs, Roth, HSA'));
    if (best) stats.append(stat('Tightest point', compact(best.lowReach), 'reachable money at its lowest · ' + D(best.lowReachAt)));
    if (best) stats.append(stat('Left at 100', compact(best.end), "in today's dollars"));
    c.append(stats);
    return c;
  }

  // When you can reach an account after you stop working. Guessed from its name; this overrides it.
  function tierSelect(m, s, a) {
    if (!m.investedIds.has(a.id)) return null;
    const known = m.stop && m.stop.accounts ? m.stop.accounts.find(x => x.id === a.id) : null;
    const sel = el('select', { class: 'lbr-tier', title: 'When you can reach this account once you stop working' });
    for (const [v, label] of [['now', 'any age'], ['r55', 'at 55'], ['a59', 'at 59½']]) {
      const o = el('option', { value: v, text: label });
      if (v === (known ? known.tier : 'now')) o.selected = true;
      sel.append(o);
    }
    sel.addEventListener('click', e => e.preventDefault());
    sel.addEventListener('change', () => update({ accessTiers: Object.assign({}, s.accessTiers || {}, { [a.id]: sel.value }) }));
    return sel;
  }

  // Where this month's saving lands, and what that means for reaching it early.
  // Only "When can you stop working?" uses it — the FI date counts every dollar
  // the same whatever account it sits in.
  function savingSplitHint(m) {
    const t = m.savingByTier, mix = m.savingMix || [];
    if (!mix.length) {
      return `New saving is assumed to land in the same proportions as today's balances. Pick a destination to say where it really goes. Only "When can you stop working?" uses this.`;
    }
    const total = t.now + t.r55 + t.a59;
    const share = v => total > 0 ? `${money(v)} <span class="lbr-muted">(${Math.round((v / total) * 100)}%)</span>` : money(v);
    const extra = mix.find(c => c.extra);
    return `All of it goes to ${extra ? extra.name : 'your accounts'}.<br>Of <b class="lbr-fg">${money(total)}</b>/mo saved: ${share(t.now)} reachable at any age, ${share(t.r55)} at 55, ${share(t.a59)} at 59½. Only "When can you stop working?" uses this — your FI date counts every dollar the same.`;
  }

  // ── Assumptions
  function assumptionsCard(m, s) {
    const body = el('div', { class: 'lbr-card-body' });
    const g = el('div', { class: 'lbr-grid2' });
    const col = (title, kids) => el('div', null, [el('div', { class: 'lbr-section-title', text: title }), ...kids]);
    g.append(col('Withdrawal and growth', [
      numField('Withdrawal rate', 'wr', '%', 'Share of the nest egg spent each year. 4% is the classic rule; 3–3.5% is more conservative for early retirement.', { step: 0.05 }),
      numField('FI target (× spending)', 'fiMultiple', '×', 'Leave blank to follow the withdrawal rate (25× at 4%).', { nullable: true, placeholder: (1 / m.wr).toFixed(1) }),
      numField('Fat FI multiplier', 'fatMultiple', '×', 'Fat FI = regular spending × this.', { step: 0.05 }),
      numField('Expected return', 'growth', '%/yr', 'Nominal annual return on invested accounts.', { step: 0.1 }),
      numField('Inflation', 'inflation', '%/yr', `Real return used: <b class="lbr-fg">${pct(m.realAnnual, 2)}</b>. Everything is projected in today's dollars.`, { step: 0.1 })
    ]));
    g.append(col('Saving and spending', [
      numField('Saved outside the budget', 'outsideMonthly', '/mo', `Payroll contributions, employer match, and anything else that reaches your investments without passing through the budget. The API doesn't share the contributions set on Liquid Budget's Projections page, so enter the total here.`, { nullable: true, placeholder: '0' }),
      pickField('New saving goes to', 'extraSavingTo', [
        ['', 'Same mix as my accounts'],
        ['taxable', 'A taxable brokerage or savings'],
        ['p457', 'A 457(b)'],
        ['roth', 'A Roth IRA'],
        ['employer', 'A 401(k), 403(b) or ORP'],
        ['ira', 'A traditional IRA'],
        ['hsa', 'An HSA'],
      ], savingSplitHint(m)),
      el('div', { class: 'lbr-field' }, [el('div', null, [toggle('Count budget surplus as invested', 'surplusInvested'), el('div', { class: 'lbr-hint', html: `Inflow − all spending = <b class="lbr-fg">${money(m.budgetSaving)}</b>/mo over the last ${m.N} months.` })])]),
      el('div', { class: 'lbr-field' }, [el('div', null, [toggle('Redirect loan payments to savings once paid off', 'debtAware'), el('div', { class: 'lbr-hint', text: 'Spending counted for FI drops, and saving rises, when each debt below is paid off.' })])]),
      el('div', { class: 'lbr-field' }, [el('label', { text: 'Months of history' }), seg([6, 12, 24].map(v => ({ label: v + ' mo', value: v })), s.avgMonths, v => update({ avgMonths: v }))]),
      el('div', { class: 'lbr-field' }, [el('div', null, [el('label', { text: 'Counts as spending' }), el('div', { class: 'lbr-hint', html: `The categories ticked below, less anything treated as savings: <b class="lbr-fg">${money(m.spendFI)}</b>/mo.` })])])
    ]));
    g.append(col('You (optional)', [
      numField('Current age', 'age', 'yrs', 'Enables ages on dates and the Social Security bridge.', { nullable: true, step: 1 }),
      monthField('Birth month', 'birthMonth', `Optional, and worth setting: without it every age-based date (55, 59½, Medicare, Social Security) lands in ${MONTHS[m.now.getMonth()]}, the month you filled this in.`),
      numField('Target retirement age', 'retireAge', 'yrs', 'Used for the "on track" verdict and part-time income end.', { nullable: true, step: 1 }),
      numField('Social Security / pension', 'ssMonthly', '/mo', "In today's dollars.", { step: 10 }),
      numField('Starting at age', 'ssAge', 'yrs', 'The nest egg only has to bridge the gap until this income starts.', { step: 1 })
    ]));
    body.append(g);

    // Second row: leaving work, and the two things that move most when you do.
    const g2 = el('div', { class: 'lbr-grid2', style: 'margin-top:20px' });
    g2.append(col('Stopping work', [
      el('div', { class: 'lbr-field' }, [el('div', null, [toggle('The rule of 55 applies', 'rule55'), el('div', { class: 'lbr-hint', text: 'Tick once your 401(k), 403(b) or ORP confirms it allows withdrawals after you leave at 55 or later. Untick for the date that holds without it.' })])]),
      numField('Health cover', 'healthPremium', '/mo', "What you'd pay yourself after leaving, until Medicare — medical, vision and dental, in today's dollars.", { step: 25 }),
      numField('Medicare at', 'healthUntilAge', 'yrs', 'The age those premiums stop.', { step: 1 }),
      numField('Tax on withdrawals', 'withdrawTax', '%', 'Effective rate on money out of a 457, 401(k), 403(b), ORP or traditional IRA. Withdrawals are grossed up by this, so the spending figure is what you keep.', { step: 1 })
    ]));
    const windfall = [
      numField('One-time windfall', 'windfallAmount', '$', "Inheritance, sale or bonus, in today's dollars. Added to invested when it arrives.", { step: 1000 }),
      numField('Arriving in year', 'windfallYear', '', 'Calendar year it lands (January). Leave blank to ignore.', { nullable: true, step: 1, placeholder: String(m.now.getFullYear() + 10) })
    ];
    if (m.mortgage || m.homeAsset) {
      const mo = m.mortgage, hb = m.base;
      const ends = hb.paidOffAt !== null ? `cleared by the windfall in ${fmtMonthDate(dateAfterMonths(hb.paidOffAt))}` : hb.movedAt !== null ? `cleared by the sale in ${fmtMonthDate(dateAfterMonths(hb.movedAt))}` : mo && mo.payoffDate ? `paid off ${fmtMonthDate(mo.payoffDate)} as scheduled` : 'not paid off within the projection';
      const items = m.homeCostItems.map(x => `${esc(x.name)} ${money(x.monthly)}`).join(', ');
      const saleHint = m.homeAsset ? `Blank = <b class="lbr-fg">${money(m.homeValue)}</b>, the ${esc(m.homeAsset.name)} balance in Liquid Budget, growing at its ${(m.apprAnnual * 100).toFixed(1)}% a year.` : 'No home account found in Liquid Budget; enter today\'s value.';
      const clearedFirst = hb.paidOffAt !== null && hb.movedAt !== null && hb.paidOffAt <= hb.movedAt;
      const saleLine = hb.saleNet !== null ? `<br>At the sale: about <b class="lbr-fg">${compact(hb.saleNet)}</b> after selling costs${mo && !clearedFirst ? ' and paying off the mortgage' : ''}, in today's dollars${m.plan.newCash ? `, less ${compact(m.plan.newCash)} into the next place` : ''}.` : '';
      const payoffBox = el('input', { type: 'checkbox' }); payoffBox.checked = !!s.homePayoff; payoffBox.disabled = !mo;
      payoffBox.addEventListener('change', () => update({ homePayoff: payoffBox.checked }));
      // The windfall sits with the mortgage, because clearing it is what the windfall is for.
      g2.append(col(mo ? 'The mortgage and the windfall' : 'The windfall', [
        mo ? el('div', { class: 'lbr-field' }, [el('div', null, [el('label', { text: mo.name }), el('div', { class: 'lbr-hint', html: `${money(mo.balance)} at ${mo.rate}% · ${money(mo.payment)}/mo · ${ends}. In the target as what it takes to clear it (${compact(hb.owedNow)} today with your other loans), not 25× its payments.` })])]) : null,
        mo ? el('div', { class: 'lbr-field' }, [el('div', null, [el('label', { class: 'lbr-toggle' }, [payoffBox, 'Pay it off with the windfall']), el('div', { class: 'lbr-hint', html: m.windfallMonth !== null ? 'When the windfall arrives it clears the balance first; the rest is invested and the payment goes to saving.' : 'Set the one-time windfall below to use this.' })])]) : null,
        ...windfall
      ].filter(Boolean)));
      g2.append(col('Selling and moving', [
        numField('Sell and move in', 'homeSellYear', '', 'Year you sell (January). Blank = staying put.', { nullable: true, step: 1, placeholder: String(m.now.getFullYear() + 8) }),
        numField('Sale price today', 'homeSalePrice', '$', saleHint + saleLine, { nullable: true, step: 5000, placeholder: Math.round(m.homeValue) || '' }),
        numField('Selling costs', 'homeSellCostPct', '%', 'Agent, closing costs and repairs.', { step: 0.5 }),
        numField('Home costs that stop', 'homeCostsStop', '/mo', `Blank = <b class="lbr-fg">${money(m.homeCostsAuto)}</b>${items ? ` (${items})` : ''}. The mortgage is handled separately.`, { nullable: true, step: 10, placeholder: Math.round(m.homeCostsAuto) }),
        numField('New housing cost', 'homeNewCost', '/mo', "Rent, or the smaller home's tax, insurance and upkeep, in today's dollars. Include any change in utilities.", { step: 25 }),
        numField('Cash into the next home', 'homeNewCash', '$', '0 if you rent.', { step: 5000 })
      ]));
    } else g2.append(col('Windfall', windfall));
    body.append(g2);

    // accounts counted as invested
    const acctWrap = el('div', { style: 'margin-top:20px' }, el('div', { class: 'lbr-section-title', text: 'Accounts counted as invested' }));
    const grid = el('div', { class: 'lbr-grid2' });
    const groups = {};
    for (const a of m.accounts) { if (a.state !== 'ACTIVE' || a.type === 'CREDIT_CARD' || isLiability(a)) continue; (groups[a.accountGroup || 'Other'] = groups[a.accountGroup || 'Other'] || []).push(a); }
    for (const [gname, list] of Object.entries(groups)) {
      const box = el('div');
      const all = el('input', { type: 'checkbox' }); all.checked = list.every(a => m.investedIds.has(a.id));
      all.indeterminate = !all.checked && list.some(a => m.investedIds.has(a.id));
      all.addEventListener('change', () => { const ids = new Set(m.investedIds); list.forEach(a => all.checked ? ids.add(a.id) : ids.delete(a.id)); update({ investedIds: [...ids] }); });
      box.append(el('label', { class: 'lbr-check lbr-acct' }, [all, el('b', { text: gname }), el('span', { class: 'lbr-amt', text: compact(list.reduce((t, a) => t + m.bal(a.id), 0)) }), el('span', { class: 'lbr-reach-head', text: list.some(a => m.investedIds.has(a.id)) ? 'reach' : '' })]));
      for (const a of list) {
        const cb = el('input', { type: 'checkbox' }); cb.checked = m.investedIds.has(a.id);
        cb.addEventListener('change', () => { const ids = new Set(m.investedIds); cb.checked ? ids.add(a.id) : ids.delete(a.id); update({ investedIds: [...ids] }); });
        box.append(el('label', { class: 'lbr-check sub lbr-acct' }, [cb, el('span', { text: a.name + (a.interestRate ? ` · ${a.interestRate}%` : '') }), el('span', { class: 'lbr-amt', text: compact(m.bal(a.id)) }), tierSelect(m, s, a) || el('span')]));
      }
      grid.append(box);
    }
    acctWrap.append(grid, el('div', { class: 'lbr-note', text: 'Liquid accounts not counted here are treated as cash — they count in "If the income stops", not in the FI target. "Reach" is when you can get at an account once you stop working, guessed from its name: a governmental 457 at any age, an employer 401(k), 403(b) or ORP at 55, IRAs and the rest at 59½. Only "When can you stop working?" uses it.' }));
    body.append(acctWrap);

    // categories
    const catWrap = el('div', { style: 'margin-top:20px' }, el('div', { class: 'lbr-section-title', text: 'Categories counted as retirement spending' }));
    catWrap.append(el('div', { class: 'lbr-cat-head' }, [el('span', { text: 'Category' }), el('span', { text: `avg / mo (${m.N} mo)` }), el('span', { text: 'Spending · Essential' })]));
    for (const c of m.catOrder) {
      const avgC = m.win.length ? m.win.reduce((t, mo) => t + (mo.byCat[c.id] || 0), 0) / m.win.length : 0;
      const sp = el('input', { type: 'checkbox' }); sp.checked = m.spendingCatIds.has(c.id);
      const es = el('input', { type: 'checkbox' }); es.checked = m.essentialCatIds.has(c.id); es.disabled = !sp.checked;
      sp.addEventListener('change', () => { const ids = new Set(m.spendingCatIds); sp.checked ? ids.add(c.id) : ids.delete(c.id); update({ spendingCatIds: [...ids], essentialCatIds: [...m.essentialCatIds] }); });
      es.addEventListener('change', () => { const ids = new Set(m.essentialCatIds); es.checked ? ids.add(c.id) : ids.delete(c.id); update({ essentialCatIds: [...ids], spendingCatIds: [...m.spendingCatIds] }); });
      catWrap.append(el('div', { class: 'lbr-cat-row' }, [el('span', { text: c.name }), el('span', { class: 'lbr-amt', text: money(avgC) }), el('span', null, [el('label', null, [sp, 'spending']), el('label', null, [es, 'essential'])])]));
    }
    catWrap.append(el('div', { class: 'lbr-note', text: 'Leave out categories that are really savings (money moved to investments) so they count as saving instead. "Essential" categories define Lean FI.' }));
    body.append(catWrap);
    // buckets treated as savings
    const sbWrap = el('div', { style: 'margin-top:20px' }, el('div', { class: 'lbr-section-title', text: 'Buckets treated as savings' }));
    sbWrap.append(el('div', { class: 'lbr-note', style: 'margin:0 0 8px', text: 'Outflows from these buckets count as saving, not spending, wherever the money goes (transfers into invested accounts are already treated as saving automatically).' }));
    const sbList = el('div', { class: 'lbr-picklist', style: 'max-height:260px' });
    const picked = new Set(m.savingsBucketIds);
    for (const c of m.catOrder) {
      const bks = m.buckets.filter(b => b.categoryId === c.id && !b.archived).sort((a, b) => a.position - b.position);
      if (!bks.length) continue;
      sbList.append(el('div', { class: 'lbr-pick-cat', text: c.name }));
      for (const b of bks) {
        const cb = el('input', { type: 'checkbox' }); cb.checked = picked.has(b.id);
        cb.addEventListener('change', () => { cb.checked ? picked.add(b.id) : picked.delete(b.id); update({ savingsBucketIds: [...picked] }); });
        sbList.append(el('label', { class: 'lbr-check sub' }, [cb, el('span', { text: b.name })]));
      }
    }
    sbWrap.append(sbList);
    body.append(sbWrap);
    const resetBtn = el('button', { class: 'lbr-btn sm', text: 'Reset to defaults', onclick: () => update(Object.assign({}, DEFAULTS, { assumptionsOpen: true })) });
    return card('Assumptions', null, [resetBtn], body, 'lbr-assumptions');
  }

  // ── Growth vs target chart
  const chartJobs = [];
  function chartBox(fn) { const box = el('div', { class: 'lbr-chart' }); chartJobs.push([box, fn]); return box; }
  function drawCharts() { while (chartJobs.length) { const [box, fn] = chartJobs.shift(); if (box.isConnected) fn(box); } }

  function growthCard(m, s, infl) {
    const b = m.base, sc = m.scenario;
    const hasScen = (s.scen.cut || s.scen.extra || s.scen.pt);
    const lastIdx = Math.min(b.horizon, Math.max(12 * 10, (b.fiMonth !== null ? b.fiMonth : b.horizon) + 12 * 5, (b.coastMonth !== null && b.coastMonth < b.horizon ? b.coastMonth + 24 : 0), (sc.fiMonth !== null ? sc.fiMonth + 24 : 0)));
    const n = lastIdx + 1;
    const stepPick = arr => arr.slice(0, n);
    const inv = stepPick(b.pts.map(p => p.inv * infl(p.t)));
    const tgt = stepPick(b.pts.map(p => p.target * infl(p.t)));
    const coast = stepPick(b.pts.map(p => p.coast * infl(p.t)));
    const scen = stepPick(sc.pts.map(p => p.inv * infl(p.t)));
    const leanT = stepPick(m.lean.pts.map(p => p.target * infl(p.t)));
    const legend = el('div', { class: 'lbr-legend', html:
      `<span><i class="line" style="background:${CH[0]}"></i>Invested (keep saving)</span>` +
      `<span><i class="line dash" style="color:${CH[2]}"></i>Coasting (stop saving today)</span>` +
      `<span><i class="line" style="background:${CH[6]}"></i>FI target${(() => { const n = []; if (m.ssMonth !== null) n.push('steps down when Social Security starts'); if (s.debtAware && m.debts.some(d => d.inSpending && d.months !== null)) n.push('drops as loans are paid off'); return n.length ? ' (' + n.join(', and ') + ')' : ''; })()}</span>` +
      `<span><i class="line dash" style="color:${CH[7]}"></i>Lean FI target</span>` +
      (hasScen ? `<span><i class="line" style="background:${CH[1]}"></i>What-if scenario</span>` : '') });
    const box = chartBox(box => lineChart(box, {
      n, height: 320,
      series: [
        { name: 'Invested', color: CH[0], values: inv, area: true, width: 2.5 },
        { name: 'Coasting', color: CH[2], values: coast, dash: '5 4', width: 1.5 },
        ...(hasScen ? [{ name: 'Scenario', color: CH[1], values: scen, width: 2 }] : []),
        { name: 'FI target', color: CH[6], values: tgt, width: 2 },
        { name: 'Lean FI target', color: CH[7], values: leanT, dash: '3 4', width: 1.25 }
      ],
      xLabel: i => { const d = dateAfterMonths(i); return i % 12 === 0 || n <= 24 ? String(d.getFullYear()) : ''; },
      xTitle: i => fmtMonthDate(dateAfterMonths(i)) + (m.age ? ` · age ${Math.floor(m.age + i / 12)}` : ''),
      yFmt: compact, yTip: v => money(v),
      todayIndex: 0,
      markers: [
        b.fiMonth !== null && b.fiMonth > 0 ? { i: b.fiMonth, y: inv[b.fiMonth], color: CH[0], label: 'FI ' + fmtMonthDate(b.fiDate) } : null,
        hasScen && sc.fiMonth !== null && sc.fiMonth > 0 && sc.fiMonth !== b.fiMonth ? { i: sc.fiMonth, y: scen[sc.fiMonth], color: CH[1], label: 'Scenario FI ' + fmtMonthDate(sc.fiDate) } : null,
        m.ssMonth !== null && m.ssMonth < n ? { i: m.ssMonth, y: tgt[m.ssMonth], color: CH[6], label: 'Soc. Security' } : null,
        m.windfallMonth !== null && m.windfallMonth < n ? { i: m.windfallMonth, y: inv[m.windfallMonth], color: CH[2], label: (b.paidOffAt === m.windfallMonth ? 'Windfall clears mortgage' : 'Windfall ' + compact(m.windfallAmount)) } : null,
        b.movedAt !== null && b.movedAt < n && b.movedAt !== m.windfallMonth ? { i: b.movedAt, y: inv[b.movedAt], color: CH[3], label: 'Sell & move' } : null
      ].filter(Boolean),
      bands: b.fiMonth !== null ? [{ from: b.fiMonth, to: n - 1, color: CH[0], opacity: .06 }] : []
    }));
    const stats = el('div', { class: 'lbr-stats' });
    stats.append(stat('Invested today', compact(m.invested), 'what the curve starts from'));
    stats.append(stat('At FI', b.fiMonth !== null ? compact(b.targetAtFI) : '—', b.fiMonth !== null ? `target then · ${money(b.spendAtFI)}/mo spending` : 'target not reached'));
    stats.append(stat('In 10 years', compact(b.pts[Math.min(120, b.horizon)].inv), `${pct(Math.min(9.99, b.pts[Math.min(120, b.horizon)].inv / Math.max(1, b.pts[Math.min(120, b.horizon)].target)))} of target then`));
    stats.append(stat('Real growth used', pct(m.realAnnual, 1) + '/yr', `${s.growth}% return − ${s.inflation}% inflation`));
    return card('Growth vs. your FI target', 'Monthly projection of your invested accounts (balance × real growth + saving) against the nest egg you need (annual spending ÷ withdrawal rate). Both in today\'s dollars by default.', null, el('div', null, [el('div', { class: 'lbr-card-body' }, [legend, box]), stats]));
  }

  // ── Scenarios
  function scenarioCard(m, s) {
    const sc = s.scen; const b = m.base, r = m.scenario;
    const body = el('div', { class: 'lbr-card-body' });
    const slider = (label, key, min, max, step, fmt) => {
      const inp = el('input', { type: 'range', min, max, step, value: sc[key] || 0 });
      const val = el('span', { class: 'lbr-val', text: fmt(sc[key] || 0) });
      inp.addEventListener('input', () => { val.textContent = fmt(Number(inp.value)); });
      inp.addEventListener('change', () => update({ scen: Object.assign({}, s.scen, { [key]: Number(inp.value) }) }));
      return el('div', { class: 'lbr-slider' }, [el('label', { text: label }), inp, val]);
    };
    body.append(slider('Cut spending by', 'cut', 0, 50, 1, v => v + '%' + (v ? ` (${money(m.spendFI * v / 100)}/mo)` : '')));
    body.append(slider('Save extra each month', 'extra', 0, 5000, 50, v => money(v)));
    body.append(slider('Part-time income after FI', 'pt', 0, 6000, 100, v => money(v) + '/mo'));
    const delta = r.fiMonth !== null && b.fiMonth !== null ? b.fiMonth - r.fiMonth : null;
    const boxes = el('div', { class: 'lbr-scen-result' });
    const sbox = (k, v, d, cls) => el('div', { class: 'lbr-scen-box' }, [el('div', { class: 'lbr-k', text: k }), el('div', { class: 'lbr-v', text: v }), el('div', { class: 'lbr-d ' + (cls || 'lbr-muted'), text: d })]);
    boxes.append(sbox('Scenario FI date', r.fiMonth !== null ? fmtMonthDate(r.fiDate) : 'not reached', delta === null ? (r.fiMonth !== null ? 'now reachable' : 'vs. base ' + (b.fiMonth !== null ? fmtMonthDate(b.fiDate) : '—')) : delta > 0 ? `${yrs(delta)} sooner than base` : delta < 0 ? `${yrs(-delta)} later than base` : 'same as base', delta > 0 ? 'lbr-pos' : delta < 0 ? 'lbr-neg' : null));
    boxes.append(sbox('Scenario target', compact(r.targetNow), `vs. ${compact(b.targetNow)} base`));
    boxes.append(sbox('Monthly saving', money(m.saving + (Number(sc.extra) || 0) + m.spendFI * (Number(sc.cut) || 0) / 100), `vs. ${money(m.saving)} base`));
    boxes.append(sbox('Coast date', r.coastMonth !== null ? fmtMonthDate(r.coastDate) : 'never', 'growth alone, no more saving'));
    body.append(boxes);
    body.append(el('div', { class: 'lbr-note', text: 'Cutting spending counts twice: it lowers the nest egg you need and raises what you save. Part-time income reduces what the portfolio must cover until Social Security (or your target retirement age) begins. The scenario line appears on the chart above.' }));
    return card('What if…', 'Explore cutting back, saving more, or a "Barista FI" step-down with part-time income.', null, body);
  }

  // ── Spending history
  function spendingCard(m, s) {
    const months = m.series.slice(-(m.N + 1)); // the averaging window plus the in-progress month
    const n = months.length;
    const top = m.topCats.slice(0, 7);
    const other = m.catOrder.filter(c => m.spendingCatIds.has(c.id) && !top.includes(c.id)).map(c => c.id);
    const stacks = top.map((cid, k) => ({ name: m.catById[cid] ? m.catById[cid].name : 'Category', color: CAT[k % 8], values: months.map(mo => Math.max(0, mo.byCat[cid] || 0)) }));
    if (other.length) stacks.push({ name: 'Other', color: CH[7], values: months.map(mo => other.reduce((a, cid) => a + Math.max(0, mo.byCat[cid] || 0), 0)) });
    const essLine = months.map(() => m.spendEss);
    const legend = el('div', { class: 'lbr-legend', html: stacks.map(st => `<span><i style="background:${st.color}"></i>${esc(st.name)}</span>`).join('') + `<span><i class="line" style="background:hsl(var(--foreground))"></i>${m.N}-mo average (what retirement must cover)</span><span><i class="line dash" style="color:${CH[6]}"></i>Essentials avg (Lean FI)</span>` });
    const box = chartBox(box => barChart(box, {
      n, height: 280, stacks, totalLabel: true,
      lines: [{ name: `${m.N}-mo average`, color: 'hsl(var(--foreground))', values: months.map(() => m.spendFI), width: 2 }, { name: 'Essentials avg', color: CH[6], values: essLine, dash: '4 4', width: 1.5 }],
      xLabel: i => months[i].m === 0 || n <= 12 ? MONTHS[months[i].m] + (months[i].m === 0 ? ' ' + String(months[i].y).slice(2) : '') : MONTHS[months[i].m],
      xTitle: i => months[i].label + (i === n - 1 ? ' (in progress)' : ''),
      yFmt: compact, yTip: v => money(v), faded: i => i === n - 1
    }));
    const stats = el('div', { class: 'lbr-stats' });
    stats.append(stat('Retirement spending', money(m.spendFI) + '/mo', `${money(m.spendFI * 12)}/yr · ${m.N}-month average`));
    stats.append(stat('Essentials only', money(m.spendEss) + '/mo', `Lean FI target ${compact(m.lean.targetNow)}`));
    stats.append(stat('All outflows', money(m.spendAll) + '/mo', 'every category, incl. ones left out above'));
    const last12 = m.complete.slice(-12), prev12 = m.complete.slice(-24, -12);
    const a1 = last12.length ? last12.reduce((a, x) => a + x.spendFI, 0) / last12.length : 0, a0 = prev12.length ? prev12.reduce((a, x) => a + x.spendFI, 0) / prev12.length : 0;
    stats.append(stat('Year-over-year', a0 > 0 ? (a1 >= a0 ? '+' : '') + pct((a1 - a0) / a0, 1) : '—', a0 > 0 ? `${money(a1)} vs ${money(a0)}/mo` : 'needs 24 months of history', a0 > 0 && a1 > a0 ? 'lbr-neg' : a0 > 0 ? 'green' : null));
    const winSeg = seg([6, 12, 24].map(v => ({ label: v + ' mo', value: v })), m.N, v => update({ avgMonths: v }));
    return card('Spending that retirement must cover', 'Monthly outflows in the categories you count as retirement spending, stacked by category. The lighter final bar is the current month. The window here is the same "Months of history" setting as in Assumptions: it sets the spending average behind your FI target, Lean FI and FI date.', [winSeg], el('div', null, [el('div', { class: 'lbr-card-body' }, [legend, box, el('div', { class: 'lbr-note', text: `Averaging the last ${m.N} complete months. Changing it recalculates the FI target and dates on this page.` })]), stats]));
  }

  // ── Savings rate
  function savingsCard(m, s) {
    const win = [6, 12, 24].includes(Number(s.savingsChartMonths)) ? Number(s.savingsChartMonths) : 24;
    const months = m.complete.slice(-win); const n = months.length;
    // everything on this card follows the selected window
    const avgW = f => n ? months.reduce((a, mo) => a + f(mo), 0) / n : 0;
    const inflowW = avgW(mo => mo.inflow), outW = avgW(mo => mo.outAll);
    const surplusW = inflowW - outW;
    const savingW = (s.surplusInvested ? Math.max(0, surplusW) : 0) + m.outsideMonthly;
    const principalW = s.principalAsSaving !== false ? avgW(mo => mo.principal || 0) : 0;
    const rateInvestW = inflowW + m.outsideMonthly > 0 ? savingW / (inflowW + m.outsideMonthly) : 0;
    const rateW = inflowW + m.outsideMonthly > 0 ? (savingW + principalW) / (inflowW + m.outsideMonthly) : 0;
    const out = months.map(mo => Math.max(0, mo.outAll - (s.principalAsSaving !== false ? mo.principal || 0 : 0)));
    const principal = months.map(mo => s.principalAsSaving !== false ? mo.principal || 0 : 0);
    const outside = months.map(() => m.outsideMonthly);
    const surplus = months.map(mo => Math.max(0, mo.inflow - mo.outAll));
    const overspent = months.map(mo => Math.max(0, mo.outAll - mo.inflow));
    const rate = months.map(mo => { const tot = mo.inflow + m.outsideMonthly; const pr = s.principalAsSaving !== false ? mo.principal || 0 : 0; return tot > 0 ? Math.max(0, tot - mo.outAll + pr) / tot : 0; });
    const avgRate = months.map(() => rateW);
    const legend = el('div', { class: 'lbr-legend', html: `<span><i style="background:${CH[6]}"></i>Spent (all categories)</span>${s.principalAsSaving !== false ? `<span><i style="background:${CH[4]}"></i>Loan principal</span>` : ''}<span><i style="background:${CH[0]}"></i>Budget surplus saved</span><span><i style="background:${CH[1]}"></i>Saved outside the budget</span><span><i class="line" style="background:${CH[2]}"></i>Savings rate (right axis)</span><span><i class="line dash" style="color:${CH[2]}"></i>${win}-mo average rate</span>` });
    const box = chartBox(box => barChart(box, {
      n, height: 250,
      stacks: [{ name: 'Spent', color: CH[6], values: out }, ...(s.principalAsSaving !== false ? [{ name: 'Loan principal', color: CH[4], values: principal }] : []), { name: 'Budget surplus', color: CH[0], values: surplus }, { name: 'Saved outside', color: CH[1], values: outside }],
      rightLines: [{ name: 'Savings rate', color: CH[2], values: rate, width: 2 }, { name: 'Average rate', color: CH[2], values: avgRate, dash: '4 4', width: 1.25 }],
      xLabel: i => months[i].m === 0 || n <= 12 ? MONTHS[months[i].m] + (months[i].m === 0 ? ' ' + String(months[i].y).slice(2) : '') : MONTHS[months[i].m],
      xTitle: i => months[i].label, yFmt: compact, yTip: v => money(v),
      extraTip: i => overspent[i] > 0 ? `<div class="lbr-tip-r lbr-neg"><span>Overspent inflow by</span><b>${money(overspent[i])}</b></div>` : ''
    }));
    // What a different savings rate would do FROM WHERE YOU ARE NOW: income stays the
    // same, so every point moved from spending to saving lowers the target and raises
    // what goes in each month at once.
    const flow = m.spendFI + m.saving;                       // retirement spending + saving each month
    const r0 = flow > 0 ? m.saving / flow : 0;
    // The model takes spending without loan payments, which it follows separately until they end.
    const loansM = m.debts.filter(d => d.inSpending).reduce((a, d) => a + (d.inSpendAvg || 0), 0);
    const cols = [];
    for (const d of [-0.1, -0.05, 0, 0.05, 0.1]) {
      const r = clamp(r0 + d, 0.02, 0.98);
      if (cols.some(c => Math.abs(c.r - r) < 0.004)) continue;
      const spendM = flow * (1 - r), savingM = flow * r;
      cols.push({ r, spendM, savingM, p: m.project({ baseM: Math.max(0, spendM - loansM), savingM }), now: Math.abs(d) < 1e-9 });
    }
    const basis = cols.find(c => c.now);
    const table = el('table', { class: 'lbr-table' });
    table.append(el('thead', null, el('tr', null, [el('th', { text: 'If your savings rate were' }), ...cols.map(c => el('th', { html: pct(c.r) + (c.now ? '<div class="lbr-muted" style="font-weight:500;text-transform:none;letter-spacing:0">now</div>' : '') }))])));
    const tb = el('tbody');
    const mkRow = (label, title, cell) => {
      const tr = el('tr', null, el('td', { text: label, title }));
      cols.forEach(c => { const td = el('td', cell(c)); if (c.now) td.classList.add('now'); tr.append(td); });
      tb.append(tr);
    };
    mkRow('Spending', 'What you would live on each month at that rate', c => ({ text: money(c.spendM) + '/mo' }));
    mkRow('Saving', 'What would go into invested accounts each month', c => ({ text: money(c.savingM) + '/mo' }));
    mkRow('FI target', 'A year of that spending ÷ your withdrawal rate', c => ({ text: compact(c.p.targetNow) }));
    mkRow('FI date', `Starting from the ${compact(m.invested)} you already have`, c => ({ text: c.p.fiMonth === null ? 'not in range' : c.p.fiMonth === 0 ? 'now' : fmtMonthDate(c.p.fiDate) }));
    mkRow('Difference', 'Compared with your current rate', c => {
      if (!basis || basis.p.fiMonth === null || c.p.fiMonth === null) return { text: '—' };
      const d = basis.p.fiMonth - c.p.fiMonth;
      return { text: c.now ? '—' : d === 0 ? 'same' : `${yrs(Math.abs(d))} ${d > 0 ? 'sooner' : 'later'}`, class: d > 0 ? 'lbr-pos' : d < 0 ? 'lbr-neg' : '' };
    });
    table.append(tb);
    const stats = el('div', { class: 'lbr-stats' });
    stats.append(stat('Savings rate', pct(rateW), s.principalAsSaving !== false ? `${pct(rateInvestW)} into investments + ${money(principalW)}/mo loan principal · ${win}-mo` : `${money(savingW)} of ${money(inflowW + m.outsideMonthly)}/mo · ${win}-mo average`, 'green'));
    stats.append(stat('Budget inflow', money(inflowW) + '/mo', `${win}-month average`));
    stats.append(stat('Budget surplus', money(surplusW) + '/mo', `inflow − all outflows · ${win}-mo average`, surplusW < 0 ? 'lbr-neg' : null));
    stats.append(stat('Outside the budget', money(m.outsideMonthly) + '/mo', 'payroll & employer contributions'));
    const winSeg = seg([6, 12, 24].map(v => ({ label: v + ' mo', value: v })), win, v => update({ savingsChartMonths: v }));
    const prInp = el('input', { type: 'checkbox' }); prInp.checked = s.principalAsSaving !== false; prInp.addEventListener('change', () => update({ principalAsSaving: prInp.checked }));
    const prToggle = el('label', { class: 'lbr-toggle', title: 'Loan payments minus interest (balance × rate ÷ 12) count as saving. Only affects this card; the FI projection uses money going into invested accounts.' }, [prInp, 'Count loan principal']);
    return card('Savings rate', 'Your savings rate is the single biggest lever on when you can retire. The table moves money between spending and saving while your income stays the same, starting from what you already have invested.', [prToggle, winSeg], el('div', null, [el('div', { class: 'lbr-card-body' }, [legend, box, el('div', { style: 'margin-top:14px' }, table), el('div', { class: 'lbr-note', text: `Each point moved from spending to saving counts twice: it lowers the FI target and raises what goes in every month. Based on the ${money(flow)}/mo that currently flows through as spending (${money(m.spendFI)}) plus saving (${money(m.saving)}), ${pct(m.realAnnual, 1)} real return and a ${s.wr}% withdrawal rate. The chart and the stats below follow the ${win}-month window; the projection uses the ${m.N}-month window from Assumptions.` })]), stats]));
  }

  // ── Runway / buffer
  function runwayCard(m, s) {
    const body = el('div', { class: 'lbr-card-body' });
    const n = 12 * 40 + 1;
    const run = (growth) => { const pts = []; let bal = m.total; const r = growth ? m.rm : 0; for (let t = 0; t < n; t++) { pts.push(Math.max(0, bal)); if (bal <= 0) { pts[t] = 0; } bal = bal * (1 + r) - m.spendFI; } return pts; };
    const noG = run(false), withG = run(true);
    const lastNZ = Math.max(noG.findIndex(v => v <= 0), withG.findIndex(v => v <= 0));
    const N2 = lastNZ < 0 ? n : Math.min(n, lastNZ + 13);
    const legend = el('div', { class: 'lbr-legend', html: `<span><i class="line" style="background:${CH[0]}"></i>Balance with ${pct(m.realAnnual, 1)} real growth</span><span><i class="line dash" style="color:${CH[7]}"></i>Balance with no growth</span>` });
    const box = chartBox(box => lineChart(box, {
      n: N2, height: 220,
      series: [{ name: 'With growth', color: CH[0], values: withG.slice(0, N2), area: true }, { name: 'No growth', color: CH[7], values: noG.slice(0, N2), dash: '5 4', width: 1.5 }],
      xLabel: i => i % 12 === 0 ? String(dateAfterMonths(i).getFullYear()) : '', xTitle: i => fmtMonthDate(dateAfterMonths(i)), yFmt: compact, yTip: v => money(v), todayIndex: 0
    }));
    body.append(legend, box);
    const stats = el('div', { class: 'lbr-stats' });
    stats.append(stat('Everything', compact(m.total), 'invested + cash − cards'));
    stats.append(stat('Cash after cards', money(m.bufferCash), `${money(m.liquid)} liquid − ${money(-m.cards)} on cards`));
    stats.append(stat('Lasts with growth', yrsMos(m.lastsGrowth), `${pct(m.realAnnual, 1)} real growth on what's left`, 'green'));
    stats.append(stat('With no growth', yrsMos(m.lastsNoGrowth), `spending ${money(m.spendFI)}/mo until it's gone`));
    body.append(el('div', { class: 'lbr-note', text: `Spending here is the ${money(m.spendFI)}/mo this page counts as retirement spending.` }));
    return card('If the income stops', 'How long everything you own would last if the paychecks stopped today and you kept spending as you do now, with and without growth on what is left.', null, el('div', null, [body, stats]));
  }

  // ── Debts
  function debtCard(m, s) {
    const table = el('table', { class: 'lbr-table' });
    table.append(el('thead', null, el('tr', null, [el('th', { text: 'Debt' }), el('th', { text: 'Balance' }), el('th', { text: 'Rate' }), el('th', { text: 'Scheduled' }), el('th', { text: 'Then / mo' }), el('th', { text: 'Paid off' }), el('th', { text: 'In spending' })])));
    const tb = el('tbody');
    for (const d of m.debts) tb.append(el('tr', null, [el('td', { text: d.name }), el('td', { text: money(d.balance) }), el('td', { text: d.rate + '%' }), el('td', { text: d.scheduledTotal ? `${money(d.scheduledTotal)} · ${d.scheduledMonths} mo` : '—' }), el('td', { text: d.payment ? money(d.payment) + (d.projected ? '' : ' (avg)') : '—' }), el('td', { text: d.months !== null ? `${fmtMonthDate(d.payoffDate)} · ${yrs(d.months)}` : 'payment too small' }), el('td', { text: d.inSpending ? 'yes' : 'no' })]));
    table.append(tb);
    const freed = m.debts.filter(d => d.inSpending && d.months !== null).reduce((a, d) => a + d.payment, 0);
    const note = el('div', { class: 'lbr-note', text: `"Scheduled" is the total of future-dated transfers into the loan already entered in Liquid Budget; they are applied in the months they're dated. After that, payments continue at the average you actually paid over the months with activity. The API doesn't share the payments set on Liquid Budget's Projections page. Loans in spending count toward the FI target as what it takes to clear them — the cheaper of the balance and the remaining payments at your return — because their payments are fixed in dollars and end. ${freed ? `Once they're paid off, ${money(freed)}/mo stops going out${s.debtAware ? ' and goes to saving in the projection.' : '. Turn on "Redirect loan payments" in Assumptions to send it to saving.'}` : ''}` });
    const planNote = m.mortgage && (m.base.paidOffAt !== null || m.base.movedAt !== null)
      ? el('div', { class: 'lbr-note', text: `With your home plan, ${m.mortgage.name} is ${m.base.paidOffAt !== null ? `cleared by the windfall in ${fmtMonthDate(dateAfterMonths(m.base.paidOffAt))}` : `cleared by the sale in ${fmtMonthDate(dateAfterMonths(m.base.movedAt))}`} rather than on the date above.` })
      : null;
    return card('Debt payoff timeline', 'Loans change the picture twice: each payoff lowers the spending retirement must cover, and frees the payment to be saved.', null, el('div', { class: 'lbr-card-body' }, [table, planNote, note]));
  }

  // ── Sensitivity
  function sensitivityCard(m, s) {
    const RISK = { 3: 'very cautious', 3.5: 'cautious', 4: 'the classic rule', 4.5: 'aggressive', 5: 'risky' };
    const table = el('table', { class: 'lbr-table' });
    table.append(el('thead', null, el('tr', null, [
      el('th', { html: 'Real return ↓<div class="lbr-muted" style="font-weight:500;text-transform:none;letter-spacing:0">what markets give you</div>' }),
      ...m.wrs.map(w => el('th', { html: w + '%<div class="lbr-muted" style="font-weight:500;text-transform:none;letter-spacing:0">' + esc(RISK[w] || (w === m.wrMine ? 'yours' : '')) + '</div>' }))
    ])));
    const tb = el('tbody');
    const hr = m.rets.indexOf(m.retMine), hc = m.wrs.indexOf(m.wrMine);
    m.rets.forEach((r, i) => {
      const tr = el('tr', null, el('td', { text: r + '%' + (r === m.retMine ? ' (yours)' : '') }));
      m.wrs.forEach((w, j) => {
        const v = m.grid[i][j];
        const td = el('td', { text: v === null ? '—' : v === 0 ? 'now' : yrs(v), title: v === null ? `At ${r}% real return and a ${w}% withdrawal rate you don't reach FI within the horizon.` : `At ${r}% real return and a ${w}% withdrawal rate: ${v === 0 ? 'already there' : yrs(v) + ' · ' + fmtMonthDate(dateAfterMonths(v))}.` });
        if (i === hr && j === hc) td.classList.add('hi');
        tr.append(td);
      });
      tb.append(tr);
    });
    table.append(tb);
    const note1 = el('div', { class: 'lbr-note', style: 'margin-top:0;margin-bottom:10px' , text: 'Your FI date rests on two numbers nobody can know in advance. This grid is how much they move it — the highlighted cell is your current assumptions, and every other cell is the same plan under a different guess.' });
    const note2 = el('div', { class: 'lbr-note' }, [
      el('b', { text: 'Reading across (withdrawal rate): ' }),
      'a higher rate does reach FI sooner, but only because it lowers the bar — it assumes you will take more out of the portfolio every year in retirement, which historically raises the chance of running out over a long one. It is a choice about risk, not a way to get there faster. 4% is the usual benchmark; 3–3.5% is the safer end for an early or long retirement.',
      el('br'), el('br'),
      el('b', { text: 'Reading down (real return): ' }),
      'what the market gives you after inflation, which you cannot control. ',
      el('br'), el('br'),
      `Across this whole grid your date ranges from ${(() => { const all = m.grid.flat().filter(v => v !== null); return all.length ? `${yrs(Math.min(...all))} to ${yrs(Math.max(...all))}` : '—'; })()}${m.grid.flat().some(v => v === null) ? ', or never in the worst corners' : ''}. Treat the FI date as a range, and let the levers you do control — spending and saving — do the work.`
    ]);
    return card('How much the assumptions matter', 'The same plan, re-run across a range of withdrawal rates and after-inflation returns. Your spending and saving stay as they are.', null, el('div', { class: 'lbr-card-body' }, [note1, table, note2]));
  }

  // ───────────────────────────── wiring ─────────────────────────────
  window.addEventListener('resize', debounce(redraw, 200));

  globalThis.LBWFire = {
    title: 'FIRE Forecast',
    setData(budgetId, data) {
      if (state.budgetId !== budgetId) {
        state.budgetId = budgetId; pending = {};
        state.settings = Object.assign({}, DEFAULTS, globalThis.LBWStore.get('fire', budgetId));
      }
      state.data = data;
      recompute();
    },
    mount(host) { state.root = el('div', { id: 'lbr-root' }); host.replaceChildren(state.root); state.draw = renderPage; renderPage(); },
    unmount() { state.root = null; state.draw = null; }
  };

  globalThis.LBWFireKit = { state, applyPending, stopDate, openAssumptions, stat, numField, pickField, lineChart, chartBox, drawCharts, CH };
})();
