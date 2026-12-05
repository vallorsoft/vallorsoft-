// A sofőrnek a GPS-naplóból felajánlott érkezés / felrakás / lerakás
jest.mock('../../db', () => require('../helpers/db-mock').pool);
jest.mock('../../services/push', () => ({ sendPushToEmail: jest.fn(async () => {}), sendPushToRole: jest.fn(async () => {}) }));
const { pool, rows, reset } = require('../helpers/db-mock');
const go = require('../../lib/stopGpsOffers');

const T0 = Math.floor(Date.parse('2026-12-01T06:00:00Z') / 1000);
const A = [46.17, 21.31];      // felrakó
const B = [45.75, 21.23];      // lerakó (~47 km)
// pontsor: percenkénti pontok; segs: [[percek, lat, lng, sebesség]]
function track(segs) {
  const pts = []; let t = T0;
  for (const [min, lat, lng, sp] of segs) {
    for (let i = 0; i < min; i++) { pts.push([t, lat + (sp ? i * 0.004 : 0), lng, sp || 0]); t += 60; }
  }
  return pts;
}
const at = (min) => new Date((T0 + min * 60) * 1000).toISOString();

describe('halts / siteVisits', () => {
  test('állás felismerése, menet nem állás', () => {
    const pts = track([[30, A[0], A[1], 0], [20, A[0], A[1], 60], [40, B[0], B[1], 0], [5, B[0], B[1], 60]]);
    const h = go.halts(pts);
    expect(h.length).toBe(2);
    expect(h[0].from).toBe(T0);
    expect(h[0].ongoing).toBe(false);
    expect(go.siteVisits(h, A[0], A[1], 500).length).toBe(1);
    expect(go.siteVisits(h, B[0], B[1], 500)[0].from).toBe(T0 + 50 * 60);
  });
  test('adathiány ugyanott (gyújtás ki) = állás', () => {
    const pts = [[T0, A[0], A[1], 0], [T0 + 3 * 3600, A[0], A[1], 0], [T0 + 3 * 3600 + 60, A[0] + 0.05, A[1], 60]];
    const h = go.halts(pts);
    expect(h.length).toBe(1);
    expect(h[0].to - h[0].from).toBe(3 * 3600);
  });
  test('még ott áll → ongoing', () => {
    const h = go.halts(track([[20, A[0], A[1], 60], [15, B[0], B[1], 0]]));
    expect(h[h.length - 1].ongoing).toBe(true);
  });
  test('a helyen belüli két állás egy látogatás, rövid áthaladás nem', () => {
    const pts = track([[20, A[0], A[1], 0], [2, A[0] + 0.0025, A[1], 0], [20, A[0] + 0.0025, A[1], 0], [10, A[0], A[1], 70]]);
    const v = go.siteVisits(go.halts(pts), A[0], A[1], 500);
    expect(v.length).toBe(1);
    expect(v[0].to - v[0].from).toBeGreaterThan(30 * 60);
  });
  test('értelmetlen bemenet nem dob', () => {
    expect(go.halts(null)).toEqual([]);
    expect(go.halts([[1, 'x'], null, [2, 45, 21]])).toEqual([]);
    expect(go.siteVisits(null, 1, 2)).toEqual([]);
    expect(go.siteVisits([], NaN, 2)).toEqual([]);
  });
});

