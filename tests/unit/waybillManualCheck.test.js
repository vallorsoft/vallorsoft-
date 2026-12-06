// ============================================================
//  Menetlevél kézi ellenőrzése a GPS-ből — tiszta függvények + handler-kapuk
//  (lib/waybillManualCheck.js, handlers/waybillCheck.js)
// ============================================================
jest.mock('../../db', () => ({ query: jest.fn() }));
jest.mock('../../lib/featureEnabled', () => ({ featureEnabled: jest.fn(async () => true) }));
jest.mock('../../lib/audit', () => ({ record: jest.fn(async () => {}), fromReq: jest.fn() }));

const pool = require('../../db');
const { featureEnabled } = require('../../lib/featureEnabled');
const mc = require('../../lib/waybillManualCheck');
const handlers = require('../../handlers/waybillCheck');

// 2026 júliusában Bukarest UTC+3
const S = (iso) => Math.floor(Date.parse(iso) / 1000);
function f0(extra) {
  return Object.assign({
    id: 'FUV-1', indulas_dt: '2026-07-01T05:00:00Z', erkezes_dt: '2026-07-03T18:00:00Z',
    km_inceput: 100000, km_sfarsit: 100800, order_ids: ['CMD-1'], diurna_externa: 0, diurna_interna: 0,
  }, extra || {});
}
const STOPS = [
  { id: 11, order_id: 'CMD-1', kind: 'pickup', loc: 'Arad', firma: 'A SRL', match_status: 'auto', match_score: 150,
    match_detail: { margin: 30, votes: 3 }, gps_arrived_at: '2026-07-01T07:00:00Z', gps_left_at: '2026-07-01T08:00:00Z',
    actual_lat: 46.18, actual_lng: 21.31, actual_address: 'Str. Fabricii 1, Arad (46.18000, 21.31000)' },
  { id: 12, order_id: 'CMD-1', kind: 'delivery', loc: 'Makó', match_status: 'suggested', match_score: 40,
    match_detail: { margin: 5 }, gps_arrived_at: '2026-07-02T09:00:00Z', gps_left_at: '2026-07-02T10:00:00Z',
    actual_lat: 46.21, actual_lng: 20.48, actual_address: 'Makó, Ipari út 2 (46.21000, 20.48000)' },
  { id: 13, order_id: 'CMD-1', kind: 'delivery', loc: 'Szeged', match_status: 'unmatched' },
  { id: 14, order_id: 'CMD-1', kind: 'delivery', loc: 'Hódmezővásárhely', firma: 'H KFT', match_status: 'unmatched',
    done_at: '2026-07-02T15:00:00Z', actual_address: null },
];
const PUNCTE = [
  { tip: 'Plecare', loc: 'Garaj', data: '2026-07-01', time: '07:00' },
  { tip: 'Încărcare', loc: 'Arad', data: '2026-07-01', time: '11:05', stopId: 11, orderId: 'CMD-1', role: 'loading' },
  { tip: 'Descărcare', loc: 'Makó', data: '2026-07-02', time: '09:00', stopId: 12, orderId: 'CMD-1', role: 'unloading' },
  { tip: 'Descărcare', loc: 'Szeged', data: '2026-07-02', time: '18:00', stopId: 13, orderId: 'CMD-1', role: 'unloading' },
  { tip: 'Sosire', loc: 'Garaj', data: '2026-07-03' },
];
// km-óra a 6. mezőben: indulás 100000, érkezés 100500 (a menetlevélen 800 km)
const TRACK = [
  [S('2026-07-01T04:50:00Z'), 46.1, 21.3, 0, 1, 100000],
  [S('2026-07-03T17:50:00Z'), 46.1, 21.3, 0, 1, 100500],
];

describe('puncteSig', () => {
  test('ugyanazokra a pontokra ugyanaz, változásra más', () => {
    const a = mc.puncteSig(PUNCTE);
    expect(mc.puncteSig(JSON.parse(JSON.stringify(PUNCTE)))).toBe(a);
    const b = PUNCTE.map((p) => ({ ...p })); b[2].time = '13:00';
    expect(mc.puncteSig(b)).not.toBe(a);
    // a rejtett mezők (stopId, GPS-jelölők) nem számítanak
    const c = PUNCTE.map((p) => ({ ...p, time_conf: 99 }));
    expect(mc.puncteSig(c)).toBe(a);
  });
  test('nem tömb → stabil üres ujjlenyomat', () => {
    expect(mc.puncteSig(null)).toBe(mc.puncteSig([]));
  });
});

