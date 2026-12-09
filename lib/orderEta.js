// ============================================================
//  VallorSoft — lib/orderEta.js
//  🛞 Fuvar ETA: mikor ér oda a sofőr a következő fel-/lerakóhoz.
//  Bemenet:
//   - a vontató ÉLŐ GPS-pozíciója (lib/vehiclePositions),
//   - HERE 40 t-s kamion-útvonal a pozíciótól a nyitott állomásokon át
//     (routeEstimate.estimateRoute — HERE nélkül NINCS becslés, OSRM soha),
//   - a sofőr tanult vezetési stílusa (driver_drive_profile: a HERE-menetidőhöz
//     mért szorzó + tipikus napi vezetési idő a GPS-előzményből),
//   - a sofőr eddigi útjai UGYANAZON a viszonylaton (pl. Brassó → Nagyvárad):
//     a korábbi utak tényleges időtartamának átlaga, a becslésbe keverve,
//   - a vezetési / pihenő-szabályok (EU 561/2006): 4,5 óra vezetés → 45 perc
//     szünet, napi vezetési idő után 11 óra pihenő. A mai vezetett időt és a
//     legutóbbi szünetet a GPS-pontsorból becsüljük (tachográfot nem látunk).
//  Csak becslés — a ± tartományt mindig mentjük és kiírjuk.
//  Minden lekérdezés company_id-szűrt, paraméteres.
// ============================================================
const pool = require('../db');
const gt = require('./gpsTrack');
const sm = require('./stopMatch');

const H = 3600;
const MAX_CONT_SEC = 4.5 * H;      // folyamatos vezetés a 45 perces szünetig
const BREAK_SEC = 45 * 60;
const DAILY_REST_SEC = 11 * H;
const DAILY_DRIVE_DEFAULT_H = 9;
const REST_DETECT_SEC = 9 * H;     // ennél hosszabb állás = napi pihenő (a GPS-ből)
const MOVE_KMH = 5;
const MAX_PT_GAP = 10 * 60;        // két pont között ennél nagyobb hézag nem menetidő
const MERGE_GAP = 5 * 60;          // rövid (lámpa, dugó) állás nem szakítja meg a menetet
const DWELL_DEFAULT_MIN = 60;      // rakodás / ürítés, ha nincs tanult érték
const STALE_GPS_SEC = 2 * H;
const AUTO_REFRESH_SEC = 3 * H;    // háttér: 3 óránként
const MANUAL_MIN_SEC = 2 * 60;     // kézi frissítés fuvaronként legfeljebb 2 percenként
const PROFILE_TTL_SEC = 7 * 24 * H;
const MAX_STOPS = 8;
// Éjszaka (alap 22:00–06:00, Europe/Bucharest) a HÁTTÉR nem frissít — a kézi 🔄 igen.
// ORDER_ETA_NIGHT="22-6" alakban állítható, "off" = kikapcsolva.
function nightWindow() {
  const v = String(process.env.ORDER_ETA_NIGHT || '22-6').trim().toLowerCase();
  if (v === 'off') return null;
  const m = v.match(/^(\d{1,2})-(\d{1,2})$/);
  return m ? [Number(m[1]) % 24, Number(m[2]) % 24] : [22, 6];
}
function isNight(ms) {
  const w = nightWindow();
  if (!w) return false;
  const hr = Number(new Intl.DateTimeFormat('en-GB', { timeZone: gt.TZ, hour: 'numeric', hourCycle: 'h23' })
    .format(new Date(ms == null ? Date.now() : ms)));
  return w[0] > w[1] ? (hr >= w[0] || hr < w[1]) : (hr >= w[0] && hr < w[1]);
}

