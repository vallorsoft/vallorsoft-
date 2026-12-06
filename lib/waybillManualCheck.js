// ============================================================
//  VallorSoft — lib/waybillManualCheck.js
//  Menetlevél KÉZI ellenőrzése (az iroda indítja a szerkesztőből): a
//  menetlevél minden pontját átnézi a GPS-ből, és ami biztos, azt javítja.
//
//  Lépések (a háttérben — a felhasználói kérés nem várja meg):
//   1. GPS — a menetlevél napjain a hiányos / hiányzó GPS-napokat a
//      CargoTrackből újraletölti (késve feltöltött pontok, lib/gpsTrack).
//   2. Határ — a határátlépés-felismerést az út napjaira újrafuttatja
//      (lib/borderAuto: a hiányzó átlépés bekerül, a diurna frissül, ha
//      nem kézzel írták át).
//   3. Állomások — a menetlevél fuvarjainak állomás-felismerése újra fut
//      (lib/stopMatchRunner — ez az iroda kézi újrasorolása).
//   4. Idő — a fel-/lerakási pontok idejét a 3 fordulós GPS-szabály szerint
//      javítja (lib/waybillTimeFix — ugyanaz a ≥ 85 %-os küszöb). Az iroda
//      kézi átírása (time_source='manual') végleges.
//   5. Cím — a biztos (jóváhagyott, vagy a cég küszöbét elérő biztos) GPS-cím
//      a pontra kerül (lib/stopWaybill); a kézzel átírt címhez nem nyúl.
//   6. Km-óra — a pontok GPS km-óra állása újraszámolódik (route_odo).
//  A végén pontonkénti jelentés készül (manual_check JSONB): ami bizonytalan,
//  azt javaslatként mutatjuk — az iroda dönt („Alkalmaz" → kézi átírás).
//
//  A Plecare / Sosire a sofőr saját adata: az idejét nem írjuk át; a megtett
//  km-et a GPS-sel csak összevetjük (jelzés, ha nagyon eltér).
//  Minden lekérdezés company_id-szűrt, paraméteres; minden írás audit-naplózott.
// ============================================================
const pool = require('../db');
const audit = require('./audit');
const { featureEnabled } = require('./featureEnabled');
const { decrypt } = require('./crypto');
const gt = require('./gpsTrack');
const tf = require('./waybillTimeFix');
const { roDateTime, coordsOf, trackVisits, odoAt, roLocalToEpoch } = require('./waybillRows');
const { PLATE_SQL } = require('./tripCrossings');

const STALE_MIN = 15;          // ennyi perc után a „fut" állapot elavult (pl. újraindult a gép) → újraindítható
const MIN_GAP_SEC = 60;        // két kézi ellenőrzés között ugyanarra a menetlevélre legalább ennyi
const MAX_DAYS = 31;           // az út legfeljebb ennyi napját nézzük
const MAX_REFETCH = 10;        // GPS-napok újraletöltése ellenőrzésenként legfeljebb ennyi
const MAX_ORDERS = 20;         // állomás-felismerés legfeljebb ennyi fuvarra
const KM_WARN_KM = 30;         // a megtett km eltérése (menetlevél vs. GPS) e fölött jelzés …
const KM_WARN_PCT = 3;         // … és a megtett km ennyi százaléka fölött
const MISSING_SLACK_SEC = 6 * 3600;   // a menetlevél ideje körüli tűrés a hiányzó állomásoknál
const REPORT_V = 1;

const _isoDate = (s) => { const m = /^(\d{4}-\d{2}-\d{2})/.exec(String(s || '').trim()); return m ? m[1] : ''; };
const _hhmm = (s) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(s || '').trim()); return m ? (('0' + m[1]).slice(-2) + ':' + m[2]) : ''; };
const _fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const _tipIs = (p, re) => re.test(_fold(p && p.tip));
const _sec = (v) => { if (v == null || v === '') return null; const t = new Date(v).getTime(); return Number.isFinite(t) ? Math.floor(t / 1000) : null; };
const _num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null; };
const _normPlate = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const ROLE = { pickup: 'loading', delivery: 'unloading' };
const TIP = { pickup: 'Încărcare', delivery: 'Descărcare' };

