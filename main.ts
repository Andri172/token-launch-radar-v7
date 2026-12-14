// Token Radar v7 — entrypoint.
//
// Reads the sealed snapshot (/input/snapshot.json in the grader;
// --input <file|dir> locally), builds the board with lib/model.ts,
// writes board.json, writes the dashboard's compact data.js beside the
// page, copies dashboard/ and screenshots/ to the output, and writes
// dossier.json via the vendored buildDossier. Output directory:
// --output, else MAKEFUN_OUTPUT_DIR, else /output.
//
// Deterministic, and self-checking: the program refuses to write a
// board that fails its own gate checks — watchlist covered in full,
// lanes summing to the snapshot total, ranks 1..N with no gaps,
// implied values never rising with rank, farm steps of the required
// shape. The dashboard recomputes the board checksum from its own
// rows and prints whether it matches.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRadar, type Snap } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (flag: string, fallback: string) => {
  const i = process.argv.indexOf('--' + flag);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1]! : fallback;
};
const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar v7: no snapshot at ${inputFile} (pass --input <snapshot.json|directory>)\n`);
  process.exit(1);
}
const outDir = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const snap = JSON.parse(readFileSync(inputFile, 'utf8')) as Snap;
const radar = buildRadar(snap);
const m = radar.metrics;

const problems: string[] = [];
if (radar.watchCovered !== radar.watchTotal)
  problems.push(`watchlist coverage ${radar.watchCovered}/${radar.watchTotal}`);
if (radar.alreadyToken + radar.setAside + radar.ranked !== radar.total)
  problems.push('lanes do not sum to the snapshot total');
if (radar.rankedWatch + radar.rankedOffList + radar.rankedEarly !== radar.ranked)
  problems.push('ranked sub-lanes do not sum');
radar.rows.forEach((r, i) => {
  if (r.rank !== i + 1) problems.push(`rank gap at ${r.slug}`);
  if (i > 0 && r.impliedUsd > radar.rows[i - 1]!.impliedUsd) problems.push(`value rises at rank ${r.rank}`);
  if (r.farm.steps.length < 3 || r.farm.steps.length > 12) problems.push(`farm step count at ${r.slug}`);
  for (const s of r.farm.steps)
    if (s.trim().length < 20 || s.trim().length > 600) problems.push(`farm step length at ${r.slug}`);
});
if (problems.length) {
  process.stderr.write('token radar v7: board refused: ' + problems.slice(0, 5).join('; ') + '\n');
  process.exit(1);
}

mkdirSync(join(outDir, 'dashboard'), { recursive: true });
mkdirSync(join(outDir, 'screenshots'), { recursive: true });

// board.json — the ranked claim, full costed farm steps on every row.
const board = {
  title: 'Token Radar v7',
  as_of: radar.asOf,
  accounting: {
    snapshot_protocols: radar.total,
    ranked_pre_token: radar.ranked,
    ranked_watchlist: radar.rankedWatch,
    ranked_off_list_above_floor: radar.rankedOffList,
    ranked_early_below_floor: radar.rankedEarly,
    already_token: radar.alreadyToken,
    set_aside: radar.setAside,
    watchlist_covered: `${radar.watchCovered}/${radar.watchTotal}`,
    total_implied_usd: radar.totalImplied,
  },
  model: {
    implied_value: 'value-if-launched (Huber size curve) x peer token odds (family-footprint logistic)',
    value_spec_used: m.specUsed,
    value_spec_kept_only_if: 'lowest geometric mean of stratified 5-fold CV and walk-forward median fold-error',
    held_out: {
      odds_auc: m.oddsAuc, odds_brier: m.oddsBrier, odds_peer_auc: m.oddsPeerAuc,
      odds_auc_no_family_ablation: m.aucNoFamily, odds_brier_no_family_ablation: m.brierNoFamily,
      value_cv_median_x: m.cvX, value_walkforward_median_x: m.wfX,
      value_naive_cv_x: m.naiveCvX, value_band_coverage: m.bandCoverage,
    },
    uncertainty: '200 bootstrap refits -> 10-90% rank ranges and coefficient SEs; Fisher SEs on odds weights; 10-90% residual value band',
    farm: 'pro-rata expected share (5% of implied over participating capital at 2% of TVL), T-bill carry 4.3%, $12/hour hurdle',
  },
  rows: radar.rows.map((r) => ({
    rank: r.rank, slug: r.slug, name: r.name,
    implied_value_usd: r.impliedUsd, farm_steps: r.farm.steps,
    category: r.category, chains: r.chains, own_chain: r.ownChain,
    tvl_usd: r.tvlUsd, change_7d_pct: r.change7d, age_days_no_token: r.ageDays,
    watchlist: r.watchlist, token_odds: r.odds,
    conditional_value_usd: r.conditionalUsd,
    implied_band_10_90_usd: [r.bandLoUsd, r.bandHiUsd],
    rank_range_10_90: [r.rankLo, r.rankHi],
    farm_verdict: r.farm.verdict, farm_chain: r.farm.chain,
    farm_capital_usd: r.farm.capitalUsd, farm_cost_usd: r.farm.costUsd,
    farm_minutes: r.farm.minutes, farm_transactions: r.farm.txTotal,
    farm_net_per_hour_usd: r.farm.netPerHour,
  })),
};
writeFileSync(join(outDir, 'board.json'), JSON.stringify(board, null, 1) + '\n');

// dashboard/data.js — compact arrays; page + styles + script + data
// stay inside the 65,536-byte dossier text cap, nothing truncated.
// Money fields are $ thousands; rank is the row's position. Layout,
// mirrored in app.js: [name, catIdx, chainIdxs, ownChainIdx, tvlK,
// chg7d, ageDays, oddsPct, impliedK, condK, rankLo, rankHi, verdict,
// netPerHour, cheapChainIdx, capital, minutes, expected, txTotal,
// watch, famSiblings, famWithToken, catRatePct, weeks] — band, size
// curve, gas, carry and all-in cost derive in app.js.
const cats = [...new Set(radar.rows.map((r) => r.category))];
const chainNames = [...new Set(radar.rows.flatMap((r) => [...r.chains, r.farm.chain]))].sort();
const chainIdx = (c: string) => chainNames.indexOf(c);
const k = (x: number) => Math.round(x / 1000);
const headlineWeights = ['brand-stem family any token', 'slug-stem family any token',
  'rarest-word family any token', 'brand-stem family token rate', 'category token rate',
  'age 1-2.5y hinge', 'age 2.5y+ hinge', 'copy product'];
const rows = radar.rows.map((r) => [
  r.name, cats.indexOf(r.category), r.chains.map(chainIdx).join(','),
  r.ownChain ? chainIdx(r.ownChain) : -1, k(r.tvlUsd),
  r.change7d === null ? null : Math.round(r.change7d * 10) / 10,
  r.ageDays, Math.round(r.odds * 100), k(r.impliedUsd), k(r.conditionalUsd),
  r.rankLo, r.rankHi, r.farm.verdict[0],
  Math.round(r.farm.netPerHour * 10) / 10, chainIdx(r.farm.chain), r.farm.capitalUsd,
  r.farm.minutes, Math.round(r.farm.expectedUsd),
  r.farm.txTotal, r.watchlist ? 1 : 0,
  r.familySiblings, r.familyWithToken, Math.round(r.catTokenRate * 100), r.farm.weeks,
]);
// FNV-1a over the compact rows; app.js recomputes and compares.
let checksum = 0x811c9dc5;
const feed = rows.map((r, i) => `${i + 1}:${r[0]}:${r[8]}`).join('|');
for (let i = 0; i < feed.length; i++) { checksum ^= feed.charCodeAt(i); checksum = Math.imul(checksum, 0x01000193); }

const data = {
  asOf: radar.asOf, total: radar.total, ranked: radar.ranked,
  already: radar.alreadyToken, setAside: radar.setAside,
  rankedWatch: radar.rankedWatch, rankedOffList: radar.rankedOffList,
  rankedEarly: radar.rankedEarly,
  tokenPriced: radar.tokenPriced, tokenUnpriced: radar.tokenUnpriced,
  asideBridge: radar.asideBridge, asideStaking: radar.asideStaking,
  asideExchange: radar.asideExchange, asideWrapped: radar.asideWrapped,
  asideVersioned: radar.asideVersioned,
  peers: radar.peers, peerToken: radar.peerToken,
  trainN: radar.valueTrainN, deadN: radar.valueDeadN,
  watchCovered: radar.watchCovered, watchTotal: radar.watchTotal,
  ownChainRows: radar.ownChainRows, verdicts: radar.verdictCounts,
  totalImpliedK: k(radar.totalImplied),
  checksum: (checksum >>> 0).toString(16).padStart(8, '0'),
  auc: m.oddsAuc, brier: m.oddsBrier, baseBrier: m.oddsBaseBrier,
  peerAuc: m.oddsPeerAuc, peerBrier: m.oddsPeerBrier, lambda: m.oddsLambda,
  aucNoFam: m.aucNoFamily, brierNoFam: m.brierNoFamily,
  cvX: m.cvX, wfX: m.wfX, naiveX: m.naiveCvX, allPeerX: m.allPeerCvX,
  coverage: Math.round(m.bandCoverage * 100), bandMult: m.bandMult,
  specs: m.specs.map((v) => [v.label, v.cvX, v.wfX, Math.round(v.coverage * 100)]),
  usedIdx: m.specs.findIndex((v) => v.spec === m.specUsed),
  coef: m.coef,
  calibration: m.calibration.map((c) => [c.predicted, c.observed, c.n]),
  oddsWeights: m.oddsWeights.filter((w) => headlineWeights.includes(w.label))
    .map((w) => [w.label.replace(' family', '').replace(' hinge', ''), w.w, w.se]),
  cats, chainNames,
  neverRanked: radar.neverRanked.map((x) => [x.name, k(x.tvl), x.reason]),
  offListNames: radar.offListNames,
  worstFarm: radar.worstFarm.map((x) => [x.name, x.net]),
  cohort: radar.cohort.map((c) => [
    Math.round(Math.log10(Math.max(c.tvl, 1)) * 100),
    Math.round(Math.log10(Math.max(c.mcap, 1)) * 100)]),
  rows,
};
writeFileSync(join(outDir, 'dashboard', 'data.js'),
  '// Generated by main.ts from the sealed snapshot; row layout is documented there and in app.js.\n' +
  'window.RADAR=' + JSON.stringify(data) + ';\n');

for (const f of readdirSync(join(here, 'dashboard')))
  copyFileSync(join(here, 'dashboard', f), join(outDir, 'dashboard', f));
for (const f of readdirSync(join(here, 'screenshots')))
  if (f.endsWith('.png')) copyFileSync(join(here, 'screenshots', f), join(outDir, 'screenshots', f));
writeFileSync(join(outDir, 'dossier.json'), buildDossier(outDir, { text_max_bytes: 65536 }));

process.stdout.write(
  `token radar v7: ${radar.total} accounted = ${radar.ranked} ranked (${radar.rankedWatch} watchlist + ` +
  `${radar.rankedOffList} off-list + ${radar.rankedEarly} early) + ${radar.alreadyToken} already-token + ` +
  `${radar.setAside} set-aside; watchlist ${radar.watchCovered}/${radar.watchTotal}; ` +
  `held-out odds AUC ${m.oddsAuc} Brier ${m.oddsBrier}; value CV x${m.cvX} WF x${m.wfX}; ` +
  `verdicts ${radar.verdictCounts.FARM}/${radar.verdictCounts.WATCH}/${radar.verdictCounts.SKIP}\n`);
