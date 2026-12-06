// ============================================================
//  VallorSoft — lib/waybillDiurna.js
//  A menetlevél diurnája EGY helyen: mentés, előnézet, irodai felvitel,
//  átlépés-módosítás utáni újraszámolás, GPS-felismerő, kézi ellenőrzés —
//  mind ezt hívja, így nem térhetnek el egymástól.
//
//  1) Átlépések: lib/tripCrossings (GPS-geozóna automata sorai / sofőr-gomb
//     / iroda).
//  2) HIÁNYZÓ átlépés pótlása a menetlevél útvonalából: ha a menetlevél egy
//     pontja (fel-/lerakás, indulás, érkezés) olyan országban van, ami
//     ellentmond az átlépésekből adódó helyzetnek (pl. kilépés után romániai
//     lerakás, belépés nélkül), a két pont közé következtetett átlépést
//     teszünk (`source:'inferred'`). Az idejét a GPS-pontsor adja, ha van,
//     különben a romániai oldali pont határtól mért távolsága (60 km/h, mint
//     a geozóna-felismerő hézagnál), végső esetben a két pont közepe.
//     A déli (12:00) GPS-pozíció is bizonyíték — így a felismerő késése vagy
//     kihagyása sem rontja el a napidíjat.
//  3) calculateDiurna (12:00-szabály, bukaresti napok).
//
//  A következtetett átlépést NEM írjuk a border_crossings táblába (élőben
//  számolódik, a menetlevél-naplóban és a nyomtatványon jelölve látszik); ha
//  az iroda / a GPS utólag rögzíti a valódit, a következtetés magától eltűnik.
// ============================================================
const { calculateDiurna } = require('./diurna');
const { fetchTripCrossings, PLATE_SQL } = require('./tripCrossings');
const roTime = require('./roTime');
const geo = require('./roBorder');

const NEAR_BORDER_M = 10000;        // ennél közelebbi pont nem bizonyíték (határ-menti település)
const CROSS_TRUST_MS = 3 * 3600 * 1000;   // egy rögzített átlépés után ennyi ideig a beírt időt nem vetjük ellene
const NOON_GPS_MS = 90 * 60 * 1000; // a déli GPS-pozíció ennyin belüli pontból
const MAX_GEOCODE = 10;             // egy számításban legfeljebb ennyi új geokódolás
const GEOCODE_TIMEOUT_MS = 5000;
const GEOCODE_BUDGET_MS = 8000;      // egy számítás összesen ennyit várhat geokódolásra (a mentés ne lassuljon)

const _fold = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[șş]/gi, 's').replace(/[țţ]/gi, 't').toLowerCase();

