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
//   - az állomás helye RÉTEGEKBEN (az első rétegben, ahol a kamion járt, nyer):
//     1. pontos, tanult helyek — a GPS-ből felismert és megerősített hely, a
//        címbe írt koordináta, a cég helymemóriája (⭐ / tanult helyek), és a
//        cég korábbi fuvarjainak megerősített helye ugyanezen a címen (az
//        ismétlődő fel-/lerakóhely így azonnal megvan);
//     2. a tervezett cím: a fuvar-kiíráskor kiválasztott koordináta, a cím
//        geokódolt pontja, a még meg nem erősített GPS-hely;
//     3. végső tartalék: a település (ha a teljes cím nem geokódolható).
//     A geokódolás csak a cache-ből megy — a hiányzót háttérben geokódoljuk;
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
const sm = require('./stopMatch');
const { parseCoords } = require('./coordParse');
const { decrypt } = require('./crypto');
const { featureEnabled } = require('./featureEnabled');

const HALT_R_M = 200;              // egy álláson belüli mozgás (udvar, rámpa) ennyin belül
const MIN_HALT_SEC = 5 * 60;       // ennél rövidebb megállás nem számít
const MERGE_GAP_SEC = 60 * 60;     // a helyen belüli két állás közti rés ennyiig egy látogatás
const ZONE_ACTUAL_M = 500;         // GPS-ből felismert pont körüli zóna
const ZONE_GEO_M = 2500;           // geokódolt cím körüli zóna (a cím gyakran csak településszintű)
const ZONE_PAST_M = 400;           // a cég korábbi fuvarjának megerősített pontja ugyanezen a címen
const ZONE_CITY_M = 5000;          // végső tartalék: a település középpontja (a teljes cím nem geokódolható)
const NEAR_REF_M = 40000;          // a tanult hely legfeljebb ennyire a tervezett címtől (más telephely kizárva)
const VISIT_JOIN_M = 1500;         // két egymás utáni állás csak ennyin belül vonható egy látogatássá
const NEG_GEO_MS = 3 * 24 * 3600 * 1000;   // a „nem található" geokód ennyi idő után újrapróbálható
const STRONG_ACTUAL = new Set(['confirmed', 'auto']);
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
// közben máshol nem állt meg, és egymástól ≤ VISIT_JOIN_M-re) egy látogatássá vonva.
// Időrendben. A hely egy pont (lat, lng, sugár) VAGY zónák tömbje [{lat,lng,r}]
// (bármelyikbe esik az állás).
function siteVisits(hs, lat, lng, radiusM) {
  const zones = Array.isArray(lat)
    ? lat.filter((z) => z && isFinite(z.lat) && isFinite(z.lng)).map((z) => ({ c: [0, Number(z.lat), Number(z.lng)], r: Number(z.r) || ZONE_ACTUAL_M }))
    : (isFinite(lat) && isFinite(lng) ? [{ c: [0, Number(lat), Number(lng)], r: radiusM || ZONE_ACTUAL_M }] : []);
  if (!Array.isArray(hs) || !zones.length) return [];
  const out = [];
  let cur = null;
  for (const h of hs) {
    const hp = [0, h.lat, h.lng];
    const inside = zones.some((z) => gt.distM(z.c, hp) <= z.r);
    if (!inside) { if (cur) { out.push(cur); cur = null; } continue; }
    if (cur && h.from - cur.to <= MERGE_GAP_SEC && gt.distM(cur._p, hp) <= VISIT_JOIN_M) {
      cur.to = h.to; cur.ongoing = h.ongoing; cur._p = hp;
    } else {
      if (cur) out.push(cur);
      cur = { from: h.from, to: h.to, ongoing: h.ongoing, _p: hp };
    }
  }
  if (cur) out.push(cur);
  // a még tartó, MIN_HALT_SEC-nél rövidebb állás (épp most állt meg) is látogatás, a lezárt nem
  return out.filter((v) => v.ongoing || v.to - v.from >= MIN_HALT_SEC)
    .map((v) => ({ from: v.from, to: v.to, ongoing: v.ongoing }));
}

// Egy állomás hely-rétegei: { tiers:[[zóna…], …] } vagy a régi egypontos { lat, lng, r }
function _tiersOf(c) {
  if (!c) return [];
  if (Array.isArray(c.tiers)) return c.tiers.filter((t) => Array.isArray(t) && t.length);
  if (isFinite(c.lat) && isFinite(c.lng)) return [[{ lat: c.lat, lng: c.lng, r: c.r }]];
  return [];
}

