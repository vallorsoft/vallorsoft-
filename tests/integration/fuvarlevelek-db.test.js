// ============================================================
//  VALÓDI DB integráció — menetlevelek (fuvarlevelek) teljes út:
//   - POST /api/fuvarlevel-save  (generálás/„feltöltés" — indulas_dt/
//     erkezes_dt/hataratok oszlopokkal → migráció-drift őr)
//   - GET  /api/pdf-download/:id (REGRESSZIÓ: companies.nev join — a
//     korábbi c.denumire bug ezt 500-ra vitte, üres adattal)
//   - getFuvarlevelek / getFuvarlevelDetail / fuvarlevelUpdate
//   - getFuvarlevelFieldSuggestions (autocomplete: distinct + szerep-
//     védelem + cross-tenant izoláció)
//  Csak DATABASE_URL mellett fut (CI Postgres service); enélkül skip.
// ============================================================
const { loadSchema, truncateAll, hasDb } = require('../helpers/real-db');

const request = require('supertest');
const express = require('express');
const { setUser, sessionMiddleware } = require('../helpers/session-mock');

const pool = require('../../db');                  // VALÓDI pool
const documents = require('../../handlers/documents');

function makeRes() {
  const res = { body: null, statusCode: 200 };
  res.json = (o) => { res.body = o; return res; };
  res.status = (c) => { res.statusCode = c; return res; };
  return res;
}
const reqAs = (user) => ({ session: { user } });

const d = hasDb() ? describe : describe.skip;

