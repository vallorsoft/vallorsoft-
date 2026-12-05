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
//  Kézi keresés: a sofőr a felső sáv 🛰️ ikonjával bármikor lefuttathatja
//  (friss GPS-pontok letöltése + a hiányzó címek kivárt geokódolása).
//  Háttér-keresés: a tervezett lerakási nap (D) után összesen 3-szor —
//  D 18:00, D+1 08:00, D+1 18:00 (Europe/Bucharest) —; ha talál valamit,
//  push-értesítést küld a sofőrnek (románul), a döntés továbbra is az övé.
//  Minden lekérdezés company_id-szűrt, paraméteres.
// ============================================================
const pool = require('../db');
const gt = require('./gpsTrack');
const { decrypt } = require('./crypto');
const { featureEnabled } = require('./featureEnabled');

const HALT_R_M = 200;              // egy álláson belüli mozgás (udvar, rámpa) ennyin belül
const MIN_HALT_SEC = 5 * 60;       // ennél rövidebb megállás nem számít
const MERGE_GAP_SEC = 60 * 60;     // a helyen belüli két állás közti rés ennyiig egy látogatás
const ZONE_ACTUAL_M = 500;         // GPS-ből felismert pont körüli zóna
const ZONE_GEO_M = 2500;           // geokódolt cím körüli zóna (a cím gyakran csak településszintű)
const ORDER_SLACK_SEC = 5 * 60;    // óra-eltérés tűrése a sorrendnél
const LOOKBACK_DAYS = 14;          // ennyi napnál régebbi GPS-t nem nézünk
const PLAN_DAY_BEFORE = 1;         // a tervezett nap előtt ennyi nappal már kereshetünk
// háttér-keresés: a tervezett lerakási nap után ezekben az időpontokban (nap-eltolás, óra)
const SCAN_SLOTS = [[0, 18], [1, 8], [1, 18]];
const SCAN_WINDOW_MS = 3 * 3600 * 1000;   // egy időpont ennyi ideig pótolható (újraindítás, csend)
const FRESH_THROTTLE_MS = 60 * 1000;      // járművenként ennyi időnként töltünk friss GPS-t
const FRESH_TIMEOUT_MS = 12 * 1000;       // a friss GPS-letöltésre legfeljebb ennyit várunk
const GEO_WAIT_MS = 8 * 1000;             // a kivárt geokódolásra legfeljebb ennyit várunk
const GEO_WAIT_MAX = 5;                   // egy keresésben legfeljebb ennyi címet geokódolunk kivárva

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

function _withTimeout(p, ms) {
  let tm;
  const t = new Promise((r) => { tm = setTimeout(() => r(null), ms); if (tm.unref) tm.unref(); });
  return Promise.race([p, t]).finally(() => clearTimeout(tm));
}

// Hiányzó címek geokódolása KIVÁRVA (kézi és háttér-keresésnél), időkerettel
async function geocodeNow(cid, labels) {
  const todo = (labels || []).slice(0, GEO_WAIT_MAX);
  if (!todo.length) return 0;
  const maps = require('./mapsProvider');
  let n = 0;
  await _withTimeout((async () => {
    for (const l of todo) {
      try { await maps.geocode(cid, l); n++; } catch (_) { /* negatív cache is rögzül */ }
    }
  })(), GEO_WAIT_MS);
  return n;
}