/**
 * A pontok rövid ujjlenyomata: a jelentés „Alkalmaz" gombjai csak akkor élnek, ha a
 * menetlevél pontjai azóta nem változtak (a kliens ugyanígy számolja — public/console-shared.js).
 */
function puncteSig(puncte) {
  const s = (Array.isArray(puncte) ? puncte : []).map((p) => (p && typeof p === 'object')
    ? [p.tip || '', p.loc || '', _isoDate(p.data), _hhmm(p.time)].join('|') : '').join('\n');
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36) + '.' + s.length;
}

/** Az út napjai (indulás → érkezés, különben a pontok dátumai), legfeljebb MAX_DAYS, a mai napig. */
function tripDays(f, todayDay) {
  const today = todayDay || gt.localDay(Date.now());
  const pts = (Array.isArray(f.puncte) ? f.puncte : []).map((p) => _isoDate(p && p.data)).filter(Boolean).sort();
  const loc = (v) => { const t = _sec(v); return t == null ? '' : gt.localDay(t * 1000); };
  let from = loc(f.indulas_dt) || pts[0] || '';
  let to = loc(f.erkezes_dt) || pts[pts.length - 1] || '';
  if (pts.length) { if (!from || pts[0] < from) from = pts[0]; if (!to || pts[pts.length - 1] > to) to = pts[pts.length - 1]; }
  if (!from && !to) return [];
  if (!from) from = to; if (!to) to = from;
  if (to > today) to = today;
  if (from > to) return [];
  const out = [];
  for (let d = from; d <= to && out.length < MAX_DAYS; d = gt.addDays(d, 1)) out.push(d);
  return out;
}

// ── 1. GPS-napok újraletöltése ───────────────────────────────────────
async function refreshGps(cid, plate, days, nowMs) {
  const res = { available: false, refetched: 0, added: 0, days: days.length, missing: [] };
  if (!plate || !days.length) return res;
  if (!(await featureEnabled(cid, 'gps-integracio'))) return res;
  const key = await pool.query(
    `SELECT credentials_enc FROM company_integrations
      WHERE company_id=$1 AND provider='cargotrack' AND enabled=true AND credentials_enc IS NOT NULL`, [cid]);
  const mp = await pool.query(`SELECT rendszam, object_id FROM vehicle_gps_map WHERE company_id=$1 AND provider='cargotrack'`, [cid]);
  const map = mp.rows.find((r) => r.object_id && _normPlate(r.rendszam) === _normPlate(plate));
  const { rows } = await pool.query(
    `SELECT day::text AS day, points_json, point_count, complete FROM gps_track_days
      WHERE company_id=$1 AND ${PLATE_SQL('rendszam')}=$2 AND day = ANY($3::date[])`, [cid, _normPlate(plate), days]);
  const have = new Map(rows.map((r) => [r.day, r]));
  if (!key.rows.length || !map) {
    res.missing = days.filter((d) => !have.has(d) || !(Number(have.get(d).point_count) > 0));
    return res;
  }
  res.available = true;
  const apiKey = decrypt(key.rows[0].credentials_enc);
  const now = nowMs || Date.now();
  // a legfrissebb napoktól visszafelé: ott érkezhetnek késve pontok
  for (const day of days.slice().reverse()) {
    if (res.refetched >= MAX_REFETCH) break;
    const row = have.get(day);
    let pts = [];
    if (row) { try { pts = JSON.parse(row.points_json || '[]'); } catch (_) { pts = []; } }
    const need = !row || !row.complete || gt.healSuspicious(pts, day);
    if (!need) continue;
    const ds = gt.dayStartMs(day), de = Math.min(gt.dayStartMs(gt.addDays(day, 1)), now);
    if (de <= ds) continue;
    let fresh = [];
    try { fresh = await gt.fetchRange(apiKey, map.object_id, ds, de); }
    catch (e) { if (!(e && [400, 404, 422].includes(e.status))) throw e; }
    const before = row ? (Number(row.point_count) || 0) : 0;
    const after = await gt.mergeDay(cid, map.rendszam, map.object_id, day, fresh, de, de >= gt.dayStartMs(gt.addDays(day, 1)));
    res.refetched++;
    res.added += Math.max(0, after - before);
  }
  const fin = await pool.query(
    `SELECT day::text AS day FROM gps_track_days WHERE company_id=$1 AND ${PLATE_SQL('rendszam')}=$2
        AND day = ANY($3::date[]) AND point_count > 0`, [cid, _normPlate(plate), days]);
  const ok = new Set(fin.rows.map((r) => r.day));
  res.missing = days.filter((d) => !ok.has(d));
  return res;
}

