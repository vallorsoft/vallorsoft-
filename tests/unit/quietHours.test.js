const q = require('../../lib/quietHours');

// Europe/Bucharest: télen UTC+2.
const at = (iso) => new Date(iso);
const W = q.parseWindow('23-5');

describe('quietHours', () => {
  test('parseWindow: alap, off, érvénytelen', () => {
    expect(q.parseWindow(undefined)).toEqual({ from: 23, to: 5 });
    expect(q.parseWindow('0-5')).toEqual({ from: 0, to: 5 });
    expect(q.parseWindow('off')).toBeNull();
    expect(q.parseWindow('5-5')).toBeNull();
    expect(q.parseWindow('25-3')).toBeNull();
    expect(q.parseWindow('abc')).toBeNull();
  });

  test('isQuiet bukaresti idő szerint, éjfélen átnyúló ablak', () => {
    expect(q.isQuiet(at('2026-12-02T20:59:00Z'), W)).toBe(false); // 22:59
    expect(q.isQuiet(at('2026-12-02T21:00:00Z'), W)).toBe(true);  // 23:00
    expect(q.isQuiet(at('2026-12-03T01:00:00Z'), W)).toBe(true);  // 03:00
    expect(q.isQuiet(at('2026-12-03T02:59:59Z'), W)).toBe(true);  // 04:59:59
    expect(q.isQuiet(at('2026-12-03T03:00:00Z'), W)).toBe(false); // 05:00
    expect(q.isQuiet(at('2026-12-03T03:00:00Z'), null)).toBe(false);
  });

  test('secondsUntilEnd', () => {
    expect(q.secondsUntilEnd(at('2026-12-02T21:00:00Z'), W)).toBe(6 * 3600);
    expect(q.secondsUntilEnd(at('2026-12-03T02:30:00Z'), W)).toBe(30 * 60);
    expect(q.secondsUntilEnd(at('2026-12-03T10:00:00Z'), W)).toBe(0);
  });

  test('guardTimers: csak a start alatt létrehozott időzítőt csomagolja', () => {
    jest.useFakeTimers();
    const old = process.env.DB_QUIET_HOURS;
    try {
      const calls = [];
      q.guardTimers(() => { setTimeout(() => calls.push('t'), 10); });
      const realSetTimeout = setTimeout;
      expect(typeof realSetTimeout).toBe('function');

      jest.setSystemTime(at('2026-12-02T22:00:00Z'));   // 00:00 → csend
      process.env.DB_QUIET_HOURS = '23-5';
      jest.advanceTimersByTime(20);
      expect(calls).toEqual([]);

      q.guardTimers(() => { setTimeout(() => calls.push('nappal'), 10); });
      jest.setSystemTime(at('2026-12-03T08:00:00Z'));   // 10:00
      jest.advanceTimersByTime(20);
      expect(calls).toEqual(['nappal']);

      // a guardTimers után a globális időzítő újra az eredeti
      setTimeout(() => calls.push('kint'), 5);
      jest.setSystemTime(at('2026-12-02T22:00:00Z'));
      jest.advanceTimersByTime(10);
      expect(calls).toEqual(['nappal', 'kint']);
    } finally {
      process.env.DB_QUIET_HOURS = old;
      if (old === undefined) delete process.env.DB_QUIET_HOURS;
      jest.useRealTimers();
    }
  });
});

describe('quietHours: csendes időben esedékes futás halasztása', () => {
  test('éjjel esedékes napi futás nem marad ki: a csend végén (+ szórás) egyszer lefut', () => {
    jest.useFakeTimers();
    const old = process.env.DB_QUIET_HOURS;
    try {
      process.env.DB_QUIET_HOURS = '23-5';
      jest.setSystemTime(at('2026-12-02T21:30:00Z'));   // 23:30 → csend
      const calls = [];
      q.guardTimers(() => { setInterval(() => calls.push('tick'), 60 * 1000); });
      jest.advanceTimersByTime(5 * 60 * 1000);          // 5 tick csendben → egy halasztott futás
      expect(calls).toEqual([]);
      // a csend vége 05:00 (5,5 óra múlva) + legfeljebb 5 perc szórás
      jest.setSystemTime(at('2026-12-03T03:06:00Z'));
      jest.advanceTimersByTime(5.5 * 3600 * 1000 + 6 * 60 * 1000);
      expect(calls.length).toBeGreaterThanOrEqual(1);
    } finally {
      process.env.DB_QUIET_HOURS = old;
      if (old === undefined) delete process.env.DB_QUIET_HOURS;
      jest.useRealTimers();
    }
  });
});

describe('schedulerLeader csendes időben', () => {
  const leader = require('../../lib/schedulerLeader');
  afterEach(() => { leader._reset(); jest.useRealTimers(); delete process.env.DB_QUIET_HOURS; });

  test('nappal bérel, csendben a vezető EGYSZER hosszabbít a csend végéig, utána hallgat', async () => {
    jest.useFakeTimers();
    process.env.DB_QUIET_HOURS = '23-5';
    jest.setSystemTime(at('2026-12-02T20:59:00Z'));       // 22:59
    const q1 = [];
    const pool = { query: jest.fn(async (sql, p) => { q1.push(p); return { rows: [{ holder: leader.holderId() }] }; }) };
    const start = jest.fn();
    const h = leader.runWhenLeader(pool, start, { log: { log() {}, warn() {}, error() {} } });
    await Promise.resolve(); await Promise.resolve();
    expect(start).toHaveBeenCalledTimes(1);
    expect(q1[0][2]).toBe('90');

    jest.setSystemTime(at('2026-12-02T21:00:00Z'));       // 23:00
    await jest.advanceTimersByTimeAsync(30 * 1000);
    expect(pool.query).toHaveBeenCalledTimes(2);
    expect(Number(q1[1][2])).toBeGreaterThan(6 * 3600);  // csend végéig + 5 perc
    await jest.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(pool.query).toHaveBeenCalledTimes(2);          // csendben nincs több lekérdezés

    jest.setSystemTime(at('2026-12-03T03:00:00Z'));       // 05:00
    await jest.advanceTimersByTimeAsync(30 * 1000);
    expect(pool.query).toHaveBeenCalledTimes(3);
    expect(q1[2][2]).toBe('90');
    h.stop();
  });
});
