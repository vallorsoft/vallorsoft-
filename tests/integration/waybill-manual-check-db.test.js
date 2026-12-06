// ============================================================
//  VALÓDI DB integráció — menetlevél KÉZI ellenőrzése a GPS-ből
//  (lib/waybillManualCheck.js run(): állomás-idő javítás a 3 fordulós
//  szabállyal, biztos GPS-cím rátétele, km-óra, jelentés, foglalás).
//  Csak DATABASE_URL mellett fut; enélkül skip.
// ============================================================
const { loadSchema, truncateAll, hasDb } = require('../helpers/real-db');
const pool = require('../../db');
const mc = require('../../lib/waybillManualCheck');

const d = hasDb() ? describe : describe.skip;
const S = (iso) => Math.floor(Date.parse(iso) / 1000);
const AT = [46.18, 21.31];

d('Valódi DB — menetlevél kézi ellenőrzése', () => {
  jest.setTimeout(60000);
  let cid, cid2, stA, stB, stC;
  const PLATE = 'CV 10 VLR';

  beforeAll(async () => { await loadSchema(pool); });
  afterAll(async () => { await pool.end(); });

  beforeEach(async () => {
    await truncateAll(pool);
    await pool.query('TRUNCATE gps_track_days RESTART IDENTITY');
    await pool.query('TRUNCATE order_stops RESTART IDENTITY CASCADE');
    cid = (await pool.query("INSERT INTO companies (nev) VALUES ('A SRL') RETURNING id")).rows[0].id;
    cid2 = (await pool.query("INSERT INTO companies (nev) VALUES ('B SRL') RETURNING id")).rows[0].id;
    await pool.query("INSERT INTO users (nume,email,pozicio,password_hash,company_id) VALUES ('Pop Ion','sofer@x.ro','Sofer','x',$1)", [cid]);
    await pool.query("INSERT INTO vehicles (company_id, rendszam, tip) VALUES ($1,$2,'Vontato')", [cid, PLATE]);
    // a fuvar rendszám nélkül: az állomás-felismerés nem írja át a rögzített teszt-állomásokat
    await pool.query(`INSERT INTO orders (id, client, loc_incarcare, loc_descarcare, status, company_id)
                      VALUES ('CMD-1','Kliens','Arad','Makó','Finalizat',$1)`, [cid]);
    const ins = async (kind, idx, loc, extra) => (await pool.query(
      `INSERT INTO order_stops (order_id, company_id, kind, stop_index, seq_index, loc, data, match_status, match_score, match_detail,
                                gps_arrived_at, gps_left_at, actual_lat, actual_lng, actual_address, done_at)
       VALUES ('CMD-1',$1,$2,$3,$3,$4,'2026-07-01',$5,$6,$7::jsonb,$8,$9,$10,$11,$12,$13) RETURNING id`,
      [cid, kind, idx, loc, extra.st || null, extra.score || null, JSON.stringify(extra.det || {}), extra.a || null, extra.l || null,
        extra.lat || null, extra.lng || null, extra.addr || null, extra.done || null])).rows[0].id;
    // A: biztos felismerés (auto, 150 pont, 3 egyező keresés), a kamion 07:00–08:00 UTC között ott állt (11:00 helyi)
    stA = await ins('pickup', 0, 'Arad', { st: 'auto', score: 150, det: { margin: 30, votes: 3 }, a: '2026-07-01T07:00:00Z',
      l: '2026-07-01T08:00:00Z', lat: AT[0], lng: AT[1], addr: 'Str. Fabricii 1, Arad (46.18000, 21.31000)' });
    // B: csak javaslat — nem elég biztos a javításhoz
    stB = await ins('delivery', 1, 'Makó', { st: 'suggested', score: 40, det: { margin: 3 }, a: '2026-07-02T09:00:00Z',
      l: '2026-07-02T10:00:00Z', lat: 46.21, lng: 20.48, addr: 'Makó, Ipari út 2' });
    // C: az út idején megtörtént, de a menetlevélről hiányzik
    stC = await ins('delivery', 2, 'Szeged', { st: 'unmatched', done: '2026-07-02T15:00:00Z' });

    // GPS: 06:00–07:00 odaér, 07:00–08:00 áll, utána elmegy; km-óra 100000 → 100300
    const pts = [];
    for (let t = S('2026-07-01T06:00:00Z'); t <= S('2026-07-01T09:00:00Z'); t += 60) {
      const k = (t - S('2026-07-01T06:00:00Z')) / 60;
      let lat = AT[0], lng = AT[1], sp = 0;
      if (t < S('2026-07-01T07:00:00Z')) { lat = AT[0] - (60 - k) * 0.002; sp = 60; }
      else if (t > S('2026-07-01T08:00:00Z')) { lat = AT[0] + (k - 120) * 0.002; sp = 60; }
      pts.push([t, lat, lng, sp, 1, 100000 + Math.round(k * 300 / 180)]);
    }
    await pool.query(`INSERT INTO gps_track_days (company_id, rendszam, day, points_json, point_count, complete)
                      VALUES ($1,$2,'2026-07-01',$3,$4,true)`, [cid, PLATE, JSON.stringify(pts), pts.length]);
  });

  async function waybill(puncte, extra) {
    await pool.query(
      `INSERT INTO fuvarlevelek (id, email_sofer, nume_sofer, numar_camion, indulas_dt, erkezes_dt, km_inceput, km_sfarsit,
                                 diurna_externa, diurna_interna, order_ids, puncte, company_id)
       VALUES ('FUV-1','sofer@x.ro','Pop Ion',$1,'2026-07-01T05:00:00Z','2026-07-03T18:00:00Z',100000,100300,0,0,
               '["CMD-1"]'::jsonb,$2::jsonb,$3)`, [(extra && extra.plate) || PLATE, JSON.stringify(puncte), cid]);
  }
  const PUNCTE = () => [
    { tip: 'Plecare', loc: 'Garaj', data: '2026-07-01', time: '07:00' },
    { tip: 'Încărcare', loc: 'Arad', data: '2026-07-01', time: '08:00', stopId: stA, orderId: 'CMD-1', role: 'loading' },
    { tip: 'Descărcare', loc: 'Makó', data: '2026-07-02', time: '09:00', stopId: stB, orderId: 'CMD-1', role: 'unloading' },
    { tip: 'Sosire', loc: 'Garaj', data: '2026-07-03', time: '20:00' },
  ];
  const row = async () => (await pool.query("SELECT * FROM fuvarlevelek WHERE id='FUV-1'")).rows[0];

  test('a biztos idő és cím javul, a bizonytalan javaslat marad, a hiányzó állomás jelezve', async () => {
    await waybill(PUNCTE());
    expect(await mc.claim(cid, 'FUV-1', 'admin@x.ro')).toBe(true);
    const st = await mc.run(cid, 'FUV-1', 'admin@x.ro');
    expect(st.status).toBe('done');
    const f = await row();
    // 1. pont: a sofőr 08:00-t írt, a GPS szerint 11:00 (helyi) — 3 fordulóból 3 rendben → javítva
    expect(f.puncte[1]).toMatchObject({ time: '11:00', data: '2026-07-01', time_source: 'gps', time_driver: '08:00',
      loc: 'Str. Fabricii 1, Arad (46.18000, 21.31000)', loc_source: 'gps', loc_planned: 'Arad' });
    // 2. pont (javaslat) érintetlen
    expect(f.puncte[2]).toMatchObject({ time: '09:00', loc: 'Makó' });
    expect(f.puncte[2].time_source).toBeUndefined();
    // a sofőr indulása / érkezése érintetlen
    expect(f.puncte[0]).toEqual(PUNCTE()[0]);
    // a kétszeri automatikus ellenőrzés számlálója nem lépett
    expect(f.time_check_count).toBe(0);
    // km-óra újraszámolva
    expect(f.route_odo_at).not.toBeNull();
    const rep = f.manual_check.report;
    expect(f.manual_check.status).toBe('done');
    expect(rep.points[1]).toMatchObject({ time_state: 'fixed', addr_state: 'applied' });
    expect(rep.points[2]).toMatchObject({ time_state: 'unsure', gps: { date: '2026-07-02', time: '13:00' }, addr_state: 'suggested' });
    expect(rep.missing).toEqual([expect.objectContaining({ stop_id: stC, kind: 'delivery', role: 'unloading' })]);
    expect(rep.summary.fixed).toBe(1);
    expect(rep.gps.available).toBe(false);              // nincs CargoTrack-kulcs → csak a meglévő adatból
    expect(rep.warnings).toEqual([]);                   // minden lépés lefutott
    expect(rep.stops_rematched.orders).toBe(1);
    expect(rep.sig).toBe(mc.puncteSig(f.puncte));
    const aud = (await pool.query("SELECT action, detail FROM audit_log WHERE entity_id='FUV-1' ORDER BY id")).rows.map((x) => x.action);
    expect(aud).toEqual(expect.arrayContaining(['waybill.gps_time_fix', 'waybill.gps_address_fix', 'waybill.manual_check']));
  });

  test('foglalás: egyszerre egy futás, rögtön utána nem indítható újra; más cég nem foglalhatja', async () => {
    await waybill(PUNCTE());
    expect(await mc.claim(cid2, 'FUV-1', 'x@y.ro')).toBe(false);
    expect(await mc.claim(cid, 'FUV-1', 'a@x.ro')).toBe(true);
    expect(await mc.claim(cid, 'FUV-1', 'a@x.ro')).toBe(false);          // épp fut
    await mc.run(cid, 'FUV-1', 'a@x.ro');
    expect(await mc.claim(cid, 'FUV-1', 'a@x.ro')).toBe(false);          // 1 percen belül
    await pool.query(`UPDATE fuvarlevelek SET manual_check = manual_check || jsonb_build_object('finished_at', NOW() - INTERVAL '2 minutes')`);
    expect(await mc.claim(cid, 'FUV-1', 'a@x.ro')).toBe(true);
    // elakadt („fut", de régóta) → újraindítható
    await pool.query(`UPDATE fuvarlevelek SET manual_check = jsonb_build_object('status','running','started_at', NOW() - INTERVAL '20 minutes')`);
    expect(await mc.claim(cid, 'FUV-1', 'a@x.ro')).toBe(true);
  });

  test('az iroda kézi ideje végleges; ismételt ellenőrzés nem ír újra', async () => {
    const pu = PUNCTE();
    pu[1] = { ...pu[1], time: '09:30', time_source: 'manual' };
    await waybill(pu);
    await mc.claim(cid, 'FUV-1', 'a@x.ro');
    await mc.run(cid, 'FUV-1', 'a@x.ro');
    const f = await row();
    expect(f.puncte[1]).toMatchObject({ time: '09:30', time_source: 'manual' });
    expect(f.manual_check.report.points[1].time_state).toBe('manual');
  });

  test('ha a menetlevelet közben módosították, az időjavítás nem íródik felül', async () => {
    await waybill(PUNCTE());
    const tf = require('../../lib/waybillTimeFix');
    const f = await row();
    await pool.query(`UPDATE fuvarlevelek SET puncte = jsonb_set(puncte, '{0,loc}', '"Garaj 2"')`);
    const r = await tf.manualFix(pool, cid, f, 'a@x.ro', ['2026-07-01']);
    expect(r.conflict).toBe(true);
    expect(r.changes).toEqual([]);
    expect((await row()).puncte[1].time).toBe('08:00');
  });
});