describe('tripDays', () => {
  test('indulás → érkezés, helyi nap szerint, a mai napig', () => {
    expect(mc.tripDays(f0(), '2026-12-05')).toEqual(['2026-07-01', '2026-07-02', '2026-07-03']);
    expect(mc.tripDays(f0(), '2026-07-02')).toEqual(['2026-07-01', '2026-07-02']);
  });
  test('a pontok dátuma kitágítja; legfeljebb MAX_DAYS nap', () => {
    const f = f0({ puncte: [{ tip: 'Încărcare', data: '2026-06-30' }] });
    expect(mc.tripDays(f, '2026-12-05')[0]).toBe('2026-06-30');
    const long = f0({ erkezes_dt: '2026-10-01T10:00:00Z' });
    expect(mc.tripDays(long, '2026-12-05').length).toBe(mc.MAX_DAYS);
  });
  test('időpont nélkül a pontokból; semmi → üres', () => {
    expect(mc.tripDays({ puncte: [{ data: '2026-07-05' }, { data: '2026-07-04' }] }, '2026-12-05')).toEqual(['2026-07-04', '2026-07-05']);
    expect(mc.tripDays({}, '2026-12-05')).toEqual([]);
  });
});

describe('sureAddressStops', () => {
  test('biztos (auto, küszöb felett) és jóváhagyott cím rákerül; javaslat, kézi cím, sofőr-pont nem', () => {
    const stops = STOPS.map((s) => ({ ...s }));
    stops[2] = { ...stops[2], match_status: 'confirmed', actual_address: 'Szeged, Fő u. 1' };
    expect(mc.sureAddressStops(PUNCTE, stops, 80).sort()).toEqual(['11', '13']);
    // a cég küszöbe a pontszám fölött → az auto nem elég
    expect(mc.sureAddressStops(PUNCTE, stops, 200)).toEqual(['13']);
    // kézzel átírt cím (loc_planned, nincs loc_source) → érintetlen
    const pu = PUNCTE.map((p) => ({ ...p })); pu[1].loc_planned = 'Arad';
    expect(mc.sureAddressStops(pu, stops, 80)).toEqual(['13']);
    // már rajta van
    const pu2 = PUNCTE.map((p) => ({ ...p })); pu2[1].loc = STOPS[0].actual_address; pu2[1].loc_source = 'gps';
    expect(mc.sureAddressStops(pu2, stops, 80)).toEqual(['13']);
  });
  test('kézi ellenőrzésre váró (needs_manual) auto nem biztos', () => {
    const stops = STOPS.map((s) => ({ ...s })); stops[0].needs_manual = 'true';
    expect(mc.sureAddressStops(PUNCTE, stops, 80)).toEqual([]);
  });
});

