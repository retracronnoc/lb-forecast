# Pacing & FIRE for Liquid Budget (Unofficial)

A static web page with three views of a [Liquid Budget](https://www.liquidbudget.com) budget, carried over from the Toolkit for Liquid Budget extension:

- **Pacing:** how this month's spending compares with your usual pace, cash until the next paycheck, and which buckets need attention.
- **FIRE Forecast:** progress to financial independence, when you could stop working, and how much the assumptions matter.
- **Monte Carlo:** that same plan run through real market history: how often it works, whether it fails because the money ran out or because it was locked away, and what you could spend.

Enter a read-only API key and the page reads the budget straight from Liquid Budget's Developer API. There is no server and no build step.

Not made, endorsed or supported by Liquid Budget. Not financial advice.

## Put it on GitHub Pages

1. Create a repository on GitHub and push these files to its `main` branch, with `index.html` at the top level.
2. In the repository, open **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, then `main` and `/ (root)`, and save.
4. After a minute or so the site is at `https://<your-username>.github.io/<repository>/`.

When you change a file in `css` or `js`, also raise the number in every `?v=` in `index.html` (find and replace `?v=3` with `?v=4`, and so on). Browsers keep old copies for 10 minutes, and without this a new page can run with old styles or scripts.

## Get a key

In Liquid Budget, open **Developer API → API Tokens** and create a **read-only** token (it starts with `lbro_`). Only one read-only token can be active at a time, so if the extension already uses one, use that same token here. Making a new one stops the old one working.

## Privacy

- The key is sent only to `www.liquidbudget.com`. A Content-Security-Policy in `index.html` blocks connections to anywhere else, and the page loads no outside scripts, fonts or analytics.
- The key lasts until the tab closes. With **Remember the key in this browser** ticked, it stays in the browser's local storage until **Forget key** is pressed.
- Budget data is held in memory only. Page choices, including FIRE assumptions such as age, stay in local storage, and **Forget key** doesn't remove them. So does the light or dark choice, when it differs from the device's setting.
- Read-write keys (`lbrw_`) are refused.
- Every site under the same `<username>.github.io` address shares browser storage, so other pages published from the same account could read a remembered key.

## What the API doesn't include

- **Contributions set on the Projections page.** Enter the monthly total under **Assumptions → Saved outside the budget**.
- **Loan payments set on the Projections page.** The forecast uses the average you actually paid.
- **Quick assign settings.** The extension's quick assign suggestions are left out.

The API allows 100 requests an hour. Opening the page uses five and a refresh uses four; switching tabs uses none.

## Market history

Monte Carlo uses yearly returns from 1928 to 2025 that are part of this site, so nothing extra is fetched. Stocks, 10-year Treasuries and Treasury bills come from [Aswath Damodaran, NYU Stern](https://pages.stern.nyu.edu/~adamodar/New_Home_Page/datafile/histretSP.html), and inflation from the [Minneapolis Fed](https://www.minneapolisfed.org/about-us/monetary-policy/inflation-calculator/consumer-price-index-1913-). To add a year, add a row to `js/lib/market-history.js`.

## Files

| Path | What it is |
| --- | --- |
| `index.html` | The page, and the security policy |
| `js/app.js` | Key screen, tabs, budget picker, loading |
| `js/api.js` | Developer API requests |
| `js/store.js` | What's kept in the browser |
| `js/theme.js` | The light and dark switch |
| `js/pacing.js`, `js/fire.js`, `js/monte.js` | The three pages. Monte Carlo shares the FIRE page's data, assumptions and charts |
| `js/lib/` | The math and market history, copied unchanged from the extension |
| `css/app.css` | Colors, layout, light and dark mode |

To try it locally, run `python3 -m http.server` in this folder and open `http://localhost:8000`.
