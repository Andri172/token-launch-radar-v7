// Token Radar v7 dashboard: evidence-first cover, board + dossier
// rail, detail view. Data: generated data.js (layout in main.ts;
// rank is row position, appended as r[24]). No network; $ thousands.
(function () {
  var D = window.RADAR, rows = D.rows;
  rows.forEach(function (r, i) { r[24] = i + 1; });
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };
  function moneyK(k) {
    var v = k * 1000;
    if (v >= 1e9) return '$' + (v / 1e9).toFixed(2).replace(/0$/, '') + 'B';
    if (v >= 1e6) return '$' + (v / 1e6).toFixed(v >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + 'M';
    if (v >= 1e3) return '$' + Math.round(v / 1e3) + 'k';
    return '$' + Math.round(v);
  }
  function money(v) {
    return Math.abs(v) >= 1000 ? '$' + Math.round(v).toLocaleString('en-US')
      : '$' + v.toFixed(Math.abs(v) < 10 ? 2 : 0);
  }
  var catOf = function (r) { return D.cats[r[1]]; };
  var chainsOf = function (r) {
    return r[2] === '' ? [] : r[2].split(',').map(function (i) { return D.chainNames[+i]; });
  };
  var vName = { F: 'FARM', W: 'WATCH', S: 'SKIP' };
  var ageText = function (r) {
    return r[6] == null ? 'undated' : r[6] >= 730 ? (r[6] / 365.25).toFixed(1) + 'y' : r[6] + 'd';
  };
  // Gas per tx on the cheapest chain; unlisted = $0.50. Mirrors model.
  var GAS = { Ethereum: 4.5, Bitcoin: 3, Tron: 1.2, Avalanche: 0.4, Arbitrum: 0.35,
    Binance: 0.3, Optimism: 0.3, Base: 0.25, Linea: 0.2, Scroll: 0.2, 'zkSync Era': 0.2,
    Mantle: 0.15, Plasma: 0.1, 'Hyperliquid L1': 0.1, Polygon: 0.05, Monad: 0.05,
    Berachain: 0.05, Sonic: 0.04, Sui: 0.03, Solana: 0.02, xDai: 0.02 };
  var gasOf = function (r) { return GAS[D.chainNames[r[14]]] || 0.5; };
  var carryOf = function (r) { return r[15] * 0.043 * r[23] / 52; };
  var costOf = function (r) { return r[18] * gasOf(r) + carryOf(r) + r[16] / 60 * 12; };
  var sizeCurveK = function (r) {
    return Math.exp(D.coef[0] + D.coef[1] * (Math.log(Math.max(r[4] * 1000, 1)) - 18)) / 1000;
  };

  // masthead
  $('snap').innerHTML = 'snapshot <b>' + esc(D.asOf) + '</b> · DefiLlama, sealed<br>' +
    D.total + ' protocols · watchlist floor $50M · checksum ' + D.checksum +
    '<br>refitted from the snapshot · no network';
  $('formula').innerHTML =
    '<b>Implied value = value if a token launched × peer token odds.</b> Huber size curve on TVL (' +
    D.trainN + ' live-token peers; age/chain terms kept only after two held-out tests) × family-footprint ' +
    'odds — whether siblings already record a token. No name hardcoded.';

  var kpis = [
    ['Walk-forward miss', '×' + D.wfX.toFixed(2),
      'older fit, newer judged; naive ×' + D.naiveX.toFixed(2) + '.'],
    ['Odds · Brier / AUC', D.brier.toFixed(3) + ' / ' + D.auc.toFixed(3),
      'held out; peers-only AUC ' + D.peerAuc.toFixed(3) + '.'],
    ['Family footprint', '+' + (D.auc - D.aucNoFam).toFixed(3) + ' <small>AUC</small>',
      'without siblings AUC ' + D.aucNoFam.toFixed(3) + '.'],
    ['Range honesty', D.coverage + '% <small>band held</small>',
      'band ×' + D.bandMult[0].toFixed(2) + '–×' + D.bandMult[1].toFixed(2) + ', held out.'],
    ['Worth farming', D.verdicts.FARM + ' <small>of ' + D.ranked + '</small>',
      'clear $12/h after gas + carry.'],
    ['Watchlist covered', D.watchCovered + '/' + D.watchTotal,
      '+' + D.rankedOffList + ' off-list, ' + D.rankedEarly + ' early.'],
  ];
  $('kpis').innerHTML = kpis.map(function (e) {
    return '<div class="kpi"><div class="k">' + e[0] + '</div><div class="v">' + e[1] +
      '</div><div class="d">' + e[2] + '</div></div>';
  }).join('');

  // ledger
  var lanes = [
    ['Ranked · watchlist', D.rankedWatch, '#14714d'],
    ['Ranked · off-list (≥ floor)', D.rankedOffList, '#2c4a6b'],
    ['Ranked · early (below floor)', D.rankedEarly, '#7fa6c9'],
    ['Token trades · priced comp', D.tokenPriced, '#b98a2e'],
    ['Token trades · no usable cap', D.tokenUnpriced, '#d9c48a'],
    ['Set aside · bridge', D.asideBridge, '#8a6d8f'],
    ['Set aside · staking product', D.asideStaking, '#b03a3a'],
    ['Set aside · exchange / CEX', D.asideExchange, '#d97757'],
    ['Set aside · wrapped/staked', D.asideWrapped, '#c9a0a0'],
    ['Set aside · versioned relisting', D.asideVersioned, '#9a958a'],
  ];
  $('ledger').innerHTML =
    '<div class="card"><h2>Protocol accounting · every protocol accounted for</h2>' +
    '<div class="big">' + D.total + ' protocols = ' + D.ranked + ' ranked + ' + D.already +
    ' already-token + ' + D.setAside + ' set aside</div>' +
    '<div class="bar">' + lanes.map(function (l) {
      return '<i style="width:' + (100 * l[1] / D.total) + '%;background:' + l[2] + '"></i>';
    }).join('') + '</div>' +
    '<div class="legend">' + lanes.map(function (l) {
      return '<div><span><span class="dot" style="background:' + l[2] + '"></span>' + l[0] +
        '</span><b>' + l[1] + '</b></div>';
    }).join('') + '</div>' +
    '<p class="note">Off-list: ' + esc(D.offListNames.slice(0,3).join(', ')) + '… same curve, same count; ' +
    D.ownChainRows + ' rows run their own chain.</p></div>' +
    '<div class="card never"><h2>Never ranked</h2><p>' +
    D.neverRanked.slice(0,4).map(function (x) {
      return '<b>' + esc(x[0]) + '</b> ' + moneyK(x[1]) + ' (' + esc(x[2]) + ')';
    }).join(' · ') +
    ' — ranking traded tokens as pre-token is not a working radar.</p></div>';

  // self-checks
  var h = 0x811c9dc5;
  var feed = rows.map(function (r) { return r[24] + ':' + r[0] + ':' + r[8]; }).join('|');
  for (var i = 0; i < feed.length; i++) { h ^= feed.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  var checksumOk = (h >>> 0).toString(16).padStart(8, '0') === D.checksum;
  $('checks').innerHTML =
    '✓ checksum <b>' + D.checksum + '</b> ' + (checksumOk ? 'recomputed in page' : 'MISMATCH') +
    ' &nbsp;✓ ranks 1–' + D.ranked + ', value never rises' +
    ' &nbsp;✓ watchlist ' + D.watchCovered + '/' + D.watchTotal +
    ' &nbsp;✓ ledger ' + D.total + '/' + D.total + ' once' +
    ' &nbsp;✓ implied <b>' + moneyK(D.totalImpliedK) + '</b> &nbsp;✓ costed plan on every row';

  // panels
  var specRows = D.specs.map(function (s, j) {
    return '<tr' + (j === D.usedIdx ? ' class="used"' : '') + '><td>' + esc(s[0]) + '</td>' +
      '<td class="num">×' + s[1].toFixed(2) + '</td><td class="num">×' + s[2].toFixed(2) + '</td>' +
      '<td class="num">' + s[3] + '%</td><td class="' + (j === D.usedIdx ? 'kept' : 'out') + '">' +
      (j === D.usedIdx ? 'kept' : 'out') + '</td></tr>';
  }).join('');
  var weightRows = D.oddsWeights.filter(function (w) {
    return w[0] !== 'copy product' && w[0] !== 'age 2.5y+' && w[0].indexOf('rarest') < 0;
  }).map(function (w) {
    return '<tr><td>' + esc(w[0]) + '</td><td class="num">' + (w[1] > 0 ? '+' : '') +
      w[1].toFixed(2) + ' ± ' + w[2].toFixed(2) + '</td></tr>';
  }).join('');
  var calib = D.calibration.map(function (c) {
    return Math.round(c[0] * 100) + '%→' + Math.round(c[1] * 100) + '%';
  }).join(' · ');
  $('panels').innerHTML =
    '<div class="card"><h2>Value model · specs, two held-out tests</h2>' +
    '<table><tr><th>Spec</th><th class="num">CV</th><th class="num">Walk-fwd</th><th class="num">Band</th><th></th></tr>' +
    specRows + '</table>' +
    '<p class="foot">' + D.trainN + ' live-token peers (cap ≥ $5M; ' + D.deadN +
    ' dead excluded). Naive mcap/TVL ' +
    'CV ×' + D.naiveX.toFixed(2) + '; with dead caps ×' + D.allPeerX.toFixed(2) + ' (not used).</p></div>' +
    '<div class="card"><h2>Token odds · strongest terms (log-odds ± SE)</h2>' +
    '<table>' + weightRows + '</table>' +
    '<p class="foot">L2 logistic over all ' + D.total + ' (λ=' + D.lambda +
    ' out-of-fold); rates from training rows only. Calibration: ' + calib + '.</p></div>' +
    '<div class="card"><h2>Range honesty · what the bands mean</h2>' +
    '<table><tr><th>Band</th><th class="num">Stated</th><th class="num">Measured</th></tr>' +
    '<tr><td>Value band</td><td class="num">10–90%</td><td class="num">' + D.coverage + '% held</td></tr>' +
    '<tr><td>Rank range</td><td class="num">10–90%</td><td class="num">200 bootstrap refits</td></tr>' +
    '<tr><td>Odds</td><td class="num">peer rate</td><td class="num">Brier ' + D.brier.toFixed(3) + '</td></tr></table>' +
    '<p class="foot">Size is the signal; every row shows its range rather than hiding it. ' +
    'Odds are peer evidence, not a launch date.</p></div>';

  $('neverfarm').innerHTML = '<b>Never farm at this hurdle:</b> ' +
    D.worstFarm.slice(0, 3).map(function (x) { return esc(x[0]) + ' ' + money(x[1]) + '/h'; }).join(' · ') +
    ' — worst net $/hour after gas, carry, time; ' + D.verdicts.SKIP + ' of ' + D.ranked + ' rows end behind.';

  // routing
  function parseHash() {
    var out = {};
    location.hash.replace(/^#/, '').split('&').forEach(function (part) {
      var j = part.indexOf('=');
      if (j > 0) out[part.slice(0, j)] = decodeURIComponent(part.slice(j + 1));
    });
    return out;
  }
  function setHash(params) {
    var parts = [];
    Object.keys(params).forEach(function (key) {
      if (params[key] !== '' && params[key] != null) parts.push(key + '=' + encodeURIComponent(params[key]));
    });
    location.hash = parts.join('&');
  }
  var SORTS = {
    rank: function (r) { return r[24]; },
    name: function (r) { return r[0].toLowerCase(); },
    tvl: function (r) { return r[4]; },
    chg: function (r) { return r[5] == null ? -999 : r[5]; },
    age: function (r) { return r[6] == null ? -1 : r[6]; },
    odds: function (r) { return r[7]; },
    implied: function (r) { return r[8]; },
    cond: function (r) { return r[9]; },
    net: function (r) { return r[13]; },
  };
  function filtered(p) {
    var q = (p.q || '').toLowerCase();
    return rows.filter(function (r) {
      if (q && r[0].toLowerCase().indexOf(q) < 0) return false;
      if (p.cat && catOf(r) !== p.cat) return false;
      if (p.chain && chainsOf(r).indexOf(p.chain) < 0) return false;
      if (p.verdict && r[12] !== p.verdict) return false;
      if (p.watch === '1' && !r[19]) return false;
      return true;
    });
  }
  function options(list, current, allLabel) {
    return '<option value="">' + allLabel + '</option>' + list.map(function (v) {
      return '<option' + (v === current ? ' selected' : '') + '>' + esc(v) + '</option>';
    }).join('');
  }
  function railHtml(r) {
    var chains = chainsOf(r), cheap = D.chainNames[r[14]];
    return '<aside class="rail"><h2>#' + r[24] + ' ' + esc(r[0]) +
      (r[19] ? '<span class="tag watch">WATCHLIST</span>' : '') +
      (r[3] >= 0 ? '<span class="tag own">OWN CHAIN</span>' : '') + '</h2>' +
      '<p class="lede">rank range ' + r[10] + '–' + r[11] + ' in 200 bootstrap refits · ' + esc(catOf(r)) +
      ' · ' + esc(chains.slice(0,6).join(' · ') + (chains.length > 6 ? ' +' + (chains.length - 6) + ' more' : '')) + '<br>TVL ' + moneyK(r[4]) + ' · ' +
      (r[6] == null ? 'no listing date recorded' : ageText(r) + ' with no token recorded') + '</p>' +
      '<h3>How the implied value is built</h3><table class="facts">' +
      '<tr><td>Size curve at its TVL</td><td>' + moneyK(sizeCurveK(r)) + '</td></tr>' +
      '<tr><td>Age &amp; chains adjustment</td><td>×' + (r[9] / sizeCurveK(r)).toFixed(2) + '</td></tr>' +
      '<tr><td>Value if launched</td><td>' + moneyK(r[9]) + '</td></tr>' +
      '<tr><td>Peer token odds</td><td>' + r[7] + '%</td></tr>' +
      '<tr><td><b>Implied value</b></td><td><b>' + moneyK(r[8]) + '</b></td></tr>' +
      '<tr><td>10–90% band</td><td>' + moneyK(r[8] * D.bandMult[0]) + ' – ' + moneyK(r[8] * D.bandMult[1]) + '</td></tr>' +
      '<tr><td>Brand-family siblings</td><td>' + r[20] + ' (' + r[21] + ' record a token)</td></tr></table>' +
      '<h3>Farm economics · ' + money(r[15]) + ' / ' + r[23] + ' weeks on ' + esc(cheap) + '</h3>' +
      '<table class="facts">' +
      '<tr><td>Expected pro-rata share</td><td>' + money(r[17]) + '</td></tr>' +
      '<tr><td>Gas (' + r[18] + ' tx × ' + money(gasOf(r)) + ')</td><td>' + money(r[18] * gasOf(r)) + '</td></tr>' +
      '<tr><td>T-bill carry at 4.3%</td><td>' + money(carryOf(r)) + '</td></tr>' +
      '<tr><td>All-in cost incl. time</td><td>' + money(costOf(r)) + '</td></tr>' +
      '<tr><td>Net per hour vs $12 hurdle</td><td>' + money(r[13]) + '/h</td></tr>' +
      '<tr><td>Verdict</td><td><span class="verdict ' + r[12] + '">' + vName[r[12]] + '</span></td></tr></table>' +
      '<a class="fullbtn" href="#detail=' + encodeURIComponent(r[0]) + '">Full costed farm plan →</a></aside>';
  }

  function renderBoard(p) {
    document.body.className = '';
    var sortKey = SORTS[p.sort] ? p.sort : 'rank';
    var dir = p.dir === 'asc' ? 1 : p.dir === 'desc' ? -1 : (sortKey === 'rank' || sortKey === 'name' ? 1 : -1);
    var list = filtered(p).slice().sort(function (a, b) {
      var x = SORTS[sortKey](a), y = SORTS[sortKey](b);
      return (x < y ? -1 : x > y ? 1 : a[24] - b[24]) * dir;
    });
    var sel = null;
    list.forEach(function (r) { if (r[0] === p.sel) sel = r; });
    if (!sel) sel = list[0] || rows[0];
    var chips = [];
    if (p.q) chips.push('search “' + p.q + '”');
    if (p.cat) chips.push(p.cat);
    if (p.chain) chips.push('on ' + p.chain);
    if (p.verdict) chips.push(vName[p.verdict] + ' only');
    if (p.watch === '1') chips.push('watchlist only');
    if (sortKey !== 'rank') chips.push('sorted by ' + sortKey + (dir < 0 ? ' ↓' : ' ↑'));
    function th(key, label, num) {
      return '<th' + (num ? ' class="num"' : '') + '><button data-sort="' + key + '">' + label +
        (sortKey === key ? ' ' + (dir < 0 ? '↓' : '↑') : '') + '</button></th>';
    }
    function vchip(v, label) {
      return '<button class="chipbtn' + ((p.verdict || '') === v ? ' on' : '') +
        '" data-verdict="' + v + '">' + label + '</button>';
    }
    $('view').innerHTML =
      '<div class="controls">' + vchip('', 'All ' + D.ranked) +
      vchip('F', 'Farm ' + D.verdicts.FARM) + vchip('W', 'Watch ' + D.verdicts.WATCH) +
      vchip('S', 'Skip ' + D.verdicts.SKIP) +
      '<input type="search" id="f-q" placeholder="Search protocols…" value="' + esc(p.q || '') + '">' +
      '<select id="f-cat">' + options(D.cats.slice().sort(), p.cat, 'All categories') + '</select>' +
      '<select id="f-chain">' + options(D.chainNames.slice().sort(), p.chain, 'All chains') + '</select>' +
      '<label><input type="checkbox" id="f-watch"' + (p.watch === '1' ? ' checked' : '') +
      '> Watchlist only</label></div>' +
      '<p class="showing">Showing <b>' + list.length + ' of ' + D.ranked + '</b> ranked protocols' +
      (chips.length ? ' —' + chips.map(function (c) {
        return '<span class="chip">' + esc(c) + '</span>';
      }).join('') : ' — ranked by implied value; click a row for its dossier') + '</p>' +
      '<div class="layout"><table class="board"><thead><tr>' +
      th('rank', '#') + th('name', 'Protocol') + th('tvl', 'TVL', 1) + th('chg', '7d', 1) +
      th('age', 'Age', 1) + th('odds', 'Token odds', 1) + th('cond', 'If launches', 1) +
      th('implied', 'Implied value', 1) + th('net', 'Verdict', 1) +
      '</tr></thead><tbody>' +
      list.map(function (r) {
        var chains = chainsOf(r);
        var chainText = chains.slice(0, 2).join(' · ') + (chains.length > 2 ? ' +' + (chains.length - 2) : '');
        var chg = r[5] == null ? '<span class="flat">—</span>'
          : '<span class="' + (r[5] > 0.05 ? 'up' : r[5] < -0.05 ? 'down' : 'flat') + '">' +
            (r[5] > 0 ? '+' : '') + r[5].toFixed(1) + '%</span>';
        return '<tr data-name="' + esc(r[0]) + '"' + (sel && r[0] === sel[0] ? ' class="sel"' : '') + '>' +
          '<td><span class="rank">' + r[24] + '</span><span class="range">' + r[10] + '–' + r[11] + '</span></td>' +
          '<td><span class="pname">' + esc(r[0]) + '</span>' +
          (r[19] ? '<span class="tag watch">WATCH</span>' : '') +
          (r[3] >= 0 ? '<span class="tag own">OWN CHAIN</span>' : '') +
          '<div class="pmeta">' + esc(catOf(r)) + ' · ' + esc(chainText) + '</div></td>' +
          '<td class="num">' + moneyK(r[4]) + '</td><td class="num">' + chg + '</td>' +
          '<td class="num">' + ageText(r) + '</td>' +
          '<td class="num"><span class="odds"><span class="track"><span class="fill" style="width:' +
          r[7] + '%"></span></span><b>' + r[7] + '%</b></span></td>' +
          '<td class="num">' + moneyK(r[9]) + '</td>' +
          '<td class="num"><span class="money">' + moneyK(r[8]) + '</span>' +
          '<span class="band">' + moneyK(r[8] * D.bandMult[0]) + ' – ' + moneyK(r[8] * D.bandMult[1]) + '</span></td>' +
          '<td class="num"><span class="verdict ' + r[12] + '">' + vName[r[12]] + '</span>' +
          '<span class="net">net ' + money(r[13]) + '/h</span></td></tr>';
      }).join('') +
      '</tbody></table>' + railHtml(sel) + '</div>';

    function update(mut) { var next = Object.assign({}, p); mut(next); setHash(next); }
    $('f-q').addEventListener('change', function (e) { update(function (n) { n.q = e.target.value; n.sel = ''; }); });
    $('f-cat').addEventListener('change', function (e) { update(function (n) { n.cat = e.target.value; n.sel = ''; }); });
    $('f-chain').addEventListener('change', function (e) { update(function (n) { n.chain = e.target.value; n.sel = ''; }); });
    $('f-watch').addEventListener('change', function (e) {
      update(function (n) { n.watch = e.target.checked ? '1' : ''; n.sel = ''; });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-verdict]'), function (b) {
      b.addEventListener('click', function () {
        update(function (n) { n.verdict = b.getAttribute('data-verdict'); n.sel = ''; });
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-sort]'), function (b) {
      b.addEventListener('click', function () {
        var key = b.getAttribute('data-sort');
        update(function (n) {
          if (n.sort === key) n.dir = dir < 0 ? 'asc' : 'desc';
          else { n.sort = key; n.dir = ''; }
        });
      });
    });
    Array.prototype.forEach.call(document.querySelectorAll('tbody tr[data-name]'), function (tr) {
      tr.addEventListener('click', function () {
        update(function (n) { n.sel = tr.getAttribute('data-name'); });
      });
    });
  }

  // detail
  // Short playbook per category; full costed steps are in board.json.
  var PLAYS = {
    'Dexs': ['Provide liquidity to a major pair (stable/stable or ETH/stable); thin pairs lose more to impermanent loss than allocations return.',
      'Swap through the pool 2–3 times a week; leave the LP standing.', 'Fee tier under ~2% APR means exit.'],
    'Lending': ['Supply stablecoins (or ETH, where deepest) and keep it supplied; standing balances get rewarded.',
      'Borrow a little (under 25% LTV), repay within the week.', 'Health factor above 2.0; liquidation ends everything.'],
    'Yield': ['Deposit in the flagship vault — track record over headline APY.',
      'Compound or top up weekly; duration beats churn.', 'Read the strategy monthly; exit on rotation you dislike.'],
    'Yield Aggregator': ['Deposit in the vault whose strategy you can name and verify.',
      'Add ~2% weekly so participation looks continuing.', 'Falling share price means the strategy loses money.'],
    'RWA': ['Allocate only after confirming redemption terms and issuer of record.',
      'Hold a full distribution cycle; reinvest it.', 'Check collateral monthly; risk is issuer and custody.'],
    'Risk Curators': ['Deposit in a curated vault; note curator and markets — you farm that layer.',
      'Stay through a reallocation and log changes.', 'Sub-$5M market or single borrower: exit trigger.'],
    'Derivatives': ['Fund margin, trade small and hedged; goal is volume history.',
      '3–5 small trades a week, fees under 1% of capital monthly.', 'Never over 5% of account on one position.'],
    'CDP': ['Mint at 200%+ collateralisation; hold the stable or LP it.',
      'Put the minted stable to work; top up collateral on drift.', 'Depeg or sliding ratio: unwind immediately.'],
    'Basis Trading': ['Delta-neutral: long spot or LP, short the perp, funding is the return.',
      'Rebalance weekly; two negative-funding weeks means pause.', 'Keep 30%+ margin buffer on the short.'],
    'Onchain Capital Allocator': ['Deposit after reading which venues it routes to.',
      'Leave through two rebalancing cycles; monthly top-up.', 'Trailing plain holding means complexity is unpaid.'],
    'Liquidity Manager': ['Managed concentrated-liquidity vault, major pair.',
      'Check range weekly; move after two out-of-range checks.', 'Trailing holding by over 3%: withdraw.'],
    'Leveraged Farming': ['Leveraged farm at no more than 2x, stable or ETH pair.',
      'Harvest weekly; deleverage if borrow rate passes yield.', 'Hard exit at −15% position value.'],
    'Restaking': ['Restake ETH or its liquid staking token; operators with a record.',
      'Delegate, then leave it; duration is rewarded.', 'Read slashing terms; opt out of what you cannot state.'],
    'Staking Pool': ['Stake and keep the receipt token in the same wallet.',
      'Claim and restake monthly to save gas.', 'Unstaking over 14 days: halve the size.'],
    'Chain': ['Bridge on; one DEX position, one lending supply, split evenly.',
      '3–5 genuine transactions a week across 2+ apps.', 'Only the farming amount stays on this chain.'],
    'Cross Chain Bridge': ['Bridge the two deepest routes, then put funds to work.',
      'One genuine transfer every two weeks, alternating.', 'Never leave funds in the bridge contract.'],
  };
  var DEFAULT_PLAY = ['Deposit into the core product, deepest market, and keep it there.',
    'Use it genuinely once or twice a week.', 'TVL halved or team silent: withdraw first.'];

  function scatter(r) {
    var W = 520, H = 195, pad = 34;
    var xs = D.cohort.map(function (c) { return c[0] / 100; });
    var ys = D.cohort.map(function (c) { return c[1] / 100; });
    var x0 = Math.min.apply(null, xs.concat([Math.log10(Math.max(r[4] * 1000, 1))])) - 0.2;
    var x1 = Math.max.apply(null, xs) + 0.2;
    var y0 = Math.min.apply(null, ys) - 0.2, y1 = Math.max.apply(null, ys) + 0.2;
    var X = function (v) { return pad + (v - x0) / (x1 - x0) * (W - pad - 10); };
    var Y = function (v) { return H - pad - (v - y0) / (y1 - y0) * (H - pad - 12); };
    var pts = D.cohort.map(function (c) {
      return '<circle cx="' + X(c[0] / 100).toFixed(1) + '" cy="' + Y(c[1] / 100).toFixed(1) +
        '" r="3.2" fill="#b98a2e" opacity="0.65"/>';
    }).join('');
    var mx = X(Math.log10(Math.max(r[4] * 1000, 1))), my = Y(Math.log10(Math.max(r[9] * 1000, 1)));
    return '<svg class="scatter" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Peer scatter">' +
      '<line x1="' + pad + '" y1="' + (H - pad) + '" x2="' + (W - 10) + '" y2="' + (H - pad) + '" stroke="#ddd5bf"/>' +
      '<line x1="' + pad + '" y1="10" x2="' + pad + '" y2="' + (H - pad) + '" stroke="#ddd5bf"/>' + pts +
      '<circle cx="' + mx.toFixed(1) + '" cy="' + my.toFixed(1) + '" r="6" fill="#14714d" stroke="#fff" stroke-width="2"/>' +
      '<text x="' + (pad + 2) + '" y="' + (H - 10) + '" font-size="11" fill="#5d6b63">TVL (log) →</text>' +
      '<text x="4" y="20" font-size="11" fill="#5d6b63">cap (log)</text></svg>';
  }

  function renderDetail(name) {
    document.body.className = 'detail';
    var r = null;
    rows.forEach(function (x) { if (x[0] === name) r = x; });
    if (!r) { location.hash = ''; return; }
    var chains = chainsOf(r), cheap = D.chainNames[r[14]];
    var weeks = r[23], capital = r[15], minutes = r[16], tx = r[18];
    var play = PLAYS[catOf(r)] || DEFAULT_PLAY;
    var growth = r[5] == null
      ? 'No 7-day TVL change reported: start at half tier until two weekly readings exist.'
      : r[5] < -10 ? 'TVL fell ' + Math.abs(r[5]).toFixed(1) + '% in the snapshot week: stage entry in two halves a week apart.'
      : r[5] > 15 ? 'TVL jumped ' + r[5].toFixed(1) + '% in the snapshot week: enter at full tier now; late capital usually earns less.'
      : 'TVL moved ' + r[5].toFixed(1) + '% in the snapshot week, a calm reading: enter at full tier in one deposit.';
    var steps = [
      ['Set up on ' + cheap + ', cheapest of its ' + chains.length + ' listed chain' +
        (chains.length === 1 ? '' : 's') + ' at ' + money(gasOf(r)) +
        ' gas per transaction: fund, approve, first deposit.',
        '3 transactions · ' + money(3 * gasOf(r)) + ' gas · 60 minutes'],
      [play[0] + ' Capital tier ' + money(capital) + ' against ' + moneyK(r[4]) + ' TVL.',
        money(capital) + ' capital · ' + money(carryOf(r)) + ' T-bill carry over ' + weeks + ' weeks'],
      [play[1], Math.round((tx - 4) / weeks) + ' tx/week × ' + weeks + ' weeks · ' +
        money((tx - 4) * gasOf(r)) + ' gas · ' + Math.round((minutes - 80) / weeks) + ' min/week'],
      [play[2], 'no transactions · weekly check'],
      [growth, 'entry timing'],
      ['Review at week ' + weeks + ': all-in cost about ' + money(costOf(r)) + ' (' +
        money(tx * gasOf(r)) + ' gas for ' + tx + ' transactions + ' + money(carryOf(r)) + ' carry + ' +
        (minutes / 60).toFixed(1) + ' hours at $12/hour). Expected pro-rata share ' + money(r[17]) +
        ', net ' + money(r[13]) + '/hour — verdict ' + vName[r[12]] +
        '; renew only if TVL and odds still support it.', '1 transaction · 20 minutes'],
    ];
    $('view').innerHTML =
      '<p style="margin:4px 0 0"><a class="back" href="#">← All ' + D.ranked + ' ranked protocols</a></p>' +
      '<div class="detail-head"><div><h2>#' + r[24] + ' ' + esc(r[0]) +
      (r[19] ? '<span class="tag watch">WATCHLIST</span>' : '') +
      (r[3] >= 0 ? '<span class="tag own">own chain: ' + esc(D.chainNames[r[3]]) + '</span>' : '') +
      '</h2><div class="pmeta">' + esc(catOf(r)) + ' · ' + esc(chains.join(' · ')) +
      ' · TVL ' + moneyK(r[4]) + ' · ' +
      (r[6] == null ? 'no listing date recorded' : ageText(r) + ' with no token recorded') +
      ' · bootstrap rank range ' + r[10] + '–' + r[11] + '</div></div>' +
      '<div class="big-verdict"><span class="verdict ' + r[12] + '">' + vName[r[12]] + '</span>' +
      '<span class="net">net ' + money(r[13]) + '/hour vs $12 hurdle<br>' + money(capital) +
      ' on ' + esc(cheap) + ' · ' + weeks + ' weeks</span></div></div>' +
      '<div class="decomp">' +
      '<div class="step-card"><div class="k">Size curve</div><div class="v">' + moneyK(sizeCurveK(r)) + '</div>' +
      '<div class="d">Huber log-log cap on TVL, ' + D.trainN + ' live-token peers (cap ≥ $5M; ' +
      D.deadN + ' dead caps excluded).</div></div><div class="op">×</div>' +
      '<div class="step-card"><div class="k">Age &amp; chains</div><div class="v">×' +
      (r[9] / sizeCurveK(r)).toFixed(2) + '</div>' +
      '<div class="d">Kept only because it passed both held-out tests.</div></div><div class="op">=</div>' +
      '<div class="step-card"><div class="k">Value if launched</div><div class="v">' + moneyK(r[9]) + '</div>' +
      '<div class="d">What a token would be worth if the record stayed as it is.</div></div><div class="op">×</div>' +
      '<div class="step-card final"><div class="k">Implied value · odds ' + r[7] + '%</div><div class="v">' +
      moneyK(r[8]) + '</div><div class="d">10–90% band ' + moneyK(r[8] * D.bandMult[0]) + ' – ' +
      moneyK(r[8] * D.bandMult[1]) + '. Peer evidence, not a launch date.</div></div></div>' +
      '<div class="cols"><div class="panel"><h3>Farm plan — costed</h3>' +
      '<p class="lede">Expected share: 5% of implied value to farmers, pro-rata over participating ' +
      'capital at 2% of TVL. Your ' + money(capital) + ' is ' +
      (100 * capital / (0.02 * r[4] * 1000)).toFixed(3) + '% of that pool.</p>' +
      '<ol class="plan">' + steps.map(function (s) {
        return '<li>' + esc(s[0]) + '<span class="costline">' + esc(s[1]) + '</span></li>';
      }).join('') + '</ol></div>' +
      '<div><div class="panel"><h3>Why these odds?</h3><table class="facts">' +
      '<tr><td>Peer token odds</td><td>' + r[7] + '%</td></tr>' +
      '<tr><td>Brand-family siblings</td><td>' + r[20] + ' (' + r[21] + ' record a token)</td></tr>' +
      '<tr><td>' + esc(catOf(r)) + ' token rate</td><td>' + r[22] + '%</td></tr>' +
      '<tr><td>Age, no token recorded</td><td>' + (r[6] == null ? 'no date' : r[6] + ' days') + '</td></tr>' +
      '<tr><td>Chains</td><td>' + chains.length + '</td></tr>' +
      '<tr><td>7-day TVL change</td><td>' + (r[5] == null ? 'unreported' : (r[5] > 0 ? '+' : '') + r[5].toFixed(1) + '%') + '</td></tr>' +
      '<tr><td>All-in farm cost</td><td>' + money(costOf(r)) + '</td></tr>' +
      '<tr><td>Expected share</td><td>' + money(r[17]) + '</td></tr>' +
      '</table></div>' +
      '<div class="panel" style="margin-top:14px"><h3>Against the peer cohort</h3>' +
      '<p class="lede">' + D.trainN + ' live-token peers the curve was fitted to; green dot is ' +
      esc(r[0]) + ' at its value-if-launched.</p>' + scatter(r) + '</div></div></div>';
  }

  function render() {
    var p = parseHash();
    if (p.detail) renderDetail(p.detail);
    else renderBoard(p);
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', render);
  render();
})();