describe('buildReport', () => {
  const rep = mc.buildReport({ f: f0(), puncte: PUNCTE, stops: STOPS, track: TRACK, changes: [], applied: new Set(),
    crossings: [{ datetime: '2026-07-01T12:00:00Z', direction: 'OUT', locatie: 'Nădlac II', source: 'auto' }],
    diurna: { externDays: 2, internDays: 1 } });
  const at = (i) => rep.points.find((p) => p.i === i);

  test('pontonként: sofőr-pont, rendben, bizonytalan, nincs GPS, hiányzó óra', () => {
    expect(at(0)).toMatchObject({ kind: 'start', time_state: 'driver' });
    expect(at(1)).toMatchObject({ kind: 'stop', time_state: 'ok', gps: { date: '2026-07-01', time: '11:00' } });
    expect(at(2)).toMatchObject({ time_state: 'unsure', gps: { date: '2026-07-02', time: '13:00' } });
    expect(at(2).conf).toBeLessThan(85);
    expect(at(3).time_state).toBe('no_gps');
    expect(at(4)).toMatchObject({ kind: 'end', time_state: 'missing' });
  });
  test('cím: a GPS-cím javaslatként, ha nincs rajta', () => {
    expect(at(1)).toMatchObject({ addr_state: 'suggested', addr: STOPS[0].actual_address });
    expect(at(3).addr_state).toBe('none');
  });
  test('a menetlevélről hiányzó, az út idején megtörtént állomás', () => {
    expect(rep.missing).toEqual([expect.objectContaining({ stop_id: 14, tip: 'Descărcare', role: 'unloading',
      loc: 'Hódmezővásárhely', date: '2026-07-02', time: '18:00' })]);
  });
  test('megtett km eltérés, diurna eltérés, határátlépések', () => {
    expect(rep.km).toEqual({ waybill: 800, gps: 500, diff: 300, warn: true });
    expect(rep.diurna).toEqual({ stored: { ext: 0, int: 0 }, calc: { ext: 2, int: 1 }, differs: true });
    expect(rep.crossings).toEqual([{ dir: 'OUT', at: '2026-07-01T12:00:00Z', loc: 'Nădlac II', source: 'auto' }]);
  });
  test('összesítő + ujjlenyomat', () => {
    expect(rep.summary).toMatchObject({ points: 5, ok: 1, unsure: 1, no_gps: 1, driver: 2, missing_stops: 1, addr_suggested: 2 });
    // ellenőrizendő: 1 bizonytalan idő + 2 cím + 1 hiányzó állomás + km + diurna + 1 hiányzó óra
    expect(rep.summary.todo).toBe(7);
    expect(rep.sig).toBe(mc.puncteSig(PUNCTE));
  });
  test('javított idő, kézi idő, rátett cím', () => {
    const pu = PUNCTE.map((p) => ({ ...p }));
    pu[2] = { ...pu[2], time: '13:00', time_source: 'gps', time_gps: '13:00 2026-07-02', loc: 'X', loc_source: 'gps', loc_gps: 'X' };
    pu[3] = { ...pu[3], time_source: 'manual' };
    const r = mc.buildReport({ f: f0(), puncte: pu, stops: STOPS, track: TRACK,
      changes: [{ i: 2, stopId: 12, from: '2026-07-02 09:00', to: '2026-07-02 13:00', conf: 90 }], applied: new Set(['12']) });
    expect(r.points[2]).toMatchObject({ time_state: 'fixed', from: '2026-07-02 09:00', conf: 90, addr_state: 'applied' });
    expect(r.points[3].time_state).toBe('manual');
    expect(r.summary.fixed).toBe(1);
  });
  test('km-eltérés a tűrésen belül nem jelzés; GPS nélkül nincs km-összevetés', () => {
    const r = mc.buildReport({ f: f0({ km_sfarsit: 100510 }), puncte: PUNCTE, stops: STOPS, track: TRACK });
    expect(r.km.warn).toBe(false);
    expect(mc.buildReport({ f: f0(), puncte: PUNCTE, stops: STOPS, track: [] }).km).toBeNull();
  });
  test('az út ablakán kívüli állomás nem „hiányzó"; az elvetett GPS-cím nem javaslat', () => {
    const stops = STOPS.map((s) => ({ ...s }));
    stops[3].done_at = '2026-07-10T10:00:00Z';
    stops[0].match_status = 'rejected';
    const r = mc.buildReport({ f: f0(), puncte: PUNCTE, stops, track: TRACK });
    expect(r.missing).toEqual([]);
    expect(r.points[1].addr_state).toBe('none');
  });
  test('sérült pontok nem dobnak hibát', () => {
    const r = mc.buildReport({ f: {}, puncte: [null, 'x', {}], stops: null, track: null });
    expect(r.points.length).toBe(3);
    expect(r.km).toBeNull();
  });
});

describe('foglalás SQL', () => {
  test('egyszerre csak egy futás; elavult „fut" újraindítható; két futás között szünet', () => {
    expect(mc.CLAIM_SQL).toMatch(/company_id = \$2/);
    expect(mc.CLAIM_SQL).toMatch(/'running'/);
    expect(mc.CLAIM_SQL).toMatch(new RegExp(mc.STALE_MIN + ' minutes'));
    expect(mc.CLAIM_SQL).toMatch(new RegExp(mc.MIN_GAP_SEC + ' seconds'));
  });
});

