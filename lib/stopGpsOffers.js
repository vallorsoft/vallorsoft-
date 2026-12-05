// ============================================================
//  VallorSoft — lib/stopGpsOffers.js
//  A sofőrnek felajánlott érkezés / felrakás / lerakás a GPS-naplóból.
//
//  Ha a sofőr elfelejtette megnyomni az állomás-gombot, a rendszer a
//  vontató GPS-pontsorából (gps_track_days) megkeresi, mikor állt a kamion
//  az állomás helyén, és FELAJÁNLJA: „Odaértél 10:12-kor, felraktál
//  11:40-kor?" — a sofőr elfogadja, javítja vagy elveti.
//
//  Elvek:
//   - semmit nem ír be a sofőr helyett; csak a jóváhagyás rögzít (ugyanúgy,
//     mint a gombnyomás);
//   - élőben számol, amikor a sofőr megnyitja az appot (nem ütemezőfüggő);
//   - az állomás helye: a GPS-ből felismert tényleges hely (ha nincs elvetve),
//     különben a tervezett cím geokódolt pontja (csak a cache-ből — a
//     hiányzót háttérben geokódoljuk, a következő megnyitásra kész);
//   - sorrendben halad: egy állomás látogatása nem lehet az előző kész
//     állomás előtt; amíg a kamion épp ott áll, csak az érkezést ajánlja,
//     és a későbbi állomásokat nem;
//   - az elvetett látogatást ugyanarra az állomásra többé nem ajánlja.
//  Minden lekérdezés company_id-szűrt, paraméteres.
// ============================================================
const pool = require('../db');
const gt = require('./gpsTrack');

const HALT_R_M = 200;              // egy álláson belüli mozgás (udvar, rámpa) ennyin belül
const MIN_HALT_SEC = 5 * 60;       // ennél rövidebb megállás nem számít
const MERGE_GAP_SEC = 60 * 60;     // a helyen belüli két állás közti rés ennyiig egy látogatás
const ZONE_ACTUAL_M = 500;         // GPS-ből felismert pont körüli zóna
const ZONE_GEO_M = 2500;           // geokódolt cím körüli zóna (a cím gyakran csak településszintű)
const ORDER_SLACK_SEC = 5 * 60;    // óra-eltérés tűrése a sorrendnél
const LOOKBACK_DAYS = 14;          // ennyi napnál régebbi GPS-t nem nézünk
const PLAN_DAY_BEFORE = 1;         // a tervezett nap előtt ennyi nappal már kereshetünk

const _sec = (v) => {
  if (v == null || v === '') return null;
  const t = v instanceof Date ? v.getTime() : Date.parse(v);
  return isFinite(t) ? Math.floor(t / 1000) : null;
};
const _iso = (sec) => new Date(sec * 1000).toISOString();
const _day = (v) => {
  if (v == null || v === '') return null;
  if (v instanceof Date) return isFinite(v.getTime()) ? gt.localDay(v.getTime()) : null;
  const m = String(v).match(/^\d{4}-\d{2}-\d{2}/);
  return m ? m[0] : null;
};
const _validPt = (p) => Array.isArray(p) && p.length >= 3 && isFinite(p[0]) && isFinite(p[1]) && isFinite(p[2]);

// ── Megállások a pontsorból ──
// Egy állás: összefüggő pontok, amelyek az első ponttól HALT_R_M-en belül maradnak,
// legalább MIN_HALT_SEC ideig. A két pont közti adathiány ugyanott (gyújtás kikapcsolva)
// is állás. ongoing = a pontsor utolsó pontja is az álláson belül van (még ott áll).
function halts(pts) {
  const p = (Array.isArray(pts) ? pts : []).filter(_validPt);
  const out = [];
  let i = 0;
  while (i < p.length) {
    let j = i;
    while (j + 1 < p.length && gt.distM(p[i], p[j + 1]) <= HALT_R_M) j++;
    const last = j === p.length - 1;
    // a még tartó állás: legalább 2 perce ott, és az utolsó pont nem menet közbeni
    const still = last && j > i && p[j][0] - p[i][0] >= 120 && !(p[j][3] != null && p[j][3] >= 5);
    if (p[j][0] - p[i][0] >= MIN_HALT_SEC || still) {
      let la = 0, ln = 0;
      for (let k = i; k <= j; k++) { la += p[k][1]; ln += p[k][2]; }
      const n = j - i + 1;
      out.push({ from: p[i][0], to: p[j][0], lat: la / n, lng: ln / n, ongoing: last && (still || p[j][0] - p[i][0] >= MIN_HALT_SEC) && !(p[j][3] != null && p[j][3] >= 5) });
    }
    i = j > i ? j + 1 : i + 1;
  }
  return out;
}

