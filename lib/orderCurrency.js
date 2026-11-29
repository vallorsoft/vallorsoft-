'use strict';
// Fuvar-ár pénzneme — EGY forrás a szerveren (kliens párja: public/order-currency.js).
// Sorrend = a választó sorrendje: EUR az alap, alatta RON, utána a többi.
const ORDER_CURRENCIES = ['EUR', 'RON', 'HUF', 'USD', 'GBP', 'CHF', 'PLN', 'CZK', 'BGN'];
const ALIASES = { LEI: 'RON', LEU: 'RON', RON: 'RON', '€': 'EUR', EURO: 'EUR', EUR: 'EUR', FT: 'HUF', FORINT: 'HUF', '$': 'USD' };

// Ismeretlen / üres → EUR (alap). Sosem dob.
function normalizeOrderCurrency(v, fallback) {
  const fb = fallback === undefined ? 'EUR' : fallback;
  if (v == null) return fb;
  let s = String(v).trim().toUpperCase().replace(/\./g, '');
  if (!s) return fb;
  if (ALIASES[s]) s = ALIASES[s];
  return ORDER_CURRENCIES.includes(s) ? s : fb;
}

module.exports = { ORDER_CURRENCIES, normalizeOrderCurrency };
