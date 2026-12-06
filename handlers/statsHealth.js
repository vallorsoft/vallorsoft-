// ============================================================
//  VallorSoft — handlers/statsHealth.js
//  Statisztika 2.0 — „Cég helyzete" (egy pillantásra) + valódi
//  időszak-összehasonlítás + statisztikai kereső.
//
//  getStatsHealth({from,to,compare})
//    → a kiválasztott időszak ÉS az összehasonlító időszak (előző időszak
//      ugyanolyan hosszal / előző év ugyanazon szakasza) azonos mutatói,
//      a mai pillanatkép (aktív/kiosztatlan/késő fuvar, kintlévőség),
//      12 havi idősor, és egy 0–100-as egészség-pontszám összetevőkkel
//      (miért annyi) — hogy aki ráné, azonnal tudja, hol tart a cég.
//
//  statsSearch({q,from,to})
//    → sofőr / jármű / ügyfél keresése a statisztikán belül, a találatok
//      mellé az időszakos teljesítményükkel (fuvar, bevétel, km) — a
//      találatra kattintva a meglévő adatlap-modal nyílik.
//
//  Multi-tenant: minden lekérdezés company_id-szűrt, paraméteres SQL.
//  Jog: Admin/Manager; pénzügyi mutatók csak `stats_finance` joggal.
// ============================================================
const pool = require('../db');

const handlers = {};

function _am(req) { return !!(req.session.user && ['Admin', 'Manager'].includes(req.session.user.pozicio)); }
function _deny(res) { return res.json({ result: { ok: false, err: 'Acces interzis' } }); }
function _err(res) { return res.json({ result: { ok: false, err: 'Eroare de server' } }); }

async function _canSeeFinance(req) {
  const me = req.session.user;
  if (!me) return false;
  if (me.pozicio === 'Admin' || me.is_dev) return true;
  if (me.pozicio !== 'Manager') return false;
  const r = await pool.query(
    `SELECT up.enabled FROM user_permissions up
     JOIN users u ON u.id = up.user_id
     WHERE LOWER(u.email) = LOWER($1) AND u.company_id = $2 AND up.perm_key = 'stats_finance'`,
    [me.email, me.company_id]);
  return !!(r.rows.length && r.rows[0].enabled);
}

// Fuvar-ár EUR-ban (a fuvar valutája szerint; RON-os fuvar a cég árfolyamával).
const _FX = (a) => `(CASE WHEN COALESCE(${a}.valuta,'EUR')='RON' THEN 1.0/COALESCE(NULLIF((SELECT cx.eur_ron_rate FROM companies cx WHERE cx.id=${a}.company_id),0),5.0) ELSE 1 END)`;
const PRET_EUR = (a) => `(${a}.pret*${_FX(a)})`;
const PAID_EUR = (a) => `(COALESCE(${a}.paid_amount,0)*${_FX(a)})`;

// Cég-szűrt menetlevél FROM-blokk (company_id horgony + régi email-fallback),
// `eff_date` = a beírt út-dátum — azonos szemantika a statisticsHandlers.js-sel.
const FUV_FROM = `
  FROM (
    SELECT fl.*, COALESCE(fl.erkezes_dt, fl.indulas_dt, fl.data_completare) AS eff_date
    FROM fuvarlevelek fl
    WHERE fl.company_id = $1
       OR LOWER(fl.email_sofer) IN (SELECT LOWER(email) FROM users WHERE company_id = $1)
  ) f
`;

const COST_RON = `
  (SELECT COALESCE(SUM((a->>'suma')::numeric),0) FROM jsonb_array_elements(COALESCE(f.alimentari,'[]'::jsonb)) a)
+ (SELECT COALESCE(SUM((c->>'pret')::numeric),0) FROM jsonb_array_elements(COALESCE(f.achizitii,'[]'::jsonb)) c)`;