// Országnevek (RO / HU / EN / DE / helyi) → ISO. A „Moldova" szándékosan
// hiányzik: Romániában is régió- és helységnév (Moldova Nouă).
const COUNTRY_WORDS = {
  PL: ['poland', 'polska', 'polonia', 'lengyelorszag', 'polen'],
  HU: ['hungary', 'magyarorszag', 'ungaria', 'ungarn'],
  DE: ['germany', 'deutschland', 'germania', 'nemetorszag'],
  AT: ['austria', 'osterreich', 'oesterreich', 'ausztria'],
  SK: ['slovakia', 'slovensko', 'slovacia', 'szlovakia', 'slowakei'],
  CZ: ['czechia', 'czech republic', 'cesko', 'ceska republika', 'cehia', 'csehorszag', 'tschechien'],
  BG: ['bulgaria', 'bulgarien'],
  RS: ['serbia', 'srbija', 'szerbia', 'serbien'],
  UA: ['ukraine', 'ukraina', 'ucraina'],
  IT: ['italy', 'italia', 'olaszorszag', 'italien'],
  FR: ['france', 'franta', 'franciaorszag', 'frankreich'],
  NL: ['netherlands', 'nederland', 'olanda', 'hollandia', 'niederlande'],
  BE: ['belgium', 'belgie', 'belgique', 'belgia', 'belgien'],
  ES: ['spain', 'espana', 'spania', 'spanyolorszag', 'spanien'],
  SI: ['slovenia', 'slovenija', 'szlovenia', 'slowenien'],
  HR: ['croatia', 'hrvatska', 'croatia', 'horvatorszag', 'kroatien'],
  GR: ['greece', 'grecia', 'gorogorszag', 'griechenland'],
  TR: ['turkey', 'turkiye', 'turcia', 'torokorszag', 'turkei'],
  LT: ['lithuania', 'lietuva', 'lituania', 'litvania', 'litauen'],
  LV: ['latvia', 'latvija', 'letonia', 'lettorszag', 'lettland'],
  EE: ['estonia', 'eesti', 'esztorszag', 'estland'],
  DK: ['denmark', 'danmark', 'danemarca', 'dania', 'danemark'],
  SE: ['sweden', 'sverige', 'suedia', 'svedorszag', 'schweden'],
  CH: ['switzerland', 'schweiz', 'suisse', 'elvetia', 'svajc'],
  LU: ['luxembourg', 'luxemburg'],
  PT: ['portugal', 'portugalia'],
  GB: ['united kingdom', 'marea britanie', 'nagy-britannia', 'england', 'anglia'],
  IE: ['ireland', 'irlanda', 'irorszag'],
  MK: ['macedonia', 'north macedonia'],
  BA: ['bosnia'],
};
const CODES = Object.keys(COUNTRY_WORDS).concat(['D', 'A', 'F', 'I', 'NL', 'B', 'E', 'CH']);
const _CODE_ISO = { D: 'DE', A: 'AT', F: 'FR', I: 'IT', B: 'BE', E: 'ES' };
const _esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const WORD_RE = Object.entries(COUNTRY_WORDS).map(([iso, ws]) =>
  [iso, new RegExp('(^|[^a-z])(' + ws.map(_esc).join('|') + ')([^a-z]|$)')]);

/**
 * Egy cím országa a szövegből: 'RO' | ISO-kód | null (nem eldönthető).
 * Jelek: országnév, „…, PL" / „PL-26-600" / „D-12345" kód, romániai „jud." / „județul" / 6 jegyű irsz.
 */
function countryFromText(loc) {
  const f = _fold(loc);
  if (!f.trim()) return null;
  if (/(^|[^a-z])(romania|roumanie|rumanien|romenia)([^a-z]|$)/.test(f)) return 'RO';
  for (const [iso, re] of WORD_RE) if (re.test(f)) return iso;
  // önálló ország-kód: egy vesszős szakasz egésze, vagy irányítószám előtt („PL-26600", „D 12345")
  const raw = String(loc || '');
  const seg = raw.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);
  for (const s of seg) {
    const m = /^([A-Z]{1,2})$/.exec(s);
    if (m) { if (m[1] === 'RO') return 'RO'; if (CODES.includes(m[1])) return _CODE_ISO[m[1]] || m[1]; }
  }
  const pc = /(^|[\s,(])([A-Z]{1,2})[-\s]\d{2,5}(?:[-\s]\d{2,3})?(?=$|[\s,)])/.exec(raw);
  if (pc) { if (pc[2] === 'RO') return 'RO'; if (CODES.includes(pc[2])) return _CODE_ISO[pc[2]] || pc[2]; }
  if (/(^|[^a-z])(jud\.|judet|judetul|sector \d)/.test(f)) return 'RO';
  if (/(^|[^\d-])\d{6}([^\d-]|$)/.test(raw) && !/\d{2}-\d{3}/.test(raw)) return 'RO';
  return null;
}

// Koordináta a címből: „… (46.15000, 20.73500)" (a GPS-ből felismert címek így tárolják)
function _coords(loc) {
  const all = String(loc || '').match(/\((-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})\)/g);
  if (!all) return null;
  const m = /\((-?[\d.]+)\s*,\s*(-?[\d.]+)\)/.exec(all[all.length - 1]);
  const lat = parseFloat(m[1]), lng = parseFloat(m[2]);
  return (Number.isFinite(lat) && Number.isFinite(lng)) ? { lat, lng } : null;
}

// Koordinátából oldal: true = Románia, false = külföld, null = határ-közeli / ismeretlen
function _sideOf(lat, lng) {
  const d = geo.distToBorderM(lat, lng);
  const inRo = geo.isInRomania(lat, lng);
  if (inRo == null) return null;
  if (d < NEAR_BORDER_M) return null;
  return inRo;
}

