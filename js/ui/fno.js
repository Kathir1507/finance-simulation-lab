import * as E from '../engine/fno.js';
import { num, money, tone, stats, plot, bar, key } from './kit.js';

const rs = x => money(x, '₹', 0, '', 'en-IN');
export const name = 'Options week', title = 'Trade futures and options into expiry';
export const brief = 'You have ₹5,00,000 and five sessions until expiry. Play a simulated week with a policy announcement, or replay a real Nifty 50 week without knowing which one it is.';
export const guide = [
  '<b>Time decay</b> takes money from option buyers every session, and fastest near expiry. Being right about direction but late still loses.',
  '<b>The event is in the price.</b> In a simulated week, implied volatility climbs before the announcement and collapses after it. Buyers need a move bigger than about 1.3% to win.',
  '<b>Spreads cut both ways.</b> Selling a further strike against one you buy lowers cost and margin, and caps your gain.',
  '<b>Indicators</b> describe what the price has already done. In real weeks you can show 20 and 50-day averages, Bollinger Bands (20 days, 2 standard deviations) and RSI (14 days). They update at the end of each session. The debrief compares the opening signal with its record since the history began.',
  '<b>Real weeks</b> use actual Nifty 50 daily moves from Yahoo Finance, restarted from about 25,000 so the level gives nothing away. Movement within each day is invented. Option prices come from a model that uses the previous 20 days’ volatility plus 10%; they are not historical quotes.',
  `One lot is ${E.LOT} units. Margin, charges and settlement are simplified and do not match any real exchange’s rules. Interest rates are set to zero.`,
];

// The chosen mode and the downloaded history survive moving between scenarios.
let mode = 'sim', history = null;
const shown = { avg: true, bands: true, rsi: true };
async function loadHistory() {
  if (history) return history;
  const res = await fetch(new URL('../../data/nifty.json', import.meta.url));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { days } = await res.json();
  if (!Array.isArray(days) || days.length < 100) throw new Error('history is too short');
  return (history = days);
}
const month = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export function mount(el, seed, done) {
  el.innerHTML = '<div class="row" role="group" aria-label="Market" style="margin-bottom:6px"><button data-market="sim">Simulated week</button><button data-market="real">Real Nifty week</button></div><p class="soft" id="f-mode" role="status"></p><div id="f-game"></div>';
  const note = el.querySelector('#f-mode'), game = el.querySelector('#f-game');
  let alive = true;
  async function start(next) {
    let days = null, failed = false;
    if (next === 'real') {
      note.textContent = 'Loading market history…';
      try { days = await loadHistory(); } catch { next = 'sim'; failed = true; }
      if (!alive) return;
    }
    mode = next;
    el.querySelectorAll('[data-market]').forEach(b => b.setAttribute('aria-pressed', b.dataset.market === mode));
    note.textContent = failed ? 'Real market history could not be loaded, so this is a simulated week.'
      : mode === 'real' ? `Five trading days in a row, picked from ${month(days[0][0])} to ${month(days.at(-1)[0])}. The debrief tells you which.`
        : 'A policy announcement lands in the middle of day three. Decide what to hold through it.';
    play(game, seed, days, done);
  }
  el.querySelectorAll('[data-market]').forEach(b => { b.onclick = () => { document.getElementById('debriefslot').innerHTML = ''; start(b.dataset.market); }; });
  start(mode);
  return () => { alive = false; };
}

