// Index futures and options over one expiry week, with a scheduled event in the middle.
import { rng, normCdf, score } from './util.js';

export const LOT = 50, STEPS = 30, PER_DAY = 6, EVENT_STEP = 15, CAPITAL = 500000, STRIKE_GAP = 200;
const YEAR = 252 * PER_DAY, BASE_VOL = 0.125, EVENT_SD = 0.013;

export function bs(type, S, K, T, vol) {
  if (T <= 0 || vol <= 0) return Math.max(0, type === 'CE' ? S - K : K - S);
  const sd = vol * Math.sqrt(T), d1 = Math.log(S / K) / sd + sd / 2, d2 = d1 - sd;
  return type === 'CE' ? S * normCdf(d1) - K * normCdf(d2) : K * normCdf(-d2) - S * normCdf(-d1);
}

export function newFno(seed) {
  const r = rng(seed), spot = 25000 + r.int(-8, 8) * 25;
  const atm = Math.round(spot / STRIKE_GAP) * STRIKE_GAP;
  return {
    seed, r, step: 0, spot, volShift: 0, realised: r.between(0.4, 1.7), cash: CAPITAL, positions: {}, hist: [spot],
    strikes: [-3, -2, -1, 0, 1, 2, 3].map(i => atm + i * STRIKE_GAP),
    attribution: { spot: 0, time: 0, vol: 0, cost: 0 }, called: false, over: false, heldEvent: null,
  };
}

export const timeLeft = s => (STEPS - s.step) / YEAR;
// Implied vol averages normal days with the event day still to come, so it rises into the event and collapses after it.
export function atmVol(step, shift = 0) {
  const T = (STEPS - step) / YEAR;
  if (T <= 0) return 0;
  const base = BASE_VOL + shift;
  return Math.sqrt((base * base * T + (step < EVENT_STEP ? EVENT_SD ** 2 : 0)) / T);
}
const smile = (vol, S, K) => vol * (1 - 1.5 * Math.log(K / S));

// key: 'FUT' or 'CE25000' / 'PE25000'
export function value(key, spot, step, shift) {
  if (key === 'FUT') return spot;
  const K = +key.slice(2);
  return bs(key.slice(0, 2), spot, K, (STEPS - step) / YEAR, smile(atmVol(step, shift), spot, K));
}
export const price = (s, key) => value(key, s.spot, s.step, s.volShift);
export function quote(s, key) {
  const m = price(s, key), half = key === 'FUT' ? 2 : Math.max(0.5, m * 0.01);
  return { bid: Math.max(0.05, m - half), mid: m, ask: m + half };
}

// Futures are booked at full price into cash too, so equity is always cash plus marked value.
const marked = (pos, spot, step, shift) => Object.entries(pos).reduce((a, [k, q]) => a + q * LOT * value(k, spot, step, shift), 0);
export const equity = s => s.cash + marked(s.positions, s.spot, s.step, s.volShift);

// Scenario margin: the worst loss for a 5% move either way, plus a floor on short options.
export function margin(s, positions = s.positions) {
  const now = marked(positions, s.spot, s.step, s.volShift);
  let worst = 0;
  for (let m = -0.05; m <= 0.0501; m += 0.0125) worst = Math.max(worst, now - marked(positions, s.spot * (1 + m), s.step, s.volShift));
  const shorts = Object.entries(positions).reduce((a, [k, q]) => a + (k !== 'FUT' && q < 0 ? -q : 0), 0);
  return worst + shorts * LOT * s.spot * 0.015;
}

export function trade(s, key, lots) {
  if (s.over || !lots) return { ok: false, why: 'The week is over.' };
  const q = quote(s, key), px = lots > 0 ? q.ask : q.bid, fee = 20 + (lots < 0 ? Math.abs(lots) * LOT * px * (key === 'FUT' ? 0.0002 : 0.001) : 0);
  const next = { ...s.positions, [key]: (s.positions[key] || 0) + lots };
  if (!next[key]) delete next[key];
  const cost = Math.abs(lots) * LOT * Math.abs(px - q.mid) + fee;
  const need = margin(s, next);
  if (need > equity(s) - cost && need > margin(s)) return { ok: false, why: `Rejected: that needs ₹${Math.round(need).toLocaleString('en-IN')} of margin.` };
  s.positions = next;
  s.cash -= lots * LOT * px + fee;
  s.attribution.cost -= cost;
  return { ok: true, px, fee };
}

export function closeAll(s) { for (const [k, q] of Object.entries(s.positions)) force(s, k, -q); }
function force(s, key, lots) {
  const q = quote(s, key), px = lots > 0 ? q.ask : q.bid;
  s.cash -= lots * LOT * px + 20; s.attribution.cost -= Math.abs(lots) * LOT * Math.abs(px - q.mid) + 20;
  delete s.positions[key];
}

