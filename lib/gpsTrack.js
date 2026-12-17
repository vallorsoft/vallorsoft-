// ============================================================
//  VallorSoft — lib/gpsTrack.js
//  GPS útvonal-előzmény: a CargoTrack eszköz TELJES pont-sorának
//  letöltése (napi bontásban mentve a gps_track_days táblába), az
//  úthálózatra illesztés (OSRM map-matching) és a menet/állás bontás.
//
//  Pont-formátum (tömör): [t (epoch mp), lat, lng, speed km/h, ign 1/0/null,
//  mileage km|null, fuelUsed L|null, fuelLevel L|null, direction °|null]
//  (a régebbi mentett pontokban az utolsó két mező hiányozhat)
//  A napot az Europe/Bucharest naptár szerint számoljuk.
// ============================================================
const pool = require('../db');
const ct = require('../services/cargotrack');

const TZ = 'Europe/Bucharest';
const OSRM = (process.env.OSRM_MATCH_URL || 'https://router.project-osrm.org').replace(/\/+$/, '');
const UA = 'VallorSoft/1.0 (flottakezelo)';
const MATCH_CHUNK = 90;          // pont / map-matching kérés (a publikus OSRM max. 100-at enged)
const OSRM_PAUSE_MS = 1100;      // a publikus OSRM fair-use: ~1 kérés / mp
const CT_PAUSE_MS = 150;         // CargoTrack: max. ~400 kérés / perc (a limit 1000/perc)
const STOP_MIN_SEC = 5 * 60;     // ennél rövidebb állás nem „Stop"
const MOVE_KMH = 5;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── Idő (Europe/Bucharest) ───────────────────────────────────
const _dtf = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
function tzOffsetMin(ms) {
  const p = {};
  for (const x of _dtf.formatToParts(new Date(ms))) p[x.type] = x.value;
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second);
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60000);
}
const _dayFmt = new Intl.DateTimeFormat('sv-SE', { timeZone: TZ });
function localDay(ms) { return _dayFmt.format(new Date(ms)); }
function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
function dayStartMs(day) {
  const [y, m, d] = day.split('-').map(Number);
  let g = Date.UTC(y, m - 1, d);
  for (let i = 0; i < 2; i++) g = Date.UTC(y, m - 1, d) - tzOffsetMin(g) * 60000;
  return g;
}
function isDay(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(Date.parse(s + 'T00:00:00Z')); }