// ── Dátum-segédek ───────────────────────────────────────────
// A kliens inkluzív `to` napot küld; a lekérdezés [from, to+1nap) ablakkal fut.
function _parseDay(s) {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(String(s))) return null;
  const d = new Date(String(s) + 'T00:00:00Z');
  return isNaN(d) ? null : d;
}
function _addDays(d, n) { const x = new Date(d); x.setUTCDate(x.getUTCDate() + n); return x; }
function _ymd(d) { return d.toISOString().slice(0, 10); }

// Az aktuális és az összehasonlító ablak ([from, toExcl)).
function periods(args) {
  const a = (args && !Array.isArray(args)) ? args : ((args && args[0]) || {});
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  let from = _parseDay(a.from);
  let to = _parseDay(a.to);
  if (!to) to = today;
  if (!from) { from = new Date(to); from.setUTCMonth(from.getUTCMonth() - 12); from.setUTCDate(1); }
  if (from > to) { const t = from; from = to; to = t; }
  const toExcl = _addDays(to, 1);
  const days = Math.max(1, Math.round((toExcl - from) / 86400000));
  const compare = ['prev_period', 'prev_year', 'none'].includes(a.compare) ? a.compare : 'prev_period';
  let prev = null;
  if (compare === 'prev_period') {
    prev = { from: _addDays(from, -days), toExcl: new Date(from) };
  } else if (compare === 'prev_year') {
    const pf = new Date(from); pf.setUTCFullYear(pf.getUTCFullYear() - 1);
    const pt = new Date(toExcl); pt.setUTCFullYear(pt.getUTCFullYear() - 1);
    prev = { from: pf, toExcl: pt };
  }
  return { cur: { from, toExcl }, prev, compare, days };
}

function _n(x) { const v = parseFloat(x); return Number.isFinite(v) ? v : 0; }
function _r(x, d) { const m = Math.pow(10, d == null ? 2 : d); return Math.round(x * m) / m; }

