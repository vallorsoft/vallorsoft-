// ============================================================
//  VallorSoft — handlers/orderEta.js
//  🛞 Fuvar ETA (várható érkezés a fel-/lerakóhoz) — Admin/Manager.
//   - getOrderEtaList: a cég tárolt becslései (a fuvarlista kormány-ikonjaihoz)
//   - getOrderEta:     egy fuvar becslése (buborék)
//   - refreshOrderEta: kézi frissítés (fuvaronként legfeljebb 2 percenként)
//  Csak HERE-kulcsos cégnél ad eredményt (`here:false` → a kliens nem mutat ikont).
// ============================================================
const pool = require('../db');
const { featureEnabled } = require('../lib/featureEnabled');
const eta = require('../lib/orderEta');

const isAM = (req) => !!(req.session && req.session.user && ['Admin', 'Manager'].includes(req.session.user.pozicio));

async function _gate(cid) {
  if (!(await featureEnabled(cid, 'order-eta'))) return 'feature_off';
  try { await require('../lib/routeEstimate').requireHere(cid); } catch (_) { return 'no_here'; }
  return null;
}
const pub = (r) => r && {
  order_id: r.order_id, ok: r.ok, status: r.status, err: r.err, items: r.items || [], summary: r.summary || {},
  gps_at: r.gps_at, computed_at: r.computed_at, manual_at: r.manual_at,
};

const handlers = {};

handlers.getOrderEtaList = async function (req, res) {
  try {
    if (!isAM(req)) return res.json({ result: { ok: false, err: 'Acces interzis.' } });
    const cid = req.session.user.company_id;
    const g = await _gate(cid);
    if (g) return res.json({ result: { ok: true, here: false, reason: g, etas: {} } });
    let rows = [];
    try {
      rows = (await pool.query(
        `SELECT e.* FROM order_eta e JOIN orders o ON o.id=e.order_id AND o.company_id=e.company_id
          WHERE e.company_id=$1 AND o.status IN ('Alocat','In Curs')`, [cid])).rows;
    } catch (e) { if (!(e && e.code === '42P01')) throw e; }
    const etas = {};
    for (const r of rows) etas[r.order_id] = pub(r);
    return res.json({ result: { ok: true, here: true, etas } });
  } catch (e) {
    console.error('getOrderEtaList hiba:', e.message);
    return res.json({ result: { ok: false, err: 'Eroare de server' } });
  }
};

handlers.getOrderEta = async function (req, res, args) {
  try {
    if (!isAM(req)) return res.json({ result: { ok: false, err: 'Acces interzis.' } });
    const cid = req.session.user.company_id;
    const id = String((args && args[0] && args[0].orderId) || '').slice(0, 20);
    if (!id) return res.json({ result: { ok: false, err: 'Cursă lipsă.' } });
    const g = await _gate(cid);
    if (g) return res.json({ result: { ok: true, here: false, reason: g } });
    const r = await pool.query('SELECT * FROM order_eta WHERE order_id=$1 AND company_id=$2', [id, cid]);
    return res.json({ result: { ok: true, here: true, eta: pub(r.rows[0]) || null } });
  } catch (e) {
    console.error('getOrderEta hiba:', e.message);
    return res.json({ result: { ok: false, err: 'Eroare de server' } });
  }
};

handlers.refreshOrderEta = async function (req, res, args) {
  try {
    if (!isAM(req)) return res.json({ result: { ok: false, err: 'Acces interzis.' } });
    const cid = req.session.user.company_id;
    const id = String((args && args[0] && args[0].orderId) || '').slice(0, 20);
    if (!id) return res.json({ result: { ok: false, err: 'Cursă lipsă.' } });
    const g = await _gate(cid);
    if (g) return res.json({ result: { ok: false, here: false, reason: g, err: 'ETA disponibil doar cu cheia HERE.' } });
    const own = await pool.query('SELECT 1 FROM orders WHERE id=$1 AND company_id=$2', [id, cid]);
    if (!own.rows.length) return res.json({ result: { ok: false, err: 'Cursa nu a fost găsită.' } });
    const prev = await pool.query('SELECT manual_at FROM order_eta WHERE order_id=$1 AND company_id=$2', [id, cid]);
    const m = prev.rows[0] && prev.rows[0].manual_at;
    if (m && Date.now() - new Date(m).getTime() < eta.MANUAL_MIN_SEC * 1000) {
      return res.json({ result: { ok: false, err: 'Ai actualizat recent — încearcă din nou peste 2 minute.', throttled: true } });
    }
    await eta.computeForOrder(cid, id, { manual: true });
    const r = await pool.query('SELECT * FROM order_eta WHERE order_id=$1 AND company_id=$2', [id, cid]);
    return res.json({ result: { ok: true, here: true, eta: pub(r.rows[0]) || null } });
  } catch (e) {
    console.error('refreshOrderEta hiba:', e.message);
    return res.json({ result: { ok: false, err: 'Eroare de server' } });
  }
};

module.exports = handlers;