// ── Geometria ────────────────────────────────────────────────
function distM(a, b) {
  const R = 6371000, rad = (x) => x * Math.PI / 180;
  const dLat = rad(b[1] - a[1]), dLng = rad(b[2] - a[2]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}
function sumKm(pts, i0, i1) {
  let m = 0;
  for (let i = (i0 || 0) + 1; i <= (i1 == null ? pts.length - 1 : i1); i++) m += distM(pts[i - 1], pts[i]);
  return m / 1000;
}
// Google polyline (precision 6) — a kliens dekódolja
function encodePolyline(coords, precision) {
  const f = Math.pow(10, precision || 6);
  let out = '', pLat = 0, pLng = 0;
  const enc = (v) => { v = v < 0 ? ~(v << 1) : (v << 1); let s = ''; while (v >= 0x20) { s += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
  for (const [lat, lng] of coords) {
    const a = Math.round(lat * f), b = Math.round(lng * f);
    out += enc(a - pLat) + enc(b - pLng); pLat = a; pLng = b;
  }
  return out;
}

// Az encodePolyline párja: kódolt sor → [[lat,lng], ...]
function decodePolyline(str, precision) {
  const f = Math.pow(10, precision || 6);
  const out = [];
  let idx = 0, lat = 0, lng = 0;
  const s = String(str || '');
  while (idx < s.length) {
    let b, sh = 0, r = 0;
    do { b = s.charCodeAt(idx++) - 63; r |= (b & 0x1f) << sh; sh += 5; } while (b >= 0x20 && idx < s.length);
    lat += (r & 1) ? ~(r >> 1) : (r >> 1);
    sh = 0; r = 0;
    do { b = s.charCodeAt(idx++) - 63; r |= (b & 0x1f) << sh; sh += 5; } while (b >= 0x20 && idx < s.length);
    lng += (r & 1) ? ~(r >> 1) : (r >> 1);
    out.push([lat / f, lng / f]);
  }
  return out;
}

// ── CargoTrack rekord → tömör pont ──────────────────────────
function num(v, dec) { const n = parseFloat(v); if (!isFinite(n)) return null; const f = Math.pow(10, dec); return Math.round(n * f) / f; }
// Az eszközök eltérő néven küldik a mezőket — az első nem üres számot vesszük
const MILEAGE_KEYS = ['mileage', 'can_mileage', 'odometer', 'total_mileage', 'can_odometer', 'virtual_odometer'];
const FUEL_USED_KEYS = ['fuel_consumption', 'can_fuel_consumption', 'total_fuel_used', 'can_total_fuel_used', 'fuel_used', 'fuel_consumed'];
const FUEL_LEVEL_KEYS = ['fuel_level', 'can_fuel_level', 'fuel_level_l', 'fuel_tank_level', 'can_fuel_level_l', 'fuel'];
function pick(calc, raw, keys) {
  for (const src of [calc, raw]) {
    if (!src) continue;
    for (const k of keys) {
      const v = src[k];
      const n = parseFloat(v && typeof v === 'object' ? v.value : v);
      if (isFinite(n)) return n;
    }
  }
  return null;
}
// Hány mezőt tud egy pont (azonos időpontnál a teljesebb rekordot tartjuk meg)
function richness(p) { let n = 0; for (let i = 5; i < p.length; i++) if (p[i] != null) n++; return n; }
// Régi formátumú (tartály-szint nélküli) nap — újra kell tölteni
function needsUpgrade(pts) { return Array.isArray(pts) && pts.length > 0 && pts.some((p) => p.length < 9); }

function normalizeItem(it) {
  if (!it) return null;
  const pos = it.position || {};
  const lat = parseFloat(pos.latitude), lng = parseFloat(pos.longitude);
  if (!isFinite(lat) || !isFinite(lng) || (Math.abs(lat) < 0.001 && Math.abs(lng) < 0.001)) return null;
  const t = Math.floor(Date.parse(it.datetime) / 1000);
  if (!isFinite(t)) return null;
  const calc = (it.inputs && it.inputs.calculated_inputs) || it.calculated_inputs || {};
  const raw = (it.inputs && it.inputs.raw_inputs) || it.raw_inputs || {};
  const ig = it.ignition_status;
  const ign = ig == null ? null : ((ig === true || ig === 1 || String(ig).toLowerCase() === 'on' || String(ig) === '1') ? 1 : 0);
  return [t, num(lat, 5), num(lng, 5), num(pos.speed, 0), ign,
    num(pick(calc, raw, MILEAGE_KEYS), 1), num(pick(calc, raw, FUEL_USED_KEYS), 2),
    num(pick(calc, raw, FUEL_LEVEL_KEYS), 1), num(pos.direction != null ? pos.direction : pos.course, 0)];
}

// Rendezés + duplikátum-szűrés + GPS-ugrások kiszűrése (>180 km/h látszólagos sebesség)
function cleanPoints(pts) {
  const sorted = (pts || []).filter(Boolean).slice().sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const p of sorted) {
    const last = out[out.length - 1];
    if (last && last[0] === p[0]) {
      if (richness(p) > richness(last) || p.length > last.length) out[out.length - 1] = p;
      continue;
    }
    if (last) {
      const dt = p[0] - last[0];
      if (dt > 0 && dt < 1800 && distM(last, p) / dt * 3.6 > 180) continue;
    }
    out.push(p);
  }
  return out;
}

// Időablak összes rekordja: 3 órás darabokban; ha egy darab eléri a 1000-es
// limitet és nincs lapozó-token, kettébontjuk.
async function fetchRange(apiKey, objectId, fromMs, toMs, opts) {
  const pause = (opts && opts.pauseMs != null) ? opts.pauseMs : CT_PAUSE_MS;
  const iso = (ms) => new Date(ms).toISOString();
  async function win(a, b, depth) {
    const first = await ct.getCoordinates(apiKey, objectId, iso(a), iso(b));
    if (pause) await sleep(pause);
    let items = first.items, tok = first.continuation_token, guard = 0;
    while (tok && guard++ < 20) {
      const nx = await ct.getCoordinates(apiKey, objectId, iso(a), iso(b), tok);
      if (pause) await sleep(pause);
      items = items.concat(nx.items); tok = nx.continuation_token;
    }
    if (!first.continuation_token && items.length >= 1000 && (b - a) > 10 * 60000 && depth < 8) {
      const mid = a + Math.floor((b - a) / 2);
      return (await win(a, mid, depth + 1)).concat(await win(mid, b, depth + 1));
    }
    return items;
  }
  const out = [];
  const STEP = 3 * 3600 * 1000;
  for (let a = fromMs; a < toMs; a += STEP) {
    const items = await win(a, Math.min(toMs, a + STEP), 0);
    for (const it of items) { const p = normalizeItem(it); if (p) out.push(p); }
  }
  return out;
}

// Pontok összefésülése egy nap sorába (upsert); a fetched_until előre lép.
async function mergeDay(cid, plate, objectId, day, newPts, fetchedUntilMs, markComplete, opts) {
  const ds = dayStartMs(day), de = dayStartMs(addDays(day, 1));
  const inDay = (newPts || []).filter((p) => p[0] * 1000 >= ds && p[0] * 1000 < de);
  let pts = [];
  // replace: teljes napi újratöltés — a régi (hiányos) pontokat eldobjuk, ha jött új adat
  if (!(opts && opts.replace && inDay.length)) {
    const r = await pool.query(`SELECT points_json FROM gps_track_days WHERE company_id=$1 AND rendszam=$2 AND day=$3`, [cid, plate, day]);
    if (r.rows.length) { try { pts = JSON.parse(r.rows[0].points_json || '[]'); } catch (_) { pts = []; } }
  }
  const merged = cleanPoints(pts.concat(inDay));
  const fmt = needsUpgrade(merged) ? 1 : 2;
  await pool.query(
    `INSERT INTO gps_track_days (company_id, rendszam, object_id, day, points_json, point_count, fetched_until, complete, fmt, updated_at, points_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,NOW(),NOW())
     ON CONFLICT (company_id, rendszam, day) DO UPDATE SET
       points_at = CASE WHEN gps_track_days.point_count IS DISTINCT FROM EXCLUDED.point_count
                        THEN NOW() ELSE COALESCE(gps_track_days.points_at, gps_track_days.updated_at) END,
       points_json = EXCLUDED.points_json, point_count = EXCLUDED.point_count, object_id = EXCLUDED.object_id,
       fmt = EXCLUDED.fmt,
       fetched_until = GREATEST(COALESCE(gps_track_days.fetched_until, EXCLUDED.fetched_until), EXCLUDED.fetched_until),
       complete = gps_track_days.complete OR EXCLUDED.complete,
       matched_at = CASE WHEN EXCLUDED.complete AND NOT gps_track_days.complete THEN NULL ELSE gps_track_days.matched_at END,
       -- csak valódi új / változott pontsor jelent „frissült" napot: erre fut újra a határátlépés-
       -- felismerő és az üzemanyag-riasztó (korábban 15 percenként üres körben is → DB-forgalom)
       updated_at = CASE WHEN gps_track_days.point_count IS DISTINCT FROM EXCLUDED.point_count
                           OR gps_track_days.points_json IS DISTINCT FROM EXCLUDED.points_json
                         THEN NOW() ELSE gps_track_days.updated_at END`,
    [cid, plate, objectId || null, day, JSON.stringify(merged), merged.length, new Date(fetchedUntilMs).toISOString(), !!markComplete, fmt]);
  return merged.length;
}

// Régi formátumú nap teljes újratöltése (tartály-szint + irány pótlása). Az
// illesztést nem bántja: a pont-sor ugyanaz, csak gazdagabb.
async function upgradeDay(cid, apiKey, plate, objectId, day, fetchOpts) {
  const now = Date.now();
  const ds = dayStartMs(day), de = Math.min(dayStartMs(addDays(day, 1)), now);
  if (de <= ds) return 0;
  const pts = await fetchRange(apiKey, objectId, ds, de, fetchOpts);
  if (!pts.length) return 0;
  return mergeDay(cid, plate, objectId, day, pts, de, de >= dayStartMs(addDays(day, 1)), { replace: true });
}

// Hiányzó (még sosem letöltött) múltbeli napok visszatöltése a legfrissebbtől
// visszafelé. Az üres nap is sort kap (point_count=0, complete) → nem próbáljuk újra.
// Megőrzés + visszatöltési mélység (alap 2 év); a visszatöltés sosem mehet a megőrzés elé
const RETENTION_DAYS = Math.max(35, parseInt(process.env.GPS_TRACK_RETENTION_DAYS, 10) || 730);
const HISTORY_DAYS = Math.max(1, Math.min(RETENTION_DAYS, parseInt(process.env.GPS_TRACK_HISTORY_DAYS, 10) || 730));

async function missingDays(cid, plate, fromDay, toDay) {
  if (toDay < fromDay) return [];
  const r = await pool.query(
    `SELECT g.d::date::text AS day FROM generate_series($3::date, $4::date, interval '1 day') AS g(d)
      WHERE NOT EXISTS (SELECT 1 FROM gps_track_days t WHERE t.company_id=$1 AND t.rendszam=$2 AND t.day=g.d::date)
      ORDER BY g.d DESC`, [cid, plate, fromDay, toDay]);
  return r.rows.map((x) => x.day);
}
async function backfillDays(cid, apiKey, plate, objectId, fromDay, toDay, limit, fetchOpts) {
  const yesterday = addDays(localDay(Date.now()), -1);
  const days = await missingDays(cid, plate, fromDay, toDay < yesterday ? toDay : yesterday);
  let done = 0;
  for (const day of days.slice(0, Math.max(0, limit))) {
    const ds = dayStartMs(day), de = dayStartMs(addDays(day, 1));
    let pts;
    try { pts = await fetchRange(apiKey, objectId, ds, de, fetchOpts); }
    catch (e) {
      // a szolgáltató erre a napra végleges hibát ad (pl. túl régi) → üres napként jelöljük, nem próbáljuk újra
      if (e && [400, 404, 422].includes(e.status)) pts = [];
      else throw e;
    }
    await mergeDay(cid, plate, objectId, day, pts, de, true);
    done++;
  }
  return { done, left: Math.max(0, days.length - done) };
}

// ── Késve érkező pontok pótlása ──────────────────────────────
// A nyomkövető térerő nélkül (külföldön roaming nélkül, alagútban, kikapcsolt SIM)
// TÁROLJA a pontokat, és később tölti fel — az eredeti időbélyeggel. A gyűjtő egy
// lezárt napot csak egyszer tölt újra (6 órával a nap vége után); ami ennél később
// érkezik, eddig végleg kimaradt (pl. a hazaút határátlépése). Ezért a friss
// (≤ HEAL_DAYS napos), gyanúsan hiányos napokat ritkuló ütemben újra letöltjük, és
// az új pontokat hozzáfésüljük (a meglévők megmaradnak).
const HEAL_DAYS = 7;
const HEAL_STEPS_H = [12, 24, 48, 96, 168];   // a nap vége után ennyi órával próbáljuk újra
const HEAL_HOLE_SEC = 30 * 60;                // ekkora kiesés …
const HEAL_HOLE_M = 3000;                     // … ennyi elmozdulással gyanús (menet közben nem jött adat)
const HEAL_MOVE_KMH = 5;
// Hiányos-e a nap: üres; menet közbeni kiesés; vagy menet közben kezdődik / ér véget az adat.
function healSuspicious(pts, day) {
  const p = (Array.isArray(pts) ? pts : [])
    .filter((x) => Array.isArray(x) && isFinite(x[0]) && isFinite(x[1]) && isFinite(x[2]))
    .sort((a, b) => a[0] - b[0]);
  if (!p.length) return true;
  for (let i = 1; i < p.length; i++) {
    if (p[i][0] - p[i - 1][0] >= HEAL_HOLE_SEC && distM(p[i - 1], p[i]) >= HEAL_HOLE_M) return true;
  }
  const ds = dayStartMs(day) / 1000, de = dayStartMs(addDays(day, 1)) / 1000;
  const f = p[0], l = p[p.length - 1];
  if (f[0] - ds >= HEAL_HOLE_SEC && f[3] != null && f[3] >= HEAL_MOVE_KMH) return true;
  if (de - l[0] >= HEAL_HOLE_SEC && l[3] != null && l[3] >= HEAL_MOVE_KMH) return true;
  return false;
}
// Egy esedékes nap pótlása járművenként (a legfrissebb elöl). Visszatér: null (nincs
// esedékes nap) | { day, suspicious, before, after }.
const HEAL_DUE_SQL = `(day + 1)::timestamp + (CASE COALESCE(heal_count, 0)
    WHEN 0 THEN ${HEAL_STEPS_H[0]} WHEN 1 THEN ${HEAL_STEPS_H[1]} WHEN 2 THEN ${HEAL_STEPS_H[2]}
    WHEN 3 THEN ${HEAL_STEPS_H[3]} ELSE ${HEAL_STEPS_H[4]} END) * INTERVAL '1 hour'`;
async function healOne(cid, apiKey, plate, objectId, nowMs, fetchOpts) {
  const now = nowMs || Date.now();
  const today = localDay(now);
  const r = await pool.query(
    `SELECT day::text AS day, points_json, point_count FROM gps_track_days
      WHERE company_id=$1 AND rendszam=$2 AND complete = true
        AND day >= $3::date AND day < $4::date AND COALESCE(heal_count, 0) < $5
        AND ${HEAL_DUE_SQL} <= ($6::timestamptz AT TIME ZONE '${TZ}')
      ORDER BY day DESC LIMIT 1`,
    [cid, plate, addDays(today, -HEAL_DAYS), today, HEAL_STEPS_H.length, new Date(now).toISOString()]);
  const row = r.rows[0];
  if (!row) return null;
  let pts = [];
  try { pts = JSON.parse(row.points_json || '[]'); } catch (_) { pts = []; }
  if (!healSuspicious(pts, row.day)) {
    // rendben lévő nap → többé nem nézzük
    await pool.query(`UPDATE gps_track_days SET heal_count=$4, heal_at=NOW() WHERE company_id=$1 AND rendszam=$2 AND day=$3`,
      [cid, plate, row.day, HEAL_STEPS_H.length]);
    return { day: row.day, suspicious: false, before: Number(row.point_count) || 0, after: Number(row.point_count) || 0 };
  }
  const ds = dayStartMs(row.day), de = dayStartMs(addDays(row.day, 1));
  const fresh = await fetchRange(apiKey, objectId, ds, de, fetchOpts);
  const after = fresh.length ? await mergeDay(cid, plate, objectId, row.day, fresh, de, true) : (Number(row.point_count) || 0);
  await pool.query(
    `UPDATE gps_track_days SET heal_count = COALESCE(heal_count, 0) + 1, heal_at = NOW() WHERE company_id=$1 AND rendszam=$2 AND day=$3`,
    [cid, plate, row.day]);
  return { day: row.day, suspicious: true, before: Number(row.point_count) || 0, after };
}

// ── Menet / állás bontás ─────────────────────────────────────
function isMoving(p) { return p[3] != null ? p[3] >= MOVE_KMH : false; }
// endMs: a nap/időszak vége (a záró állás eddig tart, de a jelenig legfeljebb)
function detectStops(pts, endSec) {
  const stops = [], n = pts.length;
  let i = 0;
  while (i < n) {
    if (isMoving(pts[i])) { i++; continue; }
    let j = i;
    while (j + 1 < n && !isMoving(pts[j + 1]) && distM(pts[i], pts[j + 1]) < 300) j++;
    const to = (j + 1 < n) ? pts[j + 1][0] : Math.max(pts[j][0], endSec || pts[j][0]);
    if (to - pts[i][0] >= STOP_MIN_SEC) stops.push({ from: pts[i][0], to, lat: pts[i][1], lng: pts[i][2], i0: i, i1: j });
    i = j + 1;
  }
  // Két mozgó pont közötti hosszú adathiány közel azonos helyen = állás
  for (let k = 1; k < n; k++) {
    const dt = pts[k][0] - pts[k - 1][0];
    if (dt >= STOP_MIN_SEC && isMoving(pts[k - 1]) && distM(pts[k - 1], pts[k]) < 300) {
      stops.push({ from: pts[k - 1][0], to: pts[k][0], lat: pts[k - 1][1], lng: pts[k - 1][2], i0: k - 1, i1: k - 1 });
    }
  }
  return stops.sort((a, b) => a.from - b.from);
}

function odoDelta(pts, i0, i1, max) {
  let a = null, b = null;
  for (let i = i0; i <= i1; i++) if (pts[i][5] != null) { a = pts[i][5]; break; }
  for (let i = i1; i >= i0; i--) if (pts[i][5] != null) { b = pts[i][5]; break; }
  if (a == null || b == null) return null;
  const d = b - a;
  return (d >= 0 && d < (max || 3000)) ? Math.round(d * 100) / 100 : null;
}
function fuelDelta(pts, i0, i1, max) {
  let a = null, b = null;
  for (let i = i0; i <= i1; i++) if (pts[i][6] != null) { a = pts[i][6]; break; }
  for (let i = i1; i >= i0; i--) if (pts[i][6] != null) { b = pts[i][6]; break; }
  if (a == null || b == null) return null;
  const d = b - a;
  return (d >= 0 && d < (max || 3000)) ? Math.round(d * 100) / 100 : null;
}

// Fogyasztás a tartály-szintből (ha nincs fogyasztás-számláló, vagy ellenőrzésnek):
// fogyasztás = kezdő szint − záró szint + tankolások. A szint zajos (két tartály,
// két szonda, lejtőn átfolyik az üzemanyag), ezért 7 pontos medián-simítás, és
// minden tankolás/veszteség-jelöltet ellenőrzünk:
//  - tankolás: ≥ REFUEL_MIN_L, álló helyzetben (a jármű ≤ 1 km-t mozdult), és a
//    szint utána nem esik vissza (a menet-fogyasztással korrigálva);
//  - veszteség: álló helyzetben ≥ LOSS_MIN_L, menet közben ≥ LOSS_MOVING_MIN_L a
//    várható fogyasztáson felül, és a szint a következő ~40 km-en NEM tér vissza
//    (a lejtő/billenés okozta „átfolyás" sík úton visszaáll → nem veszteség).
const REFUEL_MIN_L = 50;             // a cég 50 L alatt nem tankol
const REFUEL_MAX_MOVE_KM = 1;        // tankolás közben a jármű áll
const LOSS_MIN_L = 20;               // álló helyzetű (leszívás) veszteség küszöbe
const LOSS_MOVING_MIN_L = 40;        // menet közbeni csökkenés küszöbe (dőlés-zaj miatt magasabb)
const LOSS_STATIONARY_KM = 0.5;
const LOSS_WINDOW_S = 1800;          // a csökkenés legfeljebb ennyi idő alatt történik
const LOSS_HOLD_S = 900;             // utána ennyi ideig nem tér vissza (nem érzékelő-lötyögés)
const LOSS_L_PER_KM = 0.5;           // bőven számolt menet-fogyasztás, amit nem tekintünk veszteségnek
const RECHECK_L_PER_KM = 0.35;       // a visszatérés-ellenőrzés korrekciója (tipikus kamion-fogyasztás)
const RECHECK_KM = 40;               // ennyi km-en (vagy RECHECK_S időn) belül nézzük, visszaáll-e
const RECHECK_S = 3 * 3600;
const RECHECK_MIN_PTS = 5;
function levelFuel(pts, i0, i1) {
  if (i0 == null) i0 = 0;
  if (i1 == null) i1 = pts.length - 1;
  const arr = [];
  for (let i = i0; i <= i1; i++) { const p = pts[i]; if (p && p[7] != null && p[7] >= 0) arr.push(p); }
  if (arr.length < 2) return null;
  const n = arr.length, W = 3;
  // a simító ablak nem nyúlik át hirtelen emelkedésen (tankolás közben ≥15 L / minta)
  const piece = new Array(n).fill(0);
  for (let k = 1; k < n; k++) piece[k] = piece[k - 1] + ((Math.abs(arr[k][7] - arr[k - 1][7]) >= 15) ? 1 : 0);
  const s = arr.map((_, k) => {
    const w = [];
    for (let j = Math.max(0, k - W); j <= Math.min(n - 1, k + W); j++) if (piece[j] === piece[k]) w.push(arr[j][7]);
    w.sort((a, b) => a - b);
    return w[Math.floor(w.length / 2)];
  });
  const cum = new Array(n).fill(0);
  for (let k = 1; k < n; k++) cum[k] = cum[k - 1] + distM(arr[k - 1], arr[k]) / 1000;
  // A „from" pont utáni szakasz (max. RECHECK_KM / RECHECK_S, egy esetleges tankolásig)
  // fogyasztással korrigált szintjeinek mediánja — a lejtő-zaj kiszűréséhez.
  const after = (from, stopAt) => {
    const v = [];
    for (let m = from + 1; m < n && (stopAt == null || m < stopAt); m++) {
      const dkm = cum[m] - cum[from];
      if (dkm > RECHECK_KM || arr[m][0] - arr[from][0] > RECHECK_S) break;
      v.push(s[m] + dkm * RECHECK_L_PER_KM);
    }
    if (v.length < RECHECK_MIN_PTS) return null;
    v.sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)];
  };
  const refuels = [], refuelIdx = [];
  let low = s[0], lowIdx = 0;
  for (let k = 1; k < n; k++) {
    if (s[k] < low) { low = s[k]; lowIdx = k; continue; }
    if (s[k] - low >= REFUEL_MIN_L) {
      let peak = s[k], pk = k;
      for (let m = k + 1; m < n && arr[m][0] - arr[k][0] <= 1800; m++) if (s[m] > peak) { peak = s[m]; pk = m; }
      const gain = peak - low;
      // az emelkedés kezdete: az utolsó pont, ahol a szint még a mélypont közelében volt
      let rise = lowIdx;
      for (let j = k - 1; j > lowIdx; j--) if (s[j] <= low + 5) { rise = j; break; }
      const still = cum[pk] - cum[rise] <= REFUEL_MAX_MOVE_KM;
      const med = after(pk);
      const holds = med == null || med - low >= Math.max(REFUEL_MIN_L, gain * 0.5);
      if (still && holds) {
        const at = arr[lowIdx];
        refuels.push({ t: arr[k][0], lat: at[1], lng: at[2], liters: Math.round(gain * 10) / 10, before: low, after: peak });
        refuelIdx.push(lowIdx);
      }
      k = pk; low = peak; lowIdx = pk;
    }
  }
  const nextRefuel = (i) => { for (const r of refuelIdx) if (r > i) return r; return null; };
  const losses = [];
  for (let k = 0; k < n - 1;) {
    let minV = s[k], mi = k;
    for (let m = k + 1; m < n && arr[m][0] - arr[k][0] <= LOSS_WINDOW_S; m++) if (s[m] < minV) { minV = s[m]; mi = m; }
    if (mi > k && s[k] - minV >= LOSS_MIN_L) {
      // a csökkenés folytatódik? — egy eseményként vesszük a teljes leeresztést
      for (let ext = true; ext;) {
        ext = false;
        for (let m = mi + 1; m < n && arr[m][0] - arr[mi][0] <= 300; m++) if (s[m] < minV - 3) { minV = s[m]; mi = m; ext = true; break; }
      }
      // a kezdőpont a csökkenés tényleges eleje
      while (k + 1 < mi && s[k + 1] >= s[k] - 1) k++;
      const drop = s[k] - minV;
      const km = cum[mi] - cum[k];
      const excess = drop - km * LOSS_L_PER_KM;
      const need = km <= LOSS_STATIONARY_KM ? LOSS_MIN_L : LOSS_MOVING_MIN_L;
      let back = minV;
      for (let m = mi + 1; m < n && arr[m][0] - arr[mi][0] <= LOSS_HOLD_S; m++) if (s[m] > back) back = s[m];
      const med = after(mi, nextRefuel(mi));
      const recovered = med != null && med - minV >= drop * 0.5;
      if (excess >= need && back - minV < 5 && !recovered) {
        const at = arr[mi];
        losses.push({ t: arr[mi][0], from_t: arr[k][0], lat: at[1], lng: at[2], liters: Math.round(drop * 10) / 10,
          before: s[k], after: minV, moving: km > LOSS_STATIONARY_KM });
        k = mi; continue;
      }
    }
    k++;
  }
  const added = refuels.reduce((a, r) => a + r.liters, 0);
  const lost = losses.reduce((a, r) => a + r.liters, 0);
  // a veszteség nem fogyasztás — külön jelezzük
  const used = Math.max(0, s[0] - s[n - 1] + added - lost);
  return { used: Math.round(used * 100) / 100, start: s[0], end: s[n - 1], refuels, losses, lost: Math.round(lost * 10) / 10 };
}

