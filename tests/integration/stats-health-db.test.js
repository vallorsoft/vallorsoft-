// ============================================================
//  VALÓDI DB integráció — Statisztika „Cég helyzete" (getStatsHealth)
//  + statisztikai kereső (statsSearch):
//   - minden SQL lefut a valós sémán (oszlopnév-drift ellen)
//   - az aktuális ÉS az előző időszak számai helyesek
//   - pillanatkép (aktív / kiosztatlan / késésben / lejárt kintlévőség)
//   - másik cég adata nem szivárog át (bevétel, kereső-találat)
//  Csak DATABASE_URL mellett fut; enélkül skip.
// ============================================================
const { loadSchema, truncateAll, hasDb } = require('../helpers/real-db');
const pool = require('../../db');
const H = require('../../handlers/statsHealth');

const call = (fn, user, arg) => new Promise((resolve) => {
  H[fn]({ session: { user }, headers: {} }, { json: (o) => resolve(o.result) }, arg);
});
const ymd = (d) => d.toISOString().slice(0, 10);
const daysAgo = (n) => new Date(Date.now() - n * 86400000);

const d = hasDb() ? describe : describe.skip;

d('Valódi DB — getStatsHealth + statsSearch', () => {
  jest.setTimeout(60000);
  let cid, otherCid;
  const ADMIN = { id: 1, email: 'admin@a.ro', pozicio: 'Admin' };
  const OTHER = { id: 2, email: 'admin@b.ro', pozicio: 'Admin' };

  beforeAll(async () => { await loadSchema(pool); });
  afterAll(async () => { await pool.end(); });
  beforeEach(async () => {
    await truncateAll(pool);
    await pool.query('TRUNCATE clients RESTART IDENTITY CASCADE');
    cid = (await pool.query("INSERT INTO companies (nev, eur_ron_rate) VALUES ('A SRL', 5) RETURNING id")).rows[0].id;
    otherCid = (await pool.query("INSERT INTO companies (nev) VALUES ('B SRL') RETURNING id")).rows[0].id;
    ADMIN.company_id = cid; OTHER.company_id = otherCid;
    await pool.query("INSERT INTO users (nume,email,pozicio,password_hash,company_id) VALUES ('Popescu Ion','ion@a.ro','Sofer','x',$1)", [cid]);
    await pool.query("INSERT INTO vehicles (rendszam,tip,company_id) VALUES ('CV10ABC','Vontato',$1),('CV11ABC','Vontato',$1)", [cid]);
    const cl = await pool.query("INSERT INTO clients (denumire, cui_cif, company_id) VALUES ('Transmar SRL','RO123',$1) RETURNING id", [cid]);
    const clientId = cl.rows[0].id;
    let n = 0;
    const order = (o) => pool.query(
      `INSERT INTO orders (id, company_id, client_id, status, pret, km, email_sofer, rendszam_camion, created_at, finalized_at,
                           data_incarcare, data_descarcare, carrier_cost)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      ['T' + (++n), o.cid || cid, o.client === false ? null : clientId, o.status, o.pret || 0, o.km || 0, o.email || 'ion@a.ro',
        o.plate || 'CV10ABC', o.created || daysAgo(5), o.fin || null, o.inc || null, o.desc || null, o.carrier || null]);
    // Aktuális időszak (utolsó 30 nap): 2 lezárt fuvar, 3000 EUR
    await order({ status: 'Finalizat', pret: 1000, km: 500, fin: daysAgo(10), created: daysAgo(12) });
    await order({ status: 'Finalizat', pret: 2000, km: 900, fin: daysAgo(3), created: daysAgo(4), carrier: 200 });
    // Előző időszak (30–60 napja): 1 lezárt fuvar, 1500 EUR — régen lezárt, ezért lejárt
    await order({ status: 'Finalizat', pret: 1500, km: 700, fin: daysAgo(45), created: daysAgo(47) });
    // Pillanatkép: késésben lévő aktív + holnapig induló kiosztatlan + törölt
    await order({ status: 'In Curs', desc: ymd(daysAgo(2)), created: daysAgo(6) });
    await order({ status: 'Disponibil', inc: ymd(new Date()), created: daysAgo(1), client: false });
    await order({ status: 'Anulat', created: daysAgo(2) });
    // Másik cég — nem szivároghat át
    await order({ cid: otherCid, status: 'Finalizat', pret: 99999, km: 1, fin: daysAgo(2), client: false, email: 'x@b.ro', plate: 'B1XYZ' });
  });

  test('időszak + összehasonlítás + pillanatkép, cégre szűrve', async () => {
    const r = await call('getStatsHealth', ADMIN, { from: ymd(daysAgo(29)), to: ymd(new Date()), compare: 'prev_period' });
    expect(r.ok).toBe(true);
    expect(r.current.revenue).toBe(3000);
    expect(r.current.closed).toBe(2);
    expect(r.current.km).toBe(1400);
    expect(r.current.cancel_rate).toBeCloseTo((1 / 5) * 100, 1);
    expect(r.current.profit).toBe(2800);           // 3000 − 200 alvállalkozói díj
    expect(r.current.utilization).toBe(50);        // 2 vontatóból 1 dolgozott
    expect(r.previous.revenue).toBe(1500);
    expect(r.deltas.revenue).toBe(100);
    expect(r.snapshot.active).toBe(1);
    expect(r.snapshot.late).toBe(1);
    expect(r.snapshot.unassigned_soon).toBe(1);
    expect(r.snapshot.outstanding).toBe(4500);     // mind a 3 lezárt fuvar fizetetlen
    expect(r.snapshot.overdue).toBe(1500);         // de csak a 30 napos határidőn túli lejárt
    expect(['good', 'watch', 'critical']).toContain(r.health.verdict);
    expect(r.monthly.reduce((s, m) => s + m.revenue, 0)).toBe(4500);
  });

  test('kereső: sofőr, rendszám (szóköz-független), ügyfél — idegen cég nélkül', async () => {
    const range = { from: ymd(daysAgo(29)), to: ymd(new Date()) };
    const a = await call('statsSearch', ADMIN, Object.assign({ q: 'popes' }, range));
    expect(a.drivers.map((x) => x.email)).toEqual(['ion@a.ro']);
    expect(a.drivers[0].closed).toBe(2);
    const v = await call('statsSearch', ADMIN, Object.assign({ q: 'CV 10' }, range));
    expect(v.vehicles.map((x) => x.rendszam)).toEqual(['CV10ABC']);
    expect(v.vehicles[0].revenue).toBe(3000);
    const c = await call('statsSearch', ADMIN, Object.assign({ q: 'trans' }, range));
    expect(c.clients[0].denumire).toBe('Transmar SRL');
    const o = await call('statsSearch', OTHER, Object.assign({ q: 'trans' }, range));
    expect(o.clients).toEqual([]);
    const ov = await call('getStatsHealth', OTHER, range);
    expect(ov.current.revenue).toBe(99999);
  });
});
