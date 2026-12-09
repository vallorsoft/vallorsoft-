// ============================================================
//  VallorSoft — server.js  (Fázis 1: moduláris felépítés)
//  Csak inicializálás + middleware + route-ok mountolása.
//  Az üzleti logika a routes/, handlers/, services/ mappákban.
// ============================================================
require('dotenv').config();

const express      = require('express');
const path         = require('path');
const session      = require('express-session');
const pgSession    = require('connect-pg-simple')(session);
const quietHours   = require('./lib/quietHours');
const cookieParser = require('cookie-parser');
const pool         = require('./db');
// A lejárt sessionök beépített 15 perces takarítása KI — az éjjel is felébresztené
// a Neon DB-t; helyette a csend-őrzött ütemező takarít (startAllSchedulers).
const sessionStore = new pgSession({
  pool: pool,
  tableName: 'session',
  createTableIfMissing: true,
  pruneSessionInterval: false,
});
const log          = require('./lib/logger');
const errorReporter = require('./lib/errorReporter');

// Opcionális hibamonitorozás (Sentry) — csak ha @sentry/node + SENTRY_DSN van.
errorReporter.init();

// ===== BIZTONSAG: helmet + rate-limit (opcionalis) =====
let helmet, rateLimit;
try { helmet = require('helmet'); } catch (e) { helmet = null; console.warn('helmet nincs telepitve'); }
try { rateLimit = require('express-rate-limit'); } catch (e) { rateLimit = null; console.warn('express-rate-limit nincs telepitve'); }

const app = express();
app.set('trust proxy', 1); // Render / reverse proxy mogotti HTTPS session fix

// ===== GLOBÁLIS VÉDŐHÁLÓ: kezeletlen hibák ne állítsák le némán a szervert =====
process.on('unhandledRejection', (reason) => {
  log.error('unhandledRejection', { reason: reason && reason.message ? reason.message : String(reason) });
  errorReporter.capture(reason instanceof Error ? reason : new Error(String(reason)), { kind: 'unhandledRejection' });
});
process.on('uncaughtException', (err) => {
  // Strukturáltan naplózzuk; a folyamatot — a meglévő üzemeltetési elv szerint —
  // nem állítjuk le (a process-manager úgyis újraindítaná, de a session/DB él).
  log.error('uncaughtException', { err: err && err.message, stack: err && err.stack });
  errorReporter.capture(err, { kind: 'uncaughtException' });
});

// ===== HELMET: HTTP biztonsagi fejlecek =====
if (helmet) {
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: [
          "'self'", "'unsafe-inline'",
          "https://cdnjs.cloudflare.com",
          "https://cdn.jsdelivr.net",
          "https://editor.unlayer.com",
          "https://*.gstatic.com",
          "https://*.googleapis.com",
          "https://*.firebaseio.com",
          "https://*.firebase.com",
          "https://*.firebaseapp.com",
        ],
        scriptSrcElem: [
          "'self'", "'unsafe-inline'",
          "https://cdnjs.cloudflare.com",
          "https://cdn.jsdelivr.net",
          "https://editor.unlayer.com",
          "https://*.gstatic.com",
          "https://*.googleapis.com",
          "https://*.firebaseio.com",
          "https://*.firebase.com",
          "https://*.firebaseapp.com",
        ],
        scriptSrcAttr: ["'unsafe-inline'"], // inline onclick/onchange (helmet default 'none' felulirasa)
        workerSrc: ["'self'", "blob:"],
        styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com", "https://cdnjs.cloudflare.com", "https://cdn.jsdelivr.net"],
        fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
        imgSrc: ["'self'", "data:", "blob:", "https:"],
        connectSrc: [
          "'self'",
          "data:",                          // pdf-lib: fetch(dataURL) az aláírás/pecsét PNG-hez
          "blob:",
          "https://cdnjs.cloudflare.com",   // pdf.js worker fetch → blob-worker (workerSrc: blob:)
          "https://cdn.jsdelivr.net",
          "https://*.firebaseio.com",
          "https://*.firebase.com",
          "https://*.firebaseapp.com",
          "https://*.googleapis.com",
          "wss://*.firebaseio.com",
          "https://api.brevo.com",
          "https://editor.unlayer.com",
        ],
        frameSrc: ["'self'", "https://editor.unlayer.com"],            // menetlevél PDF in-app nézet (azonos eredetű iframe) + Unlayer editor iframe
        frameAncestors: ["'self'"],      // a PDF-oldal csak azonos eredetből ágyazható
        objectSrc: ["'none'"],
        upgradeInsecureRequests: [],
      },
    },
    crossOriginEmbedderPolicy: false, // Firebase miatt ki kell kapcsolni
    hsts: {
      maxAge: 63072000,
      includeSubDomains: true,
      preload: true,
    },
    noSniff: true,
    xssFilter: true,
    frameguard: { action: 'sameorigin' }, // azonos eredetű iframe engedett (PDF in-app nézet); idegen klikk-elrablás tiltva
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  }));
}