// ── 2. Határátlépés-felismerés az út napjaira ─────────────────────────
async function rescanBorder(cid, plate, days) {
  if (!plate || !days.length) return { inserted: 0, recalc: 0 };
  const r = await pool.query(
    `SELECT rendszam FROM gps_track_days WHERE company_id=$1 AND ${PLATE_SQL('rendszam')}=$2 AND day = ANY($3::date[])
      ORDER BY day DESC LIMIT 1`, [cid, _normPlate(plate), days]);
  if (!r.rows.length) return { inserted: 0, recalc: 0 };
  return require('./borderAuto').scanVehicle(cid, r.rows[0].rendszam, days[0]);
}

// ── 3. Állomás-felismerés a menetlevél fuvarjaira ─────────────────────
async function rematchOrders(cid, orderIds) {
  const out = { orders: 0, skipped: false };
  if (!(await featureEnabled(cid, 'stop-address'))) { out.skipped = true; return out; }
  const runner = require('./stopMatchRunner');
  for (const oid of orderIds.slice(0, MAX_ORDERS)) {
    try { await runner.matchOrder(cid, oid); out.orders++; }
    catch (e) { console.warn('[WaybillCheck] állomás-felismerés hiba', oid, e.message); }
  }
  return out;
}

// ── 5. Biztos GPS-címek a pontokra ────────────────────────────────────
/** Tiszta: mely állomások címe tehető rá biztosan (jóváhagyott, vagy biztos és eléri a cég küszöbét). */
function sureAddressStops(puncte, stops, minScore) {
  const byId = new Map((stops || []).map((s) => [String(s.id), s]));
  const ids = new Set();
  (Array.isArray(puncte) ? puncte : []).forEach((p) => {
    if (!p || typeof p !== 'object' || _tipIs(p, /^(plecare|sosire)/)) return;
    const s = tf.stopOf(p, stops || [], byId);
    if (!s || !String(s.actual_address || '').trim()) return;
    if (p.loc_source === 'gps' && p.loc === s.actual_address) return;        // már rajta van
    if (p.loc_source !== 'gps' && p.loc_planned != null) return;            // az iroda kézzel írta át
    const human = s.match_status === 'confirmed' || !!(s.gps_confirmed_at && s.done_at && s.match_status !== 'rejected');
    const sure = s.match_status === 'auto' && !(s.needs_manual === true || s.needs_manual === 'true')
      && Number(s.match_score) >= minScore;
    if (human || sure) ids.add(String(s.id));
  });
  return [...ids];
}

// ── A jelentés (tiszta függvény) ──────────────────────────────────────
/**
 * Pontonkénti jelentés a menetlevélről.
 * @param {object} o { f, puncte, stops, track, changes, applied:Set<stopId>, crossings, diurna }
 */