// ── Látogatások egy hely körül ──
// A helyhez (zónán belül) eső állások, az egymást követők (≤ MERGE_GAP_SEC réssel,
// közben máshol nem állt meg) egy látogatássá vonva. Időrendben.
function siteVisits(hs, lat, lng, radiusM) {
  if (!Array.isArray(hs) || !isFinite(lat) || !isFinite(lng)) return [];
  const c = [0, Number(lat), Number(lng)];
  const R = radiusM || ZONE_ACTUAL_M;
  const out = [];
  let cur = null;
  for (const h of hs) {
    const inside = gt.distM(c, [0, h.lat, h.lng]) <= R;
    if (!inside) { if (cur) { out.push(cur); cur = null; } continue; }
    if (cur && h.from - cur.to <= MERGE_GAP_SEC) {
      cur.to = h.to; cur.ongoing = h.ongoing;
    } else {
      if (cur) out.push(cur);
      cur = { from: h.from, to: h.to, ongoing: h.ongoing };
    }
  }
  if (cur) out.push(cur);
  // a még tartó, MIN_HALT_SEC-nél rövidebb állás (épp most állt meg) is látogatás, a lezárt nem
  return out.filter((v) => v.ongoing || v.to - v.from >= MIN_HALT_SEC);
}

const dismissKey = (stopId, event, fromSec) => String(stopId) + '|' + event + '|' + fromSec;

// ── Egy fuvar ajánlatai (tiszta függvény) ──
// stops: sorrendben [{id, kind, data, arrived_at, done_at}]
// coords: { [stopId]: { lat, lng, r } } — a hely, ahol a látogatást keressük
// hs: halts(pts); opts: { startSec, dismissed:Set }
// Visszatér: [{ stop_id, kind, event:'arrive'|'done'|'both', arrive|null, done|null, visit_from }]
function planOffers(stops, coords, hs, opts) {
  opts = opts || {};
  const dismissed = opts.dismissed || new Set();
  const out = [];
  if (!Array.isArray(stops) || !stops.length || !Array.isArray(hs) || !hs.length) return out;
  let anchor = opts.startSec != null ? opts.startSec : null;
  for (let i = 0; i < stops.length; i++) {
    const s = stops[i];
    const done = _sec(s.done_at), arr = _sec(s.arrived_at);
    if (done != null) { anchor = Math.max(anchor || 0, done); continue; }
    // egy KÉSŐBBI állomás gombnyomása felső korlát
    let upper = null;
    for (let k = i + 1; k < stops.length; k++) {
      for (const v of [_sec(stops[k].arrived_at), _sec(stops[k].done_at)]) {
        if (v != null && (upper == null || v < upper)) upper = v;
      }
    }
    const c = coords && coords[s.id];
    if (!c || !isFinite(c.lat) || !isFinite(c.lng)) {
      if (arr != null) break;          // megérkezett, de a helyet nem tudjuk → a későbbieket sem
      continue;                        // hely nélkül nem ajánlunk, de a többit nem akasztja meg
    }
    const visits = siteVisits(hs, c.lat, c.lng, c.r);
    if (arr != null) {
      // a sofőr az érkezést megnyomta, a végét nem → a végét keressük
      const ev = 'done';
      const v = visits.find((x) => x.to > arr && x.from <= arr + 6 * 3600
        && !dismissed.has(dismissKey(s.id, ev, x.from)));
      if (!v || v.ongoing) break;      // még ott áll / nincs adat → a későbbiek sem lehetnek kész
      if (upper != null && v.to > upper + ORDER_SLACK_SEC) break;
      const d = Math.max(v.to, arr + 60);
      out.push({ stop_id: s.id, kind: s.kind, event: ev, arrive: null, done: _iso(d), visit_from: v.from });
      anchor = d;
      continue;
    }
    const planDay = _day(s.data);
    let lower = anchor != null ? anchor - ORDER_SLACK_SEC : null;
    if (planDay) {
      const p = Math.floor(gt.dayStartMs(gt.addDays(planDay, -PLAN_DAY_BEFORE)) / 1000);
      lower = lower == null ? p : Math.max(lower, p);
    }
    const v = visits.find((x) => (lower == null || x.from >= lower)
      && (upper == null || x.from < upper + ORDER_SLACK_SEC)
      && !dismissed.has(dismissKey(s.id, x.ongoing ? 'arrive' : 'both', x.from)));
    if (!v) continue;
    if (v.ongoing) {
      // épp ott áll → csak az érkezés; a későbbi állomások még nem jöhetnek
      out.push({ stop_id: s.id, kind: s.kind, event: 'arrive', arrive: _iso(v.from), done: null, visit_from: v.from });
      break;
    }
    if (upper != null && v.to > upper + ORDER_SLACK_SEC) continue;
    out.push({ stop_id: s.id, kind: s.kind, event: 'both', arrive: _iso(v.from), done: _iso(v.to), visit_from: v.from });
    anchor = v.to;
  }
  return out;
}

