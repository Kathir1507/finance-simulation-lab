import * as E from '../engine/lbo.js';
import { num, pct, stats, plot, slider, key, tone } from './kit.js';

export const name = 'LBO auction', title = 'Win the buyout without breaking the covenants';
export const brief = 'The target earns £100m of EBITDA. Set your price and debt package, and outbid two rivals. Then five years of trading decide whether the structure holds.';
export const guide = [
  '<b>Debt lifts returns until it breaks.</b> Check the downside line before each bid. If it crosses the covenant, a recession sends you back for more equity.',
  '<b>Certainty has a price.</b> Above 5.5x total debt, the seller marks your bid down because the financing might fail.',
  '<b>Know your walk-away price first.</b> Funds usually want around 20% a year. An 18% hurdle is used to judge whether walking away was right.',
  'The model exits at 10.5x in year five, sweeps all spare cash into senior debt and charges interest on opening balances. A breach is fixed with new equity.',
];

export function mount(el, seed, done) {
  const s = E.newLbo(seed);
  el.innerHTML = `<div class="stats" id="l-stats"></div><div class="cols"><div class="panel"><h3 id="l-ct">Leverage against the covenant</h3><svg class="plot" id="l-chart" style="height:270px" role="img" aria-label="Debt to EBITDA by year against the covenant limit"></svg><div id="l-key"></div></div>
    <div class="stack"><div class="panel"><h3>Your bid</h3>${slider('l-mult', 'Price', 8, 12, 0.1, 9)}${slider('l-senior', 'Senior debt', 1, 5, 0.25, 3.5)}${slider('l-mezz', 'Mezzanine debt', 0, 2.5, 0.25, 1)}<p class="soft" id="l-note"></p><div class="row"><button class="go" data-a="bid">Submit bid</button><button data-a="walk">Walk away</button></div></div>
    <div class="panel"><h3>Auction</h3><ul class="log" id="l-log" aria-live="polite"></ul></div></div></div><div id="l-table"></div>`;
  const $ = id => el.querySelector('#' + id), deal = () => ({ multiple: +$('l-mult').value, senior: +$('l-senior').value, mezz: +$('l-mezz').value });
  const log = [`${E.topRival(s).name} opens at ${E.topRival(s).bid.toFixed(1)}x.`];

  function draw() {
    const d = deal(), base = E.model(d), down = E.model(d, E.DOWNSIDE), o = s.outcome, real = o?.won ? o.result : null;
    const breachText = m => m.breaches ? `${m.breaches} breach${m.breaches > 1 ? 'es' : ''}` : 'Holds';
    $('l-mult-out').textContent = `${d.multiple.toFixed(1)}x, £${num(d.multiple * 100)}m`;
    $('l-senior-out').textContent = `${d.senior.toFixed(2)}x at ${pct(E.seniorRate(d.senior))}`;
    $('l-mezz-out').textContent = `${d.mezz.toFixed(2)}x at ${pct(E.mezzRate)}`;
    const cut = E.certainty(d);
    $('l-note').textContent = `You put in £${Math.round(base.equity)}m of equity, including 2% fees.${cut ? ` The seller will treat this as ${(d.multiple - cut).toFixed(1)}x because of the debt.` : ''}`;
    $('l-stats').innerHTML = stats([['Base case return', pct(base.irr), base.irr >= 0.18 ? 'up' : 'down'], ['Downside return', pct(down.irr), tone(down.irr)], ['Covenants in downside', breachText(down), down.breaches ? 'down' : 'up'], ['Round', `${Math.min(s.round, s.maxRounds)} of ${s.maxRounds}`], ['Top rival', E.topRival(s) ? `${E.topRival(s).bid.toFixed(1)}x` : 'All out']]);
    const line = (m, k) => [[0, k === 'limit' ? base.opening * 1.3 : base.opening], ...m.years.map(y => [y.year, y[k]])], v = real || down;
    plot($('l-chart'), { series: [{ pts: line(base, 'limit').slice(1), color: 'var(--sell)', dash: true }, { pts: line(base, 'leverage'), color: 'var(--buy)' }, { pts: line(v, 'leverage'), color: 'var(--brown)' }], yf: x => `${x.toFixed(1)}x`, xf: x => x === 0 ? 'Signing' : x === 5 ? 'Year 5' : '' });
    $('l-key').innerHTML = key([['var(--sell)', 'Covenant limit'], ['var(--buy)', 'Base case'], ['var(--brown)', real ? 'What happened' : 'Downside']]);
    $('l-log').innerHTML = log.map(x => `<li>${x}</li>`).join('');
    const m = real || base;
    $('l-table').innerHTML = `<div class="panel" style="margin-top:20px"><h3>${real ? 'What happened' : 'Base case'}, £m</h3><div class="scroll"><table><thead><tr><th>Year</th>${m.years.map(y => `<th>${y.year}</th>`).join('')}</tr></thead><tbody>${[['EBITDA', y => y.ebitda.toFixed(0)], ['Interest', y => y.interest.toFixed(0)], ['Cash after interest', y => y.fcf.toFixed(0).replace('-', '−')], ['Net debt', y => Math.max(0, y.debt).toFixed(0)], ['Interest cover, minimum 2.0x', y => y.cover > 20 ? '20x+' : `${y.cover.toFixed(1)}x`], ['Equity cure', y => y.cure ? `<b class="down">${y.cure.toFixed(0)}</b>` : '–']].map(([n, f]) => `<tr><td>${n}</td>${m.years.map(y => `<td>${f(y)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></div>`;
  }
  el.oninput = () => { if (!s.over) draw(); };
  el.onclick = e => {
    const a = e.target.dataset.a; if (!a || s.over) return;
    const d = deal();
    if (a === 'walk') { E.walk(s, d); log.unshift('You withdrew.'); }
    else {
      E.bid(s, d);
      const top = E.topRival(s), outs = s.rivals.filter(r => r.out).map(r => r.name);
      log.unshift(s.outcome?.won ? `You bid ${d.multiple.toFixed(1)}x. Both rivals are out. The company is yours.` : `You bid ${d.multiple.toFixed(1)}x. ${top.name} is ahead at ${top.bid.toFixed(1)}x.${outs.length ? ` ${outs[0]} is out.` : ''}`);
    }
    draw();
    if (s.over) { el.querySelectorAll('button,input').forEach(x => { x.disabled = true; }); done(E.debrief(s)); }
  };
  draw();
  return () => {};
}
