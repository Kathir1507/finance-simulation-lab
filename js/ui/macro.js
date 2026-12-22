import * as E from '../engine/macro.js';
import { money, tone, stats, bar } from './kit.js';

export const name = 'Macro shocks', title = 'Trade ten headlines before the move is gone';
export const brief = `You get ${E.SECONDS} seconds a headline. Buy, sell or pass on the market shown. Half of the move is gone every 5 seconds.`;
export const guide = [
  '<b>Trade the surprise, not the news.</b> Compare the number with the consensus. If they match, the price has usually moved already, and passing is the right answer.',
  '<b>Chain it through rates.</b> Higher inflation or growth means higher expected policy rates. That means lower bond prices, a stronger currency and pressure on growth stocks.',
  '<b>Size to conviction.</b> Size 3 triples both the gain and the mistake.',
];

export function mount(el, seed, done) {
  const s = E.newMacro(seed);
  let raf = null, start = 0, size = 2, phase = 'idle';
  el.innerHTML = `<div class="stats" id="m-stats"></div><div class="cols"><div><div class="news" id="m-news" aria-live="polite"></div><div class="timer"><i id="m-time"></i></div><div class="row" id="m-act"></div></div><div class="panel"><h3>Leaderboard</h3><div id="m-peers"></div><small>The other desks are simulated.</small></div></div>`;
  const $ = id => el.querySelector('#' + id), secs = () => (performance.now() - start) / 1000;

  function board() {
    $('m-stats').innerHTML = stats([['Headline', `${Math.min(s.i + (phase === 'live' ? 1 : 0), E.ROUNDS)} of ${E.ROUNDS}`], ['Profit', money(s.pnl), tone(Math.round(s.pnl))], ['Right calls', s.results.filter(r => r.right).length]]);
    const all = [...s.peers.map(p => [p.name, p.pnl]), ['You', s.pnl]].sort((a, b) => b[1] - a[1]), max = Math.max(1, ...all.map(a => Math.abs(a[1])));
    $('m-peers').innerHTML = all.map(([n, v]) => bar(n === 'You' ? '<b>You</b>' : n, Math.abs(v) / max, money(v), v < 0 ? 'var(--sell)' : n === 'You' ? 'var(--ink)' : 'var(--buy)')).join('');
  }
  function show() {
    phase = 'live'; const e = s.rounds[s.i];
    $('m-news').innerHTML = `<strong>${e.headline}</strong><p>Your market: ${e.asset}</p>`;
    $('m-act').innerHTML = `<button class="buy" data-side="1">Buy</button><button class="sell" data-side="-1">Sell</button><button data-side="0">Pass</button>${[1, 2, 3].map(q => `<button data-size="${q}" aria-pressed="${q === size}">Size ${q}</button>`).join('')}`;
    start = performance.now(); board(); loop();
  }
  function loop() {
    const left = 1 - secs() / E.SECONDS; $('m-time').style.width = `${Math.max(0, left * 100)}%`;
    if (left <= 0) return choose(0);
    raf = requestAnimationFrame(loop);
  }
  function choose(side) {
    cancelAnimationFrame(raf); phase = 'review';
    const r = E.answer(s, side, size, Math.min(secs(), E.SECONDS)), did = side ? `You ${side > 0 ? 'bought' : 'sold'} after ${r.secs.toFixed(1)} seconds: ${money(r.pnl)}.` : 'You passed.';
    $('m-news').innerHTML = `<strong>${r.right ? 'Right call' : 'Wrong call'}. ${r.asset} ${r.actual >= 0 ? 'rose' : 'fell'} ${Math.abs(r.actual).toFixed(1)}%.</strong><p>${r.why}</p><p>${did}</p>`;
    $('m-act').innerHTML = s.over ? '' : '<button class="go" data-next>Next headline</button>';
    board();
    if (s.over) done(E.debrief(s));
  }
  $('m-news').innerHTML = `<strong>${E.ROUNDS} headlines, ${E.SECONDS} seconds each</strong><p>Not every headline deserves a trade.</p>`;
  $('m-act').innerHTML = '<button class="go" data-next>Show the first headline</button>';
  el.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if ('next' in b.dataset && phase !== 'live' && !s.over) show();
    else if (b.dataset.size) { size = +b.dataset.size; el.querySelectorAll('[data-size]').forEach(x => x.setAttribute('aria-pressed', x === b)); }
    else if (b.dataset.side && phase === 'live') choose(+b.dataset.side);
  };
  board();
  return () => cancelAnimationFrame(raf);
}
