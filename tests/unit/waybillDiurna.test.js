// ============================================================
//  lib/waybillDiurna + lib/roTime — a 2026-12-06-i két valós eset:
//   (A) MT-2026-0041 (Peto): 01.12 10:40 → 04.12 20:44, csak Románia → 4 INTERN
//       (a régi kód a 10:40-et UTC-ként olvasta → 12:40 → 3 nap)
//   (B) MT-2026-0040 (Gondos): kilépés 30.11, lerakás/felrakás Lengyelországban,
//       utána romániai lerakás — a belépés NEM lett rögzítve → a régi kód végig
//       „kint"-nek vette (4 EXTERN + 1 INTERN). Helyesen 3 EXTERN + 2 INTERN.
// ============================================================
const roTime = require('../../lib/roTime');
const { calculateDiurna } = require('../../lib/diurna');
const wd = require('../../lib/waybillDiurna');

const P = (tip, loc, data, time, extra) => Object.assign({ tip, loc, data, time }, extra || {});
const GEO = {
  'Garaj-Arcus': [45.90, 25.77], 'Arcus-Garaj': [45.90, 25.77], 'Arcuș': [45.90, 25.77],
  'Paprotnia': [52.03, 21.90], 'Ostrowiec Świętokrzyski': [50.93, 21.39],
  'Brașov': [45.65, 25.60], 'Ploiești': [44.94, 26.02], 'Copșa Mică': [46.11, 24.23], 'Arad': [46.18, 21.32],
};
const geocode = async (a) => (GEO[a] ? { lat: GEO[a][0], lng: GEO[a][1], label: a } : null);

// pool-mock: csak a GPS-felismerő egy kilépését adja vissza (Gondos), minden más üres
function makePool(autoRows) {
  return {
    calls: [],
    async query(sql, params) {
      this.calls.push({ sql, params });
      if (/FROM border_crossings/.test(sql) && /source = 'auto'/.test(sql) && /created_at >= \$3/.test(sql)) {
        return { rows: (autoRows || []).filter((r) => r.created_at >= params[2] && r.created_at <= params[3]) };
      }
      return { rows: [] };
    },
  };
}

describe('lib/roTime', () => {
  test('zóna nélküli idő = bukaresti helyi idő (téli/nyári)', () => {
    expect(new Date(roTime.toMs('2026-12-01T10:40')).toISOString()).toBe('2026-12-01T08:40:00.000Z');
    expect(new Date(roTime.toMs('2026-07-01T10:40')).toISOString()).toBe('2026-07-01T07:40:00.000Z');
    expect(new Date(roTime.toMs('2026-12-01T10:40:00Z')).toISOString()).toBe('2026-12-01T10:40:00.000Z');
  });
  test('wallFromDb: a tárolt számjegyek a helyi idő', () => {
    expect(roTime.wallFromDb(new Date('2026-12-01T10:40:00Z'))).toBe('2026-12-01T10:40');
    expect(roTime.wallFromDb('2026-12-01')).toBe('2026-12-01T00:00');
    expect(roTime.wallFromDb(null)).toBe(null);
  });
});

describe('calculateDiurna — időzóna-független', () => {
  test('(A) Peto: 10:40-es indulás napja számít → 4 INTERN, a szerver zónájától függetlenül', () => {
    const prev = process.env.TZ;
    for (const tz of ['UTC', 'Europe/Bucharest', 'America/New_York']) {
      process.env.TZ = tz;
      const r = calculateDiurna('2026-12-01T10:40', '2026-12-04T20:44', []);
      expect(r.internDays).toBe(4);
      expect(r.externDays).toBe(0);
      expect(r.details[0].date).toBe('2026-12-01');
    }
    process.env.TZ = prev;
  });
  test('12:00 határ helyi idő szerint: 12:30-as indulás napja nem számít', () => {
    const r = calculateDiurna('2026-12-01T12:30', '2026-12-03T13:00', []);
    expect(r.details.map((d) => d.date)).toEqual(['2026-12-02', '2026-12-03']);
  });
});

describe('countryFromText', () => {
  test.each([
    ['Ostrowiec, PL', 'PL'], ['PL-27-400 Ostrowiec', 'PL'], ['Wien, Österreich', 'AT'],
    ['D-80331 München', 'DE'], ['Brașov, jud. Brașov', 'RO'], ['Brasov 500001', 'RO'],
    ['Paprotnia, Polska', 'PL'], ['Szeged, Magyarország', 'HU'],
    ['Moldova Nouă', null], ['Arad', null], ['', null],
  ])('%s → %s', (loc, iso) => { expect(wd.countryFromText(loc)).toBe(iso); });
});

