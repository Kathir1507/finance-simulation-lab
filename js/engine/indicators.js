// Standard chart indicators on daily closes. Entries are null until there is enough history.
export const sma = (x, n) => {
  let sum = 0;
  return x.map((v, i) => { sum += v - (i >= n ? x[i - n] : 0); return i >= n - 1 ? sum / n : null; });
};

// Bollinger Bands: moving average plus and minus k population standard deviations.
export function bollinger(x, n = 20, k = 2) {
  const mid = sma(x, n);
  return x.map((_, i) => {
    if (mid[i] === null) return null;
    const sd = Math.sqrt(x.slice(i - n + 1, i + 1).reduce((a, v) => a + (v - mid[i]) ** 2, 0) / n);
    return { upper: mid[i] + k * sd, lower: mid[i] - k * sd };
  });
}

// RSI with Wilder's smoothing.
export function rsi(x, n = 14) {
  let up = 0, down = 0;
  return x.map((v, i) => {
    if (!i) return null;
    const d = v - x[i - 1], u = Math.max(0, d), w = Math.max(0, -d);
    if (i <= n) { up += u / n; down += w / n; if (i < n) return null; }
    else { up = (up * (n - 1) + u) / n; down = (down * (n - 1) + w) / n; }
    return up + down === 0 ? 50 : 100 * up / (up + down);
  });
}

// One textbook reading per day. Stretched prices take priority over the trend.
export const SIGNALS = {
  overbought: { dir: -1, text: 'overbought (RSI above 70 or price above the upper band), which textbooks read as a pullback coming' },
  oversold: { dir: 1, text: 'oversold (RSI below 30 or price below the lower band), which textbooks read as a bounce coming' },
  uptrend: { dir: 1, text: 'in an uptrend (20-day average above the 50-day), which textbooks read as more gains' },
  downtrend: { dir: -1, text: 'in a downtrend (20-day average below the 50-day), which textbooks read as more losses' },
};

const cache = new WeakMap();
// days: [[date, move%]]. Works on an index that starts at 100, so only the shape matters.
export function analyse(days) {
  if (cache.has(days)) return cache.get(days);
  let level = 100;
  const close = days.map(d => (level *= 1 + d[1] / 100)), fast = sma(close, 20), slow = sma(close, 50), bands = bollinger(close), strength = rsi(close);
  const signal = close.map((c, i) => {
    if (slow[i] === null) return null;
    if (strength[i] > 70 || c > bands[i].upper) return 'overbought';
    if (strength[i] < 30 || c < bands[i].lower) return 'oversold';
    return fast[i] >= slow[i] ? 'uptrend' : 'downtrend';
  });
  // How often the next five trading days went the way each signal says.
  const record = Object.fromEntries(Object.keys(SIGNALS).map(k => [k, { n: 0, right: 0 }])), all = { n: 0, up: 0 };
  for (let i = 0; i + 5 < close.length; i++) {
    if (!signal[i]) continue;
    const up = close[i + 5] > close[i];
    all.n++; all.up += up;
    record[signal[i]].n++; record[signal[i]].right += up === (SIGNALS[signal[i]].dir > 0);
  }
  const out = { close, fast, slow, bands, strength, signal, record, all };
  cache.set(days, out);
  return out;
}
