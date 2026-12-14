// Token Radar v7 — the model.
//
// Question: if a protocol that records no token launched one and its
// record stayed as it is, what would that token be worth, and is
// farming it worth a reader's time? The board answers with one product:
//
//   implied value  =  value if launched  x  peer token odds
//
// Both factors are fitted on the sealed snapshot and tested on data the
// fit never saw. Value-if-launched is a Huber-robust log-log curve of
// market cap on TVL over live-token peers with a cap of at least $5M;
// three specifications compete and the survivor must win a stratified
// 5-fold cross-validation and a walk-forward split (older listings fit,
// newer listings judged) on the geometric mean of the two median
// fold-errors. Peer token odds are an L2 logistic model of "records a
// token" over all 758 protocols; its strongest evidence is the family
// footprint — sibling listings sharing a brand stem, slug stem or rare
// name word, and whether those siblings record a token. Odds are
// scored out-of-fold (AUC, Brier), re-scored on peers only, and
// ablated without the family terms. Rate features are estimated from
// training rows only, so a held-out fold never leaks into its own odds.
// The odds are cross-sectional peer evidence, not a launch forecast.
//
// Every protocol lands in exactly one lane: ranked pre-token,
// already-token (separated, never ranked), or set aside with a reason
// (wrapped / staked / bridge / CEX / exchange product, or a versioned
// relisting). Uncertainty is printed: 200 bootstrap refits with
// logit-jittered odds give 10-90% rank ranges; the 10-90% residual
// band gives value ranges. Farm plans are priced end to end — gas on
// the cheapest listed chain, transaction counts, minutes, capital
// tier, T-bill carry, pro-rata expected share — and judged against a
// $12/hour time hurdle.
//
// Deterministic: folds come from a slug hash, the bootstrap from a
// fixed seed. No name is special-cased; names enter only as generic
// features (stems, shared words, length, version tail).

export interface Proto {
  slug: string; name: string; category: string | null; chains: string[];
  tvl_usd: number; change_7d: number | null; mcap_usd: number | null;
  listed_at: string | null; gecko_id: string | null; symbol: string | null;
}
export interface Snap {
  as_of: string; source: string; floor_usd: number;
  protocols: Proto[]; watchlist: string[];
}

// ------------------------------------------------------------------ utils
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const rnd = (x: number, d: number) => { const f = 10 ** d; return Math.round(x * f) / f; };
function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return 0;
  const pos = q * (sorted.length - 1), lo = Math.floor(pos), hi = Math.ceil(pos);
  return lo === hi ? sorted[lo]! : sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}
