// 🛞 Fuvar ETA — tiszta számoló-függvények
jest.mock('../../db', () => ({ query: jest.fn() }));
const eta = require('../../lib/orderEta');

const H = 3600;
// menet-pontsor: percenként egy pont a megadott sebességgel [t, lat, lng, speed]
function drive(t0, sec, kmh) { const out = []; for (let t = t0; t <= t0 + sec; t += 60) out.push([t, 45, 25, kmh]); return out; }

describe('movingIntervals / driveState', () => {
  test('a rövid (≤5 perc) állás nem szakítja meg a menetet', () => {
    const pts = drive(0, 3600, 80).concat(drive(3600 + 240, 1800, 80));
    const iv = eta.movingIntervals(pts);
    expect(iv.length).toBe(1);
  });
  test('napi vezetett idő a legutóbbi ≥9 órás pihenő óta + szünet óta', () => {
    const day1 = drive(0, 4 * H, 80);
    const t1 = 4 * H + 10 * H;                // 10 óra pihenő
    const a = drive(t1, 3 * H, 80);           // 3 óra
    const b = drive(t1 + 3 * H + 50 * 60, 2 * H, 80);  // 50 perc szünet, 2 óra
    const now = t1 + 5 * H + 50 * 60 + 60;
    const st = eta.driveState(day1.concat(a, b), now);
    expect(Math.round(st.daily / 60)).toBe(300);   // 5 óra
    expect(Math.round(st.cont / 60)).toBe(120);    // a szünet óta 2 óra
  });
  test('≥45 perce áll → a folyamatos vezetés nullázódik', () => {
    const pts = drive(0, 2 * H, 80);
    const st = eta.driveState(pts, 2 * H + 50 * 60);
    expect(st.cont).toBe(0);
    expect(st.daily).toBeGreaterThan(0);
  });
});

describe('simulate — EU 561/2006 szünetek és pihenők', () => {
  test('4,5 óra után 45 perc szünet', () => {
    const r = eta.simulate(0, 6 * H, { daily: 0, cont: 0 }, 9 * H);
    expect(r.breaks.map((b) => b.kind)).toEqual(['break']);
    expect(r.at).toBe(6 * H + 45 * 60);
  });
  test('napi limit után 11 óra pihenő', () => {
    const r = eta.simulate(0, 10 * H, { daily: 0, cont: 0 }, 9 * H);
    expect(r.breaks.map((b) => b.kind)).toEqual(['break', 'rest']);
    expect(r.at).toBe(10 * H + 45 * 60 + 11 * H);
  });
  test('a már levezetett idő beszámít', () => {
    const r = eta.simulate(0, 1 * H, { daily: 8.5 * H, cont: 1 * H }, 9 * H);
    expect(r.breaks.map((b) => b.kind)).toEqual(['rest']);
  });
});

describe('viszonylat-tanulás (pl. Brassó → Nagyvárad)', () => {
  test('a kulcs a városokból áll, cím-részletektől független', () => {
    const a = eta.corridorKey('Str. Zizinului 12, Brașov, 500000, RO', 'Oradea, Calea Aradului 5');
    const b = eta.corridorKey('Brasov', 'Oradea');
    expect(a).toBeTruthy();
    expect(a).toBe(b);
  });
  test('átlag a korábbi utakból, a kiugró út kimarad', () => {
    const k = 'brasov→oradea';
    const agg = eta.aggregateCorridors([
      { key: k, sec: 8 * H, km: 470 }, { key: k, sec: 9 * H, km: 470 }, { key: k, sec: 10 * H, km: 470 },
      { key: k, sec: 40 * H, km: 470 },   // kiugró (pl. hétvégét várt) → kimarad
    ]);
    expect(agg[k].n).toBe(3);
    expect(agg[k].avgSec).toBe(9 * H);
    expect(agg[k].avgKm).toBe(470);
  });
  test('súly nő a megtett utak számával, max 0,8', () => {
    expect(eta.corridorWeight(0)).toBe(0);
    expect(eta.corridorWeight(1)).toBeCloseTo(1 / 3);
    expect(eta.corridorWeight(50)).toBe(0.8);
  });
});

describe('státusz a tervezett naphoz', () => {
  test('ok / risk / late / none', () => {
    const end = eta.plannedEndSec('2026-12-10');
    expect(end).toBeGreaterThan(0);
    expect(eta.statusOf(end - 3 * H, H, end)).toBe('ok');
    expect(eta.statusOf(end - 30 * 60, H, end)).toBe('risk');
    expect(eta.statusOf(end + 60, H, end)).toBe('late');
    expect(eta.statusOf(end, H, null)).toBe('none');
  });
});

describe('handler-kapuk', () => {
  test('Sofőr nem érheti el', async () => {
    const h = require('../../handlers/orderEta');
    const res = { json: jest.fn() };
    await h.getOrderEtaList({ session: { user: { pozicio: 'Sofer', company_id: 1 } } }, res, []);
    expect(res.json.mock.calls[0][0].result.ok).toBe(false);
  });
});

describe('éjszakai szünet (háttér-frissítés)', () => {
  const at = (h) => Date.parse('2026-12-10T' + String(h).padStart(2, '0') + ':30:00+02:00');
  afterEach(() => { delete process.env.ORDER_ETA_NIGHT; });
  test('alap 22–06 bukaresti idő szerint', () => {
    expect(eta.isNight(at(23))).toBe(true);
    expect(eta.isNight(at(3))).toBe(true);
    expect(eta.isNight(at(6))).toBe(false);
    expect(eta.isNight(at(14))).toBe(false);
  });
  test('kikapcsolható', () => {
    process.env.ORDER_ETA_NIGHT = 'off';
    expect(eta.isNight(at(23))).toBe(false);
  });
});
