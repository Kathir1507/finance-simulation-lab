// Order book desk: walk the book, quote both sides, price block tenders.
import { rng, score } from './util.js';

export const LENGTH = 180;          // ticks in a session
export const POSITION_LIMIT = 25000;
const LEVELS = 6;
const IMPACT = 0.10 / 10000;        // price move per share traded aggressively
const PERMANENT = 0.4;              // share of that impact that never fades
const cents = x => Math.round(x * 100) / 100;

export function newDesk(seed) {
  const s = {
    seed, r: rng(seed), t: 0, fair: 50, pressure: 0, pos: 0, cash: 0, fines: 0, breaches: 0,
    orders: [], tender: null, decisions: [], log: [], hist: [], maxPos: 0, traded: 0, nextId: 1, over: false,
  };
  for (let i = 0; i < 40; i++) { moveFair(s); s.hist.push(mid(s)); }
  buildBook(s);
  return s;
}

export const mid = s => s.fair + s.pressure;
export const equity = s => s.cash + s.pos * mid(s) - s.fines;

function moveFair(s) {
  s.fair += 0.014 * s.r.normal();
  if (s.r() < 0.008) s.fair += (s.r() < 0.5 ? -1 : 1) * s.r.between(0.1, 0.25);
  s.pressure *= 0.94;
}

function buildBook(s) {
  const half = s.r.between(0.008, 0.025), m = mid(s);
  const side = sign => Array.from({ length: LEVELS }, (_, i) => ({
    price: cents(m + sign * (half + i * 0.02)), size: s.r.int(6, 24) * 100,
  }));
  s.bids = side(-1); s.asks = side(1);
  if (s.asks[0].price <= s.bids[0].price) s.asks.forEach(l => { l.price = cents(l.price + 0.01); });
}

function book(s, qty, price) { s.pos += qty; s.cash -= qty * price; s.traded += Math.abs(qty); s.maxPos = Math.max(s.maxPos, Math.abs(s.pos)); }
function say(s, text) { s.log.unshift({ t: s.t, text }); s.log.length = Math.min(s.log.length, 40); }

// side: 'buy' | 'sell'. Walks visible levels and returns the fill.
export function marketOrder(s, side, qty) {
  if (s.over) return null;
  const sign = side === 'buy' ? 1 : -1, levels = side === 'buy' ? s.asks : s.bids, m = mid(s);
  let left = qty, spent = 0;
  while (left > 0 && levels.length) {
    const take = Math.min(left, levels[0].size);
    spent += take * levels[0].price; left -= take; levels[0].size -= take;
    if (!levels[0].size) levels.shift();
  }
  const filled = qty - left;
  if (!filled) { say(s, 'No liquidity left on that side. Wait for the book to refill.'); return null; }
  const avg = spent / filled;
  book(s, sign * filled, avg);
  s.fair += sign * filled * IMPACT * PERMANENT;
  s.pressure += sign * filled * IMPACT * (1 - PERMANENT);
  const slip = Math.abs(avg - m);
  say(s, `${side === 'buy' ? 'Bought' : 'Sold'} ${filled.toLocaleString('en-US')} at ${avg.toFixed(3)}, ${(slip * 100).toFixed(1)}c from mid`);
  return { filled, avg, slip };
}

export function limitOrder(s, side, qty, price) {
  if (s.over) return null;
  const crosses = side === 'buy' ? s.asks[0] && price >= s.asks[0].price : s.bids[0] && price <= s.bids[0].price;
  if (crosses) return marketOrder(s, side, qty);
  const o = { id: s.nextId++, side, qty, price: cents(price) };
  s.orders.push(o);
  return o;
}
export function cancelAll(s) { s.orders = []; }

// Rough cost per share of working a block out in slices: half the spread plus impact.
export const unwindCost = qty => 0.02 + (qty / 10000) * 0.05;
export function tenderEdge(s, t) {
  const gain = t.side === 'buy' ? mid(s) - t.price : t.price - mid(s);
  return gain - unwindCost(t.size);
}