describe('planOffers', () => {
  const coords = { 1: { lat: A[0], lng: A[1], r: 500 }, 2: { lat: B[0], lng: B[1], r: 500 } };
  const pts = track([[30, A[0], A[1], 0], [20, A[0], A[1], 60], [40, B[0], B[1], 0], [5, B[0], B[1], 60]]);
  const hs = go.halts(pts);

  test('mindkét állomás: érkezés + kész, sorrendben', () => {
    const p = go.planOffers([{ id: 1, kind: 'pickup' }, { id: 2, kind: 'delivery' }], coords, hs, {});
    expect(p.map((x) => [x.stop_id, x.event])).toEqual([[1, 'both'], [2, 'both']]);
    expect(Date.parse(p[1].arrive)).toBeGreaterThan(Date.parse(p[0].done));
  });
  test('a sofőr gombnyomása nem kerül felajánlásra, csak a hiányzó', () => {
    const p = go.planOffers([{ id: 1, kind: 'pickup', arrived_at: at(1), done_at: at(29) },
      { id: 2, kind: 'delivery', arrived_at: at(51) }], coords, hs, {});
    expect(p).toEqual([expect.objectContaining({ stop_id: 2, event: 'done', arrive: null })]);
  });
  test('épp ott áll → csak érkezés, a későbbi nem', () => {
    const h2 = go.halts(track([[20, A[0], A[1], 60], [15, A[0] + 0.08, A[1], 0]]));
    const c = { 1: { lat: A[0] + 0.08, lng: A[1], r: 500 }, 2: coords[2] };
    const p = go.planOffers([{ id: 1, kind: 'pickup' }, { id: 2, kind: 'delivery' }], c, h2, {});
    expect(p).toEqual([expect.objectContaining({ stop_id: 1, event: 'arrive', done: null })]);
  });
  test('elvetett látogatás nem jön újra', () => {
    const first = go.planOffers([{ id: 1, kind: 'pickup' }], coords, hs, {});
    const dis = new Set([go.dismissKey(1, 'both', first[0].visit_from)]);
    expect(go.planOffers([{ id: 1, kind: 'pickup' }], coords, hs, { dismissed: dis })).toEqual([]);
  });
  test('ismétlődő hely: a második állomás csak az első utáni látogatást kaphatja', () => {
    const p2 = track([[30, A[0], A[1], 0], [20, A[0], A[1], 60], [40, B[0], B[1], 0], [20, B[0], B[1], 60], [30, A[0], A[1], 0], [5, A[0], A[1], 60]]);
    const c = { 1: coords[1], 2: coords[2], 3: coords[1] };
    const p = go.planOffers([{ id: 1, kind: 'pickup' }, { id: 2, kind: 'delivery' }, { id: 3, kind: 'pickup' }], c, go.halts(p2), {});
    expect(p.map((x) => x.stop_id)).toEqual([1, 2, 3]);
    expect(Date.parse(p[2].arrive)).toBeGreaterThan(Date.parse(p[1].done));
  });
  test('hely nélküli felrakó NEM ugorható át: a lerakó előtt kézi időmegadásra kerül', () => {
    const p = go.planOffers([{ id: 9, kind: 'pickup' }, { id: 2, kind: 'delivery' }], coords, hs, {});
    expect(p.map((x) => [x.stop_id, x.event, x.need || null])).toEqual([[9, 'manual', 'both'], [2, 'both', null]]);
    expect(p[0].arrive).toBeNull();
    expect(p[0].done).toBeNull();
  });
  test('2 felrakó (nincs a GPS-ben) + 2 lerakó (megvan) → a felrakók elöl, kézi megadással', () => {
    const p = go.planOffers([{ id: 8, kind: 'pickup' }, { id: 9, kind: 'pickup' }, { id: 2, kind: 'delivery' }, { id: 3, kind: 'delivery' }],
      { 2: coords[2], 3: coords[2] }, hs, {});
    expect(p.map((x) => [x.stop_id, x.event])).toEqual([[8, 'manual'], [9, 'manual'], [2, 'both']]);
  });
  test('ha később semmi nem történt, a meg nem talált felrakó nem kerül elő', () => {
    const far = { lat: A[0] + 1, lng: A[1], r: 500 };
    expect(go.planOffers([{ id: 9, kind: 'pickup' }, { id: 2, kind: 'delivery' }], { 9: far, 2: far }, hs, {})).toEqual([]);
  });
  test('a sofőr a lerakót megnyomta, a felrakót elfelejtette és nincs a GPS-ben → kézi felrakás', () => {
    const p = go.planOffers([{ id: 9, kind: 'pickup' }, { id: 2, kind: 'delivery', arrived_at: at(51), done_at: at(85) }], {}, hs, {});
    expect(p.map((x) => [x.stop_id, x.event])).toEqual([[9, 'manual']]);
  });
  test('a felrakó érkezése megvan, a vége nem található → kézi „kész" (csak a vége kell)', () => {
    const p = go.planOffers([{ id: 1, kind: 'pickup', arrived_at: at(1) }, { id: 2, kind: 'delivery' }], { 2: coords[2] }, hs, {});
    expect(p.map((x) => [x.stop_id, x.event, x.need || null])).toEqual([[1, 'manual', 'done'], [2, 'both', null]]);
  });
  test('szabad sorrendű lerakó-blokk: minden felrakó kész → a meg nem talált korábbi lerakó nem kötelező', () => {
    const p = go.planOffers([{ id: 1, kind: 'pickup', arrived_at: at(1), done_at: at(29) }, { id: 7, kind: 'delivery' }, { id: 2, kind: 'delivery' }],
      { 2: coords[2] }, hs, {});
    expect(p.map((x) => [x.stop_id, x.event])).toEqual([[2, 'both']]);
  });
  test('közbeékelt felrakó után a korábbi lerakó kötelező (a gomb sorrendje szerint)', () => {
    // P1 kész, D7 (nincs a GPS-ben), P8 (nincs), D2 (megvan) → D7 és P8 kézi, D2 utána
    const p = go.planOffers([{ id: 1, kind: 'pickup', arrived_at: at(1), done_at: at(29) }, { id: 7, kind: 'delivery' },
      { id: 8, kind: 'pickup' }, { id: 2, kind: 'delivery' }], { 2: coords[2] }, hs, {});
    expect(p.map((x) => [x.stop_id, x.event])).toEqual([[7, 'manual'], [8, 'manual'], [2, 'both']]);
  });
  test('tervezett nap előtt 1 nappal korábbi látogatás nem számít', () => {
    const p = go.planOffers([{ id: 1, kind: 'pickup', data: '2026-12-05' }], coords, hs, {});
    expect(p).toEqual([]);
  });
  test('egy későbbi állomás gombja felső korlát (a későbbi látogatás nem lehet az előző állomásé)', () => {
    const p = go.planOffers([{ id: 2, kind: 'delivery' }, { id: 1, kind: 'pickup', arrived_at: at(10) }], coords, hs, {});
    // a 2-es látogatása a felső korlát után van → nem az övé; mivel az 1-es megtörtént, a 2-es kézi
    expect(p.map((x) => [x.stop_id, x.event])).toEqual([[2, 'manual'], [1, 'done']]);
  });

  test('stopEligible / prevDoneSec: a sofőr-gomb sorrendje', () => {
    const P = (done) => ({ kind: 'pickup', done_at: done ? at(done) : null });
    const D = (done) => ({ kind: 'delivery', done_at: done ? at(done) : null });
    expect(go.stopEligible([P(0), D(0)], 1)).toBe(false);          // felrakó előtt nincs lerakás
    expect(go.stopEligible([P(10), D(0)], 1)).toBe(true);
    expect(go.stopEligible([P(10), D(0), D(0)], 2)).toBe(true);    // szabad lerakó-blokk
    expect(go.stopEligible([P(10), D(0), P(0), D(0)], 3)).toBe(false);
    expect(go.stopEligible([P(10), D(0), D(0), P(0)], 2)).toBe(false);   // egy későbbi felrakó is kész kell legyen
    expect(go.prevDoneSec([P(10), D(40), D(0)], 2)).toBe(T0 + 600);      // a blokk-testvér ideje nem számít
    expect(go.prevDoneSec([P(10), D(0)], 0)).toBeNull();
  });
});

