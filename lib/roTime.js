// ============================================================
//  VallorSoft — lib/roTime.js
//  Román (Europe/Bucharest) helyi idő ↔ valós időpont, EGY helyen.
//
//  A menetlevél indulás / érkezés ideje a sofőr által beírt HELYI idő
//  ('YYYY-MM-DDTHH:MM', zóna nélkül). Ezt korábban `new Date(...)`-tel
//  olvastuk, ami a SZERVER zónájában értelmez (Fly = UTC) — így a 10:40-es
//  indulásból 12:40 lett, és az indulás napja kiesett a diurnából.
//
//  Szabály: zóna nélküli időt MINDIG bukaresti helyi időként értelmezünk,
//  zónás (Z / +02:00) szöveget és Date-et valós időpontként.
// ============================================================
const TZ = 'Europe/Bucharest';

const _fmt = new Intl.DateTimeFormat('sv-SE', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
});

/** Valós időpont (ms) → bukaresti {date:'YYYY-MM-DD', time:'HH:MM'}. */
function roParts(ms) {
  const d = new Date(ms);
  if (isNaN(d.getTime())) return null;
  const s = _fmt.format(d);                 // 'YYYY-MM-DD HH:MM:SS'
  return { date: s.slice(0, 10), time: s.slice(11, 16) };
}

/** Valós időpont (ms) → bukaresti naptári nap. */
function roDay(ms) { const p = roParts(ms); return p ? p.date : ''; }

/** Bukaresti helyi dátum + óra → valós időpont (ms). Téli / nyári idő helyesen. */
function roLocalToMs(date, time) {
  const m = /^(\d{4}-\d{2}-\d{2})$/.exec(String(date || '').trim());
  if (!m) return null;
  const t = /^(\d{1,2}):(\d{2})/.exec(String(time || '00:00').trim());
  if (!t) return null;
  const want = Date.parse(m[1] + 'T' + ('0' + t[1]).slice(-2) + ':' + t[2] + ':00Z');
  if (!Number.isFinite(want)) return null;
  let guess = want;
  for (let k = 0; k < 3; k++) {
    const p = roParts(guess);
    if (!p) return null;
    const got = Date.parse(p.date + 'T' + p.time + ':00Z');
    if (got === want) break;
    guess += want - got;
  }
  return guess;
}

const _ZONED = /(Z|[+-]\d{2}:?\d{2})$/i;

/**
 * Bármilyen időbemenet → valós időpont (ms).
 *   - zóna nélküli 'YYYY-MM-DD[THH:MM]' → bukaresti helyi idő
 *   - zónás szöveg ('…Z', '…+02:00') és Date → ahogy van
 */
function toMs(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v.getTime();
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = String(v).trim();
  if (!s) return null;
  if (_ZONED.test(s)) { const ms = Date.parse(s); return Number.isFinite(ms) ? ms : null; }
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{1,2}):(\d{2}))?/.exec(s);
  if (!m) return null;
  return roLocalToMs(m[1], m[2] ? m[2] + ':' + m[3] : '00:00');
}

/**
 * A menetlevélen TÁROLT indulás / érkezés (fuvarlevelek.indulas_dt / erkezes_dt)
 * → zóna nélküli helyi idő 'YYYY-MM-DDTHH:MM'. A tárolt érték a beírt helyi idő
 * számjegyeit hordozza (UTC-ként olvasva) — ugyanígy olvassa a nyomtatvány is
 * (`waybillRows.tripEndpoint`).
 */
function wallFromDb(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v.toISOString().slice(0, 16);
  const m = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}))?/.exec(String(v).trim());
  return m ? m[1] + 'T' + (m[2] || '00:00') : null;
}

module.exports = { TZ, roParts, roDay, roLocalToMs, toMs, wallFromDb };