function buildReport(o) {
  const f = o.f || {};
  const puncte = Array.isArray(o.puncte) ? o.puncte : [];
  const stops = Array.isArray(o.stops) ? o.stops : [];
  const track = Array.isArray(o.track) ? o.track : [];
  const byId = new Map(stops.map((s) => [String(s.id), s]));
  const fixed = new Map((o.changes || []).map((c) => [c.i, c]));
  const applied = o.applied || new Set();
  const used = new Set();
  const points = puncte.map((p, i) => {
    if (!p || typeof p !== 'object') return { i, kind: 'free', time_state: 'none', addr_state: 'none' };
    const it = { i, tip: p.tip || '', loc: p.loc || '', data: _isoDate(p.data), time: _hhmm(p.time) };
    if (_tipIs(p, /^plecare/) || _tipIs(p, /^sosire/)) {
      it.kind = _tipIs(p, /^plecare/) ? 'start' : 'end';
      it.time_state = it.data && it.time ? 'driver' : 'missing';
      it.addr_state = 'none';
      return it;
    }
    const s = tf.stopOf(p, stops, byId);
    if (s) used.add(String(s.id));
    it.kind = s ? 'stop' : 'free';
    it.stop_id = s ? s.id : null;
    it.match_status = s ? (s.match_status || null) : null;
    // ── idő ──
    const st = s ? tf.stopTime(s) : null;
    const g = st ? roDateTime(st) : null;
    if (g) it.gps = g;
    if (p.time_source === 'manual') it.time_state = 'manual';
    else if (fixed.has(i)) { it.time_state = 'fixed'; it.from = fixed.get(i).from; it.conf = fixed.get(i).conf; }
    else if (!s) {
      // fuvar-állomáshoz nem kötött pont: ha a címében koordináta van, a GPS-útvonalból nézzük
      const c = coordsOf(p.loc);
      const base = it.data ? Date.parse(it.data + 'T00:00:00Z') / 1000 : null;
      const vis = c ? trackVisits(track, c.lat, c.lng, base != null ? base - 86400 : null, base != null ? base + 2 * 86400 : null) : [];
      if (vis.length) {
        const v = vis[0];
        it.gps = roDateTime(new Date(v.to * 1000));
        const t = roLocalToEpoch(it.data, it.time);
        it.time_state = (t != null && Math.abs(t - v.to) <= tf.TOLERANCE_MIN * 60) ? 'ok' : 'unsure';
      } else it.time_state = c ? 'no_gps' : 'unlinked';
    } else if (!g) it.time_state = 'no_gps';
    else if (p.time_source === 'gps') it.time_state = 'ok';
    else {
      const t = roLocalToEpoch(it.data, it.time), tg = roLocalToEpoch(g.date, g.time);
      if (t != null && tg != null && Math.abs(t - tg) <= tf.TOLERANCE_MIN * 60) it.time_state = 'ok';
      else {
        const r = tf.rounds(s, track, coordsOf(p.loc));
        it.time_state = 'unsure';
        it.conf = r.conf; it.rounds = { r1: r.r1, r2: r.r2, r3: r.r3 };
      }
    }
    // ── cím ──
    const addr = s ? String(s.actual_address || '').trim() : '';
    if (p.loc_source === 'gps') it.addr_state = applied.has(String(s && s.id)) ? 'applied' : 'gps';
    else if (p.loc_planned != null) it.addr_state = 'manual';
    else if (addr && addr !== p.loc && s.match_status !== 'rejected') { it.addr_state = 'suggested'; it.addr = addr; }
    else it.addr_state = 'none';
    return it;
  });

  // ── a menetlevél fuvarjainak állomásai, amelyek nincsenek a menetlevélen, pedig az út idején történtek ──
  const t0 = _sec(f.indulas_dt), t1 = _sec(f.erkezes_dt);
  const orderIds = new Set((Array.isArray(f.order_ids) ? f.order_ids : []).map(String));
  const missing = stops.filter((s) => orderIds.has(String(s.order_id)) && !used.has(String(s.id)))
    .map((s) => {
      const ts = _sec(tf.stopTime(s)) || _sec(s.done_at) || _sec(s.arrived_at);
      return { s, ts };
    })
    .filter(({ ts }) => ts != null && (t0 == null || ts >= t0 - MISSING_SLACK_SEC) && (t1 == null || ts <= t1 + MISSING_SLACK_SEC))
    .sort((a, b) => a.ts - b.ts)
    .map(({ s, ts }) => {
      const g = roDateTime(new Date(ts * 1000));
      return { stop_id: s.id, order_id: s.order_id, kind: s.kind, role: ROLE[s.kind] || null, tip: TIP[s.kind] || '',
        loc: String(s.actual_address || s.loc || '').trim(), firma: s.firma || '', date: g ? g.date : '', time: g ? g.time : '' };
    });

  // ── megtett km: menetlevél vs. GPS km-óra ──
  let km = null;
  const kmIn = _num(f.km_inceput), kmOut = _num(f.km_sfarsit);
  const g0 = t0 != null ? odoAt(track, t0) : null, g1 = t1 != null ? odoAt(track, t1) : null;
  if (kmIn != null && kmOut != null && kmOut > 0 && g0 != null && g1 != null && g1 >= g0) {
    const wbKm = kmOut - kmIn, gpsKm = Math.round(g1 - g0), diff = Math.round(wbKm - gpsKm);
    km = { waybill: wbKm, gps: gpsKm, diff, warn: Math.abs(diff) > Math.max(KM_WARN_KM, Math.abs(gpsKm) * KM_WARN_PCT / 100) };
  }

  // ── határátlépések + diurna ──
  const crossings = (o.crossings || []).filter((c) => c && typeof c === 'object').map((c) => ({
    dir: c.direction === 'IN' || c.dir === 'IN' || c.tip === 'Intrare' ? 'IN' : 'OUT',
    at: c.datetime || c.created_at || null, loc: c.locatie || '', source: c.source || null }));
  let diurna = null;
  if (o.diurna) {
    const ex = _num(f.diurna_externa) || 0, inn = _num(f.diurna_interna) || 0;
    diurna = { stored: { ext: ex, int: inn }, calc: { ext: o.diurna.externDays, int: o.diurna.internDays } };
    diurna.differs = diurna.calc.ext !== ex || diurna.calc.int !== inn;
  }

  const cnt = (st) => points.filter((x) => x.time_state === st).length;
  const summary = {
    points: points.length,
    ok: cnt('ok'), fixed: cnt('fixed'), unsure: cnt('unsure'), no_gps: cnt('no_gps'), manual: cnt('manual'),
    driver: cnt('driver') + cnt('missing'),
    addr_applied: points.filter((x) => x.addr_state === 'applied').length,
    addr_suggested: points.filter((x) => x.addr_state === 'suggested').length,
    missing_stops: missing.length,
    todo: cnt('unsure') + points.filter((x) => x.addr_state === 'suggested').length + missing.length
      + (km && km.warn ? 1 : 0) + (diurna && diurna.differs ? 1 : 0) + cnt('missing'),
  };
  return { v: REPORT_V, sig: puncteSig(puncte), points, missing, km, crossings, diurna, summary };
}

