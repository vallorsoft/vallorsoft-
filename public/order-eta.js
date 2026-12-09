// ============================================================
//  VallorSoft — public/order-eta.js
//  🛞 Várható érkezés (ETA) a fuvarlistán: kis kormány-ikon a fuvar-szám
//  mellett (zöld = időben, sárga = szoros, piros = késik, szürke = nincs
//  friss adat). Kattintásra buborék: állomásonként várható idő ± tartomány,
//  km, szünetek / éjszakai pihenő, a sofőr tanult adatai, 🔄 kézi frissítés.
//  HERE-kulcs nélkül (vagy kikapcsolt funkciónál) az ikon nem jelenik meg.
// ============================================================
(function () {
  var _etas = {}, _here = null, _loading = false;
  function tt(k, fb) { try { var v = (typeof t === 'function') ? t(k) : k; return v === k ? (fb || k) : v; } catch (_) { return fb || k; } }
  function e(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  var COLORS = { ok: '#15803d', risk: '#b45309', late: '#b91c1c', stale: '#64748b', none: '#2563eb' };
  var WHEEL = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">'
    + '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.2"/><path d="M12 14.2V21M9.9 11.3 3.6 9.8M14.1 11.3l6.3-1.5"/></svg>';

  function fmtTime(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    try {
      return d.toLocaleString(document.documentElement.lang === 'hu' ? 'hu-HU' : 'ro-RO',
        { timeZone: 'Europe/Bucharest', weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    } catch (_) { return d.toISOString().slice(0, 16).replace('T', ' '); }
  }
  function fmtDur(min) {
    min = Math.max(0, Math.round(min || 0));
    var h = Math.floor(min / 60), m = min % 60;
    return h ? (h + 'h ' + (m < 10 ? '0' : '') + m + 'm') : (m + 'm');
  }
  function statusLabel(s) { return tt('eta.st.' + (s || 'none')); }

  function paint() {
    document.querySelectorAll('[data-eta-ind]').forEach(function (el) {
      if (_here === false) { el.innerHTML = ''; el.style.display = 'none'; return; }
      var id = el.getAttribute('data-eta-ind'), r = _etas[id];
      var st = r ? (r.ok ? r.status : 'stale') : 'stale';
      var next = r && r.ok && r.items && r.items[0];
      var tip = next ? (tt('eta.title') + ': ' + (next.kind === 'pickup' ? tt('eta.toPickup') : tt('eta.toDelivery')) + ' ' + fmtTime(next.eta) + ' ±' + fmtDur(next.unc_min))
        : (r && r.err ? tt('eta.err.' + r.err, tt('eta.noData')) : tt('eta.notYet'));
      el.style.display = '';
      el.innerHTML = '<button type="button" class="vs-eta-btn" style="color:' + (COLORS[st] || COLORS.none) + ';border-color:' + (COLORS[st] || COLORS.none) + '" title="' + e(tip) + '" aria-label="' + e(tip) + '" onclick="event.stopPropagation();OrderEta.open(\'' + e(id) + '\')">' + WHEEL + '</button>';
    });
  }

  function decorate() {
    if (!document.querySelector('[data-eta-ind]')) return;
    if (_loading) { paint(); return; }
    _loading = true;
    gas('getOrderEtaList', []).then(function (r) {
      _loading = false;
      if (!r || !r.ok) { _here = false; paint(); return; }
      _here = !!r.here; _etas = r.etas || {}; paint();
    }).catch(function () { _loading = false; });
  }

  function close() { var m = document.getElementById('etaModal'); if (m) m.remove(); }

  function body(id, r) {
    if (!r) return '<p class="text-muted">' + e(tt('eta.notYet')) + '</p>';
    if (!r.ok) return '<p class="text-muted">' + e(tt('eta.err.' + r.err, tt('eta.noData'))) + '</p>';
    var s = r.summary || {};
    var h = '<div class="eta-sum">'
      + '<span>📍 GPS: ' + e(fmtTime(r.gps_at)) + (s.gps_age_min != null ? ' (' + e(fmtDur(s.gps_age_min)) + ' ' + e(tt('eta.ago')) + ')' : '') + '</span>'
      + '<span>🕑 ' + e(tt('eta.drivenToday')) + ': ' + e(fmtDur(s.drive_today_min)) + ' · ' + e(tt('eta.sinceBreak')) + ': ' + e(fmtDur(s.cont_min)) + '</span>'
      + (s.resting ? '<span>🛏️ ' + e(tt('eta.resting')) + ' → ' + e(fmtTime(s.resume_at)) + '</span>' : '')
      + '</div>';
    (r.items || []).forEach(function (it) {
      var col = COLORS[it.status] || COLORS.none;
      h += '<div class="eta-item" style="border-left-color:' + col + '">'
        + '<div class="eta-item-h"><b>' + (it.kind === 'pickup' ? '⬆️ ' + e(tt('eta.pickup')) : '⬇️ ' + e(tt('eta.delivery'))) + '</b>'
        + '<span class="eta-pill" style="background:' + col + '">' + e(statusLabel(it.status)) + '</span></div>'
        + '<div class="eta-loc">' + e(it.loc || '') + (it.firma ? ' · ' + e(it.firma) : '') + '</div>'
        + '<div class="eta-when">' + (it.arrived ? e(tt('eta.arrived')) + ' ' : '') + e(fmtTime(it.eta)) + ' <span class="text-muted">± ' + e(fmtDur(it.unc_min)) + '</span></div>'
        + '<div class="eta-meta">' + e(it.km) + ' km · ' + e(tt('eta.drive')) + ' ' + e(fmtDur(it.drive_min))
        + (it.planned ? ' · ' + e(tt('eta.planned')) + ' ' + e(it.planned) : '') + '</div>';
      if (it.breaks && it.breaks.length) {
        h += '<div class="eta-meta">' + it.breaks.map(function (b) {
          return (b.kind === 'rest' ? '🛏️ ' + e(tt('eta.rest')) : '☕ ' + e(tt('eta.break'))) + ' ' + e(fmtTime(b.at)) + ' (' + e(fmtDur(b.min)) + ')';
        }).join('<br>') + '</div>';
      }
      if (it.corridor) {
        h += '<div class="eta-meta">🧠 ' + e(tt('eta.corridor').replace('{n}', it.corridor.n).replace('{h}', it.corridor.avg_h)) + '</div>';
      }
      h += '</div>';
    });
    h += '<div class="eta-foot text-muted">'
      + e(tt('eta.profile')) + ': ×' + e(s.factor) + (s.profile_samples ? ' (' + e(s.profile_samples) + ' ' + e(tt('eta.trips')) + ')' : ' (' + e(tt('eta.noProfile')) + ')')
      + ' · ' + e(tt('eta.dayMax')) + ' ' + e(s.day_drive_h) + 'h'
      + '<br>' + e(tt('eta.computed')) + ': ' + e(fmtTime(r.computed_at)) + ' · ' + e(tt('eta.disclaimer')) + '</div>';
    return h;
  }

  function render(id) {
    var m = document.getElementById('etaModal'); if (!m) return;
    m.querySelector('.eta-body').innerHTML = body(id, _etas[id]);
  }

  function open(id) {
    close();
    var m = document.createElement('div');
    m.id = 'etaModal'; m.className = 'modal-back open vs-light-surface';
    m.style.cssText = 'display:flex;position:fixed;inset:0;z-index:9000;align-items:center;justify-content:center;background:rgba(15,23,42,.45);';
    m.innerHTML = '<div class="modal glass eta-modal" role="dialog" aria-modal="true">'
      + '<div class="eta-head"><b>🛞 ' + e(tt('eta.title')) + '</b>'
      + '<span><button type="button" class="btn ghost" id="etaRefresh">🔄 ' + e(tt('eta.refresh')) + '</button> '
      + '<button type="button" class="btn ghost" onclick="OrderEta.close()" aria-label="X">✕</button></span></div>'
      + '<div class="eta-body"></div></div>';
    m.addEventListener('click', function (ev) { if (ev.target === m) close(); });
    document.body.appendChild(m);
    render(id);
    gas('getOrderEta', [{ orderId: id }]).then(function (r) {
      if (r && r.ok && r.here && r.eta) { _etas[id] = r.eta; render(id); paint(); }
    }).catch(function () {});
    document.getElementById('etaRefresh').onclick = function () {
      var b = this; b.disabled = true; b.textContent = '⏳ ' + tt('eta.refreshing');
      gas('refreshOrderEta', [{ orderId: id }]).then(function (r) {
        b.disabled = false; b.textContent = '🔄 ' + tt('eta.refresh');
        if (r && r.ok && r.eta) { _etas[id] = r.eta; render(id); paint(); }
        else if (typeof toast === 'function') toast((r && r.err) || tt('eta.noData'), 'err');
      }).catch(function () { b.disabled = false; b.textContent = '🔄 ' + tt('eta.refresh'); });
    };
  }

  window.OrderEta = { decorate: decorate, open: open, close: close, _body: body };
})();
