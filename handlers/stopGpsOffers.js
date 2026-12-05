// ============================================================
//  handlers/stopGpsOffers.js — A GPS-naplóból felajánlott érkezés /
//  felrakás / lerakás a SOFŐR felületén (lib/stopGpsOffers).
//    getMyGpsStopOffers   — a sofőr aktív fuvarjainak ajánlatai (élőben számolva);
//                           { manual:true } = a felső sáv 🛰️ ikonja: friss GPS-pontok
//                           letöltése + a hiányzó címek kivárt geokódolása (fojtva)
//    confirmGpsStopOffer  — elfogadás (opcionálisan javított idővel) → úgy rögzül,
//                           mintha a sofőr megnyomta volna a gombot
//    dismissGpsStopOffer  — „Nem így volt" → ez a látogatás többé nem jön fel
//  CSAK Sofőr, csak a SAJÁT fuvarja (LOWER(email_sofer)), company_id-szűrt,
//  paraméteres SQL, audit minden íráson.
// ============================================================
const pool = require('../db');
const audit = require('../lib/audit');
const offers = require('../lib/stopGpsOffers');
const { createSlidingWindowLimiter } = require('../lib/slidingWindow');

const handlers = {};
const MAX_BACK_MS = 30 * 24 * 3600 * 1000;
const MAX_FUTURE_MS = 2 * 60 * 1000;
// kézi keresés (🛰️ ikon): sofőrönként legfeljebb 6 / 10 perc (friss GPS-letöltést indít)
const manualLimiter = createSlidingWindowLimiter({ windowMs: 10 * 60 * 1000, max: 6 });

const _isSofer = (u) => u && u.pozicio === 'Sofer';
const _err = (res, err) => res.json({ result: { ok: false, err } });

// ISO → ISO (érvényes, nem jövőbeli, max. 30 nap); hiányzó → null; hibás → undefined
function _parseTs(v) {
  if (v == null || v === '') return null;
  const t = Date.parse(String(v));
  if (!isFinite(t)) return undefined;
  const now = Date.now();
  if (t > now + MAX_FUTURE_MS || t < now - MAX_BACK_MS) return undefined;
  return new Date(t).toISOString();
}

// A sofőr saját, aktív fuvarjának állomása
async function _ownStop(u, stopId) {
  const n = parseInt(stopId, 10);
  if (!isFinite(n) || n <= 0) return null;
  const { rows } = await pool.query(
    `SELECT s.id, s.order_id, s.kind, s.stop_index, s.arrived_at, s.done_at,
            o.status, o.client, o.fuvar_no
       FROM order_stops s
       JOIN orders o ON o.id = s.order_id AND o.company_id = s.company_id
      WHERE s.id = $1 AND s.company_id = $2 AND LOWER(o.email_sofer) = LOWER($3)
        AND o.status IN ('Alocat','In Curs')`, [n, u.company_id, u.email]);
  return rows[0] || null;
}

handlers.getMyGpsStopOffers = async function (req, res, args) {
  try {
    const u = req.session && req.session.user;
    if (!_isSofer(u)) return _err(res, 'Acces interzis');
    const manual = !!(args && args[0] && args[0].manual === true);
    if (manual) {
      const lim = manualLimiter.check(u.company_id + '|' + String(u.email || '').toLowerCase());
      if (!lim.ok) return _err(res, 'Prea multe căutări. Încearcă din nou peste ' + lim.retryAfterSec + ' s.');
    }
    const enabled = await offers.isEnabled(u.company_id);
    let items = [];
    if (enabled) {
      try { items = await offers.offersForDriver(u, Date.now(), manual ? { fresh: true, waitGeo: true } : {}); }
      catch (e) {
        if (e && (e.code === '42703' || e.code === '42P01')) items = [];   // migráció még nem futott
        else throw e;
      }
    }
    return res.json({ result: { ok: true, enabled, items } });
  } catch (err) {
    console.error('getMyGpsStopOffers hiba:', err.message);
    return _err(res, 'Eroare de server');
  }
};