describe('stopCoords', () => {
  beforeEach(() => reset());
  test('felismert pont elsőbbséget élvez, az elvetett nem; a hiányzó címet visszaadja', async () => {
    pool.query.mockResolvedValueOnce(rows([{ label: 'arad', lat: 46.1, lng: 21.3 }]));
    const r = await go.stopCoords([
      { id: 1, actual_lat: 45, actual_lng: 21, match_status: 'auto', loc: 'X' },
      { id: 2, actual_lat: 45, actual_lng: 21, match_status: 'rejected', loc: 'Arad' },
      { id: 3, loc: 'Ismeretlen hely' }]);
    expect(r.coords[1]).toMatchObject({ lat: 45, lng: 21, r: go.ZONE_ACTUAL_M });
    expect(r.coords[1].tiers).toEqual([[{ lat: 45, lng: 21, r: go.ZONE_ACTUAL_M, src: 'actual' }]]);
    expect(r.coords[2]).toMatchObject({ lat: 46.1, lng: 21.3, r: go.ZONE_GEO_M });
    expect(r.coords[3]).toBeUndefined();
    expect(r.need).toEqual(['ismeretlen hely']);
  });

  const SITE = [46.1902, 21.3305];   // ismétlődő felrakóhely (Arad, ipari park)
  test('helymemória: a cégnévvel egyező mentett hely az 1. réteg (a cím geokódja csak tartalék)', async () => {
    pool.query.mockResolvedValueOnce(rows([{ label: 'calea 6 vânători 10, arad, ro', lat: 46.17, lng: 21.31 }]));
    const r = await go.stopCoords([{ id: 1, kind: 'pickup', loc: 'Calea 6 Vânători 10, Arad, RO', firma: 'Kronospan SRL' }],
      { memRows: [{ label: 'Kronospan', firma: 'Kronospan', lat: SITE[0], lng: SITE[1], radius_m: 250 },
        { label: 'Kronospan', firma: 'Kronospan', lat: 45.95, lng: 23.57, radius_m: 250 }] });   // másik telephely, 170 km
    expect(r.coords[1].tiers[0]).toEqual([{ lat: SITE[0], lng: SITE[1], r: 400, src: 'memory' }]);
    expect(r.coords[1].tiers[1]).toEqual([{ lat: 46.17, lng: 21.31, r: go.ZONE_GEO_M, src: 'geo' }]);
  });
  test('korábbi fuvar megerősített pontja ugyanezen a címen → 1. réteg, akkor is, ha a cím nem geokódolható', async () => {
    pool.query.mockResolvedValueOnce(rows([{ label: 'str. fabricii 5, zona ind. vest, arad', lat: null, lng: null, created_at: new Date().toISOString() }]));
    const r = await go.stopCoords([{ id: 1, kind: 'pickup', loc: 'Str. Fabricii 5, Zona Ind. Vest, Arad', firma: 'Rebat' }],
      { pastRows: [
        { loc: 'Str. Fabricii 5, Zona Ind. Vest, Arad', firma: 'Rebat', actual_lat: SITE[0], actual_lng: SITE[1] },
        { loc: 'Str. Fabricii 5, Zona Ind. Vest, Arad', firma: 'Rebat', actual_lat: SITE[0] + 0.0005, actual_lng: SITE[1] },   // ugyanaz (≤ 200 m)
        { loc: 'Copșa Mică, RO', firma: 'Rebat', actual_lat: 46.11, actual_lng: 24.23 }] });   // más cím, más település
    expect(r.coords[1].tiers).toEqual([[{ lat: SITE[0], lng: SITE[1], r: go.ZONE_PAST_M, src: 'past' }]]);
    // a friss „nem található" nem kérdezzük újra, a település viszont kell (végső tartalék)
    expect(r.need).toEqual(['arad']);
  });
  test('a 3 napnál régebbi „nem található" cím újra geokódolandó; a település a végső tartalék', async () => {
    const old = new Date(Date.now() - 4 * 86400000).toISOString();
    pool.query.mockResolvedValueOnce(rows([{ label: 'hala 3, sântana', lat: null, lng: null, created_at: old },
      { label: 'sântana', lat: 46.34, lng: 21.5 }]));
    const r = await go.stopCoords([{ id: 1, kind: 'pickup', loc: 'Hala 3, Sântana' }]);
    expect(r.need).toEqual(['hala 3, sântana']);
    expect(r.coords[1].tiers).toEqual([[{ lat: 46.34, lng: 21.5, r: go.ZONE_CITY_M, src: 'city' }]]);
  });
  test('a fuvar-kiíráskor kiválasztott koordináta pótolja a hiányzó geokódot; beírt koordináta pontos hely', async () => {
    pool.query.mockResolvedValueOnce(rows([]));
    const r = await go.stopCoords([
      { id: 1, kind: 'pickup', loc: 'Strada Industriei 2, Arad, RO' },
      { id: 2, kind: 'delivery', loc: '45.75123, 21.23456' }],
    { routeGeo: { waypoints: [{ address: 'Strada Industriei 2, Arad, RO', lat: 46.2, lng: 21.35 }] } });
    expect(r.coords[1].tiers).toEqual([[{ lat: 46.2, lng: 21.35, r: go.ZONE_GEO_M, src: 'route' }]]);
    expect(r.coords[2].tiers).toEqual([[{ lat: 45.75123, lng: 21.23456, r: go.ZONE_ACTUAL_M, src: 'coord' }]]);
  });
});

describe('rétegzett hely-keresés (ismétlődő felrakóhely)', () => {
  const SITE = [46.1902, 21.3305];
  const FUEL = [46.17, 21.31];   // benzinkút a geokódolt cím-ponton (~2,7 km)
  test('a pontos helyen talált látogatás nyer a cím környéki korábbi állás ellen', () => {
    const hs = go.halts(track([[20, FUEL[0], FUEL[1], 0], [10, FUEL[0], FUEL[1], 50], [60, SITE[0], SITE[1], 0], [10, SITE[0], SITE[1], 60]]));
    const c = { 1: { tiers: [[{ lat: SITE[0], lng: SITE[1], r: 400 }], [{ lat: FUEL[0], lng: FUEL[1], r: 2500 }]] } };
    const p = go.planOffers([{ id: 1, kind: 'pickup' }], c, hs, {});
    expect(p).toHaveLength(1);
    expect(p[0].arrive).toBe(at(30));
  });
  test('ha a pontos helyen nincs látogatás, a tervezett cím környéke a tartalék', () => {
    const hs = go.halts(track([[20, FUEL[0], FUEL[1], 0], [10, FUEL[0], FUEL[1], 50]]));
    const c = { 1: { tiers: [[{ lat: SITE[0] + 0.3, lng: SITE[1], r: 400 }], [{ lat: FUEL[0], lng: FUEL[1], r: 2500 }]] } };
    const p = go.planOffers([{ id: 1, kind: 'pickup' }], c, hs, {});
    expect(p.map((x) => [x.stop_id, x.event, x.arrive])).toEqual([[1, 'both', at(0)]]);
  });
  test('két távoli zóna állásai nem vonódnak egy látogatássá', () => {
    const far = [SITE[0] + 0.25, SITE[1]];   // ~28 km
    const hs = go.halts(track([[20, SITE[0], SITE[1], 0], [20, SITE[0], SITE[1], 80], [20, far[0], far[1], 0], [5, far[0], far[1], 60]]));
    const v = go.siteVisits(hs, [{ lat: SITE[0], lng: SITE[1], r: 400 }, { lat: far[0], lng: far[1], r: 400 }]);
    expect(v.length).toBe(2);
  });
});

