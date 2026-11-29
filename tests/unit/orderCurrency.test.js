const { ORDER_CURRENCIES, normalizeOrderCurrency } = require('../../lib/orderCurrency');

describe('orderCurrency', () => {
  test('sorrend: EUR az alap, alatta RON', () => {
    expect(ORDER_CURRENCIES[0]).toBe('EUR');
    expect(ORDER_CURRENCIES[1]).toBe('RON');
  });
  test('üres / ismeretlen → EUR', () => {
    expect(normalizeOrderCurrency(undefined)).toBe('EUR');
    expect(normalizeOrderCurrency('')).toBe('EUR');
    expect(normalizeOrderCurrency('XYZ')).toBe('EUR');
  });
  test('aliasok és kisbetű', () => {
    expect(normalizeOrderCurrency('lei')).toBe('RON');
    expect(normalizeOrderCurrency(' ron ')).toBe('RON');
    expect(normalizeOrderCurrency('€')).toBe('EUR');
    expect(normalizeOrderCurrency('huf')).toBe('HUF');
  });
  test('egyedi fallback', () => {
    expect(normalizeOrderCurrency('XYZ', null)).toBe(null);
  });
});
