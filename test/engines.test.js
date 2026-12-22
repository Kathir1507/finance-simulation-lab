import test from 'node:test';
import assert from 'node:assert/strict';
import { irr, normCdf, rng } from '../js/engine/util.js';
import * as desk from '../js/engine/desk.js';
import * as macro from '../js/engine/macro.js';
import * as fno from '../js/engine/fno.js';
import * as ta from '../js/engine/indicators.js';
import * as lbo from '../js/engine/lbo.js';
import * as mna from '../js/engine/mna.js';
import * as cap from '../js/engine/capital.js';

const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`);
const seeds = Array.from({ length: 200 }, (_, i) => i + 1);
const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
const okScore = d => { assert.ok(d.score >= 0 && d.score <= 100, `score ${d.score}`); assert.ok(d.lines.length); assert.ok(!/NaN|undefined|Infinity/.test(d.lines.join(' ')), d.lines.join(' ')); };

test('maths helpers', () => {
  near(irr([-100, 0, 121]), 0.10, 1e-6);
  near(normCdf(1.96), 0.975, 1e-4);
  assert.equal(rng(7)(), rng(7)());
});

function deskBot(seed, policy) {
  const s = desk.newDesk(seed);
  while (!s.over) {
    if (s.tender) { const e = desk.tenderEdge(s, s.tender); desk.answerTender(s, policy(e)); }
    if (s.pos) desk.marketOrder(s, s.pos > 0 ? 'sell' : 'buy', Math.min(1000, Math.abs(s.pos)));
    desk.tick(s);
  }
  okScore(desk.debrief(s));
  return desk.equity(s);
}
test('desk: a market order walks the book and pays more than the touch', () => {
  const s = desk.newDesk(3), touch = s.asks[0].price, f = desk.marketOrder(s, 'buy', 5000);
  assert.ok(f.avg > touch); assert.equal(s.pos, f.filled); near(s.cash, -f.filled * f.avg, 1e-6);
});
test('desk: pricing tenders beats taking all of them, and beats taking none', () => {
  const priced = mean(seeds.map(x => deskBot(x, e => e > 0))), all = mean(seeds.map(x => deskBot(x, () => true)));
  assert.ok(priced > all && priced > 500, `${priced} vs ${all}`);
});
test('desk: accepting only tenders marked bad loses money', () => assert.ok(mean(seeds.map(x => deskBot(x, e => e < 0))) < 0));
test('desk: a lucky profit cannot rescue badly priced blocks', () => {
  const s = desk.newDesk(1); s.cash = 1e6; s.over = true; s.leftover = 20000; s.decisions = [{ right: false, accept: true, size: 9000, price: 50, edge: -0.05 }];
  assert.ok(desk.debrief(s).score < 50);
});
test('desk: breaching the position limit is fined', () => {
  const s = desk.newDesk(1); s.pos = 30000; desk.tick(s); assert.ok(s.fines > 0);
});

test('macro: speed and accuracy pay; trading priced-in news does not', () => {
  const run = (seed, secs, flip) => { const s = macro.newMacro(seed); while (!s.over) macro.answer(s, flip * Math.sign(s.rounds[s.i].move), 2, secs); okScore(macro.debrief(s)); return s; };
  assert.ok(run(1, 1, 1).pnl > run(1, 10, 1).pnl); assert.ok(run(1, 1, -1).pnl < 0);
  assert.ok(mean(seeds.map(() => macro.payoff(0, 1, 1, 1))) < 0);
  for (const x of seeds) assert.equal(macro.newMacro(x).rounds.filter(e => !e.move).length, 2);
});

test('fno: Black-Scholes reference value and put-call parity', () => {
  near(fno.bs('CE', 100, 100, 1, 0.2), 7.9656, 1e-3);
  near(fno.bs('CE', 105, 100, 0.5, 0.3) - fno.bs('PE', 105, 100, 0.5, 0.3), 5, 1e-4);
});
test('fno: implied vol builds into the event and collapses after it', () => {
  assert.ok(fno.atmVol(14) > fno.atmVol(0)); assert.ok(fno.atmVol(15) < fno.atmVol(14) * 0.8);
});
test('fno: attribution adds up to the P&L', () => {
  for (const x of seeds) {
    const s = fno.newFno(x), k = s.strikes[3];
    assert.ok(fno.trade(s, `CE${k}`, 2).ok); assert.ok(fno.trade(s, `PE${k}`, 1).ok); assert.ok(fno.trade(s, 'FUT', -1).ok);
    while (!s.over) fno.advance(s);
    const a = s.attribution; near(a.spot + a.time + a.vol + a.cost, fno.equity(s) - fno.CAPITAL, 1);
    okScore(fno.debrief(s));
  }
});
test('fno: oversized short positions are rejected', () => { const s = fno.newFno(1); assert.equal(fno.trade(s, `CE${s.strikes[3]}`, -50).ok, false); assert.deepEqual(s.positions, {}); });
test('fno: buying or selling the straddle is roughly fair on average', () => {
  const run = (x, q) => { const s = fno.newFno(x), k = s.strikes[3]; fno.trade(s, `CE${k}`, q); fno.trade(s, `PE${k}`, q); while (!s.over) fno.advance(s); return fno.equity(s) - fno.CAPITAL; };
  near(mean(seeds.map(x => run(x, 1))), 0, 4000);
});

// Made-up history with weekends, in the same shape as data/nifty.json.
const fakeDays = (n = 3000) => { const r = rng(9), out = []; for (let t = Date.UTC(2012, 0, 2); out.length < n; t += 864e5) if (new Date(t).getUTCDay() % 6) out.push([new Date(t).toISOString().slice(0, 10), +(r.normal()).toFixed(3)]); return out; };
test('fno real week: each session ends on the actual daily move', () => {
  const days = fakeDays();
  for (const x of seeds) {
    const s = fno.newFno(x, days), open = s.spot; let level = open;
    for (const m of s.week.moves) { for (let i = 0; i < fno.PER_DAY; i++) fno.advance(s); level *= 1 + m; near(s.spot, level, 1e-6); }
    assert.ok(s.over); assert.equal(s.eventMove, undefined);
  }
});
test('fno real week: attribution adds up and the debrief names the dates', () => {
  const days = fakeDays();
  for (const x of seeds) {
    const s = fno.newFno(x, days), k = s.strikes[3];
    fno.trade(s, `CE${k}`, 1); fno.trade(s, `PE${k}`, 1);
    while (!s.over) fno.advance(s);
    const a = s.attribution; near(a.spot + a.time + a.vol + a.cost, fno.equity(s) - fno.CAPITAL, 1);
    const d = fno.debrief(s); okScore(d); assert.match(d.lines[0], /Nifty 50 from \d+ \w+ 20\d\d/);
  }
});
test('fno real week: new days do not change old scenarios, and long gaps are skipped', () => {
  const days = fakeDays(3005), before = days.slice(0, 3000);
  const moved = seeds.filter(x => fno.pickWeek(x, days).from !== fno.pickWeek(x, before).from).length;
  assert.ok(moved <= 2, `${moved} of 200 moved`);
  assert.equal(fno.pickWeek(1, days.slice(0, 10)), null);
});

test('indicators: averages, bands and RSI match worked examples', () => {
  assert.deepEqual(ta.sma([1, 2, 3, 4], 2), [null, 1.5, 2.5, 3.5]);
  const b = ta.bollinger([2, 4, 4, 4, 5, 5, 7, 9], 8)[7]; near(b.upper, 9, 1e-9); near(b.lower, 1, 1e-9);
  // Wilder RSI, the widely published 14-day example series: first values 70.5, 66.2, 66.5.
  const w = ta.rsi([44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.10, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46.00, 46.03]);
  assert.equal(w[13], null); near(w[14], 70.5, 0.1); near(w[15], 66.3, 0.15); near(w[16], 66.5, 0.15);
});
test('indicators: shown data never includes sessions still to come', () => {
  const days = fakeDays();
  for (const x of seeds) {
    const s = fno.newFno(x, days);
    for (let i = 0; i <= fno.STEPS; i++) {
      const rows = fno.indicators(s); assert.equal(rows.at(-1).x, Math.floor(s.step / fno.PER_DAY));
      if (s.step % fno.PER_DAY === 0) near(rows.at(-1).close, s.spot, 1e-6);
      fno.advance(s);
    }
  }
});

test('lbo: debt lifts base returns and causes breaches in a downturn', () => {
  const low = { multiple: 9.5, senior: 2.5, mezz: 0 }, high = { multiple: 9.5, senior: 4.5, mezz: 1.5 };
  assert.ok(lbo.model(high).irr > lbo.model(low).irr);
  assert.equal(lbo.model(low, lbo.DOWNSIDE).breaches, 0); assert.ok(lbo.model(high, lbo.DOWNSIDE).breaches > 0);
});
test('lbo: sources equal uses, and paying more lowers IRR', () => {
  const m = lbo.model({ multiple: 10, senior: 4, mezz: 1 }); near(m.equity + 500, 1000 * (1 + lbo.FEES), 1e-9);
  assert.ok(lbo.model({ multiple: 11, senior: 4, mezz: 1 }).irr < m.irr);
});
test('lbo: auctions end, and both winning and losing happen', () => {
  let won = 0;
  for (const x of seeds) { const s = lbo.newLbo(x); let p = 9; while (!s.over) { const d = { multiple: p, senior: 3.5, mezz: 1 }; if (p > 10.2) lbo.walk(s, d); else lbo.bid(s, d); p = Math.max(p, (lbo.topRival(s)?.bid ?? p) + 0.1); } won += s.outcome.won; okScore(lbo.debrief(s)); }
  assert.ok(won > 40 && won < 190, `won ${won}`);
});

test('mna: DCF matches a hand-built growing perpetuity', () => {
  const v = mna.dcf({ growth: 0.02, wacc: 0.1, synergy: 0 }); near(v.standalone, (60 * 1.02) / 0.08 - 150, 1e-6);
});
test('mna: an earn-out raises seller value per pound of buyer cost', () => {
  const a = { price: 900, cash: 1, earnout: 0, fee: 0 }, b = { ...a, earnout: 0.2 };
  assert.ok(mna.sellerValue(b) / mna.buyerCost(b) > mna.sellerValue(a) / mna.buyerCost(a));
});
test('mna: steady concessions close most deals', () => {
  let deals = 0;
  for (const x of seeds) { const s = mna.newMna(x); let p = s.market * 1.18; while (!s.over) { mna.offer(s, { price: p, cash: 0.8, earnout: 0.15, fee: 0.02 }); p *= 1.05; } deals += s.outcome.deal; okScore(mna.debrief(s)); }
  assert.ok(deals > 120, `deals ${deals}`);
});

test('capital: haircutting forecasts beats doing nothing; reckless borrowing breaches', () => {
  const run = (x, f) => { const s = cap.newCapital(x); while (!s.over) cap.play(s, f(s)); okScore(cap.debrief(s)); return s; };
  const picky = s => { const fund = s.world[s.q].projects.map(p => p.stated * 0.8 * cap.MULTIPLE > p.cost * 1.1 && s.cash > p.cost + 40); if (fund[0] && fund[1] && s.cash < 150) fund[1] = false; return { fund, debt: 0, equity: 0 }; };
  assert.ok(mean(seeds.map(x => cap.finalValue(run(x, picky)) / cap.finalValue(cap.benchmark(x)))) > 1.03);
  assert.ok(mean(seeds.map(x => run(x, () => ({ fund: [true, true], debt: 150, equity: -100 })).breaches)) > 0.5);
});

// Filed figures in $m, rounded. Kept here so the tests do not depend on the live data file.
const FILED = [
  { name: 'Light capex', revenue: 1868, ebitda: 268, capex: 43, da: 54, fcf: 212, debt: 72, cash: 188 },
  { name: 'Heavy capex', revenue: 5878, ebitda: 681, capex: 388, da: 207, fcf: 342, debt: 0, cash: 135 },
  { name: 'Large', revenue: 11693, ebitda: 1945, capex: 455, da: 504, fcf: 1823, debt: 5400, cash: 926 },
];
test('lbo real company: heavy capex lowers returns, and rivals bid less for it', () => {
  const [light, heavy] = FILED.map(lbo.fromFiling), d = { multiple: 9, senior: 3.5, mezz: 1 };
  assert.ok(lbo.model(d, lbo.BASE_CASE, light).irr > lbo.model(d, lbo.BASE_CASE, heavy).irr + 0.03);
  assert.ok(lbo.suitable(FILED[0]) && !lbo.suitable(FILED[1]));
  assert.ok(lbo.fairMultiple(light) > lbo.fairMultiple(heavy) + 1);
  near(lbo.model({ ...d, multiple: lbo.fairMultiple(heavy) }, lbo.BASE_CASE, heavy).irr, 0.165, 1e-3);
});
test('lbo and mna: real companies play to a clean finish', () => {
  for (const c of FILED) for (const x of seeds) {
    const s = lbo.newLbo(x, lbo.fromFiling(c)); let p = lbo.topRival(s).bid + 0.3;
    while (!s.over) { lbo.bid(s, { multiple: p, senior: 3.5, mezz: 1 }); p += 0.4; }
    okScore(lbo.debrief(s));
    const n = mna.newMna(x, mna.fromFiling(c)); let q = n.market * 1.18;
    while (!n.over) { mna.offer(n, { price: q, cash: 0.8, earnout: 0.15, fee: 0.02 }); q *= 1.05; }
    okScore(mna.debrief(n)); assert.match(mna.debrief(n).lines[0], /\$|ended/);
  }
});
test('mna real company: value scales with cash flow and net cash adds to equity', () => {
  const a = { growth: 0.05, wacc: 0.095, synergy: 0 }, co = { cur: '$', fcf: 120, netDebt: 300, synergy: 0 };
  near(mna.dcf(a, co).standalone, 2 * mna.dcf(a).standalone, 1e-6);
  near(mna.dcf(a, { ...co, netDebt: -50 }).standalone - mna.dcf(a, co).standalone, 350, 1e-6);
});
