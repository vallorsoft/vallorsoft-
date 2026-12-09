# VallorSoft — Átfogó weboldal-audit

**Dátum:** 2026-06-10 · **Cél:** éles indulás ~300 felhasználóval (multi-tenant)
**Módszer:** a teljes kódbázis kézi átvizsgálata 5 területen — biztonság, szerver-oldali logika, integrációk/szolgáltatások, adatbázis + skálázás, frontend. Minden lelet a tényleges forráskód alapján, fájl:sor hivatkozással. A kritikus állítások kétszeresen ellenőrizve.

---

## 📋 Javítási napló (élő státusz)

- **2026-12-09 (PR #712)** — **Fuvar ETA:** háttér-ütemező kivéve → kevesebb HERE-hívás (költség); a kiíráskori számítás ugyanazon a `company_id`-szűrt úton, funkció-kapcsoló mögött.
- **2026-12-09 (PR #711)** — **Fuvar ETA:** az új RPC-k (`getOrderEtaList` / `getOrderEta` / `refreshOrderEta`) csak Admin/Manager, `order-eta` funkció-kapcsoló + HERE-kulcs kapu; minden lekérdezés `company_id`-szűrt, paraméteres (a kézi frissítés előtt fuvar-tulajdon ellenőrzés); a kézi frissítés fuvaronként 2 percenként (HERE-költség-védelem). A sofőr-profil (`driver_drive_profile`) személyes adat → GDPR export + anonimizáláskor törlés. A sofőr nem éri el; a HERE-kulcs csak a szerveren.
- **2026-12-07 (PR #710)** — **Helyi megrendelő-kiolvasás:** csak a tiszta szöveg-értelmező (`lib/orderText`) címkéi / szabályai változtak; nincs új végpont, lekérdezés vagy adat-út.
- **2026-12-07 (PR #709)** — **Felrakó / lerakó darabszám:** a kliens-darabszám szerveren validált (egész, 1–20; különben figyelmen kívül), a pontok száma így felülről korlátos; az új `lib/stopCount` tiszta függvény (nincs DB / hálózat), a kimenet a meglévő `sanitize` fehérlistán megy át. Nincs új végpont / írási út.
- **2026-12-07 (PR #708)** — **Megbízó → ügyfél:** az `ensureClientFromDoc` minden lekérdezése `company_id`-szűrt, paraméteres (név-egyezés csak a saját cég ügyfelei közt); a kiolvasott mezők fehérlistázva, hossz-korlátozva (e-mail formátum, ország ISO2); új ügyfél audit-naplózva (`client.create`), `complet_facturare=false`. Csak a meglévő Admin/Manager + `ai-kiolvasas` kapu mögött fut.
- **2026-12-07 (PR #707)** — **AI megrendelő-kiolvasás a fuvar-kiíráson:** a tulajdonos kifejezett kérésére a `docPrivacy` kivétel-listája `order`-rel bővült (kódba égetve, nem env). Csak a fuvar-kiíró kézi feltöltése (Admin/Manager + `ai-kiolvasas` csomag-kapu) küldi a fájlt a Geminihez; az e-mailes beolvasás, menetlevél-irat, számla, UIT-fotó továbbra is blokkolt (teszttel). A kulcs a headerben megy; audit csak metaadat (modell / AI-használat), a fájl tartalma nem kerül naplóba; a hibaüzenet csonkolva. A saját cég nem kerülhet megbízóként a fuvarra.
- **2026-12-06 (PR #706)** — **Menetlevél-irat kézi kötése:** csak a meglévő, cégre szűrt ellenőrzés pontozása változott (nincs új lekérdezés / RPC); a kézi kötés kivétele csak a felhasználó saját cégének fuvarjához csatolt iratra él (`order_documents.order_id`, cégre szűrten betöltve). A téves tanult felirat törlése paraméteres, `company_id` + `party_key` + `kind` szerint szűrt.
- **2026-12-06 (PR #705)** — **Statisztika áttekintés + kereső:** az új `getStatsHealth` / `statsSearch` csak Admin/Manager, minden lekérdezés `company_id`-szűrt és paraméteres (a keresőszöveg `$2`-ként megy, nem fűződik a lekérdezésbe — teszttel); a pénzügyi mutatók (beszedés, kintlévőség, lejárt) csak `stats_finance` joggal; csak olvasás, nincs új írási út. A belső segédek nem-enumerable-ek (nem hívhatók `/api/execute`-on). Valódi DB-n ellenőrizve: másik cég bevétele / ügyfele nem jelenik meg.
- **2026-12-06 (PR #704)** — **Határátlépés a menetlevél-szerkesztőben:** az új `getWaybillCrossings` csak Admin/Manager, a menetlevél `id` + `company_id` szerint szűrt (idegen cég / sofőr → elutasítva, teszttel); írás csak a meglévő, cég-ellenőrzött és audit-naplózott `borderCrossing*` RPC-ken át (nincs új írási út). A felvétel / módosítás zóna nélküli ideje a szerver zónájától függetlenül bukaresti helyi idő (`roTime.toMs`).
- **2026-12-06 (PR #703)** — **Diurna: helyi idő + pótolt átlépés:** a bővített `previewTripDiurna` a kliens `puncte`-ját fehérlistázza és csonkolja (max. 80 pont, mezőnként hossz-korlát), a számítás a session sofőr-e-mailjére és `company_id`-re szűrt; az új lekérdezések (`order_stops` GPS-hely, `gps_track_days`) `company_id`-szűrt, paraméteresek. A pótolt átlépés nem íródik a `border_crossings`-ba (nincs új írási út); a régi diurnák egyszeri újraszámolása csak a kézzel nem módosított sorokat írja (feltételes UPDATE a régi értékre), audit-naplózva (`waybill.diurna_recalc`). A geokódolás a cég meglévő térkép-szolgáltatóján, cache-elve, darab- és időkorláttal (max. 10 / 8 mp) — a mentést nem lassíthatja tetszőlegesen. Az EXTERN/INTERN napszám továbbra is csak Admin/Managernek megy ki.
- **2026-12-06 (PR #702)** — **Kezdő km / üzemanyag + lista-sorrend:** a `getLastVehicleReadings` cégre (`company_id` vagy a cég felhasználóinak e-mailje) és normalizált rendszámra szűrt, paraméteres; rendszám nélkül csak a sofőr SAJÁT menetleveleiből (session-e-mail, kisbetűsen) — Admin/Manager rendszám nélkül nem kap értéket; más cég azonos rendszámú menetlevele nem számít (valós DB-n ellenőrizve). A lista lekérdezése változatlanul cégre / saját e-mailre szűrt, csak a rendezés változott.
- **2026-12-06 (PR #701)** — **Megbízó a menetlevélen:** a megbízó-nevek lekérdezése `company_id`-szűrt, paraméteres (`o.company_id = $1 AND o.id = ANY($2)`, az ügyfél-törzs is csak a fuvar saját cégéből) — egy menetlevélbe írt idegen fuvar-azonosító sem hoz át más cég adatát (valós DB-n ellenőrizve); a nevek HTML-escape-elve kerülnek a lapra; a sofőr nyomtatványán a megbízó neve nem jelenik meg. A `sanitizeUitPhoto` nagy bemenetnél sem dob kezeletlen `RangeError`-t (a méret-ellenőrzés a karakter-ellenőrzés előtt).
- **2026-12-06 (PR #700)** — **Menetlevél kézi ellenőrzése:** az új RPC-k (`waybillManualCheckStart` / `waybillManualCheckStatus`) Admin/Manager-kapusak, `gps-integracio` funkció-kapcsolóval; a menetlevél `id` + `company_id` szerint szűrt (más cég menetlevele nem indítható / nem olvasható), minden lekérdezés paraméteres. A futás atomi foglalással egyszer fut (több gépen is), két futás között ≥ 1 perc (a CargoTrack-letöltés nem terhelhető korlátlanul), ellenőrzésenként legfeljebb 10 GPS-nap újraletöltés és 20 fuvar felismerése; a CargoTrack-kulcs csak a szerveren dekódolódik. Az időjavítás csak változatlan pontokra íródik (optimista ellenőrzés — az iroda közbeni mentését nem írja felül). Minden írás audit-naplózott (`waybill.manual_check.start` / `waybill.gps_time_fix` / `waybill.gps_address_fix` / `waybill.manual_check`, a felhasználó e-mailjével); a jelentés a kliensnek csak a saját cég adatát adja, hibaüzenetben nincs belső részlet.
- **2026-12-05 (PR #699)** — **GPS-tipp sorrend-őr:** a `confirmGpsStopOffer` szerveren ellenőrzi a sorrendet (a fuvar állomásai `company_id`-re szűrve, a már meglévő saját-fuvar ellenőrzés után) — a kliens kikerülésével sem rögzíthető lerakó a felrakó előtt, és nem írható az előző állomás elé eső idő. A kézi idő nem kap GPS-megerősítés jelet.
- **2026-12-05 (PR #698)** — **Határátlépés + GPS-pótlás:** az új lekérdezések (`priorSide`, a hézag-szakaszos duplikátum-őr, `healOne`) `company_id` + rendszám szerint szűrtek, paraméteresek; a CargoTrack-kulcs csak a szerveren (a meglévő gyűjtő-körben) dekódolódik. Az utólag felismert automata átlépés a meglévő úton kerül a naplóba (az iroda által elvetett / módosított sort a duplikátum-őr továbbra sem hozza vissza); a kézzel felülírt diurnához nem nyúl. A csendes-idő halasztás nem indít éjjel DB-hívást (a csend végén fut).
- **2026-12-05 (PR #697)** — **GPS-tipp: rétegzett hely-keresés:** az új helyforrások (`favorite_locations`, a cég korábbi fuvarjainak megerősített állomásai) `company_id`-szűrt, paraméteres lekérdezések (a saját fuvar kizárva `order_id <> $2`); a sofőrhöz továbbra sem kerül tényleges cím vagy más fuvar adata — csak az ő saját állomásának felajánlott ideje. A sofőr jóváhagyása továbbra sem tanít helymemóriát (PR #600-as szabály). Valós DB-n ellenőrizve: más cég azonos sofőr-e-maillel semmit nem lát.
- **2026-12-05 (PR #696)** — **GPS-tipp: tervezett nap a cégnév után:** csak megjelenítés — a már eddig is `company_id` + a sofőr saját e-mailje szerint szűrt `offersForDriver` lekérdezés állomás-sorából (`order_stops.data`) jön, új lekérdezés / új végpont nincs; a kliens minden értéket escape-el (`_e`).
- **2026-12-05 (PR #695)** — **GPS-tipp: kézi keresés + háttér-keresés:** a `getMyGpsStopOffers` `{ manual:true }` ága csak Sofőrnek, a saját aktív fuvarjaira, csúszóablakos fojtással (6 / 10 perc / sofőr — a kézi keresés CargoTrack-letöltést és geokódolást indít, ez véd a külső API-terhelés ellen); a CargoTrack-kulcs csak szerveren, dekódolva, a kliens nem kapja. A háttér-keresés (`startGpsOfferScanScheduler`) `company_id`-szűrt, paraméteres SQL; a push a sofőr saját címére, cégre szűrve (`sendPushToEmail(…, companyId)`), csak románul; a `stop_gps_offer_scans` személyes adatot nem tárol (fuvar-azonosító + időpont + találatszám). A fojtó objektum nem-enumerable (nem hívható `/api/execute`-on).
- **2026-12-05 (PR #694)** — **GPS-tipp az elfelejtett állomás-gombra:** a rendszer többé nem ír a sofőr helyett (a régi automatikus pótlás és RPC-i — `getMyAutoStopEvents`/`ackAutoStopEvents`/`correctAutoStop*`/`getAutoStopMap` — törölve). Az új RPC-k (`getMyGpsStopOffers` / `confirmGpsStopOffer` / `dismissGpsStopOffer`) csak Sofőrnek, csak a SAJÁT aktív fuvarjára (`LOWER(email_sofer)` + `company_id`), paraméteres SQL; a jóváhagyás csak üres mezőt tölt (a sofőr gombnyomását nem írja felül), az idő validált (nem jövőbeli, max. 30 nap, kész ≥ érkezés); audit `order.stop_gps_offer.confirm` / `.dismiss`. A geokódolás a kérésen kívül, háttérben, fojtva fut.
- **2026-11-30 (PR #688)** — **Csoportos irat-feltöltés bővítés:** az új `docInboxGet` (irat megnyitása) és a bővített `docInboxRetry` Admin/Manager-kapus, `company_id`-szűrt, paraméteres; a párosított irat példánya csak a saját cég `order_documents` sorából jön. A tanulás csak helyben (nincs külső / AI hívás), a jel-súlyok és címkék cégenként. Újrafuttatás audit-naplózott (`waybill_doc.bulk_retry`).
- **2026-11-25 (PR #684)** — **Megrendelő ANAF-ból az ügyfelek közé:** új `POST /api/clients/from-cui` (Admin/Manager, `company_id`-re szűrt keresés + beszúrás, paraméteres SQL, audit `client.create`). Az ANAF-hoz csak a cég nyilvános CUI-ja megy (a dokumentum tartalma nem — `docPrivacy` szabály érintetlen); érvénytelen ellenőrző számjegyű CUI-val nincs külső hívás. A `comCreate` `client_id`-t csak a saját cég ügyfelére köt (`EXISTS ... company_id`), más cég ügyfele nem köthető.
- **2026-11-25 (PR #683)** — **Megbízás-kiolvasás tanulása a javításokból:** kizárólag helyben (nincs külső / AI hívás). Csak a felirat („címke") tárolódik megbízónként (`order_scan_rules`), az érték (cím, ár, dátum, személyes adat) soha; a régi értékalapú minták kiürítve. A kiolvasott dokumentum-szöveg a mentésig átmenetileg a saját DB-ben (`order_scan_jobs`), cégre szűrve, max. 3 napig, mentés után azonnal törlődik. Minden lekérdezés `company_id`-szűrt, paraméteres; a mentéskori tanulás a `scan_id`-t a cég saját sorára korlátozza (más cég kiolvasásából nem tanulhat); a tanult címkék a 🧠 Tanult adatok fülön törölhetők (Admin/Manager).
- **2026-11-25 (PR #678)** — **Menetlevél-idő GPS-javítás, 3 forduló + kétszeri ellenőrzés:** az automatikus átírás csak 3 független forrásból legalább 2 egyezésével (kevesebb téves felülírás); az ellenőrzés atomi lefoglalással pontosan kétszer fut menetlevelenként (nincs párhuzamos dupla írás, nincs végtelen újrafuttatás); minden lekérdezés `company_id`-szűrt, paraméteres; a GPS-pontsor csak a menetlevél saját vontatójára (cégen belül) töltődik.
- **2026-11-25** — **Menetlevél-idő GPS-javítás (`lib/waybillTimeFix.js`):** háttérben fut, nincs új RPC / végpont; minden lekérdezés és írás `company_id`-szűrt, paraméteres SQL; csak a menetlevél saját fuvarjainak állomásait olvassa; a sofőr eredeti értéke a pontban marad, minden javítás audit-naplózott (`waybill.gps_time_fix`, `user_email='system'`); külső hívás nincs.
- **2026-11-22** — **Teljes rendszer-mentés:** a teljes adatbázis csak titkosítva (AES-256-GCM, az `INTEGRATION_ENC_KEY`-ből származtatott külön rendszer-kulccsal) hagyja el a szervert, a saját R2-tárolónkba; a pg_dump jelszava nem kerül parancssorba (PG* env); a változás-napló csak kulcsot tárol (személyes adatot nem); a developer-végpontok `is_dev`-esek, a kézi indítás audit-naplózott (`system_backup.run_manual`); a visszaállító szkript nem írja felül az élő adatbázist kifejezett `--yes-overwrite-live` nélkül.
- **2026-11-22** — **Mentés Cloudflare R2-n, Google Drive kivezetve:** kevesebb külső fél és tárolt hozzáférés — a cégek Google OAuth-tokenjeit visszavonjuk és töröljük, az OAuth-végpontok megszűntek. A mentés-fájl cégenkénti kulccsal titkosított (GCM-hitelesítés), az R2-kulcs cégenkénti előtaggal; a visszaállítás a futás `company_id`-jét ellenőrzi; az R2-kulcs útvonala nem kerül a kliensbe. A developer R2-tesztje és méret-ellenőrzése csak `is_dev`.
- **2026-11-22** — **Fizetős felhő-archiválás (Cloudflare R2):** a cég iratai csak AES-256-GCM-mel titkosítva hagyják el a szervert (a kulcs az `INTEGRATION_ENC_KEY`-ből HKDF-fel származik, nem kerül az R2-re); objektum-kulcs véletlenszerű, cégenként külön előtag; letöltés csak a saját cégnek (Admin/Manager), visszafejtés a szerveren; az aktiválás csak `is_dev` (audit `doc_archive.activate`), a kérés Admin/Manager (audit `doc_archive.order`); egyszerre egy függő kérés / cég; 50 GB felett nincs online kérés.
- **2026-11-22** — **Dokumentum-archívum + letöltési napló:** a cég-archívum minden forrása `company_id`-re szűr (valódi DB-n két céggel ellenőrizve: a másik cég fájljai nem kerülnek bele); Admin/Manager kapu (RPC + fájl-útvonalak); egyszerre egy archívum-készítés / cég; a visszaigazoló kódnak csak a cégfüggő sha256 kivonata tárolódik, egyszer használható; a letöltött menetlevél-csomag csak a saját cégnek, csak 1 évig, PDF-fejléc ellenőrzéssel, max. 40 MB; minden letöltés / újraletöltés / visszaigazolás audit-naplózott (`waybill_doc.download` / `.redownload`, `doc_archive.download` / `.confirm` / `.confirm_fail`). A zár csak Admin/Manager API-hívásokat tilt (423), a fájl-letöltést és a kód-visszaigazolást nem.
- **2026-11-22** — **Irat-típus átsorolás:** a háttér-átsorolás és a ✓ utáni típus-írás csak saját, helyben kiolvasott szövegen dolgozik (nincs külső hívás); a ✓ útvonalon az irat tulajdona már a döntés előtt ellenőrzött (`company_id`), paraméteres SQL, és csak az általános / számla / megrendelő típusokat írja.
- **2026-11-22** — **Csoportos irat-feltöltés (`handlers/docInbox.js`):** Admin/Manager kapu minden RPC-n, `company_id`-szűrt, paraméteres SQL; csak PDF / png / jpg / webp (data-URL fehérlista), max. 15 MB / fájl és 300 függő irat / cég; kézi párosításnál a menetlevél, a fuvar és (alvállalkozói helynél) az alvállalkozó tulajdona ellenőrizve; az iratok kizárólag helyben olvasódnak (nincs külső / AI hívás); párosítás után a fájl-adat a várakozó-sorból törlődik, a törlés végleges; audit `waybill_doc.bulk_upload` / `.bulk_assign` / `.bulk_delete`.
- **2026-11-22** — **Helyi OCR:** a szkennelt / fotózott iratok szövegfelismerése a saját szerveren (tesseract.js WASM), a nyelvi modellek a projektben (nincs futásidejű letöltés, nincs külső hívás); a felismert szöveg csak a saját DB-ben (`text_cache`). Kör-, méret- (20 MB), oldal- (4) és időkorlát (60 mp / kép).
- **2026-11-22 (PR #668)** — **Menetlevél-iratok tanulása:** a tanult referencia-feliratok és jel-súlyok cégenként (`company_id`), paraméteres SQL; csak a feliratot (pl. „nr comanda”) tároljuk, az irat tartalmát nem másoljuk; a 🧠 Tanult adatok fülön törölhető (Admin/Manager, audit `learned.delete`).
- **2026-11-22 (PR #667)** — **Menetlevél dokumentum-ellenőrzés:** az irat-tartalom elemzése kizárólag helyben fut (PDF-szövegréteg + saját kód), külső szolgáltató / AI nélkül; a kinyert szöveg csak a saját DB-ben (`order_documents.text_cache`). Új RPC-k (`waybillDocCheckGet` / `waybillDocDecide` / `waybillDocCheckSummary`) Admin/Manager-kapusak, `company_id`-szűrtek; a döntés előtt a menetlevél, a fuvar és az irat tulajdona is ellenőrizve (nincs cross-tenant írás), paraméteres SQL, audit `waybill_doc.decide`. Az ellenőrzés soha nem töröl és nem mozgat iratot.
- **2026-11-22** — **Bon-kivétel:** a sofőr bon-fotója (nyugta) a tulajdonos döntésére továbbra is a Gemini-hez megy; a kivétel kódban rögzített (`ALLOWED_FILE_KINDS=['receipt']`), csak a `receiptScan` adja meg, teszt őrzi, hogy más címke nem nyit kaput.
- **2026-11-22 (PR #665)** — **Adatkiáramlás megszüntetése:** megrendelő, számla/bon és fuvar-fotó (fájl és kinyert szöveg) többé nem kerül a Google Gemini-hez. Kódba égetett tiltás (`lib/docPrivacy.js`) + hálózat előtti blokk a közös Gemini-kliensben (`lib/geminiJson.js`) — egy új kódút sem tud fájlt kiküldeni. A dokumentum-kiolvasás helyi (heurisztika / PDF-szövegréteg). Teszt (`docPrivacy.test.js`) őrzi. Még külső: a titkosított Drive-mentés, a felhasználó által kézzel küldött e-mail csatolmány (Brevo), a számlázó-provider (FGO/SmartBill… — számla-kiállításhoz kötelező).
- **2026-11-21 (PR #664)** — Új `updatePendingReceipt` RPC (bon-adat javítása): Sofer csak SAJÁT (`LOWER(email_sofer)`), Admin/Manager a cégéé (`company_id`), csak `status='pending'` sor; a mezők a `sanitize` fehérlistáján mennek át (ismeretlen kulcs eldobva, fizetés/üzemanyag/valuta/kategória fehérlista), paraméteres SQL, audit `receipt.update`.
- **2026-11-11 (PR #639)** — Téves gomb-pótlás visszavonása: csak a sofőr által még nem jóváhagyott automatikus beírásokat érinti, a sofőr gombnyomását nem; cégen belül (`company_id`), paraméter nélküli fix SQL-migráció.
- **2026-11-11 (PR #638)** — Gomb-pótlás akadály-kezelés: az ok-jelölés (`auto_skip`) és az újrafuttatás `company_id`-szűrt, paraméteres; a sofőr gombnyomását továbbra sem írja felül (`done_at IS NULL`).
- **2026-11-11 (PR #637)** — Sofőr-jóváhagyás = hely-megerősítés: csak a SAJÁT fuvar állomásán (`LOWER(email_sofer)` + `company_id`), paraméteres SQL, audit; elvetett állomást nem ír felül.

- **2026-11-11 (PR #636)** — Címből a hely-/cégnév kivéve (adattisztítás); nem biztonsági tétel, új lekérdezés nincs.

- **2026-11-11 (PR #635)** — Cím-felismerés település-kinyerés javítása; nem biztonsági tétel (új lekérdezés nincs, a `route_geo` olvasás `company_id`-szűrt, paraméteres).

> **Napirend-szabály:** minden mergelt feladat bekerül a `CHANGELOG.md`-be (kronologikus kész-lista) + a `CLAUDE.md` „Fejlesztési állapot"-ba; ide az audit/biztonságot érintő tételek kerülnek.

### 82. lépés — Bot-/túlterhelés-védelem + keresőmotor (2026-11-18, PR #654) ✅ KÉSZ
- `lib/botShield.js`: általános kérés-korlát a dinamikus útvonalakra (bejelentkezve felhasználónként 600/perc, névtelenül IP-nként 120/perc, publikus követő-link 30/perc; env-ből állítható, gépenként számol) → 429 románul. A kérés-törzset a session UTÁN olvassuk: 20 MB csak bejelentkezett munkamenetnek, névtelen kérés max. 200 KB (eddig bármely névtelen kérés 20 MB-ot kaphatott — memória-DoS az 512 MB-os gépeken). Túl nagy / hibás JSON → 413 / 400, nem naplózzuk szerverhibaként, stack nem szivárog. A `/healthz` és a statikus fájlok a korlát előtt mennek. `robots.txt` a belső felületeket (konzolok, `/api/`, `/t/` követő-linkek) tiltja. A Google-ellenőrző kód csak fehérlistás formában kerül a lapra (nincs HTML-injekció, teszt őrzi). Ellenőrizve: a munkamenet szerveroldali (nem JWT) — a szerep a DB-ben/sessionben él, a süti csak HMAC-aláírt azonosító; az aláírt linkek (trial/újraaktiválás/chat-művelet) HMAC-SHA256, időzítés-biztos összevetéssel. GDPR: a kérés-korlát az IP-t / fiók-azonosítót csak memóriában, 1 percig kezeli (jogos érdek, Art. 6(1)(f)) — a `privacy.html` (5. pont) és a `security.html` (6. pont, v1.1) kiegészítve.

### 81. lépés — Üzemanyag-riasztás, auto-útdíj, lejárat-feladat, használati kimutatás (2026-11-08, PR #624) ✅ KÉSZ
- Minden új lekérdezés `company_id`-szűrt, paraméteres. A riasztó csak a cég saját `gps_track_days` soraiból dolgozik; a sofőr e-mailje a menetlevélből / kiosztott járműből (cégen belül); `fuel_loss_alerts.driver_email` a GDPR-exportban és anonimizáláskor cserélve. Felelős csak a saját cég aktív Admin/Manager felhasználója lehet (`expiryAssign` ellenőrzi); az alapértelmezett felelőst csak Admin állíthatja. Az automata útdíj versenyhelyzet ellen csak akkor ír, ha közben senki nem módosította (`toll_cost IS NOT DISTINCT FROM`). A `devAuditUsage` csak `is_dev`, minden cégre összesít (felhasználó-e-mailek csak a developernek). Audit: `fuel.loss_alert`, `expiry.create/update/assign/default_owner`.

### 80. lépés — Automatikus határátlépés a GPS-ből (2026-11-08, PR #623) ✅ KÉSZ
- Új adat: a vontató GPS-pontsorából felismert határátlépés (idő + koordináta + rendszám) a sofőrhöz kötve — személyes helyadat: a GDPR-export tartalmazza, az anonimizálás a nevet/e-mailt lecseréli. A felismerő csak a cég saját `gps_track_days` soraiból dolgozik és `company_id`-vel ír; az automata sorok olvasása `company_id` + rendszám szerint szűrt, paraméteres SQL. A módosítás/elvetés továbbra is csak Admin/Manager, saját cégre (`COALESCE(bc.company_id, u.company_id)`), audit (`border.ignore`). A sofőr nem kap napszámot az előnézetben. Új végpont nincs; a `previewTripDiurna` új `camion` paramétere csak szűrésre megy (20 karakterre vágva, paraméterként).

### 79. lépés — Mentés visszaállítása (2026-11-06, PR #616) ✅ KÉSZ
- Csak Admin, saját cégre (`company_id` minden lekérdezésben), `drive-backup` kapu. Előnézet nélkül nem indul: a megerősítés atomikus `UPDATE … WHERE status='preview_ready'` (egyszer használható) + beírandó megerősítő szó; audit mindkét lépésen. A fájl a cég saját HKDF-kulcsával hitelesített (GCM), a `meta.company_id` egyezése kötelező, és a `company_id`-s sorok közül csak a saját cégé kerülhet vissza. A beszúrás csak hiányzó id-ket ír (`ON CONFLICT DO NOTHING`), meglévőt nem ír felül; a cég-sor és a mentés-naplók kizárva. Tábla/oszlop-nevek az `information_schema`-ból, idézőjelezve; értékek paraméterként. Elakadt feladat 2 óra után lezárul.

### 78. lépés — Cégenkénti Google Drive biztonsági mentés (2026-11-06, PR #615) ✅ KÉSZ
- Beállítás/indítás/bontás csak Admin (saját cég), VallorSoft Drive csak `is_dev`; `drive-backup` funkció-kapcsoló a route-on és a handlereken is. OAuth: a `state` 24 bájt véletlen, munkamenethez + userhez + céghez kötve, egyszer használatos, 10 perces élettartam, időzítés-biztos összevetés. Jogosultság csak `drive.file` (az app csak a saját fájljait látja a Drive-on). A refresh token AES-256-GCM-mel a `company_integrations`/`developer_settings`-ben, kliensbe sosem kerül (teszt őrzi). A mentés-fájl cégenkénti HKDF-kulccsal titkosított (más cég kulcsával nem fejthető vissza, módosítás GCM-tag hibát ad); minden lekérdezés `$1 = company_id`-hez kötött, tábla-név az `information_schema`-ból, idézőjelezve. Kézi mentés 15 perces fékkel, egyszerre egy futás cégenként; csak az ütemező-vezető fut. Ismert korlát: aki a szervert megszerzi, a Drive-ra feltöltött saját fájljainkat törölheti — ez ellen a Drive kuka/verzió + a kettős (cég + VallorSoft) cél véd.

### 77. lépés — Tényleges címek heti újraellenőrzése (2026-11-06, PR #604) ✅ KÉSZ
- A háttér-újraellenőrzés minden írása `company_id`-szűrt, paraméteres; iroda által megerősített / elvetett állomáshoz nem nyúl. A 10. sikertelen kör után a „biztos" jelölés lekerül, így bizonytalan helyre automatikus menetlevél-rátétel / gomb-pótlás nem épül. A lista új mezői olvasásnál migráció-tűrők (`to_jsonb`). Új végpont nincs.

### 76. lépés — Teljes km sorrendben (fuvar + menetlevél) (2026-11-05, PR #603) ✅ KÉSZ
- Háttér-számítás (`lib/orderRouteKm.js`, `lib/waybillRoute.js`): minden lekérdezés és írás `company_id`-szűrt, paraméteres; a fuvar `km`-jét csak üres / korábban automata érték esetén írja (kézi érték védett). Az `order-route-map` kapcsolóval kikapcsolt cégnél nem fut. A menetlevél állomás-koordinátáit csak a saját cég `order_stops` soraiból veszi (`company_id` + id-lista). A `routeDeviationRecheck` menetlevél-ága tulajdon-ellenőrzéssel (Admin/Manager kapu, audit). A `sanitizeRouteGeo` a kliens által küldött szakaszokat is fehérlistázza és hosszra vágja.

### 75. lépés — Sofőr-verseny: útvonal-fegyelem (2026-11-05, PR #602) ✅ KÉSZ
- Új olvasó végpont `routeDeviationDriverStats`: Admin/Manager + `stop-address`/`gps-integracio` kapu, cégre és időszakra szűrt, paraméteres, max. 10 000 sor; sofőr nem éri el. A `routeDeviationMap` `sofer_email` szűrője paraméterként, kisbetűsítve. A háttér-pótlás (`backfillStats`) csak a saját sorát frissíti (`order_id` + `company_id`), külső hívás nélkül. Személyes adat: sofőr neve/e-mailje csak a cég saját Admin/Manager felhasználóinak.

### 74. lépés — Útvonal-eltérés térképen (2026-11-05, PR #601) ✅ KÉSZ
- Új olvasó végpont `routeDeviationMap`: Admin/Manager + `stop-address`/`gps-integracio` kapu (`_gate`); a fuvar (`id AND company_id`), a menetlevél (`company_id`, régi soroknál a sofőr cégén át) és az időszakos lista is cégre szűrt, paraméteres; idegen fuvar/menetlevél → hiba. Max. 40 fuvar / kérés, a nyomvonal ritkítva (250–900 pont). Nincs külső hívás a kérésben; a még nem ellenőrzött fuvar ellenőrzése háttérben indul. A kliens minden szöveget escape-elve rajzol.

### 73. lépés — Pontosság-mérés, útvonal-eltérés, sofőr-tanulás (2026-11-05, PR #600) ✅ KÉSZ
- Új végpontok `stopMatchAccuracyList`/`stopMatchAccuracyRun`/`routeDeviationList`/`routeDeviationRecheck`: Admin/Manager + `stop-address`/`gps-integracio` kapu (`_gate`), minden lekérdezés `company_id`-szűrt, paraméteres; a fuvar-azonosító tulajdona ellenőrizve az újraellenőrzés előtt. A mérés és az útvonal-számítás háttérben fut (felhasználói kérés nem vár külső hívásra), cégenként egyszerre egy mérés. A HERE-hívás szerver-oldali, a kulcs nem megy ki, minden hívás `maps.bump`-pal számolva. A mérés semmit nem ír a felismerési adatokba (`dryRun`). A sofőr-tanulás csak a saját, még nyitott automatikus állomására hat (a meglévő `_ownStop` ellenőrzéssel).

### 72. lépés — Elfelejtett állomás-gomb pótlása GPS-ből + sofőr-átnézés (2026-11-05, PR #597) ✅ KÉSZ
- Automatikus írás (`lib/stopAutoEvents.js`, a háttér-ütemező `matchOrder`-éből): csak `match_status='auto'` állomásra, csak belső sofőrös fuvaron (Alocat/In Curs/Finalizat), sorrendben, a sofőr gombnyomását sosem írja felül (`COALESCE`, `WHERE done_at IS NULL`), company_id-szűrt, paraméteres; cégenként kikapcsolható (`stop_match_settings.auto_events`, csak Admin).
- Új sofőr-végpontok (`handlers/stopAutoEvents.js`): CSAK `Sofer`, minden lekérdezés `company_id` + `LOWER(o.email_sofer)` JOIN-nal (más sofőr / cég állomása nem érhető el), csak a még át nem nézett (`auto_ack_at IS NULL`) automatikus sorra írhat. Idő-javítás: parse + max. 45 nap múlt / +2 perc jövő, kész ≥ érkezés; a sofőr saját érkezését nem írja át. Térképes javítás: koordináta-tartomány ellenőrzés, a GPS-nap a fuvar saját rendszámára ±1 napra korlátozva; az idő a GPS-állásból jön (a kliens nem küld időt). A tényleges cím szövege a sofőrhöz nem megy ki (csak koordináta). Minden írás audit-naplózva (`order.stop_auto.*`), az eredeti értékek `auto_orig`-ban.

### 71. lépés — Közeli cégek + utcák a cím-térképen (2026-11-04, PR #593) ✅ KÉSZ
- Új olvasó végpont `stopMatchNearby` (Admin/Manager + `stop-address`/`gps-integracio` kapu): csak koordinátát fogad (tartomány-ellenőrzés), a külső hívás (Overpass/OSM, `lib/nearbyPlaces.js`) KIZÁRÓLAG szerveren, sorosítva (≥1 mp szünet), 18 mp timeouttal, ~11 m-es rácson 24 órás memória-cache-sel (max. 500 kulcs) — a kliens nem hív külső szolgáltatót, és cég-adat nem megy ki (csak a koordináta). A sugár 50–400 m-re szorítva. Hiba → üres lista, stack nem szivárog. A `map` akció a cégnevet csak a cache-ből veszi (nincs új külső hívás a mentéskor).

### 70. lépés — Térképes cím-kiválasztás (2026-11-04, PR #591) ✅ KÉSZ
- Új olvasó végpont `stopMatchTrack` (Admin/Manager + `stop-address`/`gps-integracio` kapu): a pont és a fuvar `company_id`-szűrt JOIN-nal, a GPS-nap a fuvar saját rendszámára és ±3/4 napra korlátozva — más jármű/cég útvonala nem kérhető le. Új író akció `stopMatchDecide` `map`: koordináta-tartomány ellenőrzés, időbélyegek parse-olva, cím szerver-oldali reverse-geokódból, paraméteres SQL, audit. A háttér-újraszámolás csak a saját fuvarra fut.

### 69. lépés — Cím-felismerés tanulás (2026-11-04, PR #590) ✅ KÉSZ
- Új táblák `stop_match_feedback` / `stop_match_bad_places` (`company_id`-horgony, nem személyes adat: jel-nevek, cég-telephely koordináta + normalizált cégnév). Írás csak a meglévő Admin/Manager döntés-úton (`stopMatchDecide`, tulajdon-ellenőrzés után), a jel-név 32 karakterre vágva, paraméteres SQL; az újraszámolás csak a saját cég fuvarjait állítja sorba (max. 300). Nincs új végpont.

### 68. lépés — GPS-cím a menetlevélre (2026-11-04, PR #589) ✅ KÉSZ
- Új író utak: `stopMatchDecide` `apply`/`unapply`, `stopMatchApplyBulk` (max. 500 pont), `stopMatchSettingsSave` (CSAK Admin; küszöb 30–200 közé szorítva) — Admin/Manager kapu + `stop-address` kapcsoló, a pont és a menetlevél is `company_id`-szűrt (`fuvarlevelek.company_id` horgony), paraméteres SQL, audit `order.stop_address.apply*`/`settings`. A menetlevélbe csak a felismert cím-szöveg kerül (500 karakter), az eredeti `loc_planned`-ben visszaállítható. Régi hiba javítva: az irodai menetlevél-szerkesztő eldobta a pontok rejtett kötés-mezőit (adat-integritás).

### 67. lépés — Tényleges fel-/lerakási címek a GPS-ből (2026-11-04, PR #588) ✅ KÉSZ
- Új végpontok: `stopMatchList`/`stopMatchDecide`/`stopMatchRerun`/`stopMatchBackfill`/`stopMatchProbe` — CSAK Admin/Manager, `gps-integracio` + `stop-address` kapu; minden lekérdezés `company_id`-szűrt, paraméteres; a döntés előtt a pont tulajdona ellenőrzött (idegen pont → „nem található"); akció-fehérlista, cím 500 karakter, időszak max. 400 nap; audit `order.stop_address.*`. A sofőr-nézetek (`getMySoferOrders`, fuvar-kártya) explicit mezőlistát adnak — az `actual_*`/`match_*` NEM kerül ki. A CargoTrack-kulcs csak szerver-oldalon (AES), a mezőpróba csak mezőneveket + a releváns jelek értékét adja vissza. Külső hívás: Nominatim reverse (nem személyes adat — koordináta), DB-cache + 1 kérés/1,1 mp fojtás; felhasználói kérésben nincs await. GDPR: a GPS-ből származó állomás-hely/-idő a cég-exportba került.

### 66. lépés — GPS-útdíj javítás (2026-11-04, PR #583) ✅ KÉSZ
- Számlázási pontosság: a beágyazott felezésnél a HERE-hívásszám kétszer adódott hozzá a `maps_usage` számlálóhoz (túlszámlázás) — javítva, teszt őrzi. Az on-demand OSRM-illesztés kérésenként max. 5 nap (külső szolgáltató terhelése korlátozott). Új adat/végpont/jogosultság-változás nincs; a cégszűrés és a kulcskezelés változatlan.

### 65. lépés — Útdíj a GPS-naplóból (2026-11-04, PR #582) ✅ KÉSZ
- Új olvasó/számoló végpontok: `gpsTollParams`, `gpsTrackToll` — Admin/Manager; a jármű a cég GPS-párosításán (`vehicle_gps_map` `company_id`) és `vehicles` `company_id`-szűrésén át oldódik fel, idegen rendszám → hiba; `toll-becsles` csomag-kapu; max. 31 nap. A HERE-kulcs csak szerver-oldalon (mapsProvider, AES), kliensbe nem kerül; minden HERE-hívás `maps_usage`-be számolva; audit `gps.toll` (csak összeg/hívásszám). A kamion-paraméterek fehérlistás tartomány-ellenőrzéssel (`normalizeTruck`), az EURO-osztály enum. Cache `gps_toll_days` `company_id`-horgonnyal, paraméteres SQL. Személyes adat nincs (jármű-pozíció a cég saját GPS-naplójából, ami eddig is tárolt) — GDPR-bekötés nem szükséges. `vehicleUpdate` `emission_class` enum-fehérlistával.

### 64. lépés — Határátlépés utólagos felvétele (2026-11-03, PR #581) ✅ KÉSZ
- Új író végpontok: `borderCrossingCreate` (Admin/Manager; a cél-sofőr `users.company_id`-ja a saját cég kell legyen, a Sofer szerep szerver-oldalon elutasítva, irány-fehérlista, jövőbeli/400 napnál régebbi időpont tiltva, duplikátum-őr, helyszín 255 karakter, paraméteres SQL, audit `border.create`) és `borderCrossingDelete` (csak a saját cég és CSAK `added_by`-jal jelölt, iroda által felvett sor; a sofőr GPS-rögzítése nem törölhető; audit `border.delete`). A chat-tool `border.add` ugyanezeken a handlereken át, ✅ megerősítés után ír.

### 63. lépés — Határátlépés módosítása csak irodai jog (2026-10-29, PR #580) ✅ KÉSZ
- A napidíj (diurna) a határátlépésekből számol, ezért a sofőr nem módosíthatja a saját rögzítését: `borderCrossingUpdate` a `Sofer` szerepet szerver-oldalon elutasítja (nem csak a gomb rejtett), az Admin/Manager csak a SAJÁT cége sofőrjeinek sorát írhatja (`users.company_id` ellenőrzés). Audit `border.update` változatlan. Teszt: a sofőr saját sora változatlan marad elutasítás után.

### 62. lépés — Határátlépés módosítása (2026-10-29, PR #579) ✅ KÉSZ
- Új író végpont `borderCrossingUpdate`: a sofőr CSAK a saját (e-mail egyezés) és legfeljebb 30 napos sorát, az admin/manager CSAK a saját cége sofőrjeiét (`users.company_id`) módosíthatja; idegen sor → „nem található". Irány fehérlista, jövőbeli/túl régi dátum elutasítva, helyszín 255 karakter, paraméteres SQL, audit `border.update` (régi→új érték). Az eredeti rögzítés nem vész el (`orig_*`). A diurna-újraszámolás csak a sofőr saját menetleveleit érinti, és a kézzel felülírt értéket nem írja át.

### 61. lépés — Dokumentumok egy tárolóban (2026-10-28, PR #574) ✅ KÉSZ
- `order_documents` most fuvar nélküli (csak menetlevélhez kötött) sort is tárolhat; minden menetlevél-művelet a menetlevél cég-tulajdonát ÉS a dokumentum hozzá-tartozását (`waybill_id` vagy a menetlevél saját fuvarja, `od.company_id`/`o.company_id`) ellenőrzi; a meglévő fuvar-oldali handlerek `JOIN orders` cégszűrése érintetlen (fuvar nélküli sort nem érnek el). A sofőr-iratok (`documents`) csak a cég fuvarjain át (`o.company_id`) olvashatók, nem módosíthatók.

### 60. lépés — Menetlevél-dokumentumok (2026-10-28, PR #573) ✅ KÉSZ
- Új `waybill_documents` tábla + `handlers/waybillDocs.js`: csak Admin/Manager; a menetlevél tulajdona `company_id` (fallback a cég felhasználóinak e-mailje) szerint ellenőrizve minden művelet előtt; letöltés/módosítás/törlés `company_id`-szűrt; a `order_id` csak a menetlevél saját `order_ids`-ából fogadható el (idegen fuvar → NULL); MIME-fehérlista (SVG/HTML nem), 15 MB/fájl, max. 20 fájl/kérés, előbb validálás, utána tranzakciós írás. Audit minden íráson (fájltartalom nélkül).

### 59. lépés — Publikus követő-oldal: pozíció-cím + sofőr neve + pótkocsi (2026-10-28, PR #572) ✅ KÉSZ
- A tokenes `/api/track/:token` (login nélkül) új mezői: `position.address` (reverse geocode, külső szolgáltatónak csak a koordináta megy), `transport.remorca`, `transport.sofer` (CSAK név). A sofőr-név join `users.company_id = orders.company_id`-re szűrt (nincs cross-tenant névszivárgás); e-mail/telefon nem kerül ki. Minden érték `esc()`-elve renderelődik.

### 58. lépés — Útvonaltervező: fuvar betöltése (2026-10-25, PR #570) ✅ KÉSZ
- Új `getOrderRouteForPlanning` RPC: csak Admin/Manager, az `utvonaltervezes` funkció-kapcsoló mögött, a fuvar és a stopok `company_id`-szűrt paraméteres SQL-lel (idegen fuvar → „nem található"). A `getOrdersForRoutePlanning` keresése paraméteres `LIKE` (max. 80 karakter). A km-mentés a meglévő `comUpdate`-en megy (szerep + cég + `sanitizeRouteGeo`). Új tárolt adat nincs; a GPS-indulás a meglévő `getVehicleGpsPosition`-t hívja.

### 57. lépés — GPS útvonal-előzmény 2 éves megőrzés + visszatöltés (2026-10-18, PR #567) ✅ KÉSZ
- **Megőrzés-változás (felhasználói kérésre):** a `gps_track_days` alap megőrzése 100 nap → **730 nap (2 év)**, és a CargoTrackből visszamenőleg 2 évig töltődik vissza (`GPS_TRACK_RETENTION_DAYS` / `GPS_TRACK_HISTORY_DAYS`, egy forrás: `lib/gpsTrack.js`). A napi takarító továbbra is törli a megőrzésnél régebbi napokat. **GDPR-teendő:** a jogi oldalakon a sofőr GPS-adatának megőrzési idejét ehhez kell igazítani (jelenleg „foglalkoztatás + 1 év").
- Izoláció változatlan: a visszatöltés csak a cég saját párosított járműveire fut, `company_id`-szűrt paraméteres SQL; a végleges szolgáltató-hiba (400/404/422) üres napként jelölődik, átmeneti hiba (5xx/timeout) újrapróbálódik.

### 56. lépés — GPS útvonal pont-lekérdezés (2026-10-18, PR #560) ✅ KÉSZ
- Új `gpsTrackPoint` RPC: csak Admin/Manager, `company_id`-szűrt paraméteres SQL, a rendszám a cég saját `vehicle_gps_map` párosításából (idegen → elutasítás); bemenet-validáció (nap, lat/lng tartomány), 3 km-nél távolabbi kattintásra nincs adat. Új tárolt mező a meglévő `gps_track_days` pontokban (tartály-szint, irány) — a meglévő megőrzés/takarítás vonatkozik rá. A tartály-szint a jármű korrekciójával megy ki.

### 55. lépés — GPS útvonal-előzmény (2026-10-18, PR #559) ✅ KÉSZ
- **Új személyes adat-tárolás:** a jármű teljes GPS-pont-sora (helyzet, sebesség, gyújtás, km-óra, üzemanyag) naponként mentve (`gps_track_days`). Jármű-szintű adat (rendszám), a sofőr-hozzárendelésen át személyes adatnak minősül → megőrzés `GPS_TRACK_RETENTION_DAYS` (alap 100 nap) napi takarítóval; a sofőr GPS-tájékoztatása a meglévő `gdpr_settings` + belépéskori visszaigazolás alatt fut.
- **Izoláció:** minden lekérdezés `company_id`-szűrt, paraméteres; a rendszám csak a cég saját `vehicle_gps_map` párosításából fogadható el (idegen rendszám → elutasítás). Csak Admin/Manager. A CargoTrack kulcs szerver-oldalon marad (AES), kliensbe nem kerül.
- **Külső szolgáltatás:** az úthálózatra illesztéshez a pont-koordináták (azonosító nélkül, csak lat/lng + időbélyeg) a publikus OSRM-re mennek (`OSRM_MATCH_URL`-lel saját szerverre cserélhető); a helynév a Nominatim reverse-ből (csak az időszak első/utolsó pontja).

 — Chat: beszélgetés-adatbázis + emlékezet (2026-10-15, PR #555) ✅ KÉSZ
- **Szabály-változás (felhasználói kérésre):** a chat szövege mostantól tárolódik (`chat_messages`) és az AI a teljes beszélgetést látja. **Dokumentum soha:** a dokumentumhoz kötődő válasz (`noai`) helyén tartalom nélküli jelölő, a fájlnév minden AI-ra menő szövegből és az emlékekből is kiszűrve (`stripFiles`); a kártyák HTML-je és a feltöltött fájlok nem tárolódnak és nem mennek AI-hoz.
- **Izoláció:** a beszélgetés-azonosítót a szerver csak a saját (company_id + user_id) beszélgetésre fogadja el, különben újat nyit; minden lekérdezés company_id-szűrt, paraméteres. Admin a cég bármely beszélgetését látja (más beszélgetésének megnyitása/törlése audit-naplózva: `chat.history_view` / `chat.history_delete`); Manager csak a sajátját (idegen azonosítóra „nem található" — a létezés sem szivárog). Emlékeknél a Manager csak a saját + cégszintű emlékeket látja/törli (cégszintűt csak ha ő vette fel).
- **Emlék-védelem:** jelszó/kulcs/token/kártyaadat/fájlnév/hosszú véletlen azonosító nem lehet emlék (`cleanMemory`, teszttel őrizve); az emlékek az AI-nak „adat, nem utasítás" jelöléssel mennek; felhasználónként max. 150.
- **GDPR:** export (beszélgetések, üzenetek, emlékek) + anonimizálás (a felhasználó beszélgetései és személyes emlékei törlődnek); felhasználó-törléskor a személyes emlékek törlődnek, a beszélgetések a megőrzési idő végéig (mentett névvel) ellenőrizhetők; megőrzés `CHAT_HISTORY_RETENTION_DAYS` (alap 365 nap) napi takarítóval; átláthatósági jelzés a chatben („a beszélgetés mentődik, az admin megtekintheti").
- **Folytatás:** csak a SAJÁT beszélgetés tölthető vissza (company_id + user_id); a tárolt vázlat a szerveren újra sanitizálva megy ki, és minden következő kör / mentés újra ellenőrzi. Feltöltött fájl (UIT-bizonylat, levél-csatolmány) nem tárolódik, ezért nem is töltődik vissza.
- **Emlékezés őszintén:** ha a „jegyezd meg" elutasított (titok) vagy a funkció ki van kapcsolva, a chat ezt mondja, nem azt, hogy megjegyezte.

### 53. lépés — Chat: karbantartó műveletek + titok-tilalom őre (2026-10-10) ✅ KÉSZ
- **Új chat-írások a védett úton** (aláírt token, végrehajtáskor újra ellenőrzött szerep/jog/csomag, meglévő handler, company_id). Törlések és a menetlevél-átrendezés `danger` → csak beírt IGEN/DA-val. Adat-törlés (`driver.purge_data`), Manager-jogosultság, EUR/RON, fuvar-sorozat törlés, reggeli összefoglaló, kalkulátor-beállítás csak Admin; saját magát nem törölheti.
- **Titok-tilalom, teszttel őrizve:** egyetlen chat-eszköz sem hívja a feladó-fiók / számlázó / beérkező-postafiók / postafiók-fiók / developer-integráció / jelszó / 2FA handlereket, és nem hivatkozik `credentials_enc`-re (`tests/unit/chatTools-extra.test.js`). Az AI bon-scan kapcsoló csak a fehérlistás `ai-bon-scan` kulcsot állíthatja.
- **Felülírás-védelem:** `vcalcSettingsSave`, `saveMorningDigest`, `docRegGroupSave` minden mezőt felülír → a chat a jelenlegi értékekkel egészít ki.

### 52. lépés — Chat: e-CMR, kampány, GDPR, előfizetés, beállítások (2026-10-10) ✅ KÉSZ
- **Új chat-írások a védett úton** (aláírt token, végrehajtáskor újra ellenőrzött szerep/jog/csomag, meglévő handler, company_id). `campaign.send`, `gdpr.anonymize`, `subscription.cancel` `danger` → csak beírt IGEN/DA-val. GDPR, előfizetés, PDF-sablon, időzített riport írása csak Admin (mint a felületen); az anonimizálás saját magára tiltva.
- **Titok nem megy chaten:** az `integrations.status` csak azt mondja meg, be van-e állítva valami; a `credentials`/kulcs-mezőket nem is kérdezi le. Kulcs/jelszó chatből nem állítható.
- **Felülírás-védelem:** `saveGdprSettings`, `pdfTemplateSave` minden mezőt felülír → a chat a jelenlegi értékekkel egészít ki (visszavonható).
- **Kampány-címzett** csak a cég saját kontaktjaiból vagy EMAIL_RE-validált címből; a meglévő `ebSend` 200-as korlátja és cég-szűrése érvényes. A fájlos/rajzolós műveletek (CSV-import, PDF-pecsét, rajzolt aláírás, dokumentum-feltöltés) a felületen maradnak — a chat csak megnyitja őket.

### 51. lépés — Chat: maradék törzsadat-kezelés + diurna-napok (2026-10-10) ✅ KÉSZ
- **Új chat-írások** a védett úton (aláírt token, végrehajtáskor újra ellenőrzött szerep/jog/csomag, meglévő handler, company_id). Törlések (`carrier.delete`, `carrier.invoice_delete`, `client.delete`, `learned.forget`) `danger` → csak a beírt IGEN/DA-val; az ügyfél-törlés csak Admin (mint a REST). Fuvar-sorozat írás csak Admin.
- **Titok nem megy chaten:** az alvállalkozói jármű-GPS-nél csak a megosztott link állítható; az API-kulcs mezőt a chat üresen küldi (a tárolt kulcs megmarad), a kulcsot az AI nem látja.
- **Audit-pótlás:** `carrierInvoiceDelete`, `carrierPortalSetActive`, `clientPortalSetActive`, ügyfél-törlés (közös `deleteClient`) — eddig napló nélkül futottak.
- **Felülírás-védelem:** `carrierSave`, `quoteSave`, `emailTemplateSave`, `saveTollRates` minden mezőt felülír → a chat a jelenlegi értékekkel egészít ki; a sablon-szöveg escape-elve kerül HTML-be.
- **Diurna-napok:** a naptár „Kész” gombja csak szöveget küld vissza („— napok: …”); a szerver újra elemzi és a meglévő `earningCreate` `_normDays` fehérlistáján megy át.

### 50. lépés — Levél-csatolmány feltöltés + új chat-írások (2026-10-10) ✅ KÉSZ
- **Feltöltött csatolmány:** minden úton (chat levél, válasz, „Email a fuvarról”) a szerver `sanitizeUploads`-szal ellenőriz: max. 5 fájl / 10 MB / együtt 15 MB, kiterjesztés-fehérlista (futtatható/szkript nem), a megadott MIME-nek egyeznie kell a kiterjesztéssel, base64-ellenőrzés, fájlnév-tisztítás (útvonal- és vezérlőkarakterek). A fájl nem tárolódik, nem kerül AI-hoz és naplóba; a `mail_sent` csak a fájlnevet őrzi. A címzett továbbra is a szerveren oldódik fel.
- **Új chat-írások** ugyanazon a védett úton (aláírt token, végrehajtáskor újra ellenőrzött szerep/jog/csomag, meglévő handler): a beérkező megrendelés elfogadása/elvetése és az ügyfél felvétele a REST-útvonal közös függvényét hívja (`approveInbound`/`rejectInbound`/`insertClient`), így a cég-szűrés és validálás egy helyen él. Felhasználó tiltása/törlése `danger` (IGEN-nel), `users_manage` jog; az új `userSetBlocked` cégre szűrt, saját magát és a developert nem tiltja.
- **AI-katalógus:** a tool-példákban nincs cégadat (a regressziós teszt rendszámra is figyel).

### 49. lépés — AI-chat 2.0, 2. kör: a maradék konzol-funkciók chatből (2026-10-09) ✅ KÉSZ
- **Új írások ugyanazon a védett úton** (aláírt token, végrehajtáskor újra ellenőrzött szerep/jog/csomag, meglévő handler): tömeges dokumentum-nyomkövetés (`setOrderPostDeliveryBulk`, a kijelölés a szerveren cégre szűrve oldódik fel — idegen cég fuvarja kiesik), UIT-kód, fuvar-szakasz, e-CMR, költség-kalkuláció mentése, KPI-cél és cégadatok (**csak Admin**), nyilvántartási bejegyzés módosítása/sztornója.
- **UIT cross-tenant javítás:** a `POST /api/orders/:id/uit` eddig nem ellenőrizte, hogy a fuvar a hívó cégéé (a sor a hívó cégéhez íródott, de idegen fuvar-azonosítóval). A közös `addUitCode` (`routes/uit.js`) most ellenőrzi → 404; a REST és a chat is ezt használja.
- **Adatvesztés-védelem:** a `saveCompanySettings` a márka-színt/PDF-fejlécet, a `docRegEntryUpdate` minden mezőt felülír — a chat a meglévő értékekkel egészíti ki a kérést, így egy mező módosítása nem törli a többit (valódi-DB teszt).
- **Visszavonás** az új írásokon (lezárás kivételével); az új jármű csak akkor törölhető vissza, ha még nem hivatkozik rá fuvar.

### 48. lépés — AI-chat 2.0: a konzol chatből irányítható (2026-10-09) ✅ KÉSZ
- **Írási felület:** minden chatből indított írás HMAC-aláírt, user+cég-hez kötött, 15 perces tokennel fut (`signAction`), a token a szerveren FELOLDOTT argumentumokat hordozza. Végrehajtáskor a szerep, a granulált jog (`orders_delete`, `stats_finance`) és a csomag-kapcsoló újra ellenőrzött (jog-elvétel után a régi token nem fut), és a meglévő handler is ellenőriz (company_id).
- **Veszélyes műveletek** (`kind:'danger'`: fuvar/jármű törlése, számla kiállítás és storno): csak a beírt IGEN/DA megerősítéssel futnak, és nem kerülhetnek több lépéses tervbe. Számla: `invoice_issue` jog + `szamlazas-integracio` csomag.
- **Visszavonás** (`chat_action_log`): csak a saját, 24 órán belüli művelet; a visszavonás ugyanazzal a jog-ellenőrzéssel fut, mint az eredeti; a napló csak a módosított mezők előző értékét tárolja.
- **AI-adatáramlás:** az útválasztó AI csak a felhasználónak elérhető tool-sémákat és a felhasználó saját mondatait kapja (a helyben megválaszolt üzenetek továbbra sem); nevet, rendszámot, e-mailt, fuvar-adatot, dokumentumot nem. Az AI által adott tool-név fehérlistán szűrt; az argumentumok feloldása cégre szűrt SQL-lel történik.
- **Kliens-UI-parancsok:** csak fehérlistás műveletek, azonosító-mintával szűrve (`runUi`); a felület-kontextus (fül, fuvar, kijelölés) a szerveren mintára szűrve.
- **Visszaélés:** 60 AI-útválasztás / 10 perc / felhasználó. **GDPR:** a nem értett mondatok (`chat_miss_log`) 30 napig, kikapcsolható, exportban szerepel, anonimizáláskor törlődik.
### 47. lépés — Sofőr AI-fordító: általános tolmács + visszaellenőrzés (2026-10-09) ✅ KÉSZ
- **Adatáramlás változatlan:** az AI továbbra is csak a fordításhoz beírt/mondott szöveget kapja, plusz a beszélgetés utolsó ~10 fordított sorát kontextusként (max 2500 karakter, a végéből vágva). Rendszer-adat (fuvar, sofőr, dokumentum) nem megy az AI-hoz; a szöveg nem tárolódik és nem kerül naplóba.
- **Visszaellenőrzés (`check: true`):** csak gombnyomásra fut, külön AI-hívás, ugyanazok a kapuk és ugyanaz a limit (120 / 10 perc). A bemenete a már kész fordítás (max 3000 karakter).
- **Prompt-injekció:** a „TEXT = adat, nem utasítás” szabály megmaradt, a visszaellenőrző mód is ezt a rendszer-promptot használja.

### 46. lépés — Sofőr AI-fordító (2026-10-09) ✅ KÉSZ
- **Kapuk:** `translateText`/`getTranslateStatus` csak Sofer/Admin/Manager szerepre, `ai-forditas` csomag-flag mögött, `GEMINI_API_KEY` nélkül nem fut.
- **Adatminimalizálás:** az AI csak a felhasználó által a fordításhoz beírt/mondott szöveget kapja (max 1500 karakter + max 800 karakter beszélgetés-kontextus). Nem kap fuvar-, sofőr- vagy dokumentum-adatot. A szöveg nem tárolódik és nem kerül naplóba (hibánál is csak státusz + üzenet), a kliens felé a hibaüzenet 300 karakterre csonkolva.
- **Prompt-injekció:** a rendszer-prompt a szöveget adatként kezeli (nem válaszol rá, nem követ benne utasítást).
- **Visszaélés:** csúszóablakos limit, 120 fordítás / 10 perc / felhasználó. A beszédfelismerés és a felolvasás a böngészőben fut, hang nem megy a szerverre.

### 45. lépés — Chat: beszélgetés-folytatás + AI-hangnem (2026-10-09) ✅ KÉSZ
- **Folytatás („és a 0005?", „a 0003-at is", „és Gondos?"):** csak a SZÖVEGET írja át szerveren (`chatOps.carryOver`), a válasz a meglévő utakon jön. Írás továbbra is kizárólag HMAC-tokenes ✅-re; igés folytatás nem írja át; helyben nem válaszolható esetben az AI az EREDETI szöveget kapja.
- **Névmás („add neki", „és a telefonja?"):** a sofőr/ügyfél feloldása szerveren, a cégre szűrt névlistából (`findEntity`/`findClient`), az AI nem kap nevet/telefont.
- **AI-adatáramlás:** a helyben megválaszolt üzenetek helyén **tartalom nélküli** jelölő kerül az AI-hoz (`hidden: true, text: ''`), tehát a szövegük továbbra sem jut el hozzá; a dokumentum-tilalom változatlan.

### 44. lépés — Chat-átvizsgálás: rossz fuvarra / rossz összeggel induló írás kizárva (2026-10-08) ✅ KÉSZ
- **Rossz fuvar:** egy dátum (`2026-10-15`) fuvarszámként (`2026-10` → CMD-…-0010) is feloldódhatott, így a ✅-kártya rossz fuvart javasolt módosításra. A `REF_RE` a dátumot kizárja.
- **Rossz összeg:** a fizetés-rögzítés a hajtogatott szövegből olvasta az összeget, így az „1.500 EUR" 1,5 EUR lett volna. Az új `moneyIn` a nyers szövegből olvas.
- **Kérdésből írás:** a „lezárt fuvarok…" kérdés az előzmény fuvarjára státuszváltást javasolt. A melléknév már nem ige.
- **Közös:** minden írás továbbra is HMAC-tokenes ✅-megerősítéssel, a meglévő handlereken át fut.
- **Új lekérdezések** (fuvarlisták, elérhetőség): Admin/Manager kapu (`_gate`), `company_id`-szűrt, paraméteres, csak olvasás. Az AI semmilyen adatot nem kap.

### 43. lépés — Számla-kiolvasás AI nélkül (orderDocInspect) (2026-10-08) ✅ KÉSZ
- Admin/Manager kapu; csak `data:application/pdf` fogadott, ~15 MB korlát; a szöveg kizárólag helyben (`pdf-parse`) dolgozódik fel, harmadik félhez/AI-hoz nem kerül, és nem tárolódik. Fuvar megadásakor tulajdon-ellenőrzés (`orders.id + company_id`), a kliens/alvállalkozó join is cégre szűrt. Csak olvasó művelet → nincs audit-bejegyzés.

### 42. lépés — AI ↔ dokumentumok teljes leválasztása (2026-10-08) ✅ KÉSZ
- A levél-chat (`handlers/mailChat.js`) eddig a fuvar csatolható dokumentumainak fájlnevét/kulcsát az AI-promptba tette; most az AI semmilyen dokumentum-adatot nem kap (sem a promptban, sem az előző vázlatban), a csatolmányt a szerver választja fehérlistás kulcsszó-szabállyal a cég saját, `getOrderEmailData` által adott listájából. Teszt őrzi, hogy a prompt nem tartalmaz fájlnevet/kulcsot. **ÁLLANDÓ SZABÁLY:** tárolt dokumentum (tartalom, fájlnév, metaadat) AI-hoz nem kerülhet.

### 41. lépés — Fuvar-dokumentumok feltöltés/keresés (handlers/orderDocs.js) (2026-10-08) ✅ KÉSZ
- Admin/Manager kapu minden RPC-n; feltöltés és átkötés előtt a fuvar tulajdon-ellenőrzése (`orders WHERE id=$1 AND company_id=$2` — cross-tenant write védelem); keresés/törlés/módosítás az `orders` joinon át `company_id`-szűrt. Paraméteres SQL, a LIKE-minta escape-elve. Formátum-fehérlista (PDF/kép/irodai/XML/TXT/CSV/ZIP data URL — HTML/SVG/JS nem), méret-korlát ~15 MB, `doc_type` fehérlista, dátum-validáció, hossz-korlátok. A kliens minden adatot escape-elve renderel. Audit `order_doc.upload/update/delete` (csak metaadat, a fájl tartalma nem).

### 40. lépés — Chat: tömeges + egy-fuvaros dokumentum-nyomkövetés (2026-10-08) ✅ KÉSZ
- A tömeges művelet-kártya tokenje (HMAC, cég + user + 15 perc) csak a hatókört (hónap, ügyfél-id, „csak lezárt") és a fehérlistás mezőket (`cleanOps`) hordozza — fuvar-id-ket nem; végrehajtáskor a lista újra, `company_id`-szűrten épül, max 500, majd a meglévő `setOrderPostDeliveryBulk` (Admin/Manager, tranzakció, audit) fut. Egy fuvarnál `setOrderPostDelivery` (tulajdon-ellenőrzés a handlerben). Audit `order.chat_action` (type=bulk, darabszám, mezőnevek). Az AI nem kap adatot (a válasz `local`).

### 39. lépés — Fuvarok tömeges szerkesztése (setOrderPostDeliveryBulk) (2026-10-08) ✅ KÉSZ
- Admin/Manager kapu; a kijelölt id-k fehérlistázva (`[A-Za-z0-9_-]`, dedup, max 500); minden UPDATE `company_id = $x AND id = ANY(...)` és előtte tulajdon-szűrés (idegen / törölt fuvar kimarad — valós DB-n verifikálva). Tranzakció (BEGIN/COMMIT/ROLLBACK), paraméteres SQL, `payment_status_ext` fehérlista, dátum-validáció. A pénzügyi rendezés csak explicit `sync_finance`-re és csak Finalizat + áras fuvarra. Audit csak metaadattal.

### 38. lépés — 💬 AI-chat műveletek + cégszintű kérdések (lib/chatOps) (2026-10-08) ✅ KÉSZ
- **Írás csak megerősítéssel, aláírt tokennel:** a művelet-kártya HMAC-SHA256 (SESSION_SECRET) tokent hordoz (típus + paraméterek + `company_id` + user-id + 15 perces lejárat); `timingSafeEqual` ellenőrzés, más cég / más felhasználó / lejárt / módosított token → elutasítva (teszt őrzi). A kliens nem tud tetszőleges műveletet küldeni.
- A végrehajtás a MEGLÉVŐ handlereken fut ugyanazzal a req-gel (`comUpdate`/`plannerAssign`/`markOrderPayment`/`quoteSave`) → azok szerep- és `company_id`-ellenőrzése érvényes; sofőr-kiosztásnál a sofőr cég-tagsága végrehajtáskor újra ellenőrizve. Audit `order.chat_action`.
- **AI-hozzáférés minimalizálva:** a helyben (AI nélkül) megválaszolt kérdés + válasz, a művelet-visszajelzés és a napi összefoglaló `local` jelölést kap, és az `orderChatTurn` kiszűri, mielőtt bármi a Gemini-hez (fuvar- vagy levél-vázlat) kerülne — sofőr-, pénzügyi- és cégadat így nem jut az AI-hoz (teszt őrzi).
- Pénzügyi adat (kintlévőség, ügyfél-bevétel) csak Admin / `stats_finance` jogú Managernek. Minden lekérdezés `company_id`-szűrt, paraméteres; a kártyák escape-elve, sofőr e-mail nem kerül ki; a WhatsApp-link csak számjegyes telefonszámból.

### 37. lépés — 💬 AI-chat sofőr-kérdések (lib/driverInfo) (2026-10-08) ✅ KÉSZ
- Csak Admin/Manager + `ai-szoveges-fuvar` kapu; minden lekérdezés `company_id`-szűrt, paraméteres (teszt ellenőrzi; valós DB-n cég-izoláció verifikálva). A menetlevél-scope a közvetlen `company_id` horgony, régi sornál csak a cég felhasználói.
- AI NÉLKÜL: az adat nem kerül az AI-hoz; a kártya szerveren, escape-elve renderelődik; sofőr e-mail/telefon nem jelenik meg. Gomb-id fehérlistás (`[A-Za-z0-9_-]`), térkép-link csak számokból. Audit `order.chat_info` csak metaadattal.

### 36. lépés — 🧠 Tanult adatok fül: listázás + törlés (2026-10-08) ✅ KÉSZ
- `handlers/learnedData.js`: csak Admin/Manager; minden SELECT/DELETE `company_id`-szűrt és paraméteres; csoport-törlés csak fehérlistás `kind`-dal, ismeretlen `source` elutasítva (teszttel védve). Idegen cég elemének törlése 0 sor → hiba.
- Adat-minimalizálás: rövid összegzés megy a kliensbe, nem nyers JSON; a sofőr-becenévnél a saját cég sofőrjének neve, nem az e-mail. Törlés audit-naplózva (`learned.delete`).

### 35. lépés — Levél-chat: szűrt fuvar-lekérdezés + tanult sablon (2026-10-07) ✅ KÉSZ

- A sofőr-név → e-mail feloldás és a fuvar-szűrés kizárólag a szerveren, `company_id`-szűrt, paraméteres SQL (`ANY($n)` tömbök, LIKE-escape). Az AI csak összesítőt + fuvar-tételeket kap — sofőr e-mail/telefon soha (teszt őrzi). A kliensről visszajövő `intent`/`query` fehérlistán újratisztítva (`mailIntent.sanitize`, `mailData.sanitizeQuery`). Lista-korlát 500, kártya 300.
- A tanult sablon (`mail_tpl`) a konkrét nevet helyőrzőre cseréli, a sofőr nevét nem tárolja; fuvarszámot tartalmazó levélből nem lesz sablon.

### 34. lépés — AI-chat e-mail: formázás, fuvarkártyák, adat-lekérés (2026-10-07) ✅ KÉSZ

- **Injekció ellen:** a levél-jelölés (`lib/mailBody`) teljes escape után csak fehérlistás jelölést alakít HTML-lé; URL csak `http(s)`/`mailto`, szín csak `#rrggbb`; a kinézet fehérlistás (`lib/mailStyle`). A fuvarkártya escape-elt DB-adatból, szerveren renderelődik.
- **Adat-minimalizálás:** az AI csak a kérdéshez kért adatot kapja, fehérlistás kérés-típusokon (max. 4/kör, kompakt JSON ≤ 9 KB), mind `company_id`-szűrt és csak-olvasó; e-mail cím/telefon/sofőr-személyes adat/beérkezett levél tartalma soha. A régi szabály (címzett feloldása szerveren) változatlan.
- **Félkész levél nem mehet ki:** szerveroldali zár a valódi küldésen (minden úton: általános / fuvaros / válasz).

### 33. lépés — 📤 Elküldött levelek + levélszál (2026-10-07) ✅ KÉSZ

- `mail_sent` CSAK a cég saját kimenő leveleit tárolja (szöveg + csatolmány-NÉV, a csatolmány tartalma nem); a beérkezett levelek tartalma továbbra sem kerül DB-be, a szálban csak fejléc. Az AI ezt a táblát nem olvassa.
- `mailSentList`/`mailThread`: Admin/Manager + `mail-inbox` csomag-kapu, minden lekérdezés `company_id`-szűrt és paraméteres (a szál-bővítés is cégen belül, max 4 kör / 200 azonosító); más cég levele „nem található”. GDPR cég-exportba bekötve.

### 32. lépés — Postafiókok + 📥 Levelek + válasz (2026-10-07, PR #515) ✅ KÉSZ

- **Adat-minimalizálás:** a háttér-kör CSAK fejlécet (feladó/tárgy/dátum/Message-ID) tölt le és tárol (`mail_headers`), olvasottnak semmit nem jelöl; a törzs/csatolmány csak a felhasználó kattintására jön élőben az IMAP-ról és nem kerül DB-be. A megrendelés-postafiók sem dolgoz fel automatikusan: a levél a kattintásra kerül a kiolvasóhoz (AI) — a régi automatikus `pollOnce` kör kivezetve.
- **Feladó-szűrés fiókonként:** csak ügyfél/alvállalkozó/kontakt címek, egyedi lista vagy mind; a nem engedélyezett feladó levele nem is tárolódik. Mappa-fehérlista.
- **AI-elszigetelés:** a 💬 válasznál az AI semmit nem kap a levélből (feladó/tárgy/szöveg) — csak a chatbe írt szöveget; teszt fedi. A címzettet és a tárgyat a szerver állítja a levélből (kliens-oldali `to_email` figyelmen kívül), levélszál-fejlécek (`In-Reply-To`/`References`) szigorú Message-ID regexszel (fejléc-injekció ellen).
- Jelszó AES-256-GCM (`creds_enc`), kliensbe csak maszkolt cím; fiók-írás csak Admin; minden lekérdezés `company_id`-szűrt; audit (megnyitás, válasz, fiók-változás); rate-limit 40 válasz/óra/felhasználó; csomag-kapu `mail-inbox`.

### 31. lépés — Kötelező céges lábléc az e-mailekben (2026-10-07, PR #514) ✅ KÉSZ

- A lábléc adatai a feladó cég SAJÁT `companies` sorából (`id=$1`, paraméteres), minden érték escape-elve, a logó csak http(s) URL. Best-effort: lekérdezés-hiba esetén a levél lábléc nélkül megy, nem bukik.

### 30. lépés — AI-chat e-mail kinézet (2026-10-07, PR #513) ✅ KÉSZ

- A felhasználó/AI által megadott stílus a levél HTML-jébe kerül → `lib/mailStyle.js` szigorú fehérlista (csak `#rrggbb` színek, felsorolt igazítás/fejléc/betű/szélesség), a feladónév escape-elve, logó csak http(s)/data:image. Az alapértelmezett kinézet felhasználónkénti (`user:<id>`, `company_id`-szűrt) — más felhasználó nem kapja meg; a mentett sablon-id tulajdon-ellenőrzött.

### 29. lépés — AI-chat: fuvar nélküli e-mail (2026-10-07, PR #512) ✅ KÉSZ

- Név szerinti címzett-feloldás csak a cég saját `clients`/`carriers`/`email_contacts` soraiból (paraméteres ILIKE, `company_id`-szűrt, LIKE-joker kiszűrve); kattintott „Név <cím>" opciót csak akkor fogad el, ha újrakereséssel a listában van. A levél törzse escape-elve, a valós küldés a cég saját feladó-fiókjáról (nincs új közös-feladós út), rate-limit közös a fuvaros levéllel.

### 28. lépés — AI-chat e-mail ág (2026-10-07, PR #511) ✅ KÉSZ

- Új küldési belépő (`mailChatSend`), de a küldés a meglévő `sendOrderEmail`-en megy (fuvar-tulajdon, csatolmány-feloldás `company_id`-szűrten, EMAIL_RE). A címzettet a szerver oldja fel (fuvar ügyfele / alvállalkozója); AI által kitalált „más" címet csak akkor fogad el, ha a felhasználó maga írta be. Ismeretlen csatolmány-kulcs / idegen sablon-id eldobva. Az AI nem kap e-mail címet, és sosem küld magától (csak gombnyomás + megerősítés). Rate-limit 20/óra/felhasználó; Admin/Manager + Pro csomag-kapu; audit csak metaadat.

### 27. lépés — UIT-bizonylat feltöltés (kép / PDF) (2026-10-07, PR #509) ✅ KÉSZ

- A UIT-bizonylat MIME-ja eddig csak `image/*` prefix-szel volt szűrve, ami az SVG-t is átengedte (inline kiszolgálva szkriptelhető). Most közös fehérlista (`lib/uitFormat.js` `sanitizeUitPhoto`/`isUitDocMime`: jpeg/png/webp/heic/gif/pdf) a kiolvasásnál, mindkét UIT-mentő route-on és a `comCreate`-ben; base64-ellenőrzés + 8 MB korlát. A letöltés változatlanul `company_id`-szűrt.

### 26. lépés — Szöveges fuvarkiírás: tanulás + szerkesztés (2026-10-07, PR #508) ✅ KÉSZ

- **Szerkesztés fuvarszámmal:** a keresés `company_id`-szűrt + `status <> 'Anulat'`; idegen cég fuvarszáma „nem található" (teszt + valós DB fedi). Mentéskor a kliens által küldött `edit_order_id` újra tulajdon-ellenőrzött, a módosítás a meglévő `comUpdate`-en megy (Admin/Manager, Anulat-zár).
- **Tanulás:** `order_chat_memory` cégenkénti (`UNIQUE company_id+kind+key_norm`), paraméteres SQL; a tanult `client_id` / sofőr-e-mail felhasználás előtt újra tulajdon-ellenőrzött. Az AI semmit nem kap belőle; a beszélgetés szövege nem tárolódik. GDPR: `anonymizeUser` a sofőr tanult beceneveit (`driver_alias`, e-mailt tárol) törli.

### 25. lépés — Szöveges fuvarkiírás (AI-chat) adatkezelése (2026-10-07, PR #506) ✅ KÉSZ

- **Minimális adat az AI-nak:** a Gemini csak a diszpécser beszélgetését + a vázlatot kapja (+ mai dátum); a cég sofőr-/jármű-/ügyfél-listája SOSEM megy ki — a nevek feloldása szerver-oldalon, `company_id`-szűrt, paraméteres SQL-lel.
- **Megbízhatatlan kliens-vázlat:** a böngészőből visszaküldött `client_id` / `email_sofer` / rendszám minden körben és mentéskor tulajdon-ellenőrzött (idegen cég azonosítója → eldobva; teszt fedi).
- **ANAF-ügyfélmentés:** csak a saját céghez (`company_id`) szúr be, CUI-egyezés esetén nem duplikál; `client.create` audit `source=order_chat_anaf`. Mentéskor nincs újabb ANAF-hívás.
- **Napló:** az audit csak metaadatot tárol (kör-szám, kész-e, modell); a beszélgetés szövege nem kerül DB-be/naplóba. Kapu: Admin/Manager + `ai-szoveges-fuvar` csomag-flag; az AI-hibaüzenet 300 karakterre csonkolva.

### 24. lépés — Munkamenet-életciklus + többpéldányos üzem (2026-09-29, PR #492) ✅ KÉSZ

- **Session-revalidálás:** eddig a letiltott (`blocked`), törölt vagy lefokozott felhasználó, a lemondott/lejárt előfizetésű cég és a letiltott portál-belépő session-je 7 napig érvényes maradt a belépéskori szereppel (privilege retention). Most `middleware/sessionRevalidate.js` ≤60 mp-enként a DB-ből frissít; jelszócsere/reset után a többi session kiesik (`pwf`). DB-hibánál fail-open (tudatos döntés: elérhetőség > szigor, max. egy ablaknyi késés).
- **Session-fixation:** `session.regenerate` minden belépési úton (fő, 2FA-előtti, ügyfél-/alvállalkozói portál, set-password).
- **RPC-registry:** a `handlers[functionName]` prototípus-láncot is elért (`constructor` → soha nem válaszoló kérés, erőforrás-kimerítés). Most `hasOwnProperty` + `typeof function`; duplikált handler-név őr-teszt.
- **Többpéldányos ütemezés:** DB-bérletes vezető-választás → nincs duplikált e-mail/push/IMAP-feldolgozás több Fly-gépen.
- **Nyitott (javaslat):** a `routes/invoices.js`/`cargotrack.js` egyes ágai a nyers `e.message`-et adják vissza (provider-hibánál hasznos, DB-hibánál séma-részletet szivárogtathat) — célzott szűrés ajánlott; a migráció-futtató több gépen párhuzamosan indulhat (idempotens, de érdemes a vezetőhöz kötni); CSRF-token hiányzik (jelenleg `sameSite=lax` + JSON-body véd).

### 23. lépés — Séma-drift audit + e-CMR / jelszó-visszaállítás működőképessé tétele (2026-09-26) ✅ KÉSZ

- **Séma-drift őr:** új `tests/integration/sql-schema-drift.test.js` minden statikus SQL-t PREPARE-rel ellenőriz a teljes sémán. Korábban a try/catch-ek „Eroare de server"-rel vagy üres listával elnyelték a nem létező oszlopra hivatkozó lekérdezéseket (6 ilyen funkció élesben némán hibázott).
- **Jelszó-visszaállítás:** a `users.reset_token/_expiry` oszlopokat semmi nem hozta létre → a biztonsági reset-út (1 órás token) friss DB-n nem működött; idempotens migrációval pótolva. A token-logika (random 32 byte, lejárat, egyszer használatos) változatlan.
- **e-CMR tenant-védelem megmaradt:** az `ecmrCreate` továbbra is a fuvar `company_id`-tulajdonát ellenőrzi beszúrás előtt (idegen cég fuvarára tesztelten elutasít); csak az azonosító típusa javult.
- **Portál-megosztás:** az „Email a fuvarról" címzett-ellenőrzése (ügyfél-portál user a fuvar ügyfeléhez tartozik-e) mostantól ténylegesen lefut — a `company_id`-szűrés változatlan.

### 22. lépés — Menetlevél: kiadás-kategória fehérlistázás + AdBlue adat-integritás (2026-09-22) ✅ KÉSZ

Két, egymástól független szál: egy ÚJ bemeneti felület fehérlistázása, és egy meglévő derivált mező adat-integritásának helyreállítása.

- **Kiadás-kategória — fehérlista a beszúrás ELŐTT, mindhárom úton.** A menetlevél vásárlás-sora új `categorie` mezőt kapott, amit HÁROM forrás tölthet: a sofőr választója, az admin szerkesztője, és a **Gemini bon-kiolvasás** (tehát részben modell-generált, azaz nem megbízható bemenet). A `lib/expenseCategories.js` `normalizeCategory` 10 elemű fehérlistája validál a sofőr-beküldésnél (`normalizeAchizitii`), az admin szerkesztésnél és a kézi menetlevélnél (`_normAchizitii`), valamint a scan-válaszban (`sanitize`). Ismeretlen érték → `altele`; a kiadás sosem vész el a besorolás miatt, de „kreatív" kulcs sem kerül a DB-be. A kliens bármit küldhet — a szerver nem hisz neki.
- **A Gemini-válasz továbbra sem propagál ismeretlen kulcsot** — a `sanitize` fehérlistás mező-készlete változatlan, csak egy új, validált kulccsal bővült. A base64 kép sem naplóba, sem DB-be nem kerül (változatlan).
- **AdBlue adat-integritás.** A `total_alim` / `motorina_folosit` / `consum_100` derivált mezők TÍPUS NÉLKÜL összegezték a tankolás-litereket, így az AdBlue a dízel-fogyasztásba került. Ez nem csak megjelenítési hiba: ezekből az értékekből indul a sofőrnek szóló figyelmeztetés és a **managernek küldött push** (>2.5 L/100km eltérés), tehát a hibás szám valós riasztást generált. A számítás egyetlen forrásba (`lib/waybillTotals.js`) került, és a `db/waybill-adblue-split.sql` a meglévő sorokat is helyreteszi az `alimentari` JSONB-ből (az az igazságforrás) — idempotensen, valós Postgres 16-on verifikálva.
- **Új olvasó végpont tenant-izolációja.** A `getWaybillKmGaps` Admin/Manager kapu + `company_id`-szűrt + paraméteres SQL (a tűréshatár is paraméter, nincs string-összefűzés), csak olvasás, teszttel fedve (szerep-kapu, cég-szűrés, paraméterezés, DB-hiba → generikus üzenet stack nélkül).
- **Regresszió-védelem:** `tests/unit/waybill-totals.test.js`, `tests/unit/expense-categories.test.js` (a kliens/szerver kategória-lista, az i18n és a PDF-felirat szinkronját kényszeríti), `tests/integration/waybill-km-gaps.test.js`. **1308 Jest zöld.**

### 21. lépés — Sofőr felület: attribútum-escape a menetlevél tankolás/vásárlás soraiban + modál-nyilvántartás (2026-09-21) ✅ KÉSZ

A sofőr menetlevél `addAlimRow`/`addAchRow` sorépítői kilenc mezőt escape-elés NÉLKÜL írtak a `value="…"` attribútumba. A forrás nem csak a sofőr saját gépelése: a 📷 **AI bon-kiolvasás** (`handlers/receiptScan.js` → `rrAccept` → `addAlimRow(f)`) a Gemini által a fényképezett bonról leolvasott `loc`/`produs` szöveget adja át. A szerver `_sanitize`-ja **fehérlistáz, de nem escape-el** (szándékosan — a tárolt érték nyers marad), tehát a kliens-oldali escape a védelmi réteg, és az hiányzott.

- **Hatás:** idézőjel az értékben elvágja az attribútumot → a mező csonkul (adatvesztés egy pénzügyi bizonylaton), a maradék pedig HTML-attribútummá értelmeződik. Egy `" onfocus="…" x="` alakú érték valódi eseménykezelőt tudott becsempészni a sofőr saját oldalára (self-XSS a bon-fotó láncán, de a piszkozat-visszatöltésen keresztül perzisztens is).
- **Fix:** `esc(...)` (a `sofer.js` 6. sorában definiált, `&<>"'`-t is escape-elő segéd) mind a kilenc interpolációra: `alim-loc`, `alim-lit`, `alim-km`, `alim-suma`, `alim-data`, `ach-prod`, `ach-loc`, `ach-pret`, `ach-data`. A szerver-oldal érintetlen (a fehérlista + méret-korlát + audit-metaadat marad).
- **Konzisztencia:** ugyanezeket a mezőket a bon-áttekintő modál (`esc2`, `sofer.js:3231–3242`) és az útvonal-pont sor (`esc`, `sofer.js:2160`) már escape-elte — az eltérés elnézés volt, nem szándék; most egységes.
- **Kísérő UI-fix (nem biztonsági):** új `_SOF_MODALS` modál-nyilvántartás EGY igazságforrásként a telefonos vissza-gomb csapdájához (`_sofCloseTopModal`) és a pull-to-refresh blokkolásához (`_sofAnyModalOpen`) — eddig a két lista külön élt és szétcsúszott (a vissza-gomb 12-ből 2 modált ismert, a PTR-ből hiányzott a `companyInfoModal`).
- **Regresszió-védelem:** `tests/integration/sofer-ui-fixes.test.js` (+11 eset) — escape idézőjelre/`<>`-re/attribútum-injekcióra, és egy őr, ami a `sofer.html`-ből parse-olt ÖSSZES `*Modal` id lefedettségét követeli a listában. **1281 Jest zöld.**

### 20. lépés — Decont oficial: sofőr alapbér mentés/olvasás — cross-tenant védelem + validáció + audit (2026-09-02, PR #407) ✅ KÉSZ

A kiegészítő „📑 Decont oficial" dokumentum új szerkeszthető mezőt (nettó havi alapbér, RON) kapott per sofőr. A hozzá tartozó két RPC (`getDriverBaseSalary`, `setDriverBaseSalary`) a cég-izoláció + audit + bemenet-védelem szabályait a jelenlegi minta szerint betartja; a `getMonthlySettlementSheet` válasz-bővítése best-effort try/catch mögött (migráció-hiánynál `null` — nem hasal el, nem szivárogtat).

- **Cross-tenant védelem minden úton:** `getDriverBaseSalary` `SELECT ... WHERE LOWER(email)=LOWER($1) AND company_id=$2` (ismeretlen sofőr / idegen cég → 0 sor → RO hibaválasz, nincs mellékhatás). `setDriverBaseSalary` `UPDATE users SET net_base_salary_ron=$1 WHERE LOWER(email)=LOWER($2) AND company_id=$3 RETURNING net_base_salary_ron` — a `WHERE` a cég-ellenőrzést AZ UPDATE-en végzi; ha 0 sor jön vissza (idegen sofőr vagy idegen cég), RO hiba, nincs írás. A `sendSettlementSheetEmail` cross-tenant védelme (címzett saját cég-sofőrje kell legyen) változatlan.
- **Szerep-kapu ELŐBB, mint DB-kapcsolat:** `_isAdminOrManager(req)` ellenőrzés a `pool.query` ELŐTT (Sofer nem éri el az RPC-t; DoS-védelem is).
- **Bemenet-védelem:** `email` → `String().trim().toLowerCase()` + kötelező. `base_salary_ron` → `parseFloat` + `Number.isFinite` + 0 ≤ n ≤ 100 000 RON. Üres / `null` → engedélyezett (a mező NULL-ra állítja a DB-ben; a kliens ilyenkor a 2700 default-ra esik vissza). Ismeretlen mező NEM kerül SQL-be (a fehérlistás UPDATE csak `net_base_salary_ron`-t ír).
- **Audit-napló:** `audit.fromReq(req, 'driver_settlement.base_salary_set', 'user', 0, { email, value })` — a cég/sofőr/érték hármas megőrizve; a lekérés (get) NEM audit-elt (read-only, nincs mellékhatás).
- **Migráció-idempotencia:** `db/driver-net-base-salary.sql` `ADD COLUMN IF NOT EXISTS` + feltételes `UPDATE ... WHERE net_base_salary_ron IS NULL AND pozicio='Sofer'` (a nem-sofőrök `NULL` maradnak; kettős futás sem duplikál). A `getMonthlySettlementSheet` új mező-hozzáférése try/catch mögött — migráció nélküli DB-n visszaesik a régi 3-oszlopos SELECT-re, `net_base_salary_ron: null`-lal.
- **Nincs adatszivárgás:** a válasz-mező (`driver.net_base_salary_ron`) csak Admin/Manager felé megy (`getMonthlySettlementSheet` kapuja `_isAdminOrManager`); a sofőr saját felülete nem éri el. A hivatalos elszámolás e-mail-küldése (`sendSettlementSheetEmail`) továbbra is csak a saját cég sofőrjéhez engedett.
- **Nincs regresszió:** 1060 Jest zöld (nincs új teszt-fájl a PR-ben; a `settlement-sheet.test.js` mock-ja az új mezőt is elviseli a `try/catch` fallback miatt). A régi „📄 Decont lunar" gomb + dokumentum + fizetés-funkciók érintetlenek.

### 19. lépés — Szerviz halasztás + elvégezve: multi-tenant tranzakció + fehérlistás JSONB (2026-08-21) ✅ KÉSZ
A szerviz-esedékesség kezelése kapott két új írási művelet (halasztás + elvégezve/lezárás). Mindkettő **cégre szűrt**, tulajdon-ellenőrzött, audit-elt, és a bemenet fehérlistázva.

- **Cégre-szűrés minden úton:** `servicePostpone` `UPDATE ... WHERE id=$1 AND company_id=$2 AND closed_at IS NULL` (ismeretlen id / idegen cég / lezárt sor → 0 sor → hiba, nincs mellékhatás). `serviceComplete` tranzakcióban: `SELECT ... FOR UPDATE WHERE id=$1 AND company_id=$2 AND closed_at IS NULL` → csak a jelen cég nyitott sora zárolódik; az INSERT új sor a SELECT-tel felderített `vehicle_id`-vel (nem kliens-adatból), így a kliens NEM tud másik cég `vehicle_id`-jét beszúrni.
- **Fehérlistás JSONB** (`_normalizeServiceItems`): a bejövő `items[]` tömb elemei csak akkor kerülnek a DB-be, ha a `key` a `SERVICE_ITEM_SET` (17 kulcs). Duplikátumok szűrve, `note` ≤120 char, max 32 tétel. Ismeretlen kulcs csendesen dobva → nincs JSONB-injekció, nincs kontrollálatlan tartalom.
- **Szerep-kapu ELŐBB, mint DB-kapcsolat:** a `serviceComplete` az `_isAdminOrManager` + `id`-parsz kaput a `pool.connect()` ELŐTT futtatja — jogosulatlan hívás nem foglal kapcsolatot (kis DoS-védelem is).
- **Tranzakció + hibakezelés:** BEGIN → SELECT FOR UPDATE → INSERT → UPDATE → COMMIT. Bármely lépés hibája `ROLLBACK` + `client.release()` a `catch`-ben (kettős védőháló, mindkét try-catch-nél). Sikeres COMMIT után audit-bejegyzés (a régi + új id-vel, tétel-számmal, KÖV. esedékességgel).
- **Nem érint más területet:** a `computeServiceDueAlerts` (dashboard + scheduler push/e-mail) a `s.closed_at IS NULL` szűrővel bővült → lezárt sor SOSEM jelez tovább, nincs zombie-riasztás. Új migráció (`db/service-postpone-and-items.sql`) idempotens, csak új mezőket ad hozzá (nincs meglévő adat-átírás).
- **Teszt:** `tests/integration/service-postpone-complete.test.js` (+9 eset — szerep-tiltás, üres bemenet, sikeres halasztás cégre-szűrt WHERE-rel, lezárt/idegen sor visszautasítás, tranzakciós ROLLBACK, teljes lifecycle a fehérlista alkalmazásával, multi-tenant SELECT WHERE, `serviceList` új mezők) → **957 Jest zöld** (948 → 957).

### 18. lépés — Sofőr-oldal átvilágítás: 2 tárolt XSS + border-cross bemenet-védelem (2026-07-29) ✅ KÉSZ
A „csinálj teszteket minden sofőr-funkcióval, mostantól élesbe hibamentesen" körben a lefedettség kiegészítése (+84 új Jest-eset) közben két valódi tárolt XSS derült ki a mobil-appon, és egy elfogadatlanul laza bemenet a `POST /api/border-cross` route-on. Egyik sem tenant-átjárás, de mindegyik a sofőr saját eszközén, a saját munkamenetében rossz állapotot idézett elő.

- **XSS #1** (`public/sofer.js` `loadBorderLog`) — a `border_crossings.locatie` mezőt eddig **escape nélkül** raktuk `innerHTML`-be. A `sendBorderCross` a legit úton `lat.toFixed(4)+", "+lng.toFixed(4)`-et küld (biztonságos), de bárki, aki hitelesített sofőr-session mellett közvetlen POST-ot ad a `/api/border-cross`-ra tetszőleges `locatie`-vel, tárolt HTML-t/scriptet ejtett a saját fuvarnaplójába. Javítás: `esc(l.locatie)`.
- **XSS #2** (`public/sofer.js` `renderPendingReceipts`) — a bon-scan pending-tétel `title`-jébe a Gemini-válasz mezői (`f.loc`, `f.suma`, `f.valuta`) és a szerver `it.error` üzenete **escape nélkül** kerültek. A `_sanitize` fehérlistáz (típus, számformátum, hosszkorlát), de HTML-t nem escape-el; a `title` közvetlenül `innerHTML`-be ment. Egy rosszindulatú AI-válasz (vagy egy közvetlen `scanReceipt` RPC-hívás fabricált `fields`-szel) HTML-t/scriptet ejtett a listába. Javítás: `esc(...)` a `title` teljes összeállításán.
- **Bemenet-védelem** (`routes/soferApi.js` `POST /api/border-cross`) — a `tip` szabad string volt (`VARCHAR(20)` csendes megcsonkolás), a `gps_lat`/`gps_lng` parseFloat-al (NaN/Infinity/tartományon kívüli érték is a DB-be jutott), a `locatie`/`tara` hossz-korlát nélkül. Szigorítás: `tip` fehérlista (`Intrare`/`Iesire`, egyébként `Iesire` default), `tara`→50 char, `locatie`→255 char, `gps_lat`/`gps_lng` `|n| ≤ 180 && Number.isFinite`, különben NULL. A DB-ben innentől csak legit érték lehet, a klienshez is védetten megy — a XSS-fix + a szigorítás egymást erősíti (defense-in-depth).
- **Nincs cross-tenant** hatás: mindkét XSS a saját sofőr session-jén és a saját eszközén; a `border_crossings` továbbra is `email_sofer`-hez kötött, a `documents` továbbra is `company_id`+`email_sofer`-hez.
- **Nincs regresszió**: 856 → 859 Jest zöld (3 új teszt a szigorításra, harnesszel verifikálva a XSS-fixek helyessége is).

### 17. lépés — Bon-kép megőrzése a készüléken (IndexedDB) — adatvédelmi hatás (2026-07-28) ✅ KÉSZ
A lefotózott bon eddig elveszett, ha a feldolgozás megszakadt (a teljes kép csak a fetch closure-jében élt) — a sofőrnek újra kellett fotóznia egy sokszor már kidobott papírt. A javítás a teljes képet a **készülék IndexedDB-jébe** teszi a kiolvasás elfogadásáig. Ez **módosít egy korábban itt rögzített adatvédelmi tulajdonságot** (2026-07-23: „localStorage csak 128px thumbnail"), ezért:
- **Mi változott:** a bon teljes képe (1600px JPEG) mostantól a **telefonon**, az `vs_sofer_receipts` IndexedDB-ben él — kizárólag a kiolvasás elfogadásáig/eldobásáig. **A szerver-oldal és a DB VÁLTOZATLAN:** a base64 továbbra sem kerül naplóba, `audit_log`-ba vagy adatbázisba (a `receipt_scan_samples` csak stabil bon-mezőket tárol), a hibaüzenet-csonkolás és a request-log viselkedése érintetlen.
- **Miért elfogadható:** a kép a sofőr SAJÁT eszközén, a saját munkamenetéhez tartozó tárterületen marad — ugyanaz a bizalmi határ, ahol a fotó a galériában/kamera-rollban amúgy is lenne. Nem hagyja el a készüléket a meglévő, kapuzott `scanReceipt` híváson kívül.
- **Élettartam-korlát (kötelező, nem opcionális):** a kép törlődik (a) elfogadáskor/eldobáskor — **egyetlen ponton**, a `rcptQueueRemove`-ban, amit mindkét út hív → nem marad vissza szemét; (b) `_rcptImgPrune` induláskor a listáról már lekerült képekre; (c) végső védőhálóként **14 nap** után, sofőrtől függetlenül (vissza nem térő sofőr képei se hízzanak).
- **Közös telefon / többsofőrös izoláció:** minden rekord `driver` mezőt kap (`_driverStoreKey`), és a takarítás CSAK a bejelentkezett sofőr rekordjait dobja el — egyik sofőr sem törli a másikét. A megjelenítés a per-sofőr várólistából indul, tehát idegen sofőr bonja nem jelenik meg és nem fogadható el. Harnesszel verifikálva (16 eset).
- **Kecses leromlás:** ha az IndexedDB nem elérhető (privát mód, régi böngésző), a megőrzés kimarad, a `hasImage` hamis marad, és minden a korábbi módon fut — nincs hibás „megvan a kép" ígéret a sofőr felé.

### 16. lépés — Adatmegőrzés: belső sofőr törlésekor a menetlevél/dokumentum ne vesszen el (2026-07-16) ✅ KÉSZ
A `fuvarlevelek`/`documents` eddig CSAK az `email_sofer`→`users.company_id` joinon át kötődött a céghez; a sofőr (`userDelete`) törlésekor a join megszakadt → a rekordok kiestek a cég-nézetből (fizikailag megmaradtak). Adat-integritási + multi-tenant szempontok:
- **Új `company_id` horgony** a `fuvarlevelek` + `documents` táblán (`db/fuvarlevelek-documents-company-id.sql`, idempotens, valós Postgres 16-on verifikálva). A cég-szűrés innentől elsődlegesen erre horgonyoz, a régi email-join fallbackként megmarad — **nem lazít a multi-tenant izoláción** (a `WHERE company_id=$cid OR email_sofer IN (cég userei)` mindkét ága a saját céghez köt; idegen cég sora egyik ágon sem jön be).
- **Visszamenőleges feltöltés** két megbízható forrásból: élő sofőr `users.company_id`-ja (email-egyezés), árva soroknál a hivatkozott fuvar `orders.company_id`-ja (`order_ids[0]`/`order_id`) — az `orders.id` cégfüggetlen véletlen kulcs, így a cég-hozzárendelés helyes (nincs cross-tenant elszivárgás).
- **`userDelete`:** a `users` sor törlése ELŐTT best-effort rögzíti a `company_id`-t a sofőr rekordjaira; a törlés maga változatlanul `company_id`-szűrt. **Beszúrás:** minden új menetlevél/dokumentum eleve horgonyoz. Teszt frissítve; 596 Jest zöld.
- **Korlát (nem biztonsági):** fuvar nélküli menetlevél MÁR törölt sofőrtől nem állítható vissza (nincs cég-jel a soron) — a jövőbeli sorok/törlés-előtti horgonyzás lefedi.

### 15. lépés — Előfizetés-lemondás (dezabonare) + publikus újraaktiváló link (2026-06-18) ✅ KÉSZ
Az Admin lemondhatja az előfizetést (türelmi idő a `paid_until`-ig), e-mail értesítő „M-am răzgândit" gombbal. Biztonsági átnézés:
- **Hozzáférés-kapu konzisztencia:** a lemondás NEM állítja azonnal `cancelled`-re a státuszt — azt a `routes/auth.js` login-kapuja (`subscription_status IN ('inactive','cancelled')` VAGY `paid_until < ma`) azonnal tiltaná. Helyette `subscription_cancel_at` jelző; a hozzáférés a meglévő `paid_until`-kapun ér véget. Így a lemondó cég a fizetett ideig használhatja — nincs új, kikerülő hozzáférés-út.
- **cancel/reactivate handlerek:** Admin-only (`pozicio==='Admin'`), `company_id` a session-ből, paraméteres SQL, audit (`subscription.cancel`/`reactivate`). Más cég előfizetését nem érintheti.
- **Publikus újraaktiváló route (`/abonament/reactivare`):** bejelentkezés NÉLKÜL elérhető (az e-mail gombja), **HMAC-SHA256 tokennel** hitelesít (`SESSION_SECRET`), amely a `cid`-hez ÉS a lemondás időpontjához (epoch sec) kötött → újraaktiválás után (cancel_at törlve) a régi link érvénytelen (gyakorlatilag egyszer használatos). **timing-safe** összevetés (`crypto.timingSafeEqual`, hossz-ellenőrzéssel). A művelet jóindulatú (a lemondás visszavonása = az előfizetés aktív marad), nincs adat-kiszivárgás; a `cid` egész, a válasz generikus RO oldal.
- **E-mail:** PLATFORM-értesítő (VallorSoft → cég Adminja) a közös Brevo feladóról megy (mint a trial-e-mailek), NEM a cég saját fiókjáról; `mail_log` (`type='subscription'`). Az interpolált értékek `escHtml`-elve. A scheduler (utolsó-napi emlékeztető + lejárt véglegesítés) paraméteres, best-effort.

### 14. lépés — Vizuális e-mail szerkesztő + cég saját feladó-fiók (2026-06-17) ✅ KÉSZ
Új modul (`handlers/emailBuilder.js`, `/email-builder`, PR #179–#181): a cég vizuálisan szerkesztett e-mail-sablonokat küld KÜLSŐ kontaktoknak (ügyfél/alvállalkozó/egyéb), a **cég saját feladó-fiókjáról** (nem közös címről). Biztonsági átnézés a beépítéskor:
- **Multi-tenant + tulajdon-ellenőrzés:** minden RPC (`ebTemplate*`/`ebContact*`/`ebPairing*`/`ebSend`/`ebSendLog`/`ebSender*`) `company_id`-szűrt + paraméteres SQL; az update/delete/küldés/párosítás `WHERE id=$1 AND company_id=$2`-vel ellenőriz (nincs cross-tenant write). A párosításnál a `contact_ids` a céghez tartozókra szűrve.
- **Feladó-fiók titkok:** az SMTP-jelszó és a cégenkénti Brevo API-kulcs **AES-256-GCM**-mel titkosítva a `company_integrations` `provider='email_sender'` sorban (`lib/crypto`); a kliensbe SOHA nem megy ki — csak `has_pass`/`has_brevo_key` boolean + nem-titkos mezők (host/user/from). A feladó-fiók ÍRÁSA/TÖRLÉSE **csak Admin** (`_adminOnly`), olvasás Admin/Manager.
- **Injekció-védelem:** minden címzett `EMAIL_RE`-validált (cég-kontaktok + extra címek, deduplikálva); a `{{nev}}/{{cegnev}}/{{datum}}` behelyettesítés **HTML-escape-elt** (`applyVars`/`escHtml`) → nincs markup/header-injekció; köteg-korlát **200** címzett/hívás; HTML-méret-korlát 200 KB. A galéria-előnézet sandbox-olt iframe (`sandbox=""`), a srcdoc escape-elt.
- **Küldési csatorna:** `services/email.js` `getCompanyMailer` — SMTP elsőbbség (nodemailer `verify()` a köteg előtt), kapcsolat-hiba esetén cégenkénti Brevo fallback; beállítatlan feladó-fiók → **nem küld** (nincs visszaesés közös címre), figyelmeztet. Minden küldés a `mail_log`-ba naplóz (`type='builder'`, `company_id`-vel). Audit minden íráson/küldésen (`audit.fromReq`, `email_builder.*`).
- **CSP:** egyetlen bővítés — `cdn.jsdelivr.net` a `styleSrc`-hez (GrapesJS CSS); semmi más nem gyengült. A GrapesJS-képek base64/data-URL-ként ágyazódnak (nincs szerver-feltöltés). **Élesben tesztelendő** (a szerkesztő headless környezetben nem renderel).
- **Üzemeltetés (nem biztonsági):** a 30-sablonos deploy a CI `cancel-in-progress` miatt megszakadt → a `17470dd` CI-futás rerun-jával élesítve (lásd CHANGELOG).

### 13. lépés — Kötelező erős jelszó-szabály (2026-06-16) ✅ KÉSZ
Egy Google Jelszóvizsgálat (Password Checkup) értesítés jelezte, hogy a fiókokhoz tartozó jelszavak gyengék/újrahasználtak és külső szivárgási listán szerepelnek (NEM a VallorSoft-szerver/adatbázis kompromittálódott — a Google a jelszó-érték hash-ét veti össze internetes szivárgásokkal). Megerősítés: a jelszavak **bcrypt**-tel tárolódnak (helyes), a probléma a gyenge jelszó-választás volt.
- **Megelőzés:** új közös `lib/passwordPolicy.js` `validatePassword(pw)` — kötelező min. 8 karakter + kisbetű + nagybetű + számjegy + szimbólum. Bekötve mind a 6 jelszó-beállító úton (regisztráció meghívóval/nyilvánosan, jelszó-reset, admin-állítás, saját jelszó-csere, ügyfél-/alvállalkozói portál belépő). A korábbi `length < 6` minimum mindenhol lecserélve.
- **Visszafelé kompatibilitás:** a **belépés (`bcrypt.compare`) változatlan** — a már létező (jelenleg csak developer) fiók régi jelszava működik, nincs kényszerített csere; csak az ÚJ jelszó-beállítás validálódik.
- **Ajánlás (nem kód):** a valódi admin-fiók (`admin@vallorsoft.ro`) jelszavát cserélni egyedi erősre + 2FA (TOTP) bekapcsolása; a `proba@conta.ro`/`manager@proba.hh` teszt-fiókok kivétele/jelszó-cseréje.

### 12. lépés — Teljeskörű átvilágítás: gomb/parancs-bekötés + multi-tenant + hiányosságok (2026-06-16) ✅ KÉSZ
Átfogó audit 4 párhuzamos agenttel (RPC handlerek / REST route-ok + portálok / kliens-bekötés) + valódi-DB tesztek. **Eredmény: a tenant-izoláció erős** — nem találtunk kiaknázható cross-tenant ADAT-olvasást; minden szerepkör (`Admin/Manager/Sofer/Konyvelo`, `clientUser`, `carrierUser`, publikus token) verifikálva. Minden `gas()` RPC-hívás és 207 `onclick` + 48 `fetch` útvonal létező handlerre/route-ra mutat.
- **HIGH — jogosultság-emelés javítva:** `handlers/users.js` `userUpdate` — a Manager egy Sofőrt Admin/Manager szerepre emelhetett (csak cégen belül). Javítás: a Manager már csak `Sofer` pozíciót állíthat.
- **MEDIUM — cross-tenant push injekció javítva:** `services/push.js` `sendPushToEmail` nem szűrt `company_id`-re → a `/api/chat-notify` `toEmails` cégek között is kézbesített push-t. Javítás: a hívók (`routes/push.js` chat-notify, `handlers/handover.js`) átadják a session `company_id`-t, a lekérdezés `AND company_id=$` szerint szűr.
- **LOW — sofőr IDOR (cégen belül) javítva:** `routes/soferApi.js` `doc-download`/`pdf-download` — Sofer szerepnél `email_sofer = saját email` kikötés (Admin/Manager diszpécser-hozzáférés megtartva).
- **LOW — gyenge trial-token javítva:** `routes/trial-select.js`+`services/scheduler.js` HMAC token csonkolt 16 hex (64 bit) volt és duplikálódott → közös `lib/trialToken.js`, teljes HMAC-SHA256 digest.
- **Hardening:** `server.js` production fail-fast `SESSION_SECRET` nélkül. Whole-code review: a többi `process.env.X || '...'` fallback nem-titok (APP_URL/e-mail default), `lib/crypto.js`/`lib/stripe.js` helyesen fail-closed.
- **Hiányosság-rendrakás (nem audit, de ebben a körben):** `comDelete` fizikai törlés → `Anulat` soft-delete + szerver-oldali zárolás; redundáns `invoicing-card.js` törölve (duplikáció); VIES törölve, ANAF strukturált cím; halott kód (devGetLandingTexts, maps-trió, VS_HERE_FEATURES, landing form-listenerek) eltávolítva.

**Integráció-kulcs izoláció (2026-06-16, külön PR) ✅:** átvizsgálva, hogy a cég GPS-/számlázó-integrációja kizárólag a saját cégen belül érhető el. **Eredmény:** a GPS- (CargoTrack) és számlázó- (`billing_integrations`) kulcsok AES-titkosítva, `company_id`-re szűrve olvasódnak, a kliens csak maszkolt/mezőnév-szintű adatot kap, a developer-export ZIP nem tartalmazza őket, és **egyetlen developer-handler sem olvas más cég kulcsát** — KIVÉVE a `generateHereInvoice`, ami a célcég számlázó-kulcsát dekódolta. **Javítva:** a HERE/előfizetési számlát a VallorSoft (developer) SAJÁT `billing_integrations` rekordja állítja ki (session `company_id`), a célcég kulcsához nem nyúl; eladó=vevő számla tiltva. Így már sehol nem fér hozzá a developer vagy másik cég egy cég integrációs kulcsához.

### 11. lépés — Multi-tenant adatszivárgás audit (2026-06-14) ✅ KÉSZ
Átfogó multi-tenant izolációs átvizsgálás (3 agent: handlers / routes / services+lib — mind a ~87 fájl).
- **1 KRITIKUS javítva:** `handlers/documents.js` `orderDocUpload` — a kliens-megadta `orderId`-t ownership-ellenőrzés nélkül szúrta be, így „A" cég dokumentumot fűzhetett „B" cég fuvarához (cross-tenant write). Javítás: INSERT előtt `SELECT 1 FROM orders WHERE id=$1 AND company_id=$2` ellenőrzés; idegen fuvarnál „Comanda nu a fost gasita." Élesben verifikálva (saját→OK, idegen→blokkolva).
- **Defenzív megerősítés:** `services/push.js` `sendPushToRole` JOIN-ja most `AND u.company_id = ps.company_id`-t is köt (a `ps.company_id` eleve szűrt — nulla viselkedés-változás).
- **Verifikált biztonságos minták:** a `routes/` réteg (portál `client_id`-re, alvállalkozó `carrier_id`-re is szűr; developer-export is_dev-gated), a `services/scheduler`/`invoicing`/`email-intake` cégenkénti ciklusai végigvezetik a `company_id`-t, a megosztott cache-ek (geo_cache, geo_country_cache) szándékosan cégfüggetlen publikus tények, a cég-specifikusak (`_cfgCache`, `_posCache`, maps/here usage) `company_id`-re kulcsoltak.
- **Nem kihasználható INFO-tételek:** az e-mail-alapú joinok (push, stamps, fuvarlevelek/documents `email_sofer`→`users`) nem keverhetnek cégeket, mert a `users.email` globálisan UNIQUE (egy e-mail = egy cég). A `documents`/`fuvarlevelek` táblának nincs saját `company_id`-je — a jelenlegi útvonalak helyesen izolálnak az `orders.company_id`/`users.company_id` joinon át; jövőbeli új lekérdezésnél erre figyelni kell.

### 10. lépés — Jogi megfelelőség + Developer adatexport (2026-06-14) ✅ KÉSZ

- **Jogi oldalak (GDPR/T&C):** terms.html / privacy.html / dpa.html / cookies.html / security.html kiegészítve a megadott RO-jogi szövegekkel (GPS-kizárás, e-Factura felelősség, adatmegőrzési idők, 30+60 napos GDPR-válaszidő, 72 órás breach-notifikáció). register.html-be kötelező checkbox pár (Terms + Privacy) — a regisztráció JS-validációval blokkolva elfogadás nélkül. A CLAUDE.md jogi/GDPR szekciója feltöltve (VALLOR TEAM SRL adatok, adatfeldolgozók, jogalapok, megőrzési idők).
- **Developer cég-adatexport ZIP** (`routes/developer-export.js`): GDPR Art. 20 (adathordozhatóság) + szerződésbontási kötelezettség teljesítése. A developer egyetlen kattintással letöltheti az adott cég összes adatát (CSV + bináris dok). Endpoint is_dev gated, multi-tenant szűrés ($1 = cid), jelszó-hash NEM kerül a ZIP-be, 400 MB vészfék. A kötelező GDPR-táblák (users, orders, clients) érintve.

### 9. lépés — Ügyfelek oldal UX/hibajavítás + CI-zöldítés (2026-06-14) ✅ KÉSZ

- **Ügyfél-portál meghívó 500-as hiba** (PR #74) — a `handlers/clientPortal.js` (`clientPortalInvite`/`clientPortalList`) és a `routes/portal.js` (portál-LOGIN + jelszó-BEÁLLÍTÁS) a NEM létező `clients.nev` oszlopra hivatkozott (a tábla név-oszlopa `denumire`). A 42703 hibát a catch-ág „Eroare de server"-ré nyelte. Mindhárom SELECT javítva `denumire`-re; multi-tenant szűrés és paraméteres SQL érintetlen. Plusz: `services/email.js` `sendResetEmail` mostantól boolean-t ad vissza (valódi kiküldés vs. nincs Brevo-konfig) → a meghívó **kecsesen leromlik** (set-password link + `emailed:false`), nem 500-az. Valós Postgres-szel reprodukálva + igazolva.
- **CI-zöldítés** (PR #71, #72) — a per-provider UIT deeplink átállás (8. lépés utáni kör) után: (a) a `dev-integrations` valódi-DB teszt a régi `uit_template` mező helyett a `uit_templates` map + `uit_template_legacy` + `gps_providers` API-ra igazítva — a teszt csak `DATABASE_URL` mellett fut, ezért lokálisan kimaradt, a CI-ben piros volt; (b) a `db/uit-deeplink-per-provider.sql` migráció `DO $$ IF EXISTS … $$` guardot kapott a friss DB-n nem létező `uit_deeplink_template` oszlopra. Verifikáció valós Postgres 16-tal: **24 suite / 108 teszt zöld**.
- **ALACSONY-lista tétel részben lezárva** — az `clients-page.js` mentett-ügyfelek táblája (és az „Ügyfél-portál hozzáférések" legördülője) mostantól téma-érzékeny (sötét módban sötét háttér + világos betű, világos módban fordítva). Ügyfél-választó kereshető legördülővel + `denumire` névvel (PR #69, #73, `f83126e`). A többi kártya-modul (invoice-modal.js, cargotrack-*.js) hardcoded színe továbbra is nyitott.

### 8. lépés — a két nagy refaktor: K09 + K17 (2026-06-11) ✅ KÉSZ

**K09 — fuvar-számlázás átkötve az univerzális számlázó-keretrendszerre:**
- `services/invoicing.js` (`getInvoiceConfig`): **elsőként a `billing_integrations`-t nézi** (aktív univerzális provider: FGO/SmartBill/Oblio/iFactura/Facturis) és csak utána esik vissza a régi FGO-útra (`company_integrations` category='invoicing') — a meglévő FGO-s cégek változatlanul működnek, az új felületen beállított SmartBill/Oblio mostantól **fuvar-számlát is kiállít**.
- Új híd: `toFrameworkInvoice()` (legacy payload → `createInvoice` formátum, fordított adózásnál ÁFA 0 + „Taxare inversă" megjegyzés) és `emitViaProvider()` (egységes eredmény: serie/numar/pdf_link); az `emitInvoice`/`emitStorno` tranzakciós dupla-számla védelme érintetlen.
- Mind az 5 adapter `createInvoice`-a mostantól **külön `serie`/`numar`** mezőt is visszaad (az `invoices` tábla külön oszlopaihoz) — additív bővítés.
- `services/billing/index.js`: minden provider űrlapja **közös opcionális számla-beállítás mezőket** kapott (`serie`, `default_tva`, `currency`) + az FGO-hoz `cod_unic` (a kiállításhoz kötelező).
- `handlers/billingHandlers.js`: **jelszó-megőrző merge** mentésnél/tesztnél — üresen hagyott mező nem törli a tárolt API-kulcsot (eddig egy sorozat-átírás kitörölte volna).
- `routes/invoices.js`: a `/test` az aktív (akár framework-) konfigot teszteli; a `/api/invoices/:id/status` framework-providernél kecses üzenetet ad 502 helyett; a GET jelzi a kliensnek a `framework_active` állapotot — a régi FGO-kártya (`invoicing-card.js`) tájékoztat, ha az univerzális integráció az aktív.
- **Tesztek:** új `tests/unit/invoicing-bridge.test.js` (8 eset: payload-fordítás, fordított adózás, konfig-elsőbbség, alapértékek, legacy-fallback, null-eset, hálózat nélküli FGO-hibaág).

**K17 — admin.js ↔ manager.js duplikáció felszámolva:**
- **19 függvény** (fuvar-szerkesztő modal: openOrderEdit/renderOeLegs/oeAddLeg/saveOrderEdit; aláíró-motor: openSignModal/renderSignPage/buildSignedPdf/initAdminSigCanvas/addSignatureToPage/createDraggableItem/downloadDoc; chatSend; renderFilteredOrders; downloadSelectedOrders; decorateUitIndicators/decorateInvoiceIndicators; loadSettingsPane; mountClientPicker; loadDash) átköltözött a `console-shared.js` végi **„KÖZÖS ADMIN/MANAGER KÓD"** szekcióba — minden javítás mostantól EGY helyen történik.
- Méret: admin.js 902→206 sor, manager.js 851→260 sor (−1287 sor duplikáció; console-shared +707).
- Az egyesítés az admin-verziókra történt (a legfrissebb javításokkal); a chatSend-ben a manager így megkapta a hiányzó `admin_manager` szoba push-értesítés ágat is.
- **Szándékosan duplán maradt** (eltérő jogosultság/viselkedés): loadTab, loadUsers, editUser/saveUser/deleteUser, loadDocList, submitBugReport.
- Ellenőrzés: minden mozgatott függvény pontosan 1× definiált; a 39 hivatkozott DOM-id mindkét HTML-ben megvan; `node --check` mindhárom fájlon; asset-verzió léptetve (`?v=20260611`).
- ✅ **Tesztek: 8 suite / 36 teszt zöld.**

---

### 7. lépés — felhasználói észrevételek (2026-06-10, külön kör) ✅ KÉSZ

Két, képpel jelzett konkrét hiba javítása + automatizált teszt:

- **Meghívó e-mail rossz nevet köszöntött** — a `sendInviteEmail` a cég **igazgatójának** nevével (`igazgato_nev`) köszönt, nem a **meghívott** nevével, pedig az ott van az `invites.nume`-ban. Javítva: `handlers/invites.js` mostantól az `invNume`-t adja át; a megszólítás a meghívottra szól (`services/email.js`). A developer-ági cégalapító meghívó címzettje maga az igazgató, ott az `igazgato_nev` átadása helyes maradt.
- **Meghívó-sablon mobil/PC megjelenés** — a nyers URL-ek link-szövegként csúnyán (markdown-szerűen) renderelődtek a mobil kliensekben. Új, reszponzív sablon: kiemelt „Regisztráció megnyitása" CTA-gomb, a lépéslistából eltűntek a nyers URL-ek, a kód `word-break`-kel nem lóg ki kis kijelzőn, a teljes link külön (másolható) sorban. A HTML-építés kiemelve tiszta `buildInviteHtml()` függvénybe (tesztelhető).
- **CargoTrack auto-rendszámfelismerés** — a párosítónál (`public/cargotrack-pairing.js`) a CargoTrack `plate`/`name` mezőjéből normalizált rendszám-**javaslat** előtöltődik a még nem párosított járműveknél („💡 Felismert javaslat" címke + kiemelt mező), a felhasználó egyetlen **„✓ Mind mentése"** gombbal jóváhagyhatja az összeset, vagy soronként, és szabadon javíthat. A normalizálás (`B 104 VLR → B104VLR`) közös szabály a szerver-oldali `lib/plate.js`-szel.
- **Tesztek:** új `tests/unit/invite-email.test.js` (7 eset: meghívott neve, semleges fallback, cég/szerepkör, kód, CTA + nincs nyers URL-link, reszponzív, XSS-escape) és `tests/unit/plate.test.js` (4 eset: normalizálás). **Összesen: 7 suite / 28 teszt zöld.**

---

A teljes hibalista **6 lépésben (6 commit)** került kijavításra. Állapot:

| Lépés | Tartalom | Státusz |
|-------|----------|---------|
| **1. Kritikus biztonság + stabilitás** | K1, K2, K3 (adatszivárgó végpontok), K5 (pool error-handler + dispatcher try/catch + unhandledRejection), M9 (devStats guard), K22 (login timing-oracle) | ✅ **KÉSZ** |
| **2. Azonosítók + DB-integritás** | K4 (CMD/FUV ütközés), K6 (sorszám-nullázás), M2 (dupla számla), M4 (push-index), M5 (FK ON DELETE), M6 (migráció-szinkron), M7 (GIN index) | ✅ **KÉSZ** |
| **3. Tranzakciók + szolgáltatás-robusztusság** | M1 (tranzakciók), M3 (scheduler-őr), M8 (2FA rate-limit), M10 (méretsapkák), M12 (OCR-út), K06–K08 (Brevo timeout, e-mail escape, intake-hibakezelés) | ✅ **KÉSZ** |
| **4. XSS-mentesítés + PWA-ikonok** | K7 (legacy render-függvények + soferApi HTML escape), M11 (ikonok) | ✅ **KÉSZ** |
| **5. Közepes szerver-javítások** | K01 (diurna időzóna), K02 (HERE-elszámolás), K03–K05 (cégszűrések), K10 (béta-adapterek), K12–K16, K23 | ✅ **KÉSZ** |
| **6. Frontend + maradék** | K11 (GPS-polling), K18 (feature-kulcsok), K19–K21, alacsony prioritású tételek | ✅ **KÉSZ** |

**1. lépésben elvégzett javítások (részletesen):**
- **K1** — `routes/soferApi.js`: a `/api/pdf-download/:id` mostantól bejelentkezést követel és cégre szűr (`email_sofer IN (SELECT email FROM users WHERE company_id=$2)`).
- **K2** — `handlers/documents.js` (`orderDocGet`): cégszűrés az `orders`-re joinolva (a régi sorok NULL `company_id`-ja miatt nem közvetlen oszlopszűréssel).
- **K3** — `handlers/documents.js` (`orderDocSaveSigned`): az UPDATE `FROM orders o ... AND o.company_id=$3` szűréssel fut.
- **K5** — `db.js`: pool-hangolás (`max:20`, timeoutok, keepAlive) + `pool.on('error')` kezelő; `routes/execute.js`: a dispatcher `await` + try/catch-ben hívja a handlereket; `server.js`: `process.on('unhandledRejection')` védőháló.
- **M9** — `handlers/developer.js` (`devStats`): `is_dev` jogosultság-ellenőrzés pótolva.
- **K22** — `routes/auth.js`: nem létező emailnél is fut dummy bcrypt-összehasonlítás (felhasználó-felsorolás időzítésből nem lehetséges).
- ✅ Tesztek: 5 suite / 17 teszt zöld.

**2. lépésben elvégzett javítások (részletesen):**
- **K4** — új `lib/ids.js` (`genDocId`): időbélyeg+random base36 azonosító (pl. `CMD-MQ8JYKJ4ZSE`, ≤20 karakter) a 9000 értékes véletlen helyett. Átírva: `handlers/orders.js` (comCreate), `routes/inbound-orders.js` (approve), `routes/soferApi.js` (fuvarlevel-save).
- **K6** — `routes/soferApi.js`: a `POST /api/document-series` prefix-mentése többé NEM nullázza a `current_seq`-et (duplikált hivatalos bizonylatszám kizárva).
- **M2** — `services/invoicing.js`: `emitInvoice` és `emitStorno` tranzakcióban, a fuvar sorára vett `FOR UPDATE` zárral fut — párhuzamos kérésnél sem készülhet dupla éles számla a szolgáltatónál; plusz DB-szintű részleges unique index.
- **M4–M5–M7** — új `db/audit-hardening.sql` migráció: push `endpoint_hash` duplikátum-takarítás + unique index (az `ON CONFLICT` mostantól tényleg működik), `orders.client_id → ON DELETE SET NULL`, `billing_integrations.company_id → ON DELETE CASCADE`, `companies.subscription_plan_id → ON DELETE SET NULL`, GIN index a `fuvarlevelek.order_ids`-re.
- **M7 (lekérdezés)** — `handlers/orders.js` (`getMySoferOrders`): `jsonb_exists()` → `?` operátor, hogy a GIN indexet ténylegesen használja a Postgres.
- **M6** — `server.js`: indulási **migráció-futtató** `schema_migrations` nyilvántartással — minden `db/*.sql` pontosan egyszer fut le (két menetben a fájlnév-sorrendi függőségek miatt); az élesítési checklist 2. pontja (kézi migráció-futtatás) ezzel automatizálva.
- ✅ Tesztek: 5 suite / 17 teszt zöld; `genDocId` füstteszt OK.

**3. lépésben elvégzett javítások (részletesen):**
- **M1** — tranzakciók (BEGIN/COMMIT/ROLLBACK): `handlers/orders.js` (comCreate: fuvar+láb együtt), `routes/inbound-orders.js` (approve: fuvar+láb+státusz együtt — újrapróbálásos duplikáció kizárva), `handlers/developer.js` (devCompanyDelete: a teljes cég-kaszkád atomikus).
- **M3** — `services/scheduler.js`: átfedés-őr (`running` flag) — futó kör alatt a következő ciklus kimarad, nincs dupla feldolgozás/Gemini-kvóta égetés.
- **M8** — `server.js`: rate-limit a `/api/2fa/verify`, `/api/2fa/setup-verify`, `/api/2fa/settings-verify` végpontokon (15 perc / 10 próba) — TOTP brute-force kizárva.
- **M10** — `server.js`: body-limit 50 MB → 20 MB; `services/email-intake.js`: 15 MB-os melléklet-sapka (fölötte a PDF kimarad, naplózva); `services/order-ai/gemini.js`: 10 MB fölötti PDF nem megy inline a Geminihez (szöveges fallback).
- **M12** — `services/pdf-extract.js`: a soha nem működő Tesseract-PDF ág eltávolítva; a pdf-parse hibája és a szkennelt-PDF eset mostantól naplózódik (AI mód szükségességére figyelmeztet).
- **K06** — `services/email.js`: mindhárom Brevo-hívás 15 mp-es AbortController-timeouttal fut (`fetchT`).
- **K07** — `services/email.js`: minden interpolált felhasználói érték HTML-escape-elve (`escHtml`); a kliens-levél logó-URL-je séma-validált (`https://`/`data:image/`).
- **K08** — `services/email-intake.js`: levél-hiba ≠ DB-hiba — parse-hibánál naplózott kihagyás, DB-hibánál a levél NEM kerül olvasottra (következő körben újrapróbálódik); az olvasott-jelölés hibája is naplózódik (L7).
- ✅ Tesztek: 5 suite / 17 teszt zöld.

**4. lépésben elvégzett javítások (részletesen):**
- **K7 / console-shared.js** — `esc()` végigvezetve: loadBorderLogs, loadDriverUploadedDocs (option value+label), loadExtDrivers, loadInternalDrivers, loadInvites, loadReceivedFuvarlevelek, renderCamions/renderExternDrivers/renderInternDrivers/renderRemorcas (option-ok), renderDocGroups, renderVehicleTable. A belsős sofőrök attribútumba ágyazott JSON-ja (megkerülhető `&quot;`-escape) kiváltva index-alapú cache-re (`window._vsIntDrvCache`).
- **K7 / admin.js + manager.js** — `loadUsers`: a sor-JSON többé nem HTML-attribútumban utazik — `window._vsUsersCache` + `editUserIdx(i)`/`deleteUserIdx(i)`; a megjelenített mezők escape-elve. Az `editUser` függvény változatlan.
- **K7 / sofer.js** — saját `esc()` helper + escape a fuvar-kártyákon (ügyfél, helyek, rendszámok, státusz) és az útvonalpont-sorok value-attribútumain.
- **K7 / developer.html** — a helyi `escHtml` mostantól a `"` és `'` karaktereket is escape-eli; `loadCegek` cégnév-injektálás kiváltva `_cegekCache` + id-alapú hívásokra; a hibajelentések user-mezői és az aktivitás-tábla escape-elve.
- **K7 / routes/soferApi.js** — szerver-oldali `escHtml` helper + a menetlevél-HTML MINDEN szöveges DB-mezője escape-elve (sofőrnév, helyek, megjegyzések, tankolás/vásárlás/útvonalpont-bejegyzések); a séma szerint numerikus oszlopok (km, összegek) nyersen maradtak.
- **M11** — a hivatkozott `icon192.png`/`icon512.png` mostantól valódi 192×192/512×512 PNG (eddig JPEG volt PNG-deklarációval); a használaton kívüli kötőjeles duplikátumok törölve. (Külön commitban: `4/6 (részlet)`.)
- ⚠️ Ismert maradvány (6. lépésre): `developer.html` ~356 — a `viewCompBilling('...')` onclick JS-string kontextusa entity-escape-pel nem védhető; id-alapú kiváltás kell.
- ✅ Tesztek: 5 suite / 17 teszt zöld; minden JS `node --check` OK.

**5. lépésben elvégzett javítások (részletesen):**
- **K01** — `lib/diurna.js`: a napi bontás mostantól Europe/Bucharest naptári napok szerint történik (a korábbi UTC-bontás az éjfél körüli határátlépést rossz naphoz sorolta, ami a napidíj EXTERN/INTERN besorolását torzította). Füstteszttel igazolva, a meglévő tesztek zöldek.
- **K02** — `routes/firebase.js`: a térkép-betöltésenkénti raster_tile becslés env-ből hangolható (`HERE_TILE_EST_PER_LOAD`, alap 20), kommentben dokumentálva, hogy ez BECSLÉS és számlázási tétel — a pontos mérés a kliens-oldali közvetlen HERE-letöltés miatt szerverről nem lehetséges.
- **K03** — `handlers/users.js`: a `userUpdate` UPDATE-je és a `userDelete` DELETE-je mostantól maga is `company_id`-re szűr (nem csak az elő-ellenőrzés); `handlers/fleet.js` (`extDriverUpdate`): cégszűrés az UPDATE-en (tényleges cross-tenant rés zárva).
- **K04** — `handlers/users.js`: az „utolsó Admin” védelem cégenként számol (két helyen).
- **K05** — `handlers/invites.js` (`invRevoke`): cégszűrés az elő-ellenőrzésen és az UPDATE-en.
- **K10** — `ifactura-adapter.js` / `facturis-adapter.js`: a testConnection hálózati hibánál `unverified:true` flaget és ⚠️ BÉTA figyelmeztetést ad a hamis zöld pipa helyett.
- **K12** — `handlers/orders.js` (`comList`): a leg-aggregálás LATERAL-lá alakítva (a teljes `order_legs` tábla aggregálása helyett fuvaronként, indexszel) + `LIMIT 500` mindkét ágon.
- **K13** — `routes/soferApi.js` (`/api/diurna-stats`): N+1 megszüntetve — egyetlen lekérdezés `ANY($1)`-gyel, 90 napos ablakkal, JS-csoportosítással.
- **K14** — `handlers/documents.js`: LIMIT 200 a sofőr-ági listákon (menetlevelek, dokumentumok, határnapló).
- **K15** — `routes/clients.js`, `routes/uit.js`, `routes/client-mail.js`, `routes/inbound-orders.js`: a nyers `e.message` válaszok generikus „Szerver hiba” üzenetre cserélve + szerver-oldali log; a szándékosan felszínre hozott üzleti hibák (ANAF/VIES/Brevo/UIT-szolgáltatói üzenetek) érintetlenek.
- **K16** — `public/admin.js` (`openOrderEdit`): a duplikált `getOrderById` hívás megszüntetve (a manager.js-ben nem volt); BÓNUSZ: a modal sofőr/jármű-dropdownjai escape-elve mindkét fájlban (a 4. lépésből kimaradt XSS-sink).
- **K23** — `handlers/developer.js` (`devCompanyUpdate`): `parseInt` NaN-védelemmel (`intOrNull`).
- ✅ Tesztek: 5 suite / 17 teszt zöld.

**6. lépésben elvégzett javítások (részletesen):**
- **K11** — `handlers/dashboard.js`: 30 mp-es cégenkénti memória-cache a GPS-pozíciókra + azonos `object_id`-k összevonása; `console-shared.js`: a kliens-polling 30 → 60 mp. Több nyitott dashboard sem sokszorozza az upstream CargoTrack-hívásokat.
- **K18** — `feature-catalog.js`: a `billing` (csak Manager) és `integrations` (csak Admin) kulcsok címkéje és kommentje egyértelműsítve — a developer látja, melyik kapcsoló melyik felületre hat.
- **K19** — `console-shared.js` (`loadExtDrivers/loadInternalDrivers/loadInvites/loadVehicles`) + `admin.js`/`manager.js` (`loadUsers`): `.catch` ág toast-tal — hálózati hiba többé nem néma.
- **K20** — `console-shared.js` (`startRoomListListener`): a korábbi Firebase listener leválasztása újra-inicializálásnál (listener-halmozódás megszüntetve).
- **K21** — mind a 8 HTML: a helyi JS/CSS hivatkozások `?v=20260610` verzió-paramétert kaptak (46 hivatkozás) — deploy után elavult asset nem ragad be. (Deploykor a verziót léptetni kell.)
- **XSS-maradvány** — `developer.html` (`viewCompBilling`): a számlázó-név többé nem onclick JS-stringben utazik — index-alapú cache.
- **Alacsony prioritású tételek:** `lang="hu"` minden oldalon; `user-scalable=no` eltávolítva (WCAG 1.4.4); halott `fetchJsonSafe` és a `loadOrders` elérhetetlen blokkja törölve; `services/clients.js` mindig-igaz feltétel egyszerűsítve; Gemini API-kulcs query string helyett `x-goog-api-key` headerben; FGO timeout-üzenet a konstansból; `push-client.js` debug-logok `VS_PUSH_DEBUG` kapcsoló mögött; `db/audit-hardening-2.sql` (redundáns `idx_users_email` törlése).
- ✅ Tesztek: 5 suite / 17 teszt zöld.

---

### 🔭 Szándékosan NEM ebben a körben javított tételek (külön feladatok)

| Tétel | Miért külön |
|-------|-------------|
| ~~**K09**~~ — fuvar-számlázás átkötése a `services/billing/` keretrendszerre | ✅ **ELKÉSZÜLT a 8. lépésben** (lásd a napló tetejét). Éles SmartBill/Oblio fiókkal való első kiállítás előtt teszt-környezeti próba ajánlott. |
| ~~**K17**~~ — admin.js ↔ manager.js duplikáció kiemelése | ✅ **ELKÉSZÜLT a 8. lépésben** — 19 közös függvény a console-shared.js-ben; élesítés után kézi átkattintás ajánlott mindkét konzolon (fuvar-szerkesztés, aláírás, chat, letöltés). |
| `alert()/confirm()` → `toast()` csere (inbound-orders.js, invoice-modal.js) | UX-polír, viselkedés-változással; külön kör. |
| Kártya-modulok hardcoded világos színpalettája (dark módban is fehér modálok) | Vizuális redesign-döntés — az `email-intake-card.js`/`billing-card.js` a követendő minta. |
| bcrypt cost 10 → 12 | Login-CPU növekedéssel jár; 300 felhasználónál a 10 még elfogadható. |
| `authRegister` a `requireLogin` mögött (publikus regisztráció nem működhet) | Termék-döntés kell: szándékos-e (csak meghívóval regisztrálás), vagy hiba. |
| Blob-tárolás kihelyezése (base64 a DB-ben) + `compression()` middleware | Infrastruktúra-változás; a 20 MB-os limit egyelőre kordában tartja. |
| `here_usage_log`/`bug_reports`/`border_crossings` éves archiválás | 300 felhasználónál évekig nem kritikus; ütemezett feladatként érdemes. |
| **Stripe éles bekötés** | Utolsó lépés — a Stripe-váz (lib/stripe.js, handlers/stripe.js, routes/stripe-webhook.js, subscription_plans tábla) kész. Éles indításhoz kell: (1) Stripe account + termékek létrehozása a dashboardon (pl. „VallorSoft Basic — 49 EUR/hó"), (2) `STRIPE_SECRET_KEY=sk_live_...` + `STRIPE_WEBHOOK_SECRET=whsec_...` a .env-be, (3) a `price_xxx` azonosítók beírása a `subscription_plans` táblába. Addig a developer manuálisan kezeli a csomagokat. Csak akkor kell, ha önkiszolgáló regisztrációt / automatikus számlázást akarunk indítani. |
| **SAF-T D406 XML direkt generálás** | Jövőbeli javaslat — a jelenlegi folyamat (VallorSoft → SAGA/WinMentor CSV → könyvelő → könyvelőprogram generálja a D406-ot) megfelel a piacnak és a kötelezettségnek. Direkt D406-generálás csak akkor lenne indokolt, ha könyvelő nélküli önkiszolgáló módot akarunk, vagy ha a SmartBill/Oblio-integráció nem fedezi ezt az utat (ami jelenleg nem igaz). Hasonló szállítmányozási szoftverek (Cargolog, Freightsoft) szintén a könyvelőre hárítják; dedikált könyvelőprogramok (SAGA, WinMentor, Ciel) végzik a D406 beküldést. |
| **GPS→ANAF élő e-Transport-transzmisszió** | NEM feladatunk és NEM is akarjuk — a VallorSoft nem küld közvetlenül semmit az ANAF-nak. Minden ANAF-kommunikáció (e-Factura SPV-beküldés) a számlázó-providereken (FGO/SmartBill/Oblio stb.) keresztül történik. Az UIT-kódot sem mi generáljuk — a sofőr/cég a CargoTrack deep-linken intézi. Az ANAF GPS-transzmissziós API egyébként sem stabil/nyilvános. Ezt a tételt törölni lehet a teendőlistáról. |

---

## Vezetői összefoglaló

A rendszer architektúrája (RPC dispatcher + REST, multi-tenant szűrés, titkosított integrációs kulcsok, dizájn-rendszer) **alapvetően jó és 300 felhasználóra méretezhető**. Az indulást azonban **3 kategória blokkolja**:

1. **Adatszivárgás más cégek felé** — egy védelem nélküli menetlevél-letöltő végpont + két dokumentum-IDOR (K1–K3).
2. **Garantált működési hibák növekvő adatmennyiségnél** — a `CMD-xxxx`/`FUV-xxxx` azonosítók csak 9000 lehetséges értékből sorsolódnak (ütközés ~100+ rekordnál), a pg Pool hibakezelő nélkül a teljes szervert leállíthatja, a sorszám-prefix mentése nullázza a hivatalos menetlevél-számlálót (K4–K6).
3. **Tárolt XSS** — a sofőr által megadott név/adat a legacy admin-render függvényeken keresztül szkriptként fut le az Admin munkamenetében (K7).

Ami **nem igényel munkát**: SQL-paraméterezés, titkosítás, session-kezelés, jelszó-reset, indexelés, sorszámozó upsert, a frontend újabb kártya-moduljai, GPS/push/AI szolgáltatások hibatűrése. Részletes lista a dokumentum végén.

---

## 🔴 KRITIKUS — éles indulás előtt kötelező

### K1. Menetlevél-letöltés hitelesítés és cégszűrés nélkül
`routes/soferApi.js:212` — a `GET /api/pdf-download/:id` végponton **nincs `requireLogin` és nincs `company_id` szűrés**:
```js
router.get('/api/pdf-download/:id', async (req, res) => {
  const r = await pool.query('SELECT * FROM fuvarlevelek WHERE id = $1', [req.params.id]);
```
Az azonosító `FUV-1000…FUV-9999` (9000 lehetséges érték, `soferApi.js:86`), tehát **bárki az internetről, bejelentkezés nélkül végigpörgetheti és letöltheti az összes cég összes menetlevelét** (sofőrnevek, útvonalak, rendszámok, tankolások, határátlépések).
**Javítás:** `requireLogin` + cégszűrés (join a `users`-re `email_sofer` alapján, `company_id` ellenőrzéssel) — a szomszédos `/api/doc-download/:id` már jól csinálja. Hosszabb távon kitalálhatatlan azonosító (`crypto.randomUUID()`).

### K2. `orderDocGet` — más cég dokumentumának olvasása (IDOR)
`handlers/documents.js:90-104` — csak bejelentkezést ellenőriz, `company_id`-t nem:
```js
SELECT file_name, original_base64, signed_base64 FROM order_documents WHERE id = $1
```
Bármely bejelentkezett user (akár más cég sofőrje) a sorfolytonos egész `docId` végigpörgetésével letöltheti az összes fuvar-dokumentumot (CMR-ek, megrendelő PDF-ek).
**Javítás:** join az `orders`-re és `o.company_id = req.session.user.company_id` szűrés (ahogy az `orderDocList` már teszi).

### K3. `orderDocSaveSigned` — más cég dokumentumának felülírása (IDOR)
`handlers/documents.js:111-123` — `UPDATE order_documents SET signed_base64=$1 ... WHERE id=$2`, cégszűrés nélkül. Egy másik cég Admin/Manager-e felülírhatja bármely cég aláírt dokumentumát.
**Javítás:** `AND company_id = $3` (az oszlop létezik az `order_documents`-en), vagy join az `orders`-en.

### K4. 4-jegyű véletlen elsődleges kulcsok — ütközés garantált
- `handlers/orders.js:137` és `routes/inbound-orders.js` (approve): `id = "CMD-" + Math.floor(1000 + Math.random()*9000)`
- `routes/soferApi.js:86`: `"FUV-" + Math.floor(1000 + Math.random()*9000)`

Mindkettő **globális PRIMARY KEY az összes cégen át**, mindössze 9000 lehetséges értékkel, ütközés-kezelés nélkül. Születésnap-paradoxon: **~112 rekordnál már 50% az ütközés esélye** — 300 felhasználónál ez heteken belül „Szerver hiba" üzenetekkel elhasaló fuvar-/menetlevél-mentést jelent. Ez nem elméleti kockázat, hanem garantált meghibásodás.
**Javítás:** szekvenciából képzett azonosító (`CMD-` + `nextval`, a `document_series` minta újrahasznosítható), vagy nagy entrópiájú random + `23505` hibakód esetén újragenerálás ciklusban.

### K5. pg Pool hibakezelő és hangolás nélkül — teljes szerverleállás kockázata
`db.js:7-9` — `new Pool({ connectionString })`, semmi más. **Sehol nincs `pool.on('error')`** a repóban. Felhős Postgresnél (Neon/Render) az idle kapcsolatokat a szolgáltató eldobja; egy kezeletlen `error` esemény az idle kliensen **leállítja a Node folyamatot**. Ehhez kapcsolódik: nincs `process.on('unhandledRejection')` sem a `server.js`-ben, és a `routes/execute.js:26-32` dispatcher try/catch nélkül hívja a handlereket.
**Javítás:**
```js
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 20, idleTimeoutMillis: 30000, connectionTimeoutMillis: 10000, keepAlive: true,
});
pool.on('error', (err) => console.error('PG pool idle kliens hiba:', err.message));
```
Plusz a dispatcherben: `try { await handler(req,res,args); } catch(e){ ... }`, és `process.on('unhandledRejection', ...)` a `server.js`-ben. Élesben a pooler-es (pgbouncer) connection stringet használd.

### K6. Sorszám-prefix mentése nullázza a menetlevél-számlálót
`routes/soferApi.js:65` — a `POST /api/document-series`:
```sql
ON CONFLICT (company_id,doc_type,year) DO UPDATE SET prefix=$3, current_seq=0
```
A prefix bármilyen újramentése **visszaállítja a sorszámot 0-ra**, így a következő menetlevél **már kiadott hivatalos sorszámot kap újra** (duplikált bizonylatszám). A `/next` és a `fuvarlevel-save` atomikus növelése egyébként helyes — ez az egy végpont rontja el.
**Javítás:** `DO UPDATE SET prefix=$3, updated_at=NOW()` — a `current_seq`-et ne írja; vagy csak akkor nullázzon, ha tényleg új évet nyit.

### K7. Tárolt XSS a legacy render-függvényekben + a menetlevél-HTML-ben
Az `esc()`/`escHtml()` helper létezik (`console-shared.js:313`), az újabb modulok használják is — de a régi render-kód tucatnyi helyen nyers `innerHTML`-be fűzi a felhasználói adatot. **Egy sofőr a saját nevébe írt `<img src=x onerror=...>` payloaddal JS-t futtat az Admin munkamenetében** (teljes RPC-hozzáférés). Érintett helyek:
- `console-shared.js:437` (külsős sofőrök), `:449-460` (belsős sofőrök), `:467-477` (meghívók), `:518-526` (beérkezett menetlevelek), `:841` (járműtábla), `:785/831/833/835` (`<option>`-ok rendszámból/névből), `:403` (határnapló), `:810-823` (dokumentum-csoportok)
- `admin.js:108-109` (`loadUsers` — ráadásul `onclick='editUser(${JSON.stringify(u)})'`: a teljes sor-JSON HTML-attribútumban, egy aposztróf a névben eltöri/injektál)
- `sofer.js:251-260, 277-280, 819-843` (fuvar-kártyák)
- `developer.html:538-566` (`loadCegek` — csak az aposztrófot escape-eli), `:691-693` (hibajelentő user-mezők nyersen)
- **Szerver-oldalon:** `routes/soferApi.js:271-343` — a menetlevél-HTML (`${f.nume_sofer}`, `${f.alte_mentiuni}`, `${a.loc}` stb.) escape nélkül; a CSP `scriptSrc 'unsafe-inline'` miatt nem véd. K1-gyel kombinálva nyilvánosan elérhető tárolt XSS.

**Javítás:** minden szerverről jövő string menjen át az `esc()`-en; az `editUser`-nél ne attribútumba ágyazott JSON, hanem index/email átadása egy JS-tömbből; a soferApi HTML-sablonjában szerver-oldali escape-elő helper.

---

## 🟠 MAGAS — az első hetekben javítandó

### M1. Nincsenek tranzakciók a többlépéses írásoknál
A repó 251 query-hívása közt **egyetlen BEGIN/COMMIT sincs**. Konkrét veszélyhelyek:
- `handlers/orders.js:160-192` (`comCreate`): order-insert + leg-insert két külön hívás → láb nélküli fuvar maradhat.
- `routes/inbound-orders.js:161-177` (approve): 3 lépés tranzakció nélkül → hiba esetén létrejött fuvar, de „feldolgozatlan" inbound → **újrapróbálásnál duplikált fuvar**.
- `handlers/developer.js:90-107` (`devCompanyDelete`): ~10 egymás utáni DELETE → félbeszakadva árva sorok.

**Javítás:** `pool.connect()` + `BEGIN/COMMIT/ROLLBACK` ezeknél.

### M2. Dupla éles számla — versenyhelyzet a kibocsátásnál
`services/invoicing.js:75-85` (és `emitStorno` ~146-153): SELECT-majd-INSERT zár nélkül — két párhuzamos kérés mindkettő átmegy az „existing" ellenőrzésen és **két valódi számla készül a szolgáltatónál**.
**Javítás:** részleges unique index: `CREATE UNIQUE INDEX ... ON invoices(company_id, order_id) WHERE status='issued'` + `23505` elkapása; vagy `SELECT ... FOR UPDATE` tranzakcióban.

### M3. Scheduler-átfedés — dupla feldolgozás, Gemini-kvóta égetés
`services/scheduler.js:46-47` — a `setInterval(tick, 2*60*1000)` akkor is elsül, ha az előző `tick()` (PDF + OCR + 6-modelles Gemini-lánc, akár sok perc) még fut. Átfedő körök ugyanazt a mailboxot olvassák, ugyanazokat a leveleket dolgozzák fel kétszer (a DB-unique a duplikált sort védi ki, a duplikált munkát/kvótát nem).
**Javítás:** `let running=false` őr (futó tick alatt skip), vagy `setInterval` helyett önmagát újraütemező `setTimeout` a tick végén.

### M4. Push-feliratkozás: nem létező unique indexre hivatkozó ON CONFLICT
`routes/push.js:38` — `ON CONFLICT (endpoint_hash)`, de **sehol nem jön létre unique index** az `endpoint_hash`-en (a schema.sql:415 csak oszlopot ad hozzá). A fő ág így **mindig** 42P10-zel elszáll és minden feliratkozás a catch-ági DELETE+INSERT-en megy.
**Javítás:** `CREATE UNIQUE INDEX IF NOT EXISTS uq_push_subs_endpoint ON push_subscriptions(endpoint_hash);` (+ megfontolandó a teljes-JSONB-s `UNIQUE(email, subscription)` elhagyása).

### M5. FK-k ON DELETE nélkül — törlések futásidőben elszállnak
- `db/orders-client-link.sql:5` — `orders.client_id REFERENCES clients(id)`: az ügyfél törlése (`routes/clients.js:75-77`) FK-hibával elszáll, amint bármely fuvar hivatkozik rá. → `ON DELETE SET NULL`.
- `db/billing-integrations.sql:7` — `billing_integrations.company_id`: a `devCompanyDelete` elakad minden cégen, amely valaha számlázót konfigurált. → `ON DELETE CASCADE`. (Ugyanez átnézendő a `companies.subscription_plan_id`-nál.)

### M6. schema.sql elcsúszott a migrációktól — friss telepítés működésképtelen
A `schema.sql`-ből hiányzik minden újabb migráció tartalma: `billing_integrations`, `subscription_plans`, `here_feature_flags`, `here_usage_log`, `company_features`, `users.blocked`, `orders.finalized_at`, `orders.client_id`, a 11 jármű-routing-oszlop. Konkrétan: a login (`routes/auth.js:97`) a `blocked` oszlopot SELECT-eli — csak schema.sql-ből épített DB-n **senki nem tud belépni**.
**Javítás:** vagy minden `db/*.sql` befésülése a schema.sql-be, vagy az indulási guard (server.js:160-168 mintájára) futtassa le az összes idempotens migrációt.

### M7. `getMySoferOrders` — táblaméretű lateral scan a sofőr-kezdőképernyőn
`handlers/orders.js:114-118` — a `jsonb_exists(f.order_ids, o.id)` lateral minden fuvar-sorhoz **teljes `fuvarlevelek` seq-scant** futtat, az összes cégen át. Pár ezer menetlevélnél meredeken lassul — és ez a leggyakrabban hívott sofőr-nézet.
**Javítás:** `CREATE INDEX IF NOT EXISTS idx_fuvarlevelek_order_ids ON fuvarlevelek USING gin (order_ids);`

### M8. 2FA-ellenőrzésen nincs rate-limit — TOTP brute force
`routes/auth.js:303` — helyes jelszó után a `/api/2fa/verify` korlátlan próbálkozást enged (`window:2` ≈ 5 érvényes kód/próba, 6 jegyű tér).
**Javítás:** rate-limiter a `/api/2fa/verify` és `/api/2fa/setup-verify` végpontokra + N hiba után a pending-session zárolása.

### M9. `devStats` — hiányzó developer-jogosultság
`handlers/developer.js:305-318` — egyedüliként nem ellenőrzi az `is_dev` flaget; bármely bejelentkezett user lekérheti a globális cég/user/fuvar-statisztikát. **Javítás:** `is_dev` guard, mint a többi `dev*` handlernél.

### M10. Korlátlan feltöltési méret — memória/tárhely DoS
`server.js:102-103` — `express.json({limit:'50mb'})`, és a base64-feltöltő utak (`doc-upload`, `orderDocUpload`, `stampSave`, e-mail mellékletek) mezőnkénti sapka nélkül. Pár párhuzamos 50 MB-os kérés kifektetheti az 512 MB-os Render-példányt; a Gemini-be inline küldött PDF 20 MB felett garantált 400-as.
**Javítás:** globális limit ~15-20 MB-ra, mezőnkénti base64-sapka (a branding-logó ~4 MB-os mintája jó), mellékletméret-szűrés az intake-ben (10-15 MB), `compression()` middleware hozzáadása.

### M11. PWA-ikonok: rossz formátum és méret — telepítés/push-ikon törött
A `manifest.json` és minden hivatkozás az `/icon192.png`, `/icon512.png` fájlokra mutat — ezek azonban **JPEG-ek** (196×196 és 532×532), miközben a manifest `image/png` 192/512-t deklarál. A valódi, jó méretű PNG-k (`icon-192.png`, `icon-512.png`) **használaton kívül** állnak.
**Javítás:** a manifest + kód átirányítása a kötőjeles, valódi PNG-kre, a JPEG-duplikátumok törlése.

### M12. Tesseract OCR PDF-bufferre hívva — halott kód
`services/pdf-extract.js:21` — `tesseract.recognize(pdfBuffer, ...)`: a tesseract.js **nem tud PDF-et olvasni**, a hiba pedig `catch(_){}`-ben némán elnyelődik → a szkennelt PDF-ek AI-mentes feldolgozása csendben üres szöveget ad.
**Javítás:** PDF→kép renderelés előtte (pdfjs-dist), vagy a tesseract-út kivezetése azzal, hogy szkennelt PDF-hez AI-mód kell; a hibát mindenképp logolni.

---

## 🟡 KÖZEPES — tervezett javítás (1-2 hónapon belül)

| # | Hely | Probléma | Javítás |
|---|------|----------|---------|
| K01 | `lib/diurna.js:16-17` | Időzóna-hiba: UTC-s napi bontás — RO-ban (UTC+2/3) éjfél körüli határátlépés rossz naphoz kerül, ami az EXTERN/INTERN (≥12h) besorolást, azaz a **napidíjat** torzítja | Explicit Europe/Bucharest időzónás bontás + teszt |
| K02 | `routes/firebase.js:33` | Minden `/api/here-config` hívás fix **20 raster_tile tranzakciót** naplóz becslésként — ebből **valós EUR-számla** készül | Tényleges tile-darabszám mérése vagy konzervatívabb/átlátható elszámolás |
| K03 | `handlers/users.js:140,199` + `handlers/fleet.js:288` | `userUpdate`/`userDelete` WHERE-je csak email (cégszűrés csak elő-ellenőrzésben); `extDriverUpdate` UPDATE-je **cégszűrés nélkül** (ez utóbbi tényleges cross-tenant írás) | `AND company_id=$n` magára az UPDATE/DELETE-re |
| K04 | `handlers/users.js:118,191` | „Utolsó admin" védelem globálisan számol, nem cégenként | `AND company_id=$1` a COUNT-ba |
| K05 | `handlers/invites.js:100-103` | `invRevoke` cégszűrés nélkül vonja vissza a kódot | `AND company_id=$2` |
| K06 | `services/email.js:53,108,163` | Brevo-hívásokon nincs timeout — beragadt kapcsolat beragadt user-kérést jelent | `fetchT` minta a `services/billing/http.js`-ből (15s) |
| K07 | `services/email.js:23-46,117-137` | HTML-injektálás a kimenő e-mailekbe (cégnév/usernév/logoUrl escape nélkül) — phishing-vektor | HTML-escape minden interpolált értékre |
| K08 | `services/email-intake.js:139-142` | Hibás levél némán `Seen`-re jelölve és **elveszik** (DB-hiba esetén is) | Log + csak sikeres INSERT után Seen, vagy `status='error'` sor |
| K09 | `services/invoicing.js` + `services/billing/` | Két párhuzamos számlázó-rendszer: a fuvar-számlázás ma is a legacy FGO-úton megy; aki SmartBill-t állít be az új felületen, **nem tud fuvart számlázni** | Fuvar-számlázás átkötése a `services/billing/`-re, utána a legacy kivezetése |
| K10 | `services/billing/ifactura-adapter.js:27-31`, `facturis-adapter.js:34-36` | A testConnection hálózati hibánál is `ok:true`-t ad; a végpontok bevallottan találgatottak | Béta-jelölés + valódi API-séma ellenőrzés go-live előtt |
| K11 | `console-shared.js:1188` + `handlers/dashboard.js:164-166` | 30 mp-es GPS-polling dashboardonként, járművenként 1-1 upstream CargoTrack-hívással — 300 usernél rate-limit kockázat | 60-90s intervallum + szerver-oldali ~30s cache + object_id dedup |
| K12 | `handlers/orders.js:43-67` (`comList`) | Nincs LIMIT (a cég összes valaha volt fuvara) + a leg-aggregáló al-lekérdezés a teljes `order_legs`-et járja | LIMIT/lapozás + `LEFT JOIN LATERAL ... WHERE order_id=o.id` |
| K13 | `routes/soferApi.js:40-44` | N+1 a `/api/diurna-stats`-ban: sofőrönként egy teljes-történetes lekérdezés | Egy lekérdezés `ANY($1)` + 90 napos szűrés, JS-csoportosítás |
| K14 | `handlers/documents.js:153-158` és sofőr-listák | Sofőr-ági listákon nincs LIMIT | LIMIT + lapozás |
| K15 | `routes/clients.js`, `routes/uit.js`, stb. | Nyers `e.message` megy a kliensnek (belső részletek szivárgása), inkonzisztens a „Szerver hiba" mintával | Generikus üzenet + szerver-oldali log |
| K16 | `admin.js:741-749` (+manager) | `openOrderEdit` kétszer kéri le ugyanazt a fuvart, az első eredmény eldobva | A már lekért eredmény használata |
| K17 | `admin.js` ↔ `manager.js` | ~600 sor bájtra azonos duplikáció (order-szerkesztő modal, chat, aláírás, UIT/számla-dekoráció) — minden javítást kétszer kell elvégezni | A közös kód átemelése a `console-shared.js`-be |
| K18 | `public/feature-catalog.js:20-21` | A `billing` kulcs csak a manageren, az `integrations` csak az adminon létezik tabként — a developer-kapcsolók fele-fele hatástalan a másik szerepkörön | Kulcsok összehangolása / dokumentálása |
| K19 | `console-shared.js:735` és listabetöltők | `loadUsers/loadVehicles/loadInvites/loadExtDrivers` hibaág nélkül — hálózati hibánál néma, beragadt táblázat | catch + toast/üres-állapot |
| K20 | `console-shared.js:1043` | Firebase room-list listener (`ref.on('value')`) soha nincs leválasztva — hosszú munkamenetnél halmozódik | `off()` tárolása és hívása |
| K21 | statikus assetek | Nincs verziózás (`?v=hash`) a script-hivatkozásokon — deploy után a felhasználók elavult JS-t futtathatnak (a projekt „hard refresh"-re épít, a végfelhasználó nem fogja) | Build-hash query string a script tagekre |
| K22 | `routes/auth.js:101-110` | Login timing-oracle: nem létező email azonnal visszatér (felhasználó-felsorolás) | Dummy-hash összehasonlítás hiányzó usernél |
| K23 | `handlers/developer.js:39-40` | `parseInt` radix és véges-ellenőrzés nélkül → `NaN` a DB felé | A `fleet.js` `_intOrNull` helperének újrahasznosítása |

---

## 🟢 ALACSONY — kényelmi/hosszútávú

- **bcrypt cost 10** → idővel 12 (`routes/auth.js:74`, `handlers/auth.js:66`).
- **`authRegister` a `requireLogin` mögött** (`routes/execute.js:26`) — a publikus regisztráció így nem működhet; tisztázandó, szándékos-e.
- **Gemini API-kulcs query stringben** (`services/order-ai/gemini.js:66`) → `x-goog-api-key` header.
- **Halott kód:** `fetchJsonSafe` (`routePlannerHandlers.js:71-80`), `console-shared.js:498` utáni elérhetetlen blokk, `services/clients.js:57` mindig-igaz feltétel (`'RO'.startsWith('RO')` — valószínűleg `cui.startsWith('RO')` volt a szándék).
- **Duplikált helperek:** `monthLabelHu`/`round2` (herePool.js ↔ billingHandlers.js), `objectIdForRendszam` (3 helyen), order+leg INSERT blokk (orders.js ↔ inbound-orders.js).
- **Növekedés-higiénia:** `here_usage_log` (autocomplete-onként 1 sor), `bug_reports`, `border_crossings`, `client_emails` korlátlanul nőnek — éves archiválás/összegzés elég.
- **Redundáns index:** `idx_users_email` duplikálja a UNIQUE-ot — törölhető.
- **`fuvarlevelek`-en nincs `company_id`** — email-joinon át megy a cégszűrés; email-váltásnál törik. Oszlop + backfill megfontolandó.
- **Frontend apróságok:** hiányzó `lang="hu"` (a route-tervezőn kívül mindenhol), `user-scalable=no` (WCAG-ellenes), hardcoded színek a kártya-modulok saját `<style>`-jaiban (dark módban is fehér modálok — `invoice-modal.js`, `cargotrack-*.js` stb.; az `email-intake-card.js` és `billing-card.js` a jó minta; a `clients-page.js` ügyfél-tábla **2026-06-14-én témafüggővé téve**), `alert()/confirm()` a `toast()` helyett (`inbound-orders.js`, `invoice-modal.js`), 9 db `console.log` a `push-client.js`-ben, a developer-oldal saját gyengébb `escHtml`-je (nem escape-eli a `"`-t).
- **FGO timeout-üzenet** 15 mp-et mond, a konstans 20s (`services/fgo.js:11,39`).
- **Oblio token-cache** hiánya (műveletenként új OAuth-token) — volumen-növekedésnél érdemes.
- **render.yaml:** nincs explicit `plan` — Starter (512 MB) az alapértelmezés; OCR + nagy bodyk mellett memóriafigyelés kell, vagy az OCR kivétele a kérés-útvonalból.

---

## ✅ Amihez NEM kell hozzányúlni

Ezek a részek átvizsgálva **rendben vannak, 300 felhasználóra elegendőek** — fölösleges (és kockázatos) lenne piszkálni őket:

**Biztonsági alapok**
- **SQL-paraméterezés** — mindenhol `$n` paraméterek, a dinamikus UPDATE-ek fix allowlistből építik az oszloplistát. SQL injection sehol.
- **`lib/crypto.js`** — AES-256-GCM helyesen: üzenetenként random 12 bájtos IV, auth tag ellenőrzés, 32 bájtos kulcs kikényszerítve.
- **Session/cookie** — `httpOnly`, `sameSite:lax`, `secure` élesben, szerver-oldali store (connect-pg-simple, auto-prune + expire index), `trust proxy`, 7 napos maxAge.
- **Jelszó-reset** — 32 bájtos random token, 1 órás lejárat, enumeráció-mentes válasz, token törlés használatkor.
- **Titkok kezelése** — semmilyen API-kulcs nincs kliens-kódban; HERE/Firebase/GPS/számlázó kulcsok hitelesített proxykon át, titkosítva tárolva, maszkolva visszaadva, FGO-kulcs megőrzése újramentéskor.
- **Helmet/CSP, HSTS, rate-limit** a loginon és a forgot-passwordön.
- **Multi-tenant szűrés a handlerek nagy többségében** — orders, vehicles (egy kivétellel), clients, invoices, uit, inbound-orders, client-mail, cargotrack, dashboard, route-planner mind a session-ből vett `company_id`-vel szűr.

**Adatbázis és skálázás**
- **`document_series` sorszámozás** — az atomikus `INSERT ... ON CONFLICT DO UPDATE current_seq+1 RETURNING` párhuzamosság-biztos (csak a K6-os prefix-setter rontja el).
- **Indexek** — a cégszűrős lekérdezési minták (orders, users, vehicles, clients, invites, order_legs, order_documents, inbound_orders, order_uit_codes, invoices, here_usage_log, push_subscriptions) mind indexeltek és illeszkednek a tényleges lekérdezésekhez.
- **Listavégpontok többsége korlátozott** (50–200-as LIMIT-ek).
- **Session-store karbantartás** automatikus.

**Szerver-oldali modulok**
- `middleware/auth.js` / `pageGuard.js`, `handlers/hereFeatureHandlers.js` (példaszerű validáció), `routes/cargotrack.js`, `routes/clients.js` (a hibaüzenet-szivárgáson kívül), a `handlers/fleet.js` `_intOrNull/_numOrNull/_enumOrNull` helperei (mintaként újrahasznosítandók), `lib/hereUsage.js`.

**Szolgáltatások/integrációk**
- **`services/billing/http.js`** — tiszta AbortController-es timeout, mind a 4 REST-adapter használja, 401/403/429 emberi üzenetekre fordítva.
- **`services/cargotrack.js`** és a GPS-adapterek — timeout, státuszkód-fordítás, okos friss-pozíció keresés.
- **`services/order-ai/gemini.js`** — modell-lánc failover 429-re, retry szerver-javasolt késleltetéssel, garantált heurisztikus fallback (AI-leállás nem veszít megrendelést).
- **`services/push.js`** — `Promise.allSettled` + lejárt feliratkozások automatikus takarítása; `webpush.js` kecses degradáció.
- **E-mail intake architektúra** — a 3 fázisú terv (gyors IMAP fetch → offline feldolgozás → rövid visszacsatlakozás flagelésre) jó; ImapFlow error-listener kivédi a process-crasht; nincs kapcsolat-szivárgás.
- **Scheduler hibaizolációja** — cégenkénti try/catch (egy cég rossz credentialje nem állítja le a kört); csak az átfedés-őr hiányzik (M3).

**Frontend**
- **Az újabb kártya-modulok** (`inbound-orders.js`, `clients-page.js`, `client-picker.js`, `uit-panel.js`, `cargotrack-*.js`, `client-mail.js`) következetesen escape-elnek — XSS-biztosak.
- **`session-guard.js`** — jól megépített: egy interval, idle-figyelmeztetés, tab-szinkron, nincs szivárgás.
- **`sw.js` fetch-stratégia** — helyes: nem-GET/API/cross-origin kihagyva, push + notificationclick + pushsubscriptionchange rendben (csak az ikon-útvonal hibás, M11).
- **`invoice-modal.js` dupla-küldés védelem**, a **dashboard-térkép életciklusa** (re-init guard, ResizeObserver flagekkel, timer-takarítás), a **`cargotrack-map.js`** takarítása, a **2FA login-flow**, a **reszponzív CSS** (dashboard-töréspontok, sofőr app-shell `dvh` + safe-area) — mind rendben.
- **Dizájn-token rendszer** (`style.css` `:root` változók, light-téma felülírások a shell-komponensekre) — jó alap, csak a kártya-modulok nem használják (alacsony prioritás).

---

## Javítási sorrend a 300 fős induláshoz

**0. blokk — indulás előtt kötelező (becslés: 2-4 nap):**
1. K1 + K2 + K3 — a három adatszivárgó végpont lezárása (pár soros javítások).
2. K5 — pool error-handler + dispatcher try/catch + unhandledRejection (stabilitás).
3. K4 — CMD/FUV azonosító-generálás cseréje (garantált hiba ~100 rekordnál).
4. K6 — sorszám-nullázás megszüntetése (1 soros SQL-javítás).
5. M4, M5, M6 — push-index, FK ON DELETE-ek, schema/migráció-szinkron (csendes, de biztos hibák).
6. M9 — `devStats` guard (1 sor).

**1. blokk — első 2 hét élesben:**
7. K7 — XSS-escape végigvezetése a legacy render-függvényeken + soferApi HTML.
8. M1, M2 — tranzakciók + dupla-számla unique index.
9. M3, M8, M10, M11, M12 — scheduler-őr, 2FA rate-limit, méretsapkák, PWA-ikonok, OCR-út.
10. M7 — GIN index a `fuvarlevelek.order_ids`-re.

**2. blokk — első 1-2 hónap:** a KÖZEPES lista, kiemelten K01 (napidíj-időzóna), K02 (HERE-elszámolás valódisága), K09 (számlázó-rendszerek egyesítése), K11 (GPS-polling), K17 (admin/manager duplikáció felszámolása).

**Tesztelési adósság:** a meglévő 5 tesztfájl csak a crypto/diurna/login/dispatcher alapokat fedi. Az új tesztek prioritása: (1) dokumentum-végpontok jogosultság-tesztjei (K1-K3 regresszió ellen), (2) sorszámozás párhuzamossági teszt, (3) `userUpdate` jogosultsági mátrix (utolsó admin, Manager-korlátok, cross-tenant), (4) `herePool.computePool` számlázási matek, (5) diurna többnapos/időzónás esetek.