export function answerTender(s, accept) {
  const t = s.tender;
  if (!t || s.over) return;
  const edge = tenderEdge(s, t);
  s.decisions.push({ ...t, accept, edge, right: accept === edge > 0 });
  if (accept) book(s, (t.side === 'buy' ? 1 : -1) * t.size, t.price);
  say(s, accept ? `Tender accepted: you ${t.side === 'buy' ? 'bought' : 'sold'} ${t.size.toLocaleString('en-US')} at ${t.price.toFixed(2)}` : 'Tender declined');
  s.tender = null;
}

export function tick(s) {
  if (s.over) return;
  s.t++;
  moveFair(s);
  buildBook(s);
  // Stale quotes get picked off when the market moves through them.
  s.orders = s.orders.filter(o => {
    const hit = o.side === 'buy' ? s.asks[0].price <= o.price : s.bids[0].price >= o.price;
    if (hit) { book(s, o.side === 'buy' ? o.qty : -o.qty, o.price); say(s, `Quote run over: ${o.side} ${o.qty.toLocaleString('en-US')} at ${o.price.toFixed(2)}`); }
    return !hit;
  });
  // Outside flow trades against quotes at or inside the best price.
  if (s.r() < 0.55) {
    const flow = s.r() < 0.5 ? 'buy' : 'sell';
    let size = s.r.int(3, 18) * 100;
    const best = flow === 'buy' ? s.asks[0].price : s.bids[0].price;
    for (const o of s.orders) {
      const inside = flow === 'buy' ? o.side === 'sell' && o.price <= best : o.side === 'buy' && o.price >= best;
      if (!inside || !size) continue;
      const q = Math.min(size, o.qty);
      book(s, o.side === 'buy' ? q : -q, o.price); o.qty -= q; size -= q;
      say(s, `Quote filled: ${o.side} ${q.toLocaleString('en-US')} at ${o.price.toFixed(2)}`);
    }
    s.orders = s.orders.filter(o => o.qty > 0);
    s.fair += (flow === 'buy' ? 1 : -1) * 0.003;
  }
  if (s.tender && s.t >= s.tender.expires) answerTender(s, false);
  if (!s.tender && s.t % 30 === 12 && s.t < LENGTH - 15) {
    const side = s.r() < 0.5 ? 'buy' : 'sell', size = s.r.int(6, 18) * 1000, gain = s.r.between(-0.01, 0.24);
    s.tender = { side, size, price: cents(mid(s) + (side === 'buy' ? -gain : gain)), expires: s.t + 15 };
    say(s, 'A client is asking for a block price');
  }
  const over = Math.abs(s.pos) - POSITION_LIMIT;
  if (over > 0) { s.breaches++; s.fines += over * 0.01; }
  s.hist.push(mid(s));
  if (s.t >= LENGTH) close(s);
}

function close(s) {
  if (s.tender) answerTender(s, false);
  s.orders = [];
  s.leftover = s.pos;
  if (s.pos) { const p = mid(s) - Math.sign(s.pos) * (0.05 + unwindCost(Math.abs(s.pos))); book(s, -s.pos, p); }
  s.over = true;
}

// Judgment outweighs profit here: one lucky inventory swing should not hide badly priced blocks.
export function debrief(s) {
  const pnl = equity(s), right = s.decisions.filter(d => d.right).length, n = s.decisions.length || 1;
  const lines = [`You priced ${right} of ${s.decisions.length} tenders correctly.`];
  const bad = s.decisions.find(d => !d.right);
  if (bad) lines.push(bad.accept
    ? `The ${bad.size.toLocaleString('en-US')}-share block you took at ${bad.price.toFixed(2)} was about ${Math.abs(bad.edge * 100).toFixed(1)}c a share short of covering its unwind cost.`
    : `The ${bad.size.toLocaleString('en-US')}-share block you passed on had about ${(bad.edge * 100).toFixed(1)}c a share left after unwind costs.`);
  if (s.leftover) lines.push(`You carried ${Math.abs(s.leftover).toLocaleString('en-US')} shares into the close and paid extra to flatten. Start unwinding earlier.`);
  else lines.push('You finished flat, so none of your result depended on the closing price.');
  if (s.breaches) lines.push(`You spent ${s.breaches} seconds over the position limit and paid $${Math.round(s.fines).toLocaleString('en-US')} in fines.`);
  return { score: score(0.35 * score(40 + pnl / 50) + 50 * right / n + (s.leftover ? 0 : 15) - Math.min(15, s.breaches / 2)), headline: pnl, lines };
}