export function advance(s) {
  if (s.over) return;
  const from = { spot: s.spot, step: s.step, shift: s.volShift }, p = s.positions, isEvent = s.step + 1 === EVENT_STEP;
  if (isEvent) s.heldEvent = greeks(s);
  s.step++;
  let ret = BASE_VOL * Math.sqrt(1 / YEAR) * s.r.normal();
  if (isEvent) { const jump = EVENT_SD * s.realised * (s.r() < 0.5 ? -1 : 1); s.eventMove = jump; ret += jump; }
  s.spot *= 1 + ret;
  s.volShift = 0.85 * s.volShift + 0.004 * s.r.normal() - 0.25 * ret * (isEvent ? 0.3 : 1);
  s.hist.push(s.spot);
  // Exact split of the step: move spot, then time at unchanged vol, then vol.
  const holdVol = (k, spot) => {
    if (k === 'FUT') return spot;
    const K = +k.slice(2);
    return bs(k.slice(0, 2), spot, K, (STEPS - s.step) / YEAR, smile(atmVol(from.step, from.shift), spot, K));
  };
  for (const [k, q] of Object.entries(p)) {
    const a = value(k, from.spot, from.step, from.shift), b = value(k, s.spot, from.step, from.shift), c = holdVol(k, s.spot), d = value(k, s.spot, s.step, s.volShift);
    s.attribution.spot += q * LOT * (b - a); s.attribution.time += q * LOT * (c - b); s.attribution.vol += q * LOT * (d - c);
  }
  if (s.step < STEPS && Object.keys(p).length && equity(s) < margin(s)) { s.called = true; closeAll(s); s.justCalled = true; } else s.justCalled = false;
  if (s.step >= STEPS) { s.cash += marked(p, s.spot, s.step, 0); s.settled = p; s.positions = {}; s.over = true; }
}

export function greeks(s) {
  const v = (spot, step, shift) => marked(s.positions, spot, step, shift), h = s.spot * 0.001, now = v(s.spot, s.step, s.volShift);
  return {
    delta: (v(s.spot + h, s.step, s.volShift) - v(s.spot - h, s.step, s.volShift)) / (2 * h),
    gamma: (v(s.spot + h, s.step, s.volShift) - 2 * now + v(s.spot - h, s.step, s.volShift)) / (h * h),
    theta: s.step < STEPS ? Object.entries(s.positions).reduce((a, [k, q]) => {
      if (k === 'FUT') return a;
      const K = +k.slice(2), vol = smile(atmVol(s.step, s.volShift), s.spot, K);
      return a + q * LOT * (bs(k.slice(0, 2), s.spot, K, Math.max(0, timeLeft(s) - PER_DAY / YEAR), vol) - value(k, s.spot, s.step, s.volShift));
    }, 0) : 0,
    vega: Object.entries(s.positions).reduce((a, [k, q]) => {
      if (k === 'FUT') return a;
      const K = +k.slice(2), vol = smile(atmVol(s.step, s.volShift), s.spot, K);
      return a + q * LOT * (bs(k.slice(0, 2), s.spot, K, timeLeft(s), vol + 0.01) - bs(k.slice(0, 2), s.spot, K, timeLeft(s), vol));
    }, 0),
  };
}

// Profit at expiry for a given final index level.
export const expiryPnl = (s, level) => s.cash - CAPITAL + marked(s.positions, level, STEPS, 0);

export function debrief(s) {
  const pnl = equity(s) - CAPITAL, a = s.attribution, lines = [], rs = x => `₹${Math.round(Math.abs(x)).toLocaleString('en-IN')}`;
  const traded = a.cost !== 0;
  if (!traded) return { score: 40, headline: 0, lines: ['You did not trade. Flat is a valid view, but it teaches you nothing about timing here.'] };
  const main = [['index direction', a.spot], ['time decay', a.time], ['implied volatility', a.vol]].sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]))[0];
  lines.push(`The biggest driver was ${main[0]}: it ${main[1] >= 0 ? 'made' : 'cost'} you ${rs(main[1])}.`);
  const g = s.heldEvent, move = Math.abs(s.eventMove) * 100;
  if (g && Math.abs(g.vega) > 1) lines.push(`You were ${g.vega > 0 ? 'long' : 'short'} volatility into the event. Options priced about a ${(EVENT_SD * 100).toFixed(1)}% move and the index moved ${move.toFixed(1)}%, so ${(g.vega > 0) === (move > EVENT_SD * 100) ? 'that side was paid' : 'that side lost'}.`);
  else lines.push(`You held no volatility exposure into the event. Options priced about ${(EVENT_SD * 100).toFixed(1)}% and the index moved ${move.toFixed(1)}%.`);
  lines.push(`Spreads and charges cost ${rs(a.cost)}.`);
  if (s.called) lines.push('A margin call closed your book at the worst moment. Size so that a 5% move cannot force you out.');
  return { score: score(50 + (pnl / CAPITAL) * 400 - (s.called ? 20 : 0)), headline: pnl, lines };
}