// ── DB-réteg ─────────────────────────────────────────────────
const _normLabel = (s) => String(s || '').trim().toLowerCase().slice(0, 200);

// Az állomások helye: felismert GPS-pont, különben a geokódolt cím (csak cache).
// A hiányzó címeket visszaadja, hogy a hívó háttérben geokódolhassa.
async function stopCoords(stops) {
  const coords = {}, need = [];
  const labels = new Map();
  for (const s of stops) {
    if (s.actual_lat != null && s.actual_lng != null && s.match_status !== 'rejected'
        && isFinite(+s.actual_lat) && isFinite(+s.actual_lng)) {
      coords[s.id] = { lat: +s.actual_lat, lng: +s.actual_lng, r: ZONE_ACTUAL_M };
      continue;
    }
    const lab = _normLabel(s.loc);
    if (lab.length < 2) continue;
    if (!labels.has(lab)) labels.set(lab, []);
    labels.get(lab).push(s.id);
  }
  if (labels.size) {
    const keys = [...labels.keys()];
    let rows = [];
    try { rows = (await pool.query('SELECT label, lat, lng FROM geo_cache WHERE label = ANY($1::text[])', [keys])).rows; }
    catch (_) { rows = []; }
    const hit = new Map(rows.map((r) => [r.label, r]));
    for (const [lab, ids] of labels) {
      const r = hit.get(lab);
      if (r && r.lat != null) { for (const id of ids) coords[id] = { lat: Number(r.lat), lng: Number(r.lng), r: ZONE_GEO_M }; }
      else if (!r) need.push(lab);
    }
  }
  return { coords, need };
}

// Hiányzó címek geokódolása a háttérben (a válaszra nem várunk; fojtva, egymás után)
const _geoRunning = new Set();
function geocodeLater(cid, labels) {
  const todo = (labels || []).filter((l) => !_geoRunning.has(l)).slice(0, 5);
  if (!todo.length) return;
  todo.forEach((l) => _geoRunning.add(l));
  (async () => {
    const maps = require('./mapsProvider');
    for (const l of todo) {
      try { await maps.geocode(cid, l); } catch (_) { /* a negatív cache is rögzül */ }
      _geoRunning.delete(l);
    }
  })().catch(() => todo.forEach((l) => _geoRunning.delete(l)));
}

async function _enabled(cid) {
  try {
    const r = await pool.query('SELECT auto_events FROM stop_match_settings WHERE company_id=$1', [cid]);
    return !(r.rows.length && r.rows[0].auto_events === false);
  } catch (_) { return true; }
}

