// ============================================================
//  VallorSoft — handlers/orders.js
//  AUTO-KIVÁGOTT a régi server.js /api/execute ágaiból.
//  A handler-törzsek BÁJTRA AZONOSAK az eredetivel.
//  Hívás: handlers.<funkcioNev>(req, res, args)
// ============================================================
const { normalizeOrderCurrency } = require('../lib/orderCurrency');
const pool = require('../db');
const { genDocId } = require('../lib/ids');
const { nextFuvarNo, resolveOrderSeries } = require('../lib/orderNo');
const { getPositions, getReadingsForPlate } = require('../lib/vehiclePositions');
const audit = require('../lib/audit');
const planLimits = require('../lib/planLimits');
const { featureEnabled } = require('../lib/featureEnabled');
const { hasPerm } = require('./permissions');
const { normalizePlate } = require('../lib/plate');
const orderStops = require('../lib/orderStops');
const { normalizeUit, isValidUit, sanitizeUitPhoto } = require('../lib/uitFormat');

const handlers = {};

// ─── Sofőr↔jármű auto-párosítás ──────────────────────────────
// A Belső sofőrök fülön rögzített hozzárendelés (vehicles.assigned_driver_email)
// alapján: ha a fuvaron csak a jármű VAGY csak a belső sofőr van megadva,
// a hiányzó párját kitöltjük. Csak üres mezőt töltünk, felül nem írunk;
// külsős (Extern) fuvarba nem nyúlunk. A talált párt o.autoPaired jelzi.
async function autoPairDriverVehicle(cid, o) {
  try {
    const hasVeh = !!o.rendszam_camion;
    const hasDrv = !!o.email_sofer;
    if (hasVeh === hasDrv || o.sofer_type === 'Extern') return o;
    if (hasVeh) {
      const r = await pool.query(
        `SELECT u.email, u.nume FROM vehicles v
         JOIN users u ON u.company_id = v.company_id
                     AND LOWER(u.email) = LOWER(v.assigned_driver_email)
         WHERE v.company_id = $1 AND UPPER(v.rendszam) = $2 AND v.tip = 'Vontato'
           AND v.assigned_driver_email IS NOT NULL
           AND u.pozicio = 'Sofer' AND u.blocked IS NOT TRUE
         LIMIT 1`,
        [cid, String(o.rendszam_camion).toUpperCase()]);
      if (r.rows.length) {
        o.sofer_type = 'Intern';
        o.email_sofer = String(r.rows[0].email).toLowerCase();
        o.nume_sofer = o.nume_sofer || r.rows[0].nume;
        o.autoPaired = 'driver';
      }
    } else {
      const r = await pool.query(
        `SELECT rendszam FROM vehicles
         WHERE company_id = $1 AND LOWER(assigned_driver_email) = LOWER($2)
           AND tip = 'Vontato' AND activ = TRUE
         ORDER BY rendszam LIMIT 1`,
        [cid, o.email_sofer]);
      if (r.rows.length) {
        o.rendszam_camion = r.rows[0].rendszam;
        o.autoPaired = 'vehicle';
      }
    }
  } catch (e) { console.error('autoPairDriverVehicle hiba:', e); }
  return o;
}

// ─── Vontató↔pótkocsi auto-párosítás ─────────────────────────
// A vontatóhoz rendelt alapértelmezett pótkocsi (vehicles.default_trailer_id,
// a Belső sofőrök fülön állítható) rendszáma — fuvar-kiíráskor / radaros
// kiosztáskor a hiányzó pótkocsit ebből töltjük (csak ÜRES mezőbe).
// → a párosított pótkocsi rendszáma, vagy null.
async function autoPairTrailer(cid, rendszamCamion) {
  try {
    if (!rendszamCamion) return null;
    const r = await pool.query(
      `SELECT t.rendszam FROM vehicles v
       JOIN vehicles t ON t.id = v.default_trailer_id AND t.company_id = v.company_id
       WHERE v.company_id = $1 AND UPPER(v.rendszam) = $2 AND v.tip = 'Vontato'
         AND v.default_trailer_id IS NOT NULL
         AND t.tip = 'Potkocsi' AND t.activ = TRUE
       LIMIT 1`,
      [cid, String(rendszamCamion).toUpperCase()]);
    return r.rows.length ? r.rows[0].rendszam : null;
  } catch (e) { console.error('autoPairTrailer hiba:', e); return null; }
}