describe('computeWaybillDiurna — valós esetek', () => {
  test('(A) Peto MT-2026-0041: csak Románia → 4 INTERN, nincs pótolt átlépés', async () => {
    const puncte = [
      P('Plecare', 'Arcus-Garaj', '2026-12-01', '10:40'), P('Încărcare', 'Ploiești', '2026-12-01', '15:00'),
      P('Descărcare', 'Copșa Mică', '2026-12-02', '09:00'), P('Încărcare', 'Arad', '2026-12-02', '17:00'),
      P('Descărcare', 'Copșa Mică', '2026-12-03', '10:00'), P('Descărcare', 'Ploiești', '2026-12-04', '14:00'),
      P('Sosire', 'Arcuș', '2026-12-04', '20:44'),
    ];
    const r = await wd.computeWaybillDiurna(makePool(), {
      email: 'peto@x.ro', dep: '2026-12-01T10:40', arr: '2026-12-04T20:44', companyId: 1, plate: 'B104VLR', puncte,
    }, { geocode });
    expect(r.internDays).toBe(4);
    expect(r.externDays).toBe(0);
    expect(r.inferred).toHaveLength(0);
  });

  test('(B) Gondos MT-2026-0040: kilépés után romániai lerakás belépés nélkül → pótolt belépés, 3 EXTERN + 2 INTERN', async () => {
    const pool = makePool([{
      id: 7, tip: 'Iesire', tara: 'RO', locatie: 'PTF Borș II', created_at: new Date('2026-11-30T13:48:00Z'),
      gps_lat: 47.19785, gps_lng: 21.85274, rendszam: 'B144VLR', source: 'auto',
    }]);
    const puncte = [
      P('Plecare', 'Garaj-Arcus', '2026-11-30', '08:50'), P('Descărcare', 'Paprotnia', '2026-12-02', '14:00'),
      P('Încărcare', 'Ostrowiec Świętokrzyski', '2026-12-02', '16:57'), P('Descărcare', 'Brașov', '2026-12-04', '12:50'),
      P('Încărcare', 'Brașov', '2026-12-04', '16:50'), P('Sosire', 'Garaj-Arcus', '2026-12-04', '17:52'),
    ];
    const r = await wd.computeWaybillDiurna(pool, {
      email: 'gondos@x.ro', dep: '2026-11-30T08:50', arr: '2026-12-04T17:52', companyId: 1, plate: 'B144VLR', puncte,
    }, { geocode });
    expect(r.externDays).toBe(3);
    expect(r.internDays).toBe(2);
    expect(r.details.map((d) => d.type)).toEqual(['INTERN', 'EXTERN', 'EXTERN', 'EXTERN', 'INTERN']);
    expect(r.inferred).toHaveLength(1);
    expect(r.inferred[0].direction).toBe('IN');
    expect(r.inferred[0].source).toBe('inferred');
    // a pótolt belépés a lengyel felrakás UTÁN, a brassói lerakás ELŐTT
    const t = Date.parse(r.inferred[0].datetime);
    expect(t).toBeGreaterThan(Date.parse('2026-12-02T14:57:00Z'));
    expect(t).toBeLessThan(Date.parse('2026-12-04T10:50:00Z'));
    // a menetlevél-naplóban is szerepel (a GPS-kilépés mellett)
    expect(r.inWindow.map((x) => x.direction)).toEqual(['OUT', 'IN']);
  });

  test('a régi hibás számítás ugyanezen adatokra 4 EXTERN + 1 INTERN volt (regresszió-őr)', async () => {
    const r = calculateDiurna('2026-11-30T08:50', '2026-12-04T17:52',
      [{ datetime: '2026-11-30T13:48:00Z', direction: 'OUT' }]);
    expect([r.externDays, r.internDays]).toEqual([4, 1]);
  });

  test('pótolt kilépés: romániai pont után külföldi pont, kilépés nélkül', async () => {
    const puncte = [
      P('Plecare', 'Brașov', '2026-12-01', '11:00'), P('Descărcare', 'Wien, Österreich', '2026-12-02', '15:00'),
      P('Sosire', 'Wien, Österreich', '2026-12-03', '18:00'),
    ];
    const r = await wd.computeWaybillDiurna(makePool(), {
      email: 's@x.ro', dep: '2026-12-01T11:00', arr: '2026-12-03T18:00', companyId: 1, plate: 'X1', puncte,
    }, { geocode });
    expect(r.inferred.map((x) => x.direction)).toEqual(['OUT']);
    // a kilépés a brassói indulás után (a határig tartó út idejével), a bécsi lerakás előtt
    const t = Date.parse(r.inferred[0].datetime);
    expect(t).toBeGreaterThan(Date.parse('2026-12-01T09:00:00Z'));
    expect(t).toBeLessThan(Date.parse('2026-12-02T13:00:00Z'));
    expect(r.details.map((d) => d.type)).toEqual(['INTERN', 'EXTERN', 'EXTERN']);
  });

  test('a rögzített átlépés után 3 órán belüli ellentmondó beírt pont nem fordít vissza', async () => {
    const ev = [{ ms: Date.parse('2026-12-01T10:00:00Z'), inRo: true, label: 'Arad', src: 'point' }];
    const inf = wd.inferCrossings([{ datetime: '2026-12-01T09:00:00Z', direction: 'OUT' }], ev,
      Date.parse('2026-11-30T22:00:00Z'), []);
    expect(inf).toHaveLength(0);
  });

  test('a GPS-pontsor adja a pótolt belépés idejét, ha van', () => {
    const lo = { ms: Date.parse('2026-12-02T15:00:00Z'), inRo: false, lat: 50.93, lng: 21.39 };
    const hi = { ms: Date.parse('2026-12-04T10:50:00Z'), inRo: true, lat: 45.65, lng: 25.60 };
    const track = [
      [Date.parse('2026-12-03T20:00:00Z') / 1000, 47.40, 19.00],   // Magyarország
      [Date.parse('2026-12-03T23:30:00Z') / 1000, 46.90, 22.30],   // Románia, Bors után
    ];
    const at = wd.placeCrossing(lo, hi, true, track);
    expect(at.how).toBe('gps');
    expect(at.ms).toBeGreaterThanOrEqual(track[0][0] * 1000);
    expect(at.ms).toBeLessThanOrEqual(track[1][0] * 1000);
  });
});

