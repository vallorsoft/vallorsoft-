// ============================================================
//  VallorSoft — handlers/gdpr.js
//  GDPR: adat-export (hozzáférés/hordozhatóság) + felhasználó-
//  anonimizálás (törléshez való jog). Mindkettő Admin, cégre szűrve,
//  és audit-naplózva. Az export NEM tartalmaz jelszó-hasht/TOTP-titkot.
// ============================================================
const pool = require('../db');
const audit = require('../lib/audit');

const handlers = {};

handlers.exportCompanyData = async function (req, res) {
  try {
    if (!req.session.user || req.session.user.pozicio !== 'Admin') {
      return res.json({ result: { ok: false, err: 'Acces interzis' } });
    }
    const cid = req.session.user.company_id;
    const rows = async (sql) => {
      try { return (await pool.query(sql, [cid])).rows; } catch (e) { return []; }
    };
    const companyR = await pool.query('SELECT * FROM companies WHERE id = $1', [cid]).catch(() => ({ rows: [] }));
    const data = {
      company: companyR.rows[0] || null,
      users: await rows('SELECT id, nume, email, tel, pozicio, blocked, created_at FROM users WHERE company_id = $1'),
      clients: await rows('SELECT * FROM clients WHERE company_id = $1'),
      vehicles: await rows('SELECT * FROM vehicles WHERE company_id = $1'),
      orders: await rows('SELECT * FROM orders WHERE company_id = $1'),
      // Állomások + a GPS-ből felismert tényleges hely/idő (a jármű GPS-éből származó adat → exportálandó)
      order_stops: await rows('SELECT id, order_id, kind, loc, firma, data, arrived_at, done_at, actual_address, actual_lat, actual_lng, gps_arrived_at, gps_left_at, match_status, match_score FROM order_stops WHERE company_id = $1'),
      carriers: await rows('SELECT * FROM carriers WHERE company_id = $1'),
      // Üzemanyag-hiány riasztások (a sofőr e-mailje + GPS-helyek a részletekben)
      fuel_loss_alerts: await rows('SELECT id, rendszam, day, total_l, stop_l, sudden_l, receipt_l, detail, level, driver_email, alerted_at FROM fuel_loss_alerts WHERE company_id = $1'),
      // Határátlépések (sofőr-gomb, iroda és a GPS-ből AUTOMATIKUSAN felismert sorok) —
      // időpont + koordináta a sofőrhöz kötve = személyes helyadat → exportálandó.
      border_crossings: await rows(`SELECT bc.id, bc.email_sofer, bc.nume_sofer, bc.tip, bc.tara, bc.locatie, bc.gps_lat, bc.gps_lng, bc.created_at,
                                           to_jsonb(bc) ->> 'source' AS source, to_jsonb(bc) ->> 'rendszam' AS rendszam
                                      FROM border_crossings bc LEFT JOIN users u ON LOWER(u.email) = LOWER(bc.email_sofer)
                                     WHERE COALESCE((to_jsonb(bc) ->> 'company_id')::int, u.company_id) = $1`),
      // 🛞 ETA: sofőrönként tanult vezetési stílus (a GPS-előzményből) — személyes adat.
      driver_drive_profile: await rows('SELECT driver_email, speed_factor, moving_kmh, day_drive_h, samples, updated_at FROM driver_drive_profile WHERE company_id = $1'),
      // Portál-belépők (személyes adat: e-mail/név) — jelszó-hash és invite-token KIZÁRVA.
      client_portal_users: await rows('SELECT id, client_id, email, nev, activ, last_login, created_at FROM client_users WHERE company_id = $1'),
      carrier_portal_users: await rows('SELECT id, carrier_id, email, nev, activ, last_login, created_at FROM carrier_users WHERE company_id = $1'),
      // e-CMR aláírások (személyes adat: aláíró név + IP + időbélyeg) — jogi
      // fuvar-dokumentum, megőrzés Legea 82/1991 (5 év). A rajzolt aláírás-kép
      // (*_sig data URL) méret miatt kizárva. A rows() üres tömböt ad, ha a tábla
      // még nincs (migráció előtt) — nem buktatja az exportot.
      ecmr: await rows('SELECT id, order_id, status, created_at, created_by, sender_name, sender_signed_at, sender_ip, carrier_name, carrier_signed_at, carrier_ip, consignee_name, consignee_signed_at, consignee_ip FROM order_ecmr WHERE company_id = $1'),
      // Értesítési központ — a szöveg (title/body) tartalmazhat személyes adatot.
      notifications: await rows('SELECT id, user_id, type, title, body, link_tab, read_at, created_at FROM notifications WHERE company_id = $1'),
      // Levél-napló — a címzett e-mail (to_email) SZEMÉLYES ADAT → exportálandó.
      mail_log: await rows('SELECT id, to_email, subject, type, status, provider_id, created_at FROM mail_log WHERE company_id = $1'),
      // Elküldött levelek (a cég fiókjáról) — címzett + szöveg SZEMÉLYES ADAT lehet → exportálandó.
      mail_sent: await rows('SELECT id, from_email, to_email, subject, body_text, attachments, mail_type, status, order_id, sent_by, created_at FROM mail_sent WHERE company_id = $1'),
      // AI-chat: a chat által nem értett mondatok (a felhasználó saját szövege, 30 napig).
      chat_miss_log: await rows('SELECT id, user_id, text, resolved_tool, created_at FROM chat_miss_log WHERE company_id = $1'),
      // AI-chat beszélgetés-adatbázis (a felhasználók saját szövege + a válaszok) és a belőle tanult emlékek.
      chat_conversations: await rows('SELECT id, user_id, title, summary, msg_count, created_at, updated_at FROM chat_conversations WHERE company_id = $1'),
      chat_messages: await rows('SELECT id, conversation_id, user_id, role, text, card_text, kind, noai, created_at FROM chat_messages WHERE company_id = $1 ORDER BY id'),
      chat_memories: await rows('SELECT id, user_id, text, source, hits, created_at, updated_at FROM chat_memories WHERE company_id = $1'),
    };
    audit.fromReq(req, 'gdpr.export', 'company', cid, { counts: {
      users: data.users.length, clients: data.clients.length, vehicles: data.vehicles.length, orders: data.orders.length,
      client_portal_users: data.client_portal_users.length, carrier_portal_users: data.carrier_portal_users.length,
      ecmr: data.ecmr.length, notifications: data.notifications.length, mail_log: data.mail_log.length, mail_sent: data.mail_sent.length,
      chat_conversations: data.chat_conversations.length, chat_memories: data.chat_memories.length,
    } });
    return res.json({ result: { ok: true, generated_at: new Date().toISOString(), data } });
  } catch (err) {
    console.error('exportCompanyData hiba:', err);
    return res.json({ result: { ok: false, err: 'Eroare de server' } });
  }
};

