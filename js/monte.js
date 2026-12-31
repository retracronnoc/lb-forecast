/**
 * Monte Carlo page. Carried over from the Toolkit for Liquid Budget extension
 * (fire-ui.js); the simulation and market history are in lib/, unchanged.
 *
 * It runs the FIRE Forecast plan through real market history and asks how often
 * it works. When it doesn't, it says whether the money ran out or only the money
 * you could reach did, because those have different fixes.
 */
(() => {
  'use strict';
  const MC = globalThis.LBTMonte;
  const MKT = globalThis.LBTMarket;
  const { state, applyPending, stopDate, openAssumptions, stat, numField, pickField, lineChart, chartBox, drawCharts, CH } = globalThis.LBWFireKit;
  const { el, clamp, money, compact, pct, dateAfterMonths, fmtMonthDate } = globalThis.LBTFire.util;

  // status: idle | running | done | error. `id` goes up to abandon a run in progress.
  const sim = { budgetId: null, id: 0, status: 'idle', step: '', error: '', out: null };

  const when = q => fmtMonthDate(dateAfterMonths(q));
  const rateText = v => `${(v * 100).toFixed(v >= 0.995 || v <= 0.005 ? 0 : 1)}%`;
  const tone = r => (r >= 0.9 ? 'green' : r >= 0.75 ? '' : 'red');

  function options(s) {
    return {
      mode: s.mcMode || 'bootstrap',
      paths: clamp(Math.round(Number(s.mcPaths)) || 2000, 100, 20000),
      blockYears: clamp(Number(s.mcBlockYears) || 5, 1, 20),
      mix: { stocks: Number(s.mcStocks) || 0, bonds: Number(s.mcBonds) || 0, bills: Number(s.mcBills) || 0 },
    };
  }

  /** The spending question, as solveSpend wants it. */
  function spendOptions(s) {
    return {
      target: s.mcTarget === 'end' ? 'end' : 'success',
      level: clamp(Number(s.mcLevel) || 90, 1, 99) / 100,
      pct: MC.PCTS.includes(Number(s.mcPct)) ? Number(s.mcPct) : 10, // the only ones runPaths works out
      endAt: Math.max(0, Number(s.mcEndAt) || 0),
      minRate: 0.5,
    };
  }

  /** Everything a result depends on, so one that no longer matches the plan can be flagged. */
  const signature = (m, s, q) => JSON.stringify([q, s.rule55 !== false, options(s), spendOptions(s), m.stop.input]);

  // ───────────────────────────── running ─────────────────────────────

  /** Runs in pieces with a pause between each, so the page can draw and respond. */
  async function run() {
    applyPending(); // a field changed on the way to pressing the button counts
    if (!stopDate(state.model, state.settings)) return;
    const m = state.model, s = state.settings;
    const plan = m.stop.input, useR55 = s.rule55 !== false, q = stopDate(m, s).q;
    const opts = options(s), spend = spendOptions(s);
    const id = ++sim.id;
    const out = { q, baseM: plan.baseM, realAnnual: m.realAnnual, sig: signature(m, s, q) };
    const step = async (label, fn) => {
      Object.assign(sim, { status: 'running', step: label });
      redraw();
      await new Promise(done => setTimeout(done, 16));
      return id === sim.id ? fn() : null;
    };
    try {
      const pre = await step('Sampling market history…', () => MC.pathsFor(plan, opts));
      if (id !== sim.id) return;
      Object.assign(out, { n: pre.paths.length, mode: pre.mode });
      out.main = await step('Running your plan through every history…', () => MC.runPaths(plan, q, useR55, { ...opts, track: true }, pre));
      if (id !== sim.id) return;

      // The same histories at every date, so a gap between two dates is real and not sampling noise.
      const few = { ...pre, paths: pre.paths.slice(0, 800), rmAts: pre.rmAts.slice(0, 800) };
      const last = Math.min(plan.horizon, Math.max(120, q + 96));
      out.curve = { n: few.paths.length, points: [] };
      for (let from = 0; from <= last; from += 24) {
        await step(`Testing other leaving dates… ${Math.round((from / last) * 100)}%`, () => {
          for (let t = from; t < from + 24 && t <= last; t += 3) out.curve.points.push({ q: t, rate: MC.runPaths(plan, t, useR55, opts, few).rate });
        });
        if (id !== sim.id) return;
      }
      out.spend = await step('Working out what you could spend…', () => MC.solveSpend(plan, q, useR55, { ...opts, ...spend }));
      if (id !== sim.id) return;
      Object.assign(sim, { status: 'done', out });
    } catch (e) {
      if (id !== sim.id) return;
      console.error(e);
      Object.assign(sim, { status: 'error', error: String((e && e.message) || e) });
    }
    redraw();
  }

  // ───────────────────────────── cards ─────────────────────────────

  const cardHead = (title, aside) => el('div', { class: 'lbr-card-head' }, [el('h3', { text: title }), aside ? el('div', { class: 'lbr-muted lbr-small', text: aside }) : null]);
  const message = kids => el('div', { class: 'lbr-card' }, el('div', { class: 'lbr-empty' }, kids));
  const notice = (text, label, onclick) => el('div', { class: 'lbr-card lbw-notice' }, [el('div', { text }), el('button', { class: 'lbr-btn primary', type: 'button', text: label, onclick })]);

  function headlineCard(out) {
    const r = out.main;
    const card = el('div', { class: 'lbr-card lbr-mc' });
    card.append(cardHead(out.q === 0 ? 'Leaving now' : `Leaving in ${when(out.q)}`, `${out.n.toLocaleString()} ${out.mode === 'cycles' ? 'historical start years' : 'sampled histories'} · to age 100`));
    const body = el('div', { class: 'lbr-card-body' }, [
      el('div', { class: `lbr-big ${tone(r.rate)}`, text: rateText(r.rate) }),
      el('div', { class: 'lbr-muted', text: `of histories get you to the end without running dry. FIRE Forecast picks this date by assuming a steady ${pct(out.realAnnual, 1)} after inflation every year; this uses years that actually happened.` }),
    ]);
    if (r.failBridge > r.failBroke) {
      body.append(el('p', { class: 'lbr-note', html: '<b>Most failures here are a reach problem, not a money problem.</b> The plan broke with money still in accounts you were too young to touch. Saving into something you can reach sooner fixes that (<b>New saving goes to</b>, under Assumptions); saving more in total may not.' }));
    }
    const stats = el('div', { class: 'lbr-stats' }, [
      stat('Ran out of money', r.failBroke.toLocaleString(), 'nothing left anywhere', r.failBroke ? 'red' : ''),
      stat('Ran out of reach', r.failBridge.toLocaleString(), 'money was there, but locked away', r.failBridge ? 'red' : ''),
      stat('Median left at 100', compact(Math.max(0, r.end.p50)), `10th percentile ${compact(Math.max(0, r.end.p10))}`),
      stat('Tightest point', r.ok ? compact(Math.max(0, r.lowReachMedian)) : '—', 'reachable money at its lowest, in the median surviving history'),
    ]);
    card.append(body, stats);
    return card;
  }

  function curveCard(out) {
    const pts = out.curve.points;
    const card = el('div', { class: 'lbr-card' });
    card.append(cardHead('How the odds change with when you leave', `${out.curve.n.toLocaleString()} histories at each date`));
    const mine = pts.reduce((best, p, i) => (Math.abs(p.q - out.q) < Math.abs(pts[best].q - out.q) ? i : best), 0);
    card.append(el('div', { class: 'lbr-card-body' }, [
      chartBox(box => lineChart(box, {
        n: pts.length, height: 260, yMax: 1,
        yFmt: v => `${Math.round(v * 100)}%`, yTip: rateText,
        xLabel: i => (i % 4 === 0 ? when(pts[i].q) : ''), xTitle: i => `Leaving ${when(pts[i].q)}`,
        series: [{ name: 'Histories that work', values: pts.map(p => p.rate), color: CH[0], area: true, areaOpacity: 0.1, width: 2.5 }],
        markers: [{ i: mine, y: pts[mine].rate, color: CH[1], label: 'your date', anchor: mine > pts.length / 8 ? 'end' : 'start' }],
      })),
      el('p', { class: 'lbr-note', text: 'Every date runs through the same histories, so a gap between two dates is real and not sampling noise. Waiting helps twice: more months of saving, and fewer months the money has to cover.' }),
    ]));
    const first = r => { const hit = pts.find(p => p.rate >= r); return hit ? (hit.q === 0 ? 'Now' : when(hit.q)) : 'not in this range'; };
    card.append(el('div', { class: 'lbr-stats' }, [
      stat('First date at 75%', first(0.75), 'most histories survive'),
      stat('First date at 90%', first(0.9), 'the usual bar for a retirement plan'),
      stat('First date at 95%', first(0.95), 'conservative'),
    ]));
    return card;
  }

  function fanCard(out) {
    const band = out.main.band;
    const months = Math.min(240, band.p50.length - 1), years = Math.round(months / 12);
    const n = months + 1;
    const [p10, p25, p50, p75, p90] = MC.PCTS.map(p => Array.from(band[`p${p}`].slice(0, n)));
    const card = el('div', { class: 'lbr-card' });
    card.append(cardHead('Where you could be, year by year', `today's dollars · next ${years} years`));
    const row = (label, v) => `<div class="lbr-tip-r"><span>${label}</span><b>${money(v)}</b></div>`;
    card.append(el('div', { class: 'lbr-card-body' }, [
      el('div', { class: 'lbr-legend', html: `<span><i style="background:${CH[0]};opacity:.2"></i>10th–90th percentile</span><span><i style="background:${CH[0]};opacity:.45"></i>25th–75th</span><span><i class="line" style="background:${CH[0]}"></i>Median</span>` }),
      chartBox(box => lineChart(box, {
        n, height: 320, yFmt: compact, yTip: v => money(v),
        xLabel: i => (i % 24 === 0 ? when(i) : ''), xTitle: when,
        fan: [{ hi: p90, lo: p10, color: CH[0], opacity: 0.13 }, { hi: p75, lo: p25, color: CH[0], opacity: 0.22 }],
        series: [{ name: 'Median', values: p50, color: CH[0], width: 2.5 }],
        extraTip: i => row('90th percentile', p90[i]) + row('75th', p75[i]) + row('25th', p25[i]) + row('10th', p10[i]),
      })),
      el('p', { class: 'lbr-note', text: 'A history that runs dry counts as zero from the month it fails, so the lower band reaching the floor is failure, not a dip. The width of the fan is how uncertain a single forecast number really is.' }),
    ]));
    const end = n - 1;
    card.append(el('div', { class: 'lbr-stats' }, [
      stat(`Median in ${years} years`, compact(p50[end])),
      stat('Unlucky tenth', compact(p10[end]), '1 history in 10 is at or below this'),
      stat('Lucky tenth', compact(p90[end]), '1 history in 10 is at or above this'),
      stat('Spread', p10[end] > 0 ? `${(p90[end] / p10[end]).toFixed(1)}×` : '—', 'how far apart those two are'),
    ]));
    return card;
  }

  function spendCard(s, out) {
    const r = out.spend;
    const question = el('div', null, [
      el('div', { class: 'lbr-section-title', text: 'The question' }),
      pickField('Solve for', 'mcTarget', [['success', 'Spend and survive'], ['end', 'Leave a set amount']],
        'The first asks how much spending a given success rate allows. The second asks how much you can spend and still leave that amount at 100; set it to zero and that is "die with zero".'),
      ...(s.mcTarget === 'end' ? [
        numField('Leave at the end', 'mcEndAt', '$', "In today's dollars. Zero means the money is meant to run out as you turn 100.", { step: 50000 }),
        pickField('In which case', 'mcPct', [['10', 'Unlucky (10th)'], ['25', '25th percentile'], ['50', 'Median (50th)'], ['75', '75th percentile'], ['90', 'Lucky (90th)']],
          'At the 10th percentile even an unlucky run ends at your target. At the 50th, half of all histories fall short of it.'),
      ] : [
        numField('Survive this share of histories', 'mcLevel', '%', '90% is the usual bar and 95% is conservative. Below 75% has a real chance of failing.', { step: 1 }),
      ]),
    ]);

    const answer = el('div', null, [el('div', { class: 'lbr-section-title', text: 'The answer' })]);
    if (!r.feasible) {
      answer.append(el('div', { class: 'lbr-muted', text: `No level of spending clears that bar ${out.q === 0 ? 'leaving now' : `leaving in ${when(out.q)}`}. Leaving later or saving more before you go is what moves this.` }));
    } else {
      // The simulation pays in-budget loans and health cover on top, so the comparison leaves them out too.
      const delta = r.monthly - out.baseM;
      answer.append(
        el('div', { class: `lbr-big ${delta >= 0 ? 'green' : 'red'}`, text: `${money(r.monthly)}/mo` }),
        el('div', { class: 'lbr-muted', html: `<b class="lbr-fg">${money(Math.abs(delta))}/mo ${delta >= 0 ? 'more' : 'less'}</b> than the ${money(out.baseM)} this plan spends. Loan payments and health cover are paid on top of both.` }),
        el('div', { class: 'lbr-stats' }, [
          stat('Survives', rateText(r.rate), 'of the histories tested', tone(r.rate)),
          stat('Median left at 100', compact(Math.max(0, r.end.p50))),
          stat('Unlucky tenth', compact(Math.max(0, r.end.p10))),
          // Not r.boundBy: it weighs dollars against a percentage, and says "risk" when the balance is what stopped it.
          r.target === 'end' && r.pct > 50 && r.rate < r.minRate + 0.02 ? stat('Limited by', 'Risk', 'spending more would fail in over half of histories') : null,
        ]));
      if (r.target === 'end' && r.pct >= 50) {
        answer.append(el('p', { class: 'lbr-note', html: `<b>Half or more of all histories fall short of this,</b> and many of those run out while you are still alive. The 10th percentile is the safer reading.` }));
      }
    }
    return el('div', { class: 'lbr-card lbr-mc' }, [cardHead('What could you actually spend?'), el('div', { class: 'lbr-card-body' }, el('div', { class: 'lbr-grid2' }, [question, answer]))]);
  }

  function mixHint(s) {
    const mix = options(s).mix, n = MKT.normalize(mix), series = MKT.realSeries(mix);
    const reals = series.map(x => x.real);
    const mean = reals.reduce((a, b) => a + b, 0) / reals.length;
    const sd = Math.sqrt(reals.reduce((a, b) => a + (b - mean) ** 2, 0) / (reals.length - 1));
    const worst = series.reduce((a, b) => (b.real < a.real ? b : a));
    return `${Math.round(n.stocks * 100)}/${Math.round(n.bonds * 100)}/${Math.round(n.bills * 100)} returned <b class="lbr-fg">${pct(MKT.geometric(reals), 1)}</b> a year after inflation over ${MKT.FIRST}–${MKT.LAST}, with a standard deviation of ${pct(sd, 0)}. Worst year: <b class="lbr-fg">${pct(worst.real, 0)}</b> in ${worst.y}.`;
  }

  function settingsCard(s) {
    const sampled = s.mcMode !== 'cycles';
    return el('div', { class: 'lbr-card' }, [cardHead('How the simulation is run'), el('div', { class: 'lbr-card-body' }, [
      el('div', { class: 'lbr-grid2' }, [
        el('div', null, [
          el('div', { class: 'lbr-section-title', text: 'Market histories' }),
          pickField('Method', 'mcMode', [['bootstrap', 'Sampled blocks'], ['cycles', 'Every start year']],
            `<b>Sampled blocks</b> joins random multi-year runs from ${MKT.FIRST}–${MKT.LAST} into thousands of plausible futures, keeping real bad decades intact. <b>Every start year</b> runs the plan from ${MKT.FIRST}, then ${MKT.FIRST + 1}, and so on: far fewer histories, but each one really happened.`),
          sampled ? numField('Histories', 'mcPaths', '', 'More gives steadier results and a slower run. 2,000 is plenty; the most is 20,000.', { step: 500 }) : null,
          sampled ? numField('Block length', 'mcBlockYears', 'yrs', 'How many real years in a row are kept together. One year would hide the bad decades; five keeps them.', { step: 1 }) : null,
        ]),
        el('div', null, [
          el('div', { class: 'lbr-section-title', text: 'What you are invested in' }),
          numField('Stocks', 'mcStocks', '%', 'S&P 500 with dividends reinvested.', { step: 5 }),
          numField('Bonds', 'mcBonds', '%', '10-year US Treasuries.', { step: 5 }),
          numField('Cash', 'mcBills', '%', '3-month Treasury bills.', { step: 5 }),
          el('div', { class: 'lbr-field' }, el('div', null, [el('label', { text: 'This mix in history' }), el('div', { class: 'lbr-hint', html: mixHint(s) })])),
        ]),
      ]),
      el('p', { class: 'lbr-note', html: `Spending, saving, loans, the windfall, Social Security, health cover, tax and when you can reach each account all come from <b>Assumptions</b> on FIRE Forecast. This page only changes what the market does. Returns and inflation come from the same year together. The ${MKT.FIRST}–${MKT.LAST} data is part of this site, and the same settings always give the same answer.` }),
    ])]);
  }

  // ───────────────────────────── page ─────────────────────────────

  // Kept between renders: rebuilding it while it's being pressed would lose the click.
  const runButton = el('button', { class: 'lbr-btn primary', type: 'button', text: 'Run simulation', onclick: run });
  const header = el('div', { class: 'lbr-header' }, [
    el('h1', { text: 'Monte Carlo' }),
    el('div', { class: 'lbr-header-right' }, [el('button', { class: 'lbr-btn', type: 'button', text: 'Assumptions', onclick: openAssumptions }), runButton]),
  ]);

  function render() {
    const root = state.root, m = state.model, s = state.settings;
    if (!root || !m) return;
    const keep = root.querySelector('.lbr-scroll')?.scrollTop || 0;
    const best = m.age ? stopDate(m, s) : null;
    const running = sim.status === 'running';
    const content = el('div', { class: 'lbr-content' });
    const scroll = el('div', { class: 'lbr-scroll' }, content);
    root.querySelector('.lbr-scroll')?.remove();
    root.append(scroll);
    runButton.disabled = running || !best;

    if (!m.age) {
      content.append(notice('Add your current age first. Without it there is no way to know how long the money has to last or when each account opens.', 'Open Assumptions', openAssumptions));
      return;
    }
    if (!best) {
      content.append(notice(`FIRE Forecast finds no date in the next ${Math.round(m.stop.cap / 12)} years when you could stop working, so there is no plan to test yet. Spending less or saving more is what moves this.`, 'Open Assumptions', openAssumptions));
      return;
    }

    if (running) content.append(message([el('span', { class: 'lbr-spin' }), el('span', { role: 'status', text: sim.step })]));
    if (sim.status === 'error') content.append(message(`The simulation stopped: ${sim.error}`));
    if (sim.status === 'idle') content.append(message(`Press Run simulation to test leaving ${best.q === 0 ? 'now' : `in ${when(best.q)}`} against real market history from ${MKT.FIRST} to ${MKT.LAST}.`));
    if (sim.status === 'done') {
      const out = sim.out;
      if (out.sig !== signature(m, s, best.q)) content.append(notice('Your plan or settings have changed since these results. Run it again to update them.', 'Run again', run));
      content.append(headlineCard(out), curveCard(out), fanCard(out), spendCard(s, out));
    }
    content.append(settingsCard(s));
    content.append(el('div', { class: 'lbr-foot', text: "Unofficial, not made or supported by Liquid Budget · simulated outcomes in today's dollars · past returns are not a forecast · not financial advice" }));
    drawCharts();
    scroll.scrollTop = keep;
  }

  const redraw = () => { if (state.draw === render) render(); };

  globalThis.LBWMonte = {
    title: 'Monte Carlo',
    // The FIRE page has already loaded the data and assumptions both pages use.
    setData(budgetId) {
      if (sim.budgetId === budgetId) return;
      Object.assign(sim, { budgetId, id: sim.id + 1, status: 'idle', out: null });
    },
    mount(host) { state.root = el('div', { id: 'lbr-root' }, header); host.replaceChildren(state.root); state.draw = render; render(); },
    unmount() { state.root = null; state.draw = null; },
  };
})();
