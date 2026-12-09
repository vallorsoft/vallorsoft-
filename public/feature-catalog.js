// public/feature-catalog.js
// A bekapcsolható/kikapcsolható menüpontok KÖZÖS katalógusa.
// Használja: admin/manager (elrejtés) + developer (kapcsolók).
// A `key` az admin/manager sidebar data-tab értéke (az utvonaltervezes a /utvonaltervezes link).
// `core:true` -> mindig elérhető, nem kapcsolható ki (pl. Beállítások).
window.VS_FEATURES = [
  { key: 'dash',             label: 'Vezérlőpult',                 group: 'Áttekintés' },
  { key: 'ops-center',       label: 'Operatív központ 🎛️',         group: 'Áttekintés' },
  { key: 'orders-form',      label: 'Fuvar kiírás',                group: 'Fuvarozás & Logisztika' },
  { key: 'orders-list',      label: 'Fuvar kezelés',               group: 'Fuvarozás & Logisztika' },
  { key: 'orders-deleted',   label: 'Törölt fuvarok 🗑️',           group: 'Fuvarozás & Logisztika' },
  { key: 'orders-import',    label: 'Fuvar CSV-import (📥)',        group: 'Fuvarozás & Logisztika' },
  // OPT-IN (alapból KI): ügyfél-portál — a megrendelő saját belépéssel látja
  // a fuvarjait + dokumentumokat, és új fuvart igényelhet. Developer kapcsolja.
  { key: 'client-portal',    label: 'Ügyfél-portál (🔑)',          group: 'Fuvarozás & Logisztika', optIn: true },
  { key: 'carrier-portal',   label: 'Alvállalkozói portál (🔑)',   group: 'Fuvarozás & Logisztika', optIn: true },
  { key: 'carrier-gps',      label: 'Alvállalkozói jármű GPS-követés 🛰️', group: 'Fuvarozás & Logisztika' },
  { key: 'inbound',          label: 'Beérkező megrendelések',      group: 'Fuvarozás & Logisztika' },
  { key: 'client-requests',  label: 'Ügyfél kérések (📋)',         group: 'Fuvarozás & Logisztika' },
  { key: 'orders-planner',   label: 'Tervezőtábla (diszpécser)',   group: 'Fuvarozás & Logisztika' },
  { key: 'received-fuv',     label: 'Fuvarlevelek',                group: 'Fuvarozás & Logisztika' },
  { key: 'warehouse',        label: 'Raktár (leadott áru) 📦',     group: 'Fuvarozás & Logisztika' },
  { key: 'driver-docs-pane', label: 'Feltöltött iratok & CMR-ek',  group: 'Fuvarozás & Logisztika' },
  { key: 'ecmr',             label: 'e-CMR (digitális CMR) 📝',     group: 'Dokumentumok' },
  { key: 'doc-register',     label: 'Dokumentum-nyilvántartás 📇',  group: 'Dokumentumok' },
  { key: 'order-docs',       label: 'Fuvar-dokumentumok 📎',        group: 'Dokumentumok' },
  { key: 'utvonaltervezes',  label: 'Útvonaltervezés',             group: 'Fuvarozás & Logisztika' },
  // OPT-IN (alapból KI): a fuvar-kiírón térképes cím-kiegészítés + auto-km
  // + útvonal-előnézet köztespontokkal. A developer kapcsolja be cégenként.
  { key: 'order-route-map',  label: 'Térképes km + útvonal-előnézet (fuvar-kiírás) 🗺️', group: 'Fuvarozás & Logisztika' },
  { key: 'stats-overview',   label: 'Statisztika — Áttekintés',    group: 'Statisztika & Riport' },
  { key: 'stats-finance',    label: 'Statisztika — Pénzügy',       group: 'Statisztika & Riport' },
  { key: 'stats-fuel',       label: 'Statisztika — Fogyasztás',    group: 'Statisztika & Riport' },
  { key: 'stats-purchases',  label: 'Statisztika — Vásárlások',    group: 'Statisztika & Riport' },
  { key: 'stats-drivers',    label: 'Statisztika — Sofőr teljesítmény', group: 'Statisztika & Riport' },
  { key: 'stats-vehicles',   label: 'Statisztika — Jármű kihasználtság', group: 'Statisztika & Riport' },
  { key: 'stats-clients',    label: 'Statisztika — Ügyfél riport', group: 'Statisztika & Riport' },
  { key: 'stats-co2',        label: 'Statisztika — CO₂ riport',    group: 'Statisztika & Riport' },
  { key: 'stats-sla',        label: 'Statisztika — SLA & életciklus', group: 'Statisztika & Riport' },
  // ── Statisztika 2.0 (v2) — új váz, mentett nézetekkel, cél-értékekkel.
  // A régi stats-* fülek külön kapcsolók maradnak; a cég átmenetileg mindkettőt
  // láthatja (a legacy PR #11-ig marad). A v2 fő tabjai (overview/finance/…)
  // ugyanezen a `stats-v2` kulcson keresztül aktívak.
  { key: 'stats-v2',         label: 'Statisztika 2.0 (új) 📊',      group: 'Statisztika & Riport' },
  { key: 'decont',           label: 'Sofőr-elszámolás (decont)',   group: 'Fuvarozás & Logisztika' },
  { key: 'invoices-out',     label: 'Kimenő számlák 📤',           group: 'Pénzügy' },
  { key: 'invoices-in',      label: 'Bejövő számlák (alvállalkozói) 📥', group: 'Pénzügy' },
  { key: 'bnr-rate',         label: 'BNR árfolyam 💱',             group: 'Pénzügy' },
  { key: 'payment-schedule', label: 'Fizetési ütemterv 📅',        group: 'Pénzügy' },
  { key: 'orders-done',      label: 'Teljesített fuvarok',         group: 'Fuvarozás & Logisztika' },
  { key: 'quotes',           label: 'Árajánlatok 📝',              group: 'Fuvarozás & Logisztika' },
  { key: 'active-fleet',     label: 'Aktív flotta',                group: 'Flotta & Megfelelés' },
  { key: 'sofer-activity',   label: 'Sofőr-aktivitás',             group: 'Flotta & Megfelelés' },
  // 'tracking': nem menüpont, hanem a fuvarlista 🌍 gombja (publikus ügyfél
  // követő-link) — a kapcsoló a gombot és a link-generálást tiltja.
  { key: 'tracking',         label: 'Ügyfél tracking-link (🌍)',   group: 'Fuvarozás & Logisztika' },
  { key: 'expiries',         label: 'Lejáratok & riasztások',      group: 'Flotta & Megfelelés' },
  { key: 'service-log',      label: 'Szerviz & karbantartás',      group: 'Flotta & Megfelelés' },
  { key: 'fuel-import',      label: 'Üzemanyagkártya-import (⛽)',  group: 'Flotta & Megfelelés' },
  { key: 'axle-load',        label: 'Tengelyterhelés-kalkulátor (⚖️)', group: 'Flotta & Megfelelés' },
  // 'monthly-report': nem menüpont — a havi e-mail összefoglalót kapcsolja (scheduler).
  { key: 'monthly-report',   label: 'Havi e-mail összefoglaló (📧)', group: 'Flotta & Megfelelés' },
  { key: 'users',            label: 'Munkatársak kezelése',        group: 'Adminisztráció' },
  { key: 'invites',          label: 'Meghívókódok',                group: 'Adminisztráció' },
  { key: 'internal-drivers', label: 'Belső sofőrök',               group: 'Adminisztráció' },
  { key: 'external-drivers', label: 'Külső sofőrök',               group: 'Adminisztráció' },
  { key: 'vehicles',         label: 'Járművek',                    group: 'Adminisztráció' },
  { key: 'clients',          label: 'Ügyfelek',                    group: 'Adminisztráció' },
  // FIGYELEM: a 'billing' fül CSAK a Manager felületen létezik, az
  // 'integrations' CSAK az Adminon — a kapcsoló a másik szerepkörre nem hat.
  { key: 'billing',          label: 'Számlázás fül (csak Manager)', group: 'Adminisztráció' },
  { key: 'integrations',     label: 'Integrációk fül (csak Admin)', group: 'Adminisztráció' },
  { key: 'signature',        label: 'Aláírás és bélyegző',         group: 'Adminisztráció' },
  { key: 'notifications',    label: 'Értesítések 🔔',              group: 'Adminisztráció' },
  { key: 'mail-log',         label: 'Levél-napló ✉️',              group: 'Adminisztráció' },
  { key: 'learned-data',     label: 'Tanult adatok 🧠',            group: 'Adminisztráció' },
  { key: 'chat-history',     label: 'Chat-beszélgetések + emlékezet 💬', group: 'Adminisztráció' },
  { key: 'chat-learning',    label: 'AI-chat tanulás (nem értett mondatok 30 napig) 🧠', group: 'Adminisztráció' },
  { key: 'email-templates',  label: 'E-mail sablonok ✉️',          group: 'Adminisztráció' },
  { key: 'email-builder',    label: 'E-mail szerkesztő & kiküldés 📧', group: 'Adminisztráció' },
  { key: 'chat',             label: 'Belső chat',                  group: 'Kommunikáció' },
  { key: 'fav-locations',    label: 'Kedvenc helyszínek ⭐',        group: 'Rendszer' },
  { key: 'company-settings', label: 'Cég & arculat 🏢',            group: 'Rendszer' },
  { key: 'pdf-settings',     label: 'PDF-sablonok 📄',             group: 'Rendszer' },
  { key: 'morning-digest',   label: 'Reggeli összefoglaló 📧',      group: 'Rendszer' },
  { key: 'gps-daily-track',  label: 'Napi GPS útvonal 🗺️',           group: 'Flotta' },
  { key: 'stop-address',     label: 'Fel- és lerakóhelyek GPS-ből 📍', group: 'Adminisztráció' },
  { key: 'settings',         label: 'Beállítások',                 group: 'Rendszer', core: true },
  // ── Prémium funkció-gate-ek (csomag-szintű korlátozáshoz) ──────────────────
  { key: 'visszfuvar-radar',     label: 'Visszfuvar-radar 🎯',          group: 'Fuvarozás & Logisztika' },
  { key: 'order-eta',            label: 'Várható érkezés (ETA) a fuvar-kártyán 🛞 — HERE kell', group: 'Fuvarozás & Logisztika' },
  { key: 'toll-becsles',         label: 'Útdíj-becslés 🛣️',             group: 'Fuvarozás & Logisztika' },
  { key: 'ai-kiolvasas',         label: 'AI kiolvasás — e-mail 🤖',     group: 'Fuvarozás & Logisztika' },
  { key: 'mail-inbox',           label: 'Levelek (postafiók + válasz) 📥', group: 'Fuvarozás & Logisztika' },
  { key: 'mail-sent',            label: 'Elküldött levelek + levélszál 📤', group: 'Fuvarozás & Logisztika' },
  { key: 'ai-szoveges-fuvar',    label: 'Szöveges fuvarkiírás (AI-chat) 💬', group: 'Fuvarozás & Logisztika' },
  { key: 'ai-bon-scan',          label: 'AI bon-szkennelés 📷',         group: 'Fuvarozás & Logisztika' },
  { key: 'ai-forditas',          label: 'AI fordító — sofőr (szöveg + beszélgetés) 🌐', group: 'Fuvarozás & Logisztika' },
  { key: 'gps-integracio',       label: 'GPS integráció 📡',            group: 'Adminisztráció' },
  { key: 'szamlazas-integracio', label: 'Számlázó integráció 🧾',        group: 'Adminisztráció' },
  { key: 'drive-backup',         label: 'Biztonsági mentés (Cloudflare) 🛡️', group: 'Adminisztráció' },
  { key: 'konyvelo-szerepkor',   label: 'Könyvelő szerepkör 📚',        group: 'Adminisztráció' },
  // ── Költség-kalkulátor (Valorcalc-integráció) ──
  { key: 'vcalc-run',             label: 'Költség-kalkulátor 🧮',       group: 'Költség-kalkulátor' },
  { key: 'vcalc-saved',           label: 'Mentett kalkulációk 💾',      group: 'Költség-kalkulátor' },
  { key: 'vcalc-vehicle-costs',   label: 'Jármű-költségek 🚚',          group: 'Költség-kalkulátor' },
  { key: 'vcalc-driver-costs',    label: 'Sofőr-költségek 👤',          group: 'Költség-kalkulátor' },
  { key: 'vcalc-company-costs',   label: 'Cég-költségek 🏢',            group: 'Költség-kalkulátor' },
  { key: 'vcalc-settings',        label: 'Kalkulátor-beállítások ⚙️',    group: 'Költség-kalkulátor' },
];
