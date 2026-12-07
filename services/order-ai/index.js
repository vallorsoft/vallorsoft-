// services/order-ai/index.js
// Kiolvasás-vezénylő — a megrendelő / e-mailes megrendelés kiolvasása.
// Alapból a helyi kiolvasás fut (lib/orderText) — az e-mailes megrendelés
// tartalma nem hagyja el a szervert (lib/docPrivacy); az `aiEnabled` opció
// figyelmen kívül marad.
// KIVÉTEL (a tulajdonos döntése, 2026-12-07): a fuvar-kiíró kézi feltöltése
// (`useAi: true`, csak a handlers/orderScan.js adja) a Gemini-vel olvas
// (`fileKind: 'order'`), és ha az AI nem elérhető / hibázik, a helyi
// kiolvasásra esik vissza. Az AI által üresen hagyott mezőket a helyi
// kiolvasás (PDF-szövegből) pótolja.
//
// Ha a PDF-nek nincs szövegrétege (szkennelt) vagy fotó jött, a szöveget a
// HELYI OCR adja (lib/localOcr — tesseract.js a saját szerveren).
'use strict';

const heuristic = require('./heuristic');
const gemini = require('./gemini');
const { DOCS_LOCAL_ONLY } = require('../../lib/docPrivacy');

const MIN_TEXT = 80;              // ennél rövidebb szöveg = nincs használható szövegréteg
const OCR_MIME = /^(application\/pdf|image\/(jpe?g|png|webp|bmp|tiff?))$/i;

async function _ocr(buf, mime, name) {
  let ocr;
  try { ocr = require('../../lib/localOcr'); } catch (_) { return ''; }
  if (!ocr.enabled()) return '';
  let s;
  try {
    s = await ocr.open();
    const r = await s.read('data:' + mime + ';base64,' + buf.toString('base64'), name || '');
    return (r && r.text) || '';
  } catch (e) {
    console.warn('[order-ai] helyi OCR hiba:', e.message);
    return '';
  } finally { if (s) await s.close(); }
}

// A saját (fuvarozó) cég neve + CUI-ja — hogy ne olvassuk ki megbízóként.
async function _own(companyId) {
  if (!companyId) return null;
  try {
    const pool = require('../../db');
    const r = await pool.query("SELECT nev, (to_jsonb(c) ->> 'cui') AS cui FROM companies c WHERE id=$1", [companyId]);
    const row = r.rows[0];
    return row ? { ownNames: [row.nev].filter(Boolean), ownCui: row.cui || '' } : null;
  } catch (_) { return null; }
}

// opts: { text, docText?, pdfBuffer, pdfName, fileBuffer, mimeType, samples, companyId, own, aiEnabled, useAi, counts? }
async function extractFields(opts) {
  if (!DOCS_LOCAL_ONLY) throw new Error('DOCS_LOCAL_ONLY kötelező'); // védőkorlát
  const o = opts || {};
  let text = String(o.text || '');
  let ocrUsed = false;
  const buf = o.fileBuffer || o.pdfBuffer || null;
  const mime = o.fileBuffer ? String(o.mimeType || '').toLowerCase() : (o.pdfBuffer ? 'application/pdf' : '');
  // A döntés a DOKUMENTUM szövegén múlik (e-mailnél a levéltörzs mellett a PDF a megbízás).
  const docText = o.docText != null ? String(o.docText) : text;
  const len = (x) => String(x || '').replace(/\s+/g, '').length;
  // ── AI-út (csak a fuvar-kiíró kézi feltöltése) ──
  if (o.useAi && process.env.GEMINI_API_KEY && ((buf && buf.length) || len(text) >= MIN_TEXT)) {
    try {
      const g = await gemini.extract({ text, fileBuffer: buf || undefined, mimeType: mime || undefined,
        samples: o.samples, fileKind: 'order', counts: o.counts });
      const fields = Object.assign({}, g.fields || {});
      const own = o.own || await _own(o.companyId);
      // A saját (fuvarozó) cég nem lehet megbízó.
      if (own) {
        const dig = (x) => String(x || '').replace(/\D/g, '');
        const nm = (x) => String(x || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        if (own.ownCui && dig(fields.client_cui) && dig(fields.client_cui) === dig(own.ownCui)) { fields.client_cui = null; fields.client = null; }
        if (fields.client && (own.ownNames || []).some((n) => nm(n) && nm(n) === nm(fields.client))) fields.client = null;
      }
      // Az AI által kihagyott mezőket a helyi kiolvasás pótolja (ha van szöveg).
      if (len(text) >= MIN_TEXT) {
        try {
          const h = heuristic.extract({ text, samples: o.samples, own });
          for (const [k, v] of Object.entries(h.fields || {})) {
            const cur = fields[k];
            const empty = cur == null || cur === '' || (Array.isArray(cur) && !cur.length);
            if (empty && v != null && v !== '') fields[k] = v;
          }
        } catch (_) { /* pótlás nélkül */ }
      }
      return { fields, confidence: g.confidence, ai_used: true, model: g.model, ocr_used: false, text, learned: {} };
    } catch (e) {
      console.warn('[order-ai] AI-kiolvasás sikertelen, helyi kiolvasás:', e && e.message);
    }
  }
  if (len(docText) < MIN_TEXT && buf && buf.length && OCR_MIME.test(mime)) {
    const t = await _ocr(buf, mime, o.pdfName);
    if (len(t) > len(docText)) { text = (o.docText != null && text !== docText ? text + '\n\n' : '') + t; ocrUsed = true; }
  }
  const own = o.own || await _own(o.companyId);
  const r = heuristic.extract({ text, samples: o.samples, own });
  return { fields: r.fields, confidence: r.confidence, ai_used: false, ocr_used: ocrUsed, text, learned: r.learned };
}

module.exports = { extractFields };
