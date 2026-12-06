// ============================================================
//  VallorSoft — Statisztika 2.0 — 🏠 Áttekintés fül („Cég helyzete")
//
//  Cél: aki ránéz, AZONNAL tudja, hol tart a cég.
//    1. Cég-állapot fejléc: 0–100 egészség-pontszám + ítélet + egy mondatos
//       összefoglaló + az összetevők (miért annyi) — getStatsHealth
//    2. „Most" pillanatkép: aktív / kiosztásra vár / késésben / kintlévőség
//    3. Mutatók 3 csoportban (Pénz · Működés · Erőforrás), mindegyiknél
//       VALÓDI összehasonlítás az előző időszakkal / előző évvel (nem becslés),
//       az előző érték, cél-haladás és 12 havi mini-görbe
//    4. Legnagyobb változások (mi mozdult a legtöbbet, jó / rossz irányba)
//    5. 12 havi trend (mutató-váltóval) + teendők súlyosság-szűrővel
//    6. Top 5 ügyfél + top 5 útvonal
//
//  Adat: getStatsHealth (új) + getStatsInsights + getClientStats +
//  getStatsOverview (top útvonalak). Csak olvasás.
// ============================================================

(function () {
  'use strict';
  if (!window.VS_STATS_V2) return;

  var $t = (typeof t === 'function') ? t : function (k) { return k; };
  var $esc = (typeof esc === 'function') ? esc : function (s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  };

  var _charts = {};
  var _data = null;
  var _trendMetric = 'revenue';
  var _todoFilter = 'all';

  // ── Formázók ────────────────────────────────────────────
  function fnum(n, dec) {
    var v = parseFloat(n);
    if (!isFinite(v)) return '—';
    return v.toLocaleString('hu-HU', { minimumFractionDigits: dec || 0, maximumFractionDigits: dec == null ? 2 : dec });
  }
  function fdate(s) {
    if (!s) return '';
    var p = String(s).split('-');
    return p.length === 3 ? (p[2] + '.' + p[1] + '.' + p[0]) : s;
  }

  // ── Mutató-katalógus ────────────────────────────────────
  // better: 'up' = a növekedés jó, 'down' = a csökkenés jó, null = semleges
  // fin: csak pénzügyi joggal; tab: kattintásra melyik fülre ugrik
  var METRICS = {
    revenue:       { ico: '💶', unit: 'EUR', dec: 0, better: 'up',   tab: 'finance', goal: 'revenue' },
    profit:        { ico: '📈', unit: 'EUR', dec: 0, better: 'up',   tab: 'finance', goal: 'profit' },
    margin_pct:    { ico: '🎯', unit: '%',   dec: 1, better: 'up',   tab: 'finance', pp: true },
    collect_rate:  { ico: '💰', unit: '%',   dec: 1, better: 'up',   tab: 'finance', fin: true, pp: true },
    rev_per_order: { ico: '🧾', unit: 'EUR', dec: 0, better: 'up',   tab: 'finance' },
    closed:        { ico: '📦', unit: '',    dec: 0, better: 'up',   tab: 'ops', goal: 'closed_orders' },
    km:            { ico: '🛣️', unit: 'km',  dec: 0, better: 'up',   tab: 'fleet', goal: 'km_month' },
    rev_per_km:    { ico: '⚖️', unit: 'EUR/km', dec: 2, better: 'up', tab: 'finance' },
    cancel_rate:   { ico: '❌', unit: '%',   dec: 1, better: 'down', tab: 'ops', pp: true },
    utilization:   { ico: '🚚', unit: '%',   dec: 0, better: 'up',   tab: 'fleet', goal: 'utilization', pp: true },
    drivers:       { ico: '👤', unit: '',    dec: 0, better: 'up',   tab: 'people' },
    consum_l100:   { ico: '⛽', unit: 'L/100km', dec: 1, better: 'down', tab: 'fleet', goal: 'consum_l100' },
    extern_share:  { ico: '🤝', unit: '%',   dec: 1, better: null,   tab: 'people', pp: true },
  };
  var GROUPS = [
    { key: 'money', ico: '💶', items: ['revenue', 'profit', 'margin_pct', 'collect_rate', 'rev_per_order'] },
    { key: 'ops',   ico: '📦', items: ['closed', 'km', 'rev_per_km', 'cancel_rate'] },
    { key: 'res',   ico: '🚚', items: ['utilization', 'drivers', 'consum_l100', 'extern_share'] },
  ];

  function mLabel(k) { return $t('sv2.hl.m.' + k); }
  function mHint(k) { return $t('sv2.hl.h.' + k); }
  function fmtVal(k, v) {
    if (v == null) return '—';
    var m = METRICS[k] || {};
    return fnum(v, m.dec) + (m.unit ? (m.unit === '%' ? '%' : ' ' + m.unit) : '');
  }

  // Δ jelölés: %-os mutatónál százalékpont-különbség, egyébként relatív %.
  function deltaInfo(k, cur, prev) {
    var m = METRICS[k] || {};
    if (cur == null || prev == null) return null;
    var c = parseFloat(cur), p = parseFloat(prev);
    if (!isFinite(c) || !isFinite(p)) return null;
    var d, txt;
    if (m.pp) {
      d = c - p;
      if (Math.abs(d) < 0.05) d = 0;
      txt = (d > 0 ? '▲ ' : d < 0 ? '▼ ' : '= ') + fnum(Math.abs(d), 1) + ' ' + $t('sv2.hl.pp');
    } else {
      if (p === 0) return c === 0 ? { d: 0, txt: '= 0%', tone: 'flat', mag: 0 } : { d: null, txt: $t('sv2.hl.new'), tone: 'flat', mag: 0 };
      d = ((c - p) / Math.abs(p)) * 100;
      if (Math.abs(d) < 0.05) d = 0;
      txt = (d > 0 ? '▲ ' : d < 0 ? '▼ ' : '= ') + fnum(Math.abs(d), 1) + '%';
    }
    var tone = 'flat';
    if (d !== 0 && m.better) tone = ((d > 0) === (m.better === 'up')) ? 'good' : 'bad';
    // a „nagyság" a változás-listához: pp-nél ×3, hogy összemérhető legyen
    return { d: d, txt: txt, tone: tone, mag: Math.abs(d) * (m.pp ? 3 : 1) };
  }

  // ── Chart helper ────────────────────────────────────────
  function makeChart(id, cfg) {
    var el = document.getElementById(id);
    if (!el || typeof Chart === 'undefined') return;
    if (_charts[id]) { try { _charts[id].destroy(); } catch (e) {} }
    cfg.options = cfg.options || {};
    cfg.options.responsive = true;
    cfg.options.maintainAspectRatio = false;
    cfg.options.plugins = cfg.options.plugins || {};
    cfg.options.plugins.legend = cfg.options.plugins.legend || { labels: { color: '#64748b', font: { size: 11 } } };
    cfg.options.scales = cfg.options.scales || {};
    ['x', 'y'].forEach(function (ax) {
      cfg.options.scales[ax] = Object.assign({
        ticks: { color: '#64748b', font: { size: 10 } },
        grid:  { color: 'rgba(120,120,120,0.12)' }
      }, cfg.options.scales[ax] || {});
    });
    _charts[id] = new Chart(el, cfg);
  }
  function sparkSvg(data) {
    if (!data || data.length < 2) return '';
    var n = data.length, mn = Math.min.apply(0, data), mx = Math.max.apply(0, data);
    var rng = (mx - mn) || 1;
    var line = data.map(function (v, i) {
      return (i ? 'L' : 'M') + ((i / (n - 1)) * 100).toFixed(1) + ' ' + (28 - ((v - mn) / rng) * 22 - 2).toFixed(1);
    }).join(' ');
    return '<svg class="sv2-kpi-spark" viewBox="0 0 100 30" preserveAspectRatio="none"><path d="' + line
      + '" fill="none" stroke="var(--kpi-ac)" stroke-width="2" opacity="0.85"/></svg>';
  }

  // ── 1. Cég-állapot fejléc ───────────────────────────────
  function healthHeader(h, cur, prev, snap, d) {
    var health = h || {};
    var score = health.score;
    var verdict = health.verdict || 'nodata';
    var color = { good: '#15803d', watch: '#b45309', critical: '#b91c1c', nodata: '#64748b' }[verdict];
    var ring = score == null ? '—' : String(score);
    var dash = score == null ? 0 : Math.round(score * 2.64); // 2πr ≈ 264 (r=42)
    var period = '📅 ' + fdate(d.period.from) + ' → ' + fdate(d.period.to);
    var cmp = d.prev_period
      ? ' · ⚖️ ' + $t('sv2.hl.vs') + ' ' + fdate(d.prev_period.from) + ' → ' + fdate(d.prev_period.to)
      : ' · ' + $t('sv2.hl.noCompare');

    var comps = (health.components || []).map(function (c) {
      var tone = c.score >= 75 ? 'good' : (c.score >= 50 ? 'watch' : 'critical');
      return '<div class="sv2-hc-row" title="' + $esc($t('sv2.hl.c.' + c.key + 'Hint')) + '">'
        + '<span class="sv2-hc-lbl">' + $esc($t('sv2.hl.c.' + c.key)) + '</span>'
        + '<span class="sv2-hc-bar"><span class="sv2-hc-fill sv2-tone-' + tone + '" style="width:' + c.score + '%"></span></span>'
        + '<span class="sv2-hc-score">' + c.score + '</span>'
        + '<span class="sv2-hc-val">' + $esc(compValue(c)) + '</span>'
        + '</div>';
    }).join('');
    if (!comps) comps = '<div class="sv2-panel-sub">' + $t('sv2.hl.noComponents') + '</div>';

    return '<div class="sv2-panel sv2-health sv2-health-' + verdict + '">'
      + '<div class="sv2-health-ring">'
      +   '<svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="42" class="sv2-ring-bg"/>'
      +   '<circle cx="50" cy="50" r="42" class="sv2-ring-fg" stroke="' + color + '" stroke-dasharray="' + dash + ' 264" transform="rotate(-90 50 50)"/></svg>'
      +   '<div class="sv2-ring-num" style="color:' + color + '">' + ring + '</div>'
      +   '<div class="sv2-ring-cap">/ 100</div>'
      + '</div>'
      + '<div class="sv2-health-main">'
      +   '<div class="sv2-health-kicker">' + $t('sv2.hl.title') + '</div>'
      +   '<div class="sv2-health-verdict" style="color:' + color + '">' + $esc($t('sv2.hl.v.' + verdict)) + '</div>'
      +   '<div class="sv2-health-sum">' + summarySentence(cur, prev, snap, d) + '</div>'
      +   '<div class="sv2-health-period">' + $esc(period + cmp) + '</div>'
      + '</div>'
      + '<div class="sv2-health-comps">'
      +   '<div class="sv2-hc-head">' + $t('sv2.hl.whyHead') + '</div>' + comps
      + '</div>'
      + '</div>';
  }
  function compValue(c) {
    if (c.key === 'growth') return (c.value > 0 ? '+' : '') + fnum(c.value, 1) + '% ' + $t('sv2.hl.revenueShort');
    if (c.key === 'margin') return fnum(c.value, 1) + '% ' + $t('sv2.hl.marginShort');
    if (c.key === 'collection') return fnum(c.value, 1) + '% ' + $t('sv2.hl.overdueShort');
    if (c.key === 'reliability') return fnum(c.value, 1) + '% ' + $t('sv2.hl.cancelShort');
    if (c.key === 'utilization') return fnum(c.value, 0) + '% ' + $t('sv2.hl.utilShort');
    return '';
  }
  // Egy mondatos, emberi összefoglaló a legfontosabbakról.
  function summarySentence(cur, prev, snap, d) {
    var parts = [];
    var rev = deltaInfo('revenue', cur.revenue, prev && prev.revenue);
    parts.push($t('sv2.hl.sumRevenue', { v: '<b>' + fmtVal('revenue', cur.revenue) + '</b>' })
      + (rev && rev.d != null ? ' <span class="sv2-tone-' + rev.tone + '-txt">(' + rev.txt + ')</span>' : ''));
    parts.push($t('sv2.hl.sumClosed', { n: '<b>' + fnum(cur.closed, 0) + '</b>' }));
    if (cur.margin_pct != null) parts.push($t('sv2.hl.sumMargin', { v: '<b>' + fnum(cur.margin_pct, 1) + '%</b>' }));
    var s = parts.join(' · ');
    var alerts = [];
    if (snap.late) alerts.push($t('sv2.hl.sumLate', { n: snap.late }));
    if (snap.unassigned_soon) alerts.push($t('sv2.hl.sumUnassigned', { n: snap.unassigned_soon }));
    if (snap.overdue) alerts.push($t('sv2.hl.sumOverdue', { v: fnum(snap.overdue, 0) }));
    var ins = d.insCounts;
    if (ins && ins.danger) alerts.push($t('sv2.hl.sumDanger', { n: ins.danger }));
    if (alerts.length) s += '<div class="sv2-health-alerts">⚠️ ' + $esc(alerts.join(' · ')) + '</div>';
    else s += '<div class="sv2-health-alerts sv2-ok-txt">✅ ' + $t('sv2.hl.sumNoAlert') + '</div>';
    return s;
  }

  // ── 2. „Most" pillanatkép ───────────────────────────────
  function snapshotStrip(snap, canFin) {
    var chips = [
      { ico: '🚚', lbl: $t('sv2.hl.s.active'), v: snap.active, go: "activateTab('orders-list')" },
      { ico: '🕓', lbl: $t('sv2.hl.s.unassigned'), v: snap.unassigned, warn: snap.unassigned_soon > 0,
        sub: snap.unassigned_soon ? $t('sv2.hl.s.soon', { n: snap.unassigned_soon }) : '', go: "activateTab('orders-planner')" },
      { ico: '⏰', lbl: $t('sv2.hl.s.late'), v: snap.late, danger: snap.late > 0, go: "activateTab('orders-list')" },
      { ico: '🤝', lbl: $t('sv2.hl.s.extern'), v: snap.extern, go: "activateTab('orders-list')" },
      { ico: '📦', lbl: $t('sv2.hl.s.parked'), v: snap.parked, warn: snap.parked > 0, go: "activateTab('warehouse')" },
    ];
    if (canFin && snap.outstanding != null) {
      chips.push({ ico: '💰', lbl: $t('sv2.hl.s.outstanding'), v: fnum(snap.outstanding, 0) + ' EUR', raw: true,
        sub: snap.overdue ? $t('sv2.hl.s.overdue', { v: fnum(snap.overdue, 0) }) : '', danger: snap.overdue > 0,
        go: "VS_STATS_V2._go('finance')" });
    }
    return '<div class="sv2-now"><div class="sv2-now-head">⏱️ ' + $t('sv2.hl.nowHead') + '</div><div class="sv2-now-grid">'
      + chips.map(function (c) {
        var cls = c.danger ? ' sv2-now-danger' : (c.warn ? ' sv2-now-warn' : '');
        return '<button type="button" class="sv2-now-chip' + cls + '" onclick="' + c.go + '">'
          + '<span class="sv2-now-ico">' + c.ico + '</span>'
          + '<span class="sv2-now-v">' + (c.raw ? $esc(c.v) : fnum(c.v || 0, 0)) + '</span>'
          + '<span class="sv2-now-l">' + $esc(c.lbl) + '</span>'
          + (c.sub ? '<span class="sv2-now-s">' + $esc(c.sub) + '</span>' : '')
          + '</button>';
      }).join('') + '</div></div>';
  }

  // ── 3. Mutató-kártyák csoportonként ─────────────────────
  function metricCard(k, d, state) {
    var m = METRICS[k];
    var cur = d.current[k];
    var prev = d.previous ? d.previous[k] : null;
    var di = d.previous ? deltaInfo(k, cur, prev) : null;
    var series = monthlyFor(k, d.monthly);
    var goalH = '';
    if (m.goal && cur != null) {
      var g = (state.goals || []).filter(function (x) { return x.metric_key === m.goal && x.period === 'month'; })[0];
      if (g && parseFloat(g.target_value) > 0) {
        // havi cél → az időszak hosszára vetítve (a %-os / átlag mutatók nem skálázódnak)
        var scale = (k === 'revenue' || k === 'profit' || k === 'closed' || k === 'km') ? Math.max(1, d.period.days / 30.4) : 1;
        var target = parseFloat(g.target_value) * scale;
        var pctG = k === 'consum_l100' ? (cur > 0 ? (target / cur) * 100 : 0) : (cur / target) * 100;
        var w = Math.max(0, Math.min(100, pctG));
        goalH = '<div class="sv2-goalbar" title="' + $esc($t('sv2.hl.goalTip')) + '">'
          + '<div class="sv2-goalbar-top"><span>🎯 ' + $t('sv2.ov.goal') + ': ' + fmtVal(k, target) + '</span><b>' + fnum(pctG, 0) + '%</b></div>'
          + '<div class="sv2-goalbar-track"><span style="width:' + w + '%"></span></div></div>';
      }
    }
    var tone = di ? di.tone : 'flat';
    var acc = { good: '#16a34a', bad: '#dc2626', flat: '#6366f1' }[tone];
    return '<div class="sv2-kpi sv2-mcard" style="--kpi-ac:' + acc + '" onclick="VS_STATS_V2._go(\'' + m.tab + '\')" title="' + $esc(mHint(k)) + '">'
      + '<div class="sv2-kpi-lbl">' + m.ico + ' ' + $esc(mLabel(k)) + ' <span class="sv2-info">ⓘ</span></div>'
      + '<div class="sv2-kpi-val">' + fmtVal(k, cur) + '</div>'
      + '<div class="sv2-kpi-row">'
      +   (d.previous ? '<span class="sv2-kpi-sub">' + $t('sv2.hl.prevLbl') + ': ' + fmtVal(k, prev) + '</span>' : '<span class="sv2-kpi-sub"></span>')
      +   (di ? '<span class="sv2-delta sv2-delta-' + di.tone + '">' + $esc(di.txt) + '</span>' : '')
      + '</div>'
      + goalH
      + sparkSvg(series)
      + '</div>';
  }
  function monthlyFor(k, monthly) {
    var map = { revenue: 'revenue', closed: 'closed', km: 'km' };
    if (!map[k] || !monthly) return null;
    return monthly.map(function (r) { return parseFloat(r[map[k]]) || 0; });
  }
  function metricGroups(d, state) {
    return GROUPS.map(function (g) {
      var items = g.items.filter(function (k) {
        if (METRICS[k].fin && !d.can_finance) return false;
        return Object.prototype.hasOwnProperty.call(d.current, k);
      });
      if (!items.length) return '';
      return '<div class="sv2-mgroup">'
        + '<div class="sv2-mgroup-head">' + g.ico + ' ' + $t('sv2.hl.g.' + g.key) + '<span>' + $t('sv2.hl.g.' + g.key + 'Sub') + '</span></div>'
        + '<div class="sv2-kpi-grid">' + items.map(function (k) { return metricCard(k, d, state); }).join('') + '</div>'
        + '</div>';
    }).join('');
  }

  // ── 4. Legnagyobb változások ───────────────────────────
  function moversPanel(d) {
    if (!d.previous) {
      return '<div class="sv2-panel"><div class="sv2-panel-title">🔀 ' + $t('sv2.hl.moversHead') + '</div>'
        + '<div class="sv2-panel-sub" style="margin-top:8px;">' + $t('sv2.hl.moversNoCmp') + '</div></div>';
    }
    var list = Object.keys(METRICS).map(function (k) {
      if (METRICS[k].fin && !d.can_finance) return null;
      if (!Object.prototype.hasOwnProperty.call(d.current, k)) return null;
      var di = deltaInfo(k, d.current[k], d.previous[k]);
      if (!di || di.d == null || di.d === 0) return null;
      return { k: k, di: di };
    }).filter(Boolean).sort(function (a, b) { return b.di.mag - a.di.mag; }).slice(0, 6);
    var body = list.length ? '<ul class="sv2-movers">' + list.map(function (x) {
      return '<li class="sv2-mover sv2-mover-' + x.di.tone + '" onclick="VS_STATS_V2._go(\'' + METRICS[x.k].tab + '\')">'
        + '<span class="sv2-mover-ico">' + METRICS[x.k].ico + '</span>'
        + '<span class="sv2-mover-lbl">' + $esc(mLabel(x.k)) + '</span>'
        + '<span class="sv2-mover-vals">' + fmtVal(x.k, d.previous[x.k]) + ' → <b>' + fmtVal(x.k, d.current[x.k]) + '</b></span>'
        + '<span class="sv2-delta sv2-delta-' + x.di.tone + '">' + $esc(x.di.txt) + '</span>'
        + '</li>';
    }).join('') + '</ul>' : '<div class="sv2-panel-sub">' + $t('sv2.hl.moversNone') + '</div>';
    return '<div class="sv2-panel"><div class="sv2-panel-head"><div class="sv2-panel-title">🔀 ' + $t('sv2.hl.moversHead') + '</div>'
      + '<div class="sv2-panel-sub">' + $t('sv2.hl.moversSub') + '</div></div>' + body + '</div>';
  }

  // ── 5a. Trend (mutató-váltóval) ────────────────────────
  var TREND = ['revenue', 'closed', 'km', 'cost_ron'];
  function trendPanel() {
    return '<div class="sv2-panel"><div class="sv2-panel-head"><div class="sv2-panel-title">📈 ' + $t('sv2.hl.trendHead') + '</div>'
      + '<div class="sv2-chipset">' + TREND.map(function (k) {
        return '<button type="button" class="sv2-chip' + (k === _trendMetric ? ' active' : '') + '" onclick="VS_STATS_V2_OV._trend(\'' + k + '\')">'
          + $esc($t('sv2.hl.t.' + k)) + '</button>';
      }).join('') + '</div></div>'
      + '<div class="sv2-chart-wrap"><canvas id="sv2OvTrend"></canvas></div></div>';
  }
  function drawTrend() {
    var d = _data; if (!d) return;
    var mon = d.health.monthly || [];
    var labels = mon.map(function (r) { return r.ho; });
    var vals = mon.map(function (r) { return parseFloat(r[_trendMetric]) || 0; });
    var avg = vals.length ? vals.reduce(function (s, v) { return s + v; }, 0) / vals.length : 0;
    var color = { revenue: '#16a34a', closed: '#2563eb', km: '#7c3aed', cost_ron: '#dc2626' }[_trendMetric];
    makeChart('sv2OvTrend', {
      type: 'bar',
      data: { labels: labels, datasets: [
        { type: 'bar', label: $t('sv2.hl.t.' + _trendMetric), data: vals, backgroundColor: color + 'b3', borderRadius: 5 },
        { type: 'line', label: $t('sv2.hl.avg12'), data: vals.map(function () { return Math.round(avg * 100) / 100; }),
          borderColor: '#64748b', borderDash: [5, 4], pointRadius: 0, borderWidth: 1.5, fill: false },
      ] },
    });
  }

  // ── 5b. Teendők súlyosság-szűrővel ─────────────────────
  function todosPanel(ins) {
    var list = (ins && ins.insights) || [];
    var cnt = { danger: 0, warn: 0, info: 0 };
    list.forEach(function (i) { cnt[i.severity] = (cnt[i.severity] || 0) + 1; });
    var shown = _todoFilter === 'all' ? list : list.filter(function (i) { return i.severity === _todoFilter; });
    var chips = [['all', $t('sv2.hl.f.all'), list.length], ['danger', '🔴 ' + $t('sv2.hl.f.danger'), cnt.danger],
      ['warn', '🟠 ' + $t('sv2.hl.f.warn'), cnt.warn], ['info', '🔵 ' + $t('sv2.hl.f.info'), cnt.info]];
    var body = shown.length ? '<ul class="sv2-todos">' + shown.slice(0, 40).map(function (it) {
      var goto = it.tab ? ' onclick="VS_STATS_V2._go(\'' + it.tab + '\')" style="cursor:pointer;"' : '';
      return '<li class="sv2-todo sv2-todo-' + (it.severity || 'info') + '"' + goto + '>'
        + '<span class="sv2-todo-ico">' + (it.icon || '•') + '</span>'
        + '<span class="sv2-todo-txt">' + $esc((it.title || '') + (it.detail ? ' — ' + it.detail : '')) + '</span></li>';
    }).join('') + '</ul>' : '<div class="sv2-empty" style="padding:14px;">' + $t('sv2.ov.noTodos') + '</div>';
    return '<div class="sv2-panel"><div class="sv2-panel-head"><div class="sv2-panel-title">📋 ' + $t('sv2.ov.pTodos') + '</div>'
      + '<div class="sv2-chipset">' + chips.map(function (c) {
        return '<button type="button" class="sv2-chip' + (c[0] === _todoFilter ? ' active' : '') + '" onclick="VS_STATS_V2_OV._todo(\'' + c[0] + '\')">'
          + $esc(c[1]) + ' <span class="sv2-chip-n">' + c[2] + '</span></button>';
      }).join('') + '</div></div><div class="sv2-todos-scroll">' + body + '</div></div>';
  }

  // ── 6. Top 5 táblák ─────────────────────────────────────
  function topTable(rows, unit, total) {
    var body = (rows || []).slice(0, 5).map(function (r, i) {
      var share = total > 0 ? (r.value / total) * 100 : null;
      return '<tr' + (r.click ? ' class="sv2-click-row" onclick="' + r.click + '"' : '') + '>'
        + '<td class="sv2-rank">' + (i + 1) + '</td>'
        + '<td>' + $esc(r.label || '') + (r.sub ? '<div class="sv2-panel-sub">' + $esc(r.sub) + '</div>' : '') + '</td>'
        + '<td style="text-align:right;font-weight:700;white-space:nowrap;">' + fnum(r.value, 0) + ' ' + (unit || '')
        + (share != null ? '<div class="sv2-panel-sub">' + fnum(share, 1) + '% ' + $t('sv2.hl.ofRevenue') + '</div>' : '') + '</td>'
        + '</tr>';
    }).join('');
    if (!body) body = '<tr><td colspan="3" class="text-muted" style="text-align:center;padding:14px;">' + $t('sv2.ov.noData') + '</td></tr>';
    return '<table class="table"><tbody>' + body + '</tbody></table>';
  }

  // ── Render ─────────────────────────────────────────────
  function render(box, state) {
    box.innerHTML = '<div class="sv2-empty">' + $t('sv2.ov.loading') + '</div>';
    var args = { from: state.range.from, to: state.range.to, compare: state.compare };
    Promise.all([
      gas('getStatsHealth', args),
      gas('getStatsInsights').catch(function () { return null; }),
      gas('getClientStats', { from: state.range.from, to: state.range.to }).catch(function () { return null; }),
      gas('getStatsOverview', { from: state.range.from, to: state.range.to }).catch(function () { return null; }),
    ]).then(function (rs) {
      var h = rs[0] || {};
      if (!h.ok) { box.innerHTML = '<div class="sv2-empty">' + $esc(h.err || $t('common.error')) + '</div>'; return; }
      _data = { health: h, ins: rs[1], cl: rs[2], ov: rs[3], state: state };
      paint(box);
    });
  }

  function paint(box) {
    var d = _data; if (!d) return;
    var h = d.health;
    var state = d.state;
    h.insCounts = (d.ins && d.ins.ok && d.ins.count_by_severity) || null;
    var cur = h.current, prev = h.previous, snap = h.snapshot || {};

    var totalRev = parseFloat(cur.revenue) || 0;
    var topClients = ((d.cl && d.cl.ugyfelek) || []).slice(0, 5).map(function (u) {
      return { label: u.ugyfel, value: parseFloat(u.bevetel) || 0,
        sub: (u.lezart != null ? fnum(u.lezart, 0) + ' ' + $t('sv2.hl.ordersShort') : ''),
        click: u.client_id ? 'VS_STATS_V2_DETAIL&&VS_STATS_V2_DETAIL.open(\'client\',{id:' + parseInt(u.client_id, 10) + '})' : null };
    });
    var topRoutes = ((d.ov && d.ov.top_utvonalak) || []).slice(0, 5).map(function (r) {
      return { label: (r.loc_incarcare || '?') + ' → ' + (r.loc_descarcare || '?'), value: parseFloat(r.bevetel) || 0,
        sub: fnum(r.db, 0) + ' ' + $t('sv2.hl.ordersShort') + ' · Ø ' + fnum(r.atlag_km, 0) + ' km' };
    });

    var noRate = (cur.profit == null) ? '<div class="sv2-hint">💱 ' + $t('sv2.hl.noRate') + '</div>' : '';

    box.innerHTML = ''
      + healthHeader(h.health, cur, prev, snap, h)
      + snapshotStrip(snap, h.can_finance)
      + noRate
      + metricGroups(h, state)
      + '<div class="sv2-grid-2col">' + moversPanel(h) + todosPanel(d.ins) + '</div>'
      + trendPanel()
      + '<div class="sv2-grid-2col">'
      +   '<div class="sv2-panel"><div class="sv2-panel-head"><div class="sv2-panel-title">🏆 ' + $t('sv2.ov.pTopClients') + '</div>'
      +     '<button class="btn ghost" style="padding:4px 10px;font-size:12px;" onclick="VS_STATS_V2._go(\'people\')">' + $t('sv2.ov.seeAll') + ' →</button></div>'
      +     topTable(topClients, 'EUR', totalRev) + '</div>'
      +   '<div class="sv2-panel"><div class="sv2-panel-head"><div class="sv2-panel-title">🛣️ ' + $t('sv2.ov.pTopRoutes') + '</div></div>'
      +     topTable(topRoutes, 'EUR', totalRev) + '</div>'
      + '</div>';
    drawTrend();
  }

  window.VS_STATS_V2_OV = {
    _trend: function (k) {
      if (TREND.indexOf(k) < 0) return;
      _trendMetric = k;
      var box = document.getElementById('sv2Body'); if (box) paint(box);
    },
    _todo: function (f) {
      _todoFilter = f;
      var box = document.getElementById('sv2Body'); if (box) paint(box);
    },
    // tesztelhető belső segéd
    _deltaInfo: deltaInfo,
  };

  VS_STATS_V2.registerTab('overview', {
    label: $t('sv2.tab.overview'),
    render: render,
  });
})();