// ===== RATE LIMITING: brute-force vedelem =====
if (rateLimit) {
  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 perc
    max: 10,
    message: { success: false, message: 'Tul sok bejelentkezesi kiserletes. Probald ujra 15 perc mulva.' },
    standardHeaders: true,
    legacyHeaders: false,
  });
  const forgotLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, // 1 ora
    max: 5,
    message: { success: false, message: 'Tul sok jelszo-visszaallitasi kerelem. Probald ujra 1 ora mulva.' },
    standardHeaders: true,
    legacyHeaders: false,
  });
  const twofaLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 perc
    max: 10,
    message: { success: false, message: 'Tul sok 2FA-kod probalkozas. Probald ujra 15 perc mulva.' },
    standardHeaders: true,
    legacyHeaders: false,
  });
  app.use('/api/login', loginLimiter);
  app.use('/api/portal/login', loginLimiter);
  app.use('/api/carrier/login', loginLimiter);
  app.use('/api/forgot-password', forgotLimiter);
  // A helyes jelszó utáni TOTP-kód másképp brute-force-olható lenne (6 számjegy, window:2)
  app.use('/api/2fa/verify', twofaLimiter);
  app.use('/api/2fa/setup-verify', twofaLimiter);
  app.use('/api/2fa/settings-verify', twofaLimiter);
}

// Stripe webhook — RAW body kell a signature-ellenőrzéshez, ezért az
// express.json ELŐTT mountoljuk (saját express.raw-val a route-on belül).
app.use(require('./routes/stripe-webhook'));

// Bot-/túlterhelés-védelem (lib/botShield.js): a kérés-törzset a session UTÁN
// olvassuk — 20 MB csak bejelentkezve, névtelenül 200 KB; általános kérés-korlát.
const botShield = require('./lib/botShield');

// Health-check végpontok — auth/session ELŐTT, könnyűek (load balancer / uptime).
app.use(require('./routes/health'));

// Statikus fajlok CSAK a nem-vedett eleresi utakra (public mappan belul a HTML fajlok
// nem szolgalhatoak ki kozvetlenul - a route-ok vedelme lejjebb tortenik)
// Keresőmotor: robots.txt + landing a valódi canonical címmel (a static ELŐTT).
app.use(require('./routes/seo'));
// Böngésző-gyorsítótár: ?v= verziózott JS/CSS 1 napig, minden más újraellenőrzéssel.
app.use(botShield.staticCache);
app.use(express.static(path.join(__dirname, 'public'), { cacheControl: false }));

// Strukturált kérés-naplózás (a statikus fájlokat már a fenti static kiszolgálta,
// így itt csak az API-/oldal-kérések naplózódnak).
app.use(require('./middleware/requestLog'));

// Cookie es session kezeles
app.use(cookieParser());

