import * as desk from './ui/desk.js';
import * as macro from './ui/macro.js';
import * as fno from './ui/fno.js';
import * as lbo from './ui/lbo.js';
import * as mna from './ui/mna.js';
import * as capital from './ui/capital.js';
import { bar, result } from './ui/kit.js';

const SIMS = { desk, macro, options: fno, lbo, merger: mna, capital };
const main = document.getElementById('main'), KEY = 'finance-lab-record';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
let record = load(), stop = null, current = null, seed = 1;

const fresh = () => 1 + Math.floor(Math.random() * 99999);
function drawRecord() {
  document.getElementById('record').innerHTML = Object.entries(SIMS).map(([id, s]) => {
    const r = record[id];
    return bar(s.name, r ? r.best / 100 : 0, r ? `${r.best} best` : 'Not yet', 'var(--ink)');
  }).join('');
}
function save(id, score) {
  const r = record[id] || { best: 0, plays: 0 };
  record[id] = { best: Math.max(r.best, score), plays: r.plays + 1 };
  try { localStorage.setItem(KEY, JSON.stringify(record)); } catch { /* private mode: keep it for this visit */ }
  drawRecord();
}

function open(id, nextSeed = fresh()) {
  stop?.();
  current = id; seed = nextSeed;
  const s = SIMS[id];
  document.getElementById('tabs').innerHTML = Object.entries(SIMS).map(([k, v]) => `<a href="#${k}" ${k === id ? 'aria-current="page"' : ''}>${v.name}</a>`).join('');
  document.querySelector('nav [aria-current]').scrollIntoView({ block: 'nearest', inline: 'nearest' });
  main.innerHTML = `<div class="top"><div><h2>${s.title}</h2><p>${s.brief}</p></div>
    <form class="code" id="codeform"><div><label for="code">Scenario</label><input id="code" inputmode="numeric" maxlength="5" value="${seed}"></div><button>Load</button></form></div>
    <div id="debriefslot"></div><div id="sim"></div>
    <details><summary>How to think about it</summary>${s.guide.map(g => `<p>${g}</p>`).join('')}<p class="soft">Send a friend the scenario number and they will face the same starting conditions.</p></details>`;
  document.getElementById('codeform').onsubmit = e => {
    e.preventDefault();
    const n = parseInt(document.getElementById('code').value, 10);
    open(current, n > 0 ? n : fresh());
  };
  stop = s.mount(document.getElementById('sim'), seed, (d, extra) => {
    save(id, d.score);
    const slot = document.getElementById('debriefslot');
    slot.innerHTML = result(d, extra);
    slot.onclick = e => { const a = e.target.dataset.a; if (a) open(id, a === 'again' ? seed : fresh()); };
    document.getElementById('debrief').focus();
  });
}
const route = () => { const id = location.hash.slice(1); open(id in SIMS ? id : 'desk'); };
addEventListener('hashchange', route);
drawRecord();
route();
