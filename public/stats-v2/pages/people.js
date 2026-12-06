// ============================================================
//  VallorSoft — Statisztika 2.0 — 👥 Emberek fül
//  3 belső tab:
//    1. Sofőrök — teljesítmény + fogyasztás-összehasonlítás (egy táblában)
//    2. Ügyfelek — bevétel + fuvarok + kintlévőség + átlag fizetési nap
//    3. Alvállalkozók — bevétel + darabszám (az AP a Pénzügy fül alatt)
//
//  Nincs új szerver-út — getDriverStats + getClientStats
//  + getSoferConsumptionOverview.  Oszlop-keresés a tábla fölött.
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

  var _subTab = 'drivers';
  var _lastData = null;
  var _searchFilter = '';
  var _route = null;          // útvonal-verseny adat (lustán töltve)
  var _routeLoading = false;

  function fnum(n, dec) {
    var v = parseFloat(n);
    if (!isFinite(v)) return '—';
    return v.toLocaleString('hu-HU', { minimumFractionDigits: dec || 0, maximumFractionDigits: dec == null ? 2 : dec });
  }
  function avatar(name) {
    var initials = String(name || '?')
      .split(/\s+/).filter(Boolean).slice(0, 2)
      .map(function (w) { return w[0]; }).join('').toUpperCase() || '?';
    // Determinisztikus szín-index a névből
    var hash = 0;
    for (var i = 0; i < String(name || '').length; i++) hash = ((hash << 5) - hash) + String(name).charCodeAt(i);
    var colors = ['#3b82f6', '#a855f7', '#22c55e', '#f59e0b', '#ef4444', '#06b6d4', '#8b5cf6'];
    var c = colors[Math.abs(hash) % colors.length];
    return '<span class="sv2-avatar" style="background:' + c + '">' + $esc(initials) + '</span>';
  }

  function subTabsBar() {
    var tabs = [
      ['drivers',   '👤 ' + $t('sv2.pp.tDrivers')],
      ['route',     '🛣️ ' + $t('sv2.rt.tab')],
      ['clients',   '🏢 ' + $t('sv2.pp.tClients')],
      ['carriers',  '🚚 ' + $t('sv2.pp.tCarriers')],
    ];
    return '<div class="sv2-subtabs">' + tabs.map(function (tp) {
      return '<button class="sv2-subtab' + (_subTab === tp[0] ? ' active' : '') + '" onclick="VS_STATS_V2_PP._sub(\'' + tp[0] + '\')">' + tp[1] + '</button>';
    }).join('') + '</div>';
  }

  function render(box, state) {
    // Compare-állapot minden reload-nál nullázódik (Adott range/fül belüli kijelölés)
    if (window.VS_STATS_V2_CMP) {
      VS_STATS_V2_CMP.init('drivers');
      VS_STATS_V2_CMP.init('clients');
      VS_STATS_V2_CMP.init('drvroute');
    }
    _route = null;
    box.innerHTML = subTabsBar() + '<div class="sv2-empty">' + $t('sv2.ov.loading') + '</div>';
    var apArgs = { from: state.range.from, to: state.range.to };
    Promise.all([
      gas('getDriverStats', apArgs),
      gas('getClientStats', apArgs),
      gas('getSoferConsumptionOverview').catch(function () { return null; }),
    ]).then(function (rs) {
      _lastData = { drv: rs[0] || {}, cli: rs[1] || {}, drvCons: rs[2], state: state };
      renderInto(box);
    });
  }

  function renderInto(box) {
    if (!_lastData) return;
    var html = subTabsBar();
    if (_subTab === 'drivers') html += renderDrivers(_lastData);
    else if (_subTab === 'route') html += renderRoute();
    else if (_subTab === 'clients') html += renderClients(_lastData);
    else html += renderCarriers(_lastData);
    box.innerHTML = html;
  }

  function searchBox(placeholder) {
    return '<div class="sv2-panel" style="padding:10px 14px;margin-bottom:10px;">'
      + '<input class="input" placeholder="' + $esc(placeholder) + '" value="' + $esc(_searchFilter) + '" '
      + 'data-sv2-keep="pp-search" oninput="VS_STATS_V2_PP._search(this.value)" style="width:100%;">'
      + '</div>';
  }

  // ── 1. Sofőrök ─────────────────────────────────────────
  function renderDrivers(d) {
    if (!d.drv.ok) return '<div class="sv2-empty">' + $esc(d.drv.err || $t('common.error')) + '</div>';
    var soforok = d.drv.soforok || [];
    var rate = parseFloat(d.drv.eur_ron_rate) || null;

    // Fogyasztás-összehasonlítás összefésülés
    var cons = (d.drvCons && d.drvCons.ok) ? d.drvCons : null;
    var consMap = {};
    if (cons) {
      (cons.sofers || []).forEach(function (s) { consMap[String(s.email || '').toLowerCase()] = s; });
    }
    var cmpAvg = cons ? parseFloat(cons.company_avg) || 0 : 0;
    var cmpThreshold = cons ? parseFloat(cons.threshold) || 2.5 : 2.5;

    var filter = _searchFilter.toLowerCase();
    var filteredSofors = soforok.filter(function (s) {
      if (!filter) return true;
      return String(s.nume || '').toLowerCase().indexOf(filter) >= 0
        || String(s.email || '').toLowerCase().indexOf(filter) >= 0;
    });

    // Compare context — a szűrt sorok mindegyike választható (max 5)
    if (window.VS_STATS_V2_CMP) {
      var compareRows = filteredSofors.map(function (s) {
        var bev = parseFloat(s.bevetel) || 0;
        var c = consMap[String(s.email || '').toLowerCase()];
        return {
          _id: String(s.email || '').toLowerCase(),
          _label: s.nume || s.email,
          fuvarok: s.fuvarok, lezart: s.lezart, km: s.total_km,
          bevetel: bev, consum_100: parseFloat(s.consum_100) || 0,
          avg_curr: c ? parseFloat(c.avg_curr) || 0 : 0,
          avg_prev: c ? parseFloat(c.avg_prev) || 0 : 0,
        };
      });
      VS_STATS_V2_CMP.setContext('drivers', compareRows, [
        { key: 'fuvarok', label: $t('sv2.pp.cOrders'), higherIsBetter: true, dec: 0 },
        { key: 'lezart', label: $t('st.cClosed'), higherIsBetter: true, dec: 0 },
        { key: 'km', label: 'Km', higherIsBetter: true, dec: 0 },
        { key: 'bevetel', label: $t('sv2.pp.cRev'), higherIsBetter: true, dec: 0, unit: 'EUR' },
        { key: 'consum_100', label: 'L/100km', higherIsBetter: false, dec: 1 },
        { key: 'avg_curr', label: $t('sof.avgCurr') || 'Avg curr', higherIsBetter: false, dec: 1, unit: 'L/100km' },
      ]);
    }

    var rows = filteredSofors.map(function (s) {
      var name = s.nume || s.email;
      var bev = parseFloat(s.bevetel) || 0;
      // Költség RON, bevétel EUR — profit csak árfolyammal
      var uzem = parseFloat(s.uzemanyag_ktg) || 0;
      var vas = parseFloat(s.vasarlas_ktg) || 0;
      var profit = rate ? Math.round(bev - (uzem + vas) / rate) : null;

      // Fogyasztás-eltérés
      var c = consMap[String(s.email || '').toLowerCase()];
      var avgCurr = c ? parseFloat(c.avg_curr) || null : null;
      var deviation = (avgCurr && cmpAvg) ? Math.round((avgCurr - cmpAvg) * 10) / 10 : null;
      var devClass = deviation != null && Math.abs(deviation) > cmpThreshold ? 'warn' : '';

      var email = String(s.email || '').toLowerCase();
      var chk = window.VS_STATS_V2_CMP ? VS_STATS_V2_CMP.chkHtml('drivers', email) : '';

      return '<tr class="sv2-click-row" data-sv2-drv-email="' + $esc(email) + '"'
        +      ' onclick="VS_STATS_V2_PP._openDriver(\'' + $esc(email).replace(/\'/g, '&#39;') + '\')">'
        + '<td onclick="event.stopPropagation()" style="text-align:center;">' + chk + '</td>'
        + '<td>' + avatar(name) + '<span style="margin-left:8px;font-weight:600;">' + $esc(name) + '</span></td>'
        + '<td style="text-align:right;">' + fnum(s.fuvarok, 0) + '</td>'
        + '<td style="text-align:right;">' + fnum(s.lezart, 0) + '</td>'
        + '<td style="text-align:right;">' + fnum(s.total_km, 0) + '</td>'
        + '<td style="text-align:right;font-weight:700;">' + fnum(bev, 0) + '</td>'
        + '<td style="text-align:right;">' + fnum(s.consum_100, 1) + '</td>'
        + '<td style="text-align:right;' + (devClass ? 'background:rgba(245,158,11,0.14);' : '') + '">'
        +   (deviation != null ? (deviation > 0 ? '+' : '') + deviation + (devClass ? ' ⚠️' : '') : '—')
        + '</td>'
        + '<td style="text-align:right;">' + (profit != null ? fnum(profit, 0) : '—') + '</td>'
        + '</tr>';
    }).join('');
    if (!rows) rows = '<tr><td colspan="9" class="text-muted" style="text-align:center;padding:14px;">' + $t('sv2.ov.noData') + '</td></tr>';

    var kpiHtml = ''
      + '<div class="sv2-kpi-grid">'
      +   sv2Kpi('👤 ' + $t('sv2.pp.kActive'), fnum(soforok.length, 0), '', '#6366f1')
      +   sv2Kpi('💶 ' + $t('sv2.pp.kRev'),
              fnum(soforok.reduce(function (s, x) { return s + (parseFloat(x.bevetel) || 0); }, 0), 0)
              + ' <span style="font-size:12px;">EUR</span>', '', '#22c55e')
      +   sv2Kpi('⛽ ' + $t('sv2.pp.kAvgConsum'),
              cons ? fnum(cmpAvg, 1) + ' <span style="font-size:12px;">L/100km</span>' : '—',
              cons ? $t('sv2.pp.kAvgConsumSub', { n: cmpThreshold }) : '', '#f59e0b')
      + '</div>';

    // Export (PR #9)
    var exportBtn = window.VS_STATS_V2_EXPORT ? VS_STATS_V2_EXPORT.button({
      data: soforok.map(function (s) {
        return {
          nev: s.nume || s.email,
          fuvar: s.fuvarok, lezart: s.lezart,
          km: s.total_km, bevetel: s.bevetel,
          consum_100: s.consum_100,
        };
      }),
      columns: [
        { key: 'nev', label: 'Șofer' }, { key: 'fuvar', label: 'Curse' },
        { key: 'lezart', label: 'Finalizate' }, { key: 'km', label: 'Km' },
        { key: 'bevetel', label: 'Venit (EUR)' }, { key: 'consum_100', label: 'L/100km' },
      ],
      filename: 'soferi-' + new Date().toISOString().slice(0, 10) + '.csv',
    }) : '';

    return kpiHtml + searchBox($t('sv2.pp.searchDrivers'))
      + '<div class="sv2-panel">'
      +   '<div class="sv2-panel-head"><div class="sv2-panel-title">👤 ' + $t('sv2.pp.pDrivers') + '</div>'
      +     '<div style="display:flex;gap:8px;">' + exportBtn + '</div>'
      +   '</div>'
      +   '<div style="overflow-x:auto;"><table class="table">'
      +     '<thead><tr>'
      +       '<th style="width:32px;text-align:center;">✓</th>'
      +       '<th>' + $t('sv2.pp.cDriver') + '</th>'
      +       '<th style="text-align:right;">' + $t('sv2.pp.cOrders') + '</th>'
      +       '<th style="text-align:right;">' + $t('st.cClosed') + '</th>'
      +       '<th style="text-align:right;">Km</th>'
      +       '<th style="text-align:right;">' + $t('sv2.pp.cRev') + '</th>'
      +       '<th style="text-align:right;">L/100km</th>'
      +       '<th style="text-align:right;">Δ ' + $t('sv2.pp.vsAvg') + '</th>'
      +       '<th style="text-align:right;">' + $t('sv2.pp.cProfit') + '</th>'
      +     '</tr></thead>'
      +     '<tbody>' + rows + '</tbody></table></div>'
      + '</div>';
  }

  // ── 1b. Útvonal-verseny (többlet-km, többlet-idő, terven kívül) ──
  function loadRoute() {
    if (_routeLoading || !_lastData) return;
    _routeLoading = true;
    var st = _lastData.state;
    gas('routeDeviationDriverStats', [{ from: st.range.from, to: st.range.to }]).then(function (r) {
      _route = r || { ok: false };
    }).catch(function () { _route = { ok: false }; }).then(function () {
      _routeLoading = false;
      var box = document.getElementById('sv2Body');
      if (box && _subTab === 'route') renderInto(box);
    });
  }

  function hrs(v) {
    if (v == null || !isFinite(v)) return '—';
    var m = Math.round(Number(v) * 60);
    return Math.floor(m / 60) + 'h ' + ('0' + (m % 60)).slice(-2) + 'm';
  }
  function medal(r) { return r === 1 ? '🥇' : r === 2 ? '🥈' : r === 3 ? '🥉' : (r ? '#' + r : '—'); }

  function renderRoute() {
    if (!_route) { loadRoute(); return '<div class="sv2-empty">' + $t('sv2.ov.loading') + '</div>'; }
    if (!_route.ok) return '<div class="sv2-empty">' + $esc(_route.err || $t('common.error')) + '</div>';
    var c = _route.company || {};
    var all = _route.drivers || [];
    if (!all.length) return '<div class="sv2-panel text-muted" style="padding:18px;">' + $esc($t('sv2.rt.none')) + '</div>';
    var filter = _searchFilter.toLowerCase();
    var list = all.filter(function (d) {
      return !filter || String(d.name || '').toLowerCase().indexOf(filter) >= 0 || String(d.email || '').toLowerCase().indexOf(filter) >= 0;
    });
    var avg100 = parseFloat(c.extra_per_100) || 0;
    var maxPer = Math.max.apply(null, all.map(function (d) { return d.extra_per_100 || 0; }).concat([avg100, 0.1]));

    if (window.VS_STATS_V2_CMP) {
      VS_STATS_V2_CMP.setContext('drvroute', list.map(function (d) {
        return { _id: String(d.email || d.name).toLowerCase(), _label: d.name, orders: d.orders, deviation_pct: d.deviation_pct,
          extra_km: d.extra_km, extra_per_100: d.extra_per_100, saved_km: d.saved_km, off_pct: d.off_pct,
          extra_h: d.extra_h, extra_l: d.extra_l, avg_kmh: d.avg_kmh || 0 };
      }), [
        { key: 'orders', label: $t('sv2.rt.cOrders'), higherIsBetter: true, dec: 0 },
        { key: 'extra_per_100', label: $t('sv2.rt.cPer100'), higherIsBetter: false, dec: 1, unit: 'km' },
        { key: 'deviation_pct', label: $t('sv2.rt.cDevPct'), higherIsBetter: false, dec: 1, unit: '%' },
        { key: 'extra_km', label: $t('sv2.rt.cExtraKm'), higherIsBetter: false, dec: 1, unit: 'km' },
        { key: 'saved_km', label: $t('sv2.rt.cSaved'), higherIsBetter: true, dec: 1, unit: 'km' },
        { key: 'off_pct', label: $t('sv2.rt.cOffPct'), higherIsBetter: false, dec: 1, unit: '%' },
        { key: 'extra_h', label: $t('sv2.rt.cExtraH'), higherIsBetter: false, dec: 1, unit: 'h' },
        { key: 'extra_l', label: $t('sv2.rt.cExtraL'), higherIsBetter: false, dec: 0, unit: 'L' },
      ]);
    }

    var kpi = '<div class="sv2-kpi-grid">'
      + sv2Kpi('🛣️ ' + $t('sv2.rt.kExtraKm'), fnum(c.extra_km, 0) + ' <span style="font-size:12px;">km</span>',
          $t('sv2.rt.kExtraKmSub', { n: fnum(c.extra_per_100, 1) }), '#f59e0b')
      + sv2Kpi('⏱ ' + $t('sv2.rt.kExtraH'), hrs(c.extra_h), $t('sv2.rt.kExtraHSub'), '#ef4444')
      + sv2Kpi('⛽ ' + $t('sv2.rt.kExtraL'), fnum(c.extra_l, 0) + ' <span style="font-size:12px;">L</span>', $t('sv2.rt.kExtraLSub'), '#8b5cf6')
      + sv2Kpi('📊 ' + $t('sv2.rt.kDevRate'), fnum(c.deviation_pct, 1) + '%',
          $t('sv2.rt.kDevRateSub', { d: fnum(c.deviation, 0), n: fnum(c.orders, 0) }), '#3b82f6')
      + sv2Kpi('💚 ' + $t('sv2.rt.kSaved'), fnum(c.saved_km, 0) + ' <span style="font-size:12px;">km</span>', '', '#22c55e')
      + '</div>';

    var aw = _route.awards, awHtml = '';
    if (aw) {
      var chip = function (ico, lbl, val) {
        return val ? '<div class="sv2-rt-award"><span class="sv2-rt-aw-ico">' + ico + '</span><div><div class="sv2-rt-aw-lbl">'
          + $esc(lbl) + '</div><div class="sv2-rt-aw-val">' + $esc(val) + '</div></div></div>' : '';
      };
      awHtml = '<div class="sv2-rt-awards">'
        + chip('🏆', $t('sv2.rt.awBest'), aw.best)
        + chip('🎯', $t('sv2.rt.awOnRoute'), aw.least_off)
        + chip('💚', $t('sv2.rt.awSaved'), aw.most_saved)
        + chip('✨', $t('sv2.rt.awClean'), (aw.clean || []).slice(0, 4).join(', ') + ((aw.clean || []).length > 4 ? ' +' + (aw.clean.length - 4) : ''))
        + '</div>';
    }

    var rows = list.map(function (d) {
      var id = String(d.email || d.name).toLowerCase();
      var chk = window.VS_STATS_V2_CMP ? VS_STATS_V2_CMP.chkHtml('drvroute', id) : '';
      var delta = Math.round(((d.extra_per_100 || 0) - avg100) * 10) / 10;
      var w = Math.round((d.extra_per_100 || 0) / maxPer * 100);
      var barCol = d.rank == null ? '#94a3b8' : (delta <= 0 ? '#16a34a' : '#d97706');
      var mapBtn = (window.RouteDevMap && d.email)
        ? '<button class="btn ghost" style="padding:4px 8px;" title="' + $esc($t('sv2.rt.map')) + '" onclick="event.stopPropagation();RouteDevMap.open({from:\'' + $esc(_route.from) + '\',to:\'' + $esc(_route.to) + '\',sofer_email:\'' + $esc(d.email).replace(/'/g, '&#39;') + '\'})">🗺️</button>' : '';
      return '<tr' + (d.rank == null ? ' style="opacity:.7;"' : '') + '>'
        + '<td onclick="event.stopPropagation()" style="text-align:center;">' + chk + '</td>'
        + '<td style="text-align:center;font-size:16px;font-weight:800;">' + medal(d.rank) + '</td>'
        + '<td>' + avatar(d.name) + '<span style="margin-left:8px;font-weight:600;">' + $esc(d.name) + '</span>'
        +   (d.rank == null ? '<div class="text-muted" style="font-size:11px;">' + $esc($t('sv2.rt.fewData', { n: _route.min_orders })) + '</div>' : '') + '</td>'
        + '<td style="text-align:right;">' + fnum(d.orders, 0) + '</td>'
        + '<td style="text-align:right;">' + fnum(d.deviation, 0) + ' <span class="text-muted" style="font-size:11px;">(' + fnum(d.deviation_pct, 0) + '%)</span></td>'
        + '<td style="text-align:right;">' + fnum(d.planned_km, 0) + ' / ' + fnum(d.actual_km, 0) + '</td>'
        + '<td style="text-align:right;font-weight:700;">' + fnum(d.extra_km, 1) + '</td>'
        + '<td style="min-width:130px;"><div style="display:flex;align-items:center;gap:6px;"><div style="flex:1;height:8px;border-radius:4px;background:rgba(148,163,184,.25);overflow:hidden;">'
        +   '<div style="height:100%;width:' + w + '%;background:' + barCol + ';"></div></div><b style="font-size:12px;min-width:34px;text-align:right;">' + fnum(d.extra_per_100, 1) + '</b></div>'
        +   (d.rank != null ? '<div class="' + (delta <= 0 ? 'sv2-rt-good' : 'sv2-rt-bad') + '" style="font-size:11px;font-weight:600;">' + (delta > 0 ? '+' : '') + fnum(delta, 1) + ' ' + $esc($t('sv2.rt.vsAvg')) + '</div>' : '') + '</td>'
        + '<td style="text-align:right;">' + fnum(d.saved_km, 1) + '</td>'
        + '<td style="text-align:right;">' + fnum(d.off_pct, 1) + '%</td>'
        + '<td style="text-align:right;">' + (d.extra_h_est ? '≈ ' : '') + hrs(d.extra_h) + '</td>'
        + '<td style="text-align:right;">' + fnum(d.extra_l, 0) + '</td>'
        + '<td style="text-align:right;">' + (d.avg_kmh != null ? fnum(d.avg_kmh, 0) : '—') + '</td>'
        + '<td>' + mapBtn + '</td></tr>';
    }).join('');

    var exportBtn = window.VS_STATS_V2_EXPORT ? VS_STATS_V2_EXPORT.button({
      data: all.map(function (d) {
        return { loc: d.rank || '', nume: d.name, curse: d.orders, abateri: d.deviation, abateri_pct: d.deviation_pct,
          km_plan: d.planned_km, km_real: d.actual_km, km_extra: d.extra_km, km_extra_100: d.extra_per_100,
          km_economisiti: d.saved_km, in_afara_pct: d.off_pct, ore_extra: d.extra_h, litri_extra: d.extra_l, viteza: d.avg_kmh };
      }),
      columns: [
        { key: 'loc', label: 'Loc' }, { key: 'nume', label: 'Șofer' }, { key: 'curse', label: 'Curse verificate' },
        { key: 'abateri', label: 'Curse cu abatere' }, { key: 'abateri_pct', label: 'Abateri %' },
        { key: 'km_plan', label: 'Km planificat' }, { key: 'km_real', label: 'Km GPS' }, { key: 'km_extra', label: 'Km în plus' },
        { key: 'km_extra_100', label: 'Km în plus / 100 km' }, { key: 'km_economisiti', label: 'Km economisiți' },
        { key: 'in_afara_pct', label: 'În afara traseului %' }, { key: 'ore_extra', label: 'Ore în plus' },
        { key: 'litri_extra', label: 'Litri în plus (estimat)' }, { key: 'viteza', label: 'Viteză medie' },
      ],
      filename: 'clasament-trasee-' + new Date().toISOString().slice(0, 10) + '.csv',
    }) : '';

    return kpi + awHtml + searchBox($t('sv2.pp.searchDrivers'))
      + '<div class="sv2-panel">'
      +   '<div class="sv2-panel-head"><div class="sv2-panel-title">🏁 ' + $esc($t('sv2.rt.pTitle')) + '</div>'
      +     '<div style="display:flex;gap:8px;">' + exportBtn + '</div></div>'
      +   '<div class="text-muted" style="font-size:12px;margin:-4px 0 8px;">' + $esc($t('sv2.rt.hint', { n: _route.min_orders })) + '</div>'
      +   '<div style="overflow-x:auto;"><table class="table"><thead><tr>'
      +     '<th style="width:32px;text-align:center;">✓</th>'
      +     '<th style="text-align:center;">' + $t('sv2.rt.cRank') + '</th>'
      +     '<th>' + $t('sv2.pp.cDriver') + '</th>'
      +     '<th style="text-align:right;">' + $t('sv2.rt.cOrders') + '</th>'
      +     '<th style="text-align:right;">' + $t('sv2.rt.cDev') + '</th>'
      +     '<th style="text-align:right;">' + $t('sv2.rt.cPlanReal') + '</th>'
      +     '<th style="text-align:right;">' + $t('sv2.rt.cExtraKm') + '</th>'
      +     '<th>' + $t('sv2.rt.cPer100') + '</th>'
      +     '<th style="text-align:right;">' + $t('sv2.rt.cSaved') + '</th>'
      +     '<th style="text-align:right;">' + $t('sv2.rt.cOffPct') + '</th>'
      +     '<th style="text-align:right;">' + $t('sv2.rt.cExtraH') + '</th>'
      +     '<th style="text-align:right;">' + $t('sv2.rt.cExtraL') + '</th>'
      +     '<th style="text-align:right;">' + $t('sv2.rt.cSpeed') + '</th>'
      +     '<th></th>'
      +   '</tr></thead><tbody>' + rows + '</tbody></table></div>'
      +   '<div class="text-muted" style="font-size:11.5px;margin-top:8px;">' + $esc($t('sv2.rt.foot')) + '</div>'
      + '</div>';
  }

  // ── 2. Ügyfelek ────────────────────────────────────────
  function renderClients(d) {
    if (!d.cli.ok) return '<div class="sv2-empty">' + $esc(d.cli.err || $t('common.error')) + '</div>';
    var ug = d.cli.ugyfelek || [];
    var finance = !!d.cli.finance;

    var filter = _searchFilter.toLowerCase();
    var filteredCli = ug.filter(function (c) {
      if (!filter) return true;
      return String(c.ugyfel || '').toLowerCase().indexOf(filter) >= 0
        || String(c.cui_cif || '').toLowerCase().indexOf(filter) >= 0;
    });

    // Compare context
    if (window.VS_STATS_V2_CMP) {
      var cliRows = filteredCli.map(function (c) {
        return {
          _id: String(c.client_id || c.id || c.ugyfel),
          _label: c.ugyfel || '?',
          fuvarok: c.fuvarok, lezart: c.lezart, km: c.km, bevetel: c.bevetel,
          kintlevo: c.kintlevo || 0, atlag_fiz: c.atlag_fizetesi_nap || 0,
        };
      });
      var cliMetrics = [
        { key: 'fuvarok', label: $t('sv2.pp.cOrders'), higherIsBetter: true, dec: 0 },
        { key: 'lezart', label: $t('st.cClosed'), higherIsBetter: true, dec: 0 },
        { key: 'km', label: 'Km', higherIsBetter: true, dec: 0 },
        { key: 'bevetel', label: $t('sv2.pp.cRev'), higherIsBetter: true, dec: 0, unit: 'EUR' },
      ];
      if (finance) {
        cliMetrics.push({ key: 'kintlevo', label: $t('sv2.pp.cOutstanding'), higherIsBetter: false, dec: 0, unit: 'EUR' });
        cliMetrics.push({ key: 'atlag_fiz', label: $t('sv2.pp.cAvgPay'), higherIsBetter: false, dec: 0, unit: $t('sv2.fl.days') });
      }
      VS_STATS_V2_CMP.setContext('clients', cliRows, cliMetrics);
    }

    var rows = filteredCli.map(function (c) {
      var cid = String(c.client_id || c.id || c.ugyfel);
      var chk = window.VS_STATS_V2_CMP ? VS_STATS_V2_CMP.chkHtml('clients', cid) : '';
      var clickAttr = c.client_id ? ' class="sv2-click-row" onclick="VS_STATS_V2_PP._openClient(' + parseInt(c.client_id, 10) + ')"' : '';
      return '<tr' + clickAttr + '>'
        + '<td onclick="event.stopPropagation()" style="text-align:center;">' + chk + '</td>'
        + '<td>' + avatar(c.ugyfel) + '<span style="margin-left:8px;font-weight:600;">' + $esc(c.ugyfel || '?') + '</span>'
        +   (c.cui_cif ? ' <span class="text-muted" style="font-size:11px;">' + $esc(c.cui_cif) + '</span>' : '') + '</td>'
        + '<td style="text-align:right;">' + fnum(c.fuvarok, 0) + '</td>'
        + '<td style="text-align:right;">' + fnum(c.lezart, 0) + '</td>'
        + '<td style="text-align:right;">' + fnum(c.km, 0) + '</td>'
        + '<td style="text-align:right;font-weight:700;">' + fnum(c.bevetel, 0) + '</td>'
        + (finance ? '<td style="text-align:right;color:var(--sv2-danger);">' + (c.kintlevo != null ? fnum(c.kintlevo, 0) : '—') + '</td>' : '')
        + (finance ? '<td style="text-align:right;">' + (c.atlag_fizetesi_nap != null ? fnum(c.atlag_fizetesi_nap, 0) + ' ' + $t('sv2.fl.days') : '—') + '</td>' : '')
        + '</tr>';
    }).join('');
    var colCount = finance ? 8 : 6;
    if (!rows) rows = '<tr><td colspan="' + colCount + '" class="text-muted" style="text-align:center;padding:14px;">' + $t('sv2.ov.noData') + '</td></tr>';

    var kpiHtml = ''
      + '<div class="sv2-kpi-grid">'
      +   sv2Kpi('🏢 ' + $t('sv2.pp.kClients'), fnum(ug.length, 0), '', '#3b82f6')
      +   sv2Kpi('💶 ' + $t('sv2.pp.kRev'),
              fnum(ug.reduce(function (s, x) { return s + (parseFloat(x.bevetel) || 0); }, 0), 0)
              + ' <span style="font-size:12px;">EUR</span>', '', '#22c55e')
      +   (finance ? sv2Kpi('⏳ ' + $t('sv2.pp.kOutstanding'),
              fnum(ug.reduce(function (s, x) { return s + (parseFloat(x.kintlevo) || 0); }, 0), 0)
              + ' <span style="font-size:12px;">EUR</span>', '', '#ef4444') : '')
      + '</div>';

    return kpiHtml + searchBox($t('sv2.pp.searchClients'))
      + '<div class="sv2-panel">'
      +   '<div class="sv2-panel-head"><div class="sv2-panel-title">🏢 ' + $t('sv2.pp.pClients') + '</div></div>'
      +   '<div style="overflow-x:auto;"><table class="table">'
      +     '<thead><tr>'
      +       '<th style="width:32px;text-align:center;">✓</th>'
      +       '<th>' + $t('sv2.pp.cClient') + '</th>'
      +       '<th style="text-align:right;">' + $t('sv2.pp.cOrders') + '</th>'
      +       '<th style="text-align:right;">' + $t('st.cClosed') + '</th>'
      +       '<th style="text-align:right;">Km</th>'
      +       '<th style="text-align:right;">' + $t('sv2.pp.cRev') + '</th>'
      +       (finance ? '<th style="text-align:right;">' + $t('sv2.pp.cOutstanding') + '</th>' : '')
      +       (finance ? '<th style="text-align:right;">' + $t('sv2.pp.cAvgPay') + '</th>' : '')
      +     '</tr></thead>'
      +     '<tbody>' + rows + '</tbody></table></div>'
      + '</div>';
  }

  // ── 3. Alvállalkozók ──────────────────────────────────
  function renderCarriers(d) {
    // Az orders.carrier_id-hez a kliens-oldalról nincs dedikált stat handler;
    // egyelőre a Statisztika áttekintés + Pénzügy AP fedi. Rövidebb placeholder:
    return '<div class="sv2-panel" style="padding:24px;text-align:center;">'
      + '<div style="font-size:32px;margin-bottom:8px;">🚚</div>'
      + '<div class="text-primary" style="font-weight:700;margin-bottom:6px;">' + $t('sv2.pp.carrierTitle') + '</div>'
      + '<div class="text-muted" style="font-size:13px;">' + $t('sv2.pp.carrierHint') + '</div>'
      + '<div style="margin-top:16px;">'
      +   '<button class="btn ghost" onclick="VS_STATS_V2._go(\'finance\')">' + $t('sv2.pp.gotoAp') + ' →</button>'
      + '</div>'
      + '</div>';
  }

  function sv2Kpi(label, value, sub, color) {
    return '<div class="sv2-kpi" style="--kpi-ac:' + color + '">'
      + '<div class="sv2-kpi-lbl">' + $esc(label) + '</div>'
      + '<div class="sv2-kpi-val">' + value + '</div>'
      + (sub ? '<div class="sv2-kpi-row"><div class="sv2-kpi-sub">' + $esc(sub) + '</div></div>' : '')
      + '</div>';
  }

  window.VS_STATS_V2_PP = {
    _sub: function (name) {
      _subTab = name;
      _searchFilter = '';
      var box = document.getElementById('sv2Body'); if (!box) return;
      renderInto(box);
    },
    _search: function (v) {
      _searchFilter = v || '';
      var box = document.getElementById('sv2Body'); if (!box) return;
      VS_STATS_V2.keepFocus(function () { renderInto(box); });
    },
    _openDriver: function (email) {
      if (window.VS_STATS_V2_DETAIL) VS_STATS_V2_DETAIL.open('driver', { email: email });
    },
    _openClient: function (id) {
      if (window.VS_STATS_V2_DETAIL) VS_STATS_V2_DETAIL.open('client', { id: id });
    },
  };

  VS_STATS_V2.registerTab('people', {
    label: $t('sv2.tab.people'),
    render: render,
  });
})();