const dismissKey = (stopId, event, fromSec) => String(stopId) + '|' + event + '|' + fromSec;

// ── Sorrend (ugyanaz, mint a sofőr állomás-gombja — public/sofer.js _computeNextStopOptions) ──
// Egy állomás akkor jöhet, ha minden előtte lévő kész; kivétel: egymás utáni lerakók
// szabad sorrendben, ha a fuvar MINDEN felrakója kész. stops: sorrendben; isDone(k) →
// a k-adik állomás kész (vagy ebben a körben rögzül).
function blocksStop(stops, k, i, isDone) {
  if (stops[k].kind !== 'delivery' || stops[i].kind !== 'delivery') return true;
  for (let m = k + 1; m < i; m++) if (stops[m].kind !== 'delivery') return true;
  return stops.some((x, m) => x.kind === 'pickup' && !isDone(m));
}
function stopEligible(stops, i) {
  const isDone = (m) => !!stops[m].done_at;
  for (let k = 0; k < i; k++) if (!isDone(k) && blocksStop(stops, k, i, isDone)) return false;
  return true;
}
// Az i-edik állomás előtti (kötelező sorrendű) állomások legkésőbbi kész-ideje (mp) —
// a szabad sorrendű lerakó-blokk testvérei nem számítanak.
function prevDoneSec(stops, i) {
  let m = i - 1;
  if (stops[i] && stops[i].kind === 'delivery') while (m >= 0 && stops[m].kind === 'delivery') m--;
  let best = null;
  for (let k = 0; k <= m; k++) { const d = _sec(stops[k].done_at); if (d != null && (best == null || d > best)) best = d; }
  return best;
}

// ── Egy fuvar ajánlatai (tiszta függvény) ──
// stops: sorrendben [{id, kind, data, arrived_at, done_at}]
// coords: { [stopId]: { tiers } | { lat, lng, r } } — a hely, ahol a látogatást keressük
// hs: halts(pts); opts: { startSec, dismissed:Set }
// Visszatér (állomás-sorrendben): [{ stop_id, kind, event:'arrive'|'done'|'both'|'manual',
//   arrive|null, done|null, visit_from, need? }]
// A sorrend a sofőr gombjáéval egyezik: ha egy későbbi állomás megtörtént (GPS-találat
// vagy gombnyomás), de egy korábbi — ami nélküle nem lehetne (pl. a felrakó) — nincs meg
// a GPS-ben, az a korábbi KÉZI időmegadásra kerül elé (event:'manual'); a később csak
// utána erősíthető meg. Lerakót sosem ajánlunk úgy, hogy a felrakót átugorjuk.
function planOffers(stops, coords, hs, opts) {
  opts = opts || {};
  const dismissed = opts.dismissed || new Set();
  const out = [];
  if (!Array.isArray(stops) || !stops.length || !Array.isArray(hs) || !hs.length) return out;
  let anchor = opts.startSec != null ? opts.startSec : null;
  const rec = stops.map((x) => _sec(x.done_at) != null);    // kész VAGY ebben a körben rögzül
  const isDone = (m) => rec[m];
  let gaps = [];                                            // meg nem talált, nyitott korábbi állomások
  // az i-edik állomás megtörtént → a hozzá kötelező, meg nem talált korábbiak kézi megadásra
  const proven = (i) => {
    if (!gaps.length) return;
    const emit = new Set();
    for (const k of gaps) if (stops[k].kind === 'pickup') { emit.add(k); rec[k] = true; }
    for (const k of gaps) if (!emit.has(k) && blocksStop(stops, k, i, isDone)) { emit.add(k); rec[k] = true; }
    for (const k of emit) {
      const g = stops[k];
      out.push({ stop_id: g.id, kind: g.kind, event: 'manual', arrive: null, done: null, visit_from: 0,
        need: _sec(g.arrived_at) != null ? 'done' : 'both', _i: k });
    }
    gaps = gaps.filter((k) => !emit.has(k));
  };
  const offer = (i, o) => { out.push({ ...o, _i: i }); rec[i] = true; };
  for (let i = 0; i < stops.length; i++) {
    const s = stops[i];
    const done = _sec(s.done_at), arr = _sec(s.arrived_at);
    if (done != null) { proven(i); anchor = Math.max(anchor || 0, done); continue; }
    if (arr != null) proven(i);                              // a sofőr megnyomta → odaért
    // egy KÉSŐBBI állomás gombnyomása felső korlát
    let upper = null;
    for (let k = i + 1; k < stops.length; k++) {
      for (const v of [_sec(stops[k].arrived_at), _sec(stops[k].done_at)]) {
        if (v != null && (upper == null || v < upper)) upper = v;
      }
    }
    const tiers = _tiersOf(coords && coords[s.id]);
    if (!tiers.length) { gaps.push(i); continue; }          // hely nélkül: ha egy későbbi megtörtént, kézi megadás
    // rétegenként keresünk: a pontos (tanult) helyen talált látogatás elsőbbséget élvez,
    // a tervezett cím / település környéke csak akkor, ha ott nincs megfelelő látogatás
    const tierVisits = tiers.map((z) => siteVisits(hs, z));
    const pick = (pred) => { for (const vs of tierVisits) { const v = vs.find(pred); if (v) return v; } return null; };
    if (arr != null) {
      // a sofőr az érkezést megnyomta, a végét nem → a végét keressük
      const ev = 'done';
      const v = pick((x) => x.to > arr && x.from <= arr + 6 * 3600
        && !dismissed.has(dismissKey(s.id, ev, x.from)));
      if (v && v.ongoing) break;       // még ott áll → a későbbiek sem lehetnek kész
      if (!v || (upper != null && v.to > upper + ORDER_SLACK_SEC)) { gaps.push(i); continue; }
      const d = Math.max(v.to, arr + 60);
      offer(i, { stop_id: s.id, kind: s.kind, event: ev, arrive: null, done: _iso(d), visit_from: v.from });
      anchor = d;
      continue;
    }
    const planDay = _day(s.data);
    let lower = anchor != null ? anchor - ORDER_SLACK_SEC : null;
    if (planDay) {
      const p = Math.floor(gt.dayStartMs(gt.addDays(planDay, -PLAN_DAY_BEFORE)) / 1000);
      lower = lower == null ? p : Math.max(lower, p);
    }
    const v = pick((x) => (lower == null || x.from >= lower)
      && (upper == null || x.from < upper + ORDER_SLACK_SEC)
      && !dismissed.has(dismissKey(s.id, x.ongoing ? 'arrive' : 'both', x.from)));
    if (!v || (!v.ongoing && upper != null && v.to > upper + ORDER_SLACK_SEC)) { gaps.push(i); continue; }
    proven(i);
    if (v.ongoing) {
      // épp ott áll → csak az érkezés; a későbbi állomások még nem jöhetnek
      offer(i, { stop_id: s.id, kind: s.kind, event: 'arrive', arrive: _iso(v.from), done: null, visit_from: v.from });
      break;
    }
    offer(i, { stop_id: s.id, kind: s.kind, event: 'both', arrive: _iso(v.from), done: _iso(v.to), visit_from: v.from });
    anchor = v.to;
  }
  // állomás-sorrendben (a kézi megadás a későbbi állomás elé kerül)
  return out.sort((x, y) => x._i - y._i).map(({ _i, ...o }) => o);
}

