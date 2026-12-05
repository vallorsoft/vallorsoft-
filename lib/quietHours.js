// ============================================================
//  VallorSoft — Éjszakai csendes idő (DB-pihentetés)
//
//  Cél: a Neon adatbázis-gép (compute) csak akkor áll le, ha kb. 5 percig
//  egyetlen lekérdezés sem érkezik. A háttér-ütemezők 1–15 percenként
//  kérdeznek → a gép a hónap minden percében futott (2026-11: 163 CU-óra
//  25 nap alatt = folyamatos futás). Éjjel (alap 23:00–05:00, Europe/Bucharest)
//  az ütemezők nem futnak → a Neon elalszik, ~25%-kal kevesebb compute.
//
//  Beállítás: DB_QUIET_HOURS="23-5" (alap) · "0-5" · "off" (kikapcsolva).
//  A felhasználói kérések éjjel is működnek (felébresztik a DB-t) — csak a
//  háttérmunka szünetel; reggel minden ütemező magától pótolja a lemaradást.
// ============================================================
const TZ = 'Europe/Bucharest';

function parseWindow(raw) {
  const s = String(raw == null ? '23-5' : raw).trim().toLowerCase();
  if (!s || s === 'off' || s === 'false' || s === '0' || s === 'no') return null;
  const m = s.match(/^(\d{1,2})\s*-\s*(\d{1,2})$/);
  if (!m) return null;
  const from = parseInt(m[1], 10), to = parseInt(m[2], 10);
  if (from > 23 || to > 23 || from === to) return null;
  return { from, to };
}

function _window() { return parseWindow(process.env.DB_QUIET_HOURS); }

// Bukaresti óra / perc / másodperc.
function bucharestHMS(now) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(now || new Date());
  const g = (t) => parseInt((parts.find((p) => p.type === t) || {}).value, 10) || 0;
  return { h: g('hour') % 24, m: g('minute'), s: g('second') };
}

function _inWindow(h, w) {
  return w.from < w.to ? (h >= w.from && h < w.to) : (h >= w.from || h < w.to);
}

// Most csendes idő van-e.
function isQuiet(now, win) {
  const w = win === undefined ? _window() : win;
  if (!w) return false;
  return _inWindow(bucharestHMS(now).h, w);
}

// Hány másodperc van hátra a csendes időből (0, ha nincs csend).
function secondsUntilEnd(now, win) {
  const w = win === undefined ? _window() : win;
  if (!w || !isQuiet(now, w)) return 0;
  const { h, m, s } = bucharestHMS(now);
  const cur = h * 3600 + m * 60 + s;
  let end = w.to * 3600;
  if (end <= cur) end += 24 * 3600;
  return end - cur;
}

// Az `fn` futása alatt létrehozott setInterval/setTimeout callbackeket
// becsomagolja: csendes időben a hívás NEM fut, hanem a csend végére (+ legfeljebb
// 5 perc szórás) halasztódik — callbackenként legfeljebb egy halasztott futás.
// (Korábban egyszerűen kimaradt: egy éjjel induló gép 24 órás ütemezője így minden
// nap éjjel esett volna ki, és soha nem futott le.) A futó tick-eken belüli
// (később létrehozott) időzítők — sleep, AbortController — érintetlenek.
const DEFER_JITTER_SEC = 300;
function guardTimers(fn) {
  const origI = global.setInterval, origT = global.setTimeout;
  const wrap = (cb) => {
    if (typeof cb !== 'function') return cb;
    let deferred = false;
    return function quietGuarded() {
      if (!isQuiet()) return cb.apply(this, arguments);
      if (!deferred) {
        deferred = true;
        const self = this, args = arguments;
        const ms = (secondsUntilEnd() + Math.floor(Math.random() * DEFER_JITTER_SEC)) * 1000;
        const t = origT(() => { deferred = false; if (!isQuiet()) cb.apply(self, args); }, Math.max(1000, ms));
        if (t && typeof t.unref === 'function') t.unref();
      }
      return undefined;
    };
  };
  global.setInterval = function (cb, ms, ...a) { return origI(wrap(cb), ms, ...a); };
  global.setTimeout = function (cb, ms, ...a) { return origT(wrap(cb), ms, ...a); };
  try { return fn(); } finally { global.setInterval = origI; global.setTimeout = origT; }
}

module.exports = { parseWindow, isQuiet, secondsUntilEnd, guardTimers, bucharestHMS };