// Biztonsagi kapu: production-ben SESSION_SECRET nelkul NEM indulhat a szerver
// (kulonben a session-ek alairhatatlanok / kitalalhatoak lennenek). Fejlesztesben tovabbmegy.
if (process.env.NODE_ENV === 'production' && !process.env.SESSION_SECRET) {
  console.error('FATALIS: SESSION_SECRET nincs beallitva production modban — a szerver nem indul el.');
  process.exit(1);
}

app.use(session({
  store: sessionStore,
  secret: process.env.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: process.env.NODE_ENV === 'production',
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 1000 * 60 * 60 * 24 * 7, // 7 nap
  },
}));

// Munkamenet-újraellenőrzés: letiltott/törölt/lefokozott user, lejárt cég-előfizetés,
// jelszócsere, letiltott portál-belépő → a régi session nem él tovább 7 napig.
app.use(require('./middleware/sessionRevalidate').sessionRevalidate);
// Általános kérés-korlát (felhasználónként / névtelenül IP-nként) + kérés-törzs.
app.use(botShield.apiRateLimit);
app.use(botShield.bodyParsers);
app.use(require('./middleware/archiveLock').archiveLock); // éves dokumentum-archívum: zár az utolsó 5 napban

// ===== ROUTE-OK MOUNTOLASA =====
app.use(require('./routes/firebase'));
app.use(require('./routes/legal'));   // dinamikus jogi oldalak + ack
app.use(require('./routes/landing-texts')); // landing marketing szövegek (publikus)
app.use(require('./routes/pages'));
app.use(require('./routes/auth'));
app.use(require('./routes/public-register')); // nyilvános regisztráció + trial
app.use(require('./routes/soferApi'));
app.use(require('./routes/docArchive'));   // cég-archívum ZIP + menetlevél-csomag újraletöltés
app.use(require('./routes/execute'));
app.use(require('./routes/push'));
app.use(require('./routes/ordersRest'));

// ===== INTEGRACIOK (Ugyfelek / CargoTrack GPS / Szamlazas) =====
app.use(require('./routes/clients'));
app.use(require('./routes/cargotrack'));
app.use(require('./routes/invoices'));
app.use(require('./routes/track'));
app.use(require('./routes/portal'));
app.use(require('./routes/carrier-portal'));
app.use(require('./routes/accounting'));
app.use(require('./routes/uit'));
app.use(require('./routes/inbound-orders'));
app.use(require('./routes/client-mail'));
app.use(require('./routes/developer-export'));
app.use(require('./routes/blog'));          // publikus blog cikk API
app.use(require('./routes/trial-select')); // trial csomag-választás + fizetési email
app.use(require('./routes/subscription-cancel'));

// ===== 404 az ismeretlen API-utakra + GLOBÁLIS HIBAKEZELŐ (végső védőháló) =====
// A handlerek általában maguk kezelik a hibájukat; ez csak a réseket fogja be,
// és sosem szivárogtat stack-trace-t a kliensnek.
app.use('/api', (req, res) => {
  res.status(404).json({ success: false, message: 'Endpoint necunoscut: ' + (req.originalUrl || req.path) });
});
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  // Túl nagy / hibás JSON törzs (pl. bot) — nem szerverhiba, nem naplózzuk hibaként.
  if (!res.headersSent && err && (err.type === 'entity.too.large' || err.status === 413)) {
    return res.status(413).json({ success: false, message: 'Cererea este prea mare.' });
  }
  if (!res.headersSent && err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, message: 'Cerere invalidă.' });
  }
  log.error('unhandled-route-error', { id: req.id, path: req.path, err: err && err.message, stack: err && err.stack });
  errorReporter.capture(err, { id: req.id, path: req.path, method: req.method });
  if (res.headersSent) return next(err);
  if (req.path && req.path.indexOf('/api') === 0) {
    return res.status(500).json({ success: false, message: 'Eroare de server' });
  }
  res.status(500).send('Eroare de server');
});

