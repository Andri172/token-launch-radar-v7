# token-launch-radar-v7

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/Andri172/token-launch-radar-v7/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/Andri172/token-launch-radar-v7/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

**Token Radar v7 — WF ×1.58, odds Brier 0.157 / AUC 0.849, 758
accounted on the cover.**

An evidence-first token-launch radar for the make.fun Token Radar
competition (`token-radar-01`). The cover prints the whole audit:
held-out evidence cards, a 758-protocol accounting ledger with a
never-ranked box, a self-check strip whose board checksum is
recomputed in the page, value-spec and odds-term panels, then the
ranked board beside a dossier rail for the selected protocol.

## Accounting — every protocol, exactly once

| Lane | Count | Rule |
| --- | ---: | --- |
| Ranked · watchlist | 40 | house watchlist, all covered (40/40) |
| Ranked · off-list | 20 | above the $50M floor, not on the watchlist |
| Ranked · early | 138 | pre-token below the floor — the floor is not a ceiling |
| Already-token | 416 | a token is recorded — separated, never ranked (87 priced comps, 329 no usable cap) |
| Set aside | 144 | 43 bridge + 43 staking + 42 exchange/CEX + 5 wrapped/staked + 11 versioned |
| **Total** | **758** | each protocol in exactly one lane |

## Model — every term held-out tested

```
implied value = value if a token launched × peer token odds
```

- **Value if launched**: Huber-robust log-log size curve (market cap
  on TVL) fitted to 61 live-token peers with a recorded cap ≥ $5M
  (31 dead caps excluded, counted). Three specs compete; the kept one
  (`log TVL + age + chains`) wins the geometric mean of two held-out
  tests — stratified 5-fold CV (median error ×2.31) and walk-forward,
  fit the older half by listing date and judge the newer (**×1.58**) —
  with the 10–90% band (×0.36–×5.91) holding 75% held out. The naive
  median mcap/TVL ratio scores CV ×3.37.
- **Peer token odds**: L2 logistic regression for "records a token"
  over all 758 protocols (λ chosen out-of-fold by Brier). The telling
  evidence is the **family footprint** — sibling listings sharing a
  brand stem, slug stem, or rarest name word, and whether they record
  a token. Held-out: **AUC 0.849, Brier 0.157** (base-rate Brier
  0.248; peers-only AUC 0.867). Ablating the family terms drops AUC
  to 0.803 — that is why they stay. Rate features are built from
  training rows only, so no fold leaks into its own odds.
  Cross-sectional peer evidence, honestly labelled — not a
  launch-date forecast.
- **Uncertainty printed**: 200 bootstrap refits (odds jittered on the
  logit scale) give each row a 10–90% rank range; the residual band
  gives its value range. No protocol name is hardcoded anywhere;
  names enter only as generic features.

## Farm plans — costed, pro-rata, T-bill hurdle

Every ranked row carries a costed plan: category-specific steps with
transaction counts and minutes, the cheapest listed chain at a stated
gas price, a capital tier ($500–$5,000 by TVL), carry at a 4.3%
T-bill APR, and a pro-rata expected share — 5% of implied value split
over participating capital assumed at 2% of TVL. Verdicts compare the
expected share with the all-in cost (gas + carry + time at
$12/hour): **98 FARM / 66 WATCH / 34 SKIP**, each row showing net
$/hour against the hurdle, and the worst rows named on the page.

## Dashboard

Sortable by every column; filter by verdict chips, search, category,
chain, or watchlist-only; click a row to load its dossier in the rail,
open the full detail for the costed plan, peer-cohort scatter and
odds evidence. Views are hash-addressable, e.g.
`#detail=Polymarket%20International` or `#chain=Base&verdict=F&sort=net`.
The whole dashboard source (HTML + CSS + JS + generated `data.js`)
fits inside the 65,536-byte dossier cap with nothing truncated, and
references no network address.

## Run

```sh
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

In the grader it reads `/input/snapshot.json` and writes `/output/`
(`board.json`, `dashboard/` including generated `data.js`,
`screenshots/`, `dossier.json` via `vendor/makefun-board.ts`). Node
standard library only; deterministic — the same snapshot produces
byte-identical output, and the program refuses to write a board that
fails its own gate checks (watchlist 40/40, lane sums, ranks 1..198,
monotone values, farm-step shape).

Implied value is this radar's own claim, not a price prediction and
not a promise that any token launches. "Records no token" is
DefiLlama's record, not proof that none exists.