// ── Friss GPS-pontok letöltése egy járműre (CargoTrack), a legutóbbi letöltéstől ──
// Best-effort: kulcs / párosítás / funkció nélkül csendben kihagyja. Járművenként
// legfeljebb percenként egyszer. A pontsor ugyanoda kerül, ahová az ütemező írja.
const _normPlate = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const _fresh = new Map();
async function _refreshLatest(cid, plate, nowMs) {
  const now = nowMs || Date.now();
  const k = cid + '|' + _normPlate(plate);
  if (_fresh.has(k) && now - _fresh.get(k) < FRESH_THROTTLE_MS) return false;
  _fresh.set(k, now);
  if (!(await featureEnabled(cid, 'gps-integracio'))) return false;
  const key = await pool.query(
    `SELECT credentials_enc FROM company_integrations
      WHERE company_id=$1 AND provider='cargotrack' AND enabled=true AND credentials_enc IS NOT NULL`, [cid]);
  if (!key.rows.length) return false;
  const mp = await pool.query(
    `SELECT rendszam, object_id FROM vehicle_gps_map WHERE company_id=$1 AND provider='cargotrack'`, [cid]);
  const map = mp.rows.find((r) => r.object_id && _normPlate(r.rendszam) === _normPlate(plate));
  if (!map) return false;
  const apiKey = decrypt(key.rows[0].credentials_enc);
  const today = gt.localDay(now);
  const f = await pool.query(
    `SELECT fetched_until FROM gps_track_days WHERE company_id=$1 AND rendszam=$2 AND fetched_until IS NOT NULL
      ORDER BY day DESC LIMIT 1`, [cid, map.rendszam]);
  let since = f.rows.length ? new Date(f.rows[0].fetched_until).getTime() - 15 * 60000 : gt.dayStartMs(today);
  since = Math.max(since, gt.dayStartMs(gt.addDays(today, -1)));
  let day = gt.localDay(since);
  for (let n = 0; n < 2; n++) {
    const ds = gt.dayStartMs(day), de = gt.dayStartMs(gt.addDays(day, 1));
    const a = Math.max(since, ds), b = Math.min(de, now);
    if (a < b) {
      const pts = await gt.fetchRange(apiKey, map.object_id, a, b, { pauseMs: 0 });
      await gt.mergeDay(cid, map.rendszam, map.object_id, day, pts, b, false);
    }
    if (de > now) break;
    day = gt.addDays(day, 1);
  }
  return true;
}
function refreshLatest(cid, plate, nowMs) {
  return _withTimeout(_refreshLatest(cid, plate, nowMs).catch((e) => {
    console.warn('[GpsOffers] friss GPS hiba', plate, e.message);
    return false;
  }), FRESH_TIMEOUT_MS);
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

// A sofőr összes aktív fuvarjának ajánlatai.
// opts: { orderIds:[…] csak ezek a fuvarok, fresh: friss GPS letöltése előtte,
//         waitGeo: a hiányzó címek geokódolását kivárja (különben háttérben) }
async function offersForDriver(user, nowMs, opts) {
  opts = opts || {};
  const cid = user.company_id;
  if (!(await _enabled(cid))) return [];
  const only = Array.isArray(opts.orderIds) && opts.orderIds.length ? opts.orderIds.map(String) : null;
  const orders = (await pool.query(
    `SELECT id, fuvar_no, client, rendszam_camion, created_at, data_incarcare
       FROM orders
      WHERE company_id=$1 AND LOWER(email_sofer)=LOWER($2) AND status IN ('Alocat','In Curs')
        AND COALESCE(rendszam_camion,'') <> ''
        AND ($3::text[] IS NULL OR id = ANY($3::text[]))
      ORDER BY created_at ASC LIMIT 15`, [cid, user.email, only])).rows;
  if (!orders.length) return [];
  const now = nowMs || Date.now();
  if (opts.fresh) {
    const plates = new Map();
    for (const o of orders) plates.set(_normPlate(o.rendszam_camion), o.rendszam_camion);
    for (const p of plates.values()) await refreshLatest(cid, p, now);
  }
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
    let { coords, need } = await stopCoords(stops);
    if (need.length && opts.waitGeo) {
      if (await geocodeNow(cid, need)) ({ coords, need } = await stopCoords(stops));
    }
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
        planned: s ? _day(s.data) : null,   // a fuvarba írt tervezett fel-/lerakási nap
        seq: s ? (s.seq_index != null ? Number(s.seq_index) + 1 : Number(s.stop_index) + 1) : null });
    }
  }
  return items;
}

// ── Háttér-keresés a tervezett lerakási nap után (3 időpont) ──────────

// Helyi (Europe/Bucharest) nap + óra → epoch ms (téli/nyári időszámítás-biztos)
function localMs(day, hour) {
  const [y, m, d] = String(day).split('-').map(Number);
  const base = Date.UTC(y, m - 1, d, hour);
  let g = base;
  for (let i = 0; i < 2; i++) g = base - gt.tzOffsetMin(g) * 60000;
  return g;
}
// A tervezett lerakási nap 3 keresési időpontja
function scanSlots(day) {
  return SCAN_SLOTS.map(([dd, h]) => localMs(gt.addDays(day, dd), h));
}
// Most esedékes időpont(ok) egy napra: az időpont elmúlt, de még az ablakon belül
function dueSlots(day, nowMs) {
  return scanSlots(day).filter((t) => t <= nowMs && nowMs < t + SCAN_WINDOW_MS);
}
const _sameSlot = (a, b) => Math.abs(a - b) < 1000;

