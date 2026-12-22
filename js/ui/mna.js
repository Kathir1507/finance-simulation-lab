import { withCompany } from './companies.js';
import * as E from '../engine/mna.js';
import { num, pct, stats, bar, slider } from './kit.js';

export const name = 'M&A deal', title = 'Value the target, then negotiate the deal';
export const brief = 'Build your own valuation from uncertain guidance. Then bargain with a board that has a floor it will not tell you.';
export const guide = [
  '<b>Fix your limit before you talk.</b> Value the business at the cautious end of guidance and count only the synergies you trust. Do not raise the valuation to justify a higher bid.',
  '<b>Move in shrinking steps.</b> The board concedes when you do. An insulting bid burns two rounds of patience; a normal one burns one.',
  '<b>Trade what each side values differently.</b> The seller thinks the earn-out has a 75% chance of paying; you think 50%. A pound of earn-out costs you less than it is worth to them.',
  '<b>Real companies</b> use free cash flow, debt and cash from their latest annual report. The stock market value, growth outlook, board and synergies (3% of revenue) are invented. Leases are left out of debt.',
  'The seller values £1 of your stock at 94p. A break fee costs you little and buys some goodwill.',
];

export const mount = (el, seed, done) => withCompany(el, c => play(el.querySelector('.game'), seed, done, c), c => `free cash flow ${c.fcf}, debt ${c.debtReported ? c.debt : 'none reported'} and cash ${c.cash}`);

function play(el, seed, done, company) {
  const co = company ? E.fromFiling(company) : E.FICTION, s = E.newMna(seed, co), m = x => `${x < 0 ? '−' : ''}${co.cur}${num(Math.abs(Math.round(x)))}m`, step = Math.max(5, 5 * 10 ** Math.floor(Math.log10(s.market / 500))), near = x => Math.round(x / step) * step;
  const [g0, g1] = s.guidance.growth;
  el.innerHTML = `<div class="stats" id="n-stats"></div><div class="cols"><div class="stack"><div class="panel"><h3>Value and price</h3><div id="n-bars"></div><p class="soft" id="n-term" style="margin-top:10px"></p></div><div class="panel"><h3>Across the table</h3><ul class="log" id="n-log" aria-live="polite"></ul></div></div>
    <div class="stack"><div class="panel"><h3>Your valuation</h3>${slider('n-growth', 'Cash flow growth', 0, 0.12, 0.005, Math.round((g0 + g1) / 2 * 200) / 200)}${slider('n-wacc', 'Discount rate', 0.08, 0.12, 0.0025, 0.095)}${slider('n-syn', 'Synergies delivered', 0, 1, 0.05, 0.6)}<p class="soft">Management guides to growth of ${pct(g0)} to ${pct(g1)}. Advisers suggest a discount rate of 8.5% to 10.5%. ${m(co.synergy)} a year of synergies is claimed.</p></div>
    <div class="panel"><h3>Your offer</h3>${slider('n-price', 'Headline price', near(s.market), near(s.market * 1.9), step, near(s.market * 1.15))}${slider('n-cash', 'Paid in cash', 0, 1, 0.05, 0.8)}${slider('n-earn', 'Held back as earn-out', 0, 0.25, 0.01, 0)}${slider('n-fee', 'Break fee', 0, 0.05, 0.005, 0.01)}<div class="row"><button class="go" data-a="offer">Make offer</button><button data-a="walk">Walk away</button></div></div></div></div>`;
  const $ = id => el.querySelector('#' + id), v = id => +$(id).value;
  const terms = () => ({ price: v('n-price'), cash: v('n-cash'), earnout: v('n-earn'), fee: v('n-fee') });
  function draw() {
    const o = terms(), d = E.dcf({ growth: v('n-growth'), wacc: v('n-wacc'), synergy: v('n-syn') }, co), cost = E.buyerCost(o), worth = E.sellerValue(o);
    [['growth', pct(v('n-growth'))], ['wacc', pct(v('n-wacc'), 2)], ['syn', pct(v('n-syn'), 0)], ['price', m(o.price)], ['cash', pct(o.cash, 0)], ['earn', pct(o.earnout, 0)], ['fee', pct(o.fee)]].forEach(([k, t]) => { $(`n-${k}-out`).textContent = t; });
    $('n-stats').innerHTML = stats([['Your value', m(d.total)], ['Offer costs you', m(cost)], ['Left for you', m(d.total - cost), d.total >= cost ? 'up' : 'down'], ['Premium to market', pct(o.price / s.market - 1, 0)], ['Board’s patience', s.over ? '–' : `${Math.max(0, s.patience)} of 6`]]);
    const rows = [[company ? 'Market (invented)' : 'Market value', s.market, 'var(--soft)'], ['Standalone', d.standalone, 'var(--buy)'], ['With synergies', d.total, 'var(--buy)'], ['Offer, to them', worth, 'var(--ink)'], ...(s.round ? [['They ask for', s.ask, 'var(--sell)']] : []), ...(s.over ? [['Their floor', s.floor, 'var(--brown)'], ['True value', s.value, 'var(--brown)']] : [])], max = Math.max(...rows.map(r => r[1]));
    $('n-bars').innerHTML = rows.map(([n, x, c]) => bar(n, x / max, m(x), c)).join('');
    $('n-term').textContent = `${pct(d.terminalShare, 0)} of the business value sits in the terminal value, so small changes to the discount rate matter.`;
    $('n-log').innerHTML = [...s.history].reverse().map(h => `<li><b>Offer ${h.round}, ${m(h.offer.price)}.</b> “${h.say}” ${s.over ? '' : `They want the equivalent of ${m(h.ask)}.`}</li>`).join('') || '<li>The board is waiting for your first offer.</li>';
  }
  el.oninput = draw;
  el.onclick = e => {
    const a = e.target.dataset.a; if (!a || s.over) return;
    if (a === 'offer') E.offer(s, terms()); else E.walk(s);
    draw();
    if (s.over) { el.querySelectorAll('button,input').forEach(x => { x.disabled = true; }); done(E.debrief(s)); }
  };
  draw();
}