handlers.anonymizeUser = async function (req, res, args) {
  try {
    if (!req.session.user || req.session.user.pozicio !== 'Admin') {
      return res.json({ result: { ok: false, err: 'Acces interzis' } });
    }
    const uid = parseInt(args && args[0], 10);
    if (!uid) return res.json({ result: { ok: false, err: 'ID-ul utilizatorului este obligatoriu.' } });
    const cid = req.session.user.company_id;
    if (uid === req.session.user.id) {
      return res.json({ result: { ok: false, err: 'Nu te poți anonimiza pe tine însuți.' } });
    }
    // PII törlése (nume/email/tel), tiltás. Developer NEM anonimizálható.
    // A historikus üzemeltetési hivatkozások (pl. fuvar-archívum) megmaradnak.
    const r = await pool.query(
      `WITH old AS (SELECT email FROM users WHERE id = $1 AND company_id = $2)
       UPDATE users
          SET nume = '(anonimizat)', email = $3, tel = NULL, blocked = true
        WHERE id = $1 AND company_id = $2 AND COALESCE(pozicio_dev, false) = false
        RETURNING id, (SELECT email FROM old) AS old_email`,
      [uid, cid, 'deleted-' + uid + '@anonimizat.local']);
    if (!r.rowCount) {
      return res.json({ result: { ok: false, err: 'Utilizatorul nu a fost gasit sau nu poate fi anonimizat.' } });
    }
    // Szöveges fuvarkiírás tanult sofőr-becenevei (e-mailt tárolnak) — best-effort.
    const oldEmail = r.rows[0] && r.rows[0].old_email;
    if (oldEmail) {
      await pool.query(
        `DELETE FROM order_chat_memory WHERE company_id = $1 AND kind = 'driver_alias' AND LOWER(value->>'email') = LOWER($2)`,
        [cid, oldEmail]).catch(() => {});
    }
    // Határátlépések: a sor (diurna-előzmény) megmarad, de a sofőr neve/e-mailje anonimizált.
    if (oldEmail) {
      await pool.query(
        `UPDATE border_crossings SET email_sofer = $2, nume_sofer = '(anonimizat)' WHERE LOWER(email_sofer) = LOWER($1)`,
        [oldEmail, 'deleted-' + uid + '@anonimizat.local']).catch(() => {});
      await pool.query(
        `UPDATE fuel_loss_alerts SET driver_email = $2 WHERE company_id = $3 AND LOWER(driver_email) = LOWER($1)`,
        [oldEmail, 'deleted-' + uid + '@anonimizat.local', cid]).catch(() => {});
      // 🛞 ETA: a sofőr tanult vezetési profilja — törlés.
      await pool.query(`DELETE FROM driver_drive_profile WHERE company_id = $1 AND driver_email = LOWER($2)`,
        [cid, oldEmail]).catch(() => {});
    }
    // AI-chat: a felhasználó nem értett mondatai (saját szöveg) — törlés.
    await pool.query(`DELETE FROM chat_miss_log WHERE company_id = $1 AND user_id = $2`, [cid, uid]).catch(() => {});
    // AI-chat: a felhasználó beszélgetései (üzenetek CASCADE) + a személyes emlékei — törlés.
    await pool.query(`DELETE FROM chat_conversations WHERE company_id = $1 AND user_id = $2`, [cid, uid]).catch(() => {});
    await pool.query(`DELETE FROM chat_memories WHERE company_id = $1 AND user_id = $2`, [cid, uid]).catch(() => {});
    audit.fromReq(req, 'gdpr.anonymize', 'user', uid);
    return res.json({ result: { ok: true } });
  } catch (err) {
    console.error('anonymizeUser hiba:', err);
    return res.json({ result: { ok: false, err: 'Eroare de server' } });
  }
};

