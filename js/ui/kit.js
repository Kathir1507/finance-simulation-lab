// Small shared pieces for the simulator screens.
export const num = (x, d = 0) => x.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d });
export const money = (x, sym = '$', d = 0, tail = '', loc = 'en-GB') => `${x < 0 && Math.abs(x) >= 0.5 / 10 ** d ? '−' : ''}${sym}${Math.abs(x).toLocaleString(loc, { minimumFractionDigits: d, maximumFractionDigits: d })}${tail}`;
export const pct = (x, d = 1) => `${x < 0 ? '−' : ''}${Math.abs(x * 100).toFixed(d)}%`;
export const tone = x => (x > 0 ? 'up' : x < 0 ? 'down' : '');
export const stats = list => list.map(([k, v, c = '']) => `<div><span>${k}</span><b class="${c}">${v}</b></div>`).join('');
export const bar = (label, share, text, color = 'var(--buy)') => `<div class="bar" style="--c:${color}"><span>${label}</span><i style="width:${Math.max(0, Math.min(100, share * 100))}%"></i><span>${text}</span></div>`;
export const slider = (id, label, min, max, step, value) => `<div class="slide"><label for="${id}">${label}<output id="${id}-out"></output></label><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}"></div>`;

export function result(d, extra = '') {
  return `<section class="done" tabindex="-1" id="debrief"><div class="n">${d.score}<small>out of 100</small></div><div><h3>Debrief</h3><ul>${d.lines.map(l => `<li>${l}</li>`).join('')}</ul>${extra}<div class="row"><button class="go" data-a="new">New scenario</button><button data-a="again">Replay this one</button></div></div></section>`;
}

// Line chart drawn at the element's real width. series: [{pts:[[x,y]], color, dash, label}]
export function plot(svg, { series, marks = [], yf = v => num(v), xf = null, zero = false }) {
  const W = svg.clientWidth || 600, H = svg.clientHeight || 210, L = 62, R = 14, T = 16, B = xf ? 26 : 10;
  const all = series.flatMap(s => s.pts), xs = all.map(p => p[0]), ys = all.map(p => p[1]).concat(zero ? [0] : []);
  let [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const pad = (y1 - y0 || Math.abs(y1) * 0.02 || 1) * 0.1; y0 -= pad; y1 += pad;
  const X = v => L + ((v - x0) / (x1 - x0 || 1)) * (W - L - R), Y = v => T + ((y1 - v) / (y1 - y0)) * (H - T - B);
  const grid = [0.1, 0.5, 0.9].map(f => y0 + (y1 - y0) * f).map(v => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end">${yf(v)}</text>`).join('');
  const base = zero ? `<line x1="${L}" x2="${W - R}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--ink)" stroke-width="1.5"/>` : '';
  const lines = series.map(s => `<polyline fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linejoin="round" ${s.dash ? 'stroke-dasharray="6 5"' : ''} points="${s.pts.map(p => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' ')}"/>`).join('');
  const vs = marks.map(m => `<line x1="${X(m.x)}" x2="${X(m.x)}" y1="${T}" y2="${H - B}" stroke="var(--brown)" stroke-dasharray="3 4"/><text x="${X(m.x) + (X(m.x) > W * 0.7 ? -5 : 5)}" y="${T + 2}" text-anchor="${X(m.x) > W * 0.7 ? 'end' : 'start'}" style="fill:var(--brown)">${m.label}</text>`).join('');
  const xt = xf ? [x0, (x0 + x1) / 2, x1].map((v, i) => `<text x="${X(v)}" y="${H - 6}" text-anchor="${['start', 'middle', 'end'][i]}">${xf(v)}</text>`).join('') : '';
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = grid + base + lines + vs + xt;
}
export const key = items => `<p class="soft">${items.map(([c, t]) => `<b style="color:${c}">${t}</b>`).join(' &nbsp; ')}</p>`;