// A kattintott helyhez legközelebbi pont (a nap pontjai közül)
function nearestPoint(pts, lat, lng) {
  let best = -1, bd = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const d = distM(pts[i], [0, lat, lng]);
    if (d < bd) { bd = d; best = i; }
  }
  return best < 0 ? null : { i: best, dist_m: Math.round(bd) };
}

// Menetek (két állás között) + állások — a CargoTrack „Start/Stop" listájához
function buildTimeline(pts, endSec) {
  if (!pts.length) return { trips: [], stops: [] };
  const stops = detectStops(pts, endSec);
  const trips = [];
  let cur = 0;
  const pushTrip = (i0, i1) => {
    if (i1 <= i0) return;
    const km_gps = Math.round(sumKm(pts, i0, i1) * 100) / 100;
    if (km_gps < 0.05) return;
    let la0 = Infinity, la1 = -Infinity, ln0 = Infinity, ln1 = -Infinity;
    for (let i = i0; i <= i1; i++) { la0 = Math.min(la0, pts[i][1]); la1 = Math.max(la1, pts[i][1]); ln0 = Math.min(ln0, pts[i][2]); ln1 = Math.max(ln1, pts[i][2]); }
    const lf = levelFuel(pts, i0, i1);
    trips.push({ from: pts[i0][0], to: pts[i1][0], km_gps, km_odo: odoDelta(pts, i0, i1), fuel: fuelDelta(pts, i0, i1),
      fuel_level_used: lf ? lf.used : null, bbox: [la0, ln0, la1, ln1] });
  };
  // menet = az előző állás utolsó pontjától a következő állás első pontjáig
  for (const s of stops) {
    if (s.i0 < cur) continue;
    pushTrip(cur, s.i0);
    cur = Math.max(cur, s.i1);
  }
  pushTrip(cur, pts.length - 1);
  return { trips, stops: stops.map((s) => ({ from: s.from, to: s.to, lat: s.lat, lng: s.lng })) };
}