// ════════════════════════════════════════════════════════════
//  Adatvédelmi (GDPR) cég-beállítások + sofőr-tájékoztató visszaigazolás
// ════════════════════════════════════════════════════════════

// Admin/Manager olvashatja a cég adatvédelmi beállításait.
handlers.getGdprSettings = async function (req, res) {
  try {
    const u = req.session.user;
    if (!u || (u.pozicio !== 'Admin' && u.pozicio !== 'Manager')) {
      return res.json({ result: { ok: false, err: 'Acces interzis' } });
    }
    const r = await pool.query('SELECT privacy_notice, dpo_contact, gps_business_only, retention_note, updated_at FROM gdpr_settings WHERE company_id = $1', [u.company_id]);
    return res.json({ result: { ok: true, settings: r.rows[0] || null } });
  } catch (err) {
    console.error('getGdprSettings hiba:', err);
    return res.json({ result: { ok: false, err: 'Eroare de server' } });
  }
};

// Csak Admin mentheti a cég adatvédelmi beállításait.
handlers.saveGdprSettings = async function (req, res, args) {
  try {
    const u = req.session.user;
    if (!u || u.pozicio !== 'Admin') return res.json({ result: { ok: false, err: 'Acces interzis' } });
    const f = (args && args[0]) || {};
    const notice = f.privacy_notice ? String(f.privacy_notice).slice(0, 8000) : null;
    const dpo = f.dpo_contact ? String(f.dpo_contact).slice(0, 500) : null;
    const ret = f.retention_note ? String(f.retention_note).slice(0, 2000) : null;
    const gpsBiz = !!f.gps_business_only;
    await pool.query(
      `INSERT INTO gdpr_settings (company_id, privacy_notice, dpo_contact, gps_business_only, retention_note, updated_at)
       VALUES ($1,$2,$3,$4,$5, now())
       ON CONFLICT (company_id) DO UPDATE
         SET privacy_notice = EXCLUDED.privacy_notice, dpo_contact = EXCLUDED.dpo_contact,
             gps_business_only = EXCLUDED.gps_business_only, retention_note = EXCLUDED.retention_note,
             updated_at = now()`,
      [u.company_id, notice, dpo, gpsBiz, ret]);
    audit.fromReq(req, 'gdpr.settings_save', 'company', u.company_id, { gps_business_only: gpsBiz });
    return res.json({ result: { ok: true } });
  } catch (err) {
    console.error('saveGdprSettings hiba:', err);
    return res.json({ result: { ok: false, err: 'Eroare de server' } });
  }
};

