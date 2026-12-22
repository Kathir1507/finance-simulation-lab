// Macro shock drill: read a headline, pick a side and size before the move is gone.
import { rng, score, clamp } from './util.js';

export const SECONDS = 12;
export const ROUNDS = 10;
const RISK = 10000;     // dollars per 1% move at size 1
const HALF_LIFE = 5;    // seconds for half of the move to happen without you

// move: typical % price reaction. 0 means the news was already in the price.
export const EVENTS = [
  ['US CPI 3.9% year on year, consensus 3.4%', '10-year Treasury futures', -0.9, 'Hotter inflation lifts expected policy rates, so yields rise and bond prices fall.'],
  ['US CPI 2.7% year on year, consensus 3.1%', 'Gold', 1.1, 'Softer inflation pulls real yields down, which cuts the cost of holding gold.'],
  ['US payrolls +35k, consensus +170k. Unemployment up 0.3 points', 'US dollar index', -0.8, 'Weak jobs data brings rate cuts forward and narrows the dollar’s yield advantage.'],
  ['US payrolls +310k, consensus +180k. Wages also beat', '2-year Treasury futures', -0.4, 'Strong jobs and wages push cuts out. The front end is most sensitive to policy.'],
  ['Fed cuts 25bp, as fully priced. Statement unchanged', 'S&P 500 futures', 0, 'Expected news carries no surprise. Paying the spread to trade it loses money on average.'],
  ['Fed holds, but the dots remove two cuts from next year', 'Nasdaq futures', -1.6, 'A higher rate path discounts long-dated earnings harder, so growth stocks fall most.'],
  ['Bank of England holds. Vote is 5–4, with four voting to cut', 'GBP/USD', -0.7, 'The rate was expected; the split was not. A near-majority for cuts is dovish for sterling.'],
  ['UK services inflation 5.6%, consensus 5.1%', 'Gilt futures', -0.8, 'Services inflation drives the Bank’s view of persistence, so gilts sell off.'],
  ['OPEC+ announces a surprise 1m barrels a day output cut', 'Brent crude', 4.2, 'A supply cut nobody had priced lifts the front of the curve quickly.'],
  ['OPEC+ extends existing cuts, as sources reported last week', 'Brent crude', 0, 'The leak was the event. The confirmation is not.'],
  ['US crude inventories +9.1m barrels, consensus −1.2m', 'WTI crude', -1.8, 'An unexpected build signals weak demand or excess supply.'],
  ['Bank of Japan raises rates 25bp. Most economists expected a hold', 'USD/JPY', -1.7, 'A surprise hike narrows the rate gap and forces yen carry trades to unwind.'],
  ['ECB cuts 25bp and drops its “sufficiently restrictive” wording', 'EUR/USD', -0.6, 'The cut was priced. Dropping the restrictive wording signals more to come.'],
  ['A large US regional bank halts withdrawals', '2-year Treasury futures', 0.9, 'Stress sends money to safety and prices in emergency cuts. Short Treasuries rally.'],
  ['China cuts banks’ reserve ratio 50bp in an unscheduled move', 'Copper', 1.5, 'Easier Chinese credit supports construction and manufacturing demand.'],
  ['A major chipmaker cuts revenue guidance 15%, citing data-centre orders', 'Nasdaq futures', -1.5, 'Index weight and read-across make one guide a sector event.'],
  ['Ceasefire agreed in a major oil-producing region', 'Brent crude', -3.1, 'The risk premium for lost supply comes out of the price.'],
  ['US second-quarter GDP revised to 2.1% from 2.1%', 'S&P 500 futures', 0, 'An unchanged revision to an old quarter tells the market nothing new.'],
  ['India’s RBI cuts the repo rate 50bp, consensus 25bp', 'Bank Nifty futures', 1.4, 'A bigger cut than expected lowers funding costs and lifts loan demand and bond gains.'],
  ['US 30-year auction tails by 5bp on the weakest demand in a year', '30-year Treasury futures', -0.9, 'Buyers demanded more yield than the market showed, so long bonds reprice lower.'],
].map(([headline, asset, move, why]) => ({ headline, asset, move, why }));

// Simulated peers: chance of the right call and typical seconds to act.
const PEERS = [['Fast desk', 0.72, 2], ['Careful desk', 0.88, 6], ['Average desk', 0.62, 5], ['Guessing desk', 0.4, 3]];

export function newMacro(seed) {
  const r = rng(seed);
  // Always include two "already priced" headlines: knowing when not to trade is part of the drill.
  const none = r.shuffle(EVENTS.filter(e => !e.move)).slice(0, 2);
  const live = r.shuffle(EVENTS.filter(e => e.move)).slice(0, ROUNDS - 2);
  const rounds = r.shuffle([...none, ...live]).map(e => ({ ...e, actual: e.move ? e.move * r.between(0.6, 1.4) : 0.12 * r.normal() }));
  return { seed, r, rounds, i: 0, results: [], pnl: 0, peers: PEERS.map(([name, skill, speed]) => ({ name, skill, speed, pnl: 0 })), over: false };
}

export const remaining = secs => 0.5 ** (secs / HALF_LIFE);
const cost = size => size * RISK * 0.05;
export const payoff = (actual, side, size, secs) => side === 0 ? 0 : side * size * RISK * actual * remaining(secs) - cost(size);

// side: 1 buy, -1 sell, 0 pass
export function answer(s, side, size, secs) {
  if (s.over) return null;
  const e = s.rounds[s.i], pnl = payoff(e.actual, side, size, secs), correct = Math.sign(e.move);
  s.pnl += pnl;
  for (const p of s.peers) {
    const good = s.r() < p.skill;
    const pick = good ? correct : (correct === 0 ? (s.r() < 0.5 ? 1 : -1) : -correct);
    p.pnl += payoff(e.actual, pick, 2, clamp(p.speed + s.r.normal(), 0.5, SECONDS));
  }
  const res = { ...e, side, size, secs, pnl, right: side === correct };
  s.results.push(res);
  s.i++;
  if (s.i >= s.rounds.length) s.over = true;
  return res;
}

export function debrief(s) {
  const right = s.results.filter(x => x.right).length, rank = 1 + s.peers.filter(p => p.pnl > s.pnl).length;
  const acted = s.results.filter(x => x.side), avg = acted.reduce((a, x) => a + x.secs, 0) / (acted.length || 1);
  const priced = s.results.filter(x => !x.move && x.side).length;
  const wrong = s.results.filter(x => !x.right && x.move).sort((a, b) => a.pnl - b.pnl)[0];
  const lines = [`${right} of ${s.results.length} reads were right. You ranked ${rank} of ${s.peers.length + 1} against the simulated desks.`];
  if (acted.length) lines.push(`You took ${avg.toFixed(1)} seconds on average, by which time ${Math.round(100 * (1 - remaining(avg)))}% of a typical move had gone.`);
  if (priced) lines.push(`You traded ${priced} headline${priced > 1 ? 's' : ''} that matched expectations. Check the consensus before the number.`);
  if (wrong) lines.push(`Biggest miss: ${wrong.asset}. ${wrong.why}`);
  return { score: score(60 * right / s.results.length + 10 * (5 - rank)), headline: s.pnl, lines };
}