const median = (xs: number[]) => quantile([...xs].sort((a, b) => a - b), 0.5);
const catOf = (p: Proto) => p.category ?? 'Uncategorised';
const wordsOf = (p: Proto) => p.name.toLowerCase().match(/[a-z0-9]+/g) ?? [];
const DAY = 86_400_000;
function ageYears(p: Proto, asOfMs: number): number | null {
  if (!p.listed_at) return null;
  const t = Date.parse(p.listed_at + 'T00:00:00Z');
  return Number.isFinite(t) ? (asOfMs - t) / (365.25 * DAY) : null;
}
function hashSlug(slug: string): number { // FNV-1a; folds derive from this alone
  let h = 0x811c9dc5;
  for (let i = 0; i < slug.length; i++) { h ^= slug.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
/** Stratified 5-fold deal: hash order inside each stratum, round-robin. */
function dealFolds(rows: Proto[], stratum: (p: Proto) => string): Map<string, number> {
  const groups = new Map<string, Proto[]>();
  for (const p of rows) { const g = groups.get(stratum(p)) ?? []; g.push(p); groups.set(stratum(p), g); }
  const out = new Map<string, number>();
  for (const g of groups.values())
    [...g].sort((a, b) => hashSlug(a.slug) - hashSlug(b.slug) || (a.slug < b.slug ? -1 : 1))
      .forEach((p, i) => out.set(p.slug, i % 5));
  return out;
}
function rng(seed: number): () => number { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const gauss = (r: () => number) =>
  Math.sqrt(-2 * Math.log(Math.max(r(), 1e-12))) * Math.cos(2 * Math.PI * r());
/** Gaussian elimination with partial pivoting; null when singular. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length, M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[piv]![c]!)) piv = r;
    if (Math.abs(M[piv]![c]!) < 1e-12) return null;
    [M[c], M[piv]] = [M[piv]!, M[c]!];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r]![c]! / M[c]![c]!;
      if (f === 0) continue;
      for (let k = c; k <= n; k++) M[r]![k]! -= f * M[c]![k]!;
    }
  }
  return M.map((row, i) => row[n]! / row[i]!);
}

// ------------------------------------------------------------------ lanes
const COPY_CATS = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking',
  'Liquid Restaking', 'Restaked BTC', 'CEX']);
const EXCHANGES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];
const VERSION_TAIL = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const COPY_WORD = /\b(wrapped|staked|staking)\b/i;
export const hasToken = (p: Proto) => p.gecko_id !== null || p.symbol !== null;
const versioned = (p: Proto) => VERSION_TAIL.test(p.name);
const copyProduct = (p: Proto) =>
  (p.category !== null && COPY_CATS.has(p.category)) || COPY_WORD.test(p.name) ||
  EXCHANGES.some((b) => p.name.startsWith(b));
const isPeer = (p: Proto) => !copyProduct(p) && !versioned(p);
const isRanked = (p: Proto) => isPeer(p) && !hasToken(p);
function asideReason(p: Proto): string {
  if (p.category !== null && COPY_CATS.has(p.category)) return p.category + ' product';
  if (COPY_WORD.test(p.name)) return 'wrapped/staked product';
  if (EXCHANGES.some((b) => p.name.startsWith(b))) return 'exchange product';
  return 'versioned relisting';
}

// ------------------------------------------------------------- peer odds
interface OddsCtx {
  base: number;
  catRate: Map<string, number>; chainRate: Map<string, number>; wordRate: Map<string, number>;
  topCats: string[]; topChains: string[];
  brandGroup: Map<string, Proto[]>; slugGroup: Map<string, Proto[]>; wordGroup: Map<string, Proto[]>;
}
function shrunkRates(rows: Proto[], keysOf: (p: Proto) => string[], prior: number, base: number) {
  const agg = new Map<string, { n: number; t: number }>();
  for (const p of rows) for (const k of keysOf(p)) {
    const e = agg.get(k) ?? { n: 0, t: 0 }; e.n++; if (hasToken(p)) e.t++; agg.set(k, e);
  }
  return new Map([...agg].map(([k, e]) => [k, (e.t + prior * base) / (e.n + prior)]));
}
function frequentKeys(rows: Proto[], keysOf: (p: Proto) => string[], keep: number): string[] {
  const counts = new Map<string, number>();
  for (const p of rows) for (const k of keysOf(p)) counts.set(k, (counts.get(k) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, keep).map(([k]) => k);
}
function groupBy(rows: Proto[], keysOf: (p: Proto) => string[]) {
  const m = new Map<string, Proto[]>();
  for (const p of rows) for (const k of keysOf(p)) { const g = m.get(k) ?? []; g.push(p); m.set(k, g); }
  return m;
}
function oddsContext(rows: Proto[]): OddsCtx {
  const base = rows.filter(hasToken).length / Math.max(rows.length, 1);
  const wordCounts = new Map<string, number>();
  for (const p of rows) for (const w of new Set(wordsOf(p))) wordCounts.set(w, (wordCounts.get(w) ?? 0) + 1);
  const wordAll = shrunkRates(rows, (p) => [...new Set(wordsOf(p))], 10, base);
  return {
    base,
    catRate: shrunkRates(rows, (p) => [catOf(p)], 4, base),
    chainRate: shrunkRates(rows, (p) => p.chains, 20, base),
    // A shared name word only counts as evidence when 4+ protocols share it.
    wordRate: new Map([...wordAll].filter(([w]) => (wordCounts.get(w) ?? 0) >= 4)),
    topCats: frequentKeys(rows, (p) => [catOf(p)], 14),
    topChains: frequentKeys(rows, (p) => p.chains, 15),
    brandGroup: groupBy(rows, (p) => { const w = wordsOf(p); return w.length ? [w[0]!] : []; }),
    slugGroup: groupBy(rows, (p) => [p.slug.split('-')[0]!]),
    wordGroup: groupBy(rows, (p) => [...new Set(wordsOf(p).filter((w) => w.length >= 4))]),
  };
}
/** [sibling count (scaled), shrunk sibling token rate, any sibling has a token] */
function siblingTriple(group: Proto[] | undefined, self: Proto, base: number): number[] {
  const others = (group ?? []).filter((q) => q.slug !== self.slug);
  const withTok = others.filter(hasToken).length;
  return [Math.min(others.length, 6) / 3,
    others.length ? (withTok + base) / (others.length + 1) : base, withTok > 0 ? 1 : 0];
}
const ODDS_BASE_LABELS = ['intercept', 'log TVL', 'log TVL squared', 'age 0-1y hinge',
  'age 1-2.5y hinge', 'age 2.5y+ hinge', 'age missing', '7d growth', 'growth up part',
  'growth down part', 'growth missing', 'chain count', 'single chain', '5+ chains',
  'category token rate', 'chain rate mean', 'chain rate max', 'chain rate min',
  'versioned name', 'copy product', 'name length', 'name words', 'word rate mean',
  'word rate max', 'word rate min'];
function oddsFeatures(p: Proto, ctx: OddsCtx, asOfMs: number, family: boolean): number[] {
  const lt = Math.log10(Math.max(p.tvl_usd, 1)) - 7.5;
  const age = ageYears(p, asOfMs), ah = age ?? 3;
  const g = clamp(p.change_7d ?? 0, -30, 30) / 30;
  const cr = p.chains.map((c) => ctx.chainRate.get(c) ?? ctx.base);
  const words = wordsOf(p);
  const wr = words.map((w) => ctx.wordRate.get(w)).filter((r): r is number => r !== undefined);
  const mean = (xs: number[]) => xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : ctx.base;
  const x = [1, lt, lt * lt,
    Math.min(ah, 1), clamp(ah - 1, 0, 1.5), clamp(ah - 2.5, 0, 2.5), age === null ? 1 : 0,
    g, Math.max(0, g), Math.max(0, -g), p.change_7d === null ? 1 : 0,
    Math.min(p.chains.length, 10) / 4, p.chains.length === 1 ? 1 : 0, p.chains.length >= 5 ? 1 : 0,
    ctx.catRate.get(catOf(p)) ?? ctx.base, mean(cr),
    cr.length ? Math.max(...cr) : ctx.base, cr.length ? Math.min(...cr) : ctx.base,
    versioned(p) ? 1 : 0, copyProduct(p) ? 1 : 0, p.name.length / 15, words.length,
    mean(wr), wr.length ? Math.max(...wr) : ctx.base, wr.length ? Math.min(...wr) : ctx.base,
    ...ctx.topCats.map((c) => (catOf(p) === c ? 1 : 0)),
    ...ctx.topChains.map((c) => (p.chains.includes(c) ? 1 : 0))];
  if (family) {
    // The rarest shared name word (4+ letters, 1-11 others) is the
    // tightest brand family this protocol belongs to.
    let rarest: Proto[] | undefined;
    for (const w of new Set(words.filter((v) => v.length >= 4))) {
      const grp = ctx.wordGroup.get(w);
      if (grp && grp.length >= 2 && grp.length <= 12 && (!rarest || grp.length < rarest.length)) rarest = grp;
    }
    x.push(
      ...siblingTriple(words.length ? ctx.brandGroup.get(words[0]!) : undefined, p, ctx.base),
      ...siblingTriple(ctx.slugGroup.get(p.slug.split('-')[0]!), p, ctx.base),
      ...siblingTriple(rarest, p, ctx.base));
  }
  return x;
}
const sigmoid = (z: number) => 1 / (1 + Math.exp(-clamp(z, -30, 30)));
interface OddsFit { weights: number[]; ctx: OddsCtx; lambda: number; family: boolean; labels: string[] }
function oddsLabels(ctx: OddsCtx, family: boolean): string[] {
  const labels = [...ODDS_BASE_LABELS, ...ctx.topCats.map((c) => 'cat: ' + c),
    ...ctx.topChains.map((c) => 'chain: ' + c)];
  if (family) for (const g of ['brand-stem family', 'slug-stem family', 'rarest-word family'])
    labels.push(g + ' count', g + ' token rate', g + ' any token');
  return labels;
}
/** L2 logistic regression: Newton steps, halving line search. */
function fitOdds(rows: Proto[], asOfMs: number, lambda: number, family: boolean): OddsFit {
  const ctx = oddsContext(rows);
  const X = rows.map((p) => oddsFeatures(p, ctx, asOfMs, family));
  const y = rows.map((p) => (hasToken(p) ? 1 : 0));
  const d = X[0]!.length, n = X.length;
  const loss = (w: number[]) => {
    let total = 0;
    for (let i = 0; i < n; i++) {
      let z = 0; for (let j = 0; j < d; j++) z += X[i]![j]! * w[j]!;
      total += Math.log1p(Math.exp(-Math.abs(z))) + Math.max(z, 0) - y[i]! * z;
    }
    let pen = 0; for (let j = 1; j < d; j++) pen += w[j]! * w[j]!;
    return total / n + (lambda / 2) * pen;
  };
  let w = new Array<number>(d).fill(0);
  for (let step = 0; step < 60; step++) {
    const grad = new Array<number>(d).fill(0);
    const hess = Array.from({ length: d }, () => new Array<number>(d).fill(0));
    for (let i = 0; i < n; i++) {
      let z = 0; for (let j = 0; j < d; j++) z += X[i]![j]! * w[j]!;
      const ph = sigmoid(z), err = ph - y[i]!, v = Math.max(ph * (1 - ph), 1e-9);
      for (let j = 0; j < d; j++) {
        grad[j]! += err * X[i]![j]!;
        const vx = v * X[i]![j]!;
        for (let m = j; m < d; m++) hess[j]![m]! += vx * X[i]![m]!;
      }
    }
    for (let j = 0; j < d; j++) {
      grad[j]! /= n;
      for (let m = j; m < d; m++) { hess[j]![m]! /= n; hess[m]![j] = hess[j]![m]!; }
      if (j > 0) { grad[j]! += lambda * w[j]!; hess[j]![j]! += lambda; }
    }
    if (Math.max(...grad.map(Math.abs)) < 1e-10) break;
    const delta = solve(hess, grad);
    if (!delta) break;
    const before = loss(w);
    let t = 1, next = w.map((v, j) => v - delta[j]!);
    while (loss(next) > before && t > 1e-6) { t /= 2; next = w.map((v, j) => v - t * delta[j]!); }
    w = next;
  }
  return { weights: w, ctx, lambda, family, labels: oddsLabels(ctx, family) };
}
function predictOdds(fit: OddsFit, p: Proto, asOfMs: number): number {
  const x = oddsFeatures(p, fit.ctx, asOfMs, fit.family);
  return clamp(sigmoid(x.reduce((s, v, j) => s + v * fit.weights[j]!, 0)), 0.01, 0.97);
}
/** Fisher-information standard errors for the odds weights. */
function oddsWeightSEs(fit: OddsFit, rows: Proto[], asOfMs: number): number[] {
  const X = rows.map((p) => oddsFeatures(p, fit.ctx, asOfMs, fit.family));
  const d = fit.weights.length, n = X.length;
  const H = Array.from({ length: d }, () => new Array<number>(d).fill(0));
  for (let i = 0; i < n; i++) {
    let z = 0; for (let j = 0; j < d; j++) z += X[i]![j]! * fit.weights[j]!;
    const ph = sigmoid(z), v = Math.max(ph * (1 - ph), 1e-9);
    for (let j = 0; j < d; j++) { const vx = v * X[i]![j]!; for (let m = j; m < d; m++) H[j]![m]! += vx * X[i]![m]!; }
  }
  for (let j = 0; j < d; j++) {
    for (let m = j; m < d; m++) { H[j]![m]! /= n; H[m]![j] = H[j]![m]!; }
    if (j > 0) H[j]![j]! += fit.lambda;
  }
  return fit.weights.map((_, j) => {
    const unit = new Array<number>(d).fill(0); unit[j] = 1;
    const col = solve(H, unit);
    return col ? Math.sqrt(Math.max(col[j]! / n, 0)) : 0;
  });
}
function brandFamily(p: Proto, ctx: OddsCtx) {
  const words = wordsOf(p);
  const others = ((words.length ? ctx.brandGroup.get(words[0]!) : undefined) ?? [])
    .filter((q) => q.slug !== p.slug);
  return { siblings: others.length, withToken: others.filter(hasToken).length };
}

// --------------------------------------------------------- value if launched
type Spec = 'tvl' | 'tvl_age_chains' | 'tvl_age_chains_cat';
const CAP_FLOOR = 5_000_000;
const valueTrain = (snap: Snap) =>
  snap.protocols.filter((p) => isPeer(p) && p.mcap_usd !== null && p.mcap_usd >= CAP_FLOOR);
const deadCaps = (snap: Snap) =>
  snap.protocols.filter((p) => isPeer(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.mcap_usd < CAP_FLOOR);
const SPEC_LABELS: Record<Spec, string[]> = {
  tvl: ['intercept', 'log TVL'],
  tvl_age_chains: ['intercept', 'log TVL', 'age (capped)', 'age missing', 'chain count'],
  tvl_age_chains_cat: ['intercept', 'log TVL', 'age (capped)', 'age missing', 'chain count'],
};
function valueFeatures(p: Proto, spec: Spec, asOfMs: number): number[] {
  const row = [1, Math.log(Math.max(p.tvl_usd, 1)) - 18];
  if (spec !== 'tvl') {
    const age = ageYears(p, asOfMs);
    row.push(age === null ? 0.7 : Math.min(age, 6) / 3, age === null ? 1 : 0,
      Math.min(p.chains.length, 10) / 4);
  }
  return row;
}
interface ValueFit {
  spec: Spec; coef: number[]; catOffset: Map<string, number>;
  bandLo: number; bandHi: number; trainN: number;
}
function logValue(fit: ValueFit, p: Proto, asOfMs: number): number {
  const base = valueFeatures(p, fit.spec, asOfMs).reduce((s, x, j) => s + x * fit.coef[j]!, 0);
  return base + (fit.catOffset.get(catOf(p)) ?? 0);
}
/** Huber IRLS with a small ridge: wild caps get capped pull on the curve. */
function fitValue(train: Proto[], spec: Spec, asOfMs: number): ValueFit {
  const X = train.map((p) => valueFeatures(p, spec, asOfMs));
  const y = train.map((p) => Math.log(p.mcap_usd!));
  const d = X[0]!.length;
  let coef = new Array<number>(d).fill(0);
  for (let iter = 0; iter < 40; iter++) {
    const resid = y.map((v, i) => v - X[i]!.reduce((s, x, j) => s + x * coef[j]!, 0));
    const centre = median(resid);
    const scale = Math.max(1.4826 * median(resid.map((r) => Math.abs(r - centre))), 1e-6);
    const k = 1.345 * scale;
    const A = Array.from({ length: d }, () => new Array<number>(d).fill(0));
    const rhs = new Array<number>(d).fill(0);
    for (let i = 0; i < train.length; i++) {
      const r = Math.abs(resid[i]!), wgt = iter === 0 ? 1 : r <= k ? 1 : k / r;
      for (let j = 0; j < d; j++) {
        rhs[j]! += wgt * X[i]![j]! * y[i]!;
        for (let m = 0; m < d; m++) A[j]![m]! += wgt * X[i]![j]! * X[i]![m]!;
      }
    }
    for (let j = 1; j < d; j++) A[j]![j]! += 1;
    const next = solve(A, rhs);
    if (!next) break;
    const moved = Math.max(...next.map((v, j) => Math.abs(v - coef[j]!)));
    coef = next;
    if (moved < 1e-12) break;
  }
  const catOffset = new Map<string, number>();
  if (spec === 'tvl_age_chains_cat') {
    const agg = new Map<string, number[]>();
    train.forEach((p, i) => {
      const resid = y[i]! - X[i]!.reduce((s, x, j) => s + x * coef[j]!, 0);
      const list = agg.get(catOf(p)) ?? []; list.push(resid); agg.set(catOf(p), list);
    });
    for (const [cat, rs] of agg)
      if (rs.length >= 3)
        catOffset.set(cat, (rs.length / (rs.length + 8)) * (rs.reduce((s, r) => s + r, 0) / rs.length));
  }
  const fit: ValueFit = { spec, coef, catOffset, bandLo: 0, bandHi: 0, trainN: train.length };
  const finalResid = train.map((p, i) => y[i]! - logValue(fit, p, asOfMs)).sort((a, b) => a - b);
  fit.bandLo = quantile(finalResid, 0.1);
  fit.bandHi = quantile(finalResid, 0.9);
  return fit;
}

// --------------------------------------------------------------- validation
function auc(labels: number[], scores: number[]): number {
  const order = scores.map((s, i) => [s, i] as const).sort((a, b) => a[0] - b[0]);
  const ranks = new Array<number>(scores.length).fill(0);
  let i = 0;
  while (i < order.length) {
    let j = i;
    while (j + 1 < order.length && order[j + 1]![0] === order[i]![0]) j++;
    for (let k = i; k <= j; k++) ranks[order[k]![1]] = (i + j) / 2 + 1;
    i = j + 1;
  }
  const pos = labels.filter((v) => v === 1).length, neg = labels.length - pos;
  if (!pos || !neg) return 0.5;
  const rankSum = labels.reduce((s, v, idx) => s + (v === 1 ? ranks[idx]! : 0), 0);
  return (rankSum - (pos * (pos + 1)) / 2) / (pos * neg);
}
/** Out-of-fold odds: each fold scored by a model that never saw it. */
function oddsOOF(snap: Snap, asOfMs: number, lambda: number, family: boolean): number[] {
  const rows = snap.protocols;
  const folds = dealFolds(rows, (p) => (hasToken(p) ? 'token' : 'none'));
  const pred = new Array<number>(rows.length).fill(0);
  for (let f = 0; f < 5; f++) {
    const fit = fitOdds(rows.filter((p) => folds.get(p.slug) !== f), asOfMs, lambda, family);
    rows.forEach((p, i) => { if (folds.get(p.slug) === f) pred[i] = predictOdds(fit, p, asOfMs); });
  }
  return pred;
}
function capQuartiles(rows: Proto[]): (p: Proto) => string {
  const sorted = [...rows].sort((a, b) => Math.log(a.mcap_usd!) - Math.log(b.mcap_usd!));
  const q = new Map(sorted.map((p, i) => [p.slug, Math.min(3, Math.floor((4 * i) / sorted.length))]));
  return (p) => 'q' + (q.get(p.slug) ?? 0);
}
function valueCV(train: Proto[], spec: Spec, asOfMs: number) {
  const folds = dealFolds(train, capQuartiles(train));
  const absErr: number[] = []; let inside = 0, judged = 0;
  for (let f = 0; f < 5; f++) {
    const fit = fitValue(train.filter((p) => folds.get(p.slug) !== f), spec, asOfMs);
    for (const p of train.filter((q) => folds.get(q.slug) === f)) {
      const actual = Math.log(p.mcap_usd!), pred = logValue(fit, p, asOfMs);
      absErr.push(Math.abs(actual - pred));
      if (actual >= pred + fit.bandLo && actual <= pred + fit.bandHi) inside++;
      judged++;
    }
  }
  return { cvX: Math.exp(median(absErr)), coverage: judged ? inside / judged : 0 };
}
function valueWF(train: Proto[], spec: Spec, asOfMs: number): number {
  const dated = train.filter((p) => p.listed_at !== null)
    .sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : 1));
  const half = Math.floor(dated.length / 2);
  const fit = fitValue(dated.slice(0, half), spec, asOfMs);
  return Math.exp(median(dated.slice(half).map((p) =>
    Math.abs(Math.log(p.mcap_usd!) - logValue(fit, p, asOfMs)))));
}

export interface Metrics {
  oddsAuc: number; oddsBrier: number; oddsBaseBrier: number;
  oddsPeerAuc: number; oddsPeerBrier: number; oddsLambda: number;
  aucNoFamily: number; brierNoFamily: number;
  calibration: { predicted: number; observed: number; n: number }[];
  specs: { spec: Spec; label: string; cvX: number; wfX: number; coverage: number }[];
  specUsed: Spec; cvX: number; wfX: number; naiveCvX: number;
  bandCoverage: number; allPeerCvX: number;
  coef: number[]; coefSe: number[]; coefLabels: string[];
  bandMult: [number, number];
  oddsWeights: { label: string; w: number; se: number }[];
}
function computeMetrics(snap: Snap, asOfMs: number) {
  const labels = snap.protocols.map((p) => (hasToken(p) ? 1 : 0));
  const baseRate = labels.reduce((s, v) => s + v, 0) / labels.length;
  const brierOf = (pred: number[]) =>
    pred.reduce((s, p, i) => s + (p - labels[i]!) ** 2, 0) / pred.length;
  // Penalty strength is itself chosen out-of-fold, by Brier score.
  let bestLambda = 0.01, bestBrier = Infinity, bestPred: number[] = [];
  for (const lambda of [0.001, 0.003, 0.01, 0.03]) {
    const pred = oddsOOF(snap, asOfMs, lambda, true);
    const b = brierOf(pred);
    if (b < bestBrier) { bestBrier = b; bestLambda = lambda; bestPred = pred; }
  }
  const peerIdx = snap.protocols.map((p, i) => (isPeer(p) ? i : -1)).filter((i) => i >= 0);
  const noFamily = oddsOOF(snap, asOfMs, bestLambda, false);
  const calibration: Metrics['calibration'] = [];
  for (let bin = 0; bin < 5; bin++) {
    const members = bestPred.map((p, i) => [p, labels[i]!] as const)
      .filter(([p]) => p >= bin / 5 && (bin === 4 ? p <= 1 : p < (bin + 1) / 5));
    if (members.length) calibration.push({
      predicted: rnd(members.reduce((s, [p]) => s + p, 0) / members.length, 3),
      observed: rnd(members.reduce((s, [, v]) => s + v, 0) / members.length, 3),
      n: members.length,
    });
  }
  const train = valueTrain(snap);
  const specNames: Record<Spec, string> = {
    tvl: 'log TVL only', tvl_age_chains: 'log TVL + age + chains',
    tvl_age_chains_cat: '+ category offsets',
  };
  const specs = (Object.keys(specNames) as Spec[]).map((spec) => {
    const { cvX, coverage } = valueCV(train, spec, asOfMs);
    return { spec, label: specNames[spec], cvX: rnd(cvX, 3),
      wfX: rnd(valueWF(train, spec, asOfMs), 3), coverage: rnd(coverage, 3) };
  });
  // Both-tests rule: lowest geometric mean of CV and walk-forward error.
  let used = specs[0]!;
  for (const c of specs.slice(1))
    if (Math.sqrt(c.cvX * c.wfX) < Math.sqrt(used.cvX * used.wfX)) used = c;
  const valueFit = fitValue(train, used.spec, asOfMs);
  // Naive yardstick: median mcap/TVL ratio, judged the same way.
  const naiveFolds = dealFolds(train, capQuartiles(train));
  const naiveErr: number[] = [];
  for (let f = 0; f < 5; f++) {
    const tr = train.filter((p) => naiveFolds.get(p.slug) !== f);
    const ratio = median(tr.map((p) => p.mcap_usd! / Math.max(p.tvl_usd, 1)));
    for (const p of train.filter((q) => naiveFolds.get(q.slug) === f))
      naiveErr.push(Math.abs(Math.log(p.mcap_usd!) - Math.log(ratio * p.tvl_usd)));
  }
  const allPeers = snap.protocols.filter((p) => isPeer(p) && p.mcap_usd !== null && p.mcap_usd > 0);
  const oddsFit = fitOdds(snap.protocols, asOfMs, bestLambda, true);
  const ses = oddsWeightSEs(oddsFit, snap.protocols, asOfMs);
  const metrics: Metrics = {
    oddsAuc: rnd(auc(labels, bestPred), 3), oddsBrier: rnd(bestBrier, 4),
    oddsBaseBrier: rnd(labels.reduce((s, v) => s + (baseRate - v) ** 2, 0) / labels.length, 4),
    oddsPeerAuc: rnd(auc(peerIdx.map((i) => labels[i]!), peerIdx.map((i) => bestPred[i]!)), 3),
    oddsPeerBrier: rnd(peerIdx.reduce((s, i) => s + (bestPred[i]! - labels[i]!) ** 2, 0) / peerIdx.length, 4),
    oddsLambda: bestLambda,
    aucNoFamily: rnd(auc(labels, noFamily), 3), brierNoFamily: rnd(brierOf(noFamily), 4),
    calibration, specs, specUsed: used.spec, cvX: used.cvX, wfX: used.wfX,
    naiveCvX: rnd(Math.exp(median(naiveErr)), 3), bandCoverage: used.coverage,
    allPeerCvX: rnd(valueCV(allPeers, used.spec, asOfMs).cvX, 3),
    coef: valueFit.coef.map((c) => rnd(c, 4)), coefSe: [], coefLabels: SPEC_LABELS[used.spec],
    bandMult: [rnd(Math.exp(valueFit.bandLo), 3), rnd(Math.exp(valueFit.bandHi), 3)],
    oddsWeights: oddsFit.weights.map((w, j) => ({ label: oddsFit.labels[j]!, w: rnd(w, 3), se: rnd(ses[j]!, 3) })),
  };
  return { metrics, oddsFit, valueFit };
}

// --------------------------------------------------------------- farm plans
// Priced, not slogans: cheapest listed chain at a stated gas price,
// transaction counts, minutes, capital tier, carry at a 4.3% T-bill
// rate, and a pro-rata expected share (5% of implied value reaching
// farmers, split over participating capital assumed at 2% of TVL).
// FARM when the expected share covers the all-in cost (gas + carry +
// time at $12/hour) three times over, WATCH at once, SKIP below.
const GAS_PER_TX: Record<string, number> = {
  Ethereum: 4.5, Bitcoin: 3.0, Tron: 1.2, Avalanche: 0.4, Arbitrum: 0.35,
  Binance: 0.3, Optimism: 0.3, Base: 0.25, Linea: 0.2, Scroll: 0.2,
  'zkSync Era': 0.2, Mantle: 0.15, Plasma: 0.1, 'Hyperliquid L1': 0.1,
  Polygon: 0.05, Monad: 0.05, Berachain: 0.05, Sonic: 0.04, Sui: 0.03,
  Solana: 0.02, xDai: 0.02,
};
export const TBILL_APR = 0.043;
export const TIME_HURDLE = 12;
function cheapestChain(p: Proto): { chain: string; gas: number } {
  const usable = p.chains.filter((c) => c !== 'Bitcoin' || p.chains.length === 1);
  const pool = usable.length ? usable : ['Ethereum'];
  let best = pool[0]!;
  for (const c of pool) if ((GAS_PER_TX[c] ?? 0.5) < (GAS_PER_TX[best] ?? 0.5)) best = c;
  return { chain: best, gas: GAS_PER_TX[best] ?? 0.5 };
}
/** Own-chain row: a listed chain carries the protocol's own brand stem. */
function ownChainOf(p: Proto): string | null {
  const stem = p.slug.split('-')[0]!.toLowerCase();
  const first = wordsOf(p)[0] ?? '';
  for (const c of p.chains) {
    const cWords = c.toLowerCase().match(/[a-z0-9]+/g) ?? [];
    if (cWords.includes(stem) || (first.length >= 4 && cWords.includes(first))) return c;
  }
  return null;
}
interface Play { position: string; activity: string; hygiene: string;
  txPerWeek: number; minPerWeek: number; weeks: number }
const PLAYS: Record<string, Play> = {
  Dexs: { position: 'Add {capital} of liquidity to a major pair (stable/stable or ETH/stable) on {chain}; thin pairs can lose more to impermanent loss than any allocation returns.',
    activity: 'Swap through the pool two or three times a week on {chain} and leave the LP position standing between rebalances.',
    hygiene: 'Check the fee tier weekly; under roughly 2% APR in fees the position is not paying for its lock-up risk.',
    txPerWeek: 3, minPerWeek: 25, weeks: 12 },
  Lending: { position: 'Supply {capital} of stablecoins (or ETH where that market is deepest) on {chain} and leave it supplied; a standing balance is what lending launches have rewarded.',
    activity: 'Borrow a small amount against the supply, under 25% loan-to-value, and repay inside the week so both sides of the market show.',
    hygiene: 'Hold the health factor above 2.0 with a price alert set; one liquidation destroys capital and history together.',
    txPerWeek: 2, minPerWeek: 20, weeks: 12 },
  Yield: { position: 'Deposit {capital} in the flagship vault on {chain}, picking the longest track record rather than the loudest headline APY.',
    activity: 'Compound or top up once a week and otherwise leave it alone; vault programmes weight duration over churn.',
    hygiene: 'Read the strategy breakdown monthly; if the vault rotates somewhere you would not hold directly, exit to the base asset.',
    txPerWeek: 1, minPerWeek: 15, weeks: 12 },
  'Yield Aggregator': { position: 'Deposit {capital} in the aggregator vault on {chain} whose underlying strategy you can name and verify, not the top-APY listing.',
    activity: 'Add about 2% of the position each week, so the record reads as continuing participation rather than a single deposit.',
    hygiene: 'Watch the vault share price weekly; a falling share price means the strategy is losing money whatever the points say.',
    txPerWeek: 1, minPerWeek: 15, weeks: 12 },
  RWA: { position: 'Allocate {capital} to the tokenised treasury or credit product on {chain} only after confirming redemption terms and the issuer of record.',
    activity: 'Hold through a full yield distribution cycle and reinvest the distribution instead of withdrawing it.',
    hygiene: 'Check the collateral report monthly; here the risk is issuer and custody risk, not only contract risk.',
    txPerWeek: 1, minPerWeek: 20, weeks: 16 },
  'Risk Curators': { position: 'Deposit {capital} in a curated vault on {chain} and write down the curator and its markets; you are farming the curator layer, not the market underneath.',
    activity: 'Stay through at least one curator reallocation and log what changed; duration is the signal here.',
    hygiene: 'A curator reaching into a sub-$5M market or a single borrower is an exit trigger, not a footnote.',
    txPerWeek: 1, minPerWeek: 20, weeks: 12 },
  Derivatives: { position: 'Fund a margin account on {chain} with {capital} and trade small, hedged size; the aim is a genuine volume history, not directional profit.',
    activity: 'Place three to five small trades a week, delta-neutral where possible, keeping total fees under 1% of capital a month.',
    hygiene: 'Never put more than 5% of the account behind one position; a blown account ends the farm and the history together.',
    txPerWeek: 4, minPerWeek: 40, weeks: 10 },
  CDP: { position: 'Mint the stablecoin against {capital} of collateral on {chain} at 200% or better collateralisation, then hold the minted stable or provide it as liquidity.',
    activity: 'Put the minted stable to work in one venue on {chain} and top up collateral whenever the ratio drifts down.',
    hygiene: 'Watch the peg and the collateral ratio weekly; a depeg or a sliding ratio is an immediate unwind signal.',
    txPerWeek: 2, minPerWeek: 20, weeks: 12 },
  'Basis Trading': { position: 'Run the delta-neutral basis trade with {capital} on {chain}: long spot or LP, short the perp, sized so funding is the return.',
    activity: 'Rebalance the hedge weekly and log the funding; two straight negative-funding weeks means pause, not push.',
    hygiene: 'Keep a margin buffer above 30% on the short leg; one liquidation leaves naked directional exposure.',
    txPerWeek: 2, minPerWeek: 35, weeks: 10 },
  'Onchain Capital Allocator': { position: 'Deposit {capital} in the allocator strategy on {chain} after reading which venues it routes to; the allocation history is the product.',
    activity: 'Leave the deposit through two rebalancing cycles and add one small top-up a month.',
    hygiene: 'Compare realised yield with plain holding each month; if the allocator trails, the complexity is unpaid.',
    txPerWeek: 1, minPerWeek: 15, weeks: 12 },
  'Liquidity Manager': { position: 'Place {capital} in a managed concentrated-liquidity vault on {chain} in a major pair; the manager pays the rebalance gas.',
    activity: 'Check weekly that the position is in range and fees are accruing; move only after two out-of-range checks in a row.',
    hygiene: 'Compare fees with simply holding the pair; trailing holding by more than 3% means withdraw.',
    txPerWeek: 1, minPerWeek: 15, weeks: 12 },
  'Leveraged Farming': { position: 'Open a leveraged farm position with {capital} on {chain} at no more than 2x, in a stable or ETH pair only.',
    activity: 'Harvest and compound weekly; deleverage one notch if the borrow rate passes the farm yield.',
    hygiene: 'Set a hard exit if the position value falls 15% from entry, whatever the points promise.',
    txPerWeek: 2, minPerWeek: 30, weeks: 8 },
  Restaking: { position: 'Restake {capital} of ETH or its liquid staking token through the protocol on {chain}, choosing operators with a public record.',
    activity: 'Delegate, then leave it alone: restaking rewards weight duration, and operator churn adds risk without signal.',
    hygiene: 'Read the slashing terms for every service your stake secures; opt out of any you cannot state plainly.',
    txPerWeek: 1, minPerWeek: 15, weeks: 16 },
  'Staking Pool': { position: 'Stake {capital} in the pool on {chain} and keep the receipt token in the same wallet; splitting wallets dilutes the record.',
    activity: 'Claim and restake rewards monthly rather than weekly, keeping gas under 1% of the position.',
    hygiene: 'Confirm the unstaking queue before depositing; an exit longer than 14 days means halve the size.',
    txPerWeek: 1, minPerWeek: 10, weeks: 16 },
  Chain: { position: 'Bridge {capital} onto the chain and use its flagship applications: one DEX position and one lending supply, split evenly.',
    activity: 'Make three to five genuine transactions a week across two or more applications; chain farms reward breadth.',
    hygiene: 'Keep only the farming amount on this chain and the rest somewhere you trust more; bridge risk is real.',
    txPerWeek: 4, minPerWeek: 30, weeks: 12 },
  'Cross Chain Bridge': { position: 'Bridge {capital} across the protocol between its two deepest routes, then put the arrived funds to work instead of bridging straight back.',
    activity: 'Make one genuine bridge transfer every two weeks in alternating directions, sized so fees stay under 0.5%.',
    hygiene: 'Never leave funds sitting in the bridge contract, and verify addresses from official links only.',
    txPerWeek: 1, minPerWeek: 15, weeks: 12 },
};
const DEFAULT_PLAY: Play = {
  position: 'Deposit or supply {capital} into the core product on {chain}, in the deepest market available, and keep it there.',
  activity: 'Use the product genuinely once or twice a week — a top-up, a trade, a claim — so the history shows continuing use.',
  hygiene: 'Re-check monthly: if TVL halves or the team goes silent, withdraw first and ask questions afterwards.',
  txPerWeek: 2, minPerWeek: 20, weeks: 12,
};
const money = (x: number) =>
  x >= 1000 ? '$' + Math.round(x).toLocaleString('en-US') : '$' + x.toFixed(x < 10 ? 2 : 0);
export interface FarmPlan {
  steps: string[];
  capitalUsd: number; chain: string; gasPerTx: number; txTotal: number;
  gasUsd: number; minutes: number; carryUsd: number; costUsd: number;
  expectedUsd: number; netPerHour: number;
  verdict: 'FARM' | 'WATCH' | 'SKIP'; weeks: number;
}
function farmPlan(p: Proto, implied: number, odds: number): FarmPlan {
  const { chain, gas } = cheapestChain(p);
  const play = PLAYS[catOf(p)] ?? DEFAULT_PLAY;
  const capital = p.tvl_usd >= 1e9 ? 5000 : p.tvl_usd >= 2.5e8 ? 2500 : p.tvl_usd >= 5e7 ? 1000 : 500;
  const setupTx = 3, weeklyTx = play.txPerWeek * play.weeks, reviewTx = 1;
  const txTotal = setupTx + weeklyTx + reviewTx;
  const gasUsd = txTotal * gas;
  const minutes = 60 + play.minPerWeek * play.weeks + 20;
  const carry = capital * TBILL_APR * (play.weeks / 52);
  const cost = gasUsd + carry + (minutes / 60) * TIME_HURDLE;
  const expected = implied * 0.05 * (capital / (0.02 * Math.max(p.tvl_usd, 1)));
  const verdict: FarmPlan['verdict'] = expected >= 3 * cost ? 'FARM' : expected >= cost ? 'WATCH' : 'SKIP';
  const netPerHour = (expected - gasUsd - carry) / (minutes / 60);
  const fill = (t: string) => t.replaceAll('{capital}', money(capital)).replaceAll('{chain}', chain);
  const timing = p.change_7d === null
    ? 'The snapshot reports no 7-day TVL change: start at half tier until two weekly readings exist, then decide on the full position.'
    : p.change_7d < -10
      ? `TVL fell ${Math.abs(p.change_7d).toFixed(1)}% in the snapshot week: stage the entry in two halves a week apart and stop if it falls another 10%.`
      : p.change_7d > 15
        ? `TVL jumped ${p.change_7d.toFixed(1)}% in the snapshot week: enter at the full tier now, since late capital usually earns a smaller share.`
        : `TVL moved ${p.change_7d.toFixed(1)}% in the snapshot week, a calm reading: enter at the full tier in one deposit.`;
  const steps = [
    `Set up on ${chain}, the cheapest of its ${p.chains.length} listed chain${p.chains.length === 1 ? '' : 's'} at an estimated ${money(gas)} of gas per transaction: ${setupTx} setup transactions (fund, approve, first deposit), about ${money(setupTx * gas)} of gas and 60 minutes.`,
    fill(play.position) + ` Capital tier ${money(capital)} for a ${money(p.tvl_usd)} TVL protocol; carry at the 4.3% T-bill rate over ${play.weeks} weeks is ${money(carry)}.`,
    fill(play.activity) + ` That is ${play.txPerWeek} transaction${play.txPerWeek === 1 ? '' : 's'} a week for ${play.weeks} weeks (${weeklyTx} in all, about ${money(weeklyTx * gas)} of gas, ${play.minPerWeek} minutes a week).`,
    play.hygiene,
    timing,
    `Review at week ${play.weeks} (1 transaction, 20 minutes): all-in cost about ${money(cost)} — ${money(gasUsd)} of gas for ${txTotal} transactions, ${money(carry)} of T-bill carry, and ${(minutes / 60).toFixed(1)} hours at the $12/hour hurdle. At ${(odds * 100).toFixed(0)}% peer token odds the pro-rata expected share is ${money(expected)}, net ${money(netPerHour)}/hour against the $12/hour hurdle — verdict ${verdict}; renew only if TVL and odds still support it.`,
  ];
  return {
    steps, capitalUsd: capital, chain, gasPerTx: gas, txTotal,
    gasUsd: rnd(gasUsd, 2), minutes, carryUsd: rnd(carry, 2), costUsd: rnd(cost, 2),
    expectedUsd: rnd(expected, 2), netPerHour: rnd(netPerHour, 2), verdict, weeks: play.weeks,
  };
}

// ------------------------------------------------------------------- board
export interface Row {
  rank: number; slug: string; name: string; category: string; chains: string[];
  ownChain: string | null; tvlUsd: number; change7d: number | null;
  ageDays: number | null; watchlist: boolean;
  odds: number; conditionalUsd: number; adjustMult: number;
  impliedUsd: number; bandLoUsd: number; bandHiUsd: number;
  rankLo: number; rankHi: number;
  familySiblings: number; familyWithToken: number;
  catTokenRate: number; farm: FarmPlan;
}
export interface Radar {
  asOf: string; floorUsd: number; total: number; ranked: number;
  alreadyToken: number; setAside: number;
  rankedWatch: number; rankedOffList: number; rankedEarly: number;
  tokenPriced: number; tokenUnpriced: number;
  asideBridge: number; asideStaking: number; asideExchange: number;
  asideWrapped: number; asideVersioned: number;
  peers: number; peerToken: number;
  valueTrainN: number; valueDeadN: number; watchCovered: number; watchTotal: number;
  ownChainRows: number; verdictCounts: Record<string, number>;
  totalImplied: number;
  metrics: Metrics; rows: Row[];
  cohort: { tvl: number; mcap: number }[];
  neverRanked: { name: string; tvl: number; reason: string }[];
  offListNames: string[];
  worstFarm: { name: string; net: number }[];
}
/** 200 bootstrap refits of the value curve on resampled training rows,
 *  odds jittered on the logit scale (sd 0.35): 10-90% rank ranges and
 *  coefficient standard errors. */
function bootstrap(ranked: Proto[], train: Proto[], spec: Spec,
  oddsBySlug: Map<string, number>, asOfMs: number) {
  const rand = rng(20261114), draws = 200;
  const samples = new Map<string, number[]>(ranked.map((p) => [p.slug, []]));
  const coefSamples: number[][] = [];
  for (let draw = 0; draw < draws; draw++) {
    const resample = Array.from({ length: train.length },
      () => train[Math.floor(rand() * train.length)]!);
    const fit = fitValue(resample, spec, asOfMs);
    coefSamples.push(fit.coef);
    const scored = ranked.map((p) => {
      const o = oddsBySlug.get(p.slug)!;
      const jittered = sigmoid(Math.log(o / (1 - o)) + 0.35 * gauss(rand));
      return { slug: p.slug, implied: Math.exp(logValue(fit, p, asOfMs)) * jittered };
    });
    scored.sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : 1));
    scored.forEach((s, i) => samples.get(s.slug)!.push(i + 1));
  }
  const ranges = new Map<string, [number, number]>();
  for (const [slug, xs] of samples) {
    const sorted = [...xs].sort((a, b) => a - b);
    ranges.set(slug, [Math.round(quantile(sorted, 0.1)), Math.round(quantile(sorted, 0.9))]);
  }
  const coefSe = coefSamples[0]!.map((_, j) => {
    const xs = coefSamples.map((c) => c[j]!);
    const mean = xs.reduce((s, x) => s + x, 0) / xs.length;
    return rnd(Math.sqrt(xs.reduce((s, x) => s + (x - mean) ** 2, 0) / (xs.length - 1)), 4);
  });
  return { ranges, coefSe };
}

