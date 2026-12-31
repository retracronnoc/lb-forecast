/**
 * Liquid Budget Developer API, called straight from the browser.
 *
 * The key only ever goes into the Authorization header of requests to
 * liquidbudget.com, and only GET requests are made. index.html's
 * Content-Security-Policy stops the page from connecting anywhere else.
 */
(function () {
  'use strict';

  const API = 'https://www.liquidbudget.com/developer';

  class ApiError extends Error {
    constructor(message, kind) {
      super(message);
      this.kind = kind; // 'key' (rejected), 'limit', 'network' or 'other'
    }
  }

  async function get(key, path) {
    let res;
    try {
      res = await fetch(API + path, {
        headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
        credentials: 'omit', // never the Liquid Budget sign-in, only the key
        cache: 'no-store', // don't leave budget data in the browser's cache
        referrerPolicy: 'no-referrer',
      });
    } catch {
      throw new ApiError("Couldn't reach Liquid Budget. Check your connection and try again.", 'network');
    }
    // The docs say 401 for a bad key; in practice it answers 403.
    if (res.status === 401 || res.status === 403) throw new ApiError("Liquid Budget didn't accept this key. It may be mistyped, or replaced by a newer one.", 'key');
    if (res.status === 429) throw new ApiError("You've reached Liquid Budget's limit of 100 requests an hour. Wait a while, then refresh.", 'limit');
    if (!res.ok) throw new ApiError(`Liquid Budget returned an error (HTTP ${res.status}). Try again in a moment.`, 'other');
    try {
      return await res.json();
    } catch {
      throw new ApiError("Liquid Budget sent back something this page couldn't read. Try again in a moment.", 'other');
    }
  }

  /**
   * The pages expect a loan at 6.5% as 6.5, which is how Liquid Budget's app
   * stores it. The API docs show 0.2199 for a 21.99% card, so if every rate in
   * the budget is that small, read them as fractions.
   */
  function rateScale(accounts) {
    const rates = accounts.map((a) => Math.abs(Number(a.interestRate) || 0)).filter(Boolean);
    return rates.length && Math.max(...rates) < 0.4 ? 100 : 1;
  }

  /** Fill in what the pages rely on and the API leaves out or spells differently. */
  function normalize({ budget, accounts, categories, buckets, transactions }) {
    const scale = rateScale(accounts);
    const balance = new Map();
    for (const t of transactions) balance.set(t.accountId, (balance.get(t.accountId) || 0) + t.amount);
    return {
      budget,
      transactions,
      accounts: accounts.map((a) => ({
        ...a,
        // An older, general type the API can still return; the sign of the balance says which it is.
        type: a.type === 'OFF_BUDGET' ? ((balance.get(a.id) || 0) < 0 ? 'OFF_BUDGET_LIABILITY' : 'OFF_BUDGET_ASSET') : a.type,
        interestRate: a.interestRate == null ? undefined : Math.round(Number(a.interestRate) * scale * 1000) / 1000,
      })),
      // No position field: keep the order the API lists them in.
      categories: categories.map((c, position) => ({ position, ...c })),
      buckets: buckets.map((b, position) => ({ position, ...b })),
    };
  }

  globalThis.LBWApi = {
    ApiError,
    budgets: (key) => get(key, '/budget'),
    async load(key, budget) {
      const b = `/budget/${encodeURIComponent(budget.id)}`;
      const [accounts, categories, buckets, transactions] = await Promise.all([
        get(key, `${b}/account`),
        get(key, `${b}/category`),
        get(key, `${b}/bucket`),
        get(key, `${b}/transaction`),
      ]);
      return normalize({ budget, accounts, categories, buckets, transactions });
    },
  };
})();
