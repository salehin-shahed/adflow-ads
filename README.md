# AdFlow — Ad Budget, ROAS & Funnel Forecaster

**Live demo:** https://salehin-shahed.github.io/adflow-ads/
**Repo:** https://github.com/salehin-shahed/adflow-ads

Know if your ads will make money — before you spend. AdFlow is a free planning
tool for small businesses (dental clinics, cleaning companies, salons, online
shops) that forecasts the whole advertising funnel from budget to profit, and
gives a plain-English verdict: scale, fix, or pause.

Built by [Salehin Shahed](https://github.com/salehin-shahed), Founder of
[FlowCraft Agency](https://flowcraftagency.webflow.io/), as part of a
one-real-project-a-day series. Every project doubles as a portfolio demo and a
sellable service or lead magnet for small businesses.

## What it does

- **Four demo businesses** (dental, cleaning, salon, e-commerce) with realistic
  starting numbers — every input is editable and saved in your browser.
- **Full funnel forecast** — impressions → clicks → leads → customers →
  first-sale and lifetime revenue, from budget, CPC, CTR, landing-page
  conversion, close rate, ticket size, gross margin and lifetime purchases.
- **Break-even maths** — break-even cost per customer and break-even ROAS, so
  you always know the line real campaigns must stay under.
- **Campaign health score (0–100)** with a transparent breakdown:
  profitability 40, lifetime value vs acquisition cost 25, page conversion 20,
  close rate 15.
- **Conservative / expected / optimistic scenarios** at the same budget — if
  even the conservative case profits, the plan is sturdy.
- **Channel budget allocator** — splits the budget across Google Search, Meta,
  TikTok and LinkedIn in $10 steps, always funding the best extra profit,
  with diminishing returns as each audience saturates. If extra spend would
  lose money, it recommends holding it back.
- **Goal calculator** — work backwards from "I want 40 customers a month" to
  the leads, clicks, impressions and budget required.
- **Sensitivity chart** — hand-drawn canvas chart of gross profit against
  landing-page conversion rate, with the break-even point marked.
- **Real campaigns tracker** — log actual spend/clicks/leads/customers/revenue
  and get Scale / Watch / Pause verdicts against your break-even ROAS, plus
  blended totals and CSV export.
- **Client-ready report** — one click copies a plain-English plan you can paste
  into an email or proposal; print stylesheet for PDF.
- **Advice engine** — rule-based next steps (fix conversion first, pause
  losing campaigns, raise lifetime value, scale in 20% steps).

## Tech

Pure HTML, CSS and vanilla JavaScript. No framework, no build step, no
dependencies, no network calls, no external images or fonts. Data persists in
`localStorage`; nothing leaves the browser.

## Run it

Open `index.html` in any browser, or serve the folder:

```bash
npx serve .
```

## Honest note

All demo businesses, channel benchmarks and campaigns are fictional sample
data. Forecasts are estimates for planning — real results depend on your
offer, creative, reviews and follow-up speed.