export function buildRadar(snap: Snap): Radar {
  const asOfMs = Date.parse(snap.as_of + 'T00:00:00Z');
  const { metrics, oddsFit, valueFit } = computeMetrics(snap, asOfMs);
  const train = valueTrain(snap);
  const rankedProtos = snap.protocols.filter(isRanked);
  const oddsBySlug = new Map(rankedProtos.map((p) => [p.slug, predictOdds(oddsFit, p, asOfMs)]));
  const { ranges, coefSe } = bootstrap(rankedProtos, train, valueFit.spec, oddsBySlug, asOfMs);
  metrics.coefSe = coefSe;
  const watch = new Set(snap.watchlist);

  const scored = rankedProtos.map((p) => {
    const odds = oddsBySlug.get(p.slug)!;
    const conditional = Math.exp(logValue(valueFit, p, asOfMs));
    return { p, odds, conditional, implied: Math.max(1, Math.round(conditional * odds)) };
  });
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : 1));

  const rows: Row[] = scored.map((s, i) => {
    const sizeCurve = Math.exp(valueFit.coef[0]! +
      valueFit.coef[1]! * (Math.log(Math.max(s.p.tvl_usd, 1)) - 18));
    const fam = brandFamily(s.p, oddsFit.ctx);
    const age = ageYears(s.p, asOfMs);
    const range = ranges.get(s.p.slug)!;
    return {
      rank: i + 1, slug: s.p.slug, name: s.p.name, category: catOf(s.p),
      chains: s.p.chains, ownChain: ownChainOf(s.p), tvlUsd: s.p.tvl_usd,
      change7d: s.p.change_7d, ageDays: age === null ? null : Math.max(0, Math.round(age * 365.25)),
      watchlist: watch.has(s.p.slug), odds: rnd(s.odds, 4),
      conditionalUsd: Math.round(s.conditional),
      adjustMult: rnd(s.conditional / sizeCurve, 3), impliedUsd: s.implied,
      bandLoUsd: Math.max(1, Math.round(s.implied * Math.exp(valueFit.bandLo))),
      bandHiUsd: Math.round(s.implied * Math.exp(valueFit.bandHi)),
      rankLo: range[0], rankHi: range[1],
      familySiblings: fam.siblings, familyWithToken: fam.withToken,
      catTokenRate: rnd(oddsFit.ctx.catRate.get(catOf(s.p)) ?? oddsFit.ctx.base, 3),
      farm: farmPlan(s.p, s.implied, s.odds),
    };
  });

  // Lane accounting: each protocol counted once, with sub-lane detail
  // for the cover ledger. Sub-lanes use the same priority as the lanes.
  let already = 0, peers = 0, peerToken = 0;
  let tokenPriced = 0, asideBridge = 0, asideStaking = 0, asideExchange = 0;
  let asideWrapped = 0, asideVersioned = 0;
  for (const p of snap.protocols) {
    if (isPeer(p)) { peers++; if (hasToken(p)) peerToken++; }
    if (hasToken(p)) {
      already++;
      if (p.mcap_usd !== null && p.mcap_usd >= CAP_FLOOR) tokenPriced++;
    } else if (isRanked(p)) { /* ranked lane */ }
    else if (p.category === 'Bridge' || p.category === 'Canonical Bridge') asideBridge++;
    else if (p.category === 'Liquid Staking' || p.category === 'Liquid Restaking' ||
      p.category === 'Restaked BTC') asideStaking++;
    else if (p.category === 'CEX' || EXCHANGES.some((b) => p.name.startsWith(b))) asideExchange++;
    else if (COPY_WORD.test(p.name)) asideWrapped++;
    else asideVersioned++;
  }
  const setAside = asideBridge + asideStaking + asideExchange + asideWrapped + asideVersioned;
  const verdictCounts: Record<string, number> = { FARM: 0, WATCH: 0, SKIP: 0 };
  for (const r of rows) verdictCounts[r.farm.verdict]!++;
  const byTvl = (a: Proto, b: Proto) => b.tvl_usd - a.tvl_usd;
  const rankedWatch = rows.filter((r) => r.watchlist).length;
  const rankedOffList = rows.filter((r) => !r.watchlist && r.tvlUsd >= snap.floor_usd).length;
  return {
    asOf: snap.as_of, floorUsd: snap.floor_usd, total: snap.protocols.length,
    ranked: rows.length, alreadyToken: already, setAside,
    rankedWatch, rankedOffList, rankedEarly: rows.length - rankedWatch - rankedOffList,
    tokenPriced, tokenUnpriced: already - tokenPriced,
    asideBridge, asideStaking, asideExchange, asideWrapped, asideVersioned,
    peers, peerToken,
    valueTrainN: train.length, valueDeadN: deadCaps(snap).length,
    watchCovered: rankedWatch, watchTotal: snap.watchlist.length,
    ownChainRows: rows.filter((r) => r.ownChain).length, verdictCounts,
    totalImplied: rows.reduce((s, r) => s + r.impliedUsd, 0),
    metrics, rows,
    cohort: train.map((p) => ({ tvl: p.tvl_usd, mcap: p.mcap_usd! })).sort((a, b) => b.mcap - a.mcap),
    neverRanked: snap.protocols.filter((p) => !isRanked(p)).sort(byTvl).slice(0, 6)
      .map((p) => ({ name: p.name, tvl: p.tvl_usd,
        reason: hasToken(p) && isPeer(p) ? 'token already trades' : asideReason(p) })),
    offListNames: rows.filter((r) => !r.watchlist && r.tvlUsd >= snap.floor_usd)
      .slice(0, 5).map((r) => r.name),
    worstFarm: [...rows].sort((a, b) => a.farm.netPerHour - b.farm.netPerHour)
      .slice(0, 5).map((r) => ({ name: r.name, net: r.farm.netPerHour })),
  };
}