const normPlate = (p) => String(p || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function median(arr) {
  const a = arr.filter((x) => isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

// ── GPS-pontsor → menet-szakaszok [[a,b],...] (sec), tiszta ──
function movingIntervals(pts) {
  const out = [];
  for (let i = 1; i < (pts || []).length; i++) {
    const p0 = pts[i - 1], p1 = pts[i];
    const dt = p1[0] - p0[0];
    if (!(dt > 0) || dt > MAX_PT_GAP) continue;
    const sp = Math.max(Number(p0[3]) || 0, Number(p1[3]) || 0);
    if (sp < MOVE_KMH) continue;
    const last = out[out.length - 1];
    if (last && p0[0] - last[1] <= MERGE_GAP) last[1] = p1[0];
    else out.push([p0[0], p1[0]]);
  }
  return out;
}
const movingSec = (iv) => iv.reduce((s, x) => s + (x[1] - x[0]), 0);

// ── Jelenlegi vezetési állapot a GPS-ből (tiszta) ──
// → { daily, cont, resumeAt (sec), lastMove (sec|null), resting }
function driveState(pts, nowSec, opts) {
  const iv = movingIntervals(pts);
  const st = { daily: 0, cont: 0, resumeAt: nowSec, lastMove: null, resting: false };
  if (!iv.length) return st;
  st.lastMove = iv[iv.length - 1][1];
  let contDone = false;
  for (let k = iv.length - 1; k >= 0; k--) {
    const d = iv[k][1] - iv[k][0];
    st.daily += d;
    if (!contDone) st.cont += d;
    if (k > 0) {
      const gap = iv[k][0] - iv[k - 1][1];
      if (gap >= BREAK_SEC) contDone = true;
      if (gap >= REST_DETECT_SEC) break;
    }
  }
  const idle = nowSec - st.lastMove;
  if (idle >= BREAK_SEC) st.cont = 0;
  if (idle >= REST_DETECT_SEC) { st.daily = 0; st.cont = 0; }
  else if (idle >= 3 * H) {
    // este / éjjel kezdett hosszú állás → napi pihenő folyamatban: a 11 óra végéig áll
    const hr = Number(new Intl.DateTimeFormat('en-GB', { timeZone: gt.TZ, hour: 'numeric', hourCycle: 'h23' })
      .format(new Date(st.lastMove * 1000)));
    if (hr >= 17 || hr < 5 || (opts && opts.forceRest)) {
      st.resting = true; st.daily = 0; st.cont = 0;
      st.resumeAt = Math.max(nowSec, st.lastMove + DAILY_REST_SEC);
    }
  }
  return st;
}

// ── Vezetés szimulálása szünetekkel / pihenőkkel (tiszta) ──
// state: { daily, cont } (sec) — módosul; → { at (sec), breaks:[{kind,at,sec}] }
function simulate(startSec, driveSec, state, dailyMaxSec) {
  let t = startSec, left = Math.max(0, driveSec);
  const breaks = [];
  const dayMax = dailyMaxSec || DAILY_DRIVE_DEFAULT_H * H;
  let guard = 0;
  while (left > 0 && guard++ < 200) {
    const can = Math.min(left, MAX_CONT_SEC - state.cont, dayMax - state.daily);
    if (can <= 0) {
      if (state.daily >= dayMax) {
        breaks.push({ kind: 'rest', at: t, sec: DAILY_REST_SEC });
        t += DAILY_REST_SEC; state.daily = 0; state.cont = 0;
      } else {
        breaks.push({ kind: 'break', at: t, sec: BREAK_SEC });
        t += BREAK_SEC; state.cont = 0;
      }
      continue;
    }
    t += can; left -= can; state.cont += can; state.daily += can;
  }
  return { at: t, breaks };
}

// ── Viszonylat-kulcs (első felrakó városa → utolsó lerakó városa) ──
function cityKey(loc) { return sm.norm(sm.cityQuery(loc || '')).replace(/\s+/g, ' ').trim(); }
function corridorKey(fromLoc, toLoc) {
  const a = cityKey(fromLoc), b = cityKey(toLoc);
  return a && b ? a + '→' + b : '';
}
// trips: [{ key, sec, km }] → { key: { n, avgSec, avgKm } } — tiszta; a kiugró utat (> 2× medián) kihagyja
function aggregateCorridors(trips) {
  const g = new Map();
  for (const t of trips || []) {
    if (!t.key || !(t.sec > 1800) || t.sec > 6 * 24 * H) continue;
    if (!g.has(t.key)) g.set(t.key, []);
    g.get(t.key).push(t);
  }
  const out = {};
  for (const [k, arr] of g) {
    const med = median(arr.map((x) => x.sec));
    const keep = arr.filter((x) => x.sec <= med * 2 && x.sec >= med / 2);
    if (!keep.length) continue;
    const kms = keep.map((x) => Number(x.km)).filter((x) => x > 0);
    out[k] = {
      n: keep.length,
      avgSec: Math.round(keep.reduce((s, x) => s + x.sec, 0) / keep.length),
      avgKm: kms.length ? Math.round(kms.reduce((s, x) => s + x, 0) / kms.length) : null,
    };
  }
  return out;
}
// A viszonylat-átlag súlya a becslésben: 1 út → 0,33, 3 → 0,6, 8+ → 0,8
const corridorWeight = (n) => (n > 0 ? Math.min(0.8, n / (n + 2)) : 0);

// Tervezett nap vége (Europe/Bucharest 23:59:59) sec-ben
function plannedEndSec(day) {
  const d = String(day || '').slice(0, 10);
  if (!gt.isDay(d)) return null;
  return Math.floor(gt.dayStartMs(gt.addDays(d, 1)) / 1000) - 1;
}
function statusOf(etaSec, uncSec, plannedEnd) {
  if (plannedEnd == null) return 'none';
  if (etaSec > plannedEnd) return 'late';
  if (etaSec + uncSec > plannedEnd) return 'risk';
  return 'ok';
}
const RANK = { late: 4, risk: 3, stale: 2, ok: 1, none: 0 };

// ── Tanult vezetési profil (DB + GPS) ──
async function learnProfile(cid, email) {
  const { rows } = await pool.query(
    `SELECT o.id, o.rendszam_camion, (o.route_geo->>'durationSeconds')::numeric AS here_sec,
            p.done_at AS t0, COALESCE(d.arrived_at, d.gps_arrived_at, d.done_at) AS t1
       FROM orders o
       JOIN LATERAL (SELECT done_at FROM order_stops s WHERE s.order_id=o.id AND s.kind='pickup' AND s.done_at IS NOT NULL
                      ORDER BY COALESCE(s.seq_index,999999), s.stop_index LIMIT 1) p ON true
       JOIN LATERAL (SELECT arrived_at, gps_arrived_at, done_at FROM order_stops s WHERE s.order_id=o.id AND s.kind='delivery'
                      ORDER BY COALESCE(s.seq_index,-1) DESC, s.stop_index DESC LIMIT 1) d ON true
      WHERE o.company_id=$1 AND LOWER(o.email_sofer)=LOWER($2) AND o.status='Finalizat'
        AND COALESCE(o.rendszam_camion,'') <> '' AND p.done_at > NOW() - INTERVAL '120 days'
      ORDER BY p.done_at DESC LIMIT 12`, [cid, email]);
  const factors = [], dayHours = [];
  let km = 0, sec = 0, n = 0;
  for (const r of rows) {
    const t0 = r.t0 && Math.floor(new Date(r.t0).getTime() / 1000);
    const t1 = r.t1 && Math.floor(new Date(r.t1).getTime() / 1000);
    if (!t0 || !t1 || t1 - t0 < 1800 || t1 - t0 > 6 * 24 * H) continue;
    let pts = [];
    try { pts = await gt.loadPoints(cid, r.rendszam_camion, gt.localDay(t0 * 1000), gt.localDay(t1 * 1000)); } catch (_) { pts = []; }
    pts = pts.filter((p) => p[0] >= t0 && p[0] <= t1);
    if (pts.length < 10) continue;
    const iv = movingIntervals(pts);
    const ms = movingSec(iv);
    if (ms < 1800) continue;
    n++;
    sec += ms; km += gt.sumKm(pts, 0, pts.length - 1);
    const hs = Number(r.here_sec);
    if (hs > 600) { const f = ms / hs; if (f > 0.6 && f < 2) factors.push(f); }
    // napi menetidő (csak a teljes napok — legalább 2 óra vezetés)
    const perDay = new Map();
    for (const x of iv) { const d = gt.localDay(x[0] * 1000); perDay.set(d, (perDay.get(d) || 0) + (x[1] - x[0])); }
    for (const v of perDay.values()) if (v >= 2 * H) dayHours.push(v / H);
  }
  const prof = {
    speed_factor: factors.length ? clamp(median(factors), 0.85, 1.5) : null,
    moving_kmh: sec > 0 ? Math.round((km / (sec / H)) * 10) / 10 : null,
    day_drive_h: dayHours.length >= 2 ? clamp(median(dayHours), 6, 10) : null,
    samples: n,
  };
  await pool.query(
    `INSERT INTO driver_drive_profile (company_id, driver_email, speed_factor, moving_kmh, day_drive_h, samples, updated_at)
     VALUES ($1, LOWER($2), $3, $4, $5, $6, NOW())
     ON CONFLICT (company_id, driver_email) DO UPDATE SET speed_factor=EXCLUDED.speed_factor, moving_kmh=EXCLUDED.moving_kmh,
       day_drive_h=EXCLUDED.day_drive_h, samples=EXCLUDED.samples, updated_at=NOW()`,
    [cid, email, prof.speed_factor, prof.moving_kmh, prof.day_drive_h, prof.samples]).catch(() => {});
  return prof;
}
async function getProfile(cid, email) {
  try {
    const r = await pool.query('SELECT * FROM driver_drive_profile WHERE company_id=$1 AND driver_email=LOWER($2)', [cid, email]);
    const row = r.rows[0];
    if (row && Date.now() - new Date(row.updated_at).getTime() < PROFILE_TTL_SEC * 1000) {
      return { speed_factor: row.speed_factor != null ? Number(row.speed_factor) : null,
        moving_kmh: row.moving_kmh != null ? Number(row.moving_kmh) : null,
        day_drive_h: row.day_drive_h != null ? Number(row.day_drive_h) : null, samples: row.samples || 0 };
    }
  } catch (_) { /* tábla még nincs */ }
  try { return await learnProfile(cid, email); }
  catch (e) { console.warn('[OrderEta] profil-tanulás hiba', e.message); return { samples: 0 }; }
}

// ── A sofőr korábbi útjai viszonylatonként (élőben az order_stops-ból) ──
async function driverCorridors(cid, email, excludeId) {
  const { rows } = await pool.query(
    `SELECT p.loc AS from_loc, d.loc AS to_loc, p.done_at AS t0,
            COALESCE(d.arrived_at, d.gps_arrived_at, d.done_at) AS t1,
            COALESCE((o.route_geo->>'loaded_km')::numeric, (o.route_geo->>'km')::numeric, o.km) AS km
       FROM orders o
       JOIN LATERAL (SELECT loc, done_at FROM order_stops s WHERE s.order_id=o.id AND s.kind='pickup'
                      ORDER BY COALESCE(s.seq_index,999999), s.stop_index LIMIT 1) p ON true
       JOIN LATERAL (SELECT loc, arrived_at, gps_arrived_at, done_at FROM order_stops s WHERE s.order_id=o.id AND s.kind='delivery'
                      ORDER BY COALESCE(s.seq_index,-1) DESC, s.stop_index DESC LIMIT 1) d ON true
      WHERE o.company_id=$1 AND LOWER(o.email_sofer)=LOWER($2) AND o.status='Finalizat' AND o.id <> $3
        AND p.done_at IS NOT NULL AND p.done_at > NOW() - INTERVAL '365 days'
      ORDER BY p.done_at DESC LIMIT 400`, [cid, email, excludeId || '']);
  const trips = rows.map((r) => {
    const t0 = r.t0 && new Date(r.t0).getTime(), t1 = r.t1 && new Date(r.t1).getTime();
    return { key: corridorKey(r.from_loc, r.to_loc), sec: t0 && t1 ? (t1 - t0) / 1000 : 0, km: r.km != null ? Number(r.km) : null };
  });
  return aggregateCorridors(trips);
}

// ── Egy fuvar ETA-ja ──
async function _save(cid, orderId, row, manual) {
  await pool.query(
    `INSERT INTO order_eta (order_id, company_id, ok, status, err, items, summary, gps_at, computed_at, manual_at)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,NOW(),$9)
     ON CONFLICT (order_id) DO UPDATE SET ok=EXCLUDED.ok, status=EXCLUDED.status, err=EXCLUDED.err, items=EXCLUDED.items,
       summary=EXCLUDED.summary, gps_at=EXCLUDED.gps_at, computed_at=NOW(),
       manual_at=COALESCE(EXCLUDED.manual_at, order_eta.manual_at)`,
    [orderId, cid, !!row.ok, row.status || 'none', row.err || null, JSON.stringify(row.items || []),
      JSON.stringify(row.summary || {}), row.gps_at || null, manual ? new Date() : null]);
}

async function computeForOrder(cid, orderId, opts) {
  const manual = !!(opts && opts.manual);
  const o = (await pool.query(
    `SELECT id, status, email_sofer, rendszam_camion, sofer_type FROM orders WHERE id=$1 AND company_id=$2`,
    [orderId, cid])).rows[0];
  if (!o) return { ok: false, err: 'not_found' };
  const fail = async (err, extra) => { const row = Object.assign({ ok: false, status: 'none', err }, extra || {}); await _save(cid, orderId, row, manual); return row; };
  if (!['Alocat', 'In Curs'].includes(o.status) || !o.email_sofer || !o.rendszam_camion) return fail('not_active');

  const re = require('./routeEstimate');
  try { await re.requireHere(cid); } catch (_) { return fail('no_here'); }

  const stops = (await pool.query(
    `SELECT id, kind, loc, firma, to_char(data,'YYYY-MM-DD') AS data, arrived_at, done_at, seq_index, stop_index
       FROM order_stops WHERE order_id=$1 AND company_id=$2
      ORDER BY COALESCE(seq_index,999999), (kind='pickup') DESC, stop_index`, [orderId, cid])).rows;
  const open = stops.filter((s) => !s.done_at && String(s.loc || '').trim()).slice(0, MAX_STOPS);
  if (!open.length) return fail('no_open_stop');

  // élő pozíció
  const vp = require('./vehiclePositions');
  let pos = null;
  try {
    const all = await vp.getPositions(cid);
    pos = (all.positions || []).find((p) => normPlate(p.rendszam) === normPlate(o.rendszam_camion)) || null;
  } catch (_) { pos = null; }
  if (!pos) return fail('no_gps');
  const nowSec = Math.floor(Date.now() / 1000);
  const gpsSec = pos.datetime ? Math.floor(new Date(pos.datetime).getTime() / 1000) : nowSec;
  const gpsAge = Math.max(0, nowSec - (isFinite(gpsSec) ? gpsSec : nowSec));

  // HERE kamion-útvonal: pozíció → nyitott állomások sorrendben
  let route;
  try {
    route = await re.estimateRoute([{ lat: pos.lat, lng: pos.lng, type: 'origin' }]
      .concat(open.map((s) => ({ address: s.loc, type: s.kind }))), cid, { attempts: manual ? 1 : 3 });
  } catch (e) { return fail(e && e.code === 'NO_HERE' ? 'no_here' : 'route_failed', { gps_at: pos.datetime || null }); }
  const legs = route.legs || [];
  if (legs.length !== open.length) return fail('route_failed', { gps_at: pos.datetime || null });

  // vezetési állapot az elmúlt ~36 óra GPS-éből + tanult profil + viszonylatok
  let pts = [];
  try { pts = await gt.loadPoints(cid, o.rendszam_camion, gt.localDay((nowSec - 36 * H) * 1000), gt.localDay(nowSec * 1000)); } catch (_) {}
  const st = driveState(pts.filter((p) => p[0] <= nowSec), nowSec);
  const prof = await getProfile(cid, o.email_sofer);
  const factor = prof.speed_factor || 1;
  const dayMax = Math.min(10, prof.day_drive_h || DAILY_DRIVE_DEFAULT_H) * H;
  let corridors = {};
  try { corridors = await driverCorridors(cid, o.email_sofer, orderId); } catch (_) {}
  let dwellMap = {};
  try { dwellMap = await require('./siteDwell').stats(cid); } catch (_) {}

  const state = { daily: st.daily, cont: st.cont };
  let t = Math.max(nowSec, st.resumeAt);
  const items = [];
  let kmLeft = 0, pickupDepart = null;
  const firstPickup = stops.find((s) => s.kind === 'pickup');
  const lastDelivery = [...stops].reverse().find((s) => s.kind === 'delivery');
  for (let i = 0; i < open.length; i++) {
    const s = open[i], leg = legs[i];
    kmLeft += leg.km || 0;
    const driveSec = Math.round((leg.durationSeconds || 0) * factor);
    let etaSec, breaks = [];
    if (i === 0 && s.arrived_at) {
      etaSec = Math.floor(new Date(s.arrived_at).getTime() / 1000);   // már ott van
    } else {
      const sim = simulate(t, driveSec, state, dayMax);
      etaSec = sim.at; breaks = sim.breaks;
    }
    let modelEta = etaSec, corridor = null;
    // a sofőr korábbi útjai ugyanezen a viszonylaton (az utolsó lerakónál)
    if (lastDelivery && s.id === lastDelivery.id && firstPickup) {
      const ck = corridorKey(firstPickup.loc, lastDelivery.loc);
      const c = ck && corridors[ck];
      if (c && c.n) {
        let cEta = null;
        if (firstPickup.done_at) {
          const t0 = Math.floor(new Date(firstPickup.done_at).getTime() / 1000);
          cEta = c.avgKm ? nowSec + Math.round(c.avgSec * clamp(kmLeft / c.avgKm, 0, 1.3)) : t0 + c.avgSec;
        } else if (pickupDepart) cEta = pickupDepart + c.avgSec;
        if (cEta && cEta > nowSec) {
          const w = corridorWeight(c.n);
          etaSec = Math.round(modelEta * (1 - w) + cEta * w);
          corridor = { key: ck, n: c.n, avg_h: Math.round(c.avgSec / 360) / 10, weight: Math.round(w * 100) / 100 };
        }
      }
    }
    const wCorr = corridor ? corridor.weight : 0;
    const uncSec = Math.min(6 * H, Math.round((15 * 60 + 0.12 * Math.max(0, etaSec - nowSec) + (gpsAge > STALE_GPS_SEC ? gpsAge / 2 : 0)) * (1 - wCorr / 2)));
    const plannedEnd = plannedEndSec(s.data);
    items.push({
      stop_id: s.id, kind: s.kind, loc: s.loc, firma: s.firma || null, planned: s.data || null,
      arrived: !!s.arrived_at, eta: new Date(etaSec * 1000).toISOString(), model_eta: new Date(modelEta * 1000).toISOString(),
      unc_min: Math.round(uncSec / 60), km: Math.round(kmLeft), drive_min: Math.round(driveSec / 60),
      breaks: breaks.map((b) => ({ kind: b.kind, at: new Date(b.at * 1000).toISOString(), min: Math.round(b.sec / 60) })),
      corridor, status: statusOf(etaSec, uncSec, plannedEnd),
    });
    // rakodás / ürítés a következő állomás előtt
    const dw = require('./siteDwell').lookup(dwellMap, s.kind, s.firma);
    const dwellSec = (dw ? dw.min : DWELL_DEFAULT_MIN) * 60;
    t = Math.max(etaSec, nowSec) + dwellSec;
    if (dwellSec >= BREAK_SEC) state.cont = 0;
    if (s.kind === 'pickup') pickupDepart = t;
  }
  let status = items.reduce((w, it) => (RANK[it.status] > RANK[w] ? it.status : w), 'none');
  if (gpsAge > STALE_GPS_SEC && RANK[status] < RANK.stale) status = 'stale';
  const row = {
    ok: true, status, items, gps_at: pos.datetime || null,
    summary: {
      lat: pos.lat, lng: pos.lng, speed: pos.speed != null ? Number(pos.speed) : null, gps_age_min: Math.round(gpsAge / 60),
      drive_today_min: Math.round(st.daily / 60), cont_min: Math.round(st.cont / 60), resting: st.resting,
      resume_at: st.resting ? new Date(st.resumeAt * 1000).toISOString() : null,
      factor: Math.round(factor * 100) / 100, profile_samples: prof.samples || 0,
      day_drive_h: Math.round(dayMax / 360) / 10, moving_kmh: prof.moving_kmh || null,
    },
  };
  await _save(cid, orderId, row, manual);
  return row;
}

// Háttér-sor: aktív, belső sofőrös fuvarok HERE-kulcsos cégnél, 3 óránál régebbi becsléssel
async function pickQueue(limit) {
  const re = require('./routeEstimate');
  const { rows } = await pool.query(
    `SELECT o.id, o.company_id FROM orders o
       LEFT JOIN order_eta e ON e.order_id=o.id
      WHERE o.status IN ('Alocat','In Curs') AND COALESCE(o.email_sofer,'') <> '' AND COALESCE(o.rendszam_camion,'') <> ''
        AND ${re.hereOnSql('o')}
        AND (e.computed_at IS NULL OR e.computed_at < NOW() - ($2 || ' seconds')::interval)
      ORDER BY e.computed_at ASC NULLS FIRST LIMIT $1`, [limit, String(AUTO_REFRESH_SEC)]);
  return rows;
}

module.exports = {
  computeForOrder, pickQueue, isNight, getProfile, learnProfile, driverCorridors,
  movingIntervals, driveState, simulate, corridorKey, aggregateCorridors, corridorWeight, plannedEndSec, statusOf,
  AUTO_REFRESH_SEC, MANUAL_MIN_SEC,
};