d('Valódi DB integráció (menetlevelek)', () => {
  jest.setTimeout(40000);
  let app, companyId, otherId;
  const ADMIN = { id: 1, email: 'admin@x.hu', nume: 'Admin A', pozicio: 'Admin' };
  const SOFER = { id: 2, email: 'sofer@x.hu', nume: 'Kovacs Bela', pozicio: 'Sofer' };

  beforeAll(async () => {
    await loadSchema(pool);
    app = express();
    app.use(express.json({ limit: '20mb' }));
    app.use(sessionMiddleware);
    app.use(require('../../routes/soferApi'));
  });
  afterAll(async () => { await pool.end(); });

  beforeEach(async () => {
    await truncateAll(pool);
    const c = await pool.query("INSERT INTO companies (nev) VALUES ('Teszt Kft') RETURNING id");
    companyId = c.rows[0].id;
    const c2 = await pool.query("INSERT INTO companies (nev) VALUES ('Masik Kft') RETURNING id");
    otherId = c2.rows[0].id;
    ADMIN.company_id = companyId; SOFER.company_id = companyId;
    await pool.query(
      "INSERT INTO users (nume, email, pozicio, password_hash, company_id) VALUES ($1,$2,'Sofer','x',$3)",
      [SOFER.nume, SOFER.email, companyId]);
  });

  // ---- helper: egy menetlevél beszúrása a sofőrhöz ----
  async function seedWaybill(over = {}) {
    const o = Object.assign({
      id: 'FUV-SEED1', file_name: 'menetlevel.pdf', email_sofer: SOFER.email, nume_sofer: SOFER.nume,
      numar_camion: 'CJ01ABC', numar_remorca: 'CJ90REM', numar_fisa: 'MT-2026-0001',
      alte_mentiuni: 'Marfa fragila',
      puncte: '[{"tip":"Incarcare","loc":"Cluj-Napoca"}]',
      alimentari: '[{"loc":"OMV Oradea","tip":"Motorină","plata":"Card","litru":100}]',
      achizitii: '[{"loc":"Magazin Cluj","produs":"Manusi","plata":"Cash"}]',
    }, over);
    await pool.query(
      `INSERT INTO fuvarlevelek (id,file_name,email_sofer,nume_sofer,numar_camion,numar_remorca,numar_fisa,alte_mentiuni,puncte,alimentari,achizitii)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [o.id, o.file_name, o.email_sofer, o.nume_sofer, o.numar_camion, o.numar_remorca, o.numar_fisa, o.alte_mentiuni, o.puncte, o.alimentari, o.achizitii]);
    return o.id;
  }

  test('POST /api/fuvarlevel-save: menetlevél mentés (indulas/erkezes/hataratok oszlopokkal)', async () => {
    setUser(SOFER);
    const res = await request(app).post('/api/fuvarlevel-save').send({
      kmInceput: 1000, kmSfarsit: 1500,
      indulasDt: '2026-01-01T08:00', erkezesDt: '2026-01-03T18:00',
      alimentari: [{ loc: 'OMV', litru: 200, plata: 'Card' }],
      puncte: [{ tip: 'Incarcare', loc: 'Cluj' }],
    });
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    const row = (await pool.query('SELECT total_km, indulas_dt, hataratok FROM fuvarlevelek WHERE id = $1', [res.body.id])).rows[0];
    expect(Number(row.total_km)).toBe(500);
    expect(row.indulas_dt).not.toBeNull();
  });

  // A menetlevélen NINCS kézi határátlépés-bevitel: a diurna a sofőr
  // főoldali gombjaiból (`border_crossings`) származik, az indulás→érkezés
  // ablakban. A klienstől érkező `hataratok` mezőt a szerver eldobja.
  test('POST /api/fuvarlevel-save: a diurna a border_crossings-ból jön, a kliens hataratok-ját NEM használja', async () => {
    // A sofőr kilép RO-ból 01-01-én, visszatér 01-03-án → közte EXTERN napok.
    await pool.query(
      `INSERT INTO border_crossings (email_sofer, nume_sofer, tip, tara, locatie, created_at)
       VALUES ($1,$2,'Iesire','RO','Nadlac','2026-01-01T09:00:00Z'),
              ($1,$2,'Intrare','RO','Bors','2026-01-03T20:00:00Z')`,
      [SOFER.email, SOFER.nume]);

    setUser(SOFER);
    const res = await request(app).post('/api/fuvarlevel-save').send({
      kmInceput: 0, kmSfarsit: 100,
      indulasDt: '2026-01-01T08:00', erkezesDt: '2026-01-03T18:00',
      // Szándékosan HAMIS kézi adat — a szervernek figyelmen kívül kell hagynia.
      hataratok: [{ datetime: '2026-01-01T08:00', direction: 'IN' }],
      puncte: [{ tip: 'Plecare', loc: 'Garaj-Arcus' }],
    });
    expect(res.body.success).toBe(true);

    const row = (await pool.query(
      'SELECT hataratok, diurna_externa, diurna_interna FROM fuvarlevelek WHERE id = $1',
      [res.body.id])).rows[0];

    // A naplóba a GPS-rögzítések kerültek (2 db), NEM a kliens 1 kézi sora.
    const log = typeof row.hataratok === 'string' ? JSON.parse(row.hataratok) : row.hataratok;
    expect(log).toHaveLength(2);
    expect(log.map(c => c.direction)).toEqual(['OUT', 'IN']);
    expect(log[0].source).toBe('gps');
    expect(log[0].locatie).toBe('Nadlac');
    // …és ebből EXTERN napok születtek (a hamis kézi 'IN' nem nullázta ki).
    expect(Number(row.diurna_externa)).toBeGreaterThan(0);
  });

  test('POST /api/fuvarlevel-save: határátlépés nélkül belföldi út (0 extern nap)', async () => {
    setUser(SOFER);
    const res = await request(app).post('/api/fuvarlevel-save').send({
      kmInceput: 0, kmSfarsit: 100,
      indulasDt: '2026-01-01T08:00', erkezesDt: '2026-01-03T18:00',
      puncte: [{ tip: 'Plecare', loc: 'Garaj-Arcus' }],
    });
    expect(res.body.success).toBe(true);
    const row = (await pool.query(
      'SELECT hataratok, diurna_externa, diurna_interna FROM fuvarlevelek WHERE id = $1',
      [res.body.id])).rows[0];
    const log = typeof row.hataratok === 'string' ? JSON.parse(row.hataratok) : row.hataratok;
    expect(log).toHaveLength(0);
    expect(Number(row.diurna_externa)).toBe(0);
    expect(Number(row.diurna_interna)).toBeGreaterThan(0);
  });

  // A nyomtatványon a pontok dátuma mellett a PONTOS IDŐ is áll (indulás /
  // érkezés is), és a határátlépés a fel-/lerakók közé kerül: átkelő neve,
  // melyik országba / országból, dátum + óra (román idő).
  test('GET /api/pdf-download/:id: pontos idő + határátlépés a pontok között', async () => {
    await pool.query(
      `INSERT INTO border_crossings (email_sofer, nume_sofer, tip, tara, locatie, created_at)
       VALUES ($1,$2,'Iesire','RO','Nadlac','2026-01-01T15:20:00Z'),
              ($1,$2,'Intrare','RO','46.1500, 20.7350','2026-01-03T10:05:00Z')`,
      [SOFER.email, SOFER.nume]);
    setUser(SOFER);
    const save = await request(app).post('/api/fuvarlevel-save').send({
      kmInceput: 0, kmSfarsit: 900,
      indulasDt: '2026-01-01T06:30', erkezesDt: '2026-01-03T18:45',
      puncte: [
        { tip: 'Plecare', loc: 'Garaj-Arcus', data: '2026-01-01', time: '06:30' },
        { tip: 'Încărcare', loc: 'Cluj-Napoca', data: '2026-01-01', time: '10:15' },
        { tip: 'Descărcare', loc: 'Wien', data: '2026-01-02', time: '14:00' },
        { tip: 'Sosire', loc: 'Garaj-Arcus', data: '2026-01-03', time: '18:45' },
      ],
    });
    expect(save.body.success).toBe(true);

    setUser(ADMIN);
    const res = await request(app).get('/api/pdf-download/' + save.body.id);
    expect(res.status).toBe(200);
    const h = res.text;
    // indulás / érkezés dátum + óra a fejlécben
    expect(h).toContain('01.01.2026 06:30');
    expect(h).toContain('03.01.2026 18:45');
    // a pontok órája
    expect(h).toContain('10:15');
    expect(h).toContain('14:00');
    // határátlépés: átkelő + ország + román idő (télen UTC+2)
    expect(h).toContain('PTF Nadlac');
    expect(h).toContain('Ieșire din România spre Ungaria');
    expect(h).toContain('17:20');
    expect(h).toContain('PTF Nădlac II');                // a koordinátából felismert átkelő
    expect(h).toContain('Intrare în România din Ungaria');
    expect(h).toContain('12:05');
    // időrend: felrakó → kilépés → lerakó → belépés → érkezés
    const pos = ['Cluj-Napoca', 'Ieșire din România', 'Wien', 'Intrare în România', '18:45</b></td>'].map((x) => h.indexOf(x, h.indexOf('Puncte de traseu')));
    expect(pos.every((x) => x > 0)).toBe(true);
    expect(pos.slice().sort((a, b) => a - b)).toEqual(pos);
    expect(h).toContain('Puncte de traseu (6)');
  });

  test('GET /api/pdf-download/:id (Admin): 200 + a menetlevél + cégnév látszik (regresszió: companies.nev)', async () => {
    const id = await seedWaybill();
    setUser(ADMIN);
    const res = await request(app).get('/api/pdf-download/' + id);
    expect(res.status).toBe(200);                       // a régi c.denumire bug itt 500 volt
    expect(res.text).toContain('Teszt Kft');            // companies.nev a fejlécben
    expect(res.text).toContain('CJ01ABC');              // a menetlevél adatai
    expect(res.text).toContain('Cluj-Napoca');
  });

  // ── A menetlevél a DECONT-nyomtatványok arculatát viseli ──────────────
  // (hivatalos fejléc: logó · cégnév + CUI/J/☏/✉ meta · gradiens doc-badge
  //  · 2px elválasztó; aláíró blokk ráégetett cég-pecséttel; közös lábléc)
  test('GET /api/pdf-download/:id: decont-fejléc — logó + cég-meta + doc-badge + pecsét', async () => {
    const px = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    await pool.query(
      `UPDATE companies SET cui='47859317', reg_com='J2023000114142',
              adresa='Sat Arcus nr. 102, Covasna', telefon='0769532015',
              email_contact='contact@teszt.ro' WHERE id=$1`, [companyId]);
    await pool.query(
      `INSERT INTO company_branding (company_id, logo_base64, logo_mime, stamp_base64, stamp_mime)
       VALUES ($1,$2,'image/png',$3,'image/png')`, [companyId, px, px]);

    const id = await seedWaybill();
    setUser(ADMIN);
    const res = await request(app).get('/api/pdf-download/' + id);
    expect(res.status).toBe(200);

    // Letterhead-blokk (a nyomtatáskor minden lapon ismétlődő `.vs-doc-head`)
    expect(res.text).toContain('<div class="vs-doc-head">');
    expect(res.text).toContain('<td class="lh-logo">');        // logó-cella CSAK ha van logó
    expect(res.text).toContain('class="doc-badge"');           // kék gradiens doc-badge
    expect(res.text).toContain('Foaie de parcurs');
    expect(res.text).toContain('class="lh-rule"');             // 2px sötét elválasztó
    // Cég-meta ugyanabban a sorrendben/szimbólummal, mint a decontokon
    expect(res.text).toContain('CUI 47859317');
    expect(res.text).toContain('J J2023000114142');
    expect(res.text).toContain('☏ 0769532015');
    expect(res.text).toContain('✉ contact@teszt.ro');
    expect(res.text).toContain('Sat Arcus nr. 102, Covasna');
    // Aláíró blokk: a cég-oldalra a pecsét ráégetve (logó + pecsét = 2 kép)
    expect((res.text.match(/data:image\/png;base64,/g) || []).length).toBe(2);
    expect(res.text).toContain('Semnătura șofer');
    expect(res.text).toContain('Semnătura dispecer');
  });

  test('GET /api/pdf-download/:id: branding nélküli cégnél a fejléc NEM törik el (nincs logó/pecsét/meta)', async () => {
    const id = await seedWaybill();                 // nincs company_branding, nincs cui/tel/…
    setUser(ADMIN);
    const res = await request(app).get('/api/pdf-download/' + id);
    expect(res.status).toBe(200);
    expect(res.text).not.toContain('<td class="lh-logo">');    // logó-cella kimarad
    expect(res.text).not.toContain('data:image/png;base64,');  // se logó, se pecsét
    expect(res.text).not.toContain('CUI ');
    // …de a fejléc gerince ott van
    expect(res.text).toContain('class="lh-name"');
    expect(res.text).toContain('Teszt Kft');
    expect(res.text).toContain('class="doc-badge"');
  });

  // REGRESSZIÓ-ŐR: a többoldalas nyomtatás szabályai (fejléc/lábléc minden
  // lapon, sor nem törik ketté) és a gombsáv-elrejtés `!important`-ja — az
  // utóbbi nélkül a képernyős gombok KÜLÖN OLDALKÉNT kerültek a nyomtatásra.
  test('GET /api/pdf-download/:id: a többoldalas nyomtatás szabályai megmaradtak', async () => {
    const id = await seedWaybill();
    setUser(ADMIN);
    const res = await request(app).get('/api/pdf-download/' + id);
    expect(res.text).toContain('table.vs-print-wrap');
    expect(res.text).toContain('.vs-print-wrap > thead { display:table-header-group; }');
    expect(res.text).toContain('.vs-print-wrap > tfoot { display:table-footer-group; }');
    expect(res.text).toMatch(/tr\s*\{\s*page-break-inside:avoid/);
    expect(res.text).toContain('@page { size:A4; margin:14mm; }');
    expect(res.text).toMatch(/\.no-print\s*\{\s*display:none\s*!important;?\s*\}/);
    // a fejléc a thead-ben, a lábléc a tfoot-ban ül
    expect(res.text).toMatch(/<thead><tr><td>[\s\S]*?vs-doc-head/);
    expect(res.text).toMatch(/<tfoot><tr><td>[\s\S]*?vs-doc-foot/);
  });

  test('GET /api/pdf-download/:id: a MEZŐ-FELIRATOK csak románok; a BEÍRT ADAT bármilyen nyelvű lehet', async () => {
    // A felhasználó SZÁNDÉKOSAN magyar nyelvű adatot ír be — ez teljesen rendben
    // van, az adat nyelve nem számít. CSAK a sablon feliratainak/címkéinek kell
    // románnak lenniük.
    const id = await seedWaybill({
      nume_sofer: 'Kovács Béla',
      alte_mentiuni: 'Sürgős, törékeny szállítmány',
      puncte: '[{"tip":"Felrakás","loc":"Záhony"}]',
      achizitii: '[{"loc":"Bolt","produs":"kesztyű","plata":"készpénz"}]',
    });
    setUser(ADMIN);
    const res = await request(app).get('/api/pdf-download/' + id);
    expect(res.status).toBe(200);

    // 1) A BEÍRT ADAT változatlanul megjelenik — a nyelve mindegy:
    ['Kovács Béla', 'Sürgős, törékeny szállítmány', 'Záhony', 'kesztyű', 'készpénz'].forEach((dataVal) => {
      expect(res.text).toContain(dataVal);
    });

    // 2) A SABLON FELIRATAI / szekciócímei kizárólag románok — magyar CÍMKE nincs:
    ['Útvonal pontok', 'Tankolások', 'Kiadások', 'Megjegyzések', 'Fuvar ID-k', 'Data / ora'].forEach((huLabel) => {
      expect(res.text).not.toContain(huLabel);
    });
    ['Puncte de traseu', 'Alimentări', 'Achiziții', 'Alte mențiuni', 'Client:', 'Data plecare', 'Data sosire', 'zile'].forEach((roLabel) => {
      expect(res.text).toContain(roLabel);
    });
  });

  // A fuvar-azonosítók helyett a megbízó cégek neve áll a menetlevélen:
  // egyedi nevek a menetlevél fuvar-sorrendjében, a `client` szöveg elsődleges,
  // üresen az ügyfél-törzs neve; más cég fuvarja nem jelenik meg; a sofőr
  // nyomtatványán a sor nincs (a megbízó neve a sofőrhöz nem megy ki).
  test('GET /api/pdf-download/:id: a fuvar-ID-k helyett a megbízó cégek neve', async () => {
    const cl = (await pool.query(
      "INSERT INTO clients (company_id, denumire) VALUES ($1, 'Törzs Ügyfél SRL') RETURNING id", [companyId])).rows[0].id;
    await pool.query(`INSERT INTO orders (id, client, loc_incarcare, loc_descarcare, status, company_id, client_id) VALUES
      ('CMD-A', 'Alfa Logistic SRL', 'Arad', 'Cluj', 'Finalizat', $1, NULL),
      ('CMD-B', '  alfa logistic srl ', 'Cluj', 'Arad', 'Finalizat', $1, NULL),
      ('CMD-C', '', 'Deva', 'Sibiu', 'Finalizat', $1, $2),
      ('CMD-X', 'Idegen Kft', 'Pécs', 'Győr', 'Finalizat', $3, NULL)`, [companyId, cl, otherId]);
    const id = await seedWaybill();
    await pool.query(`UPDATE fuvarlevelek SET order_ids = '["CMD-C","CMD-A","CMD-B","CMD-X","CMD-NINCS"]'::jsonb WHERE id = $1`, [id]);

    setUser(ADMIN);
    const res = await request(app).get('/api/pdf-download/' + id);
    expect(res.status).toBe(200);
    expect(res.text).toContain('<span class="lbl">Clienți:</span> <b>Törzs Ügyfél SRL, Alfa Logistic SRL</b>');
    expect(res.text).not.toContain('Idegen Kft');                 // más cég fuvarja
    expect(res.text).not.toContain('ID-uri cursă');
    ['CMD-A', 'CMD-B', 'CMD-C'].forEach((oid) => expect(res.text).not.toContain(oid));

    // egyetlen megbízó → egyes szám
    await pool.query(`UPDATE fuvarlevelek SET order_ids = '["CMD-A","CMD-B"]'::jsonb WHERE id = $1`, [id]);
    const one = await request(app).get('/api/pdf-download/' + id);
    expect(one.text).toContain('<span class="lbl">Client:</span> <b>Alfa Logistic SRL</b>');

    // fuvar nélküli menetlevél → „—"
    await pool.query(`UPDATE fuvarlevelek SET order_ids = '[]'::jsonb WHERE id = $1`, [id]);
    const none = await request(app).get('/api/pdf-download/' + id);
    expect(none.text).toContain('<span class="lbl">Client:</span> <b>—</b>');

    // a sofőr saját nyomtatványán a megbízó nem jelenik meg
    await pool.query(`UPDATE fuvarlevelek SET order_ids = '["CMD-A"]'::jsonb WHERE id = $1`, [id]);
    setUser(SOFER);
    const drv = await request(app).get('/api/pdf-download/' + id);
    expect(drv.status).toBe(200);
    expect(drv.text).not.toContain('Alfa Logistic SRL');
    expect(drv.text).not.toMatch(/class="lbl">Client/);
  });

  // A „legutolsó" menetlevél NEM a beküldés sorrendje: a lista a Sosire napja,
  // azon belül a legmagasabb záró km szerint rendez; az új menetlevél kezdő km /
  // üzemanyag a jármű legmagasabb záró km-ű (egyezésnél legkésőbbi) menetleveléből.
  test('menetlevél-sorrend + kezdő km / üzemanyag: Sosire + záró km, nem a beküldés', async () => {
    const orders = require('../../handlers/orders');
    const mk = async (id, arr, km, cant, submitted, plate) => {
      await seedWaybill({ id, numar_fisa: id, numar_camion: plate || 'CJ 01 ABC' });
      await pool.query(`UPDATE fuvarlevelek SET erkezes_dt = $2::timestamptz, indulas_dt = $2::timestamptz - INTERVAL '3 days',
                          km_sfarsit = $3, cant_sfarsit = $4, data_completare = $5 WHERE id = $1`, [id, arr, km, cant, submitted]);
    };
    // W1: régebbi út, de UTOLJÁRA beküldve; W3 ugyanazon a napon ért be, mint W2, de kevesebb km-rel
    await mk('W1', '2026-07-10T15:00:00Z', 100500, 300, '2026-07-25 10:00');
    await mk('W2', '2026-07-20T08:00:00Z', 101800, 250, '2026-07-21 09:00');
    await mk('W3', '2026-07-20T18:00:00Z', 101200, 0,   '2026-07-22 09:00');
    await mk('W4', '2026-07-30T18:00:00Z', 50000, 90,   '2026-07-31 09:00', 'B 99 XYZ');   // másik jármű

    const list = makeRes();
    await documents.getFuvarlevelek(reqAs(ADMIN), list, []);
    expect(list.body.result.map((f) => f.id)).toEqual(['W4', 'W2', 'W3', 'W1']);
    expect(Number(list.body.result[1].km_sfarsit)).toBe(101800);

    const r = makeRes();
    await orders.getLastVehicleReadings(reqAs(SOFER), r, ['cj01abc']);
    expect(r.body.result).toMatchObject({ ok: true, km: 101800, fuel: 250, from: 'W2' });

    // sofőr rendszám nélkül: a saját legutolsó (Sosire szerint) menetlevele
    const d = makeRes();
    await orders.getLastVehicleReadings(reqAs(SOFER), d, ['']);
    expect(d.body.result).toMatchObject({ km: 50000, fuel: 90, from: 'W4' });

    // más cég ugyanilyen rendszámú menetlevele nem számít
    await pool.query("INSERT INTO users (nume,email,pozicio,password_hash,company_id) VALUES ('X','x@masik.hu','Sofer','x',$1)", [otherId]);
    await seedWaybill({ id: 'WX', numar_fisa: 'WX', email_sofer: 'x@masik.hu', numar_camion: 'CJ01ABC' });
    await pool.query("UPDATE fuvarlevelek SET km_sfarsit = 999999, cant_sfarsit = 1, company_id = $1 WHERE id = 'WX'", [otherId]);
    const r2 = makeRes();
    await orders.getLastVehicleReadings(reqAs(SOFER), r2, ['CJ01ABC']);
    expect(r2.body.result).toMatchObject({ km: 101800, from: 'W2' });
  });

  test('GET /api/pdf-download/:id: ismeretlen id → 404, login nélkül → 401', async () => {
    setUser(ADMIN);
    const r404 = await request(app).get('/api/pdf-download/NINCS-ILYEN');
    expect(r404.status).toBe(404);
    setUser(null);
    const r401 = await request(app).get('/api/pdf-download/akarmi');
    expect(r401.status).toBe(401);
  });

  test('getFuvarlevelek (Admin): a cég sofőrjeinek menetlevelei jönnek', async () => {
    await seedWaybill();
    const res = makeRes();
    await documents.getFuvarlevelek(reqAs(ADMIN), res, []);
    expect(Array.isArray(res.body.result)).toBe(true);
    expect(res.body.result.length).toBe(1);
    expect(res.body.result[0].numar_fisa).toBe('MT-2026-0001');
  });

  test('getFuvarlevelDetail + fuvarlevelUpdate: kör + derivált mezők újraszámítása', async () => {
    const id = await seedWaybill();
    const det = makeRes();
    await documents.getFuvarlevelDetail(reqAs(ADMIN), det, [id]);
    expect(det.body.result.ok).toBe(true);

    const upd = makeRes();
    await documents.fuvarlevelUpdate(reqAs(ADMIN), upd, [id, {
      km_inceput: 100, km_sfarsit: 700,
      cant_inceput: 50, cant_sfarsit: 30,
      alimentari: [{ loc: 'X', litru: 40 }],
    }]);
    expect(upd.body.result.ok).toBe(true);
    expect(upd.body.result.total_km).toBe(600);
    // motorina = 50 + 40 - 30 = 60
    const row = (await pool.query('SELECT total_km, motorina_folosit FROM fuvarlevelek WHERE id = $1', [id])).rows[0];
    expect(Number(row.total_km)).toBe(600);
    expect(Number(row.motorina_folosit)).toBe(60);
  });

  test('fuvarlevelUpdate: a dátum (data_completare) és a fuvar ID-k (order_ids) szerkeszthetők', async () => {
    const id = await seedWaybill();
    const upd = makeRes();
    await documents.fuvarlevelUpdate(reqAs(ADMIN), upd, [id, {
      km_inceput: 0, km_sfarsit: 0,
      data_completare: '2026-02-15T09:30',
      order_ids: ['CMD-2026-0001', ' CMD-2026-0002 ', ''],   // trim + üres kiszűrése
    }]);
    expect(upd.body.result.ok).toBe(true);
    const row = (await pool.query('SELECT data_completare, order_ids FROM fuvarlevelek WHERE id = $1', [id])).rows[0];
    expect(row.order_ids).toEqual(['CMD-2026-0001', 'CMD-2026-0002']);
    expect(new Date(row.data_completare).getFullYear()).toBe(2026);
    expect(new Date(row.data_completare).getMonth()).toBe(1);   // február (0-indexelt)
  });

  test('fuvarlevelUpdate: kezdő/végző dátum óra nélkül (indulas_dt/erkezes_dt) szerkeszthető', async () => {
    const id = await seedWaybill();
    const upd = makeRes();
    await documents.fuvarlevelUpdate(reqAs(ADMIN), upd, [id, {
      km_inceput: 0, km_sfarsit: 0,
      indulas_date: '2026-03-10', erkezes_date: '2026-03-14',
    }]);
    expect(upd.body.result.ok).toBe(true);
    const row = (await pool.query('SELECT indulas_dt, erkezes_dt FROM fuvarlevelek WHERE id = $1', [id])).rows[0];
    // UTC-éjfélként tárolva → a kiválasztott nap stabil
    expect(new Date(row.indulas_dt).toISOString().slice(0, 10)).toBe('2026-03-10');
    expect(new Date(row.erkezes_dt).toISOString().slice(0, 10)).toBe('2026-03-14');
  });

  test('fuvarlevelUpdate: hiányzó dátum/order_ids → a meglévő érték marad (COALESCE)', async () => {
    const id = await seedWaybill();
    await pool.query("UPDATE fuvarlevelek SET data_completare = '2025-12-01 10:00', order_ids = '[\"CMD-KEEP\"]'::jsonb WHERE id = $1", [id]);
    const upd = makeRes();
    await documents.fuvarlevelUpdate(reqAs(ADMIN), upd, [id, { km_inceput: 0, km_sfarsit: 0 }]); // nincs data/order_ids
    expect(upd.body.result.ok).toBe(true);
    const row = (await pool.query('SELECT data_completare, order_ids FROM fuvarlevelek WHERE id = $1', [id])).rows[0];
    expect(row.order_ids).toEqual(['CMD-KEEP']);
    expect(new Date(row.data_completare).getFullYear()).toBe(2025);
  });

  test('getFuvarlevelFieldSuggestions: distinct értékek (top + JSONB), Sofer tiltva', async () => {
    await seedWaybill({ id: 'FUV-S1', numar_camion: 'CJ01ABC' });
    await seedWaybill({ id: 'FUV-S2', numar_camion: 'CJ02XYZ', alimentari: '[{"loc":"Petrom","tip":"AdBlue","plata":"Card"}]' });

    const res = makeRes();
    await documents.getFuvarlevelFieldSuggestions(reqAs(ADMIN), res, []);
    const sg = res.body.result;
    expect(sg.numar_camion.sort()).toEqual(['CJ01ABC', 'CJ02XYZ']);
    expect(sg.alim_tip).toEqual(expect.arrayContaining(['Motorină', 'AdBlue']));
    expect(sg.alim_plata).toEqual(['Card']);            // distinct (kétszer Card → egyszer)
    expect(sg.ach_produs).toEqual(['Manusi']);

    // A sofőr IS kap javaslatot (a menetlevél helyszín-mezőihez) — ugyanaz
    // a company_id-szűrt halmaz, mint az Adminnál: saját cégen belül MÁR
    // beírt értékek, nincs új kitettség.
    const sof = makeRes();
    await documents.getFuvarlevelFieldSuggestions(reqAs(SOFER), sof, []);
    expect(sof.body.result.numar_camion.sort()).toEqual(['CJ01ABC', 'CJ02XYZ']);
    expect(sof.body.result.ach_produs).toEqual(['Manusi']);

    // …de idegen szerep (pl. ügyfél-portál felhasználó) továbbra sem.
    const other = makeRes();
    await documents.getFuvarlevelFieldSuggestions(
      reqAs({ id: 9, email: 'x@x.hu', pozicio: 'Konyvelo', company_id: companyId }), other, []);
    expect(other.body.result).toEqual({});
  });

  test('getFuvarlevelFieldSuggestions: nincs cross-tenant szivárgás', async () => {
    await seedWaybill({ numar_camion: 'CJ01ABC' });
    // másik cég sofőrje + menetlevele
    await pool.query("INSERT INTO users (nume,email,pozicio,password_hash,company_id) VALUES ('Titok','titok@y.ro','Sofer','x',$1)", [otherId]);
    await pool.query("INSERT INTO fuvarlevelek (id,file_name,email_sofer,nume_sofer,numar_camion) VALUES ('FUV-Y','y.pdf','titok@y.ro','Titok Ferenc','SECRET99')");

    const res = makeRes();
    await documents.getFuvarlevelFieldSuggestions(reqAs(ADMIN), res, []);
    const blob = JSON.stringify(res.body.result);
    expect(blob).not.toContain('SECRET99');

    // A sofőr-ág is cégre szűrt (most már ő is kap javaslatot)
    const sofRes = makeRes();
    await documents.getFuvarlevelFieldSuggestions(reqAs(SOFER), sofRes, []);
    expect(JSON.stringify(sofRes.body.result)).not.toContain('SECRET99');
    expect(blob).not.toContain('Titok');
  });

  // ── PER-TÉTEL DÁTUM: getFuelStats / getPurchaseStats ─────────
  // Egy átívelő menetlevél (jún. 28 → júl. 3) tankolás/vásárlás tételei
  // MINDEN esetben a per-tétel `data` szerint sorolódnak hónapba (nem a
  // menetlevél `eff_date`-je szerint). Régi sor (nincs `data` kulcs) fallback
  // a menetlevél `eff_date`-jére.
  test('getFuelStats + getPurchaseStats: per-tétel dátum szerint sorolódik hónapba', async () => {
    // Átívelő menetlevél: eff_date = júl. 3 (érkezés). Az egyik tankolás
    // jún. 29-én, a másik júl. 2-án történt.
    await pool.query(
      `INSERT INTO fuvarlevelek (id,file_name,email_sofer,nume_sofer,company_id,
         indulas_dt,erkezes_dt,data_completare,alimentari,achizitii)
       VALUES ('FUV-SPAN','x.pdf',$1,$2,$3,
         '2026-06-28 08:00','2026-07-03 18:00','2026-07-03',
         $4::jsonb, $5::jsonb)`,
      [SOFER.email, SOFER.nume, companyId,
        JSON.stringify([
          { loc: 'OMV Oradea', tip: 'Motorină', litru: 400, suma: 2000, plata: 'Card', data: '2026-06-29' },
          { loc: 'OMV Arad',    tip: 'Motorină', litru: 300, suma: 1500, plata: 'Card', data: '2026-07-02' },
        ]),
        JSON.stringify([
          { loc: 'Bolt Cluj',    produs: 'Rovinieta', pret: 100, plata: 'Card', data: '2026-06-30' },
          { loc: 'Magazin Arad', produs: 'Manusi',   pret:  50, plata: 'Cash', data: '2026-07-01' },
        ])
      ]);

    const stats = require('../../handlers/statisticsHandlers');
    // A range-nek le kell fednie mindkét hónapot.
    const fRes = makeRes();
    await stats.getFuelStats(reqAs(ADMIN), fRes, [{ from: '2026-06-01', to: '2026-08-01' }]);
    expect(fRes.body.result.ok).toBe(true);
    const havi = fRes.body.result.havi;
    // Csoportosítás: 2026-06 → 400 L, 2026-07 → 300 L (nem 700 az egyik hónapban!)
    const jun = havi.find((r) => r.ho === '2026-06' && r.tip === 'Motorină');
    const jul = havi.find((r) => r.ho === '2026-07' && r.tip === 'Motorină');
    expect(jun).toBeTruthy(); expect(jul).toBeTruthy();
    expect(Number(jun.litru)).toBe(400);
    expect(Number(jul.litru)).toBe(300);

    // Vásárlások ugyanígy
    const pRes = makeRes();
    await stats.getPurchaseStats(reqAs(ADMIN), pRes, [{ from: '2026-06-01', to: '2026-08-01' }]);
    expect(pRes.body.result.ok).toBe(true);
    const pHavi = pRes.body.result.havi;
    const pJun = pHavi.find((r) => r.ho === '2026-06');
    const pJul = pHavi.find((r) => r.ho === '2026-07');
    expect(pJun).toBeTruthy(); expect(pJul).toBeTruthy();
    expect(Number(pJun.suma)).toBe(100);
    expect(Number(pJul.suma)).toBe(50);
  });

  test('getFuelStats + getPurchaseStats: dátum nélküli tétel (régi menetlevél) az eff-hónapba esik (fallback)', async () => {
    // Nincs per-tétel `data` — a menetlevél `eff_date`-je (júl. 6) alapján
    // sorolódik júliusba.
    await pool.query(
      `INSERT INTO fuvarlevelek (id,file_name,email_sofer,nume_sofer,company_id,
         indulas_dt,erkezes_dt,data_completare,alimentari,achizitii)
       VALUES ('FUV-OLD','x.pdf',$1,$2,$3,
         '2026-07-05 08:00','2026-07-06 18:00','2026-07-06',
         $4::jsonb, $5::jsonb)`,
      [SOFER.email, SOFER.nume, companyId,
        JSON.stringify([{ loc: 'OMV', tip: 'Motorină', litru: 200, suma: 900, plata: 'Card' }]),   // nincs data
        JSON.stringify([{ loc: 'Bolt', produs: 'Filtru', pret: 60, plata: 'Cash' }])              // nincs data
      ]);
    const stats = require('../../handlers/statisticsHandlers');
    const fRes = makeRes();
    await stats.getFuelStats(reqAs(ADMIN), fRes, [{ from: '2026-07-01', to: '2026-08-01' }]);
    const jul = (fRes.body.result.havi || []).find((r) => r.ho === '2026-07' && r.tip === 'Motorină');
    expect(jul).toBeTruthy();
    expect(Number(jul.litru)).toBe(200);
    const pRes = makeRes();
    await stats.getPurchaseStats(reqAs(ADMIN), pRes, [{ from: '2026-07-01', to: '2026-08-01' }]);
    const pJul = (pRes.body.result.havi || []).find((r) => r.ho === '2026-07');
    expect(pJul).toBeTruthy();
    expect(Number(pJul.suma)).toBe(60);
  });

  // 🛂 Menetlevél-szerkesztő: a határátlépések állomáspontként (getWaybillCrossings)
  // + a felvétel / módosítás zóna nélküli ideje bukaresti helyi idő.
  test('getWaybillCrossings: rögzített + útvonalból pótolt átlépés; módosítás helyi idővel', async () => {
    const id = await seedWaybill({ id: 'FUV-BC1', puncte: JSON.stringify([
      { tip: 'Plecare', loc: 'Arcus, Romania', data: '2026-11-30', time: '08:50' },
      { tip: 'Descărcare', loc: 'Ostrowiec, Polska', data: '2026-12-02', time: '16:57' },
      { tip: 'Descărcare', loc: 'Brașov, jud. Brașov', data: '2026-12-04', time: '12:50' },
      { tip: 'Sosire', loc: 'Arcus, Romania', data: '2026-12-04', time: '17:52' },
    ]) });
    await pool.query("UPDATE fuvarlevelek SET company_id=$2, indulas_dt='2026-11-30 08:50', erkezes_dt='2026-12-04 17:52' WHERE id=$1", [id, companyId]);
    const ins = await pool.query(
      "INSERT INTO border_crossings (email_sofer, nume_sofer, tip, tara, locatie, created_at) VALUES ($1,$2,'Iesire','RO','Bors II','2026-11-30T13:48:00Z') RETURNING id",
      [SOFER.email, SOFER.nume]);

    const res = makeRes();
    await documents.getWaybillCrossings(reqAs(ADMIN), res, [id]);
    const r = res.body.result;
    expect(r.ok).toBe(true);
    expect(r.crossings.map((c) => [c.direction, c.source])).toEqual([['OUT', 'gps'], ['IN', 'inferred']]);
    expect(r.crossings[0]).toMatchObject({ id: ins.rows[0].id, date: '2026-11-30', time: '15:48' });
    expect([r.externDays, r.internDays]).toEqual([3, 2]);

    // sofőr nem kérheti le; idegen cég sem
    const r2 = makeRes(); await documents.getWaybillCrossings(reqAs(SOFER), r2, [id]);
    expect(r2.body.result.ok).toBe(false);
    const r3 = makeRes(); await documents.getWaybillCrossings(reqAs(Object.assign({}, ADMIN, { company_id: otherId })), r3, [id]);
    expect(r3.body.result.ok).toBe(false);

    // módosítás a szerkesztőből: zóna nélküli idő = bukaresti helyi idő
    const u = makeRes();
    await documents.borderCrossingUpdate(reqAs(ADMIN), u, [{ id: ins.rows[0].id, tip: 'Iesire', at: '2026-11-30T16:10', locatie: 'Bors II' }]);
    expect(u.body.result.ok).toBe(true);
    const row = (await pool.query("SELECT to_char(created_at, 'YYYY-MM-DD HH24:MI') AS t FROM border_crossings WHERE id=$1", [ins.rows[0].id])).rows[0];
    expect(row.t).toBe('2026-11-30 14:10');   // 16:10 bukaresti = 14:10 UTC (télen)

    // a pótolt belépés rögzítése: új irodai sor → már nem „inferred"
    const c = makeRes();
    await documents.borderCrossingCreate(reqAs(ADMIN), c, [{ email: SOFER.email, tip: 'Intrare', at: '2026-12-04T06:30', locatie: 'Nadlac II' }]);
    expect(c.body.result.ok).toBe(true);
    const res4 = makeRes();
    await documents.getWaybillCrossings(reqAs(ADMIN), res4, [id]);
    expect(res4.body.result.crossings.map((x) => [x.direction, x.source, x.time])).toEqual([['OUT', 'gps', '16:10'], ['IN', 'office', '06:30']]);
  });
});