// ── Egy időszak mutatói ─────────────────────────────────────
async function periodMetrics(cid, from, toExcl, rate, canFin) {
  const P = [cid, from, toExcl];
  const CLOSED = `status='Finalizat' AND finalized_at >= $2 AND finalized_at < $3`;
  const [oR, fR, uR, vR] = await Promise.all([
    pool.query(
      `SELECT COUNT(*) FILTER (WHERE ${CLOSED})::int AS closed,
              COUNT(*) FILTER (WHERE created_at >= $2 AND created_at < $3)::int AS created,
              COUNT(*) FILTER (WHERE status='Anulat' AND created_at >= $2 AND created_at < $3)::int AS cancelled,
              COALESCE(SUM(${PRET_EUR('orders')}) FILTER (WHERE ${CLOSED}),0)::numeric AS revenue,
              COALESCE(SUM(km) FILTER (WHERE ${CLOSED}),0)::numeric AS km,
              COALESCE(SUM(COALESCE(carrier_cost,0)) FILTER (WHERE ${CLOSED}),0)::numeric AS carrier_cost,
              COALESCE(SUM(COALESCE(toll_cost,0)) FILTER (WHERE ${CLOSED}),0)::numeric AS toll_cost,
              COUNT(*) FILTER (WHERE ${CLOSED} AND sofer_type='Extern')::int AS extern_closed,
              COALESCE(SUM(LEAST(${PAID_EUR('orders')}, ${PRET_EUR('orders')})) FILTER (WHERE ${CLOSED}),0)::numeric AS collected,
              COUNT(DISTINCT LOWER(email_sofer)) FILTER (WHERE ${CLOSED} AND COALESCE(email_sofer,'') <> '')::int AS drivers,
              COUNT(DISTINCT client_id) FILTER (WHERE ${CLOSED} AND client_id IS NOT NULL)::int AS clients
         FROM orders WHERE company_id = $1`, P),
    pool.query(
      `SELECT COALESCE(SUM(f.total_pret),0)::numeric AS manual_rev,
              COALESCE(SUM(${COST_RON}),0)::numeric AS cost_ron,
              COALESCE(SUM(f.total_km),0)::numeric AS wb_km,
              COALESCE(SUM(f.motorina_folosit),0)::numeric AS fuel_l,
              COUNT(*)::int AS waybills
       ${FUV_FROM}
       WHERE f.eff_date >= $2 AND f.eff_date < $3`, P),
    // Kihasznált vontatók: amelyiken az időszakban volt (nem törölt) fuvar.
    pool.query(
      `SELECT COUNT(DISTINCT v.id)::int AS used
         FROM vehicles v
         JOIN orders o ON o.company_id = v.company_id
          AND UPPER(REPLACE(COALESCE(o.rendszam_camion,''),' ','')) = UPPER(REPLACE(v.rendszam,' ',''))
        WHERE v.company_id = $1 AND v.tip = 'Vontato' AND v.activ = true
          AND o.status <> 'Anulat'
          AND ( (o.finalized_at >= $2 AND o.finalized_at < $3)
             OR (o.data_incarcare >= $2::date AND o.data_incarcare < $3::date)
             OR (o.data_descarcare >= $2::date AND o.data_descarcare < $3::date) )`, P),
    pool.query(
      `SELECT COUNT(*)::int AS tractors FROM vehicles
        WHERE company_id = $1 AND tip = 'Vontato' AND activ = true`, [cid]),
  ]);
  const o = oR.rows[0] || {};
  const f = fR.rows[0] || {};
  const revenue = _n(o.revenue) + _n(f.manual_rev);
  const costRon = _n(f.cost_ron);
  const directEur = _n(o.carrier_cost) + _n(o.toll_cost);
  const profit = rate ? revenue - costRon / rate - directEur : null;
  const km = _n(o.km);
  const wbKm = _n(f.wb_km);
  const tractors = _n((vR.rows[0] || {}).tractors);
  const used = _n((uR.rows[0] || {}).used);
  const m = {
    revenue: _r(revenue),
    closed: o.closed || 0,
    created: o.created || 0,
    cancelled: o.cancelled || 0,
    cancel_rate: o.created ? _r((o.cancelled / o.created) * 100, 1) : 0,
    km: _r(km, 0),
    rev_per_km: km > 0 ? _r(_n(o.revenue) / km, 2) : null,
    rev_per_order: o.closed ? _r(_n(o.revenue) / o.closed, 0) : null,
    cost_ron: _r(costRon),
    direct_cost_eur: _r(directEur),
    profit: profit == null ? null : _r(profit),
    margin_pct: (profit != null && revenue > 0) ? _r((profit / revenue) * 100, 1) : null,
    consum_l100: wbKm > 0 ? _r((_n(f.fuel_l) / wbKm) * 100, 1) : null,
    waybills: f.waybills || 0,
    drivers: o.drivers || 0,
    clients: o.clients || 0,
    extern_share: o.closed ? _r((o.extern_closed / o.closed) * 100, 1) : 0,
    tractors,
    tractors_used: used,
    utilization: tractors > 0 ? _r(Math.min(100, (used / tractors) * 100), 0) : null,
  };
  if (canFin) {
    m.collected = _r(_n(o.collected));
    m.collect_rate = _n(o.revenue) > 0 ? _r((_n(o.collected) / _n(o.revenue)) * 100, 1) : null;
  }
  return m;
}

