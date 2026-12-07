// ============================================================
//  VallorSoft — lib/stopCount.js
//  Megrendelő-kiolvasás: a felrakó / lerakó pontok számának igazítása a
//  felhasználó által megadott darabszámhoz (a fuvar-kiíró feltöltés utáni
//  ablakában adja meg, alap 1 + 1).
//
//  - `sectionStops(text, kind)`: a „DETALII INCARCARE / DESCARCARE",
//    „Puncte de încărcare", „Loading / Unloading" stb. szakaszokból a
//    „Address: / Adresa:" sorok alapján olvas pontot (cég = az előző sor,
//    dátum = a legközelebbi előtte álló dátum).
//  - `fitStops(list, n)`: a jelöltekből kiszűri a nyilvánvaló szemetet
//    (táblázat-fejléc, jogi mondat, ár-sor), megtisztítja a címet, és
//    PONTOSAN n pontot ad vissza (a legcímszerűbbeket, eredeti sorrendben;
//    ha kevesebb van, üres helyekkel kiegészítve).
//  Tiszta függvények — nincs DB, nincs hálózat.
// ============================================================
'use strict';

const MAX_STOPS = 20;

const PICK_HDR = /(detalii\s+[îi]nc[ăa]rcare|puncte?\s+de\s+[îi]nc[ăa]rcare|loc(ul)?\s+de\s+[îi]nc[ăa]rcare|loading\s+(points?|place|address|details)|\bpick[\s-]?up\b|felrak[áa]s|beladestelle|beladung)/i;
const DROP_HDR = /(detalii\s+desc[ăa]rcare|puncte?\s+de\s+desc[ăa]rcare|loc(ul)?\s+de\s+desc[ăa]rcare|(un|de)loading\s+(points?|place|address|details)|delivery\s+(points?|address|details)|lerak[áa]s|entladestelle|entladung)/i;
const END_HDR = /^(pret|preț|price|tarif|modalitate|termen|obliga[tț]ii|descriere\s+marf|condi[tț]ii|observa[tț]ii|pagina\s+\d)/i;
const ADDR_LABEL = /^(address|adres[ăa]|adresa|adres|anschrift|c[íi]m)\s*[:\-]\s*/i;

const JUNK_WORDS = /\b(comand[ăa]|serie|num[ăa]r\b|numar:|penaliz|conform|obliga|transportator|factur|pre[tț]\s+agreat|modalitate|termen|tva\b|cmr\b|asigurare|semn[ăa]tur)/i;
const STREET = /\b(str\.?|strada|stra[sß]e|ul\.?|ulica|bd\.?|bulevardul|calea|aleea|sos\.?|șoseaua|soseaua|street|road|rd\.?|avenue|utca|út|nr\.?|no\.?)\b/i;
const COUNTRY = /\b(romania|românia|polonia|poland|polska|hungary|ungaria|magyarorsz[áa]g|germany|germania|deutschland|austria|italia|italy|bulgaria|slovakia|czech|cehia|serbia|moldova|ukraine|france|fran[tț]a|spain|spania|netherlands|olanda|belgium|belgia)\b/i;

const _s = (v) => (v == null ? '' : String(v)).trim();

function _date(s) {
  const t = _s(s);
  let m = /(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(t);
  if (m) return m[1] + '-' + m[2] + '-' + m[3] + (m[4] ? 'T' + m[4] + ':' + m[5] : '');
  m = /\b(\d{1,2})[./](\d{1,2})[./](\d{4})\b/.exec(t);
  if (m) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
  return null;
}

// A cím végéről levágja a hozzá tapadt nem-cím részeket („…, PRET AGREAT 2000 EUR").
function cleanLoc(loc) {
  let s = _s(loc);
  if (!s) return '';
  const parts = s.split(/\s*,\s*/);
  const out = [];
  for (const p of parts) {
    if (/\b(pre[tț]|price|modalitate|termen|tva|eur\b.*\+|obliga)/i.test(p)) break;
    out.push(p);
  }
  return out.join(', ').replace(/\s+/g, ' ').trim().slice(0, 200);
}

// Mennyire néz ki valódi címnek (nagyobb = jobb; ≤ 0 = szemét).
function addrScore(st) {
  const loc = _s(st && st.loc);
  const firma = _s(st && st.firma);
  if (!loc && !firma) return st && st.data ? 0 : -1;
  if (!loc) return (firma && st.data) ? 1 : 0;   // cím nélkül csak cég + dátum együtt ér valamit
  let sc = 1;
  if (/^[A-ZĂÂÎȘȚ/]{10,}$/.test(loc.replace(/\s/g, '')) && !/\d/.test(loc)) return -5; // táblázat-fejléc
  if (/^(data|ora|loca[tț]ie|referin[tț])/i.test(loc)) return -5;
  if (JUNK_WORDS.test(loc)) sc -= 4;
  if (loc.length > 140) sc -= 3;
  if (STREET.test(loc)) sc += 2;
  if (COUNTRY.test(loc)) sc += 2;
  if (/\b\d{4,6}\b/.test(loc)) sc += 1;   // irányítószám
  if (/,/.test(loc)) sc += 1;
  if (firma) sc += 1;
  if (st.data) sc += 1;
  return sc;
}

// Szakasz-alapú kiolvasás (QuickCargo és hasonló: „DETALII INCARCARE … Address: …").
function sectionStops(text, kind) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim());
  const hdr = kind === 'delivery' ? DROP_HDR : PICK_HDR;
  const other = kind === 'delivery' ? PICK_HDR : DROP_HDR;
  const out = [];
  let inSec = false, lastDate = null;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l) continue;
    if (hdr.test(l) && l.length < 80) { inSec = true; lastDate = null; continue; }
    if (inSec && ((other.test(l) && l.length < 80) || END_HDR.test(l))) { inSec = false; continue; }
    if (!inSec) continue;
    const d = _date(l);
    if (d && l.length <= 25) { lastDate = d; continue; }
    if (ADDR_LABEL.test(l)) {
      const loc = cleanLoc(l.replace(ADDR_LABEL, ''));
      let firma = '';
      for (let k = i - 1; k >= 0 && k >= i - 3; k--) {
        const p = lines[k];
        if (!p || ADDR_LABEL.test(p) || hdr.test(p) || /^(data|ora|loca)/i.test(p)) continue;
        if (_date(p) && p.length <= 25) break;
        firma = p.split(/\s+\/\s+/)[0].trim();
        break;
      }
      if (loc) out.push({ loc, firma: firma.slice(0, 200) || null, data: lastDate || d || null });
      if (out.length >= MAX_STOPS) break;
    }
  }
  return out;
}

