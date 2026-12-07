// tests/unit/docPrivacy.test.js — ÁLLANDÓ SZABÁLY: megrendelő, számla/bon, fuvar-fotó
// soha nem hagyja el a szervert. A VALÓDI geminiJson + order-ai modult hívjuk,
// a `fetch` kémkedik: egyetlen hálózati hívás sem történhet.
'use strict';

const docPrivacy = require('../../lib/docPrivacy');
const { extractJson } = require('../../lib/geminiJson');
const orderAi = require('../../services/order-ai');

describe('lib/docPrivacy', () => {
  const origFetch = global.fetch;
  const origKey = process.env.GEMINI_API_KEY;
  beforeEach(() => { global.fetch = jest.fn(); process.env.GEMINI_API_KEY = 'test-key'; });
  afterAll(() => {
    global.fetch = origFetch;
    if (origKey === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = origKey;
  });

  test('a kapcsoló kódba égetve BE van', () => {
    expect(docPrivacy.DOCS_LOCAL_ONLY).toBe(true);
  });

  test.each([
    [{ inlineData: { mimeType: 'image/jpeg', data: 'AAAA' } }],
    [{ inline_data: { mime_type: 'application/pdf', data: 'AAAA' } }],
    [{ fileData: { fileUri: 'gs://x' } }],
  ])('fájl-rész (%o) → elutasítva, hálózat nélkül', async (part) => {
    await expect(extractJson({ systemPrompt: 'x', parts: [part, { text: 'y' }] }))
      .rejects.toMatchObject({ code: 'DOCS_LOCAL_ONLY', status: 403 });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('csak a bon (receipt) és a fuvar-kiíró megrendelője (order) vihet fájlt', async () => {
    const img = [{ inlineData: { mimeType: 'image/jpeg', data: 'AAAA' } }];
    for (const k of ['invoice', 'uit', 'photo', 'waybill', undefined]) {
      await expect(extractJson({ systemPrompt: 'x', parts: img, fileKind: k }))
        .rejects.toMatchObject({ code: 'DOCS_LOCAL_ONLY' });
    }
    expect(global.fetch).not.toHaveBeenCalled();
    expect(docPrivacy.fileAllowed('receipt')).toBe(true);
    expect(docPrivacy.fileAllowed('order')).toBe(true);
    expect(docPrivacy.ALLOWED_FILE_KINDS).toEqual(['receipt', 'order']);
  });

  test('fuvar-kiíró (useAi) → AI-val olvas; a saját cég nem lehet megbízó', async () => {
    global.fetch.mockResolvedValue({ ok: true, status: 200, text: async () => JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify({ client: 'ACME SRL', client_cui: 'RO123', loc_incarcare: 'Cluj', confidence: 0.9 }) }] } }],
    }) });
    const r = await orderAi.extractFields({ fileBuffer: Buffer.from('%PDF'), mimeType: 'application/pdf', useAi: true,
      own: { ownNames: ['Vallor'], ownCui: '' } });
    expect(r.ai_used).toBe(true);
    expect(r.fields.loc_incarcare).toBe('Cluj');
    expect(global.fetch).toHaveBeenCalled();
    global.fetch.mockReset();
    global.fetch.mockResolvedValue({ ok: true, status: 200, text: async () => JSON.stringify({
      candidates: [{ content: { parts: [{ text: JSON.stringify({ client: 'Vallor Team SRL', client_cui: 'RO 47859317' }) }] } }],
    }) });
    const r2 = await orderAi.extractFields({ fileBuffer: Buffer.from('%PDF'), mimeType: 'application/pdf', useAi: true,
      own: { ownNames: ['Vallor Team SRL'], ownCui: '47859317' } });
    expect(r2.fields.client).toBeNull();
    expect(r2.fields.client_cui).toBeNull();
  });

  test('megrendelő-kiolvasás useAi nélkül (pl. e-mail) mindig helyi, hálózat nélkül', async () => {
    const r = await orderAi.extractFields({
      text: 'Comanda nr. REF-123 CUI RO47859317 pret 1500 EUR',
      fileBuffer: Buffer.from('%PDF'), mimeType: 'application/pdf', aiEnabled: true,
    });
    expect(r.ai_used).toBe(false);
    expect(r.fields.client_cui).toMatch(/47859317/);
    expect(global.fetch).not.toHaveBeenCalled();
  });
});
