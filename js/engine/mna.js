// M&A: build your own view of value, then negotiate a deal with a seller who has a hidden floor.
import { rng, score, clamp } from './util.js';

export const FCF = 60, NET_DEBT = 150, SYNERGY = 30, TAX = 0.25, TERMINAL = 0.02;
export const BUYER_EARNOUT = 0.5, SELLER_EARNOUT = 0.75, STOCK_VALUE = 0.94;

export const FICTION = { cur: '£', fcf: FCF, netDebt: NET_DEBT, synergy: SYNERGY };
// The synergy claim is an assumption: 3% of the target's revenue.
export const fromFiling = c => ({ cur: '$', fcf: c.fcf, netDebt: c.debt - c.cash, synergy: c.revenue * 0.03, name: c.name });

// Equity value: five years of cash flow, a Gordon terminal value, plus taxed synergies, less debt.
export function dcf({ growth, wacc, synergy }, co = FICTION) {
  let f = co.fcf, pv = 0;
  for (let y = 1; y <= 5; y++) { f *= 1 + growth; pv += f / (1 + wacc) ** y; }
  const terminal = (f * (1 + TERMINAL)) / (wacc - TERMINAL) / (1 + wacc) ** 5;
  const synergies = (co.synergy * synergy * (1 - TAX)) / wacc;
  return { standalone: pv + terminal - co.netDebt, synergies, total: pv + terminal - co.netDebt + synergies, terminalShare: terminal / (pv + terminal) };
}

export function newMna(seed, co = FICTION) {
  const r = rng(seed), truth = { growth: r.between(0.035, 0.085), wacc: r.between(0.09, 0.1), synergy: r.between(0.45, 0.95) };
  const v = dcf(truth, co), market = v.standalone * r.between(0.78, 0.9), floor = market * r.between(1.2, 1.36), shift = r.between(-0.012, 0.012);
  return {
    seed, r, co, k: co.fcf / FCF, truth, value: v.total, market, floor, ask: floor * r.between(1.16, 1.26), patience: 6, round: 0, last: null, history: [], over: false, outcome: null,
    interloper: r() < 0.4,
    guidance: { growth: [truth.growth + shift - 0.02, truth.growth + shift + 0.02], wacc: [0.085, 0.105] },
  };
}

// offer: {price, cash (0-1), earnout (0-0.25 of price), fee (0-0.05 of price)}
export function sellerValue(o) {
  const upfront = o.price * (1 - o.earnout);
  return upfront * (o.cash + (1 - o.cash) * STOCK_VALUE) + o.price * o.earnout * SELLER_EARNOUT + o.price * o.fee * 0.2;
}
export const buyerCost = o => o.price * (1 - o.earnout) + o.price * o.earnout * BUYER_EARNOUT + o.price * o.fee * 0.1;

export function offer(s, o) {
  if (s.over) return null;
  s.round++;
  const worth = sellerValue(o), first = s.last === null, gap = Math.max(1, s.ask - (first ? s.market : s.last));
  let say;
  if (worth >= s.ask) return settle(s, o, worth, 'We have a deal on those terms.');
  const insult = worth < s.floor * 0.86, raise = first ? 0 : (worth - s.last) / gap;
  s.patience -= insult ? 2 : 1;
  // They concede when you do. Standing still, or going backwards, gets very little.
  const give = insult ? 0 : clamp(0.12 + 0.9 * Math.max(0, raise), 0, 0.55);
  s.ask = s.floor + (s.ask - s.floor) * (1 - give);
  if (insult) say = 'The board will not engage at that level.';
  else if (first) say = 'It is a starting point. We need you to move.';
  else if (raise <= 0.01) say = 'You have not moved, so neither will we by much.';
  else say = 'That is progress. We can come down a little.';
  if (o.earnout < 0.05 && !insult && s.round === 2) say += ' The founders believe in the growth plan and would take part of the price against it.';
  if (o.cash < 0.6 && !insult) say += ' The board is wary of taking that much stock.';
  if (s.interloper && s.round === 3) { s.floor *= 1.035; s.ask = Math.max(s.ask, s.floor * 1.02); say = 'Another party has approached us. Our expectations have gone up.'; s.interloped = true; }
  s.last = Math.max(worth, s.last ?? 0);
  s.history.push({ round: s.round, offer: o, worth, ask: s.ask, say });
  if (s.patience <= 0) {
    if (worth >= s.floor) return settle(s, o, worth, 'Fine. The board will recommend it.');
    s.over = true; s.outcome = { deal: false, why: 'The seller ended talks.' };
    s.history.at(-1).say = 'We are ending talks and staying independent.';
  }
  return s.history.at(-1);
}
function settle(s, o, worth, say) { s.over = true; s.outcome = { deal: true, offer: o, worth, cost: buyerCost(o) }; s.history.push({ round: s.round, offer: o, worth, ask: s.ask, say }); return s.history.at(-1); }
export function walk(s) { s.over = true; s.outcome = { deal: false, why: 'You walked away.' }; }

export function debrief(s) {
  const m = x => `${s.co.cur}${Math.round(x).toLocaleString('en-GB')}m`, o = s.outcome, room = s.value - s.floor;
  if (!o.deal) return {
    score: room < 20 * s.k ? 80 : 30, headline: null,
    lines: [o.why, `The target was worth ${m(s.value)} to you and the seller’s floor was ${m(s.floor)}.`, room < 20 * s.k ? 'There was almost no room for a deal. No deal beats a bad one.' : `There was ${m(room)} of shared value on the table. More movement, or an earn-out, could have closed it.`],
  };
  const gain = s.value - o.cost, lines = [`You paid an expected ${m(o.cost)} for something worth ${m(s.value)} to you: ${gain >= 0 ? `${m(gain)} of value created` : `${m(-gain)} overpaid`}.`, `The seller’s hidden floor was ${m(s.floor)}. They received the equivalent of ${m(o.worth)}.`];
  const v = dcf(s.truth, s.co);
  if (o.cost > v.standalone + v.synergies / 2) lines.push('You gave the seller more than half of the synergies, and you carry all the risk of delivering them.');
  if (o.offer.earnout < 0.05) lines.push('You barely used an earn-out. The seller rates its chances at 75% and you at 50%, so it closes gaps cheaply.');
  else lines.push(`The earn-out saved you about ${m(o.offer.price * o.offer.earnout * (SELLER_EARNOUT - BUYER_EARNOUT))} against paying the same value in cash.`);
  return { score: score(gain < 0 ? 25 + gain / 5 / s.k : 50 + 50 * clamp(gain / Math.max(40 * s.k, room), 0, 1)), headline: gain, lines };
}