describe('geokódolás: csak romániai helyzet', () => {
  test('egy külföldre geokódolt garázs-név nem okoz hamis ki-/belépést', async () => {
    const bad = async (a) => (/Garaj/.test(a) ? { lat: 43.30, lng: -1.50, label: a } : geocode(a));   // pl. Spanyolország
    const puncte = [
      P('Plecare', 'Garaj-Arcus', '2026-12-01', '06:30'), P('Încărcare', 'Ploiești', '2026-12-01', '10:15'),
      P('Sosire', 'Garaj-Arcus', '2026-12-03', '18:45'),
    ];
    const r = await wd.computeWaybillDiurna(makePool(), {
      email: 'p@x.ro', dep: '2026-12-01T06:30', arr: '2026-12-03T18:45', companyId: 1, plate: 'X1', puncte,
    }, { geocode: bad });
    expect(r.inferred).toHaveLength(0);
    expect([r.externDays, r.internDays]).toEqual([0, 3]);
  });
});

describe('recalcLegacy — a régi hibás diurnák egyszeri javítása', () => {
  function legacyPool(row) {
    const updates = [];
    return {
      updates,
      async query(sql, params) {
        if (/FROM fuvarlevelek WHERE diurna_v < 2/.test(sql)) return { rows: [row] };
        if (/UPDATE fuvarlevelek SET diurna_externa/.test(sql)) { updates.push(params); return { rowCount: 1 }; }
        return { rows: [], rowCount: 0 };
      },
    };
  }
  const base = {
    id: 'FUV-1', company_id: 1, email_sofer: 'peto@x.ro', numar_camion: 'B104VLR',
    indulas_dt: new Date('2026-12-01T10:40:00Z'), erkezes_dt: new Date('2026-12-04T20:44:00Z'), puncte: [],
  };
  test('a régi számítás eredménye (0/3) → javítva 0/4-re', async () => {
    const pool = legacyPool(Object.assign({ diurna_externa: 0, diurna_interna: 3 }, base));
    const r = await wd.recalcLegacy(pool, 10);
    expect(r.updated).toBe(1);
    expect(pool.updates[0].slice(2, 4)).toEqual([0, 4]);
  });
  test('kézzel átírt érték (2/2) → érintetlen', async () => {
    const pool = legacyPool(Object.assign({ diurna_externa: 2, diurna_interna: 2 }, base));
    const r = await wd.recalcLegacy(pool, 10);
    expect(r.updated).toBe(0);
    expect(pool.updates).toHaveLength(0);
  });
});