async function _dismissedFor(cid, stopIds) {
  const set = new Set();
  if (!stopIds.length) return set;
  try {
    const { rows } = await pool.query(
      `SELECT stop_id, event, visit_from FROM stop_gps_offer_dismiss WHERE company_id=$1 AND stop_id = ANY($2::bigint[])`,
      [cid, stopIds]);
    for (const r of rows) set.add(dismissKey(r.stop_id, r.event, _sec(r.visit_from)));
  } catch (_) { /* migráció előtt */ }
  return set;
}

// A sofőr összes aktív fuvarjának ajánlatai
async function offersForDriver(user, nowMs) {
  const cid = user.company_id;
  if (!(await _enabled(cid))) return [];
  const orders = (await pool.query(
    `SELECT id, fuvar_no, client, rendszam_camion, created_at, data_incarcare
       FROM orders
      WHERE company_id=$1 AND LOWER(email_sofer)=LOWER($2) AND status IN ('Alocat','In Curs')
        AND COALESCE(rendszam_camion,'') <> ''
      ORDER BY created_at ASC LIMIT 15`, [cid, user.email])).rows;
  if (!orders.length) return [];
  const now = nowMs || Date.now();
  const today = gt.localDay(now);
  const minDay = gt.addDays(today, -LOOKBACK_DAYS);
  const ptsCache = new Map();
  const items = [];
  for (const o of orders) {
    const stops = (await pool.query(
      `SELECT id, kind, stop_index, seq_index, loc, firma, data::text AS data, arrived_at, done_at,
              actual_lat, actual_lng, match_status
         FROM order_stops WHERE order_id=$1 AND company_id=$2
        ORDER BY COALESCE(seq_index, 999999), (kind='pickup') DESC, stop_index`, [o.id, cid])).rows;
    if (!stops.length || stops.every((s) => s.done_at)) continue;
    const { coords, need } = await stopCoords(stops);
    if (need.length) geocodeLater(cid, need);
    if (!Object.keys(coords).length) continue;
    // a keresés kezdete: a legkorábbi tervezett nap előtt egy nappal, vagy a fuvar létrehozása
    const planDays = stops.map((s) => _day(s.data)).filter(Boolean).sort();
    let fromDay = planDays.length ? gt.addDays(planDays[0], -PLAN_DAY_BEFORE)
      : (_day(o.data_incarcare) || gt.localDay(new Date(o.created_at).getTime()));
    if (fromDay < minDay) fromDay = minDay;
    if (fromDay > today) continue;
    const key = String(o.rendszam_camion).toUpperCase().replace(/[^A-Z0-9]/g, '') + '|' + fromDay;
    if (!ptsCache.has(key)) ptsCache.set(key, halts(await gt.loadPoints(cid, o.rendszam_camion, fromDay, today)));
    const hs = ptsCache.get(key);
    if (!hs.length) continue;
    const createdSec = _sec(o.created_at);
    const dismissed = await _dismissedFor(cid, stops.map((s) => s.id));
    const plan = planOffers(stops, coords, hs, {
      // a fuvar kiírása előtti látogatás csak akkor számít, ha van tervezett nap
      startSec: planDays.length ? null : createdSec,
      dismissed });
    const byId = new Map(stops.map((s) => [String(s.id), s]));
    for (const p of plan) {
      const s = byId.get(String(p.stop_id));
      items.push({ ...p, stop_id: Number(p.stop_id), order_id: o.id, fuvar_no: o.fuvar_no || null,
        loc: s ? s.loc : null, firma: s ? s.firma : null,
        seq: s ? (s.seq_index != null ? Number(s.seq_index) + 1 : Number(s.stop_index) + 1) : null });
    }
  }
  return items;
}

module.exports = {
  halts, siteVisits, planOffers, stopCoords, offersForDriver, dismissKey, geocodeLater,
  HALT_R_M, MIN_HALT_SEC, MERGE_GAP_SEC, ZONE_ACTUAL_M, ZONE_GEO_M, ORDER_SLACK_SEC, LOOKBACK_DAYS,
};