// Pozitív egész (cm) vagy null — a rakomány-méretekhez.
function _posIntCm(x) {
  if (x === '' || x === null || x === undefined) return null;
  const n = parseInt(x, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

// Rakomány-típus + méret validáció. Az FTL/LTL kötelező; LTL (részrakomány)
// esetén a hossz/szélesség/magasság is kötelező (FTL-nél opcionális).
// → { err } hibával, vagy { load_type, hossz_cm, szel_cm, mag_cm }.
function validateLoadTypeDims(o) {
  const load_type = ['FTL', 'LTL'].includes(o.load_type) ? o.load_type : null;
  if (!load_type) return { err: 'Selecteaza tipul de marfa (FTL incarcatura completa / LTL incarcatura partiala).' };
  const hossz_cm = _posIntCm(o.hossz_cm);
  const szel_cm = _posIntCm(o.szel_cm);
  const mag_cm = _posIntCm(o.mag_cm);
  if (load_type === 'LTL' && (!hossz_cm || !szel_cm || !mag_cm)) {
    return { err: 'La incarcatura partiala (LTL) dimensiunile (lungime/latime/inaltime cm) sunt obligatorii.' };
  }
  return { load_type, hossz_cm, szel_cm, mag_cm };
}

// Az útvonal-előnézet metaadatának tisztítása (orders.route_geo). A
// köztespontok CSAK a km-számításhoz/előnézethez vannak — NEM megállók.
// A nagy polyline-t NEM tároljuk (újraszámolható a waypointokból).
function sanitizeRouteGeo(rg) {
  if (!rg || typeof rg !== 'object') return null;
  let wps = Array.isArray(rg.waypoints) ? rg.waypoints : [];
  wps = wps.slice(0, 25).map((w) => ({
    type: ['loading', 'unloading', 'waypoint'].includes(w && w.type) ? w.type : 'waypoint',
    address: (w && w.address != null) ? String(w.address).slice(0, 200) : null,
    lat: (w && w.lat != null && Number.isFinite(Number(w.lat))) ? Number(w.lat) : null,
    lng: (w && w.lng != null && Number.isFinite(Number(w.lng))) ? Number(w.lng) : null,
  })).filter((w) => w.address || (w.lat != null && w.lng != null));
  if (wps.length < 2) return null;
  const km = (rg.km != null && Number.isFinite(Number(rg.km))) ? Math.round(Number(rg.km)) : null;
  const dur = (rg.durationSeconds != null && Number.isFinite(Number(rg.durationSeconds))) ? Math.round(Number(rg.durationSeconds)) : null;
  const out = { waypoints: wps, km, durationSeconds: dur };
  // szakaszok rakott / üres jelzéssel (a lerakó → következő felrakó üres km is a fuvar km-je)
  if (Array.isArray(rg.legs)) {
    out.legs = rg.legs.slice(0, 30).map((l) => ({
      from: l && (l.from || l.fromLabel) != null ? String(l.from || l.fromLabel).slice(0, 120) : null,
      to: l && (l.to || l.toLabel) != null ? String(l.to || l.toLabel).slice(0, 120) : null,
      km: (l && Number.isFinite(Number(l.km))) ? Math.round(Number(l.km) * 10) / 10 : null,
      empty: !!(l && l.empty),
    }));
    const sp = require('../lib/routeChain').splitKm(out.legs);
    out.loaded_km = sp.loaded_km; out.empty_km = sp.empty_km;
  }
  return out;
}

// A radar a részrakomány-súly ellenőrzéséhez: egy standard/mega ponyvás
// pótkocsi tipikus rakható tömege (kg). A vontató–pótkocsi össztömeg-
// korlát NEM jármű-szintű mező; ez a gyakorlati felső határ a riasztáshoz.
const MAX_PARTIAL_PAYLOAD_KG = 24000;

handlers.getOrderById = async function (req, res, args) {
    try {
      if (!req.session.user || !['Admin','Manager'].includes(req.session.user.pozicio))
        return res.json({ result: null, legs: [] });
      const id = String(args[0] || '').trim();
      const cid = req.session.user.company_id;
      const or = await pool.query(
        'SELECT * FROM orders WHERE id = $1 AND company_id = $2',
        [id, cid]
      );
      const order = or.rows[0] || null;
      let legs = [];
      let stops = [];
      if (order) {
        const lr = await pool.query(
          'SELECT * FROM order_legs WHERE order_id = $1 ORDER BY leg_number',
          [id]
        );
        legs = lr.rows;
        const sr = await pool.query(
          `SELECT id, kind, stop_index, seq_index, loc, firma, data, ref,
                  arrived_at, done_at, waybilled_at
             FROM order_stops
            WHERE order_id = $1 AND company_id = $2
            ORDER BY COALESCE(seq_index, 999999) ASC,
                     (kind = 'pickup') DESC,
                     stop_index ASC`,
          [id, cid]
        );
        stops = sr.rows;
      }
      return res.json({ result: order, legs, stops });
    } catch (err) {
      console.error('getOrderById hiba:', err);
      return res.json({ result: null, legs: [] });
    }
  };

handlers.comList = async function (req, res, args) {
    try {
      if (!req.session.user) return res.json({ result: [] });
      const me = req.session.user;
      const cid = me.company_id;
      // Kozos subquery: order_legs aggregacio (szakaszok szama + reszletek).
      // LATERAL: csak az adott fuvar labait aggregalja (hasznalja az
      // idx_order_legs_order indexet) — a korabbi valtozat a TELJES
      // order_legs tablat aggregalta minden hivasnal.
      const legsSubquery = `
        LEFT JOIN LATERAL (
          SELECT COUNT(*)::int AS leg_count,
                 JSON_AGG(
                   JSON_BUILD_OBJECT(
                     'leg_number',    l.leg_number,
                     'sofer',         COALESCE(l.nume_sofer, l.email_sofer, l.firma_extern, '—'),
                     'rendszam',      COALESCE(l.rendszam_camion, ''),
                     'loc_preluare',  COALESCE(l.loc_preluare, '')
                   ) ORDER BY l.leg_number
                 ) AS legs_json
          FROM order_legs l
          WHERE l.order_id = o.id
        ) legs ON true
        LEFT JOIN LATERAL (
          SELECT COUNT(*)::int AS stop_count,
                 COUNT(*) FILTER (WHERE s.kind = 'pickup')::int   AS pickup_count,
                 COUNT(*) FILTER (WHERE s.kind = 'delivery')::int AS delivery_count,
                 JSON_AGG(JSON_BUILD_OBJECT(
                   'id',           s.id,
                   'kind',         s.kind,
                   'stop_index',   s.stop_index,
                   'seq_index',    s.seq_index,
                   'loc',          s.loc,
                   'firma',        s.firma,
                   'data',         s.data,
                   'arrived_at',   s.arrived_at,
                   'done_at',      s.done_at,
                   'waybilled_at', s.waybilled_at
                 ) ORDER BY COALESCE(s.seq_index, 999999) ASC,
                             (s.kind = 'pickup') DESC,
                             s.stop_index ASC) AS stops_json
          FROM order_stops s
          WHERE s.order_id = o.id
        ) sst ON true`;
      let r;
      if (me.pozicio === 'Admin' || me.pozicio === 'Manager') {
        // Post-delivery mezők (order-post-delivery.sql) — best-effort: ha az
        // oszlopok még nem léteznek (migráció-hiány), a `to_jsonb(o) ->> ...`
        // NULL-t ad vissza a mezőnév helyett (NEM dob column-exists hibát).
        r = await pool.query(
          `SELECT o.id, o.fuvar_no, o.client, o.ref, o.loc_incarcare, o.loc_descarcare,
                  o.pret, COALESCE(to_jsonb(o) ->> 'valuta', 'EUR') AS valuta,
                  o.km, o.status, o.sofer_type, o.email_sofer, o.nume_sofer,
                  o.firma_extern, o.telefon_extern, o.rendszam_camion, o.rendszam_remorca,
                  o.load_type, o.hossz_cm, o.szel_cm, o.mag_cm,
                  (o.route_geo->>'km')::int AS route_km, o.payment_status, o.paid_amount,
                  to_char(o.data_incarcare, 'YYYY-MM-DD')  AS data_incarcare,
                  to_char(o.data_descarcare, 'YYYY-MM-DD') AS data_descarcare,
                  to_char(COALESCE(to_jsonb(o) ->> 'finalized_at', o.created_at::text)::timestamp, 'YYYY-MM-DD') AS finalized_day,
                  o.handover_status, o.handover_type, o.handover_loc, o.handover_at,
                  cl.email AS client_email,
                  (SELECT COUNT(*)::int FROM documents d WHERE d.order_id = o.id) AS pod_count,
                  o.needs_uit,
                  (SELECT COUNT(*)::int FROM order_uit_codes u
                     WHERE u.order_id = o.id AND u.company_id = o.company_id AND u.status <> 'stopped') AS uit_active_count,
                  to_jsonb(o) ->> 'invoice_no'           AS invoice_no,
                  to_jsonb(o) ->> 'postal_address'       AS postal_address,
                  to_jsonb(o) ->> 'postal_sent_at'       AS postal_sent_at,
                  to_jsonb(o) ->> 'postal_received_at'   AS postal_received_at,
                  to_jsonb(o) ->> 'payment_status_ext'   AS payment_status_ext,
                  to_jsonb(o) ->> 'payment_received_at'  AS payment_received_at,
                  to_jsonb(o) ->> 'post_notes'           AS post_notes,
                  to_jsonb(o) ->> 'payment_ext_checked_at' AS payment_ext_checked_at,
                  to_jsonb(o) ->> 'payment_ext_source'   AS payment_ext_source,
                  COALESCE(legs.leg_count, 0) AS leg_count,
                  COALESCE(legs.legs_json, '[]'::json) AS legs_json,
                  COALESCE(sst.stop_count, 0)     AS stop_count,
                  COALESCE(sst.pickup_count, 0)   AS pickup_count,
                  COALESCE(sst.delivery_count, 0) AS delivery_count,
                  COALESCE(sst.stops_json, '[]'::json) AS stops_json
           FROM orders o ${legsSubquery}
           LEFT JOIN clients cl ON cl.id = o.client_id AND cl.company_id = o.company_id
           WHERE o.company_id = $1 AND o.status <> 'Anulat'
           ORDER BY (o.status IN ('Parkolt','Raktarban') OR o.handover_status = 'Fuggoben') DESC,
                    o.created_at DESC
           LIMIT 500`,
          [cid]
        );
      } else {
        // Sofernek csak a sajat nevere kiosztott fuvarok latszanak
        r = await pool.query(
          `SELECT o.id, o.fuvar_no, o.client, o.ref, o.loc_incarcare, o.loc_descarcare,
                  o.pret, o.km, o.status, o.sofer_type, o.email_sofer, o.nume_sofer,
                  o.firma_extern, o.telefon_extern, o.rendszam_camion, o.rendszam_remorca,
                  o.load_type,
                  COALESCE(legs.leg_count, 0) AS leg_count,
                  COALESCE(legs.legs_json, '[]'::json) AS legs_json,
                  COALESCE(sst.stop_count, 0)     AS stop_count,
                  COALESCE(sst.pickup_count, 0)   AS pickup_count,
                  COALESCE(sst.delivery_count, 0) AS delivery_count,
                  COALESCE(sst.stops_json, '[]'::json) AS stops_json
           FROM orders o ${legsSubquery}
           WHERE o.company_id = $1 AND LOWER(o.email_sofer) = LOWER($2)
           ORDER BY o.created_at DESC LIMIT 500`,
          [cid, me.email]
        );
      }
      return res.json({ result: r.rows });
    } catch (err) {
      console.error('comList hiba:', err);
      return res.json({ result: [] });
    }
  };

handlers.getMySoferOrders = async function (req, res, args) {
    try {
      if (!req.session.user) return res.json({ result: [] });
      const me = req.session.user;
      // waybill_at / waybill_last / waybill_count: a régi (fuvar-szintű)
      //   menetlevél-hivatkozás — visszafelé kompatibilis lista/UI-hoz.
      //
      // stops (JSONB tömb): a fuvar felrakási / lerakási pontjai (order_stops).
      //   Minden stop kap egy waybilled_at-ot amikor rákerül egy menetlevél
      //   puncte-tömbjére (a stopId szerint). Ez alapján számítjuk:
      //
      // dash_visible: SZIGORÚAN csak élő aktív fuvar (Alocat/In Curs) →
      //   a sofőr keze alatt van. A Finalizat/Parkolt/Raktarban ide sosem
      //   kerül vissza; azok kizárólag a menetlevél-pickerben maradnak.
      //
      // waybill_visible (BUG-FIX 2026-07-30): a fuvar addig marad a menetlevél
      //   pickerben, AMÍG VAN OLYAN STOP-JA, AMI NEM WAYBILLED. Így egy péntek
      //   este beadott menetlevél, ami csak a felrakást tartalmazza, hétfői
      //   lerakás → Finalizat után is látható marad, mert a delivery stop
      //   waybilled_at IS NULL. Amikor MINDEN stop waybilled → azonnal
      //   eltűnik a pickerből (nincs türelmi idő).
      //   Fallback: ha egy fuvarnak nincs egyetlen stopja sem (nem migrált
      //   sor), a régi szabály: aktív → látható; Finalizat → menetlevél-
      //   számláló alapján.
      //
      // waybill_phase: 'loading' amíg pickup-stop kell menetlevélre,
      //   'unloading' amíg delivery-stop kell, 'complete' ha minden waybilled.
      const r = await pool.query(
        `SELECT o.id, o.client, o.ref, o.loc_incarcare, o.loc_descarcare, o.km,
                o.data_incarcare, o.data_descarcare,
                o.firma_incarcare, o.firma_descarcare,
                o.sosit_incarcare_at, o.incarcat_at, o.sosit_descarcare_at, o.descarcat_at,
                o.rendszam_camion, o.rendszam_remorca, o.status,
                o.handover_status, o.handover_type, o.handover_loc,
                o.finalized_at,
                wb.waybill_at, wb.waybill_last, COALESCE(wb.waybill_count, 0) AS waybill_count,
                COALESCE(st.stops_json, '[]'::json) AS stops,
                COALESCE(st.stop_count, 0)          AS stop_count,
                COALESCE(st.wb_open_pickup, 0)      AS wb_open_pickup,
                COALESCE(st.wb_open_delivery, 0)    AS wb_open_delivery,
                COALESCE(uc.uit_free_count, 0)      AS uit_free_count,
                CASE
                  WHEN o.status IN ('Alocat', 'In Curs') THEN true
                  ELSE false
                END AS dash_visible,
                CASE
                  WHEN o.status IN ('Alocat', 'In Curs', 'Parkolt', 'Raktarban') THEN true
                  WHEN COALESCE(st.stop_count, 0) > 0
                       AND COALESCE(st.wb_open_pickup, 0) + COALESCE(st.wb_open_delivery, 0) > 0
                       THEN true
                  WHEN COALESCE(st.stop_count, 0) = 0
                       AND o.status = 'Finalizat'
                       AND COALESCE(wb.waybill_count, 0) = 0
                       THEN true
                  ELSE false
                END AS waybill_visible,
                CASE
                  WHEN COALESCE(st.wb_open_pickup, 0) > 0 THEN 'loading'
                  WHEN COALESCE(st.wb_open_delivery, 0) > 0 THEN 'unloading'
                  WHEN COALESCE(st.stop_count, 0) = 0
                       AND o.status IN ('Alocat', 'In Curs', 'Parkolt', 'Raktarban') THEN 'loading'
                  WHEN COALESCE(st.stop_count, 0) = 0
                       AND o.status = 'Finalizat'
                       AND COALESCE(wb.waybill_count, 0) = 0 THEN 'unloading'
                  ELSE 'complete'
                END AS waybill_phase
           FROM orders o
           LEFT JOIN LATERAL (
             SELECT MIN(f.data_completare) AS waybill_at,
                    MAX(f.data_completare) AS waybill_last,
                    COUNT(*)::int          AS waybill_count
               FROM fuvarlevelek f
              WHERE f.order_ids ? o.id::text
           ) wb ON true
           LEFT JOIN LATERAL (
             SELECT COUNT(*)::int AS stop_count,
                    COUNT(*) FILTER (WHERE s.kind = 'pickup'   AND s.waybilled_at IS NULL)::int AS wb_open_pickup,
                    COUNT(*) FILTER (WHERE s.kind = 'delivery' AND s.waybilled_at IS NULL)::int AS wb_open_delivery,
                    JSON_AGG(JSON_BUILD_OBJECT(
                      'id',           s.id,
                      'kind',         s.kind,
                      'stop_index',   s.stop_index,
                      'seq_index',    s.seq_index,
                      'loc',          s.loc,
                      'firma',        s.firma,
                      'data',         s.data,
                      'ref',          s.ref,
                      'arrived_at',   s.arrived_at,
                      'done_at',      s.done_at,
                      'waybilled_at', s.waybilled_at,
                      'uit_count',    COALESCE((
                        SELECT COUNT(*)::int FROM order_uit_codes u
                         WHERE u.company_id = o.company_id
                           AND u.order_id = o.id
                           AND u.stop_id = s.id
                      ), 0)
                    ) ORDER BY COALESCE(s.seq_index, 999999) ASC,
                                s.kind DESC,
                                s.stop_index ASC) AS stops_json
               FROM order_stops s
              WHERE s.order_id = o.id
           ) st ON true
           LEFT JOIN LATERAL (
             SELECT COUNT(*)::int AS uit_free_count
               FROM order_uit_codes u
              WHERE u.company_id = o.company_id
                AND u.order_id = o.id
                AND u.stop_id IS NULL
           ) uc ON true
          WHERE o.company_id = $1 AND LOWER(o.email_sofer) = LOWER($2)
          ORDER BY o.created_at DESC`,
        [me.company_id, me.email]
      );
      return res.json({ result: r.rows });
    } catch (err) {
      console.error('getMySoferOrders hiba:', err);
      return res.json({ result: [] });
    }
  };

// ─── Sofőr saját párosított járműve (vontató + alapértelmezett pótkocsi) ───
// A Belső sofőrök fülön az admin/manager a sofőrhöz rendel egy vontatót
// (vehicles.assigned_driver_email), ahhoz pedig egy alapértelmezett pótkocsit
// (vehicles.default_trailer_id). A sofőr így a saját felületén látja, mi van
// kiosztva neki, és a menetlevél előtölti a rendszámokat (szerkeszthetően).
handlers.getMyAssignedVehicle = async function (req, res, args) {
    try {
      if (!req.session.user || req.session.user.pozicio !== 'Sofer') {
        return res.json({ result: { ok: false } });
      }
      const cid = req.session.user.company_id;
      const email = (req.session.user.email || '').toLowerCase();
      if (!cid || !email) return res.json({ result: { ok: true, assigned: null } });
      const r = await pool.query(
        `SELECT v.rendszam AS rendszam_camion, v.marca, v.model,
                t.rendszam AS rendszam_remorca
         FROM vehicles v
         LEFT JOIN vehicles t ON t.id = v.default_trailer_id
                              AND t.company_id = v.company_id AND t.tip = 'Potkocsi'
         WHERE v.company_id = $1 AND LOWER(v.assigned_driver_email) = $2
           AND v.tip = 'Vontato' AND v.activ = TRUE
         ORDER BY v.rendszam LIMIT 1`,
        [cid, email]);
      const row = r.rows.length ? r.rows[0] : null;
      // GPS-pozíció + reverse-geo cím (Plecare pre-fill a menetlevélhez). Best-
      // effort: ha nincs GPS-integráció / kulcs / párosítás, csak a jármű-adat
      // megy vissza (a kliens akkor a mentett garázs-helyre esik vissza).
      if (row) {
        try {
          const vp = require('../lib/vehiclePositions');
          const rev = require('../lib/reverseGeo');
          // getPositions cégre szűrve, aktív járművekre.
          const posResp = await vp.getPositions(cid);
          const positions = (posResp && Array.isArray(posResp.positions)) ? posResp.positions : [];
          const plate = String(row.rendszam_camion || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
          const pos = positions.find(p =>
            String(p.rendszam || '').toUpperCase().replace(/[^A-Z0-9]/g, '') === plate) || null;
          if (pos && pos.lat != null && pos.lng != null) {
            row.current_lat = Number(pos.lat);
            row.current_lng = Number(pos.lng);
            row.current_datetime = pos.datetime || null;
            const rg = await rev.reverseGeocode(row.current_lat, row.current_lng, 'ro');
            if (rg && rg.address) row.current_address = rg.address;
          }
        } catch (_) { /* csendben elnyeljük — a menetlevél garázs-fallback nélkül is működik */ }
      }
      return res.json({ result: { ok: true, assigned: row } });
    } catch (err) {
      console.error('getMyAssignedVehicle hiba:', err);
      return res.json({ result: { ok: false } });
    }
  };

// ─── Jármű utolsó ismert menetlevél-értékei (üzemanyag + km-óra átvitel) ───
// A következő menetlevél kezdő km-óra állása és kezdő üzemanyag-szintje MINDIG
// az utolsó menetlevél ZÁRÓ értéke (a sofőr felül tudja írni).
//
// Melyik az „utolsó" menetlevél? NEM a beküldés sorrendje: a jármű menetlevelei
// közül az, amelyikben a LEGMAGASABB a záró km (a km-óra csak nő), egyezésnél a
// legkésőbbi érkezés (Sosire) dátuma, végül a legkésőbbi kitöltés. A km és az
// üzemanyag UGYANABBÓL a menetlevélből jön; ha ott az üzemanyag nincs kitöltve,
// a legutóbbi olyan menetlevélből, ahol ki volt (ugyanilyen sorrendben).
//
// Rendszám nélkül a sofőr SAJÁT utolsó menetlevele (érkezés dátuma, majd záró km
// szerint) — más járműé nem jöhet, mert a km-óra járművenként más.
// A hó-végi GPS-pillanatkép csak akkor ad értéket, ha a járműnek még nincs
// menetlevele (a GPS-km nem azonos a műszerfal km-órájával).
//
// A rendszám normalizálva illeszkedik (szóköz/kötőjel-független). Sofőr +
// Admin/Manager hívhatja (mind készít menetlevelet); minden lekérdezés cégre
// szűrve. Visszafelé kompatibilis: a `level` mező = az üzemanyag-szint (régi név).
handlers.getLastVehicleReadings = async function (req, res, args) {
    try {
      const u = req.session.user;
      if (!u || !['Sofer', 'Admin', 'Manager'].includes(u.pozicio)) {
        return res.json({ result: { ok: false } });
      }
      const cid = u.company_id;
      const plate = normalizePlate(Array.isArray(args) ? args[0] : args);
      const email = String(u.email || '').toLowerCase().trim();
      const byDriver = !plate && u.pozicio === 'Sofer' && !!email;
      if (!cid || (!plate && !byDriver)) return res.json({ result: { ok: true, fuel: null, km: null, level: null } });

      const norm = `UPPER(REGEXP_REPLACE(COALESCE(numar_camion, ''), '[^A-Za-z0-9]', '', 'g'))`;
      const scope = `(company_id = $1 OR email_sofer IN (SELECT email FROM users WHERE company_id = $1))`;
      const filter = byDriver ? `LOWER(email_sofer) = $2` : `${norm} = $2`;
      const arr = `COALESCE(erkezes_dt, indulas_dt)`;
      // Jármű: a km-óra a döntő (csak nő), utána a Sosire dátuma. Sofőr (több
      // jármű is lehet): a Sosire dátuma a döntő, utána a km.
      const order = byDriver
        ? `ORDER BY ${arr}::date DESC NULLS LAST, km_sfarsit DESC NULLS LAST, data_completare DESC NULLS LAST`
        : `ORDER BY km_sfarsit DESC NULLS LAST, ${arr} DESC NULLS LAST, data_completare DESC NULLS LAST`;
      const key = byDriver ? email : plate;

      const last = (await pool.query(
        `SELECT id, km_sfarsit, cant_sfarsit, ${arr} AS last_arr FROM fuvarlevelek
          WHERE ${scope} AND ${filter} AND km_sfarsit IS NOT NULL AND km_sfarsit > 0
          ${order} LIMIT 1`, [cid, key])).rows[0] || null;
      const num = (v) => (v != null && v !== '' && isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
      let km = last ? num(last.km_sfarsit) : null;
      let fuel = last ? num(last.cant_sfarsit) : null;
      if (fuel == null) {
        const f = (await pool.query(
          `SELECT cant_sfarsit FROM fuvarlevelek
            WHERE ${scope} AND ${filter} AND cant_sfarsit IS NOT NULL AND cant_sfarsit > 0
            ${order} LIMIT 1`, [cid, key])).rows[0];
        if (f) fuel = num(f.cant_sfarsit);
      }

      // Hó-végi GPS-pillanatkép: CSAK ha a menetlevelekből nincs érték (új jármű).
      if (!byDriver && (km == null || fuel == null)) {
        try {
          const s = await pool.query(
            `SELECT mileage, fuel_level FROM gps_month_end_snapshots
              WHERE company_id = $1
                AND UPPER(REGEXP_REPLACE(COALESCE(rendszam,''), '[^A-Za-z0-9]', '', 'g')) = $2
              ORDER BY year DESC, month DESC LIMIT 1`, [cid, plate]);
          const snap = s.rows[0];
          if (snap) {
            if (km == null) km = num(snap.mileage);
            if (fuel == null) fuel = num(snap.fuel_level);
          }
        } catch (_) { /* migráció nélkül vagy tábla-hiba: nincs tartalék */ }
      }

      return res.json({ result: { ok: true, fuel: fuel, km: km, level: fuel, from: last ? last.id : null } });
    } catch (err) {
      console.error('getLastVehicleReadings hiba:', err);
      return res.json({ result: { ok: false } });
    }
  };

// ─── AKTUÁLIS GPS-olvasás egy járműhöz (menetlevél záró km / üzemanyag) ───
// A sofőr menetlevél „lekérés GPS-ből" gombjai (📍 záró km, ⛽ záró
// üzemanyag) hívják. Az élő CargoTrack pozíció mileage-t és fuel_level-t is
// ad; ezt cégen belül feloldjuk, majd a jármű `fuel_correction_l` mezőjével
// kiigazítjuk az üzemanyag-szintet MIELŐTT a kliensbe kerül (a nyers érték
// SOSEM megy ki — a sofőr csak a valós tartály-szintet lássa).
//
// Kapu: Sofer|Admin|Manager. Sofőr esetén EXTRA szigor: csak akkor kap
// GPS-adatot, ha a jármű `assigned_driver_email` a bejelentkezett sofőrre
// mutat — más sofőr autójához NEM fér hozzá. Admin/Manager cégen belül
// bármely SAJÁT vontatóra kérheti (statisztikai/hibakeresési célra).
// Multi-tenant: rendszám cégen belül keresve, cross-tenant szivárgás nincs.
handlers.getCurrentGpsReadings = async function (req, res, args) {
    try {
      if (!req.session.user || !['Sofer', 'Admin', 'Manager'].includes(req.session.user.pozicio)) {
        return res.json({ result: { ok: false, err: 'Acces interzis' } });
      }
      const cid = req.session.user.company_id;
      const plate = normalizePlate(Array.isArray(args) ? args[0] : args);
      if (!cid || !plate) return res.json({ result: { ok: true, available: false } });

      // Feloldjuk a járművet cégen belül (aktív Vontato) — a fuel_correction_l
      // + a sofőr-hozzárendelés ellenőrzéséhez. Rendszám-normalizált illesztés.
      const vr = await pool.query(
        `SELECT id, fuel_correction_l, assigned_driver_email
           FROM vehicles
          WHERE company_id = $1 AND tip = 'Vontato'
            AND UPPER(REGEXP_REPLACE(COALESCE(rendszam,''), '[^A-Za-z0-9]', '', 'g')) = $2
          LIMIT 1`, [cid, plate]);
      const veh = vr.rows[0];
      if (!veh) return res.json({ result: { ok: true, available: false, err: 'Vehicul negăsit' } });

      if (req.session.user.pozicio === 'Sofer') {
        const email = String(req.session.user.email || '').toLowerCase();
        const assigned = String(veh.assigned_driver_email || '').toLowerCase();
        if (!assigned || assigned !== email) {
          return res.json({ result: { ok: true, available: false, err: 'Nu ai acest vehicul asignat' } });
        }
      }

      const st = await getReadingsForPlate(cid, plate);
      if (!st || !st.available) return res.json({ result: { ok: true, available: false } });

      // Üzemanyag-korrekció: raw + offset. NULL/hiányzó korrekció = 0 (nyers érték).
      // Negatív display-értéket 0-ra csippentünk (nem lehet a tankban -3 liter).
      let fuel_level = st.fuel_level;
      const corr = (veh.fuel_correction_l != null && isFinite(parseFloat(veh.fuel_correction_l)))
        ? parseFloat(veh.fuel_correction_l) : 0;
      if (fuel_level != null) {
        fuel_level = Math.round((fuel_level + corr) * 10) / 10;
        if (fuel_level < 0) fuel_level = 0;
      }

      return res.json({ result: {
        ok: true, available: true,
        mileage: st.mileage,       // km-óra állás (nyers, korrekció nélkül — a km-nél nincs eltérés)
        fuel_level: fuel_level,    // MÁR korrigált — ezt írja be a sofőr menetlevele
        battery_voltage: (st.battery_voltage != null && isFinite(parseFloat(st.battery_voltage)))
          ? parseFloat(st.battery_voltage) : null,   // jármű akku V (nyers; a felület elrejti ha null)
        state_of_charge: (st.state_of_charge != null && isFinite(parseFloat(st.state_of_charge)))
          ? parseFloat(st.state_of_charge) : null,   // akku-töltöttség % (fallback ha voltage null)
        datetime: st.datetime,
      } });
    } catch (err) {
      console.error('getCurrentGpsReadings hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

handlers.comCreate = async function (req, res, args) {
    try {
      if (!req.session.user || !['Admin', 'Manager'].includes(req.session.user.pozicio)) {
        return res.json({ result: { ok: false, err: 'Acces interzis' } });
      }

      const o = args[0] || {};
      const id = genDocId('CMD');
      const client = String(o.client || '').trim();
      const ref = String(o.ref || '').trim();
      const pret = Number(o.pret || 0);
      const valuta = normalizeOrderCurrency(o.valuta);   // alap EUR
      const km = Number(o.km || 0);
      const loc_incarcare = String(o.loc_incarcare || '').trim();
      const loc_descarcare = String(o.loc_descarcare || '').trim();
      const firma_incarcare = o.firma_incarcare ? String(o.firma_incarcare).trim().slice(0, 255) : null;
      const firma_descarcare = o.firma_descarcare ? String(o.firma_descarcare).trim().slice(0, 255) : null;
      const data_incarcare = o.data_incarcare || null;
      const data_descarcare = o.data_descarcare || null;
      const firma_extern = o.firma_extern ? String(o.firma_extern).trim() : null;
      const telefon_extern = o.telefon_extern ? String(o.telefon_extern).trim() : null;
      const external_driver_id = o.external_driver_id ? parseInt(o.external_driver_id, 10) : null;
      let rendszam_remorca = o.rendszam_remorca ? String(o.rendszam_remorca).trim().toUpperCase() : null;
      const suly_kg = (o.suly_kg === '' || o.suly_kg == null) ? null : Number(o.suly_kg);
      // rakomány-típus (FTL/LTL kötelező) + méretek (LTL-nél kötelezők)
      const ld = validateLoadTypeDims(o);
      if (ld.err) return res.json({ result: { ok: false, err: ld.err } });
      const load_type = ld.load_type;
      const hossz_cm = ld.hossz_cm, szel_cm = ld.szel_cm, mag_cm = ld.mag_cm;
      const route_geo = sanitizeRouteGeo(o.route_geo);
      const company_id = req.session.user.company_id;

      // Csomag-limit: havi fuvar-darabszám (NULL = korlátlan)
      const _lim = await planLimits.checkLimit(company_id, 'orders_month');
      if (!_lim.ok) {
        return res.json({ result: { ok: false, err: 'Limita de comenzi/lună a pachetului a fost atinsă (' + _lim.used + '/' + _lim.limit + ').' } });
      }

      // Auto-párosítás: csak jármű VAGY csak belső sofőr esetén a pár kitöltése
      const pair = await autoPairDriverVehicle(company_id, {
        sofer_type: o.sofer_type || null,
        email_sofer: o.email_sofer ? String(o.email_sofer).trim().toLowerCase() : null,
        nume_sofer: o.nume_sofer ? String(o.nume_sofer).trim() : null,
        rendszam_camion: o.rendszam_camion ? String(o.rendszam_camion).trim().toUpperCase() : null,
      });
      const sofer_type = pair.sofer_type;
      const email_sofer = pair.email_sofer;
      const nume_sofer = pair.nume_sofer;
      const rendszam_camion = pair.rendszam_camion ? String(pair.rendszam_camion).toUpperCase() : null;

      // Vontató↔pótkocsi auto-párosítás: ha van vontató, de nincs pótkocsi,
      // a vontató alapértelmezett pótkocsiját töltjük (csak üres mezőbe).
      let pairedTrailer = null;
      if (rendszam_camion && !rendszam_remorca) {
        const t = await autoPairTrailer(company_id, rendszam_camion);
        if (t) { rendszam_remorca = t; pairedTrailer = t; }
      }

      let status = 'Disponibil';
      if (sofer_type === 'Intern' && email_sofer) status = 'Alocat';
      else if (sofer_type === 'Extern') status = 'Extern';

      // Ember-olvasható fuvar-szám (PREFIX-YYYY-XXXX) — a választott (vagy
      // alapértelmezett) fuvar-széria szerint. Best-effort; ha elszáll (pl.
      // hiányzó tábla), a fuvar mentése akkor is fusson (fuvar_no=NULL).
      let fuvar_no = null;
      try {
        const series = await resolveOrderSeries(pool, company_id, o.series_id);
        fuvar_no = await nextFuvarNo(pool, company_id, null, series);
      } catch (e) { console.error('fuvar_no generálás hiba (a mentés folytatódik):', e.message); }

      // A fuvar egyetlen INSERT-ben jön létre; szakaszt (order_legs) fuvar-
      // kiíráskor NEM hozunk létre — szakasz csak explicit „➕ Szakasz"
      // gombra keletkezik (addOrderLeg). A kezdeti sofőr/jármű a felső
      // orders.* mezőkben él (a szakasz-nézet 0 legs-nél helyesen a top-
      // szintet mutatja).
      await pool.query(
        `INSERT INTO orders (
          id, client, ref, loc_incarcare, loc_descarcare,
          data_incarcare, data_descarcare, pret, km,
          sofer_type, email_sofer, nume_sofer,
          firma_extern, telefon_extern, external_driver_id,
          rendszam_camion, rendszam_remorca, status, company_id, suly_kg, load_type, route_geo,
          hossz_cm, szel_cm, mag_cm, fuvar_no,
          firma_incarcare, firma_descarcare
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28
        )`,
        [
          id, client, ref, loc_incarcare, loc_descarcare,
          data_incarcare, data_descarcare, pret, km,
          sofer_type, email_sofer, nume_sofer,
          firma_extern, telefon_extern, external_driver_id,
          rendszam_camion, rendszam_remorca, status, company_id, suly_kg, load_type,
          route_geo ? JSON.stringify(route_geo) : null,
          hossz_cm, szel_cm, mag_cm, fuvar_no,
          firma_incarcare, firma_descarcare
        ]
      );

      // Fuvar stopok (pickup + delivery) — több felrakó/lerakó pont támogatása.
      // Ha a kliens nem küldött stops-tömböt, a top-szintű loc_incarcare/
      // loc_descarcare-ból generálódik egy pickup#0 és egy delivery#0
      // (visszafelé kompatibilis a régi klienssel). A trigger fogja szinkronba
      // hozni a orders.*_at mirror-mezőket (jelenleg még mind NULL — a stopok
      // csak a fuvar-kiírás időpontjában rögzülnek).
      try {
        const norm = orderStops.normalizeStops(o);
        await orderStops.replaceStopsForOrder(pool, id, company_id, norm);
      } catch (e) { console.error('order-stops beszúrás hiba (fuvar mentve, de stopok nem):', e); }

      // Ár pénzneme (orders.valuta) — az oszlop alapértéke EUR, csak eltérésnél írunk.
      if (valuta !== 'EUR') {
        try {
          await pool.query('UPDATE orders SET valuta=$1 WHERE id=$2 AND company_id=$3', [valuta, id, company_id]);
        } catch (e) { console.error('valuta mentés hiba (fuvar mentve):', e.message); }
      }

      // Ügyfél-kötés (orders.client_id): a kiválasztott / ANAF-ból felvett ügyfél.
      // Csak a SAJÁT cég ügyfele köthető (tulajdon-ellenőrzés). Best-effort.
      const clientIdIn = parseInt(o.client_id, 10);
      if (clientIdIn > 0) {
        try {
          await pool.query(
            `UPDATE orders SET client_id=$1
              WHERE id=$2 AND company_id=$3
                AND EXISTS (SELECT 1 FROM clients WHERE id=$1 AND company_id=$3)`,
            [clientIdIn, id, company_id]);
        } catch (e) { console.error('ügyfél-kötés hiba (fuvar mentve):', e.message); }
      }

      // UIT-kódok (opcionális, több) — a diszpécser a kiíráskor beírja.
      // Best-effort: hiba esetén a fuvar mentve marad, a UIT-eket a szerkesztőben
      // vagy a UIT-panelen (⋯ menü) utólag felviheti.
      try {
        const uitList = Array.isArray(o.uit_codes) ? o.uit_codes : [];
        for (let i = 0; i < uitList.length; i++) {
          const raw = uitList[i] && (uitList[i].uit_code || uitList[i].code || uitList[i]);
          const uit = normalizeUit(raw);
          if (!isValidUit(uit)) continue;
          // Opcionális bizonylat (fotó/PDF) a kiíráskori 📷/📎 kiolvasásból.
          const ph = sanitizeUitPhoto(uitList[i]);
          const src = (uitList[i] && uitList[i].source === 'ai-scan') ? 'ai-scan' : 'manual';
          await pool.query(
            `INSERT INTO order_uit_codes (company_id, order_id, uit_code, rendszam, provider,
                                          created_by, source, photo_b64, photo_mime)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
             ON CONFLICT (company_id, order_id, uit_code) DO NOTHING`,
            [company_id, id, uit, rendszam_camion || null, 'cargotrack', req.session.user.id, src, ph.photo_b64, ph.photo_mime]);
        }
      } catch (e) { console.error('UIT-kódok beszúrás hiba (fuvar mentve, de UIT nem):', e); }

      // 🛞 ETA: csak a fuvar kiírásakor egyszer (háttér-frissítés nincs — utána csak a kézi 🔄)
      if (status === 'Alocat' && email_sofer && rendszam_camion && process.env.NODE_ENV !== 'test') {
        setImmediate(async () => {
          try {
            const { featureEnabled } = require('../lib/featureEnabled');
            if (await featureEnabled(company_id, 'order-eta')) await require('../lib/orderEta').computeForOrder(company_id, id);
          } catch (e) { console.warn('[OrderEta] kiíráskori számítás hiba', id, e.message); }
        });
      }

      return res.json({ result: {
        ok: true, id: id, fuvar_no: fuvar_no,
        paired_driver: pair.autoPaired === 'driver' ? (nume_sofer || email_sofer) : null,
        paired_vehicle: pair.autoPaired === 'vehicle' ? rendszam_camion : null,
        paired_trailer: pairedTrailer,
      } });
    } catch (err) {
      console.error('comCreate hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

// ─── Tömeges fuvar-import (CSV) ──────────────────────────────
// args: [{ rows:[{ client, ref, pret, km, suly_kg, load_type, hossz_cm,
//   szel_cm, mag_cm, loc_incarcare, loc_descarcare, data_incarcare,
//   data_descarcare, sofer_type, email_sofer, nume_sofer, firma_extern,
//   telefon_extern, rendszam_camion, rendszam_remorca, import_extra }] }]
// Megengedő: minden nem üres sorból fuvar lesz (a hiányzók üresen maradnak),
// a rendszer által nem ismert oszlopok az import_extra-ban őrződnek.
// Auto-párosítás (sofőr/jármű/pótkocsi) soronként, mint a comCreate-nél.
handlers.bulkCreateOrders = async function (req, res, args) {
  try {
    if (!req.session.user || !['Admin', 'Manager'].includes(req.session.user.pozicio)) {
      return res.json({ result: { ok: false, err: 'Acces interzis' } });
    }
    const cid = req.session.user.company_id;
    const a = (args && args[0]) || {};
    let rows = Array.isArray(a.rows) ? a.rows : [];
    // A teljes importhoz egy közös fuvar-széria (választott vagy alapértelmezett).
    let _importSeries = null;
    try { _importSeries = await resolveOrderSeries(pool, cid, a.series_id); }
    catch (e) { console.error('import széria-feloldás hiba (folytatás alappal):', e.message); }
    if (!rows.length) return res.json({ result: { ok: false, err: 'Nu exista randuri de importat.' } });
    if (rows.length > 1000) rows = rows.slice(0, 1000); // fair-use felső korlát

    let inserted = 0;
    const failed = [];
    const ids = [];
    for (let idx = 0; idx < rows.length; idx++) {
      const o = rows[idx] || {};
      try {
        const client = String(o.client || '').trim();
        const ref = String(o.ref || '').trim();
        const pret = Number(o.pret || 0) || 0;
        const valuta = normalizeOrderCurrency(o.valuta);   // alap EUR
        const km = Number(o.km || 0) || 0;
        const loc_incarcare = String(o.loc_incarcare || '').trim();
        const loc_descarcare = String(o.loc_descarcare || '').trim();
        const data_incarcare = o.data_incarcare || null;
        const data_descarcare = o.data_descarcare || null;
        const firma_extern = o.firma_extern ? String(o.firma_extern).trim() : null;
        const telefon_extern = o.telefon_extern ? String(o.telefon_extern).trim() : null;
        const external_driver_id = o.external_driver_id ? parseInt(o.external_driver_id, 10) : null;
        const suly_kg = (o.suly_kg === '' || o.suly_kg == null) ? null : Number(o.suly_kg);
        const load_type = ['FTL', 'LTL'].includes(o.load_type) ? o.load_type : null;
        const hossz_cm = _posIntCm(o.hossz_cm), szel_cm = _posIntCm(o.szel_cm), mag_cm = _posIntCm(o.mag_cm);
        const import_extra = (o.import_extra && typeof o.import_extra === 'object' && Object.keys(o.import_extra).length)
          ? o.import_extra : null;

        // teljesen üres sor kihagyása (semmi értékelhető adat)
        if (!client && !ref && !loc_incarcare && !loc_descarcare && !import_extra
            && !o.email_sofer && !o.nume_sofer && !firma_extern && !o.rendszam_camion) {
          failed.push({ row: idx + 1, err: 'rand gol' });
          continue;
        }

        // auto-párosítás (sofőr↔jármű, majd vontató↔pótkocsi) — csak üres mezőbe
        const pair = await autoPairDriverVehicle(cid, {
          sofer_type: o.sofer_type || null,
          email_sofer: o.email_sofer ? String(o.email_sofer).trim().toLowerCase() : null,
          nume_sofer: o.nume_sofer ? String(o.nume_sofer).trim() : null,
          rendszam_camion: o.rendszam_camion ? String(o.rendszam_camion).trim().toUpperCase() : null,
        });
        const sofer_type = pair.sofer_type;
        const email_sofer = pair.email_sofer;
        const nume_sofer = pair.nume_sofer;
        const rendszam_camion = pair.rendszam_camion ? String(pair.rendszam_camion).toUpperCase() : null;
        let rendszam_remorca = o.rendszam_remorca ? String(o.rendszam_remorca).trim().toUpperCase() : null;
        if (rendszam_camion && !rendszam_remorca) {
          const t = await autoPairTrailer(cid, rendszam_camion); if (t) rendszam_remorca = t;
        }

        let status = 'Disponibil';
        if (sofer_type === 'Intern' && email_sofer) status = 'Alocat';
        else if (sofer_type === 'Extern') status = 'Extern';

        const id = genDocId('CMD');
        // Ember-olvasható fuvar-szám (PREFIX-YYYY-XXXX) — best-effort soronként,
        // a teljes importra feloldott közös szériával.
        let fuvar_no = null;
        try { fuvar_no = await nextFuvarNo(pool, cid, null, _importSeries); }
        catch (e) { console.error('fuvar_no generálás hiba (import, a sor folytatódik):', e.message); }
        // Import-út: kezdő szakaszt (order_legs) itt sem hozunk létre —
        // a szakasz csak explicit „➕ Szakasz" gombra keletkezik.
        await pool.query(
          `INSERT INTO orders (
            id, client, ref, loc_incarcare, loc_descarcare,
            data_incarcare, data_descarcare, pret, km,
            sofer_type, email_sofer, nume_sofer,
            firma_extern, telefon_extern, external_driver_id,
            rendszam_camion, rendszam_remorca, status, company_id, suly_kg, load_type,
            hossz_cm, szel_cm, mag_cm, import_extra, fuvar_no
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26)`,
          [id, client, ref, loc_incarcare, loc_descarcare,
           data_incarcare, data_descarcare, pret, km,
           sofer_type, email_sofer, nume_sofer,
           firma_extern, telefon_extern, external_driver_id,
           rendszam_camion, rendszam_remorca, status, cid, suly_kg, load_type,
           hossz_cm, szel_cm, mag_cm, import_extra ? JSON.stringify(import_extra) : null, fuvar_no]);
        if (valuta !== 'EUR') {
          try { await pool.query('UPDATE orders SET valuta=$1 WHERE id=$2 AND company_id=$3', [valuta, id, cid]); }
          catch (e) { console.error('valuta import hiba (a sor mentve):', e.message); }
        }
        // Import-út: stopok a top-szintű mezőkből (a CSV oszlop-párosító
        // egyelőre nem tud több felrakó/lerakó pontot). Best-effort.
        try {
          const norm = orderStops.normalizeStops(o);
          await orderStops.replaceStopsForOrder(pool, id, cid, norm);
        } catch (e) { console.error('order-stops import hiba (a sor mentve):', e); }
        inserted++; ids.push(id);
      } catch (rowErr) {
        failed.push({ row: idx + 1, err: (rowErr && rowErr.message) || 'hiba' });
      }
    }
    return res.json({ result: { ok: true, inserted, skipped: failed.length, failed: failed.slice(0, 50), ids } });
  } catch (err) {
    console.error('bulkCreateOrders hiba:', err);
    return res.json({ result: { ok: false, err: 'Eroare de server' } });
  }
};

handlers.comUpdate = async function (req, res, args) {
    try {
      if (!req.session.user || !['Admin', 'Manager'].includes(req.session.user.pozicio)) {
        return res.json({ result: { ok: false, err: 'Acces interzis' } });
      }

      const id = String(args[0] || '').trim();
      const o = args[1] || {};

      if (!id) {
        return res.json({ result: { ok: false, err: 'ID-ul este obligatoriu.' } });
      }

      // Bemenet-validáció MÉG a DB-hívás ELŐTT: érvénytelen státusz → ne nyúljunk a DB-hez.
      if (o.status !== undefined &&
          !['Disponibil','Alocat','Extern','In Curs','Finalizat','Anulat','Parkolt','Raktarban'].includes(o.status)) {
        return res.json({ result: { ok: false, err: 'Status invalid.' } });
      }

      // Anulált fuvar zárolása: nem szerkeszthető tovább (szerver-oldali védelem).
      const cur = await pool.query(
        'SELECT status FROM orders WHERE id = $1 AND company_id = $2',
        [id, req.session.user.company_id]);
      if (!cur.rows.length) {
        return res.json({ result: { ok: false, err: 'Transportul nu a fost gasit sau acces interzis.' } });
      }
      if (cur.rows[0].status === 'Anulat') {
        return res.json({ result: { ok: false, err: 'Transportul este anulat și nu mai poate fi modificat.' } });
      }

      const updates = [];
      const values = [];
      let i = 1;

      if (o.client !== undefined) { updates.push(`client = $${i++}`); values.push(o.client); }
      if (o.ref !== undefined) { updates.push(`ref = $${i++}`); values.push(o.ref); }
      if (o.loc_incarcare !== undefined) { updates.push(`loc_incarcare = $${i++}`); values.push(o.loc_incarcare); }
      if (o.loc_descarcare !== undefined) { updates.push(`loc_descarcare = $${i++}`); values.push(o.loc_descarcare); }
      if (o.firma_incarcare !== undefined) { updates.push(`firma_incarcare = $${i++}`); values.push(o.firma_incarcare ? String(o.firma_incarcare).trim().slice(0, 255) : null); }
      if (o.firma_descarcare !== undefined) { updates.push(`firma_descarcare = $${i++}`); values.push(o.firma_descarcare ? String(o.firma_descarcare).trim().slice(0, 255) : null); }
      if (o.data_incarcare !== undefined) { updates.push(`data_incarcare = $${i++}`); values.push(o.data_incarcare || null); }
      if (o.data_descarcare !== undefined) { updates.push(`data_descarcare = $${i++}`); values.push(o.data_descarcare || null); }
      if (o.pret !== undefined) { updates.push(`pret = $${i++}`); values.push(Number(o.pret || 0)); }
      if (o.valuta !== undefined) { updates.push(`valuta = $${i++}`); values.push(normalizeOrderCurrency(o.valuta)); }
      if (o.km !== undefined) { updates.push(`km = $${i++}`); values.push(Number(o.km || 0)); }
      if (o.status !== undefined) {
        if (!['Disponibil','Alocat','Extern','In Curs','Finalizat','Anulat','Parkolt','Raktarban'].includes(o.status)) {
          return res.json({ result: { ok: false, err: 'Status invalid.' } });
        }
        // Auto-státusz: ha a szerkesztőben hozzárendelnek egy sofőrt, de a
        // státusz még Disponibil, léptessük tovább (mint a comCreate/plannerAssign).
        // Csak a Disponibil-t mozgatja — In Curs/Finalizat stb. érintetlen.
        let st = o.status;
        if (st === 'Disponibil') {
          if (o.sofer_type === 'Intern' && o.email_sofer) st = 'Alocat';
          else if (o.sofer_type === 'Extern') st = 'Extern';
        }
        updates.push(`status = $${i++}`); values.push(st);
      }
      if (o.sofer_type !== undefined) { updates.push(`sofer_type = $${i++}`); values.push(o.sofer_type || null); }
      if (o.email_sofer !== undefined) { updates.push(`email_sofer = $${i++}`); values.push(o.email_sofer ? String(o.email_sofer).trim().toLowerCase() : null); }
      if (o.nume_sofer !== undefined) { updates.push(`nume_sofer = $${i++}`); values.push(o.nume_sofer || null); }
      if (o.firma_extern !== undefined) { updates.push(`firma_extern = $${i++}`); values.push(o.firma_extern || null); }
      if (o.telefon_extern !== undefined) { updates.push(`telefon_extern = $${i++}`); values.push(o.telefon_extern || null); }
      if (o.external_driver_id !== undefined) { updates.push(`external_driver_id = $${i++}`); values.push(o.external_driver_id ? parseInt(o.external_driver_id, 10) : null); }
      if (o.rendszam_camion !== undefined) { updates.push(`rendszam_camion = $${i++}`); values.push(o.rendszam_camion ? o.rendszam_camion.toUpperCase() : null); }
      if (o.rendszam_remorca !== undefined) { updates.push(`rendszam_remorca = $${i++}`); values.push(o.rendszam_remorca ? o.rendszam_remorca.toUpperCase() : null); }
      if (o.suly_kg !== undefined) { updates.push(`suly_kg = $${i++}`); values.push((o.suly_kg === '' || o.suly_kg === null) ? null : Number(o.suly_kg)); }
      // Rakomány-típus + méretek a szerkesztőn. A MÁR LÉTEZŐ fuvarokat NEM
      // blokkoljuk: a típus üresen (null) maradhat. Csak ha LTL-re állítják,
      // akkor kötelezők a méretek. (Új fuvarnál — comCreate — a típus kötelező.)
      if (o.load_type !== undefined) {
        const lt = ['FTL', 'LTL'].includes(o.load_type) ? o.load_type : null;
        if (lt === 'LTL') {
          const ld = validateLoadTypeDims(o);
          if (ld.err) return res.json({ result: { ok: false, err: ld.err } });
        }
        updates.push(`load_type = $${i++}`); values.push(lt);
        updates.push(`hossz_cm = $${i++}`); values.push(_posIntCm(o.hossz_cm));
        updates.push(`szel_cm = $${i++}`);  values.push(_posIntCm(o.szel_cm));
        updates.push(`mag_cm = $${i++}`);   values.push(_posIntCm(o.mag_cm));
      }
      if (o.route_geo !== undefined) { const rg = sanitizeRouteGeo(o.route_geo); updates.push(`route_geo = $${i++}`); values.push(rg ? JSON.stringify(rg) : null); }
      if (o.toll_cost !== undefined) { updates.push(`toll_cost = $${i++}`); values.push((o.toll_cost === '' || o.toll_cost === null) ? null : Number(o.toll_cost)); }
      if (o.carrier_id !== undefined) { updates.push(`carrier_id = $${i++}`); values.push(o.carrier_id ? parseInt(o.carrier_id, 10) : null); }
      if (o.carrier_cost !== undefined) { updates.push(`carrier_cost = $${i++}`); values.push((o.carrier_cost === '' || o.carrier_cost === null) ? null : Number(o.carrier_cost)); }
      // RO e-Transport mezők (NC/HS-kód, áru-érték + pénznem, UIT-szükségesség) — opcionálisak
      if (o.nc_code !== undefined) { updates.push(`nc_code = $${i++}`); values.push(o.nc_code ? String(o.nc_code).trim().slice(0, 20) : null); }
      if (o.marfa_value !== undefined) { updates.push(`marfa_value = $${i++}`); values.push((o.marfa_value === '' || o.marfa_value === null) ? null : Number(o.marfa_value)); }
      if (o.marfa_currency !== undefined) { updates.push(`marfa_currency = $${i++}`); values.push(['RON', 'EUR'].includes(o.marfa_currency) ? o.marfa_currency : 'RON'); }
      if (o.needs_uit !== undefined) { updates.push(`needs_uit = $${i++}`); values.push(!!o.needs_uit); }

      // ── Admin/Manager: sofőr-állomás időbélyegek szerkesztése ──
      // A driver-oldali bugok (pl. régi menetlevél-beküldés auto-Finalizat)
      // után beragadt fuvarok javításához. `null`/`''` → törlés (NULL a
      // DB-ben); érvényes ISO string → parse-oljuk. Érvénytelen érték =
      // eldobjuk (a fuvar többi mezője akkor is menthető).
      //
      // FONTOS: ha vannak stopok (order_stops), a `orders.*_at` mezőket
      // a mirror-trigger írja felül a következő stops-mutációkor. Ezért
      // amikor a top-mezőt NULL-ra állítjuk (pl. auto-Finalizat undo),
      // a stops.done_at-et is NULL-ra kell állítani — ezt a dedikált
      // `resetOrderMilestones` handler végzi (lásd lentebb). A comUpdate
      // csak orders.*_at szintjén dolgozik (bit-azonos a többi mezővel).
      const _parseMilestoneTs = (v) => {
        if (v === undefined) return undefined;               // NEM módosítjuk
        if (v === null || v === '') return null;             // Kézi törlés
        const d = new Date(String(v));
        if (!(d instanceof Date) || isNaN(d.getTime())) return undefined; // hibás → skip
        return d.toISOString();
      };
      const _MILE_FIELDS = ['sosit_incarcare_at', 'incarcat_at', 'sosit_descarcare_at', 'descarcat_at'];
      for (const f of _MILE_FIELDS) {
        const parsed = _parseMilestoneTs(o[f]);
        if (parsed === undefined) continue;
        if (parsed === null) {
          updates.push(`${f} = NULL`);
        } else {
          updates.push(`${f} = $${i++}::timestamptz`);
          values.push(parsed);
        }
      }

      const hasStopsPayload = Array.isArray(o.pickups) || Array.isArray(o.deliveries) || Array.isArray(o.stops);
      const hasTopStopFields = ['loc_incarcare','loc_descarcare','firma_incarcare','firma_descarcare','data_incarcare','data_descarcare']
        .some((k) => o[k] !== undefined);

      // Ha csak sofőrt/státuszt/árat módosítanak és a stops-mezők nincsenek
      // érintve, nincs SQL — az updates lista üres → régi hibaüzenet.
      // Viszont ha csak a stopokat módosítják (pl. új lerakási pontot vesznek fel),
      // a stops-tömb önmagában is érvényes szerkesztés → engedjük tovább.
      if (updates.length === 0 && !hasStopsPayload) {
        return res.json({ result: { ok: false, err: 'Nimic de modificat.' } });
      }

      if (updates.length > 0) {
        updates.push(`updated_at = NOW()`);
        values.push(id);
        values.push(req.session.user.company_id);
        const sql = `UPDATE orders SET ${updates.join(', ')} WHERE id = $${i} AND company_id = $${i + 1}`;
        const r = await pool.query(sql, values);
        if (r.rowCount === 0) {
          return res.json({ result: { ok: false, err: 'Transportul nu a fost gasit.' } });
        }
      }

      // Per-stop milestone-időbélyegek (multi-drop admin/manager utólagos
      // szerkesztés). ELŐBB fut, mint a replaceStopsForOrder — hogy a DB-ben
      // már az új arrived_at/done_at legyen, amit a replace prevMap-je aztán
      // (kind + stop_index) alapján megőriz. Csak érvényes ISO / null → SQL.
      // Nem érvényes vagy nem-tulajdon stopId → csendes skip.
      try {
        if (Array.isArray(o.stop_milestones) && o.stop_milestones.length) {
          for (const m of o.stop_milestones.slice(0, 50)) {
            if (!m || typeof m !== 'object') continue;
            const sid = parseInt(m.stopId, 10);
            if (!Number.isFinite(sid)) continue;
            const updates = [];
            const values = [];
            let j = 1;
            const parseTs = (v) => {
              if (v === undefined) return undefined;
              if (v === null || v === '') return null;
              const d = new Date(String(v));
              if (!(d instanceof Date) || isNaN(d.getTime())) return undefined;
              return d.toISOString();
            };
            const arr = parseTs(m.arrived_at);
            const done = parseTs(m.done_at);
            if (arr !== undefined) {
              if (arr === null) updates.push(`arrived_at = NULL`);
              else { updates.push(`arrived_at = $${j++}::timestamptz`); values.push(arr); }
            }
            if (done !== undefined) {
              if (done === null) updates.push(`done_at = NULL`);
              else { updates.push(`done_at = $${j++}::timestamptz`); values.push(done); }
            }
            if (!updates.length) continue;
            updates.push(`updated_at = NOW()`);
            values.push(sid);
            values.push(id);
            values.push(req.session.user.company_id);
            await pool.query(
              `UPDATE order_stops SET ${updates.join(', ')}
                WHERE id = $${j} AND order_id = $${j + 1} AND company_id = $${j + 2}`,
              values);
          }
        }
      } catch (e) { console.error('stop_milestones update hiba (a fuvar mentve):', e); }

      // Stopok kezelése — a orders.*_at mirror-mezőket a trigger frissíti.
      // A régi kliens (nincs stops-tömb) top-szintű loc_incarcare/loc_descarcare
      // szerkesztéskor a pickup#0/delivery#0 stopot upsertelünk (visszafelé
      // kompat). Új kliens teljes stops-tömböt küld → replaceStopsForOrder.
      try {
        if (hasStopsPayload) {
          const norm = orderStops.normalizeStops(o);
          await orderStops.replaceStopsForOrder(pool, id, req.session.user.company_id, norm);
        } else if (hasTopStopFields) {
          await orderStops.syncSingleStopFromTopFields(pool, id, req.session.user.company_id, o);
        }
      } catch (e) { console.error('order-stops update hiba (a fuvar mentve):', e); }

      // ha a státusz elhagyja a Raktarban-t (kézi váltás is), az aktív
      // raktári tétel kiadva — ne ragadjon bent a Raktár fülön
      if (o.status !== undefined && o.status !== 'Raktarban') {
        await pool.query(
          `UPDATE warehouse_items SET status = 'Kiadva', released_at = NOW()
           WHERE company_id = $1 AND order_id = $2 AND status = 'Raktarban'`,
          [req.session.user.company_id, id]).catch((e) => console.error('warehouse release hiba:', e));
      }
      return res.json({ result: { ok: true } });

    } catch (err) {
      console.error('comUpdate hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

// ─────────────────────────────────────────────────────────────
// resetOrderMilestones(orderId, { scope })
//   Admin/Manager only. A beragadt fuvarok javítására — pl. régi
//   menetlevél-beküldés auto-Finalizat-ra váltotta a fuvart, pedig
//   a driver még nem rögzítette a valódi lerakást.
//   `scope`:
//     'unload'  — a lerakó ág RESETEL: sosit_descarcare_at + descarcat_at
//                 NULL-ra (mind orders, mind order_stops delivery-eken),
//                 és ha a státusz Finalizat, akkor In Curs-ra vissza.
//                 (A felrakó megmarad, a driver csak a lerakást újranyomja.)
//     'all'     — mind a 4 milestone NULL (arrive/done pickup+delivery), és
//                 ha volt Finalizat, akkor Alocat/In Curs-ra vissza a
//                 driver-hozzárendelés függvényében. Ritkán kell.
//   Multi-tenant: mindig cégre szűrt UPDATE. Audit-naplózva.
// ─────────────────────────────────────────────────────────────
handlers.resetOrderMilestones = async function (req, res, args) {
  try {
    if (!req.session.user || !['Admin', 'Manager'].includes(req.session.user.pozicio)) {
      return res.json({ result: { ok: false, err: 'Acces interzis' } });
    }
    const orderId = String((args && args[0]) || '').trim();
    const scope = String((args && args[1] && args[1].scope) || 'unload').toLowerCase();
    if (!orderId) return res.json({ result: { ok: false, err: 'ID-ul este obligatoriu.' } });
    if (!['unload', 'all'].includes(scope)) {
      return res.json({ result: { ok: false, err: 'Scope invalid.' } });
    }
    const cid = req.session.user.company_id;

    // Tulajdon-ellenőrzés (cégre szűrve) — belső driver-owned döntéshez is kell
    const chk = await pool.query(
      `SELECT id, status, email_sofer FROM orders WHERE id = $1 AND company_id = $2`,
      [orderId, cid]);
    if (!chk.rows.length) return res.json({ result: { ok: false, err: 'Transportul nu a fost gasit.' } });
    const row = chk.rows[0];
    if (row.status === 'Anulat') {
      return res.json({ result: { ok: false, err: 'Cursa este anulată.' } });
    }

    // 1) order_stops resetel (ha van) — a mirror-trigger utána a orders.*_at-ot
    //    automatikusan NULL-ra hozza. Ha nincs egy stop se, a 2) lépés
    //    állítja a orders.*_at-ot direktben.
    if (scope === 'unload') {
      await pool.query(
        `UPDATE order_stops
            SET arrived_at = NULL,
                done_at = NULL,
                waybilled_at = NULL,
                updated_at = NOW()
          WHERE order_id = $1 AND company_id = $2 AND kind = 'delivery'`,
        [orderId, cid]);
      await pool.query(
        `UPDATE orders
            SET sosit_descarcare_at = NULL,
                descarcat_at = NULL,
                updated_at = NOW()
          WHERE id = $1 AND company_id = $2`,
        [orderId, cid]);
    } else {
      // 'all' — teljes reset
      await pool.query(
        `UPDATE order_stops
            SET arrived_at = NULL,
                done_at = NULL,
                waybilled_at = NULL,
                updated_at = NOW()
          WHERE order_id = $1 AND company_id = $2`,
        [orderId, cid]);
      await pool.query(
        `UPDATE orders
            SET sosit_incarcare_at = NULL,
                incarcat_at = NULL,
                sosit_descarcare_at = NULL,
                descarcat_at = NULL,
                updated_at = NOW()
          WHERE id = $1 AND company_id = $2`,
        [orderId, cid]);
    }

    // 2) Státusz visszaléptetés — a fuvar-lezárást a driver kezébe adjuk.
    //    Finalizat → In Curs (mert a legalább felrakás már megtörtént;
    //    a driver most csak a lerakást fogja megnyomni). 'all' esetében
    //    ha nincs milestone, a fuvar státusza az eredeti hozzárendelés
    //    szerint (Alocat, ha van email_sofer; Extern; egyébként Disponibil).
    let newStatus = row.status;
    if (row.status === 'Finalizat') newStatus = 'In Curs';
    if (scope === 'all') {
      newStatus = row.email_sofer ? 'Alocat' : (row.status === 'Extern' ? 'Extern' : 'Disponibil');
    }
    if (newStatus !== row.status) {
      await pool.query(
        `UPDATE orders SET status = $1, finalized_at = NULL, updated_at = NOW()
          WHERE id = $2 AND company_id = $3`,
        [newStatus, orderId, cid]);
    }

    // Audit — best-effort
    try {
      const audit = require('../lib/audit');
      await audit.fromReq(req, 'order.reset_milestone', 'order', orderId, { scope, prev_status: row.status, new_status: newStatus });
    } catch (_) { /* audit hiánya nem buktatja a fő műveletet */ }

    return res.json({ result: { ok: true, status: newStatus } });
  } catch (err) {
    console.error('resetOrderMilestones hiba:', err);
    return res.json({ result: { ok: false, err: 'Eroare de server' } });
  }
};

handlers.comDelete = async function (req, res, args) {
    try {
      if (!req.session.user || !['Admin', 'Manager'].includes(req.session.user.pozicio)) {
        return res.json({ result: { ok: false, err: 'Acces interzis' } });
      }
      // Granulált jog: a Manager csak akkor anulálhat fuvart, ha az admin az
      // 'orders_delete' jogot megadta neki. Az Admin mindig átmegy.
      if (req.session.user.pozicio === 'Manager') {
        const allowed = await hasPerm(pool, req.session.user.company_id, req.session.user.id, 'orders_delete');
        if (!allowed) return res.json({ result: { ok: false, err: 'Acces interzis' } });
      }
      const id = String(args[0] || '').trim();
      if (!id) {
        return res.json({ result: { ok: false, err: 'ID-ul este obligatoriu.' } });
      }
      const check = await pool.query(
        'SELECT id, status FROM orders WHERE id = $1 AND company_id = $2',
        [id, req.session.user.company_id]
      );
      if (!check.rows.length) {
        return res.json({ result: { ok: false, err: 'Transportul nu a fost gasit sau acces interzis.' } });
      }
      // Soft delete: a fuvart SOHA nem töröljük fizikailag — csak 'Anulat'-ra állítjuk.
      // Marad látható a listában, de nem szerkeszthető/újraosztható tovább.
      if (check.rows[0].status === 'Anulat') {
        // Idempotens: már anulált fuvar → kecses visszajelzés, nem hiba.
        return res.json({ result: { ok: true, err: 'Transportul este deja anulat.' } });
      }
      const r = await pool.query(
        "UPDATE orders SET status = 'Anulat', updated_at = NOW() WHERE id = $1 AND company_id = $2",
        [id, req.session.user.company_id]);
      if (r.rowCount === 0) {
        return res.json({ result: { ok: false, err: 'Transportul nu a fost gasit.' } });
      }
      // Ha raktárban volt és van 'Bent' tétel, oldjuk fel (ne ragadjon bent).
      await pool.query(
        "UPDATE warehouse_items SET status = 'Kiadva', released_at = NOW() WHERE order_id = $1 AND company_id = $2 AND status = 'Bent'",
        [id, req.session.user.company_id]).catch(() => {});
      audit.fromReq(req, 'order.cancel', 'order', id);   // best-effort audit
      return res.json({ result: { ok: true } });
    } catch (err) {
      console.error('comDelete hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

// A fuvar top-szintű sofőr/jármű mezőit az AKTÍV (legutolsó leg_number) leghez
// igazítja. Így a leg-szintű újraosztás (addOrderLeg) vagy egy leg törlése után
// is a helyes sofőr marad az orders.email_sofer-ben — ez az IGAZSÁGFORRÁS a
// sofőr-nézethez (getMySoferOrders) és a listához. A státuszt NEM mozgatja
// (azt a dropdown / handover kezeli). Ha nincs leg, érintetlenül hagyja.
async function syncOrderTopFromActiveLeg(cid, orderId, dbc) {
  const q = dbc || pool;
  const lr = await q.query(
    `SELECT sofer_type, email_sofer, nume_sofer, firma_extern, rendszam_camion, rendszam_remorca
       FROM order_legs WHERE order_id = $1 ORDER BY leg_number DESC LIMIT 1`,
    [orderId]);
  if (!lr.rows.length) return;
  const l = lr.rows[0];
  await q.query(
    `UPDATE orders SET
       sofer_type = $3, email_sofer = $4, nume_sofer = $5, firma_extern = $6,
       rendszam_camion = $7, rendszam_remorca = $8, updated_at = NOW()
     WHERE id = $1 AND company_id = $2`,
    [orderId, cid,
     l.sofer_type || null,
     l.email_sofer ? String(l.email_sofer).trim().toLowerCase() : null,
     l.nume_sofer || null,
     l.firma_extern || null,
     l.rendszam_camion || null,
     l.rendszam_remorca || null]);
}

handlers.addOrderLeg = async function (req, res, args) {
    try {
      if (!req.session.user || !['Admin', 'Manager'].includes(req.session.user.pozicio)) {
        return res.json({ result: { ok: false, err: 'Acces interzis' } });
      }
      const orderId = String(args[0] || '').trim();
      const leg = args[1] || {};
      if (!orderId) return res.json({ result: { ok: false, err: 'ID-ul transportului este obligatoriu.' } });
      const orderCheck = await pool.query(
        'SELECT id FROM orders WHERE id = $1 AND company_id = $2',
        [orderId, req.session.user.company_id]
      );
      if (!orderCheck.rows.length) return res.json({ result: { ok: false, err: 'Transportul nu a fost gasit sau acces interzis.' } });
      const legNumR = await pool.query(
        'SELECT COALESCE(MAX(leg_number), 0) + 1 AS next_num FROM order_legs WHERE order_id = $1',
        [orderId]
      );
      const legNum = legNumR.rows[0].next_num;
      await pool.query(
        `INSERT INTO order_legs
           (order_id, leg_number, sofer_type, email_sofer, nume_sofer, firma_extern,
            rendszam_camion, rendszam_remorca, loc_preluare, data_preluare, company_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          orderId, legNum,
          leg.sofer_type || null, leg.email_sofer || null, leg.nume_sofer || null, leg.firma_extern || null,
          leg.rendszam_camion ? leg.rendszam_camion.toUpperCase() : null,
          leg.rendszam_remorca ? leg.rendszam_remorca.toUpperCase() : null,
          leg.loc_preluare || null, leg.data_preluare || null,
          req.session.user.company_id
        ]
      );
      // Az új leg az aktív szakasz → a fuvar top-szintű sofőr/jármű mezői
      // kövessék (különben a sofőr-nézet a régi sofőrt mutatná).
      await syncOrderTopFromActiveLeg(req.session.user.company_id, orderId);
      return res.json({ result: { ok: true, leg_number: legNum } });
    } catch (err) {
      console.error('addOrderLeg hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

handlers.deleteOrderLeg = async function (req, res, args) {
    try {
      if (!req.session.user || !['Admin', 'Manager'].includes(req.session.user.pozicio)) {
        return res.json({ result: { ok: false, err: 'Acces interzis' } });
      }
      const legId = parseInt(args[0], 10);
      if (!legId) return res.json({ result: { ok: false, err: 'ID-ul tronsonului este obligatoriu.' } });
      const r = await pool.query(
        `DELETE FROM order_legs
         USING orders
         WHERE order_legs.id = $1
           AND order_legs.order_id = orders.id
           AND orders.company_id = $2
         RETURNING order_legs.order_id`,
        [legId, req.session.user.company_id]
      );
      if (r.rowCount === 0) return res.json({ result: { ok: false, err: 'Nu a fost gasit sau acces interzis.' } });
      // A törlés után a megmaradó legutolsó leg lesz az aktív → top-szint igazítása.
      await syncOrderTopFromActiveLeg(req.session.user.company_id, r.rows[0].order_id);
      return res.json({ result: { ok: true } });
    } catch (err) {
      console.error('deleteOrderLeg hiba:', err);
      return res.json({ result: { ok: false, err: 'Eroare de server' } });
    }
  };

// ─── Ügyfél tracking-link (publikus követő-oldal tokenje) ───
// A token kérésre generálódik és újrafelhasználódik. Funkció-kapcsoló:
// company_features 'tracking' (hiányzó sor = engedélyezett).
const _trkCrypto = require('crypto');
handlers.getTrackingLink = async function (req, res, args) {
  try {
    if (!req.session.user || !['Admin', 'Manager'].includes(req.session.user.pozicio)) {
      return res.json({ result: { ok: false, err: 'Acces interzis' } });
    }
    const cid = req.session.user.company_id;
    const orderId = String(args[0] || '').trim();

    // Előfizetés-kapcsoló (szerveroldali gate is, mint az útvonaltervezésnél)
    const fr = await pool.query(
      "SELECT enabled FROM company_features WHERE company_id = $1 AND feature_key = 'tracking'", [cid]);
    if (fr.rows.length && fr.rows[0].enabled === false) {
      return res.json({ result: { ok: false, err: 'Link-ul de urmarire pentru client nu este abonat la aceasta firma.' } });
    }

    const or = await pool.query(
      'SELECT id, tracking_token FROM orders WHERE id = $1 AND company_id = $2', [orderId, cid]);
    if (!or.rows.length) return res.json({ result: { ok: false, err: 'Transportul nu a fost gasit' } });

    let token = or.rows[0].tracking_token;
    if (!token) {
      token = _trkCrypto.randomBytes(16).toString('hex');
      await pool.query('UPDATE orders SET tracking_token = $1 WHERE id = $2 AND company_id = $3',
        [token, orderId, cid]);
    }
    return res.json({ result: { ok: true, token } });
  } catch (err) {
    console.error('getTrackingLink hiba:', err);
    return res.json({ result: { ok: false, err: 'Eroare de server' } });
  }
};

// ─── Diszpécser-tervezőtábla (jármű×nap rács) ────────────────
// getPlannerData: vontatók + a látható időablakba eső fuvarok.
// plannerAssign: drag&drop kiosztás — jármű és/vagy felrakó-dátum állítása.
handlers.getPlannerData = async function (req, res, args) {
  try {
    if (!req.session.user || !['Admin', 'Manager'].includes(req.session.user.pozicio)) {
      return res.json({ result: { ok: false, err: 'Acces interzis' } });
    }
    const cid = req.session.user.company_id;
    const a = Array.isArray(args) ? (args[0] || {}) : (args || {});
    const from = a.from || new Date().toISOString().slice(0, 10);
    const to = a.to || from;

    const vehR = await pool.query(
      `SELECT id, rendszam, marca, model FROM vehicles
       WHERE company_id = $1 AND tip = 'Vontato' AND activ = TRUE ORDER BY rendszam`,
      [cid]
    );
    // Carrier járművek (alvállalkozói portálról beküldöttek) — best-effort, ha a tábla
    // még nem létezik (pl. carriers-ap.sql migráció még nem futott), üres tömböt adunk.
    let carrierVehRows = [];
    try {
      const carrierVehR = await pool.query(
        `SELECT cv.id, cv.rendszam_camion AS rendszam, cv.rendszam_remorca,
                cv.marca, cv.model, cv.sofer_nev, cv.sofer_tel,
                cv.trailer_kind, cv.cargo_length_cm, cv.cargo_width_cm, cv.cargo_height_cm,
                c.nev AS carrier_nev
         FROM carrier_vehicles cv
         JOIN carriers c ON c.id = cv.carrier_id
         WHERE cv.company_id = $1
         ORDER BY c.nev, cv.rendszam_camion`,
        [cid]
      );
      carrierVehRows = carrierVehR.rows;
    } catch (cvErr) {
      console.warn('getPlannerData: carrier_vehicles lekérdezés sikertelen:', cvErr.message);
    }
    // MINDEN aktív (nem Finalizat/Anulat) fuvar — függetlenül a dátumtól, hogy a
    // korábbi/jövőbeli vagy dátum nélküli, még folyamatban lévő fuvar se tűnjön el
    // az ablakból (a kiosztatlanok a pool-ba, a kiosztottak a járműsorba kerülnek).
    // Plusz a dátumozott fuvarok (beleértve a Finalizat-ot is) az aktuális ablakban.
    const ordR = await pool.query(
      `SELECT id, client, ref, loc_incarcare, loc_descarcare, data_incarcare, data_descarcare,
              status, rendszam_camion, rendszam_remorca, nume_sofer, email_sofer,
              handover_type, handover_loc, firma_incarcare, firma_descarcare
       FROM orders
       WHERE company_id = $1 AND status <> 'Anulat'
         AND (
           status IN ('Disponibil','Alocat','In Curs','Extern','Parkolt','Raktarban')
           OR (data_incarcare IS NOT NULL AND data_incarcare <= $3::date
               AND COALESCE(data_descarcare, data_incarcare) >= $2::date)
         )
       ORDER BY data_incarcare NULLS LAST, created_at DESC
       LIMIT 400`,
      [cid, from, to]
    );
    // tanult rakodási / ürítési idő a partner-cégnél (GPS-ből, medián) — best-effort
    try {
      const sd = require('../lib/siteDwell');
      const dw = await sd.stats(cid);
      for (const o of ordR.rows) {
        const a = sd.lookup(dw, 'pickup', o.firma_incarcare), b = sd.lookup(dw, 'delivery', o.firma_descarcare);
        if (a) o.dwell_load = a;
        if (b) o.dwell_unload = b;
      }
    } catch (_) { /* nincs adat — a tervezőtábla enélkül is működik */ }
    return res.json({ result: { ok: true, vehicles: vehR.rows, orders: ordR.rows, carrierVehicles: carrierVehRows } });
  } catch (err) {
    console.error('getPlannerData hiba:', err);
    return res.json({ result: { ok: false, err: 'Eroare de server' } });
  }
};

// args: [orderId, fields] — csak a megadott mezők változnak:
//   rendszam_camion: string = kiosztás, null = kiosztás törlése, HIÁNYZIK = marad
//   data_incarcare / data_descarcare: sáv-mozgatás, -átméretezés (Gantt)
handlers.plannerAssign = async function (req, res, args) {
  try {
    if (!req.session.user || !['Admin', 'Manager'].includes(req.session.user.pozicio)) {
      return res.json({ result: { ok: false, err: 'Acces interzis' } });
    }
    const cid = req.session.user.company_id;
    const orderId = String(args[0] || '').trim();
    const f = args[1] || {};

    // Anulált fuvar zárolása: nem osztható ki / nem aktiválható újra.
    const stCheck = await pool.query(
      'SELECT status FROM orders WHERE id = $1 AND company_id = $2',
      [orderId, cid]);
    if (!stCheck.rows.length) {
      return res.json({ result: { ok: false, err: 'Transportul nu a fost gasit' } });
    }
    if (stCheck.rows[0].status === 'Anulat') {
      return res.json({ result: { ok: false, err: 'Transportul este anulat și nu mai poate fi modificat.' } });
    }

    const sets = ['updated_at = NOW()'];
    const params = [orderId, cid];
    let pairedDriver = null;
    let pairedTrailer = null;
    let releaseWarehouse = false;
    if (Object.prototype.hasOwnProperty.call(f, 'rendszam_camion')) {
      const rendszam = f.rendszam_camion ? String(f.rendszam_camion).trim().toUpperCase() : null;
      if (rendszam) {
        // a jármű a saját cégé legyen
        const vr = await pool.query(
          `SELECT id FROM vehicles WHERE company_id = $1 AND UPPER(rendszam) = $2 AND tip = 'Vontato'`,
          [cid, rendszam]);
        if (!vr.rows.length) return res.json({ result: { ok: false, err: 'Vehiculul nu a fost gasit.' } });

        // Auto-párosítás: ha a fuvaron még nincs sofőr, a járműhöz rendelt
        // belső sofőr is rákerül (státusz: Disponibil → Alocat).
        const cur = await pool.query(
          `SELECT email_sofer, sofer_type, status, rendszam_remorca FROM orders WHERE id = $1 AND company_id = $2`,
          [orderId, cid]);
        if (!cur.rows.length) return res.json({ result: { ok: false, err: 'Transportul nu a fost gasit' } });
        const co = cur.rows[0];
        let statusToAlocat = false;
        if (!co.email_sofer && co.sofer_type !== 'Extern') {
          const p = await autoPairDriverVehicle(cid, { rendszam_camion: rendszam, sofer_type: co.sofer_type });
          if (p.autoPaired === 'driver') {
            params.push('Intern'); sets.push('sofer_type = $' + params.length);
            params.push(p.email_sofer); sets.push('email_sofer = $' + params.length);
            params.push(p.nume_sofer); sets.push('nume_sofer = $' + params.length);
            if (co.status === 'Disponibil') statusToAlocat = true;
            pairedDriver = p.nume_sofer || p.email_sofer;
          }
        }
        // Vontató↔pótkocsi auto-párosítás: ha a fuvaron nincs pótkocsi,
        // a vontató alapértelmezett pótkocsiját töltjük.
        if (!co.rendszam_remorca) {
          const t = await autoPairTrailer(cid, rendszam);
          if (t) { params.push(t); sets.push('rendszam_remorca = $' + params.length); pairedTrailer = t; }
        }
        // Leadott áru folytatása: kiosztással újra Alocat; a raktári tétel
        // kiadása a sikeres UPDATE UTÁN történik (lásd lentebb)
        if (['Parkolt', 'Raktarban'].includes(co.status)) {
          statusToAlocat = true;
          if (co.status === 'Raktarban') releaseWarehouse = true;
        }
        if (statusToAlocat) sets.push(`status = 'Alocat'`);
      }
      params.push(rendszam); sets.push('rendszam_camion = $' + params.length);
    }
    if (f.data_incarcare) { params.push(f.data_incarcare); sets.push('data_incarcare = $' + params.length); }
    if (f.data_descarcare) { params.push(f.data_descarcare); sets.push('data_descarcare = $' + params.length); }
    if (sets.length === 1) return res.json({ result: { ok: false, err: 'Niciun camp de modificat.' } });

    const r = await pool.query(
      `UPDATE orders SET ${sets.join(', ')} WHERE id = $1 AND company_id = $2`,
      params
    );
    if (!r.rowCount) return res.json({ result: { ok: false, err: 'Transportul nu a fost gasit' } });
    if (releaseWarehouse) {
      await pool.query(
        `UPDATE warehouse_items SET status = 'Kiadva', released_at = NOW()
         WHERE company_id = $1 AND order_id = $2 AND status = 'Raktarban'`,
        [cid, orderId]).catch((e) => console.error('warehouse release hiba:', e));
    }
    return res.json({ result: { ok: true, paired_driver: pairedDriver, paired_trailer: pairedTrailer } });
  } catch (err) {
    console.error('plannerAssign hiba:', err);
    return res.json({ result: { ok: false, err: 'Eroare de server' } });
  }
};

// ─── 💡 VISSZFUVAR-RADAR (a tervezőtábla adu-ász funkciója) ──
// A cég SAJÁT kiosztatlan fuvarjait párosítja a kamionok VÁRHATÓ
// pozíciójával: minden kiosztatlan fuvar felrakójához megkeresi, melyik
// kamion végez a legközelebb (az utolsó, a felrakó-dátum ELŐTT záruló
// fuvarjának lerakója alapján), és mikor szabadul. Távolság: légvonal
// (haversine) az ingyenes Photon-geokódolásból (geo_cache tábla).
function _haversineKm(a, b) {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const x = Math.sin(dLat / 2) ** 2
    + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(x)));
}

// Geokódolás cache-eléssel; kérésenként legfeljebb `budget` ÚJ Photon-hívás
// (fair-use) — ami kimarad, a következő betöltéskor pótlódik.
async function _geocodeCached(label, budget) {
  const norm = String(label || '').trim().toLowerCase().slice(0, 200);
  if (!norm) return null;
  const c = await pool.query('SELECT lat, lng FROM geo_cache WHERE label = $1', [norm]);
  if (c.rows.length) return c.rows[0].lat != null ? { lat: c.rows[0].lat, lng: c.rows[0].lng } : null;
  if (budget.left <= 0) { budget.skipped++; return null; }
  budget.left--;
  let lat = null, lng = null;
  try {
    const r = await fetch('https://photon.komoot.io/api/?q=' + encodeURIComponent(norm) + '&limit=1',
      { headers: { 'User-Agent': 'VallorSoft/1.0 (flottakezelo)' } });
    const d = await r.json().catch(() => ({}));
    const fe = (d.features || [])[0];
    if (fe && fe.geometry && Array.isArray(fe.geometry.coordinates)) {
      lng = fe.geometry.coordinates[0]; lat = fe.geometry.coordinates[1];
    }
  } catch (_) { /* sikertelen geokódolás is cache-elődik (NULL) */ }
  await pool.query(
    'INSERT INTO geo_cache (label, lat, lng) VALUES ($1,$2,$3) ON CONFLICT (label) DO NOTHING',
    [norm, lat, lng]).catch(() => {});
  return lat != null ? { lat, lng } : null;
}

handlers.getPlannerMatches = async function (req, res, args) {
  try {
    if (!req.session.user || !['Admin', 'Manager'].includes(req.session.user.pozicio)) {
      return res.json({ result: { ok: false, err: 'Acces interzis' } });
    }
    const cid = req.session.user.company_id;
    if (!(await featureEnabled(cid, 'visszfuvar-radar')))
      return res.json({ result: { ok: true, matches: [], pending: 0, _disabled: true } });

    // Aktív fuvarok (kiosztott: pozíció-becsléshez és foglaltsághoz;
    // kiosztatlan: ezekhez keresünk kamiont)
    const or = await pool.query(
      `SELECT id, client, loc_incarcare, loc_descarcare, data_incarcare, data_descarcare,
              status, rendszam_camion, suly_kg, load_type
       FROM orders
       WHERE company_id = $1 AND status NOT IN ('Anulat','Finalizat')
       ORDER BY data_incarcare NULLS LAST LIMIT 300`, [cid]);
    const orders = or.rows;
    const unassigned = orders.filter((o) => !o.rendszam_camion && o.loc_incarcare);
    if (!unassigned.length) return res.json({ result: { ok: true, matches: [], pending: 0 } });

    // Élő GPS-pozíciók (ha be van kötve a CargoTrack) — a kamion VÁRHATÓ
    // pozíciójának pontosabb becslése, ha nincs (vagy már lezárult) az
    // utolsó fuvarja. A közös 30 mp-es cache-ből jön (Vezérlőpulttal osztva).
    const livePos = {};
    try {
      const pos = await getPositions(cid);
      (pos.positions || []).forEach((p) => {
        if (p.lat != null && p.lng != null) livePos[String(p.rendszam).toUpperCase()] = p;
      });
    } catch (e) { console.error('radar GPS hiba:', e); }

    // Kamiononként az ütemterv (kiosztott fuvarok idő szerint)
    const byVeh = new Map();
    orders.filter((o) => o.rendszam_camion).forEach((o) => {
      const k = o.rendszam_camion.toUpperCase();
      if (!byVeh.has(k)) byVeh.set(k, []);
      byVeh.get(k).push(o);
    });
    byVeh.forEach((list) => list.sort((a, b) =>
      String(a.data_incarcare || '9999') < String(b.data_incarcare || '9999') ? -1 : 1));

    const budget = { left: 12, skipped: 0 };   // max. 12 új geokódolás / kérés
    const day = (d) => (d ? String(d).slice(0, 10) : null);
    const dms = (s) => new Date(s + 'T12:00:00').getTime();
    // Valódi átfedés — az él-érintkezés NEM az: ha a kamion aznap lerak,
    // amikor az új fuvar felrakója van (vagy fordítva), az belefér.
    const overlapsStrict = (o, from, to) => {
      const s = day(o.data_incarcare), e = day(o.data_descarcare) || s;
      if (!s || !from) return false;
      const end = to || from;
      const shFrom = s > from ? s : from;
      const shTo = e < end ? e : end;
      if (shFrom > shTo) return false;                              // nincs közös nap
      const days = Math.round((dms(shTo) - dms(shFrom)) / 86400000) + 1;
      if (days === 1 && s !== from && (e === from || s === end)) return false; // él-érintkezés
      return true;
    };

    const today = new Date().toISOString().slice(0, 10);
    const matches = [];
    for (const u of unassigned.slice(0, 20)) {            // a 20 legkorábbi kiosztatlan
      const uGeo = await _geocodeCached(u.loc_incarcare, budget);
      if (!uGeo) continue;
      const uFrom = day(u.data_incarcare);
      const uTo = day(u.data_descarcare) || uFrom;
      const uW = Number(u.suly_kg) || 0;
      const sugg = [];
      for (const [rendszam, list] of byVeh) {
        // Az átfedő fuvar NEM kizáró ok (lehet részrakomány) — csak jelezzük
        const ovl = uFrom ? list.filter((o) => overlapsStrict(o, uFrom, uTo)) : [];
        // pozíció-becslés: az utolsó, a felrakás ELŐTT (vagy dátum nélkül:
        // bármikor) záruló fuvar lerakója; ha csak átfedő fuvarja van,
        // annak felrakója a viszonyítási pont
        const before = uFrom ? list.filter((o) => (day(o.data_descarcare) || day(o.data_incarcare) || '') <= uFrom) : list;
        let last = before[before.length - 1];
        let honnan = last ? last.loc_descarcare : null;
        if (!honnan && ovl.length && ovl[0].loc_incarcare) { last = ovl[0]; honnan = last.loc_incarcare; }

        // Élő GPS preferálása: ha a kamionnak nincs viszonyítási fuvarja,
        // VAGY az utolsó fuvara már (a mai napig) lezárult, a valós GPS-
        // pozíció a legjobb becslés — és nem fogyaszt geokódolási keretet.
        const lp = livePos[rendszam];
        const lastDrop = last ? (day(last.data_descarcare) || day(last.data_incarcare)) : null;
        const useLive = lp && (!last || !honnan || (lastDrop && lastDrop <= today));
        let vGeo = null, live = false, honnanLabel = honnan;
        if (useLive) {
          vGeo = { lat: Number(lp.lat), lng: Number(lp.lng) };
          live = true; honnanLabel = '📍 élő GPS';
        } else if (honnan) {
          vGeo = await _geocodeCached(honnan, budget);
        }
        if (!vGeo) continue;

        // Részrakomány-súly: az átfedő fuvarok + az új fuvar együttes súlya;
        // ha túllépi a pótkocsi rakható tömegét, figyelmeztetünk (NEM zárjuk ki).
        let ovlW = 0; ovl.forEach((o) => { ovlW += Number(o.suly_kg) || 0; });
        const totalW = uW + ovlW;
        sugg.push({
          rendszam,
          km: _haversineKm(uGeo, vGeo),
          honnan: honnanLabel,
          live,
          szabad_tol: live ? null : (last ? (day(last.data_descarcare) || day(last.data_incarcare)) : null),
          utolso_fuvar: last ? last.id : null,
          atfedes: ovl.length,        // hány fuvarja fedi az időablakot
          suly_kg: totalW || null,    // együttes részrakomány-súly (kg)
          weight_warn: ovl.length > 0 && totalW > MAX_PARTIAL_PAYLOAD_KG,
          // az átfedő fuvar FTL (teljes rakomány) — részrakomány NEM fér fel
          ftl_conflict: ovl.some((o) => o.load_type === 'FTL'),
        });
      }
      // átfedés nélküli javaslatok elöl, azon belül a legkisebb üresjárat
      sugg.sort((a, b) => (a.atfedes ? 1 : 0) - (b.atfedes ? 1 : 0) || a.km - b.km);
      if (sugg.length) matches.push({ order_id: u.id, loc_incarcare: u.loc_incarcare,
        data_incarcare: day(u.data_incarcare), client: u.client, suggestions: sugg.slice(0, 3) });
    }
    // legjobb találatok elöl (átfedés nélkül, legkisebb üresjárat)
    matches.sort((a, b) =>
      (a.suggestions[0].atfedes ? 1 : 0) - (b.suggestions[0].atfedes ? 1 : 0)
      || a.suggestions[0].km - b.suggestions[0].km);
    return res.json({ result: { ok: true, matches, pending: budget.skipped } });
  } catch (err) {
    console.error('getPlannerMatches hiba:', err);
    return res.json({ result: { ok: true, matches: [], pending: 0 } }); // radar-hiba ne törje a táblát
  }
};

// ─── Törölt (Anulat) fuvarok listája (külön almenü) ───
// A comList a fő fuvarlistáról KIZÁRJA az Anulat státuszú fuvarokat — azok a
// „Törölt fuvarok" almenüben jelennek meg (visszaállítási lehetőséggel).
// Csak Admin/Manager, cégre szűrt, olvasás.
handlers.getCancelledOrders = async function (req, res, args) {
  try {
    if (!req.session.user || !['Admin', 'Manager'].includes(req.session.user.pozicio)) {
      return res.json({ result: [] });
    }
    const cid = req.session.user.company_id;
    const r = await pool.query(
      `SELECT o.id, o.fuvar_no, o.client, o.ref, o.loc_incarcare, o.loc_descarcare,
              o.pret, o.km, o.status,
              o.nume_sofer, o.rendszam_camion,
              o.created_at, o.updated_at
         FROM orders o
        WHERE o.company_id = $1 AND o.status = 'Anulat'
        ORDER BY o.updated_at DESC NULLS LAST, o.created_at DESC
        LIMIT 500`,
      [cid]
    );
    return res.json({ result: r.rows });
  } catch (err) {
    console.error('getCancelledOrders hiba:', err);
    return res.json({ result: [] });
  }
};

// ─── Anulált fuvar visszaállítása (Anulat → Disponibil) ───
// Admin/Manager, cégre szűrt, audit. A raktári tétel/kiosztás nem áll vissza —
// a fuvar üres, kiosztható állapotba kerül; a szerkesztő nyithatja tovább.
handlers.restoreOrder = async function (req, res, args) {
  try {
    if (!req.session.user || !['Admin', 'Manager'].includes(req.session.user.pozicio)) {
      return res.json({ result: { ok: false, err: 'Acces interzis' } });
    }
    if (req.session.user.pozicio === 'Manager') {
      const allowed = await hasPerm(pool, req.session.user.company_id, req.session.user.id, 'orders_delete');
      if (!allowed) return res.json({ result: { ok: false, err: 'Acces interzis' } });
    }
    const id = String((args && args[0]) || '').trim();
    if (!id) return res.json({ result: { ok: false, err: 'ID-ul este obligatoriu.' } });
    const check = await pool.query(
      'SELECT id, status FROM orders WHERE id = $1 AND company_id = $2',
      [id, req.session.user.company_id]
    );
    if (!check.rows.length) return res.json({ result: { ok: false, err: 'Transportul nu a fost gasit sau acces interzis.' } });
    if (check.rows[0].status !== 'Anulat') return res.json({ result: { ok: false, err: 'Transportul nu este anulat.' } });
    await pool.query(
      "UPDATE orders SET status = 'Disponibil', updated_at = NOW() WHERE id = $1 AND company_id = $2",
      [id, req.session.user.company_id]);
    audit.fromReq(req, 'order.restore', 'order', id);
    return res.json({ result: { ok: true } });
  } catch (err) {
    console.error('restoreOrder hiba:', err);
    return res.json({ result: { ok: false, err: 'Eroare de server' } });
  }
};

// ─── Fuvar-űrlap mező-javaslatok (Admin/Manager) ───
// A cég eddigi (nem Anulat) fuvarjaiba ugyanabba a mezőbe már beírt, NEM üres,
// egyedi értékek — a fuvar-kiíró/szerkesztő ebből kínál autocomplete-et
// gépelés közben (mint a menetlevél-szerkesztő getFuvarlevelFieldSuggestions).
// Csak olvasás, cégre szűrt, mezőnként max 300 érték.
handlers.getOrderFieldSuggestions = async function (req, res, args) {
  try {
    if (!req.session.user) return res.json({ result: {} });
    const me = req.session.user;
    if (!['Admin', 'Manager'].includes(me.pozicio)) return res.json({ result: {} });
    const cid = me.company_id;
    if (!cid) return res.json({ result: {} });
    // A cég ÖSSZES nem-Anulat fuvarából — top-szintű mezők + per-stop mezők
    // (order_stops.loc/firma) is bekerülnek, hogy egy multi-drop bevitel után
    // a következő fuvar autocompletéje is látja őket. Az uniós `loc` és `firma`
    // kulcs a kliens „bármelyik cím-/cégmező bárhonnan" javaslatához.
    const r = await pool.query(
      `WITH s AS (
         SELECT loc AS stop_loc, firma AS stop_firma
           FROM order_stops
          WHERE company_id = $1
       )
       SELECT
         array_agg(DISTINCT client)           FILTER (WHERE COALESCE(TRIM(client),'')           <> '') AS client,
         array_agg(DISTINCT ref)              FILTER (WHERE COALESCE(TRIM(ref),'')              <> '') AS ref,
         array_agg(DISTINCT loc_incarcare)    FILTER (WHERE COALESCE(TRIM(loc_incarcare),'')    <> '') AS loc_incarcare,
         array_agg(DISTINCT loc_descarcare)   FILTER (WHERE COALESCE(TRIM(loc_descarcare),'')   <> '') AS loc_descarcare,
         array_agg(DISTINCT firma_incarcare)  FILTER (WHERE COALESCE(TRIM(firma_incarcare),'')  <> '') AS firma_incarcare,
         array_agg(DISTINCT firma_descarcare) FILTER (WHERE COALESCE(TRIM(firma_descarcare),'') <> '') AS firma_descarcare,
         array_agg(DISTINCT nume_sofer)       FILTER (WHERE COALESCE(TRIM(nume_sofer),'')       <> '') AS nume_sofer,
         array_agg(DISTINCT firma_extern)     FILTER (WHERE COALESCE(TRIM(firma_extern),'')     <> '') AS firma_extern,
         array_agg(DISTINCT telefon_extern)   FILTER (WHERE COALESCE(TRIM(telefon_extern),'')   <> '') AS telefon_extern,
         array_agg(DISTINCT rendszam_camion)  FILTER (WHERE COALESCE(TRIM(rendszam_camion),'')  <> '') AS rendszam_camion,
         array_agg(DISTINCT rendszam_remorca) FILTER (WHERE COALESCE(TRIM(rendszam_remorca),'') <> '') AS rendszam_remorca,
         (SELECT array_agg(DISTINCT stop_loc)   FROM s WHERE COALESCE(TRIM(stop_loc),'')   <> '') AS stops_loc,
         (SELECT array_agg(DISTINCT stop_firma) FROM s WHERE COALESCE(TRIM(stop_firma),'') <> '') AS stops_firma
       FROM orders WHERE company_id = $1 AND status <> 'Anulat'`,
      [cid]
    );
    const row = r.rows[0] || {};
    const cap = (a) => (Array.isArray(a) ? a.filter(Boolean).sort((x, y) => String(x).localeCompare(String(y))).slice(0, 300) : []);
    // Uniós `loc` és `firma`: bármely helyszín-/cégmezőn beírt érték minden
    // ugyanolyan típusú mezőnél javasolt (a user kérése: „mostantól minden
    // lehetőségnél"). Kliens-oldalon a wizard/extra sorok ezt kérdezik le.
    const _mergeUniq = (...arrs) => {
      const set = new Set();
      arrs.forEach((a) => { if (Array.isArray(a)) a.forEach((v) => { if (v) set.add(String(v)); }); });
      return Array.from(set).sort((x, y) => x.localeCompare(y)).slice(0, 300);
    };
    return res.json({ result: {
      client:           cap(row.client),
      ref:              cap(row.ref),
      loc_incarcare:    cap(row.loc_incarcare),
      loc_descarcare:   cap(row.loc_descarcare),
      firma_incarcare:  cap(row.firma_incarcare),
      firma_descarcare: cap(row.firma_descarcare),
      nume_sofer:       cap(row.nume_sofer),
      firma_extern:     cap(row.firma_extern),
      telefon_extern:   cap(row.telefon_extern),
      rendszam_camion:  cap(row.rendszam_camion),
      rendszam_remorca: cap(row.rendszam_remorca),
      // Uniós kulcsok (top + minden per-stop bevitel): a kliens a wizard
      // step 2 + extra-stops mezőire ezeket használja, hogy egy multi-drop
      // fuvar 3. felrakóján is felkínálódjon az 1. felrakón beírt cím.
      loc:              _mergeUniq(row.loc_incarcare, row.loc_descarcare, row.stops_loc),
      firma:            _mergeUniq(row.firma_incarcare, row.firma_descarcare, row.stops_firma),
    } });
  } catch (err) {
    console.error('getOrderFieldSuggestions hiba:', err);
    return res.json({ result: {} });
  }
};

module.exports = handlers;