// ── Úthálózatra illesztés (OSRM) ─────────────────────────────
async function osrmGet(url) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 25000);
    try {
      const res = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': UA } });
      if (res.status === 429 && attempt === 0) { await sleep(3000); continue; }
      let body; try { body = await res.json(); } catch (_) { body = {}; }
      return body;
    } catch (_) {
      if (attempt === 0) { await sleep(1500); continue; }
      return null;
    } finally { clearTimeout(t); }
  }
  return null;
}

// Egy nap pontjainak illesztése → { segments:[{p,k}], km_road, km_raw, source }
async function matchPoints(pts, opts) {
  const pause = (opts && opts.pauseMs != null) ? opts.pauseMs : OSRM_PAUSE_MS;
  const get = (opts && opts.get) || osrmGet;
  const res = { segments: [], km_road: 0, km_raw: Math.round(sumKm(pts) * 100) / 100, source: 'osrm' };
  if (pts.length < 2) { res.km_road = 0; return res; }
  // ritkítás: álló helyzetű „remegés" ki (≥25 m elmozdulás kell)
  const thin = [pts[0]];
  for (let i = 1; i < pts.length; i++) if (distM(thin[thin.length - 1], pts[i]) >= 25) thin.push(pts[i]);
  if (thin.length < 2) return res;
  // futamok: hosszú adathiány (≥30 perc) új futamot kezd
  const runs = [[thin[0]]];
  for (let i = 1; i < thin.length; i++) {
    if (thin[i][0] - thin[i - 1][0] >= 1800) runs.push([]);
    runs[runs.length - 1].push(thin[i]);
  }
  let usedRaw = false, usedOsrm = false, firstCall = true;
  const call = async (url) => { if (!firstCall && pause) await sleep(pause); firstCall = false; return get(url); };
  const rawSeg = (arr) => { res.segments.push({ p: encodePolyline(arr.map((p) => [p[1], p[2]])), k: 'r' }); res.km_road += sumKm(arr); usedRaw = true; };
  let prevEnd = null;
  for (const run of runs) {
    // adathiány áthidalása az úton (ha közben elmozdult)
    if (prevEnd && run.length && distM(prevEnd, run[0]) > 500) {
      const b = await call(`${OSRM}/route/v1/driving/${prevEnd[2]},${prevEnd[1]};${run[0][2]},${run[0][1]}?overview=full&geometries=polyline6`);
      if (b && b.code === 'Ok' && b.routes && b.routes[0]) {
        res.segments.push({ p: b.routes[0].geometry, k: 'g' }); res.km_road += b.routes[0].distance / 1000;
      } else rawSeg([prevEnd, run[0]]);
    }
    if (run.length >= 2) {
      for (let s = 0; s < run.length - 1; s += MATCH_CHUNK - 1) {
        const chunk = run.slice(s, s + MATCH_CHUNK);
        if (chunk.length < 2) break;
        const coords = chunk.map((p) => p[2] + ',' + p[1]).join(';');
        const ts = []; let lastT = 0;
        for (const p of chunk) { const tt = Math.max(p[0], lastT + 1); ts.push(tt); lastT = tt; }
        const rad = chunk.map(() => 25).join(';');
        const b = await call(`${OSRM}/match/v1/driving/${coords}?timestamps=${ts.join(';')}&radiuses=${rad}&overview=full&geometries=polyline6&gaps=split&tidy=true`);
        const rawKm = sumKm(chunk);
        const mm = (b && b.code === 'Ok' && Array.isArray(b.matchings)) ? b.matchings : null;
        const mKm = mm ? mm.reduce((a, m) => a + (m.distance || 0), 0) / 1000 : 0;
        if (mm && mm.length && (rawKm < 0.2 || (mKm >= rawKm * 0.9 && mKm <= rawKm * 2.0 + 0.5))) {
          for (const m of mm) res.segments.push({ p: m.geometry, k: 'm' });
          res.km_road += mKm; usedOsrm = true;
        } else rawSeg(chunk);
      }
    }
    prevEnd = run[run.length - 1];
  }
  res.km_road = Math.round(res.km_road * 100) / 100;
  res.source = usedOsrm ? (usedRaw ? 'mixed' : 'osrm') : 'raw';
  return res;
}