// ===== ÜTEMEZŐK =====
// Csak a VEZETŐ példány futtatja őket (több Fly-gép → különben duplikált
// e-mailek/push-ok/IMAP-feldolgozás), és csak a DB-migrációk UTÁN indulnak
// (friss deploynál az első tick ne fusson hiányzó táblába). lib/schedulerLeader.js
const schedulerLeader = require('./lib/schedulerLeader');
const { startDocArchiveScheduler, startWaybillDocCheckScheduler, startBnrRatesScheduler, startIntakeScheduler, startExpiryScheduler, startGpsMileageScheduler, startMonthEndSnapshotScheduler, startServiceDueScheduler, startMonthlyReportScheduler, startEFacturaStatusScheduler, startTrialExpiryScheduler, startTrialReminderScheduler, startCancelReminderScheduler, startStatsReportScheduler, startPaymentDueScheduler, startPdfWorkspaceCleanup, startMorningDigestScheduler, startGpsDailyTrackScheduler, startChatHistoryCleanup, startGpsTrackHistoryScheduler, startStopMatchScheduler, startGpsOfferScanScheduler, startOrderRouteKmScheduler, startBorderAutoScheduler, startFuelLossScheduler, startOrderEtaScheduler } = require('./services/scheduler');
function startAllSchedulers() {
  // Hó-végi GPS snapshot: a hónap utolsó napján 23:00–23:59 kell futnia, ezért
  // a csendes időn KÍVÜL marad (a tick DB-t csak ekkor kérdez).
  startMonthEndSnapshotScheduler();
  // Minden más ütemező éjjel (DB_QUIET_HOURS, alap 23–5) szünetel → a Neon elalszik.
  quietHours.guardTimers(startQuietAwareSchedulers);
}

function startQuietAwareSchedulers() {
  setInterval(() => {
    try { sessionStore.pruneSessions((e) => { if (e) console.warn('Session-takarítás hiba:', e.message); }); }
    catch (e) { console.warn('Session-takarítás hiba:', e.message); }
  }, 30 * 60 * 1000);
  startIntakeScheduler();
  startExpiryScheduler();
  startGpsMileageScheduler();
  startServiceDueScheduler();         // km-/dátum-alapú szerviz-esedékesség riasztás (push + e-mail)
  startMonthlyReportScheduler();
  startEFacturaStatusScheduler();
  startTrialExpiryScheduler();       // trial lejárat e-mail értesítő (14. nap)
  startTrialReminderScheduler();     // trial emlékeztető 3d és 1d előtt
  startCancelReminderScheduler();    // lemondás: utolsó-napi emlékeztető + lejárt véglegesítés
  startStatsReportScheduler();       // Statisztika 2.0 időzített riportok (daily/weekly/monthly)
  startPaymentDueScheduler();        // Sofőr csoportos kifizetés: scheduled paid_at napján e-mail az adminnak
  startPdfWorkspaceCleanup();        // Aláírás/pecsét munkatér: >24h dokumentumok törlése (6 óránként)
  startMorningDigestScheduler();     // Reggeli összefoglaló (cégenként állítható, alap 07:00 Europe/Bucharest)
  startGpsDailyTrackScheduler();     // Napi GPS útvonal (breadcrumb) — 10 percenként, mozgás-szűrővel
  startGpsTrackHistoryScheduler();   // GPS útvonal-előzmény: teljes pont-sor naponként mentve + úthálózatra illesztve
  startFuelLossScheduler();          // üzemanyag-hiány riasztás (GPS tartály-szint, 100 / 250 L)
  startBorderAutoScheduler();        // határátlépés automatikusan a GPS-ből (Románia-geozóna)
  startDocArchiveScheduler();        // éves dokumentum-archívum: figyelmeztetés + régi csomagok törlése
  startWaybillDocCheckScheduler();   // menetlevél dokumentum-csomag ellenőrzése (helyben)
  startStopMatchScheduler();         // tényleges fel-/lerakási címek a GPS-ből (csak Admin/Manager látja)
  startGpsOfferScanScheduler();      // elfelejtett állomás-gomb: GPS-keresés a lerakási nap 18:00 / másnap 08:00 / 18:00 → push a sofőrnek
  startOrderEtaScheduler();          // 🛞 fuvar ETA (várható érkezés) — 3 óránként, csak HERE-kulcsos cégnél
  startOrderRouteKmScheduler();      // fuvar teljes km (minden állomás, üres km is) + menetlevél Plecare→Sosire
  require('./services/companyBackup').startCompanyBackupScheduler(); // cégenkénti éjszakai mentés (Cloudflare R2)
  require('./services/systemBackup').startSystemBackupScheduler();   // TELJES rendszer-mentés (havi teljes + éjszakai változások, R2)
  startBnrRatesScheduler();          // BNR árfolyamok (minden valuta) napi mentése
  startChatHistoryCleanup();         // AI-chat beszélgetések: megőrzési idő (alap 365 nap) utáni törlés

  // Opcionális automatikus DB-mentés (alapból KI; BACKUP_ENABLED=true + BACKUP_DIR).
  require('./services/backup').startBackupScheduler();
}