// ── Pillanatkép (időszaktól független, „most") ──────────────
async function snapshot(cid, canFin) {
  const r = await pool.query(
    `SELECT COUNT(*) FILTER (WHERE status IN ('Alocat','In Curs'))::int AS active,
            COUNT(*) FILTER (WHERE status = 'Disponibil')::int AS unassigned,
            COUNT(*) FILTER (WHERE status = 'Extern')::int AS extern,
            COUNT(*) FILTER (WHERE status IN ('Parkolt','Raktarban'))::int AS parked,
            COUNT(*) FILTER (WHERE status IN ('Alocat','In Curs') AND data_descarcare IS NOT NULL
                              AND data_descarcare < CURRENT_DATE)::int AS late,
            COUNT(*) FILTER (WHERE status = 'Disponibil' AND data_incarcare IS NOT NULL
                              AND data_incarcare <= CURRENT_DATE + 1)::int AS unassigned_soon
       FROM orders WHERE company_id = $1`, [cid]);
  const s = r.rows[0] || {};
  if (canFin) {
    const f = await pool.query(
      `SELECT COALESCE(SUM(GREATEST(${PRET_EUR('o')} - ${PAID_EUR('o')},0)),0)::numeric AS outstanding,
              COUNT(*)::int AS outstanding_n,
              COALESCE(SUM(GREATEST(${PRET_EUR('o')} - ${PAID_EUR('o')},0))
                 FILTER (WHERE NOW() > o.finalized_at + COALESCE(c.payment_term_days,30) * INTERVAL '1 day'),0)::numeric AS overdue,
              COUNT(*) FILTER (WHERE NOW() > o.finalized_at + COALESCE(c.payment_term_days,30) * INTERVAL '1 day')::int AS overdue_n
         FROM orders o LEFT JOIN clients c ON c.id = o.client_id
        WHERE o.company_id = $1 AND o.status = 'Finalizat'
          AND COALESCE(o.payment_status,'') <> 'paid' AND o.pret > 0`, [cid]);
    const x = f.rows[0] || {};
    s.outstanding = _r(_n(x.outstanding));
    s.outstanding_n = x.outstanding_n || 0;
    s.overdue = _r(_n(x.overdue));
    s.overdue_n = x.overdue_n || 0;
  }
  return s;
}

// ── 12 havi idősor (az időszak végéig) ──────────────────────
async function monthly(cid, toExcl) {
  const from = new Date(toExcl); from.setUTCMonth(from.getUTCMonth() - 12); from.setUTCDate(1);
  const P = [cid, from, toExcl];
  const [oR, fR] = await Promise.all([
    pool.query(
      `SELECT TO_CHAR(finalized_at,'YYYY-MM') AS ho,
              COALESCE(SUM(${PRET_EUR('orders')}),0)::numeric AS revenue,
              COUNT(*)::int AS closed, COALESCE(SUM(km),0)::numeric AS km
         FROM orders
        WHERE company_id = $1 AND status = 'Finalizat' AND finalized_at >= $2 AND finalized_at < $3
        GROUP BY ho`, P),
    pool.query(
      `SELECT TO_CHAR(f.eff_date,'YYYY-MM') AS ho,
              COALESCE(SUM(f.total_pret),0)::numeric AS manual_rev,
              COALESCE(SUM(${COST_RON}),0)::numeric AS cost_ron
       ${FUV_FROM}
       WHERE f.eff_date >= $2 AND f.eff_date < $3
       GROUP BY ho`, P),
  ]);
  const map = {};
  const months = [];
  const d = new Date(from);
  while (d < toExcl) {
    const k = d.toISOString().slice(0, 7);
    map[k] = { ho: k, revenue: 0, closed: 0, km: 0, cost_ron: 0 };
    months.push(k);
    d.setUTCMonth(d.getUTCMonth() + 1);
  }
  oR.rows.forEach((r) => { if (map[r.ho]) { map[r.ho].revenue += _n(r.revenue); map[r.ho].closed = r.closed; map[r.ho].km = _n(r.km); } });
  fR.rows.forEach((r) => { if (map[r.ho]) { map[r.ho].revenue += _n(r.manual_rev); map[r.ho].cost_ron = _n(r.cost_ron); } });
  return months.map((k) => ({
    ho: k, revenue: _r(map[k].revenue), closed: map[k].closed, km: _r(map[k].km, 0), cost_ron: _r(map[k].cost_ron),
  }));
}

