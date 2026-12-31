/**
 * Pacing page. Carried over from the Toolkit for Liquid Budget extension
 * (pacing-ui.js) without the parts that lived inside Liquid Budget's own pages.
 * The math is in lib/pacing-math.js and lib/cash-math.js, unchanged.
 */
(function () {
  'use strict';

  const P = globalThis.LBTPacing;
  const C = globalThis.LBTCash;
  const F = globalThis.LBTForecast;
  const view = {
    root: null,
    budgetId: null,
    data: null, // { categories, buckets, rows, accounts, offBudgetAccounts }
    prefs: { hiddenCats: [] },
    pickerOpen: false,
    showAllUpcoming: false,
    cashPickerOpen: false,
    showAllCash: false,
    fmt: null,
    fmtCompact: null,
    drawChart: null,
  };

  const savePrefs = () => globalThis.LBWStore.set('pacing', view.budgetId, view.prefs);

  // ---------- helpers ----------

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') el.style.cssText = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }

  /**
   * h() appends a plain string as a text node, which is the right default:
   * nothing the Toolkit renders should be able to inject markup. The cost is
   * that a tag written inside a long string reaches the screen as a tag, which
   * is what happened to the bold run-ins in the note at the foot of the page.
   * Write emphasis as **this** and let this turn it into real elements.
   */
  function rich(text) {
    return String(text).split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? h('b', null, part) : part));
  }

  const SVGNS = 'http://www.w3.org/2000/svg';
  function s(tag, attrs, ...kids) {
    const el = document.createElementNS(SVGNS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null && v !== false) el.setAttribute(k, v);
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }

  // Accounts that can hold spending money: on-budget, not credit cards.
  const cashCandidates = (accounts) => (accounts || []).filter((a) => a && !/^OFF_BUDGET/i.test(String(a.type)) && a.type !== 'CREDIT_CARD' && !/^(ARCHIVED|CLOSED|DELETED)$/i.test(String(a.state || '')));

  function computeCash() {
    const d = view.data;
    if (!C || !d || !d.accounts) return null;
    const known = new Set(cashCandidates(d.accounts).map((a) => a.id));
    const chosen = Array.isArray(view.prefs.cashAccounts) ? view.prefs.cashAccounts.filter((x) => known.has(x)) : C.defaultCashAccounts(d.accounts);
    if (!chosen.length) return { chosen, none: true };
    return { chosen, ...C.cashForecast({ rows: d.rows, accounts: d.accounts, accountIds: chosen, today: F.localToday() }) };
  }

  function compute() {
    const d = view.data;
    return P.buildPacing({ categories: d.categories, buckets: d.buckets, rows: d.rows, today: F.localToday(), hiddenCats: view.prefs.hiddenCats, offBudgetAccounts: d.offBudgetAccounts || [] });
  }

  // ---------- formatting ----------

  function makeFormatter(currency) {
    const base = currency && currency !== 'NONE' ? { style: 'currency', currency } : {};
    let cents;
    let whole;
    try {
      cents = new Intl.NumberFormat('en-US', { ...base, minimumFractionDigits: 2, maximumFractionDigits: 2 });
      whole = new Intl.NumberFormat('en-US', { ...base, minimumFractionDigits: 0, maximumFractionDigits: 0 });
    } catch {
      cents = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
    }
    return (scale4, w) => (w ? whole : cents).format(scale4 / 10000);
  }
  function makeCompact(currency) {
    const base = currency && currency !== 'NONE' ? { style: 'currency', currency } : {};
    let f;
    try {
      f = new Intl.NumberFormat('en-US', { ...base, notation: 'compact', maximumFractionDigits: 1 });
    } catch {
      f = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
    }
    return (scale4) => f.format(scale4 / 10000);
  }
  const money = (s4, whole) => view.fmt(s4, whole);
  const shortDate = (ymd) => new Date(`${ymd}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const weekdayDate = (ymd) => new Date(`${ymd}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  function amt(s4) {
    const cls = s4 > 0 ? 'pos' : s4 < 0 ? 'neg' : '';
    return h('span', { class: `lbt-amt ${cls}` }, money(s4));
  }

  // ---------- render ----------

  function render() {
    const root = view.root;
    if (!root || !view.data) return;
    const header = h('header', { class: 'lbt-header' }, h('h1', null, 'Pacing'));
    const content = h('div', { class: 'lbt-content' });
    const oldScroll = root.querySelector('.lbt-scroll');
    const scrollTop = oldScroll ? oldScroll.scrollTop : 0;
    const scroller = h('div', { class: 'lbt-scroll' }, content);
    root.replaceChildren(header, scroller);
    view.drawChart = null;

    const p = compute();
    const mi = p.month;
    const t = p.totals;
    const monthName = new Date(`${mi.ym}-15T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const monthEnd = `${mi.ym}-${String(mi.daysInMonth).padStart(2, '0')}`;

    const cash = computeCash();
    content.append(monthCard(p, monthName));
    if (cash) content.append(cashCard(p, cash));
    content.append(attentionCard(p, monthEnd));
    content.append(vsUsualCard(p));
    const chart = chartCard(p);
    content.append(chart.card);
    content.append(upcomingCard(p));
    content.append(
      h('p', { class: 'lbt-note' },
        h('b', null, 'How this works. '),
        rich('Pacing counts every transaction dated this month, including pending ones and ones dated after today. "Had" is what a bucket started the month with plus this month\'s assignments. Buckets you spend from often (groceries, dining) are projected from how this month is running against the same point in the last 6 months, not from a straight line through today: a big grocery run on the 2nd barely moves the month, the same overspend on the 25th moves it a lot, and by month end the projection has converged on what actually happened. A week of the current month carries the same weight as the bucket\'s history, and no month may claim more than four times the usual. A bucket is only projected forward at all when money leaves it steadily enough for "spent by today" to mean something — measured as the share of a month that has normally gone by now, against the share an evenly spread month would show. One spent in bursts (gifts, travel, an annual fee) fails that test and is compared with its whole usual month instead, with the range its months actually ran; where such a bucket sits on the 20th says nothing about where it finishes. Anything already scheduled is counted toward the projection rather than on top of it. Bills and one-offs only count what\'s scheduled. **Needs attention** holds only facts: a bucket already below $0, or one that transactions already dated this month take below $0 on the day they land. Spending pace never produces a run-out date — a month that has not happened is not a warning, it is a comparison, and that is what **Spending vs usual** is for. "Usual" is the middle half of what you spent by the same day over the last 6 months (at least 3 needed), using the same categories. Transfers between accounts, and anything in off-budget accounts (assets and liabilities such as an HSA, loans or vehicles), are left out. Recurring transactions only count once Liquid Budget has created them as dated transactions. Cash through next payday is different: it follows the actual balance of the accounts you pay from, from today until next month\'s first paycheck (or a week into next month), so credit card payments, transfers to savings and first-of-the-month bills count there even though some aren\'t spending (card purchases were already counted when you made them).'),
      ),
      h('p', { class: 'lbt-note' }, 'Unofficial. Not made, endorsed or supported by Liquid Budget.'),
    );
    chart.draw();
    view.drawChart = chart.draw;
    scroller.scrollTop = scrollTop;
  }

  function categoryPicker(p) {
    const prefs = view.prefs;
    const shown = p.groups.filter((g) => !prefs.hiddenCats.includes(g.id)).length;
    const btn = h('button', { class: 'lbt-btn', type: 'button', 'aria-expanded': String(view.pickerOpen), onclick: () => { view.pickerOpen = !view.pickerOpen; render(); } },
      `Categories (${shown} of ${p.groups.length}) ${view.pickerOpen ? '▴' : '▾'}`);
    const chips = view.pickerOpen
      ? h('div', { class: 'lbt-chips' },
          h('span', { class: 'lbt-muted lbt-xs', style: 'align-self:center;margin-right:.25rem' }, 'Count these categories in pacing:'),
          p.groups.map((g) =>
            h('label', { class: 'lbt-chip' },
              h('input', {
                type: 'checkbox',
                checked: !prefs.hiddenCats.includes(g.id),
                onchange: (e) => {
                  prefs.hiddenCats = e.target.checked ? prefs.hiddenCats.filter((x) => x !== g.id) : [...prefs.hiddenCats, g.id];
                  savePrefs();
                  render();
                },
              }),
              g.name,
            ),
          ),
        )
      : null;
    return { btn, chips };
  }

  // The headline: is spending where it usually is by this day of the month?
  const VERDICT = {
    ok: ['On track', 'ok', 'Spending is right where it usually is by now.'],
    below: ['Calm', 'ok', 'Spending is below where it usually is by now.'],
    watch: ['Watch', 'warn', 'Spending is a little ahead of where it usually is by now.'],
    alarm: ['Faster than usual', 'err', 'Spending is well ahead of where it usually is by now.'],
  };
  function verdictBanner(p) {
    const tp = p.typical;
    const mi = p.month;
    if (!tp) {
      return h('div', { class: 'lbt-verdict none' },
        h('div', { class: 'lbt-verdict-text' }, h('b', null, 'Not enough history yet. '), 'Once 3 months of spending are in the budget, this compares you to your usual pace.'));
    }
    const [label, tone, sentence] = VERDICT[tp.status];
    const pct = tp.diffPct == null ? null : Math.round(tp.diffPct * 100);
    const vs = pct == null || Math.abs(pct) < 3 ? 'right at your usual' : `${Math.abs(pct)}% ${pct > 0 ? 'above' : 'below'} your usual`;
    return h('div', { class: `lbt-verdict ${tone}` },
      h('span', { class: `lbt-verdict-badge ${tone}` }, h('span', { class: 'lbt-verdict-icon', 'aria-hidden': 'true' }, tone === 'ok' ? '✓' : '!'), label),
      h('div', { class: 'lbt-verdict-text' },
        h('div', null, tp.early ? h('span', { class: 'lbt-pill', style: 'margin-right:.5rem' }, 'Early read') : null, sentence),
        h('div', { class: 'lbt-muted lbt-small' },
          h('b', { class: 'lbt-fg' }, money(tp.actual, true)), ` spent by ${shortDate(mi.today)} · ${vs}. You usually spend `,
          h('b', { class: 'lbt-fg' }, money(tp.byToday.low, true) === money(tp.byToday.high, true) ? `about ${money(tp.byToday.mid, true)}` : `${money(tp.byToday.low, true)}–${money(tp.byToday.high, true)}`),
          ` by day ${mi.day} (last ${tp.months} months) and ${money(tp.endOfMonth.mid, true)} by month end.`,
        ),
      ),
    );
  }

  function monthCard(p, monthName) {
    const mi = p.month;
    const t = p.totals;
    const picker = categoryPicker(p);
    const diff = t.had - t.projectedSpend; // >0 under, <0 over
    const scheduledOut = t.scheduledOut;
    const scheduledNet = -t.scheduled; // positive = net outflow still to come
    const scheduledCount = p.upcoming.filter((u) => u.kind === 'bucket').length;

    // Spending bar: spent | scheduled | expected at pace, against what you had.
    const scale = Math.max(t.had, t.projectedSpend, 1);
    const pct = (v) => `${Math.max(0, (v / scale) * 100).toFixed(2)}%`;
    const schedSeg = Math.max(0, scheduledNet);
    const bar = h('div', { class: 'lbt-spendbar', role: 'img', 'aria-label': `Spent ${money(t.spent, true)}, ${money(schedSeg, true)} scheduled, ${money(t.pace, true)} more expected at the current pace, of ${money(t.had, true)}` },
      h('span', { class: 'seg spent', style: `width:${pct(t.spent)}`, title: `${t.refunded > 100 ? 'Paid out' : 'Spent'} so far: ${money(t.spent)}` }),
      schedSeg > 0 ? h('span', { class: 'seg sched', style: `width:${pct(schedSeg)}`, title: `Scheduled: ${money(schedSeg)}` }) : null,
      t.pace > 0 ? h('span', { class: 'seg pace', style: `width:${pct(t.pace)}`, title: `Expected at current pace: ${money(t.pace)}` }) : null,
      t.projectedSpend > t.had && t.had > 0 ? h('i', { class: 'limit', style: `left:${pct(t.had)}`, title: `Had: ${money(t.had)}` }) : null,
    );
    const key = (cls, label, v) => h('span', { class: 'lbt-key' }, h('span', { class: `sw ${cls}` }), `${label} `, h('b', null, money(v, true)));

    const stat = (label, value, sub, bad) => h('div', { class: 'lbt-stat' }, h('div', { class: 'lbt-label' }, label), h('div', { class: `lbt-big${bad ? ' lbt-bad' : ''}` }, value), h('div', { class: 'lbt-sub' }, sub));
    const inc = p.income;
    return h('div', { class: 'lbt-card' },
      h('div', { class: 'lbt-card-head' },
        h('div', null,
          h('h3', { class: 'lbt-title' }, monthName),
          h('p', { class: 'lbt-muted lbt-small', style: 'margin:0' }, `${plural(p.txCount, 'transaction')} this month, ${p.futureCount} still to come`),
        ),
        h('div', { class: 'lbt-controls' },
          h('span', { class: 'lbt-pill' }, `Day ${mi.day} of ${mi.daysInMonth} · ${plural(mi.daysLeft, 'day')} left`),
          picker.btn,
        ),
      ),
      picker.chips,
      verdictBanner(p),
      h('div', { class: 'lbt-card-body lbt-bars' },
        h('div', { class: 'lbt-barrow' },
          h('div', { class: 'lbt-barlabel' }, h('span', { class: 'lbt-label' }, 'Month'), h('span', { class: 'lbt-muted lbt-small' }, `${Math.round(mi.elapsed * 100)}% gone`)),
          h('div', { class: 'lbt-progress', title: `${Math.round(mi.elapsed * 100)}% of the month gone` }, h('span', { style: `width:${Math.round(mi.elapsed * 100)}%` })),
        ),
        h('div', { class: 'lbt-barrow' },
          h('div', { class: 'lbt-barlabel' },
            h('span', { class: 'lbt-label' }, 'Spending'),
            h('span', { class: 'lbt-muted lbt-small' }, t.had > 0 ? `${Math.round((t.spent / t.had) * 100)}% spent · ${Math.round((t.projectedSpend / t.had) * 100)}% projected` : ''),
          ),
          bar,
          h('div', { class: 'lbt-keys' },
            key('spent', t.refunded > 100 ? 'Paid out' : 'Spent', t.spent),
            schedSeg > 0 ? key('sched', 'Scheduled', schedSeg) : null,
            t.pace > 0 ? key('pace', 'At current pace', t.pace) : null,
            h('span', { class: 'lbt-key lbt-muted' }, `of ${money(t.had, true)} you had`),
          ),
        ),
      ),
      h('div', { class: 'lbt-stats lbt-stats-3' },
        (() => {
          const netted = t.refunded > 100;
          const net = t.spent - (netted ? t.refunded : 0);
          const names = t.refundNames.slice(0, 2).join(' and ') + (t.refundNames.length > 2 ? ` and ${t.refundNames.length - 2} more` : '');
          const st = h('div', { class: 'lbt-stat' },
            h('div', { class: 'lbt-label' }, 'Spent so far'),
            h('div', { class: 'lbt-big' }, money(net, true)),
            netted
              ? h('div', {
                  class: 'lbt-sub',
                  title: `${money(t.spent)} paid out this month in the categories shown, less ${money(t.refunded)} that came back in${names ? ` (${names})` : ''} = ${money(net)}. Reports > Spending works the same way.`,
                }, `${money(t.spent, true)} before ${money(t.refunded, true)} back in${names ? ` (${names})` : ''}`)
              : null,
            h('div', { class: 'lbt-sub' }, `${money(t.dailyBurn)}/day on everyday spending`),
            // Reports counts every category; this page counts only the ones shown
            Math.abs(t.allSpent - t.spent) > 100
              ? h('div', { class: 'lbt-sub lbt-muted', title: 'Reports > Spending counts every category, including the ones hidden on this page.' }, `Reports, all categories: ${money(t.netAll, true)}`)
              : null,
          );
          return st;
        })(),
        stat('Still scheduled', money(scheduledOut, true), scheduledCount ? `${plural(scheduledCount, 'transaction')} dated after today` : 'nothing else dated this month'),
        stat('Projected month-end', money(t.projectedSpend, true), diff < 0 ? `${money(-diff, true)} more than you had` : `${money(diff, true)} under what you had`, diff < 0),
      ),
      inc.received || inc.coming
        ? h('div', { class: 'lbt-incomeline lbt-small' },
            h('span', { class: 'lbt-label' }, 'Income'),
            h('span', null, h('b', null, money(inc.received, true)), ' received'),
            inc.coming ? h('span', null, h('b', null, money(inc.coming, true)), ' still coming') : null,
          )
        : null,
    );
  }

  // ── Needs attention: the two things that are facts, not guesses ──
  // A bucket is already below zero, or transactions already dated this month
  // take it there. Nothing here is a projection.

  function whyText(r) {
    if (r.cause === 'over') return 'Already below zero';
    if (r.trigger) return `${r.trigger.payee || 'Scheduled transaction'} (${money(-r.trigger.amount, true)}) on ${shortDate(r.trigger.date)}`;
    return 'Scheduled transactions this month';
  }

  function attentionCard(p, monthEnd) {
    const rows = p.atRisk;
    const head = h('div', { class: 'lbt-card-head' },
      h('div', null,
        h('h3', { class: 'lbt-subtitle' }, 'Needs attention'),
        h('p', { class: 'lbt-muted lbt-small', style: 'margin:0' }, 'Buckets already below $0, or taken there by transactions already dated this month'),
      ),
      rows.length ? h('span', { class: 'lbt-pill err' }, plural(rows.length, 'bucket')) : h('span', { class: 'lbt-pill ok' }, 'All clear'),
    );
    if (!rows.length) {
      return h('div', { class: 'lbt-card' }, head,
        h('div', { class: 'lbt-empty' }, `Nothing is below $0, and nothing already scheduled takes a bucket there before ${shortDate(monthEnd)}.`));
    }
    const tbody = h('tbody');
    for (const r of rows) {
      tbody.append(
        h('tr', null,
          h('td', { class: 'name' }, h('div', null, r.name), h('div', { class: 'lbt-muted lbt-xs' }, r.categoryName)),
          h('td', { class: 'num' }, amt(r.availableNow)),
          h('td', { class: 'num' }, r.scheduled ? money(r.scheduled) : '—'),
          h('td', { class: 'num' }, amt(r.availableNow + r.scheduled)),
          h('td', { class: 'num' }, h('span', { class: `lbt-pill ${r.cause === 'over' ? 'err' : 'warn'}` }, r.cause === 'over' ? 'Now' : shortDate(r.runsOutOn))),
          h('td', { class: 'why' }, whyText(r)),
        ),
      );
    }
    return h('div', { class: 'lbt-card' }, head,
      h('div', { class: 'lbt-tablewrap' },
        h('table', null,
          h('thead', null, h('tr', null,
            h('th', null, 'Bucket'),
            h('th', { class: 'num' }, 'Available now'),
            h('th', { class: 'num' }, 'Scheduled'),
            h('th', { class: 'num' }, 'After it lands'),
            h('th', { class: 'num' }, 'When'),
            h('th', null, 'Why'),
          )),
          tbody,
        ),
      ),
    );
  }

  // ── Spending vs usual: how this month compares with the bucket's own past ──
  // The point of the card. Nothing here warns you about the future; it reports
  // what has happened against what normally happens by this point.

  const VS_VERDICT = {
    ahead: { label: 'Ahead', tone: 'warn' },
    on: { label: 'On pace', tone: 'ok' },
    behind: { label: 'Behind', tone: '' },
    unknown: { label: '—', tone: '' },
  };

  function ratioText(x) {
    if (x === null || !isFinite(x)) return '—';
    if (x >= 9.95) return '10×+';
    if (x >= 1.15) return `${(Math.round(x * 10) / 10).toFixed(1)}×`;
    const pct = Math.round((x - 1) * 100);
    return pct === 0 ? 'level' : `${pct > 0 ? '+' : ''}${pct}%`;
  }

  function usualCell(r, day) {
    const hs = r.history;
    if (r.paceable) {
      return [
        h('div', null, money(hs.usualByToday, true)),
        h('div', { class: 'lbt-xs lbt-muted' }, `by day ${day}, median of ${hs.months} mo`),
      ];
    }
    // A bucket spent in bursts has no meaningful "by today", so compare with the
    // whole month and show the spread rather than pretending to a middle.
    return [
      h('div', null, money(hs.usualMonth, true)),
      h('div', { class: 'lbt-xs lbt-muted' }, `a usual month · ran ${money(hs.loMonth, true)}–${money(hs.hiMonth, true)}`),
    ];
  }

  function vsUsualCard(p) {
    const rows = p.compare;
    const day = p.month.day;
    const ahead = rows.filter((r) => r.verdict === 'ahead').length;
    const head = h('div', { class: 'lbt-card-head' },
      h('div', null,
        h('h3', { class: 'lbt-subtitle' }, 'Spending vs usual'),
        h('p', { class: 'lbt-muted lbt-small', style: 'margin:0' }, `How day ${day} of this month compares with the same point in the last 6 months, furthest from usual first`),
      ),
      ahead ? h('span', { class: 'lbt-pill warn' }, `${ahead} ahead`) : h('span', { class: 'lbt-pill ok' }, 'All on pace'),
    );
    if (!rows.length) {
      return h('div', { class: 'lbt-card' }, head,
        h('div', { class: 'lbt-empty' }, 'No bucket has enough history yet to compare against. This fills in after a few months.'));
    }
    const tbody = h('tbody');
    for (const r of rows) {
      const v = VS_VERDICT[r.verdict] || VS_VERDICT.unknown;
      tbody.append(
        h('tr', null,
          h('td', { class: 'name' }, h('div', null, r.name), h('div', { class: 'lbt-muted lbt-xs' }, r.categoryName)),
          h('td', { class: 'num' }, money(r.spent, true)),
          h('td', { class: 'num' }, usualCell(r, day)),
          h('td', { class: 'num' }, h('span', { class: `lbt-vs ${v.tone === 'warn' ? 'err' : ''}` }, ratioText(r.ratio))),
          h('td', { class: 'num' }, h('span', { class: `lbt-pill ${v.tone}` }, v.label)),
          h('td', { class: 'num' }, r.projectedMonth
            ? [h('div', null, money(r.projectedMonth, true)), h('div', { class: 'lbt-xs lbt-muted' }, 'projected')]
            : h('span', { class: 'lbt-muted lbt-xs' }, 'too lumpy to project')),
          h('td', { class: 'num' }, r.history.checked
            ? h('span', { class: `lbt-xs ${r.history.ranOut >= 2 ? 'lbt-vs warn' : 'lbt-muted'}` }, `${r.history.ranOut} of ${r.history.checked}`)
            : h('span', { class: 'lbt-muted lbt-xs' }, '—')),
        ),
      );
    }
    return h('div', { class: 'lbt-card' }, head,
      h('div', { class: 'lbt-tablewrap' },
        h('table', null,
          h('thead', null, h('tr', null,
            h('th', null, 'Bucket'),
            h('th', { class: 'num' }, 'Spent so far'),
            h('th', { class: 'num' }, 'Usually'),
            h('th', { class: 'num', title: 'Spent so far divided by the usual — against the same day for buckets you spend from steadily, against the whole month for ones you spend in bursts' }, 'Vs. usual'),
            h('th', { class: 'num' }, 'Verdict'),
            h('th', { class: 'num', title: 'Where the month looks likely to end up, for buckets whose spending is spread out enough to say' }, 'Month total'),
            h('th', { class: 'num', title: 'How many of the last 3 months this bucket ended at or below $0' }, 'Ran out'),
          )),
          tbody,
        ),
      ),
      h('div', { class: 'lbt-watch lbt-small' },
        h('div', { class: 'lbt-xs lbt-muted' },
          'A bucket is only projected forward when money leaves it steadily enough through a month for "spent by today" to mean something. One spent in a burst — gifts, travel, an annual fee — shows the range its months actually ran instead, because where it sits on the 20th says nothing about where it finishes.'),
      ),
    );
  }

  // Cumulative spending chart: actual through today, projected after.
  function chartCard(p) {
    const body = h('div', { class: 'lbt-chartwrap' });
    const had = p.totals.had;
    const prev = p.prev;
    const prevName = new Date(`${prev.ym}-15T12:00:00`).toLocaleDateString('en-US', { month: 'long' });
    const prevPts = prev.series.filter((d) => d.day <= p.month.daysInMonth);
    const hasPrev = prev.total > 0;
    const band = p.typical ? p.typical.band : null;
    const maxCum = Math.max(1, ...p.series.map((d) => d.cum), ...(hasPrev ? prevPts.map((d) => d.cum) : []), ...(band ? band.map((b) => b.high) : []));
    // Savings buckets can make "had" dwarf the month's spending; past 2x, leave
    // the line off so the spending curve stays readable.
    const showHad = had > 0 && had <= maxCum * 2;
    const legend = h('div', { class: 'lbt-legend' },
      h('span', { class: 'lbt-key' }, h('span', { class: 'ln actual' }), 'Actual'),
      h('span', { class: 'lbt-key' }, h('span', { class: 'ln proj' }), 'Projected'),
      band ? h('span', { class: 'lbt-key' }, h('span', { class: 'sw usual' }), `Usual range (last ${p.typical.months} months)`) : null,
      hasPrev ? h('span', { class: 'lbt-key' }, h('span', { class: 'ln prev' }), prevName) : null,
      showHad
        ? h('span', { class: 'lbt-key' }, h('span', { class: 'ln had' }), 'What you had')
        : h('span', { class: 'lbt-key lbt-muted' }, `You had ${money(had, true)} (above this scale)`),
      h('span', { class: 'lbt-key' }, h('span', { class: 'dot' }), 'Scheduled'),
    );
    const card = h('div', { class: 'lbt-card' },
      h('div', { class: 'lbt-card-head' }, h('div', null, h('h3', { class: 'lbt-subtitle' }, 'Spending through the month'), h('p', { class: 'lbt-muted lbt-small', style: 'margin:0' }, compareText())), legend),
      h('div', { class: 'lbt-card-body' }, body),
    );

    function compareText() {
      if (band) return `Running total of bucket spending against your usual range for each day of the month`;
      if (!hasPrev) return 'Running total of bucket spending';
      const now = p.series[p.month.day - 1].cum;
      const diff = now - prev.byToday;
      const by = shortDate(p.month.today);
      if (Math.abs(diff) < 10000) return `Running total of bucket spending · about the same as ${prevName} by ${by}`;
      return `Running total of bucket spending · ${money(Math.abs(diff), true)} ${diff > 0 ? 'more' : 'less'} than ${prevName} by ${by} (${prevName} ended at ${money(prev.total, true)})`;
    }

    function draw() {
      const W = Math.max(320, Math.round(body.clientWidth || 800));
      const H = 240;
      const m = { t: 14, r: 16, b: 26, l: 56 };
      const iw = W - m.l - m.r;
      const ih = H - m.t - m.b;
      const mi = p.month;
      const dim = mi.daysInMonth;
      const maxY = (showHad ? Math.max(had, maxCum) : maxCum) * 1.1;
      const x = (d) => m.l + (d / dim) * iw;
      const y = (v) => m.t + ih - (Math.max(0, v) / maxY) * ih;

      const svg = s('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'lbt-chart', role: 'img', 'aria-label': `Running total of spending. ${money(p.totals.spent, true)} spent through day ${mi.day}; projected ${money(p.totals.projectedSpend, true)} by month end against ${money(had, true)} available.` });

      // grid + y labels
      const ticks = 4;
      const step = niceStep(maxY / ticks);
      for (let v = 0; v <= maxY; v += step) {
        svg.append(s('line', { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: v === 0 ? 'axis' : 'grid' }));
        svg.append(s('text', { x: m.l - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'tick' }, view.fmtCompact(v)));
      }
      // x labels
      for (const d of [1, 8, 15, 22, dim]) {
        svg.append(s('text', { x: x(d), y: H - 8, 'text-anchor': d === dim ? 'end' : 'middle', class: 'tick' }, shortDate(`${mi.ym}-${String(d).padStart(2, '0')}`)));
      }
      // had line
      if (showHad) {
        svg.append(s('line', { x1: m.l, x2: W - m.r, y1: y(had), y2: y(had), class: 'had' }));
        svg.append(s('text', { x: W - m.r, y: y(had) - 6, 'text-anchor': 'end', class: 'tick strong' }, `Had ${money(had, true)}`));
      }
      // today marker
      svg.append(s('line', { x1: x(mi.day), x2: x(mi.day), y1: m.t, y2: m.t + ih, class: 'today' }));
      svg.append(s('text', { x: x(mi.day) + 4, y: m.t + 10, class: 'tick' }, 'Today'));

      const pts = (arr) => arr.map(([d, v]) => `${x(d).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
      const actual = [[0, 0], ...p.series.filter((d) => d.day <= mi.day).map((d) => [d.day, d.cum])];
      const todayCum = actual[actual.length - 1][1];
      const proj = [[mi.day, todayCum], ...p.series.filter((d) => d.day > mi.day).map((d) => [d.day, d.cum])];
      if (band) {
        const top = [[0, 0], ...band.map((b) => [b.day, b.high])];
        const bottom = [...band.map((b) => [b.day, b.low])].reverse().concat([[0, 0]]);
        svg.append(s('polygon', { points: pts(top.concat(bottom)), class: 'usual' }));
        svg.append(s('polyline', { points: pts([[0, 0], ...band.map((b) => [b.day, b.mid])]), class: 'usual-mid' }));
      }
      if (hasPrev) svg.append(s('polyline', { points: pts([[0, 0], ...prevPts.map((d) => [d.day, d.cum])]), class: 'prev' }));
      if (proj.length > 1) svg.append(s('polyline', { points: pts(proj), class: 'proj' }));
      svg.append(s('polyline', { points: pts(actual), class: 'actual' }));

      // scheduled dots
      const schedDays = new Map();
      for (const u of p.upcoming) {
        if (u.kind !== 'bucket') continue;
        const d = Number(u.date.slice(8, 10));
        schedDays.set(d, [...(schedDays.get(d) || []), u]);
      }
      for (const [d, list] of schedDays) {
        const pt = p.series[d - 1];
        if (!pt || !list.some((u) => u.amount < 0)) continue;
        svg.append(s('circle', { cx: x(d), cy: y(pt.cum), r: 4.5, class: 'sched' }));
      }

      // hover layer
      const cross = s('line', { y1: m.t, y2: m.t + ih, class: 'cross', visibility: 'hidden' });
      const knob = s('circle', { r: 4, class: 'knob', visibility: 'hidden' });
      svg.append(cross, knob);
      const tip = h('div', { class: 'lbt-tip', hidden: true });
      const hit = s('rect', { x: m.l, y: m.t, width: iw, height: ih, fill: 'transparent' });
      svg.append(hit);
      const hide = () => { cross.setAttribute('visibility', 'hidden'); knob.setAttribute('visibility', 'hidden'); tip.hidden = true; };
      hit.addEventListener('mouseleave', hide);
      hit.addEventListener('mousemove', (e) => {
        const box = svg.getBoundingClientRect();
        const px = ((e.clientX - box.left) / box.width) * W;
        const d = Math.min(dim, Math.max(1, Math.round(((px - m.l) / iw) * dim)));
        const pt = p.series[d - 1];
        cross.setAttribute('x1', x(d)); cross.setAttribute('x2', x(d)); cross.setAttribute('visibility', 'visible');
        knob.setAttribute('cx', x(d)); knob.setAttribute('cy', y(pt.cum)); knob.setAttribute('visibility', 'visible');
        const list = schedDays.get(d) || [];
        const pp = hasPrev ? prev.series[Math.min(d, prev.daysInMonth) - 1] : null;
        tip.replaceChildren(
          ...[
            h('div', { class: 'lbt-tip-date' }, weekdayDate(pt.date), pt.actual ? '' : ' · projected'),
            h('div', null, 'Running total ', h('b', null, money(pt.cum, true))),
            pt.actual ? h('div', { class: 'lbt-muted' }, `That day: ${money(pt.net)}`) : null,
            ...list.map((u) => h('div', { class: 'lbt-muted' }, `${u.payee || 'Scheduled'}: ${money(u.amount)}`)),
            band ? h('div', { class: 'lbt-tip-prev' }, 'Usual by now: ', h('b', null, money(band[d - 1].low, true) === money(band[d - 1].high, true) ? money(band[d - 1].mid, true) : `${money(band[d - 1].low, true)}–${money(band[d - 1].high, true)}`)) : null,
            pp ? h('div', { class: band ? 'lbt-muted' : 'lbt-tip-prev' }, `${shortDate(pp.date)}: `, h('b', null, money(pp.cum, true)), pt.cum !== pp.cum ? ` (${pt.cum > pp.cum ? '+' : '−'}${money(Math.abs(pt.cum - pp.cum), true)})` : '') : null,
          ].filter(Boolean),
        );
        tip.hidden = false;
        const left = (x(d) / W) * box.width;
        tip.style.left = `${Math.min(box.width - 200, Math.max(0, left + 12))}px`;
        tip.style.top = `${Math.max(0, (y(pt.cum) / H) * box.height - 20)}px`;
      });
      body.replaceChildren(svg, tip);
    }
    return { card, draw };
  }

  function niceStep(raw) {
    const pow = 10 ** Math.floor(Math.log10(Math.max(raw, 1)));
    const n = raw / pow;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * pow;
  }

  const CASH_KIND = { card: 'Card payment', save: 'To savings', loan: 'Loan payment', transfer: 'Transfer', income: 'Income', bill: 'Bill', adjust: 'Adjustment' };

  function cashPicker(cash) {
    const prefs = view.prefs;
    const list = cashCandidates(view.data.accounts);
    const chosen = new Set(cash.chosen);
    const btn = h('button', { class: 'lbt-btn', type: 'button', 'aria-expanded': String(view.cashPickerOpen), onclick: () => { view.cashPickerOpen = !view.cashPickerOpen; render(); } },
      `Accounts (${chosen.size}) ${view.cashPickerOpen ? '▴' : '▾'}`);
    const chips = view.cashPickerOpen
      ? h('div', { class: 'lbt-chips' },
          h('span', { class: 'lbt-muted lbt-xs', style: 'align-self:center;margin-right:.25rem' }, 'Follow these accounts:'),
          list.map((a) => h('label', { class: 'lbt-chip' },
            h('input', {
              type: 'checkbox',
              checked: chosen.has(a.id),
              onchange: (e) => {
                const next = new Set(chosen);
                if (e.target.checked) next.add(a.id); else next.delete(a.id);
                prefs.cashAccounts = list.map((x) => x.id).filter((x) => next.has(x));
                savePrefs();
                render();
              },
            }),
            a.name,
          )),
        )
      : null;
    return { btn, chips };
  }

  function cashChart(cash) {
    const W = window.innerWidth <= 760 ? 360 : 1200; // about the drawn width, so the labels keep their size
    const H = 100;
    const pts = cash.series;
    const vals = pts.map((x) => x.balance).concat([0, cash.start]);
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const span = hi - lo || 1;
    const x = (i) => (pts.length < 2 ? W / 2 : (i / (pts.length - 1)) * (W - 8) + 4);
    const y = (v) => 6 + (1 - (v - lo) / span) * (H - 22);
    let d = `M${x(0).toFixed(1)},${y(cash.start).toFixed(1)}`;
    pts.forEach((pt, i) => {
      if (i > 0) d += ` H${x(i).toFixed(1)}`;
      d += ` V${y(pt.balance).toFixed(1)}`;
    });
    const lowI = pts.findIndex((pt) => pt.date === cash.lowDate);
    // Where the next month starts.
    const nextI = pts.findIndex((pt) => pt.date > cash.monthEnd);
    const monthLabel = (ymd) => new Date(`${ymd}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    return s('svg', { class: 'lbt-cashchart', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Balance from ${money(cash.start, true)} today to ${money(cash.end, true)} on ${shortDate(cash.endDate)}; lowest ${money(cash.low, true)} on ${shortDate(cash.lowDate)}` },
      s('line', { x1: 0, x2: W, y1: y(0).toFixed(1), y2: y(0).toFixed(1), class: 'zero' }),
      nextI > 0 ? s('line', { x1: x(nextI - 0.5).toFixed(1), x2: x(nextI - 0.5).toFixed(1), y1: 2, y2: H - 16, class: 'month' }) : null,
      nextI > 0 ? s('text', { x: x(nextI - 0.5).toFixed(1), y: H - 2, class: 'tick', 'text-anchor': 'middle' }, monthLabel(pts[nextI].date)) : null,
      s('path', { d, class: 'bal' }),
      lowI >= 0 ? s('circle', { cx: x(lowI).toFixed(1), cy: y(cash.low).toFixed(1), r: 3.5, class: cash.low < 0 ? 'low neg' : 'low' }) : null,
      s('text', { x: 4, y: H - 2, class: 'tick' }, shortDate(pts[0].date)),
      s('text', { x: W - 4, y: H - 2, class: 'tick', 'text-anchor': 'end' }, shortDate(pts[pts.length - 1].date)),
    );
  }

  function cashCard(p, cash) {
    const picker = cashPicker(cash);
    const names = (view.data.accounts || []).filter((a) => cash.chosen.includes(a.id)).map((a) => a.name.replace(/^[^\p{L}\p{N}]+/u, '').trim());
    const title = cash.none ? 'Cash until next payday' : cash.payday ? `Cash until the ${shortDate(cash.payday)} paycheck` : `Cash through ${shortDate(cash.endDate)}`;
    const head = h('div', { class: 'lbt-card-head' },
      h('div', null,
        h('h3', { class: 'lbt-subtitle' }, title),
        h('p', { class: 'lbt-muted lbt-small', style: 'margin:0' }, cash.none ? 'Pick the accounts you pay from' : `${names.join(' + ')} · everything dated through ${shortDate(cash.endDate)}${cash.payday ? ", the day before next month's first paycheck (which isn't counted)" : ', a week into next month'}: first-of-the-month bills, card payments and transfers included`),
      ),
      h('div', { class: 'lbt-controls' }, picker.btn),
    );
    if (cash.none) return h('div', { class: 'lbt-card' }, head, picker.chips, h('div', { class: 'lbt-empty' }, 'No accounts chosen.'));
    const k = cash.byKind;
    const outParts = [['bill', 'bills'], ['card', 'card payments'], ['save', 'to savings'], ['loan', 'loans'], ['transfer', 'transfers'], ['adjust', 'adjustments']]
      .filter(([kind]) => (k[kind] || 0) < 0).map(([kind, label]) => `${money(-k[kind], true)} ${label}`);
    const incomes = cash.events.filter((e) => e.kind === 'income');
    const paydayText = cash.payday ? `your ${shortDate(cash.payday)} paycheck` : shortDate(cash.endDate);
    let banner;
    if (cash.low < 0) {
      banner = h('div', { class: 'lbt-verdict err' },
        h('span', { class: 'lbt-verdict-badge err' }, h('span', { class: 'lbt-verdict-icon', 'aria-hidden': 'true' }, '!'), 'Runs short'),
        h('div', { class: 'lbt-verdict-text' },
          h('div', null, `Checking drops to ${money(cash.low, true)} on ${shortDate(cash.lowDate)}, before ${paydayText}.`),
          h('div', { class: 'lbt-muted lbt-small' }, `${cash.roomNextDate ? `It's back to ${money(cash.roomNext, true)} free from ${shortDate(cash.roomNextDate)}. ` : ''}Move money in before ${shortDate(cash.lowDate)}, or push a payment or transfer later.`),
        ));
    } else {
      const later = cash.roomNextDate ? `, and ${money(cash.roomNext, true)} from ${shortDate(cash.roomNextDate)}` : '';
      const tone = cash.roomNow < 100 * 10000 ? 'warn' : 'ok';
      banner = h('div', { class: `lbt-verdict ${tone}` },
        h('span', { class: `lbt-verdict-badge ${tone}` }, h('span', { class: 'lbt-verdict-icon', 'aria-hidden': 'true' }, tone === 'ok' ? '✓' : '!'), tone === 'ok' ? 'Covered' : 'Tight'),
        h('div', { class: 'lbt-verdict-text' },
          h('div', null, `You can spend ${money(cash.roomNow, true)} from checking now without it going below $0 before ${paydayText}${later}.`),
          h('div', { class: 'lbt-muted lbt-small' }, `Lowest point ${money(cash.low, true)} on ${shortDate(cash.lowDate)}, after everything scheduled, first-of-the-month bills included.`),
        ));
    }
    const stat = (label, value, sub, cls) => h('div', { class: 'lbt-stat' }, h('div', { class: 'lbt-label' }, label), h('div', { class: `lbt-big${cls ? ` ${cls}` : ''}` }, value), h('div', { class: 'lbt-sub' }, sub));
    const stats = h('div', { class: 'lbt-stats' },
      stat('Today', money(cash.start, true), 'pending included'),
      stat('Coming in', money(cash.inflow, true), incomes.length ? incomes.slice(0, 2).map((e) => `${shortDate(e.date)}: ${money(e.amount, true)}`).join(' · ') + (incomes.length > 2 ? ` · +${incomes.length - 2} more` : '') : 'nothing dated yet'),
      stat('Going out', money(cash.outflow, true), outParts.length ? outParts.join(' · ') : 'nothing dated yet'),
      stat('Lowest point', money(cash.low, true), `on ${shortDate(cash.lowDate)} · ${money(cash.end, true)} left on ${shortDate(cash.endDate)}${cash.payday ? ', before payday' : ''}`, cash.low < 0 ? 'lbt-bad' : null),
    );
    const LIMIT = 12;
    const shown = view.showAllCash ? cash.events : cash.events.slice(0, LIMIT);
    const rows = [];
    let lastYm = null;
    for (const e of shown) {
      const ym = e.date.slice(0, 7);
      if (lastYm && ym !== lastYm) {
        rows.push(h('tr', { class: 'lbt-monthrow' }, h('td', { colspan: '5' },
          new Date(`${e.date}T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
          h('span', { class: 'lbt-muted' }, ` · starts at ${money(cash.monthEndBalance, true)}`))));
      }
      lastYm = ym;
      rows.push(h('tr', null,
        h('td', null, weekdayDate(e.date)),
        h('td', { class: 'name' }, e.kind === 'card' ? `Payment to ${e.other}` : e.kind === 'save' || e.kind === 'loan' || (e.kind === 'transfer' && e.other) ? `${e.amount < 0 ? 'To' : 'From'} ${e.other}` : e.payee || h('span', { class: 'lbt-muted' }, e.kind === 'transfer' ? 'Transfer' : '—'),
          h('div', { class: 'lbt-muted lbt-xs' }, e.account)),
        h('td', null, h('span', { class: `lbt-pill${e.kind === 'income' ? ' ok' : ''}` }, CASH_KIND[e.kind] || e.kind)),
        h('td', { class: 'num' }, h('span', { class: e.amount > 0 ? 'lbt-in' : null }, money(e.amount))),
        h('td', { class: 'num' }, amt(e.balance)),
      ));
    }
    const table = cash.events.length
      ? h('div', { class: 'lbt-tablewrap' },
          h('table', null,
            h('thead', null, h('tr', null, h('th', null, 'Date'), h('th', null, 'What'), h('th', null, 'Type'), h('th', { class: 'num' }, 'Amount'), h('th', { class: 'num' }, 'Balance after'))),
            h('tbody', null, rows),
          ))
      : h('div', { class: 'lbt-empty' }, 'Nothing else is dated on these accounts yet.');
    const more = cash.events.length > LIMIT
      ? h('div', { class: 'lbt-card-foot' }, h('button', { class: 'lbt-btn', type: 'button', onclick: () => { view.showAllCash = !view.showAllCash; render(); } }, view.showAllCash ? 'Show fewer' : `Show all ${cash.events.length}`))
      : null;
    return h('div', { class: 'lbt-card' }, head, picker.chips, banner, stats, h('div', { class: 'lbt-card-body' }, cashChart(cash)), table, more);
  }

  function upcomingCard(p) {
    const list = p.upcoming;
    const head = h('div', { class: 'lbt-card-head' },
      h('div', null,
        h('h3', { class: 'lbt-subtitle' }, 'Still to come this month'),
        h('p', { class: 'lbt-muted lbt-small', style: 'margin:0' }, 'Transactions dated after today, pending ones included (transfers left out)'),
      ),
    );
    if (!list.length) return h('div', { class: 'lbt-card' }, head, h('div', { class: 'lbt-empty' }, 'Nothing else is dated this month.'));
    const LIMIT = 12;
    const shown = view.showAllUpcoming ? list : list.slice(0, LIMIT);
    const tbody = h('tbody');
    for (const u of shown) {
      const where = u.kind === 'income' ? 'Income' : u.kind === 'unassigned' ? 'No bucket' : u.buckets.map((b) => b.name).join(', ');
      tbody.append(
        h('tr', null,
          h('td', null, weekdayDate(u.date)),
          h('td', { class: 'name' }, u.payee || h('span', { class: 'lbt-muted' }, '—')),
          h('td', { class: u.kind === 'bucket' ? null : 'lbt-muted' }, where),
          h('td', { class: 'num' }, h('span', { class: u.amount > 0 ? 'lbt-in' : null }, money(u.amount))),
        ),
      );
    }
    const more = list.length > LIMIT
      ? h('div', { class: 'lbt-card-foot' }, h('button', { class: 'lbt-btn', type: 'button', onclick: () => { view.showAllUpcoming = !view.showAllUpcoming; render(); } }, view.showAllUpcoming ? 'Show fewer' : `Show all ${list.length}`))
      : null;
    return h('div', { class: 'lbt-card' },
      head,
      h('div', { class: 'lbt-tablewrap' },
        h('table', null,
          h('thead', null, h('tr', null, h('th', null, 'Date'), h('th', null, 'Payee'), h('th', null, 'Bucket'), h('th', { class: 'num' }, 'Amount'))),
          tbody,
        ),
      ),
      more,
    );
  }

  // ---------- page ----------

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { if (view.root && view.drawChart) view.drawChart(); }, 150);
  });

  globalThis.LBWPacing = {
    title: 'Pacing',
    setData(budgetId, data) {
      if (view.budgetId !== budgetId) {
        view.budgetId = budgetId;
        view.prefs = { hiddenCats: [], ...globalThis.LBWStore.get('pacing', budgetId) };
        view.pickerOpen = view.cashPickerOpen = view.showAllUpcoming = view.showAllCash = false;
      }
      view.data = {
        categories: data.categories,
        buckets: data.buckets,
        accounts: data.accounts,
        rows: F.compactTransactions(data.transactions),
        offBudgetAccounts: F.offBudgetIds(data.accounts),
      };
      view.fmt = makeFormatter(data.budget.currency);
      view.fmtCompact = makeCompact(data.budget.currency);
    },
    mount(host) {
      view.root = h('div', { id: 'lbt-pacing-root' });
      host.replaceChildren(view.root);
      render();
    },
    unmount() { view.root = null; view.drawChart = null; },
  };
})();
