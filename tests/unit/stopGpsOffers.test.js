// A sofőrnek a GPS-naplóból felajánlott érkezés / felrakás / lerakás
jest.mock('../../db', () => require('../helpers/db-mock').pool);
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
  test('hely nélküli állomás kimarad, de a többit nem akasztja meg', () => {
    const p = go.planOffers([{ id: 9, kind: 'pickup' }, { id: 2, kind: 'delivery' }], coords, hs, {});
    expect(p.map((x) => x.stop_id)).toEqual([2]);
  });
  test('tervezett nap előtt 1 nappal korábbi látogatás nem számít', () => {
    const p = go.planOffers([{ id: 1, kind: 'pickup', data: '2026-12-05' }], coords, hs, {});
    expect(p).toEqual([]);
  });
  test('egy későbbi állomás gombja felső korlát (a későbbi látogatás nem lehet az előző állomásé)', () => {
    const p = go.planOffers([{ id: 2, kind: 'delivery' }, { id: 1, kind: 'pickup', arrived_at: at(10) }], coords, hs, {});
    expect(p.map((x) => [x.stop_id, x.event])).toEqual([[1, 'done']]);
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
    expect(r.coords[1]).toEqual({ lat: 45, lng: 21, r: go.ZONE_ACTUAL_M });
    expect(r.coords[2]).toEqual({ lat: 46.1, lng: 21.3, r: go.ZONE_GEO_M });
    expect(r.coords[3]).toBeUndefined();
    expect(r.need).toEqual(['ismeretlen hely']);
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
    pool.query.mockResolvedValueOnce({ rows: [], rowCount: 1 });   // UPDATE stop
    pool.query.mockResolvedValueOnce({ rows: [], rowCount: 0 });   // nincs nyitott lerakó
    pool.query.mockResolvedValue({ rows: [], rowCount: 1 });
    const r = await call('confirmGpsStopOffer', drv, { stop_id: 5,
      arrive_at: new Date(now - 3 * 3600e3).toISOString(), done_at: new Date(now - 2 * 3600e3).toISOString() });
    expect(r).toEqual({ ok: true, status: 'Finalizat' });
    const own = pool.query.mock.calls[0];
    expect(own[0]).toMatch(/LOWER\(o\.email_sofer\) = LOWER\(\$3\)/);
    expect(own[1]).toEqual([5, 7, 'a@b.ro']);
    expect(pool.query.mock.calls[1][0]).toMatch(/COALESCE\(arrived_at, \$3::timestamptz\)/);
    expect(pool.query.mock.calls[1][1][4]).toBe(true);           // GPS-idő elfogadva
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
