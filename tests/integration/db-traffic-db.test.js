// ============================================================
//  VALÓDI DB — adatbázis-forgalom csökkentés (regresszió-őr):
//   1. Menetlevél-iratellenőrzés: a listázó lekérdezés NEM hozza a fájlokat
//      (base64); a fájl csak akkor jön le, ha az iratnak még nincs mentett
//      szövege. A hiányos csomag nem 20 percenként kerül sorra, de a fuvar
//      változása / új tanult adat azonnal sorra teszi (a találat nem késik).
//   2. GPS-nap (mergeDay): az updated_at csak valódi új / változott pontsornál lép.
//   3. Beérkező megrendelések listája: nincs benne a raw_text.
//  Csak DATABASE_URL mellett fut (CI Postgres service); enélkül skip.
// ============================================================
const { loadSchema, hasDb } = require('../helpers/real-db');

const pool = require('../../db');
const chk = require('../../lib/waybillDocCheck');
const gt = require('../../lib/gpsTrack');

const d = hasDb() ? describe : describe.skip;

// Lekérdezés-figyelő a valódi pool köré (az SQL-szövegeket gyűjti).
function spyDb() {
  const sqls = [];
  return { sqls, query: (sql, params) => { sqls.push(String(sql)); return pool.query(sql, params); } };
}

