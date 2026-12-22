# Finance simulation lab

Six playable simulators for practising finance decisions under pressure. Each session ends with a score and a debrief on what helped or hurt you.

It runs in the browser with no build step, no dependencies and no account.

| Simulator | What you practise |
|---|---|
| Order book | Walking a live book, quoting both sides, pricing block tenders, managing inventory |
| Macro shocks | Reading a headline against consensus, choosing a side and size in 12 seconds |
| Options week | Futures and options through a scheduled event: time decay, volatility collapse, margin |
| LBO auction | Price and debt package against rival bidders, then five years of covenant tests |
| M&A deal | DCF valuation, then negotiating price, stock, earn-out and break fee |
| Capital plan | Eight quarters of projects, debt, buybacks and share issues through a slump |

Each scenario has a number. Share it, and someone else faces the same starting conditions.

## Real data

### Nifty 50 weeks

Options week can replay a real Nifty 50 week. You trade five actual sessions without knowing which week they are, and the debrief reveals the dates.

A GitHub Action runs `scripts/fetch_nifty.py` after each NSE close. It uses [yfinance](https://github.com/ranaroussi/yfinance) to fetch the index and appends new daily percentage moves to `data/nifty.json`. Saved days are never rewritten. If Yahoo returns nothing or something implausible, the job fails and the site keeps the last good file.

Real weeks also show 20 and 50-day averages, Bollinger Bands and RSI, calculated from those daily moves. The debrief compares the opening signal with how often it has worked across the whole history.

- **Real:** each day's close-to-close move.
- **Modelled:** movement within the day, and all option prices. Implied volatility starts from the previous 20 days plus 10%.

### Real companies

LBO auction and M&A deal can use real US companies. `scripts/fetch_sec.py` reads each one's latest annual report from [SEC EDGAR](https://www.sec.gov/search-filings), which is public information, and saves the figures to `data/companies.json`. A company is dropped if a figure is missing or if operating cash flow is far from EBITDA, because that usually means a write-down has distorted EBITDA.

- **Real:** revenue, EBITDA (operating income plus depreciation and amortisation, with no adjustments), capex, free cash flow, debt excluding leases, and cash.
- **Invented:** prices, market values, bidders, boards, synergies and future performance. None of these companies is known to be for sale, and none is linked to this project.

### Terms

yfinance is unofficial and not affiliated with Yahoo. Yahoo's data is intended for personal use, so check its terms before reusing the file.

## Run it

```bash
npm start
```

Then open http://localhost:8080. The page uses JavaScript modules, so opening `index.html` directly from disk will not work.

## Test it

```bash
npm test
npm run test:data
```

This needs Node 22 or later. The tests check the models against reference values (Black-Scholes, put-call parity, a growing perpetuity, IRR). They also play hundreds of seeded games to confirm that good decisions beat bad ones.

## How it is built

- `js/engine/` holds the models. They are plain functions with seeded randomness and no page code.
- `js/ui/` holds one screen per simulator, plus shared charts and controls in `kit.js`.

## Simplifications

- **Data is simulated**, except for real Nifty weeks and company filings. There are no live prices, and rival desks, bidders and boards follow simple rules.
- **Options:** European exercise, zero interest rates, scenario-based margin and simplified charges. These are not any exchange’s real rules.
- **LBO:** full cash sweep, interest on opening balances, and a fixed 10.5x exit multiple.
- **M&A:** a five-year DCF with constant growth. Both sides’ earn-out odds are fixed.
- **Capital plan:** fair value uses a fixed 8x EBITDA multiple.

The topic list was inspired by commercial training simulations. This is an independent project with its own code and scenarios, and is not affiliated with any of them.

For practice only. This is not investment advice.