// ── Egészség-pontszám (tiszta függvény — tesztelhető) ───────
// Minden összetevő 0–100; a hiányzó (nem számolható) összetevő kimarad és
// a súlyok újranormálódnak. A `why` a felületen indoklásként jelenik meg.
function _clamp(x) { return Math.max(0, Math.min(100, Math.round(x))); }
function pctDelta(cur, prev) {
  if (cur == null || prev == null) return null;
  const c = Number(cur), p = Number(prev);
  if (!Number.isFinite(c) || !Number.isFinite(p) || p === 0) return null;
  return _r(((c - p) / Math.abs(p)) * 100, 1);
}
function computeHealth(cur, prev, snap, canFin) {
  const comps = [];
  // 1) Növekedés — bevétel az összehasonlító időszakhoz képest
  const g = prev ? pctDelta(cur.revenue, prev.revenue) : null;
  if (g != null) comps.push({ key: 'growth', weight: 25, value: g, score: _clamp(50 + g * 2.5) });
  // 2) Jövedelmezőség — árrés %
  if (cur.margin_pct != null && cur.revenue > 0) {
    comps.push({ key: 'margin', weight: 25, value: cur.margin_pct, score: _clamp((cur.margin_pct / 25) * 100) });
  }
  // 3) Beszedés — lejárt kintlévőség az időszak bevételéhez mérve
  if (canFin && snap && snap.overdue != null) {
    const base = Math.max(cur.revenue || 0, snap.outstanding || 0, 1);
    const ratio = snap.overdue / base;
    comps.push({ key: 'collection', weight: 20, value: _r(ratio * 100, 1), score: _clamp(100 - ratio * 200) });
  }
  // 4) Megbízhatóság — lemondási arány + késésben lévő aktív fuvar
  if (cur.created > 0 || (snap && snap.active > 0)) {
    const lateShare = snap && snap.active > 0 ? (snap.late || 0) / snap.active : 0;
    comps.push({
      key: 'reliability', weight: 15,
      value: _r(cur.cancel_rate, 1),
      score: _clamp(100 - cur.cancel_rate * 3 - lateShare * 100),
    });
  }
  // 5) Kihasználtság — dolgozó vontatók aránya
  if (cur.utilization != null) comps.push({ key: 'utilization', weight: 15, value: cur.utilization, score: _clamp(cur.utilization) });

  if (!comps.length) return { score: null, verdict: 'nodata', components: [] };
  const wSum = comps.reduce((s, c) => s + c.weight, 0);
  const score = Math.round(comps.reduce((s, c) => s + c.score * c.weight, 0) / wSum);
  const verdict = score >= 75 ? 'good' : (score >= 50 ? 'watch' : 'critical');
  return { score, verdict, components: comps };
}

// ── getStatsHealth ──────────────────────────────────────────
handlers.getStatsHealth = async function (req, res, args) {
  try {
    if (!_am(req)) return _deny(res);
    const cid = req.session.user.company_id;
    const canFin = await _canSeeFinance(req);
    const p = periods(args);
    const rateR = await pool.query('SELECT eur_ron_rate FROM companies WHERE id = $1', [cid]);
    const rate = rateR.rows.length && rateR.rows[0].eur_ron_rate != null ? parseFloat(rateR.rows[0].eur_ron_rate) : null;

    const [cur, prev, snap, series] = await Promise.all([
      periodMetrics(cid, p.cur.from, p.cur.toExcl, rate, canFin),
      p.prev ? periodMetrics(cid, p.prev.from, p.prev.toExcl, rate, canFin) : Promise.resolve(null),
      snapshot(cid, canFin),
      monthly(cid, p.cur.toExcl),
    ]);
    const health = computeHealth(cur, prev, snap, canFin);

    const deltas = {};
    if (prev) Object.keys(cur).forEach((k) => { deltas[k] = pctDelta(cur[k], prev[k]); });

    return res.json({ result: {
      ok: true,
      can_finance: canFin,
      eur_ron_rate: rate,
      compare: p.compare,
      period: { from: _ymd(p.cur.from), to: _ymd(_addDays(p.cur.toExcl, -1)), days: p.days },
      prev_period: p.prev ? { from: _ymd(p.prev.from), to: _ymd(_addDays(p.prev.toExcl, -1)) } : null,
      current: cur,
      previous: prev,
      deltas,
      snapshot: snap,
      monthly: series,
      health,
    }});
  } catch (err) {
    console.error('getStatsHealth hiba:', err);
    return _err(res);
  }
};

