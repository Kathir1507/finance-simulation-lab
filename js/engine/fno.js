// Index futures and options over one expiry week. Two modes: a simulated week with a
// scheduled event in the middle, or a replay of a real week's daily moves.
import { rng, normCdf, score } from './util.js';
import { analyse, SIGNALS } from './indicators.js';

export const LOT = 50, STEPS = 30, PER_DAY = 6, EVENT_STEP = 15, CAPITAL = 500000, STRIKE_GAP = 200;
const YEAR = 252 * PER_DAY, BASE_VOL = 0.125, EVENT_SD = 0.013;

export function bs(type, S, K, T, vol) {
  if (T <= 0 || vol <= 0) return Math.max(0, type === 'CE' ? S - K : K - S);
  const sd = vol * Math.sqrt(T), d1 = Math.log(S / K) / sd + sd / 2, d2 = d1 - sd;
  return type === 'CE' ? S * normCdf(d1) - K * normCdf(d2) : K * normCdf(-d2) - S * normCdf(-d1);
}

const SIMULATED = { base: BASE_VOL, eventSd: EVENT_SD };
const LOOKBACK = 20, PICK_RANGE = 8192;

// A real week: five trading days in a row, plus volatility from the 20 days before it.
// Drawing from a range far larger than the history means appended days almost never change a scenario.
export function pickWeek(seed, days) {
  const r = rng(seed), span = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
  for (let i = 0; i < 100000; i++) {
    const at = r.int(0, PICK_RANGE - 1), week = days.slice(at, at + 5);
    if (at < LOOKBACK || week.length < 5 || span(week[0][0], week[4][0]) > 8) continue;
    const past = days.slice(at - LOOKBACK, at).map(d => d[1] / 100);
    const vol = Math.sqrt(past.reduce((a, x) => a + x * x, 0) / LOOKBACK * 252);
    return { at, from: week[0][0], to: week[4][0], moves: week.map(d => d[1] / 100), vol: Math.max(0.07, vol * 1.1) };
  }
  return null;
}

// Only daily moves are known, so hours are random but always land on each day's real close.
function hourlyPath(r, week) {
  return week.moves.flatMap(m => {
    const n = Array.from({ length: PER_DAY }, () => week.vol / Math.sqrt(YEAR) * r.normal()), mean = n.reduce((a, x) => a + x, 0) / PER_DAY;
    return n.map(x => Math.exp(x - mean + Math.log(1 + m) / PER_DAY) - 1);
  });
}

export function newFno(seed, days = null) {
  const week = days && pickWeek(seed, days);
  const r = rng(seed), spot = 25000 + r.int(-8, 8) * 25;
  const gap = week && week.vol > 0.25 ? STRIKE_GAP * 2 : STRIKE_GAP; // wild weeks need wider strikes
  const atm = Math.round(spot / gap) * gap;
  return {
    seed, r, week, open: spot, ta: week && analyse(days), path: week && hourlyPath(r, week), vols: week ? { base: week.vol, eventSd: 0 } : SIMULATED, step: 0, spot, volShift: 0, realised: r.between(0.4, 1.7), cash: CAPITAL, positions: {}, hist: [spot],
    strikes: [-3, -2, -1, 0, 1, 2, 3].map(i => atm + i * gap),
    attribution: { spot: 0, time: 0, vol: 0, cost: 0 }, called: false, over: false, heldEvent: null,
  };
}

export const timeLeft = s => (STEPS - s.step) / YEAR;
// Implied vol averages normal days with the event day still to come, so it rises into the event and collapses after it.
export function atmVol(step, shift = 0, vols = SIMULATED) {
  const T = (STEPS - step) / YEAR;
  if (T <= 0) return 0;
  const base = Math.max(0.03, vols.base + shift);
  return Math.sqrt((base * base * T + (step < EVENT_STEP ? vols.eventSd ** 2 : 0)) / T);
}
const smile = (vol, S, K) => vol * (1 - 1.5 * Math.log(K / S));

// key: 'FUT' or 'CE25000' / 'PE25000'
export function value(key, spot, step, shift, vols) {
  if (key === 'FUT') return spot;
  const K = +key.slice(2);
  return bs(key.slice(0, 2), spot, K, (STEPS - step) / YEAR, smile(atmVol(step, shift, vols), spot, K));
}
export const price = (s, key) => value(key, s.spot, s.step, s.volShift, s.vols);
export function quote(s, key) {
  const m = price(s, key), half = key === 'FUT' ? 2 : Math.max(0.5, m * 0.01);
  return { bid: Math.max(0.05, m - half), mid: m, ask: m + half };
}