// ── DB-réteg ─────────────────────────────────────────────────
const _normLabel = (s) => String(s || '').trim().toLowerCase().slice(0, 200);

// A fuvar-kiíráskor a címkiegészítőből választott pontos koordináták (route_geo.waypoints),
// a cím szövege szerint (mint a cím-felismerő runner)
function _routeWaypoints(rg) {
  const m = new Map();
  try {
    const g = typeof rg === 'string' ? JSON.parse(rg) : rg;
    for (const w of (g && Array.isArray(g.waypoints) ? g.waypoints : [])) {
      const k = sm.norm(w && (w.address || w.label));
      if (k && w.lat != null && w.lng != null && isFinite(Number(w.lat)) && isFinite(Number(w.lng))) m.set(k, { lat: Number(w.lat), lng: Number(w.lng) });
    }
  } catch (_) { /* hibás route_geo: nincs koordináta */ }
  return m;
}
const _zone = (lat, lng, r, src) => (lat != null && lng != null && isFinite(+lat) && isFinite(+lng)
  ? { lat: +lat, lng: +lng, r, src } : null);
const _near = (a, b, m) => gt.distM([0, a.lat, a.lng], [0, b.lat, b.lng]) <= m;
// ugyanaz a hely (a 200 m-en belüli pontok egybe), legfeljebb n zóna
function _dedupe(zones, n) {
  const out = [];
  for (const z of zones) {
    if (!z || out.some((o) => _near(o, z, 200))) continue;
    out.push(z);
    if (out.length >= (n || 8)) break;
  }
  return out;
}
// a cég korábbi fuvarjának állomása ugyanez a hely-e: azonos cím (a cég is, ha mindkettőn
// van), vagy azonos cég ugyanabban a településben
function _sameSite(s, p) {
  const sl = sm.norm(s.loc), pl = sm.norm(p.loc), sf = sm.norm(s.firma), pf = sm.norm(p.firma);
  if (sl && sl === pl) return !sf || !pf || sf === pf;
  const sc = sm.norm(sm.cityLast(s.loc));
  return !!(sf && sf === pf && sc && sc === sm.norm(sm.cityLast(p.loc)));
}

