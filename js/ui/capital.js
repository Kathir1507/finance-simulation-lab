import * as E from '../engine/capital.js';
import { num, money, stats, slider, plot, key } from './kit.js';

const m = x => money(x, '£', 0, 'm');
export const name = 'Capital plan', title = 'Run the balance sheet for eight quarters';
export const brief = 'You are the finance chief. Choose projects, set debt, and buy back or issue shares. A slump is coming, but you do not know when.';
export const guide = [
  '<b>Haircut the forecasts.</b> Project sponsors are optimistic and usually deliver 55% to 110% of what they promise. A project adds value when its real yearly EBITDA times 8 beats its cost.',
  '<b>Buy back low, issue high.</b> The share price swings around fair value. Buying above it, or issuing below it, moves value to someone else.',
  '<b>Keep dry powder.</b> The 3.5x covenant is tested on that quarter’s earnings. A slump cuts those by about a quarter, just when borrowing is most tempting. If cash falls below £20m, you are forced to issue shares at a 25% discount.',
];

export function mount(el, seed, done) {
  const s = E.newCapital(seed), start = E.intrinsic(s);
  let fund = [false, false];
  el.innerHTML = `<div class="stats" id="c-stats"></div><div class="cols"><div class="stack"><div class="panel"><h3>Projects this quarter</h3><div id="c-proj"></div></div><div class="panel"><h3>Fair value per share</h3><svg class="plot" id="c-chart" role="img" aria-label="Fair value and market price per share by quarter"></svg>${key([['var(--buy)', 'Fair value'], ['var(--sell)', 'Market price']])}</div></div>
    <div class="stack"><div class="panel"><h3>Funding</h3>${slider('c-debt', 'Debt', -150, 150, 10, 0)}${slider('c-equity', 'Shares', -100, 100, 10, 0)}<p id="c-pre"></p><button class="go" data-a="play">Close the quarter</button></div><div class="panel"><h3>Board minutes</h3><ul class="log" id="c-log" aria-live="polite"></ul></div></div></div>`;
  const $ = id => el.querySelector('#' + id), plan = () => ({ fund, debt: +$('c-debt').value, equity: +$('c-equity').value });
  function draw() {
    const w = s.world[Math.min(s.q, E.QUARTERS - 1)], p = plan(), px = E.marketPrice(s), fair = E.intrinsic(s), gap = px / fair - 1;
    const last = s.history.at(-1);
    $('c-stats').innerHTML = stats([['Quarter', s.over ? 'Finished' : `${s.q + 1} of ${E.QUARTERS}`], ['Cash', m(s.cash)], ['Debt', m(s.debt)], ['Share price', `£${px.toFixed(2)}`], ['Against fair value', `${gap >= 0 ? '+' : '−'}${Math.abs(gap * 100).toFixed(0)}%`, gap >= 0 ? 'up' : 'down'], ['Last demand', last ? `${Math.round(last.demand * 100)}%` : 'Normal', last && last.demand < 0.9 ? 'down' : '']]);
    $('c-proj').innerHTML = s.over ? '<p>The eight quarters are complete.</p>' : w.projects.map((x, i) => `<button class="pick" data-p="${i}" aria-pressed="${fund[i]}">${x.name}: ${m(x.cost)}<small>Sponsor promises £${x.stated.toFixed(1)}m of EBITDA a year from quarter ${s.q + E.LAG + 1}. ${fund[i] ? 'Funded.' : 'Tap to fund.'}</small></button>`).join('');
    $('c-debt-out').textContent = p.debt ? `${p.debt > 0 ? 'Draw' : 'Repay'} ${m(Math.abs(p.debt))}` : 'No change';
    $('c-equity-out').textContent = p.equity ? `${p.equity > 0 ? 'Issue' : 'Buy back'} ${m(Math.abs(p.equity))}` : 'No change';
    if (!s.over) {
      const v = E.preview(s, p), slump = E.leverage(v.debt, v.cash, (s.base * 0.75));
      $('c-pre').innerHTML = `If demand is normal you end with <b class="${v.cash < E.MIN_CASH ? 'down' : ''}">${m(v.cash)}</b> of cash and <b class="${v.leverage > E.COVENANT ? 'down' : ''}">${v.leverage.toFixed(1)}x</b> leverage. If demand drops by a quarter, leverage is at least <b class="${slump > E.COVENANT ? 'down' : ''}">${slump.toFixed(1)}x</b> against a ${E.COVENANT}x limit. Debt costs ${(E.interestRate(s, v.debt) * 100).toFixed(1)}%.`;
    } else $('c-pre').textContent = '';
    $('c-log').innerHTML = [...s.history].reverse().map(h => `<li><b>Quarter ${h.q}.</b> EBITDA £${h.ebitda.toFixed(0)}m at ${Math.round(h.demand * 100)}% of normal demand. ${h.notes.join(' ')}</li>`).join('') || '<li>No quarters closed yet.</li>';
    plot($('c-chart'), { series: [{ pts: [[0, start], ...s.history.map(h => [h.q, h.value])], color: 'var(--buy)' }, { pts: s.history.map((h, i) => [i, h.price]).concat(s.over ? [] : [[s.q, px]]), color: 'var(--sell)' }], yf: v => `£${v.toFixed(1)}`, xf: v => v === 0 ? 'Start' : Number.isInteger(v) ? `Q${v}` : '' });
  }
  el.oninput = draw;
  el.onclick = e => {
    const b = e.target.closest('button'); if (!b || s.over) return;
    if (b.dataset.p) { fund[b.dataset.p] = !fund[b.dataset.p]; draw(); el.querySelector(`[data-p="${b.dataset.p}"]`).focus(); return; }
    E.play(s, plan()); fund = [false, false]; $('c-debt').value = 0; $('c-equity').value = 0;
    draw();
    if (s.over) { el.querySelectorAll('button,input').forEach(x => { x.disabled = true; }); done(E.debrief(s)); }
  };
  draw();
  return () => {};
}
