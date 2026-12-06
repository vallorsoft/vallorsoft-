// ============================================================
//  handlers/waybillCheck.js — Menetlevél kézi ellenőrzése a GPS-ből
//    waybillManualCheckStart  — indítás (háttérben fut, a válasz azonnal megy)
//    waybillManualCheckStatus — állapot + az utolsó jelentés
//  Az ellenőrzés lépései: lib/waybillManualCheck.js.
//  CSAK Admin/Manager, company_id-szűrt, paraméteres SQL, audit.
//  Funkció-kapcsoló: gps-integracio.
// ============================================================
const pool = require('../db');
const audit = require('../lib/audit');
const { featureEnabled } = require('../lib/featureEnabled');
const mc = require('../lib/waybillManualCheck');

const handlers = {};
const _am = (u) => u && ['Admin', 'Manager'].includes(u.pozicio);
const _running = new Set();   // ezen a gépen futó ellenőrzések (cid|id)

async function _gate(req, res) {
  const u = req.session && req.session.user;
  if (!u) { res.json({ result: { ok: false, err: 'Nu sunteti autentificat' } }); return null; }
  if (!_am(u)) { res.json({ result: { ok: false, err: 'Acces interzis' } }); return null; }
  if (!(await featureEnabled(u.company_id, 'gps-integracio'))) {
    res.json({ result: { ok: false, err: 'Funcția nu este disponibilă în abonamentul firmei.' } }); return null;
  }
  return u;
}

const _id = (args) => String((((args && args[0]) || {}).id) || '').slice(0, 64);

async function _own(cid, id) {
  if (!id) return null;
  return (await pool.query('SELECT id, puncte, manual_check FROM fuvarlevelek WHERE id=$1 AND company_id=$2', [id, cid])).rows[0] || null;
}

// A futás állapota a kliensnek. A „fut", de régóta nem frissült állapot elavult (a gép újraindult).
function _view(row) {
  const mcRow = row.manual_check && typeof row.manual_check === 'object' ? row.manual_check : null;
  const out = { ok: true, state: mcRow, sig_now: mc.puncteSig(row.puncte) };
  if (mcRow && mcRow.status === 'running') {
    const t = Date.parse(mcRow.started_at);
    if (!Number.isFinite(t) || Date.now() - t > mc.STALE_MIN * 60000) out.state = { ...mcRow, status: 'stale' };
  }
  return out;
}

handlers.waybillManualCheckStart = async function (req, res, args) {
  try {
    const u = await _gate(req, res); if (!u) return;
    const cid = u.company_id;
    const id = _id(args);
    const row = await _own(cid, id);
    if (!row) return res.json({ result: { ok: false, err: 'Foaia de parcurs nu a fost găsită' } });
    const key = cid + '|' + id;
    if (_running.has(key)) return res.json({ result: { ok: true, running: true, already: true } });
    if (!(await mc.claim(cid, id, u.email))) {
      const cur = _view(row);
      if (cur.state && cur.state.status === 'running') return res.json({ result: { ok: true, running: true, already: true } });
      return res.json({ result: { ok: false, err: 'Verificarea tocmai a rulat — încearcă din nou peste un minut.' } });
    }
    _running.add(key);
    // háttérben — a válasz azonnal megy (külső GPS-letöltés, felismerés)
    Promise.resolve().then(() => mc.run(cid, id, u.email))
      .catch((e) => console.warn('[WaybillCheck] futás hiba', id, e.message))
      .finally(() => _running.delete(key));
    audit.fromReq(req, 'waybill.manual_check.start', 'fuvarlevel', id, null);
    return res.json({ result: { ok: true, running: true } });
  } catch (err) {
    console.error('waybillManualCheckStart hiba:', err.message);
    return res.json({ result: { ok: false, err: 'Eroare de server' } });
  }
};

handlers.waybillManualCheckStatus = async function (req, res, args) {
  try {
    const u = await _gate(req, res); if (!u) return;
    const row = await _own(u.company_id, _id(args));
    if (!row) return res.json({ result: { ok: false, err: 'Foaia de parcurs nu a fost găsită' } });
    return res.json({ result: _view(row) });
  } catch (err) {
    console.error('waybillManualCheckStatus hiba:', err.message);
    return res.json({ result: { ok: false, err: 'Eroare de server' } });
  }
};

module.exports = handlers;
