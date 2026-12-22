// Seeded randomness, so any session can be replayed exactly.
export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  next.between = (lo, hi) => lo + (hi - lo) * next();
  next.int = (lo, hi) => Math.floor(next.between(lo, hi + 1));
  next.normal = () => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  next.shuffle = list => {
    const a = [...list];
    for (let i = a.length - 1; i > 0; i--) {
      const j = next.int(0, i);
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  return next;
}

export const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export const score = x => Math.round(clamp(x, 0, 100));

// Standard normal CDF (Abramowitz & Stegun 7.1.26, error below 1.5e-7).
export function normCdf(x) {
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * z);
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  const erf = 1 - poly * Math.exp(-z * z);
  return x >= 0 ? (1 + erf) / 2 : (1 - erf) / 2;
}

// Annual IRR by bisection. Returns -1 when the equity is wiped out.
export function irr(flows) {
  const npv = r => flows.reduce((s, f, i) => s + f / (1 + r) ** i, 0);
  if (!flows.some(f => f > 0)) return -1;
  let lo = -0.99, hi = 5;
  for (let i = 0; i < 100; i++) {
    const mid = (lo + hi) / 2;
    if (npv(mid) > 0) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}
