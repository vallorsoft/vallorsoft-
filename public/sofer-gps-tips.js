// ============================================================
//  VallorSoft — Sofőr: a GPS-naplóból felajánlott érkezés / felrakás /
//  lerakás. Belépéskor (és a főoldalra visszatérve) felugrik, ha a
//  rendszer talált olyan állomást, ahol a kamion a GPS szerint állt, de
//  a sofőr nem nyomta meg a gombot. A sofőr elfogadja (úgy rögzül, mint a
//  gombnyomás), javítja az időt, vagy elveti („Nem így volt").
//  Szerver: handlers/stopGpsOffers.js. A „Később" 20 percre elhalasztja.
//  A felső sáv 🛰️ ikonja (scan) kézzel is lefuttatja a keresést: friss GPS-
//  pontokkal, és szól, ha nem talált semmit.
// ============================================================
(function () {
  'use strict';
  var SNOOZE_KEY = 'vs_gps_tips_snooze';
  var SNOOZE_MS = 20 * 60 * 1000;
  var S = { items: [], loading: false, editKey: null, busy: false, scanning: false };

  function _t(k, d) { try { var v = window.t ? window.t(k) : k; return (v && v !== k) ? v : (d || k); } catch (_) { return d || k; } }
  function _e(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function _toast(m, k) { if (typeof window.toast === 'function') window.toast(m, k); }
  function _gas(fn, args) {
    return fetch('/api/execute', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ functionName: fn, arguments: args || [] }) })
      .then(function (r) { return r.json(); }).then(function (d) { return d && d.result; });
  }
  function _dt(v) {
    if (!v) return '—';
    var d = new Date(v); if (isNaN(d.getTime())) return '—';
    return d.toLocaleString(window.I18N && window.I18N.get && window.I18N.get() === 'hu' ? 'hu-HU' : 'ro-RO',
      { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  }
  function _planDay(v) {   // 'YYYY-MM-DD' → rövid nap + dátum (év nélkül), helyi szerint
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || ''));
    if (!m) return '';
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString(window.I18N && window.I18N.get && window.I18N.get() === 'hu' ? 'hu-HU' : 'ro-RO',
      { weekday: 'short', day: '2-digit', month: '2-digit' });
  }
  function _local(v) {   // ISO → datetime-local (helyi idő)
    if (!v) return '';
    var d = new Date(v); if (isNaN(d.getTime())) return '';
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function _toIso(local) { if (!local) return ''; var d = new Date(local); return isNaN(d.getTime()) ? '' : d.toISOString(); }
  function _key(it) { return it.stop_id + '|' + it.event + '|' + it.visit_from; }
  function _modal() { return document.getElementById('gpsTipModal'); }
  function _body() { return document.getElementById('gtBody'); }
  function _isOpen() { var m = _modal(); return !!(m && m.style.display === 'flex'); }
  function _snoozed() {
    try { var v = parseInt(sessionStorage.getItem(SNOOZE_KEY) || '0', 10); return v && Date.now() - v < SNOOZE_MS; } catch (_) { return false; }
  }

  // Az ikon csak akkor látszik, ha a cégnél be van kapcsolva a funkció
  function _btn() { return document.getElementById('gpsScanBtn'); }
  function _setEnabled(r) {
    var b = _btn(); if (!b || !r || !r.ok) return;
    b.style.display = r.enabled === false ? 'none' : '';
  }
  function _open(items) {
    S.items = items;
    S.editKey = null;
    render();
    var m = _modal(); if (m) m.style.display = 'flex';
  }

  function load(force) {
    if (S.loading || S.scanning || _isOpen() || (!force && _snoozed())) return;
    S.loading = true;
    _gas('getMyGpsStopOffers').then(function (r) {
      S.loading = false;
      _setEnabled(r);
      if (!r || !r.ok || !r.items || !r.items.length) return;
      _open(r.items);
    }).catch(function () { S.loading = false; });
  }

  // Kézi keresés a 🛰️ ikonnal: friss GPS-pontok + kivárt geokódolás; a „Később"
  // halasztást figyelmen kívül hagyja, és szól, ha nem talált semmit.
  function scan() {
    if (S.scanning) return;
    S.scanning = true;
    var b = _btn();
    if (b) { b.classList.add('busy'); b.disabled = true; }
    _toast(_t('sof.gt.scanning', 'Caut în GPS…'), 'info');
    var done = function () { S.scanning = false; if (b) { b.classList.remove('busy'); b.disabled = false; } };
    _gas('getMyGpsStopOffers', [{ manual: true }]).then(function (r) {
      done();
      if (!r || !r.ok) return _toast((r && r.err) || 'Eroare', 'err');
      if (r.enabled === false) return _toast(_t('sof.gt.off', 'Funcția nu este activă la firma ta.'), 'err');
      try { sessionStorage.removeItem(SNOOZE_KEY); } catch (_) {}
      if (!r.items || !r.items.length) return _toast(_t('sof.gt.none', 'Nu am găsit nimic nou în GPS.'), 'ok');
      _open(r.items);
    }).catch(function () { done(); _toast('Eroare de rețea', 'err'); });
  }

  function close() { var m = _modal(); if (m) m.style.display = 'none'; }
  function later() {
    try { sessionStorage.setItem(SNOOZE_KEY, String(Date.now())); } catch (_) {}
    close();
  }

  // Kézi időmegadás: a GPS-ben nincs meg, de egy későbbi állomás megtörtént — tehát ez is
  // (a felrakó nem ugorható át). A sofőr beírja az időt; a később csak utána erősíthető meg.
  function _manualHtml(it, head) {
    var pick = it.kind === 'pickup';
    var k = _key(it), sid = String(it.stop_id).replace(/[^0-9]/g, '');
    var onlyDone = it.need === 'done';
    var q = onlyDone
      ? (pick ? _t('sof.gt.qManualDoneLoad', 'Nu apare în GPS — când ai terminat încărcarea?') : _t('sof.gt.qManualDoneUnload', 'Nu apare în GPS — când ai terminat descărcarea?'))
      : (pick ? _t('sof.gt.qManualLoad', 'Nu apare în GPS — când ai ajuns și când ai încărcat?') : _t('sof.gt.qManualUnload', 'Nu apare în GPS — când ai ajuns și când ai descărcat?'));
    var doneLbl = pick ? _t('sof.gt.loaded', 'Ai încărcat') : _t('sof.gt.unloaded', 'Ai descărcat');
    var max = _local(new Date().toISOString());
    return '<div class="gt-item gt-manual">' + head
      + '<div class="gt-q">' + _e(q) + '</div>'
      + '<div class="gt-why">' + _e(_t('sof.gt.manualWhy', 'Etapa următoare a avut loc, deci și aceasta — introdu ora.')) + '</div>'
      + '<div class="gt-edit">'
      + (onlyDone ? '' : '<label>' + _t('sof.gt.arrived', 'Ai ajuns') + '<input type="datetime-local" step="60" max="' + max + '" id="gtMA_' + sid + '"></label>')
      + '<label>' + doneLbl + '<input type="datetime-local" step="60" max="' + max + '" id="gtMD_' + sid + '"></label>'
      + '<div class="gt-btns"><button class="gt-btn ok" onclick="SoferGpsTips.saveManual(\'' + _e(k) + '\')">' + _t('sof.gt.save', '💾 Salvează') + '</button></div>'
      + '</div></div>';
  }

  function _itemHtml(it, blocked) {
    var pick = it.kind === 'pickup';
    var k = _key(it);
    var where = [it.loc, it.firma].filter(Boolean).join(' · ');
    var plan = _planDay(it.planned);
    var planHtml = plan ? '<span class="gt-plan">📅 '
      + _e(pick ? _t('sof.gt.plannedLoad', 'Încărcare planificată') : _t('sof.gt.plannedUnload', 'Descărcare planificată'))
      + ': <b>' + _e(plan) + '</b></span>' : '';
    var doneLbl = pick ? _t('sof.gt.loaded', 'Ai încărcat') : _t('sof.gt.unloaded', 'Ai descărcat');
    var q = it.event === 'arrive' ? _t('sof.gt.qArrive', 'Ești acum aici?')
      : it.event === 'done' ? (pick ? _t('sof.gt.qLoaded', 'Ai terminat încărcarea?') : _t('sof.gt.qUnloaded', 'Ai terminat descărcarea?'))
      : _t('sof.gt.qBoth', 'Ai fost aici?');
    var head = '<div class="gt-head"><span class="gt-kind ' + (pick ? 'pu' : 'de') + '">' + (pick ? _t('sof.gt.pickup', '⬆️ Încărcare') : _t('sof.gt.delivery', '⬇️ Descărcare')) + '</span>'
      + (it.seq ? '<span class="gt-no">#' + _e(it.seq) + '</span>' : '')
      + (it.fuvar_no ? '<span class="gt-no">' + _e(it.fuvar_no) + '</span>' : '') + '</div>'
      + ((where || planHtml) ? '<div class="gt-where">' + (where ? '📍 ' + _e(where) : '') + planHtml + '</div>' : '');
    if (it.event === 'manual') return _manualHtml(it, head);
    var html = '<div class="gt-item' + (blocked ? ' gt-blocked' : '') + '">' + head
      + '<div class="gt-q">' + _e(q) + '</div>';
    if (blocked) {
      if (it.arrive) html += '<div class="gt-line">📍 ' + _t('sof.gt.arrived', 'Ai ajuns') + ': <b>' + _e(_dt(it.arrive)) + '</b></div>';
      if (it.done) html += '<div class="gt-line">' + (pick ? '📦 ' : '✅ ') + doneLbl + ': <b>' + _e(_dt(it.done)) + '</b></div>';
      return html + '<div class="gt-wait">⬆️ ' + _e(_t('sof.gt.blocked', 'Mai întâi completează etapa de mai sus.')) + '</div></div>';
    }
    if (S.editKey === k) {
      html += '<div class="gt-edit">'
        + (it.arrive ? '<label>' + _t('sof.gt.arrived', 'Ai ajuns') + '<input type="datetime-local" step="60" id="gtArr" value="' + _local(it.arrive) + '"></label>' : '')
        + (it.done ? '<label>' + doneLbl + '<input type="datetime-local" step="60" id="gtDone" value="' + _local(it.done) + '"></label>' : '')
        + '<div class="gt-btns"><button class="gt-btn ghost" onclick="SoferGpsTips.cancelEdit()">' + _t('sof.gt.cancel', 'Anulează') + '</button>'
        + '<button class="gt-btn ok" onclick="SoferGpsTips.saveEdit(\'' + _e(k) + '\')">' + _t('sof.gt.save', '💾 Salvează') + '</button></div></div>';
    } else {
      if (it.arrive) html += '<div class="gt-line">📍 ' + _t('sof.gt.arrived', 'Ai ajuns') + ': <b>' + _e(_dt(it.arrive)) + '</b></div>';
      if (it.done) html += '<div class="gt-line">' + (pick ? '📦 ' : '✅ ') + doneLbl + ': <b>' + _e(_dt(it.done)) + '</b></div>';
      html += '<div class="gt-btns">'
        + '<button class="gt-btn ok" onclick="SoferGpsTips.ok(\'' + _e(k) + '\')">' + _t('sof.gt.yes', '✓ Da, corect') + '</button>'
        + '<button class="gt-btn ghost" onclick="SoferGpsTips.edit(\'' + _e(k) + '\')">' + _t('sof.gt.edit', '⏱ Corectez ora') + '</button>'
        + '<button class="gt-btn no" onclick="SoferGpsTips.no(\'' + _e(k) + '\')">' + _t('sof.gt.no', '✕ Nu a fost așa') + '</button>'
        + '</div>';
    }
    return html + '</div>';
  }

  function render() {
    var b = _body(); if (!b) return;
    // egy fuvaron belül a kézi megadásra váró állomás utáni tételek csak utána erősíthetők meg
    var waitFor = {};
    b.innerHTML = '<p class="gt-intro">' + _e(_t('sof.gt.intro', 'Din GPS se pare că ai uitat să apeși butonul. Verifică și confirmă:')) + '</p>'
      + S.items.map(function (it) {
        var o = String(it.order_id);
        var blocked = it.event !== 'manual' && !!waitFor[o];
        if (it.event === 'manual') waitFor[o] = true;
        return _itemHtml(it, blocked);
      }).join('');
  }

  function _find(k) { for (var i = 0; i < S.items.length; i++) if (_key(S.items[i]) === k) return S.items[i]; return null; }

  // Egy döntés után újrakérjük a listát: az elfogadás / elvetés a többi ajánlatot is változtathatja
  function _after(msg) {
    if (msg) _toast(msg, 'ok');
    S.editKey = null;
    _gas('getMyGpsStopOffers').then(function (r) {
      S.items = (r && r.ok && r.items) ? r.items : [];
      if (!S.items.length) return close();
      render();
    }).catch(function () { close(); });
    if (typeof window.loadDashOrders === 'function') { try { window.loadDashOrders(); } catch (_) {} }
  }

  function _confirm(it, arrIso, doneIso, edited) {
    if (S.busy) return;
    S.busy = true;
    _gas('confirmGpsStopOffer', [{ stop_id: it.stop_id, arrive_at: arrIso || null, done_at: doneIso || null, edited: !!edited }])
      .then(function (r) {
        S.busy = false;
        if (!r || !r.ok) return _toast((r && r.err) || 'Eroare', 'err');
        _after(_t('sof.gt.saved', 'Salvat'));
      }).catch(function () { S.busy = false; _toast('Eroare de rețea', 'err'); });
  }

  function ok(k) { var it = _find(k); if (it) _confirm(it, it.arrive, it.done, false); }
  function edit(k) { S.editKey = k; render(); }
  function cancelEdit() { S.editKey = null; render(); }
  function saveEdit(k) {
    var it = _find(k); if (!it) return;
    var a = document.getElementById('gtArr'), d = document.getElementById('gtDone');
    var arr = a ? _toIso(a.value) : null, done = d ? _toIso(d.value) : null;
    if ((a && !arr) || (d && !done)) return _toast(_t('sof.gt.badTime', 'Oră invalidă'), 'err');
    _confirm(it, arr, done, true);
  }
  function saveManual(k) {
    var it = _find(k); if (!it) return;
    var sid = String(it.stop_id).replace(/[^0-9]/g, '');
    var a = document.getElementById('gtMA_' + sid), d = document.getElementById('gtMD_' + sid);
    var arr = a ? _toIso(a.value) : null, done = d ? _toIso(d.value) : null;
    if ((a && !arr) || !done) return _toast(_t('sof.gt.needTimes', 'Completează ora.'), 'err');
    if (arr && Date.parse(done) < Date.parse(arr)) return _toast(_t('sof.gt.badTime', 'Oră invalidă'), 'err');
    _confirm(it, arr, done, true);
  }
  function no(k) {
    var it = _find(k); if (!it || S.busy) return;
    S.busy = true;
    _gas('dismissGpsStopOffer', [{ stop_id: it.stop_id, event: it.event, visit_from: it.visit_from }]).then(function (r) {
      S.busy = false;
      if (!r || !r.ok) return _toast((r && r.err) || 'Eroare', 'err');
      _after(null);
    }).catch(function () { S.busy = false; _toast('Eroare de rețea', 'err'); });
  }

  window.SoferGpsTips = { load: load, scan: scan, close: close, later: later, ok: ok, edit: edit, cancelEdit: cancelEdit, saveEdit: saveEdit, saveManual: saveManual, no: no };
  // A telefonos vissza-gomb (sofer.js _SOF_MODALS) ezt hívja
  window.soferGpsTipsClose = function () {
    if (S.editKey) { S.editKey = null; return render(); }
    later();
  };
})();
