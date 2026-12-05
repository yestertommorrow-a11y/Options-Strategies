# OptionStrat Pro — Color Lab

A single-page options strategy visualiser: build multi-leg strategies, see the payoff diagram,
Greeks and a price × time scenario grid, and compare two strategies under the same assumptions.
Everything is calculated in your browser with Black-Scholes (continuous dividend yield).

**Live app:** https://yestertommorrow-a11y.github.io/Options-Strategies/

> **Not investment advice.** This is an analysis tool. It cannot place orders. Prices come from
> free, delayed public sources and may be wrong or stale; verify against your broker before
> relying on any number.

## What it does

- Strategy templates (verticals, iron condor/butterfly, straddle, strangle, calendars, covered
  call, protective put, jade lizard, …) and fully custom legs, with undo.
- Payoff at first expiry and at any elapsed time / IV shift, per-leg curves, breakevens,
  max profit / loss, Greeks, and a scenario grid you can export as CSV (with its assumptions).
- Shared pricing assumptions: interest rate, dividend yield, option and stock commissions,
  slippage. Entry premiums stay fixed when assumptions change.
- Data provenance on every leg (market midpoint, model, manual, imported) with timestamps.
- Save strategies (session only, or opt-in `localStorage`), export/import them as JSON.
- Share a strategy as a link (the data stays in the link's `#` fragment; nothing is uploaded),
  copy a plain-text summary, or save the payoff chart as a PNG (share sheet on phones).
- Expected-move band (±1σ to first expiry), a what-if calculator with presets, a time-decay
  chart with the 50%-profit day, Greeks by leg, breakeven distance from spot, an A-vs-B overlay
  chart (zoom presets), max return on risk, and whole-position tools (size ×2 / ½, size to a
  risk budget, shift all strikes, roll expiries ±7 days). Saved strategies carry an optional
  thesis note, show their modeled P/L at today's spot, can be filtered, sorted, backed up to
  one JSON file and restored, and can be compared against the builder. The scenario grid has ±5/20/40% ranges.
- A price check for entries far from the model (typos, stale quotes), a one-tap chart reset,
  and a payoff axis in dollars or percent of capital at risk.
- Plain-language Greeks, an early-assignment watch for short in-the-money options, 50% target /
  stop levels on the payoff chart, Flip side, and undo / redo for leg edits.
- Leg editor shows each expiry's calendar date (weekends flagged, one tap to the Friday before)
  and can reorder legs; the chart can overlay the same-delta stock line. The phone dock marks
  the section you are reading; reduced-motion settings are respected.
- Breakevens over time under the chart (also in Copy summary); keyboard keys for the chart's
  day and IV sliders; Collar, Cash-Secured Put and Call Butterfly templates, each template with
  a one-line description. On phones the toolbars are compact and wide tables keep their first
  column in view.
- Phones: a bottom dock with max profit / loss and jumps to Legs / Chart / Scenarios,
  collapsible info panels, compact one-line legs, swipe the chart sideways to move time,
  recent-ticker chips. Laptops: Print / PDF report. Laptops: keyboard shortcuts (`/`, `L`, `C`, `S`, `?`, Ctrl+Z).
- Installable (Add to Home Screen / Install app) and usable offline after the first visit. Only
  the app's own files and code libraries are cached, never quotes or tickers.
- Optional, off-by-default LLM helpers (price lookup and Python code generation) that require
  your own endpoint and human verification.

## Data and privacy

- Quotes come from Yahoo Finance and option chains from CBOE's free delayed feed. Browsers can't
  call them directly, so requests go through public relays (`r.jina.ai`, `api.allorigins.win`,
  `api.codetabs.com`). **The relays see every ticker you load.** SPY is fetched automatically when
  the page opens.
- The page loads its libraries from `cdn.tailwindcss.com`, `esm.sh`, `unpkg.com` and Google Fonts.
- Saved strategies stay in your browser. The full list of data flows is in the app's
  Charter panel.

## Run locally

Open `outputs/optionstrat_color_lab.html` in a modern browser, or serve the folder:

```
python -m http.server 8765
```

then visit http://localhost:8765/.

## Tests

Requires Node.js. The checks compile the app with Babel standalone 7.26.0, which is not stored in
the repository:

```
curl -L -o work/babel.min.cjs https://unpkg.com/@babel/standalone@7.26.0/babel.min.js
node run-review-checks.cjs
```

The runner compiles the React source, does a mocked render and runs over 170 logic checks
(regression, scenario, priority and review-fix suites). Without a separate Node.js install, VS Code's
bundled runtime works too: in PowerShell, `$env:ELECTRON_RUN_AS_NODE=1` and then run
`& "$env:LOCALAPPDATA\Programs\Microsoft VS Code\Code.exe" run-review-checks.cjs`. Browser behaviour is not covered by these
checks; see the review notes for what was verified in a browser.

## Review notes

[`CLAUDE_FINDINGS.txt`](CLAUDE_FINDINGS.txt) is an independent review of the app: the defects
found, how each was fixed and tested, browser verification results, modelling limitations, and
what remains unverified (notably the live CBOE chain, which was unreachable through the relays
during the review).

## Layout

| Path | What |
|---|---|
| `index.html` | GitHub Pages entry; redirects to the app |
| `outputs/optionstrat_color_lab.html` | The application (single HTML file) |
| `outputs/manifest.webmanifest`, `outputs/sw.js`, `outputs/icon*` | Install and offline support |
| `run-review-checks.cjs` | Runs all checks |
| `work/*.cjs` | Test suites and harnesses |
| `CLAUDE_FINDINGS.txt` | Review findings, fixes and verification log |
