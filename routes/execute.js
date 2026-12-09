// ============================================================
//  VallorSoft — Generikus dispatcher (/api/execute) — handler-registry
//  Kivágva a régi server.js-ből, a kód-törzs változatlan.
// ============================================================
const express = require('express');
const router = express.Router();
const { requireLogin } = require('../middleware/auth');

// Domain-handler csoportok összefűzése egyetlen registry-be
const handlers = Object.assign(
  {},
  require('../handlers/auth'),
  require('../handlers/orders'),
  require('../handlers/users'),
  require('../handlers/invites'),
  require('../handlers/fleet'),
  require('../handlers/documents'),
  require('../handlers/dashboard'),
  require('../handlers/developer'),
  require('../handlers/routePlannerHandlers'),
  require('../handlers/routeSimple'),
  require('../handlers/hereFeatureHandlers'),
  require('../handlers/billingHandlers'),
  require('../handlers/intakeHandlers'),
  require('../handlers/statisticsHandlers'),
  require('../handlers/fleetCompliance'),
  require('../handlers/driverActivity'),
  require('../handlers/orderEmail'),
  require('../handlers/handover'),
  require('../handlers/clientPortal'),
  require('../handlers/toll'),
  require('../handlers/carriers'),
  require('../handlers/accounting'),
  require('../handlers/mapsProvider'),
  require('../handlers/audit'),
  require('../handlers/uitDeeplink'),
  require('../handlers/gdpr'),
  require('../handlers/stripe'),
  require('../handlers/globalSearch'),
  require('../handlers/ecmr'),
  require('../handlers/bnr'),
  require('../handlers/ordersDone'),
  require('../handlers/favLocations'),
  require('../handlers/opsCenter'),
  require('../handlers/entityDetail'),
  require('../handlers/quotes'),
  require('../handlers/notifications'),
  require('../handlers/mailLog'),
  require('../handlers/permissions'),
  require('../handlers/paymentSchedule'),
  require('../handlers/companySettings'),
  require('../handlers/learnedData'),
  require('../handlers/chatHistory'),
  require('../handlers/orderSeries'),
  require('../handlers/emailTemplates'),
  require('../handlers/pdfTemplates'),
  require('../handlers/emailBuilder'),
  require('../handlers/whatsappChat'),
  require('../handlers/receiptScan'),
  require('../handlers/orderScan'),
  require('../handlers/uitScan'),
  require('../handlers/translate'),
  require('../handlers/orderPostDelivery'),
  require('../handlers/morningDigest'),
  require('../handlers/gpsDailyTrack'),
  require('../handlers/gpsTrack'),
  require('../handlers/gpsToll'),
  require('../handlers/stopMatch'),
  require('../handlers/stopGpsOffers'),
  require('../handlers/orderEta'),
  require('../handlers/statsV2'),
  require('../handlers/statsInsights'),
  require('../handlers/statsHealth'),
  require('../handlers/statsReports'),
  require('../handlers/orderAssignment'),
  require('../handlers/costCalculator'),
  require('../handlers/pdfWorkspace'),
  require('../handlers/documentRegister'),
  require('../handlers/orderTemplates'),
  require('../handlers/orderChat'),
  require('../handlers/mailChat'),
  require('../handlers/mailbox'),
  require('../handlers/orderDocs'),
  require('../handlers/waybillDocs'),
  require('../handlers/waybillDocCheck'),
  require('../handlers/waybillCheck'),
  require('../handlers/docArchive'),
  require('../handlers/docInbox'),
  require('../handlers/backup'),
);

// Publikus (bejelentkezés NÉLKÜL hívható) funkciók — a register.html a
// /api/execute-on hívja az authRegister-t, amit a requireLogin korábban
// 401-gyel blokkolt → meghívókóddal nem lehetett regisztrálni.
const PUBLIC_FUNCTIONS = new Set(['authRegister']);

router.post('/api/execute', function (req, res, next) {
  if (PUBLIC_FUNCTIONS.has((req.body || {}).functionName)) return next();
  return requireLogin(req, res, next);
}, async (req, res) => {
  const { functionName, arguments: args } = req.body || {};
  // CSAK saját, függvény-értékű registry-bejegyzés hívható. A sima
  // `handlers[functionName]` a prototípus-láncot is elérte: pl.
  // functionName="constructor" → Object(req,res,args) lefutott, de sosem
  // válaszolt → a kérés a kapcsolat időtúllépéséig lógott (erőforrás-szivárgás).
  const handler = (typeof functionName === 'string' &&
    Object.prototype.hasOwnProperty.call(handlers, functionName) &&
    typeof handlers[functionName] === 'function') ? handlers[functionName] : null;
  if (handler) {
    // Védőháló: egy handler-en kívüli/elkapatlan hiba ne legyen
    // unhandledRejection (process-leállás), hanem normál hibaválasz.
    try {
      return await handler(req, res, args);
    } catch (err) {
      console.error(`execute handler hiba (${functionName}):`, err);
      if (!res.headersSent) {
        return res.json({ result: { ok: false, err: 'Eroare de server' } });
      }
      return;
    }
  }
  // Ismeretlen funkcio
  return res.json({ result: { ok: false, err: 'Functie necunoscuta: ' + String(functionName).slice(0, 80) } });
});

module.exports = router;
// Teszthez: a registry (duplikált handler-név őr).
Object.defineProperty(module.exports, '_handlers', { value: handlers, enumerable: false });