// A most esedékes keresések: nyitott lerakóval rendelkező aktív fuvarok,
// amelyek tervezett lerakási napjának egyik időpontja most esedékes, és még nem futott.
// Sofőrönként + időpontonként csoportosítva → { company_id, email, slot, orderIds[], days{orderId: nap} }
async function dueScanJobs(nowMs) {
  const now = nowMs || Date.now();
  const today = gt.localDay(now);
  const { rows } = await pool.query(
    `SELECT DISTINCT o.company_id, o.id AS order_id, LOWER(o.email_sofer) AS email, s.data::text AS day
       FROM orders o
       JOIN order_stops s ON s.order_id = o.id AND s.company_id = o.company_id
      WHERE o.status IN ('Alocat','In Curs')
        AND COALESCE(o.email_sofer,'') <> '' AND COALESCE(o.rendszam_camion,'') <> ''
        AND s.kind = 'delivery' AND s.done_at IS NULL
        AND s.data BETWEEN $1::date AND $2::date`, [gt.addDays(today, -1), today]);
  if (!rows.length) return [];
  const cand = [];
  for (const r of rows) for (const slot of dueSlots(r.day, now)) cand.push({ ...r, slot });
  if (!cand.length) return [];
  const ran = await pool.query(
    `SELECT order_id, slot_at FROM stop_gps_offer_scans WHERE order_id = ANY($1::text[])`,
    [[...new Set(cand.map((c) => String(c.order_id)))]]);
  const done = ran.rows.map((r) => [String(r.order_id), new Date(r.slot_at).getTime()]);
  const groups = new Map();
  for (const c of cand) {
    if (done.some(([o, t]) => o === String(c.order_id) && _sameSlot(t, c.slot))) continue;
    const k = c.company_id + '|' + c.email + '|' + c.slot;
    if (!groups.has(k)) groups.set(k, { company_id: c.company_id, email: c.email, slot: c.slot, orderIds: [], days: {} });
    const g = groups.get(k);
    const oid = String(c.order_id);
    if (!g.orderIds.includes(oid)) { g.orderIds.push(oid); g.days[oid] = c.day; }
  }
  return [...groups.values()];
}

// Push-szöveg a sofőrnek (csak románul)
function scanPushPayload(items) {
  const n = items.length;
  const refs = [...new Set(items.map((i) => i.fuvar_no).filter(Boolean))].slice(0, 3).join(', ');
  return {
    title: '🛰️ Verifică etapele din GPS',
    body: 'Am găsit în GPS ' + n + (n === 1 ? ' etapă nemarcată' : ' etape nemarcate')
      + (refs ? ' (' + refs + ')' : '') + '. Deschide aplicația și confirmă.',
    icon: '/icon192.png', badge: '/icon192.png', tag: 'gps-offer-scan', url: '/sofer',
  };
}

// Egy esedékes keresés lefuttatása: a fuvarok időpontját lefoglalja (egyszer fut),
// kiszámolja az ajánlatokat friss GPS-sel, és ha talál, push-t küld a sofőrnek.
async function runScan(job, nowMs) {
  const now = nowMs || Date.now();
  const cid = job.company_id;
  const claimed = [];
  for (const oid of job.orderIds) {
    const r = await pool.query(
      `INSERT INTO stop_gps_offer_scans (company_id, order_id, plan_day, slot_at)
       VALUES ($1,$2,$3::date,to_timestamp($4)) ON CONFLICT (order_id, slot_at) DO NOTHING RETURNING id`,
      [cid, oid, (job.days && job.days[oid]) || gt.localDay(job.slot), Math.round(job.slot / 1000)]);
    if (r.rowCount) claimed.push(oid);
  }
  if (!claimed.length) return { found: 0, skipped: true };
  let items = [];
  if (await featureEnabled(cid, 'gps-integracio')) {
    items = await offersForDriver({ company_id: cid, email: job.email }, now,
      { orderIds: claimed, fresh: true, waitGeo: true });
  }
  for (const oid of claimed) {
    const found = items.filter((i) => String(i.order_id) === oid).length;
    await pool.query(
      `UPDATE stop_gps_offer_scans SET found=$3, ran_at=NOW() WHERE company_id=$1 AND order_id=$2 AND slot_at=to_timestamp($4)`,
      [cid, oid, found, Math.round(job.slot / 1000)]).catch(() => {});
  }
  if (items.length) {
    try {
      const { sendPushToEmail } = require('../services/push');
      await sendPushToEmail([job.email], scanPushPayload(items), cid);
    } catch (e) { console.warn('[GpsOffers] push hiba', e.message); }
  }
  return { found: items.length };
}

// Az összes esedékes keresés (időkerettel)
async function runDueScans(nowMs, budgetMs) {
  const t0 = Date.now();
  const jobs = await dueScanJobs(nowMs);
  let ran = 0, found = 0;
  for (const j of jobs) {
    if (budgetMs && Date.now() - t0 > budgetMs) break;
    try {
      const r = await runScan(j, nowMs);
      if (!r.skipped) { ran++; found += r.found; }
    } catch (e) { console.warn('[GpsOffers] keresés hiba', j.company_id, j.email, e.message); }
  }
  return { jobs: jobs.length, ran, found };
}

// Engedélyezve van-e a cégnél (beállítás + GPS-funkció) — a sofőr ikonjához
async function isEnabled(cid) {
  if (!(await _enabled(cid))) return false;
  return featureEnabled(cid, 'gps-integracio');
}

module.exports = {
  halts, siteVisits, planOffers, stopCoords, offersForDriver, dismissKey, geocodeLater, geocodeNow,
  refreshLatest, isEnabled, localMs, scanSlots, dueSlots, dueScanJobs, runScan, runDueScans, scanPushPayload,
  HALT_R_M, MIN_HALT_SEC, MERGE_GAP_SEC, ZONE_ACTUAL_M, ZONE_GEO_M, ORDER_SLACK_SEC, LOOKBACK_DAYS,
  SCAN_SLOTS, SCAN_WINDOW_MS,
};
