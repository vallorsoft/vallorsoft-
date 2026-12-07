// tests/unit/clientFromDoc.test.js — megrendelő → ügyfél (lib/clientByCui ensureClientFromDoc)
'use strict';

const mockQuery = jest.fn();
jest.mock('../../db', () => ({ query: (...a) => mockQuery(...a) }));
const mockAnaf = jest.fn();
jest.mock('../../services/clients', () => ({
  normalizeCui: (c) => String(c || '').replace(/\D/g, ''),
  validateCui: (c) => c.length >= 2,
  anafLookup: (...a) => mockAnaf(...a),
}));
jest.mock('../../lib/audit', () => ({ fromReq: jest.fn(async () => {}) }));

const cb = require('../../lib/clientByCui');

beforeEach(() => { mockQuery.mockReset(); mockAnaf.mockReset(); });

test('nameKey: jogi forma / írásjel / ékezet független', () => {
  expect(cb._nameKey('ACME S.R.L.')).toBe(cb._nameKey('Acme SRL'));
  expect(cb._nameKey('Ștefan Trans SA')).toBe('stefantrans');
});

test('CUI → meglévő ügyfél (nincs ANAF, nincs beszúrás)', async () => {
  mockQuery.mockResolvedValueOnce({ rows: [{ id: 5, denumire: 'ACME SRL', cui_cif: 'RO123' }] });
  const r = await cb.ensureClientFromDoc(1, { name: 'Acme', cui: 'RO123' });
  expect(r).toMatchObject({ client: { id: 5 }, created: false, source: 'cui' });
  expect(mockAnaf).not.toHaveBeenCalled();
  expect(mockQuery.mock.calls[0][1][0]).toBe(1); // company_id-szűrt
});

test('ANAF nem találja → név szerint meglévő ügyfél', async () => {
  mockQuery
    .mockResolvedValueOnce({ rows: [] })                                         // findByCui
    .mockResolvedValueOnce({ rows: [{ id: 9, denumire: 'Acme S.R.L.', cui_cif: null }] }); // findByName
  mockAnaf.mockResolvedValue({ found: false });
  const r = await cb.ensureClientFromDoc(1, { name: 'ACME SRL', cui: 'RO999' });
  expect(r).toMatchObject({ client: { id: 9 }, created: false, source: 'name', anafNotFound: true });
});

test('nincs se CUI-egyezés, se név → új ügyfél a kiolvasott adatokból', async () => {
  mockQuery
    .mockResolvedValueOnce({ rows: [{ id: 1, denumire: 'Más Cég' }] })                    // findByName
    .mockResolvedValueOnce({ rows: [{ id: 42, denumire: 'Beta Logistic', cui_cif: null }] }); // insert
  const r = await cb.ensureClientFromDoc(3, { name: 'Beta Logistic', address: 'Str. Y 2', email: 'a@b.ro' }, { req: {} });
  expect(r).toMatchObject({ client: { id: 42 }, created: true, source: 'doc' });
  const [sql, params] = mockQuery.mock.calls[1];
  expect(sql).toMatch(/INSERT INTO clients/);
  expect(params[0]).toBe(3);
  expect(params).toEqual(expect.arrayContaining(['Beta Logistic', 'Str. Y 2', 'a@b.ro']));
});

test('üres név, nincs CUI → nincs beszúrás', async () => {
  const r = await cb.ensureClientFromDoc(1, { name: '' });
  expect(r.client).toBeNull();
  expect(mockQuery).not.toHaveBeenCalled();
});
