/** Connect screen, tabs, budget picker and loading. */
(function () {
  'use strict';

  const Api = globalThis.LBWApi;
  const Store = globalThis.LBWStore;
  const PAGES = { pacing: globalThis.LBWPacing, fire: globalThis.LBWFire, monte: globalThis.LBWMonte };
  const SITE = document.title;
  const $ = (id) => document.getElementById(id);

  const state = {
    key: null,
    budgets: [],
    budget: null, // the one chosen in the picker
    shown: null, // id of the budget whose data is on screen
    page: null,
    run: 0, // goes up with every load, so a slow older one can't overwrite a newer one
  };

  // ---------- screens ----------

  function showConnect(message) {
    $('app').hidden = true;
    $('connect').hidden = false;
    connectError(message);
    document.title = SITE;
  }

  function connectError(message) {
    $('connect-error').textContent = message || '';
    $('connect-error').hidden = !message;
    if (message) $('key').setAttribute('aria-invalid', 'true');
    else $('key').removeAttribute('aria-invalid');
  }

  function showApp() {
    $('connect').hidden = true;
    $('app').hidden = false;
  }

  /** A message in place of the page (nothing loaded yet) or above it (a refresh failed). */
  function showStatus(text, { retry = false, busy = false } = {}) {
    $('status').hidden = !text;
    $('status').classList.toggle('busy', busy);
    $('status-text').textContent = text || '';
    $('retry').hidden = !retry;
  }

  // ---------- pages ----------

  const wanted = () => (Object.hasOwn(PAGES, location.hash.slice(1)) ? location.hash.slice(1) : 'pacing');

  function showPage() {
    const name = wanted();
    for (const a of document.querySelectorAll('.tabs a')) {
      if (a.hash === `#${name}`) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
    document.title = `${PAGES[name].title} · ${SITE}`;
    if (!state.shown) return;
    if (state.page && state.page !== name) PAGES[state.page].unmount();
    state.page = name;
    PAGES[name].mount($('page'));
  }

  function clearPage() {
    if (state.page) PAGES[state.page].unmount();
    state.page = null;
    state.shown = null;
    $('page').replaceChildren();
    $('updated').textContent = '';
  }

  // ---------- data ----------

  async function loadBudget() {
    const run = ++state.run;
    const { key, budget } = state;
    if (state.shown !== budget.id) clearPage();
    $('refresh').disabled = true;
    showStatus(state.shown ? '' : 'Loading your budget…', { busy: true });
    try {
      const data = await Api.load(key, budget);
      if (run !== state.run) return;
      for (const page of Object.values(PAGES)) page.setData(budget.id, data);
      state.shown = budget.id;
      showStatus('');
      $('updated').textContent = `Updated ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
      showPage();
    } catch (e) {
      if (run !== state.run) return;
      if (e.kind === 'key') return disconnect(e.message);
      if (!(e instanceof Api.ApiError)) console.error(e);
      showStatus(e instanceof Api.ApiError ? e.message : 'Something went wrong while working out this budget. Try again, or pick another budget.', { retry: true });
    } finally {
      if (run === state.run) $('refresh').disabled = false;
    }
  }

  function useBudgets(budgets) {
    state.budgets = budgets;
    const last = Store.getLastBudget();
    state.budget = budgets.find((b) => b.id === last) || budgets[0];
    $('budget').replaceChildren(...budgets.map((b) => new Option(b.name, b.id, false, b === state.budget)));
    $('budget').hidden = budgets.length < 2;
    $('budget-name').hidden = budgets.length > 1;
    $('budget-name').textContent = state.budget.name;
  }

  function disconnect(message) {
    state.run++;
    state.key = null;
    state.budgets = [];
    state.budget = null;
    Store.clearKey();
    clearPage();
    showConnect(typeof message === 'string' ? message : '');
    $('key').value = '';
    $('key').focus();
  }

  /** Someone coming back with a saved key. */
  async function resume() {
    const run = ++state.run;
    showApp();
    showPage();
    showStatus('Loading your budget…', { busy: true });
    try {
      const budgets = await Api.budgets(state.key);
      if (run !== state.run) return;
      if (!budgets.length) return disconnect('This key works, but there are no budgets on the account yet.');
      useBudgets(budgets);
      await loadBudget();
    } catch (e) {
      if (run !== state.run) return;
      if (e.kind === 'key') return disconnect(e.message);
      showStatus(e.message, { retry: true });
    }
  }

  const reload = () => (state.budget ? loadBudget() : resume());

  // ---------- wiring ----------

  $('connect-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const key = $('key').value.trim();
    if (!key) return connectError('Paste your read-only key first.');
    if (/^lbrw_/i.test(key)) return connectError('That key can change your budget. Create a read-only one instead; it starts with lbro_.');
    if (!/^lbro_[\w-]+$/i.test(key)) return connectError("That doesn't look like a read-only key. It should start with lbro_.");
    connectError('');
    $('connect-button').disabled = true;
    $('connect-button').textContent = 'Connecting…';
    try {
      const budgets = await Api.budgets(key);
      if (!budgets.length) return connectError('This key works, but there are no budgets on the account yet.');
      state.key = key;
      Store.setKey(key, $('remember').checked);
      $('key').value = '';
      useBudgets(budgets);
      showApp();
      showPage();
      loadBudget();
    } catch (err) {
      connectError(err.message);
    } finally {
      $('connect-button').disabled = false;
      $('connect-button').textContent = 'Connect';
    }
  });

  $('budget').addEventListener('change', () => {
    state.budget = state.budgets.find((b) => b.id === $('budget').value);
    Store.setLastBudget(state.budget.id);
    loadBudget();
  });
  $('refresh').addEventListener('click', reload);
  $('retry').addEventListener('click', reload);
  $('disconnect').addEventListener('click', disconnect);
  window.addEventListener('hashchange', () => { if (state.key) showPage(); });

  state.key = Store.getKey();
  if (state.key) resume();
  else showConnect();
})();
