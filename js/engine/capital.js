// Capital allocation: eight quarters of projects, debt, buybacks and share issues.
import { rng, score, clamp } from './util.js';

export const QUARTERS = 8, MULTIPLE = 8, COVENANT = 3.5, MIN_CASH = 20, LAG = 2;
const NAMES = ['New distribution hub', 'Plant automation', 'Overseas launch', 'Software platform', 'Bolt-on acquisition', 'Premium product line', 'Warehouse robotics', 'Direct sales team', 'Packaging redesign', 'Data centre move', 'Regional stores', 'Energy retrofit', 'Loyalty scheme', 'Supplier buyout', 'Contract manufacturing', 'Field service arm'];

export function newCapital(seed) {
  const r = rng(seed), names = r.shuffle(NAMES), slump = r.int(3, 5);
  // Everything random is drawn up front, so the passive benchmark faces the same world.
  const world = Array.from({ length: QUARTERS }, (_, q) => ({
    demand: q >= slump && q < slump + 2 ? r.between(0.68, 0.82) : r.between(0.95, 1.07),
    sentiment: clamp((q >= slump && q < slump + 2 ? 0.75 : 1.03) + 0.13 * r.normal(), 0.6, 1.35),
    rate: 0.045 + 0.004 * q * (seed % 2 ? 1 : -0.6),
    projects: [0, 1].map(i => {
      const cost = r.int(6, 18) * 5, stated = cost * r.between(0.13, 0.26);
      return { name: names[q * 2 + i], cost, stated, actual: stated * r.between(0.55, 1.1) };
    }),
  }));
  return { seed, world, q: 0, cash: 110, debt: 320, shares: 100, base: 200, pipeline: [], history: [], breaches: 0, rescues: 0, over: false };
}

const runRate = s => s.base + s.pipeline.filter(p => p.live <= s.q).reduce((a, p) => a + p.actual, 0);
export const netDebt = s => s.debt - s.cash;
export const intrinsic = s => Math.max(0, runRate(s) * MULTIPLE - netDebt(s)) / s.shares;
export const marketPrice = s => intrinsic(s) * s.world[Math.min(s.q, QUARTERS - 1)].sentiment;
export const interestRate = (s, debt = s.debt) => s.world[Math.min(s.q, QUARTERS - 1)].rate + 0.01 + 0.012 * Math.max(0, debt / runRate(s) - 1.5);
// Lenders judge what you can see now: this quarter's demand, annualised.
export const leverage = (debt, cash, ebitda) => (debt - cash) / ebitda;

// plan: {fund:[bool,bool], debt:+draw/-repay, equity:+issue/-buyback} in £m
export function preview(s, plan) {
  const w = s.world[s.q], spend = w.projects.reduce((a, p, i) => a + (plan.fund[i] ? p.cost : 0), 0);
  const repay = Math.max(plan.debt, -s.debt), debt = s.debt + repay;
  const ebitda = runRate(s) / 4;                                   // expected, before demand is known
  const interest = (debt * interestRate(s, debt)) / 4;
  const cash = s.cash - spend + repay + plan.equity + ebitda * 0.55 - interest * 0.75;
  return { spend, debt, cash, interest, leverage: leverage(debt, cash, ebitda * 4) };
}

export function play(s, plan) {
  if (s.over) return null;
  const w = s.world[s.q], px = marketPrice(s), p = preview(s, plan), notes = [];
  if (plan.equity > 0) s.shares += plan.equity / (px * 0.96);
  if (plan.equity < 0) s.shares -= Math.min(s.shares * 0.3, -plan.equity / (px * 1.01));
  const ebitda = (runRate(s) * w.demand) / 4;
  s.debt = p.debt;
  s.cash = p.cash - (runRate(s) / 4 - ebitda) * 0.55;
  w.projects.forEach((x, i) => { if (plan.fund[i]) s.pipeline.push({ ...x, live: s.q + LAG }); });
  if (s.cash < MIN_CASH) {
    const need = MIN_CASH - s.cash;
    s.shares += need / (px * 0.75); s.cash = MIN_CASH; s.rescues++;
    notes.push(`Cash ran short. You issued £${need.toFixed(0)}m of shares at a 25% discount.`);
  }
  const lev = leverage(s.debt, s.cash, ebitda * 4);
  if (lev > COVENANT) { const fee = s.debt * 0.015; s.cash -= fee; s.breaches++; notes.push(`Leverage of ${lev.toFixed(1)}x broke the ${COVENANT}x covenant. The waiver cost £${fee.toFixed(1)}m.`); }
  const row = { q: s.q + 1, demand: w.demand, ebitda, leverage: lev, cash: s.cash, debt: s.debt, shares: s.shares, price: px, sentiment: w.sentiment, plan, notes };
  s.q++;
  s.pipeline.filter(x => x.live === s.q).forEach(x => notes.push(`${x.name} went live: £${x.actual.toFixed(1)}m a year against £${x.stated.toFixed(1)}m promised.`));
  row.value = intrinsic(s);
  s.history.push(row);
  if (s.q >= QUARTERS) s.over = true;
  return row;
}

export const PASSIVE = { fund: [false, false], debt: 0, equity: 0 };
export function benchmark(seed) { const b = newCapital(seed); while (!b.over) play(b, PASSIVE); return b; }
// Projects still being built at the end count at what they will earn.
export const finalValue = s => Math.max(0, (s.base + s.pipeline.reduce((a, p) => a + p.actual, 0)) * MULTIPLE - netDebt(s)) / s.shares;

const times = n => n === 1 ? 'once' : `${n} times`;

export function debrief(s) {
  const mine = finalValue(s), base = finalValue(benchmark(s.seed)), gain = mine / base - 1, lines = [];
  lines.push(`Value per share finished at £${mine.toFixed(2)}, ${Math.abs(gain * 100).toFixed(1)}% ${gain >= 0 ? 'above' : 'below'} a management team that did nothing.`);
  const bad = s.pipeline.filter(p => p.actual * MULTIPLE < p.cost), good = s.pipeline.length - bad.length;
  if (s.pipeline.length) lines.push(`${good} of ${s.pipeline.length} projects earned back more than they cost. On average they delivered ${Math.round(100 * s.pipeline.reduce((a, p) => a + p.actual, 0) / s.pipeline.reduce((a, p) => a + p.stated, 0))}% of what was promised.`);
  else lines.push('You funded no projects. Several would have created value even after the usual optimism.');
  const dear = s.history.filter(h => h.plan.equity < 0 && h.sentiment > 1.05).length, cheap = s.history.filter(h => h.plan.equity > 0 && h.sentiment < 0.95).length;
  if (dear) lines.push(`You bought back shares in ${dear} quarter${dear > 1 ? 's' : ''} when they traded above fair value.`);
  if (cheap || s.rescues) lines.push(`You issued shares below fair value ${times(cheap + s.rescues)}. That hands value to the new holders.`);
  if (s.breaches) lines.push(`You broke the leverage covenant ${times(s.breaches)}.`);
  else lines.push('You stayed inside the covenant through the slump.');
  return { score: score(50 + gain * 250 - s.breaches * 6 - s.rescues * 6), headline: mine, lines };
}