// (megtartva az eredetibol; jelenleg nincs hasznalatban)
const getNowStr = () => new Date().toISOString().replace('T', ' ').substring(0, 19);

// ===== DB MIGRÁCIÓ-FUTTATÓ (séma-drift ellen, indításkor) =====
// Managed DB-ken (Neon) a migrációk kézi futtatása könnyen kimarad — ezért
// minden db/*.sql migráció pontosan EGYSZER lefut, az eredményt a
// schema_migrations tábla rögzíti. A migrációk idempotensek, de néhány
// szándékosan destruktív lépést is tartalmaznak (pl. oszlop-eltávolítás),
// ezért nem futtatjuk őket minden indulásnál újra. Két menet fut, hogy a
// fájlnév-sorrendből adódó függőségek (pl. uit-anaf-confirm a uit-migration
// előtt) ugyanazon induláson belül feloldódjanak. Hiba NEM állítja meg a
// szervert — csak naplózódik, és a következő indulásnál újrapróbálódik.
const fs = require('fs');
const migrationsDone = (async () => {
  try {
    await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      filename   TEXT PRIMARY KEY,
      applied_at TIMESTAMP DEFAULT NOW()
    )`);
    const dir = path.join(__dirname, 'db');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
    for (let pass = 1; pass <= 2; pass++) {
      for (const f of files) {
        const done = await pool.query('SELECT 1 FROM schema_migrations WHERE filename = $1', [f]);
        if (done.rows.length) continue;
        try {
          await pool.query(fs.readFileSync(path.join(dir, f), 'utf8'));
          await pool.query('INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT DO NOTHING', [f]);
          console.log(`Migráció lefuttatva: ${f}`);
        } catch (e) {
          if (pass === 2) console.error(`Migráció hiba (${f}) — kihagyva, a szerver tovább indul:`, e.message);
        }
      }
    }
  } catch (e) {
    console.error('Migráció-futtató hiba (a szerver tovább indul):', e.message);
  }
})();

// Ütemezők: a migrációk után, csak a vezető példányon.
migrationsDone.then(() => schedulerLeader.runWhenLeader(pool, startAllSchedulers));

// Leálláskor (Fly: SIGTERM) a vezető-bérlet elengedése → a másik gép azonnal átveszi.
['SIGTERM', 'SIGINT'].forEach((sig) => process.once(sig, () => {
  schedulerLeader.release(pool).finally(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}));

// ===== SZERVER INDITAS =====
var PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log('Szerver fut a http://localhost:' + PORT + ' cimen');
});
