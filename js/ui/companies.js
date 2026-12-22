// Target picker shared by the LBO and M&A screens. Figures come from data/companies.json.
let list = null, chosen = '';
async function load() {
  if (list) return list;
  const res = await fetch(new URL('../../data/companies.json', import.meta.url));
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { companies } = await res.json();
  if (!companies.every(c => c.ebitda > 0 && c.fcf > 0)) throw new Error('unusable figures');
  return (list = companies);
}
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const usd = x => typeof x === 'number' ? `$${Math.round(x).toLocaleString('en-GB')}m` : x;
const date = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

// play(company or null) draws the game. facts(company) says which filed figures it uses.
// fits(company) hides targets that a simulator's model cannot price sensibly.
export function withCompany(el, play, facts, fits = () => true) {
  let alive = true;
  el.innerHTML = '<div style="margin-bottom:14px"><label for="target">Target company</label><select id="target" style="max-width:100%"><option value="">Fictional company</option></select><p class="soft" id="target-note" style="margin-top:8px" role="status"></p></div><div class="game"></div>';
  const pick = el.querySelector('#target'), note = el.querySelector('#target-note');
  const start = () => {
    const c = chosen && list ? list.find(x => x.ticker === chosen && fits(x)) : null;
    pick.value = c ? c.ticker : '';
    if (c) {
      const money = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, k === 'cik' ? v : usd(v)]));
      note.innerHTML = `${esc(c.what)}. Uses ${esc(facts({ ...money, debtReported: c.debtReported }))} for the year to ${date(c.yearEnd)}. Source: <a href="https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&amp;CIK=${Number(c.cik)}&amp;type=10-K" style="color:inherit">SEC filings</a>. The deal is invented. ${esc(c.name)} is not known to be for sale and has no link to this site.`;
    } else note.textContent = 'An invented business with round numbers.';
    play(c);
  };
  pick.onchange = () => { chosen = pick.value; document.getElementById('debriefslot').innerHTML = ''; start(); };
  if (!chosen) start();
  load().then(cs => {
    if (!alive) return;
    pick.insertAdjacentHTML('beforeend', cs.filter(fits).map(c => `<option value="${esc(c.ticker)}">${esc(c.name)}</option>`).join(''));
    if (chosen) start();
  }).catch(() => { if (!alive) return; pick.disabled = true; if (chosen) { chosen = ''; start(); } note.textContent = 'Company filings could not be loaded, so only the fictional company is available.'; });
  return () => { alive = false; };
}