// Futures are booked at full price into cash too, so equity is always cash plus marked value.
const marked = (pos, spot, step, shift, vols) => Object.entries(pos).reduce((a, [k, q]) => a + q * LOT * value(k, spot, step, shift, vols), 0);
export const equity = s => s.cash + marked(s.positions, s.spot, s.step, s.volShift, s.vols);

// Scenario margin: the worst loss for a 5% move either way, plus a floor on short options.
export function margin(s, positions = s.positions) {
  const now = marked(positions, s.spot, s.step, s.volShift, s.vols);
  let worst = 0;
  for (let m = -0.05; m <= 0.0501; m += 0.0125) worst = Math.max(worst, now - marked(positions, s.spot * (1 + m), s.step, s.volShift, s.vols));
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
  const from = { spot: s.spot, step: s.step, shift: s.volShift }, p = s.positions, isEvent = !s.week && s.step + 1 === EVENT_STEP;
  if (isEvent) s.heldEvent = greeks(s);
  s.step++;
  let ret = s.week ? s.path[s.step - 1] : BASE_VOL * Math.sqrt(1 / YEAR) * s.r.normal();
  if (isEvent) { const jump = EVENT_SD * s.realised * (s.r() < 0.5 ? -1 : 1); s.eventMove = jump; ret += jump; }
  s.spot *= 1 + ret;
  s.volShift = 0.85 * s.volShift + 0.004 * s.r.normal() - 0.25 * ret * (isEvent ? 0.3 : 1);
  s.hist.push(s.spot);
  // Exact split of the step: move spot, then time at unchanged vol, then vol.
  const holdVol = (k, spot) => {
    if (k === 'FUT') return spot;
    const K = +k.slice(2);
    return bs(k.slice(0, 2), spot, K, (STEPS - s.step) / YEAR, smile(atmVol(from.step, from.shift, s.vols), spot, K));
  };
  for (const [k, q] of Object.entries(p)) {
    const a = value(k, from.spot, from.step, from.shift, s.vols), b = value(k, s.spot, from.step, from.shift, s.vols), c = holdVol(k, s.spot), d = value(k, s.spot, s.step, s.volShift, s.vols);
    s.attribution.spot += q * LOT * (b - a); s.attribution.time += q * LOT * (c - b); s.attribution.vol += q * LOT * (d - c);
  }
  if (s.step < STEPS && Object.keys(p).length && equity(s) < margin(s)) { s.called = true; closeAll(s); s.justCalled = true; } else s.justCalled = false;
  if (s.step >= STEPS) { s.cash += marked(p, s.spot, s.step, 0); s.settled = p; s.positions = {}; s.over = true; }
}

export function greeks(s) {
  const v = (spot, step, shift) => marked(s.positions, spot, step, shift, s.vols), h = s.spot * 0.001, now = v(s.spot, s.step, s.volShift);
  return {
    delta: (v(s.spot + h, s.step, s.volShift) - v(s.spot - h, s.step, s.volShift)) / (2 * h),
    gamma: (v(s.spot + h, s.step, s.volShift) - 2 * now + v(s.spot - h, s.step, s.volShift)) / (h * h),
    theta: s.step < STEPS ? Object.entries(s.positions).reduce((a, [k, q]) => {
      if (k === 'FUT') return a;
      const K = +k.slice(2), vol = smile(atmVol(s.step, s.volShift, s.vols), s.spot, K);
      return a + q * LOT * (bs(k.slice(0, 2), s.spot, K, Math.max(0, timeLeft(s) - PER_DAY / YEAR), vol) - value(k, s.spot, s.step, s.volShift, s.vols));
    }, 0) : 0,
    vega: Object.entries(s.positions).reduce((a, [k, q]) => {
      if (k === 'FUT') return a;
      const K = +k.slice(2), vol = smile(atmVol(s.step, s.volShift, s.vols), s.spot, K);
      return a + q * LOT * (bs(k.slice(0, 2), s.spot, K, timeLeft(s), vol + 0.01) - bs(k.slice(0, 2), s.spot, K, timeLeft(s), vol));
    }, 0),
  };
}