// Az állomások helye rétegekben (lásd a fájl elején). Geokódolás csak a cache-ből;
// a hiányzó (vagy 3 napnál régebben „nem található") címeket visszaadja, hogy a hívó
// geokódolhassa. ctx: { routeGeo, memRows (favorite_locations), pastRows (a cég
// korábbi fuvarjainak megerősített állomásai) } — mind opcionális.
async function stopCoords(stops, ctx) {
  ctx = ctx || {};
  const coords = {}, need = [];
  const wps = _routeWaypoints(ctx.routeGeo);
  const plan = [];
  const keys = new Set();
  for (const s of stops) {
    const st = String(s.match_status || '');
    const act = st !== 'rejected' ? _zone(s.actual_lat, s.actual_lng, ZONE_ACTUAL_M, 'actual') : null;
    const cc = parseCoords(s.loc);
    const p = { s, strongAct: act && STRONG_ACTUAL.has(st) ? act : null, weakAct: act && !STRONG_ACTUAL.has(st) ? act : null,
      coord: cc ? _zone(cc.lat, cc.lng, ZONE_ACTUAL_M, 'coord') : null,
      wp: wps.get(sm.norm(s.loc)) || null, full: null, city: null };
    // a megerősített GPS-hely / a beírt koordináta pontos — a cím geokódja nem kell hozzá
    if (!p.strongAct && !p.coord) {
      const full = _normLabel(s.loc);
      const city = _normLabel(sm.cityLast(s.loc));
      if (full.length >= 2) { p.full = full; keys.add(full); }
      if (city.length >= 2 && city !== full) { p.city = city; keys.add(city); }
    }
    plan.push(p);
  }
  let hit = new Map();
  if (keys.size) {
    let rows = [];
    try { rows = (await pool.query('SELECT label, lat, lng, created_at FROM geo_cache WHERE label = ANY($1::text[])', [[...keys]])).rows; }
    catch (_) { rows = []; }
    hit = new Map(rows.map((r) => [r.label, r]));
  }
  const geoOf = (lab) => { const r = lab && hit.get(lab); return r && r.lat != null ? { lat: Number(r.lat), lng: Number(r.lng) } : null; };
  // hiányzik VAGY régi „nem található" → újra kell próbálni
  const stale = (lab) => {
    const r = hit.get(lab);
    if (!r) return true;
    if (r.lat != null) return false;
    const age = r.created_at ? Date.now() - new Date(r.created_at).getTime() : 0;
    return age > NEG_GEO_MS;
  };
  const needFull = [], needCity = [];
  for (const p of plan) {
    const { s } = p;
    const fullGeo = geoOf(p.full);
    const cityGeo = geoOf(p.city) || (p.full && !p.city ? fullGeo : null);
    if (p.full && stale(p.full) && !needFull.includes(p.full)) needFull.push(p.full);
    // a település csak akkor kell, ha a teljes cím nem geokódolható
    if (p.city && !fullGeo && !p.wp && stale(p.city) && !needCity.includes(p.city)) needCity.push(p.city);
    const ref = p.strongAct || p.coord || p.wp || fullGeo || cityGeo || null;
    const fits = (z) => !ref || _near(ref, z, NEAR_REF_M);
    // 1. réteg: pontos, tanult helyek
    const strong = [p.strongAct, p.coord];
    if (Array.isArray(ctx.memRows) && ctx.memRows.length) {
      const { memory } = sm.savedFor(s, ctx.memRows, cityGeo, p.wp || fullGeo);
      for (const m of memory) {
        const z = _zone(m.lat, m.lng, sm.zoneM(m), 'memory');
        if (!z) continue;
        // tervezett hely nélkül csak a szöveggel egyező mentett hely (cégnév-egyezés más telephely is lehet)
        if (ref ? fits(z) : (sm.textHit(s.loc, m.address) || sm.textHit(s.loc, m.label))) strong.push(z);
      }
    }
    if (Array.isArray(ctx.pastRows)) {
      for (const r of ctx.pastRows) {
        if (!_sameSite(s, r)) continue;
        const z = _zone(r.actual_lat, r.actual_lng, ZONE_PAST_M, 'past');
        if (z && fits(z)) strong.push(z);
      }
    }
    // 2. réteg: a tervezett cím környéke; 3.: a település (ha a cím nem geokódolható)
    const weak = [p.wp ? _zone(p.wp.lat, p.wp.lng, ZONE_GEO_M, 'route') : null,
      fullGeo ? _zone(fullGeo.lat, fullGeo.lng, ZONE_GEO_M, 'geo') : null, p.weakAct];
    const last = (!p.wp && !fullGeo && geoOf(p.city)) ? [_zone(geoOf(p.city).lat, geoOf(p.city).lng, ZONE_CITY_M, 'city')] : [];
    const tiers = [_dedupe(strong.filter(Boolean)), _dedupe(weak.filter(Boolean)), last.filter(Boolean)].filter((t) => t.length);
    if (tiers.length) coords[s.id] = { lat: tiers[0][0].lat, lng: tiers[0][0].lng, r: tiers[0][0].r, tiers };
  }
  need.push(...needFull, ...needCity.filter((c) => !needFull.includes(c)));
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

// A cég korábbi fuvarjainak megerősített (iroda / biztos GPS-felismerés) állomás-helyei
// ugyanazon a címen vagy ugyanannál a cégnél — az ismétlődő fel-/lerakóhely így azonnal
// ismert. A pontos egyezést a stopCoords dönti el (_sameSite).
async function _pastStops(cid, orderId, open) {
  const locs = [...new Set(open.map((s) => _normLabel(s.loc)).filter((x) => x.length >= 2))];
  const firms = [...new Set(open.map((s) => _normLabel(s.firma)).filter((x) => x.length >= 2))];
  if (!locs.length && !firms.length) return [];
  try {
    return (await pool.query(
      `SELECT loc, firma, actual_lat, actual_lng
         FROM order_stops
        WHERE company_id=$1 AND order_id <> $2
          AND actual_lat IS NOT NULL AND actual_lng IS NOT NULL
          AND match_status IN ('confirmed','auto')
          AND (LOWER(TRIM(loc)) = ANY($3::text[]) OR LOWER(TRIM(firma)) = ANY($4::text[]))
        ORDER BY id DESC LIMIT 200`, [cid, String(orderId), locs, firms])).rows;
  } catch (_) { return []; }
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
    `SELECT id, fuvar_no, client, rendszam_camion, created_at, data_incarcare,
            to_jsonb(orders) -> 'route_geo' AS route_geo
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
  // a cég helymemóriája (⭐ / tanult helyek) — egyszer a keresés elején
  let memRows = [];
  try {
    memRows = (await pool.query(
      `SELECT label, firma, address, lat, lng, radius_m FROM favorite_locations
        WHERE company_id=$1 AND lat IS NOT NULL AND lng IS NOT NULL LIMIT 2000`, [cid])).rows;
  } catch (_) { memRows = []; }
  for (const o of orders) {
    const stops = (await pool.query(
      `SELECT id, kind, stop_index, seq_index, loc, firma, data::text AS data, arrived_at, done_at,
              actual_lat, actual_lng, match_status
         FROM order_stops WHERE order_id=$1 AND company_id=$2
        ORDER BY COALESCE(seq_index, 999999), (kind='pickup') DESC, stop_index`, [o.id, cid])).rows;
    if (!stops.length || stops.every((s) => s.done_at)) continue;
    const ctx = { routeGeo: o.route_geo, memRows, pastRows: await _pastStops(cid, o.id, stops.filter((s) => !s.done_at)) };
    let { coords, need } = await stopCoords(stops, ctx);
    if (need.length && opts.waitGeo) {
      if (await geocodeNow(cid, need)) ({ coords, need } = await stopCoords(stops, ctx));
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
    items = items.filter((x) => x.event !== 'manual');   // a push a GPS-találatról szól (a kézi megadás az ablakban jön elő)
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
  halts, siteVisits, planOffers, stopEligible, prevDoneSec, blocksStop, stopCoords, offersForDriver, dismissKey, geocodeLater, geocodeNow,
  refreshLatest, isEnabled, localMs, scanSlots, dueSlots, dueScanJobs, runScan, runDueScans, scanPushPayload,
  HALT_R_M, MIN_HALT_SEC, MERGE_GAP_SEC, ZONE_ACTUAL_M, ZONE_GEO_M, ZONE_PAST_M, ZONE_CITY_M, ORDER_SLACK_SEC, LOOKBACK_DAYS,
  SCAN_SLOTS, SCAN_WINDOW_MS,
};