// Bármely belépett felhasználó lekéri a saját cége adatvédelmi tájékoztatóját
// + hogy visszaigazolta-e már (a tájékoztató módosítása után újra kell).
handlers.getMyPrivacyNotice = async function (req, res) {
  try {
    const u = req.session.user;
    if (!u) return res.json({ result: { ok: false, err: 'Acces interzis' } });
    const s = await pool.query('SELECT privacy_notice, dpo_contact, gps_business_only, updated_at FROM gdpr_settings WHERE company_id = $1', [u.company_id]);
    const st = s.rows[0];
    if (!st || !st.privacy_notice) return res.json({ result: { ok: true, notice: null } });
    const c = await pool.query('SELECT acknowledged_at FROM gdpr_consents WHERE company_id = $1 AND user_id = $2 AND kind = $3', [u.company_id, u.id, 'privacy_notice']);
    const ack = c.rows[0] && new Date(c.rows[0].acknowledged_at) >= new Date(st.updated_at);
    return res.json({ result: { ok: true, notice: st.privacy_notice, dpo_contact: st.dpo_contact, gps_business_only: st.gps_business_only, acknowledged: !!ack } });
  } catch (err) {
    console.error('getMyPrivacyNotice hiba:', err);
    return res.json({ result: { ok: false, err: 'Eroare de server' } });
  }
};

// A felhasználó visszaigazolja a tájékoztató elolvasását (időbélyeg + IP, audit).
handlers.ackPrivacyNotice = async function (req, res) {
  try {
    const u = req.session.user;
    if (!u) return res.json({ result: { ok: false, err: 'Acces interzis' } });
    const rawIp = req.headers && (req.headers['x-forwarded-for'] || (req.socket && req.socket.remoteAddress));
    const ip = rawIp ? String(rawIp).split(',')[0].trim().slice(0, 64) : null;
    await pool.query(
      `INSERT INTO gdpr_consents (company_id, user_id, kind, acknowledged_at, ip)
       VALUES ($1,$2,$3, now(), $4)
       ON CONFLICT (company_id, user_id, kind) DO UPDATE SET acknowledged_at = now(), ip = EXCLUDED.ip`,
      [u.company_id, u.id, 'privacy_notice', ip]);
    audit.fromReq(req, 'gdpr.consent_ack', 'user', u.id);
    return res.json({ result: { ok: true } });
  } catch (err) {
    console.error('ackPrivacyNotice hiba:', err);
    return res.json({ result: { ok: false, err: 'Eroare de server' } });
  }
};

module.exports = handlers;
