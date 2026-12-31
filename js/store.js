/**
 * What this site keeps in the browser. The key goes in sessionStorage (gone
 * when the tab closes) unless "Remember" is ticked, then localStorage. Page
 * choices, such as FIRE assumptions, are in localStorage per budget. Budget
 * data itself is only ever held in memory.
 */
(function () {
  'use strict';

  const PREFIX = 'lbw:';
  const KEY = `${PREFIX}key`;

  // Storage can be blocked or full; the site still works for the visit.
  const attempt = (fn, fallback = null) => {
    try {
      return fn();
    } catch {
      return fallback;
    }
  };

  const read = (name, fallback) => attempt(() => JSON.parse(localStorage.getItem(PREFIX + name)), null) ?? fallback;
  const write = (name, value) => attempt(() => localStorage.setItem(PREFIX + name, JSON.stringify(value)));

  globalThis.LBWStore = {
    get: (page, budgetId) => read(`${page}:${budgetId}`, {}),
    set: (page, budgetId, value) => write(`${page}:${budgetId}`, value),

    getLastBudget: () => read('budget', null),
    setLastBudget: (id) => write('budget', id),

    getKey: () => attempt(() => sessionStorage.getItem(KEY)) || attempt(() => localStorage.getItem(KEY)),
    setKey(key, remember) {
      this.clearKey();
      attempt(() => (remember ? localStorage : sessionStorage).setItem(KEY, key));
    },
    clearKey() {
      attempt(() => sessionStorage.removeItem(KEY));
      attempt(() => localStorage.removeItem(KEY));
    },
  };
})();