// ── Foglalás (több gépen is egyszer fut) ──────────────────────────────
const CLAIM_SQL = `
  UPDATE fuvarlevelek
     SET manual_check = jsonb_build_object('status', 'running', 'started_at', NOW(), 'by', $3::text, 'step', 'gps')
   WHERE id = $1 AND company_id = $2
     AND ( manual_check IS NULL
           OR ( manual_check->>'status' = 'running'
                AND (manual_check->>'started_at')::timestamptz < NOW() - INTERVAL '${STALE_MIN} minutes' )
           OR ( COALESCE(manual_check->>'status', '') <> 'running'
                AND COALESCE((manual_check->>'finished_at')::timestamptz, 'epoch'::timestamptz) < NOW() - INTERVAL '${MIN_GAP_SEC} seconds' ) )
  RETURNING id`;

async function claim(cid, id, by) {
  const r = await pool.query(CLAIM_SQL, [id, cid, String(by || '').slice(0, 255)]);
  return r.rows.length > 0;
}

async function _step(cid, id, step) {
  try {
    await pool.query(`UPDATE fuvarlevelek SET manual_check = COALESCE(manual_check,'{}'::jsonb) || jsonb_build_object('step', $3::text)
                       WHERE id=$1 AND company_id=$2`, [id, cid, step]);
  } catch (_) {}
}

/**
 * A teljes ellenőrzés (háttérben fut, a foglalás után). Minden lépés külön védett:
 * egy hibás lépés nem állítja meg a többit (a hiba a jelentésbe kerül).
 */
