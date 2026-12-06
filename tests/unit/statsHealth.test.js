// ============================================================
//  Unit-teszt — handlers/statsHealth.js
//  Cég-állapot pontszám, időszak-összehasonlítás és a kereső kapui.
// ============================================================
jest.mock('../../db', () => require('../helpers/db-mock').pool);

const { pool, rows, reset } = require('../helpers/db-mock');
const H = require('../../handlers/statsHealth');

function call(fn, user, args) {
  return new Promise((resolve) => {
    const req = { session: { user } };
    const res = { json: (payload) => resolve(payload) };
    fn(req, res, args);
  });
}
const ADMIN = { id: 1, email: 'a@x', pozicio: 'Admin', company_id: 1 };
const SOFER = { id: 3, email: 's@x', pozicio: 'Sofer', company_id: 1 };

beforeEach(() => { reset(); pool.query.mockResolvedValue(rows([])); });

describe('RPC-regiszter', () => {
  test('a belső segédek NEM hívhatók RPC-ként', () => {
    expect(Object.keys(H).sort()).toEqual(['getStatsHealth', 'statsSearch']);
    expect(typeof H._computeHealth).toBe('function');
  });
});

describe('_periods — összehasonlító ablak', () => {
  test('előző időszak: azonos hosszú, közvetlenül előtte', () => {
    const p = H._periods({ from: '2026-11-01', to: '2026-11-30', compare: 'prev_period' });
    expect(p.days).toBe(30);
    expect(p.prev.from.toISOString().slice(0, 10)).toBe('2026-10-02');
    expect(p.prev.toExcl.toISOString().slice(0, 10)).toBe('2026-11-01');
  });
  test('előző év: ugyanaz a szakasz egy évvel korábban', () => {
    const p = H._periods({ from: '2026-11-01', to: '2026-11-30', compare: 'prev_year' });
    expect(p.prev.from.toISOString().slice(0, 10)).toBe('2025-11-01');
    expect(p.prev.toExcl.toISOString().slice(0, 10)).toBe('2025-12-01');
  });
  test('nincs összehasonlítás → prev null; ismeretlen érték → prev_period', () => {
    expect(H._periods({ from: '2026-01-01', to: '2026-01-31', compare: 'none' }).prev).toBeNull();
    expect(H._periods({ from: '2026-01-01', to: '2026-01-31', compare: 'x' }).compare).toBe('prev_period');
  });
  test('felcserélt dátumok és hibás formátum kezelése', () => {
    const p = H._periods({ from: '2026-02-10', to: '2026-02-01' });
    expect(p.cur.from.toISOString().slice(0, 10)).toBe('2026-02-01');
    expect(() => H._periods({ from: 'xx', to: "'; DROP" })).not.toThrow();
  });
});

describe('_computeHealth', () => {
  const base = { revenue: 100000, margin_pct: 20, created: 50, cancel_rate: 2, utilization: 80 };
  test('jó helyzet → good', () => {
    const h = H._computeHealth(base, { revenue: 90000 }, { active: 10, late: 0, overdue: 0, outstanding: 5000 }, true);
    expect(h.verdict).toBe('good');
    expect(h.score).toBeGreaterThanOrEqual(75);
    expect(h.components.map((c) => c.key)).toEqual(['growth', 'margin', 'collection', 'reliability', 'utilization']);
  });
  test('zuhanó bevétel + nagy lejárt kintlévőség → critical', () => {
    const h = H._computeHealth(Object.assign({}, base, { margin_pct: 2, utilization: 30 }),
      { revenue: 200000 }, { active: 10, late: 6, overdue: 90000, outstanding: 100000 }, true);
    expect(h.verdict).toBe('critical');
  });
  test('pénzügyi jog nélkül a beszedés-összetevő kimarad', () => {
    const h = H._computeHealth(base, { revenue: 100000 }, { overdue: 5 }, false);
    expect(h.components.find((c) => c.key === 'collection')).toBeUndefined();
  });
  test('nincs adat → nodata', () => {
    const h = H._computeHealth({ revenue: 0, margin_pct: null, created: 0, cancel_rate: 0, utilization: null }, null, { active: 0 }, false);
    expect(h).toEqual({ score: null, verdict: 'nodata', components: [] });
  });
  test('pctDelta: 0 előző értéknél null', () => {
    expect(H._pctDelta(10, 0)).toBeNull();
    expect(H._pctDelta(110, 100)).toBe(10);
  });
});

describe('getStatsHealth / statsSearch — kapuk', () => {
  test('Sofer tiltva, DB-hívás nélkül', async () => {
    const r = await call(H.getStatsHealth, SOFER, { from: '2026-01-01', to: '2026-01-31' });
    expect(r.result.ok).toBe(false);
    const s = await call(H.statsSearch, SOFER, { q: 'abc' });
    expect(s.result.ok).toBe(false);
    expect(pool.query).not.toHaveBeenCalled();
  });
  test('Admin: válasz-szerkezet + minden lekérdezés a saját cégre szűr', async () => {
    const r = await call(H.getStatsHealth, ADMIN, { from: '2026-11-01', to: '2026-11-30', compare: 'prev_period' });
    expect(r.result.ok).toBe(true);
    expect(r.result.period).toEqual({ from: '2026-11-01', to: '2026-11-30', days: 30 });
    expect(r.result.prev_period).toEqual({ from: '2026-10-02', to: '2026-10-31' });
    expect(r.result.current).toHaveProperty('revenue', 0);
    expect(r.result.monthly.length).toBeGreaterThanOrEqual(12);
    pool.query.mock.calls.forEach(([sql, params]) => {
      expect(params[0]).toBe(1);
      expect(sql).toMatch(/\$1/);
    });
  });
  test('kereső: 2 karakter alatt nincs lekérdezés', async () => {
    const r = await call(H.statsSearch, ADMIN, { q: 'a' });
    expect(r.result).toEqual({ ok: true, drivers: [], vehicles: [], clients: [] });
    expect(pool.query).not.toHaveBeenCalled();
  });
  test('kereső: a keresőszöveg paraméterként megy, cégre szűrve', async () => {
    const r = await call(H.statsSearch, ADMIN, { q: "B 104' OR 1=1", from: '2026-01-01', to: '2026-12-31' });
    expect(r.result.ok).toBe(true);
    expect(pool.query).toHaveBeenCalledTimes(3);
    pool.query.mock.calls.forEach(([sql, params]) => {
      expect(params[0]).toBe(1);
      expect(params[1]).toBe("B 104' OR 1=1");
      expect(sql).not.toContain('OR 1=1');
    });
  });
});
