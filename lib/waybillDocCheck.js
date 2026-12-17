// ============================================================
//  VallorSoft — lib/waybillDocCheck.js
//  Menetlevél dokumentum-csomag ellenőrzése — HELYBEN, AI és külső szolgáltató
//  NÉLKÜL (lib/docPrivacy: irat a saját szerverünkről nem megy ki).
//
//  SZABÁLY (a tulajdonos döntése, 2026-11-22):
//   • A menetlevélhez azoknak a fuvaroknak az iratai kellenek, amelyeknek a
//     LERAKÁSA a menetlevélen szerepel (puncte: Descarcare / role='unloading').
//     A menetlevélen lévő, de itt még nem lerakott fuvar NEM kell, és nem számít
//     elvégzettnek (⏳ folyamatban) — az irata annál a menetlevélnél kell, ahol
//     a lerakása szerepel.
//   • Fuvaronként: ügyfél-megrendelő + az ügyfélnek kiállított számla; ha a
//     fuvarnak alvállalkozója van (orders.carrier_id): + az alvállalkozónak
//     küldött megrendelő + az alvállalkozó számlája. Alvállalkozó nélkül ez a
//     kettő nem kell.
//   • A rendszer nem állít ki hivatalos iratot → mindegyik feltöltött PDF.
//   • Az ellenőrzés gomb nélkül, a háttérben fut, amíg a csomag nem teljes; a
//     felhasználó csak visszaigazol (✓ / ✗) — ebből tanul.
//
//  Módszer: a fuvar ISMERT adatait keressük a PDF szövegrétegében (fuvar-szám,
//  ügyfél-referencia, CUI, cégnév, összeg, rendszám, város, dátum) — súlyozott
//  pontszám → biztonság %.  Szkennelt PDF / fotó: „nem olvasható", kézi döntés.
// ============================================================
'use strict';

const crypto = require('crypto');
const { parseInvoiceText, normName, digits } = require('./invoiceText');
const { cityQuery } = require('./stopMatch');

const SLOTS = ['client_order', 'client_invoice', 'carrier_order', 'carrier_invoice'];
// A kötelező-csomag ellenőrzésébe bevont iratfajták (a CMR, POD-fotó, GPS-útvonal stb. nem).
const GENERIC_TYPES = new Set(['other', '', 'order_doc']);
const CHECK_TYPES = new Set(['order_doc', 'order', 'invoice', 'assignment', 'other', 'contract', '']);
const OK_CONF = 85;        // e fölött ✅ zöld
const REVIEW_CONF = 50;    // e fölött 🟡 megerősítés kell, alatta ❗ gyenge
const ASSIGN_MIN = 30;     // ennél kisebb pontszámmal nem párosítunk
const MAX_TEXT = 60000;    // a tárolt szöveg felső korlátja

// ── Szöveg-normalizálás ─────────────────────────────────────
function wordNorm(s) {
  return ' ' + String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
}
function compact(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');
}

// ── Mely fuvarok lerakása szerepel a menetlevélen ───────────
// puncte: [{ tip, role, orderId, stopId }], stopOrder: { stopId: orderId }
// → { required: [orderId], legacy: bool }  (legacy = a pontok nincsenek fuvarhoz kötve)
function unloadedOrderIds(puncte, stopOrder) {
  const list = Array.isArray(puncte) ? puncte : [];
  const so = stopOrder || {};
  const out = [];
  let tagged = false;
  for (const p of list) {
    if (!p || typeof p !== 'object') continue;
    const isUnload = p.role === 'unloading' || /^desc[aă]rcare$/i.test(String(p.tip || '').trim());
    if (!isUnload) continue;
    const oid = p.orderId ? String(p.orderId) : (p.stopId != null && so[String(p.stopId)] ? String(so[String(p.stopId)]) : null);
    if (!oid) continue;
    tagged = true;
    if (!out.includes(oid)) out.push(oid);
  }
  return { required: out, legacy: !tagged };
}