handlers.confirmGpsStopOffer = async function (req, res, args) {
  try {
    const u = req.session && req.session.user;
    if (!_isSofer(u)) return _err(res, 'Acces interzis');
    const a = (args && args[0]) || {};
    const s = await _ownStop(u, a.stop_id);
    if (!s) return _err(res, 'Etapa nu a fost găsită');
    const arr = _parseTs(a.arrive_at), done = _parseTs(a.done_at);
    if (arr === undefined || done === undefined) return _err(res, 'Oră invalidă');
    // csak az üres mezőt töltjük: a sofőr saját gombnyomását nem írjuk felül
    const setArr = !s.arrived_at && arr ? arr : null;
    const setDone = !s.done_at && done ? done : null;
    if (!setArr && !setDone) return _err(res, 'Etapa este deja marcată');
    const arrEff = setArr || (s.arrived_at ? new Date(s.arrived_at).toISOString() : null);
    if (setDone && !arrEff) return _err(res, 'Lipsește ora sosirii');
    if (setDone && Date.parse(setDone) < Date.parse(arrEff)) return _err(res, 'Ora de terminare nu poate fi înainte de sosire');
    // sorrend, mint a sofőr gombjánál: felrakó előtt nincs lerakás (a GPS-tipp sem ugorhat át állomást)
    const all = (await pool.query(
      `SELECT id, kind, seq_index, stop_index, arrived_at, done_at FROM order_stops
        WHERE order_id = $1 AND company_id = $2
        ORDER BY COALESCE(seq_index, 999999), (kind='pickup') DESC, stop_index`, [s.order_id, u.company_id])).rows;
    const idx = all.findIndex((x) => String(x.id) === String(s.id));
    if (idx > 0 && !offers.stopEligible(all, idx)) return _err(res, 'Confirmă mai întâi etapele anterioare (încărcarea).');
    const prev = idx > 0 ? offers.prevDoneSec(all, idx) : null;
    const first = Date.parse(setArr || setDone);
    if (prev != null && isFinite(first) && first < (prev - 5 * 60) * 1000) return _err(res, 'Ora nu poate fi înainte de etapa anterioară');
    // a GPS-idő csak akkor „megerősített GPS-idő", ha a sofőr nem írta át
    const fromGps = a.edited !== true;
    const r = await pool.query(
      `UPDATE order_stops SET arrived_at = COALESCE(arrived_at, $3::timestamptz),
              done_at = COALESCE(done_at, $4::timestamptz),
              gps_confirmed_at = CASE WHEN $5 THEN NOW() ELSE gps_confirmed_at END,
              updated_at = NOW()
        WHERE id = $1 AND company_id = $2`,
      [s.id, u.company_id, setArr, setDone, fromGps]);
    if (!r.rowCount) return _err(res, 'Etapa nu a fost găsită');

    // státusz-léptetés, mint a gombnyomásnál (routes/ordersRest.js _applyStopEvent)
    let newStatus = null;
    if (setArr && s.kind === 'pickup' && s.status === 'Alocat') newStatus = 'In Curs';
    if (setDone && s.kind === 'delivery') {
      const open = await pool.query(
        `SELECT 1 FROM order_stops WHERE order_id=$1 AND company_id=$2 AND kind='delivery' AND done_at IS NULL LIMIT 1`,
        [s.order_id, u.company_id]);
      if (!open.rowCount) newStatus = 'Finalizat';
    }
    if (newStatus) {
      await pool.query(`UPDATE orders SET status=$3, updated_at=NOW() WHERE id=$1 AND company_id=$2 AND status IN ('Alocat','In Curs')`,
        [s.order_id, u.company_id, newStatus]);
    }
    audit.fromReq(req, 'order.stop_gps_offer.confirm', 'order_stop', String(s.id),
      { order: s.order_id, arrived_at: setArr, done_at: setDone, edited: !fromGps, status: newStatus });
    try {
      const { sendPushToRole } = require('../services/push');
      const kindRo = s.kind === 'pickup' ? 'încărcare' : 'descărcare';
      const what = setDone ? (s.kind === 'pickup' ? 'a încărcat' : 'a descărcat') : 'a sosit la ' + kindRo;
      await sendPushToRole(u.company_id, ['Manager', 'Admin'], {
        title: '🛰️ ' + what + (fromGps ? ' (confirmat din GPS)' : ' (oră introdusă de șofer)'),
        body: (u.nume || u.email) + ' — ' + (s.fuvar_no || s.client || ('#' + s.order_id)) + ' (' + (Number(s.stop_index) + 1) + ')',
        icon: '/icon192.png', badge: '/icon192.png', tag: 'order-gps-offer-' + s.id, url: '/manager',
      });
    } catch (_) { /* best-effort */ }
    return res.json({ result: { ok: true, status: newStatus } });
  } catch (err) {
    console.error('confirmGpsStopOffer hiba:', err.message);
    return _err(res, 'Eroare de server');
  }
};

handlers.dismissGpsStopOffer = async function (req, res, args) {
  try {
    const u = req.session && req.session.user;
    if (!_isSofer(u)) return _err(res, 'Acces interzis');
    const a = (args && args[0]) || {};
    const ev = ['arrive', 'done', 'both'].includes(a.event) ? a.event : null;
    const from = parseInt(a.visit_from, 10);
    if (!ev || !isFinite(from) || from <= 0) return _err(res, 'Parametri invalizi');
    const s = await _ownStop(u, a.stop_id);
    if (!s) return _err(res, 'Etapa nu a fost găsită');
    await pool.query(
      `INSERT INTO stop_gps_offer_dismiss (company_id, stop_id, event, visit_from, dismissed_by)
       VALUES ($1,$2,$3,to_timestamp($4),$5) ON CONFLICT DO NOTHING`,
      [u.company_id, s.id, ev, from, String(u.email || '').slice(0, 255)]);
    audit.fromReq(req, 'order.stop_gps_offer.dismiss', 'order_stop', String(s.id), { order: s.order_id, event: ev, visit_from: from });
    return res.json({ result: { ok: true } });
  } catch (err) {
    console.error('dismissGpsStopOffer hiba:', err.message);
    return _err(res, 'Eroare de server');
  }
};

module.exports = handlers;
// teszt-segéd — NEM RPC (nem-enumerable)
Object.defineProperty(module.exports, '_manualLimiter', { value: manualLimiter, enumerable: false });