// Profit at expiry for a given final index level.
export const expiryPnl = (s, level) => s.cash - CAPITAL + marked(s.positions, level, STEPS, 0);

// Daily closes and indicators up to the last finished session, scaled to this game's index level.
// x = 0 is the close before the week starts.
export function indicators(s, back = 60) {
  const { at } = s.week, last = at - 1, k = s.open / s.ta.close[last], end = last + Math.floor(s.step / PER_DAY), rows = [];
  const scale = v => v === null ? null : v * k;
  for (let i = Math.max(0, last - back); i <= end; i++) {
    const b = s.ta.bands[i];
    rows.push({ x: i - last, close: s.ta.close[i] * k, fast: scale(s.ta.fast[i]), slow: scale(s.ta.slow[i]), upper: b && b.upper * k, lower: b && b.lower * k, rsi: s.ta.strength[i], signal: s.ta.signal[i] });
  }
  return rows;
}

function signalLine(s) {
  const name = s.ta.signal[s.week.at - 1];
  if (!name) return [];
  const { dir, text } = SIGNALS[name], rec = s.ta.record[name], total = s.week.moves.reduce((a, m) => a * (1 + m), 1) - 1;
  const base = dir > 0 ? s.ta.all.up / s.ta.all.n : 1 - s.ta.all.up / s.ta.all.n, p = x => `${Math.round(x * 100)}%`;
  return [`The chart started ${text}. This time that was ${(total > 0) === (dir > 0) ? 'right' : 'wrong'}. Across the whole history it was right ${p(rec.right / rec.n)} of the time over five days, against ${p(base)} for always guessing ${dir > 0 ? 'up' : 'down'}.`];
}

const day = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
function reveal(s) {
  if (!s.week) return [];
  const { from, to, moves, vol } = s.week, pc = x => `${(Math.abs(x) * 100).toFixed(1)}%`;
  const total = moves.reduce((a, m) => a * (1 + m), 1) - 1, implied = vol * Math.sqrt(5 / 252), actual = Math.sqrt(moves.reduce((a, m) => a + m * m, 0));
  const big = moves.reduce((a, m) => Math.abs(m) > Math.abs(a) ? m : a);
  return [
    `This was the Nifty 50 from ${day(from)} to ${day(to)}. It ${total >= 0 ? 'rose' : 'fell'} ${pc(total)}, with a biggest daily move of ${big < 0 ? '−' : '+'}${pc(big)}.`,
    `Options were priced for a typical week of ${pc(implied)}. The daily moves added up to ${pc(actual)} on the same measure, so ${actual > implied ? 'buyers' : 'sellers'} of volatility had the edge.`,
    ...signalLine(s),
  ];
}

export function debrief(s) {
  const pnl = equity(s) - CAPITAL, a = s.attribution, lines = [], rs = x => `₹${Math.round(Math.abs(x)).toLocaleString('en-IN')}`;
  const traded = a.cost !== 0;
  if (!traded) return { score: 40, headline: 0, lines: [...reveal(s), 'You did not trade. Flat is a valid view, but it teaches you nothing about timing here.'] };
  const main = [['index direction', a.spot], ['time decay', a.time], ['implied volatility', a.vol]].sort((x, y) => Math.abs(y[1]) - Math.abs(x[1]))[0];
  lines.push(`The biggest driver was ${main[0]}: it ${main[1] >= 0 ? 'made' : 'cost'} you ${rs(main[1])}.`);
  lines.unshift(...reveal(s));
  const g = s.heldEvent, move = Math.abs(s.eventMove) * 100;
  if (g && Math.abs(g.vega) > 1) lines.push(`You were ${g.vega > 0 ? 'long' : 'short'} volatility into the event. Options priced about a ${(EVENT_SD * 100).toFixed(1)}% move and the index moved ${move.toFixed(1)}%, so ${(g.vega > 0) === (move > EVENT_SD * 100) ? 'that side was paid' : 'that side lost'}.`);
  else if (!s.week) lines.push(`You held no volatility exposure into the event. Options priced about ${(EVENT_SD * 100).toFixed(1)}% and the index moved ${move.toFixed(1)}%.`);
  lines.push(`Spreads and charges cost ${rs(a.cost)}.`);
  if (s.called) lines.push('A margin call closed your book at the worst moment. Size so that a 5% move cannot force you out.');
  return { score: score(50 + (pnl / CAPITAL) * 400 - (s.called ? 20 : 0)), headline: pnl, lines };
}
