// ============================================================
//  getLastVehicleReadings — hó-végi GPS snapshot pre-fill
//
//  A kezdő km / üzemanyag MINDIG az utolsó menetlevél záró értéke
//  (2026-12-06 óta). A hó-végi GPS-pillanatkép csak tartalék: akkor
//  ad értéket, ha a járműnek még nincs menetlevele (vagy abban az
//  adott mező nincs kitöltve) — a GPS-km nem azonos a műszerfaléval.
// ============================================================
jest.mock('../../db', () => require('../helpers/db-mock').pool);

const request = require('supertest');
const express = require('express');
const { pool, rows, reset } = require('../helpers/db-mock');
const { setUser, sessionMiddleware, fixtures } = require('../helpers/session-mock');

const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(sessionMiddleware);
app.use(require('../../routes/execute'));

function call(fn, args) {
  return request(app).post('/api/execute').send({ functionName: fn, arguments: args });
}

const CID = 1;
const SOFER = { ...fixtures.sofer, company_id: CID };

beforeEach(() => reset());

describe('getLastVehicleReadings — hó-végi snapshot csak tartalék', () => {
  test('van menetlevél → annak záró értékei, a snapshotot meg sem kérdezi', async () => {
    setUser(SOFER);
    pool.query.mockResolvedValueOnce(rows([{ id: 'FUV-1', km_sfarsit: 100500, cant_sfarsit: 620, last_arr: '2026-06-25T14:00:00Z' }]));
    const res = await call('getLastVehicleReadings', ['B123ABC']);
    expect(res.body.result).toMatchObject({ ok: true, km: 100500, fuel: 620, level: 620, from: 'FUV-1' });
    expect(pool.query).toHaveBeenCalledTimes(1);
  });

  test('újabb snapshot sem írja felül a menetlevél záró értékét', async () => {
    setUser(SOFER);
    pool.query
      .mockResolvedValueOnce(rows([{ id: 'FUV-1', km_sfarsit: 99800, cant_sfarsit: 500, last_arr: '2026-06-25T10:00:00Z' }]))
      .mockResolvedValueOnce(rows([{ mileage: '100000.0', fuel_level: '580.5' }]));
    const res = await call('getLastVehicleReadings', ['B123ABC']);
    expect(res.body.result.km).toBe(99800);
    expect(res.body.result.fuel).toBe(500);
  });

  test('nincs menetlevél → snapshot pre-fill', async () => {
    setUser(SOFER);
    pool.query
      .mockResolvedValueOnce(rows([]))                 // utolsó menetlevél: nincs
      .mockResolvedValueOnce(rows([]))                 // üzemanyag-tartalék: nincs
      .mockResolvedValueOnce(rows([{ mileage: '75000.0', fuel_level: '450.0' }]));
    const res = await call('getLastVehicleReadings', ['B123ABC']);
    expect(res.body.result.km).toBe(75000);
    expect(res.body.result.fuel).toBe(450);
    expect(res.body.result.from).toBeNull();
  });

  test('a menetlevélben nincs üzemanyag → a legutóbbi kitöltött; ha az sincs, a snapshot', async () => {
    setUser(SOFER);
    pool.query
      .mockResolvedValueOnce(rows([{ id: 'FUV-2', km_sfarsit: 99800, cant_sfarsit: null, last_arr: '2026-06-25T10:00:00Z' }]))
      .mockResolvedValueOnce(rows([{ cant_sfarsit: 410 }]));
    let res = await call('getLastVehicleReadings', ['B123ABC']);
    expect(res.body.result).toMatchObject({ km: 99800, fuel: 410 });
    reset();
    pool.query
      .mockResolvedValueOnce(rows([{ id: 'FUV-2', km_sfarsit: 99800, cant_sfarsit: 0, last_arr: null }]))
      .mockResolvedValueOnce(rows([]))
      .mockResolvedValueOnce(rows([{ mileage: '100000', fuel_level: '300' }]));
    res = await call('getLastVehicleReadings', ['B123ABC']);
    expect(res.body.result).toMatchObject({ km: 99800, fuel: 300 });
  });

  test('snapshot-tábla lekérdezés dob (pl. migráció nélkül) → nincs tartalék, nem hiba', async () => {
    setUser(SOFER);
    pool.query
      .mockResolvedValueOnce(rows([]))
      .mockResolvedValueOnce(rows([]))
      .mockRejectedValueOnce(new Error('relation "gps_month_end_snapshots" does not exist'));
    const res = await call('getLastVehicleReadings', ['B123ABC']);
    expect(res.body.result).toMatchObject({ ok: true, km: null, fuel: null });
  });

  test('nem-authentikált / rossz szerep → ok:false', async () => {
    setUser(null);
    const res = await call('getLastVehicleReadings', ['B123']);
    expect(res.status).toBe(401);
  });

  test('snapshot lekérdezés cégre + normalizált rendszámra szűrt', async () => {
    setUser(SOFER);
    pool.query.mockResolvedValueOnce(rows([])).mockResolvedValueOnce(rows([])).mockResolvedValueOnce(rows([]));
    await call('getLastVehicleReadings', ['b 123-abc']);
    expect(pool.query.mock.calls[0][1]).toEqual([CID, 'B123ABC']);
    expect(pool.query.mock.calls[2][1]).toEqual([CID, 'B123ABC']);
    const snapSql = String(pool.query.mock.calls[2][0]);
    expect(snapSql).toMatch(/gps_month_end_snapshots/);
    expect(snapSql).toMatch(/ORDER BY year DESC, month DESC/);
  });
});
