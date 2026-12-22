// LBO auction: choose price and debt package, beat rival bidders, then live with the covenants.
import { rng, irr, score, clamp } from './util.js';

export const EBITDA0 = 100, EXIT_MULTIPLE = 10.5, YEARS = 5, FEES = 0.02, MIN_COVER = 2;
const TAX = 0.25, CAPEX = 0.2, DA = 0.18, BASE_GROWTH = 0.07;
// Money is in units where opening EBITDA is 100; the screen scales it to the real company.
export const FICTION = { cur: '£', ebitda: EBITDA0, capex: CAPEX, da: DA };
export const fromFiling = c => ({ cur: '$', ebitda: c.ebitda, capex: c.capex / c.ebitda, da: c.da / c.ebitda, name: c.name });
// Heavy spenders cannot carry this much debt, and a fixed exit multiple would flatter them.
export const suitable = c => c.capex / c.ebitda <= 0.35;
export const BASE_CASE = Array(YEARS).fill(BASE_GROWTH);
export const DOWNSIDE = [0.04, -0.16, -0.04, 0.09, 0.07];

export const seniorRate = x => 0.075 + Math.max(0, x - 3.5) * 0.01;
export const mezzRate = 0.12;
// Lenders set the covenant 30% above opening leverage, then tighten it by 0.4x a year.
export const leverageCovenant = (opening, year) => Math.max(2.5, opening * 1.3 - 0.4 * (year - 1));

export function model({ multiple, senior, mezz }, growth = BASE_CASE, co = FICTION) {
  const ev = multiple * EBITDA0, opening = senior + mezz, sr = seniorRate(senior);
  let S = senior * EBITDA0, M = mezz * EBITDA0, e = EBITDA0;
  const equity = ev * (1 + FEES) - S - M, flows = [-equity], years = [];
  for (let y = 1; y <= YEARS; y++) {
    const prev = e;
    e *= 1 + growth[y - 1];
    const interest = S * sr + M * mezzRate;               // on opening balances
    const tax = Math.max(0, TAX * (e * (1 - co.da) - interest));
    const fcf = e * (1 - co.capex) - 0.1 * (e - prev) - tax - interest;
    S -= fcf;                                             // full cash sweep; a shortfall draws the facility
    if (S < 0) { M += S; S = 0; }
    let debt = S + M;
    const limit = leverageCovenant(opening, y), leverage = debt / e, cover = interest > 0 ? e / interest : 99;
    const nextRate = debt > 0 ? (S * sr + M * mezzRate) / debt : sr;
    const allowed = Math.min(limit * e, cover < MIN_COVER ? e / (MIN_COVER * nextRate) : Infinity);
    const breach = leverage > limit || cover < MIN_COVER, cure = breach ? Math.max(0, debt - allowed) : 0;
    S -= cure; if (S < 0) { M += S; S = 0; }
    debt -= cure;
    years.push({ year: y, ebitda: e, interest, fcf, debt, leverage, limit, cover, breach, cure });
    flows.push(-cure);
  }
  const exitEquity = Math.max(0, e * EXIT_MULTIPLE - S - M);
  flows[YEARS] += exitEquity;
  const invested = equity + years.reduce((a, y) => a + y.cure, 0);
  return { ev, equity, opening, years, flows, exitEquity, irr: irr(flows), moic: exitEquity / invested, breaches: years.filter(y => y.breach).length };
}

// Highest price that still returns the target on a standard debt package. Rivals can do this sum too.
export function fairMultiple(co, target = 0.165) {
  let lo = 2, hi = 20;
  for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (model({ multiple: m, senior: 3.5, mezz: 1 }, BASE_CASE, co).irr > target) lo = m; else hi = m; }
  return lo;
}

export function newLbo(seed, co = FICTION) {
  const shift = co === FICTION ? 0 : fairMultiple(co) - fairMultiple(FICTION);
  const r = rng(seed), downturn = r() < 0.5, at = r.int(1, 2);
  return {
    seed, r, co, shift, round: 1, maxRounds: 5, bids: [], over: false, outcome: null,
    rivals: [{ name: 'Trade buyer', limit: shift + r.between(9.2, 11.2), bid: shift + r.between(8.4, 8.9) }, { name: 'Rival fund', limit: shift + r.between(9, 10.5), bid: shift + r.between(8.5, 9) }],
    actual: Array.from({ length: YEARS }, (_, i) => downturn && i === at ? r.between(-0.2, -0.1) : 0.065 + 0.025 * r.normal()),
    downturn,
  };
}

// Sellers mark down bids that rely on aggressive debt: the financing might not arrive.
export const certainty = d => Math.max(0, d.senior + d.mezz - 5.5) * 0.2;
export const topRival = s => [...s.rivals].filter(r => !r.out).sort((a, b) => b.bid - a.bid)[0];

export function bid(s, deal) {
  if (s.over) return;
  const mine = deal.multiple - certainty(deal);
  s.bids.push({ round: s.round, ...deal, effective: mine });
  for (const r of s.rivals) {
    if (r.out || r.bid > mine) continue;
    const next = mine + s.r.between(0.1, 0.3);
    if (next <= r.limit) r.bid = next; else r.out = true;
  }
  const top = topRival(s);
  if (!top) return finish(s, deal);
  s.round++;
  if (s.round > s.maxRounds) { s.over = true; s.outcome = { won: false, forced: true, price: top.bid, deal }; }
}
export function walk(s, deal) { s.over = true; const top = topRival(s); s.outcome = { won: false, price: top ? top.bid : deal.multiple, deal }; }
function finish(s, deal) { s.over = true; s.outcome = { won: true, deal, plan: model(deal, BASE_CASE, s.co), result: model(deal, s.actual, s.co) }; }

export function debrief(s) {
  const o = s.outcome, pct = x => `${(x * 100).toFixed(1)}%`;
  if (!o.won) {
    const would = model({ ...o.deal, multiple: Math.max(...s.rivals.map(r => r.limit)) }, s.actual, s.co), good = would.irr < 0.18;
    return {
      score: good ? 75 : 35, headline: null,
      lines: [
        o.forced ? 'The seller closed the process with you behind the top bid.' : 'You walked away.',
        `Matching the last rival’s limit with your debt package would have returned ${pct(would.irr)} a year in what actually happened.`,
        good ? 'That is below an 18% hurdle, so losing this auction was the right result.' : 'That clears an 18% hurdle. There was room to pay more.',
      ],
    };
  }
  const { plan, result } = o, cures = result.years.reduce((a, y) => a + y.cure, 0), lines = [`You won at ${o.deal.multiple.toFixed(1)}x. The base case said ${pct(plan.irr)} a year; the deal returned ${pct(result.irr)}.`];
  const worst = [...result.years].sort((a, b) => (a.limit - a.leverage) - (b.limit - b.leverage))[0];
  if (result.breaches) lines.push(`You breached covenants in ${result.breaches} year${result.breaches > 1 ? 's' : ''} and put in ${s.co.cur}${Math.round(cures * s.co.ebitda / EBITDA0).toLocaleString('en-GB')}m more equity to fix it. Less debt at signing would have cost less than that.`);
  else lines.push(`No covenant breach. Your tightest point was year ${worst.year}, with ${(worst.limit - worst.leverage).toFixed(1)}x of headroom.`);
  lines.push(s.downturn ? 'A downturn hit during the hold. That is the case the covenant headroom is for.' : 'Trading held up. The same package in a downturn would have looked different.');
  return { score: score(clamp(25 + result.irr * 300, 0, 100) - result.breaches * 5), headline: result.irr, lines };
}
