import * as E from '../engine/desk.js';
import { num, money, tone, stats, plot } from './kit.js';

export const name = 'Order book', title = 'Run the trading desk for three minutes';
export const brief = 'Trade one stock through a live book. Clients will ask you to take large blocks: accept only when the discount pays for getting out.';
export const guide = [
  '<b>Market orders</b> fill at once but walk up the book, so big ones cost more. <b>Quotes</b> earn the spread, but get run over when the price moves.',
  '<b>Pricing a block:</b> compare its price with the mid. Then subtract what unwinding costs: about half the spread plus 5 cents per 10,000 shares. Take it only if something is left.',
  `<b>Inventory:</b> above ${num(E.POSITION_LIMIT)} shares either way you pay a fine every second. Any position left at the close is flattened at a poor price.`,
];

export function mount(el, seed, done) {
  const s = E.newDesk(seed);
  let timer = null, size = 1000, speed = 1;
  el.innerHTML = `<div class="stats" id="d-stats"></div><div class="cols">
    <div class="panel" id="d-book"></div>
    <div class="stack first"><div class="tender" id="d-tender"></div>
      <div class="panel"><h3>Trade</h3><div class="row" id="d-size">${[500, 1000, 2500, 5000].map(q => `<button data-size="${q}" aria-pressed="${q === size}">${num(q)}</button>`).join('')}</div>
      <div class="row" style="margin-top:10px"><button class="buy" data-a="buy">Buy at market</button><button class="sell" data-a="sell">Sell at market</button></div>
      <div class="row" style="margin-top:10px"><button data-a="bid">Quote bid</button><button data-a="ask">Quote offer</button><button data-a="cancel">Cancel quotes</button></div></div>
      <div class="row"><button class="go" id="d-run" data-a="run">Start the session</button><button data-a="speed" id="d-speed">Speed 1x</button></div></div></div>
    <div class="cols" style="margin-top:20px"><div class="panel"><h3>Mid price</h3><svg class="plot" id="d-chart" role="img" aria-label="Mid price over the session"></svg></div><div class="panel"><h3>Blotter</h3><ul class="log" id="d-log"></ul></div></div>`;
  const $ = id => el.querySelector('#' + id);
  let shownTender;

  function tender() {
    const t = s.tender;
    if (t !== shownTender) {
      shownTender = t;
      $('d-tender').innerHTML = t
        ? `<h3>Client wants to ${t.side === 'buy' ? 'sell you' : 'buy from you'} ${num(t.size)} shares at ${t.price.toFixed(2)}</h3><p id="d-gap"></p><div class="row"><button class="go" data-a="yes">Accept block</button><button data-a="no">Decline</button></div>`
        : '<h3>No block on offer</h3><p>Clients call about every 30 seconds. Each offer lasts 15 seconds.</p>';
    }
    if (t) { const g = (t.side === 'buy' ? E.mid(s) - t.price : t.price - E.mid(s)) * 100; $('d-gap').innerHTML = `${Math.abs(g).toFixed(1)}c a share ${g >= 0 ? 'better' : 'worse'} than mid. ${Math.max(0, t.expires - s.t)} seconds left.`; }
  }
  function draw() {
    const left = E.LENGTH - s.t, eq = E.equity(s), far = Math.abs(s.pos) / E.POSITION_LIMIT;
    $('d-stats').innerHTML = stats([['Time left', `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`], ['Profit', money(eq), tone(Math.round(eq))], ['Position', num(s.pos), far > 1 ? 'down' : ''], ['Limit used', `${Math.round(far * 100)}%`, far > 1 ? 'down' : ''], ['Fines', money(s.fines)]]);
    const max = 2400, mine = (side, p) => s.orders.filter(o => o.side === side && Math.abs(o.price - p) < 0.011).reduce((a, o) => a + o.qty, 0);
    const lvl = (l, side, c) => `<div class="lvl" style="--c:var(--${c})"><b>${l.price.toFixed(2)}</b><i style="width:${Math.min(100, l.size / max * 100)}%"></i><span>${num(l.size)}</span></div>`;
    const quotes = s.orders.map(o => `${o.side === 'buy' ? 'Bid' : 'Offer'} ${num(o.qty)} at ${o.price.toFixed(2)}`).join(', ');
    $('d-book').innerHTML = `<h3>Order book</h3>${[...s.asks].reverse().map(l => lvl(l, 'sell', 'sell')).join('')}<div class="midline">${E.mid(s).toFixed(3)} mid</div>${s.bids.map(l => lvl(l, 'buy', 'buy')).join('')}<p class="soft" style="margin:12px 0 0">${quotes ? `Your quotes: ${quotes}` : 'You have no quotes in the book.'}</p>`;
    $('d-log').innerHTML = s.log.map(l => `<li>${l.text}</li>`).join('') || '<li>Your trades will appear here.</li>';
    plot($('d-chart'), { series: [{ pts: s.hist.map((v, i) => [i, v]), color: 'var(--buy)' }], yf: v => v.toFixed(2) });
    tender();
  }
  const halt = () => { clearInterval(timer); timer = null; };
  const run = () => { halt(); timer = setInterval(step, 1000 / speed); $('d-run').textContent = 'Pause'; };
  function step() {
    E.tick(s); draw();
    if (s.over) { halt(); el.querySelectorAll('button').forEach(b => { b.disabled = true; }); $('d-run').textContent = 'Session closed'; done(E.debrief(s)); }
  }
  el.onclick = e => {
    const b = e.target.closest('button'); if (!b || s.over) return;
    if (b.dataset.size) { size = +b.dataset.size; el.querySelectorAll('[data-size]').forEach(x => x.setAttribute('aria-pressed', x === b)); return; }
    const a = b.dataset.a;
    if (a === 'run') { if (timer) { halt(); b.textContent = 'Resume'; } else run(); return; }
    if (a === 'speed') { speed = speed === 1 ? 2 : 1; b.textContent = `Speed ${speed}x`; if (timer) run(); return; }
    if (!timer) run();
    if (a === 'buy' || a === 'sell') E.marketOrder(s, a, size);
    if (a === 'bid' && s.bids[0]) E.limitOrder(s, 'buy', size, s.bids[0].price);
    if (a === 'ask' && s.asks[0]) E.limitOrder(s, 'sell', size, s.asks[0].price);
    if (a === 'cancel') E.cancelAll(s);
    if (a === 'yes' || a === 'no') E.answerTender(s, a === 'yes');
    draw();
  };
  draw();
  return halt;
}