function play(el, seed, days, done) {
  const s = E.newFno(seed, days);
  let lots = 1, note = '';
  el.innerHTML = `<div class="stats" id="f-stats"></div><div class="cols"><div class="panel"><h3>Option chain</h3><div class="row" style="margin-bottom:8px"><button class="buy" id="f-buy" data-mode="1" aria-label="Tap a price to buy">Buying</button><span>Lots</span>${[1, 2, 5].map(q => `<button data-lots="${q}" aria-pressed="${q === 1}">${q}</button>`).join('')}</div><p class="soft">Tap a price to trade it.</p><div class="scroll"><table class="tight" id="f-chain"></table></div><p class="msg" id="f-msg" role="status"></p></div>
    <div class="stack"><div class="row"><button class="go" data-go="1">Next hour</button><button data-go="6">Next session</button><button data-go="99">Run to expiry</button></div><div class="panel"><h3>Positions</h3><div id="f-pos"></div></div><div class="panel"><h3>What moved your profit</h3><div id="f-why"></div></div></div></div>
    <div class="cols" style="margin-top:20px"><div class="panel"><h3>Profit at expiry</h3><svg class="plot" id="f-pay" role="img" aria-label="Profit at expiry by index level"></svg></div><div class="panel"><h3>Index</h3>${s.week ? `<div class="row">${[['avg', 'Averages'], ['bands', 'Bollinger'], ['rsi', 'RSI']].map(([k, t]) => `<button data-ind="${k}" aria-pressed="${shown[k]}">${t}</button>`).join('')}</div>` : ''}<svg class="plot" id="f-ix" role="img" aria-label="Index level through the week"></svg><div id="f-ixkey"></div><div id="f-rsibox" hidden><h3>RSI</h3><svg class="plot" id="f-rsi" style="height:120px" role="img" aria-label="Relative strength index, 14 days"></svg></div></div></div>`;
  const $ = id => el.querySelector('#' + id);
  let dir = 1;
  const label = k => k === 'FUT' ? 'Future' : `${k.slice(2)} ${k[0] === 'C' ? 'call' : 'put'}`;

  function draw() {
    const eq = E.equity(s), g = E.greeks(s), m = E.margin(s), toEvent = E.EVENT_STEP - s.step;
    $('f-stats').innerHTML = stats([['Index', num(s.spot)], ['Session', s.over ? 'Expired' : `Day ${Math.floor(s.step / E.PER_DAY) + 1}, hour ${s.step % E.PER_DAY + 1}`], ...(s.week ? [] : [['Announcement', toEvent > 0 ? `in ${toEvent} hr` : 'Done']]), ['Implied vol', s.over ? '–' : `${(E.atmVol(s.step, s.volShift, s.vols) * 100).toFixed(1)}%`], ['Profit', rs(eq - E.CAPITAL), tone(Math.round(eq - E.CAPITAL))], ['Margin used', `${Math.round(100 * m / eq)}%`]]);
    const atm = s.strikes.reduce((a, k) => Math.abs(k - s.spot) < Math.abs(a - s.spot) ? k : a);
    const cell = k => { const q = E.quote(s, k), p = dir > 0 ? q.ask : q.bid; return `<button data-k="${k}" aria-label="${dir > 0 ? 'Buy' : 'Sell'} ${label(k)} at ${p.toFixed(1)}" ${s.over ? 'disabled' : ''}>${k === 'FUT' ? num(p) : p.toFixed(1)}</button>`; };
    $('f-chain').innerHTML = `<thead><tr><th>Strike</th><th>Call</th><th>Put</th></tr></thead><tbody>${s.strikes.map(k => `<tr class="${k === atm ? 'at' : ''}"><td>${num(k)}</td><td>${cell('CE' + k)}</td><td>${cell('PE' + k)}</td></tr>`).join('')}<tr><td>Future</td><td colspan="2">${cell('FUT')}</td></tr></tbody>`;
    const pos = Object.entries(s.positions);
    $('f-pos').innerHTML = pos.length ? `<table class="tight"><thead><tr><th>Contract</th><th>Lots</th><th>Price</th></tr></thead><tbody>${pos.map(([k, q]) => `<tr><td>${label(k)}</td><td class="${tone(q)}">${q > 0 ? '+' : '−'}${Math.abs(q)}</td><td>${E.price(s, k).toFixed(1)}</td></tr>`).join('')}</tbody></table>
      <p class="soft" style="margin-top:10px">1% index move ${rs(g.delta * s.spot * 0.01)}. One session of decay ${rs(g.theta)}. One point of volatility ${rs(g.vega)}.</p><button data-close>Close everything</button>` : '<p>No positions. Tap a price in the chain to open one.</p>';
    const a = s.attribution, rows = [['Direction', a.spot], ['Time decay', a.time], ['Volatility', a.vol], ['Costs', a.cost]], max = Math.max(1, ...rows.map(r => Math.abs(r[1])));
    $('f-why').innerHTML = rows.map(([n, v]) => bar(n, Math.abs(v) / max, rs(v), v < 0 ? 'var(--sell)' : 'var(--buy)')).join('');
    const lo = s.spot * 0.95, hi = s.spot * 1.05, lv = [...Array.from({ length: 61 }, (_, i) => lo + (hi - lo) * i / 60), ...s.strikes.filter(k => k > lo && k < hi)].sort((x, y) => x - y);
    plot($('f-pay'), { series: [{ pts: lv.map(x => [x, E.expiryPnl(s, x)]), color: 'var(--buy)' }], zero: true, marks: [{ x: s.spot, label: 'Index now' }], yf: v => `${v < 0 ? '−' : ''}₹${Math.abs(v / 1000).toFixed(0)}k`, xf: v => num(v) });
    if (s.week) drawIndicators();
    else plot($('f-ix'), { series: [{ pts: s.hist.map((v, i) => [i, v]), color: 'var(--ink)' }], marks: !s.week && s.step >= E.EVENT_STEP ? [{ x: E.EVENT_STEP, label: 'Announcement' }] : [] });
    $('f-msg').textContent = note;
  }
  function drawIndicators() {
    const rows = E.indicators(s), line = (k, color, dash) => ({ pts: rows.filter(r => r[k] !== null).map(r => [r.x, r[k]]), color, dash });
    const price = line('close', 'var(--ink)'), series = [], items = [['var(--ink)', 'Index']], hour = s.step % E.PER_DAY;
    if (hour) price.pts.push([rows.at(-1).x + hour / E.PER_DAY, s.spot]);
    if (shown.bands) { series.push(line('upper', 'var(--soft)', true), line('lower', 'var(--soft)', true)); items.push(['var(--soft)', 'Bollinger Bands']); }
    if (shown.avg) { series.push(line('fast', 'var(--buy)'), line('slow', 'var(--sell)')); items.push(['var(--buy)', '20-day average'], ['var(--sell)', '50-day average']); }
    const xf = v => v < 0 ? `${Math.round(-v)} days before` : 'Now', marks = [{ x: 0, label: 'Week starts' }];
    plot($('f-ix'), { series: [...series, price].filter(x => x.pts.length), marks, xf: v => v === rows[0].x || v > -1 ? xf(v === rows[0].x ? v : 0) : '' });
    $('f-ixkey').innerHTML = key(items);
    const strength = line('rsi', 'var(--brown)');
    $('f-rsibox').hidden = !shown.rsi || !strength.pts.length;
    if ($('f-rsibox').hidden) return;
    const flat = v => ({ pts: [[rows[0].x, v], [rows.at(-1).x, v]], color: 'var(--line)', dash: true });
    $('f-rsibox').querySelector('h3').textContent = `RSI ${rows.at(-1).rsi.toFixed(0)} (above 70 is overbought, below 30 is oversold)`;
    plot($('f-rsi'), { series: [flat(70), flat(30), strength] });
  }
  el.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.ind) { shown[d.ind] = !shown[d.ind]; b.setAttribute('aria-pressed', shown[d.ind]); drawIndicators(); return; }
    if (s.over) return;
    if (d.mode) { dir = -dir; b.textContent = dir > 0 ? 'Buying' : 'Selling'; b.className = dir > 0 ? 'buy' : 'sell'; b.setAttribute('aria-label', `Tap a price to ${dir > 0 ? 'buy' : 'sell'}`); }
    if (d.lots) { lots = +d.lots; el.querySelectorAll('[data-lots]').forEach(x => x.setAttribute('aria-pressed', x === b)); }
    if (d.k) { const r = E.trade(s, d.k, dir * lots); note = r.ok ? `${dir > 0 ? 'Bought' : 'Sold'} ${lots} lot${lots > 1 ? 's' : ''} of ${label(d.k)} at ${r.px.toFixed(1)}.` : r.why; }
    if ('close' in d) { E.closeAll(s); note = 'All positions closed.'; }
    if (d.go) {
      note = '';
      const n = d.go === '6' ? E.PER_DAY - s.step % E.PER_DAY : +d.go;
      for (let i = 0; i < n && !s.over; i++) {
        E.advance(s);
        if (!s.week && s.step === E.EVENT_STEP) note = `Announcement: the index moved ${(s.eventMove * 100).toFixed(1).replace('-', '−')}%.`;
        if (s.justCalled) { note += ' Margin call. Your positions were closed.'; break; }
      }
    }
    draw();
    if (s.over) { el.querySelectorAll('button:not([data-ind])').forEach(x => { x.disabled = true; }); done(E.debrief(s)); }
  };
  draw();
}