// ── statsSearch — sofőr / jármű / ügyfél az időszakos számokkal ─
handlers.statsSearch = async function (req, res, args) {
  try {
    if (!_am(req)) return _deny(res);
    const cid = req.session.user.company_id;
    const a = (args && !Array.isArray(args)) ? args : ((args && args[0]) || {});
    const q = String(a.q || '').trim().slice(0, 60);
    if (q.length < 2) return res.json({ result: { ok: true, drivers: [], vehicles: [], clients: [] } });
    const p = periods(a);
    const P = [cid, q, p.cur.from, p.cur.toExcl];
    const CLOSED = `o.status='Finalizat' AND o.finalized_at >= $3 AND o.finalized_at < $4`;

    const [dR, vR, cR] = await Promise.all([
      pool.query(
        `SELECT u.nume, u.email,
                COUNT(o.id) FILTER (WHERE ${CLOSED})::int AS closed,
                COALESCE(SUM(${PRET_EUR('o')}) FILTER (WHERE ${CLOSED}),0)::numeric AS revenue,
                COALESCE(SUM(o.km) FILTER (WHERE ${CLOSED}),0)::numeric AS km
           FROM users u
           LEFT JOIN orders o ON o.company_id = u.company_id AND LOWER(o.email_sofer) = LOWER(u.email)
          WHERE u.company_id = $1 AND u.pozicio = 'Sofer'
            AND (u.nume ILIKE '%'||$2||'%' OR u.email ILIKE '%'||$2||'%')
          GROUP BY u.nume, u.email ORDER BY u.nume LIMIT 8`, P),
      pool.query(
        `SELECT v.id, v.rendszam, v.marca, v.tip,
                COUNT(o.id) FILTER (WHERE ${CLOSED})::int AS closed,
                COALESCE(SUM(${PRET_EUR('o')}) FILTER (WHERE ${CLOSED}),0)::numeric AS revenue,
                COALESCE(SUM(o.km) FILTER (WHERE ${CLOSED}),0)::numeric AS km
           FROM vehicles v
           LEFT JOIN orders o ON o.company_id = v.company_id
            AND (UPPER(REPLACE(COALESCE(o.rendszam_camion,''),' ','')) = UPPER(REPLACE(v.rendszam,' ',''))
              OR UPPER(REPLACE(COALESCE(o.rendszam_remorca,''),' ','')) = UPPER(REPLACE(v.rendszam,' ','')))
          WHERE v.company_id = $1
            AND (REPLACE(v.rendszam,' ','') ILIKE '%'||REPLACE($2,' ','')||'%' OR v.marca ILIKE '%'||$2||'%')
          GROUP BY v.id, v.rendszam, v.marca, v.tip ORDER BY v.rendszam LIMIT 8`, P),
      pool.query(
        `SELECT c.id, c.denumire, c.cui_cif,
                COUNT(o.id) FILTER (WHERE ${CLOSED})::int AS closed,
                COALESCE(SUM(${PRET_EUR('o')}) FILTER (WHERE ${CLOSED}),0)::numeric AS revenue,
                COALESCE(SUM(o.km) FILTER (WHERE ${CLOSED}),0)::numeric AS km
           FROM clients c
           LEFT JOIN orders o ON o.company_id = c.company_id AND o.client_id = c.id
          WHERE c.company_id = $1
            AND (c.denumire ILIKE '%'||$2||'%' OR c.cui_cif ILIKE '%'||$2||'%')
          GROUP BY c.id, c.denumire, c.cui_cif ORDER BY c.denumire LIMIT 8`, P),
    ]);
    const num = (rows) => rows.map((r) => Object.assign({}, r, { revenue: _r(_n(r.revenue)), km: _r(_n(r.km), 0) }));
    return res.json({ result: { ok: true, drivers: num(dR.rows), vehicles: num(vR.rows), clients: num(cR.rows) } });
  } catch (err) {
    console.error('statsSearch hiba:', err);
    return _err(res);
  }
};

// Belső, tesztelhető segédek — NEM RPC (nem-enumerable, a registry nem látja).
Object.defineProperty(handlers, '_computeHealth', { value: computeHealth, enumerable: false });
Object.defineProperty(handlers, '_periods', { value: periods, enumerable: false });
Object.defineProperty(handlers, '_pctDelta', { value: pctDelta, enumerable: false });

module.exports = handlers;