describe('handlers/stopGpsOffers', () => {
  const h = require('../../handlers/stopGpsOffers');
  const drv = { pozicio: 'Sofer', company_id: 7, email: 'a@b.ro', nume: 'Ion' };
  const call = (fn, u, arg) => new Promise((ok) => h[fn]({ session: { user: u }, headers: {}, ip: '1' }, { json: (b) => ok(b.result) }, [arg]));
  beforeEach(() => reset());

  test('csak sofőr', async () => {
    for (const fn of ['getMyGpsStopOffers', 'confirmGpsStopOffer', 'dismissGpsStopOffer']) {
      const r = await call(fn, { pozicio: 'Manager', company_id: 7 }, {});
      expect(r.ok).toBe(false);
    }
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('elfogadás: csak az üres mezőt tölti, saját fuvarra szűrve, lerakás után lezár', async () => {
    const now = Date.now();
    pool.query.mockResolvedValueOnce(rows([{ id: 5, order_id: 'O1', kind: 'delivery', stop_index: 0, arrived_at: null, done_at: null, status: 'In Curs' }]));
    pool.query.mockResolvedValueOnce(rows([{ id: 4, kind: 'pickup', done_at: new Date(now - 5 * 3600e3).toISOString() },
      { id: 5, kind: 'delivery', done_at: null }]));                // a fuvar állomásai (sorrend-őr)
    pool.query.mockResolvedValueOnce({ rows: [], rowCount: 1 });   // UPDATE stop
    pool.query.mockResolvedValueOnce({ rows: [], rowCount: 0 });   // nincs nyitott lerakó
    pool.query.mockResolvedValue({ rows: [], rowCount: 1 });
    const r = await call('confirmGpsStopOffer', drv, { stop_id: 5,
      arrive_at: new Date(now - 3 * 3600e3).toISOString(), done_at: new Date(now - 2 * 3600e3).toISOString() });
    expect(r).toEqual({ ok: true, status: 'Finalizat' });
    const own = pool.query.mock.calls[0];
    expect(own[0]).toMatch(/LOWER\(o\.email_sofer\) = LOWER\(\$3\)/);
    expect(own[1]).toEqual([5, 7, 'a@b.ro']);
    expect(pool.query.mock.calls[1][1]).toEqual(['O1', 7]);
    expect(pool.query.mock.calls[2][0]).toMatch(/COALESCE\(arrived_at, \$3::timestamptz\)/);
    expect(pool.query.mock.calls[2][1][4]).toBe(true);           // GPS-idő elfogadva
  });

  test('sorrend-őr: lerakó nem erősíthető meg, amíg a felrakó nyitva van', async () => {
    const now = Date.now();
    pool.query.mockResolvedValueOnce(rows([{ id: 5, order_id: 'O1', kind: 'delivery', stop_index: 0, arrived_at: null, done_at: null, status: 'In Curs' }]));
    pool.query.mockResolvedValueOnce(rows([{ id: 4, kind: 'pickup', done_at: null }, { id: 5, kind: 'delivery', done_at: null }]));
    const r = await call('confirmGpsStopOffer', drv, { stop_id: 5,
      arrive_at: new Date(now - 3 * 3600e3).toISOString(), done_at: new Date(now - 2 * 3600e3).toISOString() });
    expect(r).toEqual({ ok: false, err: 'Confirmă mai întâi etapele anterioare (încărcarea).' });
    expect(pool.query).toHaveBeenCalledTimes(2);                  // nincs UPDATE
  });

  test('sorrend-őr: az idő nem lehet az előző állomás kész-ideje előtt (kézi megadásnál sem)', async () => {
    const now = Date.now();
    pool.query.mockResolvedValueOnce(rows([{ id: 5, order_id: 'O1', kind: 'delivery', stop_index: 0, arrived_at: null, done_at: null, status: 'In Curs' }]));
    pool.query.mockResolvedValueOnce(rows([{ id: 4, kind: 'pickup', done_at: new Date(now - 2 * 3600e3).toISOString() },
      { id: 5, kind: 'delivery', done_at: null }]));
    const r = await call('confirmGpsStopOffer', drv, { stop_id: 5, edited: true,
      arrive_at: new Date(now - 4 * 3600e3).toISOString(), done_at: new Date(now - 3 * 3600e3).toISOString() });
    expect(r).toEqual({ ok: false, err: 'Ora nu poate fi înainte de etapa anterioară' });
    expect(pool.query).toHaveBeenCalledTimes(2);
  });

  test('elfogadás: kész az érkezés előtt → hiba', async () => {
    const now = Date.now();
    pool.query.mockResolvedValueOnce(rows([{ id: 5, order_id: 'O1', kind: 'pickup', stop_index: 0, arrived_at: null, done_at: null, status: 'Alocat' }]));
    const r = await call('confirmGpsStopOffer', drv, { stop_id: 5,
      arrive_at: new Date(now - 1 * 3600e3).toISOString(), done_at: new Date(now - 2 * 3600e3).toISOString() });
    expect(r.ok).toBe(false);
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test('elfogadás: idegen / lezárt állomás → nem található', async () => {
    pool.query.mockResolvedValueOnce(rows([]));
    const r = await call('confirmGpsStopOffer', drv, { stop_id: 99, done_at: new Date().toISOString() });
    expect(r.ok).toBe(false);
  });

  test('elvetés: rögzíti a látogatást', async () => {
    pool.query.mockResolvedValueOnce(rows([{ id: 5, order_id: 'O1', kind: 'pickup', stop_index: 0, status: 'In Curs' }]));
    pool.query.mockResolvedValue({ rows: [], rowCount: 1 });
    const r = await call('dismissGpsStopOffer', drv, { stop_id: 5, event: 'both', visit_from: T0 });
    expect(r.ok).toBe(true);
    expect(pool.query.mock.calls[1][0]).toMatch(/INSERT INTO stop_gps_offer_dismiss/);
    expect(pool.query.mock.calls[1][1].slice(0, 4)).toEqual([7, 5, 'both', T0]);
  });

  test('elvetés: hibás esemény → nincs DB-hívás', async () => {
    const r = await call('dismissGpsStopOffer', drv, { stop_id: 5, event: 'x', visit_from: T0 });
    expect(r.ok).toBe(false);
    expect(pool.query).not.toHaveBeenCalled();
  });
});

// ── Háttér-keresés: lerakási nap 18:00, másnap 08:00 és 18:00 ──
// SQL-alapú mock: a lekérdezés szövege dönti el a választ (a sorrend nem számít)
function sqlRouter(routes) {
  pool.query.mockImplementation(async (sql, params) => {
    for (const [re, fn] of routes) if (re.test(sql)) return typeof fn === 'function' ? fn(sql, params) : fn;
    return rows([]);
  });
}

describe('scanSlots / dueSlots', () => {
  test('a tervezett lerakási nap 18:00, másnap 08:00 és 18:00 (helyi idő)', () => {
    expect(go.scanSlots('2026-12-05').map((t) => new Date(t).toISOString())).toEqual([
      '2026-12-05T16:00:00.000Z', '2026-12-06T06:00:00.000Z', '2026-12-06T16:00:00.000Z']);
  });
  test('nyári / téli időszámítás váltásakor is helyi idő szerint', () => {
    expect(go.scanSlots('2026-03-28').map((t) => new Date(t).toISOString())).toEqual([
      '2026-03-28T16:00:00.000Z', '2026-03-29T05:00:00.000Z', '2026-03-29T15:00:00.000Z']);
    expect(go.scanSlots('2026-10-24').map((t) => new Date(t).toISOString())).toEqual([
      '2026-10-24T15:00:00.000Z', '2026-10-25T06:00:00.000Z', '2026-10-25T16:00:00.000Z']);
  });
  test('esedékes: az időpont után 3 órán belül; előtte és utána nem', () => {
    const [s1, s2] = go.scanSlots('2026-12-05');
    expect(go.dueSlots('2026-12-05', s1 - 60000)).toEqual([]);
    expect(go.dueSlots('2026-12-05', s1)).toEqual([s1]);
    expect(go.dueSlots('2026-12-05', s1 + 2 * 3600e3)).toEqual([s1]);
    expect(go.dueSlots('2026-12-05', s1 + 3 * 3600e3)).toEqual([]);
    expect(go.dueSlots('2026-12-05', s2 + 30 * 60000)).toEqual([s2]);
  });
  test('összesen pontosan 3 időpont', () => {
    expect(go.SCAN_SLOTS.length).toBe(3);
  });
});

describe('dueScanJobs', () => {
  beforeEach(() => reset());
  test('sofőrönként + időpontonként csoportosít, a már lefutottat kihagyja', async () => {
    const now = go.scanSlots('2026-12-05')[0] + 10 * 60000;   // dec. 5. 18:10
    sqlRouter([
      [/FROM orders o\s+JOIN order_stops/, (sql, p) => {
        expect(p).toEqual(['2026-12-04', '2026-12-05']);
        expect(sql).toMatch(/s\.kind = 'delivery' AND s\.done_at IS NULL/);
        return rows([
          { company_id: 7, order_id: 'O1', email: 'a@b.ro', day: '2026-12-05' },
          { company_id: 7, order_id: 'O2', email: 'a@b.ro', day: '2026-12-05' },
          { company_id: 7, order_id: 'O3', email: 'c@d.ro', day: '2026-12-05' },
          { company_id: 7, order_id: 'O4', email: 'c@d.ro', day: '2026-12-04' },   // dec. 4 → 3. időpont: dec. 5. 18:00
          { company_id: 7, order_id: 'O5', email: 'e@f.ro', day: '2026-12-04' }]);
      }],
      [/FROM stop_gps_offer_scans/, rows([
        { order_id: 'O3', slot_at: new Date(go.scanSlots('2026-12-05')[0]) },
        { order_id: 'O5', slot_at: new Date(go.scanSlots('2026-12-04')[2]) }])],
    ]);
    const jobs = await go.dueScanJobs(now);
    const s = go.scanSlots('2026-12-05')[0];
    expect(go.scanSlots('2026-12-04')[2]).toBe(s);
    expect(jobs).toEqual([
      { company_id: 7, email: 'a@b.ro', slot: s, orderIds: ['O1', 'O2'], days: { O1: '2026-12-05', O2: '2026-12-05' } },
      { company_id: 7, email: 'c@d.ro', slot: s, orderIds: ['O4'], days: { O4: '2026-12-04' } }]);
  });
  test('nincs esedékes fuvar → nem kérdez tovább', async () => {
    sqlRouter([[/FROM orders o\s+JOIN order_stops/, rows([])]]);
    expect(await go.dueScanJobs(Date.now())).toEqual([]);
    expect(pool.query).toHaveBeenCalledTimes(1);
  });
});

describe('runScan', () => {
  const push = require('../../services/push');
  const day = '2026-12-01';
  const slot = () => go.scanSlots(day)[0];
  const pts = track([[30, A[0], A[1], 0], [20, A[0], A[1], 60], [40, B[0], B[1], 0], [5, B[0], B[1], 60]]);
  const stops = [
    { id: 1, kind: 'pickup', stop_index: 0, seq_index: 0, loc: 'Arad', firma: 'X', data: day, arrived_at: at(1), done_at: at(29), actual_lat: A[0], actual_lng: A[1], match_status: 'auto' },
    { id: 2, kind: 'delivery', stop_index: 0, seq_index: 1, loc: 'Timișoara', firma: 'Y', data: day, arrived_at: null, done_at: null, actual_lat: B[0], actual_lng: B[1], match_status: 'auto' }];
  const job = () => ({ company_id: 7, email: 'a@b.ro', slot: slot(), orderIds: ['O1'], days: { O1: day } });
  beforeEach(() => { reset(); push.sendPushToEmail.mockClear(); });

  function routes(claimCount) {
    const upd = [];
    sqlRouter([
      [/INSERT INTO stop_gps_offer_scans/, (sql, p) => { expect(p.slice(0, 3)).toEqual([7, 'O1', day]); return { rows: claimCount ? [{ id: 1 }] : [], rowCount: claimCount }; }],
      [/UPDATE stop_gps_offer_scans/, (sql, p) => { upd.push(p); return { rows: [], rowCount: 1 }; }],
      [/FROM stop_match_settings/, rows([])],
      [/FROM orders\s/, (sql, p) => { expect(p[2]).toEqual(['O1']); return rows([{ id: 'O1', fuvar_no: 'CMD-2026-0001', rendszam_camion: 'B 104 VLR', created_at: '2026-11-30T10:00:00Z', data_incarcare: day }]); }],
      [/FROM order_stops/, rows(stops)],
      [/FROM gps_track_days/, rows([{ points_json: JSON.stringify(pts) }])],
    ]);
    return upd;
  }

  test('talált ajánlat → rögzíti és push-t küld a sofőrnek (románul)', async () => {
    const upd = routes(1);
    const r = await go.runScan(job(), slot() + 5 * 60000);
    expect(r).toEqual({ found: 1 });
    expect(upd[0].slice(0, 3)).toEqual([7, 'O1', 1]);
    expect(push.sendPushToEmail).toHaveBeenCalledTimes(1);
    const [emails, payload, cid] = push.sendPushToEmail.mock.calls[0];
    expect(emails).toEqual(['a@b.ro']);
    expect(cid).toBe(7);
    expect(payload.title).toBe('🛰️ Verifică etapele din GPS');
    expect(payload.body).toBe('Am găsit în GPS 1 etapă nemarcată (CMD-2026-0001). Deschide aplicația și confirmă.');
    expect(payload.url).toBe('/sofer');
  });

  test('ugyanaz az időpont másodszor nem fut (foglalás ütközik)', async () => {
    routes(0);
    expect(await go.runScan(job(), slot() + 5 * 60000)).toEqual({ found: 0, skipped: true });
    expect(push.sendPushToEmail).not.toHaveBeenCalled();
    expect(pool.query.mock.calls.every(([sql]) => /INSERT INTO stop_gps_offer_scans/.test(sql))).toBe(true);
  });

  test('nincs találat → nincs push, de az időpont lefutottnak számít', async () => {
    const upd = routes(1);
    stops[1].done_at = at(90); stops[1].arrived_at = at(51);
    try {
      expect(await go.runScan(job(), slot() + 5 * 60000)).toEqual({ found: 0 });
      expect(upd[0][2]).toBe(0);
      expect(push.sendPushToEmail).not.toHaveBeenCalled();
    } finally { stops[1].done_at = null; stops[1].arrived_at = null; }
  });

  test('az ajánlat viszi az állomás tervezett napját (a cégnév mellé)', async () => {
    routes(1);
    const items = await go.offersForDriver({ company_id: 7, email: 'a@b.ro' }, slot() + 5 * 60000, { orderIds: ['O1'] });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ stop_id: 2, kind: 'delivery', loc: 'Timișoara', firma: 'Y', planned: day });
  });

  test('push-szöveg több ajánlatnál', () => {
    const p = go.scanPushPayload([{ fuvar_no: 'A1' }, { fuvar_no: 'A1' }, { fuvar_no: 'B2' }]);
    expect(p.body).toBe('Am găsit în GPS 3 etape nemarcate (A1, B2). Deschide aplicația și confirmă.');
  });
});

describe('offersForDriver: ismétlődő felrakóhely (a cím nem geokódolható)', () => {
  const SITE = [46.1902, 21.3305];
  const D = [45.75, 21.23];
  const LOC = 'Str. Fabricii 5, Zona Ind. Vest, Arad';
  const pts = track([[45, SITE[0], SITE[1], 0], [20, SITE[0], SITE[1], 70], [40, D[0], D[1], 0], [5, D[0], D[1], 60]]);
  const stops = [
    { id: 11, kind: 'pickup', stop_index: 0, seq_index: 0, loc: LOC, firma: 'Rebat', data: '2026-12-01', arrived_at: null, done_at: null, actual_lat: null, actual_lng: null, match_status: null },
    { id: 12, kind: 'delivery', stop_index: 0, seq_index: 1, loc: 'Timișoara', firma: 'Y', data: '2026-12-01', arrived_at: at(66), done_at: at(100), actual_lat: null, actual_lng: null, match_status: null }];
  function routes(extra) {
    const seen = [];
    sqlRouter([
      [/FROM stop_match_settings/, rows([])],
      [/FROM orders\s/, (sql) => { expect(sql).toMatch(/route_geo/); return rows([{ id: 'O5', fuvar_no: 'CMD-2026-0080', rendszam_camion: 'AR 01 XYZ', created_at: '2026-11-30T10:00:00Z', data_incarcare: '2026-12-01', route_geo: null }]); }],
      [/FROM favorite_locations/, (sql, p) => { seen.push(['mem', p]); return rows(extra.mem || []); }],
      [/order_id <> \$2/, (sql, p) => { seen.push(['past', p]); return rows(extra.past || []); }],
      [/FROM order_stops/, rows(stops)],
      // a teljes cím és a település friss „nem található" → nincs geokódolás a tesztben
      [/FROM geo_cache/, (sql, p) => rows(p[0].map((label) => ({ label, lat: null, lng: null, created_at: new Date().toISOString() })))],
      [/FROM gps_track_days/, rows([{ points_json: JSON.stringify(pts) }])],
    ]);
    return seen;
  }
  beforeEach(() => reset());

  test('a régi motor: helymemória nélkül nincs találat a felrakóra', async () => {
    routes({});
    expect(await go.offersForDriver({ company_id: 7, email: 'a@b.ro' }, Date.parse(at(200)))).toEqual([]);
  });
  test('a cég helymemóriájában (⭐ / tanult hely) megvan → felajánlja a felrakást', async () => {
    const seen = routes({ mem: [{ label: 'Rebat Arad', firma: 'Rebat', address: LOC, lat: SITE[0], lng: SITE[1], radius_m: 250 }] });
    const items = await go.offersForDriver({ company_id: 7, email: 'a@b.ro' }, Date.parse(at(200)));
    expect(items).toEqual([expect.objectContaining({ stop_id: 11, kind: 'pickup', event: 'both', arrive: at(0), firma: 'Rebat', planned: '2026-12-01' })]);
    expect(seen.find((x) => x[0] === 'mem')[1]).toEqual([7]);
  });
  test('egy korábbi fuvar megerősített pontja ugyanezen a címen → felajánlja; a lekérdezés cégre szűrt', async () => {
    const seen = routes({ past: [{ loc: LOC, firma: 'Rebat', actual_lat: SITE[0], actual_lng: SITE[1] }] });
    const items = await go.offersForDriver({ company_id: 7, email: 'a@b.ro' }, Date.parse(at(200)));
    expect(items.map((x) => [x.stop_id, x.event])).toEqual([[11, 'both']]);
    const past = seen.find((x) => x[0] === 'past')[1];
    expect(past[0]).toBe(7);
    expect(past[1]).toBe('O5');
    expect(past[2]).toEqual([LOC.toLowerCase()]);
    expect(past[3]).toEqual(['rebat']);
  });
});

describe('kézi keresés (🛰️ ikon)', () => {
  const h = require('../../handlers/stopGpsOffers');
  const drv = { pozicio: 'Sofer', company_id: 7, email: 'k@b.ro', nume: 'Ion' };
  const call = (arg) => new Promise((ok) => h.getMyGpsStopOffers({ session: { user: drv }, headers: {}, ip: '1' }, { json: (b) => ok(b.result) }, [arg]));
  beforeEach(() => { reset(); h._manualLimiter._reset(); });

  test('kikapcsolt funkció → enabled:false, nem keres', async () => {
    sqlRouter([[/FROM stop_match_settings/, rows([{ auto_events: false }])]]);
    const r = await call({ manual: true });
    expect(r).toEqual({ ok: true, enabled: false, items: [] });
    expect(pool.query.mock.calls.some(([sql]) => /FROM orders/.test(sql))).toBe(false);
  });

  test('kézi keresés friss GPS-t kér (a CargoTrack-kulcsot keresi), sima betöltés nem', async () => {
    sqlRouter([]);
    await call({ manual: true });
    expect(pool.query.mock.calls.filter(([sql]) => /FROM orders/.test(sql)).length).toBe(1);
    reset();
    sqlRouter([[/FROM orders\s/, rows([{ id: 'O9', fuvar_no: null, rendszam_camion: 'CV01ABC', created_at: '2026-12-01T00:00:00Z', data_incarcare: null }])]]);
    await call({ manual: true });
    expect(pool.query.mock.calls.some(([sql]) => /provider='cargotrack'/.test(sql))).toBe(true);
    reset(); h._manualLimiter._reset();
    sqlRouter([[/FROM orders\s/, rows([{ id: 'O8', fuvar_no: null, rendszam_camion: 'CV02ABC', created_at: '2026-12-01T00:00:00Z', data_incarcare: null }])]]);
    await call({});
    expect(pool.query.mock.calls.some(([sql]) => /provider='cargotrack'/.test(sql))).toBe(false);
  });

  test('fojtás: 10 percen belül legfeljebb 6 kézi keresés', async () => {
    sqlRouter([]);
    for (let i = 0; i < 6; i++) expect((await call({ manual: true })).ok).toBe(true);
    const r = await call({ manual: true });
    expect(r.ok).toBe(false);
    expect(r.err).toMatch(/Prea multe căutări/);
    expect((await call({})).ok).toBe(true);   // a sima betöltést nem fojtja
  });

  test('a fojtó nem RPC (nem-enumerable)', () => {
    expect(Object.keys(h)).not.toContain('_manualLimiter');
  });
});

describe('sofőr kliens: 🛰️ ikon (sofer-gps-tips.js)', () => {
  const vm = require('vm');
  const fs = require('fs');
  const path = require('path');
  const src = fs.readFileSync(path.join(__dirname, '../../public/sofer-gps-tips.js'), 'utf8');

  function boot(result) {
    const els = {};
    const el = (id) => els[id] || (els[id] = { id, style: {}, innerHTML: '', disabled: false,
      classList: { _s: new Set(), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); } } });
    const toasts = [];
    const calls = [];
    const store = { vs_gps_tips_snooze: String(Date.now()) };
    const win = {
      t: (k) => k, toast: (m, k) => toasts.push([m, k]),
      fetch: (url, o) => { calls.push(JSON.parse(o.body)); return Promise.resolve({ json: () => Promise.resolve({ result: result }) }); },
    };
    const ctx = { window: win, document: { getElementById: el }, sessionStorage: {
      getItem: (k) => store[k] || null, setItem: (k, v) => { store[k] = v; }, removeItem: (k) => { delete store[k]; } },
      fetch: win.fetch, setTimeout, Date, String, parseInt };
    vm.createContext(ctx);
    vm.runInContext(src, ctx);
    return { api: win.SoferGpsTips, el, toasts, calls, store };
  }
  const tick = () => new Promise((r) => setImmediate(r));

  test('nincs találat → „nem találtam" üzenet, kézi jelzővel kér', async () => {
    const b = boot({ ok: true, enabled: true, items: [] });
    b.api.scan();
    expect(b.el('gpsScanBtn').disabled).toBe(true);
    await tick(); await tick();
    expect(b.calls[0]).toEqual({ functionName: 'getMyGpsStopOffers', arguments: [{ manual: true }] });
    expect(b.toasts.pop()).toEqual(['Nu am găsit nimic nou în GPS.', 'ok']);
    expect(b.el('gpsScanBtn').disabled).toBe(false);
  });

  test('találat → a halasztás ellenére megnyílik az ablak', async () => {
    const b = boot({ ok: true, enabled: true, items: [{ stop_id: 2, kind: 'delivery', event: 'both',
      arrive: '2026-12-01T07:00:00Z', done: '2026-12-01T08:00:00Z', visit_from: 1, loc: 'Timișoara' }] });
    b.api.scan();
    await tick(); await tick();
    expect(b.el('gpsTipModal').style.display).toBe('flex');
    expect(b.el('gtBody').innerHTML).toMatch(/Timișoara/);
    expect(b.store.vs_gps_tips_snooze).toBeUndefined();
  });

  test('a cégnév után a tervezett lerakási nap is látszik', async () => {
    const b = boot({ ok: true, enabled: true, items: [{ stop_id: 2, kind: 'delivery', event: 'both',
      arrive: '2026-12-01T07:00:00Z', done: '2026-12-01T08:00:00Z', visit_from: 1,
      loc: 'Copșa Mică, RO', firma: 'Rebat', planned: '2026-12-03' }] });
    b.api.scan();
    await tick(); await tick();
    const html = b.el('gtBody').innerHTML;
    const where = html.match(/<div class="gt-where">([\s\S]*?)<\/div>/)[1];
    expect(where).toMatch(/Copșa Mică, RO · Rebat<span class="gt-plan">📅 Descărcare planificată: <b>[^<]*03[^<]*<\/b><\/span>/);
  });

  test('felrakásnál „Încărcare planificată", tervezett nap nélkül nincs dátum', async () => {
    const b = boot({ ok: true, enabled: true, items: [
      { stop_id: 1, kind: 'pickup', event: 'done', done: '2026-12-01T08:00:00Z', visit_from: 1, loc: 'Arad', firma: 'X', planned: '2026-12-01' },
      { stop_id: 3, kind: 'delivery', event: 'arrive', arrive: '2026-12-01T09:00:00Z', visit_from: 2, loc: 'Deva', firma: 'Z', planned: null }] });
    b.api.scan();
    await tick(); await tick();
    const html = b.el('gtBody').innerHTML;
    expect(html).toMatch(/Arad · X<span class="gt-plan">📅 Încărcare planificată: <b>/);
    expect(html).toMatch(/📍 Deva · Z<\/div>/);
    expect((html.match(/gt-plan/g) || []).length).toBe(1);
  });

  test('meg nem talált felrakó: kézi időmegadás elöl, a lerakó addig tiltva; a mentés kézi (edited) megerősítés', async () => {
    const b = boot({ ok: true, enabled: true, items: [
      { stop_id: 9, order_id: 'O1', kind: 'pickup', event: 'manual', arrive: null, done: null, visit_from: 0, need: 'both', loc: 'Ostrowiec', firma: 'P1' },
      { stop_id: 2, order_id: 'O1', kind: 'delivery', event: 'both', arrive: '2026-12-04T09:00:00Z', done: '2026-12-04T10:00:00Z', visit_from: 5, loc: 'Brașov' },
      { stop_id: 7, order_id: 'O2', kind: 'delivery', event: 'both', arrive: '2026-12-04T11:00:00Z', done: '2026-12-04T12:00:00Z', visit_from: 6, loc: 'Sibiu' }] });
    b.api.scan();
    await tick(); await tick();
    const html = b.el('gtBody').innerHTML;
    expect(html).toMatch(/gt-item gt-manual/);
    expect(html).toMatch(/id="gtMA_9"/);
    expect(html).toMatch(/id="gtMD_9"/);
    expect(html).toMatch(/SoferGpsTips\.saveManual\('9\|manual\|0'\)/);
    // a 2-es lerakó (ugyanaz a fuvar) tiltva; a másik fuvar 7-es lerakója nem
    expect(html).not.toMatch(/SoferGpsTips\.ok\('2\|both\|5'\)/);
    expect(html).toMatch(/gt-wait/);
    expect(html).toMatch(/SoferGpsTips\.ok\('7\|both\|6'\)/);
    b.el('gtMA_9').value = '2026-12-02T15:10';
    b.el('gtMD_9').value = '2026-12-02T16:40';
    b.api.saveManual('9|manual|0');
    await tick();
    const last = b.calls.find((c) => c.functionName === 'confirmGpsStopOffer');
    expect(last).toBeTruthy();
    expect(last.arguments[0]).toMatchObject({ stop_id: 9, edited: true });
    expect(last.arguments[0].arrive_at).toBeTruthy();
    expect(last.arguments[0].done_at).toBeTruthy();
  });

  test('kézi megadás üres idővel → hibaüzenet, nincs mentés', async () => {
    const b = boot({ ok: true, enabled: true, items: [
      { stop_id: 9, order_id: 'O1', kind: 'pickup', event: 'manual', arrive: null, done: null, visit_from: 0, need: 'both' }] });
    b.api.scan();
    await tick(); await tick();
    const n = b.calls.length;
    b.api.saveManual('9|manual|0');
    await tick();
    expect(b.calls.length).toBe(n);
    expect(b.toasts.pop()).toEqual(['Completează ora.', 'err']);
  });

  test('kikapcsolt funkció → az ikon elrejtődik a betöltéskor', async () => {
    const b = boot({ ok: true, enabled: false, items: [] });
    b.api.load(true);
    await tick(); await tick();
    expect(b.el('gpsScanBtn').style.display).toBe('none');
  });
});