// ── Irat-fajta a szövegből ──────────────────────────────────
// Pontozás: a CÍMSOR (a fejléc egy sora, ami a kulcsszóval kezdődik) erős jel, a
// törzsben lévő jellemző mezők gyengébbek. A megrendelő fizetési feltételeiben
// („primirea facturii") előforduló „factura" szó NEM számla-jel. RO + HU + EN + DE.
const ORDER_KW = /comand[aă]\s+(de\s+)?transport|ordin\s+de\s+transport|transport\s*order|contract\s+de\s+transport|\bcomand[aă]\b|\bauftrag\b|megrendel|fuvarmegb[ií]z|zlecenie/i;
function _fold(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
// címsor-kezdetek (a sor elején, max. 15. sorig)
const INV_TITLE = /^\s*(factura(\s+fiscala)?|factura\s+proforma|invoice|tax\s+invoice|szamla|elektronikus\s+szamla|rechnung|faktura)\b/;
const ORD_TITLE_STRONG = /^\s*(comanda\s*(de\s+)?transport|comanda\s+ferma|ordin\s+de\s+transport|transport\s*order|order\s+for\s+transport|freight\s+order|contract\s+de\s+transport|fuvarmegbizas|fuvar\s*megbizas|megrendeles|megbizas|szallitasi\s+megbizas|transportauftrag|frachtauftrag|auftrag|zlecenie(\s+transportowe)?)\b/;
const ORD_TITLE_WEAK = /^\s*comanda\b/;
const INV_BODY = [
  /\b(cota|valoare|total)\s+tva\b|\btva\s*\(?\s*\d{1,2}\s*%/, /baza\s+(de\s+)?impozitare/, /total\s+(de\s+)?plata/,
  /data\s+(scadentei|scadenta)|\bscadenta\b/, /\bcumparator\b/, /\bfurnizor\b/, /\b(vat|afa)\b\s*\(?\s*\d{1,2}\s*%/,
  /teljesites\s+datuma|fizetesi\s+hatarido|szamla\s*(sorszama|kelte)/, /invoice\s+(no|number|date)|due\s+date/,
  /rechnungs(nummer|datum)|zahlungsziel/, /\bseria\b.{0,20}\bnr\b/, /\b(u\.?m\.?|cant\.?|pret\s+unitar)\b/,
];
const ORD_BODY = [
  /(loc(ul)?\s+(de\s+)?)?incarcare\s*[:\-]|loading\s*(place|address)?\s*[:\-]|felrakas|beladestelle|ladestelle/,
  /(loc(ul)?\s+(de\s+)?)?descarcare\s*[:\-]|unloading\s*(place|address)?\s*[:\-]|lerakas|entladestelle/,
  /nr\.?\s*(de\s+)?(auto|inmatriculare)|numar\s+auto|\brendszam|kennzeichen|truck\s+plate/,
  /\btransportator(ul)?\b|\bcarrier\b|\bfuvarozo\b|\bfrachtfuhrer\b/,
  /(pret|tarif)(ul)?\s+(de\s+)?transport|\bfreight\b|\bfuvardij\b|\bfrachtpreis\b/,
  /penalitat|conditii\s+(de\s+)?transport|cmr/,
  /\bmarfa\b|\bgoods\b|\baru\b|\bware\b/,
];
function textKindInfo(text, inv) {
  const t = String(text || '');
  if (!t.trim()) return { kind: null, strong: false, inv: 0, ord: 0 };
  const f = _fold(t);
  const lines = f.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const head = lines.slice(0, 15);
  let si = 0, so = 0, tInv = false, tOrd = false, tOrdStrong = false;
  for (const l of head) {
    if (!tInv && INV_TITLE.test(l)) { tInv = true; si += 6; }
    if (!tOrd && ORD_TITLE_STRONG.test(l)) { tOrd = true; tOrdStrong = true; so += 6; }
    else if (!tOrd && ORD_TITLE_WEAK.test(l) && !/^\s*comanda\s*:/.test(l)) { tOrd = true; so += 4; }
  }
  // hivatkozás-sor („Comanda: PO-123") a számla fejlécében → csak gyenge megrendelő-jel
  if (!tOrd && head.some((l) => /^\s*comanda\b/.test(l))) so += 1;
  if (inv && inv.invoice_no && /factur|invoice|szamla|rechnung|faktura/.test(f.slice(0, 1500))) si += 2;
  INV_BODY.forEach((re) => { if (re.test(f)) si += 1; });
  ORD_BODY.forEach((re) => { if (re.test(f)) so += 1; });
  if (!tOrd && ORDER_KW.test(f.slice(0, 1500))) so += 2;
  let kind = null;
  if (si >= 4 && si - so >= 2) kind = 'invoice';
  else if (so >= 4 && so - si >= 2) kind = 'order';
  else if (tInv && !tOrd) kind = 'invoice';
  else if (tOrd && !tInv) kind = 'order';
  // „erős" = címsor + egyértelmű többség: ilyenkor a tárolt típus is átírható
  const strong = !!kind && Math.abs(si - so) >= 4 && (kind === 'invoice' ? tInv : (tOrdStrong || (tOrd && so >= 6)));
  return { kind, strong, inv: si, ord: so };
}
function textKind(text, inv) { return textKindInfo(text, inv).kind; }

function typeHintKind(docType) {
  if (docType === 'invoice') return 'invoice';
  if (docType === 'assignment' || docType === 'order' || docType === 'contract') return 'order';
  return null;
}

// ── Összeg keresése a szövegben (1500 → „1500", „1.500", „1 500", „1,500.00") ──
function amountIn(text, amount) {
  const n = Number(amount);
  if (!isFinite(n) || n <= 0) return false;
  const vals = [n, Math.round(n * 1.21 * 100) / 100];
  return vals.some((v) => {
    const int = Math.floor(v), cents = Math.round((v - int) * 100);
    const s = String(int);
    const grouped = s.replace(/\B(?=(\d{3})+(?!\d))/g, '[ ., ]?');
    const dec = cents ? '[.,]' + String(cents).padStart(2, '0') : '(?:[.,]00)?';
    const re = new RegExp('(^|[^\\d.,])' + grouped + dec + '(?![\\d])');
    return re.test(text);
  });
}
function dateIn(text, iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  if (!m) return false;
  const [, y, mo, d] = m;
  const pats = [y + '-' + mo + '-' + d, d + '.' + mo + '.' + y, d + '/' + mo + '/' + y, d + '-' + mo + '-' + y,
    (+d) + '.' + (+mo) + '.' + y];
  return pats.some((p) => text.includes(p));
}
function cityIn(wtext, loc) {
  const c = wordNorm(cityQuery(loc)).trim();
  return c.length >= 3 && wtext.includes(' ' + c + ' ');
}

// ── Tanulás: a referencia felirata ügyfelenként ─────────────
// A ✓-zott iratból megjegyezzük, milyen felirat után áll az ügyfél referenciája /
// a fuvar-szám (pl. „Nr. comandă:"). A következő iratnál ebből a felirat utáni
// értéket kiolvassuk és a fuvarral vetjük össze → ugyanazon ügyfél MÁSIK fuvarjának
// irata is kiszűrhető.
function _plain(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, ''); }
function _reEsc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function partyKey(order, side) {
  if (side === 'carrier') return order.carrier_id ? 'carrier:' + order.carrier_id : null;
  if (order.client_id) return 'client:' + order.client_id;
  const n = normName(order.client_denumire || order.client);
  return n ? 'client:' + n.slice(0, 80) : null;
}
// A szövegben az érték előtti felirat (ugyanabban a sorban) → normalizált címke vagy null.
function learnLabel(text, value) {
  const v = compact(value);
  if (v.length < 4) return null;
  const chars = v.split('').map(_reEsc).join('[\\s\\-./]*');
  const t = _plain(text);
  const m = new RegExp(chars, 'i').exec(t);
  if (!m) return null;
  const lineStart = t.lastIndexOf('\n', m.index) + 1;
  const before = t.slice(lineStart, m.index).slice(-30);
  const label = wordNorm(before).trim().split(' ').filter((w) => /[a-z]/.test(w)).slice(-4).join(' ');
  return label.length >= 2 ? label : null;
}
// A felirat utáni értékek a szövegben.
function valuesAfterLabel(text, label) {
  const words = String(label || '').split(' ').filter(Boolean);
  if (!words.length) return [];
  const re = new RegExp('(?:^|[^a-z0-9])' + words.map(_reEsc).join('[^a-z0-9]+') + '[^a-z0-9]{0,8}([a-z0-9][a-z0-9\\-/.]{2,30})', 'gi');
  const out = [];
  const t = _plain(text);
  let m;
  while ((m = re.exec(t))) { const v = compact(m[1]); if (/\d/.test(v) && !out.includes(v)) out.push(v); }
  return out;
}
// Két referencia ugyanaz-e? A felirat utáni értékben a „Nr"/„No" előtag, az elválasztók
// („8228-26" ↔ „8228/26") és a hozzáragadt felirat-maradék ne okozzon hamis eltérést.
function _refCore(v) { return compact(v).replace(/^(?:nr|no|numar|number|nummer)(?=\d)/, ''); }
function refSame(val, mine) {
  const a = _refCore(val), b = _refCore(mine);
  if (a.length < 4 || b.length < 4) return false;
  if (a === b) return true;
  // az egyik a másik elejét/végét hordozza (pl. „822826" ↔ „cmd822826")
  return (a.length >= 6 && b.length >= 6) && (a.endsWith(b) || b.endsWith(a) || a.startsWith(b) || b.startsWith(a));
}

// ── Egy irat ↔ fuvar ↔ oldal (ügyfél / alvállalkozó) pontszáma ──
// doc: { id, order_id, text, inv, kind }   order: (orders sor + kliens/alvállalkozó)
// side: 'client' | 'carrier'.   → { score, reasons[], cuiMismatch }
// learn: { patterns: { 'client:12|order': 'nr comanda' }, weights: { cui: 0.9 } }
function scoreDocOrder(doc, order, side, ownCui, learn) {
  const text = String(doc.text || '');
  const wt = wordNorm(text), ct = compact(text);
  const L = learn || {};
  const W = L.weights || {};
  let score = 0;
  const reasons = [];
  const add = (pts, key, val) => {
    const f = W[key] != null && isFinite(W[key]) ? W[key] : 1;
    score += Math.round(pts * f); reasons.push(val ? key + ':' + val : key);
  };
  // tanult felirat → a felirat utáni érték egyezik-e ezzel a fuvarral
  const pk = partyKey(order, side);
  const kinds = doc.kind ? [doc.kind] : ['order', 'invoice'];
  const label = pk && L.patterns ? kinds.map((k) => L.patterns[pk + '|' + k]).find(Boolean) : null;
  let refMismatch = null;
  if (label) {
    const vals = valuesAfterLabel(text, label);
    const mine = [compact(order.ref), compact(order.fuvar_no)].filter((x) => x.length >= 4);
    if (vals.length && mine.length) {
      if (vals.some((v) => mine.some((x) => refSame(v, x)))) add(45, 'learned_ref', label);
      else if (!(ct && mine.some((x) => ct.includes(x)))) {
        // ha a fuvar saját referenciája a szövegben máshol szerepel, a tanult felirat
        // tévedett — ez nem ellentmondás
        refMismatch = vals[0].toUpperCase(); reasons.push('learned_mismatch:' + refMismatch);
      }
    }
  }

  if (doc.order_id && doc.order_id === order.id) add(20, 'linked');
  const fno = compact(order.fuvar_no);
  if (fno.length >= 6 && ct.includes(fno)) add(40, 'fuvar_no', order.fuvar_no);
  const ref = compact(order.ref);
  if (ref.length >= 4 && ct.includes(ref) && ref !== fno) add(40, 'ref', order.ref);

  const cuis = (doc.inv && doc.inv.cuis) || [];
  const sideCui = digits(side === 'carrier' ? order.carrier_cui : order.client_cui);
  const sideName = side === 'carrier' ? order.carrier_nev : (order.client_denumire || order.client);
  let cuiMismatch = null;
  if (sideCui && cuis.includes(sideCui)) add(30, 'cui', sideCui);
  else {
    const k = normName(sideName);
    if (k.length >= 3 && (' ' + normName(text) + ' ').includes(' ' + k + ' ')) add(15, 'name', sideName);
    const others = cuis.filter((x) => x !== digits(ownCui) && x !== digits(order.client_cui) && x !== digits(order.carrier_cui));
    if (sideCui && others.length) { score -= 25; cuiMismatch = others[0]; reasons.push('other_cui:' + others[0]); }
  }
  const amt = side === 'carrier' ? order.carrier_cost : order.pret;
  if (amountIn(text, amt)) add(15, 'amount', String(amt));
  const plate = compact(order.rendszam_camion);
  if (plate.length >= 5 && ct.includes(plate)) add(10, 'plate', order.rendszam_camion);
  if (cityIn(wt, order.loc_incarcare)) add(8, 'load_city', cityQuery(order.loc_incarcare));
  if (cityIn(wt, order.loc_descarcare)) add(8, 'unload_city', cityQuery(order.loc_descarcare));
  if (dateIn(text, order.data_incarcare) || dateIn(text, order.data_descarcare)) add(5, 'date');
  // OCR-rel olvasott (szkennelt / fotó) irat: a felismerés tévedhet → kicsit óvatosabb.
  if (doc.ocr) { score = Math.round(score * 0.9); reasons.push('ocr'); }
  // A tanult feliratnál MÁS referencia áll → ez az irat egy másik fuvaré: nem párosítjuk.
  // KIVÉVE, ha a felhasználó kifejezetten ehhez a fuvarhoz csatolta: a kézi kötés erősebb
  // egy (esetleg tévesen) tanult feliratnál → ellenőrizendőként (🟡) kerül a helyére.
  const linkedHere = doc.order_id && doc.order_id === order.id;
  if (refMismatch && linkedHere) score = Math.max(REVIEW_CONF, Math.min(score, OK_CONF - 1));
  else if (refMismatch) score = Math.min(score, ASSIGN_MIN - 1);
  return { score: Math.max(0, Math.min(99, score)), reasons, cuiMismatch, refMismatch };
}

// Az irat melyik oldalé (ügyfél vagy alvállalkozó)? → ['client'] | ['carrier'] | mindkettő
function sidesFor(doc, order) {
  if (!order.carrier_id) return ['client'];
  const cuis = (doc.inv && doc.inv.cuis) || [];
  const t = ' ' + normName(doc.text) + ' ';
  const hasCarrier = (digits(order.carrier_cui) && cuis.includes(digits(order.carrier_cui))) ||
    (normName(order.carrier_nev).length >= 3 && t.includes(' ' + normName(order.carrier_nev) + ' '));
  const hasClient = (digits(order.client_cui) && cuis.includes(digits(order.client_cui))) ||
    (normName(order.client_denumire || order.client).length >= 3 && t.includes(' ' + normName(order.client_denumire || order.client) + ' '));
  if (hasCarrier && !hasClient) return ['carrier'];
  if (hasClient && !hasCarrier) return ['client'];
  if (doc.from_assignment) return ['carrier'];
  return ['client', 'carrier'];
}

function level(conf, confirmed, unreadable) {
  if (confirmed) return 'ok';
  if (unreadable) return 'unreadable';
  if (conf >= OK_CONF) return 'ok';
  if (conf >= REVIEW_CONF) return 'review';
  return 'low';
}

// ── A teljes kiértékelés (tiszta függvény) ──────────────────
// input: { orders:[order], requiredIds:[id], docs:[doc], decisions:[{doc_id,order_id,slot,verdict}], ownCui, assignmentOrders:Set }
function evaluate(input) {
  const orders = input.orders || [];
  const byId = {};
  orders.forEach((o) => { byId[o.id] = o; });
  const required = (input.requiredIds || []).filter((id) => byId[id]);
  const decisions = input.decisions || [];
  const rejected = new Set(decisions.filter((d) => d.verdict === 'no').map((d) => d.doc_id + '|' + d.order_id + '|' + d.slot));
  const confirmed = decisions.filter((d) => d.verdict === 'ok');
  const docs = (input.docs || []).filter((d) => CHECK_TYPES.has(d.doc_type || ''));

  const slotsOf = (o) => o.carrier_id ? SLOTS : SLOTS.slice(0, 2);
  const filled = {};   // orderId|slot → assignment
  const usedDoc = new Set();
  const put = (o, slot, d, conf, reasons, extra) => {
    filled[o.id + '|' + slot] = Object.assign({ slot, doc_id: d.id, file_name: d.file_name, conf, reasons: reasons || [] }, extra || {});
    usedDoc.add(d.id);
  };

  // 1) a felhasználó által visszaigazolt párok
  for (const c of confirmed) {
    const o = byId[c.order_id];
    const d = docs.find((x) => x.id === c.doc_id);
    if (!o || !d || !required.includes(o.id) || filled[o.id + '|' + c.slot] || usedDoc.has(d.id)) continue;
    if (!slotsOf(o).includes(c.slot)) continue;
    put(o, c.slot, d, 100, ['confirmed'], { confirmed: true });
  }

  // 2) olvasható iratok pontozása → mohó párosítás a legjobb pontszám szerint
  const pairs = [];
  const bestAny = {};  // docId → { score, order_id } bármely menetlevél-fuvarral
  for (const d of docs) {
    if (usedDoc.has(d.id) || !d.text) continue;
    const kind = d.kind || typeHintKind(d.doc_type);
    for (const o of orders) {
      for (const side of sidesFor(d, o)) {
        const sc = scoreDocOrder(d, o, side, input.ownCui, input.learn);
        if (!bestAny[d.id] || sc.score > bestAny[d.id].score) bestAny[d.id] = { score: sc.score, order_id: o.id, cuiMismatch: sc.cuiMismatch, refMismatch: sc.refMismatch };
        if (!required.includes(o.id)) continue;
        const kinds = kind ? [kind] : ['order', 'invoice'];
        for (const k of kinds) {
          const slot = side + '_' + k;
          if (!slotsOf(o).includes(slot)) continue;
          if (rejected.has(d.id + '|' + o.id + '|' + slot)) continue;
          // ismeretlen fajta → kisebb biztonság
          const s = kind ? sc.score : Math.round(sc.score * 0.8);
          if (s < ASSIGN_MIN) continue;
          pairs.push({ d, o, slot, score: s, reasons: sc.reasons.concat(kind ? [] : ['kind_unknown']) });
        }
      }
    }
  }
  pairs.sort((a, b) => b.score - a.score);
  for (const p of pairs) {
    if (usedDoc.has(p.d.id) || filled[p.o.id + '|' + p.slot]) continue;
    put(p.o, p.slot, p.d, p.score, p.reasons);
  }

  // 3) nem olvasható irat (fotó / szkennelt PDF): ha a fuvarhoz kötötték és a típusa
  //    egyértelmű, a helyét elfoglalja — kézi megerősítéssel.
  for (const d of docs) {
    if (usedDoc.has(d.id) || d.text) continue;
    const o = byId[d.order_id];
    const kind = typeHintKind(d.doc_type);
    if (!o || !required.includes(o.id) || !kind) continue;
    const slot = (d.from_assignment ? 'carrier' : (o.carrier_id && filled[o.id + '|client_' + kind] ? 'carrier' : 'client')) + '_' + kind;
    if (!slotsOf(o).includes(slot) || filled[o.id + '|' + slot] || rejected.has(d.id + '|' + o.id + '|' + slot)) continue;
    put(o, slot, d, null, ['unreadable'], { unreadable: true });
  }

  // 3b) tartalék: a fuvarhoz (vagy az egyetlen lerakott fuvarú menetlevélhez) kötött,
  //     de biztosan nem párosítható irat ne hagyja „hiányzik"-on a helyet — a fuvar
  //     egy még üres helyére kerül 🟡 ellenőrizendőként (✓-vel megerősíthető).
  //     Ha az irat szövege egyértelműen másik fuvarra mutat, nem tesszük ide.
  for (const d of docs) {
    if (usedDoc.has(d.id)) continue;
    const o = d.order_id ? byId[d.order_id] : (required.length === 1 ? byId[required[0]] : null);
    if (!o || !required.includes(o.id)) continue;
    const b = bestAny[d.id];
    if (b && b.score >= ASSIGN_MIN && b.order_id !== o.id) continue;
    // a szövege ellentmond (más CUI / más referencia) — de a felhasználó által kifejezetten
    // ehhez a fuvarhoz csatolt iratot nem dobjuk el: 🟡 ellenőrizendő lesz
    if (b && (b.cuiMismatch || b.refMismatch) && d.order_id !== o.id) continue;
    const kind = d.kind || typeHintKind(d.doc_type);
    const free = slotsOf(o).filter((s) => !filled[o.id + '|' + s] && !rejected.has(d.id + '|' + o.id + '|' + s));
    const pick = (kind ? free.filter((s) => s.endsWith('_' + kind)) : free)
      .sort((a, c) => (d.from_assignment ? (a.startsWith('carrier') ? -1 : 1) - (c.startsWith('carrier') ? -1 : 1) : 0))[0];
    if (!pick) continue;
    put(o, pick, d, d.text ? REVIEW_CONF : null, ['linked_fallback'].concat(d.text ? [] : ['unreadable']),
      d.text ? { fallback: true } : { fallback: true, unreadable: true });
  }

  // 4) eredmény fuvaronként
  let missing = 0, review = 0;
  const outOrders = orders.map((o) => {
    const isReq = required.includes(o.id);
    const slots = isReq ? slotsOf(o).map((slot) => {
      const f = filled[o.id + '|' + slot];
      if (!f) {
        missing++;
        const hint = slot === 'carrier_order' && input.assignmentOrders && input.assignmentOrders.has(o.id) ? 'assignment_in_system' : null;
        return { slot, level: 'missing', hint };
      }
      const lv = level(f.conf, f.confirmed, f.unreadable);
      if (lv !== 'ok') review++;
      return Object.assign({}, f, { level: lv });
    }) : [];
    return { id: o.id, fuvar_no: o.fuvar_no, client: o.client_denumire || o.client, carrier: o.carrier_nev || null,
      loc_incarcare: o.loc_incarcare, loc_descarcare: o.loc_descarcare,
      state: isReq ? 'unloaded' : 'in_progress', slots };
  });

  // 5) be nem sorolt iratok: más fuvaré / dupla / nem ide tartozik
  const foreign = [], extra = [];
  for (const d of docs) {
    if (usedDoc.has(d.id)) continue;
    if (!d.text) { extra.push({ doc_id: d.id, file_name: d.file_name, reason: 'unreadable' }); continue; }
    const b = bestAny[d.id];
    if (b && b.score >= ASSIGN_MIN) {
      extra.push({ doc_id: d.id, file_name: d.file_name, order_id: b.order_id,
        reason: required.includes(b.order_id) ? 'duplicate' : 'other_waybill' });
    } else {
      foreign.push({ doc_id: d.id, file_name: d.file_name, conf: b ? b.score : 0, other_cui: b ? b.cuiMismatch : null,
        other_ref: b ? b.refMismatch || null : null });
    }
  }
  const status = !required.length ? 'none' : (missing || foreign.length || review ? 'incomplete' : 'complete');
  return { status, required_cnt: required.length, missing_cnt: missing, wrong_cnt: foreign.length, review_cnt: review,
    orders: outOrders, foreign, extra };
}

// ============================================================
//  DB-réteg
// ============================================================
let _pool = null;
function _db() { return _pool || (_pool = require('../db')); }
const _isMissing = (e) => e && (e.code === '42P01' || e.code === '42703');

// Az irat szövege (cache-elve az order_documents-ben, a saját DB-nkben).
async function docText(db, row) {
  if (row.text_status) return { text: (row.text_status === 'ok' || row.text_status === 'ocr') ? (row.text_cache || '') : '', status: row.text_status };
  // A fájl (base64) csak itt, egyszer kell — amíg nincs mentett szöveg. A listázó
  // lekérdezés NEM hozza (adatforgalom: a nagy fájlok minden körben letöltődtek).
  if (row.original_base64 === undefined && row.signed_base64 === undefined && row.id) {
    try {
      const f = await db.query('SELECT original_base64, signed_base64 FROM order_documents WHERE id=$1', [row.id]);
      const fr = (f && f.rows && f.rows[0]) || {};
      row = Object.assign({}, row, { original_base64: fr.original_base64 || null, signed_base64: fr.signed_base64 || null });
    } catch (_) { row = Object.assign({}, row, { original_base64: null, signed_base64: null }); }
  }
  let b64 = String(row.original_base64 || row.signed_base64 || '');
  const name = String(row.file_name || '').toLowerCase();
  const isPdf = /^data:application\/pdf/i.test(b64) || (!b64.startsWith('data:') && /\.pdf$/.test(name)) || b64.startsWith('JVBER');
  let status = 'image', text = '';
  if (isPdf && b64) {
    try {
      const buf = Buffer.from(b64.slice(b64.indexOf(',') + 1), 'base64');
      const r = await require('../services/pdf-extract').extractText(buf);
      status = r.scanned ? 'scanned' : 'ok';
      text = r.scanned ? '' : String(r.text || '').slice(0, MAX_TEXT);
    } catch (e) { status = 'error'; }
  }
  try {
    await db.query('UPDATE order_documents SET text_cache=$2, text_status=$3, text_at=NOW() WHERE id=$1',
      [row.id, text || null, status]);
  } catch (_) { /* migráció előtt: nincs cache */ }
  return { text, status };
}

// A pontozáshoz szükséges fuvar-adatok (ügyfél + alvállalkozó CUI/név), cégre szűrve.
async function loadOrders(db, cid, ids) {
  if (!ids || !ids.length) return [];
  const o = await db.query(
    `SELECT o.id, o.fuvar_no, o.ref, o.client, o.client_id, o.status, o.carrier_id, o.pret, o.carrier_cost,
            o.rendszam_camion, o.loc_incarcare, o.loc_descarcare, o.descarcat_at,
            to_char(o.data_incarcare,'YYYY-MM-DD') AS data_incarcare,
            to_char(o.data_descarcare,'YYYY-MM-DD') AS data_descarcare,
            cl.denumire AS client_denumire, cl.cui_cif AS client_cui,
            ca.nev AS carrier_nev, ca.cui AS carrier_cui
       FROM orders o
       LEFT JOIN clients cl ON cl.id = o.client_id AND cl.company_id = o.company_id
       LEFT JOIN carriers ca ON ca.id = o.carrier_id AND ca.company_id = o.company_id
      WHERE o.company_id=$1 AND o.id = ANY($2::varchar[])`, [cid, ids]);
  return o.rows;
}

async function _load(db, cid, wid) {
  const w = await db.query(
    `SELECT id, numar_fisa, puncte, order_ids FROM fuvarlevelek
      WHERE id=$1 AND (company_id=$2 OR email_sofer IN (SELECT email FROM users WHERE company_id=$2))`, [wid, cid]);
  if (!w.rows.length) return null;
  const wb = w.rows[0];
  let oids = wb.order_ids;
  if (typeof oids === 'string') { try { oids = JSON.parse(oids); } catch (_) { oids = []; } }
  oids = Array.isArray(oids) ? oids.map(String).filter(Boolean) : [];
  let puncte = wb.puncte;
  if (typeof puncte === 'string') { try { puncte = JSON.parse(puncte); } catch (_) { puncte = []; } }
  puncte = Array.isArray(puncte) ? puncte : [];
  // a pontokban szereplő fuvarok is (ha az order_ids-ből kimaradt)
  puncte.forEach((p) => { if (p && p.orderId && !oids.includes(String(p.orderId))) oids.push(String(p.orderId)); });

  const stopIds = puncte.filter((p) => p && p.stopId != null && !p.orderId).map((p) => parseInt(p.stopId, 10)).filter(Boolean);
  const stopOrder = {};
  if (stopIds.length) {
    try {
      const s = await db.query('SELECT id, order_id FROM order_stops WHERE id = ANY($1::int[]) AND company_id=$2', [stopIds, cid]);
      s.rows.forEach((r) => { stopOrder[String(r.id)] = r.order_id; if (!oids.includes(r.order_id)) oids.push(r.order_id); });
    } catch (_) {}
  }
  const o = await loadOrders(db, cid, oids);
  const orders = oids.map((id) => o.find((r) => r.id === id)).filter(Boolean);

  let { required, legacy } = unloadedOrderIds(puncte, stopOrder);
  // Régi (fuvarhoz nem kötött pontú) menetlevél: a lerakott fuvarok.
  if (legacy) required = orders.filter((r) => r.descarcat_at).map((r) => r.id);

  const d = await db.query(
    `SELECT od.id, od.order_id, od.waybill_id, COALESCE(od.doc_type,'') AS doc_type, od.file_name,
            od.text_cache, od.text_status
       FROM order_documents od LEFT JOIN orders x ON x.id = od.order_id
      WHERE (od.company_id=$1 OR x.company_id=$1)
        AND (od.waybill_id=$2 OR od.order_id = ANY($3::varchar[]))
      ORDER BY od.id`, [cid, wb.id, orders.map((r) => r.id)]);
  const docs = [];
  for (const row of d.rows) {
    if (!CHECK_TYPES.has(row.doc_type)) continue;
    const { text, status } = await docText(db, row);
    const inv = text ? parseInvoiceText(text) : null;
    const ki = text ? textKindInfo(text, inv) : { kind: null, strong: false };
    // Az „Egyéb" / általános típusú irat, ha a szövege egyértelműen számla vagy
    // megrendelő, a felismert típust kapja (a listában is ott látszik).
    if (ki.strong && GENERIC_TYPES.has(row.doc_type)) {
      try {
        const u = await db.query(`UPDATE order_documents SET doc_type=$2 WHERE id=$1 AND COALESCE(doc_type,'') = $3`, [row.id, ki.kind, row.doc_type]);
        if (u && u.rowCount) row.doc_type = ki.kind;
      } catch (_) { /* best-effort */ }
    }
    docs.push({ id: row.id, order_id: row.order_id, doc_type: row.doc_type, file_name: row.file_name,
      text, text_status: status, inv, ocr: status === 'ocr', kind: text ? (ki.kind || typeHintKind(row.doc_type)) : typeHintKind(row.doc_type),
      from_assignment: /^comanda-/i.test(String(row.file_name || '')) && !row.doc_type });
  }
  let decisions = [];
  try {
    const r = await db.query('SELECT doc_id, order_id, slot, verdict FROM waybill_doc_decisions WHERE company_id=$1 AND doc_id = ANY($2::int[])',
      [cid, docs.map((x) => x.id)]);
    decisions = r.rows;
  } catch (e) { if (!_isMissing(e)) throw e; }
  const assignmentOrders = new Set();
  try {
    const r = await db.query('SELECT DISTINCT order_id FROM order_assignments WHERE company_id=$1 AND order_id = ANY($2::varchar[])', [cid, orders.map((x) => x.id)]);
    r.rows.forEach((x) => assignmentOrders.add(x.order_id));
  } catch (_) {}
  let ownCui = '';
  try { const c = await db.query('SELECT cui FROM companies WHERE id=$1', [cid]); ownCui = c.rows[0] && c.rows[0].cui; } catch (_) {}
  const learn = await loadLearn(db, cid);
  return { wb, orders, required, legacy, docs, decisions, assignmentOrders, ownCui, learn };
}

function _sig(ctx) {
  const s = JSON.stringify({
    r: ctx.required,
    o: ctx.orders.map((o) => [o.id, o.carrier_id, o.pret, o.carrier_cost, o.ref, o.client_cui, o.carrier_cui]),
    d: ctx.docs.map((d) => [d.id, d.doc_type, d.order_id, d.text_status]),
    x: ctx.decisions.map((d) => [d.doc_id, d.order_id, d.slot, d.verdict]),
    l: ctx.learn,
  });
  return crypto.createHash('sha1').update(s).digest('hex');
}

// ── Tanult adatok betöltése / rögzítése ─────────────────────
const LEARN_SIGNALS = ['fuvar_no', 'ref', 'cui', 'name', 'amount', 'plate', 'load_city', 'unload_city', 'date', 'linked', 'learned_ref'];
const WEIGHT_MIN_N = 5;
// Jel-súly: a ✓/✗ döntések aránya (legalább 5 döntés után), 0,5…1,2 közé szorítva.
function weightOf(ok, no) {
  const n = (ok || 0) + (no || 0);
  if (n < WEIGHT_MIN_N) return 1;
  return Math.max(0.5, Math.min(1.2, (ok + 1) / (n + 2) * 1.25));
}
async function loadLearn(db, cid) {
  const out = { patterns: {}, weights: {} };
  try {
    const p = await db.query('SELECT party_key, kind, ref_label FROM waybill_doc_patterns WHERE company_id=$1', [cid]);
    p.rows.forEach((r) => { if (r.ref_label) out.patterns[r.party_key + '|' + r.kind] = r.ref_label; });
    const w = await db.query('SELECT signal, ok_cnt, no_cnt FROM waybill_doc_feedback WHERE company_id=$1', [cid]);
    w.rows.forEach((r) => { const f = weightOf(r.ok_cnt, r.no_cnt); if (f !== 1) out.weights[r.signal] = Math.round(f * 100) / 100; });
  } catch (e) { if (!_isMissing(e)) throw e; }
  return out;
}
// A döntésből tanul: ✓ → a referencia felirata az ügyfélhez + a jelek „jó" számlálója;
// ✗ → a jelek „rossz" számlálója. reasons: a párosítás akkori indokai.
async function learnFromDecision(cid, d, opts) {
  const db = (opts && opts.db) || _db();
  const verdict = d.verdict;
  if (verdict !== 'ok' && verdict !== 'no') return;
  const sigs = [...new Set((d.reasons || []).map((r) => String(r).split(':')[0]).filter((k) => LEARN_SIGNALS.includes(k)))];
  for (const sg of sigs) {
    await db.query(
      `INSERT INTO waybill_doc_feedback (company_id, signal, ok_cnt, no_cnt) VALUES ($1,$2,$3,$4)
       ON CONFLICT (company_id, signal) DO UPDATE SET ok_cnt = waybill_doc_feedback.ok_cnt + EXCLUDED.ok_cnt,
         no_cnt = waybill_doc_feedback.no_cnt + EXCLUDED.no_cnt, updated_at = NOW()`,
      [cid, sg, verdict === 'ok' ? 1 : 0, verdict === 'no' ? 1 : 0]);
  }
  if (verdict !== 'ok') return;
  const r = await db.query(
    `SELECT od.text_cache, o.ref, o.fuvar_no, o.client, o.client_id, o.carrier_id, cl.denumire AS client_denumire
       FROM order_documents od
       JOIN orders o ON o.id = $3 AND o.company_id = $1
       LEFT JOIN clients cl ON cl.id = o.client_id AND cl.company_id = o.company_id
      WHERE od.id = $2 AND (od.company_id = $1 OR od.order_id IN (SELECT id FROM orders WHERE company_id = $1))`,
    [cid, d.docId, d.orderId]);
  const row = r.rows[0];
  if (!row || !row.text_cache) return;
  const side = String(d.slot).startsWith('carrier') ? 'carrier' : 'client';
  const kind = String(d.slot).endsWith('invoice') ? 'invoice' : 'order';
  const pk = partyKey(row, side);
  const label = learnLabel(row.text_cache, row.ref) || learnLabel(row.text_cache, row.fuvar_no);
  // A felhasználó ✓-zta az iratot, pedig a tanult felirat MÁS referenciát olvasott ki →
  // a tanult felirat ennél az ügyfélnél téves: ha nem tudunk jobbat tanulni, elfelejtjük.
  if (pk && !label && (d.reasons || []).some((x) => String(x).startsWith('learned_mismatch'))) {
    await db.query('DELETE FROM waybill_doc_patterns WHERE company_id=$1 AND party_key=$2 AND kind=$3', [cid, pk, kind]);
    return;
  }
  if (!pk || !label) return;
  await db.query(
    `INSERT INTO waybill_doc_patterns (company_id, party_key, kind, ref_label, sample_count)
     VALUES ($1,$2,$3,$4,1)
     ON CONFLICT (company_id, party_key, kind) DO UPDATE SET ref_label = EXCLUDED.ref_label,
       sample_count = waybill_doc_patterns.sample_count + 1, updated_at = NOW()`,
    [cid, pk, kind, label]);
}

// Egy menetlevél ellenőrzése + mentés. → az eredmény (vagy null, ha nincs ilyen).
async function checkWaybill(cid, wid, opts) {
  const db = (opts && opts.db) || _db();
  const ctx = await _load(db, cid, wid);
  if (!ctx) return null;
  const res = evaluate({ orders: ctx.orders, requiredIds: ctx.required, docs: ctx.docs,
    decisions: ctx.decisions, ownCui: ctx.ownCui, assignmentOrders: ctx.assignmentOrders, learn: ctx.learn });
  res.legacy = ctx.legacy;
  res.waybill = { id: ctx.wb.id, numar_fisa: ctx.wb.numar_fisa };
  res.docs = ctx.docs.map((d) => ({ id: d.id, file_name: d.file_name, text_status: d.text_status, kind: d.kind }));
  const sig = _sig(ctx);
  try {
    await db.query(
      `INSERT INTO waybill_doc_checks (waybill_id, company_id, status, required_cnt, missing_cnt, wrong_cnt, review_cnt, input_sig, detail, checked_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,NOW())
       ON CONFLICT (waybill_id) DO UPDATE SET company_id=EXCLUDED.company_id, status=EXCLUDED.status,
         required_cnt=EXCLUDED.required_cnt, missing_cnt=EXCLUDED.missing_cnt, wrong_cnt=EXCLUDED.wrong_cnt,
         review_cnt=EXCLUDED.review_cnt, input_sig=EXCLUDED.input_sig, detail=EXCLUDED.detail, checked_at=NOW()`,
      [ctx.wb.id, cid, res.status, res.required_cnt, res.missing_cnt, res.wrong_cnt, res.review_cnt, sig,
        JSON.stringify({ orders: res.orders, foreign: res.foreign, extra: res.extra, legacy: res.legacy, docs: res.docs })]);
  } catch (e) { if (!_isMissing(e)) throw e; }
  res.checked_at = new Date().toISOString();
  return res;
}

// Háttér-frissítés egy változás után (feltöltés, törlés, menetlevél-szerkesztés) —
// soha nem dob, soha nem késlelteti a felhasználói kérést. Rövid gyűjtés (3 mp):
// a soros (fájlonkénti) feltöltés így egyetlen újraszámolást indít.
const _pending = new Map();
const TOUCH_DELAY_MS = 3000;
function touch(cid, ref) {
  if (!cid || !ref) return;
  if (process.env.NODE_ENV === 'test' && !process.env.WDC_TOUCH_IN_TEST) return;   // tesztben nincs háttér-futás
  const key = cid + '|' + (ref.waybillId ? 'w:' + ref.waybillId : 'o:' + ref.orderId);
  if (_pending.has(key)) return;
  const tm = setTimeout(async () => {
    _pending.delete(key);
    try {
      const db = _db();
      const wids = [];
      if (ref.waybillId) wids.push(String(ref.waybillId));
      if (ref.orderId) {
        const r = await db.query(
          `SELECT id FROM fuvarlevelek WHERE company_id=$1 AND order_ids @> jsonb_build_array($2::text) LIMIT 20`,
          [cid, String(ref.orderId)]);
        ((r && r.rows) || []).forEach((x) => { if (!wids.includes(x.id)) wids.push(x.id); });
      }
      for (const w of wids) await checkWaybill(cid, w);
    } catch (e) { if (!_isMissing(e)) console.warn('[WaybillDocCheck] háttér-frissítés hiba', e.message); }
  }, TOUCH_DELAY_MS);
  if (tm && typeof tm.unref === 'function') tm.unref();
  _pending.set(key, tm);
}

// Ütemezett kör: a még nem ellenőrzött és a hiányos csomagú menetlevelek (365 napig).
// A teljes csomagú menetlevél csak akkor kerül újra sorra, ha azóta irat változott.
// A hiányos csomag naponta egyszer kerül újra sorra (korábban 20 percenként — DB-forgalom);
// irat-feltöltés / -törlés / menetlevél-szerkesztés után a touch() azonnal újraellenőriz, és a
// fuvar változása vagy a cég új tanult adata is azonnal sorra teszi (lent).
const INCOMPLETE_RECHECK_HOURS = 24;
async function runRound(limit) {
  const db = _db();
  const r = await db.query(
    `SELECT f.id, f.company_id FROM fuvarlevelek f
       LEFT JOIN waybill_doc_checks c ON c.waybill_id = f.id
      WHERE f.company_id IS NOT NULL
        AND COALESCE(f.erkezes_dt, f.indulas_dt, f.data_completare) > NOW() - INTERVAL '365 days'
        AND (c.waybill_id IS NULL
             OR (c.status = 'incomplete' AND c.checked_at < NOW() - INTERVAL '${INCOMPLETE_RECHECK_HOURS} hours')
             -- hiányos csomag: azonnal újra, ha a fuvarja változott (lezárás, lerakás, szerkesztés)
             -- vagy a cég közben tanult (✓/✗ döntés) — így a találat nem késik a napi körig
             OR (c.status = 'incomplete' AND (
                  EXISTS (SELECT 1 FROM orders o
                           WHERE o.company_id = f.company_id AND f.order_ids @> jsonb_build_array(o.id)
                             AND GREATEST(o.updated_at::timestamptz, o.finalized_at::timestamptz, o.descarcat_at::timestamptz) > c.checked_at)
                  OR EXISTS (SELECT 1 FROM waybill_doc_patterns p WHERE p.company_id = f.company_id AND p.updated_at > c.checked_at)
                  OR EXISTS (SELECT 1 FROM waybill_doc_feedback fb WHERE fb.company_id = f.company_id AND fb.updated_at > c.checked_at)))
             OR EXISTS (SELECT 1 FROM order_documents od
                         WHERE od.company_id = f.company_id
                           AND (od.waybill_id = f.id OR f.order_ids @> jsonb_build_array(od.order_id))
                           AND GREATEST(od.created_at, COALESCE(od.updated_at, od.created_at)) > c.checked_at))
      ORDER BY c.checked_at ASC NULLS FIRST
      LIMIT $1`, [limit || 40]);
  let n = 0;
  for (const row of r.rows) {
    try { await checkWaybill(row.company_id, row.id); n++; }
    catch (e) { console.warn('[WaybillDocCheck] menetlevél hiba', row.id, e.message); }
  }
  return n;
}

// ── Helyi OCR-kör: a szkennelt PDF / fotó iratok szövege (egyszer irataként) ──
// Csak a kötelező csomagba számító iratfajtákra; egy kör legfeljebb `limit` irat,
// egyetlen OCR-munkamenettel, ami a kör végén leáll (memória).
async function ocrRound(limit) {
  const ocr = require('./localOcr');
  if (!ocr.enabled()) return 0;
  const db = _db();
  const r = await db.query(
    `SELECT od.id, od.company_id, od.order_id, od.waybill_id, od.file_name
       FROM order_documents od
      WHERE od.text_status IN ('scanned', 'image') AND od.ocr_at IS NULL AND od.company_id IS NOT NULL
        AND COALESCE(od.doc_type, '') IN ('order_doc', 'order', 'invoice', 'assignment', 'other', 'contract', '')
        AND od.created_at > NOW() - INTERVAL '365 days'
      ORDER BY od.id DESC LIMIT $1`, [limit || 3]);
  if (!r.rows.length) return 0;
  let s = null, n = 0;
  try {
    s = await ocr.open();
    for (const row of r.rows) {
      let text = '';
      try {
        const b = await db.query('SELECT original_base64, signed_base64 FROM order_documents WHERE id=$1', [row.id]);
        const raw = b.rows[0] ? (b.rows[0].original_base64 || b.rows[0].signed_base64 || '') : '';
        let data = String(raw);
        if (data && !data.startsWith('data:')) {
          const ext = String(row.file_name || '').split('.').pop().toLowerCase();
          data = 'data:' + (ext === 'pdf' ? 'application/pdf' : ext === 'png' ? 'image/png' : 'image/jpeg') + ';base64,' + data;
        }
        text = (await s.read(data, row.file_name)).text;
      } catch (e) { console.warn('[OCR] irat hiba', row.id, e.message); }
      const ok = text.replace(/\s+/g, '').length >= 30;
      await db.query(
        `UPDATE order_documents SET ocr_at=NOW(), text_cache=CASE WHEN $2 THEN $3 ELSE text_cache END,
                text_status=CASE WHEN $2 THEN 'ocr' ELSE text_status END WHERE id=$1`,
        [row.id, ok, ok ? text.slice(0, MAX_TEXT) : null]);
      n++;
      if (ok) touch(row.company_id, row.waybill_id ? { waybillId: row.waybill_id } : { orderId: row.order_id });
    }
  } finally { if (s) await s.close(); }
  return n;
}

// Az „Egyéb" / általános típusú, már kiolvasott iratok egyszeri átsorolása (a már
// lezárt menetlevelek iratai is): erős felismerésnél számla / megrendelő lesz.
async function reclassifyRound(limit) {
  const db = _db();
  let rows = [];
  try {
    const r = await db.query(
      `SELECT id, COALESCE(doc_type,'') AS doc_type, text_cache FROM order_documents
        WHERE COALESCE(doc_type,'') IN ('', 'other', 'order_doc') AND kind_checked_at IS NULL
          AND text_cache IS NOT NULL
        ORDER BY id LIMIT $1`, [limit || 200]);
    rows = r.rows;
  } catch (e) { if (_isMissing(e)) return 0; throw e; }
  let n = 0;
  for (const row of rows) {
    const ki = textKindInfo(row.text_cache, parseInvoiceText(row.text_cache));
    if (ki.strong) {
      const u = await db.query(`UPDATE order_documents SET doc_type=$2, kind_checked_at=NOW() WHERE id=$1 AND COALESCE(doc_type,'')=$3`,
        [row.id, ki.kind, row.doc_type]);
      if (u.rowCount) n++;
    } else {
      await db.query('UPDATE order_documents SET kind_checked_at=NOW() WHERE id=$1', [row.id]);
    }
  }
  return n;
}

module.exports = {
  SLOTS, GENERIC_TYPES, OK_CONF, REVIEW_CONF, ASSIGN_MIN,
  unloadedOrderIds, textKind, textKindInfo, typeHintKind, amountIn, dateIn, scoreDocOrder, sidesFor, evaluate,
  partyKey, learnLabel, valuesAfterLabel, refSame, weightOf,
  INCOMPLETE_RECHECK_HOURS,
  checkWaybill, touch, runRound, reclassifyRound, docText, loadLearn, learnFromDecision, ocrRound, loadOrders,
};
