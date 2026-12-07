// tests/unit/stopCount.test.js — a felrakó / lerakó pontok száma a felhasználó megadása szerint
'use strict';
const sc = require('../../lib/stopCount');

// Szintetikus megrendelő (QuickCargo-szerű elrendezés, kitalált adatokkal).
const TEXT = [
  'Beta Logistic SRL', 'CUI/CIF: RO11111111', 'TIP DE ÎNCĂRCARE: FTL',
  'COMANDA DE TRANSPORT RUTIER SERIE/NUMAR:BL-100',
  'DETALII INCARCARE', 'DATA/ORALOCATIEREFERINTA', '2026-12-08',
  'ALFA PARTS SA / Jan Kowalski-+48 600 000 000',
  'Address: ul. Przykladowa 5, Rzeszow, 35001, Polonia',
  'DETALII DESCARCARE', 'DATA/ORALOCATIEREFERINTA', '2026-12-10',
  'GAMMA DEPOZIT SRL',
  'Address: Strada Exemplu 7, Sibiu, 550000, Romania',
  'PRET AGREAT1500 EUR + TVA', 'MODALITATE PLATA',
  'Sa respecte data si orele de incarcare si descarcare conform comenzii, in caz contrar poate datora penalizari de 20%',
].join('\n');

// Ahogy a helyi kiolvasás tévesen adta (fejlécek, ár-sor, jogi mondat is pontnak).
const NOISY = {
  pickups: [
    { loc: 'FTL, COMANDA DE TRANSPORT RUTIER SERIE/NUMAR:BL-100' },
    { loc: 'DATA/ORALOCATIEREFERINTA', data: '2026-12-08' },
    { loc: 'ul. Przykladowa 5, Rzeszow, 35001, Polonia' },
  ],
  deliveries: [
    { loc: 'DATA/ORALOCATIEREFERINTA', data: '2026-12-10' },
    { loc: 'Strada Exemplu 7, Sibiu, 550000, Romania, PRET AGREAT1500 EUR + TVA, MODALITATE PLATA' },
    { loc: 'respecte data si de incarcare si descarcare conform comenzii, in caz contrar poate datora penalizari de 20%', firma: '24h/24h si sa' },
    { loc: null, firma: 'Beta Logistic SRL' },
  ],
};

test('szakasz-alapú kiolvasás: cím + cég + dátum', () => {
  expect(sc.sectionStops(TEXT, 'pickup')).toEqual([
    { loc: 'ul. Przykladowa 5, Rzeszow, 35001, Polonia', firma: 'ALFA PARTS SA', data: '2026-12-08' }]);
  expect(sc.sectionStops(TEXT, 'delivery')).toEqual([
    { loc: 'Strada Exemplu 7, Sibiu, 550000, Romania', firma: 'GAMMA DEPOZIT SRL', data: '2026-12-10' }]);
});

test('1 + 1 megadva → pontosan 1 felrakó és 1 lerakó, a valódiak', () => {
  const f = sc.applyCounts(NOISY, TEXT, { pickups: 1, deliveries: 1 });
  expect(f.pickups).toHaveLength(1);
  expect(f.deliveries).toHaveLength(1);
  expect(f.loc_incarcare).toMatch(/Rzeszow/);
  expect(f.firma_incarcare).toBe('ALFA PARTS SA');
  expect(f.loc_descarcare).toBe('Strada Exemplu 7, Sibiu, 550000, Romania');
  expect(f.data_descarcare).toBe('2026-12-10');
});

test('szakasz nélkül (pl. fotó) is kiszűri a szemetet, a dátum a következő pontra száll', () => {
  const f = sc.applyCounts(NOISY, '', { pickups: 1, deliveries: 1 });
  expect(f.loc_incarcare).toBe('ul. Przykladowa 5, Rzeszow, 35001, Polonia');
  expect(f.data_incarcare).toBe('2026-12-08');
  expect(f.loc_descarcare).toBe('Strada Exemplu 7, Sibiu, 550000, Romania');
});

test('több pont kérve, mint amennyi van → üres helyekkel kiegészítve', () => {
  const f = sc.applyCounts(NOISY, TEXT, { pickups: 2, deliveries: 3 });
  expect(f.pickups).toHaveLength(2);
  expect(f.deliveries).toHaveLength(3);
  expect(f.deliveries[1]).toEqual({ loc: null, firma: null, data: null });
});

test('darabszám nélkül változatlan', () => {
  expect(sc.applyCounts(NOISY, TEXT, null)).toBe(NOISY);
});

describe('lib/orderText — ár + megrendelés-szám (QuickCargo-szerű)', () => {
  const ot = require('../../lib/orderText');
  const T = [
    'Beta Logistic SRL', 'CUI/CIF: RO11111111',
    'COMANDA DE TRANSPORT RUTIER SERIE/NUMAR:BL-450107.12.2026',
    'DETALII DESCARCARE', 'DATA/ORALOCATIEREFERINTA', '2026-12-10', 'GAMMA DEPOZIT SRL',
    'Address: Strada Exemplu 7, Sibiu, 550000, Romania',
    'PRET AGREAT1500 EUR + TVA', 'MODALITATE PLATA',
  ].join('\n');

  test('az ár-sor nem olvad a lerakó címébe → ár kiolvasva', () => {
    const f = ot.parseOrderText(T, {}).fields;
    expect(f.pret).toBe(1500);
    expect(f.valuta).toBe('EUR');
    expect(String(f.loc_descarcare || '')).not.toMatch(/PRET/);
  });

  test('SERIE/NUMAR + hozzátapadt dátum → a szám a dátum nélkül', () => {
    expect(ot.parseOrderText(T, {}).fields.ref).toBe('BL-4501');
  });
});