async function run(cid, id, by) {
  const warnings = [];
  const started = new Date().toISOString();
  const safe = async (name, fn, dflt) => {
    try { return await fn(); }
    catch (e) { warnings.push(name); console.warn('[WaybillCheck]', name, id, e.message); return dflt; }
  };
  const load = async () => (await pool.query('SELECT * FROM fuvarlevelek WHERE id=$1 AND company_id=$2', [id, cid])).rows[0];
  try {
    let f = await load();
    if (!f) throw new Error('not_found');
    const days = tripDays(f);
    const orderIds = [...new Set((Array.isArray(f.order_ids) ? f.order_ids : []).map(String).filter(Boolean)
      .concat((Array.isArray(f.puncte) ? f.puncte : []).filter((p) => p && p.orderId).map((p) => String(p.orderId))))];

    // 1. GPS
    const gps = await safe('gps', () => refreshGps(cid, f.numar_camion, days), { available: false, refetched: 0, added: 0, days: days.length, missing: [] });
    // 2. határ
    await _step(cid, id, 'border');
    const border = await safe('border', () => rescanBorder(cid, f.numar_camion, days), { inserted: 0, recalc: 0 });
    // 3. állomások
    await _step(cid, id, 'stops');
    const match = await safe('stops', () => rematchOrders(cid, orderIds), { orders: 0, skipped: true });
    // 4. idő
    await _step(cid, id, 'time');
    f = await load();
    const fix = await safe('time', () => tf.manualFix(pool, cid, f, by, days),
      { puncte: f.puncte, changes: [], skipped: [], stops: [], track: [], conflict: false });
    // 5. cím
    await _step(cid, id, 'address');
    const applied = new Set();
    await safe('address', async () => {
      const set = await require('./stopWaybill').getSettings(cid);
      const wb = require('./stopWaybill');
      const cur = await load();
      for (const sid of sureAddressStops(cur.puncte, fix.stops, set.min_score)) {
        const x = await wb.applyStop(cid, sid);
        if (x && x.ok && x.points) applied.add(sid);
      }
      if (applied.size) {
        await audit.record({ company_id: cid, user_email: by || 'system', action: 'waybill.gps_address_fix', entity_type: 'fuvarlevel',
          entity_id: id, detail: { manual: true, stops: [...applied] } });
      }
    }, null);
    // 6. km-óra + határátlépések + diurna
    await _step(cid, id, 'odo');
    f = await load();
    let crossings = [], diurna = null;
    await safe('odo', async () => {
      const wo = require('./waybillRouteData');
      const built = await wo.buildWaybillRoute(pool, cid, f);
      crossings = built.crossings || [];
      await pool.query('UPDATE fuvarlevelek SET route_odo = $3::jsonb, route_odo_at = NOW() WHERE id = $1 AND company_id = $2',
        [id, cid, JSON.stringify(wo.odoSnapshot(built.routeRows))]);
    }, null);
    await safe('diurna', async () => {
      if (!f.email_sofer || !f.indulas_dt || !f.erkezes_dt) return;
      const { fetchTripCrossings } = require('./tripCrossings');
      const { calculateDiurna } = require('./diurna');
      const a = new Date(f.indulas_dt).toISOString(), b = new Date(f.erkezes_dt).toISOString();
      const tc = await fetchTripCrossings(pool, f.email_sofer, a, b, { companyId: cid, plate: f.numar_camion || null });
      diurna = calculateDiurna(a, b, tc.forCalc);
    }, null);

    const report = buildReport({ f, puncte: f.puncte, stops: fix.stops, track: fix.track, changes: fix.changes, applied, crossings, diurna });
    report.gps = gps; report.border = border; report.stops_rematched = match;
    report.conflict = !!fix.conflict; report.warnings = warnings;
    const state = { status: 'done', started_at: started, finished_at: new Date().toISOString(), by: by || null, report };
    await pool.query('UPDATE fuvarlevelek SET manual_check = $3::jsonb WHERE id=$1 AND company_id=$2', [id, cid, JSON.stringify(state)]);
    await audit.record({ company_id: cid, user_email: by || 'system', action: 'waybill.manual_check', entity_type: 'fuvarlevel',
      entity_id: id, detail: { summary: report.summary, gps_added: gps.added, border_inserted: border.inserted, warnings } });
    return state;
  } catch (e) {
    console.warn('[WaybillCheck] ellenőrzés hiba', id, e.message);
    const state = { status: 'error', started_at: started, finished_at: new Date().toISOString(), by: by || null,
      err: e && e.message === 'not_found' ? 'not_found' : 'server' };
    try { await pool.query('UPDATE fuvarlevelek SET manual_check = $3::jsonb WHERE id=$1 AND company_id=$2', [id, cid, JSON.stringify(state)]); } catch (_) {}
    return state;
  }
}

module.exports = {
  STALE_MIN, MIN_GAP_SEC, MAX_DAYS, MAX_REFETCH, KM_WARN_KM, KM_WARN_PCT,
  puncteSig, tripDays, sureAddressStops, buildReport, claim, run, refreshGps, rescanBorder, rematchOrders, CLAIM_SQL,
};