// ── handler-kapuk ──
function call(fn, user, arg) {
  const res = { body: null, json(o) { this.body = o; return this; } };
  return handlers[fn]({ session: { user }, headers: {}, ip: '127.0.0.1' }, res, arg === undefined ? [] : [arg]).then(() => res.body.result);
}
const ADMIN = { email: 'a@x.ro', pozicio: 'Admin', company_id: 7 };

describe('handlers/waybillCheck', () => {
  beforeEach(() => { pool.query.mockReset(); featureEnabled.mockReset(); featureEnabled.mockResolvedValue(true); });

  test('csak Admin/Manager; funkció-kapcsoló', async () => {
    expect((await call('waybillManualCheckStart', { pozicio: 'Sofer', company_id: 7 }, { id: 'F' })).err).toBe('Acces interzis');
    expect((await call('waybillManualCheckStatus', null, { id: 'F' })).ok).toBe(false);
    featureEnabled.mockResolvedValue(false);
    expect((await call('waybillManualCheckStart', ADMIN, { id: 'F' })).err).toMatch(/abonamentul/);
    expect(pool.query).not.toHaveBeenCalled();
  });

  test('más cég menetlevele nem található (company_id-szűrt)', async () => {
    pool.query.mockResolvedValueOnce({ rows: [] });
    const r = await call('waybillManualCheckStart', ADMIN, { id: 'F' });
    expect(r.ok).toBe(false);
    expect(pool.query.mock.calls[0][0]).toMatch(/company_id=\$2/);
    expect(pool.query.mock.calls[0][1]).toEqual(['F', 7]);
  });

  test('indítás: foglal, háttérben fut, azonnal válaszol', async () => {
    const spy = jest.spyOn(mc, 'run').mockResolvedValue({ status: 'done' });
    pool.query.mockResolvedValueOnce({ rows: [{ id: 'F', puncte: [], manual_check: null }] })   // _own
      .mockResolvedValueOnce({ rows: [{ id: 'F' }] });                                          // claim
    const r = await call('waybillManualCheckStart', ADMIN, { id: 'F' });
    expect(r).toEqual({ ok: true, running: true });
    expect(pool.query.mock.calls[1][0]).toMatch(/manual_check = jsonb_build_object/);
    await new Promise((res) => setImmediate(res));
    expect(spy).toHaveBeenCalledWith(7, 'F', 'a@x.ro');
    spy.mockRestore();
  });

  test('foglalt (épp fut) → nem indul még egyszer; túl korán → hibaüzenet', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 'F', puncte: [], manual_check: { status: 'running', started_at: new Date().toISOString() } }] })
      .mockResolvedValueOnce({ rows: [] });
    expect(await call('waybillManualCheckStart', ADMIN, { id: 'F' })).toEqual({ ok: true, running: true, already: true });
    pool.query.mockResolvedValueOnce({ rows: [{ id: 'F', puncte: [], manual_check: { status: 'done', finished_at: new Date().toISOString() } }] })
      .mockResolvedValueOnce({ rows: [] });
    const r = await call('waybillManualCheckStart', ADMIN, { id: 'F' });
    expect(r.ok).toBe(false);
    expect(r.err).toMatch(/peste un minut/);
  });

  test('állapot: jelentés + a mostani pontok ujjlenyomata; régóta „fut" → elavult', async () => {
    pool.query.mockResolvedValueOnce({ rows: [{ id: 'F', puncte: PUNCTE, manual_check: { status: 'done', report: { sig: 'x' } } }] });
    const r = await call('waybillManualCheckStatus', ADMIN, { id: 'F' });
    expect(r.ok).toBe(true);
    expect(r.sig_now).toBe(mc.puncteSig(PUNCTE));
    expect(r.state.status).toBe('done');
    const old = new Date(Date.now() - (mc.STALE_MIN + 1) * 60000).toISOString();
    pool.query.mockResolvedValueOnce({ rows: [{ id: 'F', puncte: [], manual_check: { status: 'running', started_at: old } }] });
    expect((await call('waybillManualCheckStatus', ADMIN, { id: 'F' })).state.status).toBe('stale');
  });
});