// A jelöltekből pontosan n pont.
function fitStops(list, n) {
  const want = Math.max(1, Math.min(MAX_STOPS, parseInt(n, 10) || 1));
  const src = (Array.isArray(list) ? list : []).map((s) => ({
    loc: cleanLoc(s && s.loc) || null,
    firma: _s(s && s.firma) || null,
    data: _date(s && s.data) || null,
  }));
  // A csak dátumot hordozó (fejléc-) sor dátumát a következő valódi pont kapja.
  const cand = [];
  let carryDate = null;
  for (const s of src) {
    const sc = addrScore(s);
    if (sc <= 0) { if (s.data) carryDate = s.data; continue; }
    if (!s.data && carryDate) s.data = carryDate;
    carryDate = null;
    // Ugyanaz a cím kétszer (szakaszból + általános kiolvasásból) → egy pont.
    const key = _s(s.loc).toLowerCase().replace(/[^a-z0-9]/g, '');
    const dup = key && cand.find((c) => _s(c.s.loc).toLowerCase().replace(/[^a-z0-9]/g, '') === key);
    if (dup) {
      if (!dup.s.firma && s.firma) dup.s.firma = s.firma;
      if (!dup.s.data && s.data) dup.s.data = s.data;
      continue;
    }
    cand.push({ s, sc, i: cand.length });
  }
  let picked = cand;
  if (cand.length > want) {
    picked = cand.slice().sort((a, b) => (b.sc - a.sc) || (a.i - b.i)).slice(0, want).sort((a, b) => a.i - b.i);
  }
  const out = picked.map((x) => x.s);
  while (out.length < want) out.push({ loc: null, firma: null, data: null });
  return out;
}

// A kiolvasott mezőket (AI / helyi) a megadott darabszámhoz igazítja.
// counts: { pickups, deliveries } — ha nincs megadva, változatlan.
function applyCounts(fields, text, counts) {
  if (!counts || !(counts.pickups > 0) || !(counts.deliveries > 0)) return fields;
  const f = Object.assign({}, fields || {});
  const fromFields = (arr, loc, firma, data) => {
    const a = Array.isArray(arr) && arr.length ? arr.slice() : [];
    if (!a.length && (loc || firma || data)) a.push({ loc, firma, data });
    return a;
  };
  const pick = (kind, arr, top) => {
    const sec = sectionStops(text, kind);
    // A szakaszból olvasott pontok pontosabbak; ha megvannak, ezek az elsők.
    const merged = sec.length ? sec.concat(arr) : arr.concat(top);
    return fitStops(merged, kind === 'delivery' ? counts.deliveries : counts.pickups);
  };
  const pu = pick('pickup', fromFields(f.pickups, f.loc_incarcare, f.firma_incarcare, f.data_incarcare), []);
  const de = pick('delivery', fromFields(f.deliveries, f.loc_descarcare, f.firma_descarcare, f.data_descarcare), []);
  f.pickups = pu;
  f.deliveries = de;
  f.loc_incarcare = pu[0].loc; f.firma_incarcare = pu[0].firma; f.data_incarcare = pu[0].data || f.data_incarcare || null;
  f.loc_descarcare = de[0].loc; f.firma_descarcare = de[0].firma; f.data_descarcare = de[0].data || f.data_descarcare || null;
  return f;
}

module.exports = { sectionStops, fitStops, applyCounts, cleanLoc, addrScore, MAX_STOPS };