// Egy nap illesztése és mentése (ha változott)
const _matchLocks = new Set();
async function matchAndSaveDay(row, opts) {
  const key = row.company_id + '|' + row.rendszam + '|' + row.day;
  if (_matchLocks.has(key)) return null;
  _matchLocks.add(key);
  try {
    let pts = [];
    try { pts = JSON.parse(row.points_json || '[]'); } catch (_) {}
    const m = await matchPoints(pts, opts);
    await pool.query(
      `UPDATE gps_track_days SET segments=$4::jsonb, km_road=$5, km_raw=$6, match_source=$7, matched_count=$8, matched_at=NOW()
        WHERE company_id=$1 AND rendszam=$2 AND day=$3`,
      [row.company_id, row.rendszam, row.day, JSON.stringify(m.segments), m.km_road, m.km_raw, m.source, pts.length]);
    return m;
  } finally { _matchLocks.delete(key); }
}

// GPS pontok egy rendszámra egy napi ablakban (több napot összefűzve, időrendben).
// pts: [[t(sec), lat, lng, speed, ...]]. company_id-szűrt, rendszám-normalizált.
async function loadPoints(cid, plate, fromDay, toDay) {
  const norm = String(plate || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!norm) return [];
  const { rows } = await pool.query(
    `SELECT points_json FROM gps_track_days
      WHERE company_id=$1 AND UPPER(REGEXP_REPLACE(COALESCE(rendszam,''),'[^A-Za-z0-9]','','g'))=$2
        AND day BETWEEN $3::date AND $4::date ORDER BY day`, [cid, norm, fromDay, toDay]);
  let pts = [];
  for (const r of rows) {
    try { const p = JSON.parse(r.points_json || '[]'); if (Array.isArray(p)) pts = pts.concat(p); } catch (_) {}
  }
  pts.sort((a, b) => a[0] - b[0]);
  return pts;
}

module.exports = {
  loadPoints,
  TZ, tzOffsetMin, localDay, addDays, dayStartMs, isDay, distM, sumKm, encodePolyline, decodePolyline, normalizeItem, cleanPoints,
  fetchRange, mergeDay, upgradeDay, missingDays, backfillDays, RETENTION_DAYS, HISTORY_DAYS,
  healSuspicious, healOne, HEAL_DAYS, HEAL_STEPS_H, needsUpgrade, detectStops, buildTimeline, odoDelta, fuelDelta, levelFuel, nearestPoint, matchPoints, matchAndSaveDay,
};