function _withTimeout(p, ms) {
  let tm = null;
  const to = new Promise((_, rej) => { tm = setTimeout(() => rej(new Error('timeout')), ms); });
  return Promise.race([p, to]).finally(() => clearTimeout(tm));
}

/**
 * A menetlevél pontjai mint helyzet-bizonyítékok: [{ ms, inRo, lat?, lng?, label }].
 * Forrás (sorrendben): koordináta a címben → az állomás GPS-ből felismert helye →
 * országnév / kód a címben → geokódolás (a cég térkép-szolgáltatóján, cache-elve; csak romániai
 * eredményt fogadunk el — külföldi helyzethez erős bizonyíték kell).
 */
async function pointEvidence(pool, cid, puncte, opts) {
  const o = opts || {};
  const pts = (Array.isArray(puncte) ? puncte : []).filter((p) => p && typeof p === 'object');
  const stopIds = [...new Set(pts.map((p) => (p.stopId != null ? String(p.stopId) : '')).filter((x) => /^\d+$/.test(x)))];
  const stopXY = {};
  if (pool && cid && stopIds.length) {
    try {
      const r = await pool.query(
        `SELECT id, actual_lat, actual_lng FROM order_stops
          WHERE company_id = $1 AND id = ANY($2::bigint[]) AND actual_lat IS NOT NULL AND actual_lng IS NOT NULL`,
        [cid, stopIds]);
      for (const s of r.rows) stopXY[String(s.id)] = { lat: Number(s.actual_lat), lng: Number(s.actual_lng) };
    } catch (_) { /* migráció előtt */ }
  }
  let geocodes = 0;
  const t0 = Date.now();
  const geocode = o.geocode || (async (addr) => require('./mapsProvider').geocode(cid, addr));
  const out = [];
  for (const p of pts) {
    const date = /^\d{4}-\d{2}-\d{2}/.exec(String(p.data || '').trim());
    if (!date) continue;
    const time = /^\d{1,2}:\d{2}/.test(String(p.time || '').trim()) ? String(p.time).trim() : '12:00';
    const ms = roTime.roLocalToMs(date[0], time);
    if (ms == null) continue;
    const label = String(p.loc || '').split('(')[0].trim().slice(0, 60) || String(p.tip || '');
    let side = null, xy = null;
    const c = _coords(p.loc) || (p.stopId != null ? stopXY[String(p.stopId)] : null);
    if (c) { xy = c; side = _sideOf(c.lat, c.lng); }
    if (side == null && !c) {
      const iso = countryFromText(p.loc);
      if (iso) side = iso === 'RO';
    }
    if (side == null && !c && p.loc && String(p.loc).trim().length >= 3 && (cid || o.geocode) && geocodes < MAX_GEOCODE
        && Date.now() - t0 < GEOCODE_BUDGET_MS) {
      geocodes++;
      try {
        const g = await _withTimeout(geocode(String(p.loc).trim().slice(0, 200)), GEOCODE_TIMEOUT_MS);
        if (g && Number.isFinite(+g.lat) && Number.isFinite(+g.lng)) {
          const iso = g.label && g.label !== p.loc ? countryFromText(g.label) : null;
          const s2 = _sideOf(+g.lat, +g.lng);
          // Geokódolásból CSAK romániai helyzetet fogadunk el: egy névegyezés (pl. „Garaj-Arcus")
          // könnyen külföldi helyre talál, és abból hamis kilépés + külföldi napidíj lenne.
          // Külföldi helyzethez erős bizonyíték kell (koordináta, GPS, országnév a címben).
          if (s2 === true && (!iso || iso === 'RO')) { side = true; xy = { lat: +g.lat, lng: +g.lng }; }
        }
      } catch (_) { /* nem található / időtúllépés → nem bizonyíték */ }
    }
    if (side == null) continue;
    out.push({ ms, inRo: side, lat: xy ? xy.lat : null, lng: xy ? xy.lng : null, label, src: 'point' });
  }
  return out;
}

const _validPt = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(+p[1]) && Number.isFinite(+p[2]);

