// ============================================================
//  VallorSoft — handlers/documents.js
//  AUTO-KIVÁGOTT a régi server.js /api/execute ágaiból.
//  A handler-törzsek BÁJTRA AZONOSAK az eredetivel.
//  Hívás: handlers.<funkcioNev>(req, res, args)
// ============================================================
const itemCurrency = require('../lib/itemCurrency');
const pool = require('../db');
const { genDocId } = require('../lib/ids');
const { computeFuelTotals } = require('../lib/waybillTotals');
const { normalizeCategory } = require('../lib/expenseCategories');
const waybillDiurna = require('../lib/waybillDiurna');
const roTime = require('../lib/roTime');
const audit = require('../lib/audit');

const handlers = {};

// Legacy: a menetlevél PDF-ébe (routes/soferApi.js /api/pdf-download) a
// `stamps.base64_png`-t ragasztjuk rá — ezt visszafelé kompatibilisen adjuk.
// Az új admin/manager UI a `sigAssetsGet`-et használja a szeparált mezőkkel.
handlers.stampGet = async function (req, res, args) {
    try {
      if (!req.session.user) return res.json({ result: { ok: false, err: 'Nu sunteti autentificat' } });
      const email = req.session.user.email;
      const r = await pool.query('SELECT base64_png FROM stamps WHERE email = $1', [email]);
      if (r.rows.length && r.rows[0].base64_png) {
        return res.json({ result: { ok: true, base64: r.rows[0].base64_png } });
      }
      return res.json({ result: { ok: true, base64: null } });
    } catch (err) {
      console.error('stampGet hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

// Legacy: régi kliens (adminSigCanvas + saveAdminSigFile) egyetlen képet küld,
// és a menetlevél PDF ráégetéshez a base64_png-t olvassuk. Az új szeparált
// mezőkbe (signature_base64 / stamp_base64) NEM tudjuk eldönteni, hogy
// aláírás vagy pecsét — ezért CSAK a legacy base64_png-t frissítjük itt.
handlers.stampSave = async function (req, res, args) {
    try {
      if (!req.session.user) return res.json({ result: { ok: false, err: 'Nu sunteti autentificat' } });
      const email = req.session.user.email;
      const b64 = args[0];
      if (!b64) return res.json({ result: { ok: false, err: 'Imagine lipsa' } });
      await pool.query(
        `INSERT INTO stamps (email, base64_png, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (email)
         DO UPDATE SET base64_png = EXCLUDED.base64_png, updated_at = NOW()`,
        [email, b64]
      );
      return res.json({ result: { ok: true } });
    } catch (err) {
      console.error('stampSave hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

// ────────────────────────────────────────────────────────────
// ÚJ: aláírás + pecsét SZEPARÁLT tárolása (a régi tábla két új
// oszlopa — signature_base64, stamp_base64). A user egyidejűleg
// menthet aláírást ÉS pecsétet (a régi legacy csak egyet tudott).
// A legacy `base64_png`-t is szinkronban tartjuk a pecséttel, hogy
// a sofőr menetlevél PDF ráégetése változatlan képet kapjon.
// ────────────────────────────────────────────────────────────
handlers.sigAssetsGet = async function (req, res) {
    try {
      if (!req.session.user) return res.json({ result: { ok: false, err: 'Nu sunteti autentificat' } });
      const email = req.session.user.email;
      const r = await pool.query(
        'SELECT signature_base64, stamp_base64, base64_png FROM stamps WHERE email = $1',
        [email]
      );
      if (!r.rows.length) {
        return res.json({ result: { ok: true, signature: null, stamp: null } });
      }
      const row = r.rows[0];
      // A régi base64_png fallback pecsétként (backfill előtti sorok).
      const stamp = row.stamp_base64 || row.base64_png || null;
      return res.json({ result: { ok: true, signature: row.signature_base64 || null, stamp } });
    } catch (err) {
      console.error('sigAssetsGet hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

// args[0]: { signature?: string|null, stamp?: string|null }
// Csak a MEGADOTT mezőket írja (undefined = változatlan, null = törlés).
// Egy hívással menthet ALÁÍRÁST ÉS PECSÉTET is (a régi „vagy-vagy" helyett).
handlers.sigAssetsSave = async function (req, res, args) {
    try {
      if (!req.session.user) return res.json({ result: { ok: false, err: 'Nu sunteti autentificat' } });
      const email = req.session.user.email;
      const payload = args[0] || {};
      const hasSig = Object.prototype.hasOwnProperty.call(payload, 'signature');
      const hasStamp = Object.prototype.hasOwnProperty.call(payload, 'stamp');
      if (!hasSig && !hasStamp) {
        return res.json({ result: { ok: false, err: 'Date lipsa' } });
      }
      // Data URL méret-korlát (~1.5 MB base64 ≈ ~1 MB kép) — a PNG bőven belefér.
      const MAX = 1500000;
      const sig = hasSig ? (payload.signature == null ? null : String(payload.signature)) : undefined;
      const stamp = hasStamp ? (payload.stamp == null ? null : String(payload.stamp)) : undefined;
      if (sig && sig.length > MAX) return res.json({ result: { ok: false, err: 'Imagine prea mare' } });
      if (stamp && stamp.length > MAX) return res.json({ result: { ok: false, err: 'Imagine prea mare' } });

      // Sor létezésének biztosítása
      await pool.query(
        `INSERT INTO stamps (email, updated_at) VALUES ($1, NOW())
         ON CONFLICT (email) DO NOTHING`,
        [email]
      );

      const sets = [];
      const vals = [email];
      let idx = 2;
      if (hasSig) {
        sets.push(`signature_base64 = $${idx++}`);
        vals.push(sig);
      }
      if (hasStamp) {
        sets.push(`stamp_base64 = $${idx++}`);
        vals.push(stamp);
        // Legacy szinkron: a menetlevél PDF ráégetés a base64_png-t olvassa.
        sets.push(`base64_png = $${idx++}`);
        vals.push(stamp);
      }
      sets.push('updated_at = NOW()');
      await pool.query(`UPDATE stamps SET ${sets.join(', ')} WHERE email = $1`, vals);
      return res.json({ result: { ok: true } });
    } catch (err) {
      console.error('sigAssetsSave hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

handlers.orderDocList = async function (req, res, args) {
    try {
      if (!req.session.user) return res.json({ result: [] });
      const orderId = String(args[0] || '').trim();
      if (!orderId) return res.json({ result: [] });
      const r = await pool.query(
        `SELECT od.id, od.file_name, od.uploaded_by, od.created_at,
                (od.signed_base64 IS NOT NULL) AS has_signed
         FROM order_documents od
         JOIN orders o ON o.id = od.order_id
         WHERE od.order_id = $1 AND o.company_id = $2
         ORDER BY od.created_at DESC`,
        [orderId, req.session.user.company_id]
      );
      return res.json({ result: r.rows });
    } catch (err) {
      console.error('orderDocList hiba:', err);
      return res.json({ result: [] });
    }
  };

handlers.orderDocUpload = async function (req, res, args) {
    try {
      if (!req.session.user || !['Admin', 'Manager'].includes(req.session.user.pozicio)) {
        return res.json({ result: { ok: false, err: 'Acces interzis' } });
      }
      const orderId = String(args[0] || '').trim();
      const fileName = String(args[1] || '').trim();
      const b64 = args[2];
      if (!orderId || !fileName || !b64) {
        return res.json({ result: { ok: false, err: 'Date lipsa' } });
      }
      // Tenant-ellenőrzés: a fuvar a hívó cégéhez tartozik-e (cross-tenant write védelem) —
      // különben „A" cég dokumentumot fűzhetne „B" cég fuvarához a fuvar-id megadásával.
      const own = await pool.query(
        'SELECT 1 FROM orders WHERE id = $1 AND company_id = $2',
        [orderId, req.session.user.company_id]
      );
      if (!own.rows.length) {
        return res.json({ result: { ok: false, err: 'Comanda nu a fost gasita.' } });
      }
      const r = await pool.query(
        `INSERT INTO order_documents (order_id, file_name, original_base64, uploaded_by, company_id)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [orderId, fileName, b64, req.session.user.nume || req.session.user.email, req.session.user.company_id]
      );
      require('../lib/waybillDocCheck').touch(req.session.user.company_id, { orderId });
      return res.json({ result: { ok: true, docId: r.rows[0].id } });
    } catch (err) {
      console.error('orderDocUpload hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

handlers.orderDocGet = async function (req, res, args) {
    try {
      if (!req.session.user) return res.json({ result: { ok: false, err: 'Acces interzis' } });
      const docId = parseInt(args[0], 10);
      const which = args[1] === 'signed' ? 'signed' : 'original';
      if (!docId) return res.json({ result: { ok: false, err: 'Identificator lipsa' } });
      // Cégszűrés az orders-en keresztül (a régi sorokon a company_id NULL lehet)
      const r = await pool.query(
        `SELECT od.file_name, od.original_base64, od.signed_base64
         FROM order_documents od
         JOIN orders o ON o.id = od.order_id
         WHERE od.id = $1 AND o.company_id = $2`,
        [docId, req.session.user.company_id]
      );
      if (!r.rows.length) return res.json({ result: { ok: false, err: 'Nu a fost gasit' } });
      const row = r.rows[0];
      const base64 = which === 'signed' ? row.signed_base64 : row.original_base64;
      if (!base64) return res.json({ result: { ok: false, err: 'Nu exista aceasta varianta' } });
      return res.json({ result: { ok: true, base64, fileName: row.file_name } });
    } catch (err) {
      console.error('orderDocGet hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

handlers.orderDocSaveSigned = async function (req, res, args) {
    try {
      if (!req.session.user || !['Admin', 'Manager'].includes(req.session.user.pozicio)) {
        return res.json({ result: { ok: false, err: 'Acces interzis' } });
      }
      const docId = parseInt(args[0], 10);
      const b64 = args[1];
      if (!docId || !b64) return res.json({ result: { ok: false, err: 'Date lipsa' } });
      // Cégszűrés az orders-en keresztül (a régi sorokon a company_id NULL lehet)
      const r = await pool.query(
        `UPDATE order_documents od SET signed_base64 = $1, updated_at = NOW()
         FROM orders o
         WHERE od.id = $2 AND o.id = od.order_id AND o.company_id = $3
         RETURNING od.id`,
        [b64, docId, req.session.user.company_id]
      );
      if (!r.rows.length) return res.json({ result: { ok: false, err: 'Nu a fost gasit' } });
      return res.json({ result: { ok: true } });
    } catch (err) {
      console.error('orderDocSaveSigned hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

// A menetlevél-lista sorrendje: NEM a beküldés sorrendje — a Sosire (érkezés)
// NAPJA szerint (helyi idő), azon belül a legmagasabb záró km elöl (a km-óra
// csak nő, így egy napon belül a később zárt menetlevél kerül felülre), végül
// a pontos érkezési / kitöltési időpont.
const WB_LIST_ORDER = `ORDER BY (COALESCE(erkezes_dt, indulas_dt, data_completare) AT TIME ZONE 'Europe/Bucharest')::date DESC NULLS LAST,
                  km_sfarsit DESC NULLS LAST,
                  COALESCE(erkezes_dt, indulas_dt, data_completare) DESC NULLS LAST, data_completare DESC NULLS LAST`;

handlers.getFuvarlevelek = async function (req, res, args) {
    try {
      if (!req.session.user) return res.json({ result: [] });
      const me = req.session.user;
      const cid = me.company_id;
      const isAdmin = ['Admin', 'Manager'].includes(me.pozicio);
      let r;
      if (isAdmin && cid) {
        // Cég összes felhasználójának menetlevelei — email lista alapján (nem JOIN,
        // megbízhatóbb online). NEM csak a Sofer-eké: a kézzel (Admin/Manager) létrehozott
        // menetlevél a létrehozó e-mailjéhez kötődik, az is jelenjen meg a listában.
        const sofors = await pool.query(
          'SELECT email FROM users WHERE company_id = $1', [cid]
        );
        const emails = sofors.rows.map(u => u.email);
        // A cég menetlevelei: elsődlegesen company_id szerint (túléli a sofőr
        // törlését), fallback a régi email-egyezés (még nem horgonyzott sorok).
        r = await pool.query(
          `SELECT id, file_name, numar_fisa, email_sofer, nume_sofer, data_completare, total_km, consum_100, numar_camion, order_ids,
                  indulas_dt, erkezes_dt, km_sfarsit
           FROM fuvarlevelek WHERE company_id = $2 OR email_sofer = ANY($1)
           ${WB_LIST_ORDER} LIMIT 200`,
          [emails, cid]
        );
      } else {
        r = await pool.query(
          `SELECT id, file_name, numar_fisa, email_sofer, nume_sofer, data_completare, total_km, consum_100, numar_camion, order_ids,
                  indulas_dt, erkezes_dt, km_sfarsit
           FROM fuvarlevelek WHERE email_sofer = $1
           ${WB_LIST_ORDER} LIMIT 200`,
          [me.email]
        );
      }

      // Fogyasztási anomália-jelző (üzemanyag-lopás gyanú): a menetlevél
      // tényleges consum_100-ját a jármű alap-fogyasztásához (vehicles.fuel_per_100km,
      // rendszám szerint) hasonlítjuk. >25% eltérésnél 'high' (▲ túlfogyasztás) /
      // 'low' (▼ alulfogyasztás). Csak Admin/Manager listáján számolunk; ha nincs
      // alapérték vagy consum, nincs jelző. A rendszám normalizálva illeszkedik.
      const rows = r.rows;
      if (isAdmin && cid && rows.length) {
        try {
          const vh = await pool.query(
            `SELECT rendszam, fuel_per_100km FROM vehicles
             WHERE company_id = $1 AND fuel_per_100km IS NOT NULL AND fuel_per_100km > 0`, [cid]);
          const norm = (s) => String(s == null ? '' : s).toUpperCase().replace(/[^A-Z0-9]/g, '');
          const base = {};
          vh.rows.forEach(v => { const k = norm(v.rendszam); if (k) base[k] = Number(v.fuel_per_100km); });
          const TH = 0.25;
          rows.forEach(f => {
            const b = base[norm(f.numar_camion)];
            const c = Number(f.consum_100);
            f.fuel_baseline = (b != null && isFinite(b)) ? b : null;
            f.consum_anomaly = null; f.consum_dev_pct = null;
            if (b && b > 0 && isFinite(c) && c > 0) {
              const dev = (c - b) / b;
              if (Math.abs(dev) >= TH) {
                f.consum_anomaly = dev > 0 ? 'high' : 'low';
                f.consum_dev_pct = Math.round(dev * 100);
              }
            }
          });
        } catch (anomErr) {
          console.error('consum anomália számítás hiba (a lista folytatódik):', anomErr.message);
        }
        // Csatolt dokumentumok száma menetlevelenként (📎 jelzés a listán) —
        // best-effort: migráció nélkül a lista ugyanúgy megy.
        try {
          // A számláló = a menetlevélhez kötött + a menetlevél fuvarjaihoz kötött
          // dokumentumok (fuvar-dok + sofőr-feltöltés), duplikáció nélkül.
          const oidsOf = (f) => (Array.isArray(f.order_ids) ? f.order_ids : []).map(String).filter(Boolean);
          const allOids = [...new Set(rows.flatMap(oidsOf))];
          const dc = await pool.query(
            `SELECT id, waybill_id, order_id FROM order_documents
              WHERE company_id = $1 AND (waybill_id = ANY($2::varchar[]) OR order_id = ANY($3::varchar[]))`,
            [cid, rows.map(f => f.id), allOids]);
          let drv = { rows: [] };
          try {
            drv = await pool.query(
              `SELECT d.id, d.order_id FROM documents d JOIN orders o ON o.id = d.order_id AND o.company_id = $1
                WHERE d.order_id = ANY($2::varchar[])`, [cid, allOids]);
          } catch (_) {}
          rows.forEach(f => {
            const own = new Set(oidsOf(f));
            f.doc_count = dc.rows.filter(d => d.waybill_id === f.id || (d.order_id && own.has(d.order_id))).length
              + drv.rows.filter(d => own.has(String(d.order_id))).length;
          });
        } catch (dcErr) {
          console.error('menetlevél-dokumentum számláló hiba (a lista folytatódik):', dcErr.message);
        }
        // Dokumentum-csomag állapota (lib/waybillDocCheck, háttérben számolva) — best-effort.
        try {
          const ck = await pool.query(
            `SELECT waybill_id, status, required_cnt, missing_cnt, wrong_cnt, review_cnt
               FROM waybill_doc_checks WHERE company_id = $1 AND waybill_id = ANY($2::varchar[])`,
            [cid, rows.map(f => f.id)]);
          const byW = {};
          ck.rows.forEach(c => { byW[c.waybill_id] = c; });
          rows.forEach(f => {
            const c = byW[f.id];
            f.doc_check = c ? { status: c.status, required: c.required_cnt, missing: c.missing_cnt,
              wrong: c.wrong_cnt, review: c.review_cnt } : null;
          });
        } catch (ckErr) {
          if (!(ckErr && (ckErr.code === '42P01' || ckErr.code === '42703'))) console.error('dokumentum-csomag állapot hiba (a lista folytatódik):', ckErr.message);
        }
        // Letöltési állapot (📥 jelvény): letöltve-e az iratcsomag, és került-e hozzá
        // irat a legutóbbi letöltés óta — best-effort.
        try {
          const ids = rows.map(f => f.id);
          const dl = await pool.query(
            `SELECT DISTINCT ON (waybill_id) waybill_id, downloaded_at, downloaded_by
               FROM waybill_doc_downloads WHERE company_id = $1 AND waybill_id = ANY($2::varchar[])
              ORDER BY waybill_id, downloaded_at DESC`, [cid, ids]);
          const last = {};
          dl.rows.forEach(d => { last[d.waybill_id] = d; });
          const withDl = rows.filter(f => last[f.id]);
          const changed = new Set();
          if (withDl.length) {
            const ch = await pool.query(
              `SELECT w.id
                 FROM unnest($2::varchar[], $3::timestamptz[]) AS w(id, t)
                 JOIN fuvarlevelek f ON f.id = w.id
                WHERE EXISTS (SELECT 1 FROM order_documents od LEFT JOIN orders o ON o.id = od.order_id
                               WHERE (od.company_id = $1 OR o.company_id = $1)
                                 AND (od.waybill_id = w.id OR f.order_ids @> jsonb_build_array(od.order_id))
                                 AND GREATEST(od.created_at, COALESCE(od.updated_at, od.created_at))::timestamptz > w.t)
                   OR EXISTS (SELECT 1 FROM documents d JOIN orders o ON o.id = d.order_id AND o.company_id = $1
                               WHERE f.order_ids @> jsonb_build_array(d.order_id) AND d.created_at::timestamptz > w.t)`,
              [cid, withDl.map(f => f.id), withDl.map(f => last[f.id].downloaded_at)]);
            ch.rows.forEach(r => changed.add(r.id));
          }
          rows.forEach(f => {
            const d = last[f.id];
            f.dl_state = d ? (changed.has(f.id) ? 'changed' : 'ok') : 'none';
            f.dl_at = d ? d.downloaded_at : null;
            f.dl_by = d ? d.downloaded_by : null;
          });
        } catch (dlErr) {
          if (!(dlErr && (dlErr.code === '42P01' || dlErr.code === '42703'))) console.error('letöltési állapot hiba (a lista folytatódik):', dlErr.message);
        }
      }
      return res.json({ result: rows });
    } catch (err) {
      console.error('getFuvarlevelek hiba:', err);
      return res.json({ result: [] });
    }
  };

// ─── Hiányzó menetlevél teendőlista (Admin/Manager) ───
// Azok a LEZÁRT (Finalizat) fuvarok, amelyekhez még EGYETLEN menetlevél sem
// készült (a fuvar id-ja egyetlen menetlevél order_ids tömbjében sem szerepel).
// Cégre szűrt, csak olvasás — a manager egy pillantással látja, kit kell nógatni.
// ── Km-folytonosság: a menetlevelek közti km-rések ÖSSZEGYŰJTVE ─────────
// A sofőr menetlevelének kezdő km-e előtöltődik (GPS vagy az előző zárás),
// de felülírható — és ha elgépeli, ma senki nem szól. Ez járművenként
// végigolvassa a menetleveleket a BEÍRT út-dátum (`eff_date`) sorrendjében,
// és kigyűjti, ahol a kezdő km nem folytatja az előző záró km-et.
//   diff > 0 → hiányzó km (két menetlevél közt lekönyveletlen út)
//   diff < 0 → átfedés (elgépelt kezdő km vagy duplikált menetlevél)
// Admin/Manager, `company_id`-szűrt, csak olvasás.
handlers.getWaybillKmGaps = async function (req, res, args) {
    try {
      if (!req.session.user) return res.json({ result: { ok: false, err: 'Nu sunteti autentificat' } });
      const me = req.session.user;
      if (!['Admin', 'Manager'].includes(me.pozicio)) return res.json({ result: { ok: false, err: 'Acces interzis' } });
      const cid = me.company_id;
      if (!cid) return res.json({ result: { ok: true, gaps: [], count: 0 } });

      // Tűréshatár km-ben: ennél kisebb eltérést nem jelzünk (kerekítés,
      // garázs-manőver). Alap 1 km; a hívó szűkítheti/tágíthatja.
      const a = (Array.isArray(args) ? args[0] : args) || {};
      let tol = Number(a.tolerance_km);
      if (!Number.isFinite(tol) || tol < 0) tol = 1;
      if (tol > 1000) tol = 1000;

      const r = await pool.query(
        `WITH wb AS (
           SELECT f.id, f.numar_fisa, f.nume_sofer, f.email_sofer,
                  UPPER(REGEXP_REPLACE(COALESCE(f.numar_camion,''), '[^A-Za-z0-9]', '', 'g')) AS plate,
                  f.numar_camion AS plate_raw,
                  COALESCE(f.erkezes_dt, f.indulas_dt, f.data_completare) AS eff_date,
                  COALESCE(f.km_inceput, 0)::numeric AS km_inc,
                  COALESCE(f.km_sfarsit, 0)::numeric AS km_sf
           FROM fuvarlevelek f
           WHERE (f.company_id = $1
                  OR f.email_sofer IN (SELECT email FROM users WHERE company_id = $1))
             AND COALESCE(f.numar_camion,'') <> ''
             AND COALESCE(f.km_inceput,0) > 0
             AND COALESCE(f.km_sfarsit,0) > 0
         ), seq AS (
           SELECT wb.*,
                  LAG(km_sf)      OVER (PARTITION BY plate ORDER BY eff_date, id) AS prev_km_sf,
                  LAG(id)         OVER (PARTITION BY plate ORDER BY eff_date, id) AS prev_id,
                  LAG(numar_fisa) OVER (PARTITION BY plate ORDER BY eff_date, id) AS prev_fisa,
                  LAG(eff_date)   OVER (PARTITION BY plate ORDER BY eff_date, id) AS prev_date
           FROM wb
         )
         SELECT id, numar_fisa, nume_sofer, email_sofer, plate_raw, eff_date,
                km_inc, prev_km_sf, prev_id, prev_fisa, prev_date,
                (km_inc - prev_km_sf) AS diff
         FROM seq
         WHERE prev_km_sf IS NOT NULL
           AND ABS(km_inc - prev_km_sf) > $2
         ORDER BY eff_date DESC NULLS LAST
         LIMIT 200`,
        [cid, tol]);

      const gaps = r.rows.map(x => ({
        id: x.id, numar_fisa: x.numar_fisa,
        nume_sofer: x.nume_sofer, email_sofer: x.email_sofer,
        plate: x.plate_raw, eff_date: x.eff_date,
        km_inceput: Number(x.km_inc), prev_km_sfarsit: Number(x.prev_km_sf),
        prev_id: x.prev_id, prev_fisa: x.prev_fisa, prev_date: x.prev_date,
        diff: Number(x.diff),
        kind: Number(x.diff) > 0 ? 'gap' : 'overlap'
      }));
      return res.json({ result: { ok: true, gaps, count: gaps.length, tolerance_km: tol } });
    } catch (err) {
      console.error('getWaybillKmGaps hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

handlers.getOrdersMissingWaybill = async function (req, res, args) {
    try {
      if (!req.session.user) return res.json({ result: { ok: false, err: 'Nu sunteti autentificat' } });
      const me = req.session.user;
      if (!['Admin', 'Manager'].includes(me.pozicio)) return res.json({ result: { ok: false, err: 'Acces interzis' } });
      const cid = me.company_id;
      if (!cid) return res.json({ result: { ok: true, orders: [] } });
      const r = await pool.query(
        `SELECT o.id, o.fuvar_no, o.client, o.loc_incarcare, o.loc_descarcare,
                o.rendszam_camion, o.nume_sofer, o.email_sofer,
                COALESCE(o.finalized_at, o.data_descarcare) AS closed_at
         FROM orders o
         WHERE o.company_id = $1 AND o.status = 'Finalizat'
           AND NOT EXISTS (
             SELECT 1 FROM fuvarlevelek f
             WHERE (f.company_id = $1 OR f.email_sofer IN (SELECT email FROM users WHERE company_id = $1))
               AND f.order_ids @> to_jsonb(o.id::text)
           )
         ORDER BY COALESCE(o.finalized_at, o.data_descarcare) DESC NULLS LAST
         LIMIT 100`,
        [cid]);
      return res.json({ result: { ok: true, orders: r.rows } });
    } catch (err) {
      console.error('getOrdersMissingWaybill hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

// ─── Menetlevélben szereplő sofőrök (a statisztika-„szellemek" feltárása) ───
// A cég menetleveleiben előforduló sofőr-emailek + név + darabszám, jelezve, hogy
// az email MÉG aktuális cég-felhasználó-e (is_current). A törölt sofőr menetlevelei
// (company_id-horgonnyal helyreállítva) itt „szellemként" (is_current=false)
// jelennek meg → a statisztikában is külön soron látszanak; innen átrendelhetők.
handlers.getWaybillDrivers = async function (req, res) {
    try {
      if (!req.session.user || !['Admin', 'Manager'].includes(req.session.user.pozicio)) {
        return res.json({ result: { ok: false, err: 'Acces interzis' } });
      }
      const cid = req.session.user.company_id;
      if (!cid) return res.json({ result: { ok: true, drivers: [], current: [] } });
      const r = await pool.query(
        // A csoportosítás egy al-lekérdezésben történik, az is_current a már
        // csoportosított e-mailre fut (különben a Postgres „ungrouped column"
        // hibát dob → a kártya mindig „Eroare de server"-t mutatott).
        `SELECT g.email, g.nume, g.db,
                EXISTS(SELECT 1 FROM users u WHERE LOWER(u.email)=g.email AND u.company_id=$1) AS is_current
         FROM (
           SELECT LOWER(f.email_sofer) AS email, MAX(f.nume_sofer) AS nume, COUNT(*)::int AS db
           FROM fuvarlevelek f
           WHERE (f.company_id=$1 OR LOWER(f.email_sofer) IN (SELECT LOWER(email) FROM users WHERE company_id=$1))
             AND COALESCE(f.email_sofer,'')<>''
           GROUP BY LOWER(f.email_sofer)
         ) g
         ORDER BY is_current, g.nume`, [cid]);
      const cur = await pool.query(
        `SELECT nume, email FROM users WHERE company_id=$1 AND pozicio='Sofer' ORDER BY nume`, [cid]);
      return res.json({ result: { ok: true, drivers: r.rows, current: cur.rows } });
    } catch (err) {
      console.error('getWaybillDrivers hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

// ─── Egy (régi/törölt) sofőr ÖSSZES menetlevelének átrendelése egy aktuális sofőrre ───
// A statisztika ekkor a cél-sofőrhöz sorolja őket (email szerint csoportosít), és a
// régi „szellem" eltűnik. A cél sofőr a SAJÁT cég felhasználója kell legyen; csak a
// cég menetleveleit/dokumentumait érinti (company_id-horgony vagy cég-user email).
handlers.reassignDriverWaybills = async function (req, res, args) {
    try {
      if (!req.session.user || !['Admin', 'Manager'].includes(req.session.user.pozicio)) {
        return res.json({ result: { ok: false, err: 'Acces interzis' } });
      }
      const cid = req.session.user.company_id;
      const fromEmail = String((args && args[0]) || '').trim().toLowerCase();
      const toEmail   = String((args && args[1]) || '').trim().toLowerCase();
      if (!cid || !fromEmail || !toEmail) return res.json({ result: { ok: false, err: 'Parametri lipsa' } });
      if (fromEmail === toEmail) return res.json({ result: { ok: false, err: 'Aceeasi persoana' } });
      // A cél sofőr a saját cég felhasználója legyen (statisztika-horgony).
      const ur = await pool.query(
        `SELECT email, nume FROM users WHERE LOWER(email)=$1 AND company_id=$2 LIMIT 1`, [toEmail, cid]);
      if (!ur.rows.length) return res.json({ result: { ok: false, err: 'Soferul destinatie nu a fost gasit in companie' } });
      const canonEmail = ur.rows[0].email, canonNume = ur.rows[0].nume;
      const r = await pool.query(
        `UPDATE fuvarlevelek SET email_sofer=$3, nume_sofer=$4
         WHERE LOWER(email_sofer)=$1
           AND (company_id=$2 OR LOWER(email_sofer) IN (SELECT LOWER(email) FROM users WHERE company_id=$2))`,
        [fromEmail, cid, canonEmail, canonNume]);
      // A hozzá tartozó feltöltött dokumentumok (POD) is átkötve — cégen belül.
      await pool.query(
        `UPDATE documents SET email_sofer=$3
         WHERE LOWER(email_sofer)=$1
           AND (company_id=$2 OR LOWER(email_sofer) IN (SELECT LOWER(email) FROM users WHERE company_id=$2))`,
        [fromEmail, cid, canonEmail]).catch(() => {});
      try { await audit.fromReq(req, 'waybill.reassign_driver', 'fuvarlevel', null, { from: fromEmail, to: canonEmail, moved: r.rowCount }); } catch (_) {}
      return res.json({ result: { ok: true, moved: r.rowCount } });
    } catch (err) {
      console.error('reassignDriverWaybills hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

// ─── Egy (régi/törölt) sofőr ÖSSZES adatának VÉGLEGES törlése a cégből ───
// VISSZAVONHATATLAN: törli az adott email menetleveleit + feltöltött
// dokumentumait (→ eltűnik a statisztikából), bontja a jármű-hozzárendelést, és
// ha maradt hozzá Sofer-felhasználó a cégben, azt is törli. CSAK a saját cég
// adatait érinti (company_id-horgony vagy cég-user email). Admin/Manager, audit.
handlers.purgeDriverData = async function (req, res, args) {
    try {
      if (!req.session.user || !['Admin', 'Manager'].includes(req.session.user.pozicio)) {
        return res.json({ result: { ok: false, err: 'Acces interzis' } });
      }
      const cid = req.session.user.company_id;
      const email = String((args && args[0]) || '').trim().toLowerCase();
      if (!cid || !email) return res.json({ result: { ok: false, err: 'Parametri lipsa' } });
      // Ne törölhesse magát (admint) sem véletlenül.
      if (email === String(req.session.user.email || '').toLowerCase()) {
        return res.json({ result: { ok: false, err: 'Nu te poti sterge pe tine insuti.' } });
      }
      const scope = '(company_id=$2 OR LOWER(email_sofer) IN (SELECT LOWER(email) FROM users WHERE company_id=$2))';
      const f = await pool.query(
        `DELETE FROM fuvarlevelek WHERE LOWER(email_sofer)=$1 AND ${scope}`, [email, cid]);
      const dc = await pool.query(
        `DELETE FROM documents WHERE LOWER(email_sofer)=$1 AND ${scope}`, [email, cid]).catch(() => ({ rowCount: 0 }));
      // Jármű-hozzárendelés bontása + esetleg maradt Sofer-felhasználó törlése (cégen belül).
      await pool.query(
        `UPDATE vehicles SET assigned_driver_email=NULL WHERE company_id=$2 AND LOWER(assigned_driver_email)=$1`,
        [email, cid]).catch(() => {});
      const u = await pool.query(
        `DELETE FROM users WHERE company_id=$2 AND LOWER(email)=$1 AND pozicio='Sofer'`,
        [email, cid]).catch(() => ({ rowCount: 0 }));
      try { await audit.fromReq(req, 'waybill.purge_driver', 'fuvarlevel', null, { email, waybills: f.rowCount, docs: dc.rowCount, user: u.rowCount }); } catch (_) {}
      return res.json({ result: { ok: true, deleted: f.rowCount, docs: dc.rowCount, user: u.rowCount } });
    } catch (err) {
      console.error('purgeDriverData hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

// Egy menetlevél teljes adata — szerkesztéshez (Admin/Manager, cégre szűrve).
handlers.getFuvarlevelDetail = async function (req, res, args) {
    try {
      if (!req.session.user) return res.json({ result: { ok: false, err: 'Nu sunteti autentificat' } });
      const me = req.session.user;
      if (!['Admin', 'Manager'].includes(me.pozicio)) return res.json({ result: { ok: false, err: 'Acces interzis' } });
      const id = Array.isArray(args) ? args[0] : args;
      if (!id) return res.json({ result: { ok: false, err: 'Identificator lipsa' } });
      // Csak a saját cég sofőrjeinek menetlevele érhető el.
      const r = await pool.query(
        `SELECT * FROM fuvarlevelek
         WHERE id = $1 AND (company_id = $2 OR email_sofer IN (SELECT email FROM users WHERE company_id = $2))`,
        [id, me.company_id]
      );
      if (!r.rows.length) return res.json({ result: { ok: false, err: 'Nu a fost gasit' } });
      return res.json({ result: { ok: true, fuv: r.rows[0] } });
    } catch (err) {
      console.error('getFuvarlevelDetail hiba:', err);
      return res.json({ result: { ok: false, err: err.message } });
    }
  };

// Menetlevél szerkesztése (Admin/Manager, cégre szűrve). A derivált mezőket
// (total_km, total_alim, motorina_folosit, consum_100) szerveroldalon számoljuk.
// A menetlevél kiadás-sorainak kategóriája fehérlistázva (közös szabály a
// sofőr-beküldéssel: ismeretlen érték → `altele`, nem dobjuk el a sort).
function _normAchizitii(list) {
  if (!Array.isArray(list)) return [];
  return list.map(a => Object.assign({}, a, { categorie: normalizeCategory(a && a.categorie) }));
}

handlers.fuvarlevelUpdate = async function (req, res, args) {
    try {
      if (!req.session.user) return res.json({ result: { ok: false, err: 'Nu sunteti autentificat' } });
      const me = req.session.user;
      if (!['Admin', 'Manager'].includes(me.pozicio)) return res.json({ result: { ok: false, err: 'Acces interzis' } });
      const id = Array.isArray(args) ? args[0] : null;
      const d = (Array.isArray(args) ? args[1] : null) || {};
      if (!id) return res.json({ result: { ok: false, err: 'Identificator lipsa' } });

      // Jogosultság + létezés: csak saját cég menetlevele.
      const own = await pool.query(
        `SELECT id FROM fuvarlevelek WHERE id = $1 AND (company_id = $2 OR email_sofer IN (SELECT email FROM users WHERE company_id = $2))`,
        [id, me.company_id]
      );
      if (!own.rows.length) return res.json({ result: { ok: false, err: 'Nu a fost gasit / acces interzis' } });

      // Valutás bonok → RON a tétel dátumára érvényes BNR árfolyamon (lib/itemCurrency).
      const alimentari = await itemCurrency.convertItems(Array.isArray(d.alimentari) ? d.alimentari : [], 'suma');
      const achizitii  = await itemCurrency.convertItems(_normAchizitii(Array.isArray(d.achizitii) ? d.achizitii : []), 'pret');
      const puncte     = Array.isArray(d.puncte)      ? d.puncte      : [];

      const kmInc = Number(d.km_inceput || 0);
      const kmSf  = Number(d.km_sfarsit || 0);
      const totalKm = Math.max(0, kmSf - kmInc);
      // AdBlue KÜLÖN (nem dízel) — közös `lib/waybillTotals.js`.
      let totalAlim = 0, totalAdblue = 0;
      const cantInc = Number(d.cant_inceput || 0);
      const cantSf  = Number(d.cant_sfarsit || 0);
      let motorinaFolosit = 0, consum100 = 0;
      ({ totalAlim, totalAdblue, motorinaFolosit, consum100 } =
        computeFuelTotals(alimentari, cantInc, cantSf, totalKm));

      // Dátum + fuvar ID-k (Admin/Manager szerkesztheti). Üres/hiányzó → a
      // meglévő érték marad (COALESCE); érvénytelen dátum → szintén marad.
      let dataCompletare = null;
      if (d.data_completare) { const dt = new Date(d.data_completare); if (!isNaN(dt.getTime())) dataCompletare = dt; }
      const orderIds = Array.isArray(d.order_ids)
        ? d.order_ids.map(x => String(x).trim()).filter(Boolean)
        : null;
      // Kezdő/végző dátum óra NÉLKÜL (YYYY-MM-DD). UTC-éjfélként tároljuk,
      // hogy a kiválasztott nap ne csússzon át időzóna miatt. Üres/érvénytelen
      // → a meglévő érték marad (COALESCE).
      const parseDateOnly = (v) => {
        if (!v) return null;
        const m = /^\d{4}-\d{2}-\d{2}$/.test(String(v).trim());
        const dt = new Date(m ? (String(v).trim() + 'T00:00:00Z') : v);
        return isNaN(dt.getTime()) ? null : dt;
      };
      const indulasDt = parseDateOnly(d.indulas_date);
      const erkezesDt = parseDateOnly(d.erkezes_date);

      // Össz-bevétel (nettó EUR) — kézi menetlevélnél a bevétel forrása. Üres/
      // hiányzó → a meglévő érték marad (COALESCE), így a sofőr beküldte
      // menetlevélnél véletlenül se nullázódik.
      let totalPret = null;
      if (d.total_pret !== undefined && d.total_pret !== null && String(d.total_pret).trim() !== '') {
        const tp = parseFloat(d.total_pret);
        if (Number.isFinite(tp) && tp >= 0) totalPret = tp;
      }

      // Sofőr-hozzárendelés (statisztika-horgony): ha a kliens egy sofőrt
      // választott (email_sofer), és az a SAJÁT cég felhasználója → átkötjük a
      // menetlevelet erre a sofőrre (így az ő statisztikájába számít). Üres/
      // hiányzó/idegen → a meglévő email_sofer marad (COALESCE). Így a törölt
      // sofőrtől visszakapott menetlevél egy aktuális sofőrhöz köthető.
      let newEmailSofer = null;
      const pickedEmail = (d.email_sofer || '').toString().trim().toLowerCase();
      if (pickedEmail) {
        const ur = await pool.query(
          'SELECT email FROM users WHERE LOWER(email) = $1 AND company_id = $2 LIMIT 1',
          [pickedEmail, me.company_id]);
        if (ur.rows.length) newEmailSofer = ur.rows[0].email;
      }

      await pool.query(
        `UPDATE fuvarlevelek SET
           email_sofer = COALESCE($26, email_sofer),
           nume_sofer = $2, numar_camion = $3, numar_remorca = $4, numar_fisa = $5,
           km_inceput = $6, km_sfarsit = $7, total_km = $8,
           diurna_externa = $9, diurna_interna = $10,
           cant_inceput = $11, cant_sfarsit = $12, motorina_folosit = $13, total_alim = $14, consum_100 = $15,
           total_adblue = $16,
           alte_mentiuni = $17, alimentari = $18, achizitii = $19, puncte = $20,
           data_completare = COALESCE($21::timestamp, data_completare),
           order_ids = COALESCE($22::jsonb, order_ids),
           indulas_dt = COALESCE($23::timestamptz, indulas_dt),
           erkezes_dt = COALESCE($24::timestamptz, erkezes_dt),
           total_pret = COALESCE($25::numeric, total_pret)
         WHERE id = $1`,
        [
          id,
          d.nume_sofer || null, d.numar_camion || null, d.numar_remorca || null, d.numar_fisa || null,
          kmInc, kmSf, totalKm,
          parseInt(d.diurna_externa || 0), parseInt(d.diurna_interna || 0),
          cantInc, cantSf, motorinaFolosit, totalAlim, consum100,
          totalAdblue,
          d.alte_mentiuni || null,
          JSON.stringify(alimentari), JSON.stringify(_normAchizitii(achizitii)), JSON.stringify(puncte),
          dataCompletare,
          orderIds === null ? null : JSON.stringify(orderIds),
          indulasDt,
          erkezesDt,
          totalPret,
          newEmailSofer   // $26 — új sofőr-horgony (validált cég-user) vagy NULL (marad a régi)
        ]
      );
      require('../lib/waybillDocCheck').touch(me.company_id, { waybillId: id });
      return res.json({ result: { ok: true, total_km: totalKm, consum_100: consum100 } });
    } catch (err) {
      console.error('fuvarlevelUpdate hiba:', err);
      return res.json({ result: { ok: false, err: err.message } });
    }
  };

// Menetlevél VÉGLEGES törlése (Admin/Manager, cégre szűrve).
// A menetlevél sor eltűnik a statisztikából + a listából. Ha egy érintett
// fuvar (order_ids-ban) egyetlen menetlevélen sem szerepel többé (a cégen
// belül), a fuvar stopjainak `waybilled_at`-jét visszaállítjuk NULL-ra —
// így a fuvar újra megjelenik a sofőr menetlevél-pickerében (PR #308
// "waybill_visible" logikája). A stop `done_at` (a sofőr által rögzített
// tényleges idő) érintetlen marad; a `orders.status` sem módosul (állapot-
// gép a sofőr milestone-alapján). A POD-fotók (`documents`, `order_id`-hez
// kötve) NEM törlődnek. Audit-naplózott, best-effort.
handlers.fuvarlevelDelete = async function (req, res, args) {
    try {
      if (!req.session.user) return res.json({ result: { ok: false, err: 'Nu sunteti autentificat' } });
      const me = req.session.user;
      if (!['Admin', 'Manager'].includes(me.pozicio)) return res.json({ result: { ok: false, err: 'Acces interzis' } });
      const cid = me.company_id;
      const id = Array.isArray(args) ? args[0] : args;
      if (!id) return res.json({ result: { ok: false, err: 'Identificator lipsa' } });

      // Jogosultság + létezés: csak saját cég menetlevele. A `order_ids`-t
      // KELL, mert a törlés utáni cascade ebből dolgozik.
      const own = await pool.query(
        `SELECT id, numar_fisa, email_sofer, order_ids
           FROM fuvarlevelek
          WHERE id = $1 AND (company_id = $2 OR email_sofer IN (SELECT email FROM users WHERE company_id = $2))`,
        [id, cid]
      );
      if (!own.rows.length) return res.json({ result: { ok: false, err: 'Nu a fost gasit / acces interzis' } });
      const row = own.rows[0];
      const orderIds = Array.isArray(row.order_ids) ? row.order_ids.map(x => String(x)).filter(Boolean) : [];

      // 0) A CSAK ehhez a menetlevélhez (fuvar nélkül) csatolt dokumentumok törlése;
      //    a fuvarhoz is kötött dokumentum a fuvarnál marad (waybill_id → NULL az FK-n).
      try {
        await pool.query(
          'DELETE FROM order_documents WHERE waybill_id = $1 AND order_id IS NULL AND company_id = $2', [id, cid]);
      } catch (e) { console.error('menetlevél-dokumentum törlés hiba (folytatjuk):', e.message); }

      // 1) Menetlevél sor törlése (a fő művelet).
      const del = await pool.query(
        `DELETE FROM fuvarlevelek
          WHERE id = $1 AND (company_id = $2 OR email_sofer IN (SELECT email FROM users WHERE company_id = $2))`,
        [id, cid]
      );
      if (!del.rowCount) return res.json({ result: { ok: false, err: 'Nu a fost gasit' } });

      // 2) Cascade: az érintett fuvarok közül azokat, amiket EGYETLEN másik
      //    menetlevél sem tartalmaz a cégen belül → a stopjaik `waybilled_at`
      //    NULL-ra állítása. Így a fuvar újra megjelenik a sofőr menetlevél-
      //    pickerében. Best-effort — a fő törlést nem buktathatja.
      let stopsReset = 0;
      const releasedOrders = [];
      try {
        for (const oid of orderIds) {
          const other = await pool.query(
            `SELECT 1
               FROM fuvarlevelek
              WHERE (company_id = $1 OR email_sofer IN (SELECT email FROM users WHERE company_id = $1))
                AND order_ids @> to_jsonb($2::text)
              LIMIT 1`,
            [cid, oid]
          );
          if (other.rows.length) continue; // másik menetlevélen szerepel → hagyjuk
          const s = await pool.query(
            `UPDATE order_stops
                SET waybilled_at = NULL,
                    updated_at   = NOW()
              WHERE order_id = $1 AND company_id = $2
                AND waybilled_at IS NOT NULL`,
            [oid, cid]
          );
          if (s.rowCount) {
            stopsReset += s.rowCount;
            releasedOrders.push(oid);
          }
        }
      } catch (cErr) {
        console.error('fuvarlevelDelete cascade (order_stops) hiba (a fő törlés sikeres):', cErr.message);
      }

      try {
        await audit.fromReq(req, 'waybill.delete', 'fuvarlevel', id, {
          numar_fisa: row.numar_fisa,
          email_sofer: row.email_sofer,
          order_ids: orderIds,
          released_orders: releasedOrders,
          stops_reset: stopsReset,
        });
      } catch (_) {}

      return res.json({ result: { ok: true, id, stops_reset: stopsReset, released_orders: releasedOrders } });
    } catch (err) {
      console.error('fuvarlevelDelete hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

// Menetlevél KÉZI létrehozása (Admin/Manager). Pont úgy viselkedik, mint egy
// beküldött menetlevél szerkesztése: a derivált mezőket szerveroldalon
// számoljuk, és a sor a statisztikába is ugyanúgy beleszámít (a tenant-kötés
// az email_sofer → users.company_id joinon át). A sofőr kiválasztható a cég
// belső sofőrjei közül (email-mel) VAGY szabadon beírható egy név — utóbbinál
// a tenant-horgony a létrehozó (Admin/Manager) e-mailje. Új össz-bevétel mező
// (total_pret, nettó EUR), mert ez nem egy kiírt fuvarból születik.
handlers.fuvarlevelCreate = async function (req, res, args) {
    try {
      if (!req.session.user) return res.json({ result: { ok: false, err: 'Nu sunteti autentificat' } });
      const me = req.session.user;
      if (!['Admin', 'Manager'].includes(me.pozicio)) return res.json({ result: { ok: false, err: 'Acces interzis' } });
      const cid = me.company_id;
      if (!cid) return res.json({ result: { ok: false, err: 'Companie lipsa' } });
      const d = (Array.isArray(args) ? args[0] : args) || {};

      const numeSofer = (d.nume_sofer || '').toString().trim();
      if (!numeSofer) return res.json({ result: { ok: false, err: 'Numele soferului este obligatoriu' } });

      // Tenant-horgony (email_sofer): ha a kliens kiválasztott sofőrt (email),
      // ellenőrizzük, hogy a SAJÁT cég felhasználója-e; ha nem (vagy szabadon
      // beírt név), a létrehozó e-mailjét használjuk → a sor a cégen belül marad.
      let emailSofer = me.email;
      const pickedEmail = (d.email_sofer || '').toString().trim().toLowerCase();
      if (pickedEmail) {
        const ur = await pool.query(
          'SELECT email FROM users WHERE LOWER(email) = $1 AND company_id = $2 LIMIT 1',
          [pickedEmail, cid]
        );
        if (ur.rows.length) emailSofer = ur.rows[0].email;
      }

      const id = genDocId('FUV');
      const fileName = `Menetlevel_${numeSofer.replace(/\s+/g, '_')}_${id.slice(4)}.pdf`;
      const year = new Date().getFullYear();

      // Automatikus, cégenkénti sorszám (MT-YYYY-XXXX) — mint a sofőr-beküldésnél.
      // Ha a kliens kézzel adott sorszámot (numar_fisa), azt tartjuk meg.
      let autoDocNumber = (d.numar_fisa || '').toString().trim() || null;
      if (!autoDocNumber) {
        try {
          const seqR = await pool.query(
            `INSERT INTO document_series (company_id,doc_type,prefix,year,current_seq) VALUES ($1,'MT','MT',$2,1)
             ON CONFLICT (company_id,doc_type,year) DO UPDATE SET current_seq=document_series.current_seq+1, updated_at=NOW()
             RETURNING prefix, current_seq`, [cid, year]
          );
          autoDocNumber = seqR.rows[0] ? `${seqR.rows[0].prefix}-${year}-${String(seqR.rows[0].current_seq).padStart(4, '0')}` : null;
        } catch (seqErr) {
          console.error('document_series sorszám hiba (a mentés folytatódik):', seqErr.message);
        }
      }

      // Valutás bonok → RON a tétel dátumára érvényes BNR árfolyamon (lib/itemCurrency).
      const alimentari = await itemCurrency.convertItems(Array.isArray(d.alimentari) ? d.alimentari : [], 'suma');
      const achizitii  = await itemCurrency.convertItems(_normAchizitii(Array.isArray(d.achizitii) ? d.achizitii : []), 'pret');
      const puncte     = Array.isArray(d.puncte)      ? d.puncte      : [];

      const kmInc = Number(d.km_inceput || 0);
      const kmSf  = Number(d.km_sfarsit || 0);
      const totalKm = Math.max(0, kmSf - kmInc);
      // AdBlue KÜLÖN (nem dízel) — közös `lib/waybillTotals.js`.
      let totalAlim = 0, totalAdblue = 0;
      const cantInc = Number(d.cant_inceput || 0);
      const cantSf  = Number(d.cant_sfarsit || 0);
      let motorinaFolosit = 0, consum100 = 0;
      ({ totalAlim, totalAdblue, motorinaFolosit, consum100 } =
        computeFuelTotals(alimentari, cantInc, cantSf, totalKm));

      // Dátum (data_completare) — megadható; hiányában NOW() (tábla-alapérték).
      let dataCompletare = null;
      if (d.data_completare) { const dt = new Date(d.data_completare); if (!isNaN(dt.getTime())) dataCompletare = dt; }

      const parseDateOnly = (v) => {
        if (!v) return null;
        const m = /^\d{4}-\d{2}-\d{2}$/.test(String(v).trim());
        const dt = new Date(m ? (String(v).trim() + 'T00:00:00Z') : v);
        return isNaN(dt.getTime()) ? null : dt;
      };
      const indulasDt = parseDateOnly(d.indulas_date);
      const erkezesDt = parseDateOnly(d.erkezes_date);

      // Diurna: ha az adminban beírt diurna-napok jöttek, azt használjuk (kézi
      // felülbírálás); egyébként ugyanaz a szabály, mint a sofőr-beküldésnél —
      // az indulás/érkezés ablak + a kiválasztott sofőr GPS-alapú
      // határátlépései (`border_crossings`). Így a manuális menetlevél sem
      // számol vakon INTERN napokat, ha a sofőr valójában külföldön volt.
      let diurnaExt = parseInt(d.diurna_externa || 0) || 0;
      let diurnaInt = parseInt(d.diurna_interna || 0) || 0;
      let hataratok = [];
      if (!diurnaExt && !diurnaInt && (indulasDt || erkezesDt)) {
        try {
          const dc = await waybillDiurna.computeWaybillDiurna(pool, {
            email: emailSofer || null, dep: roTime.wallFromDb(d.indulas_date), arr: roTime.wallFromDb(d.erkezes_date),
            companyId: cid, plate: d.numar_camion || null, puncte,
          });
          hataratok = dc.inWindow;
          diurnaExt = dc.externDays || 0;
          diurnaInt = dc.internDays || 0;
        } catch (_) { /* best-effort */ }
      }

      const orderIds = Array.isArray(d.order_ids)
        ? d.order_ids.map(x => String(x).trim()).filter(Boolean) : [];

      let totalPret = 0;
      if (d.total_pret !== undefined && d.total_pret !== null && String(d.total_pret).trim() !== '') {
        const tp = parseFloat(d.total_pret);
        if (Number.isFinite(tp) && tp >= 0) totalPret = tp;
      }

      await pool.query(
        `INSERT INTO fuvarlevelek (
          id, file_name, email_sofer, nume_sofer,
          numar_camion, numar_remorca, numar_fisa,
          km_inceput, km_sfarsit, total_km,
          diurna_externa, diurna_interna,
          cant_inceput, cant_sfarsit, motorina_folosit, total_alim, total_adblue, consum_100,
          alte_mentiuni, alimentari, achizitii, puncte, order_ids,
          data_completare, indulas_dt, erkezes_dt, total_pret, company_id, hataratok
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,
          COALESCE($24::timestamp, NOW()),$25,$26,$27,$28,$29)`,
        [
          id, fileName, emailSofer, numeSofer,
          d.numar_camion || null, d.numar_remorca || null, autoDocNumber,
          kmInc, kmSf, totalKm,
          diurnaExt, diurnaInt,
          cantInc, cantSf, motorinaFolosit, totalAlim, totalAdblue, consum100,
          d.alte_mentiuni || null,
          JSON.stringify(alimentari), JSON.stringify(_normAchizitii(achizitii)), JSON.stringify(puncte),
          JSON.stringify(orderIds),
          dataCompletare, indulasDt, erkezesDt, totalPret,
          cid,  // company_id horgony — túléli a sofőr törlését
          JSON.stringify(hataratok)   // a GPS-ből származó átlépés-napló (lehet üres)
        ]
      );
      require('../lib/waybillDocCheck').touch(cid, { waybillId: id });
      return res.json({ result: { ok: true, id, docNumber: autoDocNumber, total_km: totalKm, consum_100: consum100 } });
    } catch (err) {
      console.error('fuvarlevelCreate hiba:', err);
      return res.json({ result: { ok: false, err: err.message } });
    }
  };

// Menetlevél-szerkesztő mező-javaslatok (Admin/Manager): a cég eddigi
// menetleveleibe ugyanabba a mezőbe már beírt, NEM üres, egyedi értékek —
// a kliens ebből kínál autocomplete-et gépelés közben. Csak olvasás, a cég
// sofőrjeinek menetleveleire szűrve (company_id-n keresztül).
handlers.getFuvarlevelFieldSuggestions = async function (req, res, args) {
    try {
      if (!req.session.user) return res.json({ result: {} });
      const me = req.session.user;
      // A sofőr is kap javaslatot (a menetlevél helyszín-mezőihez): ő gépel
      // a legrosszabb körülmények közt, vezetés után, egy kézzel. Az adat
      // ugyanaz a `company_id`-szűrt halmaz, mint az Admin/Managernél —
      // saját cégen belüli, korábban MÁR beírt értékek, nincs új kitettség.
      if (!['Admin', 'Manager', 'Sofer'].includes(me.pozicio)) return res.json({ result: {} });
      const cid = me.company_id;
      if (!cid) return res.json({ result: {} });
      const sofors = await pool.query('SELECT email FROM users WHERE company_id = $1', [cid]);
      const emails = sofors.rows.map(u => u.email);
      if (!emails.length) return res.json({ result: {} });

      // Top-szintű szöveges mezők (egyedi, nem üres) — egy lekérdezésben.
      const topR = await pool.query(
        `SELECT
           array_agg(DISTINCT nume_sofer)    FILTER (WHERE COALESCE(TRIM(nume_sofer),'')    <> '') AS nume_sofer,
           array_agg(DISTINCT numar_camion)  FILTER (WHERE COALESCE(TRIM(numar_camion),'')  <> '') AS numar_camion,
           array_agg(DISTINCT numar_remorca) FILTER (WHERE COALESCE(TRIM(numar_remorca),'') <> '') AS numar_remorca,
           array_agg(DISTINCT alte_mentiuni) FILTER (WHERE COALESCE(TRIM(alte_mentiuni),'') <> '') AS alte_mentiuni
         FROM fuvarlevelek WHERE email_sofer = ANY($1)`,
        [emails]
      );
      // Beágyazott JSONB tömbök kulcsai (puncte / alimentari / achizitii).
      const pctR = await pool.query(
        `SELECT
           array_agg(DISTINCT TRIM(e->>'tip')) FILTER (WHERE COALESCE(TRIM(e->>'tip'),'') <> '') AS tip,
           array_agg(DISTINCT TRIM(e->>'loc')) FILTER (WHERE COALESCE(TRIM(e->>'loc'),'') <> '') AS loc
         FROM fuvarlevelek f, jsonb_array_elements(f.puncte) e
         WHERE f.email_sofer = ANY($1)`,
        [emails]
      );
      const alimR = await pool.query(
        `SELECT
           array_agg(DISTINCT TRIM(e->>'loc'))   FILTER (WHERE COALESCE(TRIM(e->>'loc'),'')   <> '') AS loc,
           array_agg(DISTINCT TRIM(e->>'tip'))   FILTER (WHERE COALESCE(TRIM(e->>'tip'),'')   <> '') AS tip,
           array_agg(DISTINCT TRIM(e->>'plata')) FILTER (WHERE COALESCE(TRIM(e->>'plata'),'') <> '') AS plata
         FROM fuvarlevelek f, jsonb_array_elements(f.alimentari) e
         WHERE f.email_sofer = ANY($1)`,
        [emails]
      );
      const achR = await pool.query(
        `SELECT
           array_agg(DISTINCT TRIM(e->>'loc'))    FILTER (WHERE COALESCE(TRIM(e->>'loc'),'')    <> '') AS loc,
           array_agg(DISTINCT TRIM(e->>'produs')) FILTER (WHERE COALESCE(TRIM(e->>'produs'),'') <> '') AS produs,
           array_agg(DISTINCT TRIM(e->>'plata'))  FILTER (WHERE COALESCE(TRIM(e->>'plata'),'')  <> '') AS plata
         FROM fuvarlevelek f, jsonb_array_elements(f.achizitii) e
         WHERE f.email_sofer = ANY($1)`,
        [emails]
      );

      const t = topR.rows[0] || {}, p = pctR.rows[0] || {}, a = alimR.rows[0] || {}, c = achR.rows[0] || {};
      // Mezőnként legfeljebb 300 javaslat (rendezve), üres tömb ha nincs.
      const cap = (arr) => (Array.isArray(arr) ? arr.filter(Boolean).sort((x, y) => String(x).localeCompare(String(y))).slice(0, 300) : []);
      return res.json({ result: {
        nume_sofer:    cap(t.nume_sofer),
        numar_camion:  cap(t.numar_camion),
        numar_remorca: cap(t.numar_remorca),
        alte_mentiuni: cap(t.alte_mentiuni),
        punct_tip:     cap(p.tip),
        punct_loc:     cap(p.loc),
        alim_loc:      cap(a.loc),
        alim_tip:      cap(a.tip),
        alim_plata:    cap(a.plata),
        ach_loc:       cap(c.loc),
        ach_produs:    cap(c.produs),
        ach_plata:     cap(c.plata)
      } });
    } catch (err) {
      console.error('getFuvarlevelFieldSuggestions hiba:', err);
      return res.json({ result: {} });
    }
  };

handlers.getDriverDocs = async function (req, res, args) {
    try {
      if (!req.session.user) return res.json({ result: [] });
      const cid = req.session.user.company_id;
      const isAdmin = ['Admin', 'Manager'].includes(req.session.user.pozicio);
      const r = isAdmin
        ? await pool.query('SELECT d.id, d.email_sofer, d.nume_sofer, d.tip, d.file_name, d.order_id, d.created_at FROM documents d WHERE d.company_id = $1 OR d.email_sofer IN (SELECT email FROM users WHERE company_id = $1) ORDER BY d.created_at DESC LIMIT 200', [cid])
        : await pool.query('SELECT id, email_sofer, nume_sofer, tip, file_name, order_id, created_at FROM documents WHERE email_sofer = $1 ORDER BY created_at DESC LIMIT 200', [req.session.user.email]);
      return res.json({ result: r.rows });
    } catch (err) {
      console.error('getDriverDocs hiba:', err);
      return res.json({ result: [] });
    }
  };

// ─── Határátlépés-napló ────────────────────────────────────────────────
// A lista MINDIG az esemény időpontja szerint rendezett (a módosított
// időpont is ide számít, mert a módosítás a `created_at`-et írja át — az
// eredeti a `orig_created_at`-ben marad). Sofőrönként jelöljük, ha két
// egymást követő átlépés azonos irányú (`seq_warn`): ilyenkor valószínűleg
// lemaradt vagy félrenyomott egy rögzítés, ami a diurnát is elrontja.
const BC_COLS = `bc.id, bc.email_sofer, bc.nume_sofer, bc.tip, bc.tara, bc.locatie,
                 bc.gps_lat, bc.gps_lng, bc.created_at,
                 to_jsonb(bc) ->> 'orig_created_at' AS orig_created_at,
                 to_jsonb(bc) ->> 'orig_tip' AS orig_tip,
                 to_jsonb(bc) ->> 'edited_at' AS edited_at,
                 to_jsonb(bc) ->> 'edited_by' AS edited_by,
                 to_jsonb(bc) ->> 'added_by' AS added_by,
                 to_jsonb(bc) ->> 'source' AS source,
                 to_jsonb(bc) ->> 'rendszam' AS rendszam,
                 COALESCE((to_jsonb(bc) ->> 'edit_count')::int, 0) AS edit_count`;
// Az elvetett (iroda által ignorált) automata sorok sehol nem látszanak.
const BC_NOT_IGNORED = `COALESCE((to_jsonb(bc) ->> 'ignored')::boolean, false) = false`;
// A to_jsonb a zóna nélküli TIMESTAMP-et zóna nélkül adja ("2026-03-02T10:00:00"),
// amit a böngésző HELYI időnek venne. A tárolt érték UTC — jelöljük.
function _utcIso(v) {
  if (!v) return v;
  if (v instanceof Date) return v.toISOString();
  const s = String(v);
  return /[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : s.replace(' ', 'T') + 'Z';
}
const ADMIN_EDIT_DAYS = 400;    // admin/manager (menetlevél-utólagos javítás)

function _markSequence(rows) {
  // rows: időrendben CSÖKKENŐ (legújabb elöl) — sofőrönként a NÖVEKVŐ sorrendben vizsgáljuk
  const byDriver = {};
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i];
    const k = String(r.email_sofer || '').toLowerCase();
    const prev = byDriver[k];
    r.seq_warn = !!(prev && prev === r.tip);
    byDriver[k] = r.tip;
  }
  return rows;
}

handlers.getBorderLogs = async function (req, res, args) {
    try {
      if (!req.session.user) return res.json({ result: [] });
      const cid = req.session.user.company_id;
      const isAdmin = ['Admin', 'Manager'].includes(req.session.user.pozicio);
      const r = isAdmin
        ? await pool.query(`SELECT ${BC_COLS} FROM border_crossings bc LEFT JOIN users u ON LOWER(u.email) = LOWER(bc.email_sofer)
             WHERE COALESCE((to_jsonb(bc) ->> 'company_id')::int, u.company_id) = $1 AND ${BC_NOT_IGNORED}
             ORDER BY bc.created_at DESC, bc.id DESC LIMIT 200`, [cid])
        : await pool.query(`SELECT ${BC_COLS} FROM border_crossings bc WHERE LOWER(bc.email_sofer) = LOWER($1) AND ${BC_NOT_IGNORED} ORDER BY bc.created_at DESC, bc.id DESC LIMIT 200`, [req.session.user.email]);
      for (const row of r.rows) row.orig_created_at = _utcIso(row.orig_created_at);
      const rows = _markSequence(r.rows);
      for (const row of rows) row.can_edit = isAdmin;   // a sofőr nem módosíthat
      return res.json({ result: rows });
    } catch (err) {
      console.error('getBorderLogs hiba:', err);
      return res.json({ result: [] });
    }
  };

// A sofőr menetleveleinek diurnája egy átlépés-módosítás után. Csak azokat
// a menetleveleket számolja újra, amelyeknek a TÁROLT diurnája megegyezik a
// módosítás ELŐTTI átlépésekből számolttal — vagyis amit senki nem írt át
// kézzel. Így egy admin által szándékosan felülírt napidíj nem vész el.
async function _waybillsForRecalc(email, sinceDate) {
  const r = await pool.query(
    `SELECT id, email_sofer, indulas_dt, erkezes_dt, diurna_externa, diurna_interna, company_id, numar_camion, puncte
       FROM fuvarlevelek
      WHERE LOWER(email_sofer) = LOWER($1)
        AND indulas_dt IS NOT NULL AND erkezes_dt IS NOT NULL
        AND erkezes_dt >= $2
      ORDER BY indulas_dt ASC
      LIMIT 50`,
    [email, sinceDate]);
  const out = [];
  for (const w of r.rows) {
    try {
      const inp = waybillDiurna.fromRow(Object.assign({}, w, { email_sofer: email }));
      const c = await waybillDiurna.computeWaybillDiurna(pool, inp);
      if (Number(w.diurna_externa || 0) === c.externDays && Number(w.diurna_interna || 0) === c.internDays) {
        out.push({ id: w.id, inp });
      }
    } catch (_) {}
  }
  return out;
}

// A `_waybillsForRecalc`-ban (a változás ELŐTT) kiválasztott menetlevelek
// diurnáját a változás UTÁNI átlépésekből újraszámolja. Visszaad: módosított db.
async function _applyWaybillRecalc(email, recalc) {
  let updated = 0;
  for (const w of recalc || []) {
    try {
      const c = await waybillDiurna.computeWaybillDiurna(pool, w.inp);
      const tc = c;
      const u = await pool.query(
        `UPDATE fuvarlevelek SET diurna_externa = $2, diurna_interna = $3, hataratok = $4::jsonb
          WHERE id = $1 AND (diurna_externa IS DISTINCT FROM $2 OR diurna_interna IS DISTINCT FROM $3
                             OR hataratok::text IS DISTINCT FROM $4::jsonb::text)`,
        [w.id, c.externDays, c.internDays, JSON.stringify(tc.inWindow)]);
      updated += u.rowCount || 0;
    } catch (e) { console.error('diurna újraszámolás hiba:', e.message); }
  }
  return updated;
}

handlers.borderCrossingUpdate = async function (req, res, args) {
    try {
      const me = req.session.user;
      if (!me) return res.json({ result: { ok: false, err: 'Nu sunteti autentificat' } });
      // Csak az iroda (Admin/Manager) módosíthat — a sofőr a saját
      // rögzítését NEM javíthatja (a diurna ebből számol).
      const isAdmin = ['Admin', 'Manager'].includes(me.pozicio);
      if (!isAdmin) return res.json({ result: { ok: false, err: 'Doar biroul poate modifica trecerile de frontieră' } });

      const a = (args && args[0]) || {};
      const id = parseInt(a.id, 10);
      if (!id) return res.json({ result: { ok: false, err: 'ID invalid' } });

      const cur = await pool.query(
        `SELECT bc.id, bc.email_sofer, bc.tip, bc.locatie, bc.created_at,
                COALESCE((to_jsonb(bc) ->> 'company_id')::int, u.company_id) AS company_id
           FROM border_crossings bc
           LEFT JOIN users u ON LOWER(u.email) = LOWER(bc.email_sofer)
          WHERE bc.id = $1`, [id]);
      const row = cur.rows[0];
      // Jogosultság: az admin/manager CSAK a saját cége sofőrjeiét.
      if (!row || String(row.company_id) !== String(me.company_id)) {
        return res.json({ result: { ok: false, err: 'Trecerea nu a fost găsită' } });
      }

      const editDays = ADMIN_EDIT_DAYS;
      const minT = Date.now() - editDays * 86400000;
      if (new Date(row.created_at).getTime() < minT) {
        return res.json({ result: { ok: false, err: `Trecerile mai vechi de ${editDays} zile nu mai pot fi modificate` } });
      }

      const tip = a.tip === undefined ? row.tip : a.tip;
      if (tip !== 'Intrare' && tip !== 'Iesire') return res.json({ result: { ok: false, err: 'Direcție invalidă' } });

      let at = row.created_at;
      if (a.at !== undefined && a.at !== null && a.at !== '') {
        const _atMs = roTime.toMs(a.at);
        const d = new Date(_atMs == null ? NaN : _atMs);
        if (isNaN(d.getTime())) return res.json({ result: { ok: false, err: 'Dată invalidă' } });
        if (d.getTime() > Date.now() + 2 * 60 * 1000) return res.json({ result: { ok: false, err: 'Data nu poate fi în viitor' } });
        if (d.getTime() < minT) return res.json({ result: { ok: false, err: `Data nu poate fi mai veche de ${editDays} zile` } });
        at = d;
      }
      const locatie = a.locatie === undefined ? row.locatie : (String(a.locatie || '').trim().slice(0, 255) || null);

      const oldT = new Date(row.created_at), newT = new Date(at);
      const since = new Date(Math.min(oldT.getTime(), newT.getTime()));
      since.setUTCHours(0, 0, 0, 0);
      let recalc = [];
      try { if (row.email_sofer) recalc = await _waybillsForRecalc(row.email_sofer, since); } catch (_) {}

      await pool.query(
        `UPDATE border_crossings SET
           orig_created_at = COALESCE(orig_created_at, created_at),
           orig_tip        = COALESCE(orig_tip, tip),
           tip = $2, created_at = $3::timestamptz, locatie = $4,
           edited_at = NOW(), edited_by = $5,
           edit_count = COALESCE(edit_count, 0) + 1
         WHERE id = $1`,
        [id, tip, newT.toISOString(), locatie, me.email]);

      // Az érintett (nem kézzel felülírt) menetlevelek diurnája az új sorrend szerint.
      const updated = await _applyWaybillRecalc(row.email_sofer, recalc);

      audit.fromReq(req, 'border.update', 'border_crossing', id, {
        from: { tip: row.tip, at: oldT.toISOString() },
        to: { tip, at: newT.toISOString() },
        waybills_recalc: updated,
      });
      return res.json({ result: { ok: true, waybills_recalc: updated } });
    } catch (err) {
      console.error('borderCrossingUpdate hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

// ─── Határátlépés UTÓLAGOS felvétele (iroda) ──────────────────────────
// Ha a sofőr elfelejtette megnyomni a BE/KI gombot, az Admin/Manager
// utólag rögzítheti (konzolról vagy az AI-chatből). A sor `added_by`-jal
// jelölt (nem GPS-ből jött), és ugyanúgy beszámít a diurnába; a nem kézzel
// felülírt menetlevelek diurnája újraszámolódik.
handlers.borderCrossingCreate = async function (req, res, args) {
    try {
      const me = req.session.user;
      if (!me) return res.json({ result: { ok: false, err: 'Nu sunteti autentificat' } });
      if (!['Admin', 'Manager'].includes(me.pozicio)) return res.json({ result: { ok: false, err: 'Doar biroul poate adăuga treceri de frontieră' } });
      const a = (args && args[0]) || {};
      const email = String(a.email || '').trim().toLowerCase();
      if (!email) return res.json({ result: { ok: false, err: 'Selectați șoferul' } });
      const drv = await pool.query(
        `SELECT email, nume FROM users WHERE LOWER(email) = $1 AND company_id = $2 LIMIT 1`, [email, me.company_id]);
      if (!drv.rows[0]) return res.json({ result: { ok: false, err: 'Șoferul nu a fost găsit' } });

      const tip = a.tip;
      if (tip !== 'Intrare' && tip !== 'Iesire') return res.json({ result: { ok: false, err: 'Direcție invalidă' } });
      // zóna nélküli idő = bukaresti helyi idő (lib/roTime), zónás = valós időpont
      const _atMs = roTime.toMs(a.at);
      const d = new Date(_atMs == null ? NaN : _atMs);
      if (!a.at || isNaN(d.getTime())) return res.json({ result: { ok: false, err: 'Dată invalidă' } });
      if (d.getTime() > Date.now() + 2 * 60 * 1000) return res.json({ result: { ok: false, err: 'Data nu poate fi în viitor' } });
      if (d.getTime() < Date.now() - ADMIN_EDIT_DAYS * 86400000) {
        return res.json({ result: { ok: false, err: `Data nu poate fi mai veche de ${ADMIN_EDIT_DAYS} zile` } });
      }
      const locatie = String(a.locatie || '').trim().slice(0, 255) || null;
      const tara = String(a.tara || 'RO').trim().slice(0, 50) || 'RO';

      // Duplikátum-őr: ugyanaz a sofőr, irány, ±2 perc.
      const dup = await pool.query(
        `SELECT id FROM border_crossings WHERE LOWER(email_sofer) = $1 AND tip = $2
            AND created_at BETWEEN $3::timestamptz - INTERVAL '2 minutes' AND $3::timestamptz + INTERVAL '2 minutes' LIMIT 1`,
        [email, tip, d.toISOString()]);
      if (dup.rows[0]) return res.json({ result: { ok: false, err: 'Există deja o trecere identică la această oră' } });

      const since = new Date(d.getTime()); since.setUTCHours(0, 0, 0, 0);
      let recalc = [];
      try { recalc = await _waybillsForRecalc(email, since); } catch (_) {}

      let ins;
      try {
        ins = await pool.query(
          `INSERT INTO border_crossings (email_sofer, nume_sofer, tip, tara, locatie, created_at, added_by)
           VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7) RETURNING id`,
          [drv.rows[0].email, drv.rows[0].nume || null, tip, tara, locatie, d.toISOString(), me.email]);
      } catch (e) {
        // Migráció előtt (nincs added_by oszlop) a jelölés nélkül mentünk.
        ins = await pool.query(
          `INSERT INTO border_crossings (email_sofer, nume_sofer, tip, tara, locatie, created_at)
           VALUES ($1, $2, $3, $4, $5, $6::timestamptz) RETURNING id`,
          [drv.rows[0].email, drv.rows[0].nume || null, tip, tara, locatie, d.toISOString()]);
      }
      const id = ins.rows[0].id;
      const updated = await _applyWaybillRecalc(email, recalc);
      audit.fromReq(req, 'border.create', 'border_crossing', id, { email, tip, at: d.toISOString(), waybills_recalc: updated });
      return res.json({ result: { ok: true, id, waybills_recalc: updated } });
    } catch (err) {
      console.error('borderCrossingCreate hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

// Az iroda által UTÓLAG felvett átlépés törlése (pl. chat-visszavonás). A
// sofőr GPS-szel rögzített sorai NEM törölhetők (azokat csak módosítani lehet).
handlers.borderCrossingDelete = async function (req, res, args) {
    try {
      const me = req.session.user;
      if (!me) return res.json({ result: { ok: false, err: 'Nu sunteti autentificat' } });
      if (!['Admin', 'Manager'].includes(me.pozicio)) return res.json({ result: { ok: false, err: 'Doar biroul poate șterge treceri de frontieră' } });
      const id = parseInt(((args && args[0]) || {}).id, 10);
      if (!id) return res.json({ result: { ok: false, err: 'ID invalid' } });
      const cur = await pool.query(
        `SELECT bc.id, bc.email_sofer, bc.created_at, to_jsonb(bc) ->> 'added_by' AS added_by,
                to_jsonb(bc) ->> 'source' AS source,
                COALESCE((to_jsonb(bc) ->> 'company_id')::int, u.company_id) AS company_id
           FROM border_crossings bc LEFT JOIN users u ON LOWER(u.email) = LOWER(bc.email_sofer)
          WHERE bc.id = $1`, [id]);
      const row = cur.rows[0];
      if (!row || String(row.company_id) !== String(me.company_id)) return res.json({ result: { ok: false, err: 'Trecerea nu a fost găsită' } });
      const isAuto = row.source === 'auto';
      if (!row.added_by && !isAuto) return res.json({ result: { ok: false, err: 'Trecerile înregistrate de șofer nu pot fi șterse, doar modificate' } });
      const since = new Date(row.created_at); since.setUTCHours(0, 0, 0, 0);
      let recalc = [];
      try { if (row.email_sofer) recalc = await _waybillsForRecalc(row.email_sofer, since); } catch (_) {}
      // A GPS-ből felismert sort nem töröljük, csak elvetjük — különben a
      // felismerő a következő körben visszahozná.
      if (isAuto) await pool.query(`UPDATE border_crossings SET ignored = true, edited_at = NOW(), edited_by = $2 WHERE id = $1`, [id, me.email]);
      else await pool.query(`DELETE FROM border_crossings WHERE id = $1`, [id]);
      const updated = row.email_sofer ? await _applyWaybillRecalc(row.email_sofer, recalc) : 0;
      audit.fromReq(req, isAuto ? 'border.ignore' : 'border.delete', 'border_crossing', id, { waybills_recalc: updated });
      return res.json({ result: { ok: true, waybills_recalc: updated } });
    } catch (err) {
      console.error('borderCrossingDelete hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

// ─── Menetlevél-szerkesztő: a menetlevél határátlépései (Admin/Manager) ───
// A szerkesztő az útvonal-pontok közé fésülve, állomáspontként mutatja őket.
// UGYANAZ a forrás, mint a diurna és a nyomtatvány (lib/waybillDiurna): a
// rögzített sorok (GPS-geozóna / sofőr-gomb / iroda) + a menetlevél pontjaiból
// pótolt (`inferred`) átlépés. Szerkeszteni a meglévő borderCrossing* RPC-kkel lehet.
handlers.getWaybillCrossings = async function (req, res, args) {
    try {
      const me = req.session.user;
      if (!me) return res.json({ result: { ok: false, err: 'Nu sunteti autentificat' } });
      if (!['Admin', 'Manager'].includes(me.pozicio)) return res.json({ result: { ok: false, err: 'Acces interzis' } });
      const id = String(((args && args[0]) || '')).trim();
      if (!id) return res.json({ result: { ok: false, err: 'ID invalid' } });
      const cid = me.company_id;
      const r = await pool.query(
        `SELECT f.id, f.email_sofer, f.numar_camion, f.indulas_dt, f.erkezes_dt, f.puncte,
                f.diurna_externa, f.diurna_interna
           FROM fuvarlevelek f LEFT JOIN users u ON LOWER(u.email) = LOWER(f.email_sofer)
          WHERE f.id = $1 AND COALESCE(f.company_id, u.company_id) = $2`, [id, cid]);
      const f = r.rows[0];
      if (!f) return res.json({ result: { ok: false, err: 'Foaia de parcurs nu a fost găsită' } });
      if (!f.indulas_dt || !f.erkezes_dt || !f.email_sofer) {
        return res.json({ result: { ok: true, crossings: [], ready: false } });
      }
      const c = await waybillDiurna.computeWaybillDiurna(pool, waybillDiurna.fromRow(f, cid));
      const crossings = c.inWindow.map((x) => {
        const ms = roTime.toMs(x.datetime);
        const p = ms == null ? null : roTime.roParts(ms);
        return {
          id: x.id != null ? x.id : null,
          direction: x.direction === 'IN' ? 'IN' : 'OUT',
          date: p ? p.date : '', time: p ? p.time : '',
          locatie: x.locatie || '',
          source: x.source || null,       // auto | gps | office | inferred
        };
      });
      return res.json({ result: {
        ok: true, ready: true, crossings, mode: c.mode,
        externDays: c.externDays, internDays: c.internDays,
        stored: { ext: Number(f.diurna_externa || 0), int: Number(f.diurna_interna || 0) },
      } });
    } catch (err) {
      console.error('getWaybillCrossings hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

// ─── Menetlevél diurna-előnézet (sofőr) ───────────────────────────────
// A menetlevélen NINCS kézi határátlépés-bevitel: a sofőr a főoldali két
// gombbal rögzít (GPS-szel), és a menetlevél Plecare→Sosire ablakában eső
// rögzítésekből számoljuk a diurnát. Ez a handler UGYANAZT a lekérdezést és
// UGYANAZT a `calculateDiurna` hívást használja, mint a mentés
// (`/api/fuvarlevel-save`) — így az előnézet és a mentett érték nem térhet el.
//
// Read-only. A napok száma + az átlépés-napló mindenkinek megy; az EXTERN/
// INTERN napszám (pénzügyi adat) CSAK Admin/Manager-nek — a sofőr felületén
// a diurna szándékosan nem jelenik meg (mint a menetlevél-PDF-en sem).
handlers.previewTripDiurna = async function (req, res, args) {
    try {
      if (!req.session.user) return res.json({ result: { ok: false, err: 'Nu sunteti autentificat' } });
      const a = (args && args[0]) || {};
      const indulasDt = a.indulasDt || null;
      const erkezesDt = a.erkezesDt || null;
      if (!indulasDt || !erkezesDt) {
        return res.json({ result: { ok: true, ready: false, crossings: [], days: 0 } });
      }
      // a sofőr útvonal-pontjai (a hiányzó ki-/belépés pótlásához), legfeljebb 80
      const puncte = Array.isArray(a.puncte) ? a.puncte.slice(0, 80).filter((p) => p && typeof p === 'object')
        .map((p) => ({ tip: String(p.tip || '').slice(0, 30), loc: String(p.loc || '').slice(0, 255),
                       data: String(p.data || '').slice(0, 10), time: String(p.time || '').slice(0, 5),
                       stopId: p.stopId != null ? String(p.stopId).slice(0, 20) : undefined })) : [];
      const calc = await waybillDiurna.computeWaybillDiurna(pool, {
        email: req.session.user.email, dep: roTime.wallFromDb(indulasDt), arr: roTime.wallFromDb(erkezesDt),
        companyId: req.session.user.company_id, plate: a.camion ? String(a.camion).slice(0, 20) : null, puncte,
      });
      const tc = calc;
      const out = {
        ok: true,
        ready: true,
        mode: tc.mode,                       // 'auto' = GPS-geozónából, 'manual' = sofőr-gombokból
        crossings: tc.inWindow,
        days: calc.days != null ? calc.days : (calc.externDays + calc.internDays)
      };
      if (['Admin', 'Manager'].includes(req.session.user.pozicio)) {
        out.externDays = calc.externDays;
        out.internDays = calc.internDays;
      }
      return res.json({ result: out });
    } catch (err) {
      console.error('previewTripDiurna hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

module.exports = handlers;