d('Valódi DB — adatforgalom-csökkentés', () => {
  jest.setTimeout(40000);
  let cid;

  beforeAll(async () => {
    await loadSchema(pool);
    await pool.query('TRUNCATE order_documents, waybill_doc_checks, waybill_doc_patterns, waybill_doc_feedback, gps_track_days, inbound_orders RESTART IDENTITY CASCADE');
    await pool.query('TRUNCATE orders, fuvarlevelek, users, companies RESTART IDENTITY CASCADE');
    cid = (await pool.query(`INSERT INTO companies (nev) VALUES ('Teszt Kft') RETURNING id`)).rows[0].id;
    await pool.query(`INSERT INTO orders (id, company_id, client, status) VALUES ('CMD-T1', $1, 'Ügyfél SRL', 'Finalizat')`, [cid]);
    await pool.query(
      `INSERT INTO fuvarlevelek (id, company_id, email_sofer, order_ids, puncte, data_completare)
       VALUES ('FUV-T1', $1, 's@x.hu', '["CMD-T1"]'::jsonb,
               '[{"tip":"Descarcare","orderId":"CMD-T1","role":"unloading","loc":"Cluj","data":"2026-12-01"}]'::jsonb, NOW())`, [cid]);
  });
  afterAll(async () => { await pool.end(); });

  describe('1. menetlevél-iratellenőrzés', () => {
    test('docText: mentett szövegnél NINCS fájl-lekérés', async () => {
      const db = spyDb();
      const r = await chk.docText(db, { id: 999, text_status: 'ok', text_cache: 'FACTURA 123' });
      expect(r).toEqual({ text: 'FACTURA 123', status: 'ok' });
      expect(db.sqls.length).toBe(0);
    });

    test('docText: szöveg nélkül a fájl EGYSZER, id alapján jön le, utána a szöveg-állapot mentve', async () => {
      const id = (await pool.query(
        `INSERT INTO order_documents (order_id, company_id, file_name, original_base64, doc_type)
         VALUES ('CMD-T1', $1, 'foto.jpg', 'data:image/jpeg;base64,/9j/AAAA', 'invoice') RETURNING id`, [cid])).rows[0].id;
      const db = spyDb();
      const r = await chk.docText(db, { id, file_name: 'foto.jpg' });
      expect(r.status).toBe('image');
      expect(db.sqls.filter((s) => /original_base64/.test(s)).length).toBe(1);
      const st = (await pool.query('SELECT text_status FROM order_documents WHERE id=$1', [id])).rows[0].text_status;
      expect(st).toBe('image');
    });

    test('docText: a hívó által átadott fájlnál (csoportos feltöltés) nincs DB-lekérés a fájlért', async () => {
      const calls = [];
      const fake = { query: async (sql) => { calls.push(sql); return { rows: [] }; } };
      await chk.docText(fake, { id: 0, original_base64: 'data:image/png;base64,AAAA', file_name: 'x.png' });
      expect(calls.some((s) => /original_base64/.test(s))).toBe(false);
    });

    test('checkWaybill: az irat-lista lekérdezés nem hozza a base64 oszlopokat; az eredmény ugyanúgy elkészül', async () => {
      const db = spyDb();
      const res = await chk.checkWaybill(cid, 'FUV-T1', { db });
      expect(res).toBeTruthy();
      expect(res.docs.length).toBeGreaterThan(0);
      const listSql = db.sqls.find((s) => /FROM order_documents od LEFT JOIN orders x/.test(s));
      expect(listSql).toBeTruthy();
      expect(listSql).not.toMatch(/base64/);
      // a már kiolvasott (text_status mentett) iratért nincs külön fájl-lekérés
      expect(db.sqls.filter((s) => /original_base64/.test(s)).length).toBe(0);
      const row = (await pool.query('SELECT status FROM waybill_doc_checks WHERE waybill_id=$1', ['FUV-T1'])).rows[0];
      expect(row).toBeTruthy();
    });

    async function queued() {
      const r = await pool.query(`SELECT status FROM waybill_doc_checks WHERE waybill_id='FUV-T1'`);
      expect(r.rows[0].status).toBe('incomplete');
      const before = (await pool.query(`SELECT checked_at FROM waybill_doc_checks WHERE waybill_id='FUV-T1'`)).rows[0].checked_at;
      await chk.runRound(40);
      const after = (await pool.query(`SELECT checked_at FROM waybill_doc_checks WHERE waybill_id='FUV-T1'`)).rows[0].checked_at;
      return new Date(after).getTime() !== new Date(before).getTime();
    }

    test('hiányos csomag: friss ellenőrzés után NEM kerül újra sorra 20 perc múlva sem', async () => {
      await pool.query(`UPDATE orders SET updated_at = NOW() - INTERVAL '2 days', finalized_at = NOW() - INTERVAL '2 days' WHERE id='CMD-T1'`);
      await pool.query(`UPDATE order_documents SET created_at = NOW() - INTERVAL '2 days', updated_at = NOW() - INTERVAL '2 days'`);
      await pool.query(`UPDATE waybill_doc_checks SET status='incomplete', checked_at = NOW() - INTERVAL '30 minutes' WHERE waybill_id='FUV-T1'`);
      expect(await queued()).toBe(false);
    });

    test('hiányos csomag: 24 óra után a napi körben újra sorra kerül', async () => {
      await pool.query(`UPDATE waybill_doc_checks SET status='incomplete', checked_at = NOW() - INTERVAL '25 hours' WHERE waybill_id='FUV-T1'`);
      expect(await queued()).toBe(true);
    });

    test('hiányos csomag: a fuvar változása (pl. lezárás) után AZONNAL újra sorra kerül', async () => {
      await pool.query(`UPDATE waybill_doc_checks SET status='incomplete', checked_at = NOW() - INTERVAL '10 minutes' WHERE waybill_id='FUV-T1'`);
      await pool.query(`UPDATE orders SET updated_at = NOW() WHERE id='CMD-T1'`);
      expect(await queued()).toBe(true);
    });

    test('hiányos csomag: új tanult adat (✓/✗ döntés) után AZONNAL újra sorra kerül', async () => {
      await pool.query(`UPDATE orders SET updated_at = NOW() - INTERVAL '2 days' WHERE id='CMD-T1'`);
      await pool.query(`UPDATE waybill_doc_checks SET status='incomplete', checked_at = NOW() - INTERVAL '10 minutes' WHERE waybill_id='FUV-T1'`);
      await pool.query(`INSERT INTO waybill_doc_feedback (company_id, signal, ok_cnt, no_cnt, updated_at) VALUES ($1, 'ref', 1, 0, NOW())`, [cid]);
      expect(await queued()).toBe(true);
    });

    test('hiányos csomag: új / módosított irat után AZONNAL újra sorra kerül (változatlan viselkedés)', async () => {
      await pool.query(`UPDATE waybill_doc_feedback SET updated_at = NOW() - INTERVAL '2 days'`);
      await pool.query(`UPDATE waybill_doc_checks SET status='incomplete', checked_at = NOW() - INTERVAL '10 minutes' WHERE waybill_id='FUV-T1'`);
      await pool.query(`UPDATE order_documents SET updated_at = NOW()`);
      expect(await queued()).toBe(true);
    });
  });

  describe('2. GPS-nap updated_at csak új pontsornál', () => {
    const DAY = '2026-12-10';
    const t0 = gt.dayStartMs(DAY) / 1000 + 8 * 3600;
    const P = (i) => [t0 + i * 60, 46.0 + i * 0.001, 25.0 + i * 0.001, 50];

    async function upd() {
      return (await pool.query(`SELECT updated_at, point_count FROM gps_track_days WHERE company_id=$1 AND rendszam='B1ABC' AND day=$2`, [cid, DAY])).rows[0];
    }

    test('ugyanaz a pontsor (üres kör) → az updated_at NEM változik; új pont → változik', async () => {
      const de = gt.dayStartMs(gt.addDays(DAY, 1));
      await gt.mergeDay(cid, 'B1ABC', 'obj1', DAY, [P(0), P(1), P(2)], de - 3600 * 1000, false);
      await pool.query(`UPDATE gps_track_days SET updated_at = '2020-01-01' WHERE company_id=$1 AND day=$2`, [cid, DAY]);

      await gt.mergeDay(cid, 'B1ABC', 'obj1', DAY, [], de - 1800 * 1000, false);          // nincs új pont
      let r = await upd();
      expect(new Date(r.updated_at).getUTCFullYear()).toBe(2020);

      await gt.mergeDay(cid, 'B1ABC', 'obj1', DAY, [P(1), P(2)], de - 1200 * 1000, false); // már ismert pontok
      r = await upd();
      expect(new Date(r.updated_at).getUTCFullYear()).toBe(2020);

      await gt.mergeDay(cid, 'B1ABC', 'obj1', DAY, [P(3)], de - 600 * 1000, false);        // új pont
      r = await upd();
      expect(new Date(r.updated_at).getUTCFullYear()).toBeGreaterThan(2020);
      expect(Number(r.point_count)).toBeGreaterThan(3 - 1);
    });

    test('a lezárás és a fetched_until továbbra is mentődik üres körben is', async () => {
      const de = gt.dayStartMs(gt.addDays(DAY, 1));
      await gt.mergeDay(cid, 'B1ABC', 'obj1', DAY, [], de, true);
      const r = (await pool.query(`SELECT complete, fetched_until FROM gps_track_days WHERE company_id=$1 AND day=$2`, [cid, DAY])).rows[0];
      expect(r.complete).toBe(true);
      expect(new Date(r.fetched_until).getTime()).toBe(de);
    });
  });

  describe('3. beérkező megrendelések listája', () => {
    test('a lista nem adja vissza a raw_text-et, a többi mező megvan', async () => {
      const request = require('supertest');
      const express = require('express');
      const { setUser, sessionMiddleware } = require('../helpers/session-mock');
      await pool.query(`INSERT INTO inbound_orders (company_id, subject, raw_text, status, source) VALUES ($1, 'Comanda', 'NAGY SZÖVEG', 'pending', 'email')`, [cid]);
      const app = express();
      app.use(express.json());
      app.use(sessionMiddleware);
      app.use(require('../../routes/inbound-orders'));
      setUser({ id: 1, email: 'a@x.hu', pozicio: 'Admin', company_id: cid });
      const r = await request(app).get('/api/inbound-orders');
      expect(r.status).toBe(200);
      expect(r.body.items.length).toBe(1);
      expect(r.body.items[0].subject).toBe('Comanda');
      expect(r.body.items[0]).not.toHaveProperty('raw_text');
    });
  });
});