async function _loadTrack(pool, cid, plate, fromDay, toDay) {
  const norm = String(plate || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!pool || !cid || !norm) return [];
  try {
    const { rows } = await pool.query(
      `SELECT points_json FROM gps_track_days
        WHERE company_id = $1 AND ${PLATE_SQL('rendszam')} = $2
          AND day BETWEEN $3::date AND $4::date AND point_count > 0 ORDER BY day`, [cid, norm, fromDay, toDay]);
    let pts = [];
    for (const r of rows) {
      try { const a = JSON.parse(r.points_json || '[]'); if (Array.isArray(a)) pts = pts.concat(a); } catch (_) {}
    }
    return pts.filter(_validPt).sort((a, b) => a[0] - b[0]);
  } catch (_) { return []; }
}

// A déli GPS-pozíció bizonyítékként (napokra, amikre a diurna számol)
function noonEvidence(track, depMs, arrMs) {
  if (!track.length) return [];
  const out = [];
  const firstDay = roTime.roDay(depMs), lastDay = roTime.roDay(arrMs);
  let day = firstDay;
  for (let k = 0; k < 400 && day <= lastDay; k++) {
    const noon = roTime.roLocalToMs(day, '12:00');
    if (noon != null && noon > depMs && noon < arrMs) {
      let best = null;
      for (const p of track) {
        const dt = Math.abs(p[0] * 1000 - noon);
        if (dt <= NOON_GPS_MS && (!best || dt < best.dt)) best = { p, dt };
      }
      if (best) {
        const s = _sideOf(+best.p[1], +best.p[2]);
        if (s != null) out.push({ ms: best.p[0] * 1000, inRo: s, lat: +best.p[1], lng: +best.p[2], label: 'GPS', src: 'gps' });
      }
    }
    day = new Date(Date.parse(day + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
  }
  return out;
}

/**
 * A hiányzó átlépés ideje a (lo, hi) ablakban, ahol lo-ig a régi, hi-tól az új
 * oldalon volt. Elsőként a GPS-pontsor, aztán a romániai oldali pont távolsága.
 */
function placeCrossing(lo, hi, toRo, track) {
  const loMs = lo.ms, hiMs = hi.ms;
  const clamp = (t) => Math.min(hiMs - 60000, Math.max(loMs + 60000, t));
  const speed = geo.HOLE_SPEED_MS;   // m/s
  const seg = track.filter((p) => p[0] * 1000 > loMs && p[0] * 1000 < hiMs);
  if (seg.length) {
    // az utolsó régi-oldali és az első új-oldali (határtól távoli) pont
    let lastOld = null, firstNew = null;
    for (const p of seg) {
      const s = _sideOf(+p[1], +p[2]);
      if (s == null) continue;
      if (s === !toRo) { if (!firstNew) lastOld = p; }
      else if (!firstNew) firstNew = p;
    }
    if (lastOld && firstNew) {
      const roPt = toRo ? firstNew : lastOld;
      const d = geo.distToBorderM(+roPt[1], +roPt[2]);
      const t = toRo ? firstNew[0] * 1000 - (d / speed) * 1000 : lastOld[0] * 1000 + (d / speed) * 1000;
      return { ms: clamp(Math.min(firstNew[0] * 1000, Math.max(lastOld[0] * 1000, t))), how: 'gps' };
    }
    if (firstNew && toRo) {
      const d = geo.distToBorderM(+firstNew[1], +firstNew[2]);
      return { ms: clamp(firstNew[0] * 1000 - (d / speed) * 1000), how: 'gps' };
    }
    if (lastOld && !toRo) {
      const d = geo.distToBorderM(+lastOld[1], +lastOld[2]);
      return { ms: clamp(lastOld[0] * 1000 + (d / speed) * 1000), how: 'gps' };
    }
  }
  const roSide = toRo ? hi : lo;
  if (roSide.lat != null && roSide.lng != null) {
    const d = geo.distToBorderM(roSide.lat, roSide.lng);
    const t = toRo ? hiMs - (d / speed) * 1000 : loMs + (d / speed) * 1000;
    return { ms: clamp(t), how: 'distance' };
  }
  return { ms: clamp(loMs + (hiMs - loMs) / 2), how: 'middle' };
}

/**
 * Az átlépés-sor kiegészítése a bizonyítékokkal ellentmondó szakaszokra.
 * @param {Array} crossings  forCalc sorok ({datetime, direction})
 * @param {Array} evidence   [{ms, inRo, lat, lng, label}]
 * @param {number} startMs   az ablak eleje (a seed nélküli kiinduló helyzet ideje)
 * @returns {Array} a következtetett sorok
 */
function inferCrossings(crossings, evidence, startMs, track) {
  const ev = [];
  for (const c of crossings || []) {
    const ms = roTime.toMs(c && c.datetime);
    if (ms != null) ev.push({ ms, cross: c.direction === 'IN' ? 'IN' : 'OUT', lat: c.lat != null ? +c.lat : null, lng: c.lng != null ? +c.lng : null, label: c.locatie || '' });
  }
  for (const e of evidence || []) ev.push(e);
  ev.sort((a, b) => (a.ms - b.ms) || ((a.cross ? 0 : 1) - (b.cross ? 0 : 1)));

  const inferred = [];
  let inRo = true;                                   // a diurna-motor alapállapota: Romániában
  let last = { ms: startMs, lat: null, lng: null, label: '' };
  let lastCrossMs = -Infinity;
  for (const e of ev) {
    if (e.cross) {
      inRo = e.cross === 'IN';
      last = { ms: e.ms, lat: e.lat, lng: e.lng, label: e.label };
      lastCrossMs = e.ms;
      continue;
    }
    if (e.inRo === inRo) { last = e; continue; }
    // egy frissen rögzített átlépés után a beírt (kézi) óra pontatlansága ne fordítsa vissza
    if (e.src !== 'gps' && e.ms - lastCrossMs < CROSS_TRUST_MS) continue;
    if (e.ms <= last.ms) { inRo = e.inRo; last = e; continue; }
    const at = placeCrossing(last, e, e.inRo, track || []);
    const from = last.label ? String(last.label).slice(0, 40) : '';
    const to = e.label ? String(e.label).slice(0, 40) : '';
    inferred.push({
      datetime: new Date(at.ms).toISOString(),
      direction: e.inRo ? 'IN' : 'OUT',
      tara: 'RO',
      locatie: 'Dedusă din traseu' + (from || to ? ': ' + [from, to].filter(Boolean).join(' → ') : ''),
      source: 'inferred',
      how: at.how,
    });
    inRo = e.inRo;
    last = e;
  }
  return inferred;
}

const _sortRows = (a) => a.sort((x, y) => (roTime.toMs(x.datetime) || 0) - (roTime.toMs(y.datetime) || 0));

/**
 * A menetlevél diurnája.
 * @param {object} pool
 * @param {object} w { email, dep, arr, companyId, plate, puncte }
 *   dep / arr: zóna nélküli helyi idő ('YYYY-MM-DDTHH:MM') — tárolt értékből `roTime.wallFromDb`.
 * @param {object} [opts] { geocode } — tesztekhez
 * @returns {{ externDays, internDays, days, details, inWindow, forCalc, inferred, mode }}
 */
async function computeWaybillDiurna(pool, w, opts) {
  const dep = w.dep, arr = w.arr;
  const empty = { externDays: 0, internDays: 0, days: 0, details: [], crossingLog: [], inWindow: [], forCalc: [], inferred: [], mode: 'manual' };
  const depMs = roTime.toMs(dep), arrMs = roTime.toMs(arr);
  if (depMs == null || arrMs == null || depMs >= arrMs) return empty;

  const tc = w.email
    ? await fetchTripCrossings(pool, w.email, dep, arr, { companyId: w.companyId || null, plate: w.plate || null })
    : { inWindow: [], forCalc: [], mode: 'manual', plate: '' };

  let inferred = [];
  try {
    const plate = tc.plate || w.plate || '';
    const fromDay = roTime.roDay(depMs - 86400000), toDay = roTime.roDay(arrMs + 86400000);
    const track = w.companyId && plate ? await _loadTrack(pool, w.companyId, plate, fromDay, toDay) : [];
    const evid = (await pointEvidence(pool, w.companyId, w.puncte, opts))
      .filter((e) => e.ms >= depMs - 3600 * 1000 && e.ms <= arrMs + 3600 * 1000)
      .concat(noonEvidence(track, depMs, arrMs));
    const startMs = roTime.roLocalToMs(roTime.roDay(depMs), '00:00');
    inferred = inferCrossings(tc.forCalc, evid, startMs, track);
  } catch (e) { console.warn('[diurna] útvonal-következtetés hiba:', e.message); inferred = []; }

  const forCalc = _sortRows(tc.forCalc.concat(inferred));
  const inWindow = _sortRows(tc.inWindow.concat(inferred));
  const c = calculateDiurna(dep, arr, forCalc);
  return {
    externDays: c.externDays || 0,
    internDays: c.internDays || 0,
    days: c.days != null ? c.days : (c.externDays + c.internDays),
    details: c.details || [],
    crossingLog: c.crossingLog || [],
    inWindow, forCalc, inferred, mode: tc.mode,
  };
}

/** Tárolt menetlevél-sor → computeWaybillDiurna bemenet. */
function fromRow(f, cid) {
  return {
    email: f.email_sofer || null,
    dep: roTime.wallFromDb(f.indulas_dt),
    arr: roTime.wallFromDb(f.erkezes_dt),
    companyId: cid || f.company_id || null,
    plate: f.numar_camion || null,
    puncte: Array.isArray(f.puncte) ? f.puncte : [],
  };
}

/**
 * A régi (hibás) számítással mentett menetlevelek egyszeri újraszámolása.
 * Csak ott írunk, ahol a TÁROLT diurna pontosan a régi számítás eredménye — vagyis
 * senki nem írta át kézzel. A régi számítás: az indulás / érkezés UTC-ként olvasva
 * (`…Z`), útvonal-pótlás nélkül. Minden sort egyszer néz meg (`diurna_v` = 2).
 * @returns {Promise<{checked:number, updated:number}>}
 */
async function recalcLegacy(pool, limit) {
  let checked = 0, updated = 0;
  let rows = [];
  try {
    const r = await pool.query(
      `SELECT id, company_id, email_sofer, numar_camion, indulas_dt, erkezes_dt, diurna_externa, diurna_interna, puncte
         FROM fuvarlevelek WHERE diurna_v < 2 ORDER BY id LIMIT $1`, [limit || 40]);
    rows = r.rows;
  } catch (_) { return { checked, updated }; }   // migráció előtt
  for (const f of rows) {
    checked++;
    try {
      if (f.indulas_dt && f.erkezes_dt && f.email_sofer && f.company_id) {
        const inp = fromRow(f, f.company_id);
        const tc = await fetchTripCrossings(pool, inp.email, inp.dep, inp.arr, { companyId: inp.companyId, plate: inp.plate });
        const old = calculateDiurna(inp.dep + 'Z', inp.arr + 'Z', tc.forCalc);
        const ex = Number(f.diurna_externa || 0), inn = Number(f.diurna_interna || 0);
        if (ex === old.externDays && inn === old.internDays) {
          const now = await computeWaybillDiurna(pool, inp);
          if (now.externDays !== ex || now.internDays !== inn) {
            await pool.query(
              `UPDATE fuvarlevelek SET diurna_externa = $3, diurna_interna = $4, hataratok = $5::jsonb
                WHERE id = $1 AND company_id = $2 AND diurna_externa = $6 AND diurna_interna = $7`,
              [f.id, f.company_id, now.externDays, now.internDays, JSON.stringify(now.inWindow), ex, inn]);
            updated++;
            try {
              await require('./audit').record({ company_id: f.company_id, user_email: 'system', action: 'waybill.diurna_recalc',
                entity_type: 'fuvarlevel', entity_id: String(f.id),
                detail: { before: { ext: ex, int: inn }, after: { ext: now.externDays, int: now.internDays }, inferred: now.inferred.length } }, pool);
            } catch (_) {}
          }
        }
      }
    } catch (e) { console.warn('[diurna] újraszámolás hiba', f.id, e.message); }
    await pool.query('UPDATE fuvarlevelek SET diurna_v = 2 WHERE id = $1', [f.id]).catch(() => {});
  }
  return { checked, updated };
}

module.exports = { recalcLegacy, computeWaybillDiurna, fromRow, inferCrossings, pointEvidence, countryFromText, placeCrossing, noonEvidence };
