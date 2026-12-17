# VallorSoft — Változásnapló (elvégzett munka)

> **Mire való ez a fájl?** Ide kerül MINDEN elvégzett és **mainre mergelt** feladat —
> dátummal, PR-számmal és rövid leírással —, hogy később **vissza lehessen lapozni,
> mi van kész**. Ez a „napirend kész oldala": a részletes architektúra/állapot a
> `CLAUDE.md`-ben, a biztonsági audit a `AUDIT.md`-ben él; ez a fájl a kronologikus,
> gyorsan átfutható kész-lista (legújabb felül).
>
> **SZABÁLY (kötelező, nem kell külön kérni):** minden befejezett (mergelt) feladat
> után **ide is be kell írni egy bejegyzést** (legfelülre), ÉS frissíteni kell a
> `CLAUDE.md` „Fejlesztési állapot" + `AUDIT.md` „Javítási napló" szekcióját. Egy
> feladat addig nincs kész, amíg ez a három hely (CHANGELOG + CLAUDE + AUDIT) nem
> tükrözi.

---

## 2026-12-17 — 🗄️ Neon adatforgalom-csökkentés: iratellenőrzés fájl nélkül, GPS-nap jelölés, beérkező lista (PR: nyitásra vár)
- `lib/waybillDocCheck.js`: a menetlevél irat-lista lekérdezése többé NEM hozza a fájlokat (`original_base64`/`signed_base64`); a `docText` a fájlt csak akkor kéri le külön (id szerint), ha az iratnak még nincs mentett szövege (`text_status`). A hiányos csomag 20 perc helyett naponta egyszer kerül újra sorra (`INCOMPLETE_RECHECK_HOURS` = 24), de azonnal újra, ha irat változott, a fuvarja változott (`updated_at`/`finalized_at`/`descarcat_at`) vagy a cég új tanult adatot kapott (`waybill_doc_patterns`/`waybill_doc_feedback`) — a találatok nem késnek.
- `lib/gpsTrack.js` `mergeDay`: az `updated_at` csak akkor lép, ha a pontsor tényleg változott (eddig 15 percenként üres körben is → a határátlépés-felismerő és az üzemanyag-riasztó újraolvasta a napokat).
- `routes/inbound-orders.js`: a beérkező megrendelések listája nem adja vissza a `raw_text`-et (a felület nem használta).
- Teszt: `tests/integration/db-traffic-db.test.js` (12 eset, valódi DB); 2896 Jest zöld.

## 2026-12-09 — 🛞 Fuvar ETA: háttér-frissítés kikapcsolva — csak kiíráskor + kézzel (PR #712)
- A 3 órás háttér-ütemező (`startOrderEtaScheduler`) és az éjszakai szünet (`ORDER_ETA_NIGHT`) TÖRÖLVE.
- Az ETA a fuvar kiírásakor egyszer számolódik (`comCreate`, ha `Alocat` + sofőr + vontató, `order-eta` kapcsoló + HERE), háttérben, a mentést nem lassítja; utána csak a 🔄 gombbal.
- A modal felirata: „becslés — a fuvar kiírásakor számolva, frissítés a 🔄 gombbal" (RO+HU). Cache-bust `?v=20261209eta2`. 2784 Jest zöld.

## 2026-12-09 — 🛞 Fuvar ETA: várható érkezés a fel-/lerakóhoz, a sofőr tanult tempójából (PR #711)
- **Kérés:** a kiosztott fuvar kártyáján kis kormány-ikon mutassa, mikorra ér oda a sofőr a felrakóra / lerakóra — élő GPS + a sofőr vezetési stílusa + pihenők; HERE nélkül ne jelenjen meg; 3 óránként háttérben, kézzel is frissíthető; tanuljon a sofőr korábbi útjaiból (pl. Brassó → Nagyvárad átlaga).
- **`lib/orderEta.js`:** élő pozíció (`vehiclePositions`) → HERE 40 t kamion-útvonal a nyitott állomásokon át (`estimateRoute`, OSRM soha) × a sofőr tanult tempó-szorzója; a mai vezetett idő és a legutóbbi szünet a GPS-pontsorból; szimuláció EU 561/2006 szerint (4,5 h → 45 perc, napi limit → 11 h pihenő; este kezdett hosszú állás = pihenő folyamatban); rakodási idő a tanult `siteDwell`-ből (alap 60 perc).
- **Útvonal-tanulás:** a sofőr korábbi lezárt fuvarjai viszonylatonként (első felrakó városa → utolsó lerakó városa), a tényleges időtartamok átlaga (kiugró út kihagyva) a becslésbe keverve — 1 út 33%, 3 út 60%, 8+ út 80% súllyal; a ± tartomány is szűkül.
- **Sofőr-profil** (`driver_drive_profile`): a GPS-ben mért menetidő / HERE-menetidő szorzó (0,85–1,5), átlagsebesség, tipikus napi vezetési idő — hetente újratanulva.
- **Felület:** 🛞 ikon a fuvarlista fuvar-száma mellett (zöld időben / sárga szoros / piros késik / szürke régi GPS); kattintásra buborék állomásonként (várható idő ± tartomány, km, szünetek, éjszakai pihenő, viszonylat-átlag) + 🔄 kézi frissítés (fuvaronként 2 percenként). HERE-kulcs nélkül vagy kikapcsolt `order-eta` funkciónál nincs ikon.
- **Háttér:** `startOrderEtaScheduler` 15 perces tick, fuvaronként 3 óránként, csak HERE-kulcsos cégnél; **éjszaka (22:00–06:00, `ORDER_ETA_NIGHT`) nincs háttér-frissítés**, a kézi 🔄 akkor is megy. Migráció `db/zzzz-order-eta.sql`; GDPR export / anonimizálás bekötve. Teszt +13 (`orderEta.test.js`); **2786 Jest zöld**; valós Postgres 16-on végigfuttatva.

## 2026-12-07 — 💶 Megrendelő-kiolvasás: ár + megrendelés-szám QuickCargo-formátumban (PR #710)
- **Bejelentés:** a megrendelőből (QuickCargo) az ár és a megrendelés-szám nem olvasódott ki.
- **Ár:** a lerakó címének folytatása az ár-sort is a címhez vette → `lib/orderText.js` `nextValues` ár / fizetési sornál (`PRICE_LINE`) megáll; + `pret agreat` / `tarif agreat` címke.
- **Megrendelés-szám:** `SERIE/NUMAR` címkék; a számhoz tapadt dátum levágva (`MDS-718107.12.2026` → `MDS-7181`).
- A valódi megrendelőn minden fő mező helyes (ár, ref, megbízó + CUI, súly, FTL, rendszámok, 1 felrakó + 1 lerakó). Teszt +2; **2771 Jest zöld**.

## 2026-12-07 — 🔢 Megrendelő-kiolvasás: felrakó / lerakó darabszám a feltöltés után (PR #709)
- **Bejelentés:** egy 1 felrakós + 1 lerakós megrendelőből a kiolvasás 3 felrakót és 4 lerakót adott (táblázat-fejléc, ár-sor, jogi mondat is pontnak számított).
- **Feltöltés után felugró ablak** (`orderScanAskCounts`): hány felrakó és hány lerakó — alap 1 + 1, −/+ léptetők.
- **`lib/stopCount.js`** — `sectionStops` (szakasz + „Address:” sor alapú pont-kiolvasás, cég + dátum), `fitStops` (szemét-szűrés, cím-tisztítás, duplikátum-összevonás, pontosan n pont, hiány → üres hely), `applyCounts`. A `handlers/orderScan.js` az AI- és a helyi kiolvasás után is alkalmazza; a darabszám az AI-promptba is bekerül.
- Teszt +7; **2769 Jest zöld**. Cache-bust `?v=20261207stopcnt`.

## 2026-12-07 — 🏢 Megrendelő-kiolvasás: a megbízó automatikusan ügyfélként (PR #708)
- **Kérés:** az AI-kiolvasás kezelje a megbízó cég ügyfélként felvételét, és ügyfélként tegye a fuvarra.
- **AI** (`services/order-ai/gemini.js`) — a megbízó adatai is: Reg.Com., székhely, e-mail, telefon, ország; a megbízó = a megrendelő (nem a fuvarozó).
- **`lib/clientByCui.js` `ensureClientFromDoc`** — CUI → meglévő / ANAF-ból felvett; különben név szerint meglévő (jogi forma / írásjel / ékezet független); különben új ügyfél a kiolvasott adatokból (`complet_facturare=false`, audit). A `handlers/orderScan.js` CUI nélkül is hívja; a kiíró ügyfél-választója a kapott ügyfelet köti a fuvarhoz (`client_id`).
- Teszt +7; **2761 Jest zöld**. Cache-bust `?v=20261207aiclient`.

## 2026-12-07 — 🤖 Fuvar-kiírás: AI megrendelő-kiolvasás visszakapcsolva (PR #707)
- **Kérés:** a fuvar kiírásnál teljesen vissza az AI-os megrendelő-kiolvasás és fuvar-létrehozás.
- **`lib/docPrivacy.js`** — új kivétel `fileKind: 'order'` (a tulajdonos döntése): csak a fuvar-kiíró kézi feltöltése viheti a megrendelőt a Geminihez.
- **`services/order-ai/index.js`** — `useAi: true` (csak a `handlers/orderScan.js` adja) → Gemini-kiolvasás (multi-drop, tanult ügyfél-minták few-shotként); hiba / kulcs-hiány esetén a helyi kiolvasás (PDF-szöveg + helyi OCR). Az AI által üresen hagyott mezőket a helyi kiolvasás pótolja; a saját cég (név / CUI) nem lehet megbízó.
- **Kliens** — „🤖 Citire cu AI” jelzés a kiolvasás-kártyán (`cs.os.aiUsed`, RO+HU); cache-bust `?v=20261207aiscan`. A mezők előtöltése, a fuvar mentése és a fájl csatolása a meglévő úton.
- **Helyben marad:** e-mailes megrendelés-beolvasás, menetlevél-iratok, számla, UIT-fotó. Teszt +1 eset; **2755 Jest zöld**.

## 2026-12-06 — 📑 Menetlevél-iratok: a kézzel a fuvarhoz csatolt irat nem esik ki „más referencia” miatt (PR #706)
- **Bejelentés:** a felhasználó egy aláírt fuvar-megbízást (COMANDA TRANSPORT) kifejezetten a fuvarhoz töltött fel, a rendszer mégis „❌ Nem ehhez a menetlevélhez tartozik — egyik fuvarral sem egyezik · más referencia NR822823” jelzéssel elutasította.
- **Gyökér:** a menetlevél irat-ellenőrzése ügyfelenként megtanulja, melyik felirat után áll a referencia. Ennél az ügyfélnél a tanult felirat utáni érték („NR8228/23”) nem egyezett betű szerint a fuvar referenciájával → „más referencia” → a pontszám a párosítási küszöb alá esett, és a fuvarhoz kötött iratot a tartalék-út is eldobta. A felhasználó kézi kötése így semmit nem ért.
- **Javítás (`lib/waybillDocCheck.js`):**
  - a felhasználó által a fuvarhoz csatolt irat (`order_id`) tanult-referencia eltérés esetén sem esik ki: 🟡 ellenőrizendőként a fuvar helyére kerül (✓-vel megerősíthető), a ⚠️ „más referencia” jelzés látszik mellette;
  - referencia-összevetés `refSame`: a „Nr”/„No” előtag és az elválasztók („8228-26” ↔ „8228/26”) nem okoznak hamis eltérést; ha a fuvar referenciája máshol szerepel a szövegben, a tanult felirat nem számít ellentmondásnak;
  - ha a felhasználó ✓-zza a „más referencia” jelzésű iratot, és jobb felirat nem tanulható, a téves tanult felirat törlődik.
- Kézi kötés nélkül a más referenciájú irat továbbra is kiszűrődik (a PR #668 szabálya marad). Teszt +4 eset; **2854 Jest zöld** (valós Postgres 16).

## 2026-12-06 — 📊 Statisztika: „Cég helyzete" áttekintés, valódi időszak-összehasonlítás, statisztikai kereső (PR #705)
- **Kérés:** a statisztika megjelenése, kereshetősége és viszonyítása nem átlátható. Teljes átrendezés és bővítés kell, hogy aki ránéz, azonnal tudja, hol tart a cég.
- **Feltárt hibák:**
  - az „Összehasonlítás" választó semmit nem csinált (az Áttekintés az idősor első felét vetette a második feléhez, a választást egyik fül sem használta);
  - az Emberek/Flotta kereső minden leütés után elvesztette a fókuszt (az újrarajzolás miatt egyszerre csak egy betűt lehetett beírni);
  - a statisztikán belül nem lehetett keresni, és sehol nem látszott, melyik időszakot mihez viszonyítjuk.
- **Új `handlers/statsHealth.js`:**
  - `getStatsHealth`: az aktuális és az összehasonlító időszak (előző időszak / előző év) azonos mutatói. Ezek: bevétel, becsült eredmény/árrés (alvállalkozói díj + útdíj + menetlevél-költség levonva), beszedési arány, átlag fuvar-ár, lezárt fuvar, km, bevétel/km, lemondási arány, flotta-kihasználtság, dolgozó sofőr, fogyasztás, alvállalkozói arány. Mellette pillanatkép (aktív / kiosztatlan / késésben / leadott / kintlévőség + lejárt), 12 havi idősor és 0–100-as egészség-pontszám az összetevőivel (növekedés, jövedelmezőség, beszedés, megbízhatóság, kihasználtság).
  - `statsSearch`: sofőr / jármű (szóköz-független rendszám) / ügyfél keresése, mellette az időszakos fuvarszám, bevétel és km.
  - A tiszta segédek (`_computeHealth`/`_periods`) nem-enumerable-ek, ezért RPC-n nem hívhatók.
- **Áttekintés fül újraírva** (`public/stats-v2/pages/overview.js`): cég-állapot fejléc (pontszám-gyűrű, ítélet, egy mondatos összefoglaló, „miből áll a pontszám"); „Most" pillanatkép kattintható csempékkel; 13 mutató 3 csoportban (Pénz · Működés · Erőforrás) valódi Δ-val, előző értékkel, ⓘ magyarázattal, cél-haladással és mini-görbével (a jó/rossz irány mutatónként); legnagyobb változások; 12 havi trend mutató-váltóval; teendők súlyosság-szűrővel; top 5 ügyfél/útvonal részesedéssel.
- **Keret** (`shell.js`): kereső a felső sávban, mindig látható időszak + viszonyítás + fül-magyarázat sor; alapból az előző időszakhoz hasonlít; közös `VS_STATS_V2.keepFocus`.
- i18n `sv2.hl.*`/`sv2.search.*`/`sv2.tabHint.*` (RO+HU), cache-bust `?v=20261206health`.
- **Teszt:**
  - 14 unit-teszt: pontszám, időszak-ablak, kapuk, SQL-injekció ellen paraméter;
  - 2 teszt valódi adatbázison (számok, pillanatkép, cégek közötti szivárgás);
  - teljes csomag: 183 tesztcsomag / 2850 teszt zöld;
  - kontraszt-audit: 0 hiba.

## 2026-12-06 — 🛂 Menetlevél-szerkesztő: a határátlépések állomáspontként, szerkeszthetően (csak Admin/Manager) (PR #704)
- **Kérés:** a menetlevél-szerkesztőben lehessen szerkeszteni a határátlépéseket, és állomáspontként jelenjenek meg — csak az adminnál és a managernél.
- **Új `getWaybillCrossings`** (`handlers/documents.js`, Admin/Manager, `company_id`-szűrt): a menetlevél átlépései UGYANABBÓL a forrásból, mint a diurna és a nyomtatvány (`lib/waybillDiurna`) — GPS-automata, sofőr-gomb, irodai és az útvonalból pótolt átlépés —, bukaresti dátummal + órával, plusz a mostani számolt diurna.
- **Szerkesztő** (`public/console-shared.js`, `admin.html` + `manager.html`): az átlépés az útvonal-pontok közé, időrendben szúrt, borostyán keretes sor (irány / átkelő / dátum / óra), forrás-jelvénnyel (🛰️ GPS · 👤 sofőr-gomb · 🏢 iroda · 🧭 pótolt). Új „🛂 + Határátlépés" gomb. Mentéskor csak a ténylegesen módosított / új / törölt sorok mennek a meglévő `borderCrossingUpdate` / `Create` / `Delete` RPC-kre; a pótolt sor módosítva valódi irodai átlépés lesz, érintetlenül nem íródik. A sofőr-gombos sor csak módosítható, a GPS-automata törlése elvetés (nem jön vissza). Ha a diurnát senki nem írta át kézzel, a mentés az új átlépésekből számolt diurnát írja.
- Az átlépés NEM kerül a `puncte`-ba (a szabály marad: a nyomtatvány élőben fésüli be).
- **Javítás menet közben:** a `borderCrossingCreate` / `Update` a zóna nélküli időt eddig a szerver zónájában (UTC) olvasta → mostantól `roTime.toMs` (bukaresti helyi idő; zónás érték változatlanul). A sofőr-gombos átlépések azonosítója mostantól a `fetchTripCrossings` soraiban is szerepel.
- i18n `fed.addBorder` / `fed.bc*` (RO+HU); cache-bust `?v=20261206bcedit`. **Teszt:** valós DB (rögzített + pótolt átlépés, szerep- és cég-védelem, helyi idős módosítás, rögzítés után eltűnik a pótolt) + Chromium DOM-ellenőrzés.

## 2026-12-06 — 🧭 Diurna: helyi idő szerint + a hiányzó határátlépés pótlása a menetlevél útvonalából (PR #703)
- **Bejelentés (2 valós menetlevél):** (A) MT-2026-0041 (Peto) — 4 nap csak Romániában, a menetlevélen mégis 3 nap diurna; (B) MT-2026-0040 (Gondos) — kilépés 30.11, lerakás/felrakás Lengyelországban, utána romániai lerakás, de belépés nincs rögzítve → 4 EXTERN + 1 INTERN számolódott.
- **A hiba gyökere (A):** a sofőr által beírt indulás / érkezés zóna nélküli helyi idő (`2026-12-01T10:40`), a szerver viszont `new Date()`-tel a SAJÁT zónájában (Fly = UTC) olvasta, majd a bukaresti eltolást is hozzáadta → 10:40 → 12:40, így az indulás napja kiesett (12:00-szabály). Ugyanez minden úton (mentés, előnézet, irodai felvitel, újraszámolások), és az átlépés-lekérdezés ablaka is a szerver éjfele szerint vágott (a helyi 00:00–02:00 átlépései kimaradtak).
- **A hiba gyökere (B):** a diurna kizárólag a rögzített átlépésekből számolt; ha a GPS-felismerő / a sofőr-gomb nem rögzítette a belépést, a sofőr az út végéig „külföldön" maradt — a menetlevél romániai pontjai nem számítottak bizonyítéknak.
- **Új `lib/roTime.js`:** EGY helyen a helyi idő ↔ valós időpont átváltás (zóna nélküli = bukaresti helyi idő, zónás / Date = valós időpont; téli/nyári idő helyesen). A `calculateDiurna` és a `tripCrossings` ablaka erre épül → a szerver zónájától független.
- **Új `lib/waybillDiurna.js` `computeWaybillDiurna`:** a diurna KÖZÖS számítása (sofőr-mentés, előnézet, irodai menetlevél, átlépés-módosítás utáni újraszámolás, GPS-felismerő, kézi ellenőrzés, nyomtatvány-napló). Ha a menetlevél egy pontja (indulás / fel- / lerakás / érkezés) más országban van, mint amit az átlépések mutatnak, a két pont közé **következtetett átlépést** tesz (`source:'inferred'`): idejét a GPS-pontsor adja, ha van, különben a romániai oldali pont határtól mért távolsága (60 km/h, mint a geozóna-felismerőnél), végső esetben a két pont közepe. A pont országa: koordináta a címben → az állomás GPS-helye → országnév / -kód a címben → geokódolás (cache-elve, max. 10 db / 8 mp; geokódolásból CSAK romániai helyzet fogadható el — egy névegyezés, pl. „Garaj-Arcus", könnyen külföldre talál, és hamis külföldi napidíjat adna; külföldi helyzethez koordináta, GPS vagy országnév kell a címben). A déli GPS-pozíció is bizonyíték. A határ-menti (10 km-en belüli) pont nem dönt; egy rögzített átlépés után 3 órán belül a beírt óra nem fordítja vissza.
- **Eredmény:** (A) 4 INTERN; (B) 3 EXTERN + 2 INTERN (30.11 bent, 01–03.12 kint, 04.12 bent — a pótolt belépés a lengyel felrakás és a brassói lerakás között).
- **Látható:** a sofőr diurna-előnézetében „🧭 Az útvonalból pótolt átlépés" jelölés; a nyomtatott menetlevélen „Trecere neînregistrată — … (dedusă din traseu, oră aproximativă)". A pótolt átlépés nem kerül a `border_crossings`-ba — ha a valódi rögzítésre kerül (GPS / iroda), magától eltűnik.
- **Régi menetlevelek:** `db/zzzz-diurna-recalc-v2.sql` (`fuvarlevelek.diurna_v`) — a határátlépés-felismerő köre egyszer átnézi őket (`recalcLegacy`), és csak ott javít, ahol a tárolt érték pontosan a régi, hibás számítás eredménye (kézzel átírt diurnához nem nyúl); minden javítás audit-naplózva (`waybill.diurna_recalc`).
- i18n `sof.dr.inferred` / `sof.dr.inferredTip` (RO+HU); cache-bust `?v=20261206diurna`. **Teszt:** `tests/unit/waybillDiurna.test.js` (a két valós eset, időzóna-függetlenség UTC / Bukarest / New York alatt, ország-felismerés, pótolt kilépés, GPS-idő, újraszámolás kézi érték védelmével) + `tripCrossings` ablak-teszt frissítve.

## 2026-12-06 — 🛣️ Menetlevél: a „legutolsó" a záró km + Sosire szerint (kezdő km / üzemanyag + lista-sorrend) (PR #702)
- **Kérés:** a menetleveleket ne a beküldés sorrendjében vegye; a legutolsó mindig az legyen, amelyikben a legtöbb a záró km + a legkésőbbi a záró (Sosire) dátum, és új menetlevélnél mindig ennek a záró km-ét és üzemanyag-szintjét töltse be.
- **Kezdő km + üzemanyag** (`handlers/orders.js` `getLastVehicleReadings`): a jármű menetlevelei közül a **legmagasabb záró km-ű**, egyezésnél a **legkésőbbi Sosire**, végül a legkésőbb kitöltött; a km és az üzemanyag **ugyanabból** a menetlevélből (ha ott nincs üzemanyag, a legutóbbi kitöltöttből). Rendszám nélkül a sofőr **saját** utolsó menetlevele (Sosire napja, majd záró km). A hó-végi GPS-pillanatkép már csak tartalék (ha a járműnek még nincs menetlevele) — a GPS-km nem azonos a műszerfal km-órájával, ezért eddig rossz kezdő értéket adhatott.
- **Sofőr-űrlap** (`public/sofer.js`): rendszám-váltáskor az előtöltött (nem kézzel írt) kezdő km / üzemanyag az új jármű értékére frissül; a sofőr által beírt értéket és a piszkozatból visszatöltöttet sosem írja felül; rendszám nélkül is előtölt.
- **Menetlevél-lista** (FUVARLEVELEK, `getFuvarlevelek`): a Sosire **napja** szerint (helyi idő), azon belül a **legmagasabb záró km** elöl; a dátum-oszlop a beküldés ideje helyett az utat mutatja („indulás → érkezés · záró km", alatta halványan a beküldés ideje).
- Mellékjavítás: `lib/mailUploads.js` (e-mail csatolmány) ugyanaz a regex-verem javítás, mint a #701-ben az UIT-fotónál — tiltott karaktert keres, nem illeszti az egész MB-os szöveget.
- i18n `col.tripEnd` / `cs.wbSubmitted` (RO+HU); cache-bust `?v=20261206wbkm`. **Teszt:** valós DB (beküldési sorrend ≠ út sorrend, azonos nap eltérő km, másik jármű, sofőr rendszám nélkül, más cég azonos rendszáma nem számít) + mock-tesztek frissítve.

## 2026-12-06 — 🏢 Menetlevél: a fuvar-azonosítók helyett a megbízó cégek neve (PR #701)
- **Kérés:** a menetlevélre a megbízó cégek nevét írjuk fel a fuvar-ID-k helyett.
- **Nyomtatott menetlevél** (`/api/pdf-download/:id`, `routes/soferApi.js` `buildWaybillHtml` — ugyanez kerül a csoportos PDF-be és a cég-archívumba is): az „ID-uri cursă: CMD-…" sor helyett **„Client: …"** (több megbízónál „Clienți: …") a menetlevél fuvarjainak megbízóival. A nevek a menetlevélen rögzített fuvar-sorrendben, ismétlés nélkül (kis-/nagybetű és szóköz nem számít); a fuvar `client` szövege az elsődleges, üresen a hozzá kötött ügyfél-törzs (`clients.denumire`) neve; fuvar nélküli menetlevélen „—". Új közös segéd: `waybillClientNames(db, cid, orderIds)` (csak a saját cég fuvarjai).
- **A sofőr saját nyomtatványán a sor nem jelenik meg** — a megbízó cég neve a sofőrhöz továbbra sem megy ki (PR #304-es szabály); az iroda (Admin/Manager) nyomtatványán ott van.
- A menetlevél-szerkesztő „Fuvar ID-k" mezője változatlan (a menetlevél ↔ fuvar kötés továbbra is a fuvar-azonosítóval él).
- Mellékjavítás: `lib/uitFormat.js` `sanitizeUitPhoto` előbb a méretet ellenőrzi, és a tiltott karaktert keresi (nem az egész szöveget illeszti) — a nagy (MB-os) feltöltésnél a régi `^[…]+$` regex időnként kimerítette a regex-motor vermét (`RangeError`, időnként elbukó teszt).
- **Teszt:** `tests/integration/fuvarlevelek-db.test.js` új eset (valós DB: sorrend, ismétlés, ügyfél-törzs tartalék, más cég fuvarja nem jelenik meg, egyes / többes szám, fuvar nélkül „—", sofőr-nézet); **2808 Jest zöld**.

## 2026-12-06 — 🔍 Menetlevél kézi ellenőrzése a GPS-ből: minden pontot átnéz és a biztos hibákat javítja (PR #700)
- **Kérés:** a menetleveleket lehessen kézzel ellenőriztetni — a rendszer nézze át minden pontját, és javítsa.
- **🔍 Ellenőrzés a GPS-ből** gomb a menetlevél-szerkesztőben (admin + manager, a „+ Pont" mellett). A szerver a háttérben fut (`lib/waybillManualCheck.js`, a kérés azonnal válaszol, a kliens 3 mp-enként figyeli), lépései:
  1. **GPS** — a menetlevél napjain a hiányos / hiányzó GPS-napokat a CargoTrackből újraletölti (késve feltöltött pontok);
  2. **Határ** — a határátlépés-felismerést az út napjaira újrafuttatja (a hiányzó átlépés bekerül, a nem kézzel átírt diurna frissül);
  3. **Állomások** — a menetlevél fuvarjainak állomás-felismerése újra fut (ez az iroda kézi újrasorolása — lezárt fuvarnál is);
  4. **Idő** — a fel-/lerakási pontok idejét UGYANAZ a 3 fordulós szabály javítja, mint az automatikus ellenőrzés (≥ 85 %, `lib/waybillTimeFix.js` `manualFix`); a kézi idő végleges, a Plecare / Sosire a sofőr adata;
  5. **Cím** — a biztos GPS-cím (jóváhagyott, vagy biztos és eléri a cég küszöbét) a pontra kerül, akkor is, ha az automatikus rátétel ki van kapcsolva; a kézzel írt címhez nem nyúl;
  6. **Km-óra** — a pontok GPS km-óra állása újraszámolódik.
- **Pontonkénti jelentés** a szerkesztőben (`fuvarlevelek.manual_check`): rendben / javítva (honnan → hova, %) / bizonytalan (GPS-idő + megbízhatóság) / nincs GPS / kézi; GPS-cím rátéve / javasolt; a menetlevélről **hiányzó, de az út idején megtörtént** állomások; megtett km (menetlevél vs. GPS km-óra); diurna (menetlevél vs. GPS-határátlépések); a felismert határátlépések. A bizonytalan tételeknél **„Alkalmaz"** (idő → kézi időként, cím → kézi címként; az automatika többé nem írja felül), hiányzó állomás → **„➕ Hozzáadás"** időrendben; a mentés a szokásos 💾 Mentés.
- **Védelem:** egyszerre egy futás menetlevelenként (atomi foglalás, több gépen is), két futás között ≥ 1 perc, 15 percnél régebbi elakadt futás újraindítható; az időjavítás csak akkor íródik be, ha a menetlevél pontjai közben nem változtak; ha azóta módosult, a javaslatok nem alkalmazhatók („futtasd újra").
- Mellékjavítás: `planTimeFix` GPS-idő nélküli állomásnál nem számol 1970-es időponttal (`roDateTime(null)`).
- Új: `handlers/waybillCheck.js` (`waybillManualCheckStart` / `waybillManualCheckStatus`), `db/zzzz-waybill-manual-check.sql`; i18n `wck.*` (RO+HU); cache-bust `?v=20261205wbcheck`. **Teszt:** `tests/unit/waybillManualCheck.test.js` (22) + `tests/integration/waybill-manual-check-db.test.js` (valós DB, 4); élesben (szerver + valós DB + böngésző) végigkattintva, kontraszt mindkét nyelven 0 hiba; **2807 Jest zöld**.

## 2026-12-05 — 🛰️ GPS-tipp: a felrakó nem ugorható át — sorrend, mint a sofőr gombjánál (PR #699)
- **Hiba:** a GPS-tipp a 2 lerakóra adott találatot úgy, hogy közben a 2 felrakót átugrotta (a meg nem talált állomás „nem akasztotta meg" a későbbieket) — lerakót pedig felrakás nélkül nem lehet.
- **Új szabály** (`lib/stopGpsOffers.js` `planOffers`, ugyanaz a sorrend, mint a sofőr állomás-gombjánál — `blocksStop` / `stopEligible`): ha egy későbbi állomás megtörtént (GPS-találat vagy gombnyomás), de egy korábbi — ami nélküle nem lehetne (felrakó, vagy nem a szabad sorrendű lerakó-blokkban) — nincs meg a GPS-ben, az a későbbi ELÉ kerül **kézi időmegadással** („Nincs meg a GPS-ben — mikor értél oda és mikor raktál fel?", `event:'manual'`). Ha semmi későbbi nem történt, a meg nem talált felrakó nem jön elő. Egymás utáni lerakók továbbra is szabad sorrendűek, ha minden felrakó kész.
- **Sofőr-ablak** (`public/sofer-gps-tips.js`): a kézi tétel narancs kártya időmezőkkel + 💾 Mentés; az utána jövő tételek (ugyanazon a fuvaron) addig tiltva: „Előbb a fenti állomást rögzítsd." A kézi idő nem kap „GPS-ből megerősítve" jelet; az iroda értesítése „oră introdusă de șofer".
- **Szerver-őr** (`confirmGpsStopOffer`): sorrenden kívüli állomás nem rögzíthető („Confirmă mai întâi etapele anterioare (încărcarea).") és az idő nem lehet az előző kötelező állomás kész-ideje előtt (`prevDoneSec`). A háttér-keresés push-a csak a valódi GPS-találatot számolja. i18n 7 új `sof.gt.*` (RO+HU), cache-bust `?v=20261205gpsseq`. **2779 Jest zöld** valós Postgres 16-tal (+11 új); valós DB-n végponttól végpontig ellenőrizve.

## 2026-12-05 — 🛂 Hiányzó határ-BELÉPÉS a GPS-ből + késve érkező GPS-pontok pótlása + csendes idő nem ejt ki futást (PR #698)
- **Hiba (élesben):** a menetlevélen a kilépés (Borș II, 30.11.) megvolt, a hazatérés belépése NEM — pedig a kamion hazaért. Valós DB-n újrajátszva a régi kód pontosan ezt adta (csak „Ieșire", diurna 4 kinti / 1 benti a helyes 3 / 2 helyett).
- **Ok 1 — a határfelismerő nem vitte tovább az ismert oldalt:** minden kör az aktuális adat elejéről döntötte el, hol a kamion. Ha a hazaút előtti napokról nincs GPS-pont (a nyomkövető külföldön roaming nélkül nem küld), az első romániai pontot „mindig is bent volt"-nak vette → a belépés elveszett. **Javítás:** `lib/borderAuto.js` `priorSide` — a kiinduló oldal a korábbi napok utolsó, a határtól távoli pontjából (≤ 10 nap), különben az utolsó automata átlépés irányából (`detectCrossings` `initialState` + `notBefore`).
- **Ok 2 — hézagnál rossz idő:** a lineáris időarány egy többnapos hézagnál napokat tévedne. **Javítás:** `lib/roBorder.js` — hézagnál (> 20 perc) a ROMÁNIAI oldali pontból számol 60 km/h-val a határig (belépés: a hézag utáni első romániai pont előtt, kilépés: a hézag előtti utolsó után); „≈" jelölés marad. Duplikátum-őr a hézag teljes szakaszán (a becsült idő körönként eltérhet, nem kerülhet be kétszer).
- **Ok 3 — késve feltöltött pontok végleg elvesztek:** a nyomkövető térerő nélkül tárolja a pontokat és később tölti fel; a gyűjtő egy lezárt napot csak egyszer töltött újra (6 órával a nap vége után). **Javítás:** `lib/gpsTrack.js` `healOne` / `healSuspicious` — a friss (≤ 7 napos), gyanúsan hiányos napokat (üres; menet közbeni ≥ 30 perces / ≥ 3 km-es kiesés; menet közben kezdődő / véget érő adat) 12 / 24 / 48 / 96 / 168 órával a nap vége után újra letölti és hozzáfésüli (a gyűjtő körében, járművenként egy nap). Az új pontok a határ-felismerést, a GPS-tippet és a menetlevél-időket is frissítik.
- **Ok 4 — versenyhelyzet + éheztetés:** a felismerés közben érkező pontok napja „feldolgozott" jelet kapott (most a lekérdezés pillanata a jel); a régi (visszatöltött) előzmény feltarthatta a friss napokat (most a ≤ 7 napos napok elsőbbséget kapnak).
- **Csendes idő (PR #693) hibája:** az éjjel (23–05) esedékes ütemező-futás kimaradt — egy éjjel induló gép 24 órás ütemezője így minden nap kiesett volna. **Javítás:** `lib/quietHours.js` `guardTimers` — csendben a futás a csend végére halasztódik (+ max. 5 perc szórás, callbackenként egy).
- **Migráció `db/zzzz-gps-late-points-border-rescan.sql`:** `gps_track_days.heal_count` / `heal_at` + az utolsó 45 nap határ-felismerése egyszer újra (a javított felismerővel, duplikátum nélkül) → a már elmentett menetlevelek hiányzó belépése is pótlódik, a nem kézzel felülírt diurna frissül. **2768 Jest zöld** valós Postgres 16-tal (+14 új).

## 2026-12-05 — 🛰️ GPS-tipp FIX: a felrakók (ismétlődő fel-/lerakóhelyek) is megtalálódnak (PR #697)
- **Hiba:** élesítés után a sofőr csak a lerakókra kapott GPS-tippet, a felrakókra nem — az ismétlődő felrakóhelyet sem, amit a régi rendszer egyből megtalált. **Ok:** az új motor egy állomás helyét CSAK a tervezett cím geokódjából vette (a „Str. Fabricii 5, Zona Ind. Vest, Arad"-szerű pontos telephely-címek gyakran nem geokódolhatók, a „Copșa Mică, RO"-szerű település-címek igen). A régi rendszer a helymemóriából, a kiíráskor kiválasztott koordinátából és a korábbi fuvarok megerősített helyéből is dolgozott. **Rejtett második hiba:** ha egy cím geokódolása egyszer átmenetileg elhasalt, a „nem található" jelzés miatt soha többé nem próbálta újra.
- **Rétegzett hely-keresés** (`lib/stopGpsOffers.js` `stopCoords`, az első rétegben talált látogatás nyer): **1.** pontos, tanult helyek — a megerősített (`confirmed`/`auto`) GPS-hely, a címbe írt koordináta, a cég **helymemóriája** (`favorite_locations`, a cégnév / cím egyezésével — `stopMatch.savedFor`, a tervezett címtől max. 40 km-re, így a cég másik telephelye kimarad), és a cég **korábbi fuvarjainak megerősített pontja ugyanezen a címen** (`_pastStops`); **2.** a tervezett cím: a fuvar-kiíráskor kiválasztott koordináta (`route_geo.waypoints`), a cím geokódja, a még meg nem erősített GPS-hely; **3.** végső tartalék: a település (5 km), ha a teljes cím nem geokódolható (`stopMatch.cityLast` — a cím utolsó helynév-darabja).
- A 3 napnál régebbi „nem található" geokód újra próbálódik. Két távoli zóna állásai nem vonódnak egy látogatássá (`VISIT_JOIN_M` 1,5 km). Nincs séma-változás, a felület változatlan. **2757 Jest zöld** valós Postgres 16-tal (+10 új); valós DB-n végponttól végpontig ellenőrizve (korábbi fuvar / helymemória → felajánlja, egyik sem → nincs; más cég → semmi).

## 2026-12-05 — 🛰️ GPS-tipp: az állomás tervezett fel-/lerakási napja a cégnév után (PR #696)
- A sofőrnek felajánlott „🛰️ Am găsit în GPS" ablakban minden állomásnál a cím · cégnév alatt most a fuvarba írt **tervezett nap** is látszik: „📅 Descărcare planificată: joi, 03.12" (HU: „Tervezett lerakás: 12. 03., Cs"); felrakó pontnál „Încărcare planificată" / „Tervezett felrakás". Ha az állomásnak nincs tervezett napja, a sor elmarad.
- `lib/stopGpsOffers.js` `offersForDriver`: az ajánlat új `planned` mezője (`order_stops.data`, `YYYY-MM-DD`); `public/sofer-gps-tips.js` `_planDay` (helyi nap-név + nap.hónap, év nélkül) + `.gt-plan` (`sofer.css`, `#334155` / félkövér dátum — kontraszt ~10:1); i18n `sof.gt.plannedLoad` / `sof.gt.plannedUnload` (RO+HU). Cache-bust `?v=20261205gpsplan`. Nincs séma-változás. **2747 Jest zöld** valós Postgres 16-tal (+3 új); 375 px-es képernyőképpel ellenőrizve (RO+HU).

## 2026-12-05 — 🛰️ Elfelejtett állomás-gomb: kézi keresés ikonnal + háttér-keresés a lerakási nap után 3-szor (PR #695)
- **Sofőr felső sáv — 🛰️ ikon** (`#gpsScanBtn`, a nyelvváltó mellett): koppintásra lefuttatja a GPS-keresést a sofőr aktív fuvarjainak nyitott fel-/lerakó pontjain. Előtte **friss GPS-pontokat tölt le** a vontatóhoz (CargoTrack, a legutóbbi letöltéstől, max. 12 mp) és a hiányzó címeket **kivárva** geokódolja (max. 5 cím / 8 mp). Ha talál, megnyílik a megszokott „🛰️ Am găsit în GPS" ablak (a „Mai târziu" halasztás ellenére); ha nem, „Nu am găsit nimic nou în GPS." Fojtás: sofőrönként 6 kézi keresés / 10 perc. Ha a cégnél ki van kapcsolva a funkció, az ikon nem látszik.
- **Háttér-keresés — összesen 3-szor** a tervezett lerakási nap (D) után: **D 18:00, D+1 08:00, D+1 18:00** (Europe/Bucharest, téli/nyári időszámítás-biztos). Csak a még nyitott lerakóval rendelkező aktív (Alocat / In Curs) fuvarokra; egy időpont egy fuvarra pontosan egyszer fut (`stop_gps_offer_scans`, `UNIQUE(order_id, slot_at)`), újraindítás után 3 órán belül pótolja. Ha talál elfelejtett állomást, **push-értesítést küld a sofőrnek (románul)**: „🛰️ Verifică etapele din GPS — Am găsit în GPS N etape nemarcate (…). Deschide aplicația și confirmă." Rögzíteni továbbra is csak a sofőr jóváhagyása rögzít.
- `lib/stopGpsOffers.js`: `offersForDriver(user, now, { orderIds, fresh, waitGeo })`, `refreshLatest`, `geocodeNow`, `localMs`/`scanSlots`/`dueSlots`, `dueScanJobs`/`runScan`/`runDueScans`, `isEnabled`; `services/scheduler.js` `startGpsOfferScanScheduler` (10 percenként, de DB-t csak 08–11 és 18–21 között kérdez; a `startQuietAwareSchedulers`-ben). `lib/gpsTrack.js` `tzOffsetMin` exportálva.
- **Migráció `db/zzzz-stop-gps-offer-scans.sql`** (idempotens). Admin „🛰️ felajánlás" kapcsoló felirata kiegészítve az értesítéssel. Cache-bust `?v=20261205gpsscan`. **2744 Jest zöld** valós Postgres 16-tal (+17 új); a 3 időpont, az egyszeri futás és a kézi keresés végponttól végpontig valós DB-n ellenőrizve.

## 2026-12-05 — 🛰️ Elfelejtett állomás-gomb: a régi GPS-pótlás törölve, helyette élő GPS-tipp a sofőrnek (PR #694)
- **Ok:** a régi rendszer (`lib/stopAutoEvents.js` + `handlers/stopAutoEvents.js` + `public/sofer-auto-stops.js`) a cím-felismerő ütemező eredményéből a sofőr HELYETT írta be a `done_at`-ot, és csak utólag mutatta meg — sok kapuval (3-ból 2 szavazat, „biztos" státusz, végellenőrzés + visszavonás, „még ott áll" / „túl friss" stb.). A gyakorlatban szinte soha nem jelent meg semmi a sofőrnek.
- **Teljesen törölve:** a fenti 3 fájl + `#autoStopModal`, a `stopMatchRunner` óránkénti „gomb-keresés" sora (`PRESS_DUE_SQL`) és a pótlás-hívás, a lezárt fuvar időjavítása (`reviewClosed`), az admin „⏸ miért nem írtuk be" / „🤖 automatikus" jelvények, ~47 i18n-kulcs és a hozzájuk tartozó tesztek.
- **Új `lib/stopGpsOffers.js`:** élőben számol, amikor a sofőr megnyitja az appot — a vontató `gps_track_days` pontsorából megállásokat képez (≥ 5 perc, 200 m-en belül; gyújtás-ki adathiány is állás), és az állomás helye körül (felismert GPS-pont 500 m, különben a geokódolt cím 2,5 km — csak cache, a hiányzót háttérben geokódolja) látogatást keres. Sorrendben halad (előző kész után; egy későbbi gombnyomás felső korlát; ismétlődő helyen a későbbi látogatás), a tervezett nap előtt legfeljebb 1 nappal. Ha a kamion épp ott áll, csak az érkezést ajánlja.
- **Új `handlers/stopGpsOffers.js`:** `getMyGpsStopOffers` / `confirmGpsStopOffer` (jóváhagyás = gombnyomás: csak üres mezőt tölt, státusz-léptetés In Curs / Finalizat, push, audit) / `dismissGpsStopOffer` („Nem így volt" → `stop_gps_offer_dismiss`, az a látogatás többé nem jön fel).
- **Sofőr UI:** `public/sofer-gps-tips.js` + `#gpsTipModal` — „✓ Da, corect" / „⏱ Corectez ora" / „✕ Nu a fost așa", „Mai târziu" 20 percre halaszt.
- **Migráció `db/zzzz-stop-gps-offers.sql`:** `order_stops.gps_confirmed_at` (a menetlevél / GPS-időjavítás ezt tekinti megbízható időnek), a régi jóváhagyott beírások átvezetve, a még át nem nézett régi beírások a folyamatban lévő fuvarokon visszavonva (az új rendszer felajánlja őket).
- `loadPoints` → `lib/gpsTrack.js`. Cache-bust `?v=20261205gpstip`. **2727 Jest zöld** valós Postgres 16-tal (+20 új), végponttól végpontig valós DB-n ellenőrizve.

## 2026-12-02 — 🌙 Neon-költség: éjszakai csendes idő — 23:00–05:00 között az ütemezők szünetelnek, a DB elalszik (PR #693)
- **Ok:** a Neon nov. 6–30. számlája $17,41 volt, ebből $17,31 compute (163 CU-óra / 600 óra ≈ folyamatos futás). A háttér-ütemezők (vezető-bérlet 30 mp, GPS-letöltés 1 perc, sok 3–15 perces kör, session-takarítás 15 perc) miatt a DB soha nem volt 5 percig csendben → a Neon sosem aludt el.
- **`lib/quietHours.js`** (ÚJ): `DB_QUIET_HOURS` (alap `23-5`, Europe/Bucharest; `off` = kikapcsolva); `isQuiet`/`secondsUntilEnd`/`guardTimers` — a `startAllSchedulers` alatt létrehozott minden időzítő csendben kimarad (egy helyen, az ütemezők kódja érintetlen).
- **`lib/schedulerLeader.js`:** csendben a vezető EGYSZER meghosszabbítja a bérletét a csend végéig (+5 perc), utána nem kérdez → reggel sincs két vezető.
- **`server.js`:** a connect-pg-simple beépített 15 perces session-takarítása KI, helyette 30 perces csend-őrzött takarítás; a hó-végi GPS snapshot (utolsó nap 23:00–23:59) kivétel marad.
- Várható hatás: ~25%-kal kevesebb Neon compute (~$20 → ~$15/hó). Felhasználói kérés éjjel is működik (felébreszti a DB-t); reggel az ütemezők pótolják a lemaradást.
- Teszt: `tests/unit/quietHours.test.js` (+5). 2674 Jest zöld.

## 2026-11-30 — 📥 Csoportos irat-feltöltés: újrafuttatáskor a korábbi (rossz) tipp kizárva, a rendszer tovább keres (PR #692)
- A kézi 🔄 Újrafuttatás / „Mind újrafuttatása" azt jelenti, hogy a rendszer tippje nem volt jó: a korábbi tipp (fuvar + irat-hely) az iratnál kizárt hely lesz (`waybill_doc_inbox.excluded`, `db/waybill-doc-inbox-excluded.sql`), a következő kör a többi hiányzó hely közül keres (`pickSlot` `excluded`), és a rossz tipp jelei „rossz" súlyt kapnak (`lib/docInbox.js` `learnRejected` → `learnFromDecision`). Valós Postgres 16-on ellenőrizve (kizárás egyszer kerül be, ismételt futtatásnál nem duplázódik).

## 2026-11-30 — 🖨️ Menetlevél a csoportos PDF-ben: nem törik a táblázat + 📑 „hiányzik" csak ha tényleg hiányzik (PR #691)
- **Összefűzött PDF (🗂️ Kezelés → egy PDF):** a menetlevél képének lapokra vágása (`public/waybill-docs.js` `planWaybillSlices`) mostantól a nyomtatás szabályait követi: sor / blokk sosem törik ketté, a szakasz-cím és a tábla fejléce nem marad árván a lap alján, a következő lapra átnyúló táblázat oszlop-fejléce ott megismétlődik, és a cég-fejléc minden lap tetején ott van. A vágási pontok a body-hoz mérve (eddig elcsúszhattak → a fejléc-sor kettévágva).
- **Irat-ellenőrzés:** a fuvarhoz (vagy az egyetlen lerakott fuvarú menetlevélhez) kötött irat, amelyet a felismerő nem tudott biztosan párosítani (fotó / szkennelt, „Egyéb" típus, gyenge szöveges egyezés), eddig „⚠️ hiányzik"-ot hagyott, pedig fel volt töltve. Most a fuvar szabad helyére kerül 🟡 ellenőrizendőként (✓-vel megerősíthető, a döntésből tanul) — kivéve, ha a szövege másik fuvarra / más CUI-ra / más referenciára mutat (`lib/waybillDocCheck.js` 3b lépés, `linked_fallback`).

## 2026-11-30 — 🔧 FIX: a #688 nem élesedett (CI) — háttér-feldolgozás a tesztben (PR #689)
- A #688 minden tesztje zöld volt, de a Jest a tesztek után 1-es kóddal lépett ki: a kézi párosítás / újrafuttatás háttér-indítása (`setImmediate`) a teszt vége után futott le, és a lezárt teszt-környezetben töltötte volna be az adatbázis-modult → a Fly-deploy kimaradt. Javítás: a tanulás a handler `pool`-ját kapja (`learnManual(..., db)`), a teszt a háttér-indítást a saját idején belül megvárja. Az újrafuttatás / megnyitás / kézi párosítás most élesedik.

## 2026-11-30 — 📥 Csoportos irat-feltöltés: kézi újrafuttatás, megnyitás, kézi párosítás + tanulás; „N hiányzik" jelvény részletei (PR #688)
- **Csoportos irat-feltöltés ablak:** minden nem párosított ÉS függő iratnál 👁 Megnyitás (közös `DocPreview`, új `docInboxGet` — párosított iratnál a fuvar iratai közé került példány), 🔄 Újrafuttatás (függőre is; azonnal fut), kézi párosítás kereshető listával (❗ = hiányzó hely, ✓ = már kitöltött hely is választható), és „🔄 Mind újrafuttatása". `docInboxRetry` `{all:true}`.
- **Tanulás a kézi párosításból:** `lib/docInbox.js` `learnManual` — a választott fuvar jelei „jó", a rendszer eltérő tippjének jelei „rossz" súlyt kapnak, és a referencia-felirat megbízónként mentődik (`learnFromDecision`).
- **Menetlevél-lista „⚠️ N hiányzik" jelvény:** kattintásra kis ablak (`wbDocMissingPop`) — fuvaronként (szám, ügyfél/alvállalkozó, útvonal) pontosan melyik irat hiányzik / vár megerősítésre, a nem ide tartozó iratok, „Iratok kezelése" gomb.
- Cache-bust `?v=20261130dib`; +2 Jest eset.

## 2026-11-29 — 💱 Fuvar-ár pénzneme: alap EUR, választható (EUR → RON → többi) (PR #687)
- **Új:** `orders.valuta` (`db/order-price-currency.sql`, alap `EUR`); közös segéd `lib/orderCurrency.js` + kliens `vsOrderCur`/`vsFmtPrice` (`console-shared.js`). Sorrend: EUR (alap) → RON → HUF/USD/GBP/CHF/PLN/CZK/BGN.
- **Fuvar-kiírás + szerkesztő:** pénznem-választó az ár mellett; wizard összegző + ellenőrző lap. **Kiolvasás** (megbízás-scan, e-mail/portál jóváhagyás), **AI-chat**, **CSV-import** (külön oszlop vagy az ár-cellából), **sablon**, **ajánlat → fuvar** mind átviszi.
- **Megjelenítés:** fuvarlista, nyomtatás, tömeges szerkesztés (pénznemenkénti összeg), fizetés-ablak, adatlapok, teljesített fuvarok (+CSV), ügyfél-portál, fuvar-e-mail; számla-ablak alapja a fuvar pénzneme.
- **Statisztika:** a bevétel/beszedett/kintlévőség a RON-os fuvart a cég `eur_ron_rate`-jével (alap 5,0) EUR-ba váltja (`PRET_EUR`/`PAID_EUR` a `statisticsHandlers.js`-ben); a költség-kalkulátor BNR-en vált. Teszt: `tests/unit/orderCurrency.test.js`.

## 2026-11-25 — 📄 Megbízás-kiolvasás: dátum nem kerül a címbe + ismételt cím nem új felrakó (PR #685)
- **Dátum:** a címből kikerül minden dátum (napnévvel — „Joi, 27 noiembrie 2026" —, szöveges hónappal, év nélkül „28.11.", tartománnyal „28-29.11.2026"), és beolvasódik a ponthoz. Új formák: „Nov 27, 2026", év nélküli „28.11." (a megbízás évével), tartománynál a kezdő nap. Az „1 Decembrie" / „1 Mai" utcanév nem dátum.
- **Ismétlődő cím:** ugyanaz a cím (pl. a megbízás végi összesítőben újra leírva) nem lesz második felrakó / lerakó — összevonódik. Külön pont marad, ha más a dátum / óra, más a cég, vagy a cím más rakodóhelyet jelöl (rampa / hala / kapu / raktár / dock …).
- `lib/orderText.js` `_dateCands` / `_stripDates` / `_dedupeStops`. Teszt: `tests/unit/orderText.test.js` (+5).

## 2026-11-25 — 🏢 Megrendelő automatikusan az ügyfelek közé (ANAF, CUI alapján) + ANAF gomb a fuvar-kiíráson (PR #684)
- **Kiolvasáskor:** ha a megrendelőn van CUI, a rendszer megnézi a cég ügyfelei közt; ha nincs, lekéri az ANAF-ból (hivatalos név, cím, Reg. Com.) és felveszi az Ügyfelek közé. A fuvar-kiíró ügyfél-választója kiválasztja, a megrendelő neve a hivatalos ANAF-név lesz. Állapot-sor: „Megrendelő felvéve az ANAF-ból" / „Megrendelő az ügyfelek közül" / „A CUI nem található". ANAF-hiba nem akasztja meg a kiolvasást.
- **Fuvar-kiírás:** az ügyfél-választó mellett új **ANAF** gomb → CUI beírása → ha már ügyfél, azt választja ki; ha nem, felveszi az ANAF-adatokkal (`POST /api/clients/from-cui`, Admin/Manager). Az ügyfél-választó feliratai RO+HU.
- **Javítás:** a fuvar-kiíró eddig a kiválasztott ügyfelet nem kötötte a fuvarhoz (csak a nevet írta be) — a `comCreate` most elmenti az `orders.client_id`-t (csak a saját cég ügyfele köthető). Ha a megrendelő nevét kézzel átírják, a kötés megszűnik.
- Közös út: `lib/clientByCui.js` (`ensureClientByCui` / `findByCui` / `saveAnafClient`) — a szöveges fuvarkiírás (chat) ANAF-mentése is erre állt át (nincs duplikált beszúrás). Érvénytelen ellenőrző számjegyű CUI-val nem hívjuk az ANAF-ot. Teszt: `tests/unit/clientByCui.test.js`, `orderScan.test.js` (+4). Cache-bust `?v=20261125anafcl`.

## 2026-11-25 — 🧠 Megbízás-kiolvasás: tanulás a javításokból (címke, nem érték) + gomb-átnevezés (PR #683)
- **Tanulás:** ha a kiolvasás után a diszpécser kijavítja a mezőket és elmenti a fuvart, a rendszer megkeresi a helyes értéket a dokumentum szövegében, és az előtte álló FELIRATOT jegyzi meg a megbízóhoz (`order_scan_rules`, pl. „ALFA: felrakás = »Punct A >>« után"). ÉRTÉKET nem tanul (felrakó / lerakó / ár / dátum fuvaronként más) — a régi értékalapú alapértelmezés (pénznem / FTL / méret) kivezetve, a tárolt minták kiürítve. Legközelebb a megbízót CUI-ból / névből felismeri, és a tanult címke után (vagy alatta) olvas a friss dokumentumból. A szabály a további mentésekből erősödik (megtartott érték) vagy gyengül (javított érték); a gyenge szabály törlődik.
- `lib/orderLearn.js` (`learnRules` / `applyRules` / `identifyClient`), `order_scan_jobs` (a kiolvasás a mentésig, max. 3 nap), `order_scan_samples.cui`. Migráció `db/order-scan-rules.sql`. A 🧠 Tanult adatok fülön látszik, mely mezőkhöz van tanult címke, és törölhető.
- **Gomb:** „📄 Megrendelő feltöltése + automatikus kiolvasás" (RO „citire automată") — már nem AI olvas. Állapot-sor: „N 🧠 tanult címkéből kiolvasva".
- Ellenőrizve böngészőben, valódi DB-vel: ismeretlen formátumú megbízás → 2 mező; javítás + mentés → 4 címke tanulva; a második (más értékű) megbízásból a 4 mező helyesen jön. Teszt: `tests/unit/orderLearn.test.js`, `orderScan.test.js`.

## 2026-11-25 — 📄 Megbízás-kiolvasás: a kiolvasott fel-/lerakók a fuvar-kiíró állomás-listájába kerülnek (PR #682)
- **Gond:** a kiolvasás a régi (rejtett) űrlapmezőkbe írt; a fuvar-kiíró 2. lépésének állomás-listája csak akkor vette át, ha még teljesen üres volt → ha már volt (üres) állomás, vagy előtte léptek a lépések között, egyetlen állomás sem jelent meg.
- **Javítás:** új `ocLoadScannedStops` (`public/order-wizard.js`) — a kiolvasás után az állomás-lista MINDIG a kiolvasott pontokból épül újra (több felrakó/lerakó is, dátummal + órával), a rejtett mezőket is szinkronizálva; az `orderScanFill` hívja. Cache-bust `?v=20261125scanstops`.

## 2026-11-25 — 📄 Megbízás-kiolvasás: valódi (EUROLEXIM-típusú) megbízás is (PR #681)
- Szóközzel írt dátum („24 11 2026"), „LOCUL INCARCARII / DATA  DESCARCARII" (rag + dupla szóköz), „PRETUL TRANSPORTULUI", „CANTITATEA MARFURILOR 23.5" (tonna → kg), „TIPUL CAMIONULUI … COMPLET" → FTL, fejléc-szám címke nélkül („NR8228/23 11 2026" → 8228), címke nélküli „RO 15650427" CUI a fejlécben.
- Több soros felrakó-cím: a cég a jogi formánál válik le („KLINKIER PRZYSUCHA S.A."), irányítószám-sor megmarad, a folytatás az időpontnál véget ér és az óra a ponté lesz (16:30). Az egyszavas nagybetűs cím-folytatás („NOVOTEL") nem szakasz-fejléc.
- A valódi megbízáson 13 mező helyes (előtte 2). Kitakart minta: `tests/fixtures/order-text/ro-real-eurolexim.txt`.

## 2026-11-25 — 📄 Megbízás-kiolvasás AI nélkül: helyi felirat-értelmező + helyi OCR (PR #680)
- **Gond:** az AI kivétele (PR #665, `lib/docPrivacy`) után a megrendelő-kiolvasás egy minimális regex-tartalékra esett vissza (csak CUI / egy dátum / ár / rendszám), helyszínt, megbízót, céget nem olvasott, fotóból / szkennelt PDF-ből semmit.
- **Új `lib/orderText.js`** — címke-szegmentáló RO / HU / EN (+ DE) feliratokkal, ékezet-függetlenül: a sor bármely pontján felismeri a címkéket, az egybeolvadt táblázat-cellákat is szétválasztja („Loc de încărcareDebrecen", „ReferințăDLT-…Tip transportFTL"), a két sorra tört címkét összefűzi, blokkos (több felrakó / lerakó) elrendezést is ért, és folyó szöveges tartalékai vannak („emisă de X SRL", „tariful … este de 1.760 EUR", „Traseu: Linz → Timișoara"). Kiolvas: megbízó + CUI, referencia, fel-/lerakás helye, cége, dátuma + órája (multi-drop `pickups[]`/`deliveries[]`), ár + pénznem, súly (t → kg), FTL/LTL, méretek, rendszámok, megjegyzés. A saját cég nem lesz megbízó.
- **Helyi OCR** (`services/order-ai/index.js` → `lib/localOcr`): ha a PDF-nek nincs szövegrétege vagy fotó jött, a szöveget a saját szerveren futó tesseract adja (~6 mp/oldal, max. 4 oldal). Mindhárom úton: fuvar-kiíró feltöltés, e-mailes megrendelés, újrafeldolgozás.
- **Tanulás helyben:** a megbízó megerősített mintájából (`order_scan_samples`) a pénznem / FTL-LTL / méretek kitöltődnek, ha a dokumentumban nincsenek.
- 3 oldalas, OCR-hasonló karakteres minta is („R0UTE-L0G!STIC S.R.L." → „ROUTE-LOGISTIC S.R.L.", CUI „RO 00O 00I 05"), „Ridicare / Livrare" feliratok, a cím alatti külön dátum-sor.
- Ellenőrizve a tulajdonos 5 minta-megrendelőjén (szöveges PDF, fotó és szkennelt PDF formában is) + HU/EN mintán: minden fő mező helyes. Teszt: `tests/unit/orderText.test.js` + `tests/fixtures/order-text/`. Felület: „🔒 Citire locală" jelzés.

## 2026-11-25 — 🛰️ Menetlevél-idő GPS-javítás: a régi menetlevelek csak egyszer (PR #679)
- A már meglévő (régi) menetlevelek csak EGYSZER, most kapják meg a 3 fordulós ellenőrzést; a kétszeri szabály (beküldéskor + 24 óra múlva) csak az új menetlevelekre él. Migráció `db/zzz-waybill-gps-time-fix-3.sql`: a háttérben már ellenőrzött régi menetlevél (az ellenőrzés > 1 órával a kitöltés után) → kész; a még nem ellenőrzött régi → egyetlen ellenőrzés azonnal, utána kész. A beküldéskor ellenőrzött új menetlevél 24 óra múlva megkapja a második ellenőrzést. Valódi Postgres 16-on ellenőrizve.

## 2026-11-25 — 🛰️ Menetlevél-idő GPS-javítás: 3 fordulós ellenőrzés, menetlevelenként pontosan kétszer (PR #678)
- **3 forduló (3-ból 2, az 1. kötelező)**, mint az állomás-felismerésnél: (1) a felismerés erőssége ≥ 85% (pontszám 60% + előny a 2. jelölthöz 40% — a szavazatok már NEM számítanak bele, hogy a fordulók függetlenek legyenek); (2) független keresések — a felismerő 3 független keresésből ≥ 2 ugyanazt az állást adta (`match_detail.votes`), egy korábbi kör ugyanoda tette (`vote_hist`, a mostani kör nélkül), vagy ember jóváhagyta; (3) GPS-útvonal — a vontató nyers pontsora szerint a kamion a felismert helyen állt és ±15 percen belül ugyanakkor indult. Hiányzó szavazat-adatot nem feltételezünk.
- **Pontosan 2 ellenőrzés menetlevelenként:** beküldéskor (háttérben), és 24 órával később (addigra a GPS-nap letöltődik és a felismerés lefut); utána soha többé. Egyetlen atomi `UPDATE … time_check_count + 1` foglalja le az ellenőrzést → a beküldés utáni és az ütemező futása sem ellenőrizhet kétszer. A régi „újra, ha az állomás újra felismert" szabály kivéve. A már egyszer (régi szabállyal) nézett menetlevelek is megkapják a két új ellenőrzést.
- `lib/waybillRouteData.js` új közös `loadTrack` (a nyomtatvány és az ellenőrzés ugyanazt a pontsor-betöltést használja). `time_check` napló: ellenőrzésenként a javított és a kihagyott pontok + fordulók eredménye. Migráció `db/zzz-waybill-gps-time-fix-2.sql` (`fuvarlevelek.time_check_count`).
- Teszt: `tests/unit/waybillTimeFix.test.js` 25 eset; valódi Postgres 16-on: 1. ellenőrzés átírja (3/3), azonnali újra → semmi, 24 óra után 2., utána soha.

## 2026-11-25 — 🛰️ Beküldött menetlevél: a rosszul beírt fel-/lerakási idő GPS-ből javítva (≥ 85%) (PR #677)
- **Mit:** minden beküldött menetlevél fel-/lerakási pontját (Încărcare / Descărcare) a rendszer összeveti a GPS-ből felismert állomás-idővel; ha a felismerés legalább **85%-os** megbízhatóságú és a sofőr ideje 15 percnél többel eltér (vagy hiányzik), a **tárolt** menetlevél-pont dátuma + órája a GPS-időre íródik (a nyomtatvány eddig is mutatta, most a menetlevél adata is javul).
- **Megbízhatóság (%)** a meglévő állomás-felismerésből (`lib/waybillTimeFix.js` `confidencePct`): jóváhagyott állomás / a sofőr által jóváhagyott pótolt gomb = 100; biztos (`auto`) találat = pontszám (50%) + a 3 független ellenőrzés egyezése (30%) + előny a második jelölthöz (20%); javaslat, kézi ellenőrzésre váró vagy bukott újraellenőrzés legfeljebb 80% → sosem ír felül.
- **Megőrizve:** a sofőr eredeti értéke a pontban (`time_driver` / `data_driver`), jelölés `time_source='gps'` + `time_conf`; a Plecare / Sosire (km-óra, diurna-ablak) nem változik; az iroda kézi átírását (`time_source='manual'`) többé nem írja felül. Változás után a pontok GPS km-óra állása újraszámolódik (`route_odo_at = NULL`). Audit `waybill.gps_time_fix`.
- **Mikor fut:** beküldéskor azonnal (háttérben), majd a fuvar-km ütemező körében minden még nem ellenőrzött menetlevélre (visszamenőleg is), és 60 napig újra, ha a menetlevél valamelyik állomását a rendszer azóta újra felismerte. Migráció `db/zzz-waybill-gps-time-fix.sql` (`fuvarlevelek.time_check_at` / `time_check`).
- **Felület:** a menetlevél-szerkesztőben a javított ponton „🛰️ Oră corectată din GPS (92%) · șofer: …" jelvény (RO/HU). Teszt: `tests/unit/waybillTimeFix.test.js` (17) + valódi Postgres 16-on végig ellenőrizve.

## 2026-11-22 — 🗄️ Teljes rendszer-mentés a Cloudflare R2-re: havi teljes + éjszakai változások, újraélesztés
- **Mit:** a teljes adatbázis (minden cég, adat, dokumentum, fotó — ezek a DB-ben vannak). Az első futáskor és 30 naponta teljes mentés (`pg_dump -Fc`, AES-256-GCM, `system/ÉÉÉÉ/HH/full-*.vsdb`), minden éjjel (alap 03:00 Bukarest, `SYSTEM_BACKUP_HOUR`) csak a változások (`delta-*.vsbk`: a megváltozott sorok aktuális állapota + a törölt sorok kulcsa); minden fájl mellett `.json` leíró, így a DB teljes elvesztése után is összerakható a lánc. Megőrzés: változás 35 nap, teljes 1 év. Hiba → developer e-mail.
- **Változás-követés:** induláskor minden elsődleges kulcsos táblára trigger (`sys_tc_row` + `sys_tc_trunc`), ami CSAK a kulcsot írja a `sys_change_log`-ba (az adatot nem másolja); a napló kiolvasása és törlése REPEATABLE READ pillanatképben (a mentés közben véglegesedő változás nem vész el). Migráció `db/system-backup.sql`.
- **Visszaállítás:** `services/systemRestore.js` + `scripts/system-restore.js --list | --target … [--at …] --yes` — pg_restore egy üres adatbázisba, a változás-mentések külső kulcs szerinti sorrendben (upsert / törlés / csonkolás), sorozat-újraállítás. Útmutató: `FLY-DEPLOY.md`.
- **Dockerfile:** friss `pg_dump` a PostgreSQL hivatalos csomagtárából (`postgresql-client-18`, a Debian 15-ös nem tud újabb Neon-szervert menteni), tartalékkal. Developer felület: „🗄️ Teljes rendszer-mentés" (állapot, pg_dump verzió, várakozó változások, „Mentés most" / „Teljes mentés most").
- Teszt: `tests/unit/systemBackup.test.js` (8) + `tests/integration/system-backup-db.test.js` (valódi DB + pg_dump + hamis S3: teljes + 2 változás → üres DB-be visszaállítva, adat egyezik). Valódi DB-n 135 tábla sorszáma egyezik a visszaállítás után; javítva: két egy pillanatban készült mentés azonos nevet kapott volna.

## 2026-11-22 — 🛡️ Éjszakai mentés Google Drive helyett Cloudflare R2-n + valós R2-méret az archiválásnál + jogi oldalak (PR #675)
- **Mentés → Cloudflare R2:** a cégenkénti éjszakai, cégkulccsal titkosított mentés (`services/companyBackup.js`) a VallorSoft R2-tárhelyére kerül (`backups/c<cég>/…vsbk`); a cégnek semmit nem kell összekötnie. Megőrzés: 30 napig napi, utána havonta egy (a hónap első sikeres mentése) a választott ideig (30/90/180/365 nap; a régi „örökre" → 1 év). A visszaállítás az R2-ről fut (`companyRestore`). `lib/googleDrive.js` + `routes/backup.js` (OAuth) törölve; a tárolt Google-tokeneket az első ütemező-kör visszavonja és törli. Migráció `db/backup-r2.sql`.
- **Archiválás — valós méret:** az árajánlat a Cloudflare-en tárolt példány tényleges méretéből számol (HEAD; ha még nincs, becslés — `size_source`), minden feltöltés után ellenőrzi, hogy belefér-e a kifizetett sávba; ha nem, a developer e-mailt kap és a táblában ⚠️ jelzi (`doc_archive_orders.actual_bytes`/`size_flag`, migráció `db/doc-archive-r2-size.sql`). Developer: „📏 Méret a Cloudflare-en" + „🔌 R2 kapcsolat tesztje" (fel / vissza / töröl).
- `lib/r2.js` a kulcsokat több szokásos néven is felismeri (pl. `CLOUDFLARE_ACCOUNT_ID`, `R2_BUCKET_NAME`); `.env.example` kiegészítve.
- **Jogi oldalak:** adatvédelmi tájékoztató (4.6 dokumentumok / letöltések / archívum, Cloudflare R2 adatfeldolgozó, mentés-megőrzés; Google Drive kivéve), DPA v1.2 (R2 alfeldolgozó, éves archívum), ÁSZF v1.2 (23.1 éves archívum, zár, fizetős archiválás díjai, mentés-megőrzés). Teszt: mentés-tesztek R2-re átírva; valódi DB-n mentés → törlés → visszaállítás, megőrzés, archiválás méret-ellenőrzés.

## 2026-11-22 — ☁️ Fizetős dokumentum-archiválás a Cloudflare R2-n (a kötelező letöltés helyett) (PR #674)
- A cég a kötelező éves archívum-letöltés helyett archiválást kérhet. **Éves díj sávosan (akció):** ≤ 1 GB 10 EUR, 1–5 GB 20 EUR, 5–15 GB 32 EUR, 15–50 GB 68 EUR; 50 GB felett egyedi ajánlat (nem kérhető online). A felhasználó csak az időszakot (1–5 év) választja, a rendszer megmutatja az árat (EUR, BNR-en RON, 21% ÁFA), és kérésre fizetési utasítást küld e-mailben (`docArchiveQuote` / `docArchiveOrder`) a kérőnek + a cég összes Adminjának, a developernek pedig értesítést. Banki utalás, referencia `VA-YYYYMM-CCCC-NNN`.
- **48 óra** a fizetési határidő — addig a zár fel van oldva (`phase='grace'`); ha nem érkezik meg, a kérés lejár, és a letöltési kötelezettség visszaáll. A developer a 💸 Fizetési kérelmek fülön aktiválja (`devActivateArchiveOrder`) vagy visszavonja. Aktív archiválás alatt (`companies.doc_archive_paid_until`) nincs figyelmeztetés és zár.
- **Cloudflare R2** (`lib/r2.js`, függőség nélküli S3 SigV4 kliens, darabolt feltöltés 16 MB-os részekkel; az aláírás az aws4 könyvtárral ellenőrizve): aktiváláskor és utána havonta a cég teljes archívuma AES-256-GCM-mel titkosítva felkerül (`lib/docArchiveCloud.js`, kulcs az `INTEGRATION_ENC_KEY`-ből HKDF-fel); a cég a saját példányát letöltheti (`/api/doc-archive/cloud-download`, visszafejtve). Env: `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` (opc. `R2_ENDPOINT`). Migráció `db/doc-archive-paid.sql`.
- A zár továbbra is csak az Admin/Manager felhasználókra vonatkozik, és cégenként egyszer kell feloldani: bármelyikük letöltése + kód-visszaigazolása (vagy az archiválás kérése) feloldja mindenkinek. Iratot a rendszer nem töröl. Teszt: `tests/unit/docArchivePaid.test.js` (17, köztük hamis S3-szerverrel), valódi DB-n a teljes kör végigpróbálva.

## 2026-11-22 — 📦 Letöltés-jelvény + letöltési napló + kötelező éves dokumentum-archívum (PR #673)
- **Menetlevél-lista:** a menetlevél-szám előtt jelvény: ⬇️ Nincs letöltve / ✅ Letöltve / ⚠️ Letöltés óta változott (`getFuvarlevelek` `dl_state`). Az összefűzött PDF minden letöltése naplózva (`waybill_doc_downloads`: ki, mikor, mely iratok, audit `waybill_doc.download`), a letöltött PDF 1 évig újra letölthető (`GET /api/waybill-download/:id`). A 🗂️ Kezelés ablak mutatja a legutóbbi letöltést, az azóta hozzáadott / módosított iratokat (🆕 jelölés) és a korábbi csomagokat.
- **Éves cég-archívum** (`lib/docArchive.js`, `routes/docArchive.js`, `public/doc-archive.js`): határidő = az utolsó visszaigazolt archívum (vagy a cég létrehozása) + 1 év (`companies.doc_archive_due_at`; a meglévő cégeknek legalább 35 nap). 30 nappal előtte figyelmeztető sáv + e-mail (30/14/7/5/3/1 nap). Az utolsó 5 napban és lejárat után az Admin/Manager felületen CSAK a letöltés és a kód-visszaigazolás működik (`middleware/archiveLock.js`, 423; a sofőr és a portálok nincsenek zárolva). A ZIP streamelve készül (`lib/zipStream.js`), a cég ÖSSZES feltöltött / generált irata havi + típus szerinti mappákban (fuvar-iratok, menetlevelek HTML-ben, sofőr-feltöltések, alvállalkozói iratok, megbízások, UIT-fotók, beérkezett megrendelések, iktató, letöltött csomagok) + `CUPRINS.csv` + `KOD-ARHIVA.txt` (16 számjegyű kód; csak a kivonata tárolódik, cégfüggő, egyszer használható). A visszaigazolás új 1 éves ciklust indít. Migráció `db/doc-archive.sql`. A menetlevél nyomtatható lapja közös függvénybe került (`routes/soferApi.js` `buildWaybillHtml`).
- Kontraszt: az Előfizetés oldal „📧 Kérelem" gombja #4f46e5 (4,47 → 6,3:1). Teszt: `tests/unit/docArchive.test.js` (15); valódi DB-n és böngészőben végigpróbálva (zár → letöltés → kód → feloldás; másik cég kódja / újrahasznált kód elutasítva; az archívumban csak a saját cég fájljai).

## 2026-11-22 — 🏷️ Számla / megrendelő felismerése pontosabban + az „Egyéb" iratok átsorolása (PR #672)
- `lib/waybillDocCheck.js` új `textKindInfo`: pontozásos felismerés. A fejléc címsora (sor eleje, első 15 sor) erős jel, a jellemző mezők (TVA / bázis / fizetendő / esedékesség, ill. felrakás / lerakás / rendszám / fuvarozó / fuvardíj) gyengébbek. RO + HU + EN + DE kulcsszavak, ékezet-függetlenül. **Javított hiba:** a megrendelő fizetési feltételében („plata la primirea facturii") álló „factura" szó + egy sorozatszám-szerű szám miatt a megrendelőt számlának vette; a „Számla" / „Invoice" / „Rechnung" címet nem ismerte fel.
- A biztosan felismert „Egyéb" / általános (`other`, `''`, `order_doc`) irat típusa átíródik számlára / megrendelőre: az ellenőrzéskor, és egyszer a régi iratoknál is (`reclassifyRound` az ütemezőben, jelző `order_documents.kind_checked_at`, migráció `db/order-doc-kind-reclassify.sql`). A ✓ visszaigazolás a hely szerinti típust állítja be. A felhasználó által választott más típushoz (CMR, POD stb.) nem nyúl. Teszt: +4 eset; valódi DB-n ellenőrizve.

## 2026-11-22 — 📥 Menetlevél-iratok: csoportos feltöltés + automatikus párosítás (PR #671)
- A FUVARLEVELEK oldal tetején „📥 Csoportos feltöltés" kártya (`public/doc-inbox.js`): egyszerre akár 50 PDF / fotó, vegyesen számlák és megrendelők. Feltöltés soronként (haladásjelző), majd háttér-feldolgozás. A szerver helyben (PDF-szöveg / helyi OCR, AI nélkül) kiolvassa, és a hiányos menetlevelek hiányzó helyeihez (ügyfél / alvállalkozó megrendelő + számla) párosítja (`lib/docInbox.js` `pickSlot`: pontszám ≥ 70 és ≥ 15 pont előny a következő fuvarhoz képest). Találat → `order_documents` sor a fuvarhoz + a menetlevélhez kötve, visszaigazolt döntés (tanulás), újraellenőrzés.
- Nincs találat → újrapróbálás az ütemezőben (10 percenként, irataként 3 próbálkozás); 3 után „nem párosítható". Az oldal megnyitásakor ilyenkor magától felugrik a lista, és rákérdez: kézi párosítás a hiányzó helyek legördülőjéből, vagy végleges törlés (soronként / mind). Új tábla `waybill_doc_inbox` (`db/waybill-doc-inbox.sql`; párosítás / törlés után a fájl kikerül a tárolóból). RPC-k: `docInboxUpload/Process/List/Assign/Delete/Retry` (`handlers/docInbox.js`). Cache-bust `?v=20261122inbox`. Teszt: `tests/unit/docInbox.test.js` (14); valódi DB-n: számla + megrendelő automatikusan a helyére, idegen irat 3 kör után „nem párosítható", cross-tenant törlés elutasítva; kontraszt-audit 0 hiba.

## 2026-11-22 — 📑 „Megbízás" és „Megrendelő" egy dokumentum-típus
- A két típus egybe: „Megbízás / megrendelő" (RO „Comandă", `doc_type='order'`). A feltöltők (menetlevél + fuvar-dokumentum) már csak ezt kínálják; a szerver a régi `assignment` értéket is `order`-re írja (`_type`), migráció `db/zzz-doc-type-merge-order.sql` a meglévő sorokat átírja. Cache-bust `?v=20261122dtype`.

## 2026-11-22 — 🔎 Menetlevél-iratok: helyi szövegfelismerés (OCR) szkennelt PDF-hez és fotóhoz (PR #669)
- Új `lib/localOcr.js` — tesseract.js (WebAssembly) a SAJÁT szerveren; a nyelvi modellek npm-csomagban (`@tesseract.js-data/ron|hun|eng|deu`), futás közben nincs letöltés, irat nem megy ki. Alapnyelvek: román + magyar + angol (`WAYBILL_DOC_OCR_LANGS`, pl. `ron+hun+eng+deu`; más nyelvhez a megfelelő csomag kell). Szkennelt PDF: a beágyazott JPEG-oldalakat olvassa (DCTDecode, max. 4 oldal); más tömörítésű kép-PDF „nem olvasható" marad.
- `lib/waybillDocCheck.js` `ocrRound` az ütemező körében (kör / 3 irat, `WAYBILL_DOC_OCR_PER_ROUND`; kikapcsolás `WAYBILL_DOC_OCR=0`): irataként egyszer (`order_documents.ocr_at`), siker → `text_status='ocr'`, majd az érintett menetlevél újraellenőrzése. OCR-rel olvasott irat ×0,9 pontszám + „OCR" jelzés. Migráció `db/waybill-doc-ocr.sql`; cache-bust `?v=20261122ocr`. Teszt: `tests/unit/localOcr.test.js` + 1 eset; valódi DB-n: fotózott számla → OCR → 99% ✅.

## 2026-11-22 — 🧠 Menetlevél-iratok: tanulás ügyfelenként + jel-súlyok (PR #668)
- A ✓ visszaigazolásból `lib/waybillDocCheck.js` `learnFromDecision` megjegyzi, milyen felirat után áll az ügyfél (vagy alvállalkozó) referenciája / a fuvar-szám (pl. „nr comanda") — `waybill_doc_patterns` (ügyfél/alvállalkozó + megrendelő/számla). A következő iratnál a felirat utáni értéket a fuvarral veti össze: egyezés +45 (`learned_ref`), eltérés → az irat NEM párosítható ehhez a fuvarhoz (`learned_mismatch`) — így ugyanazon ügyfél MÁSIK fuvarjának megrendelője is kiszűrődik.
- Jel-súlyok cégenként (`waybill_doc_feedback`): ✓/✗ döntésenként a jelek jó/rossz számlálója; legalább 5 döntés után a jel 0,5…1,2-szeres súlyt kap (`weightOf`).
- A tanult feliratok a 🧠 Tanult adatok fülön (`learnedDataList` `wbDocPattern`, törölhető). Migráció `db/waybill-doc-learn.sql`; cache-bust `?v=20261122wdc3`. Teszt +4 eset.

## 2026-11-22 — 📑 Menetlevél dokumentum-csomag ellenőrzés (helyben, AI nélkül, gomb nélkül, PR #667)
- **Szabály:** a menetlevélhez azoknak a fuvaroknak az iratai kellenek, amelyeknek a LERAKÁSA a menetlevélen szerepel (`puncte` Descarcare / `role='unloading'`; régi, jelöletlen pontú menetlevélnél a `descarcat_at`-tal lerakott fuvarok). Fuvaronként: ügyfél-megrendelő + az ügyfélnek kiállított számla; alvállalkozós fuvarnál (`orders.carrier_id`) még a neki küldött megrendelő + az alvállalkozó számlája. Az itt nem lerakott fuvar „⏳ folyamatban (Alocat)", nem kell irat és nem számít elvégzettnek.
- **`lib/waybillDocCheck.js`** — a fuvar ismert adatait keresi a PDF szövegrétegében (fuvar-szám, ügyfél-referencia, CUI, cégnév, összeg nettó/bruttó, rendszám, fel-/lerakó város, dátum) → biztonság %; ✅ ≥ 85 · 🟡 50–84 megerősítés · ❗ gyenge; más cég CUI-ja levon. Mohó párosítás a 4 helyre; a be nem sorolt irat: „nem ide tartozik" / „többlet" / „másik menetlevélé" / „nem olvasható". A PDF szövege a saját DB-ben cache-elve (`order_documents.text_cache/text_status`). Szkennelt PDF / fotó: „nem olvasható", kézi döntés.
- **Háttérben fut:** `startWaybillDocCheckScheduler` (10 percenként, a hiányos és még nem ellenőrzött menetlevelek, 365 nap) + 3 mp-es gyűjtéssel azonnal minden irat-feltöltés / -törlés / -átsorolás és menetlevél-mentés után (`touch`). Eredmény: `waybill_doc_checks`.
- **Visszaigazolás = tanulás:** `waybillDocDecide` ✓ (rögzít, 100%) / ✗ (a párt többé nem ajánlja) / ↩ — `waybill_doc_decisions`. Felület: a 🗂️ Kezelés ablak tetején fuvaronkénti csomag-lista, a FUVARLEVELEK sorában jelvény (✅ / ⚠️ N hiányzik / ❌ N nem ide tartozik / 🟡 N megerősítés), felül teendő-sáv (`waybillDocCheckSummary`). Migráció `db/waybill-doc-check.sql`; i18n `wdc.*` (RO+HU); cache-bust `?v=20261122wdc`. Teszt: `tests/unit/waybillDocCheck.test.js` (14 eset, a 3 fuvaros példával).

## 2026-11-22 — 📷 Bon-szkennelés visszakapcsolva a sofőrnél (kivétel a dokumentum-tiltás alól)
- A tulajdonos döntése: a sofőr bon-szkennelése (tankolás/vásárlás nyugta) marad AI-val. `lib/docPrivacy.js` új `ALLOWED_FILE_KINDS = ['receipt']` + `fileAllowed()`; a `lib/geminiJson.js` fájl-blokkja csak a `fileKind: 'receipt'` jelölésű hívást engedi át, ezt kizárólag a `handlers/receiptScan.js` adja. A `scanReceipt` / `getMyBonScanEnabled` és a bon-tesztek a #665 előtti állapotra visszaállítva. Megrendelő, számla, UIT- és fuvar-fotó továbbra sem megy ki. Teszt: `docPrivacy.test.js` (más címke nem nyit kaput).

## 2026-11-22 — 🔒 Dokumentumok csak a saját szerveren (PR #665): megrendelő, számla/bon, fuvar-fotó nem megy külső AI-hoz
- Új `lib/docPrivacy.js` — kódba égetett (NEM env) `DOCS_LOCAL_ONLY = true`. **`lib/geminiJson.js`** `extractJson`: bármilyen fájl-rész (`inlineData`/`fileData`) a kérésben → hálózati hívás NÉLKÜL elutasítva (403, `DOCS_LOCAL_ONLY`).
- **`services/order-ai`** mindig a helyi heurisztikát futtatja (a megrendelő fájlja ÉS szövege sem megy ki): fuvar-kiírás „megrendelő feltöltése", e-mailes megrendelés, beérkező újraolvasás. **Bon-scan** (`scanReceipt`) kikapcsolva, a gomb rejtve (`getMyBonScanEnabled` `usable:false`). **UIT-scan**: fotó → kézi bevitel; PDF → a szövegrétegből helyben (`extractUitCodesFromText`, „UIT" címke után).
- A chat (szöveg) és a sofőr-fordító marad AI-val. Tesztek: új `tests/unit/docPrivacy.test.js` (valódi Gemini-kliens + `fetch`-kém: egy hívás sem megy ki), a régi AI-utas tesztek az új viselkedésre írva.

## 2026-11-21 — ✏️ „Korábbi tétel" ablak: tételenkénti szerkesztés (PR #664)
- `public/sofer.js` `pendingAddEdit` / `pendingEditSave` + új `#pendingEditModal` (`sofer.html`): a „📋 Korábbi tétel — hozzáadod?" ablak minden során ✏️ gomb (a 🗑 mellett) → szerkesztő ablak az ÖSSZES adattal: típus (tankolás ↔ vásárlás, váltáskor a beírt közös mezők megmaradnak), helyszín, dátum, összeg a bon saját valutájában, valuta, fizetés; tankolásnál üzemanyag/liter/km, vásárlásnál termék/kategória. Mentett (félretett) tételnél a mentett lista frissül (`_pid` megmarad; valutás tételnél az eredeti a `*_orig`-ba, az árfolyam csak azonos valuta+nap esetén marad), lefotózott bonnál a várólista + a szerveri pending sor is (`updatePendingReceipt`, az árfolyamot a dátumra újraszámolja). A pipa-állapot megmarad. A vissza-gomb előbb a szerkesztőt zárja (`_SOF_MODALS`).
- `handlers/receiptScan.js` új `updatePendingReceipt` (Sofer: csak saját; Admin/Manager: a cégéé; csak `pending` sor; `sanitize` fehérlista, a kézi litert nem „javítja"; audit `receipt.update`). i18n `sof.pe.*` (RO+HU), cache-bust `?v=20261121paedit`.

## 2026-11-21 — 🗑 „Korábbi tétel" ablak: tételenkénti végleges törlés (PR #663)
- `public/sofer.js` `pendingAddDelete` + `_renderPendingAddList`: a menetlevél kezdésekor felugró „📋 Korábbi tétel — hozzáadod?" ablak minden során 🗑 gomb (megerősítéssel). Scannelt bon: kikerül a várólistából a telefonon tárolt képpel és a szerveri sorral együtt; mentett (félretett) tétel: kikerül a listából, és ha bonból jött, a szerveri scan-sor is törlődik (`deletePendingReceipt` `orphan:true`). Ha mégis kell, a bont újra kell fotózni. A többi tétel pipája megmarad; utolsó törlés után az ablak bezárul. A sorban az összeg a bon valutájában látszik.
- `rrAccept`: a félretett tétel megkapja a szerveri scan-azonosítót (`_pid`). i18n `sof.pa.delMsg` (RO+HU), cache-bust `?v=20261121padel`.

## 2026-11-21 — 🗑 Lefotózott bon végleges törlése (sofőr + iroda) (PR #662)
- **Sofőr:** a bon-várólistán minden tétel (kiolvasásra kész, hibás ÉS feldolgozás alatti is) 🗑 gombbal törölhető, az átnéző ablak „🗑 Törlés" gombjával is — megerősítő ablak után a tétel, a telefonon megőrzött kép (IndexedDB) és a szerveri sor is törlődik. Feldolgozás közben törölt bonnál a késve érkező AI-válasz eldobódik (a szerveren közben létrejött sort is törli), és nincs újabb próbálkozás.
- **Szerver:** `deletePendingReceipt` mostantól VÉGLEGESEN törli a `driver_receipt_scans` sort (thumbnail + kiolvasott adatok), nem csak „deleted"-re jelöl. Sofőr csak a sajátját, Admin/Manager a cégéét; menetlevélbe már betett bon itt nem törölhető (azt a menetlevél tétel-sorából kell kivenni). Audit `receipt.delete` (`permanent:true`).
- **Iroda:** Sofőr-aktivitás idővonalán a ☁️ „csak felhőben" bonoknál 🗑 Törlés gomb. i18n `sof.rr.del*`/`da.scanDel*` (RO+HU), cache-bust `?v=20261121bondel`.

## 2026-11-21 — 💱 Valutás bonok: minden valuta felismerve + aznapi BNR árfolyam, napi BNR-mentés (PR #661)
- **Napi BNR-mentés minden valutára:** új `bnr_rates` tábla (`db/bnr-rates.sql`, nem cégfüggő nyilvános adat) + `startBnrRatesScheduler` (3 óránként a BNR 10 napos XML-je, idempotens upsert) → minden napra megvan az árfolyam. `services/bnr.js` `parseBnrXml` (multiplier-rel osztva: HUF/JPY…), `getRateFor(valuta, dátum)` (aznapi vagy az utolsó előtte közzétett — hétvége/ünnep; régi dátumnál az éves BNR-fájlból tölt vissza).
- **Bon-kiolvasás:** az AI bármely valutát ISO-kódként ad vissza (szimbólumból / országból is: lei, €, Ft, zł, Kč, лв, £, kr…; `lib/itemCurrency.js` `normalizeCurrency`); nem-RON bonnál a válasz a bon dátumára érvényes BNR árfolyamot + RON-egyenértéket is hozza (`curs_bnr`/`curs_data`/`suma_ron`).
- **Sofőr menetlevél:** a tankolás/vásárlás sorokon valuta-választó; az összeg a bon valutájában írható, mellette élőben „≈ X RON · Curs BNR <nap>: 1 EUR = … RON" (`getBnrRateFor` RPC). Az átnéző ablakban is javítható a valuta.
- **Tárolás:** a `suma`/`pret` MINDIG RON (statisztika/decont változatlanul helyes); az eredeti `suma_orig`/`pret_orig` + `valuta` + `curs_bnr`/`curs_data` mellette. A szerver mentéskor újraszámol (`fuvarlevel-save`, `fuvarlevelUpdate`/`Create`). Admin menetlevél-szerkesztő: valuta-oszlop, az eredeti összeg szerkeszthető. Nyomtatott menetlevélen az eredeti összeg + BNR árfolyam a RON alatt. i18n `sof.sumAmount`/`currency`/`cursBnr`/… (RO+HU), cache-bust `?v=20261121valuta`.

## 2026-11-20 — 🖨️ Menetlevél összefűzött PDF: kétoldalas nyomtatásra üres lap a páratlan oldalas dokumentumok után (PR #660)
- `public/waybill-docs.js` `padToEven`: az összefűzött PDF-ben minden dokumentum (menetlevél, feltöltött PDF, minden egyes fotó) páratlan (elülső) oldalon kezdődik — ha az előző dokumentum páratlan oldalas volt, utána egy üres A4 kerül. Az utolsó dokumentum után nincs üres lap. A feltöltött fájlok nem változnak. Cache-bust `?v=20261120duplex`.

## 2026-11-20 — 🗺️ GPS útvonal: év-választó (jan. 1 – dec. 31) (PR #659)
- `public/gps-daily-track.js`: a gyors-gombok mellett „📅 Év…" legördülő (az idei és az előző 2 év); kiválasztva a teljes naptári évet tölti be (`YYYY-01-01` → `YYYY-12-31`, 30 napon túl → csak km-összesítő). Gombra vagy kézi dátumra váltva a választó alaphelyzetbe áll. i18n `gtr.pYear` (RO+HU), cache-bust `?v=20261120gpsyear`.

## 2026-11-20 — 🗺️ GPS útvonal (30 napon túli km-összesítő): napi és havi átlag (PR #658)
- `public/gps-daily-track.js` `renderKmOnly`: napi átlag km — csak az 50 km-es vagy hosszabb napokból; havi átlag km — csak az 500 km-es vagy hosszabb hónapokból (hány nap / hónap számít bele, ki van írva). Az összesítőben, a havi és a napi bontás tetején. i18n `gtr.avgDay`/`avgDayHint`/`avgMonth`/`avgMonthHint` (RO+HU), cache-bust `?v=20261120gpsavg`.

## 2026-11-20 — 🗺️ GPS útvonal: 30 napig térkép, afölött (akár 1–2 év) csak km (PR #657)
- A GPS-napló eddig max. 62 napot töltött be. Most a lekérdezés a teljes megőrzési mélységig (`gt.HISTORY_DAYS`, ~2 év) mehet; **30 napnál hosszabb időszakra térkép soha nem kerül fel** (`MAP_MAX_DAYS` 30, `handlers/gpsTrack.js` `kmOnlyRange`): csak km-összesítő, havi + napi bontással. A pontsort (`points_json`) ilyenkor nem töltjük be — a mentett `km_road` összegződik, csak a még nem illesztett napoknál becsül a GPS-pontokból (és azokat a háttérben illeszti). Üzemanyag-ellenőrzés / útdíj / Start-Stop lista hosszú időszakra nem fut.
- Kliens (`public/gps-daily-track.js`): új „Ultimele 12 luni" gomb, `renderKmOnly`; i18n `gtr.pLast365`/`kmOnlyNote`/`kmDays`/`kmByMonth`/`kmByDay` (RO+HU). Cache-bust `?v=20261120gpskm`. Teszt +1.

## 2026-11-18 — ⚡ GPS-pontsor: felezéses (bináris) keresés a háttér-feldolgozásban (PR #656)
- Új `lib/sortedSearch.js` `lowerBoundT`: időrendbe rendezett GPS-pontsoron log2(N) lépésben ugrik a keresett időponthoz. Bekötve az állomás-felismerés manőver-számításába (`lib/stopMatch.js`, eddig minden álláshoz a teljes pontsor elejéről pörgetett) és a menetlevél GPS-időinél (`lib/waybillRows.js` `trackVisits`). Az eredmény változatlan (véletlen összevetés-teszt), csak kevesebb CPU. A `odoAt`/`pointAt` már eddig is így keresett.
- Teszt +3 (`tests/unit/sortedSearch.test.js`).

## 2026-11-18 — 🔎 Landing SEO: kulcsszavas cím/leírás + strukturált adatok + 4 új GYIK (PR #655)
- `public/index.html`: kulcsszavas `<title>` és meta description (program transport marfă, dispecerat, gestiune flotă, GPS, foaie de parcurs, diurnă, e-Factura, UIT e-Transport), `og:image`, schema.org JSON-LD (Organization + SoftwareApplication + FAQPage — az URL-eket a `routes/seo.js` az `APP_URL`-re cseréli).
- 4 új GYIK-kérdés (TMS, menetlevél + diurna, UIT, GPS-követés) RO+HU (`landing.js`); hero-jelvény és egy funkció-sor kulcsszavasabb szöveggel. Cache-bust `landing.js?v=20261118seo`.

## 2026-11-18 — 🛡️ Bot-/túlterhelés-védelem + keresőmotor-láthatóság + GDPR-kiegészítés (PR #654)
- Új `lib/botShield.js`: általános kérés-korlát (felhasználónként 600/perc, névtelenül IP-nként 120/perc, követő-link 30/perc; `RATE_LIMIT_*` env), 20 MB-os kérés-törzs csak bejelentkezve (névtelen max. 200 KB), 413/400 válasz a túl nagy / hibás kérésre, böngésző-gyorsítótár a `?v=` verziózott JS/CSS-re (1 nap).
- Új `routes/seo.js`: `robots.txt` (landing/blog/jogi oldalak indexelhetők, belső felületek tiltva, sitemap-hivatkozás); a landing canonical / og:url címe az `APP_URL`-ből; opcionális Google Search Console ellenőrzés (`GOOGLE_SITE_VERIFICATION` env). A sitemap az `APP_URL`-t használja, és a jogi oldalakat is tartalmazza.
- GDPR / jogi oldalak: `privacy.html` (jogos érdek: visszaélés-védelem — az IP / fiók-azonosító csak memóriában, 1 percig; keresőmotorok csak a publikus oldalakat indexelik, személyes adat nem megy hozzájuk) + `security.html` v1.1 (általános kérés-korlát, kérés-méret, robots.txt).
- Teszt +10 (`tests/unit/botShield.test.js`).

## 2026-11-18 — ⚙️ Fly.io: terhelési küszöb — egy belépés nem ébreszt új gépet (PR #653)
- `fly.toml` `[http_service.concurrency]` `type="requests"`, `soft_limit=40`, `hard_limit=60`. Eddig nem volt megadva → a Fly alacsony alapértéke miatt az admin-oldal betöltése (sok párhuzamos kérés) egyszerre 2 gépet indított. A 3 `fra` gép tartaléknak megmarad: a küszöb fölött a proxy továbbra is automatikusan ébreszti őket.

## 2026-11-18 — 🛂 Határátkelő: Borș II valós koordinátája (PR #652)
- `lib/borderPoints.js` `CROSSING_POINTS`: a Borș II koordinátája a valós GPS-pontra javítva (47.19785, 21.85274; eddig ~14 km-re volt, ezért a menetlevélen „GPS 47.19785, 21.85274" állt név helyett). A nyomtatvány élőben olvassa → a régi menetlevelek is a nevet mutatják.
- Teszt +1.

## 2026-11-18 — 🛣️ Menetlevél: több Plecare / Sosire esetén a legelső / legutolsó kapja a fejléc km-ét (PR #651)
- `lib/waybillRows.js` `applyDriverKm`: a fejléc `km_inceput` IDŐRENDBEN a legelső Plecare sorra, a `km_sfarsit` a legutolsó Sosire sorra kerül (eddig a lista sorrendje döntött; óra nélkül indulásnál a nap eleje, érkezésnél a nap vége; egyenlőségnél a lista sorrendje). A többi Plecare / Sosire sor a GPS-ből kap km-et.
- Teszt +1; valós Postgres 16-tal 2537 zöld.

## 2026-11-18 — 🛣️ Menetlevél: az indulás / érkezés km-e kivétel nélkül egyezik a fejléccel (PR #650)
- `lib/waybillRows.js` `applyDriverKm`: a Plecare / Sosire sor km-e MINDIG a fejléc `km_inceput` / `km_sfarsit` értéke (a sofőr által előtöltött vagy beírt), üres értéknél is (0, mint a fejlécben), tizedessel együtt — ezekhez a sorokhoz a GPS-t sosem használja. Eddig 0 / üres értéknél a GPS-állás maradt → a két hely eltérhetett.
- Teszt frissítve; valós Postgres 16-tal 2536 zöld.

## 2026-11-18 — 🛣️ Menetlevél: az indulás és érkezés km-e mindig a sofőr által beírt érték (PR #649)
- `lib/waybillRows.js` `applyDriverKm`: a „Km bord (GPS)" oszlopban a Plecare sor a fejléc `km_inceput`, a Sosire sor a `km_sfarsit` értékét kapja (0-nál nagyobb értéknél felülírja a GPS-t); a köztes pontok (fel-/lerakás, határátlépés) továbbra is a GPS-naplóból.
- `lib/waybillRouteData.js` `buildWaybillRoute` hívja → a nyomtatvány és a háttér-pillanatkép egyezik. Migráció `db/waybill-route-odo-driver-km.sql`: a tárolt pillanatképek újraszámolása.
- Teszt +2 eset.

## 2026-11-18 — 🛣️ Menetlevél km-óra: visszamenőleg minden menetlevélre + a GPS-ből felismert hely is ad időt (PR #648)

- **Kérés:** a GPS-napló útvonalából vett pontos km-óra állás a régi menetlevelekre is kerüljön rá, ne csak az újakra.
- **Új `lib/waybillRouteData.js`** `buildWaybillRoute` — az útvonal-sorok (pontok + határátlépések, idő + km-óra) egyetlen forrása; a nyomtatvány (`/api/pdf-download/:id`) és a háttér-feltöltés is ezt használja.
- **Visszamenőleges feltöltés:** migráció `db/waybill-route-odo.sql` (`fuvarlevelek.route_odo` JSONB + `route_odo_at`); a fuvar-km ütemező körében körönként 20 menetlevél (a legújabbak elöl) megkapja a pontonkénti km-óra pillanatképet — a régiek is; a 30 napon belüli, még hiányos menetlevél naponta újraszámolódik (a GPS-napok utólag is töltődnek). A nyomtatvány élőben számol, a tárolt kép csak tartalék.
- **Több pont kap km-et:** óra nélküli, koordináta nélküli pontnál a GPS-ből felismert tényleges hely (`order_stops.actual_lat/lng`) alapján keresi ki a GPS-útvonalon, mikor állt ott a kamion → idő és km-óra is.
- **Javítva:** a valódi-DB nyomtatvány-teszt a táblázat sorvégére illesztett (az új oszlop miatt bukott — a #647 CI-jét is ez akaszthatta meg).
- Teszt: új `waybillRouteData.test.js`; valós Postgres 16-tal **2534 Jest zöld**.

## 2026-11-18 — 🛣️ Menetlevél: km-óra állás a GPS-ből minden útvonal-ponthoz (PR #647)

- **Kérés:** a nyomtatott menetlevél útvonal-táblájába (indulás, fel-/lerakás, határátlépés, érkezés — minden pont) kerüljön a GPS-ből automatikusan a km-óra állás, új oszlopban.
- `lib/waybillRows.js`: `buildRouteRows` minden sorhoz valós időpontot (`ts`, epoch mp) ad — a GPS-időből, a határátlépés időpontjából, vagy a beírt román helyi időből (`roLocalToEpoch`, téli/nyári idő helyesen); új `odoAt` (az időpont előtti utolsó ismert km-óra, max. 12 óra régi — álló kamionnál a km nem változik —, különben az utána következő első, max. 2 óra) és `fillRowOdometer` (óra nélküli indulásnál a nap első, érkezésnél a nap utolsó állása).
- `routes/soferApi.js` `/api/pdf-download/:id`: a vontató `gps_track_days` pontsora mindig betöltődik az út idejére (pontok + indulás/érkezés + határátlépések napjai), és az útvonal-tábla új **„Km bord (GPS)"** oszlopot kap; GPS-adat nélkül „—". A tárolt `puncte` nem módosul.
- Teszt: `waybillRows.test.js` +4 eset. **2445 Jest zöld.**

## 2026-11-12 — 🔒 Lezárt fuvar: utólag egyszer ellenőrizve, utána többet nem keresünk rá (PR #646)

- **Kérés:** a már lezárt fuvart utólag egyszer kérje le; ha nem tud alakítani rajta, fejezze be teljesen, többet ne keressen rá.
- `lib/stopMatchRunner.js` `pickQueue`: lezárt (`Finalizat`) fuvar KIZÁRÓLAG az egyszeri utólagos ellenőrzésre (`CLOSED_ONCE_SQL`: a lezárás napja után, reggel 5-től, amikor a nap GPS-adata teljes; csak ha erre a lezárásra még nem volt) vagy az iroda kézi újrasorolására kerül sorba. A heti újraellenőrzés, a részleges / GPS-hiányos újrapróba és a gomb-keresés (`PRESS_DUE_SQL`) csak nyitott fuvarra fut. Eddig a lezárt fuvar óránként újra sorba kerülhetett, amíg a GPS-napok nem lettek teljesek, és a többi ág is elővette.
- Az ellenőrzés után a `closed_review_at` mindig beíródik — akkor is, ha a futás nem talált GPS-t vagy hibára futott (`markClosedReviewed`, az ütemezőből). Újranyitott, majd újra lezárt fuvarnál az új lezárásra megint egy ellenőrzés jár.
- Teszt: új `stopClosedOnce.test.js`; valós Postgres 16-on végigpróbálva (lezárás napján nem, másnap 5 előtt nem, 6-kor igen, utána és egy hét múlva sem, kézi újrasorolásra igen, újbóli lezárás után egyszer igen).

## 2026-11-12 — ⚙️ Állomás-felismerés terhelése: 25 perc, csak új GPS-adattal, igazságos sor (PR #645)

- **Kérés:** nem túl sok-e a 15 perces futtatás, elbírja-e 1000 fuvarnál; ezért a 3 javaslat + 25 perces gyakoriság.
- `lib/stopMatchRunner.js`: `PRESS_EVERY_MIN` 24 („25 percenként", nappal 5–23 óra). Nappal csak akkor fut újra a fuvar, ha a legutóbbi ellenőrzés óta jött **új GPS-pont** a kamionra (`PRESS_NEW_GPS_SQL`, `gps_track_days.points_at`) — új adat nélkül ugyanazt adná. Az éjféli futás feltétel nélkül megy (napváltás). A sor **a legrégebben ellenőrzött fuvart** veszi előre (`ORDER BY requeued, attempted_at ASC NULLS FIRST`) — eddig a legújabb fuvarok kiszorították a régebbieket.
- `lib/gpsTrack.js` `mergeDay`: `points_at` csak akkor lép, ha változott a nap pontszáma (az `updated_at` minden letöltéskor lépett). Migráció `db/zzz-gps-track-points-at.sql` (oszlop + feltöltés `updated_at`-ből + index).
- `services/scheduler.js`: a kör mérete a sor hosszához igazodik (`roundSize`: alap `STOP_MATCH_PER_ROUND` 15, legfeljebb `STOP_MATCH_MAX_PER_ROUND` 80), a 4 perces időkereten belül; a napló kiírja az esedékes fuvarok számát.
- Teszt: `stopPressHourly.test.js` (+új-GPS feltétel, sorrend, `roundSize`), `gpsTrack.test.js` (`points_at`); valós Postgres 16-on a sor-viselkedés ellenőrizve.

## 2026-11-12 — ⏱️ Állomás-felismerés 15 percenként, 3 egymás utáni keresésből 2 egyezés (PR #644)

- **Kérés:** a szigorúbb ellenőrzés mellékhatásának (kevesebb felajánlás) enyhítése: a fuvart 15 percenként vizsgálja, és 3 egymás utáni keresésből 2 találat kell.
- `lib/stopMatchRunner.js`: a nyitott állomású fuvar napközben (5–23 óra, helyi idő) 15 percenként újra ellenőrizve (`PRESS_EVERY_MIN` 14, `PRESS_DAY_FROM/TO` 5/23; éjjel éjfél után egyszer).
- `lib/stopMatch.js` `historyVotes`/`pushHistory`: minden körben a fő találat bekerül a `match_detail.vote_hist`-be (utolsó 3 kör); a szavazat = max(a körön belüli 3 független keresés, a 3 egymás utáni kör) → elég, ha 3 egymás utáni 15 perces körből 2 ugyanazt az állást találja.
- A körön belüli 2. keresés enyhítve: csak a tanult jel-súlyokat hagyja el, a mentett helyeket megtartja (eddig a mentett hely nélkül a rövid lerakás gyakran nem jött ki → hamis „nem egyezik").
- Teszt: `stopVerify.test.js` +2 eset, `stopPressHourly.test.js` frissítve.

## 2026-11-12 — 🔒 Lezárt fuvar: nincs több felajánlás, háttér-ellenőrzés + csak időjavítás (PR #643)

- **Kérés:** ha a fuvar lezárult, a sofőrnek ne legyen több felajánlás; a háttérben fusson újra az ellenőrzés, és ha az eredmény nem jó, automatikusan javítsa — de csak az időt, a dátumot nem.
- `lib/stopAutoEvents.js`: `Finalizat` fuvaron nincs beírás/felajánlás; `reviewClosed` + `planClosedFix` — a rendszer által beírt állomás idejét a friss újraszámolás (`match_detail.review`) alapján javítja, ha ugyanaz a hely (≤ 300 m), legalább 2/3 ellenőrzés egyezik, az eltérés > 10 perc, és **ugyanarra a napra** esik; más nap → nem javít, `review_note = closed_date_differs` (az irodának). A még át nem nézett tételek `auto_ack_action='closed'`. A sofőr saját gombnyomásához és a sofőr által javított (idő/térkép) állomáshoz nem nyúl.
- `lib/stopMatchRunner.js`: lezárt fuvarnál a rögzítés (pin) nélkül, szabadon újraszámol, az eredményt `review`-ként menti; a fuvar a lezárás után (30 napig) újra sorba kerül, amíg a napok GPS-adata teljes (`stop_match_state.closed_review_at`, migráció `db/zzz-stop-closed-review.sql`).
- `handlers/stopAutoEvents.js`: lezárt fuvar tételei nem jelennek meg a sofőrnek. Admin: 🤖 „Lezárt fuvar — háttérben ellenőrizve", 🕐 „Óra automatikusan javítva", ⚠️ „a GPS más napot mutat".
- Teszt: `stopVerify.test.js` +4 eset; valódi Postgres 16-on is.

## 2026-11-12 — 🔁 Állomás-felismerés munkamenete: 3 független ellenőrzés + jóváhagyás előtti és záró újraellenőrzés (PR #642)

- **Kérés:** fuvar → címek → dátumok a pontokhoz → GPS-útvonal az adott napról → a találatot még kétszer ellenőrizni, 3-ból 2 egyezés kell → felajánlás a sofőrnek → jóváhagyáskor újraellenőrzés → beírás → a végén az egész fuvar újra.
- `lib/stopMatchRunner.js` + `lib/stopMatch.js` `matchWindows`/`agreeVotes`: a fő párosítás mellett ugyanazon a napi útvonalon még 2 független párosítás fut (tanult adatok nélkül; szigorú dátummal, `strictDate`); `match_detail.votes` = hány adta ugyanazt az állást (0–3). Az admin oldalon 🔁 N/3 jelvény.
- `lib/stopAutoEvents.js`: a sofőrnek csak ≥ 2/3 egyezésnél ajánl fel (`checks_disagree` ok, a következő körben újra ellenőrzi). Új `verifyChain` (időrend, nyitott azonos hely, tervezett nap, GPS-idő egyezés) + `revertFills`: a beírások után az egész fuvar újra ellenőrizve, a nem stimmelő beírás visszavonva (a fuvar `In Curs`-ra, újrasorolva); az elvetett állás `verify_fail`-ként megmarad, nem kerül vissza ugyanabból.
- `handlers/stopAutoEvents.js` `ackAutoStopEvents`: jóváhagyás előtt újraellenőrzés; ami nem stimmel, nem lesz jóváhagyva, hanem újra nyílik (`reverted`), a sofőr értesítést kap.
- Teszt: `tests/unit/stopVerify.test.js` + bővített handler-tesztek; valódi Postgres 16-on is.

## 2026-11-12 — 📅 Ismétlődő hely: a holnapi állomás nem kapja a mai állást, és nem zárja le a fuvart (PR #641)

- **Hiba:** ha egy hely többször szerepel a fuvarban (pl. az 5. = a 7. állomás, csak holnap), a holnapi állomás egy MAI GPS-állást kapott (a felismerés ±1 nap eltérést enged), a rendszer beírta, és mivel így minden lerakó kész volt, a fuvart lezárta — a holnapi felrakó nyitva maradt.
- `lib/stopAutoEvents.js` `planAutoFill`: ismétlődő helyű állomásnál a tervezett nap előtti állás nem írható be (`auto_skip = before_plan_day`, ⏸ az adminon). Automatikus lezárás csak, ha a fuvar MINDEN állomása kész.
- `lib/stopMatch.js` `scorePair` `repeatSite`: ismétlődő helyen a tervezett nap előtti állás −40 (nem lesz belőle javaslat).
- Migráció `db/zzz-stop-autofill-plan-day-undo.sql`: a még NEM jóváhagyott ilyen beírások visszavonva, a lezárt fuvar `In Curs`-ra, újrasorolás. Valós Postgres 16-on ellenőrizve.

## 2026-11-12 — 📌 Ismétlődő hely: a beírt állomás ideje rögzül, a menetlevélre is az kerül (PR #640)

- **Hiba:** ismétlődő fel-/lerakóhelyes fuvarnál a sofőrnek percre pontos időt ajánlott fel a rendszer, de a végén (újraszámolás / menetlevél) mégsem ahhoz a dátumhoz került az érkezés / fel-/lerakás.
- `lib/stopMatchRunner.js` `pinOf` + `lib/stopMatch.js` `scorePair` `exp.pin`: a már beírt (sofőr-gomb pótlása) vagy megerősített, kész állomás GPS-állása rögzített — az újraszámolás nem cseréli le, és egy későbbi azonos helyű állomás nem kaphatja meg.
- `routes/soferApi.js` menetlevél-nyomtatvány: rendszer által beírt állomásnál a sofőr által látott / jóváhagyott / javított idő (`arrived_at`/`done_at`) kerül a pontra.
- `public/sofer.js` `_buildWaybillPuncteForOrder`: a menetlevél-sorok a fuvar állomás-sorrendjében (`seq_index`), a dátum a kész-idő HELYI (román) napja (`_localYmd`; éjfél körüli rakodás nem csúszik az előző napra); az auto-gyűjtés időpont-összevetése is időbélyeg-alapú. Cache-bust `sofer.js?v=20261112pin`.
- Teszt: `tests/unit/stopMatchPin.test.js` + `sofer-client-flow` új eset.

## 2026-11-11 — 🔁 Ismétlődő hely a fuvarban: a GPS-állás a korábbi, még nyitott állomásé (PR #639)

- **Hiba:** ha ugyanaz a hely kétszer szerepel a fuvarban (pl. a 4. = a 6., az 5. = a 7. állomás, egy nappal később), a mai GPS-állást a rendszer a 6–7. állomásra írta be (és ajánlotta fel a sofőrnek), a ténylegesen elvégzett 4–5. nyitva maradt.
- `lib/stopMatch.js` `pullBackSameSite` (az `align` végén): ha egy állást a későbbi azonos helyű állomás kapta, de a korábbi még nyitott és legalább olyan jól illik (a tervezett nap is stimmel), az állás a korábbié. `inferVisits` `free()`: azonos hely csak akkor oszthat meg egy állást, ha közöttük nincs más helyű állomás.
- `lib/stopAutoEvents.js` `planAutoFill`: egy korábbi, még nyitott azonos helyű állomás mellett a későbbit nem tölti (`auto_skip = same_site_open`, ⏸ jelvény az adminon).
- Migráció `db/zzz-stop-autofill-samesite-undo.sql`: a még NEM jóváhagyott ilyen téves beírások visszavonva (a sofőr gombnyomása érintetlen), a tévesen lezárt fuvar `In Curs`-ra, újrasorolás. Valós Postgres 16-on ellenőrizve.

## 2026-11-11 — 🤖 Elfelejtett gomb: egy akadály nem állítja le a többi állomás beírását + az iroda látja, miért nem írta be (PR #638)

- **Hiba:** az adminon pontos (akár 160 pontos) találat látszott, de a sofőr nem kapta meg jóváhagyásra. A `planAutoFill` az első akadálynál (fel nem ismert állomás, vagy a sofőr későn nyomta meg az előző gombot) leállt, így az utána következő felismert állomásokat sem írta be.
- `lib/stopAutoEvents.js` `planAutoFill`: a fel nem ismert / nem biztos állomás nyitva marad (a sofőr megnyomhatja), de a későbbieket nem akasztja meg. Az előző kész állomás időhorgonya a GPS szerinti távozás, ha a sofőr később nyomta meg a gombot. Ha a sofőr az érkezést a távozás után nyomta, a kész legalább az érkezés ideje (eddig leállt). Csak a „még ott áll" / „15 percnél frissebb" állítja meg a későbbieket.
- Az ok tárolva: `order_stops.match_detail.auto_skip = {reason, at}` (nem biztos / még ott áll / sorrend / későbbi gombnyomás / nincs sofőr / státusz / kikapcsolva); a „Fel- és lerakóhelyek GPS-ből" oldalon ⏸ jelvény mutatja (RO+HU).
- `handlers/stopMatch.js`: az iroda elfogadás / jelölt / térkép / kézi cím / rátétel után azonnal újrafut a fuvar (eddig a döntött fuvar kimaradt az újrasorolásból) → a pótlás és a sofőr-ablak nem vár a következő körre.
- Migráció `db/zzz-stop-autofill-skip-requeue.sql`: az utolsó 30 nap nyitott, felismert állomású fuvarjai újra sorba.

## 2026-11-11 — 🤖 Elfelejtett gomb: a javasolt GPS-találatot is beírja, a sofőr hagyja jóvá — az irodának külön nem kell (PR #637)

- `lib/stopAutoEvents.js` `fillable`: a gomb pótlása mostantól nemcsak a biztos (`auto`), hanem a megerősített és a JAVASOLT (`suggested`, pontszám ≥ 30) találatnál is megtörténik, ha a kamion ott valóban megállt (puszta áthaladás — `pass_city` — nem). Sorrend, „már elment" és 15 perces feltétel változatlan.
- `handlers/stopAutoEvents.js` `_confirmByDriver`: a sofőr „Rendben" / idő- / térképes javítása a helyet is megerősíti (`match_status='confirmed'`, `match_decided_by` = sofőr), a helymemóriába tanul és a menetlevél címét frissíti — az iroda nem kap külön megerősítendő tételt.
- **Teszt:** `stopAutoEvents`/`stopMatchRobust` frissítve; 2401 zöld.

## 2026-11-11 — 🏷️ A fel-/lerakási címbe nem kerül hely- / cégnév (PR #636)

- A címkiegészítő eddig „Hely neve, Utca, Település, …" formát írt a mezőbe (pl. „Policlinica AS, Strada Făt Frumos, Arad, 310364, RO"). Mostantól a mezőbe kerülő cím a hely/cég nevét SOHA nem tartalmazza (Photon / Nominatim / HERE / Google) — a név csak a legördülő fő sorában látszik; a cég neve a külön cég-mezőbe való.
- Új közös `lib/placeName.js` `stripPlaceName`: mentéskor minden állomás-cím (`lib/orderStops.js`, a fuvar top-mezői is) ezen megy át; csak akkor vág, ha a 2. darab utca és utána még település áll.
- Migráció `db/zzz-strip-place-name-loc.sql`: a meglévő állomások címéből levágja a hely nevét (a mirror-trigger a fuvar loc-mezőit is frissíti). **Teszt:** 2399 zöld.

## 2026-11-11 — 📍 Cím-felismerés FIX: „Hely neve, Utca, Település" címnél a helység a település + mentett hely a pontos címből (PR #635)

- **Hiba:** a címkiegészítőből választott címnél (pl. „Policlinica AS, Strada Făt Frumos, Arad, 310364, RO") a motor az ELSŐ vesszős darabot („Policlinica AS") vette településnek → rossz helyre geokódolt, a valódi állás −40/−100 pontot kapott, és a település környéki mentett helyek is kimaradtak → egyetlen találat sem.
- `lib/stopMatch.js` `cityQuery`: átlépi a hely nevét (ha utca követi), az utcát, az irányítószámot, az országot; „310364 Arad" → „Arad".
- `lib/stopMatchRunner.js`: a teljes tervezett cím pontja (kiíráskori `route_geo` koordináta, ennek hiányában a teljes cím geokódolva) → a cég helye, ha a cégnév nem található. `savedFor(…, addrGeo)`: a pontos cím 300 m-én belüli mentett hely az állomásé.
- Migráció `db/zzz-stop-cityquery-requeue.sql`: a nyitott állomású fuvarok újraszámolása (60 nap). **Teszt:** 2396 zöld.

## 2026-11-11 — 📍 Cím-felismerés: „ott járt a tervezett napon" + mentett hely 200 m-es geozónája (PR #634)

- **Ott járt → elvégezte** (`lib/stopMatch.js` `inferVisits`): a kimaradt állomás eddig csak akkor kapott helyet, ha egy KÉSŐBBI állomás megvolt. Most akkor is, ha nincs későbbi támpont (pl. az utolsó lerakó) vagy a sofőr más sorrendben rakodott: ha a kamion a tervezett nap körül (−1 … +3 nap) megállt a mentett helyen / a cég helyén (≥ 2 perc) vagy a tervezett helységben (6 km-en belül, ≥ 5 perc), az állomás a megállás pontos helyét és idejét kapja — javaslatként (`visit_day` jel). Másik állomás már felismert látogatását és a saját telephelyet nem adja oda.
- **Helységben a pontos megállás:** a helység-szintű találat a leghosszabb ottani megállás helyére mutat, nem a helységben töltött idő átlagos pontjára.
- **Mentett hely geozónája** (`zoneM`): a megadott sugár, de legalább 200 m + GPS-tűrés — a telephely másik pontján rakodás is a mentett helyhez tartozik.
- **Hibajavítás:** a saját mentett helyen álló jelöltet eddig lepontozhatta a rosszul geokódolt település (−40 / −100), a saját telephely (−50) és a hely-kategória (−15), így a mentett hely felismerés nélkül maradhatott. Ezek a saját mentett helyen már nem büntetnek.
- **Teszt:** `tests/unit/stopInfer.test.js` (+7); 2481 teszt zöld.

## 2026-11-10 — 🕐 Menetlevél: a pontoknál egy időpont — a fel-/lerakás vége (PR #633)

- A nyomtatott menetlevél pontjainál a GPS-ből jövő idő eddig „érkezés–távozás" volt; mostantól csak EGY időpont jelenik meg: a fel-/lerakás vége (a távozás), annak napjával. Ha a távozás nem ismert, az érkezés (`lib/waybillRows.js` `buildRouteRows`, a `timeTo` megszűnt). **Teszt:** 2474 teszt zöld.

## 2026-11-10 — 🛰️ Menetlevél: a megbízható GPS-idő az elsődleges (PR #632)

- A nyomtatott menetlevélen a biztos (`auto`) vagy az iroda által jóváhagyott (`confirmed`) állomás GPS érkezés–távozás ideje mostantól a sofőr által beírt órát és napot is felülírja (`lib/waybillRows.js` `buildRouteRows`, `stopTimes[..].sure`). A nem megbízható források (javaslat, gombnyomás, GPS-útvonal a koordinátánál) továbbra is csak a hiányzó órát pótolják. A tárolt menetlevél-adat nem változik, csak a kiírás. **Teszt:** +2; 2474 teszt zöld.

## 2026-11-10 — 🕐 Menetlevél: MINDEN pont kap pontos időt — a GPS-útvonalból is (PR #631)

- **Idő a GPS-útvonalból** (`lib/waybillRows.js` `fillTrackTimes`/`trackVisits`/`coordsOf`): ha egy pontnak nincs beírt órája és az állomásából sem jön idő, de a címében ott a koordináta, a nyomtatvány a vontató GPS-pontsorából (`gps_track_days`) keresi ki, mikor állt ott a kamion (300 m-en belül, legalább 2 perc) → érkezés–távozás. Két pont ugyanazon a helyen két külön megállást kap.
- **Régi pontok** (állomás-id nélkül, csak fuvar + szerep): ha a fuvarnak egyetlen ilyen állomása van, annak az ideje kerül ki.
- A #630 telepítése a Fly.io átmeneti hibája miatt nem ment ki élesre — ez a kör azt is kiviszi. **Teszt:** `tests/unit/waybillRows.test.js` (+4); 2472 teszt zöld.

## 2026-11-10 — 📍 Cím-felismerés: mentett hely + „a következő megvan → az előző is megtörtént" + GPS-idő a menetlevél pontjainál (PR #630)

- **Mentett hely bővebb egyeztetése** (`lib/stopMatch.js` `savedFor`): a cég mentett helye eddig csak akkor számított, ha a fuvaron a cégnév egyezett vele. Most akkor is az állomás saját helye, ha a fuvarba a mentett hely címe / neve került (⭐ listából választva, cégnév nélkül); a tervezett település 15 km-es körzetében lévő többi mentett hely pedig külön jelet kap (`saved_place`), és ott a rövid megállás is jelölt.
- **Következtetés több pontos fuvarnál** (`inferVisits`): ha egy későbbi állomás megvan (GPS-találat vagy a sofőr gombja), a kimaradt korábbi is megtörtént → a rendszer megnézi, járt-e a kamion a tervezett helyen (mentett hely → cég helye → helység) az előző és a következő állomás között, és azt a látogatást adja az állomásnak — javaslatként (`match_source='inferred'`), az érkezés / távozás idejével. Ha nem járt ott, nem talál ki semmit.
- **GPS-idő a menetlevél pontjainál:** a nyomtatványon a fel-/lerakó pontoknál, ahol a sofőr nem írt be órát, a GPS-ből felismert érkezés–távozás jelenik meg (pl. `03.03.2026 10:15–11:40`), a valós nappal; ennek hiányában a sofőr gombnyomásának ideje.
- Új jel-feliratok a „Fel- és lerakóhelyek GPS-ből" oldalon (RO+HU). **Teszt:** `tests/unit/stopInfer.test.js` (+14); 2468 teszt zöld.

## 2026-11-10 — 🕐 Menetlevél: pontos idő + határátlépés a pontok között (PR #629)

- **Pontos idő a nyomtatott menetlevélen:** az útvonal-tábla „Data și ora" oszlopa minden pontnál a dátumot ÉS az órát mutatja; a fejlécben és az adat-kártyán az indulás / érkezés is dátum + óra (a Plecare / Sosire pont beírt órájából, tartalék a tárolt időpont).
- **Határátlépés a fel-/lerakók között:** a menetlevél időszakára eső ki-/belépések időrendben a pontok közé kerülnek — átkelő (helység) neve, melyik országba lépett ki / melyikből lépett be Romániába, dátum + pontos idő (román idő szerint). A nyomtatás élőben kéri le (`fetchTripCrossings`), így a GPS-ből utólag felismert és az iroda által javított átlépés is rákerül.
- **Új közös modulok:** `lib/borderPoints.js` (átkelők neve + szomszéd ország, `describeCrossing`; a `borderAuto` is innen veszi a nevet, +5 átkelő), `lib/waybillRows.js` (`buildRouteRows` / `tripEndpoint`, tiszta függvények).
- **Irodai szerkesztő:** az indulás / érkezés mező dátum + óra (`datetime-local`), és a pont-sorokon szerkeszthető az óra.
- **Teszt:** `tests/unit/waybillRows.test.js` (+12) és egy valós-DB nyomtatás-teszt; 2454 teszt zöld.

## 2026-11-08 — 🧪 AI-megoldások + tanult adatok: robusztussági tesztek és javítások (PR #628)
- **`lib/geminiJson.js`**: csonka / szöveggel körített / kódblokkos / üres (biztonsági blokk) AI-válasz nem dob nyers `SyntaxError`-t — új `parseAiJson`, érvénytelen válasz → `502` → következő modell; ha mind érvénytelen, érthető román hiba.
- **`handlers/orderChat.js`**: objektumként / függvényként jövő AI-mező nem lesz „[object Object]” szöveg (`_str`); a sérült tanult címlista / megbízó-lista (`_locList` / `_clientList`) csak tiszta szöveget / egész id-t ad, max. 300; a „módosítottam” őr az ékezettel kezdődő szót is felismeri („átírtam”).
- **Új tesztek** (+~120): `tests/unit/orderChatRobust.test.js` (1000 véletlen hibás vázlat fuzz, 200 véletlen AI-válasz, AI-hibák, sérült memória, helység-egyezés, állítás-őr), `tests/unit/chatMemory.test.js`, `geminiJson` hibás-válasz eseteket, `chatTools` router: hibás AI-válaszból soha nincs írás. Teljes suite: 2354 zöld.

## 2026-11-08 — 💬 Fuvar-chat: szállítmányozó / nagy megbízó — akár több száz cím (PR #627)
- A tanult cím- és megbízó-lista 10 → 300 elem (legutóbbi elöl); a kedvenc helyszínek közül 500-ig.
- A beírt helység egész szóra illesztve (`_townMatch` — az „Arad" nem illik az „Aradului" utcára).
- Sok jelöltnél (> 4) a chat a helységet kérdezi („… N ismert címe van. Melyik helységben?"), a 4 legutóbbit gombként; sok megbízónál ugyanígy. +2 teszt.

## 2026-11-08 — 💬 Szöveges fuvarkiírás: egy cégnek több telephelye, egy felrakótól több megbízó (PR #626)
- A tanult `firma_addr` és `pickup_client` most LISTA (max. 10, a legutóbbi elöl; a régi egyelemes érték olvasható marad). A cég kedvenc helyszínei közül is az összes azonos címkéjűt figyeli (eddig csak egyet).
- Kitöltés csak egyértelmű esetben: beírt helységnél az abban a városban lévő cím; ha több cím / több megbízó illik, a chat rákérdez („A(z) X cégnek több címe is van. Melyik?"), gombokkal. A Tanult adatok fül a teljes listát mutatja. +3 teszt.

## 2026-11-08 — 💬 Szöveges fuvarkiírás FIX: a beírt helység megmarad + nincs „This operation was aborted" (PR #625)
- **Gyökér:** a mentett kedvenc helyszín (`favorite_locations`, „mentett hely" jelvény) minden számmentes címet felülírt — a „hétfői felrakás Ploiești" így visszaugrott az aradi címre, miközben az AI azt írta, hogy beírta. Most csak üres helyet, vagy ugyanabban a városban lévő címet tölt ki (`handlers/orderChat.js` `resolveDraft`).
- **Őszinte válasz:** ha az AI módosítást állít, de a vázlat nem változott, a szerver „Nem változott semmi a vázlaton…" választ ad (`claimsChange`). A prompt érti a napnévvel / sorszámmal megnevezett állomást.
- **Időtúllépés:** a Gemini 30 mp-es AbortError-ja nem nyers angol hibaként jön ki — a lánc a következő modellel próbálkozik (504), végül román üzenet (`lib/geminiJson.js`). +3 teszt.

## 2026-11-08 — ⛽ Üzemanyag-hiány riasztás + 🛣️ automatikus útdíj + 📋 lejárat-feladat + 📈 használati kimutatás (PR #624)
- **Üzemanyag-hiány riasztás** (`lib/fuelLossAlert.js`, `startFuelLossScheduler` 30 perc): napi hiány járművenként a GPS tartály-szintből (álló hiány + hirtelen csökkenés + bon szerinti többlet, kettős számolás nélkül). > 100 L → iroda (e-mail, push, értesítés); > 250 L → a sofőr is (e-mail + push). `fuel_loss_alerts`, fokozatonként egyszer, 7 nap visszanézés. Env: `FUEL_LOSS_OFFICE_L` / `FUEL_LOSS_DRIVER_L` / `FUEL_LOSS_INTERVAL_MIN`.
- **Automatikus útdíj** (`lib/orderAutoToll.js`): a HERE kamion-útvonalból magától; kézi / átírt értéket nem ír felül (`toll_geo.auto`), útvonal-változáskor újraszámol.
- **Lejárat → feladat**: `document_expiries.task_*` + `companies.expiry_task_owner_id`; felelős, személyes értesítés + e-mail, csak az új dátum zárja le (`expiryAssign`, `expiryDefaultOwnerSet`, `openExpiryTasks`). Lejáratok oldal: feladat-panel.
- **Developer → 📈 Használat (audit)** (`devAuditUsage`).
- Tesztek: +16; 2324 Jest zöld valós Postgres 16-tal.

## 2026-11-08 — 🛰️ Határátlépés automatikusan a GPS-ből (Románia-geozóna) + román idő (PR #623)
- **Kérés:** a sofőrnek ne kelljen nyomkodnia — a rendszer a GPS-ből lássa a ki-/belépést (idő + koordináta), a diurna ebből számoljon; a sofőr gombja maradjon meg; minden idő román idő szerint.
- **`lib/roBorder.js` + `lib/geo/romania.json`** (geoBoundaries CC BY 4.0, ~2900 csúcs): pont-a-poligonban rács-indexszel, PostGIS nélkül; tengeri zóna a partra (Konstanca/Sulina kikötő nem hamis kilépés); 1,5 km-es megerősítés a határ menti billegés ellen; interpolált átlépési idő, nagy GPS-hézagnál `≈` jelölés.
- **`lib/borderAuto.js` + `startBorderAutoScheduler`** (5 perc): a `gps_track_days` új napjaiból `border_crossings` `source='auto'` sorok (rendszám, cég, koordináta, legközelebbi átkelő); sofőr a menetlevélből / kiosztott járműből; ±15 perces duplikátum-őr (az elvetett / módosított sorra is); a friss (≤ 45 nap), kézzel nem felülírt menetlevelek diurnája frissül. Migráció `db/border-crossings-auto.sql`.
- **`lib/tripCrossings.js`:** GPS-lefedettség mellett (`mode:'auto'`) a diurna az automata sorokból + irodai pótlásból számol; a sofőr gombja csak GPS nélkül (`mode:'manual'`). Kiinduló állapot a GPS első pontjából.
- **Felület:** 🛰️ „GPS automat” jelölés, automata sor elvetése (`ignored`), román idő a Sofőr-aktivitásban, a módosító ablakban, a sofőr naplójában és a menetlevél-előnézetben. GDPR export + anonimizálás bekötve.
- Tesztek: +35 (valódi DB is); 2306 Jest zöld.

## 2026-11-08 — ⛽ Bon-scan: a literár nem kerül a liter mezőbe; dízel 50–1500 L (PR #622)
- **Kérés:** kerek literes tankolásnál (pl. 300 L) a rendszer a literárat (pl. 10,93 lej/l) vette tankolt liternek. Motorină 50–1500 L lehet, AdBlue kevesebb is.
- **Új `lib/fuelLiters.js`** (`inRange`/`fixLiters`): a `sanitize` a bon-kiolvasásnál javít — ha a liter = literár vagy kilóg a sávból, összeg ÷ literár (vagy összeg ÷ a hibás „liter") ad sávba eső értéket → azt veszi; ha nem javítható, üresen hagyja és figyelmeztet (`litru_warn`). Az AI-prompt új `pret_litru` mezőt kér és kifejezetten tiltja a literár/mennyiség összekeverését.
- **Sofőr felület:** a bon-áttekintő figyelmeztet és nem fogad el sávon kívüli litert; a menetlevél beküldése blokkol, ha egy tankolás-sor litere sávon kívül van (`_validateAlimLiters`). AdBlue: 0 < L ≤ 1500.
- Tesztek: +6; 2201 Jest zöld.

## 2026-11-08 — 📷 Sofőr bon-scan: a lefotózott, menetlevélbe nem tett bon másik telefonról is elérhető (PR #621)
- **Kérés:** ha a sofőr lefotózza a tankolási bont, de nem adja hozzá a menetlevélhez, maradjon meg a rendszerben, és másik telefonról belépve is hozzáadhassa.
- **Gyökér:** a kiolvasott bon a szerveren már `driver_receipt_scans` `pending` sorként megvolt, de a sofőr várólistája csak a telefon localStorage-ából töltött.
- **Új** `public/sofer.js` `rcptQueueSyncServer`: belépéskor / főoldal-menetlevél nézetben / app-visszatéréskor a szerver pending bonjait (kis képpel) a helyi várólistába húzza — ott áttekinthető, elfogadható, és az új menetlevél „Korábbi tétel" popupja is felajánlja; a máshol már felhasznált/eldobott bon helyben is lekerül. `listPendingReceipts` +`include_thumb` +`available`. A popupból hozzáadott bon a szerveren is `attached` lesz.
- Tesztek: +2; 2194 Jest zöld.

## 2026-11-06 — 📄 Menetlevél: a GPS szerinti cím MINDEN pontra rákerül — a fuvar szerkesztése nem tépi el a kötést (PR #620)
- **Kérés (MT-2026-0031 PDF):** a menetlevélen a 9 pontból csak egynél jelent meg a GPS szerinti cím, a többinél maradt a tervezett — pedig ezeket a helyeket a rendszer ismeri.
- **Gyökér:** a `lib/orderStops.js` `replaceStopsForOrder` minden fuvar-szerkesztéskor TÖRÖLTE és újra beszúrta a fuvar összes állomását → új azonosítót kaptak. A menetlevél pontjai (`puncte[].stopId`) a régi azonosítóra mutattak („elárvultak"), így a rátétel nem talált rájuk; közben az állomás GPS-felismerése (`actual_*`/`match_*`) és a UIT-kód állomás-kötése is elveszett. A naponta bővülő (Arad → Copșa → Cluj → Copșa …) fuvarokat érintette a leginkább.
- **Javítás 1 — helyben frissítés** (`replaceStopsForOrder` + új `pairStops`): a meglévő állomás megtartja az azonosítóját; párosítás fajtán belül: kliens által küldött id → azonos hely + dátum → azonos hely (ékezet-független) → azonos sorszám. Ami megszűnt, törlődik; ami új, beszúródik. Ha egy megtartott állomás helye átíródott, a cím-felismerés újrafut rá (a kézzel megerősítettet nem bántja), a fuvar újra sorba áll.
- **Javítás 2 — elárvult pontok újrakötése** (`lib/stopWaybill.js` `orphanIndexes`/`stopDays`): a régi vagy hiányzó `stopId`-s pontot a rátétel a fuvar még szabad, azonos fajtájú állomásához köti — a pont dátuma szerint (tervezett nap, gombnyomás UTC/helyi napja), ennek hiányában sorrend szerint, ha a darabszám egyezik; kétes esetben nem tippel. A pont `stopId`-je a jelenlegi állomásra javul.
- **Egyszeri pótlás** (`db/zzz-stop-waybill-orphan-relink.sql`): a már rátételt kért / megerősített állomások újra sorba állnak, az ütemező a meglévő menetleveleken is elvégzi a rátételt.
- Tesztek: +10 eset (köztük valódi DB: szerkesztés után az azonosító, a gombnyomás és a GPS-cím megmarad); 2263 Jest zöld valós Postgres 16-tal.

## 2026-11-06 — 🏁 Rövid lerakás: a sofőr gombnyomása is „ismert hellyé" teszi a rakodóhelyet (PR #619)
- **Kérés:** a #618 után a mai rebati (Copșa Mică) 5 perces lerakást a rendszer még mindig nem ajánlotta fel. **Ok:** a rövid állás csak ismert helyen jelölt; ismert hely eddig csak irodai elfogadásból / biztos vagy megerősített testvér-állomásból / pontos cég-geokódból lett — a korábbi rebati lerakások viszont csak „javaslat" állapotban voltak, a „Rebat" nevet a térkép nem ismeri.
- **Új** (`lib/stopMatch.js` `pressSites` / `pointAt`): ugyanannak a helynek a többi állomásánál a sofőr „kész" (ennek hiányában „odaértem") gombnyomásának pillanatában álló kamion helye is ismert hely — ha legalább két állomás gombnyomása ugyanott (300 m) volt, vagy a gombnyomás helye egyezik az állomás GPS-ből felismert helyével. Menet közben megnyomott gomb nem számít (félrenyomás-védelem). A runner a testvér-állomásokra hívja (`matchOrder`).
- Tesztek: +5 eset; 2254 Jest zöld valós Postgres 16-tal.

## 2026-11-06 — 🏁 Rövid lerakás ismert helyen is felismerve → a sofőrnek felajánlva (PR #618)
- **Kérés:** a sofőr ma reggel 5 perc alatt leürített (Copșa Mică, Rebat), de a rendszer nem ajánlotta fel a gomb pótlását. **Ok:** a felismerő csak a legalább 20 perces állást vette rakodásnak (rövidebbet csak pihenő után).
- **Új szabály** (`lib/stopMatch.js` `siteStops`): **ismert rakodóhelyen** (helymemória, a fuvar már megerősített / biztos, azonos helyű állomása, vagy a tervezett cég pontos — nem a település-középpontra eső — geokódolt helye, 300 m-en belül) a **≥ 2 perces** állás is jelölt; ha utána a kamion továbbment, ott rakodott. A kapunál várakozás + rámpa (15 percen belül) egy látogatás. A tisztán forgalmi megállás (úton, járó motorral, manőver nélkül, 4 percnél rövidebb) kimarad. A rövid állás ismert helyen csak kis levonást kap (`short_site` −4), így azonos helyen a hosszabb állás elsőbbséget kap.
- **Sorrend-korlát** (`before_prev` −60): az előző állomások legkésőbbi „kész" ideje előtt (30 perc tűréssel) véget ért állás nem lehet ez az állomás — ugyanarra a helyre többször járó fuvarnál a korábbi látogatás nem „lopja el" a mostanit.
- Biztos találatnál a meglévő gomb-pótlás (`lib/stopAutoEvents`) beírja az érkezést/kész-t, a sofőr a következő belépéskor leokézza vagy javítja. Env: `STOP_MATCH_SITE_MIN_MINUTES` (alap 2). Iroda: új jel-feliratok (`sa.sig.shortSite`, `sa.sig.beforePrev`, RO+HU), cache-bust `?v=20261106sitestop`.
- Tesztek: +10 eset (`tests/unit/stopMatchSiteStop.test.js`: ismert hely nélkül / máshol / 1 perc / forgalmi megállás nem jelölt; párosítás „biztos" + gomb-pótlás; a fuvar testvér-állomása mint ismert hely; csak javasolt testvér nem elég); 2249 Jest zöld valós Postgres 16-tal.

## 2026-11-06 — 🛣️ Útvonal-eltérés szakaszonként: volt-e rövidebb kamionos út + kényszerű kitérők leszámítva (PR #617)
- Az ellenőrzés már nem az egész út km-ét veti össze egy tervvel, hanem **szakaszonként** (valós, GPS-ből felismert állomás → következő állomás) a ténylegesen megtett km-et a HERE 40 t-s kamion-útvonal km-ével ugyanarra a két pontra (`lib/routeDeviation.js` `segmentChecks`/`judgeSegment`, `CALC_VERSION` 4 → a régi eredmények magától újraszámolódnak).
- Ítélet szakaszonként: tűrés max(1 km, 3 %); ha több, a szakasz megjelölve **többlet-km + többlet-idő + többlet-üzemanyag (jármű L/100 km) + becsült többlet-útdíj (az ország €/km rátájával)** adatokkal. Ha a sofőr útja nem hosszabb, rendben van.
- **Kényszerű kitérők nem számítanak eltérésnek** (`excursions`): a tervtől > 1 km-re letért futam, ha benne ≥ 10 perc állás vagy tankolás van (tankolás / szünet / napi pihenő / parkoló); a leszámítható km felülről korlátos (2 × a legnagyobb letérés + 2 km), így egy hosszú rossz utat egy rövid megállás nem ment fel.
- Új oszlop `order_route_deviation.extra_km` (`db/zzz-route-dev-segments.sql`); a statisztika, a sofőr-verseny, a riasztások és a lista a többlet-km-et használják (régi soroknál a nyers különbség). Térkép: szakasz-tábla + ⛽/☕/🛏️/🅿️ jelölők a kitérőknél. i18n `rdm.*` (RO+HU), cache-bust `?v=20261106segdev`.

## 2026-11-06 — ↩️ Biztonsági mentés visszaállítása gombnyomásra, előnézettel (PR #616)
- **Cél:** ha támadás/hiba miatt adat törlődik, az Admin a mentés-listából egy gombbal visszahozza. **Biztonságos alap:** CSAK a mentésben meglévő, de az adatbázisból hiányzó (törölt) sorok jönnek vissza — semmit nem töröl, nem ír felül, a mentés óta keletkezett új adat megmarad; többször is futtatható.
- **Folyamat** (Integrációk → 🛡️ kártya, mentés-sor „↩️ Drive-ról" / „↩️ VallorSoft"): letöltés a Drive-ról → teljes visszafejtés + hitelesség-ellenőrzés ÍRÁS NÉLKÜL → **előnézet** (táblánként hány sor hiányzik) → megerősítés a `RESTAURARE` szó beírásával → beszúrás a külső kulcsok szerinti sorrendben (szülő előbb), `ON CONFLICT DO NOTHING`, hibás kötegnél soronként + második menet.
- **Új:** `services/companyRestore.js` (`analyze`/`restoreMissing`/`topoOrder`/`toParam`), `lib/googleDrive.js` `downloadFile`, `handlers/backup.js` `backupRestorePreview`/`backupRestoreStatus`/`backupRestoreConfirm`, migráció `db/company-backup-restore.sql` (`company_backup_restores` feladat-napló — több Fly-gépen is követhető).
- Valós Postgres 16-on végigpróbálva (mentés → fuvarok/állomások/ügyfél törlése + új fuvar → 5 sor vissza, JSONB megőrizve, új fuvar megmaradt, 2. futás 0 hiányzó, idegen cég kulcsával nem nyitható). Tesztek: +12 eset; 2227 Jest zöld.
- **Még nincs:** különbség-mentés (most éjjelente teljes mentés), módosított sorok visszaállítása, olvasható ZIP-export, developer-oldali visszaállítás teljesen törölt céghez.

## 2026-11-06 — 🛡️ Cégenkénti éjszakai biztonsági mentés Google Drive-ba (PR #615)
- **Cél:** ha támadás/hiba miatt adat törlődik, legyen teljes, friss másolat. Minden éjjel (a cég által beállított órában, alap 02:00 Europe/Bucharest) a cég ÖSSZES adatáról — minden `company_id`-s tábla (106 tábla: fuvarok, állomások, menetlevelek, dokumentumok + fotók base64-ben, GPS-útvonalak, számlák…), a sofőr-e-mailhez kötött naplók (határátlépések) és maga a cég-sor — titkosított pillanatkép készül.
- **Hova:** (1) a cég SAJÁT Google Drive-jára, ha az Admin összekötötte (Integrációk → 🛡️ Biztonsági mentés; „VallorSoft – Backup" mappa; onnan mi nem törlünk, csak ha a cég megőrzési korlátot állít: örökre/1 év/6 hó/3 hó); (2) a VallorSoft saját Drive-jára (developer → 🛡️ Biztonsági mentés fül; minden aktív cégről; 30 nap után automatikusan törlődik).
- **Új:** `db/company-backup.sql` (`company_backup_settings`, `company_backup_runs`), `lib/googleDrive.js` (OAuth2 + Drive v3, függőség nélkül, `drive.file` jogosultság), `lib/backupFile.js` (`.vsbk`: gzip NDJSON, AES-256-GCM, cégenkénti HKDF-kulcs — `lib/crypto.deriveKey`), `services/companyBackup.js` (táblák felderítése, lapozott mentés, feltöltés, megőrzés, ütemező 10 percenként), `routes/backup.js` (OAuth connect/callback, munkamenethez kötött egyszeri state), `handlers/backup.js` (`backupGetStatus`/`SaveSettings`/`Disconnect`/`RunNow`, `devBackupStatus`/`VsDisconnect`), `public/backup-card.js`, funkció-kapcsoló `drive-backup`.
- **Beállítandó:** Fly.io secret `GOOGLE_OAUTH_CLIENT_ID` + `GOOGLE_OAUTH_CLIENT_SECRET`; a Google Cloud konzolban redirect URI: `https://vallorsoft.fly.dev/api/backup/google/callback`; a hozzájárulási képernyőt „In production"-re kell állítani (Testing módban a token 7 nap után lejár). Enélkül a kártya „nincs beállítva" jelzést mutat, az ütemező nem fut.
- **Következő kör (2. PR):** különbség-mentés (új/módosított/törölt), gombnyomásos visszaállítás előnézettel, olvasható ZIP-export.
- Tesztek: +21 eset (`tests/unit/companyBackup.test.js`); valós Postgres 16-on 2215 Jest zöld + próba-mentés (106 tábla, visszafejtve).

## 2026-11-06 — 📍 „Fel- és lerakóhelyek GPS-ből" az Adminisztrációban (PR #614)
- A korábbi Flotta → „Tényleges címek (GPS)" menüpont teljes egészében (lista, térkép, beállítások, pontosság) átkerült az **Adminisztráció** főmenübe, admin + manager konzolon.
- Érthetőbb név: HU „📍 Fel- és lerakóhelyek GPS-ből", RO „📍 Locuri de încărcare / descărcare din GPS"; az oldal címe „… — ellenőrzés és menetlevélre írás"; a fuvar-adatlap blokkja és a funkció-katalógus (developer kapcsoló, csoport: Adminisztráció) is így hívja.
- Csak menü/elnevezés — a `stop-address` kulcs, a funkció-kapcsoló és a működés változatlan. Cache-bust `?v=20261106saadm`.

## 2026-11-06 — ⏰ Elfelejtett állomás-gomb: óránkénti keresés nappal, éjfél után egyszer (PR #613)
- **Ok:** a legtöbb fuvaron csak dátum van, pontos idő nem — egy egyszeri (vagy 6 óránkénti) futás nem kapta el időben, ha a sofőr elfelejtette megnyomni a gombot.
- **`lib/stopMatchRunner.js` `PRESS_DUE_SQL` (a `pickQueue`-ban):** a belső sofőrös fuvar sofőr által le nem zárt állomását (`done_at IS NULL`) a tervezett dátumától kezdve **nappal 8–19 h között óránként** újranézi (helyi idő, Europe/Bucharest); ha estig nincs meg, **éjfél után egyszer** (esti lerakás), majd másnap nappal újra óránként — amíg a sofőr meg nem nyomja vagy a GPS-ből pótlódik, legfeljebb 14 napig a tervezett dátum után. Csak bekapcsolt automatikus pótlásnál (`stop_match_settings.auto_events`). A pótlás és a sofőr-jóváhagyás a meglévő úton (`applyAutoEvents` → sofőr belépéskor átnézi).
- A „most" paraméter (`pickQueue(limit, now)`) → valós Postgres 16-on 9 időpont-esettel ellenőrizve (11:10 igen / 10:30 nem / este nem / 00:30 igen / 03:00 nem / 08:05 igen / dátum előtt nem / lezárva nem / 15 nap után nem). Tesztek: +3 eset; 2119 Jest zöld.

## 2026-11-06 — 🔁 Elvetett tényleges cím → új találat + ráírás a menetlevélre koordinátával (PR #612)
- **Ok:** a GPS-ből kinyert fel-/lerakási címek többsége helyes volt, de az irodában elvetett (✕) címeknél a rendszer csak jelölteket kínált, új helyet nem választott, és a menetlevélen az eredeti tervezett cím maradt.
- **`lib/stopMatchRunner.js` `matchOrder`:** elvetett állomásnál a motor az elvetett hely(ek) nélkül a legjobb jelöltet választja (de nem a fuvar egy másik állomásának helyét), „javaslat" státusszal (`match_source='retry'`) elmenti, és a menetlevélre is ráírja (`wb.applyStop`) a koordinátás címmel (`formatAddress` → „… (lat, lng)"). Az elvetett helyek a `match_detail.rejected_pts`-ben gyűlnek (max. 20): oda később sem tesszük vissza, és az új találat soha nem lesz magától „biztos" (kézi megerősítés kell). Ha nincs megfelelő jelölt, az elvetés marad (a menetlevélen az eredeti cím).
- **Migráció `db/zzz-stop-rejected-retry.sql`:** a már elvetett állomások fuvarjai egyszer újra sorba kerülnek, így ezek is új találatot kapnak.
- **UI:** „🔁 Új hely az elvetés után" jelvény a Tényleges címek listán; elvetéskor új toast-szöveg (RO+HU). Cache-bust `?v=20261106rejretry`. Tesztek: +5 eset (`tests/unit/stopRejectedRetry.test.js`); 2116 Jest zöld.

## 2026-11-06 — 💾 HERE-útvonal egyszer számolva, tárolva + hiba esetén 3 mp-enként újra (PR #611)
- **Tartós tárolás** (`db/zzz-here-route-cache.sql`, `here_route_cache`): a `lib/routeEstimate.js` `estimateRoute` minden sikeres HERE kamion-útvonalat (cég + pontok 5 tizedesig + kamion-paraméterek kulcsán, a szakaszok flexpolyline-kódolással) elment; ugyanarra a pont-sorozatra onnantól mindig a tároltat használja, új HERE-hívás nélkül (`cached: true`). Közös minden útvonal-számításnak: fuvar-km, útvonal-eltérés, menetlevél-terv, útdíj, AI-chat árajánlat, beérkező megrendelés.
- **Újrapróbálás 3 mp-enként:** átmeneti hibánál (hálózat, időtúllépés, 429, 5xx) a háttér-számítás (fuvar-km, útvonal-eltérés, menetlevél) 3 mp múlva elölről kezdi, max. 10×; ha így sem sikerül, a következő ütemező-körben újra (a korábbi 6 órás szünet csak végleges hibánál marad, pl. „nincs kamion-útvonal"). A fuvar-kiírás km-mezője ugyanígy 3 mp-enként újrapróbál (max. 20×, kiírja: „újrapróbálás 3 mp múlva n/20"), amíg a pontok nem változnak.
- Kulcs-hiba / „nincs útvonal" nem ismétlődik (felesleges HERE-költség nélkül). Tesztek: +5 eset; 2111 Jest zöld.

## 2026-11-06 — 🚫 OSRM-becslés teljesen kivéve: útvonal-km/terv KIZÁRÓLAG HERE kamionnal (PR #610)
- **Ok:** az autós OSRM km/idő kamionra félrevezető — inkább ne legyen adat, mint rossz adat.
- **`lib/routeEstimate.js`:** az `estimateRoute` HERE-kulcs nélkül `NO_HERE` hibát dob (RO üzenet az okkal), OSRM-hívás sehol; új `requireHere`/`noHereError`/`hereOnSql`. Az útvonaltervező (`rpPlanRoute`, régi `calculateRoute`) is HERE nélkül hibát ad (a `planOsrm`/`osrmLeg`/`orsLeg` törölve).
- **Ütemezők:** fuvar-km (`orderRouteKm`), útvonal-eltérés (`routeDeviation`), menetlevél-terv (`waybillRoute`) csak HERE-kulcsos cégnél fut; HERE nélkül „nincs adat — HERE kell" (`reason: no_here`) jelenik meg a térképen (a GPS-nyomvonalat sem tölti be feleslegesen).
- **Migráció `db/zzz-drop-osrm-route-results.sql`** (idempotens, valós Postgres 16-on verifikálva): a tárolt nem-HERE eredmények törlése — útvonal-eltérés + menetlevél-terv → `no_data/no_here`, a fuvar automata OSRM-km-je törölve (kézi km marad; `prev_km` alapján a HERE-újraszámolás pótolja). HERE-kulcsos cégnél az ütemező HERE-rel újraszámol.
- Az útdíj-becslés (`computeOrderToll`) is HERE-útvonalra épül — HERE nélkül hibát ad. A GPS-nyomvonal útra illesztése (valós megtett km mérése) változatlan.
- Tesztek: `routeEstimateHereTruck` + `routeDevGuards` frissítve (NO_HERE eset, prev_km felülírás); 2106 Jest zöld.

## 2026-11-06 — 🚛 OSRM helyett HERE: a régi OSRM-eredmények újraszámolása + az OSRM-ok kiírása (PR #609)
- **Gyökér:** a #605 óta az új számítás HERE kamionnal (40 t) megy, de a KORÁBBAN (OSRM-mel) kiszámolt fuvar-km (`orders.route_geo`) és menetlevél-terv (`waybill_route_check`) nem számolódott újra, mert az állomás-lista nem változott (`sig` azonos) → a régi OSRM-érték maradt.
- **Újraszámolás:** az eredmény mostantól tárolja a forrását (`src`); HERE-kulcsos cégnél a nem HERE-rel készült régi eredményt az ütemező automatikusan újraszámolja (`lib/orderRouteKm.js` `pickQueue` + `computeForOrder`, `lib/waybillRoute.js` `pickQueue`). A kézzel beírt km-et továbbra sem írja felül. (Egyszeri HERE-hívás régi fuvaronként/menetlevelenként.)
- **Miért OSRM?** — az `estimateRoute`/`routeChain` visszaadja az okot (`free_reason`: nincs HERE-kulcs / kikapcsolva / ingyenes szolgáltató / hiányzó kulcs / a kulcs nem olvasható). A fuvar-kiírás km-jelzése, az útvonal-eltérés térkép és lista kiírja.
- Teszt: `tests/unit/routeEstimateHereTruck.test.js` (+2); cache-bust `?v=20261106osrm`.

## 2026-11-06 — 🔗 Útvonal-eltérés: több fuvaros út egy tervbe fűzve, a köztes üres km-rel (PR #608)
- **Probléma (CMD-2026-0053):** a kamion egy úton több fuvart vitt. A fuvar terve csak a saját állomásait kötötte össze, a lerakó → következő (más fuvarhoz tartozó) felrakó közti szakasz kimaradt. Így a terv 1724 km lett, a valós, helyes megtett km pedig 2842 km. A #607 ezt „Nincs adat"-ra tette — most helyesen számol.
- **`lib/routeDeviation.js` `checkOrder` → `_collectTrip` + `tripStops`:** ha ugyanaz a kamion a fuvar ablakában más fuvar állomásán is járt, azt is az útba fűzi (az ablakot kiterjesztve, amíg nincs több átfedés, max. 12 fuvar). Az összes állomás IDŐRENDBEN, a köztes üres szakaszokkal együtt kerül a tervbe (`routeChain`, HERE kamion 40 t, 20 pont fölött darabolva). Az eredmény az út minden fuvarjára mentődik (`detail.group`, `group_key`, `loaded_km`/`empty_km`).
- **Statisztika:** a sofőr-verseny (`driverBoard`) és az összesítés (`summarize`) az egy útba fűzött fuvarokat csak egyszer számolja.
- Ha az út valamelyik másik fuvarjának állomása bizonytalan → továbbra is „Nincs adat" (`overlap`).
- **Térkép:** „🔗 Cursa face parte dintr-un drum…" sor a fuvarszámokkal + „ebből üres" km.
- **`CALC_VERSION` 3:** a régi eredmények automatikusan újraszámolódnak. Teszt `tests/unit/routeDevGuards.test.js` (7 eset), cache-bust `?v=20261106trip`.

## 2026-11-06 — 🛡️ Útvonal-eltérés: nincs hamis eltérés megbízhatatlan vagy átfedő fuvarnál (PR #607)
- **Gyökér (CMD-2026-0053 eset):** a Ploiești → Copșa Mică fuvarra 155 órás ablak, 2842 km GPS-km és +64,9% „eltérés" jött ki. A fuvar első állomásának indulásától az utolsó érkezéséig mért GPS-km akkor is ehhez a fuvarhoz számított, ha a kamion közben más fuvarokat csinált, vagy egy állomás rossz napra lett párosítva.
- **`lib/routeDeviation.js` `checkOrder` — három védőkorlát a HERE-hívás ELŐTT:**
  - csak `auto`/`confirmed`/`suggested` és nem kézi megerősítésre váró állomásokból számol (`reason: 'unreliable'`);
  - ha egy állomás GPS-ideje több mint 12 órával eltér a sofőr gombnyomásától → `reason: 'time'`;
  - ha ugyanaz a kamion az ablakon belül más fuvar állomásán is járt → `reason: 'overlap'` + az érintett fuvarszámok (`_overlapping`).
- Ilyenkor az állapot „Nincs adat", a térkép az okot írja ki (és nem rajzol félrevezető valós utat), és a fuvar nem kerül be a sofőr-versenybe.
- **`CALC_VERSION` (2):** a `pickQueue` a régi számítású sorokat automatikusan újraellenőrzi → a hibás régi eredmények maguktól javulnak. 3 új i18n kulcs (`rdm.nd*`), cache-bust `?v=20261106devfix`; teszt `tests/unit/routeDevGuards.test.js` (5 eset).

## 2026-11-06 — 🚛 Fuvar-kiírás: a km HERE 40 t-s kamionnal, látható jelzéssel (PR #606)
- A fuvar-kiíró (és -szerkesztő) automata km-je a `orderRouteEstimate` → `routeChain` → `estimateRoute` úton **HERE kamion-routinggal, 40 t-val** számol (PR #605). Új: a km mező alatt jelzés — „🚛 HERE · kamion 40 t", HERE-kulcs nélkül „Ingyenes becslés (autós)", hibánál piros „⚠️ Az útvonal nem számolható: …" (eddig a hiba csendben elnyelődött).
- Az ellenőrző lap (6. lépés) szakasz-fejlécén is ott a „🚛 HERE · kamion 40 t". `routeChain`/`orderRouteEstimate` visszaadja a `source`-t. 3 új i18n kulcs (`cs.rm.src*`), cache-bust `?v=20261106here40`; +2 teszt.

## 2026-11-06 — 🚛 Útvonal-becslés kizárólag HERE-rel, 40 t-s kamionra (PR #605)
- **`lib/routeEstimate.js` `estimateRoute`** (a közös becslő: fuvar km, több állomásos lánc, beérkező megrendelés, útdíj, menetlevél teljes útja, útvonal-eltérés terve, AI-chat): HERE-kulcsos cégnél **egyetlen HERE Routing v8 hívás `transportMode=truck`-kal, 40 t-s EU szerelvénnyel** (`tollProvider.TRUCK_DEFAULTS`: 40 000 kg, 4 m, 16,5 m, 2,55 m, 11,5 t/tengely, 5 tengely, 1 pótkocsi); a köztes pontok `via`-ként, a szakaszok = legek. **HERE-hibánál nincs autós (OSRM) tartalék** — a kamionra hibás km nem kerül be. OSRM csak HERE-kulcs nélküli cégnél fut. Válasz-mező `source: 'here-truck'|'osrm'`.
- **Útvonal-eltérés** (`lib/routeDeviation.js` `plannedRoute`): a közös becslőt használja (a jármű saját súlya helyett is 40 t); a külön HERE-hívás + OSRM-tartalék megszűnt.
- **Útdíj „Pontos (HERE)"** (`lib/orderToll.js`): a HERE-hívás is 40 t-s kamion-paraméterekkel megy (eddig a HERE saját alapértékeivel).
- **Útvonaltervező** (`rpPlanRoute`): mindig kamion-mód, alapból 40 t (a panelen módosítható); HERE-hibánál hibaüzenet, nincs autós tartalék. Teszt: `tests/unit/routeEstimateHereTruck.test.js` (3 eset).

## 2026-11-06 — 🔁 Tényleges címek heti újraellenőrzése 150 pontig + kézi megerősítés 10 próba után + heti pontosság-mérés (PR #604)
- **Heti újraellenőrzés** (`lib/stopMatchRunner.js`): minden, az iroda által még el nem döntött állomást, amelynek pontszáma 150 alatt van, a rendszer hetente újraelemez (új GPS-adat, tanult helyek, frissebb cím-adatok). **10 sikertelen újraellenőrzés után kézi megerősítésre** kerül (`order_stops.needs_manual`); ilyenkor a „biztos" jelölés lekerül róla, így automatikus menetlevél-rátétel és gomb-pótlás sem épül rá. Ha közben eléri a 150 pontot, a jelzés magától lekerül. Küszöbök: `STOP_RECHECK_TARGET`/`_MAX`/`_DAYS` (alap 150 / 10 / 7 nap). Migráció `db/zz-stop-recheck.sql`.
- **Ha egy cím helye érdemben változik** (> 50 m), a fuvar útvonal-eltérése és a fuvart tartalmazó menetlevelek teljes útja is újraszámolódik (`invalidateRoutes`).
- **A pontosság-mérés havi helyett heti** (ISO-hét, pl. `2026-W45`).
- Tényleges címek fül: soronként „🔁 Újraellenőrzés N/10 · következő dátum" vagy „✋ Kézi megerősítés kell"; új szűrő „Kézi megerősítésre vár" + kattintható számláló. Teszt: `tests/unit/stopRecheck.test.js` (8 eset); valódi Postgres 16-on a 10 heti kör végig ellenőrizve.

## 2026-11-05 — 🛣️ Teljes km sorrendben: fuvar (első felrakó → utolsó lerakó, üres km-mel) + menetlevél (Plecare → Sosire) (PR #603)
- **Fuvar km**: minden fel-/lerakó pont a fuvaron belüli sorrendben, az első felrakótól az utolsó lerakóig — benne a lerakó → következő felrakó üres szakasz is (pl. Ploiești fel → Copșa Mică le → Arad fel → Copșa Mică le). Szakaszonként rakott / üres jelzés, összesítve rakott és üres km (`orders.route_geo.legs/loaded_km/empty_km`). A fuvar `km`-je csak akkor íródik, ha üres vagy korábban is automata volt (kézi érték nyer).
- Közös `lib/routeChain.js` (`classifyLegs` — több lerakós fuvarnál a lerakók közti szakasz rakott marad; `routeChain` — 20 pont fölött darabolva). A fuvar-kiírás ellenőrző lapján a szakaszok „rakott / üres" címkét kapnak + Σ sor.
- Javítva: a mentett útvonal eddig max. 9 pontot tartott meg (`sanitizeRouteGeo`), az e-mailből jóváhagyott fuvar pedig csak az első felrakó → első lerakó km-ét számolta — most minden pont. Az útvonal-becslés 20 pont fölött is működik.
- Új háttér-számítás `startOrderRouteKmScheduler` (`lib/orderRouteKm.js`): ahol az állomás-lista változott (CSV-import, chat, sablon, szerkesztés), ott újraszámol; geokód-hibánál 6 órás szünet.
- **Menetlevél teljes útja** (`lib/waybillRoute.js`, `waybill_route_check`): Plecare → a menetlevél összes fel-/lerakója a rögzített sorrendben → Sosire; tervezett km rakott / üres bontással, összevetve a km-óra (záró − kezdő) és a GPS szerinti km-rel. A pont helye a GPS-ből felismert tényleges hely, ha van. A FUVARLEVELEK „🛣️ Útvonal" térképe ezt mutatja (rakott kék, üres szürke pontozott, valós zöld, szakasz-táblázat, 🔄 újraszámolás); a fuvarokra kattintva fuvaronkénti nézet. Teszt: `tests/unit/routeChainKm.test.js` (17 eset).

## 2026-11-05 — 🏁 Sofőr-verseny: útvonal-fegyelem a Statisztikában (többlet-km, többlet-idő, rangsor) (PR #602)
- Statisztika 2.0 → 👥 Emberek → új „🛣️ Útvonal-verseny" fül: sofőrönként ellenőrzött fuvarok, eltéréses fuvarok (db / %), terv / GPS km, többlet-km, 100 tervezett km-re jutó többlet (sáv + eltérés a cég-átlagtól), megtakarított km, terven kívüli km aránya, többlet menetidő, becsült többlet-üzemanyag (jármű névleges fogyasztásával, alap 30 L/100 km), átlagsebesség.
- Rangsor 🥇🥈🥉: 100 tervezett km-re jutó többlet-km (kevesebb = jobb), majd eltérés-arány; min. 3 ellenőrzött fuvar kell (kevesebbel „kevés adat", rang nélkül). Kiemelések: legjobb útvonal-fegyelem, legtöbbet a terven, legtöbb megtakarított km, eltérés nélküli sofőrök. Cég-szintű KPI-k, kereső, 🆚 összehasonlítás (max. 5 sofőr), CSV-export, sofőrönként 🗺️ az időszak fuvarjai térképen.
- Többlet menetidő: mért menetidő − tervezett menetidő (az új ellenőrzések a HERE/OSRM menetidejét is tárolják); régebbi fuvarnál a többlet-km-ből becsülve (≈ jelölés).
- `lib/routeDeviation.js` `driverBoard`/`driverLeaderboard`/`extraHours`/`backfillStats` (a régebbi ellenőrzések mutatói a GPS-naplóból, háttérben, külső hívás nélkül); `routeDeviationDriverStats` RPC; `routeDeviationMap` új `sofer_email` szűrő. Teszt: `tests/unit/routeDevDriverBoard.test.js` (14 eset).

## 2026-11-05 — 🗺️ Útvonal-eltérés térképen: terv vs. valós út egymáson — fuvarra, menetlevélre, időszakra (PR #601)
- Új `RouteDevMap.open(...)` ablak (`public/route-dev-map.js`): a tervezett útvonal kék szaggatott, a GPS szerinti valós út zöld, a tervtől > 1 km-re letért szakaszok piros vonallal; számozott fel-/lerakó pontok; mindig világos térkép.
- Mutatók: tervezett / megtett km, különbség (km és %), km a terven kívül (+ arány), legnagyobb letérés, teljes időtartam, menetidő, megállások (≥ 5 perc, darab + idő), átlag / max. sebesség. Több fuvarnál összesítés: többlet-km (csak eltéréseseknél), megtakarított km, eltéréses fuvarok száma; a listában fuvarra kattintva arra közelít, a többi halványul.
- Megnyitás: fuvar ⋯ menü „🛣️ Útvonal-eltérés térképen" (lezárt fuvaron), FUVARLEVELEK sor „🛣️ Útvonal" (a menetlevél összes fuvarja), Tényleges címek → útvonal-eltérés kártya (soronként 🗺️ + „Térkép az időszakra", a kártya dátum- és státusz-szűrőjével, max. 40 fuvar).
- Szerver: `routeDeviationMap` (`handlers/stopMatch.js`) + `lib/routeDeviation.js` `mapItem`/`trackStats`/`distToLineKm`/`summarize` — a tárolt tervezett nyomvonalra és a GPS-naplóra épül, nincs új külső hívás; a még nem ellenőrzött lezárt fuvar ellenőrzése háttérben indul. Teszt: `tests/unit/routeDevMap.test.js` (13 eset).

## 2026-11-05 — 📊 Pontosság-mérés havonta + 🛣️ útvonal-eltérés + ⏱ tanult rakodási idő + 🧠 tanulás a sofőr javításaiból (PR #600)
- **Havi pontosság-mérés** (`lib/stopMatchAccuracy.js`, `stop_match_accuracy`): a cím-felismerő ütemező havonta cégenként visszaméri a felismerést az elfogadott címeken (írás nélkül, tanult adatok nélkül), és eltárolja: találati arány, „biztos, de rossz", nem talált. Tényleges címek fülön 📊 kártya (havi táblázat + „▶ Mérés most", háttérben). A `scripts/stop-match-backtest.js` ugyanezt a modult használja.
- **Útvonal-eltérés** (`lib/routeDeviation.js`, `order_route_deviation`): lezárt fuvaronként a tervezett km (HERE kamionos, HERE-kulcs nélkül OSRM) az első állomás elhagyásától az utolsóig, a köztes állomásokon át, összevetve a GPS-napló szerint megtett km-rel (km-óra, ha nincs: pont-távolság). Más út, de nem több km (5 km / 3% tűrés) = rendben; többlet = eltérés. A tervezett nyomvonal ritkítva eltárolva a későbbi térképes összevetéshez. 🛣️ kártya a Tényleges címek fülön (szűrő, 🔄 újraellenőrzés) + az anomália-központban (Statisztika → Áttekintés).
- **Tanult rakodási / ürítési idő** (`lib/siteDwell.js`): partner-cégenként a GPS-állás medián ideje (min. 2 minta, pihenő és pillanatnyi megállás nélkül) → a tervezőtábla fuvar-sávjának buborékjában.
- **Tanulás a sofőr döntéseiből** (`handlers/stopAutoEvents.js`): „Rendben" → a felismerés jelei elfogadott visszajelzést kapnak; térképes javítás máshová (≥ 250 m) → elutasított jelek + elvetett hely. Helymemóriát továbbra is csak az iroda ír.
- Javítva a fejlesztés közben: `judge()`-ben a hiányzó GPS-km (JS `null >= 0` igaz) „rendben"-nek számított volna. Teszt: `tests/unit/routeDevAccDwell.test.js` (14 eset); 2107 teszt zöld valós Postgres 16-tal.

## 2026-11-05 — 🧪 Cím-felismerés: fuzz-teszt + visszamérés valós adaton + térkép előtöltés (PR #599)
- `tests/unit/stopMatchRobust.test.js`: 400 véletlen, szándékosan hibás GPS-nap (null sebesség, hiányzó mezők, ismétlődő/hiányzó pontok, NaN) — a motor (`buildCandidates`/`align`), a gomb-pótlás (`planAutoFill`) és a térképes javítás (`dwellNear`) sosem dob, az eredmény mindig érvényes (sorrend, státusz, kész ≥ érkezés; pihenő utáni rövid állás tanult adat nélkül sosem „biztos"). Lefedi a napi pihenő / szünet / pihenő utáni ágakat is.
- `scripts/stop-match-backtest.js` + `matchOrder(..., { dryRun, noMemory, cacheOnly })`: az iroda által elfogadott címeket „helyes válasznak" véve írás nélkül újrafuttatja a felismerést, és kiírja a találati arányt, illetve hányszor lett volna „biztos" egy ROSSZ helyre (ebből fut a gomb-pótlás — 0 felett nem-nulla kilépési kód).
- FIX `lib/mapsProvider.js` `geocode`: a „nem található" geokód-cache 3 nap után lejár (egy átmeneti szolgáltató-hiba eddig örökre rögzült, a település soha többé nem lett meg a cím-felismerésben). Teszt: `tests/unit/geocodeNegCache.test.js`.
- Sofőr: az automatikus rögzítések ablaka megnyitáskor előtölti a térkép-könyvtárat és az első 8 tétel térkép-adatát (sorban, csendesen) → a „Javítás térképen" azonnal nyílik; `preconnect` a cdnjs-re.

## 2026-11-05 — 🛏️ Cím-felismerés: pihenő / szünet után a valódi rakodóhely (PR #598)
- Gond: ha a sofőr a lerakó előtt a város szélén éjszakázott (≥ 9 óra) vagy 45 percet pihent, majd pár km-re csak 2 percet (vagy 1 órát) állt a valódi lerakón, a rendszer a pihenőt választhatta (a 2 perces állás nem is volt jelölt, a 20 perces küszöb alatt).
- `lib/stopMatch.js`: pihenő-felismerés (`daily` ≥ 8 óra vagy éjszakai ≥ 6 óra; `break` 30–75 perc, gyújtás ki, manőver nélkül, út mellett). Pihenő után 6 / 3 órán belül, 0,4–30 km-re lévő rövid (≥ 2 perces) állások is jelöltek (`microStops`; az úton álló, manőver nélküli forgalmi megállás kiszűrve). Ha a pihenő után a közelben — a tervezett helyhez legalább olyan közel — még megállt: a pihenő −35 / −25 pont (`rest_then_moved` / `break_then_moved`), az utána következő állás +14 (`after_rest`, ha ≤ 30 km a tervezett településtől), és a rövid állásnál nincs „rövid állás" büntetés. Az ilyen hely sosem „biztos" (`auto`) — kivéve helymemória / tervezett cég / POI-név egyezésnél —, így a sofőr-gomb pótlása sem fut belőle.
- Iroda: a jelöltek mellett 🛏️ napi pihenő / ☕ szünet / ➡️ első megállás a pihenő után jelvény + új jel-feliratok. `db/zz-stop-rest-requeue.sql`: az utolsó 60 nap nem lezárt fuvarjai újraszámolódnak (háttérben; confirmed / rejected érintetlen). Teszt: +4 eset (`tests/unit/stopMatch.test.js`).

## 2026-11-05 — 🤖 Elfelejtett állomás-gomb: a rendszer pótolja GPS-ből, a sofőr belépéskor leokézza / javítja (PR #597)
- Ha a cím-felismerés egy állomásnál BIZTOS (`auto`), a kamion már elhagyta a helyet (utána még van GPS-mozgás, ≥ 15 perce), de a sofőr nem nyomta meg az odaértem / felraktam / leürítettem gombot, a háttér-ütemező beírja helyette: érkezés = GPS-állás eleje, kész = vége (`lib/stopAutoEvents.js` `planAutoFill`/`applyAutoEvents`, a `stopMatchRunner.matchOrder` végén). Csak sorrendben (kihagyni nem lehet), a sofőr gombnyomása sosem íródik felül és a későbbi gombnyomás felső korlát; a státusz ugyanúgy lép (első felrakó → In Curs, utolsó lerakó → Finalizat); push az irodának. A sorba kerülnek a már lejárt felrakó-dátumú `Alocat` fuvarok is (ha a sofőr az elsőt is elfelejtette).
- Sofőr: belépéskor (és az appba visszatérve) felugró `#autoStopModal` (`public/sofer-auto-stops.js`) — sorban az automatikusan rögzített lépések; ✓ Rendben / ✓ Mind rendben / ⏱ idő-javítás / 🗺️ térképes javítás (a kijelölt helyen talált GPS-állás ideje lesz az új idő; a hely javaslatként az irodához kerül). Szerver: `handlers/stopAutoEvents.js`.
- Iroda: Tényleges címek fülön 🤖 jelvény (vár / jóváhagyta / javította), és kapcsoló a beállításoknál (alap: be). Migráció `db/zz-stop-auto-events.sql`. Teszt: `tests/unit/stopAutoEvents.test.js` (17 eset).

## 2026-11-05 — 📍 Útvonaltervező: koordináta is beírható (HERE is felismeri) (PR #596)
- Az útvonaltervező (és minden cím-autocomplete) pont-mezőjébe koordináta is írható: `45.12345, 25.45678` · `45.123 N, 25.456 E` · `45°07'23"N 25°27'21"E` · tizedesvesszős `45,123 25,456` · Google/HERE/OSM térkép-link. A pont azonnal felkerül a térképre (kiválasztás nélkül is), a listában a cím „cím (lat, lng)" formában jelenik meg.
- Közös felismerő `public/coord-parse.js` (kliens+szerver, `lib/coordParse.js`); a `mapsProvider.geocode` koordinátánál külső hívás és díj nélkül tér vissza, az új `reverseLabel` HERE-kulcsos cégnél HERE revgeocode-dal, egyébként Photonnal ad címet. Bekötve: `rpAcSearch`/`rpPlanRoute` (HERE routing a pontos koordinátát kapja), `mapsProvider.autocomplete`, `routeEstimate.geocodeCached`, `routePlannerHandlers.geocodeFree`. Csak-egész számpár (pl. házszám) nem koordináta. Teszt: `tests/unit/coordParse.test.js`.

## 2026-11-04 — 🔁 Régi tényleges címek átírása koordinátás formára (PR #595)
- A korábban felismert / megerősített címek (cégnévvel, koordináta nélkül) automatikusan az új formára íródnak: cégnév nélkül + „(lat, lng)" 5 tizedessel. Kézzel írt cím szövege megmarad, mögé kerül a koordináta. A megerősített (vagy menetlevélre kért) állomásnál a menetlevél pontja is frissül (az eredeti cím a `loc_planned`-ben marad; irodában kézzel átírt pont érintetlen).
- `lib/stopMatchRunner.js` `upgradedAddress` + `upgradeAddressFormat` (csak a cache-elt reverse-geokódot használja, külső hívás nincs; idempotens — a már koordinátás címet nem fogja meg), a cím-felismerő ütemező minden körben lefuttatja (200/kör). Elvetett állomás kimarad. Teszt: `tests/unit/stopAddressFormat.test.js`.

## 2026-11-04 — 📄 Kézi megerősítés → menetlevél; cím cégnév helyett pontos koordinátával (PR #594)
- A Tényleges címek fülön minden kézi megerősítés (✓ elfogadás, jelölt választása, térképes „Itt volt", kézi cím) azonnal a menetlevélre is rákerül (felülírja a pont címét; ha még nincs menetlevél, a később beküldöttre az ütemező teszi rá). Elvetésnél a már rátett cím visszaáll.
- A felismert cím mostantól cégnév NÉLKÜL készül (a környező cég neve gyakran nem az, ahol az autó állt), helyette a pontos koordináta zárójelben: „Str. Fabricii 7, Cluj-Napoca, 400000, Cluj, RO (46.77120, 23.62360)". `lib/stopMatchRunner.js` `formatAddress`/`coordText` (a régi cache-sorokból is levágja a nevet); a térképes mentés már nem tesz elé közeli cégnevet.
- i18n `sa.savedWb`/`sa.savedWbLater` (RO+HU), cache-bust `?v=20261104coord`; teszt `tests/unit/stopAddressFormat.test.js`.

## 2026-11-04 — 🏢 Cím-térkép: a kijelölt pont körüli cégnevek + utcanevek (PR #593)
- Ha a térképen pont van kijelölve (zöld „Kiválasztott hely", jelölt, állás vagy kattintás), a pont körüli ~200 m-ben lévő cégek/létesítmények neve feliratként megjelenik a térképen (lila pont + névcímke; rákattintva kiválasztható), a buborékban pedig lista: 🏢 közeli cégek (utca, házszám, távolság) + 🛣️ utcák.
- Forrás: OpenStreetMap (Overpass API, ingyenes, kulcs nélkül), szerveren lekérve és cache-elve (`lib/nearbyPlaces.js`, `handlers/stopMatch.js` `stopMatchNearby`). Térképes mentéskor, ha a cím nem tartalmaz cégnevet, a legközelebbi (≤50 m) cég neve elé kerül.
- i18n `sa.near*` (RO+HU), cache-bust `?v=20261104nearby`; teszt `tests/unit/nearbyPlaces.test.js`.

## 2026-11-04 — 🛰️ Térkép: megnyitáskor a találatra közelít + utcák és nevek a műholdképen (PR #592)
- `public/stop-address.js`: a térkép-ablak megnyitáskor (🗺️ és 🛰️ egyaránt) egyből a kiválasztott pontra közelít (zoom 17); ha nincs, a legjobb jelöltre; csak ha egyik sincs, mutatja a teljes napot. Új ⤢ gomb: a nap teljes útvonala. Kézi napváltáskor a teljes nap látszik.
- Hibrid nézet (mint a Google Térkép): a műholdképen Esri utak/utcanevek (`Reference/World_Transportation`) + település-/helynevek (`Reference/World_Boundaries_and_Places`), ki-be kapcsolható („Utcák és nevek"), + méretarány-vonalzó. Kulcs és díj nélkül, ugyanarról a hostról, mint a műholdkép.
- i18n `sa.mapLabels`/`sa.mapWhole` (RO+HU); cache-bust `?v=20261104hybrid`. Tisztán kliens-oldali.

## 2026-11-04 — 🗺️ Tényleges címek: több jelölt alacsony pontszámnál + kiválasztás térképen a napi útvonalról (PR #591)
- **Kérés:** ha kevés pontszám jut egy helynek, több találatot adjon; ha elvetek egy találatot és nincs más javaslat, térképen lehessen kiválasztani, és mutassa, hol járt az autó az adott napon.
- **Több jelölt** (`lib/stopMatchRunner.js`): nem „biztos" pontnál max. 8 jelölt, a rövidebb (≥ 8 perces) állásokból is (`buildCandidates` `minDwellSec`, `short` jelölés, max. 8 extra reverse-geokód / fuvar). Elvetéskor a fuvar a háttérben újraszámolódik, és az elvetett pont az elvetett hely NÉLKÜLI új jelölt-listát kapja (a döntés marad).
- **Térképes kiválasztás:** új `stopMatchTrack` (Admin/Manager, `company_id`-szűrt) — a jármű adott napi útvonala (útra illesztett vagy ritkított nyers nyomvonal) + megállói + jelöltek + elvetett hely, napváltóval (a tervezett nap −3…+4, ★ = tervezett). A felületen 🗺️ gomb minden soron + a jelölt-panelben; narancs állás / kék jelölt / bárhova kattintás → „Itt volt" → `stopMatchDecide` `map` (koordináta-ellenőrzés, cím reverse-geokódból, az állás érkezés/távozás ideje, helymemória + tanulás).
- **Műholdas térkép:** a kiválasztó ablak csak műholdas réteget használ (Esri World Imagery, kulcs nélkül, max. zoom 20) → látszanak az épületek, rámpák, udvarok; az útvonal ciánkék (illesztett) / sárga (nyers), hogy a műholdképen is kitűnjön.
- **Minden kiválasztott pont műholdon:** a címek melletti 🛰️ (lista, jelöltek, fuvar-adatlap) a műholdas ablakot nyitja a pontra közelítve (zoom 18), zöld „Kiválasztott hely” jelölővel, címmel és az állás idejével, a pont napján (`stopMatchTrack` `focus_actual` / `at`).
- i18n `sa.*` (RO+HU), cache-bust `?v=20261104satview`. +3 teszt, 1962 Jest zöld; valódi Postgres 16 + headless Chromium: elvetés → térkép → állás kiválasztása → `confirmed`/`map`; kontraszt-audit 0 hiba.

## 2026-11-04 — 🧠 Tényleges cím-felismerés: tanul az iroda döntéseiből + azonos nevű települések + késői lerakás (PR #590)
- **Kérés:** amit az iroda elfogad, abból tanuljon a rendszer a többi címnél is; van, amit csak másnap ismer fel → névegyezésnél is legyen találat; azonos nevű település (pl. Malacky SK / BG) esetén az számítson, ahol a jármű állt.
- **Azonos nevű település** (`lib/stopMatch.js`): ha a jelölt hely neve egyezik a tervezett településsel, a geokódolt (esetleg rossz országba mutató) helytől mért távolság nem büntet (`homonym` jelzés); a reverse-geokódra választás (`prescore`) már nem a geokódolt helyre épít, így a valódi állás címe biztosan lekérődik. Névegyezés +20.
- **Késői lerakás:** az időablak +2 nap; névegyezésnél / ismert helynél a −1…+3 napos eltérés nem büntet.
- **Tanulás** (`db/zz-order-stop-learning.sql`): `stop_match_feedback` — jelenként elfogadott/elvetett számláló → cégenkénti súly (0,5–1,5×, csak ≥5 döntés után, `weightsFromFeedback`); `stop_match_bad_places` — elvetett hely: ugyanannál a cégnél −45, máshol ismétlődés (≥2) esetén −20. Elfogadás / elvetés / másik jelölt / 📄 rátétel → visszajelzés; minden döntés után a cég többi nyitott javaslata újraszámolódik (`requeueOpen`, max. 300 fuvar, háttérben). A jelöltek a saját jeleikkel tárolódnak (másik jelölt választásánál azok tanulnak).
- **Felület:** új jel-feliratok (korábban elvetve / gyakran elvetett hely / azonos nevű település) + 🧠 tanulás-magyarázat. Cache-bust `?v=20261104learn`.
- **CargoTrack-mezőpróba eredménye** (a felhasználó képernyőképe): `weight`, `din1–4_working_time` üres, `temperature` = motor hőfok, tahográf nincs → nincs extra jel.
- **Ellenőrzés:** +8 teszt, 1959 Jest zöld; valódi Postgres 16-on 145 migráció + homonim-eset (rossz országba geokódolt település → mégis találat) + elvetés → újrafuttatáskor az a hely nem jön.

## 2026-11-04 — 📄 GPS szerinti cím a menetlevélre: kézi + automatikus rátétel küszöbbel (PR #589)
- **Kérés:** az iroda tehesse rá a felismert tényleges címet a menetlevélre, és legyen kapcsolható, hogy egy pontszám felett ez automatikusan megtörténjen.
- **Új `lib/stopWaybill.js`:** a menetlevél-pont (`fuvarlevelek.puncte[i]`) `stopId`-vel kötődik az állomáshoz; régi pontnál `orderId`+`role`, de csak ha a fuvarnak abból a fajtából egy állomása van. Az eredeti cím a `loc_planned`-be kerül, `loc_source='gps'` jelzi; ↩ visszaállítható; az irodában kézzel átírt címhez nem nyúl. `order_stops.waybill_apply` → a később beküldött menetlevélre is rákerül (ütemező `applyPending`).
- **Beállítás** (`stop_match_settings`, migráció `db/zz-order-stop-waybill-apply.sql`): „Automatikus rátétel" + küszöb (alap 80, 30–200 közé szorítva) — CSAK Admin mentheti; bekapcsoláskor a már felismert, küszöb feletti címek is rákerülnek. A futtató a felismeréskor azonnal rátesz, ha a pont megfelel.
- **Felület** (Flotta → 📍 Tényleges címek): 📄 rátétel (egyben elfogadás) / ↩ levétel soronként, „📄 A menetlevélen" jelvény, tömeges rátétel az időszak elfogadott címeire, beállítás-sáv. Új handlerek: `stopMatchApplyBulk`, `stopMatchSettingsGet/Save`; `stopMatchDecide` `apply`/`unapply` + javítás/elvetés után újra-rátétel.
- **Hibajavítás (régi):** az irodai menetlevél-szerkesztő mentéskor eldobta a pont rejtett mezőit (`stopId`/`orderId`/`role`/`time`) → a pont elveszítette a fuvar-kötést és a Plecare/Sosire óráját. Most `data-meta`-ban megmarad; a GPS-címet jelvény mutatja.
- **CargoTrack-eszköz mezőpróba eredménye** (B104VLR, B144VLR): `weight` és `din1–4_working_time` üres, `temperature` a motor hőfoka, tahográf-mező nincs → extra jel nem használható, a felismerés GPS-alapú marad.
- **Ellenőrzés:** +7 teszt, 1953 Jest zöld; valódi Postgres 16-on: 144 migráció, automatikus rátétel, ↩/📄, később beküldött menetlevél; kontraszt-audit 0 hiba. Cache-bust `?v=20261104wbapply`.

## 2026-11-04 — 📍 Tényleges fel-/lerakási címek a GPS-ből, csak Admin/Manager (PR #588)
- **Kérés:** a kiíráskor gyakran csak városnév kerül a fel-/lerakóhoz; a rendszer ismerje fel a GPS-ből a pontos helyet. A sofőr gombnyomása nem megbízható (akár 2 órával később nyomja), ezért arra nem épülhet.
- **Motor `lib/stopMatch.js`:** a `detectStops` állásaiból telephely-látogatások (≥20 perc, `STOP_MATCH_MIN_MINUTES`; 400 m / 25 perc összevonás), majd a fuvar állomásaival **sorrendtartó párosítás (DP)**. Jelek: helymemória (+45), tervezett cég geokódolt helye (+35), település-távolság/-név, POI-név, úton kívül (illesztett útvonaltól), manőverezés, OSM-környezet (ipari + / kút-parkoló −), dátum, állás-hossz, tankolás (−), saját telephely (−). A gomb csak felső korlát (a „kész" után 45 percnél később kezdődő állás nem lehet). Szintek: `auto` (≥60 pont, ≥12 előny) / `suggested` (≥30) / `unmatched`.
- **Futtató `lib/stopMatchRunner.js` + `startStopMatchScheduler`** (5 perc, körönként 15 fuvar, háttérben): `gps_track_days` (max. 14 nap/fuvar), `maps.geocode` (geo_cache), Nominatim reverse ~11 m-es rácson DB-cache-elve (`geo_reverse_cache`), 1 kérés/1,1 mp. Mentés `order_stops.actual_*` / `gps_arrived_at`/`gps_left_at` / `match_*`; a tervezett `loc`/`firma` érintetlen, a `confirmed`/`rejected` sort az újrafuttatás nem írja felül. Állapot: `stop_match_state` (részleges → 6 óránként újra, max. 12×).
- **Helymemória:** elfogadáskor a hely a `favorite_locations`-be kerül (`source='auto'`, `firma`, `hit_count`) → legközelebb azonnali találat.
- **Felület:** Flotta → 📍 Tényleges címek (GPS) (`public/stop-address.js`, `stop-address` kapcsoló): szűrők, jelek magyarázata, jelöltek, ✓ / ✕ / másik jelölt / ✏️ kézi cím / 🔄 újrafuttatás / visszamenőleges futtatás időszakra / 🛰️ CargoTrack-eszköz mezőpróba (tahográf/tengelysúly/ajtó jel). Fuvar-adatlapon „📍 Tényleges címek (GPS)" blokk. **A sofőr sehol nem látja** (a sofőr-nézetek explicit mezőlistát adnak). GDPR-export kiegészítve. Migráció `db/zz-order-stop-actual.sql` (+ a mirror-trigger csak a releváns oszlopokra fut). RO+HU i18n `sa.*`, cache-bust `?v=20261104stopaddr`.
- **Ellenőrzés:** +12 teszt, 1945 Jest zöld; valódi Postgres 16-on mind a 143 migráció + végponttól végpontig futás (késői gombnyomással is helyes találat, második futásra helymemória); kontraszt-audit 0 hiba.

## 2026-11-04 — 🗺️ FIX: GPS útvonal hosszabb időszakra (1–2 hónap) nem töltött be (PR #587)
- **Gyökér:** a `gpsTrackRange` a még nem útra illesztett napokat (kérésenként 2-t) a válasz ELŐTT illesztette az OSRM-mel; egy nap ~20–25 kérés 1,1 mp-es fair-use szünettel ≈ 30–40 mp, így egy 1–2 hónapos (visszatöltött előzményt tartalmazó) időszak 60–80 mp-ig állt → időtúllépés. A számítás maga 60 napra ~1,3 mp (mérve).
- **Javítás:** az illesztés háttérbe került (`_matchJobs`, járművenként egy futó feladat, kérésenként max. 6 nap); a válasz azonnal megy, az illesztetlen nap addig a nyers GPS-pontokból rajzolódik (`pending_days`, új `match_running`). A kliens csendben, a térkép-nézet megtartásával újratölt 25 mp-enként (max. 8×), amíg az illesztés tart. Ráadás: a pontok összefűzése `push`-sal (nem négyzetes `concat`), az üzemanyag-ellenőrzés újrahasználja a már kiszámolt tartály-szint elemzést. **Szabály:** felhasználói kérésben OSRM-illesztést se await-elj. +1 teszt; 1930 Jest zöld.

## 2026-11-04 — 🔍 Üzemanyag-ellenőrzés a GPS-útvonalon: 3 független mód (PR #586)
- **Kérés:** a kis (pl. 5 literes) hiány is derüljön ki; álló helyzetben is változhat a szint (légrugós tengely, külön emelhető szint); a sofőr által lefotózott tankolási bon legyen a valós adat; ha egy mód elbukik, a többi akkor is számoljon.
- **Új `lib/fuelCheck.js`** (tiszta függvények) + `handlers/gpsTrack.js` `buildFuelCheck` → `totals.fuel_check` (mindhárom külön try/catch-ben):
  1. **Megállók** (`stopCheck`): a megállás ELŐTTI és UTÁNI menet szintje (2–15 km-re a megállótól, normál menetmagasság, fogyasztással korrigálva, járó motoros állás 2,5 L/h levonva) — a parkolás alatti szint (légrugó/dőlés) csak megerősítés. Küszöb 6 L, ≥20 perces állás, tankolásos állás kihagyva.
  2. **Bon ↔ tartály** (`receiptCheck`): a jármű menetleveleinek dízel-bonjai (AdBlue nélkül, időszakon belül) naponként vs. a mért emelkedés; ±1 nap éjféli illesztés; tűrés max(5 L, 3%); státusz hiány/egyezik/több/nem mérhető + GPS-ben látott, bon nélküli tankolás.
  3. **Fogyasztás** (`consumptionCheck`): tartály-szint / számláló / bon-alapú L/100km vs. a jármű saját 6 havi menetlevél-átlaga (fallback névleges); ≥2,5 L/100km eltérésnél becsült többlet-liter; szint-csökkenés vs. számláló eltérés.
- **Felület:** 🔍 „Üzemanyag-ellenőrzés" kártya az összesítő alatt (Flotta → GPS útvonal), kattintható tétel → térkép. RO+HU i18n `gtr.fc.*`, cache-bust `?v=20261104fcheck`. +12 teszt (köztük egy valódi rendszám-normalizálási hiba a menetlevél-lekérdezésben, javítva). 1929 Jest zöld.

## 2026-11-04 — ⛽ FIX: GPS tartály-szint — a lejtős „átfolyás" nem veszteség, tankolás csak ≥ 50 L (PR #584)
- **Gyökér:** a két tartály két szondája lejtőn/billenéskor 15–30 L-t „mozgat"; a felismerő ezt veszteségnek vagy tankolásnak vette (5 hamis veszteség / 8 tankolás egy héten).
- **Javítás (`lib/gpsTrack.js` `levelFuel`, determinisztikus — nem AI):** tankolás csak ≥ 50 L, álló helyzetben (≤ 1 km mozgás), és ha a szint utána nem esik vissza. Veszteség: álló helyzetben ≥ 20 L, menet közben ≥ 40 L a várható fogyasztáson felül, ÉS a következő ~40 km-en (3 órán belül, tankolásig) a fogyasztással korrigált szint mediánja nem tér vissza a csökkenés felére — a lejtő okozta eltérés sík úton visszaáll, így kiesik. Új `moving` jelző a veszteségen. +4 teszt (a régi kóddal mind bukik).

## 2026-11-04 — 🛣️ FIX: GPS-útdíj „importSplitRoute" — sűrű, útra illesztett nyomvonal (PR #583)
- **Gyökér:** a nyomvonal ~150 m-re ritkított nyers GPS-pontokból ment a HERE-nek; a HERE a nyomvonalat útvonal-geometriaként kezeli, a kanyart levágó ritka pontsort nem tudta egyben illeszteni → `importSplitRoute`, a nap elbukott, a felület mégis 0,00 €-t mutatott.
- **Javítás:** a HERE a nap úthálózatra illesztett (OSRM, `gps_track_days.segments`) geometriáját kapja, ~25 m-re sűrítve (`densifyTrace`); még nem illesztett napot előbb illesztünk (`matchAndSaveDay`, max. 5/kérés); 20 000 pont fölött egymásba érő darabok; tartós split → felezés, végül a darabolt útvonalból számol `≈` közelítő jelöléssel. Cache-kulcs új számítási verzióval; a nyers nyomvonalas cache-sor illesztés után újraszámolódik.
- **Hibák menet közben:** a `[lat,lng]` geometria-pontot a belső `_pt` `[idő,lat,lng]`-ként olvasta (minden pont kiesett volna); a beágyazott felezésnél a HERE-hívásszám duplán számolódott (túlszámlázás).
- **Felület:** minden-nap-hibás esetben `—` a 0,00 € helyett, közelítő/hibás napok jelölése, érthető hibaszöveg (RO+HU), a „✓ mentett" sor csak tényleges cache-nél, „Pótkocsik száma (db, nem tengely)" felirat, mentés után frissülő 🚚/⚙ jelölők. Cache-bust `?v=20261104gtoll2`. 1983 Jest zöld (valós Postgres 16).

## 2026-11-04 — 🛣️ Útdíj a GPS-naplóból — HERE Route Import (PR #582)
- Flotta → GPS útvonal: új „🛣️ Útdíj (HERE)" kártya — a jármű két dátum közti, GPS-ben rögzített TÉNYLEGES útvonalára számol útdíjat. `lib/tollProvider.js` `hereTollFromTrace`: `POST /v8/import` → `routeHandle` → `GET /v8/routes/{handle}?return=tolls`; ritkítás (~150 m, álló pontok ki), `importSplitRoute` esetén felezés.
- Kamion-paraméterek: útvonaltervező szerelvény-alap (40 t, 400/1650/255 cm, 11 500 kg/tengely, 5 tengely, 1 pótkocsi) ← jármű adata ← kézi bevitel; opcionális mentés a járműre. Új `vehicles.emission_class` (EURO) → `tolls[emissionType]`, a jármű-szerkesztőben is.
- `handlers/gpsToll.js` (`gpsTollParams`/`gpsTrackToll`): napi cache `gps_toll_days` (`db/gps-toll-days.sql`), `maps_usage` számlálás, audit; HERE-kulcs nélkül ráta-alapú becslés.
- `parseHereToll`: matrica/bérlet (`pass`) külön listában (nem a km-díjban), `convertedPrice` EUR elsőbbség — a fuvar „🎯 Pontos (HERE)" útdíja is pontosabb. Cache-bust `?v=20261104gtoll`. 1973 Jest zöld (valós Postgres 16).

## 2026-11-03 — 🛂 Határátlépés utólagos felvétele az irodából — AI-chatből is (PR #581)
- Új `borderCrossingCreate` / `borderCrossingDelete` (Admin/Manager, saját cég sofőrje): irány-fehérlista, nem lehet jövőbeli vagy 400 napnál régebbi, ±2 perces duplikátum-őr, `added_by` jelölés (`db/border-crossings-added-by.sql`), audit `border.create`/`border.delete`. A sofőr GPS-sora nem törölhető, csak módosítható.
- A nem kézzel felülírt menetlevelek diurnája újraszámolódik (közös `_applyWaybillRecalc`).
- AI-chat `border.add` tool („Gondosnak adj hozzá egy kilépést okt. 25-én 18:30-kor Nădlacnál"): bukaresti helyi idő, előnézet az előző átlépéssel + azonos-irány jelzés, ✅-re fut, visszavonható. A `driverInfo` az írás-szándékot nem válaszolja info-kártyával.
- Sofőr-aktivitás: „➕ Határátlépés" gomb + 🏢 „utólag felvéve" jelvény (chat-kártyán is). Cache-bust `?v=20261103bcadd`. 1955 Jest zöld.

## 2026-10-29 — 🛂 Határátlépést csak az iroda módosíthat (PR #580)
- A sofőr többé nem javíthatja a saját határátlépését: `borderCrossingUpdate` csak Admin/Manager szerepre fut (a sofőr szerver-oldalon is elutasítást kap), `getBorderLogs` a sofőrnek `can_edit:false`-t ad.
- Sofőr felület: a ✏️ gomb, a `#bcEditModal` és a `bcEdit*` függvények kivéve; a napló csak olvasható (a „✏️ módosítva" és „⚠️ azonos irány" jelvény megmarad). Cache-bust `?v=20261029bcadm`.
- Az iroda továbbra is javít a Sofőr-aktivitásban és az AI-chat határátlépés-kártyáján. Teszt frissítve (a sofőr a sajátját sem módosíthatja).

## 2026-10-29 — 🛂 Határátlépés utólagos módosítása + időrendi lista (PR #579)
- `borderCrossingUpdate` (`handlers/documents.js`): irány / dátum+idő / helyszín javítása — sofőr a sajátját 30 napig, admin/manager a cége sofőrjeiét; az eredeti időpont+irány megmarad (`db/border-crossings-edit.sql`: `orig_created_at`/`orig_tip`/`edited_at`/`edited_by`/`edit_count`), audit `border.update`.
- `getBorderLogs` a (módosított) időpont szerint rendez, `seq_warn` két egymást követő azonos irányú átlépésnél; az érintett menetlevelek diurnája + átlépés-naplója újraszámolódik (csak ha nem volt kézzel felülírva).
- ✏️ gomb: sofőr határátlépés-napló (`#bcEditModal`), Sofőr-aktivitás idővonal, AI-chat határátlépés-kártya (`vsEditBorderCrossing`, a sor frissül és újrarendeződik). +6 teszt; cache-bust `?v=20261028bcedit`.

## 2026-10-28 — 🚚 Fuvar-választó: fel-/lerakó dátum év nélkül a település után (PR #578)
- A fuvar-választó címkéje: `Megbízó · Felrakó település 22.09 → Lerakó település 28.09` (nap.hónap, év nélkül). Közös `vsDayMonth` a `public/place-short.js`-ben; a menetlevél-dokumentumok fuvar-listája és a Fuvar-dokumentumok kereső (`orderDocOrderPick`) a lerakó dátumát is visszaadja, `YYYY-MM-DD` szövegként (nincs időzóna-csúszás). +1 unit teszt; cache-bust `?v=20261028pickdt`.

## 2026-10-28 — 🚚 Fuvar-választó: rövid címke (megbízó · város → város), nem tolja szét az ablakot (PR #577)
- A dokumentum-feltöltés/-kezelés fuvar-választóiban (menetlevél-dokumentumok legördülője, Fuvar-dokumentumok kereső-lista + kiválasztott fuvar) a teljes cím helyett csak **a megbízó cég neve (26 karakterre vágva) · felrakó település → lerakó település** látszik. A teljes adat (fuvarszám, cég, teljes címek) a tooltipben. Ha két fuvar címkéje egyezne, a fuvarszám is elé kerül.
- Új közös `public/place-short.js` (`vsCityOf` / `vsOrderShort` / `vsOrderShortList` / `vsOrderTitle`): a címből csak a település marad — utca (RO előtagos és HU/DE/EN utótagos), irányítószám, megye, ország kiszűrve; „Sat/Comuna/Municipiul X" → X (a régi szabály a „Sat" előtagot utcának vette). A dokumentum-lista útvonal-sora is ezt használja.
- Telefonon a menetlevél-kezelő ablak többé nem lóg ki oldalra (a sor tartalma zsugorodik, a legördülő a sorban marad). +13 unit teszt; cache-bust `?v=20261028pick`.

## 2026-10-28 — 👁 Dokumentum-előnézet helyben (telefonon és gépen), a letöltés mellett (PR #576)
- Új közös `public/doc-preview.js` (`DocPreview.open`): teljes képernyős ablak a **teljes fájlnévvel**, mérettel/típussal, ⬇️ letöltés és ✕ bezárás gombbal (Esc is). Kép → a képernyőhöz igazítva; PDF → pdf.js-sel oldalanként (a telefonos böngészők iframe-ben nem mutatják a PDF-et); egyéb formátum → „nincs előnézet" + letöltés.
- 👁 gomb a ⬇️ mellett: menetlevél-dokumentumok (🗂️ Kezelés), Fuvar-dokumentumok oldal (eredeti + ✍️ aláírt változat + sofőr-feltöltés), Feltöltött iratok & CMR (a „Megtekintés" már nem új lapon nyit). Nincs új szerver-út — a meglévő `waybillDocGet` / `orderDocGet` / `/api/doc-download/:id` (cég-szűrt) adja a fájlt. 9 `dpv.*` i18n (RO+HU), cache-bust `?v=20261028dpv`.

## 2026-10-28 — 🎨 Kontraszt-szabály (WCAG AA ≥ 4,5:1) az egész konzolon + a menetlevél maga is az összefűzött PDF-be (PR #575)
- **Kontraszt:** új `scripts/contrast-audit.js` (Playwright) — bejelentkezik, végigmegy az admin konzol mind a 60 menüpontján világos ÉS sötét témában, és kilistázza a 4,5:1 alatti gombokat/címkéket/jelvényeket. Kiinduláskor **518** gyenge elem, javítás után **0**.
- Gyökérok: a `:root` alap-változók (`--text`, `--muted`, `--bg-2`, `--bg-3`, `--border`) sötét témára vannak hangolva, és a világos téma ezeket nem állította át → halvány szürke szöveg krém háttéren, fehér-a-fehéren gombok, sötét kártyák a világos oldalon (pl. Feltöltött iratok). Most a világos téma ezeket is felülírja (`style.css` végi „KONTRASZT-SZABÁLY" blokk).
- Sötétebb telt gombok (zöld/piros/borostyán), sötétebb napnyugta-gradiens a primary gombokon és az aktív chipeken/füleken, olvasható jelvények (badge) és fuvarlista-státuszpirulák mindkét témában, piros szellem-gombok (`.vs-danger-text`), olvasható nyelvváltó és tiltott legördülők. A `body`-hoz fűzött fehér modálok (menetlevél- és fuvar-dokumentumok) a `.vs-light-surface` osztályt kapják.
- **Menetlevél a PDF-ben:** a 🗂️ Kezelés listájának tetején „📋 Foaia de parcurs" sor (alapból kijelölve, ⬇️ megnyitja) — az összefűzött PDF elejére maga a menetlevél is bekerül (rejtett iframe + html2canvas → A4 oldalak, a táblázat-sorok között vágva). Cache-bust `?v=20261028contrast`.

## 2026-10-28 — 📎 Dokumentumok egy helyen: menetlevél ↔ fuvar ↔ sofőr-feltöltés összekötve, duplikáció nélkül (PR #574)
- A menetlevél-dokumentumok a fuvar-dokumentumokkal **egy tárolóba** kerültek (`order_documents` + új `waybill_id`, `order_id` mostantól lehet üres) — a #573 külön `waybill_documents` táblája megszűnt, a sorai átköltöztek (`db/zz-waybill-docs-unify.sql`).
- Menetlevélnél feltöltéskor **minden** fájlhoz kiválasztható, melyik fuvarhoz tartozik → a fuvar dokumentumai közt is megjelenik. Fuvar nélkül csak a menetlevélnél él.
- A fuvarhoz (fuvar ⋯ / Fuvar-dokumentumok oldal) feltöltött irat automatikusan megjelenik a fuvart tartalmazó menetlevélnél is.
- A **sofőr** fuvarhoz feltöltött fotója/irata (`documents.order_id`) a fuvar-dokumentumok közt és a menetlevélnél is látszik (📷 sofőr jelzéssel, csak olvasható, a PDF-be is befűzhető).
- Egy irat egyszer tárolódik; a menetlevélnél törölt fuvar-irat a fuvarnál is törlődik (megerősítéssel). Menetlevél törlésekor csak a fuvar nélküli iratai törlődnek. Az összefűzött PDF-be az aláírt/pecsételt változat kerül, ha van.
- `handlers/waybillDocs.js` átírva, `orderDocSearch` + sofőr-iratok, `getFuvarlevelek` `doc_count` egyesítve, `fuvarlevelDelete` takarítás, új típusok a fuvar-oldalon is (Fuvar-dokumentum / GPS útvonal / Megbízás). +6 teszt; valós Postgres 16-tal 1929 Jest zöld, a migráció átköltöztetése és idempotenciája kipróbálva.

## 2026-10-28 — 📎 Menetlevél-dokumentumok: csoportos feltöltés típussal + kezelés + egy PDF-be fűzött letöltés (PR #573)
- A FUVARLEVELEK listán minden menetlevél mellett **📎 Feltöltés** és **🗂️ Kezelés** gomb (a kezelés gombján a csatolt dokumentumok száma).
- **Feltöltés:** több fájl egyszerre (választó vagy ráhúzás); fájlonként típus: **Fuvar-dokumentum** (a menetlevél melyik fuvarjához — legördülő a menetlevél fuvarjaiból), **Számla**, **GPS útvonal**, **Megbízás**, **Egyéb**; „Típus mindegyikre" gyors-beállítás, a típus a fájlnévből előre tippelve. Fájlonként küldve (max. 15 MB/fájl).
- **Kezelés:** típus szerint csoportosított lista, típus/fuvar utólag módosítható, egyenkénti letöltés, törlés, és a kijelöltek **egy PDF-be fűzve** (pdf-lib, kliens-oldal: PDF oldalak + képek A4-re; más formátum kimarad, jelezve).
- Új `db/waybill-documents.sql` (`waybill_documents`), `handlers/waybillDocs.js` (list/upload/update/get/delete — Admin/Manager, `company_id`-szűrt, a fuvar-kötés csak a menetlevél saját fuvarjaihoz, formátum-fehérlista, audit), `getFuvarlevelek` `doc_count`, `public/waybill-docs.js`, 30 `wbd.*` i18n (RO+HU). Cache-bust `?v=20261028wbdoc`. +7 teszt; valós Postgres 16-tal 1926 Jest zöld.

## 2026-10-28 — 🌍 Követő-oldal: pozíció címe + sofőr neve + pótkocsi rendszáma (PR #572)
- A publikus követő-oldalon (`/t/<token>`) a térkép fölött új „📍 Poziția actuală" kártya mutatja a jármű **jelenlegi címét** (reverse geocode — `lib/reverseGeo.js`, Photon → Nominatim, rács-cache + 60 mp-es pozíció-cache), így nem kell nagyítani; cím nélkül koordináta, plusz sebesség.
- Az adat-kártyán új **Remorcă** (`orders.rendszam_remorca`) és **Șofer** (`orders.nume_sofer`, belső sofőrnél a `users.nume` cégre szűrt joinnal) mező — csak ha van érték. Sofőr-elérhetőség (e-mail/telefon) továbbra sem kerül ki.
- `routes/track.js`, `public/track.html`, `public/i18n.js` (`trk.trailer`/`trk.driver`/`trk.curPos`, RO+HU); cache-bust `?v=20261028trkpos`. 1854 Jest zöld.

## 2026-10-25 — 🧮 Költség-kalkulátor: fuvarból számolt kalkuláció javítva + fuvarok összevonása (PR #571)
- **Hibás bevétel:** a fuvar ára (nettó EUR) a „Vallorsoft-fuvar" módban **bruttó LEI**-ként ment át → kb. 6× kisebb bevétel, hamis veszteség a profit-sorban. Most nettó EUR (mint a chat `vcalc.order_cost` útján).
- **Dátum-csúszás:** a `data_incarcare`/`data_descarcare` JS `Date`-ként jött (UTC-re csúszva egy nappal korábban) → a kezdő dátum és a napok száma is elcsúszhatott. A szerver most `YYYY-MM-DD` szöveget ad (`to_char`), a napokat UTC-éjfélből számolja.
- **Fuvar-váltáskor ott ragadt adat:** új fuvar választásakor a jármű/pótkocsi/sofőr/útdíj/bevétel ürül, ha az új fuvarból nem derül ki; manuális módra váltva a fuvar-kötés is törlődik.
- **Km-fallback:** ha a fuvaron 0/üres a km, a térképes útvonal-becslés (`route_geo.km`) jön (jelölve). **Gázolaj-ár javaslat** az utolsó 90 nap menetlevél-tankolásaiból (RON, AdBlue nélkül); ár nélkül figyelmeztetés a kalkuláció előtt.
- **Aktív vontatók** száma eddig a pótkocsikat is beszámolta (cég-költség szétosztás) → csak `tip='Vontato'`, aktív. **BNR-alapérték** a cég árfolyamából / élő BNR-ből (eddig nem létező mezőt olvasott → mindig 5.0).
- Fuvar-összegző sáv a kalkulátorban (fuvar-szám, útvonal, dátum, ár + figyelmeztetések: nincs km / nincs vontató / nincs ár / Extern fuvar alvállalkozói díjjal). A fuvar-választó fuvar-számot + dátumot mutat.
- Fuvar ⋯ menü új **„🧮 Költség-kalkuláció"** pontja → a kalkulátor az adott fuvarral előtöltve nyílik (`vcalcOpenForOrder`). Cache-bust `?v=20261025vcalc`. Valós Postgres 16-on verifikálva; 1917 Jest zöld.
- **Fuvarok összevonása egy kalkulációba** (pl. 2 fuvar egy hét alatt): a fuvar-választóval (kereshető) több fuvar is felvehető, chipként törölhető. Új `vcalcPrefillFromOrders` — km/útdíj/bevétel összeadva, időszak = legkorábbi felrakás → legkésőbbi lerakás; figyelmeztetés, ha eltérő vontatók vitték. Új **időszak** mezők (kezdet/vége → napok száma, átírható).
- **Km:** ha a felhasználó beírja, azzal számol; üresen a fuvarok km-összegével (fuvar km, különben `route_geo.km`) — a szerver is így számol (`vcalcCalculate`).
- **Útdíj:** „🛣️ Útdíj számítása a fuvarokból" gomb + „🎯 Pontos (HERE)" váltó → új `vcalcEstimateTolls` fuvaronként az útvonalból (HERE, ha a cégnek van kulcsa; különben ingyenes becslés), a fuvart nem módosítja; kézi sor továbbra is felvehető. A számítási mag közös lett: `lib/orderToll.js` (`computeOrderToll`), a fuvar-szerkesztő 🛣️ becslése is ezt használja.
- Mentés: `db/zz-cost-calc-multi-order.sql` → `cost_calculations.order_ids` (JSONB) + `period_from`/`period_to`; a régi `order_id` az első fuvar. A Mentett lista fuvar-számot és időszakot mutat, fuvarra szűrve a csoportos kalkulációt is megtalálja. Cache-bust `?v=20261025vcalc2`; 1918 Jest zöld + headless Chromium UI-próba.

## 2026-10-25 — 🗺️ Útvonaltervező: fuvar betöltése — minden pont, km és szakasz a térképen (PR #570)
- **Új „📦 Încarcă o cursă" kereső** az útvonaltervező (`/utvonaltervezes`) tetején: fuvar-szám / ügyfél / város szerint keres (`getOrdersForRoutePlanning` kibővítve `q` kereséssel, a lezárt fuvar is betölthető). Választáskor a fuvar ÖSSZES pontja a diszpécser sorrendjében a pontlistába kerül (új `getOrderRouteForPlanning`, `order_stops` `seq_index` szerint; régi fuvarnál felrakó+lerakó), és az útvonal azonnal kiszámolódik.
- Ha a fuvarnak van mentett útvonala (`route_geo`), a koordináták és a térképes köztespontok is átjönnek → ugyanaz a km, mint a fuvar-kiírásnál.
- Pontok: típus-jelölés (⬆️ felrakás / ⬇️ lerakás / 🟡 köztes), cég + dátum, a térképen számozott, típus-színes jelölők. Fuvar-kártya (ügyfél, vontató/pótkocsi, sofőr, ár, km).
- **Szakaszonkénti km + idő** táblázat (`rpPlanRoute` → `legs`: OSRM `route.legs`, HERE section-ök), **€/km**, eltérés a fuvarba írt km-től.
- Opcionális **🛰️ indulás a vontató élő GPS-pozíciójából** (üres km a felrakóig, a meglévő `getVehicleGpsPosition`-nel).
- **💾 Km mentése a fuvarra** (`comUpdate` km + `route_geo`; a GPS-üres km nélkül; 9 pontnál hosszabb fuvarnál csak a km).
- Fuvar ⋯ menü új „🗺️ Útvonal a térképen" pontja → `/utvonaltervezes?order=<id>` (új lapon, magától betölt; elrejtve, ha az `utvonaltervezes` funkció ki van kapcsolva). Cache-bust `?v=20261025rpord`. Teszt +9 (`tests/unit/route-order-load.test.js`).
- **CI-fix (a #568 óta piros main):** a `gpsTrackRange` háttér-letöltése a teszt vége után is futott, és a már visszaállított DB-mockot hívta → „Cannot log after tests are done", a Jest 1-es kóddal lépett ki (minden teszt zöld volt, de a CI piros → a #568/#569 nem élesedett Fly-on). `handlers/gpsTrack.js` a futó háttér-feladatokat Promise-ként tartja (`_bgIdle()` nem-RPC teszt-segéd), a `tests/integration/gps-track.test.js` megvárja őket.

## 2026-10-18 — 🗺️ GPS útvonal: a 2 éves előzmény magától töltődik le (PR #569)
- `services/scheduler.js` `startGpsTrackHistoryScheduler`: külön előzmény-letöltő kör (`backfillRound`, percenként, járművenként 10 nap/kör, saját futás-őr) — a hiányzó múltbeli napokat a legfrissebbtől visszafelé folyamatosan letölti, az oldal megnyitása nélkül. Eddig a 15 perces körben 6 nap/jármű ment (~30 óra/jármű a 2 évhez). Ha minden nap megvan, egy kör csak egy olcsó lekérdezés járművenként.
- Állítható: `GPS_TRACK_BACKFILL_INTERVAL_MIN` (alap 1), `GPS_TRACK_BACKFILL_PER_ROUND` (alap 10, max 60).

## 2026-10-18 — 🗺️ GPS útvonal FIX: a „Mutasd" gomb azonnal válaszol (PR #568)
- **Gyökér:** a `gpsTrackRange` a válasz ELŐTT, szinkronban töltötte le a CargoTrack-ből a hiányzó/régi formátumú napokat (napi 8+ ablak lapozással) → a kérés percekig tartott, a gomb „halottnak" tűnt.
- `handlers/gpsTrack.js`: a régi napok újratöltése + a hiányzó napok letöltése HÁTTÉRBEN fut (járművenként egy futó feladat, `_bgJobs`), a válasz azonnal jön a már mentett napokkal + `missing_days`/`bg_running`.
- `public/gps-daily-track.js`: a gomb betöltés közben „⏳" jelzést mutat; az elavult (közben lecserélt) válasz nem írja felül az újat. Cache-bust `?v=20261018gtrbg`.

## 2026-10-18 — 🗺️ GPS útvonal: 2 éves megőrzés + 2 évre visszamenő letöltés (PR #567)
- `lib/gpsTrack.js` `RETENTION_DAYS`/`HISTORY_DAYS` (alap 730 nap, env-vel felülírható; a visszatöltés sosem mehet a megőrzés elé) — az ütemező és a lekérdezés ugyanebből dolgozik. Ütemező: járművenként körönként 6 múltbeli nap (2 év ≈ 30 óra alatt jön le). A szolgáltató végleges hibájára (400/404/422, pl. túl régi adat) a nap üresnek jelölődik, nem próbálja újra; átmeneti hibára igen. Teszt +3.

## 2026-10-18 — 🗺️ GPS útvonal: 60 napos előzmény-visszatöltés + 62 napos lekérdezés (PR #566)
- Eddig csak az első bekapcsoláskori 7 nap + onnan előre töltődött le → sokszor csak 1 nap adat. Új `lib/gpsTrack.js` `missingDays`/`backfillDays`: a hiányzó múltbeli napok a legfrissebbtől visszafelé jönnek le a CargoTrackből (üres nap is sort kap → nem próbálja újra).
- Ütemező: járművenként tickenként 3 nap, 60 napra vissza (`GPS_TRACK_HISTORY_DAYS`, a megőrzésen belül); az üres napokat nem illeszti. `gpsTrackRange`: kérésenként 2 hiányzó nap azonnal + `missing_days` jelzés; max. időszak 31 → 62 nap. UI: „Utolsó 60 nap" gomb. Cache-bust `?v=20261018gtr60`.

## 2026-10-18 — 🗺️ GPS útvonal: tankolás + üzemanyag-veszteség (leszívás) jelölése a tartály-szintből (PR #564)

- `lib/gpsTrack.js` `levelFuel` → `losses[]`/`lost`: ≤30 perc alatt a menet-fogyasztásnál (0,5 L/km) ≥15 L-rel nagyobb, tartós szintcsökkenés = veszteség; nem számít fogyasztásnak.
- Térkép: ⛽ zöld tankolás, ⚠️ piros pulzáló veszteség (előtte/utána szint); napi lista időrendben, kattintásra odaugrik; összesítő „Tankolások” / „Üzemanyag-veszteség” sor. Cache-bust `?v=20261018gtrloss`. 1840 Jest zöld.

## 2026-10-18 — 🗺️ GPS útvonal FIX: az útvonalra kattintva újra betölt a pont-buborék (PR #562)

- **Gyökér:** a `public/gps-daily-track.js` `pointPopup` a nem létező `gtrVeh` id-jű elemből olvasta a rendszámot (a valódi: `gtrVehicle`) → a lekérés előtt hibát dobott, a buborék „Betöltés…”-en ragadt (a #561-es időtúllépés sem futott le, mert az utána indult).
- **Javítás:** a rendszám a betöltött útvonal válaszából (`_data.rendszam`), tartaléknak a választó; a buborék-renderelés try/catch-ben (hiba → üzenet). Cache-bust `gps-daily-track.js?v=20261018gtrpt`. 1838 Jest zöld.

## 2026-10-18 — 🗺️ GPS útvonal FIX: tartály-szint/fogyasztás a régi napokra is + a pont-buborék nem ragad „Betöltés…”-en (PR #561)

- **Gyökér:** a már letöltött napok régi formátumban (tartály-szint és irány nélkül) voltak mentve, és az újratöltés azonos időpontnál a RÉGI pontot tartotta meg → a szint/fogyasztás sosem jelent meg.
- **Javítás** (`lib/gpsTrack.js`): azonos időpontnál a teljesebb rekord marad (`cleanPoints`); új `fmt` jelző (`db/gps-track-days-fmt.sql`) + `upgradeDay` teljes napi újratöltés. Az ütemező tickenként 2 régi napot frissít, a lekérdezés (`gpsTrackRange`) a kért időszak legfrissebb 2 régi napját azonnal.
- **Eltérő mezőnevek:** km-óra / fogyasztás-számláló / tartály-szint több lehetséges kulcsról (`can_*`, `total_fuel_used`, `raw_inputs`).
- **Pont-buborék:** 20 mp-es kliens-időkorlát hibaüzenettel; a helynév-keresés legfeljebb 2,5 mp-et várhat (`gpsTrackPoint`).
- Teszt +2; cache-bust `?v=20261018gtrfix`.

## 2026-10-18 — 🗺️ GPS útvonal: kattintható pont-adatok + fogyasztás/tankolás a GPS-ből (PR #560)

- **Kattintás az útvonalra** (`public/gps-daily-track.js` `pointPopup`, széles láthatatlan kattintó-sáv): a CargoTrack-szerű kék buborék mutatja a legközelebbi GPS-rekordot — időpont, helynév, sebesség, irány, gyújtás, **üzemanyag-szint** (a jármű `fuel_correction_l` korrekciójával), km-óra, aznap megtett km, aznapi fogyasztás és átlag. Új RPC: `handlers/gpsTrack.js` `gpsTrackPoint` (Admin/Manager, company_id-szűrt, a rendszám csak a cég saját GPS-párosításából).
- **Pont-formátum bővítve** (`lib/gpsTrack.js` `normalizeItem`): + tartály-szint, + irány (a régi mentett pontokban hiányozhat — kezelve).
- **Fogyasztás a tartály-szintből** (`levelFuel`): medián-simítás (tankolás-ugráson nem nyúlik át), tankolás-felismerés (≥20 L emelkedés), fogyasztás = kezdő − záró + tankolás. Ha az eszköz nem ad fogyasztás-számlálót, az összesítő ebből számol („din nivel" jelzés); ha ad, mellette ellenőrzésként is látszik. Menetenkénti fogyasztás a listában, ⛽ tankolás-jelölők a térképen.
- Teszt: +5 eset. i18n `gtr.*` (RO+HU), cache-bust `?v=20261018gtrpt`.

## 2026-10-18 — 🗺️ GPS útvonal-előzmény: teljes útvonal mentve, útra illesztve, pontos km (PR #559)

- **Gond:** a „Napi GPS útvonal" csak 10 percenként tárolt egy pontot (≥200 m-es szűrővel), és ezeket egyenessel kötötte össze → a vonal átvágott tájon, a km pontatlan volt, 7 nap után törlődött.
- **Új gyűjtő** (`services/scheduler.js` `startGpsTrackHistoryScheduler`, 15 percenként): a CargoTrack eszköz TELJES rögzített pont-sorát tölti le (`services/cargotrack.js` `getCoordinates`, 3 órás ablakok, 1000-es limit felett bontás/lapozás), naponként menti (`db/gps-track-days.sql` `gps_track_days`), 3 órás átfedéssel a később feltöltött pontok miatt; a lezárt napot 6 óra után teljesen újratölti. Visszatöltés első induláskor `GPS_TRACK_BACKFILL_DAYS` (alap 7), megőrzés `GPS_TRACK_RETENTION_DAYS` (alap 100 nap).
- **Útra illesztés** (`lib/gpsTrack.js` `matchPoints`): OSRM map-matching 90 pontos darabokban → a vonal az úton fut, a km az úton mért táv; jelkiesésnél útvonal-áthidalás az úton, sikertelen illesztésnél a nyers pont-sor. A lezárt napokat a háttér illeszti, a mait megnyitáskor.
- **Felület** (Flotta → GPS útvonal, `public/gps-daily-track.js`, a CargoTrack mintájára): időszak-választó (ma / tegnap / e hét / múlt hét / e hónap / 30 nap / egyedi, max. 31 nap), összesítő (indulás/érkezés helye, mozgás-/állásidő, km az úton, km-óra, üzemanyag, átlagfogyasztás, l/h), napokra bontott Start/Stop lista km-rel (kattintásra ráközelít), térkép az útvonallal, állásokkal, A/B pontokkal. Handlerek: `handlers/gpsTrack.js` `gpsTrackVehicles`/`gpsTrackRange`.
- A régi 10 perces gyűjtő és handlerei megmaradtak (visszafelé kompatibilis). Teszt +18 (`tests/unit/gpsTrack.test.js`, `tests/integration/gps-track.test.js`). Cache-bust `?v=20261018gtr`.

## 2026-10-18 — ⚖️ Tengelyterhelés-kalkulátor: új vontató a megadott Actros-oldalnézet alapján (PR #558)

- A kalkulátor vontatója a felhasználó által küldött oldalnézet arányai szerint újrarajzolva (`public/axle-load.js` `drawSvg`): magas fülke ívelt tetővel és légterelővel, nagy oldalablak, ajtó- és rekesz-vonalak, kilincs, díszléc, tükrök, sötét lökhárító fényszóróval és irányjelzővel, nagy kerékív, oldalburkolat két szellőzővel és jelzőfénnyel, hátsó sárfogó. Világos türkiz fényezés (sötét témán is).
- A kép maga nem került be (jogvédett render, gyártói logóval); a rajz méter-koordinátákból épül, így a tengelytáv/nyereg/emelhető tengely továbbra is pontos. Cache-bust `?v=20261018tractor`.

## 2026-10-18 — ⚖️ Tengelyterhelés-kalkulátor: valósághű kamion-rajz (PR #557)

- **Kérés:** képalapú kamion a kalkulátorba (minta: Mercedes Actros L + ponyvás pótkocsi oldalnézet).
- **Saját vektoros rajz** (`public/axle-load.js` `drawSvg`) a mintafotók alapján — a fotók vízjelesek/szerzői jogvédettek, a logó védjegy, ezért nem kerültek be. Minden elem a beírt méterek szerint áll (tengelytáv, nyereg, királycsap, tengelyköz, platóhossz, emelhető tengely, dőlés), így a terhelés-számok mindig a kerekek alatt maradnak.
- Elemek: fülke (szélvédő, oldalablak, ajtó, hűtőrács, fényszóró, lökhárító, kerékív), üzemanyagtartály, sárvédők, nyeregszerkezet, ponyvás felépítmény tetősínnel és pántokkal, támasztóláb, oldalsó és hátsó aláfutásgátló, hátsó lámpa, abroncs + felni + agy, talajvonal. A felépítmény magassága a valós arányhoz igazodik (~2,6 m), nagyobb kerekek.
- `public/style.css` új `.axl-*` osztályok (világos + sötét téma). A számítás és a rakomány-blokkok kattintása érintetlen. Cache-bust `?v=20261018truck`.

## 2026-10-18 — 🖨️ Menetlevél-nyomtatvány: a „Calcul consum combustibil" blokk fixen a 2. helyen (PR #556)

- **Kérés:** a nyomtatható menetlevélen a teljes fogyasztás-számítási blokk kerüljön a fejléc + adat-kártya UTÁN, fixen 2. blokként (eddig a Tankolások táblázat után, a lap közepén volt).
- **`routes/soferApi.js` `/api/pdf-download/:id`:** sorrend: fejléc → sofőr/jármű/km adat-kártya → 🧮 Calcul consum combustibil (összegző + „Consum mediu / 100 km") → útvonal-pontok → tankolások → kiadások → mențiuni → aláírás. A cím + két kártya egy `keep` blokkban marad (nyomtatáskor nem törik szét). Adattartalom változatlan; tisztán szerver-oldali sablon-csere.

## 2026-10-15 — 💬 AI-chat: beszélgetés-adatbázis + emlékezet + teljes beszélgetés az AI-nak (dokumentum soha) (PR #555)

- **Természetesebb, következetes beszélgetés:** a vázlat-AI, a levél-AI és az útválasztó a teljes beszélgetést látja (az AI nélkül megválaszolt kérdések „SIDE TOPIC"-ként jelölve, `lib/chatHistory.aiTranscript`); csevegésre természetes mondattal felel (`chat:true`), nem „nem értettem".
- **Dokumentum SOHA az AI-hoz:** a dokumentumhoz kötődő válasz (`doc_upload`, `order_view`, `docs`-domain tool) helyén tartalom nélküli jelölő (`noai`), a fájlnév minden szövegből kiszűrve; a kártyák HTML-je sosem megy AI-hoz.
- **Beszélgetés-adatbázis** (`db/chat-conversations.sql`): `chat_conversations` / `chat_messages` / `chat_memories`. Minden kör a felhasználó saját beszélgetésébe kerül (`wrapRes`), a műveletek / mentés / levélküldés eredménye is; fájl / csatolmány soha.
- **Emlékezet:** „jegyezd meg / felejtsd el" azonnal (`remember`/`forget`); 8 üzenetenként és új beszélgetésnél háttér-összefoglaló + emlék-kivonás; a releváns emlékek + a korábbi beszélgetések összefoglalója minden AI-hívás mellé. Titok / fájlnév / véletlen token nem lehet emlék.
- **Ellenőrzés:** új „💬 Chat-beszélgetések" fül (Adminisztráció, `public/chat-history.js` + `handlers/chatHistory.js`): Admin a cég bármely beszélgetését (szűrés, törlés, megnyitás audit-naplózva), Manager csak a sajátját; a chat 🕘 gombja a saját előzményekhez. Emlékek a 🧠 Tanult adatok fülön.
- **Folytatás:** a félkész vázlat állapota is mentődik (`chat_conversations.state`); a chat megnyitásakor „↩️ Folytatod az előző beszélgetést?" sáv (12 órán belüli saját beszélgetés), a 🕘 előzményekből bármelyik saját beszélgetés folytatható (`orderChatResume` — üzenetek + vázlat + levél-előnézet; a vázlat a szerveren újra ellenőrzött). Mentett fuvar / elküldött levél után a vázlat-állapot törlődik.
- **Javítva a körben:** az útválasztó kivonatában az utolsó előzmény-üzenet is kapja a mellékszál-jelölést; „jegyezd meg" titokkal / kikapcsolt emlékezetnél nem állítja, hogy megjegyezte; felhasználó törlésekor a személyes emlékei törlődnek, a beszélgetései a mentett nevével („törölt felhasználó") ellenőrizhetők maradnak; a dátum-szűrő Europe/Bucharest szerint; a lista-lekérdezés statikus SQL (a séma-drift őr is ellenőrzi).
- **GDPR / üzemeltetés:** export + anonimizálás; megőrzés `CHAT_HISTORY_RETENTION_DAYS` (alap 365 nap) napi takarítóval (`startChatHistoryCleanup`); `chat-history` funkció-kapcsoló; átláthatósági jelzés a chatben. +27 teszt, 1875 zöld valós Postgres 16-tal. Cache-bust `?v=20261015chathist`.

## 2026-10-13 — ⚖️ Tengelyterhelés: a hármas tengely rugózása — nyereg fel → több a vontatón, le → a hármas tengely visz többet

- A pótkocsi hármas tengelye nem egy pontban tartja a vázat: ferde vázban (eleje ≠ vége) az i. tengely (eltolás e_i) `Δh_i = −(h_eleje−h_vége)·e_i/L_rak` magasan van a csoport-átlaghoz képest, terhe `F_i = F/3 − k_t·Δh_i` (k_t t/cm, alap 0,5, állítható). A tartópont `e = ΣF_i·e_i/ΣF_i`-vel eltolódik; a pótkocsi nyomatéka a királycsapra megmarad: `F' = F·L/(L+e)`, a különbség a királycsapra → a hajtottra + kormányzottra kerül.
- Nyereg fel (eleje a vége fölött) → tartópont hátra → több a királycsapon, hajtotton, kormányzotton; nyereg le → a hármas tengely visz többet. A kártya kiírja az eltolódást, a királycsap-többletet és a három tengely terhét külön.
- **Szabványos pótkocsi-méretek alapértékként** (Schmitz S.CS 13,62 m curtainsider adatlap): homlokfal → királycsap 1,69 m, királycsap → középső tengely (tengelytáv) 7,70 m, tengelyköz 1,31 / 1,31 m (új, állítható mező), rakfelület 13,62 m.
- +2 teszt, cache-bust `?v=20261013std`.

## 2026-10-13 — ⚖️ Tengelyterhelés: a nyereg magasítása a hajtott tengelyre rak (javított képlet)

- **Hiba:** ha a pótkocsi eleje magasabb lett (a hajtott tengely légrugója emeli a nyerget), a kalkulátor kevesebbet tett a hajtottra — a dőlés súlypont-eltolását vette egyetlen hatásnak.
- **Új képlet a vontatón:** a nullpont fölötti magasítás (Δ cm) leengedett emelhető tengelynél `k·Δ` terhet ad át az emelhetőről a hajtottra (`emelhető = alap − k·Δ`, `hajtott = (M − emelhető·x_e)/W`, `kormányzott = ΣF − hajtott − emelhető`; k = t/cm, alap 0,2, a jármű-kártyán állítható). Süllyesztésnél fordítva. Két tengelyes vontatón ezt statikailag nem lehet — a felület ki is írja.
- **Pótkocsi dőlés pontosabban:** a karok `cosθ`/`sinθ` szerint, a tengely a padló alatt (`(d·cosθ + h_sp·sinθ)/(L·cosθ − h_t·sinθ)`) — ez csak pár cm-es hatás.
- +3 teszt, cache-bust `?v=20261013raise`.

## 2026-10-13 — ⚖️ Tengelyterhelés: emelhető tengely a vontatón + szint/dőlés (nullpont, pótkocsi eleje/vége magasság)

- **Emelhető tengely** (nincs / hajtott ELŐTT „pusher" / hajtott MÖGÖTT „tag"), ⬇️ leengedve / ⬆️ felemelve kapcsoló. Felemelve 0 t, a vontató kéttámaszú tartó; leengedve a hajtott+emelhető csoport egyenértékű támasz a súlyozott helyen (`x_g = W ± s·e`), a csoport-teher `G = ΣF·x / x_g`, kormányzott = ΣF − G, hajtott = G·(1−s), emelhető = G·s (s = légrugó-megosztás, alap 40 %). Új határok: emelhető 7,5 t, csoport 19 t. Kiírja, mi lenne a másik állásban, és ha az a határon belül marad, javasolja (emeld fel / engedd le).
- **Szint / dőlés**: állítható nullpont (pl. 1,10 m a talajtól), pótkocsi eleje és vége rakfelület-magasság, rakomány-súlypont magasság → `θ = atan((h_eleje − h_vége)/L_rak)`, a súlypont `h·tanθ`-val vándorol (eleje magasabb → hátra, több a pótkocsi-tengelyeken). Eltérés a nullponthoz cm-ben; 3° fölött figyelmeztet. A rajzon az emelhető tengely (felemelve szaggatott) és a dőlés (felnagyítva, szint-vonallal) is látszik.
- Alapértékekkel (nincs emelhető, vízszintes) az eredmény változatlan. Csak kliens (`public/axle-load.js`), +7 motor-teszt; cache-bust `?v=20261013lift`. **1841 Jest zöld** valós Postgres 16-tal.

## 2026-10-13 — ⚖️ Tengelyterhelés: áttekinthető rakomány-felvitel + a kamion telefonon is egészben látszik

- **Rajz**: a valódi képernyő-szélességre rajzolódik (max. 900 px), nincs vízszintes görgetés; telefonon is olvasható feliratok. A rajzon egy rakományra koppintva az nyílik szerkesztésre.
- **Új rakomány** külön kártyán: súly + hossz nagy mezőkben, gyors hossz-gombok (1 raklap / 2 sor / fél / teljes), „Hova kerül?" (az előző mögé / legelőre / megadott helyre), szabad hely kijelzése.
- **Rakomány-lista** kompakt kártyákkal (súly · hossz · hely), ◀ ▶ mozgatás 0,5 m-enként, ✏️ szerkesztés lenyitva, ✕ törlés. ~20 új `axl.*` kulcs (RO+HU), cache-bust `?v=20261013axle2`. **1834 Jest zöld**.

## 2026-10-13 — FIX: main CI piros → Fly-deploy kimaradt (chat-sablon `orders.valuta`)

- `lib/chatTools/manage.js` (PR #546 óta): a sablonos levél chat-eszköze a nem létező `orders.valuta` oszlopot kérdezte le → a `sql-schema-drift` őr-teszt bukott, a main CI piros lett, így a #548 és #549 nem élesedett Fly-on. Javítva: a fuvar-ár EUR (nincs pénznem-oszlop). **1834 Jest zöld** valós Postgres 16-tal.

## 2026-10-13 — ⚖️ Új menüpont: Tengelyterhelés-kalkulátor (Flotta, PR #549)

- **Flotta → ⚖️ Tengelyterhelés** (`axle-load`, admin + manager): rakomány-blokkok (súly / kezdőpozíció / hossz) + jármű-adatok (üres tengelyterhelések, tengelytáv, nyeregszerkezet, királycsap-távolságok, rakfelület, határértékek) → élő tengelyterhelés-számítás 5 kártyával, oldalnézeti rajzzal és figyelmeztetésekkel. KIZÁRÓLAG kézzel bevitt adatból dolgozik; a beállítások böngészőben maradnak (localStorage). Becslés — a mérlegelést nem helyettesíti.
- `public/axle-load.js` (motor + felület), `feature-catalog.js` kapcsoló, ~50 `axl.*` i18n kulcs (RO+HU), CSS `#axleLoadBox` scope. Nincs szerver-/DB-változás.
- Teszt: `tests/unit/axleLoad.test.js` (+10); **1770 Jest zöld**. Cache-bust `?v=20261013axle`.

## 2026-10-10 — 💬 Chat: karbantartó műveletek is chatből — külső sofőrök, menetlevél-átrendezés, jogosultság, nyilvántartás, kapcsolók (PR #548)

- **Új chat-funkciók** (`lib/chatTools/extra.js`, meglévő handlereken át):
  - Külső sofőrök: lista, felvétel, módosítás (csak a megadott mező), törlés.
  - Egyéni járandóság-típusok: lista, felvétel, törlés.
  - Menetlevél: km-hézagok listája, régi sofőr menetleveleinek átrendezése egy aktuális sofőrre, volt sofőr adatainak végleges törlése (csak Admin).
  - Manager-jogosultság be/ki és belső EUR/RON árfolyam (csak Admin).
  - Dokumentum-nyilvántartás: mappa létrehozása/átnevezése/törlése, bejegyzés törlése sorszám alapján.
  - Fuvar-sablon átnevezése/törlése, fuvar-sorozat törlése, fuvar-dokumentum törlése.
  - Kampány: sablon ↔ kontakt párosítás, vizuális sablon törlése.
  - Cég WhatsApp-száma, AI bon-kiolvasás kapcsoló, reggeli összefoglaló e-mail, kalkulátor-beállítások, mentett kalkuláció törlése, postafiók frissítése, PDF-munkatér lista/törlés.
- **Állandó szabály:** kulcs, jelszó, SMTP/IMAP/API-adat chatből nem olvasható és nem állítható — teszt őrzi, hogy egyetlen chat-eszköz se hívjon ilyen handlert. Súgó: új „🧰 Karbantartás” csoport.
- Teszt: `tests/unit/chatTools-extra.test.js` (+7); **1760 Jest zöld**. Cache-bust `order-chat.js?v=20261010chatext`.

## 2026-10-10 — 💬 Chat: e-CMR, e-mail kampány, GDPR, előfizetés, PDF-sablon, időzített riport, integrációk + megnyitók (PR #547)

- **Új chat-funkciók** (`lib/chatTools/settings.js`, meglévő handlereken át):
  - e-CMR: lista + aláírás név szerint (feladó/fuvarozó/címzett); rajzolt aláíráshoz az e-CMR oldalt nyitja.
  - E-mail kampány: mentett vizuális sablonok és kontaktok listája, új kontakt, kiküldés a párosított / összes / név szerint megadott kontaktoknak + extra címeknek (max 200, a cég saját feladó-fiókjáról, IGEN-nel).
  - GDPR: adat-export letöltése, volt munkatárs anonimizálása (IGEN-nel), adatvédelmi beállítások — csak Admin.
  - Előfizetés: állapot, lemondás (IGEN-nel), lemondás visszavonása — csak Admin.
  - PDF-sablon (fejléc/lábléc/szín/logó), időzített statisztika-riport (lista/mentés/törlés), integrációk állapota (be van-e állítva, kulcsok nélkül).
  - Megnyitók: fuvar CSV-import, üzemanyagkártya-import, PDF aláírás/pecsét, alvállalkozó dokumentumai (feltöltés) — ahol fájl kell vagy rajzolni kell, a chat a megfelelő ablakot nyitja meg.
- Új UI-parancsok: `orderImport`, `gdprExport`, `carrierDocs`. A ❓ súgó új „🛠️ Dokumentum, kampány, GDPR” csoportot kapott.
- Teszt: `tests/unit/chatTools-settings.test.js` (+15); **1752 Jest zöld**. Cache-bust `order-chat.js?v=20261010chatset`.

## 2026-10-10 — 💬 Chat: diurna-napok naptárral + a maradék törzsadat/beállítás chatből (PR #546)

- **Diurna / napidíj napjai kötelezők a chatben is:** ha a mondatból hiányoznak a napok (pl. „Gondos Imrének 6 nap diurna 70 euró”), a chat egy kattintható zöld mini-naptárt küld (előző + aktuális hónap), „✓ Kész” után a járandóság a kiválasztott napokkal kerül fel — a decont-naptár ezekből készül. Szövegesen is megadható: „okt 1-6”, „október 1-től 6-ig”, „10.01-10.06”, „szept 28-30, okt 1-2”, „de la 1 până la 3 octombrie”. Ha a darabszám és a napok száma eltér, újra kér. Új `lib/chatDays.js` (`parseDays`/`daysFromText`/`calendarHtml`), `OrderChat.dayTog`/`dayGo`.
- **Új chat-funkciók** (`lib/chatTools/manage.js`, meglévő handlereken át): alvállalkozó módosítása/törlése, csoportjai (lista/létrehozás/átnevezés/törlés/csoportba tétel), jármű követő-linkje (API-kulcs chatből nem adható meg), szállítói számla törlése; ügyfél törlése (csak Admin, közös `deleteClient`); meghívók listája/visszavonása; ügyfél-/alvállalkozói portál-belépők listája és letiltása/visszaengedése; kedvenc helyszínek listája/törlése; árajánlat módosítása; tranzakciós e-mail sablonok listája, szövegük módosítása és küldés sablonból; költség-kalkulátor költségtételei (jármű/sofőr/cég); fuvar-sorozatok; útdíj-ráták; tanult adatok listája és törlése; kiküldött levelek naplója. A ❓ súgó új „🗂️ Törzsadat és beállítás” csoportot kapott.
- Hiányzó audit pótolva: szállítói számla törlése, portál-belépő letiltása (ügyfél + alvállalkozó), ügyfél törlése. Teszt: `tests/unit/chatTools-manage.test.js` (+17); **1736 Jest zöld**. Cache-bust `?v=20261010chatdays`.

## 2026-10-10 — 📎 Saját fájl csatolása a levelekhez + 💬 chatből: ügyfél/portál-meghívó, beérkező megrendelés, menetlevél, árajánlat, felhasználó-kezelés (PR #545)

- **📎 Fájl a gépről/telefonról** minden kimenő levélhez: a 💬 chat levél-módjában (fuvar-levél, általános levél, válasz), és a „✉️ Email a fuvarról” ablakban. Kép, PDF, Excel, Word, CSV, ZIP — max. 5 fájl, fájlonként 10 MB, együtt 15 MB. Közös szerver-ellenőrzés: `lib/mailUploads.js` `sanitizeUploads` (kiterjesztés-fehérlista + MIME-egyezés, fájlnév-tisztítás). A fájl csak a levélbe kerül: nem tároljuk, AI-hoz nem jut, a napló csak a nevét őrzi.
- **Új chat-funkciók** (`lib/chatTools/people.js`, a meglévő handlereken át): ügyfél felvétele (`client.create` — a közös `routes/clients.js` `insertClient`), ügyfél- és alvállalkozói portál-meghívó, beérkező megrendelések listája / elfogadása / elvetése (közös `approveInbound`/`rejectInbound` a `routes/inbound-orders.js`-ből, nem másolat), menetlevél felvétele és módosítása (a módosítás a meglévő értékekkel egészül ki), árajánlat felvétele, felhasználók listája / módosítása / tiltása / feloldása / törlése (új `userSetBlocked` handler), sofőr-járandóság csoportos kifizetése. A felhasználó-meghívó és az alvállalkozó felvétele már korábban is ment chatből.
- A ❓ súgó két új csoporttal bővült (📨 beérkező/menetlevél/ajánlat/levél, 👥 felhasználók/meghívók/portálok). Teszt: `tests/unit/mailUploads.test.js` + `tests/unit/chatTools-people.test.js`; **1717 Jest zöld**. Cache-bust `?v=20261010chatall`.

---

## 2026-10-10 — 🌐 Sofőr-fordító: ❗ súgó-ikon + modern beviteli sáv (a manager a #543-mal már megkapta)

- A sofőr 🌐 fordító-paneljén a hosszú magyarázat a cím melletti halvány **!** ikon mögé került (bezárható panel, `trHelp`); az üres beszélgetésben csak egy rövid sor.
- A beírós sáv egy lekerekített keretben: mező + kerek „Én ➤” (kék) / „Ő ➤” (narancs) gomb; a Szöveg fülön a textarea alatt kerek 🎤 + „🌐 Fordítás” gomb; a nagy beszéd-gombok SVG mikrofon-ikont kaptak. Csak megjelenés (`public/sofer-translate.js`, `public/sofer.css`, 2 új i18n kulcs RO+HU), cache-bust `?v=20261010trui`.

## 2026-10-10 — 💬 AI-chat: hosszú leírás helyett ❗ súgó-ikon + modern, szimmetrikus beviteli sáv (PR #543)

- **Súgó:** a chat elején megjelenő hosszú leírás (példák, e-mail/sofőr/művelet tippek) eltűnt; helyette a cím mellett egy apró, halvány **!** ikon — kattintásra a leírás egy bezárható (✕) panelben nyílik meg (`OrderChat.help`). Üres chatnél csak egy rövid sor: „Írd le a fuvart, vagy kérdezz bármit.”
- **Beviteli sáv:** a szövegmező és a gombok egyetlen lekerekített keretben (composer); alul bal oldalt 📷 UIT / 📎 UIT kerek „pill” gombok, jobb oldalt kerek 🎤 mikrofon és kék gradiens ➤ küldés gomb — vonalas SVG ikonokkal, a mező szélességével szimmetrikusan. Mobilon nagyobb érintési felület.
- Csak megjelenés (`public/order-chat.js`, `public/style.css`, 2 új i18n kulcs RO+HU); a küldés/mikrofon/UIT-feltöltés logikája változatlan. Cache-bust `?v=20261010chatui`.

## 2026-10-09 — 💬 AI-chat 2.0, 2. kör: a maradék konzol-funkciók chatből (85 funkció)

- **`lib/chatTools/admin.js`** (+10 funkció): `order.bulk_post_delivery` (a kijelölt vagy felsorolt fuvarokon lezárás / számlaszám / postázás / fizetés / megjegyzés egy ✅-vel, a meglévő `setOrderPostDeliveryBulk`-on), `order.uit_add` + `order.uit_list`, `order.leg_add` (útközbeni átadás másik sofőrnek/járműnek), `ecmr.create` (utána az e-CMR oldal nyílik az aláíráshoz), `vcalc.order_cost` (egy fuvar költsége és várható eredménye a mentett költségtételekből, megadott gázolaj-árral) + `vcalc.order_cost_save`, `stats.goal_set` és `company.settings_update` (csak Admin), `docs.register_update` (bejegyzés módosítása / sztornó).
- **Visszavonás:** mindegyik új írásnál (a tömeges lezárás kivételével), és a `vehicle.create`-nél is (csak ha a járművet még nem használja fuvar).
- **Javítva:** a UIT-felvitel (`POST /api/orders/:id/uit`) nem ellenőrizte a fuvar tulajdonjogát — a közös `addUitCode` most ellenőrzi (404). A chat a cégadat- és a nyilvántartás-mentésnél kiegészíti a kérést a meglévő értékekkel, így nem nulláz más mezőt.
- **Súgó:** új „🧰 Tömeges, UIT, kalkuláció, beállítások” példacsoport. AUDIT.md: a mainen bent maradt merge-jelölő rendbe téve (48. = chat 1. kör, 49. = ez a kör).
- **Teszt:** `chat-tools-db.test.js` +1 nagy valódi-DB eset (írás → DB → visszavonás minden új funkcióra, cross-tenant, Manager-tiltás). Valódi DB-vel 1765 teszt zöld.

## 2026-10-09 — 💬 AI-chat 2.0: a teljes admin/manager konzol chatből (1–8. fázis, PR #541)

- **Terv:** `CHAT-AI-TERV.md` — csak Admin/Manager felület (a sofőr nem kap chat-irányítást).
- **`lib/chatTools/`** képesség-katalógus (75 funkció): olvasás / írás (✅) / veszélyes írás (be kell írni: IGEN/DA) / navigáció; szerep + granulált jog (`orders_delete`, `stats_finance`, `invoice_issue`, `users_manage`) + csomag-kapu, végrehajtáskor újra ellenőrizve; a végrehajtás a meglévő handlereken. Névfeloldás szerveren (`resolve.js`: fuvar/fuvarok/sofőr/jármű/vontató/pótkocsi/ügyfél/alvállalkozó/dátum/időszak/összeg).
- **`lib/chatRouter.js`** AI-szándékfelismerés csak tool-sémákkal (cég-adat nélkül), több lépés egy mondatban, „erre gondoltál?” gombok — a nem értett kérés többé nem esik az új-fuvar vázlatba. Limit: 60 AI-hívás / 10 perc / felhasználó.
- **Területek:** navigáció (minden menüpont) + súgó · fuvarok (lista, mezők, státusz, kiosztás, alvállalkozó, fizetés, dokumentum-nyomkövetés, törlés/visszaállítás, lezárás visszavonása, útdíj, leadás-kérés, sablonok, árajánlatok, követő-link, kiosztási javaslat) · flotta (járművek, párosítás, élő GPS, lejáratok, szerviz rögzítés/halasztás/elvégezve, üzemanyagkártya) · sofőrök (elszámolás, járandóság diurna-napokkal, kifizetés, alapbér, meghívó) · pénzügy (BNR, bevétel, fizetési ütemterv, kimenő számlák, **számla kiállítás / storno** dupla megerősítéssel, anomáliák) · ügyfelek (ANAF-ból felvétel, módosítás) · alvállalkozók (+ bejövő számla rögzítés/fizetés) · dokumentumok (keresés, hiányzó menetlevél, sorszám-foglalás) · raktár · levelek (csak fejléc) · értesítések · operatív összefoglaló · kedvenc helyek.
- **Terv-kártya:** több írás egy ✅-vel, hibánál megáll. **Visszavonás:** `db/chat-action-log.sql`, „↩️ Visszavonás” gomb + „vond vissza az előzőt” (24 órán belül, saját művelet).
- **Kliens:** a nyitott fül, a megnyitott fuvar és a kijelölt sorok kontextusa; fehérlistás UI-parancsok (`OrderChat.runUi`). Cache-bust `?v=20261009chat3`.
- **Tanulás:** `db/chat-learning.sql` (`chat_miss_log` 30 nap, `chat_learned_intents`), kapcsoló `chat-learning`; a 🧠 Tanult adatok fülön látható/törölhető; GDPR export + anonimizálás.
- **Javítva menet közben:** a sofőr-kiosztás a `plannerAssign` helyett `comUpdate`-en megy (a `plannerAssign` csak rendszámot fogad — a valódi-DB teszt tárta fel).
- **Teszt:** `tests/unit/chatTools.test.js` (28), `tests/integration/chat-tools-db.test.js` (5, valódi Postgres), `orderChat.test.js` +4, `learnedData.test.js` +1. Valódi DB-vel 1763 teszt zöld.

## 2026-10-09 — 🌐 Sofőr-fordító: komoly, általános tolmács + „Mit hall a másik?” visszaellenőrzés (PR #540)

- `handlers/translate.js`: új tolmács-utasítás — teljes, rövidítés nélküli fordítás; hangnem, magázás/tegezés, nem és szólások (értelem szerint) megtartva; beszédfelismerési hibák csendes javítása, de tartalom nem kitalálható. A sofőr-szleng csak fuvaros témában szakszó (a „sarkon vagyok” = utcasarok, nem élvédő). Kontextus 800 → 2500 karakter.
- Új `check: true` mód: szó szerinti visszafordítás, amiben a fordítás hibája látszik (nem simít ki semmit).
- `public/sofer-translate.js`: beszélgetésben az utolsó 10 lefordított sor a kontextus; minden lefordított buborékon és a Szöveg-fül eredményén „↩️ Mit hall a másik?” gomb → a fordítás visszafordítva a beszélő nyelvére. 3 új `sof.tr.*` kulcs (RO+HU), cache-bust `?v=20261009tr3`. +2 teszt.

## 2026-10-09 — 🌐 Sofőr-fordító: sofőr-szleng értése + partner-gomb a partner nyelvén (PR #539)

- `handlers/translate.js`: a prompt érti a sofőr-szlenget és a német/angol jövevényszavakat, és a célnyelv szakszavára fordít (pl. „spanifer”/„spanngurt”/„chingă” = rakományrögzítő heveder → PL „pas transportowy”; ponyva/prelată, rámpa, raklap, élvédő, csúszásgátló, CMR).
- `public/sofer-translate.js`: a partner gombja a partner saját nyelvén jelenik meg (pl. lengyelül „🎤 Mówię ja”), alatta kicsiben a sofőr nyelvén; 27 nyelv. Cache-bust `sofer-translate.js?v=20261009tr2`.

## 2026-10-09 — 🌐 Sofőr: AI fordító — lebegő ikon, szöveg- és élő beszélgetés-fordítás (PR #538)

- **Lebegő 🌐 ikon** a sofőr felületen (bal alsó sarok, csak ha a cégnél elérhető) → fordító-panel (`public/sofer-translate.js`).
- **🗣️ Beszélgetés (tolmács):** két nagy gomb (Én beszélek / Ő beszél) — beszédfelismerés a böngészőben (Web Speech API), AI-fordítás, a fordítás hangos felolvasása a másik nyelven; buborékos napló 🔊 újrafelolvasással; az utolsó sorok kontextusként mennek. Gépelve is működik (Én ➤ / Ő ➤).
- **✍️ Szöveg:** célnyelv + beírt/diktált szöveg → fordítás, 🔊 felolvasás, 📋 másolás. 27 nyelv; a beállítások megmaradnak.
- **Szerver** `handlers/translate.js`: `translateText` + `getTranslateStatus` (Sofer/Admin/Manager, új `ai-forditas` csomag-flag, Gemini, 120 fordítás / 10 perc / felhasználó). A szöveg nem tárolódik és nem kerül naplóba; a prompt adatként kezeli.
- A modál a `_SOF_MODALS`-ban (vissza-gomb zárja, lehúzásos frissítés nem zavar). Cache-bust `?v=20261009tr`.
- **Teszt:** új `tests/unit/translate.test.js` (8 eset); valódi DB-vel 1712 teszt zöld.

## 2026-10-09 — 💬 Chat: a beszélgetésből is ért, természetes mondatokban válaszol (PR #537)

- **Folytatás AI nélkül** (`lib/chatOps.js` `carryOver`, `handlers/orderChat.js`): „és a 0005?", „hát a 0003?", „dar 0002?" → az előző kérdés az új fuvarszámmal; „a 0003-at is" → az előző utasítás az új fuvarra (✅-kártya); „és Gondos?", „si Peto?" → az előző sofőr-kérdés az új névvel. Igés folytatás a rendes úton megy; ha semmi nem válaszolja meg helyben, az AI az eredeti szöveget kapja.
- **Névmások:** „add neki a 0004-et" → az előzményben említett sofőr; „és a telefonja?", „és az e-mail címe?", „numărul lui?" → az utoljára említett sofőr vagy ügyfél.
- **Mondatszerű válaszok** (HU+RO): fuvar (fizetve / postázva / számla / hiányzó dokumentum / állapot / sofőr), sofőr (hol tart, tankolás), elérhetőség („VESNA SRL telefonszáma nincs megadva, az e-mail címe: …"). A kártyák maradnak; a válasz mindig tartalmazza a fuvarszámot (a következő kérdés fókusza).
- **AI-prompt:** beszélgetős hangnem (`CHAT_STYLE` + levél `COMMON_RULES`), a folytatásokat a beszélgetésből értse, ne ismételje magát; a helyben megválaszolt üzenetek helyén tartalom nélküli jelölő.
- **Teszt:** új `tests/unit/chatConversation.test.js` (10 eset); valódi DB-vel 1703 teszt zöld.

## 2026-10-08 — 💬 Chat: teljes átvizsgálás — hibás bekötések javítva, hiányzó válaszok pótolva (PR #536)

- **Módszer:** valós Postgres-en ~110 jellemző HU/RO üzenet a teljes láncon (`orderChatTurn` → `chatOps` → `driverInfo` → levél/AI), műveleteknél a ✅ végrehajtással együtt; statikusan: minden `OrderChat.*` gomb ↔ export, RPC ↔ registry, szerver/kliens i18n-kulcs, CSS-osztály, cache-bust.
- **Hibák (`lib/chatOps.js`):**
  - **Dátum ≠ fuvarszám:** a `2026-10-15` dátumból `2026-10` fuvarszám lett, így a dátum-módosítás rossz fuvart kereshetett.
  - **Pénzösszeg:** „fizetve 1.500 EUR" → 1,5 EUR lett volna. Új `moneyIn`/`parseMoney` a nyers szövegből olvas (ezres elválasztó, tizedes, `€`).
  - **`dateIn`:** ellenőrzi a hónapot (az „1.500" nem 2030-as dátum), a pénzösszeget nem veszi dátumnak, és elfogadja a „15/10" alakot.
  - **„Lezárt fuvarok…":** a „lezárt fuvarok…" / „hány lezárt…?" státuszváltó kártyát adott az előzmény fuvarjára. A melléknév már nem ige (`statusAdj`), és a „mută" ige nem illeszkedik a „mutasd"-ra.
  - **Aktív vázlat:** a fuvarszám nélküli javítás a vázlathoz megy, nem jön „melyik fuvar?" kérdés.
  - **Súgószövegek:** a példa-fuvarszám kikerült, mert az előzményből fókusz-fuvarnak vette a rendszer.
  - **Ügyfél-helyzet:** a „Mi a helyzet a VESNA-val?" kérdést a napi összefoglaló nem nyeli el.
  - **Fuvar-adatlap:** a kártyákról `OrderChat.openOrder`-rel nyílik (a chatet bezárja).
- **E-mail-szándék (`handlers/mailChat.js`):** a „Peto e-mail címe?" típusú cím-kérdés nem indít levélírást.
- **Pótolva, AI nélkül:**
  - **Rövid fuvarszám:** „0002 hol tart?", „a 0003-mal", „ce e cu 0002", „duce 0004".
  - **Fuvarlisták:** aktív / kiosztásra váró / lezárt (hónapra/évre).
  - **Elérhetőség:** sofőr és ügyfél (📞 / WhatsApp).
  - **Köszönés / köszönet / súgó.**
  - **Új felismert formák:** „Mi jár le?", „add Petőnek", „a 0004 ára 1500 euró", „írj Petőnek, hogy…", árajánlat „1.2 euro/km" rátával.
- **Egyéb:**
  - `lib/driverInfo.js`: a „-nak/nek" ragtévesztés javítva.
  - `entity-detail.js` cache-bust (szeptember óta elavult volt).
- **Teszt:**
  - Új `tests/unit/chatAudit.test.js` (13 eset); 1635 Jest zöld.
  - Valós adatbázison az integrációs tesztek: 983 zöld.

## 2026-10-08 — 💬 Chat: bármit lehet kérdezni egy fuvarról (fizetve? postázva? milyen dokumentum hiányzik?) (PR #535)

- `lib/chatOps.js` `detectOrderView` kérdés-ág + `orderTopics` + `orderTracking`: egy fuvarról (fuvarszám, „ennek a", vagy az előzmény fókusz-fuvarja) feltett kérdésre közvetlen válasz + kártya „📋 Dokumentum-nyomkövetés" blokkal: lezárva / számla (számlaszám vagy kiállított számla) / postázva / postán visszaérkezett / kifizetve (részben + hátralék pénzügyi joggal) / UIT, és **hiányzó dokumentumok** (megbízás, CMR/POD, számla, UIT). Minden lekérdezés `company_id`-szűrt, paraméteres, opcionális oszlopok `to_jsonb` mintával.
- Kérdés sosem írás: `detectAction` felszólító ige nélküli kérdésre (`?`/kérdőszó) nem ad műveleti kártyát („a 0047 ki van fizetve?" → válasz, nem fizetés-rögzítés). Több fuvarra vonatkozó kérdés („hány fuvar kifizetetlen?") marad a kintlévőség-ágon.
- Teszt: +3 eset + valós Postgres-en ellenőrizve; 1680 Jest zöld.

## 2026-10-08 — 💬 Chat: „kifizetetlen fuvarok" kérdés = lista, nem fizetés-rögzítés (PR #534)

- `lib/chatOps.js` `NEG_PAY_RE`/`LISTQ_RE`: a „kifizetetlen / nem fizették / neplătit" és a kérdő/listázó üzenet („hány…?", „mutasd") többé NEM indít fizetés-műveletet (`detectAction`, `detectFocusFollowUp`, a tömeges `pdOps` sem jelöl fizetettnek) — eddig „Fizetést csak lezárt fuvarra lehet rögzíteni" jött.
- Helyette a kintlévőség-kártya: ügyfelenkénti összesítő + ÚJ fuvarszámos lista (legrégebbi elöl, max 30), időszak-szűrővel („idén / ebben az évben", hónapnév). `company_id`-szűrt, paraméteres, pénzügyi-jog kapu változatlan.
- Teszt: +5 eset + valós Postgres-en ellenőrizve; 1677 Jest zöld.

## 2026-10-08 — 💬 Chat: tömeges művelet fuvarszám-tartományra („CMD-2026-0001-től a 0047-ig") (PR #533)

- `lib/chatOps.js` `refRange` + `bulkOrders` tartomány-ág: „cmd-2026-0001 tol a 0047 ig mind postázva, kifizetve", „de la CMD-2026-0003 până la 0010 plătite" → tömeges ✅-kártya az előtag + számtartomány fuvarjaira (`company_id`-szűrt, paraméteres, max 500), végrehajtás a meglévő `setOrderPostDeliveryBulk`-kal. Eddig a chat az első fuvarszámra egyedi fizetést próbált („csak lezárt fuvarra"). Dátum (`2026-10-05`) nem tartomány.
- Teszt: +2 eset + valós Postgres-en végig (0001–0047 fizetve+postázva, 0048 érintetlen); 1672 Jest zöld.

## 2026-10-08 — 💬 Chat: „és kifizetve" a beszélgetésben lévő fuvarra vonatkozik (PR #532)

- `lib/chatOps.js` új `detectFocusFollowUp`: fuvarszám nélküli rövid folytatás („és kifizetve", „a számla lett kifizetve", „s-a plătit", „postáztuk", „számlaszám FCT-1") → az előzmény utolsó teljes fuvarszámára ✅-megerősítő kártya (fizetés: `markOrderPayment`, post-delivery: `setOrderPostDelivery`), `focus:true`. Aktív új-fuvar vázlat mellett is ide jön, nem az AI-hoz (eddig: „nincs ilyen mező" + újra feljött a „Ki a megrendelő?" kérdés). Fókusz-fuvar nélkül nem talál ki fuvart.
- Teszt: +5 eset (`chatDocUpload.test.js`); 1670 Jest zöld.

## 2026-10-08 — 💬 Chat: egy meglévő fuvarról lehet beszélgetni (fókusz-fuvar) (PR #531)
- **Hiba (képernyőkép):** a dokumentum-feltöltő kártya után a „ehhez a fuvarhoz egy megbízást hozzáadunk", „hozd elő ehhez a fuvarhoz a dokumentumokat és adatait", „A 47es" üzenetek az AI-hoz mentek, ami új fuvar-vázlatnak vette őket (hamisan „hozzáadjuk", a „47"-et referenciaként beírta), és a vázlat kérdései („Ki a megrendelő?") ott maradtak.
- **`lib/chatOps.js`:** új `focusOrder` — a szövegbeli fuvarszám, vagy utalásnál („ehhez / ennek a fuvarnak / acest transport") az előzmény legutóbbi teljes fuvarszáma (cégre szűrve). A dokumentum-feltöltés ezt használja (megbízás → `order` típus, „hozaadunk" elírás is). Új `detectOrderView`: „hozd elő / mutasd / adatai / dokumentumai" vagy csak egy rövid fuvarszám → fuvar-adatlap kártya (státusz, ügyfél, fel-/lerakás, sofőr, díj pénzügyi joggal) + a fuvar dokumentumai ⬇️ letöltéssel + 📎 feltöltés + 🔎 teljes adatlap. A teljes fuvarszám üres vázlatnál továbbra is a szerkesztésre tölti be a fuvart (PR #508). A számlaszám-beírás nem fut feltöltésre.
- **AI-védőkorlát** (`handlers/orderChat.js`): az AI csak a vázlatot szerkesztheti, dokumentumot/meglévő fuvart nem — nem állíthat ilyet, és csupasz fuvarszámot nem ír referenciába. A fuvarról szóló helyi válasznál (`focus`) a vázlat kérdései elrejtődnek. Teszt +4 (1665 zöld). Cache-bust `order-chat.js?v=20261008chatfocus`.

## 2026-10-08 — 💬 Chat: dokumentum-feltöltés fuvarhoz + az összefoglaló csak kérésre (PR #530)
- **Új chat-szándék (AI nélkül, `lib/chatOps.js` `detectDocUpload`)**: „számlát kell feltöltenem a legutóbb befejezett Vesna fuvarhoz" → a szerver megkeresi a fuvart (fuvarszám, vagy ügyfél + legutóbbi lezárt; különben az ügyfél 5 legutóbbi fuvarja), cégre szűrve, és kártyát ad „📎 Feltöltés ehhez" gombbal → a meglévő feltöltő ablak (`OrderDocs.openUpload`, a dokumentum-típus — számla/CMR/POD — előre beállítva; a számla-ellenőrzés AI nélkül fut). Eddig a kérés az AI-hoz ment, ami elutasította.
- **A napi összefoglaló nem nyílik meg magától** a chat megnyitásakor — csak kérésre („összefoglaló", „mai összefoglaló", „mai teendők", „rezumat").
- Teszt: `tests/unit/chatDocUpload.test.js` (+4). Cache-bust `?v=20261008chatdoc`.

## 2026-10-08 — 🧾 Feltöltött számla: számlaszám + dátum kiolvasása AI NÉLKÜL + a megrendelővel való egyezés jelzése (PR #529)

- **Kérés:** „Ha feltöltök egy számlát, a rendszer AI nélkül ki tudja venni a dátumot és a számlaszámot? A cégnevet hasonlítsa össze a megrendelővel, és ha nem egyezik, jelezze." (Két minta: e-Factura és sima FGO-elrendezés.)
- **Új `lib/invoiceText.js`** — a PDF szövegrétegéből (meglévő `services/pdf-extract`) determinisztikus mintákkal: számlaszám (`Factura VLR 01079` / `FACTURA VLR 01079` / `Seria X nr. N` / külön sorban álló `VLR 01079`), kiállítás dátuma (`Data emitere`, tartalék: első érvényes dátum), CUI-k, vevő/szállító neve (`Client`/`Furnizor` fejléc után). A lábléc „Factura circula fara…" mondatát nem veszi számlaszámnak.
- **Új `orderDocInspect`** (`handlers/orderDocs.js`, Admin/Manager): csak olvas, nem ment; a saját cég CUI-ját kiveszi, a vevőt a fuvar megrendelőjével veti össze (CUI, majd név jogi forma/ékezet nélkül) — ✅ egyezik / ✅ az alvállalkozó számlája / ⚠️ eltér (mi szerepel a számlán és ki a fuvar megrendelője). A feltöltést nem tiltja.
- **Feltöltő ablak:** fájl kiválasztásakor kiolvas, kitölti a számlaszámot + dátumot + „Számla" típust, és megmutatja az egyezést; fuvarváltáskor újraellenőriz; több PDF-nél mindegyik a saját számát/dátumát kapja. Fotó/szkennelt PDF → jelzi, hogy kézzel kell kitölteni.
- **Az AI ehhez nem fér hozzá**; a kifejezett AI-kiolvasók (megrendelő, bon, UIT) változatlanok. i18n 10 új `odoc.chk.*` (RO+HU), cache-bust `?v=20261008inv`. **Teszt:** +15 eset (a két valós elrendezés Chromiumban generált PDF-jén is ellenőrizve); valós Postgres 16-tal **1657 Jest zöld**.

## 2026-10-08 — 🔒 Az AI egyáltalán nem fér hozzá a dokumentumokhoz (PR #528)

- **Kérés:** „Az AI ne férjen hozzá a dokumentumokhoz egyáltalán."
- **Átvizsgálás:** a tárolt dokumentumok (fuvar-dokumentumok, POD-fotók, számlák, dokumentum-nyilvántartás, PDF-munkatér, beérkezett levelek) tartalma sehol nem jut AI-hoz. Egyetlen rés volt: a 💬 levél-chat a fuvar csatolható dokumentumainak **listáját (fájlnév + kulcs)** átadta az AI-nak, és az AI választotta ki a csatolmányt.
- **Javítás** (`handlers/mailChat.js`): a csatolmány-lista kikerült a promptból és az előző vázlatból is; a csatolmányt a **szerver választja kulcsszóból** (`pickAttachments`: számla / CMR-aláírt / dokumentum / fotó / „minden dokumentum"; „nélkül / fără / vedd ki" eltávolít), a korábbi és a kézzel bepipált választás megmarad. Az AI-nak kifejezett tiltás: dokumentumot, fájlnevet nem lát, nem találhat ki.
- A kifejezetten AI-kiolvasásra indított funkciók (megrendelő-, bon-, UIT-szkennelés) csak a felhasználó által éppen kiolvasásra kiválasztott fájlt látják — tárolt dokumentumot nem.
- **Teszt:** +1 eset + a promptban nincs fájlnév/kulcs; valós Postgres 16-tal **1641 Jest zöld**.

## 2026-10-08 — 📎 Fuvar-dokumentumok: számla / CMR / bármilyen dokumentum feltöltése fuvarhoz kötve + keresés fuvar vagy dátum szerint (PR #527)

- **Kérés:** „Lehessen számlát vagy bármilyen dokumentumot feltölteni és adott fuvarhoz kötni, utólag fuvartól vagy dátumtól keresve le lehessen tölteni."
- **Új menüpont: Dokumentumok → 📎 Fuvar-dokumentumok** (admin+manager, `order-docs` kapcsoló). Kereső (fuvarszám, ügyfél, fájlnév, dokumentumszám/számlaszám, helyszín, megjegyzés), típus-szűrő, mettől–meddig + gyors-gombok (e hónap / múlt hónap / utolsó 90 nap / mind). Soronként ⬇️ letöltés (aláírt változat is, ha van), ✏️ szerkesztés (típus, dátum, szám, megjegyzés, **átkötés másik fuvarra**), 🗑 törlés.
- **Feltöltés** (➕ gomb, vagy a fuvar ⋯ menü „📎 Dokumentum feltöltése"): fuvar-választó kereséssel, **több fájl egyszerre** (PDF, kép, Word/Excel, XML, TXT/CSV, ZIP; max 15 MB/fájl), típus (számla, CMR, POD, megrendelő, szerződés, vám, nyugta, egyéb), dokumentum-dátum (alap: ma), dokumentumszám, megjegyzés. A ⋯ menü „🗂️ A fuvar dokumentumai" a fuvarra szűrt listát nyitja.
- **Nincs párhuzamos tárolás:** a MEGLÉVŐ `order_documents` táblára épül (ugyanaz, amit a fuvar dokumentumai + az aláíró-motor használ), a letöltés a meglévő `orderDocGet`-en megy. Migráció `db/order-documents-meta.sql` (`doc_type`, `doc_date`, `ref_no`, `note`, `file_size` + régi sorok cég-horgonya + index). Új `handlers/orderDocs.js` (`orderDocSearch`/`orderDocOrderPick`/`orderDocAdd`/`orderDocUpdateMeta`/`orderDocDelete`).
- i18n ~45 új kulcs (RO+HU); cache-bust `?v=20261008odoc`. **Teszt:** +8 eset; valós Postgres 16-tal **1640 Jest zöld**.

## 2026-10-08 — 💬 Chatből is: tömeges fuvar-műveletek (fizetett / postázva / lezárva / számlaszám) + egy fuvar dokumentum-nyomkövetése (PR #526)

- **Kérés:** „A chatből is lehessen tömegesen fizetettnek jelölni — amit ebben a sessionben készítettél, mindent chatből lehessen vezérelni."
- **Tömeges művelet a chatben** (`lib/chatOps.js` `detectBulk`): „a szeptemberi összes fuvart jelöld fizetettnek", „toate cursele Bilka din septembrie: finalizează, trimise prin poștă și încasate", „zárd le a múlt havi fuvarokat", „minden szeptemberi lezárt fuvart jelölj fizetettnek". Hónap (HU/RO hónapnév, múlt/e havi, `2026-09`), opcionális ügyfél-szűrő, „lezárt" mint szűrő; egy mondatban több művelet. A kártya megmutatja az időszakot, a fuvarok számát + listáját, a változásokat és figyelmeztet a még nem lezárt fuvarokra — csak ✅-re fut, a MEGLÉVŐ `setOrderPostDeliveryBulk`-kal (ugyanaz a hónap-szabály, mint a Fuvarkezelés 📅 szűrője; fizetettnél a Pénzügy is rendeződik).
- **Egy fuvar dokumentum-nyomkövetése:** „a 0042-t postáztuk, számlaszám FCT-123", „a 0042 papírjai megérkeztek", „megjegyzés: …" → `setOrderPostDelivery`. A chates egy-fuvaros fizetés (`markOrderPayment`) teljes kifizetésnél a „Kifizetve" nyomkövetést is beállítja.
- **Biztonság:** a token csak a szűrőt + fehérlistás műveleteket hordozza, végrehajtáskor a fuvar-lista újra lekérdeződik (`company_id`-szűrt, max 500); más cég / felhasználó / lejárt token elutasítva. i18n súgó-példák (RO+HU), cache-bust `i18n.js?v=20261008chatbulk`. **Teszt:** +7 eset; valós Postgres 16-tal **1631 Jest zöld**.

## 2026-10-08 — ✏️ Fuvarok tömeges szerkesztése (lezárás · számla · posta · fizetés) + hónap-szűrő (PR #525)

- **Kérés:** „Tömeges fuvarszerkesztés van? Pl. a szeptemberi összes fuvart kiszámláztuk, postáztuk a dokumentumokat és beszedtük a pénzt."
- **Fuvarkezelés:** új 📅 **hónap-szűrő** (lerakás → felrakás → lezárás dátuma szerint) → „Mind kijelöl" → a kijelölő sávban új **✏️ Tömeges szerkesztés** gomb. A modalban csak a bepipált mezők változnak: 🏁 lezárás (Alocat/In Curs/Extern → Finalizat), 🧾 számlaszám (pl. gyűjtőszámla), 📬 posta elküldve, 📥 posta átvéve, 💶 fizetési státusz + beérkezés dátuma (opcionálisan a Pénzügy kintlévőségből is rendezve), 📝 megjegyzés.
- **Szerver:** `setOrderPostDeliveryBulk` (`handlers/orderPostDelivery.js`, a meglévő dokumentum-nyomkövetés tömeges párja) — Admin/Manager, max 500 fuvar, tranzakcióban; csak a saját cég nem törölt fuvarjai (idegen id kimarad), paraméteres SQL, audit `order.post_delivery.bulk`. A `comList` visszaadja a fel-/lerakás dátumát + a lezárás napját (a hónap-szűrőhöz).
- i18n 15 új `list.*` kulcs (RO+HU), a kijelölő-sáv számlálója is fordítva; cache-bust `?v=20261008bulk`. **Teszt:** +6 eset; valós Postgres 16-on is ellenőrizve (idegen cég fuvarja érintetlen). **1566 Jest zöld** (valós DB-vel 1624).

## 2026-10-08 — 💬 AI-chat bővítés: műveletek megerősítéssel, cégszintű kérdések, kiosztási javaslat, árajánlat, WhatsApp-üzenet, napi összefoglaló, 🎤 diktálás (PR #524)

- **Kérés:** „Csináld meg az összeset" — a chat 7 bővítése.
- **`lib/chatOps.js` (ÚJ, AI nélkül, determinisztikus):**
  1. **⚡ Műveletek megerősítéssel** — „rendeld Petőhöz a CMD-2026-0042-t", „B104VLR vigye a 0042-t", „jelöld fizetettnek a 0043-t", „állítsd lezártra…", „a 0042 felrakása holnapra csúszik", „a 0042 ára legyen 1350 EUR". A kártya megmutatja a régi → új értéket; csak ✅-re fut, a MEGLÉVŐ handlerekkel (`comUpdate` / `plannerAssign` / `markOrderPayment`). Sofőr-kiosztásnál a párosított vontató is kitöltődik, a státusz Disponibil → Alocat.
  2. **Cégszintű kérdések** — ☀️ napi teendők (opsCenter + insights + ma esedékes fel-/lerakások + hiányzó menetlevél), 💰 ki tartozik (pénzügyi joghoz kötve), 🏢 ügyfél-helyzet (aktív fuvarok, 90 napos forgalom, tartozás), ⏰ lejáró dokumentumok (rendszámra is szűrhető), 🔧 esedékes szerviz.
  3. **💡 Kiosztási javaslat** — „ki vihetné a 0050-et?" → a Visszfuvar-radar legjobb 3 kamionja (távolság, élő GPS, átfedés/túlsúly/FTL jelzés) egy-kattintásos kiosztó gombbal; ha nincs találat, a szabad sofőrök listája.
  4. **💶 Árajánlat** — „mennyibe kerülne Kolozsvárról Budapestre 13 t?" (HU ragok, nyíl, „de la … la") → km + menetidő + útdíj + üzemanyag (a cég menetleveleinek átlagárából) + a cég korábbi fuvarjainak medián €/km-e → javasolt ár + árrés; 💾 mentés az Árajánlatok közé (`quoteSave`), ➡️ fuvar kiírása belőle.
  5. **💬 Üzenet a sofőrnek** — „írd meg Petőnek, hogy…" → előnézet + WhatsApp-link előre kitöltött szöveggel (07… → 407…).
  6. **☀️ Napi összefoglaló** a chat első megnyitásakor (`orderChatBrief`).
  7. **🎤 Diktálás** — Web Speech API a beíró mező mellett (RO/HU a felület nyelvén; ha a böngésző nem tudja, a gomb nem jelenik meg).
- **`handlers/orderChat.js`**: a `chatOps` a sofőr-kérdések előtt fut; új RPC-k `orderChatAction` (aláírt token végrehajtása) + `orderChatBrief`. Aktív vázlatnál a művelet csak a mostani üzenetben megadott fuvarszámra indul (a szerkesztés-folyamat érintetlen).
- **Kliens** (`public/order-chat.js`): `act`/`actCancel`/`prefill`/`mic`, a felhasznált gombok letiltva maradnak; CSS `.och-act*`/`.och-mic`; 4 új i18n kulcs (RO+HU). Cache-bust `?v=20261008chatops`.
- **Adat-minimalizálás:** ami AI nélkül lett megválaszolva (sofőr- és cégszintű kérdés, művelet, napi összefoglaló), az a későbbi fuvar-/levél-vázlatnál sem kerül az AI-hoz — az AI csak a vázlathoz tartozó üzeneteket látja (`local` jelölés, szerveren szűrve).
- **Teszt:** új `tests/unit/chatOps.test.js` (+24), valós Postgres 16-on minden új lekérdezés lefutott hibátlanul. **1560 Jest zöld.**

## 2026-10-08 — 💬 AI-chat: sofőr-kérdések AI nélkül — hol tart, tankolás, fogyasztás, vásárlás, határ, menetlevél, összesítő (PR #523)

- **Kérés:** a chatben („Peto hol tart a fuvarjával?") választ kapjunk, és mindent meg lehessen kérdezni, amit a sofőr csinál: mikor/hol/mennyit tankolt, fogyasztás adott időre stb.
- **`lib/driverInfo.js` (ÚJ)** — determinisztikus felismerés (téma + alany + időszak), szerveren renderelt kártya, **az AI nem kap adatot**. Témák: 📍 hol tart (állomás-idővonal + élő GPS hely/sebesség/tank/légvonal a következő állomásig + 🗺️ térkép + külföldön/RO), ⛽ tankolások (tétel saját dátuma szerint, AdBlue külön, ☁️ menetlevélen kívüli bonok), 📉 fogyasztás (súlyozott átlag + menetlevelenként + névleges eltérés), 🛒 vásárlások kategóriánként, 🛂 határátlépések, 📄 menetlevelek/km, 📎 dokumentumok, 📊 összesítő + idővonal, 🚚 „ki van úton?" flotta-lista.
- Alany: sofőrnév / tanult becenév / rendszám / fuvarszám; utókérdésnél az előzményből. Időszak: hét/nap/hónap/év/tartomány, alapból utolsó 30 nap. Több egyező név → választó gombok.
- **`handlers/orderChat.js`**: a sofőr-kérdés ág az e-mail ág előtt fut (`info:true` válasz); a fuvar-vázlat/előnézet érintetlen. **`public/order-chat.js`**: kártya a buborékban, a vázlat-kérdések megmaradnak; 🔎 → `EntityDetail.openOrder`. `lib/mailIntent.js` segédek exportálva.
- i18n `och.infoHint` (RO+HU), CSS `.och-info*`, cache-bust `?v=20261008drvinfo`. Teszt: `tests/unit/driverInfo.test.js` (+20) + `orderChat.test.js` (+3); **1535 Jest zöld**, valós Postgres 16-on ellenőrizve.

## 2026-10-08 — 🧠 Tanult adatok külön fülön (Adminisztráció) (PR #522)

- **Kérés:** a tanult dolgok ne a Menetleveleknél (és máshol) látszódjanak állandóan, hanem az Adminisztrációban, külön fülön.
- **Új „🧠 Tanult adatok" fül** (admin + manager, Adminisztráció csoport, `learned-data` funkció-kulcs). Ide költözött a Menetlevelek oldal tetejéről az **AI bon-szkennelés kártya** (BE/KI + betanult bon-minták) — a Menetlevelek oldalon már nem látszik.
- Alatta csoportonként lenyitható táblák (alapból csukva): **megrendelés-kiolvasó ügyfél-minták** (`order_scan_samples`) + a **💬 AI-chat memória** minden fajtája (cég → cím, felrakó → megbízó, megbízó → áru, sofőr-becenév, levél-címzett, levél-kinézet, levél-sablon). Elemenként 🗑 törlés + csoport-törlés; a törölt mintát a rendszer újratanulja.
- **`handlers/learnedData.js` (ÚJ)**: `learnedDataList` / `learnedDataDelete` — Admin/Manager, `company_id`-szűrt, paraméteres, `kind` fehérlista, törlés audit-naplózva (`learned.delete`), migráció-toleráns. Rövid összegzést ad, nem nyers JSON-t; a sofőr-becenévnél a sofőr NEVE látszik, nem az e-mailje.
- 21 új i18n kulcs (RO+HU), cache-bust `?v=20261008learn`. Teszt: `tests/unit/learnedData.test.js` (+5); **1569 Jest zöld** valós Postgres 16-tal.

## 2026-10-07 — 💬 Levél-chat: sofőr / jármű ÖSSZES fuvarja (teljes időszak) + tanulás (kevesebb AI) (PR #520)

- **Gyökér („Gondos Imre fuvarjait nem találom"):** az AI fuvar-adatkérésének NEM volt sofőr-szűrője, a szűrt kérés alapból csak 5 fuvart hozott, az AI-nak menő adat 9000 karakternél félbevágódott, a kártya max 10 volt, és a sofőr címzettként sem volt kereshető.
- **`lib/mailData.js`**: közös szűrt fuvar-lekérdezés (`sanitizeQuery`/`buildOrderWhere`/`queryOrders`) — **sofőr** (név/névtag/ékezet/rag-tűrő, tanult becenév; feloldás KIZÁRÓLAG szerveren `email_sofer`-re + beírt sofőrnév), **jármű** (rendszám normalizálva), ügyfél, státusz + csoportok (`active` = kiosztott/folyamatban, `open`), időszak; **időszak nélkül = teljes időszak, MINDEN találat** (max 500). Az AI összesítőt kap (darab, első/utolsó dátum, státusz-bontás) + max 40 tételes listát; JSON sosem vágódik félbe.
- **Élő lekérdezés-kártya** `{"query":{…}}`: küldéskor MINDEN illeszkedő fuvar bekerül; 9 fuvartól egyetlen kompakt táblázat (max 300 sor). Felrakó/lerakó cég is a kártyán.
- **`lib/mailIntent.js` (ÚJ, AI nélküli felismerés)**: sofőr / rendszám / státusz („kiosztott", „aktív", „lezárt"…) / időszak (összes, ez/múlt hónap, idén, tavaly, hónapnév RO/HU/EN, dátumtartomány, utolsó N nap) a cég saját listáiból. Kétértelmű név → választó kérdés. Felismeréskor az adat **előre** lekérve → 1 AI-hívás 2 helyett, a kártya mindig a teljes listát hozza, „neki / Imrének" → a sofőr a címzett, „részletesen" → bővebb mezők.
- **Tanulás**: elküldött ilyen levél tárgya/szövege sablonként (`order_chat_memory` `mail_tpl`, név/időszak helyőrzővel, személyes adat nélkül) → ugyanilyen kérésnél **AI nélkül** készül a levél („🧠 tanult minta"). Sofőr is címzett lehet (`_findNamed`).
- Teszt: `tests/unit/mailIntent.test.js` + 2 új chat-eset; **1563 Jest zöld** valós Postgres 16-tal.

## 2026-10-07 — 📥 Levelek: „üres a lista" javítva — mettől töltse be + miért üres diagnosztika

- **Gyökér (bekötött postafiók, üres lista):** három ok rejtette el csendben a leveleket: (1) a fiók csak a felvétel pillanatától (`since=now()`) töltött be — régi levél sosem; (2) az alapértelmezett „Kiktől: csak ismert feladók" szűrő minden mást kidobott; (3) a régi megrendelés-postafiókból átemelt fiók `use_inbox=false` volt. Ráadásul a lekérdezés a mappa LEGRÉGEBBI 200 levelén ragadt.
- **`services/mailbox.js` `syncHeaders`**: UID-keresés → a már ismert UID-k kihagyva → a LEGÚJABBAKKAL kezd (max 500/kör); a mappában látott és a szűrő által elrejtett darabszám rögzítve (`db/mail-accounts2-diag.sql`: `last_seen`/`last_skipped`).
- **Postafiók-űrlap**: új „Mettől töltse be" (csak új / 7 / 30 / 90 nap / 1 év; új fióknál alapból 30 nap), a fiók-kártyán „Mettől" + „legutóbb N levél, ebből M szűrve".
- **📥 Levelek üres lista**: fiókonként megmondja, MIÉRT üres (kikapcsolva / csak Megrendelésekre állítva / kapcsolódási hiba / még nem kérdezte le / nincs levél a dátum óta / N levelet a szűrő elrejtett) + „Postafiók beállítása" gomb. Csak darabszám, levél-adat nem tárolódik.
- Teszt: új `tests/unit/mailbox-sync.test.js` (+3). Cache-bust `?v=20261007mbxdiag`.

## 2026-10-07 — 💬 AI-chat e-mail: teljes formázás + fuvarkártyák a rendszerből + adat-lekérés + félkész-zár

- **Gyökér (képernyőképes eset):** az AI jól értette a kéréseket, de nem volt eszköze → kitalált („keretet adtam" — nem volt keret-opció), és „[Teljes adatok betöltése…]" helykitöltő **ki is ment** az ügyfélnek.
- **Teljes formázás** (`lib/mailBody.js`): az AI biztonságos jelöléssel ír (félkövér/dőlt/aláhúzott/áthúzott, címek, felsorolás, idézet, elválasztó, szín, kiemelés, méret, betűtípus, igazítás, keretes színes doboz, gomb, link) — minden karakter escape-elve, csak fehérlistás jelölés lesz HTML.
- **Bővített kinézet** (`lib/mailStyle.js`): keret a levél körül (szín/vastagság), sarkok, fejléc „csak cégnév" / „logó + cégnév", logó-háttér, cégnév-szín, betűméret, sorköz, 4 betűtípus.
- **Fuvarkártyák** (`lib/mailData.js`): a fuvaradatot a SZERVER rajzolja be a DB-ből (útvonal, fel-/lerakás, áru, jármű, státusz; ár/km/hivatkozás/ügyfél kérésre), rövid fuvarszámmal is („050" / „2026-049" → `CMD-2026-0050`), cégre szűrve. Az AI fuvaradatot nem ír.
- **Adat-lekérés csak a kérdéshez szükséges részre**: az AI `data_requests`-ben kér (fuvarok, statisztika, ügyfél, számlák, korábban elküldött leveleink, saját cégadat, járművek) → a szerver fehérlistás, csak-olvasó, `company_id`-szűrt lekérdezéssel adja, majd újrahívja az AI-t. E-mail cím, telefon, sofőr-személyes adat, beérkezett levél tartalma soha nem megy az AI-hoz.
- **Újraküldés**: `mail_sent.draft_json` (`db/mail-sent2-draft.sql`) → „küldjük újra a legutóbbit" pontosan visszatölti a szöveget, kártyákat, kinézetet.
- **Őszinte visszajelzés**: a változás-listát a szerver írja (mi változott ténylegesen); ha az AI változást állít, de semmi nem változott, a rendszer ezt jelzi. **Félkész-zár**: helykitöltős levél nem küldhető (teszt mehet). Az előnézet a valódi kimenő levél (logó, cégnév, kártyák, lábléc). +16 teszt, 1543+ zöld valós Postgres 16-tal. Cache-bust `?v=20261007mailfmt`.

## 2026-10-07 — 📤 Elküldött levelek + 💬 levélszál (Gmail-szerű Beérkezett / Elküldött)

- Új menüpont **📤 Elküldött levelek** (admin+manager, a 📥 Beérkezett levelek mellett; `feature-catalog` `mail-sent`). Mindkét fül tetején 📥 Beérkezett / 📤 Elküldött mappaváltó (közös `public/mail-inbox.js`, nincs párhuzamos modul).
- `db/mail-sent.sql` → `mail_sent`: a cég SAJÁT fiókjáról (`getCompanyMailer.send`) kiment MINDEN levél (válasz, fuvar-e-mail, AI-chat, sablon, e-mail szerkesztő) címzettje/tárgya/szövege + csatolmány-NEVEK, státusz (sikertelen is), küldő felhasználó, fuvar, Message-ID / In-Reply-To. Best-effort, a küldést nem akasztja meg.
- **Levélszál** (`mailThread`): a beérkezett levél + a mi válaszaink + az ügyfél újabb válaszai Message-ID / In-Reply-To / References láncon, időrendben. A beérkezett levelek TARTALMA továbbra sem tárolódik (a szálban csak fejléc, 👁 élőben nyílik); a saját elküldött szövegünk látszik. A Beérkezett lista „↩️ Megválaszolva ×N” jelzést kap.
- GDPR cég-export kiegészítve a `mail_sent`-tel. +5 teszt; valós Postgres 16-on verifikálva (3 tagú szál). Cache-bust `?v=20261007sent`. (Az Elküldött mappa a bevezetéstől tölt — a korábbi levelek szövege nem volt eltárolva.)

## 2026-10-07 — FIX: AI „kvóta elfogyott” tévesen — a modell-lánc a kulcshoz ténylegesen elérhető modellekből épül

- A hiba (404) nem kvóta volt, hanem kivont modellek (`gemini-1.5-*` stb.); az üzenet csak az utolsó modell státuszát mutatta. `lib/geminiJson.js`: `ListModels`-ből (6 órás cache) a kivont modellek kimaradnak, MINDEN elérhető szöveges Gemini-modell sorban bekerül (stabil flash/lite → pro → preview; Gemma/TTS/kép/embedding kihagyva); a hibaüzenet a valódi okot mondja (404 = nincs elérhető modell / 429 = kvóta / egyéb: modellenkénti státusz). +3 teszt.

## 2026-10-07 — 📬 Több postafiók + 📥 Levelek (csak fejléc) + ↩️ válasz sablonnal / AI-val (PR #515)

- **📤 Elküldött mappa:** a programból küldött válasz / új e-mail / fuvar-e-mail másolata a bekötött postafiók „Elküldött” mappájába is bekerül (IMAP APPEND, `services/mailbox.js` `appendSent`, best-effort); a feladó címével egyező fiókot választja, különben az első „Levelek” fiókot. Gmail/Outlook SMTP-n át küldve kihagyva (a szolgáltató magától menti → nincs dupla).
- **Postafiókok (Integrációk → 📬):** több IMAP-fiók; fiókonként szerep (📄 Megrendelések / 📥 Levelek + válasz), mappák, engedélyezett feladók (ügyfeleim+alvállalkozóim+kontaktjaim / egyedi lista / mind). A régi egy-fiókos megrendelés-postafiók automatikusan átkerül (`db/mail-accounts.sql`).
- **Adatvédelem:** a háttér CSAK feladót + tárgyat + dátumot gyűjt (`mail_headers`); a levél tartalma csak kattintásra töltődik be, és nem tárolódik.
- **Beérkező megrendelések:** a levelek „📄 Megnyit + kiolvas" gombbal kerülnek a kiolvasóhoz (AI) — nincs automatikus feldolgozás.
- **📥 Levelek fül:** lista → megnyitás (szöveg + csatolmány letöltés + kapcsolt fuvar) → ↩️ Válasz: címzett zárolva a feladóra, „Re:" tárgy, levélszál-fejlécek, idézet, fuvarhoz kötött levélnél sablon + csatolmány + követő-link, előnézet megerősítés küldés előtt, céges lábléc.
- **💬 Válasz AI-val:** az AI a levelet nem látja, csak a chatbe írt szöveget; címzett/tárgy a szerverről, előnézet a chatben.
- `services/mailbox.js`, `handlers/mailbox.js`, `public/mail-inbox.js`, `public/mail-accounts-card.js`; `services/email.js` `In-Reply-To`/`References`; feature-kulcs `mail-inbox`; ~75 új i18n (RO+HU); cache-bust `?v=20261007mbx`. **1513 Jest zöld** (+11).

## 2026-10-07 — E-mailek: KÖTELEZŐ céges lábléc az arculatból + automatikus kontraszt (PR #514)
- **Szabály:** minden, a cég nevében kimenő levél (cég saját fiókja / `getCompanyMailer` és a közös feladós `sendClientEmail`, ha cégé a levél) alján fix lábléc: cég-logó + cégnév + CUI · Reg.Com. · ☏ · ✉ · web + cím — a sofőr-elszámolási nyomtatványok fejlécének mintájára, a `companies` + `company_branding` arculatból. Dupla lábléc nincs (jelölő), cégnév nélkül nincs lábléc. A lábléc mindig világos háttér + sötét szöveg.
- **Kontraszt:** a chatben választott színeknél a szöveg/fejléc-felirat/link színe automatikusan olvashatóra vált (WCAG ≥ 4.5), ha a kért szín beleolvadna a háttérbe; az előnézet ugyanígy számol. Új `lib/mailStyle.js` `contrast`/`readableOn`/`ensureText`/`companyFooterHtml`, `services/email.js` `appendCompanyFooter`. +4 Jest, cache-bust `?v=20261007ochfoot`.

## 2026-10-07 — 💬 AI-chat e-mail: kinézet (színek/elrendezés) a chatben + felhasználónkénti alapértelmezett kinézet (PR #513)
- A levél kinézete a chatben állítható („legyen kék fejléc-sávval", „középre", „sötétkék háttér", „serif betű", „szélesebb"): kiemelő szín, háttér, levél-háttér, szövegszín, igazítás, fejléc (logó / színes sáv / nincs), betű, szélesség. Élő előnézet a chatben.
- „Mentsd el alapértelmezettnek" (vagy ⭐ gomb) → a FELHASZNÁLÓ saját alapértelmezett kinézete (stílus + opc. vizuális sablon); minden új levele ezzel indul, amíg másképp nem kéri; „↺ Eredeti kinézet" törli. Tárolás: `order_chat_memory` (`mail_style`, kulcs `user:<id>`, cégenként).
- Új `lib/mailStyle.js` (szigorú fehérlista: csak #rrggbb + felsorolt értékek → nincs CSS/markup-injekció); a `wrapBrandedEmail` / `sendClientEmail` / `sendOrderEmail` opcionális `style`-t kap (a régi kinézet változatlan, ha nincs). Új RPC `mailChatSaveStyle`. +5 Jest, cache-bust `?v=20261007ochlook`.

## 2026-10-07 — 💬 AI-chat: fuvar nélküli (általános) e-mail is (PR #512)
- A chat e-mail ága fuvarszám nélkül is ír levelet (ajánlat, tájékoztatás, emlékeztető, bármi): a címzett a beírt e-mail cím, vagy egy név, amit a szerver a cég SAJÁT ügyfél / alvállalkozó / e-mail-kontakt listájából old fel (`company_id`-szűrten; több találatnál választó gombok; az AI a listákat nem kapja meg). Küldés a cég saját feladó-fiókjáról, céges arculattal; teszt a közös címről a saját címre. Tanulás: név → cím (`mail_pref`). Csatolmány/követő-link csak fuvaros levélnél. +4 Jest, cache-bust `?v=20261007ochmail2`.

## 2026-10-07 — 💬 AI-chat: e-mail a fuvarról ugyanabban a chatben (PR #511)
- A lebegő 💬 gombbal nyíló chat amit a felhasználó ír, abba kezd: ha e-mailt kér (pl. „küldd el a CMD-2026-0042 megrendelőjének a számlát és a követő-linket emailben"), fuvar-vázlat helyett **levél-vázlat** készül — címzett, tárgy, szöveg, csatolmányok, követő-link, opc. vizuális sablon. Javítás a chatben, a csatolmányok az előnézetben is ki-be kapcsolhatók; **✉️ Teszt magamnak** / **📤 Küldés** (megerősítéssel).
- Új `handlers/mailChat.js` (`mailChatSend` RPC + az `orderChatTurn` e-mail ága): a fuvar-adatok/csatolmányok a meglévő `getOrderEmailData`-ból, a küldés a meglévő `sendOrderEmail`-en (cég saját SMTP/Brevo, teszt a közös címről). A címzett (ügyfél / alvállalkozó / a felhasználó által beírt cím) a szerveren oldódik fel; az AI e-mail-címet nem kap. Tanulás: `mail_pref` (ügyfélenkénti cím + nyelv) a közös `lib/chatMemory.js`-ben. Rate-limit 20 küldés/óra/felhasználó. Pro csomag (`ai-szoveges-fuvar`). +11 Jest, cache-bust `?v=20261007ochmail`.

## 2026-10-07 — Szöveges fuvarkiírás: lebegő 💬 AI gomb minden fülön (a 🐛 mellett) (PR #510)
- Az admin/manager konzolon a 🐛 hibabejelentő gomb mellett (balra) új kerek **💬 AI** gomb: bármelyik fülről egy kattintással megnyitja a szöveges fuvarkiírás chatet (új fuvar, vagy meglévő módosítása fuvarszámmal). Csak akkor látszik, ha a csomag tartalmazza (`ai-szoveges-fuvar`, Pro-tól) — a meglévő `applyFeatureFlags` kapcsolja. A gombot az `order-chat.js` maga hozza létre (`OrderChat.setFab`), nyitott chatnél a modal takarja. 1 új i18n (`och.fab`, RO+HU), cache-bust `?v=20261007ochfab`. Tisztán kliens-oldali.

## 2026-10-07 — UIT-kód fotózással vagy feltöltéssel (kép / PDF) a fuvarhoz (PR #509)
- **📷 Fotó** és **📎 Feltöltés (kép / PDF)** gomb a UIT-mezőnél MINDENHOL: fuvar-kiírás (a kiolvasott kódok chipként várnak, mentéskor a fuvarhoz kerülnek a bizonylattal), fuvar-szerkesztő (azonnal ment, a kiválasztott lerakóhoz is), ⋯ UIT-panel, sofőr UIT-ablak. Eddig csak kamerás fotó volt, és csak a panelen/sofőrnél.
- **A 💬 Szöveges fuvarkiírás chatjében is:** a beíró mező alatt **📷 UIT** / **📎 UIT** gomb — a kiolvasott kódok a vázlatba és az előnézetbe kerülnek (chip, ✕-szel levehető, az AI is látja; beírt UIT-kódot is felvesz), mentéskor a bizonylattal együtt a fuvarhoz kerülnek. Meglévő fuvar módosításánál az új kódok hozzáadódnak, a már rögzítettek megmaradnak („+N már rögzítve").
- A PDF (pl. az ANAF e-Transport visszaigazolás) is kiolvasható: a Gemini PDF-ként kapja; a bizonylat a kód mellett megmarad, 📄 ikonnal megnyitható/letölthető.
- Közös kliens-segéd `public/uit-scan.js` (a két régi, duplikált kamera-kód helyett); közös szerver-szabály `lib/uitFormat.js` `sanitizeUitPhoto` (fehérlista: jpeg/png/webp/heic/gif/pdf, max 8 MB — SVG szándékosan nem). `comCreate` a kiíráskori kódok bizonylatát is menti. 14 új `uitscan.*` i18n (RO+HU), cache-bust `?v=20261007uitscan`; +6 teszt (1472 zöld valós DB-vel).

## 2026-10-07 — Szöveges fuvarkiírás: tanulás + meglévő fuvar módosítása fuvarszámmal (PR #508)
- **Szerkesztés:** a chatbe csak a fuvarszámot írva (pl. `CMD-2026-0042`, vagy a belső id) a rendszer megkeresi a cég saját fuvarját (`company_id`-szűrt, törölt nem), betölti az előnézetbe, és a javítás ugyanígy a chatben megy (a szám mellé rögtön javítás is írható). Narancs „✏️ Meglévő fuvar módosítása" sáv, „✅ Módosítás mentése" gomb → a MEGLÉVŐ `comUpdate` (stop-csere a `replaceStopsForOrder`-rel, a sofőr-állomások megmaradnak). Sofőrt/rendszámot csak akkor küld, ha változott (külsős kiosztás érintetlen); új sofőr Disponibil fuvaron → Alocat. Módosításnál az FTL/LTL és a dátum nélküli régi stop nem blokkol.
- **Tanulás (`db/order-chat-memory.sql`, `order_chat_memory`):** a MENTETT fuvarokból cégenként megjegyzi: cég → teljes cím (ha most csak a várost írják), felrakó cég → megrendelő, megrendelő → szokásos áru-típus (+LTL méret), sofőr-becenév („Peti") → sofőr. Az előnézetben „🧠 tanult" jelölés, a chatben javítható; a legutóbbi mentés felülírja (self-healing). Az AI-hoz semmi nem megy belőle, a beszélgetés szövege nem tárolódik. GDPR: az anonimizálás a sofőr tanult beceneveit is törli.
- 5 új `och.*` i18n (RO+HU), cache-bust `?v=20261007och3`; +10 teszt, valós Postgres 16-on végig verifikálva.

## 2026-10-07 — Szöveges fuvarkiírás: teljes mobil-optimalizálás (PR #507)
- Telefonon (≤860px) két fül: **💬 Chat / 📋 Előnézet** — egyszerre egy panel, teljes képernyő (`100dvh`, notch/safe-area). Az Előnézet fülön jelvény: **⚠️ N** (hiányzó tétel) / **✅** (kész, pulzál). A chatben kész fuvarnál „✅ A fuvar kész — előnézet és mentés →" gomb.
- A „✅ Fuvar mentése" gomb az előnézet alján fixen látszik (eddig ~500px-szel a képernyő alatt volt); mentés után vissza a chat fülre a siker-üzenettel.
- Beíró mező 16px (iOS Safari nem közelít rá), rövidebb placeholder, nagyobb érintési felületek (válaszgombok, Küldés), fejlécben az „Új beszélgetés" csak 🔄 ikon. Asztali nézet változatlan. 4 új `och.*` i18n (RO+HU), cache-bust `?v=20261007och2`.

## 2026-10-07 — ÚJ: 💬 Szöveges fuvarkiírás (AI-chat), Pro csomagtól (PR #506)
- A Fuvar kiírás tetején új „💬 Szöveges fuvarkiírás (AI)" gomb (admin + manager) → chat-ablak: a diszpécser szabad szöveggel leírja a fuvart, az AI összeállítja, ami nem egyértelmű, arra kattintható válaszgombokkal rákérdez; a javítás is a chatben megy („a második lerakás csütörtök").
- Jobb oldalt a TELJES fuvar EGYBEN látszik (megrendelő, minden állomás sorrendben dátum + nap-névvel, áru, sofőr, vontató, pótkocsi, ár, km, hiányzó tételek) — nem lépésenként. Mentés: „✅ Fuvar mentése" → a meglévő `comCreate` (fuvar-szám, multi-stop, auto-párosítás változatlan).
- **Megrendelő CUI-val:** ha még nincs ilyen ügyfél, ANAF-lekérdezéssel a teljes cégadat bekerül és **elmentődik az ügyfelek közé**, a fuvar ehhez kötődik (`orders.client_id`). Meglévő CUI → nincs új ügyfél.
- Szerver-oldali feloldás (`handlers/orderChat.js`: `orderChatTurn` / `orderChatCreate`): sofőr név szerint (ékezet-független, több találatnál kérdez), sofőrhöz rendelt vontató + alap pótkocsi, mentett helyszín, automatikus útvonal-km; relatív napok (hétfő/kedd) a mai dátumból (Bukarest). Az AI-hoz CSAK a beszélgetés + vázlat megy — a sofőr-/jármű-/ügyfél-lista nem.
- Csomag-kapu `ai-szoveges-fuvar` (Pro/Business; Alap+Standard KI — `db/order-chat-plan-feature.sql`), developer cégenként felülírhatja. Új `public/order-chat.js`, ~45 `och.*` i18n (RO+HU), CSS `#ochModal` (világos+sötét, mobil). +16 Jest; valós Postgres 16-on végig-tesztelve.

## 2026-10-01 — Sofőr-elszámolás: diurnás napok (benti / kinti) a sofőr kártyáján (PR #505)
- `getDriverBalance` új `diurna_days` mező: a sofőr menetleveleiből a kiválasztott időszakra (beírt út-dátum, `eff_date`) összegzett `diurna_interna` / `diurna_externa` + menetlevél-szám; cég-horgony (`company_id`, fallback users-join), best-effort.
- A részletes sofőr-nézet egyenleg-kártyáján új sor: 🗓️ Diurnás napok — 🏠 Benti / 🌍 Kinti / Σ nap (N menetlevél). Csak kijelzés, nyomtatványba nem kerül. Új `fe.dc.dd*` i18n (RO+HU), cache-bust `?v=20261001ddays`.

## 2026-10-01 — Decont sumar: Napidíj + alapbér = teljes − előleg; napidíj = ebből − alapbér (PR #504)
- `_dcSumBuildSummaryHtml` számítás: **Napidíj + alapbér** = teljes járandóság − kifizetett előleg; **Fennmaradó napidíj** = (teljes − előleg) − alapbér. A végösszeg nem változik, csak a köztes sor most valóban a napidíj + alapbér összegét mutatja.
- A „Teljes járandóság" mellé kisbetűs, zárójeles jelzés: „(napidíj + alapbér)" (új `fe.sum.totalHint`, RO+HU). Cache-bust `?v=20261001sumar9`.

## 2026-10-01 — Decont sumar: sorrend Teljes → Előleg → Napidíj+Alapbér → Alapbér → Fennmaradó napidíj (PR #503)
- A felhasználó kérése szerinti sorrend és felirat (`fe.sum.diurnaCalc` = HU „Napidíj + alapbér”, RO „Diurnă + salariu de bază”); a BNR-árfolyam a táblázat alá került lábjegyzetként. Az értékek változatlanok. Cache-bust `?v=20261001sumar8`.

## 2026-10-01 — Decont sumar: a Napidíj sor felirata „Napidíj (teljes − alapbér)” (PR #502)
- Új `fe.sum.diurnaCalc` kulcs (RO „Diurnă (total − salariu de bază)”, HU „Napidíj (teljes − alapbér)”), csak a Decont sumar összesítőjében; az érték változatlan. Cache-bust `?v=20261001sumar7`.

## 2026-10-01 — Decont sumar: előleg a teljes alatt + „Fennmaradó napidíj” záró sor (PR #501)
- Az összesítő új sorrendje: Total drepturi → 💸 Avans (közvetlenül a teljes alatt) → Curs BNR → Salariu de bază → Diurna → 🟰 **Diurnă rămasă de plată / Fennmaradó napidíj** (= Diurna − Avans, RON + EUR).
- A „⚖️ Rest de plată” (teljes − előleg) sor kivéve — ez okozta a félreértést, mert az alapbért is tartalmazta. Csak kliens-oldal (`public/fleet-extra-v2.js`, `public/i18n.js`), cache-bust `?v=20261001sumar6`.

## 2026-10-01 — Decont sumar: záró sor felirata „Fizetendő − diurna” (PR #500)
- `fe.sum.restMinusBase` felirat: RO „Rest de plată − diurnă”, HU „Fizetendő − diurna” (az érték változatlan: fizetendő − alapbér). Cache-bust `?v=20261001sumar5`.

## 2026-10-01 — Decont sumar: az Avans sor a Diurna elé került (PR #499)
- `_dcSumBuildSummaryHtml`: sorrend Total → BNR → Avans → Diurna → Rest de plată → Salariu de bază → Rest − salariu. Cache-bust `?v=20261001sumar4`. Csak kliens; 1382 Jest zöld.

## 2026-10-01 — Decont sumar: alapbér a fizetendő alatt + „Fizetendő − alapbér” záró sor (PR #498)
- `public/fleet-extra-v2.js` `_dcSumBuildSummaryHtml`: a Salariu de bază sor a Rest de plată ALÁ került (levonásként), a végére új kiemelt sor: **Rest de plată − salariu de bază** (RON + EUR a BNR-en).
- Új i18n `fe.sum.restMinusBase` (RO+HU). Cache-bust `?v=20261001sumar3`. Csak kliens; 1382 Jest zöld.

## 2026-10-01 — FIX: járandóság-összegek 0-nak számolódtak (pg DATE → JS Date) + Decont sumar: diurna-dátumok naptár nélküli tételeknél is (PR #497)

- **Bejelentés (kinyomtatott Decont sumar, Gondos Imre · 2026. szeptember):** „Teljes járandóság 0,00 RON", az előleg nem jelent meg, a diurnánál nem voltak dátumok.
- **Gyökérok:** a `pg` driver a `DATE` oszlopot JS `Date` objektumként adja (a `db.js`-ben nincs type-parser). A `_periodPortion` / `_monthOfEarning` / az allokáció `monthOf(paid_at)` / a „mit fedez" hónap-kulcs `String(date).slice(0,10)`-zel dolgozott → `"Tue Sep 05"` → egyetlen tétel sem esett az időszakba → `totals.earned` = 0 és az időszakra elszámolt előleg (`totals.settled`) is 0; a same-month-first allokáció sem találta a hónapot. A tesztek string-dátumokkal mockoltak, ezért nem jött elő. Érintette a Decont oficial / Decont lunar összegeit is.
- **Fix (`handlers/fleetCompliance.js`):** új közös `_isoDate(v)` (Date → helyi `YYYY-MM-DD`, string → első 10 karakter); mind a négy helyen erre cserélve. **Regresszió-teszt** valódi `Date` objektumokkal (`settlement-sheet.test.js`) — a fix nélkül pontosan a PDF-beli 0-t adja.
- **Decont sumar (`public/fleet-extra-v2.js`):** a naptár nélkül (csak mennyiséggel) rögzített diurna/napidíj tételeknél a tétel dátuma + mennyiség (pl. „07.09 ×22") is kiíródik a bejelölt napok mellé; a mennyiség-oszlop napi jogcímnél „zile/nap".
- Cache-bust `?v=20261001sumar2`. **1382 Jest zöld** (+1).

## 2026-10-01 — ÚJ dokumentum: „📋 Decont sumar" — tételárak nélküli összesítő (diurna-napok + jogcímek darabszámmal, összegek csak a végén) (PR #496)

- **Kérés:** nyomtatható lap az időszak teljes járandóságáról: tételenként NINCS ár — a diurnánál a bejelölt napok pontosan, a többi jogcímnél csak a darabszám (pl. 5× Încărcare/Descărcare); a végén Total (EUR + BNR + RON), a megadott Salariu de bază KÜLÖN sorban, a levonás utáni Diurna, a már kifizetett előleg (csak ami az időszak tételeire volt elszámolva, úgy, ahogy a kifizetéskor megadták — nem számoljuk át), és a fennmaradó fizetendő.
- **`public/fleet-extra-v2.js`:** új 5. kártya a „📄 Nyomtatás / Dokumentum" választóban; a MEGLÉVŐ Decont oficial modal `'sumar'` módja (`_dcOfMode`) — ugyanaz az adatforrás (`getMonthlySettlementSheet`), időszak-presetek, alapbér-mentés (`setDriverBaseSalary`) + kézi BNR, nyomtatás (ismétlődő fejléc), e-mail. Új `_dcSumRightsHtml` (diurna: az időszakba eső napok dátumlistája, napszám; „Egyéb" típus a saját megnevezésén, a többi típus a típusnevén; mennyiség-összeg) és `_dcSumBuildSummaryHtml` (Total drepturi → Curs BNR → Salariu de bază → Diurna = total − alapbér → Avans (`totals.settled`, a kifizetéskori allokáció) → Rest de plată, mind RON + EUR). Kivehető szakaszok külön `sumar` docType-pal. A Decont oficial változatlan.
- Nincs szerver-/séma-változás. i18n 15 új `fe.doc.sumar*`/`fe.sum.*` (RO+HU), CSS teal kártya-akcent, cache-bust `?v=20261001sumar`. **1381 Jest zöld** + jsdom-harness (napok szűrése, ár-mentesség, BNR-váltás, nyomtatás, mód-váltás vissza oficialra).

## 2026-10-01 — Kifizetés-modal: az időszak TELJES járandósága, a már kifizetett rész megjelölve (PR #495)

- **Kérés:** a kifizetés ablakban jelenjen meg az adott havi teljes járandóság, a már kifizetett tételek is — csak legyenek megjelölve, hogy már kifizetett rész.
- **Szerver** (`getDriverEarningAllocation`): új opcionális `include_paid:true` — a teljesen kifizetett tételek is visszajönnek `paid:true`, `remaining=0` jelzéssel; a hónap- és össz-hátralékba nem számítanak. Régi hívók (alapértelmezés) változatlanok.
- **Kliens** (`public/fleet-extra-v2.js` `#dcAllocModal`): az időszak-kártya hármas bontása — **Teljes járandóság (kifizetettel együtt)** / **✓ Már kifizetve** / **Hátralék (fizetendő)**, mind RON + EUR. A hónap-kártya fejléce ugyanígy. A teljesen kifizetett tétel zöld ✓ jellel, halványítva, „✓ Kifizetve" badge-dzsel, pipa és összeg-mező nélkül; a részben kifizetett tételnél „Járandóság · ✓ Már kifizetve" sor a hátralék fölött. A kalkuláció (kifizetendő ⇄ marad), az automatikus kitöltés és a mentés változatlanul CSAK a hátralékos tételekkel dolgozik; az alap-időszak és az elmaradás-jelzés is csak a hátralékos tételekhez igazodik.
- **Nyomtatás:** a kalkuláció-lapon is minden tétel (kifizetett soron ✓ jelölés + zöld háttér), új oszlopok (Járandóság / Már kifizetve), összegző dobozok: teljes / már kifizetve / hátralék / utalandó / marad.
- i18n 4 új `fe.al.*` + `fe.al.periodTotal` átfogalmazva „Hátralék (fizetendő)"-re (RO+HU), CSS, cache-bust `?v=20261001alpaid`. **1381 Jest zöld** (+1) + jsdom-harness.

## 2026-10-01 — Teljes kifizetés: alapból az aktuális hónap + elmaradás-jelzés a korábbi hónapokból + „mit fedez" hónapcímke-fix (PR #494)

- **Kérés:** a ✅ Teljes kifizetésnél alapból az aktuális hónap legyen kiválasztva, és jelezze, ha a múlt hónapból elmaradás van.
- **`public/fleet-extra-v2.js` `dcAllocOpen('full')`:** az időszak alapból az aktuális hónap 1. → utolsó napja; a kifizetendő = ennek a teljes járandósága. Új **⚠️ „Elmaradás a korábbi hónapokból"** piros sáv az időszak-kártyán (`_dcAllocArrears`): az időszak kezdete ELŐTTI hátralékos tételek összege RON + EUR-ban, darabszám, hónapok + „➕ Bevonom az időszakba" gomb (`dcAllocIncludeArrears` → a kezdő dátum a legrégebbi elmaradásra áll, újraszámol). A részleges kifizetésnél is megjelenik, ha az időszak előtt hátralék marad.
- **Régi hiba javítva:** a fájlban két `_dcMonthLabel` függvény volt; a későbbi (`(y, m)`) felülírta a korábbit (`('YYYY-MM')`), így a vezetett kifizetés hónap-kártyáin és a dokumentumok „mit fedez" sorában „undefined 2026-08" jelent meg. Az előbbi átnevezve `_dcMonthKeyLabel`-re.
- i18n 3 új `fe.al.arrears*` (RO+HU), CSS `.dc-al-arrears`, cache-bust `?v=20261001alarr`. **1380 Jest zöld** + jsdom-harness.

## 2026-10-01 — Sofőr-elszámolás részleges kifizetés: időszak-szűrő + kifizetés ⇄ maradék kalkulátor (RON + EUR) + nyomtatható kalkuláció (PR #493)

- **Kérés:** a részleges kifizetésnél látszódjon a teljes járandóság; mettől–meddig időszak megadható, és csak az azon belüli járandóságok jelenjenek meg; összeg beírásakor írja ki, mennyi marad — és fordítva (maradékot beírva a kifizetendőt) —, mindkét valutában (RON + EUR, BNR-en); a végén nyomtatható.
- **`public/fleet-extra-v2.js` (`#dcAllocModal`, a MEGLÉVŐ vezetett kifizetés-allokáció bővítése):** új 📅 időszak-kártya (alap: legrégebbi hátralékos tétel → ma); a tételek az `earning_date` VAGY bármely `days[]` napja szerint szűrődnek (többhavi diurna). „Teljes járandóság az időszakra" RON + EUR + valutánkénti nyers bontás. A kifizetés-kártyán **Kifizetendő ⇄ Marad** kétirányú mező saját valutával (élő `= X RON / Y EUR` átváltás), BNR-módosításra újraszámol; valuta-váltáskor a beírt érték jelentése megmarad. Az összeg/maradék beírása automatikus FIFO-kitöltést futtat az időszakon belül (kézi tétel-szerkesztés kikapcsolja, az „Auto" gomb visszakapcsolja; fókuszvesztés nélkül). Példa: 2000 EUR @ 5,00 = 10 000 RON; „marad 2000 RON" → utalandó 8000 RON / 1600 EUR.
- **🖨️ Kalkuláció nyomtatása:** cég-fejléc (logó/CUI/pecsét a settlement-sheet adatforrásból, best-effort) + sofőr + időszak + BNR + 3 összegző doboz (teljes / utalandó / marad, RON+EUR) + tétel-tábla (hátralék / most fizetve / marad) + aláírás-blokk.
- **Szerver:** `getDriverEarningAllocation` tételenként `days[]`-t is visszaad (a szűrőhöz). Mentés változatlanul `earningPaymentGroupCreate` — csak az időszakba eső allokációk mennek.
- i18n 18 új `fe.al.*` kulcs (RO-alap+HU), CSS `#dcAllocModal .dc-al-period*/calc*`, cache-bust `?v=20261001alcalc`. **1380 Jest zöld** + jsdom-harness verifikáció.

## 2026-09-29 — Biztonsági + üzemeltetési hibakör: session-revalidálás, session-fixation, ütemező-vezető, RPC-registry őr (PR #492)

**Kérés:** „Térképezd fel a hibákat és hiányosságokat, a hibákat javítsd."

**Feltárt + javított hibák:**
1. **A munkamenet 7 napig élt a régi szereppel** — letiltott/törölt/lefokozott user, lejárt/lemondott cég, jelszócsere, letiltott portál-belépő: semmi nem ellenőrizte újra. Új `middleware/sessionRevalidate.js` (≤60 mp, `SESSION_REVALIDATE_MS`), fail-open DB-hibánál; jelszó-ujjlenyomat (`pwf`) → jelszócsere/reset után a többi session kiesik, a saját megmarad (`settingsChangePassword`, `userUpdate`).
2. **Session-fixation** — `regenerateSession` a fő loginon (jelszó után, 2FA előtt), az ügyfél- és alvállalkozói portál login + set-password útjain.
3. **Az ütemezők minden Fly-gépen futottak** (duplikált e-mail/push/IMAP) és a migrációk előtt indultak. Új `lib/schedulerLeader.js` + `db/scheduler-leader.sql` — DB-bérlet (pooler-biztos), csak a vezető indít, a migrációk UTÁN; SIGTERM → elengedés. `SCHEDULER_LEADER=off` kikapcsolja.
4. **`/api/execute` prototípus-lánc** — `functionName:"constructor"` → lógó kérés. Most csak saját, függvény-értékű bejegyzés hívható.
5. **Duplikált handler-név** — a statisztikás `getBnrRate` holt kód volt (a `bnr.js` felülírta); törölve + őr-teszt (`tests/unit/execute-registry.test.js`).
6. `authMe` / login-válasz nem adja ki a belső ujjlenyomatot.

**Teszt:** +28 (session-revalidate, execute-registry, scheduler-leader valós DB-vel). **1438 Jest zöld** valós Postgres 16-tal + élő szerveres ellenőrzés.

---

## 2026-09-29 — Sofőr-elszámolás: STRICT oldest-first + csoport-törlés UI + kombinált EUR/RON a főcsempéken (PR #491)

**Három konkrét user-kérés:**
1. „van egy ilyen beragadt kifizetes … nem torolheto a kifizetes sem" — a csoportos kifizetés UI-ról hiányzott a törlő gomb (a szerver-oldali `earningPaymentGroupDelete` RPC létezett, de nem volt kliens-kötése).
2. „es ne a legkisebb ertekkel kezdje hanem a legregebbi ertekbol vonja le mindig eloszor" — az auto-allokátor a régi „saját-hó előbb" heurisztikát törli, mindig strict oldest-first sorrend.
3. „a kis tablan fel kell tuntetni az ertekek melett az euro es lej teljes oszeadott erteket euroban is es lejben is" — a fő 3-csempés összefoglaló (Járandóság / Kifizetve / Hátralék) minden csempéjén a nyers EUR + RON értékek alatt kombinált EUR + kombinált RON is látszik BNR-en számolva.

**Változások:**

- **STRICT oldest-first allokátor** (`handlers/fleetCompliance.js` `_allocateDriver`): a régi `_apply(pid, amt, sameMonth, pmonth)` „saját-hó előbb + átcsordulás" heurisztika törölve; új `_apply(pid, amt)` egyszerű oldest-first passz. A szeptemberi kifizetés ELŐSZÖR egy még nyitott aug.-i tartozást fedez, csak a maradék megy a szeptemberi tételekre. A regressziós tesztek (`driver-allocation.test.js`, `driver-earnings-payments.test.js`) átírva a strict-FIFO elvárásra (a régi „szept.-i pénz nem megy augusztusra" invariáns az explicit user-kérés miatt kikerült).
- **Csoportos kifizetés törlő gomb** (`_dcPaymentListHtml` group-row): 🖨️ MELLÉ új 🗑️ danger-gomb; `dcPgDelete(gid)` új kliens-függvény dupla-confirm-mel az `earningPaymentGroupDelete` RPC-hez. Az `ON DELETE CASCADE` viszi a group_items-t; a `driver_earnings` sorok érintetlenek — visszakerülnek a kifizetetlenek közé.
- **Kombinált EUR/RON a főcsempéken** (`_dcBalanceCard` `gtile`): a nyers EUR+RON sorok alatt új szaggatott-vonalas kiegészítő sor: „≈ X EUR · ≈ Y RON" (mindkét irányú BNR-egyenérték). Csak akkor jelenik meg, ha VAN BNR és mindkét valutában van érték.
- **i18n** 3 új kulcs (`fe.pg.deleteGroup` / `delConfirm` / `delConfirm2`, RO-alap + HU).

**Tesztek:** 1355 Jest zöld (10 skipped valós-DB). A régi „same-month-first" regressziós tesztek átalakítva strict-FIFO-ra.

---

## 2026-09-29 — Sofőr-elszámolás nyomtatványok: naptár helyett dátumlista + többhavi diurna arányos beszámítás + egyensúly-banner

**Kérések:**
1. „azt a naptart ne rakja be csak irja ki a datumokat"
2. „ne a diurna rogizetsi datumaval dolgozzon hanem az adott napok diurna oszegevel szamoljon vagyis itt van olyan hogy ho elejere is van diurna csk lehetseges kesobb lett rogzitve"
3. A csoportos kifizetés lapján a 2500 RON kifizetés úgy jelent meg, mintha 530 EUR-t vontunk volna le (a szem nem látta, hogy a fenti Σ EUR csak a tétel-járandóság összege, nem a fizetés).

**Változások:**

- **Mini-naptár TÖRÖLVE mindhárom nyomtatványról** (`public/fleet-extra-v2.js` `_dcMiniCalHtml`): a diurna napjainak vizuális havi táblája helyett tömör dátum-lista (`Szeptember 2026: 07.09., 08.09., 09.09., …`). Egy közös helper — mindhárom lap egyszerre javult (Decont lunar, Decont oficial, Csoportos kifizetés-visszaigazolás). Sok napos diurna nem foglal el fél oldalt.
- **Többhavi diurna arányos beszámítás** (`handlers/fleetCompliance.js`): új közös `_dbDaysArr`, `_monthOfEarning` (a napok leg-gyakoribb hónapja), `_periodPortion` (napok a [from,to]-ban / összes napok). A `_allocateDriver` FIFO same-month-first passzája mostantól a napok szerinti hónapot használja, nem az `earning_date`-et — így ha egy diurna aug. 28 → szept. 5 tartományban fut, a szeptemberi kifizetés a szeptemberi napokat fedezi elsőnek. A `getMonthlySettlementSheet` WHERE-je kibővítve `EXISTS jsonb_array_elements_text(...)`-tel: a hó jelentésébe minden olyan tétel bekerül, aminek BÁRMELY napja abba a hóba esik (nem csak az earning_date szerint). A summázás arányos (per-tétel `period_amount = total_amount × in-period-days / total-days`) → a többhavi diurna nem duplikálódik a szomszédos hónapok jelentései között.
- **`_apply` paymentCovers bővítve** `earning_date`-tel (backward-kompat) → a klienshez a fedezet-magyarázatba beékerül a tétel eredeti dátuma is.
- **Egyensúly-banner a csoportos kifizetés lapján** (`_dcGroupPrintRender`): a driver-blokk után 3-cellás nagy kék sáv (Járandóság — Kifizetve — Hátralék, RON + EUR-egyenérték + BNR). Azonnal látszik, MENNYI lett ténylegesen lehúzva. Zöld sáv, ha a hátralék 0; sárga, ha maradt. Nem kivehető szakasz — jogi/pénzügyi konzisztencia. Szerver: `earningPaymentGroupGet` `summary.balance { earned_ron_all, paid_ron_effective, paid_eur_eq, alloc_ron_total, remain_ron, remain_eur, bnr_rate, bnr_source }` új mező (`_getEffectiveBnr` fallback-lánccal).
- **Per-tétel „N/M nap ebben az időszakban" badge** (Decont lunar + Decont oficial): a rész-hónapos tétel sárga pilulán jelzi, milyen arányban tartozik ehhez a hó jelentésébe; a „Tétel össz" cellában a teljes összeg alatt a rész-összeg is kis betűvel („↳ 400,00 EUR").
- **`getDriverEarningAllocation` (vezetett kifizetés-modál)** — a hónap-bucketing mostantól `_monthOfEarning(e)` alapján rendezi a tételeket a hónapok közé; új `days_count` / `days_in_month` per-tétel a klienshez.
- **i18n** 5 új kulcs (`fe.pg.balanceTitle`/`balanceEarned`/`balancePaid`/`balanceRemain`/`daysInPeriod`, RO-alap + HU).

**Kompatibilitás:** minden migráció-tolerancia megmaradt (a `days` JSONB oszlop hiány esetén a lekérdezések fallback ághoz esnek, a régi viselkedés érvényes). A `_dcMiniCalHtml` visszafelé kompat, csak a HTML-je változott (a hívók számára API-tiszta). **1356 Jest zöld** (10 skipped valós-DB), nincs regresszió; syntax-check tiszta.

---

## 2026-09-27 — Admin/Manager: beküldött menetlevél törlése — cascade + audit (PR #489, a lezáratlan #309 átemelése)

**Kérés:** „Mainbe" — a 2026-08-04 óta nyitva maradt #309 (menetlevél-törlés) bekerül a mainbe a friss kódbázisra igazítva.

- **`handlers/documents.js` `fuvarlevelDelete(id)`** (Admin/Manager, `company_id`-szűrt, paraméteres SQL, audit `waybill.delete`): a menetlevél végleges törlése; ha az érintett fuvart más menetlevél már nem tartalmazza, a fuvar `order_stops.waybilled_at`-je NULL-ra áll → a fuvar újra a sofőr menetlevél-pickerébe kerül (best-effort, a fő törlést nem buktathatja). A `done_at`, `orders.status` és a POD-fotók érintetlenek.
- **UI:** 🗑️ Törlés gomb a menetlevél-szerkesztő láblécében (csak szerkesztés-módban), dupla megerősítéssel (`deleteFuvEdit`, `console-shared.js`); 4 új `fed.*` i18n kulcs (RO+HU). Cache-bust `?v=20260927wbdel` (admin/manager).
- **Átemeléskor:** ütközés csak a cache-bust sorokban (a friss main verziói megtartva). Nincs séma-változás. **1411 Jest zöld** valós Postgres 16-tal (+7 új eset, SQL séma-drift őr is zöld).

---

## 2026-09-27 — ÚJ: ismétlődő fuvar-sablonok (📋 Sablonból · 🔁 Újra kiírás · 💾 Mentés sablonként) (PR #488)

**Kérés:** a hibakereső kör 7. javaslata — gyakori útvonal (ugyanaz az ügyfél, pl. Cluj → Wien) egy kattintással újra kiírható legyen.

- **Migráció `db/order-templates.sql`** (idempotens): `order_templates` (cégenkénti név + `fields` JSONB + használat-számláló).
- **Handler `handlers/orderTemplates.js`** (registry-be kötve, Admin/Manager, `company_id`-szűrt, paraméteres SQL, audit): `orderTemplateList`/`Build`/`SaveFromOrder`/`Use`/`Rename`/`Delete`. A sablon tartalmát MINDIG a szerver állítja össze egy saját cégbeli fuvarból (a kliens csak azonosítót + nevet küld): ügyfél, állomások a bevitel-sorrendjében (`seq_index`, interleaved is) **dátum nélkül**, FTL/LTL, súly, méretek, ár, km, vontató/pótkocsi rendszám. Referencia/dátum/UIT szándékosan nincs benne. Névütközés kis/nagybetű-független, cégenként max 300 sablon.
- **Kliens `public/order-templates.js`**: „📋 Din șablon" gomb a fuvar-kiírás tetején (az AI/CSV gombok mellett) → kereshető választó (Használ / ✏️ Átnevezés / 🗑 Törlés); a fuvar ⋯ menüben „🔁 Repetă cursa (copie)" és „💾 Salvează ca șablon" (alapnév: ügyfél · felrakó → lerakó). Kitöltés után a wizard az 1. lépésre ugrik; a jármű-legördülő betöltését megvárja. Új `window.ocLoadStops` a wizardban.
- **i18n** 15 új kulcs (`otpl.*`, `cs.ol.mRepeat/mSaveTpl`, RO-alap + HU); cache-bust `?v=20260927otpl` (a megosztott `i18n.js` minden oldalon).
- **Teszt:** `tests/unit/orderTemplates.test.js` (szerep-kapu, validáció, tenant-szűrés, sorrend) + `tests/integration/order-templates-db.test.js` (valós DB: életciklus, interleaved sorrend, izoláció). **1403 Jest zöld** valós DB-vel. Headless Chromiumban végigkattintva: mentés → választó → használat → dátum megadása → új fuvar (`CMD-2026-0002`) helyes adatokkal.

## 2026-09-26 — Általános hibakereső kör: 6 élesben némán hibázó funkció javítva + SQL séma-drift őr (PR #487)

**Kérés:** „Indíts egy általános hibakeresést — olyan funkciókat keress, ami nem működik vagy nem jól (admin, manager, sofőr oldalak)."

**Módszer:** valós Postgres 16 + a teljes migráció-lánc; minden statikus szerveroldali SQL (1088 db) `PREPARE`-rel típus-ellenőrizve; kliens `gas()`/`fetch`/`onclick`/i18n keresztellenőrzés; headless Chromium füst-teszt Admin/Manager/Sofőr szerepben MINDEN menüponton.

**Javítva:**
- **e-CMR modul** használhatatlan volt — `order_ecmr.order_id INTEGER` vs `orders.id` `'CMD-…'` → lista/megnyitás „varchar = integer" hiba, létrehozás `parseInt` NaN. Új `db/zz-ecmr-order-id-text.sql` + `handlers/ecmr.js`/`public/ecmr.js` szöveges azonosítóval (választóban fuvar-szám).
- **Belső sofőrök → Régi sofőr menetleveleinek átrendezése** (`getWaybillDrivers`) — GROUP BY „ungrouped column" → mindig „Eroare de server".
- **Tervezőtábla alvállalkozói járművek** (`getPlannerData`) — `carriers.denumire` → `nev`; a try/catch elnyelte, sosem jelentek meg.
- **Email a fuvarról → portál-megosztás** (`sendOrderEmail`) — nem létező `client_users.client_nev` → az ügyfélnek küldött dok. sosem lett megosztva a portálon.
- **Developer ✅ Aktiválás** (`devActivatePayment`) — nem létező `subscription_plans.billing_interval` → mindig elhasalt.
- **Hiányzó oszlopok** (`db/missing-columns-reset-token-tractor.sql`, idempotens): `users.reset_token/_expiry` (elfelejtett jelszó) + `orders.tractor_id/trailer_id` (útvonaltervező fuvarlista).
- Legacy stats BNR-gomb a `getBnrRate` mindkét válaszalakját kezeli; `fuvarlevelek-company-id-plate-backfill.sql` friss telepítésen is lefut.

**Teszt:** új `tests/integration/sql-schema-drift.test.js` (CI-ben minden statikus SQL PREPARE a teljes sémán) + `debug-sweep-fixes-db.test.js`. **1389 Jest zöld** valós DB-vel. Cache-bust `ecmr.js`/`stats.js` `?v=20260926dbg`.

## 2026-09-23 — Sofőr kártya-fejléc: MINDEN elvégzett stop VISSZA (a sofőr régebbi állomásait is látja)

**Kérés:** „Eddig mutatta az osszeset most miert nm? A befejezeteket" — a PR #464 kompakt módja (5+ stop) csak az EGY közvetlenül előző kész stopot mutatta mini-sorként; a régebbi kész állomások (1-4) eltűntek.

**Fix (`public/sofer.js` `_wbHeader`):** kompakt módban is végigmegyünk MINDEN elvégzett stopon (`for d = 0..currentIdx-1`) és mindegyiket mini-done sorként rendereljük — ✓ + sorszám + típus + város (`_cityOf` rövidített). A MOST-sor kiemelt marad (`.wb-hd-main-full` teljes cím + cégnév), utána MINDEN hátralévő stop mini-next sorként (`for p = currentIdx+1..N-1`). Nagyon hosszú fuvarnál (`MAX_PENDING_INLINE=8`) a végén „+N további" jelzés — a 20+ stopos fuvar sem nyúlik el vég nélkül.

**Mobil-magasság:** 6-stop fuvar 5 kész + 1 MOST = 5 × ~26px + ~60px ≈ 190px per kártya, 3 kártya ≈ 570px — az első kártya teljesen látszik telefonon, a második nagyrészt. Nagyon hosszú (10-15 stop) fuvarnál a végét a MAX_PENDING_INLINE=8 rövidíti.

**Nem érintett:** ≤4 stop rövid fuvar (teljes papír-lista mindig), MOST-sor teljes cím/cégnév megjelenítése, ALLDONE „✓ FUVAR KÉSZ" pecsét, kinyíló akkordeon-panel (teljes lista + másolás).

**Teszt:** a `renderFuvarCard: papír-menetlevél stílusú fejléc` describe frissítve — a 6-stop kompakt case-ben 5 mini-done + 1 MOST + 0 mini-next elvárás, a 10-stop case-ben 5 done + 1 MOST + 4 pending (nincs skip); új „15-pending nagyon hosszú" case a MAX_PENDING_INLINE=8 + „+6 további" jelzésre. **1335 Jest zöld** (7/7 papír-menetlevél describe). Cache-bust `?v=20260923wbdone`. Headless Chromium 390px preview verifikálva (5 mini-done + MOST + counter „5/6 kész", ~185px kártya-magasság).






## 2026-09-23 — Sofőr fejléc MOST-sor: teljes cím + teljes cégnév

**Kérés:** „Amelyik epp soron van annal ird ki a teljes cimet es ceg nevet."

1. **Változás** (`public/sofer.js` `_wbHeaderRow`): a MOST-sor (state=`current`) mostantól **teljes** `s.loc` címet és **teljes** `s.firma` cégnevet mutat — nem `_cityOf` (város-heurisztika) és nem `_firmaShort` (rövidítés). Kész és pending sorok rövidítve maradnak (csak kontextus).
2. **Új sor-elrendezés a MOST-blokkban** (`.wb-hd-main-full`): 4 külön sorra bontva a hosszú román címek olvashatóságáért:
   - Kind-címke (kis kaptialis, borostyán) — pl. „LERAKÓ"
   - 📍 teljes cím (nagy, félkövér, törhet)
   - 🏢 teljes cégnév (közepes, törhet)
   - 📅 nap-név a dátummal
3. **CSS** (`public/sofer.css`): új `.wb-hd-main-full` blokk `word-break: break-word` + `white-space: normal` — hosszú „Strada Uzinei 15, 555400 Copșa Mică, jud. Sibiu" cím sem vágódik le. A többi sor változatlan (kompakt egy-soros ellipzises).
4. **Nincs séma-változás**, nincs új szerver-út. Csak kliens-oldal. Cache-bust `sofer.js/css?v=20260923wbfull`.
5. **Teszt** (`tests/integration/sofer-client-flow.test.js` +1 új eset): hosszú román cím + hosszú cégnév → a fejléc MOST-blokkjában a TELJES megjelenik, a kész és pending fejléc-sorokban rövidítve. **1383 Jest zöld** (1382 → 1383).
6. Verifikáció: headless Chromium 390×1150 preview — 3 fuvar-állapot hosszú címekkel, minden olvasható, a kompakt mobil-magasság megőrizve.

## 2026-09-23 — Sofőr kártya-fejléc: MOBIL-elsőség (kompakt mód 5+ stopnál)

**Kérés:** „Figyelj hogy telefonrol van használva. Oldal mereteket is szamold." — az előző körben (PR #463) elszúrtam: a papír-menetlevél fejléc 6-stop fuvarnál ~310px lett, ami 3 aktív fuvar mellett túltölti a 780px-es sofőr-telefon képernyőjét.

**Számolás:** Samsung A / iPhone SE ≈ 360-390px széles / 780-844px magas. Elérhető tér a főoldali fuvarkártyáknak ~460-500px (top-bar 64 + jármű-kártya 130 + „KIOSZTOTT FUVAROK" fejléc 30 + alsó nav 90 lejön). Régi fejléc: 80-110px / kártya. Új papír-fejléc 6 stopnál: 310px. **3 fuvar × 310px = 930px → csak az első látszott.**

1. **Új szabály** (`public/sofer.js` `_wbHeader`): `FULL_LIMIT = 4` — ≤4 stop teljes lista (belefér ~200px-be), 5+ stop **kompakt mód**.
2. **Kompakt mód**: fejléc-számláló (24px) + opcionális 1 soros „✓ utolsó kész" mini-súgás (26px) + MOST-sor kiemelten (55px) + opcionális 1 soros „○ következik" súgás (26px) + `+N további` halvány jelzés (20px). Összesen ~110-130px. A teljes lista a kártya kinyitott akkordeon-panelén (`.fd-stop-block`) elérhető marad.
3. **Új `.wb-hd-mini*` CSS-blokk** (`public/sofer.css`) — vékony 1-soros sor (~24px), ellipzises, halványabb színek, mint a fő MOST-sor. Világos + sötét téma, keskeny mobil finomhangolás.
4. **1 új i18n** (`sof.wbh.moreAhead`, RO+HU). Cache-bust `?v=20260923wbmob`.
5. **Teszt** (`tests/integration/sofer-client-flow.test.js`): a régi „6-stop teljes lista" tesztet frissítettem a kompakt módra (1 MOST + 1 mini-done), új „hosszú 10-stop" teszt (1 MOST + 2 mini + `+3 további`), és új **regresszió-őr** ami 15 nyitott stopnál is <=3 sort követel meg (a régi 6-sor × 44 = 264px hiba elkerüléséhez). **1382 Jest zöld** (1380 → 1382, +2 új).

Verifikáció: headless Chromium `390×1400` viewport → 5 állapotú preview, minden kártya ≤130px, 3 aktív fuvar ~400px alatt.

## 2026-09-23 — Sofőr kártya-fejléc: papír-menetlevél stílus (multi-drop haladás egyértelműen)

**Kérés:** „amig a fuvar nincs megnyitva addig teveszto infot ír az elso es utolso stop helyet es ceget ide valami atlathato kellene es ahogy halad a stopokkal valtozo" — az idős sofőr (aki nem ért a technikához) is azonnal értse.

1. **Gyökér:** a fuvar-kártya összecsukott fejléce a régi `first pickup → last delivery` statikát mutatta (`.fuvar-head-pick → .fuvar-head-drop`); multi-drop fuvarnál (pl. 5/6 stop kész) a sofőr még mindig az első felrakót és az utolsó lerakót látta — a valós haladás elveszett.
2. **Új fejléc — papír-menetlevél stílus** (`public/sofer.js` új `_wbHeader` + `_wbHeaderRow` + `_wbHeaderStops` + `fmtFuvarDayWeekday` segédek): sorszámozott állomás-lista (`1..N`), amit a régi papír fuvarlapról bárki azonnal ért:
   - **✓** kész állomások (halvány zöld, áthúzott)
   - **▶ MOST** a soron következő (narancs bal-akcens + kiemelt háttér + pulzáló ▶ ikon)
   - **○** hátra van (halvány szürke)
   - Fejléc-számláló: `Fuvar · 5/6 kész`
   - Sorformátum: „Felrakó — Copșa Mică / Rebat · 09.24 Csütörtök" (nap-név a rövid dátum mellett — az idős sofőr napokban gondolkodik)
3. **KÉSZ állapot (N/N):** külön hivatalos pecsét-blokk „✓ FUVAR KÉSZ" zöld akcenssel + utolsó lerakó időbélyeggel. Lezárás-momentum.
4. **Hosszú fuvar (7+ stop):** automatikusan összenyomja a listát — utolsó 2 kész + MOST + következő 2 látszik, közte `… N állomás kihagyva` halvány jelzés. A kártya sosem nő aránytalanul.
5. **Nem-migrált fuvar** (nincs `o.stops`) → visszaesik a régi `pickBits → dropBits` fejlécre. Nincs adatvesztés.
6. **CSS** (`public/sofer.css` új `.wb-hd*` blokk, additív): keskeny mobil finomhangolás (MOST-sor betűméret megmarad, többi kompaktabb); sötét mód `@media (prefers-color-scheme:dark)` felülírásokkal. Nincs séma-változás, nincs új szerver-út, nincs új handler.
7. **i18n** 7 új `sof.wbh.*` kulcs (RO-alap + HU). Cache-bust `sofer.js/css/i18n.js?v=20260923wbhead`.
8. **Teszt** (`tests/integration/sofer-client-flow.test.js`) +4 új eset: nem-migrált → régi fejléc; multi-drop 6-stop 5/6 → 5 ✓ + 1 ▶ MOST; összes kész → alldone-blokk 1 sorral; 10-stop → utolsó 2 + MOST + következő 2, kihagyott-jelzés. **1380 Jest zöld** (1376 → 1380) valós Postgres 16-tal.

Tisztán kliens-oldali — az állomás-gomb (`driverStopAction`), a stop-választó modal (`sofChoiceModal`), a kártya kinyitott akkordeon-listája (`.fd-stop-block`) mind érintetlen. Verifikáció: headless Chromium 5-állapotú preview + valós DOM harness.

## 2026-09-23 — Sofőr fejléc-gomb: „következő állomás" helyett a valós helyszín (multi-drop)

**Kérés:** „a soforenek a fuvaroknal a kek gombon ne kovetkezo allomas irjon hanem azt is hogy mi következik"

1. **Gyökér** (`public/sofer.js` `renderFuvarCard`): a fuvar-kártya fejléc-gombja egyetlen nyitott stopnál a `_stopEventLabel`-ből építette a szöveget (pl. „Am sosit la Cluj, firma Lerako1"), több nyitott delivery esetén viszont a puszta `sof.ms.nextStep` = „Etapa următoare" / „Következő állomás" jelent meg → a sofőr nem látta, mi jön (4 lerakós fuvarnál ez volt az elsődleges panasz a #460 után is).
2. **Fix:** mindig `_stopEventLabel(opts[0])` (az első nyitott stop valós helye + cég) — több nyitott esetén `▾` jelzés jelzi, hogy nyomásra választó nyílik. Semmi új render-út, semmi új i18n. A `driverStopAction` több opciónál változatlanul a `sofChoiceModal`-t nyitja.
3. **Teszt** (`tests/integration/sofer-client-flow.test.js`) +2 új eset: multi-drop 4 delivery → gomb Cluj+▾; egy nyitott stop → nincs ▾. **1376 Jest zöld** (1374 → 1376) valós Postgres 16-tal.
4. Cache-bust `sofer.js?v=20260923nextlbl`. Tisztán kliens-oldali; nincs séma-/szerver-változás.

## 2026-09-23 — Fuvar-megbízás AI-kiolvasás: több felrakó/lerakó pont + tanulás (elárvult 2026-09-12-i munka átemelve)

**Háttér:** a „Minden legyen a mainbe" ellenőrzésnél kiderült, hogy a 2026-09-12-i `claude/ai-data-usage-documents-l3ozaw` commit (fuvar-megbízás AI: multi-drop + few-shot tanulás) SOSEM került a mainbe. Átemelve (cherry-pick), a jelenlegi mainhez igazítva.

1. **Gyökérok:** a szerver (`handlers/orderScan.js`) már visszaadta a `pickups[]`/`deliveries[]` tömböt, de a kliens `orderScanFill` (`public/console-shared.js`) csak az első felrakót/lerakót írta be → egy több pontos megrendelő feltöltésekor a 2..N. pont ELVESZETT. Fix: az első pont a top-mezőkbe, a többi `addExtraStopRow`-val az `#oExtraStopsList`-be (a wizard step 2 innen veszi át).
2. **Prompt-erősítés** (`services/order-ai/gemini.js`) a multi-stop felismeréshez.
3. **Tanulás** — új `db/order-scan-samples.sql` (idempotens, `UNIQUE (company_id, template_key)`) + `confirmOrderScanTemplate` RPC (Admin/Manager, `ai-kiolvasas` kapu, `company_id`-szűrt, paraméteres, audit `order.scan.confirm`): mentés után a megbízó STABIL mezői (valuta/FTL-LTL/méretek/cégnév/tipikus pontszám) sablonként; a következő kiolvasás a cég legutóbbi 5 megbízó-mintáját few-shot példaként kapja. Per-fuvar értékek (dátum/ár/km/rendszám) szándékosan kihagyva.
4. **Hibajavítás az átemeléskor:** az eredeti kódban a tanulás SOSEM futott volna le — a `createOrder` az `_ordScanInfo`-t az `_ordScanAttachTo` UTÁN ellenőrizte, ami szinkron `orderScanClear()`-rel már `null`-ra állította. A jelzőt most a csatolás ELŐTT rögzítjük (`_learnFromScan`).
5. Cache-bust `console-shared.js?v=20260923oscan`. **Teszt:** +11 eset (`tests/unit/orderScan.test.js`).

## 2026-09-23 — FIX: több lerakós fuvaron nem működött a sofőr állomás-gombja (stop-választó modal CSS)

1. **Bejelentés:** a sofőrnél a 4 lerakós fuvaron az állomás-gomb nem csinált semmit, az 1 fel + 1 le fuvaron működött.
2. **Gyökér:** ha a felrakó kész és több lerakó is nyitva van, a gomb a stop-választó modált (`#sofChoiceModal`) nyitja. A `sofer.css`-ben ennek csak a gomb-finomhangolása volt meg, a modal-alap (fixed overlay + kártya) NEM → `display:flex` után a lap aljára, a normál folyamba renderelődött (a body `overflow:hidden` miatt láthatatlanul). A szerver-oldali `stop-event` végpont helyesen működött.
3. **Fix** (`public/sofer.css`): `#sofChoiceModal` saját fixed overlay + kártya + gombstílus (a `#sofConfirmModal` mintájára, `box-sizing:border-box`, görgethető kártya). Cache-bust `sofer.css?v=20260923stopch`. Headless Chromiumban ellenőrizve.
4. **Regresszió-őr** (`tests/integration/sofer-ui-fixes.test.js`): a `sofer.html` minden `class="sof-modal"` modáljára megköveteli a `position:fixed` szabályt a `sofer.css`-ben. **1363 Jest zöld**.

## 2026-09-23 — Sofőr-elszámolás: diurna-napok naptárból + zöld mini-naptár a decontokon

1. **Kérés:** diurna-járandóságnál a mennyiség helyett naptáron lehessen kijelölni a napokat (minden nap = 1 mennyiség, pl. H–Cs = 4 × 80 EUR), és a decont írja ki a napokat dátum szerint, kis naptárral, zölden.
2. **Migráció `db/driver-earning-days.sql`**: `driver_earnings.days JSONB` (NULL = nem napos tétel).
3. **Szerver** (`handlers/fleetCompliance.js`): új `_normDays` (csak `diurna`/`per_diem`; ISO + valós dátum, egyedi, rendezett, max 62) → `quantity = napok száma`, `earning_date = első nap`, a total szerveren; `earningCreate`/`earningUpdate` külön, migráció-toleráns UPDATE-tel menti (`company_id`-szűrt), audit napszámmal. `earningList` / `getMonthlySettlementSheet` / `earningPaymentGroupGet` visszaadja a `days`-t (`to_jsonb(...)->'days'` → régi DB-n is fut).
4. **Kliens** (`public/fleet-extra-v2.js`): a járandóság-modálban diurna/napidíj típusnál havi naptár-választó (‹ › lapozás, kattintásra zöld), a mennyiség mező readonly = kijelölt napok; szerkesztéskor visszatöltve. A decont-dokumentumokon (Decont lunar, Decont oficial, Csoportos bizonylat) a tétel alatt dátum-lista + inline-stílusú mini-naptár zöld napokkal (nyomtatás/e-mail-biztos); a képernyős listán rövid dátum-lista.
5. **i18n** 5 új `fe.dd.*` (RO+HU), CSS `#dcEarnModal .dc-dp*`, cache-bust `?v=20260923ddays`. **Teszt** +2 → **1358 Jest zöld**.

## 2026-09-23 — Menetlevél-nyomtatvány a DECONT arculatával (hivatalos fejléc · cég-pecsét · lágy táblák)

**Kérés (a kinyomtatott menetlevél PDF-jével):** „Ez nem olyan mint a decont."

**Gyökér:** az előző kör a decont **nyomtatási szabályait** (ismétlődő fejléc/lábléc,
sor nem törik ketté, oszlopnevek a folytatás-lapon) vitte át a menetlevélre — a
**kinézetét** nem. A lap így hiába viselkedett helyesen, egy másik vizuális nyelvet
beszélt: középre zárt fekete szöveg-fejléc logó és cég-törzsadatok nélkül, piros
sorozatszám, 1px fekete rácsos „hivatali" táblák, `#d0d0d0` szakasz-csíkok, aláírás
pecsét nélkül. A decontokon ezzel szemben letterhead van (logó · cégnév + CUI/J/☏/✉ ·
kék gradiens doc-badge · 2px elválasztó), lágy kártya/tábla-nyelv és ráégetett
cég-pecsét az aláíró blokkban.

**Mit csinál most** (`routes/soferApi.js` `/api/pdf-download/:id`):
1. **Hivatalos fejléc a decontokkal AZONOS forrásból** — a route mostantól lekéri a
   `companies` törzsadatait (CUI · Reg.Com. · adresa · telefon · e-mail) és a
   `company_branding` logóját/pecsétjét data-URI-ként. A meta-sor ugyanazt a
   szimbólum-készletet és sorrendet használja (`CUI … · J … · ☏ … · ✉ …`), mint a
   Decont lunar / Decont oficial / csoportos bizonylat.
2. **Kék gradiens doc-badge** („Foaie de parcurs") + sorozatszám + az út időszaka a
   fejléc jobb szélén, alatta 2px sötét elválasztó — a decont-badge mintájára.
3. **Lágy kártya- és tábla-nyelv** a fekete rács helyett: adatkártya
   (`#f8fafc` + 1.5px `#cbd5e1` + 8px sarok), halvány fejléc-sávos táblák
   (útvonal indigó, tankolás zöld, kiadás borostyán), 1px `#e5e7eb` sor-elválasztó,
   jobbra igazított számok, üres tábla dőlt „nincs tétel" sorral.
4. **Színes pirulák** — az útvonal-pont típusa (Plecare/Încărcare/Descărcare/Sosire)
   és a kiadás-kategória badge-ként, a decont járandóság-pilluláinak mintájára.
5. **Fogyasztás-blokk a decont összegző-kártyáiként** — szürke keretes kártya a
   tartály/tankolás/AdBlue adatokkal, alatta kiemelt kék blokk a
   „Consum mediu / 100 km" értékkel (mint a decont „fennmaradó fizetendő" blokkja).
6. **Aláíró blokk ráégetett cég-pecséttel** — 50/50 tábla, a cég oldalán a
   `company_branding` pecsétje az aláírás-vonal fölött, a vonalak alatt a sofőr
   neve és a cégnév. Pecsét nélkül üres tér marad (kézzel bepecsételhető).
7. **Középre zárt lábléc** (`cégnév · Foaie de parcurs <szám> · sofőr · rendszám ·
   VallorSoft) — a decont láblécének stílusában.

**Nem változott:** az adattartalom, a mezők sorrendje, a diurna-sor szerep-alapú
elrejtése (a sofőr a saját lapján nem látja), a `no-print` gombsáv viselkedése és a
teljes többoldalas nyomtatás-szabályrendszer (layout-tábla `thead`/`tfoot`,
`tr{page-break-inside:avoid}`, `@page A4/14mm`, `.no-print{display:none!important}`).

**Migráció-tolerancia:** a cég-törzsadat- és a branding-lekérdezés külön try/catch —
régi cégnél (hiányzó oszlop vagy `company_branding` sor) a lap ugyanúgy renderelődik,
csak a logó/pecsét/meta-sor marad el. Erre külön teszt van.

**Verifikáció:** valós Postgres 16 + valós route + headless Chromium `--print-to-pdf`,
26 útvonal-ponttal / 12 tankolással / 8 kiadással (3 oldal):

```
OLDALAK: 3
 1. oldal → fejléc:IGEN  badge:IGEN  CUI:IGEN  lábléc:IGEN  gombsáv:nincs
 2. oldal → fejléc:IGEN  badge:IGEN  CUI:IGEN  lábléc:IGEN  gombsáv:nincs
 3. oldal → fejléc:IGEN  badge:IGEN  CUI:IGEN  lábléc:IGEN  gombsáv:nincs
```

**Teszt:** +3 eset a `tests/integration/fuvarlevelek-db.test.js`-ben (letterhead
minden eleme + a 2 ráégetett kép · branding nélküli fallback · regresszió-őr a
nyomtatás-szabályokra, köztük a gombsáv-elrejtés `!important`-jára).
**1356 Jest zöld** (1353 → 1356). Tisztán szerver-oldali: nincs séma-változás,
nincs új handler, nincs kliens-asset — cache-bust nem kell.

---


## 2026-09-22 — Menetlevél: AdBlue külön · AI-kategória a bonon · km-folytonosság az adminnak · holt mezők · decont nyomtatási szabályok

**Kérés:** „2-est de a kiolvasas mar ismerje fel hogy mit tartalmaz a bon. 3-as de adminnak jelezze gyujtse osze. 7-est. Az adbluet szamolja külön. Ezmelett a menetlevel kinezeten egy kis valtozast a decont nyomtatasi szabalyait rakd ide is, fejlec lablec, es sort nem tor kozepen ha tablazatot tor akkor a masik oldalon is a tablazat elso sora a sorok neve stb."

### 1. HIBAJAVÍTÁS — az AdBlue dízelként számolódott el

A tankolás-sorok literét **típus nélkül** adta össze a kód, pedig a menetlevél-űrlap két üzemanyag-típust kínál. Egy AdBlue-töltés így a dízel-fogyasztásba került: felnyomta a `motorina_folosit`-ot és a `consum_100`-at. A rendszer máshol MÁR tudta a különbséget (a CO₂-riport kifejezetten kiszűri az AdBlue-t, a `getFuelStats` típus szerint bont) — csak a menetlevél saját száma maradt ki. Valós példa: 500 L dízel + 60 L AdBlue, 2000 km → a régi képlet **38,00 L/100km**-et adott, ami PONT a sofőr-figyelmeztetés küszöbe; helyesen **35,00**.

- **Új `lib/waybillTotals.js`** `computeFuelTotals` — EGY igazságforrás. A képlet eddig **három helyen** élt bájtra azonos másolatban (`routes/soferApi.js` sofőr-beküldés, `handlers/documents.js` `fuvarlevelUpdate` + `fuvarlevelCreate`), és mindhárom ugyanazt a hibát vitte. Mindhárom erre állt át.
- **Migráció `db/waybill-adblue-split.sql`** (ÚJ, idempotens): `fuvarlevelek.total_adblue` oszlop + a meglévő menetlevelek **visszamenőleges újraszámolása** az `alimentari` JSONB-ből (az az igazságforrás, a derivált oszlopok csak belőle képződnek → a migráció többször is futtatható, `UPDATE 0`-t ad). Valós Postgres 16-on verifikálva: dízel+AdBlue vegyes, típus nélküli sor (= dízel), csak-AdBlue, szóközös „ad blue", üres tömb.
- **AdBlue-illesztés defenzív**: kis/nagybetű-, ékezet- és szóköz-független, mert a sor jöhet AI bon-kiolvasásból, piszkozat-visszatöltésből vagy admin-szerkesztésből is. Típus nélküli sor = dízel (régi menetlevelek).
- A tartály-mérleg (`cant_inceput`/`cant_sfarsit`) **kizárólag a dízelre** értelmes — az AdBlue külön tartályban van.

### 2. A bon-kiolvasó AI már felismeri, MIT tartalmaz a bon

- **Új `lib/expenseCategories.js` + `public/expense-cat.js`** — 10 fehérlistás kiadás-kategória (útdíj/matrica · komp · parkolás · mosás · javítás · alkatrész · szállás · étkezés · bírság · egyéb). A két lista szétcsúszását teszt kényszeríti egyezésre.
- **`handlers/receiptScan.js`** — a Gemini-prompt új `categorie` kulcsot kér, konkrét RO besorolási útmutatóval (rovinietă/taxă pod → `taxa_drum`, service/vulcanizare → `reparatie`, hotel → `cazare` stb.). A `sanitize` fehérlistából validál: ismeretlen → `altele` (a kiadás sosem vész el amiatt, hogy a kategóriát nem sikerült felismerni), tankolásnál `null`.
- **Tanul is**: a kategória **STABIL** mező (egy adott merchant jellemzően ugyanaz a kategória), ezért bekerült a few-shot példákba — a megerősített minta viszi tovább a következő bonra.
- **Kliens**: kategória-választó a menetlevél kiadás-során, a bon-áttekintő modálon (az AI javaslata előtöltve, a sofőr javíthatja) és az admin menetlevél-szerkesztőben. Védőháló: ha az `expense-cat.js` nem töltődne be, a sor attól még működik és a meglévő kategória megmarad.
- **Szerver-oldali fehérlistázás a beszúrás ELŐTT** mindhárom úton (`normalizeAchizitii` / `_normAchizitii`) — a kliens bármit küldhet.

### 3. Km-folytonosság — az adminnak, összegyűjtve

- **Új `getWaybillKmGaps`** (`handlers/documents.js`, Admin/Manager, `company_id`-szűrt, paraméteres, csak olvasás): járművenként végigolvassa a menetleveleket a BEÍRT út-dátum sorrendjében, és kigyűjti, hol nem folytatja a kezdő km az előző záró km-et. `diff > 0` → **hiányzó km** (lekönyveletlen út), `diff < 0` → **átfedés** (elgépelt kezdő km vagy duplikált menetlevél). A rendszám normalizálva párosít (`B 104 VLR` ≡ `B104VLR`), az első menetlevél kimarad, a tűréshatár alapból 1 km (felülírható, 1000-re korlátozva).
- **UI**: új `#wbKmGapBand` teendő-sáv a FUVARLEVELEK oldalon, a meglévő hiányzó-menetlevél sáv mellett; a sorra kattintva a hibás menetlevél szerkesztője nyílik. Ablak-függvényes lekérdezés valós Postgres 16-on verifikálva.

### 4. Holt mezők kivezetése

A `cursa_saptamanii`, `loc_desc_tur`, `loc_inc_retur` és `tranzite` mezőket a kliens **sosem** töltötte (a `tranzite` fixen üres tömbként ment) — kikerültek a beszúrási útból. Az oszlopok megmaradnak (adatmegőrzés, `schema.sql` érintetlen), csak nem írunk beléjük.

### 5. A menetlevél nyomtatása a decont szabályaival

A decont-nyomtatványok szabályai (`public/fleet-extra-v2.js` `_VS_PRINT_CSS`) átkerültek a menetlevél PDF-jére:
- **Fejléc + lábléc MINDEN lapon** — a doc-fejléc egy layout-tábla `<thead>`-jébe, a lábléc a `<tfoot>`-ba került, így a böngésző lapról lapra megismétli. A lábléc a cégnevet, a menetlevél-számot, a sofőrt és a rendszámot viszi.
- **Oszlopnevek ismétlődnek** — minden adat-tábla fejléc-sora `<thead>`-be került, így ha a tábla átnyúlik a következő oldalra, ott is ott a sorok neve.
- **Sor sosem törik ketté** (`tr{page-break-inside:avoid}`), az összetartozó blokkok (fejléc-adatok, fogyasztás-számítás, aláírás, megjegyzés) egyben maradnak, a szakasz-cím nem szakad el a táblájától.
- **`@page{size:A4;margin:14mm}`** — a decontokkal azonos laptükör.
- **Régi hiba menet közben**: a képernyős gombsáv (`.no-print`) inline `display:flex` értéke legyőzte az osztály-szabályt, ezért **minden eddig nyomtatott menetlevélre rákerült egy külön oldalként**. `!important`-tal javítva — a teszt-render 5 oldalról 4-re csökkent.
- **Új a lapon**: `Total AdBlue` külön sor a fogyasztás-blokkban (jelezve, hogy nem számít a dízel-fogyasztásba) és `Categorie` oszlop a kiadás-táblán (RO felirattal, a fehérlistából).
- **Verifikáció**: valódi headless Chromium `--print-to-pdf` 90 soros menetlevélen → 4 oldal, `pdf-parse` oldalanként: fejléc + lábléc mind a négyen, az oszlopnevek a folytatás-lapokon is, gombsáv sehol.

**Teszt**: új `tests/unit/waybill-totals.test.js` (8), `tests/unit/expense-categories.test.js` (4, benne 3 regresszió-őr a lista/i18n/PDF-felirat szinkronra), `tests/integration/waybill-km-gaps.test.js` (8), `receiptScan.test.js` +5. **1308 Jest zöld** (1281 → 1308), require-sweep 147 modul tisztán, `npm test` (CI `--runInBand`) zöld. Cache-bust `?v=20260922wb`, a MEGOSZTOTT `i18n.js` mind a 14 oldalon.

---

## 2026-09-21 — Sofőr felület átvizsgálás: 4 hiba feltárva és javítva (escape, vissza-gomb, pull-to-refresh, cache-bust)

**Kérés:** „Sofer oldalt ellenőrizd át és ha hibát kapsz javítsd, először a hibákat tárd fel, hogy legyen kézzelfogható kiinduló, ha sikerült folytasd a kijavítással."

**Feltárás (`SOFER-AUDIT.md`, külön commitban ELŐBB rögzítve):** a kiindulás zöld volt (1270 Jest), nincs szintaxis-hiba, bekötetlen `onclick`, hiányzó i18n-kulcs (347 sofőr-kulcs mind megvan RO+HU-ban) vagy duplikált függvény. A négy megtalált hiba mind futásidejű/viselkedési, amit a meglévő tesztek nem fedtek le.

1. **`addAlimRow` / `addAchRow` — 9 `value="…"` attribútum escape NÉLKÜL** (`public/sofer.js`). A 📷 AI bon-kiolvasás (`rrAccept` → `addAlimRow(f)`) a Gemini által a bonról leolvasott `loc`/`produs` szöveget adta át; egy idézőjeles töltőállomás-név (`MOL "Vest"`) elvágta az attribútumot → a sofőr adata **csonkult egy pénzügyi bizonylaton**, a maradék kósza HTML-attribútummá vált. Elnézés volt, nem szándék: ugyanezeket a mezőket a bon-áttekintő modál (`esc2`) és az útvonal-pont sor (`esc`) MÁR escape-elte. **Fix:** `esc(...)` mind a kilenc interpolációra (`alim-loc/lit/km/suma/data`, `ach-prod/loc/pret/data`).
2. **Telefonos VISSZA gomb: 12 modálból csak 2-t zárt** (`initSoferBackButton`). A `popstate`-csapda csak a `hoModal`-t és `bugModal`-t ismerte; a maradék tíznél továbbesett a „vissza a főoldalra" ágra → a modál **ott ragadt a főoldal fölött**, elnyelte a koppintásokat, és a függőben lévő callback sosem hívódott meg. Menetlevél 2. lépésén nyitott megerősítő modálnál a lépés bezárult, a modál rajta maradt.
3. **Pull-to-refresh elrabolta a Cégadatok modál görgetését** (`isModalOpen`). A PTR blokkoló listájából hiányzott a `companyInfoModal`, ami viszont görgethető (`max-height:88vh; overflow-y:auto`) és ~15 mezőt mutat. Nyitott modálnál a `touchmove` `preventDefault`-ja **megbénította a görgetést**, elengedésre pedig újratöltötte a mögöttes főoldalt — pont akkor, amikor a sofőr a boltban a CUI-t/IBAN-t mutatná.
4. **Elavult cache-bust a MEGOSZTOTT fájlokon** (`public/sofer.html`). `i18n.js?v=20260910r4` és `style.css?v=20260716mobfix`, miközben az admin/manager már `20260920wbveh` / `20260918payalloc`-on állt. Ma még nem okozott látható kárt, de **minden jövőbeli sofőr-érintő i18n/CSS-változás némán elakadt volna** a sofőr telefonján.

**A 2. + 3. javítása EGY közös megoldással** — új `_SOF_MODALS` modál-nyilvántartás (`public/sofer.js`), **egy igazságforrás** mindkét helyre. `_sofAnyModalOpen()` a PTR-nek, `_sofCloseTopModal()` a vissza-gombnak (a legfelső nyitott modált a SAJÁT mégse-útján zárja, hogy a függőben lévő callback is lefusson; ha a záró-függvény dobna, a modál akkor sem ragad a képernyőn). A vissza-gomb csapdájában a modál-zárás mostantól **a menetlevél-lépés ELŐTT** fut. Így egy új modál felvételekor nem lehet az egyik helyen elfelejteni.

**Teszt:** új `tests/integration/sofer-ui-fixes.test.js` (+11 eset) — escape (idézőjel, `<>`, attribútum-injekció, nincs regresszió normál értéken), modál-registry (záró-utak léteznek, nyitott-állapot, legfelső zárul először, hibás záró-függvény esetén is eltűnik) és egy **REGRESSZIÓ-ŐR**, ami a `sofer.html`-ből parse-olja az összes `*Modal` id-t és megköveteli, hogy mind szerepeljen a listában (verifikálva: a `companyInfoModal` kivétele 3 tesztet bukat). **1281 Jest zöld** (1270 → 1281), `npm test` (CI `--runInBand`) tisztán. Nincs szerver-/séma-változás, a javítás tisztán kliens-oldali.

**Nem javítva (megfigyelésként rögzítve a `SOFER-AUDIT.md`-ben):** a `t('sof.locale')` 10 helyen `try/catch` nélkül megy a `toLocaleString`-be (ma nem dob, a kulcs megvan — latens törékenység); a holt Firebase-chat kód (a chat 2026-07-18 óta WhatsApp-átirányítás, minden hivatkozás null-védett).

---

## 2026-09-20 — Statisztika 2.0 → Flotta: 📋 Menetlevél-bontás fül (egy jármű, kiválasztott időszak, menetlevelenként — kizárólag a menetlevelekből)

**Kérés:** „Statisztika nézeten kellene egy olyan rész, ahol adott járműnek kiválasztott időre (menetlevelenként) megmutatja: mennyibe tankolt, mennyi lett az átlagfogyasztása stb., kiadása… (csak menetlevélből dolgozzon)."

1. **Új szerver-handler** `getVehicleWaybillReport` (`handlers/statisticsHandlers.js`, Admin/Manager, `company_id`-szűrt, paraméteres) — `rendszam` nélkül visszaadja az időszakban menetlevéllel rendelkező jármű-rendszámok listáját (választóhoz); `rendszam`-mal a jármű **menetlevelenkénti** bontását (dátum, menetlevél-szám, sofőr, km, tankolt liter + összeg RON, felhasznált üzemanyag, átlagfogyasztás L/100km, kiadás RON) + egy összegző blokkot (súlyozott átlagfogyasztás = össz. felhasznált / össz. km × 100). **Kizárólag a `fuvarlevelek` táblából** — semmilyen GPS/kártya-forrás. A `FUV_FROM` cég-horgony + `eff_date` (beírt út-dátum) szűrés; JSONB-tömb-védelem (`jsonb_typeof='array'`).
2. **Új sub-tab** `📋 Menetlevél-bontás` a Statisztika 2.0 → 🚚 Flotta fülön (`public/stats-v2/pages/fleet.js`): jármű-választó (időszakban szereplő rendszámok, ML-számmal) → 4 KPI-csempe (menetlevelek+km / tankolt L+RON / átlagfogyasztás+felhasznált / kiadás RON) + menetlevelenkénti táblázat összegző lábléccel + CSV-export. Az időszak (globális szűrő-sáv) változásakor újratölt, a kiválasztott jármű megmarad, ha még szerepel.
3. **i18n** 18 új `sv2.fl.*` kulcs (RO-alap + HU). Cache-bust `fleet.js`/`i18n.js` `?v=20260920wbveh` (admin.html + manager.html). **1270 Jest zöld**, nincs séma-változás, nincs regresszió.

## 2026-09-18 — FIX: Sofőr-elszámolás gyors-kimutató (a 3 csempe) az IDŐSZAK tételeit allokáció-alapon mutatja — a képernyős kártya ≡ a nyomtatott lap

**Kérés (képpel — a részletes nézet egyenleg-csempéi):** „A kis statisztikai / gyors kimutató nem mutat jól — azt veszi, ami a TELJES összeg volt kiírva és kifizetve, nem a beírt hónapot."

1. **Gyökér:** a `getDriverBalance` (a 📥 JÁRANDÓSÁG / 💸 KIFIZETVE / ⚖️ HÁTRALÉK csempék forrása) az időszakra szűrt ugyan (earning_date / paid_at), de a KIFIZETVE csempe a **nyers, paid_at szerinti ÖSSZES** havi kifizetést mutatta (137+800+2500 = 3437 RON), amiben a más hónap (augusztus) tételére szánt kifizetés is benne volt → a HÁTRALÉK cross-currency beszámítással 793 EUR-t adott. Ez ELTÉRT a most már allokáció-alapú (same-month-first) nyomtatott laptól → a felhasználó két különböző számot látott ugyanarra a sofőrre/hónapra.
2. **Fix — közös allokáció-motor** (`handlers/fleetCompliance.js` `getDriverBalance`): a válasz két új mezőt kap — `settled_period` + `remaining_period` — amelyeket a `_allocateDriver` motorból számol a KIVÁLASZTOTT IDŐSZAK tételeire (pontosan úgy, ahogy a `getMonthlySettlementSheet`). Így a gyors-kimutató és a hivatalos lap MINDIG egyezik. A régi `paid`/`balance` mező érintetlen (a legacy előleg-kifizetés modál — `dcOpenPayment` — továbbra is arra épül).
3. **Kliens** (`public/fleet-extra-v2.js` `_dcBalanceCard`): ha a szerver adja a `settled_period`/`remaining_period`-et, a 💸 KIFIZETVE csempe az **időszak tételeire ALLOKÁLT** összeget, a ⚖️ HÁTRALÉK az **időszak tételeiből fennmaradót** mutatja (valutánként, mint a lapon). Allokáció-módban nincs cross-netting (minden tétel maradéka a saját valutájában marad — a lappal azonos); a kombinált RON-sor a `remaining_period.combined_ron`-ból. Régi szerver / migráció-hiány → visszaesik a nyers `paid`/`balance` + cross-currency megjelenítésre.
4. **Teszt:** `driver-earnings-payments.test.js` +1 eset (same-month-first időszak-allokáció: a szept. kifizetés a szept. tételre megy, a KIFIZETVE 480 EUR = 2515 RON, HÁTRALÉK 0 — nem a nyers 3437). **1270 Jest zöld** (1269 → 1270). Cache-bust `?v=20260918dcperiod` (admin.html + manager.html). Tisztán szerver+kliens megjelenítés, nincs séma-változás.

---

## 2026-09-18 — FIX: Sofőr-elszámolás — a kifizetés a SAJÁT HAVI járandóságát fedezi előbb (nem viszi el a régebbi hónap elmaradása) + „mit fedez" a SOLO kifizetéseken is

**Kérés (képekkel — Havi elszámolás-lap · Gondos Imre · Szeptember 2026):** „A beállított dátumra nem jól írja a fennmaradt járandóságot — a múlt havi kifizetést leveszi, mert az adott hónapba volt kifizetve a múlt havi járandóság."

1. **Gyökér:** a `computeDriverAllocation` a solo (nem-csoportos) kifizetéseket EGY globális RON-pool-ként a **legrégebbi kifizetetlen tételtől** kezdve osztotta szét. Így a szeptemberben tett 3 kifizetés (137 + 800 + 2500 = 3437 RON) közül 937 RON az **augusztusi** elmaradásra ment, és szeptember csak 2500-at kapott → a Salariu zilnic tévesen 613,60 RON-t (117,10 EUR) mutatott kifizetve (fennmaradó 362,90 EUR).
2. **Fix — SAME-MONTH-FIRST allokáció** (`handlers/fleetCompliance.js`, `_allocateDriver`): a solo kifizetés ELŐSZÖR a **saját hónapja** (paid_at hónap) tételeit fedezi (a hónapon belül legrégebbi elöl), és CSAK a maradéka csordul át a többi (jellemzően korábbi) hónap kifizetetlen tételeire (szintén legrégebbi elöl). Az augusztusi elmaradás így csak akkor kap a szeptemberi pénzből, ha szeptember már teljesen rendezve van (túlfizetés-átcsordulás). A csoportos (guided) kifizetések explicit `alloc_ron` pre-elszámolása változatlan; a `getDriverBalance` teljes egyenlege (earned − paid) NEM változik — csak a per-hónap attribúció lesz helyes.
3. **„Mit fedez" a SOLO kifizetéseken is:** a motor mostantól payment-enkénti fedezetet (`paymentCovers`) is ad → a Havi elszámolás-lap (Decont lunar) minden kifizetés-során megjelenik, MELYIK havi járandóságot fedezte az adott solo kifizetés (eddig csak a csoportos kifizetéseken volt „↳ Fedezi: …"). A `getMonthlySettlementSheet` a `_allocateDriver`-ből tölti a solo `covers`-t.
4. **Migráció-tolerancia** — a csoport pre-elszámolás mostantól akkor is fut, ha az `alloc_ron` oszlop hiányzik (fallback lekérdezés nélküle, mindent teljesnek véve), így a csoport-tétel sosem esik tévesen a solo átcsordulásba.
5. **Refaktor:** `computeDriverAllocation` → vékony wrapper a `_allocateDriver({alloc, paymentCovers})` fölött (a régi hívók — `earningList`, `getDriverEarningAllocation` — érintetlenek). `_allocateDriver` NEM-enumerable export (nem hívható `/api/execute`-on, teszt eléri).
6. **Teszt:** új `tests/unit/driver-allocation.test.js` (+5 eset: same-month-first, a régi 613,60-bug NEM fordul elő, solo `paymentCovers` hónap-helyesség, túlfizetés-átcsordulás, csoport pre-elszámolás sértetlensége). **1269 Jest zöld** (1264 → 1269). Tisztán szerver-oldali, nincs séma-változás, nincs kliens-változás (a lap már rendereli a `covers`-t).

---

## 2026-09-18 — Sofőr-elszámolás: VEZETETT kifizetés-allokáció (melyik havi járandóságból mennyit) + részleges levonás + „mit fedez" minden dokumentumon

**Kérés:** „A kifizetéseknél (az összes fájlra/dokumentumban) írja ki azt is, MI lett kifizetve — pontosabban melyik havi járandóság lett fedezve az adott kifizetéssel. Ha tétel nélkül, csak a Teljes/Részleges gombra kattintok, kérdezze meg, melyik járandóságból fizetek: elsőként melyik havi, majd adja elő az adott hó járandóságait, beikszelve lehessen fizetni; ha a kifizetés nagyobb, kérdezze a többit is; ha kevesebb egy tételnél, abból levon és mindenhol megjeleníti: levonva X / marad Y. Minden kártyás, jól kontrasztolt és világos (kék/fehér/fekete, mint a fuvar-kiírás)." + FIFO előtöltés a legrégebbitől, ami módosítható; a hónap-bontás a járandóság dátuma szerint.

1. **Migráció `db/driver-payment-item-alloc.sql`** (ÚJ, idempotens): `driver_payment_group_items.alloc_ron NUMERIC(12,2)` (NULL = teljes tétel — a régi „egész tétel" viselkedés; szám = ennyi RON-egyenérték erre a tételre). Az `UNIQUE (earning_id)` megkötés ELEJTVE → egy tétel több részletben (több csoportból) is kifizethető; a túl-allokálást a szerver őrzi.
2. **Szerver — vezetett allokáció** (`handlers/fleetCompliance.js`): `earningPaymentGroupCreate` új opcionális `allocations[{earning_id, alloc_ron}]` bemenet + túl-allokálás-ellenőrzés (meglévő + új ≤ a tétel RON-igénye; és a teljes allokáció ≤ a kifizetés RON-ja); a legacy multi-select út VÁLTOZATLAN (alloc_ron NULL). `computeDriverAllocation` mostantól a tárolt `alloc_ron`-t összegzi (NULL=teljes), a részleges csoportok fel-nem-osztott maradékát a FIFO-poolba adja. Új **`getDriverEarningAllocation(email)`** handler: a kifizetetlen (vagy részlegesen fizetett) járandóságok HÓNAPRA bontva (earning_date, legrégebbi elöl), per-tétel hátralékkal (RON + saját valuta) + effektív BNR — a vezetett modál adatforrása.
3. **Szerver — láthatóság**: `earningList` a TELJESEN kifizetett tételt kihagyja, a RÉSZLEGESEN fizetettet MEGTARTJA `settled_ron`/`remaining_ron`/`remaining_cur`/`partial` mezőkkel. `getMonthlySettlementSheet` minden kifizetéshez `covers[]` (melyik járandóságot/hónapot fedezte, `alloc_ron`-nal); `earningPaymentGroupGet` items `alloc_ron`-t is ad. Mind best-effort/migráció-tudatos.
4. **Kliens — vezetett kifizetés-modál** (`public/fleet-extra-v2.js`): a 💵 Részleges / ✅ Teljes gomb (és a sor-szintű 💰) a MEGLÉVŐ sima kifizetés helyett a **`#dcAllocModal` vezetett kártyás modált** nyitja: kifizetés-kártya (összeg/valuta/mód/dátum/BNR) + „🔄 Auto (legrégebbitől)" FIFO-előtöltés + hónap-kártyák a tételekkel (pipa + hátralék + „ebből fizetek" mező a saját valutában), élő „−X / marad Y" per tétel + összegzés (Kifizetés / Allokálva / Nem allokált–Túllépés). Mentés → `earningPaymentGroupCreate` allocations-szel; ha nincs kifizetetlen járandóság → a sima (előleg) kifizetés nyílik.
5. **Kliens — „mit fedez" a dokumentumokon**: Decont lunar + Kifizetés-történet (payment-sor alatt „↳ Fedezi: 2026. 08.: Diurna, …"), Csoportos bizonylat + on-screen csoport-részlet (per-tétel „Fizetve: X RON"), járandóság-lista (részleges tétel: „Fizetve X / marad Y" + halvány borostyán sor).
6. **CSS** — új `#dcAllocModal` blokk: VILÁGOS, kártyás, kék/fehér/fekete kontraszt (mint a fuvar-kiírás), reszponzív ≤640px. **i18n** 17 új `fe.al.*` kulcs (RO-alap + HU). Cache-bust `?v=20260918payalloc`.
7. **Teszt** — `earningPaymentGroupCreate` guided + túl-allokálás (payment-groups: +2); `getDriverEarningAllocation` (driver-earnings-payments: +3); `earningList` részleges/teljes annotáció (2 átírva). Valós DOM (jsdom) smoke a vezetett modálra (FIFO-előtöltés, részleges levonás, submit-payload). **1264 Jest zöld**, nincs regresszió.

---

## 2026-09-18 — Sofőr-elszámolás: felvett járandóságok szerkeszthetők (✏️ előugró modal) + összecsukható lista (alap: csukva) + EGY „➕ hozzáadás" gomb modallal

**Kérés:** „Felvett járandóságait a sofőrnek lehessen szerkeszteni előugró ablakkal, szerkesztő gombbal; plusz a teljes felvett járandóságok legyen összecsukható (alapból összecsukva); új járandóság felvételéhez pedig csak EGY hozzáadás gomb legyen, és rákattintva ablakba jöjjön elő a beviteli mező — miután beírtam és mentettem, záródjon az ablak."

1. **Járandóság-szerkesztés (✏️ előugró modal)** — új `earningUpdate` handler (`handlers/fleetCompliance.js`, Admin/Manager, `company_id`-szűrt, cross-tenant védelem): a meglévő tétel módosítása (dátum/típus/címke/mennyiség/egységár/pénznem/megjegyzés), a total szerver-oldalon számolódik (`qty × unit`), a kind-fehérlista a create-tel azonos. A **már kifizetett** (csoportba került) tétel NEM szerkeszthető (best-effort `driver_payment_group_items` check, migráció-tudatos). Audit `earning.update`.
2. **EGY „➕ Járandóság hozzáadása" gomb + előugró modal** — a régi MINDIG-látszó inline felvitel-kártya helyett egyetlen gomb a lista fejlécén → `dcEarnOpen()` a mezőket egy modálban (`#dcEarnModal`) nyitja; mentés után az ablak **záródik** (`dcEarnClose` a sikeres `earningCreate`/`earningUpdate` után) és a lista frissül. Ugyanaz a modal + mezőkészlet szolgál a felvitelre és a szerkesztésre (`_dcEarnEditId` állapot; a mezők input-ID-i változatlanok, így a live-számoló/típus-váltó/⚙️ típus-kezelő a régi módon dolgozik).
3. **Összecsukható járandóság-lista (alap: csukva)** — a „📥 Felvett járandóságok" panel fejléce kattintható (chevron ▸/▾), `dcEarnListToggle`; alapból csukva (`_dcEarnListOpen=false`). A lista HTML-je csukva is felépül → a `_dcLastEarnItems` feltöltődik (a szerkesztő-modal előtöltéséhez kell). Minden soron ✏️ szerkesztés gomb a 💰 (sor-kifizetés) és ✕ (törlés) mellett.
4. **CSS** — új `#dcEarnModal`-scope-os szabályok (a mező-rácsokat eddig `#decontBox`-scope stílusozta; a modal a body-hoz fűzött, ezért itt megismételve: `.dc-earn-grid`/`.dc-earn-foot`/`.dc-earn-total`/`.dc-kind-row`/`.dc-kind-add` + világos/sötét), collapsible fejléc hover. **i18n** 4 új kulcs (`fe.de.addBtn`/`editBtn`/`editTitle`/`updated`, RO-alap + HU). Cache-bust `?v=20260918earnedit`.
5. **Teszt** — `tests/integration/driver-earnings-payments.test.js` +6 eset (`earningUpdate`: szerep-kapu, érvénytelen id, cross-tenant elutasítás company_id-szűrt SELECT-tel, már-kifizetett tiltás, érvénytelen mennyiség, sikeres UPDATE company_id-szűrt WHERE-rel + szerver-oldali total). **1259 Jest zöld** (1253 → 1259), require-sweep tisztán, nincs regresszió. Tisztán a decont felület — nincs séma-változás.

---

## 2026-09-17 — ÚJ MODUL: Dokumentum-nyilvántartás (Registru documente) — mappás sorszám-nyilvántartás automatikus számozással + fájlfeltöltéssel + keresővel

**Kérés:** „Kell egy új menü, regiszter — dokumentum-sorszámokat lehessen adni dátummal és automatikus sorszámozással, feltöltésekkel. Könnyen kezelhető, átlátható dok-tárolás. A rendszer kezelje a feltöltött dokumentumokat ÉS dokumentum nélküli sorszámokat is adjon ki adott dokumentum-csoportnak. Legyen kereső, ahol csoportokat (mappákat) kereshetünk és ellenőrizhetjük az addigi számokat."

1. **Új „📇 Dokumentum-nyilvántartás" menüpont** az admin+manager konzol **Dokumentumok** csoportjában (`doc-register`, `feature-catalog.js` → developer cégenként ki/be kapcsolhatja). Mappa-alapú (folder), minden mappának SAJÁT automatikus sorszámozása (pl. `FCT-2026-0001`).
2. **Migráció `db/document-register.sql`** (ÚJ, idempotens): `doc_register_groups` (mappák: név + prefix + `year_reset` évente-újrakezd + `pad` számjegy + szín + megjegyzés) · `doc_register_counters` (cég+csoport+év atomi számláló — `year=0` a folytonos számozáshoz, `ON CONFLICT DO UPDATE` mint a fuvar-szám) · `doc_register_entries` (kiadott sorszámok: reg_no + dátum + cím + partner + összeg + státusz `with_doc`|`reserved`|`void`) · `doc_register_files` (csatolt dokumentumok base64 data URL-ként, mint az `order_documents`). Mind `company_id`-vel horgonyzott.
3. **Handler `handlers/documentRegister.js`** (ÚJ, `routes/execute.js`-be regisztrálva) — **12 RPC**, mind Admin/Manager, `company_id`-szűrt, paraméteres SQL, audit: `docRegGroupList/Save/Delete` (mappák + statisztika: bejegyzés-szám, dokumentumos/foglalt darab, utolsó szám) · `docRegEntryList` (mappán belül, szűrők: keresés/dátum/státusz) · `docRegEntryCreate` (tranzakcióban atomi sorszám-kiadás; dokumentummal → `with_doc`, nélküle → `reserved` foglalt; opcionális kézi `manual_no` egyediség-ellenőrzéssel; csoport-tulajdon ellenőrzés a kapcsolat-foglalás ELŐTT) · `docRegEntryUpdate`/`Delete` (a sorszám sosem változik/adódik újra) · `docRegEntryAddFiles`/`docRegEntryFiles`/`docRegFileGet`/`docRegFileDelete` (fájl hozzáadás/lista/letöltés/törlés — 0 fájlnál a bejegyzés visszaáll foglaltra) · `docRegSearch` (globális keresés a mappák között reg_no/cím/partner/megjegyzés szerint).
4. **Kliens `public/document-register.js`** (ÚJ, `DocRegister.mount('docRegisterBox')`): kétnézetes — **mappák rácsa** (kártyák szín-chippel, prefix-badge, összes/📎 dokumentumos/🔖 foglalt számláló, utolsó szám; szerkesztés/törlés; mappa-szűrő) + fent **globális kereső** (élő, 2+ karakter, találat a mappa nevével → kattintásra a mappa nyílik). Egy mappát megnyitva **bejegyzés-lista**: KPI-sáv + szűrő (keresés/dátum-tartomány/státusz) + tábla (szám/dátum/cím/partner/összeg/státusz-pilula/📎fájlok/műveletek). **Új bejegyzés** modal (dátum-alap ma, cím/partner/összeg+pénznem/megjegyzés, opcionális kézi szám, opcionális fájl-feltöltés multi) · **Sorszám foglalása** (dokumentum nélküli szám) · **Fájlok** modal (letöltés data URL-ből, hozzáadás, törlés).
5. **i18n** ~48 új `dr.*` + `nav.docRegister` + `common.deletedOk` kulcs (RO-alap + HU). Bekötés: `admin.html`/`manager.html` sub-tab + pane + script-include; `admin.js`/`manager.js` `loadTab`. Cache-bust `?v=20260917docreg`.
6. **Teszt** — új `tests/integration/document-register.test.js` (+18 eset: szerep-kapuk, tenant-szűrés, mappa-validáció + duplikátum, bejegyzés-lista szűrő-fehérlista, sorszám-kiadás tranzakció — foglalt vs. dokumentumos, kézi-szám ütközés ROLLBACK, idegen csoport, globális keresés, fájl-letöltés tenant). **1253 Jest zöld** (1234 → 1253), require-sweep tisztán betölti az új modult, nincs regresszió.

---

## 2026-09-17 — Sofőr-elszámolás részletes nézet összeszedve: tiszta fejléc + 3 csoportos egyenleg-csempe + egyetlen akciósor (nincs duplikáció)

**Kérés (Vallor Team S.R.L · Gondos Imre — Sofer, 2 képpel):** „most ezt az oldalt szedd össze, mert túl szétszórt — átlátható, funkcionális és semmi duplikáció (ez amikor már adott sofőrre léptél)."

1. **Gyökér:** a sofőr-kártyáról belépve (`dcOpenDriver` → `dcLoad`) a részletes elszámolás-nézet szétszórt volt: (a) a panel-fejléc egy **nyers i18n-kulcsot** mutatott (`fe.dc.settleV2` — nem létező kulcs, a `t()`-nek nincs fallback-paramétere → maga a kulcs-név jelent meg) + egy „🆕" fejlesztői jelölő; (b) az egyenleg **6 külön csempe** volt (Járandóság EUR/RON, Kifizetve EUR/RON, Hátralék EUR/RON — duplikált címke-sorok); (c) az akciógombok szétszórva: a 📄 Dokumentum a fejlécen, a 💵 Részleges + ✅ Teljes kifizetés az egyenleg-kártya alján (`dc-pay-actions`).
2. **Tiszta fejléc** (`dcLoad`): a „🆕 … fe.dc.settleV2" helyett `👤 {sofőr neve} — {tól} → {ig}`. A 3 akciógomb (💵 Részleges · ✅ Teljes · 📄 Dokumentum) EGYETLEN fejléc-akciósorba (`.dc-head-actions`) került.
3. **3 csoportos egyenleg-csempe** (`_dcBalanceCard`): a 6 csempe helyett 3 (📥 Járandóság összesen / 💸 Kifizetve / ⚖️ Hátralék), mindegyik EUR+RON értékkel egymás alatt egy címke alatt (`.dc-gtiles`/`.dc-gtile`, tónus-akcent). A cross-currency magyarázó sor + BNR-sor + fallback-forrás chip változatlanul megmarad. A `payButtons` innen kikerült (a fejlécbe költözött) → nincs duplikáció.
4. **CSS** (`public/style.css`, `#decontBox` scope): új `.dc-head-actions` + `.dc-gtiles`/`.dc-gtile`/`.dc-gtile-l`/`.dc-gtile-vals`/`.dc-gtile-v` (világos + sötét téma, reszponzív ≤640px 1 oszlop); a dead `.dc-pay-actions` blokk törölve. Cache-bust `?v=20260917dcdetail` (i18n.js + fleet-extra-v2.js + style.css). **i18n** 3 új `fe.dc.grp*` kulcs (RO-alap + HU).
5. **Verifikáció:** VM DOM-harness 19/19 PASS (nincs nyers kulcs / nincs „🆕", tiszta fejléc, pontosan 3 csoportos csempe, egyesített akciósor mindhárom gombbal, nincs régi `dc-tiles`/`dc-pay-actions`, cross+BNR+chip megmarad). Tisztán kliens-oldali; **1234 Jest zöld**, nincs regresszió, nincs szerver-/séma-változás.

---

## 2026-09-16 — Elszámolás fül: kártyás sofőr-áttekintő landing (nem üres kereső fogad)

**Kérés (Vallor Team S.R.L · Gondos Imre — Sofer):** „ajánlj egy jobb megoldást, valami kártyás kinézetűt — az Elszámolás menüfülre lépve ne a kereső fogadjon és semmi info."

1. **Gyökér:** az Elszámolás fülre lépve eddig egy üres sofőr-`<select>` + időszak-mezők fogadtak, alattuk üres tartalom — a felhasználónak előbb sofőrt kellett választania, hogy bármit lásson.
2. **Új kártyás landing** (`public/fleet-extra-v2.js` `loadDecont` újraírva): a cég MINDEN belső sofőrjéhez egy kártya — avatar-monogram (névből hash-elt szín) + név + e-mail + **☏ telefon** + **💸 utolsó kifizetés** + **Fennmaradó hátralék** (piros ha tartozunk, zöld ✓ ha rendezve, `—` ha nincs adat). A kártyák a hátralék szerint rendezve (tartozásos elöl). Fent egy **kereső** ami csak szűr (nincs fetch), + a mai BNR-sor. Kártyára kattintva → részletes elszámolás-nézet (a MEGLÉVŐ `dcLoad` renderel bele) egy **„← Vissza a sofőrökhöz"** gombbal + sofőr-választóval + időszakkal.
3. **Új szerver-handler** `getDriverSettlementOverview` (`handlers/fleetCompliance.js`, Admin/Manager, `company_id`-szűrt): **3 csoportos lekérdezés** (nem sofőrönként) adja az össz-járandóságot + effektív kifizetést + utolsó fizetés dátumát; a **fennmaradó** a `getDriverBalance`-szal AZONOS cross-currency beszámolással számol (`_getEffectiveBnr` fallback-lánc) → a kártya értéke konzisztens a részletes nézettel. Migráció-toleráns (hiányzó tábla → üres, de OK); áttekintő-hiba esetén a kliens a belső-sofőr listából épít minimál kártyákat → SEM üres kereső fogad.
4. **CSS** (`public/style.css`, `#decontBox` scope): `.dc-hub-grid` reszponzív kártya-rács + `.dc-card`/`.dc-av`/`.dc-card-rem` (tónus-színek), világos + sötét téma; `.dc-detail-bar` a részletes nézet fejléce. **i18n** 7 új `fe.dc.*` kulcs (RO-alap + HU). Cache-bust `?v=20260916dechub`.
5. **Verifikáció:** valós headless Chromium DOM-teszt (10/10 PASS: kártya-render, hátralék-tónus, rendezés, kereső-szűrés). Új szerver-teszt (`driver-earnings-payments.test.js` +3 eset: szerep-kapu, cross-currency per-sofőr, migráció-tolerancia). **1234 Jest zöld** (1231 → 1234), nincs regresszió.

---

## 2026-09-16 — Kivehető szakaszok (X-es rendszer) MINDEN decont-nyomtatványon — alapból minden látszik, egyenként kivehető

**Kérés (Vallor Team S.R.L · Gondos Imre — Sofer):** „Legyen lehetőség minden típusú dokumentumnál, hogy alapértelmezettként azt mutassa, amit most, de lehessen kivenni az adott szakaszokat — pl. a Tételek elszámolás vagy bármelyik tábla-szakasz — egy X-es rendszerben."

1. **Új: dokumentum-szintű szakasz-láthatóság (X-es rendszer).** Minden decont-nyomtatvány tetején (a preview-modálban) egy kis „🧩 Megjelenített szakaszok" sáv jelenik meg csip-ekkel; a felhasználó **✕-re kattintva kivehet** egy szakaszt (pl. a tételes tábla, a kifizetés-tábla, egy összegző blokk, az aláírás vagy a lábléc), **➕-szel visszateheti**. Alapból MINDEN látszik (a jelenlegi kinézet változatlan).
2. **Perzisztens + dokumentum-típusonként külön** (`localStorage` `vs_dc_sec_hidden:<docType>`, docType ∈ `lunar` / `payhist` / `oficial` / `group`) — a Decont lunar és a Kifizetés-történet külön prefet kap. A rejtett szakasz a DOM-ban marad (`display:none` + `data-sec-hidden="1"`), de **nyomtatásból ÉS e-mailből is kiesik** (a `_vsStripForOutput` a print-klónból, a `_dcCloneForEmail` az e-mail-klónból kivágja a sávot + a `.no-print`-et + a rejtett szakaszokat).
3. **Közös motor (`public/fleet-extra-v2.js`):** `_dcSec(docType,id,label,html)` a rejtett állapotot render-időben ráégeti; `_dcSecBuildBar(docEl,docType)` a render UTÁN a DOM-ban ténylegesen jelen lévő `[data-sec]` szakaszokból építi a sávot (egy igazságforrás); `dcSecToggle(docType,id)` a chip-kattintásra localStorage + DOM + chip-vizuál (nincs szerver-újratöltés → a beírt BNR/alapbér nem vész el). A `_vsBuildPrintDoc` mostantól klónoz és kivágja a rejtett szakaszokat/sávot.
4. **Mind a 4 dokumentumon:** Decont lunar (`_dcRenderSheetHtml`) — driver/earnings/payments/settlement/signature/footer; Kifizetés-történet (ugyanaz payOnly) — driver/payments/signature/footer; Decont oficial (`_dcRenderOfficialHtml` + `_dcOfBuildSummaryHtml`) — driver/details/totals/paid/summary/remain/signature/footer; Csoportos bizonylat (`_dcGroupPrintRender`, saját ablak) — a print-ablakba ágyazott önálló runtime (azonos origin → közös localStorage) driver/note/items/payments/signature/footer szakaszokkal + saját chip-sávval.
5. **i18n** 16 új `fe.sec.*` kulcs (RO-alap + HU). Cache-bust `?v=20260916sections` (admin.html + manager.html — i18n.js + fleet-extra-v2.js).
6. **Verifikáció:** valós headless Chromium DOM-teszt (15/15 PASS) — render-időben rejtve, print-klón kihagyja a rejtettet + a sávot, running-header megmarad, `dcSecToggle` oda-vissza kapcsol + perzisztál, print a toggle után a helyes szakaszokat tartalmazza. **Tisztán kliens-oldali** — nincs szerver-/séma-változás. **1231 Jest zöld**, nincs regresszió.

---

## 2026-09-15 — Nyomtatás: többoldalas dokumentum — fejléc MINDEN lapon + a tartalom nem törik szét (mind a 4 decont-nyomtatvány)

**Kérés (Vallor Team S.R.L · Gondos Imre — Sofer):** „ha túl hosszú lenne egy oldal tartalma és átmegy a másik oldalra, akkor ne szétszórtan menjen át, és minden újabb lapnak legyen meg a fejléce — ezt az összes nyomtatványon."

1. **Gyökér:** a nyomtatható decont-dokumentumok (Decont lunar · Decont oficial · Kifizetés-történet · Csoportos bizonylat) egy sík HTML-blokként mentek a nyomtató-ablakba — hosszú tétel-/kifizetés-lista esetén a böngésző a 2. lapra tört, ahol NEM volt cég-fejléc, és a sorok/blokkok középen elszakadhattak.
2. **Fix — közös running-header (`_VS_PRINT_CSS` + `_vsBuildPrintDoc`, `public/fleet-extra-v2.js`):** a dokumentum fejléce (`.vs-doc-head` — cég-letterhead + doc-badge + elválasztó) egy layout-tábla `<thead>`-jébe kerül, a törzs (`.vs-doc-body`) a `<tbody>`-ba. A böngésző a `display:table-header-group`-ot **minden nyomtatott lap tetején megismétli** → minden újabb lapnak megvan a fejléce. A belső adat-táblák saját `<thead>` oszlop-fejléce is ismétlődik. `tr{page-break-inside:avoid}` + a summary/aláírás-blokkok `break-inside:avoid` → a sorok/blokkok nem törnek szét.
3. **Bekötés mind a 3 nyomtató-úton:** `dcSheetPrint` (Decont lunar + Kifizetés-történet) és `dcOfSheetPrint` (Decont oficial) a közös `_vsBuildPrintDoc`-ot használja; a `_dcRenderSheetHtml` + `_dcRenderOfficialHtml` a fejlécet `.vs-doc-head`, a törzset `.vs-doc-body` wrapperbe teszi (a képernyős modal + e-mail változatlanul renderel — semleges div-ek). A csoportos bizonylat (`_dcGroupPrintRender`, saját ablak) letterhead-je szintén `vs-print-wrap` thead-be került + no-scatter CSS.
4. **Verifikáció:** valós headless Chromium `--print-to-pdf` (60 tétel-soros Decont lunar) → **2 oldal**, `pdf-parse`-szal ellenőrizve MINDKÉT lapon ott a cég-fejléc (letterhead + doc-badge) ÉS az oszlop-fejléc; a sorok nem törnek ketté.
5. **Tisztán kliens-oldali** — nincs szerver-/séma-változás. Cache-bust `?v=20260915print` (admin.html + manager.html). **1231 Jest zöld**, nincs regresszió.

---

## 2026-09-13 — Elszámoltság (allokáció) MINDEN nyomtatható dokumentumon — a Decont lunar egyenleg-kártyája is konzisztens a hivatalos lappal

**Kérés (Vallor Team S.R.L · Gondos Imre — Sofer):** „Most terjeszd az összes nyomtatható dokumentumra, minden kommunikáljon mindennel az elszámoláson belül." Az előző kör (allokáció-alapú elszámoltság) csak a **Decont oficialt** javította; a **Decont lunar** egyenleg-kártyája még a nyers `earned − paid`-ből dolgozott, ami ellentmondó/negatív értéket mutatott (850 EUR / −2447 RON).

1. **Gyökér:** a `_dcRenderSheetHtml` (Decont lunar) záró egyenleg-kártyája a `totals.balance` (`earned − paid`, paid_at-alapú) EUR/RON értékét mutatta piros/zöld színnel → ugyanaz a badarság, amit a hivatalos lapon már kijavítottunk. A járandóság-tételeken nem látszott, melyik van elszámolva.
2. **Fix (`public/fleet-extra-v2.js` `_dcRenderSheetHtml`):** a nyers egyenleg-kártya helyett **💸 Ebből kifizetve** (slate) + **⚖️ Fennmaradó fizetendő** (kék, sosem negatív) blokk — pontosan a Decont oficiallal AZONOS forrásból (`totals.settled` / `totals.remaining`, allokáció-alapú). A járandóság-táblán az elszámolt tételek `✓ kifizetve` badge-et + halványzöld hátteret kapnak (`is_settled`). Ha a hó minden tétele elszámolt → „✓ kifizetve" záró sor a Fennmaradó blokkban.
3. **Kifizetés-történet** (`payments-only` mód) — tiszta kifizetés-főkönyv, egyenleg nélkül → érintetlen. **Csoportos bizonylat** (`_dcGroupPrintRender`) — egy konkrét csoportos kifizetés önmagában konzisztens snapshotja → érintetlen. Így mind a 4 dokumentum ugyanazt az elszámoltság-logikát tükrözi vagy szándékosan tiszta kifizetés-doksi.
4. **Nincs szerver-változás** — a `totals.settled`/`remaining`/`is_settled` már az előző körben elkészült; ez tisztán kliens-oldali, hogy a Decont lunar is ezekből dolgozzon. Cache-bust `?v=20260913allocall` (admin.html + manager.html). **1231 Jest zöld**, nincs regresszió.

---

## 2026-09-13 — Decont oficial: a HÓ TÉTELEINEK elszámoltsága (allokáció) — nem a fizetés dátuma; solo/részleges kifizetés FIFO a legrégebbi kifizetetlen tételre

**Kérés (Vallor Team S.R.L · Gondos Imre — Sofer):** a hivatalos elszámoló lapon a szeptemberben kifizetett AUGUSZTUSI járandóság ne szerepeljen. „A hivatalosnál az adott hónap járandóságaival dolgozunk csak, és figyelembe vesszük, hogy azokból a tételekből van-e kifizetve akár más időszakban… ha csak sima/részleges kifizetést teszek be, akkor is valahova számolja pl. a legrégebbi elmaradt járandóságokból."

1. **Gyökér:** a `getMonthlySettlementSheet` a kifizetéseket **`paid_at` (fizetés dátuma)** szerint húzta a hónapra → a szeptemberi lapra felkerült a 3437 RON (köztük a 2500 RON „Avans diurna – Contract 06/30.08.2026", ami AUGUSZTUSI járandóság kifizetése). Ebből lett a badarság: „Fennmaradó fizetendő 850 EUR / −2447 RON" egyszerre.
2. **Új elv — allokáció (`computeDriverAllocation`, `handlers/fleetCompliance.js`):** a hivatalos lap a **hó TÉTELEINEK elszámoltságát** mutatja, NEM a fizetés dátumát. Globális párosítás: (a) a **csoportos kifizetéshez** (`driver_payment_group_items`) kötött tétel → explicit KIFIZETVE; (b) a **solo/részleges** kifizetések RON-egyenértékben egy pool-t képeznek, amit a **legrégebbi kifizetetlen tételekre FIFO** osztunk. Csak `paid_at <= CURRENT_DATE` (ütemezett jövőbeli nem). Így a szeptemberben kifizetett augusztusi járandóság az **augusztusi tételre száll** (annak dátumára), és a szeptemberi lapot nem szennyezi.
3. **Válasz új mezői:** `totals.settled` (a hó tételeiből elszámolt EUR/RON + kombinált RON) + `totals.remaining` (a hó KIFIZETETLEN tételei — sosem negatív). A `paid`/`balance` (paid_at-alapú) VÁLTOZATLAN a Decont lunar + Kifizetés-történet lapokhoz. A tételes tábla soronként `is_settled`/`settled_ron` jelzést kap.
4. **Kliens (`_dcOfBuildSummaryHtml`):** a „💸 Már kifizetve" és „⚖️ Fennmaradó fizetendő" blokk mostantól a `totals.settled`/`remaining`-ből (allokáció), nem a nyers `earned − paid`-ből; a tételes táblán ✓ kifizetve badge az elszámolt tételeken. Az Alapbér + Napidíj a teljes havi deklaráción marad.
5. **i18n** — átfogalmazott `fe.stof.paidTitle`/`remainTitle` (RO: „…din drepturile lunii" / HU: „A hó tételeiből…") + új `fe.stof.itemPaid` (achitat/kifizetve). Cache-bust `?v=20260913alloc` (admin.html + manager.html). **Teszt:** +2 új eset (`settlement-sheet.test.js`) — FIFO a legrégebbi tételre + augusztusi fizetés nem szennyezi a szeptemberi lapot; **1231 Jest zöld** (1229 → 1231). A Decont lunar és a Kifizetés-történet lap érintetlen.

---

## 2026-09-13 — Decont oficial: a már kifizetett járandóság feltüntetése + levonása a hivatalos papíron

**Kérés (Vallor Team S.R.L / vallorteam23@gmail.com · Gondos Imre — Sofer · b144vlr@gmail.com):** „Nezd at a sofer elszamolasi nyomtatvanyokat nem vonja ki es nem tunteti fel a mar kifizetett jarandosagot a nyomtatvanyra."

1. **Gyökér:** a **Decont oficial** (Hivatalos elszámolás — `_dcOfBuildSummaryHtml`/`_dcRenderOfficialHtml` a `public/fleet-extra-v2.js`-ben) KIZÁRÓLAG a járandóság-tételek összegéből (`totals.earned`) számolt (Alapbér + Napidíj), és a kifizetéseket (`totals.paid`) teljesen figyelmen kívül hagyta — sem feltüntetve, sem levonva. A feltöltött szeptemberi Gondos Imre-lapon csak 850 EUR + 990 RON járandóság + 2699 RON alapbér + 523,85 EUR napidíj szerepelt, a már kifizetett tételek nélkül. (Az on-screen egyenleg-kártya és a **Decont lunar** viszont MÁR helyesen mutatta a kifizetve/hátralék bontást — csak a hivatalos papír maradt ki.)
2. **Fix (`_dcOfBuildSummaryHtml`):** a `getMonthlySettlementSheet` válasza már eddig is visszaadta a `totals.paid`-et — most a hivatalos összegzés két új blokkot kap: **💸 Már kifizetve** (slate-akcens; kifizetve EUR / RON + BNR-en kombinált RON) a járandóság-tételek ALATT, és **⚖️ Fennmaradó fizetendő** (kék akcens; járandóság − kifizetve pénznemenként + kombinált RON) a hivatalos összegzés UTÁN. A blokkok csak akkor jelennek meg, ha ténylegesen van kifizetés az időszakban. Az Alapbér + Napidíj sor a teljes havi jogszabályi deklaráció marad; a fennmaradó blokk a valóban átadandó hátralékot mutatja. Nyomtatásba + e-mailbe is bekerül (ugyanaz a HTML).
3. **i18n** — 6 új `fe.stof.*` kulcs (RO-alap + HU): `paidTitle`/`paidCombinedRon` + `remainTitle`/`remainEur`/`remainRon`/`remainCombinedRon`. Cache-bust `?v=20260913paid` (admin.html + manager.html — fleet-extra-v2.js + i18n.js). Tisztán kliens-oldali (nincs szerver-/séma-változás); **1229 Jest zöld**, nincs regresszió. A Decont lunar (📄), a csoportos bizonylat és az egyenleg-kártya érintetlen.

---

## 2026-09-11 — Admin/Manager: telefonos VISSZA-gomb appon belül navigál (PR #442)

**Kérés:** „alitsd be a telefon viszagombja ne kilepjen a webrol hanem ugorjon visza az azelotti részére ezt minden menu es minden pont tudja az admin manager oldalon" — a sofőr felületen már megvolt (`sof.backExitHint`, history.pushState-csapda); az admin/manager konzolra hiányzott.

1. **`console-shared.js` `activateTab(name)`** — a navigáció EGYETLEN belépési pontja (sidebar menü/almenü, Operatív központ gyorsgombok, Sürgős sor stb. mind ezen megy át). Minden váltás előtt a jelenlegi fület egy `_vsTabHistory` verembe teszi (`_vsBackSkipPush` őrzi, hogy a vissza-navigáció saját maga ne toljon újat).
2. **`_vsCloseTopModal()`** — a projekt összes `.modal-back` modálja generikusan bezárható: a statikus HTML-modálok (`userModal`/`vehicleModal`/`fuvEditModal`/…) a `.open` osztály eltávolításával, a dinamikusan body-hoz fűzöttek (pl. a post-livrare kártya `vsPdModalBack`) eltávolítással a DOM-ból; ismert modáloknál a tényleges close-függvényt hívja (event-listener/állapot-takarítás miatt).
3. **popstate-kezelő sorrend** (`initConsoleBackButton` IIFE, sofőr-mintát követve): (1) nyitott modal → bezárás; (2) mobil sidebar-drawer nyitva → bezárás; (3) van korábbi fül a veremben → vissza arra; (4) a legelső fülön: dupla-vissza (2 mp-en belül) kilép, egyébként jelez (`cs.backExitHint`) és a lapon marad.
4. Tisztán kliens-oldali, nincs séma-/szerver-változás. Cache-bust `?v=20260911c`. **1229 Jest zöld** (nincs regresszió).

## 2026-09-11 — Operatív központ: post-livrare lépés-sorozat kártya (PR #441)

**Kérés:** „surgosegi savba ne a fuvarhoz ugorjon hanem adot fuvarnak legyen egy kartyaja ahol a lepesek vannak egymas utan es mutassa melyik jon es szerkesztesi lehetoseggel. ha fuvarra lepsz is legyen meg a kartya" — a Sürgős sor 📋 post-livrare tételei (számla/posta/fizetés hátralék) eddig csak a fuvarlistát szűrték meg egy chippel (PR #440); most egy konkrét fuvar dokumentum-nyomkövetés kártyáját nyitják meg.

1. **`vsPostDeliveryOpen` (console-shared.js) lépés-sorozat fejléc** — új `_vsPdSteps(c)` helper 4 lépéssel (Fuvar lezárva → Számla kiállítva → Posta elküldve → Kifizetve; `done` a fuvar tényleges mezőiből: `invoice_no`/`postal_sent_at`/`payment_status_ext`), vizuális lánc kör-ikonokkal (✓ zöld / aktuális kék glow / hátralévő szürke) + „➡️ Következő lépés" sor a MEGLÉVŐ szerkeszthető form fölött (a form változatlan — a szerkesztési lehetőség már megvolt).
2. **Operatív központ (console-pages.js)** — új `opsOpenPostDeliveryQueue(chipKey)`: friss `comList` + `_ORDER_PD_FILTERS` predikátum → 1 találatnál egyenesen `vsPostDeliveryOpen(id)`, többnél egy kis választó-lista (`_opsPdPickerOpen`/`Close`, fuvar-szám+ügyfél+útvonal soronként). A 3 pd-riasztás sor (`urgent()` hívás) mostantól ezt hívja a régi `opsGoOrdersChip` (chip-szűrt lista-navigáció) helyett.
3. **Ugyanaz a kártya mindkét belépési pontról** — a Fuvarok kezelése lista ⋯ menü „📋 Post-livrare" gombja (változatlan `vsPostDeliveryOpen` hívás) és az Operatív központ Sürgős sora ugyanazt a komponenst nyitja meg, konzisztensen.
4. **i18n** — 6 új `cs.pd.step*`/`nextStep`/`allDone` + 3 új `ops.pdPick*` kulcs (RO-alap+HU). Cache-bust `?v=20260911b`. Tisztán kliens-oldali, nincs séma-/szerver-változás. **1229 Jest zöld** (nincs regresszió).

## 2026-09-10 — Sofőr-elszámolás: 10 szétszórt nyomtatás-gomb → EGY „📄 Nyomtatás / Dokumentum" belépő + wizard dokumentum-választóval, MINDEN dokumentum egységes hivatalos fejléccel, branch `claude/signature-seal-document-management-5orqva`

### Fejléces papír — minden dokumentum egységes fejléccel (follow-up)

**Kérés:** „az oszes dok. legyen fejlecezve".

**Diagnózis:** a 3 dokumentum-render (`_dcRenderSheetHtml` / `_dcRenderOfficialHtml` / `_dcGroupPrintRender`) mind fejléces volt, DE két inkonzisztencia:
- A **csoportos bizonylat** `c.reg_com`-ot használt a fejlécben — DE a szerver `earningPaymentGroupGet` SELECT-je NEM tartalmazta a `reg_com` oszlopot → mindig hiányzott a J-sorszám.
- A **Decont lunar** + **Decont oficial** fejlécén nem szerepelt Reg.Com. (a szerver sem küldte).
- A **csoportos bizonylat** fejlécéből viszont hiányzott az **email_contact** (a szerver küldte, csak nem jelenítettük meg).

**Fix — szerver:** `handlers/fleetCompliance.js` mindkét handler (`earningPaymentGroupGet` + `getMonthlySettlementSheet`) SQL-je bővítve `reg_com`-mal + a default company objektumba is bekerült a `reg_com: null` mező (best-effort try/catch, migráció-tolerancia).

**Fix — kliens:** mindhárom rendererben egységes hivatalos fejléc-meta sor `CUI · J · ☏ tel · ✉ email` (`fleet-extra-v2.js`). Group renderer megkapta az email-t, Sheet + Oficial renderek megkapták a Reg.Com.-ot. Minden szimbólum egységes (CUI szó nélkül csak érték, J prefixszel a bíróság-szerinti bejegyzés, ☏ + ✉ ikonokkal).

**Adresa** külön sorban marad mindenütt (a fejléc olvashatóbb így).

**Semmi új i18n** — a szimbólumok nyelv-függetlenek. Cache-bust változatlan `?v=20260910docpick` (ugyanaz a PR-en belüli follow-up).

**1138 Jest zöld** — nincs regresszió, a mock-ok nem ellenőrzik az oszlop-listát.

### Alap-kör — EGY „📄 Nyomtatás / Dokumentum" belépő (PR #436 első commit)

**Kérés:** „az elszamolasnal lassan 10gomb van nyomtatasra egysem egyertelmu mit csinal egyszerusitsd le tudjon mindent de ne legyen komplikalt peldaul nyomtatashoz lepve adja a lehetoseget mit nyomtasunk es hogyan stb". Az elszámolás UI 10 nyomtatás/dokumentum-belépőt tartalmazott szétszórtan, egyik sem egyértelmű.

### Előző állapot (inventár)

- Panel-fejléc: 📄 **Decont lunar** + 📑 **Decont oficial** (2 gomb)
- Egyenleg-akciósor: 💵 Részleges + ✅ Teljes + 🧾 **Kifizetés-történet** (3 gomb — a 🧾 dokumentum-belépő volt)
- Payment-lista minden group-fejlécén: 🖨️ Csoport-nyomtatás (per csoport)
- Decont lunar sheet-modal: 🖨️ Print + ✉️ E-mail (2 gomb)
- Decont oficial modal: 🖨️ Print + ✉️ E-mail (2 gomb)

### Új állapot — EGY belépő + wizard

**Panel-fejléc:** a 2 dokumentum-gomb HELYETT egyetlen kék **„📄 Nyomtatás / Dokumentum"** primary gomb → `dcOpenDocPicker()`.

**Egyenleg-akciósor tisztítva:** csak a kifizetés-műveletek maradnak (💵 Részleges + ✅ Teljes). A 🧾 gomb kikerült.

**Új picker-modal (`#dcDocPickerModal`)** — 4 nagy kártya színes akcenttel (kék/zöld/borostyán/lila):
1. 📄 **Decont lunar** (kék) — Tételes lap: járandóság + kifizetés + hátralék
2. 📑 **Decont oficial** (zöld) — Hivatalos papír: Salariu de bază + Diurna
3. 🧾 **Kifizetés-történet** (borostyán) — Csak kifizetés-lista, alapból rolling 12 hó
4. 💸 **Egy csoportos kifizetés** (lila) — Sub-picker: a sofőr legutóbbi csoportos bizonylatai listából (utolsó 2 év, max 60), kattintásra `dcGroupPrint(id)`

Kattintás után a MEGLÉVŐ render-motorok jönnek (`dcOpenSettlement`/`dcOpenOfficialSettlement`/`dcOpenPayHistory`/`dcGroupPrint`), ott a sheet-modal saját 🖨️ Print + ✉️ Email gombjaival dönt a felhasználó a KÜLDÉSMÓDRÓL. Semmi új render-logika — 3-lépéses fluxus: 1. Kattint a belépőre · 2. Kiválasztja MIT nyomtat · 3. Az előjövő sheet-modal 🖨️/✉️ gombjával küld.

**Payment-lista soronkénti 🖨️ MEGMARAD** kényelmi rövidítésként — közvetlen `dcGroupPrint` (a wizard 4. opciója ehhez a hosszabb út a keresésre).

### Új CSS (`public/style.css`)

`#dcDocPickerModal .dc-doc-*` blokk: nagy kártyás grid (46px ikon-oszlop + cím+leírás + jobb-nyíl), 4 akcent-szín (`dc-doc-acc-blue/green/amber/purple`), hover-emelés + akcens-keret, világos + sötét téma, mobil ≤720px 40px ikon + kompakt padding + a summary/nyíl elrejtve a group-picker sorokban.

### Új i18n (16 kulcs)

`fe.doc.openBtn/openTitle/title/subtitle/close/back/loading/err` + `fe.doc.lunarT/lunarD` + `fe.doc.oficialT/oficialD` + `fe.doc.historyT/historyD` + `fe.doc.groupT/groupD/groupSubtitle/groupEmpty` — RO-alap + HU.

### Új publikus API + cache-bust

`FleetExtra.dcOpenDocPicker/dcDocPickerClose/dcDocPickerGo/dcDocPickerPrintGroup` — a 4 új export. Cache-bust `?v=20260910bnrfb` → `?v=20260910docpick` (admin.html + manager.html — style.css + i18n.js + fleet-extra-v2.js).

### Teszt

**1138 Jest zöld** — tisztán kliens-oldali refaktor (belépő-átcsoportosítás + új picker-modal), nincs szerver-változás, nincs séma-változás, nincs regresszió. A meglévő rendering-motorok teljesen érintetlenek.

---

## 2026-09-10 — Sofőr-elszámolás: BNR-fallback-lánc (élő → cég-ráta → utolsó kifizetés) → cross-settlement akkor is fut, ha az élő BNR épp elérhetetlen + hivatalos papíron a járandóság-tételek RON-összesítése a BNR-en, branch `claude/signature-seal-document-management-5orqva`

**Kérés (képernyőképpel — Gondos Imre / Peto):** „lejben lett kifizetve euros tétel es nem vonta le bnr arfolyamon az euróból hanem inkabb minuszba tette a lejes kifizetest ezt javitsd ki mert le kell vonja ha egyszer kilett fizetve az euros tetel es a papira a tetelek oszesitesenel irja fel az euro oszeget lejben is bnr arfolyamon". A képernyőn: 500 EUR jár + 45 RON jár, 0 EUR + 937 RON fizetve → hátralék EUR 500 (piros), hátralék RON −892 (túlfizetés), „Mai BNR árfolyam: jelenleg nem elérhető" — a PR #433-ben bevezetett cross-settlement nem futott le, mert az élő BNR pillanatnyilag nem érkezett be, és nem volt fallback.

### Gyökérok

A PR #433 cross-settlement CSAK akkor futott, ha `bnrRate != null && bnrRate > 0` — a `_getEffectiveBnr` egyetlen forrása az élő BNR (`services/bnr.js`) volt. Ha az endpoint proxy/WAF/hálózat miatt épp nem válaszol, a `services/bnr.js` 7-napos last-known-good cache üres marad az adott folyamatban (minden Fly-instance saját memóriával indul) → a beszámítás nem fut → az UI-n a nyers érték jelenik meg úgy, mintha az operátor félrekönyvelte volna a kifizetést.

### Fix — `handlers/fleetCompliance.js` új `_getEffectiveBnr(cid)` fallback-lánc

Három szintű prioritás, cégre szűrt, paraméteres SQL:
1. **Élő BNR** — `fetchBnrEurRon()` (a services/bnr.js már eleve 7-napos last-known-good cache-t is használ).
2. **Cég-szintű beállítás** — `companies.eur_ron_rate` (a diszpécser állítja Beállítások → Cég & arculat pane-en; a statisztika is használja).
3. **Utolsó tényleges kifizetés BNR-je** — `driver_payments.bnr_rate` legfrissebb NEM-NULL értéke a cégen belül (audit-lánc: amint volt egyszer működő BNR-lekérés + tényleges kifizetés, a rendszer többé sosem esik szét).

A `getDriverBalance` és a `getMonthlySettlementSheet` mindketten ezt hívják. A válasz új `bnr_source` mezője: `'live'`, `'company'`, `'payments'` vagy `null` — a kliens a UI-n láthatóan jelzi, honnan jött a ráta.

**Peto-eset megoldása (a képernyőképből):** 500 EUR + 45 RON jár, 937 RON kifizetve, élő BNR blokk. Ha a cégnél `eur_ron_rate=5.05` be van állítva → cross-settlement fut: 892 RON túlfizetés / 5.05 = 176.63 EUR → 500 − 176.63 = **323.37 EUR hátralék, ~0 RON**. Cég-ráta hiányában az utolsó rögzített kifizetés BNR-je is helyes eredményt ad.

### UI — BNR-forrás jelzés

`public/fleet-extra-v2.js` `_dcBalanceCard` — a mai BNR sor mögé halvány chip kerül, ha a ráta NEM élő: `(setare firmă)` vagy `(ultima plată)`. A `1 EUR = X RON` érték változatlan színnel jelenik meg — a chip csak jelzi, hogy fallback-BNR-ből dolgozunk.

**`public/style.css`** — új `#decontBox .dc-bnr-src` szabály (halvány mustársárga chip, mindkét téma), 999px sarok, 11px font-weight:700.

### Hivatalos papír (Decont oficial) — járandóság-tételek RON-összesítése

**`_dcOfBuildSummaryHtml`** — a Salariu de bază + Diurna blokk FÖLÖTT új „📋 Sumar drepturi" doboz (zöld gradiens, 2px keret): Total drepturi (EUR) + `= Y RON` alá halvány BNR-egyenérték, Total drepturi (RON), és ha mindkét pénznemben van tétel → külön `Total combinat în RON (la curs BNR)` záró sor kiemelten. Csak akkor jelenik meg, ha van érdemi tétel-összeg (0-tól különböző). Nyomtatásba + e-mailbe is bekerül (a summary-blokk mindkettőn megjelenik).

### i18n + cache-bust

`public/i18n.js` — 6 új kulcs (RO-alap + HU): `fe.dc.bnrSrcCompany`/`bnrSrcPayments` + `fe.stof.itemsTotalsTitle`/`itemsTotalEur`/`itemsTotalRon`/`itemsCombinedRon`. Cache-bust `admin.html`/`manager.html`: `?v=20260910paygroup` → `?v=20260910bnrfb`.

### Teszt

`tests/integration/driver-earnings-payments.test.js` — a régi „BNR nem elérhető → nincs beszámítás" tesztet frissítettem a fallback-lánc üres állapotára (cég-ráta + utolsó kifizetés BNR-je mindkettő üres). +2 új eset: (a) élő BNR le, cég-ráta 5.05 → cross-settlement fut a `bnr_source='company'`-vel; (b) élő BNR + cég-ráta üres, DE utolsó kifizetés BNR-je 5.00 → cross-settlement fut a `bnr_source='payments'`-szel.
`tests/integration/settlement-sheet.test.js` — 3 test a `_getEffectiveBnr` új query-jével bővítve (`fetchBnrEurRon` `null` esetén a cég-ráta + utolsó kifizetés fallback lekérdezéseket mockolják üresre). **1138 Jest zöld** (1136 → 1138, +2 új).

---

## 2026-09-10 — Sofőr-elszámolás: csoportos kifizetés a payment-listán EGY sorban + kattintásra lenyíló részletek (tételek + fiz. módok), branch `claude/signature-seal-document-management-5orqva`

**Kérés:** „most egy olyant javits ha tobb tételt fizetünk ki a sofernek akkor a kifizeteseknel ne a teteleket mutasa hanem egy kizos kifizetest es arra rakatintva lenyiloan mutasa a teteleket". Eddig egy csoportos kifizetés (`earningPaymentGroupCreate` — pl. 1620 EUR utalás + 1900 EUR készpénz + 1000 RON készpénz = 3 `driver_payments` sor) 3 külön sorként jelent meg a payment-listán — a lista telivé vált, nehezen áttekinthető.

1. **Kliens (`public/fleet-extra-v2.js` `_dcPaymentListHtml` refaktor):** a payment-lista `group_id` szerint csoportosít. Csoport nélküli szóló kifizetés VÁLTOZATLAN egy-soros marad; csoportos kifizetés (`group_id != null`) MOSTANTÓL egy összevont csoport-fejlécsor: `dátum + #groupId + ×N badge` · **egyedi módszerek listája** (lila-indigó gradiens `dc-method-multi` pilulában) · **összeg-mix** EUR + RON dupla formátumban (pl. „1620 EUR · 1000 RON") · `▸ chevron`. Kattintásra becsukható, mellette a MEGLÉVŐ 🖨️ Csoport-nyomtatás gomb változatlan (`event.stopPropagation`-nel elválasztva a sor-kattintástól).
2. **Lenyíló részlet-panel** (`dc-pg-detail-row`) — lazy-load első nyitáskor (`gas('earningPaymentGroupGet', [{id}])`); a szerver már eleve visszaadja a `items`+`payments`+`group`+`driver`+`company` mezőket, nincs új szerver-handler. A panel 2 mini-tábla: **📥 Járandóság-tételek a csoportban** (dátum · kind-pirula · címke · qty×unit · összeg+valuta) + **💸 Fizetési módok** (dátum · method-pirula · összeg+valuta · BNR · RON-egyenérték · megjegyzés). A cache `body.dataset.loaded` — újranyitáskor nem tölt újra.
3. **Új `dcPgToggleRow(gid)` (`public/fleet-extra-v2.js`)** — csoport-sor kinyitás/becsukás + `.open` osztály (a chevron `▸ → ▾` transform-mel forog, kiemelt kék→lila gradiens háttér). Regisztrálva a `window.FleetExtra` publikus API-ban.
4. **CSS (`public/style.css` `#decontBox tr.dc-pg-row` + hozzátartozó blokk)** — csoport-sor kék→lila 5%-os alap-gradiens, hover 12%, nyitva 18% + 3px bal-akcens `inset box-shadow`; chevron rotate-transition; ×N counter chip; `dc-method-multi` pilula (`#6366f1 → #8b5cf6` gradiens, fehér); részlet-panel bal-3px kék keret + halvány `rgba(15,23,42,0.02)` bg + kompaktabb mini-tábla-fejléc. Világos + sötét téma; `@media 720px` alatt tömörítés.
5. **i18n** — 4 új kulcs (`fe.pg.clickToExpand`/`rowMethods`/`itemsInGroup`/`paysInGroup`, RO-alap + HU). Cache-bust `?v=20260910crossph` → `?v=20260910paygroup` (admin.html + manager.html — style.css + i18n.js + fleet-extra-v2.js).
6. **Nem érintett:** sor-szintű ✕ delete a szóló sorokon változatlan; csoport-elemek EGYENKÉNTI törlése az UI-ról szándékosan MEGSZŰNT (a csoport-nyomtatás lap újrahasznosítható a régi `earningPaymentGroupDelete`-tel a teljes csoport törlésére, ha kell). A `earningPaymentGroupGet` handler, a szerver-oldali validáció, a Decont oficial/lunar, a Kifizetés-történet (PR #433) mind érintetlen.
7. **Teszt** — **1136 Jest zöld** (nincs regresszió — tisztán kliens-oldali UI-változtatás, a szerver + handlerek + adat-alak érintetlen).

---

## 2026-09-10 — Sofőr-elszámolás: EUR-tartozás beszámítása RON-túlfizetésből (mai BNR) + 🧾 Kifizetés-történet nyomtatható hivatalos papírként, PR #433

**Kérés:** „a sofer elszamolasnal ha a sofernek euroba tartozunk es lejbe fizetjuk ki azt is vonja le a jarandosagbol az aznapi bnr árfolyamon + tudjak peldaul 1eves vagy szabad valasztasu kifizetest kinyomtatni csak ugy fejleces hivatalos papirkent". Konkrét Peto-eset a képernyőképéről: 510 EUR + 45 RON járandóság, 0 EUR + 937 RON kifizetve — a régi UI 510 EUR tartozást ÉS −892 RON túlfizetést mutatott (nem számította be egymással).

1. **Gyökér (cross-currency semantic bug):** a `getDriverBalance` (`handlers/fleetCompliance.js`) valuta-specifikusan vonta le a kifizetést a járandóságból: `bal_eur = earned.EUR − paid.EUR`; `bal_ron = earned.RON − paid.RON`. Ha az egyik valutában TÚLFIZETÉS, a másikban meg TARTOZÁS volt (közös eset RON-készpénzes kifizetéskor EUR-járandósággal), a felesleg NEM íródott le a másikra → a sofőrnek látszólag még sok EUR járt.
2. **Fix (`handlers/fleetCompliance.js`):** cross-currency settlement a mai BNR-en. Ha `bal_eur > 0 && bal_ron < 0` → RON-túlfizetést EUR-ra váltjuk (`applied = min(bal_eur, |bal_ron|/bnr)`); `bal_eur -= applied`, `bal_ron += applied*bnr`. Fordított irány ugyanígy. A `balance.eur`/`balance.ron` mostantól a **beszámolt (végső)** érték; új `balance.eur_raw`/`ron_raw` a beszámolás előtti nyers érték + `balance.cross_ron_to_eur`/`cross_eur_to_ron` audit-mezők (a UI ezt magyarázza el a sofőrnek). Peto-eset: 892 RON / 5.05 = 176.63 EUR levonás → maradt 333.37 EUR + 0 RON.
3. **Kliens (`public/fleet-extra-v2.js` `_dcBalanceCard`)** — a 6 csempés egyenleg-sáv alá új „🔁 Cross-valuta beszámítás" magyarázó sor, csak ha ténylegesen történt átváltás. Formátum: „RON-túlfizetés levonva EUR-jár.-ból — 892,00 RON → 176,63 EUR (BNR-en 1 EUR = 5,0500 RON; nyers: 510,00 EUR / -892,00 RON)". A meglévő payment-modal (`dcOpenPayment`) alapból a beszámolt egyenleget preloadolja → a „✅ Teljes kifizetés" gomb ezúttal a valóban fizetendő értéket ajánlja.
4. **Új: 🧾 Kifizetés-történet nyomtatás** — új gomb az egyenleg-akció-sávban a 💵/✅ mellett. `dcOpenPayHistory` a MEGLÉVŐ Decont lunar (📄) modalt nyitja új `_dcSheetMode = 'payments-only'` móddal, rolling 12M preset alapból. A `_dcRenderSheetHtml` payments-only módban skippeli a járandóság-táblát + egyenleg-blokkot, más badge-szöveget renderel (zöld gradiens „ISTORIC PLĂȚI" / „KIFIZETÉS-TÖRTÉNET"). Ugyanaz a hivatalos cég-fejléc (logó + adresa/CUI/tel + doc-badge) + sofőr-fejléc + kifizetés-tábla (dátum · módszer · összeg · BNR · RON-egyenérték) + kifizetve total + aláíró blokk (sofőr / cég + pecsét). Print/e-mail címzést a mód szerint állítja (`fe.ph.docTitle`/`fe.ph.emailSubject`). Nincs új szerver-handler — a meglévő `getMonthlySettlementSheet` amúgy is max 2 éves tartományt engedélyez.
5. **i18n** — 9 új kulcs (`fe.dc.crossTitle`/`crossRonToEur`/`crossEurToRon`/`crossAt`/`crossRaw` + `fe.ph.openBtn`/`openTitle`/`docTitle`/`emailSubject`, RO-alap + HU). Cache-bust `?v=20260910crossph` (admin.html + manager.html — i18n.js + fleet-extra-v2.js).
6. **Teszt** (`tests/integration/driver-earnings-payments.test.js`) — +3 új eset a `getDriverBalance` describe-jébe: (a) Peto-eset EUR-tartozás + RON-túlfizetés (500 → 333.37 EUR, 0 RON, cross_ron_to_eur=176.63); (b) fordított irány RON-tartozás + EUR-túlfizetés; (c) BNR-hiba → nincs beszámítás, raw = settled. **1136 Jest zöld** (1133 → 1136, +3 net). Nincs regresszió — a régi „EUR járandóság + részleges EUR kifizetés" eset változatlan (nincs cross-scenario).

---

## 2026-09-09 — FIX: aláírás/pecsét MINDEN OLDALRA ráégetés — rejtett item méret-mérés + csoport-szinkron húzás/átméretezés, branch `claude/multi-page-signature-fix`

**Kérés:** „most sem tudok egy pl. 2-5-10oldalas pdfet pecsetelni minden oldalon es letolteni utana" — az előző kör (PR #431) csak a UI-t + placement-et adta, de a valódi ráégetés nem működött a nem-aktuális oldalakon.

1. **Gyökér-bug (`buildSignedPdf`):** a nem-aktuális oldal item-jei `display:none`-nal rejtettek (a `renderSignPage` így vált oldal-nézetet), de a `buildSignedPdf` `offsetWidth`/`offsetHeight`-tel mért méretet — rejtett elemnél ez **0**, tehát a `pdf-lib` `drawImage`-be 0×0-s kép került → láthatatlan pecsét mind a 2-5-10 oldalon, csak az aktuális oldalon látszott.
2. **Fix (`buildSignedPdf`, `public/console-shared.js`):** a loop ELŐTT minden rejtett (`display:'none'`) item-et `visibility:hidden + display:block`-ra kapcsol (mérhető marad, de a képernyőn nem villan fel), majd a loop után helyreállítja. Kép-betöltés kivárása `Promise.all(img.onload)` mintával (a dataURL cache-elt sync eset gyakori, de a defenzív wait garantálja a helyes `offsetHeight`-et).
3. **UX-bug: a felhasználó csak az aktuális oldalt látja — a húzás/átméretezés eddig CSAK azt az item-et mozgatta, a többi oldal item-je maradt az alap `left:40 top:40 width:160`-on** → a nyomtatott PDF-en oldalanként más helyen jelent volna meg. Új **csoport-szinkron:** minden több-oldalas placement egyedi `groupId`-t oszt szét (`sg-<ts>-<rand>`), a `createDraggableItem` `moveDrag`/`doResize` most a `_getGroup()`-on át iterál és a csoport-testvéreket is szinkronban tartja. A ✕ delete az egész csoportot törli (a több-oldalas placement mint egység).
4. **`_placeOnSelectedPages`** — új: >1 oldal esetén `groupId`-t generál, 1 oldalnál `null` (backward compat). A visszatérés a scope-objektum (a hívó a `sel.pages.length`-t olvassa a toast-hoz).
5. **`createDraggableItem(dataUrl, type, pageNum?, groupId?)`** — új opcionális 4. paraméter; a régi 2 és 3-arg hívás változatlan (`groupId=null`). Visszatérés: a létrehozott item (a hívó gyűjtheti).
6. Cache-bust `?v=20260909sigmulti` → `?v=20260909sigfix` (admin.html + manager.html). **1133 Jest zöld** (tisztán frontend, nincs regresszió). Verifikáció: shim-harness az első 6 esetre zöld (aktuális/minden/tartomány/groupId/delete-cascade/érvénytelen); a `display:none` méréshez valós böngésző kell (a shim `style.cssText` parseolást nem támogat).

---

## 2026-09-09 — Aláírás/pecsét signModal: több oldalra egyszerre ráégetés (aktuális / minden / egyedi tartomány), branch `claude/multi-page-signature-stamp`

**Kérés:** „es egy kis javitas lehesen gyszerre tobb oldalra ra égetni ratenni alairast vagy pecsétet ez itt a fomenuben is es a fuvarok dokumentumaiban is". Az „Aláírás és pecsét" menü PDF-munkatere és a fuvarok dokumentumainak aláíró modalja (közös signModal) eddig csak az AKTUÁLIS oldalra tett aláírást/pecsétet — több oldalas PDF-nél oldalanként újra kellett elhelyezni.

1. **UI (`public/admin.html` + `manager.html` signModal)** — új „🗂️ Melyik oldal(ak)ra?" kártya a rajzolós/pecsét/mentett aláírás blokk után, a PDF-előnézet ELÉ. 3 radio: **Aktuális oldal** (alap) · **Minden oldal** · **Egyedi** (mellette input, alapból tiltva; a radio-választásra engedélyeződik + fókuszba ugrik). Az input pl. `1,3-5` — vesszős/pontosvesszős/whitespace-elválasztók + range-jelölés. Alul rövid magyarázó sor.
2. **`public/console-shared.js`** — új `_sgPagesToggle` (radio → range-input enabled/disabled) + `_sgPagesReset` (openSignModal-ban hívva) + `_getSelectedSignPages()` (parseolás, tartomány-validáció 1..signTotalPages, duplák eldobása, sorbaszedés) + `_placeOnSelectedPages(dataUrl, type)` közös helper. A 3 add-funkció (`addSignatureToPage`/`addStampToPage`/`addSavedSigToPage`) mostantól ezt hívja — 1..N oldalra egyben `createDraggableItem`-el tesz item-et. A toast többoldalas esetén jelzi az oldalszámot („(N oldal)").
3. **`createDraggableItem(dataUrl, type, pageNum?)` opcionális 3. paraméter** — a `pageNum` alapból `signCurrentPage` (backward compat), különben a megadott oldalra köti. Új: ha a KIVÁLASZTOTT oldal nem azonos a jelenleg renderelttel, az item alapból `display:none` (a `renderSignPage` amúgy is helyre teszi oldal-váltásnál, de így nincs 1 frame felvillanás).
4. **buildSignedPdf érintetlen** — a meglévő `for(const it of placedItems)` loop mindegyik item-et a saját `pageNum`-jára rajzolja `pdf-lib`-bel, így az admin/manager PDF-munkatér ÉS a fuvar-dokumentumok aláírás/pecsét ráégetése automatikusan több oldalra megy.
5. **i18n `public/i18n.js`** — 8 új kulcs (`sg.pagesTitle`/`pagesCurrent`/`pagesAll`/`pagesCustom`/`pagesPh`/`pagesHint` + `cs.sgPagesInvalid`/`cs.sgPagesUnit`), RO-alap + HU.
6. **Cache-bust** `?v=20260909sigws` → `?v=20260909sigmulti` (admin.html + manager.html — i18n.js + console-shared.js + admin.js/manager.js).
7. **Teszt** — tisztán frontend, nincs új szerver-oldali kód. A meglévő teljes suite **1133 Jest zöld** (nincs regresszió); a signModal DOM-változás a régi `documents.test.js` (`stampGet`/`stampSave` legacy 24/24) + `pdf-workspace.test.js` (szeparált mezők + workspace RPC-k, 27/27) érintetlen.

---

## 2026-09-09 — Aláírás és pecsét menü: közvetlen dokumentum-pecsételés/aláírás + aláírás és pecsét EGYIDŐBEN menthető, PR (branch: `claude/signature-seal-document-management-5orqva`)

**Kérés:** „az admin manager oldalon az alairas es pecsét menupontba kellene egy olyan hogy dokumentumokat tudjak direktbe pecsetelni,alairni ott helyben feltolteni es elkesziteni utana meg letolteni. ezeket a dokumentumokat elég 1napig tárolni utana torlodhetnek is. es egyszerre lehessen alairast is menteni es pecsetet is ne ugy mint most hogy vagy ez vagy az".

1. **Gyökér (aláírás vs. pecsét):** a régi `stamps` táblában egyetlen `base64_png` oszlop volt, ezért a `saveAdminSigDraw` (kanavász → PNG) és a `saveAdminSigFile` (feltöltött PNG) EGYMÁST FELÜLÍRTA — a user csak vagy-vagy tarthatta.
2. **Migráció `db/signature-stamp-workspace.sql`** (idempotens, auto-fut) — `stamps.signature_base64` + `stamps.stamp_base64` új oszlopok (a régi `base64_png` megmarad legacy kompatibilitásért: a sofőr menetlevél PDF ráégetés a `routes/soferApi.js` `/api/pdf-download`-ban abból dolgozik); egyszeri backfill: a meglévő `base64_png` átmásolódik a `stamp_base64`-ba (pecsétnek tekintjük, ez a régi ráégetési viselkedés). Új `pdf_workspace_docs` tábla (id/user_email/company_id/file_name/original_base64/signed_base64/file_size/created_at) a közvetlen munkatérhez, index `user_email + created_at` és `created_at` szerint.
3. **Új handlerek (`handlers/documents.js`):** `sigAssetsGet` (mind a szeparált aláírás + pecsét — legacy `base64_png` pecsét-fallbackkel a backfill előtti sorokra) és `sigAssetsSave({signature?, stamp?})` — hasOwnProperty alapú részleges update, csak a MEGADOTT mezőket írja; a pecsét mentése a legacy `base64_png`-t is szinkronban tartja, hogy a menetlevél PDF változatlan képet kapjon. Data URL 1.5 MB méret-korlát.
4. **Új handler-modul `handlers/pdfWorkspace.js`** (regisztrálva `routes/execute.js`) — 5 új RPC (Admin/Manager, cégre + user_email-re szűrt, cross-tenant védelem, audit): `pdfWorkspaceUpload` (max 15 MB, `application/pdf` mime-fehérlista, filename sanitizálás, `genDocId('WSP')`), `pdfWorkspaceList` (csak a saját user 24h ablakos sorai, max 100), `pdfWorkspaceGet(id, which)` (original|signed), `pdfWorkspaceSaveSigned(id, base64)` (aláírt verzió mentése), `pdfWorkspaceDelete(id)`. A Sofer szerep nem éri el.
5. **Új scheduler `services/scheduler.js` `startPdfWorkspaceCleanup`** — 6 óránként törli a >24h régebbi `pdf_workspace_docs` sorokat; migráció-hiány (`42P01`) → csendes skip; bind `server.js`.
6. **Admin/Manager `data-pane="signature"` átalakítás** (`public/admin.html` + `manager.html`): (a) rajzoló kártya alá aláírás-előnézet doboz (`#adminSigOnly`), gomb címke „Aláírás mentése" (nem „Mentés"); (b) a bélyegző-előnézet doboz átkerült a bélyegző kártya belsejébe (szimmetrikus); (c) új alsó kártya „📄 Dokumentum aláírása / pecsételése" — PDF-feltöltő + munkatér-lista táblázatban (fájlnév/méret/állapot/hátralévő idő 24h-ig/műveletek: ✍️ Aláírás/Pecsét · ⬇️ Eredeti/Aláírt · 🗑 Törlés).
7. **signModal bővítés** (`admin.html` + `manager.html` + `console-shared.js`): új „2b. Mentett aláírás" blokk a stamp mellett — a Beállításban rajzolt aláírás egy kattintással a PDF-re helyezhető (nem csak a modal-canvas inline rajz). Az `openSignModal` egy hívással (`sigAssetsGet`) tölti be MINDKÉT képet, `_signMode='order'|'workspace'` állapot, hogy a `burnAndSaveDoc` a megfelelő végpontra mentsen (`orderDocSaveSigned` vs. `pdfWorkspaceSaveSigned`). Új `openPdfWorkspaceSign(id)` — a signModal-t újrahasználva a workspace-dokumentumon dolgozik (a PDF-tartalmat közvetlenül a `pdfWorkspaceGet`-ből tölti, nem az order-doc útról).
8. **Kliens-oldali új közös függvények** (`console-shared.js`): `addSavedSigToPage`, `pdfWsUpload/pdfWsDownload/pdfWsDelete/loadPdfWorkspaceList/openPdfWorkspaceSign`. A `saveAdminSigDraw`/`saveAdminSigFile` átállítva `sigAssetsSave`-re (a régi `stampSave` legacy — a menetlevél PDF ráégetéséhez marad meg). `loadAdminSigPreview` mindkét dobozt frissíti.
9. **`admin.js` + `manager.js`** — `loadTab('signature')` mostantól hívja a `loadPdfWorkspaceList`-et is (init).
10. **i18n** — 22 új kulcs (`sig.saveSig`/`sig.noSig`/`sig.ws*` + `sg.step2b`/`sg.noSavedSig`/`sg.addSavedSig` + `cs.pickPngFirst`/`pickPdfFirst`/`pdfOnly`/`fileTooLarge`/`uploaded`/`deleted`/`loading`/`noSavedSig`), RO-alap+HU. Cache-bust `?v=20260908pgletter → ?v=20260909sigws` (admin/manager html — i18n.js + console-shared.js + admin.js + manager.js).
11. **Teszt** — új `tests/integration/pdf-workspace.test.js` (+27 eset: `sigAssetsGet`/`sigAssetsSave` szeparált mezők + legacy fallback + EGYIDEJŰ mentés + méret-korlát; `pdfWorkspaceUpload/List/Get/SaveSigned/Delete` szerep-kapu + cross-tenant WHERE + 24h ablak + PDF mime + méret-korlát + nyers b64 → data URL). **1160 Jest zöld** (1133 → 1160), a régi `documents.test.js` legacy stamp-tesztek változatlanul zöldek.

---

## 2026-09-09 — Sofőr-elszámolás csoportos kifizetés: fejléces papír + X-elhető cég-pecsét + per-payment kifizetési dátum + ütemezett kifizetés email-emlékeztetővel, PR #427

**Kérés:** „csinald meg es x-elheto legyen a ceges bélyegző + a tetelek kifizetesekor ne egyseges kifizetesi ido legyen hanem minden uj tetelnek legyen kifizetesi datuma hozzáadása … amig a beirt datumot nem eri el az idő addig ne mutassa kifizetettnek … amint arra a datumra kerulunk … kuldjon az adminnak egy emailt … hogy ma esedekes a kifizetese x osszegnek es x személynek". Három összefüggő új képesség a csoportos kifizetés (PR #423) papírján:

### (A) Fejléces lap + X-elhető cég-pecsét
- **`_dcGroupPrintRender`** teljesen újraírva a Decont oficial (PR #405) hivatalos fejléc-mintájára: BAL cég-logó (max 88×80) · KÖZÉP cégnév nagyban + CUI/Reg.Com./adresa/telefon · JOBB kék gradiens badge (`Confirmare de plată grupată` + `#N` + dátum). Alatta 2px sötét elválasztó vonal.
- Aláíró blokkban a cég-oldalon a **pecsét ráégetve** (max 68×120px, 0.85 opacity) a signature-line FÖLÖTT — a `company_branding.stamp_base64` data-URI-ból, ha van feltöltve.
- **X-elhető cég-pecsét**: új `dcPgToggleStamp` (localStorage `vs_dc_pg_print_stamp`, alapból ON) — a nyomtatásból/PDF-ből egy kattintással kihagyható, ha a lapot kézzel bepecsételik utólag.
- **`earningPaymentGroupGet`** válasz bővítve `company` mezővel (`nev/cui/reg_com/adresa/telefon/logo_data_uri/stamp_data_uri`). Best-effort try/catch — hiányos migráció esetén `null`, a nyomtatás akkor is működik.

### (B) Per-payment kifizetési dátum + jövőbeli = ÜTEMEZETT
- **Új migráció `db/driver-payment-due-email.sql`** (idempotens): `driver_payments.due_email_sent BOOLEAN DEFAULT FALSE` — a múltbeli/mai sorok backfill-jével TRUE-ra (nincs visszamenőleges e-mail-spam) + partial index a `WHERE due_email_sent=FALSE` seprésre.
- `driver_payments.paid_at` (DATE) mostantól **kettős szerep**: múltbeli/mai = **tényleges** fizetés (a balance-ba számít), jövőbeli = **ÜTEMEZETT** (a balance-ba NEM számít, esedékesség napján e-mail megy). **NINCS séma-változás**, csak szemantikai bővítés + a boolean flag.
- **`earningPaymentGroupCreate`** — payment payload új opcionális `paid_at` mező (per-fizetési-mód), a `group.paid_at`-ra fallback; INSERT külön try/catch a `due_email_sent` oszlopra (migráció-hiánynál csendes fallback INSERT nélküle).
- **`earningPaymentGroupGet`** — payment SELECT bővítve `(paid_at > CURRENT_DATE) AS is_scheduled` + valuta-összegek külön `paid`/`scheduled` bucketba (UI + nyomtatás mindkettőt mutatja).
- **`getDriverBalance`** — a payment-összeg `AND paid_at <= CURRENT_DATE` szűrővel csak a tényleges kifizetést számolja a balance-ba; új külön query a scheduled-összegre → új `scheduled: {eur, ron, count}` válaszmező (informatív, UI-n mutatható).
- **`paymentList`** SELECT új `(paid_at > CURRENT_DATE) AS is_scheduled` oszlop — a fizetési naplón is látszik az ütemezett tétel.
- **UI** (`_dcPgPayRow` + `dcPgSubmit`): minden fizetési sorban új `<input class="dc-pg-paidat" type="date">` (mai default, `YYYY-MM-DD` validáció); a payload küldi a per-sor `paid_at`-et.
- **Print-lap** új „Data plății" oszlop a fizetési táblán + `.sched` sáv-jelölő minden jövőbeli soron „ÜTEMEZETT" badge-dzsel + külön `Σ Programate` sor a szumma alatt.

### (C) Automatikus e-mail az esedékesség napján
- Új **`services/scheduler.js` `startPaymentDueScheduler`**: 30 percenként (első futás +60 s) sepri a `driver_payments`-t: `paid_at::date = CURRENT_DATE AND due_email_sent = FALSE AND created_at::date < paid_at::date` (csak ELŐRE-ütemezett sor kap emlékeztetőt, nem az azonnali fizetés).
- Sofőrönként+cégenként csoportosított HTML-táblázatos e-mail megy a cég Admin/Manager felhasználóinak (`sendClientEmail` — KÖZÖS VallorSoft feladó, ugyanaz mint a szerviz-esedékesség scheduler). Táblázat: sofőr · összeg · fizetési mód · megjegyzés · csoport #N.
- Sikeres küldés után `UPDATE driver_payments SET due_email_sent=TRUE` (idempotencia — sosem küld duplán).
- Best-effort try/catch — migráció-hiány esetén csendes no-op, a rendszer többi része nem törik. `server.js`-be bekötve a többi scheduler közé.

### Teszt + i18n + cache-bust
- 14 új `fe.pg.*` i18n kulcs (RO-alap + HU): `groupDate`, `payDate`, `paidAtTitle`, `scheduled`, `scheduledFor`, `scheduledSum`, `paidNow`, `printFooter`, `withStamp`, `stampOn`, `stampOff`, `emailDueSubject`.
- `getDriverBalance` teszt kiegészítve az új scheduled-query mockjával. **1105 Jest zöld** (nincs regresszió).
- Cache-bust `?v=20260908pgfix` → `?v=20260908pgletter` (admin.html + manager.html — style.css + i18n.js + fleet-extra-v2.js).

**Nem érintett:** a `paymentCreate` szoló út (sor-szintű 💰) + Decont oficial + az azonnali (mai) fizetések logikája változatlan; multi-tenant `company_id`-szűrés, paraméteres SQL, cross-tenant védelem, audit-napló, RO-alap+HU i18n mind betartva.

---

## 2026-09-08 — Sofőr-elszámolás csoportos kifizetés: nyomtatás i18n-kulcsok javítása + kifizetett tétel eltűnik a járandóság-listáról, PR #425

**Kérés** (a `Csoportos_kifizet_s_visszaigazol_sa___Gondos_Imre.PDF` alapján): „rendben most nezd meg van par ertelmetlen szó ezt javitsd ki + a jarandosagokbol elkell tunjon az a tetel amelyik ki lett fizetve".

**Két hiba a PR #423 után:**

1. **Nyers i18n-kulcs-nevek a nyomtatott lapon** — a fejléceken `fe.pg.selectedItems (3)` és `fe.pg.paymentsTitle (2)` volt látható a szöveg helyett. Gyökér: a PR #423-ban létrehozott kulcsok neve NEM egyezett a JS-ben hívott névvel (a `fleet-extra-v2.js` `selectedItems`/`paymentsTitle`/`addPayment` néven kéri, az i18n-ben `itemsHead`/`paysHead`/`addPay` volt) → a `t()` a nem-létező kulcshoz magát a kulcs-nevet adta fallback-ként. **`public/i18n.js`** 10 kulcs átnevezve a JS-ben ténylegesen használt névre + új `fe.pg.bnrTitle` (BNR blokk); nem-használt variánsok (`selBar`, `selBarClear`, `removePay`) törölve. Verifikáció: `grep -oE "'fe\.pg\.[a-zA-Z]+'"` a JS-ben vs. i18n-ben → 0 lóg, 0 unused.

2. **A kifizetett earning eltűnik a járandóság-listáról** — a `handlers/fleetCompliance.js` `earningList` mostantól kihagyja azokat az earning-eket, amelyek `driver_payment_group_items`-be kerültek (`AND id NOT IN (SELECT earning_id FROM driver_payment_group_items)`). A csoport a payment-listán marad és a 🖨️ gombbal visszanyomtatható → nem vész el az adat, csak a járandóság-lista tisztul. **Migráció-tolerancia**: `information_schema.tables` létezés-check → hiányzó tábla (nem futott migráció) → csendes fallback, a lista mint eddig, minden earning-tel.

**Teszt** (`tests/integration/driver-earnings-payments.test.js`): +1 új eset (migráció-hiány → nincs NOT IN); a meglévő `earningList` test frissítve a 2-lépéses query-lánchoz (schema-check + fő SELECT + NOT IN kizárás verifikációja). **1105 Jest zöld** (1104 → 1105, +1 net).

**Cache-bust**: `admin.html` + `manager.html` `?v=20260908paygroup` → `?v=20260908pgfix` (style.css + i18n.js + fleet-extra-v2.js).

**Nem érintett:** a csoportos kifizetés core funkciója (tranzakció, BNR auto-fetch, cross-tenant védelem, Get/List/Delete RPC-k, print-lap adat-forrás), az `earningPaymentGroupGet` a `driver_payment_group_items`-en keresztül olvassa a csoport tételeit (a NOT IN csak a *lista*-nézetet szűri, nem a csoport-belsőt), a Decont oficial + sor-szintű 💰 kifizetés + `paymentCreate` szoló út.

---

## 2026-09-08 — Sofőr-elszámolás: multi-select csoportos kifizetés (vegyes EUR/RON tételek + több fiz. mód + nyomtatás), PR #423

**Kérés:** „szuksegem van egy olyanra hogy kijelolom melyik teteleket szeretnem fizetni (akar euros es lejes teteleket egyhelyen) es a vegen a kifizeteshez lehessen berakni hogy euroba vagy lejben volt fizetve es az oszeget de lehessen ugy ha peldaul van 5tetel euro osszesen 1800euro plusz 2 tetel ron oszesen 1000lej akkor kijeloles utan lehessen beirni peldaul 1620 utalassal … es euroban +hozaadas ujabb kifizetesi eszkoz 1900 keszpenz … es lejben igy osszese csoportositja a tételeket (pont ugy mint a hivatalos elszamolo lap nyomtatasnal) es nyomtathato is legyen az adott kifizetes nyomtatasnal mutassa a teteleket + a kifizetes módját pl. x oszeg euroban utalva es y osszeg lejben készpénzben"

**DB (`db/driver-payment-groups.sql` — ÚJ, idempotens):**
- `driver_payment_groups` (cégenkénti csoport, `email_sofer`+`paid_at`+`note`+`created_by`).
- `driver_payment_group_items` (`UNIQUE (earning_id)` — egy earning egyszerre EGY csoportban).
- `driver_payments.group_id` opcionális FK (`ON DELETE SET NULL`).

**Backend (`handlers/fleetCompliance.js` — 4 új RPC):** mind Admin/Manager, `company_id`-szűrt, paraméteres SQL, cross-tenant védelem az INSERT ELŐTT (sofőr + minden earning tulajdon-ellenőrzés), audit.
1. **`earningPaymentGroupCreate`** — tranzakcióban (`BEGIN`/`COMMIT`/`ROLLBACK`); `payment.method` fehérlista (`cash`/`bank`/`card`/`other`); BNR auto-fetch ha nincs `bnr_rate` a payment sorban (`fetchBnrEurRon` — 1× cache-elve, nem hívja meg minden sorra); `amount_ron` szerver-oldal (`EUR × BNR`, `RON` = amount); max 100 earning + 10 payment sor; migráció-hiány → diagnosztikus üzenet (mint PR #419); UNIQUE conflict → „deja incluse intr-un alt grup".
2. **`earningPaymentGroupGet`** — driver-`nume` + items (earning-mezőkkel) + payments + `earnings_by_currency`/`payments_by_currency` összegzések.
3. **`earningPaymentGroupList`** — opcionális email/from/to szűrő + `earnings_count`/`payments_count` sub-select-ek; best-effort try/catch (migráció-hiánynál üres).
4. **`earningPaymentGroupDelete`** — payments + group törlése (CASCADE a group_items-en; earnings megmaradnak, csak kikerülnek a csoportból).

A `paymentList` SELECT bővítve `(to_jsonb(driver_payments) ->> 'group_id')::int AS group_id` mintával — migráció-tolerancia.

**Frontend (`public/fleet-extra-v2.js`):**
1. **Multi-select ⭐:** új `_dcSelectedEarnings` állapot (map earning_id → {amount, currency, kind, label, date, qty, unit}); checkbox oszlop a járandóság-listán (select-all a fejlécen `dcSelToggleAll`); kijelölt sor `.dc-row-selected` kék akcens-csík.
2. **Sticky sáv** (`#dcSelBar`, kék→lila gradient, fixed bottom): „N tétel kijelölve · X EUR / Y RON · [Kijelölés törlése] [💵 Kijelölés kifizetése]" — csak akkor jelenik meg, ha van kijelölt.
3. **`#dcPgModal` csoportos kifizetés modal:** fejléc (dátum + megjegyzés), kijelölt tételek táblázat valuta-összegzésekkel; rács-alapú payment-sor (method-select + amount + currency + BNR + note + törlés); `➕ Új fizetési mód` (min 1); élő egyenleg-blokk (Fizetendő EUR/RON + Fizetve EUR/RON + kombinált RON diff-színnel — zöld ha OK, borostyán ha eltér). BNR pre-fill `_dcOfLastManualBnr()`-ből (a Decont oficial-lal osztott last-manual localStorage — PR #421).
4. **Nyomtatás:** sikeres mentés után 🖨️ prompt → új ablakos szám-lap (`_dcGroupPrintRender`): fejléc-badge + sofőr név/email + `#N` csoport-szám + tételek táblázat + fizetési módok táblázat method-pirulával/BNR/amount_ron/note + aláíró blokk sofőr + cég oldalon. Inline CSS, `window.print()` automatikusan.
5. **A meglévő payment-listán** soronkénti 🖨️ gomb + `#N` badge, ha a payment egy csoport része (`group_id` alapján).
6. FleetExtra namespace 10 új export: `dcSelToggle`, `dcSelToggleAll`, `dcSelClear`, `dcOpenGroupPay`, `dcPgClose`, `dcPgAddRow`, `dcPgRemoveRow`, `dcPgRecalc`, `dcPgSubmit`, `dcGroupPrint`.

**CSS (`public/style.css`):** `#dcSelBar` sticky gradient sáv (min-height 40, uniform gombok, mobil ≤720px teljes-szélesség), `.dc-row-selected` kék akcens-csík, `#dcPgModal` (max-width 780px), `.dc-pg-payrow` grid-template `1.2fr 1fr 0.7fr 1fr 1.4fr auto`, `.dc-pg-balance` gradient blokk (`.dc-pg-diff-ok` zöld / `.dc-pg-diff-warn` borostyán), `.dc-pg-badge` kék chip, `.dc-print-btn`. Világos + sötét téma külön.

**i18n (`public/i18n.js`):** +23 új `fe.pg.*` kulcs (RO-alap + HU): sticky-sáv (`selBar`, `selBarClear`, `selBarPay`, `selNone`), modal (`title`, `itemsHead`, `paysHead`, `addPay`, `removePay`, `needOnePay`, `toPay`, `paid`, `combinedRon`, `saveBtn`, `notePh`, `saved`, `printPrompt`, `printBtn`, `partOfGroup`), nyomtatás (`printTitle`, `groupNr`, `equivRon`, `signDriver`, `signCompany`).

**Cache-bust:** `?v=20260906paybnr` → `?v=20260908paygroup` (admin.html + manager.html: style.css + i18n.js + fleet-extra-v2.js).

**Teszt:** új `tests/integration/payment-groups.test.js` — **15 új eset**: szerep-kapu (Sofer denied); validáció (üres email, üres earning_ids, üres payments, érvénytelen összeg); cross-tenant (idegen cég sofőre / earning); sikeres tranzakció (2 earning + 2 payment EUR + RON, BNR auto-fetch, `amount_ron` helyes: 1620×5.20=8424); migráció-hiány → ROLLBACK + diagnosztikus üzenet; conflict (earning már másik csoportban); Get/Delete szerep-kapu + ID validáció.

**1104 Jest zöld** (1089 → 1104, +15). Nincs regresszió: a `paymentCreate` szoló út érintetlen (a régi Részleges/Teljes kifizetés-modal + a sor-szintű 💰 kifizetés + Decont oficial lap mind változatlan).

**Deploy után él automatikusan** (Fly.io main-merge → `db/*.sql` induláskor auto-fut, `schema_migrations` könyveléssel).

---

## 2026-09-06 — Sofőr-elszámolás: kifizetéshez kézzel is beírható BNR-árfolyam (auto-fallback esetén), PR #421

**Kérés:** „kifizeteseknel a bnr arfolyamot nem irja ki legyen lehetoseg kezzel bnr arfolyamot írni kifizeteseknel ha nem tudja automatikusan a rendszer".

**Fix (`public/fleet-extra-v2.js` `dcOpenPayment`):**
1. A régi read-only BNR-blokk átírva editable inputra (`#dcPayBnr`, `type=number`, `step=0.0001`, prefix „1 EUR =" + suffix „RON", 110px right-aligned).
2. **Prioritás sorrend:** szerver-BNR → közös last-manual localStorage-érték (`vs_dc_of_bnr_manual`, Decont oficial-lal osztva) → üres. Mustársárga warn pirula jelzi, ha (a) fallback-ből tölt vagy (b) egyáltalán nincs érték.
3. Új `_dcPayBnrValue()` + `dcPayBnrChange()` helper → `dcPayRecalc` mostantól a kézi értéket preferálja (`bnr = _dcPayBnrValue() ?? _dcBnr`); a preview élőben újraszámol.
4. **`dcPaySubmit`** — új `bnr_rate_override` mező a payload-ban (a szerver-oldali `paymentCreate` már korábban elfogadta). Sikeres mentés után perzisztálás `_dcOfSaveManualBnr()`-rel — a következő nyitáskor előre kitöltve.

**CSS (`public/style.css`):** `#dcPayModal .dc-pay-bnr` átalakítva single-row flex → column layout (`.dc-pay-bnr-row` + `.dc-pay-bnr-input`), új `.dc-pay-bnr-warn` mustársárga pirula (világos + sötét téma), `.dc-pay-bnr-hint` magyarázó szöveg. Kompatibilis a meglévő `#dcPayPreview` élő előnézettel.

**i18n:** 2 új kulcs — `fe.pm.bnrHint` („Poți edita cursul manual dacă BNR nu este disponibil sau vrei alt curs pentru această plată." / „A BNR-t kézzel is átírhatod, ha nem elérhető vagy más árfolyamot szeretnél ehhez a kifizetéshez."), `fe.pm.bnrLastManual` („Ultima valoare introdusă manual" / „Utolsó kézi érték").

**Cache-bust:** `admin.html` + `manager.html` — `style.css`/`i18n.js`/`fleet-extra-v2.js` `?v=20260906paybnr`.

Nincs séma-változás, nincs új handler; a szerver már korábban elfogadta a `bnr_rate_override`-et. **1089 Jest zöld** (nincs regresszió).

## 2026-09-04 — Sofőr-elszámolás: migráció-tolerancia + diagnosztikus hibaüzenetek (payment/earning/base_salary), PR #419

**Kérés:** „most amig ezt tesztelem addig nezd át es javitsd ki a sofer elszamolast a vallorsoftba mert nem lehet kifizetest berakni elmenteni".

**Gyökér:** a Sofőr-elszámolás (decont) `paymentCreate`, `earningCreate` és `setDriverBaseSalary` handlerei egyetlen `try/catch` blokkal értek véget → hiányzó tábla/oszlop (nem futott migráció) esetén a felhasználó generikus **„Eroare de server"**-t kapott, és nem lehetett kifizetést/járandóságot/alapbért menteni. Ez pontosan az a mintázat, ami a PR #418 (`vehicles.active` → `activ`) hibáját okozta — a felhasználó számára ugyanaz a tünet.

**Fix (`handlers/fleetCompliance.js`):**
1. **`paymentCreate`** — az INSERT külön `try/catch`: hiányzó `driver_payments` tábla/oszlop → „Tabela driver_payments lipsește — reporneste serverul pentru a rula migrațiile." Egyéb DB-hiba: „Eroare la salvarea plății." (nem generikus „Eroare de server").
2. **`earningCreate`** — ugyanez a mintázat a `driver_earnings`-re.
3. **`setDriverBaseSalary`** — (a) előbb sofőr-tulaj-ellenőrzés (mint `getDriverBaseSalary`-nél már régóta), (b) az UPDATE külön `try/catch`: hiányzó `users.net_base_salary_ron` oszlop → egyértelmű üzenet.

**Symmetria** — a `getDriverBaseSalary` már eleve migráció-toleráns volt; a set-oldal is az lett.

**Teszt** (`tests/integration/driver-earnings-payments.test.js` +5 új eset): tábla/oszlop hiány → egyértelmű üzenet mindhárom handleren; `setDriverBaseSalary` idegen sofőr → `nu a fost gasit` az UPDATE ELŐTT; sikeres alapbér-mentés regresszió-őr. **1089 Jest zöld** (1084 → 1089).

Nincs séma-változás, nincs kliens-változás, nincs új handler.

## 2026-09-04 — FIX: Költség-kalkulátor „Vallorsoft-fuvar" mód „Eroare de server" — `vehicles.active` → `activ` (RO oszlopnév)

**Gyökér:** a Költség-kalkulátor `🧮 Kalkuláció` oldalán „Vallorsoft-fuvar" módra váltás + fuvar-választás → `Eroare de server`, a UI-n nem töltődött be az előtöltés (km/napok/vontató/sofőr/BNR/útdíj/freight-bevétel). A `handlers/costCalculator.js` `vcalcPrefillFromOrder` az aktív vontatók számlálásához a NEM létező `vehicles.active` oszlopot használta — a valós oszlopnév **`activ`** (RO, `schema.sql:14`). Postgres → `column "active" does not exist` → catch → generikus szerver-hiba a klienshez.

**Fix (`handlers/costCalculator.js`):**
1. **`SELECT ... FROM vehicles WHERE ... active=true`** → **`... WHERE ... tip='Vontato' AND COALESCE(activ, true) = true`**. Az `activ` a valós oszlop; `tip='Vontato'` szűrő pontosít (a cég-költség csak vontatókra oszlik szét).
2. **Defenzív try/catch** az active-trucks SELECT körül — még ha egy idegen sémán `activ` sem létezne (történelmi DB), akkor is `activeTrucks = 1` fallback, nem hasal el a teljes prefill. `console.warn` a szervernaplóba.
3. **`orders.toll_cost` opcionális oszlop** (a `db/order-toll.sql` migráció után jött be) — a SELECT `to_jsonb(o) ->> 'toll_cost'` mintával olvassuk, így hiányzó oszlop → NULL nem exception. A többi mező (id/client/ref/loc_*/data_*/pret/km/email_sofer/rendszam_*) mind a `schema.sql` alap-mezője.

**Teszt** — új `tests/integration/vcalc-prefill.test.js` (+4 mock-eset): (a) sikeres prefill 3 aktív vontatóval, a SELECT `activ`-ot használ nem `active`-ot; (b) active-trucks SELECT dob → fallback 1 (prefill NEM hasal el); (c) ismeretlen order → „Cursă necunoscută"; (d) Sofer szerep → tiltva. **1084 Jest zöld** (1080 → 1084). Nincs séma-változás, nincs új handler, nincs kliens-változás — tisztán szerver-oldali javítás.

## 2026-09-04 — Költség-kalkulátor: ➕ „Új tétel" gomb közvetlenül minden jármű + sofőr blokk fejlécén (előre-kiválasztott entitás)

**Kérés:** „lehessen hozaadni az autokhoz,szemelyekhez,ceghez a kiadásokat es szerkeszteni" — a CRUD már működött (top-fej „+ Új költség-tétel" gomb + modal jármű-választóval), DE a UX nem volt intuitív: az admin nem látta közvetlenül a jármű/sofőr kártyáján, hogyan adjon hozzá tételt EHHEZ a járműhöz — végig kellett görgetnie a felső gombig és ott kiválasztani a járművet a dropdownból.

**Megoldás — `public/cost-calculator.js`:**
1. **`renderVehicleCosts`** — minden jármű-blokk fejlécébe (a 🎯 seed gomb MELLÉ) új **➕ „Új tétel"** kék `primary` kis gomb (`data-vci-add-veh="<id>"`). Kattintásra: `openVciModal(null, refs, vehicleId)` → a modal jármű-`<select>`-je AZONNAL az aktuális járműre áll, a többi mező üresen. A **felső** `#vciAdd` gomb megmarad (visszafelé kompatibilis, üres-lista védőháló).
2. **`renderDriverCosts`** — ugyanez a mintát: sofőr-blokk fejlécén ➕ „Új tétel" (`data-dci-add-drv="<id>"`) → `openDciModal(null, refs, driverId)` sofőr-előválasztással.
3. **`openVciModal(it, refs, preselectVehicleId)`** — új opcionális 3. paraméter. `selectedVehId = it ? it.vehicle_id : (preselectVehicleId || firstVehicleId)`. A `<select>` `option`-jai `selectedVehId === v.id` alapján kapják a `selected` attribútumot. A meglévő edit-út (id-vel hívva) érintetlen.
4. **`openDciModal(it, refs, preselectDriverId)`** — analóg minta a sofőr-modalra.
5. **Cég-oldal** (`renderCompanyCosts`) érintetlen: egy cég van csak, a felső „+ Új cég-költség" mellett a 🎯 seed gomb — nem kell per-entitás add-gomb.

**i18n `public/i18n.js`** +3 új kulcs (RO-alap + HU): `vcalc.f.newItem` (`Element nou` / `Új tétel`), `vcalc.vehCosts.addForThis`, `vcalc.drvCosts.addForThis` (tooltip a gombhoz). Cache-bust `?v=20260904seed` → `?v=20260904addbtn` (admin.html + manager.html: i18n.js + cost-calculator.js). **1080 Jest zöld** (nincs regresszió), nincs séma-változás, nincs új szerver-handler — a meglévő `vcalcVehicleCostSave` / `vcalcDriverCostSave` / delete RPC-ket használjuk változatlan payload-formátummal.

## 2026-09-04 — Költség-kalkulátor: 🎯 Alapértelmezett Valorcalc-tételek betöltő gombok (jármű + sofőr + cég)

**Kérés:** „nem lehet kiadasokat soferekhez irni sem autokhoz sem cegekhez a jelenlegi kiadasokat amikkel dolgozik a vallorcalc vedd at tedd be" — a Vallorcalc-ban használt alapértelmezett költség-tétel-készletek (Truck: gumi/szerviz/RCA/CASCO/fékbetét/féktárcsa/lízing/karbantartás/váratlan · Trailer: gumi/RCA/CASCO/fékbetét/féktárcsa/lízing · Driver: fizetés/napidíj/adók) beolvasztva a Vallorsoft költség-kalkulátorba EGY GOMBBAL betölthetőként.

**Változások:**
1. **`handlers/costCalculator.js`** — 3 új RPC (Admin/Manager, `company_id`-szűrt, cross-tenant védelem, audit): `vcalcVehicleCostSeedDefaults({vehicle_id, replace})` — a MEGLÉVŐ `vehicles.tip` alapján dönt truck vs trailer defaultról (`_isTrailerVehicle` heurisztika: `remorc`/`pótkocsi`/`potkocsi`/`trailer` szubstring); `vcalcDriverCostSeedDefaults({driver_id, replace})`; `vcalcCompanyCostSeedDefaults({replace})` — általános RO transzport-cég sablon (Iroda/Könyvelő/Adminisztrátor bér/Kommunikáció/Banki költség/Licencek). Új `DEFAULT_TRUCK_COSTS` (9 tétel), `DEFAULT_TRAILER_COSTS` (6), `DEFAULT_DRIVER_COSTS` (3) konstansok — bit-pontos átvétel a Vallorcalc `TruckForm.tsx`/`TrailerForm.tsx`/`DriverForm.tsx`-ből.
2. **`replace` opció**: `true` → törli az adott jármű/sofőr/cég meglévő tételeit ELŐTT, majd betölti a defaultokat; `false` → csak hozzáadja (a régiek megmaradnak). A UI dupla-confirm-mel kínál választást (hozzáad / lecserél / mégse).
3. **UI (`public/cost-calculator.js`)** — új „🎯 Alapértelmezett tételek" gomb minden jármű-blokk fejlécén, minden sofőr-blokk fejlécén, és a Cég-költségek fejléc-toolbarban. Kattintásra confirm-dialógus (van vs nincs tétel esetre külön szöveg), majd az érintett listát azonnal újrarendereli. Vontatóra a truck-, pótkocsira a trailer-készlet töltődik automatikusan.
4. **`public/i18n.js`** +7 új kulcs (`vcalc.seed.load`/`hint`/`confirmAdd`/`confirmReplace`/`confirmReplaceForce`/`done` + `vcalc.f.itemsShort`, RO-alap + HU). Cache-bust `?v=20260904seed` (admin.html + manager.html: cost-calculator.js + i18n.js).
5. **1080 Jest zöld**, nincs regresszió. Nincs séma-változás — a MEGLÉVŐ `vehicle_cost_items` / `driver_cost_items` / `company_cost_items` táblákra ír (2026-09-03 kör óta idempotens migráció `db/valorcalc-init.sql`).

**Fontos:** ez pontosan azt teszi, amit a Vallorcalc új jármű/sofőr felviteléhez a `DEFAULT_*_COSTS` konstans automatikusan felkínált (előtöltött szerkesztőben) — a Vallorsoft integrációnál viszont a jármű/sofőr már máshol létezett (Járművek + Belső sofőrök fül), ezért itt EGY GOMBRA kell rábökni, hogy a Vallorcalc-mintás alap-tételek bekerüljenek. Ezután a user szabadon módosítja/kiegészíti/törli őket ugyanabban a felületben mint eddig.

---

## 2026-09-04 — Költség-kalkulátor: 🔗 jármű-alapú auto-párosítás + 👁 mentett részletek + 📄 PDF letöltés

**Kérés:** „igen rakj at mindent (a jarmu parositast is atveheti a rendszerbol vagy kezzi parositas helyben) stb miutan ezekkel kesz vagy es nincs egyebb akkorr pr es merg a main be" — a Költség-kalkulátor modul (2026-09-03) 3 hiányzó darabjának pótlása → PR + merge.

**Változások:**
1. **🔗 „Auto-párosítás a járműből"** (`public/cost-calculator.js` `autoPairFromTruck`) — a Vontató legördülő mellett új gomb: a kiválasztott vontató `assigned_driver_email` (Belső sofőrök fülön beállított sofőr-hozzárendelés) + `default_trailer_id` (a Vontatóhoz párosított alapértelmezett pótkocsi) + `fuel_per_100km` mezőit AUTOMATIKUSAN kitölti a kalkulációs űrlapba. Nincs új adatmodell, nincs új tábla — a MEGLÉVŐ `vehicles` oszlopokra épül (semmit nem duplikálunk). Toast visszajelzés a betöltött értékekkel.
2. **`handlers/costCalculator.js` `vcalcRefLists`** — `SELECT` kiegészítve `assigned_driver_email` + `default_trailer_id` oszlopokkal (mindkettő eddig is létezett a `vehicles`-en). Company_id-szűrés változatlan.
3. **👁 Mentett kalkuláció megnyitása** (`openSavedDetail`) — a Mentett kalkulációk tábla új 👁 gombja megnyit egy modal-t (`.modal-back`+`.modal.glass` projekt-minta): fejléc + serial + név + km/napok/dátum/order_id + a TELJES eredmény-tábla (tétel-lista + üzemanyag + kedvezmény + útdíj + Total + EUR + Profit) újrarenderelve a mentett `result_json` alapján. Használja a meglévő `vcalcCalcGet` RPC-t (nincs új szerver-oldal). Kikapcsoló X + backdrop-klikk.
4. **📄 PDF letöltés** (`exportResultToPdf`, `pdf-lib`, kliens-oldal) — új gomb A KALKULÁCIÓ VÉGÉN + A MENTETT-DETAIL MODAL-BAN: A4 PDF Helvetica fontos, ASCII-safe (a román ékezetek átírva, mint a többi projekt-PDF-nél — `order-assignment.js` mintája). Fejléc (CALCUL COST FUVAR + serial + név + km/napok/dátum) + tétel-tábla (Descriere / Net LEI / TVA LEI / Brut LEI) + Combustibil sor bold + opc. Discount/Toll + TOTAL sor bold + EUR-egyenérték + Profit blokk (zöld/piros). Blob-download `calcul_<serial>.pdf` néven.
5. **`public/i18n.js`** +8 új kulcs (`vcalc.run.autoPair`/`autoPairHint`/`autoPairNone`/`autoPairDone`/`errPickTruck` + `vcalc.res.printPdf`/`days` + `vcalc.saved.open`), mind RO-alap + HU. Cache-bust `?v=20260903vcalc2` (admin.html + manager.html — cost-calculator.js + i18n.js).
6. **1080 Jest zöld** (regresszió: nincs), szerver-oldalon 1 handler-oszlop bővítés, DB-változás NINCS. A `pdf-lib` már régóta a projekt része (`admin.html` + `manager.html` cdnjs-ről tölti, pl. `order-assignment.js` is használja).

---

## 2026-09-03 — ÚJ MODUL: Költség-kalkulátor (Valorcalc-integráció Vallorsoftba)

**Kérés:** „ellenorizd hogy a vallorsoftba az admin,manager oldalra egy fonenupontnak betudjuke rakni a teljes valorcalc ot ,onnan kezdve nm kellene kulon vallorcalc legyen egy lenne az egész" → „csinaljuk meg de igy hogy tudjon kulon beirasra is dolgozni plusz egy katintassal atalithato legyenn az altalam bevitt adatokbol dolgozasra es minden kalkulaciot levezetest fixen vegyel át".

A külön futó **Vallorcalc Next.js-app** (`/home/user/vallorcalc/`) beolvasztva az admin+manager konzolba egyetlen új főmenüként — a kalkulátor a régi **kézi bevitellel** dolgozik, és **egyetlen kattintással átvált** „Vallorsoft-fuvar" módra: kiválasztasz egy fuvart → a rendszer az `orders`/`vehicles`/`users`/`toll_cost`/BNR-adatokból előtölt mindent (a mezők utána is szabadon felülírhatók). Az eredeti számítás/derivations FIXEN átvéve — a `lib/calc-engine.ts` bit-pontos JS-portja `lib/calcEngine.js`-ként él (18 új Jest zöld a bemenet–kimenet védelmére).

1. **`lib/calcEngine.js`** (ÚJ, port) — a Vallorcalc `src/lib/calc-engine.ts` + `src/lib/vat.ts` szó szerinti JS-portja: VAT_RATE=0.21, prorateCost (km/idő-alap + intervallum-fallback), calculate (vontató+pótkocsi+sofőr+cég-költségek, üzemanyag per_liter/fixed, acciza+üzemanyag-kedvezmény, útdíj, freight-alapú profit), computeFreightRevenue. Új tesztek: `tests/unit/calcEngine.test.js` (+18 eset — az összes derivations regresszió-védett).

2. **`db/valorcalc-init.sql`** (ÚJ, idempotens migráció) — 5 új tábla, mind `company_id`-vel: `vehicle_cost_items` (a meglévő `vehicles.id`-re kapcsol, vontató+pótkocsi közösen; km/idő-alap + intervallum + amount_lei + is_gross), `driver_cost_items` (a meglévő `users pozicio=Sofer`-re — éves összeg), `company_cost_items` (cégenkénti fix), `company_calc_settings` (annual_km_target/working_weeks/excisa/fuel-discount — a Vallorcalc SystemSettings singleton multi-tenant változata), `cost_calculations` (mentett kalkulációk → fuvarhoz linkelhető, `serial_no` YYYYMMDD-NNN, teljes result_json). **A Vallorcalc Truck/Trailer/Driver modellek NEM másolódnak be** — a Vallorsoft `vehicles`+`users` az igazságforrás (nem duplikálunk).

3. **`handlers/costCalculator.js`** (ÚJ, `routes/execute.js`-be regisztrálva) — **18 új RPC**, mind Admin/Manager, `company_id`-szűrt, paraméteres SQL, audit-naplózott (`valorcalc.*` akciók), cross-tenant védelem (a hivatkozott jármű/sofőr/fuvar tulajdonjogát a szerver mindig ellenőrzi INSERT/UPDATE előtt): `vcalcVehicleCostList/Save/Delete`, `vcalcDriverCostList/Save/Delete`, `vcalcCompanyCostList/Save/Delete`, `vcalcSettingsGet/Save` (Save csak Admin), `vcalcPrefillFromOrder` (a KAPCSOLÓS „Vallorsoft-adatok" mód szíve — egyetlen RPC visszaadja a fuvarból + hozzárendelt járműből + BNR-ből az összes előtöltendő értéket), `vcalcCalculate` (az igazi kalkuláció + opcionális `save`), `vcalcCalcList/Get/Delete`, `vcalcOrderPicker`, `vcalcRefLists`.

4. **`public/cost-calculator.js`** (ÚJ, ~800 sor) — 6 al-oldal (`vcalc-run` · `vcalc-saved` · `vcalc-vehicle-costs` · `vcalc-driver-costs` · `vcalc-company-costs` · `vcalc-settings`). A **Kalkuláció oldal** tetején radio-választó: `Manuális bevitel` (alap) VS `Vallorsoft-fuvar` — kapcsolásra megjelenik a fuvar-picker; kiválasztásra a `vcalcPrefillFromOrder` RPC-vel MINDEN mezőt előtölt (km, napok = data_incarcare→data_descarcare különbség, vontató+pótkocsi rendszám alapján `vehicles`-ből, sofőr `email_sofer` alapján, jármű fuel_per_100km, `toll_cost_eur`, aktív vontatók száma, BNR EUR/LEI a cég `eur_ron_rate`-ből → élő BNR-ből, freight-bevétel `orders.pret`). Bármi kézzel felülírható. `Kalkulálás` → nem-mentett előnézet; `Mentés` → serial_no + `cost_calculations` sor + audit.

5. **Menü + panes** — `public/admin.html` + `public/manager.html`: új „📊 Költség-kalkulátor" main-menu csoport (Finance után, Ügyfelek előtt) 6 sub-tabbel, ikonos SVG-vel. 6 új pane (`data-pane="vcalc-*"`). `admin.js` + `manager.js` `loadTab` bekötés: `if (name.indexOf('vcalc-')===0) loadCostCalculator(name)`.

6. **`public/feature-catalog.js`** — 6 új kulcs a „Költség-kalkulátor" csoportban (developer cégenként ki/be tudja kapcsolni). **`public/i18n.js`** — **~100 új `nav.vcalc*` + `vcalc.*` kulcs** (RO-alap + HU). Cache-bust `?v=20260903vcalc1` (admin.html + manager.html i18n + cost-calculator.js). **1080 Jest zöld** (1060 → 1080, +18 új calcEngine + 2 orthogonális). Nincs regresszió.

**Nyeresége az integrációnak (a külön Vallorcalc-hoz képest):** a kalkulátor a valós fuvar-adatokból dolgozik (közös DB → nincs kettős bevitel); a Pénzügy/Statisztika oldalak megkaphatják a teljes költség-oldalt (értékcsökkenés + biztosítás + sofőr-bér arányos része); a multi-tenant + audit + GDPR + előfizetés-limit + i18n „ingyen" jár; a Vallorcalc singleton `SystemSettings` cégenkénti táblává vált.

---

## 2026-09-03 — Decont oficial: diurna EUR mellett a RON-egyenérték is (BNR-en) — PR #414

**Kérés:** „a diurna oszeg melle vagy ala ird be az euro erteket is es a bnrs arfolyamu lejt is." Az előző kör (PR #413) letisztázta a lapot Salariu de bază + Diurna kettősre; most a Diurna EUR érték MELLÉ / ALÁ jöjjön be a BNR-árfolyamon számított RON-egyenérték is — a sofőr azonnal lássa mindkét formátumban.

1. **`public/fleet-extra-v2.js` `_dcOfBuildSummaryHtml`** — új `aboveBaseRon = aboveBaseEur × bnr` változó a képernyőn megjelenő összegzőben. A Diurna cellába az `X EUR` alá halvány kiegészítő `= Y RON` sor kerül (font-size:13px, `color:#78350f`), a címke-cella `vertical-align:top` — a kettős érték szimmetrikus marad. Példa: `1 373,08 EUR` napidíj @ BNR 5,20 → „1 373,08 EUR / = 7 140,02 RON".
2. **`_dcRenderOfficialHtml` kiemelt záró blokk (⭐ Diurna sor)** — ugyanaz a bővítés a nyomtatható lapon (font-size:14px, `font-weight:800`) → a `🖨️ Imprimă/PDF` és `✉️ Email` úton is a kettős érték megy ki. Nincs séma-változás, nincs új handler, nincs új i18n kulcs.
3. **Untouched**: számítás (`total_ron = tot_eur × BNR + tot_ron` → `above_base_eur = (total_ron − base) / BNR`), BNR-kezelés (kézi override → szerver-BNR → last-manual), alapbér-mentés (`net_base_salary_ron` per sofőr, 2700 default), tételes részletezés a képernyőn, `no-print` a nyomtatásból (BNR-editor + alapbér-editor), sima „Decont lunar" (📄) érintetlen. Cache-bust `?v=20260903paper` → `?v=20260903diurnaRon` (admin.html + manager.html a `fleet-extra-v2.js` + `i18n.js` include-okon). **1060 Jest zöld**.

---

## 2026-09-03 — Decont oficial: a papíron csak Salariu de bază + Diurna — háttér-számítás, tiszta RO/HU — PR #413

**Kérés:** „a rendszerunk automatan vonja le hatterben az euro oszegbol a beirt alap fizetest es a papiron mar ugy jelenjen meg mint alap plusz diurna". Példa: 1700 EUR + 1000 RON @ BNR 5,20, alapbér 2700 RON → háttér 9840 RON → 7140 RON diurna → **1373,08 EUR**. A papíron csak **Salariu de bază: 2 700,00 RON + Diurna: 1 373,08 EUR** látszik. Plusz: „ha RO akkor minden RO, ha HU akkor minden HU".

1. **`public/fleet-extra-v2.js` `_dcOfBuildSummaryHtml` teljesen újraírva** — a Total EUR + Total RON + BNR + „din X EUR × BNR + Y RON" bontás + a régi kettős sumBlock+finalHighlight blokk mind KIVÉVE. Egy tiszta 2-soros blokk marad: `Salariu de bază` (RON, a mentett `net_base_salary_ron` — default 2700) + `Diurna` (EUR, `(total_ron − base) / BNR` háttérszámítás). Alul apró `Curs BNR aplicat: 1 EUR = X.XXXX RON` lábjegyzet ellenőrzéshez.
2. **i18n RO/HU keveredés tisztítás (`public/i18n.js`)**: `fe.stof.summary` RO `Sumar hivatalos elszámolás` (kevert) → **`Sumar decont oficial`** (tiszta RO); `fe.stof.baseSalary` + `netBaseRon` HU `Salariu de bază` → **`Alapbér`**; `fe.stof.aboveBaseEur` HU `Diurna` → **`Napidíj`**; `fe.stof.detailsTitle` RO `Detalii tetțele` (elgépelés) → **`Detalii pe rânduri`**; `openTitle` + `footNote` frissítve a tiszta jogcímekre.
3. **Untouched**: számítás (a szerver-válasz `totals.earned.{eur,ron}` érintetlen — csak a MEGJELENÍTÉS változik), BNR-kezelés (élő + last-manual fallback), alapbér-mentés (`net_base_salary_ron` per sofőr, 2700 RON default), tételes részletezés a képernyőn, `no-print` a nyomtatásból (BNR-editor + alapbér-editor), sima „Decont lunar" (📄). Cache-bust `?v=20260903clear` → `?v=20260903paper`. **1060 Jest zöld**.

---

## 2026-09-03 — Decont oficial: érthetőbb, hivatalos elrendezés — komponens-bontás + vonal áthelyezés — PR #412

**Két igazítás a nyomtatott / e-mailben küldött hivatalos elszámoláson**, amit a sofőr kap kézhez — a felhasználó kérése: „nezd at ird oda »din«, RON stb. amitol erthetobb lesz hogy enyi euro enyi lej ez enyi oszesen lejben és akkor kifizetés ezen az alapon salar baza net és diurna. vagy ahogyan torvenyesebb mert ezt adjuk a sofőrnek."

1. **Elválasztó vonal áthelyezve** (`public/fleet-extra-v2.js` `_dcOfBuildSummaryHtml`) — a régi vonal a `Salariu de bază` és a `Diurna` közé esett; mostantól a `Total net lunar (RON)` és a `Salariu de bază` KÖZÉ. A Salariu + Diurna vonal nélkül egy blokkban — a lap szerkezete pontosan azt tükrözi, amit a felhasználó kért: **komponensek → total → vonal → kifizetés jogcímei**. Mind az összegzésben, mind a kiemelt záró blokkban.
2. **Komponens-bontás a Total alatt** — románul: `din X EUR × <BNR> + Y RON`. A sofőr azonnal látja, honnan jött az összeg (nem kell fejben kiszámolnia). A `compFromRo` string BNR-elérhetőség függvényében jelenik meg.
3. **Diurna RON-egyenérték** — a `⭐ Diurna: X EUR` sor mellett kompakt `(≈ Y RON)` jelzés, hogy az EUR összeg lej-értéke se kelljen fejben átszámolni.
4. **Untouched:** számítás (`total_ron = tot_eur × BNR + tot_ron`, `above_base_eur = (total_ron − base) / BNR`), BNR-kezelés (élő + last-manual fallback), alapbér-mentés (`net_base_salary_ron` per sofőr, 2700 RON default), tételes részletezés a képernyőn, `no-print` a nyomtatásból (BNR-editor + alapbér-editor), sima „Decont lunar" (📄). Cache-bust `?v=20260903labels` → `?v=20260903clear`. **1060 Jest zöld**.

---

## 2026-09-03 — Decont oficial: „Salariu de bază" + „Diurna" elnevezés, apró-betűs magyarázatok kivéve — PR #411

**Kérés:** „elnevezese legyen a netto bernek salariu de baza es a restnek pedig Diurna (semmi egyeb ne irja mit mibol miert szamol apro betukel se)". A Decont oficial összegző + kiemelt záró blokkja csak a két új felirattal és a számokkal marad — a képlet-magyarázat és az alapbér-hint eltűnik. A számítás, BNR-kezelés, alapbér-mentés, tételes részletezés a képernyőn, és a sima „Decont lunar" (📄) érintetlen.

1. **i18n (`public/i18n.js`)** — 2 kulcs átnevezve, 2 kulcs üresre (a hívási pontok maradnak, de semmit sem rendernek): `fe.stof.netBaseRon`: `Salariu net (bază)` → **`Salariu de bază`** (RO+HU egyaránt); `fe.stof.aboveBaseEur`: `De plătit peste salariu` → **`Diurna`** (RO+HU); `fe.stof.baseSalaryHint` és `fe.stof.formulaHint` → üres string (nincs többé apró magyarázó sor).
2. **Rendering (`public/fleet-extra-v2.js`)** — 3 hint `<div>` teljesen kivéve, hogy akkor se maradjon üres tér, ha a kulcs újra tartalmat kapna: (a) `_dcOfBuildSummaryHtml`-en belüli `formulaHint` div az összegző alatt; (b) az alapbér-editor sárga sávjában a `baseSalaryHint` sor (a nagybetűs felirat marad); (c) a legacy dead-code blokk (`_unused_legacy_finalHighlight` szomszédságában) `formulaHint`-je.
3. **Cache-bust** `?v=20260903drvinfo` → **`?v=20260903labels`** (`public/admin.html` + `public/manager.html`, mindkét `i18n.js` + `fleet-extra-v2.js` scriptre). **1060 Jest zöld**, nincs regresszió. Szerver-oldal / DB / handlerek érintetlenek.

---

## 2026-09-03 — Sofőr személyes adatok a Decont oficial fejlécén + tételes részletezés a nyomtatásból KI — PR #410

**Két kérés:** (1) a sofőr adatlapján megadható legyen a **szerződés száma**, **CNP** (személyi szám), **személyi ig. sorozat + szám** — egyszer megadva mentődik, és a Decont oficial hivatalos elszámolás fejlécére automatikusan bekerül. (2) A Decont oficial NYOMTATÁSBÓL vedd ki a tételes részletezést (a képernyőn megmarad); a sima „📄 Decont lunar" nyomtatás ÉRINTETLEN.

1. **DB — `db/driver-personal-data.sql`** (ÚJ, idempotens): `users.contract_no VARCHAR(60)`, `cnp VARCHAR(30)`, `id_series VARCHAR(10)`, `id_number VARCHAR(20)`. Mind opcionális, régi cégeknél NULL marad.
2. **Backend (`handlers/users.js`)**: `getInternalDrivers` + `userListAll` bővítve a 4 új mezővel (best-effort try/catch fallback a régi SELECT-re). `userUpdate` mostantól fogadja a 4 új mezőt CSAK ha a cél user `pozicio='Sofer'` — fehérlistán validált, paraméteres, hossz-korlátos (`.slice(0, max)`), üres → NULL (a mező törölhető). A meglévő szerep-kapu változatlan.
3. **Backend (`handlers/fleetCompliance.js` `getMonthlySettlementSheet`)**: 3-lépcsős try/catch a driver-SELECT-en (új teljes → `net_base_salary_ron`-only → alap 3-mezős). A válasz `driver` objektum minden esetben tartalmazza a 4 új mezőt (null-lal, ha a DB-ben hiányoznak).
4. **UI (`public/admin.html` + `public/manager.html`)**: user-modal új `#uSoferBox` doboz — Sofer szerepnél megjelenik, egyéb szerepnél elrejtve. 2×2 grid: Szerződés száma · CNP · Ig. sorozat · Ig. szám.
5. **UI (`public/admin.js` + `public/manager.js`)**: `editUser` betölti a 4 új mezőt (élő szerep-váltásra reagál a pozíció-selecten); `saveUser` CSAK Sofer-nél küldi őket.
6. **Decont oficial rendering (`public/fleet-extra-v2.js`)**: sofőr-fejléc bővítve a 4 új mezővel (csak ha nem üresek — hiányos sofőrnél változatlan); formátum: `Nr. contract: X · CNP: Y · CI seria/nr.: XX 123456`. A tételes részletezés blokk (`📋 Detalii tetțele`) mostantól `no-print` osztályos DIV-ben — a nyomtatott PDF-ből és e-mailből kimarad, csak a képernyőn látszik ellenőrzésre. Az `@media print{.no-print{display:none!important}}` már be volt kötve a print-ablakba, az e-mail-küldés is `.no-print` elemeket kivágja a klónból. **A sima „Decont lunar" (`_dcRenderSheetHtml`) tételes táblája ÉRINTETLEN** — ott továbbra is nyomtatásba kerül.
7. **i18n** — 3 új `fe.stof.contractNo`/`cnp`/`idDoc` (fejléc) + 5 új `um.driverPersonal`/`contractNo`/`cnp`/`idSeries`/`idNumber` (user-szerkesztő). Mind RO-alap + HU. Cache-bust `?v=20260903drvinfo`. **1060 Jest zöld**, nincs regresszió.

---

## 2026-09-02 — Decont oficial: input-fókusz megőrzése beíráskor + kontraszt-fix sötét témán — PR #409

**Gyökér:** felhasználói jelzés (képernyőkép): a Decont oficial modalon a BNR-mezőbe **nem lehetett folyamatosan beírni**, és a mustársárga szerkesztő-sáv **sötét háttéren lógott** (elveszve). Két külön ok: (a) az `oninput="dcOfBnrChange(this.value)"` az egész body-t (`#dcOfSheetBody.innerHTML = _dcRenderOfficialHtml(_dcOfSheet)`) újrarendezte minden karakter után → az input elveszítette a fókuszt; (b) a `.dc-sheet-doc { background:#fff }` CSS-e csak a régi `#dcSheetModal`-ra volt szabva, a `#dcOfSheetModal` (Decont oficial) NEM örökölte, így a doc-container sötét téma esetén a sötét `.dc-sheet-body`-ban lógott, kontraszt nélkül.

1. **Fix #1 — input-fókusz megőrzése (`public/fleet-extra-v2.js`)**: új `_dcOfBuildSummaryHtml(r, baseSal, bnr)` külön HTML-forrás a summary + kiemelt záró blokkra; új `_dcOfRefreshSummary()` — CSAK a `#dcOfSummaryBox` innerHTML-jét frissíti (az editor-sáv és a BNR/alapbér-inputok DOM-ja érintetlen marad). A `dcOfBnrChange` és `dcOfSaveBase` mostantól ezt hívják → az input fókusza NEM veszik el, a felhasználó folyamatosan gépelhet, és a summary értékek élőben frissülnek.
2. **Fix #2 — CSS-kontraszt (`public/style.css`)**: a `#dcSheetModal .dc-sheet-*` szabályok (modal/toolbar/picker/presets/range/actions/body/DOC — ~19 szelektor) kiterjesztve `#dcOfSheetModal .dc-sheet-*`-ra is (sed-alapú csoportos kiterjesztés). A doc-container mostantól fehér BG + espresso szöveg mindkét modalban, sötét témán is (a `.dc-sheet-body` sötét szürke, a `.dc-sheet-doc` fehér lap benne — így a mustársárga szerkesztő-sáv jól olvasható).
3. **Az editor-sáv inputjai** explicit fehér-BG + sötét-szöveg + espresso-keret stílust kapnak (nem `.input` osztályt), hogy a sötét téma se csavarja ki őket; a keret vastagabb (2px), a mustársárga panel-keret is (2px `#d97706`), és a BNR-inputra placeholder `ex. 5.20` került (a felhasználó nem vakon írja be a mai árfolyamot).
4. Cache-bust `?v=20260902focus` (admin.html + manager.html). **1060 Jest zöld**, nincs regresszió.

---

## 2026-09-02 — BNR árfolyam-lekérés robusztusabbá + Decont oficial: last-manual BNR fallback — PR #408

**Gyökér:** felhasználói jelzés a Decont oficial modalon: „BNR árfolyam nem elérhető". Diagnózis: (a) a `services/bnr.js` régi implementációja raw `https.get` + `req.setTimeout` szemantikailag laza, User-Agent nélkül, szigorú regex; néhány WAF a minimális UA-t 403-mal blokkolja; és (b) a BNR néha `<Rate multiplier="1" currency="EUR">…` szintaxist ír, amit a régi `<Rate currency="EUR">…` regex nem talál el. (c) A modal sem tudta segíteni a felhasználót, ha a BNR végérvényesen elérhetetlen: minden nyitáskor vakon kellett beírnia a mai értéket.

1. **Szerver — `services/bnr.js`** teljes újraírás: **`fetch` (Node 22 natív)** + `AbortController` + 10 mp timeout; valós böngésző-tudatos **User-Agent** + Accept-* headerek; **attribútum-tudatos regex** (két minta: attribútum-sorrend független, tetszőleges szóközök); **fallback endpoint** (`nbrfxrates.xml` elhal → `nbrfxrates10days.xml` próba); **7 napos last-known-good cache** (ha a BNR ideiglenesen 403-at/timeoutot ad, a legutóbbi ismert árfolyamot adjuk vissza a napló figyelmeztetésével — jobb egy pár napos érték, mint semmi); részletes logolás (HTTP status, első 200 char válasz-body a szótöréshez).
2. **Új `_extractEurRate(xml)` export** egység-teszthez — 7 minta zöld (nyers, szóközös, `multiplier` elöl/hátul, USD-negatív, garbage, üres).
3. **Kliens (`public/fleet-extra-v2.js`)** — a Decont oficial modalban: az utolsó, kézzel beírt BNR-érték elmentődik a `localStorage`-ba (`vs_dc_of_bnr_manual`); a következő nyitáskor, ha a szerver-BNR akkor sem elérhető, az érték előre kitöltve. BNR-forrás sorrend: kézi override (jelenlegi ülés) → szerver-BNR → last-manual. Új sárga jelző-sáv, ha a BNR a last-manual-ból jön (jelzi, hogy ellenőrizze/frissítse).
4. **Diagnosztika** a fejlesztői környezetben: a BNR.ro HTTP 403-at ad valós böngésző User-Agentre is (a proxy-allowlist blokkolja itt, ami Fly.io-n nincs, de éles környezetben is előfordulhat WAF-változás/időszakos IP-block miatt). A last-known-good cache + kliens-oldali last-manual pontosan az ilyen alkalmi elérhetetlenséget hidalja át.
5. Cache-bust `?v=20260902bnr` (admin.html + manager.html). **1060 Jest zöld**, nincs regresszió.

---

## 2026-09-02 — Sofőr-elszámolás: új „📑 Decont oficial" (hivatalos elszámolás) dokumentum — PR #407

**Kérés:** kiegészítő nyomtatható lap a meglévő „📄 Decont lunar" MELLETT — a jelenlegi felület/számítás/gomb/dokumentum/fizetési funkciók MIND változatlanok. Az új „Decont oficial" ugyanabból az adatból (diurna + bónusz + rakodás/kirakodás + vasárnapi indulás + egyéb + EUR + RON + BNR), plus szerkeszthető nettó havi alapbér, kiszámolja az „alapbéren felül fizetendő EUR" összeget.

1. **DB — `db/driver-net-base-salary.sql`** (ÚJ, idempotens, auto-fut): `users.net_base_salary_ron NUMERIC(10,2) DEFAULT 2700`. A default nem hardcodolt a kódba — sofőrönként egyedileg állítható; a meglévő sofőrök is megkapják a 2700 alapértéket UPDATE-tel.
2. **Backend (`handlers/fleetCompliance.js`)** — a `getMonthlySettlementSheet` válaszban a `driver.net_base_salary_ron` mező is (best-effort try/catch — migráció-hiánynál `null` + kliens 2700 default). Két új RPC (registry-autoregisztrálva a `fleetCompliance` modulon át):
   - `getDriverBaseSalary({email})` — Admin/Manager, `company_id`-szűrt, visszaadja `base_salary_ron` + `default_ron:2700`.
   - `setDriverBaseSalary({email, base_salary_ron})` — Admin/Manager, cross-tenant védelem (`WHERE LOWER(email)=$1 AND company_id=$2`), 0…100 000 RON validáció, audit `driver_settlement.base_salary_set`.
3. **UI (`public/fleet-extra-v2.js`)** — új **📑 Decont oficial** gomb a meglévő 📄 Decont lunar MELLETT (nem helyette). Modal ugyanazokkal a preset/from/to szűrőkkel (`E hó/Múlt hó/Negyedév/Év eleje óta/Utolsó 12 hó`) + hivatalos fejléc (cég **logó + pecsét** — a Decont lunar-lappal AZONOS szerkezet, `company_branding`-ből). A tételes táblázat MINDEN járandóság-sort tartalmaz (diurna, bónusz, rakodás/kirakodás, vasárnapi indulás, egyéb) — semmi duplikálás, semmi kétszeri számítás; ugyanaz az adatforrás.
4. **Szerkeszthető mezők a lapon** (`no-print` — nyomtatásba/e-mailbe NEM kerül):
   - **Nettó havi alapbér** (RON, alapérték 2700 vagy a szerver-oldali mentett érték) — `💾 Salvează salariul` → `setDriverBaseSalary`.
   - **BNR EUR/RON** (élő szerver-BNR alapból, ha nem elérhető: pirula-warn + kézi felülírható).
5. **Összegzés-blokk + kiemelt záró blokk** (mind 2 tizedes): Teljes EUR-járandóság · Teljes RON-járandóság · Alkalmazott BNR · **Teljes havi nettó járandóság RON** · **Nettó alapbér RON** · **⭐ Alapbéren felül fizetendő EUR**.
6. **Számítás**: `total_ron = tot_eur × BNR + tot_ron` → `above_base_eur = (total_ron − base_salary_ron) / BNR`. Példa: 1730 EUR + 1000 RON + BNR 5,20 → 9996 RON össz. nettó → 2700 alapbér → **1403,08 EUR** alapbéren felül fizetendő.
7. **🖨️ Nyomtatás/PDF** + **✉️ E-mail** — a `no-print` osztályos szerkesztő-sáv (alapbér + BNR-override) e-mailbe kivágva a klónból (`clone.querySelectorAll('.no-print')` → törlés), nyomtatásba `@media print{.no-print{display:none!important}}` szűri; a KÖZÖS `sendSettlementSheetEmail` RPC-re küld (cross-tenant védelem változatlan).
8. **i18n** — 20 új `fe.stof.*` kulcs (RO-alap + HU). Cache-bust `?v=20260902dcof` (admin.html + manager.html — i18n.js + fleet-extra-v2.js). **1060 Jest zöld**, nincs regresszió; a Decont lunar-lap (📄) érintetlen.

---

## 2026-09-02 — Sofőr-elszámolás lap: tetszőleges időszak-választó (nem csak 1 hónap: negyedév / év / egyedi)

**Gyökér:** a PR #405 lezárása után a lap MINDIG egyetlen naptári hónapra volt szűkítve — a diszpécser nem tudott negyedéves / féléves / éves / tetszőleges intervallumra nyomtatni. Kérés: `from/to` dátum-választó + preset-gombok.

1. **`handlers/fleetCompliance.js` `getMonthlySettlementSheet`** — új input-forma: `from` + `to` (`YYYY-MM-DD`) elfogadva a régi `year` + `month` MELLETT. Validáció: mindkettő valid ISO, `from ≤ to`, max **2 év** intervallum (spam-védelem), `year >= 2000` (a `from` alapján). Ha az intervallum pontosan EGY naptári hónap, `period.year`/`period.month` is kitöltve — a fejléc-badge ilyenkor a hónapnév-évet mutatja, egyébként a napi intervallumot.
2. **Kliens `public/fleet-extra-v2.js`** — a régi év + hónap `<select>` helyett új eszköztár: 5 preset-gomb (**E hó · Múlt hó · Negyedév · Év eleje óta · Utolsó 12 hó**) + két `<input type="date">` (from/to). A preset-gombok kék gradiens active-állapotúak; kézi input-módosítás automatikusan levág a preset-jelzésről. Az alap-állapot mindig az „E hó". A doc-fejléc-badge intelligensen vált: naptári hónap → „Fișă de decont lunar" + hónapnév-év; egyéb → „Fișă de decont" + `2026-01-01 → 2026-12-31`.
3. **CSS** (`style.css`, `#dcSheetModal` scope): kompakt 2-soros toolbar (fent presetek, alul from/to + akciók), aktív preset kék gradiens + shadow, reszponzív a mobiltól asztalig.
4. **i18n** — 10 új kulcs (`fe.st.titleRange`, `fe.st.from/to`, `fe.st.pickPeriod`, `fe.st.pThisMonth/pLastMonth/pQuarter/pYtd/pYear`, RO-alap + HU). A régi `fe.st.openBtn` cimke „Decont lunar" → **„Decont"** (magyar: „Elszámolás"), mert már nem szűkül hónapra.
5. **Teszt** — `settlement-sheet.test.js` +5 új eset: `from+to` tetszőleges év fogadva; pontos naptári hónap → `year+month` kitöltve; `from > to` hiba; > 2 év hiba; érvénytelen ISO string → visszaesik year+month útra és annak validációja hibáz. **1060 Jest zöld** (1055 → 1060, +5). Cache-bust `?v=20260902range`.

---

## 2026-09-02 — Sofőr-elszámolás lap: hivatalos fejléc — cég logója + pecsétje + elválasztó vonal

**Gyökér:** az előző körben (PR #404) elkészült havi elszámolás-lap tisztán szöveges volt — a cég logója és pecsétje NEM került rá, pedig a `company_branding` táblában mindkettőt tároljuk (PR #379 óta). Egy „hivatalos" dokumentumon a logó a fejlécben + a pecsét az aláíró blokkban alapelvárás.

1. **`handlers/fleetCompliance.js` `getMonthlySettlementSheet`** — a válasz bővítve a cég `logo_data_uri` + `stamp_data_uri` mezőjével: a `company_branding.logo_base64/mime` + `stamp_base64/mime` alapján inline `data:` URI-ként. Best-effort try/catch — hiányos migráció / üres branding esetén `null` (a lap ilyenkor logó/pecsét nélkül, változatlanul renderelődik).
2. **Frontend (`public/fleet-extra-v2.js`)** — új hivatalos fejléc: **BAL: cég logója** (max 88×80px) · **KÖZÉP: cég neve** nagyban + CUI/adresa/tel/e-mail alatta · **JOBB: kék gradiens dokumentum-badge** ("Fișă de decont lunar") + hónap-név + időszak. Alatta **2px sötét vonal** választja el a törzstől — hivatalos kinézet. Az aláíró blokkban a **cég-oldalon a pecsét ráégetve** (max 68×120px, 0.85 opacity) a signature-line FÖLÖTT — ha van feltöltve; ha nincs, üres tér marad, hogy nyomtatás után kézzel bepecsételhető legyen.
3. **Adatátvitel:** a data URI-t inline használjuk mind a preview-ban, mind a nyomtató ablakban (`window.open`), mind az e-mail HTML-ben — nincs cross-origin függés, Outlook is látja (nem blokkolja külső képként).
4. **Teszt** — `tests/integration/settlement-sheet.test.js`: a sikeres válasz-eset kibővítve a `company_branding` mock-kal + a válaszban ellenőrzött `logo_data_uri`/`stamp_data_uri` (`data:image/png;base64,AAAA` / `data:image/jpeg;base64,BBBB`); új eset a migráció-hiányra (a branding SELECT dob → `null` visszaadva, a válasz OK). **1055 Jest zöld** (1054 → 1055, +1 új). Cache-bust `?v=20260902sheet2`.

---

## 2026-09-02 — Sofőr-elszámolás: 📄 havi elszámolás-lap (nyomtatható + PDF + e-mail)

**Gyökér:** a decont felület már mutatja a járandóság + kifizetés + hátralék adatokat, de nem volt olyan **nyomtatható artefaktum**, amit a sofőr aláírhat (havi zárás), és nem lehetett egy kattintással e-mailben elküldeni neki. Kellett egy egy-oldalas cég-fejléces összesítő.

1. **`handlers/fleetCompliance.js`** — 2 új RPC (Admin/Manager, cégre szűrt, cross-tenant védelem, audit):
   - **`getMonthlySettlementSheet({email, year, month})`** — az adott sofőr adott hónapjához a fejléc (cég neve + CUI + cím + telefon), sofőr-adatok (név + email + tel), tételes járandóság-lista, tételes kifizetés-lista, összesítés valuta szerint + BNR-egyesített hátralék RON-ban. Év/hónap validáció (2000..2100 / 1..12), február szökőév-tudatos (2024-02-29 helyesen 29 nap).
   - **`sendSettlementSheetEmail({to, subject, html})`** — a kliens által renderelt HTML-t elküldi a KÖZÖS VallorSoft feladóról (`services/email.sendClientEmail`). **Cross-tenant védelem:** a címzett csak a saját cég sofőrje lehet (a szerver `users WHERE company_id` ellenőrzést fut). Méret-korlát (20…200 000 char), EMAIL_RE-validáció.
2. **UI (`public/fleet-extra-v2.js`)** — új **📄 Havi elszámolás** gomb a decont fejlécében (a régi "Print" helyett). Modal év/hónap-választóval → `getMonthlySettlementSheet` lekéri az adatokat → cég-fejléces táblázatos HTML-doc renderelődik (fehér lap, e-mail-biztos táblázat, inline stílusok). Két gomb: **🖨️ Imprimă/PDF** — új ablakban a doc-tartalom, `window.print()` → böngésző Nyomtatás → „Mentés PDF-be" adja a valódi PDF-et (nincs puppeteer/pdf-lib függőség). **✉️ Trimite pe e-mail** — a sofőr saját e-mail-címére alap-előtöltve, prompt-tal módosítható, majd a szerver a fenti védőháló mögött továbbküldi.
3. **CSS** (`style.css`, `#dcSheetModal` scope): kompakt toolbar (év + hónap + akciók), scrollozható body, mindig-fehér doc-táblázat (nyomtatás-barát még sötét témán is), ≤640px teljes-képernyős. **i18n** 23 új kulcs (`fe.st.*`, RO-alap + HU).
4. **Kártya-kompatibilitás:** az egyéni járandóság-típusok (PR #403) mind a preview-ban, mind a nyomtatott lapon a saját `label_ro`/`label_hu` cimkével jelennek meg (nem az ismeretlen key-jel).
5. **Teszt** — új `tests/integration/settlement-sheet.test.js` (+11 eset: szerep-kapu, év/hónap-validáció, cross-tenant védelem, szökőév-limit, valuta-szerint összesítés + kombinált RON; e-mail: érvénytelen címzett, túl rövid html, cross-tenant védelem, sikeres küldés companyId+mailType='settlement', küldési hiba átadása). **1054 Jest zöld** (1043 → 1054, +11). Cache-bust `?v=20260902sheet`.

---

## 2026-09-02 — Sofőr-elszámolás: sor-szintű 💰 kifizetés + egyéni járandóság-típusok (⚙️ kezelő)

**Gyökér:** két hiány maradt a járandóság-listán: (a) nem lehetett egyetlen tétel összegével közvetlenül kifizetni (végig kellett menni a Részleges kifizetés modálon, kézzel átírva az összeget); (b) a járandóság-típus csak a 7 beépítettre volt szűkítve (bonus/diurna/per_diem/salary/premium/holiday/other) — a cégspecifikus tételeknek (pl. „Karácsonyi bónusz", „Hűség-bónusz", „Külföldi kiküldetés-átalány") nem volt saját típusa.

1. **`db/driver-earning-kinds.sql`** (ÚJ, idempotens): `driver_earning_kinds` — cégenkénti egyéni típusok (`key` slug + `label_ro`/`label_hu` cimke; `UNIQUE (company_id, key)`). Multi-tenant, cascade a `companies`-re.
2. **`handlers/fleetCompliance.js`** — 3 új RPC (Admin/Manager, cégre szűrt, audit): **`earningKindList`** (a cég egyéni típusai + a 7 beépített `builtin` tömb), **`earningKindCreate`** (kulcs-validáció `[a-z0-9_-]{2,30}`, beépített kulcs felülírása tiltva, ON CONFLICT UPDATE upsert-tel, RO-címke kötelező), **`earningKindDelete`** (WHERE `company_id`+`key` → cross-tenant védelem; beépített nem törölhető, a meglévő rekordok érintetlenek maradnak). Az **`earningCreate`** fehérlistája dinamikusan bővül a `driver_earning_kinds` cég-soraival; migráció-hiánynál csak a beépítettek maradnak (best-effort try/catch).
3. **Kliens (`public/fleet-extra-v2.js`)**: (a) **sor-szintű 💰 kifizetés-gomb** a járandóság-lista minden során, az ✕ mellett — a `dcOpenPayment('partial')` modált nyitja + az adott tétel `amount` + `currency` értékére állítja az összeg-mezőt és a valutát, note-ba az érintett tétel-azonosítót (`dcPayRow`). (b) **⚙️ típus-kezelő gomb** a felvitel-form kind-selectje mellett → `dcKindManage()` modal: 7 beépített (törölhetetlen) + egyéni típusok táblázatban, alul „Új típus" form (kulcs + RO-cimke + HU-cimke). Az `_dcLoadKinds()` a `loadDecont` betöltésekor egyszer megy le → a form-render szinkron.
4. **CSS** (`style.css`, `#decontBox` + `#dcKindModal` scope): kompakt `dc-kind-row` (select + ⚙️ gomb egy sorban), zöld gradiens `dc-list-table .btn.ok` (💰), modal-fejléc + reszponzív rács (`dc-kind-add-grid` ≤720px 1-oszlopos). **i18n** 26 új kulcs (`fe.pm.payRow`/`fe.pm.rowNotePrefix` + `fe.dk.*` RO-alap + HU).
5. **Teszt** (`tests/integration/driver-earnings-payments.test.js` +10 új eset: `earningCreate` új `driver_earning_kinds` SELECT-tel a mock-láncban, egyéni kind elfogadás, migráció-hiány fallback, `earningKindList/Create/Delete` szerep-kapu + validáció + cross-tenant védelem). **1043 Jest zöld** (1033 → 1043). Cache-bust `?v=20260902kinds` (admin/manager: style.css + i18n.js + fleet-extra-v2.js).

---

## 2026-09-01 — Fuvar-kezelés tábla mobilon MINDENKINEK kártyás (nem csak sofőr-módban)

**Gyökér:** a Fuvar-kezelés (`orders-list`) táblázata mobilon (≤1024px) tovább ült a vízszintesen görgethető „Excel-nézetben" — az oszlopok szűken átcsúsztak egymáson, alig lehetett kiolvasni. A kártyás nézet MÁR MEG VOLT ÍRVA a CSS-ben, de `body.vs-dm` (sofőr-mód) scope-ba zárva → csak akkor élt, ha a felhasználó a 🚚 sofőr-mód kapcsolót aktiválta.

1. **`public/style.css`** — a `@media (max-width:1024px)` kártyás blokkról leszedve a `body.vs-dm` gate → minden admin/manager látja a kártyás nézetet mobilon. Asztali (>1024px) nézet VÁLTOZATLAN → megmarad az Excel-jelleg (méretezhető, átrendezhető oszlopok, tömeges kijelölés).
2. **Bal akcens-csík** hozzáadva a mobil kártyákhoz fuvar-státusz szín szerint (`vsl-orow-ok/warn/info/err/park/wh` → zöld / sárga / kék / piros / teal / narancs) — konzisztens a Vezérlőpult „Legutóbbi fuvarok" kártyás nézetével.
3. **Mobil finomságok**: keret 1.5px kontrasztosabb (`#e2e8f0`); a `.col-resizer` (oszlop-átméretező fogantyú, asztali funkció) mobilon `display:none` — nem zavarja a kártyát; az id-cella monospace + 15px → a CMD-YYYY-XXXX azonosító nem törik 2 sorra.
4. **Nincs JS/HTML változás** — a `data-label` attribútumok, `renderFilteredOrders` és a többi funkció (státusz-dropdown, ⋯ menü, oszlop-drag-resize, tömeges kijelölés) érintetlen. Tisztán CSS-only kör.
5. **Cache-bust** `?v=20260901ordcard` (admin/manager: style.css). **1033 Jest zöld** (nincs regresszió, CSS-only változás).

---

## 2026-09-01 — Vezérlőpult „Legutóbbi fuvarok" — kártyás + felrakó cím + kliens + kattintható milestone-idővonal

**Gyökér:** a Vezérlőpult „Legutóbbi fuvarok" táblája a fuvar CMD-azonosítójával kezdődött (érdektelen), az útvonalból csak az „úticélt" mutatta, a megbízót (client) sehol nem jelezte, és a fuvar-státuszból csak a nyers szó látszott — nem volt látható, hogy az adott aktív fuvar épp hol tart. Telefonon a táblázat oszlopai átcsúsztak egymáson (screenshot-jelöltekkel).

1. **`handlers/dashboard.js` `getRecentOrders` bővítés** — az opcionális oszlopokat (`fuvar_no`, `sosit_incarcare_at`, `incarcat_at`, `sosit_descarcare_at`, `descarcat_at`) `to_jsonb(o) ->> 'kulcs'` mintával olvassuk (hiányzó oszlop → NULL, nem exception); új mezők: `client` (megbízó), `data_incarcare` / `data_descarcare` (tervezett dátumok), `fuvar_no` (ember-olvasható). Ez a UI kártyás nézetéhez elegendő adatot ad.
2. **`public/console-shared.js` `loadDashRecentOrders` teljes átírás** — a `<table>` helyett kártyás lista (`.dro-card`): fejléc (📍 felrakó cím → 📍 lerakó cím + dátum), meta-sor (🏢 megbízó · 👤 sofőr · #CMD-2026-XXXX), lábléc (státusz-pilula + ▾ toggle). A kártyák bal-akcens-csík színe a fuvar-státusztól függ (zöld = Finalizat, sárga = In Curs, kék = Alocat, piros = Anulat/Disponibil). XSS-mentes: minden felhasználó-adat `esc()`-elve, milestone-adat globális gyorsítótárban (index-alapú).
3. **Kattintható kártya → lenyíló milestone-idővonal** (akkordeon: egyszerre EGY nyitva). Új globális `toggleDashOrder(idx)`: a 4 fix milestone-lépést jeleníti meg (📍 odaért felrakóhoz / 📦 felrakva / 📍 odaért lerakóhoz / ✅ lerakva) idővonalon: elvégzett lépés zöld akcens + kipipálva + időbélyeggel; a **következő** lépés (ha aktív fuvar) narancs pulzáló keret + „ez jön" felirattal → az admin egy pillantással látja, épp hol tart a sofőr. Tervezett fel-/lerakási dátumok is látszanak. Lábléc-gomb: „Megnyitás a fuvar-kezelésben →".
4. **CSS** (`style.css` végén ~140 sor, `#dashRecentOrdersBody` scope): kártya-hover elmozdítás, `is-open` állapot indigó vastag keret, dro-tone akcens-csík (4 státusz-szín), milestone-lépések színes ikon-körökkel, done/next/todo állapot-stílusok, reszponzív (≤640px: cím max-width 180px, meta-id lekerül a jobb szélről). Világos + sötét téma külön.
5. **`admin.html` + `manager.html`**: a régi `<table id="dashRecentOrders">` markup helyett `<div id="dashRecentOrdersBody" class="dro-list">` — a JS renderli a kártyákat. **i18n** 8 új `dash.ms.*` kulcs (RO-alap + HU). Cache-bust `?v=20260901dashcards` (style.css + i18n.js + console-shared.js).
6. **Teszt** — `tests/integration/dashboard-stats.test.js` +2 új eset: (a) SELECT tartalmazza `loc_incarcare` + `client` + 4 milestone-oszlopot `to_jsonb`-vel + `company_id`-szűrő; (b) válasz-mezők (a kliens innen renderel — regresszió-őr). **1033 Jest zöld** (1031 → 1033, +2 új).

---

## 2026-09-01 — ÚJ: AI-scannelt bonok nyilvántartása (☁️ csak felhőben vs 📄 menetlevélben)

**Gyökér:** a sofőr fényképezett bonja + AI-kiolvasott mezői eddig KIZÁRÓLAG a telefon localStorage-ában éltek, amíg a sofőr be nem illesztette a menetlevélbe. Az admin/manager nem látta, hogy a sofőrnek van-e olyan bonja, amit már kifényképezett + AI kiolvasott, de még nincs menetlevélben (pl. útközben, este). Ezek a Sofőr-aktivitás nézetből is hiányoztak.

1. **`db/driver-receipt-scans.sql`** (ÚJ, idempotens): `driver_receipt_scans` tábla — kind (fuel/purchase/other), AI-kivont mezők JSONB-ben, opc. 128px thumbnail (nem a teljes kép — adat-minimalizálás), status (pending / attached / deleted), waybill_id ha attached, teljes életciklus-időbélyegek. Multi-tenant + indexelt.
2. **`handlers/receiptScan.js`** — a `scanReceipt` a sikeres AI-kiolvasás után best-effort INSERT-el egy `status='pending'` sort, és a `pending_id`-t visszaadja a kliensnek. Ha a tábla nem létezik (migráció nem futott le), a scan-válasz akkor is `ok=true` — csak a nyilvántartás marad ki. Új RPC-k: `listPendingReceipts` (Sofer csak sajátot, session-emailre kényszerítve; Admin/Manager email-paraméterrel a cégen belül), `attachPendingReceipt(id, waybill_id?)` (pending → attached; Sofer csak sajátot email-gate-tel a WHERE-ben, Admin/Manager cégen belül bármelyiket), `deletePendingReceipt(id)` (soft-delete pending-ből; már-attached sort NEM töröl — állapot-invariáns).
3. **`handlers/driverActivity.js`** — új sub-query a `driver_receipt_scans` táblára: a pending sorok `fuel_pending` / `purchase_pending` esemény-típusként kerülnek a timeline-ba (☁️ ikon + jelölés a fejlécben), az attached-ek normál `fuel` / `purchase` típussal + „📄 menetlevélben" badge-dzsel. A counts is bővítve (`fuel_pending`, `purchase_pending`) — a fejléc-számláló-chip azonnal jelzi az adminnak, hány pending van. Best-effort try/catch (régi cég-DB migráció-nélkül → üres lista).
4. **`public/sofer.js`** — `_scanReceiptTry` a 128px thumbnailt is elküldi (`thumb_b64` payload-mezőben, max ~150 KB — a teljes kép SOSEM megy DB-be); a válaszban kapott `pending_id`-t a localStorage queue-tétel mellé menti. `rrAccept` → best-effort `attachPendingReceipt` (pending → attached). `rrRemove` (a Discard hívja) → best-effort `deletePendingReceipt` (pending → deleted). Mindkettő `keepalive:true` — a szerver-oldali állapot mindig szinkronban a kliens-oldalival.
5. **`public/driver-activity.js`** — a timeline-esemény cím mögé színes badge kerül a scan-eseményekhez: `☁️ Csak felhőben (menetlevélben még nincs)` (borostyán) vagy `📄 Menetlevélben` (zöld). A fejléc-chip-sáv 2 új chip-je (`fuel_pending`, `purchase_pending`) narancs tónusú, ha van pending — vizuálisan azonnal látszik, ha egy sofőrnek „lebegő" bonjai vannak.
6. **CSS + i18n** — `.da-scan-pending` / `.da-scan-attached` badge + `.da-cnt-warn` chip-tónus + pending idővonal ikon-kör sárga akcens (világos + sötét téma). 5 új `da.*` + `nav`-mentes i18n kulcs (RO-alap + HU).
7. **Adatvédelem** — a THUMBnail is opcionális (NULL-ozható); a teljes kép soha nem kerül DB-be (memóriában csak a Gemini-hívás alatt él). Cross-tenant védelem: minden SQL `company_id`-szűrt, Sofer email-gate a WHERE-ben. Audit: `receipt.scan` / `receipt.attach` / `receipt.delete` (metaadat, semmi kép).
8. **Teszt** — `tests/integration/driver-receipt-scans.test.js` (+10 új eset: scanReceipt INSERT sikeres + DB-hiba tolerancia; attach Sofer email-gate + Admin bypass + 0-sor kezelés; delete Sofer soft-delete + already-attached NEM törölhető + érvénytelen id; list Sofer sajátra kényszerítés + Admin email-param + status fehérlista). **1031 Jest zöld** (1021 → 1031, +10 új). Cache-bust `?v=20260901scan` (admin/manager/sofer: style.css + i18n.js + driver-activity.js + sofer.js).

---

## 2026-09-01 — FIX: Sofőr-aktivitás — a fő orders SELECT ne döntse le a nézetet ("Eroare de server")

**Gyökér:** a `getDriverActivity` fő `orders` lekérdezése direktben SELECT-elte az opcionális oszlopokat (`fuvar_no`, `sosit_incarcare_at`, `incarcat_at`, `sosit_descarcare_at`, `descarcat_at`, `handover_status/at/location`). Ha egy cég DB-jén valamelyik migráció még nem futott le (`db/order-fuvar-no.sql`, `db/order-driver-milestones.sql`, `db/cargo-handover.sql`), a Postgres `column "X" does not exist` hibát dobott → az outer catch az egész választ „Eroare de server"-re csavarta, a sofőrre kattintva üres jobb-panel volt.

1. **`handlers/driverActivity.js` átdolgozva RESILIENT módra** — minden aggregátor sub-query saját `try/catch`-ben (users cross-tenant check kivétel: ott „nem található" a helyes válasz). Az outer catch is részletes stack-trace-t logol szerver-oldalon.
2. **Fő `orders` SELECT: opcionális oszlopok `to_jsonb(o) ->> 'kulcs'` mintával** — így ha a `fuvar_no`/`sosit_*_at`/`incarcat_at`/`descarcat_at`/`handover_*` oszlopok NEM léteznek a DB-n, a mező NULL-ra esik és a lekérdezés fut tovább; direktben csak az abszolút stabil oszlopokra hivatkozunk (`id`, `company_id`, `email_sofer`, `status`, `client`, `loc_*`, `data_*`, `created_at`).
3. **`fuvarlevelek` (waybills) SELECT**: az `erkezes_dt`/`indulas_dt` opcionális oszlopok is `to_jsonb(f) ->> 'kulcs'` mintával; a rendezés a stabil `data_completare`-n megy. Az `order_ids @> to_jsonb($3::text[])` és `?|` egyszerre próbál (kompatibilitás a JSONB-formátumokkal).
4. **`documents` SELECT**: két lépcsős fallback — először közvetlen `company_id` szűrő; ha nincs oszlop (2026-07-16 előtti cég-DB), fallback `users`-join a sofőr-emailre → `company_id`-re. Az `order_id` is `to_jsonb`-ből olvasva.
5. **Diagnosztika**: minden sub-query saját `console.error`-ral logolja a hibaüzenetet a Render/Fly logokban (a kliens felé továbbra is csak generikus „Eroare de server" megy — nincs stack-trace szivárgás).
6. **Teszt** (`tests/integration/driver-activity.test.js` +1 új regresszió-őr): „resilience: az orders SELECT hasal → orders üres, DE a többi forrás fut és ok:true" — pontosan a bug-esetet fedi. **1021 Jest zöld** (1020 → 1021).

---

## 2026-09-01 — ÚJ: 🎬 Sofőr-aktivitás menü — kártyás timeline + fotó-galéria fuvaronként

**Gyökér:** eddig szétszórtan volt látható, hogy egy sofőr adott fuvaron mit fotózott, mit írt be, mit csinált — a menetlevél a Fuvarlevelek fülön, a fotók a fuvar-adatlap-modalon, az UIT-kódok külön panelben. Az admin/manager nem tudott egy oldalról rálátni a sofőr napjára/hetére. Kérés: új menüpont ahol egy sofőr összes aktivitását egyben lehet átfutni, kártyásan.

1. **Új menüpont** — **Flotta → 🎬 Sofőr-aktivitás** (`sofer-activity`, admin + manager, `feature-catalog.js`-be új kulcs, alapból BE). A régi entitás-adatlap-modal (fuvar-részletek) érintetlen marad — ez egy külön áttekintő nézet.
2. **Backend** — új `handlers/driverActivity.js` (`routes/execute.js`-be regisztrálva): **`getActivityDrivers(from,to)`** a sofőr-listához (avatar-hoz név/email, KPI-k: fuvarok, menetlevelek, km, feltöltött fotók, utolsó aktivitás dátum — Admin/Manager, cégre szűrt, három közös aggregátor lekérdezéssel); **`getDriverActivity(email, orderId?, from, to)`** kronológikus timeline egy sofőrre (opcionális egyetlen fuvarra szűkítve): milestone-ok (`sosit_incarcare_at`/`incarcat_at`/`sosit_descarcare_at`/`descarcat_at` a fuvar-időbélyegekből), menetlevél-beküldések + bennük tankolás + vásárlás sorok külön eseményként a saját dátumukon (`fuvarlevelek.alimentari`/`achizitii`), UIT-kódok (`order_uit_codes` a fuvar-listára szűrve), sofőr által feltöltött fotók (`documents` `email_sofer`-re + `company_id`-re szűrve, thumb + full URL a meglévő `/api/doc-download`-ra), határátlépések (`border_crossings` sofőr-emailre szűrve), bug-jelzések (`bug_reports`). **Cross-tenant védelem:** a sofőr `users.company_id = req.session.user.company_id` a válasz előtt (idegen cég sofőrje → 0 sor → „Soferul nu a fost gasit"). Best-effort try/catch az opcionális táblákra — séma-eltérés esetén üres tömb, a fő eredmény nem hasal el.
3. **Frontend** — új `public/driver-activity.js` (~380 sor, `window.DriverActivity` IIFE): **2-oszlopos kártyás layout** — BAL: sofőr-kártya lista keresővel + 4 KPI-vel + monogram-avatarral (determinisztikus hash-szín) + „🕐 utolsó aktivitás" relatív időbélyeggel (ma / tegnap / N napja); JOBB: kiválasztott sofőr fejléc (nagy avatar + kontakt + fuvar-választó legördülő + 8 db esemény-típus szűrő chip élő számlálóval, kattintva szűr), fotó-galéria grid (thumbnail-hover-emeléssel), **kronológikus timeline** függőleges idővonal-oszloppal + színes ikon-körökkel típusonként (📍 milestone-kék, 📄 menetlevél-indigó, ⛽ tankolás-borostyán, 🛒 vásárlás-rózsa, 📷 fotó-zöld, 🛣️ UIT-világoskék, 🛂 határ-narancs, 🐛 bug-piros, ⛔ áru-leadás-narancs), fuvar-tag pilulával ha releváns.
4. **Fotó-lightbox** — külön modal (`.modal-back` + `.modal`, projekt mintát követve): teljes-képernyős kép, ← → gombok a fotók között, „Megnyit új tabon" a `/api/doc-download`-ra, ESC / háttér-kattintás bezár.
5. **Időszak-kezelés** — fejlécen dátum-tartomány + gyors preset (📅 e hó / 📆 e hét); default: aktuális hó 1-e → hónap vége. A dátum-változás mindkét oszlopot újratölti.
6. **Kontrasztos + kártyás CSS** (`public/style.css` végén ~200 új sor, kizárólag `#driverActivityBox` + `#daLightbox` scope-ban): világos + sötét téma, kártyák 1.5px keret + shadow-lépcső, aktív sofőr-kártya indigó keret + halo, KPI-rács 4 oszlopban (mobilon 2), timeline függőleges vonal + ikon-körök hátszínezettek típusonként, fotó-grid `auto-fill(140px)`, reszponzív (≤960px → 1 oszlop, ≤640px → KPI 2×2 rács).
7. **i18n** ~30 új `da.*` + `nav.driverActivity` kulcs (RO-alap + HU). Cache-bust `?v=20260901daact` (admin + manager: style.css + i18n.js + új driver-activity.js).
8. **Nincs új tábla, nincs séma-változás** — pure read-only aggregátor a meglévő táblákból.
9. **Teszt** — `tests/integration/driver-activity.test.js` (+10 új eset: szerep-kapu Sofer-tiltás, `getActivityDrivers` üres cég + tartomány-átadás + KPI összefésülés 3 aggregátorból + company_id-szűrt Sofer WHERE; `getDriverActivity` üres email + cross-tenant védelem + teljes timeline 8 forrásból 12 eseménnyel DESC rendezve + opcionális táblák hibája → ok:true üres tömbökkel). **1020 Jest zöld** (1010 → 1020, +10), require-sweep 137 modul 0 hiba.

---

## 2026-09-01 — ÚJ: Sofőr-elszámolás 2.0 — járandóság + kifizetés (EUR/RON + BNR) kártyás felületen

**Gyökér:** a Sofőr-elszámolás (decont) eddig csak a menetlevél-alapú kassza-egyenleget (kiadott előlegek + készpénzes költések + diurna napok) mutatta. Nem lehetett kézzel beírni bónuszt / prémiumot / egyedi diurnát („3× 10 EUR bónusz + 6 nap × 70 EUR/nap diurna"), nem lehetett külön nyilvántartani a járandóságot és a tényleges kifizetést, és nem lehetett egy kattintással részlegesen vagy teljesen kifizetni. Kellett EUR/RON választás is, és hogy a BNR-árfolyam a **kifizetés pillanatában** mentődjön a rekordba.

1. **`db/driver-earnings-payments.sql`** (ÚJ, idempotens): két új tábla — `driver_earnings` (amivel a cég TARTOZIK a sofőrnek: kind + label + quantity × unit_amount + currency, EUR|RON, `total_amount` a szerver által számolva) és `driver_payments` (amit ténylegesen KIFIZETETT: amount + currency + `bnr_rate` a BNR-ből + `amount_ron` a kifizetéskori árfolyamon + method: cash|bank|card|other + note). A régi `driver_advances` érintetlen (visszamenőleg működik).
2. **`handlers/fleetCompliance.js`** 7 új RPC (Admin/Manager, cégre szűrt, paraméteres SQL, audit): `earningList` / `earningCreate` (kind fehérlista: bonus|diurna|per_diem|salary|premium|holiday|other, cross-tenant védelem a sofőr `company_id` ellenőrzésével a beszúrás ELŐTT, total mindig szerver-oldalon szorzódik → a klienstől kapott érték nem hihető) / `earningDelete`; `paymentList` / `paymentCreate` (a `services/bnr.js` `fetchBnrEurRon`-jából BNR-árfolyam mentése, EUR-nál `amount_ron = amount × bnr_rate`, RON-nál `amount_ron = amount`; method fehérlista → ismeretlen érték `cash`-re) / `paymentDelete`; `getDriverBalance` (járandóság - kifizetés valuta szerint + kombinált RON-egyenleg a MAI BNR-en informatívan). Nincs cross-tenant szivárgás (WHERE `id=$1 AND company_id=$2`).
3. **UI kártyás decont overhaul** (`public/fleet-extra.js` `loadDecont`/`dcLoad` teljesen átépítve, ~500 új sor a KÖZÖS blokkban): fejléc-kártya sofőr-választó + időszak + **élő BNR-árfolyam** sáv; egyenleg-csempék (6 db: járandóság EUR + RON, kifizetve EUR + RON, **hátralék EUR + RON** akcens-csíkkal — piros ha tartozik, zöld ha túlfizetés); két nagy gomb **💵 Részleges** és **✅ Teljes kifizetés**; járandóság-felvitel kártya (kind + label + dátum + qty + unit + currency + note, **live-számoló** `qty × unit = total`, típus szerint intelligens EUR/RON alapérték); két oszlopban a járandóság-lista + kifizetés-lista színes kind-pilulákkal és method-pilulákkal, a kifizetés-lista a mentett BNR-árfolyammal + RON-ekvivalenssel; a legacy menetlevél-blokk (előlegek + készpénz + diurna) a végén megmarad.
4. **Kifizetés-modal**: dedikált teljes-képernyős modal a projekt `.modal-back`/`.modal.glass` mintáján; balra a hátralék EUR + RON kiemelten; jobbra dátum + valuta + összeg + módszer + megjegyzés; **live BNR-előnézet** (EUR beírásra „≈ X RON" a mai BNR-en); teljes kifizetés módra alapból a hátralék automatikusan kitöltve. Egyszeri koppintással rögzít.
5. **Kontrasztos + kártyás CSS** (`public/style.css` végén ~200 új sor, kizárólag `#decontBox` + `#dcPayModal` scope-ban): 6-csempés egyenleg-rács tone-akcens-csíkokkal (ok/warn/danger/info), színes kind-pilula (bonus→borostyán, diurna→kék, per_diem→indigó, salary→zöld, premium→rózsa, holiday→piros, other→szürke), method-pirula, világos + sötét téma egyaránt kiszolgálva, reszponzív (≤640px: 2 oszlopos csempe-rács, ≤420px: 1 oszlop).
6. **i18n** 70+ új kulcs (`fe.dc.bnr*/legacyTitle/balEur/balRon/balCombined`, `fe.de.*` — új-járandóság kártya, kind katalógus + placeholder, `fe.pm.*` — kifizetés modal + lista + method fehérlista), mind RO-alap + HU.
7. **Multi-tenant + input-validáció végig ellenőrzött:** kind + method + currency fehérlista, escape/hossz-korlát (label 120, note 500), NaN védelem (`Number.isFinite`), a kliens-küldte total sosem hasznosul (szerveren szorozzuk), cross-tenant sofőr → 0 sor + „Soferul nu a fost gasit". BNR-hívás best-effort (nem elérhető → `bnr_rate = null`, a kifizetés akkor is mentődik).
8. **Teszt** — `tests/integration/driver-earnings-payments.test.js` (+13 új eset: szerep-kapuk, üres email, cross-tenant védelem, érvénytelen mennyiség, kind fehérlista → other, szerver-oldali total-szorzás, BNR mentés + EUR→RON konverzió, RON alapérték BNR nélkül, method fehérlista, egyenleg + kombinált RON, list company_id-szűrt WHERE, delete cross-tenant védelem). Cache-bust `?v=20260901decont2` (admin.html + manager.html: style.css + i18n.js + fleet-extra.js). **1010 Jest zöld** (997 → 1010, +13), require-sweep 136 modul 0 hiba.

---

## 2026-08-27 — FIX: Fuvar-wizard autocomplete-választás — a talalat írja felül az OC.stops állapotot (ne csak az input.value-t)

**Gyökér:** a sofőr/manager azt jelezte, hogy a fuvar-kiírás Step 2-n a felrakó/lerakó cím-mezőnél az autocomplete-találatra kattintva az input mezőn LÁTSZIK a helyes teljes cím (pl. „Întorsura Buzăului, Întorsura Buzăului, Covasna, RO"), DE a Step 6 (Ellenőrzés) csak a beírt szöveget mutatja (pl. „intorsura b"). Ugyanígy a ⭐ mentett helyek pickerénél.

**Ok:** a `vsAttachAutocomplete` (`public/console-shared.js`) `mousedown`-jában az `input.value = el.getAttribute('data-label')` PROGRAMOZOTT értékadást csinál, ami — az HTML5 spec szerint — **nem trigger-el `input` eventet**. A `public/order-wizard.js` `_renderStopsList()` (l. 536) viszont az `input` eseményre bindolja az `OC.stops[i].loc = loc.value` szinkront → a wizard-állapotban a KÉZI beírás marad, a `_commitStopsToLegacy()` a régi értékkel dolgozik, és a review + a mentett fuvar is a rossz értéket kapja.

**Fix — közös autocomplete-motor bővítése (érinti a wizard step 2 stopjait ÉS a klasszikus fuvar-kiírás/szerkesztő top-mezőit):**
- **`public/console-shared.js`** `vsAttachAutocomplete` mousedown-jában: az `input.value` beállítása után `dispatchEvent(new Event('input', {bubbles:true}))` + `change` — a külső listenerek (`OC.stops[i].loc = value`, `draftSave`, `orderRouteRecalc`) magától lefutnak a helyes új értékkel. A saját input-listenerünket új `_vsAcSuppress` flag védi a rekurzió + `_vsLat` törlés + fölösleges fetch ellen (elején: `if (input._vsAcSuppress) return;`).
- **`public/fav-locations.js`** `attachPicker` mousedown-jában UGYANEZ (a ⭐ mentett helyek pickerénél is), az `_vsAcSuppress` flag ugyanúgy védi a közös autocomplete-motort.

**Cache-bust** `?v=20260827acfix` (console-shared.js + fav-locations.js + style.css + i18n.js). **997 Jest zöld** (nincs regresszió; a fix additív, csak új default-hamis flag-et vezet be és 1 új dispatch-hívást tesz a MEGLÉVŐ pick-branchbe). Csak megjelenés / helyes állapot-szinkronizáció, DB nem érintett.

---

## 2026-08-27 — Alvállalkozó űrlap: ANAF-gomb + Reg.Com. + Adresa mezők (mint az ügyfélnél)

**Gyökér:** a Comanda de Transport-kör (PR #379) hozzáadta a `carriers.reg_com` + `carriers.adresa` oszlopokat a DB-hez, DE az admin/manager alvállalkozó űrlapján nem volt sem ANAF-gomb, sem szerkeszthető mező ezekhez → az új alvállalkozónál kézzel kellett átvezetni a CUI + Reg.Com. + Adresa adatokat (miközben az ügyfél-oldalon már régóta van ANAF-lekérdezés). Kérés: legyen az alvállalkozó felvitelnél is ANAF-gomb, mint az ügyfélnél.

**Változás — közös REST-végpont újrahasználva, nincs új handler:**
- **`public/console-shared.js`** — a Külső sofőrök fül alvállalkozó űrlapja bővítve: (a) új `Nr. Reg. Com.` mező (`caRegCom`) a CUI mellett; (b) új teljes-szélességű `Adresa` mező (`caAdresa`); (c) a CUI mező mellé `ANAF` gomb + státusz-sor. Új `carrierAnafLookup()` — a MEGLÉVŐ `/api/clients/anaf` REST-végpontot hívja (a `services/clients.js` `anafLookup` közös, ANAF v9 API), és a válasz `name/regCom/address/phone` mezőit tölti elő a formra. Nem-destruktív: csak ÜRES mezőt ír (a kézi módosításokat nem írja felül). Duplakattintás elleni gomb-zár, TVA/aktivitás státusz-jelzés (zöld/piros/borostyán színnel).
- **`handlers/carriers.js`** — `carrierSave` bővítve `reg_com` + `adresa` mezőkkel (INSERT + UPDATE ágakban); mind a paraméteres SQL, mind a mező-fehérlista tiszteletben tartva. A `carrierList` már `SELECT c.*`, tehát a mezők automatikusan visszajönnek (az `_carriersCache` alapján a `carrierEditUi` előtölti).
- **A Comanda de Transport (PR #379)** azonnal profitál: az ANAF-ból lekért adatok az `orderAssignmentGet` `carrier` snapshotjába kerülnek, és a PDF-be automatikusan.

**i18n** 8 új `cs.ca.*` kulcs (RO-alap + HU): `regCom`, `adresa`, `anafHint`, `anafFetching`, `anafFilled`, `anafNotFound`, `anafError`, `cuiRequired`. **Cache-bust** `?v=20260827canaf` (i18n.js + console-shared.js + style.css). **997 Jest zöld** (996 → 997, +1 új eset a `carriers.test.js`-ben: reg_com + adresa mezők INSERT-jének regressziós védelme).

---

## 2026-08-27 — ÚJ: Comanda de Transport (megbízás) — kártyás wizard + PDF-előnézet + cég-pecsét

**Gyökér:** külsős (Extern) és sofőr-nélküli fuvarnál eddig nem volt bekötött módja annak, hogy a diszpécser hivatalos megrendelőt/megbízást (Comanda de Transport) küldjön az alvállalkozónak. A felhasználó a saját sablonját (4 oldalas VallorSoft Comanda de Transport) küldte referenciának — a rendszer most ezt reprodukálja, a fuvar-adatokat előtölti, a szerkeszthető mezőket kártyás wizardban (a fuvar-kiírás vizuális mintáját követve) kéri, és a PDF-et élő előnézettel + a fuvar dokumentumaihoz csatolva állítja elő.

**Új infra:**
- **`db/order-assignments.sql`** (ÚJ, idempotens): `order_assignments` tábla — egy fuvarhoz egy megbízás (`UNIQUE (order_id)`), `number_source` (`'auto'|'custom'`) + `custom_number`, `carrier_id` + `carrier_snapshot` JSONB, `price`/`currency`/`payment_term_days`, mind a többi mező `fields` JSONB-ben (stops per stop_id, vehicle: tip_camion + truck_kinds + DA/NU flags + alte_specificatii, driver: name+phone), `rendered_pdf_base64` + `signed_pdf_base64` (client-side pdf-lib-bel).
- **`db/carriers-reg-com-adresa.sql`** (ÚJ, idempotens): `carriers.reg_com` + `carriers.adresa` — a bal felső fejléc-blokkhoz hiányzó két mező.
- **`db/company-branding-stamp.sql`** (ÚJ, idempotens): `company_branding.stamp_base64` + `stamp_mime` — cég-szintű körpecsét (a per-user `stamps` táblát NEM érinti — az a menetlevél-aláírás pecsétje).
- **`routes/client-mail.js`**: új `/api/branding/stamp` GET/POST/DELETE (a logó-mintát követve, multi-tenant).

**Handler (`handlers/orderAssignment.js`, registry-be regisztrálva):** `orderAssignmentGet` (előtöltő snapshot: fuvar + carrier join + stops + companies + company_branding logo/stamp jelző + meglévő megbízás), `orderAssignmentCarriers` (aktív cég-carrier lista), `orderAssignmentSave` (upsert + mező-fehérlista + `fields` JSONB méret-korlát 32 KB + PDF méret-korlát ~3 MB + cross-tenant védelem), `orderAssignmentGetPdf`, `orderAssignmentSaveSigned` (aláírt+lepecsételt PDF a meglévő `buildSignedPdf` mintán), `orderAssignmentAttachToDocs` (a kész PDF-et a fuvar `order_documents` közé is teszi), `orderAssignmentDelete`. Mind Admin/Manager, `company_id`-szűrt, paraméteres, audit-naplózott. **Csak Extern/sofőr-nélküli fuvarra** — a szerver a fuvar `email_sofer`-t is ellenőrzi (defense in depth).

**Kliens (`public/order-assignment.js`, kb. 620 sor):** teljes képernyős modal, benne a fuvar-kiírás (`.oc-step-card` / `.oc-progress` / `.oc-nav`) vizuális mintáját követő **6 lépéses kártyás wizard**: 📋 Alap-adatok (Comanda Nr. auto/saját váltó, alvállalkozó legördülő az `orderAssignmentCarriers`-ből, ár + pénznem + fizetési határidő) · ⬆️ Felrakási pontok (minden `order_stops` pickup önálló kártya: adresa/firma read-only + interval/paleti/tip_palet/kg/metri/referinta/instructiuni szerkeszthető) · ⬇️ Lerakási pontok (ugyanígy delivery stopokra) · 🚛 Jármű + felszerelés (TIP Camion szabadszöveg + Standard/Mega/Frigo/Prelata/… kamion-típus chipek + 9 DA/NU flag + alte specificatii) · 👤 Sofőr (név + telefon) · 📄 Ellenőrzés + PDF (💾 Mentés + letöltés · 💾 Csak mentés · 📎 Csatolás a fuvarhoz · ✉️ E-mail alvállalkozónak · 🗑 Megbízás törlése). A PDF-render `pdf-lib`-bel (már betöltve a admin/manager.html-ben) 4 A4 oldal: fejléc + INCARCARE/DESCARCARE per stop + DETALII + T&C 1–5 + 5–10 + Tarif + Termen + záró aláíró blokk pecséttel; a cég logója + pecsétje a `company_branding`-ból automatikusan. A Metri Podea alap FTL→13.6 m; LTL→a fuvar `hossz_cm/100`. **Élő PDF-előnézet** a Step 6 iframe-jében.

**UI-bekötés (`public/console-shared.js`):** új `📄 Megbízás (Comanda de Transport)` gomb a fuvar `⋯` menüben — CSAK ha `!c.email_sofer` (nincs belső sofőr kiosztva). A gomb `OrderAssignment.open(orderId)`-t hív.

**Cég-pecsét feltöltés (`public/company-settings.js`):** a Beállítások → Cég & arculat panelen a logó mellé bekerült a „Céges pecsét" mező (`csStampFile`/`csStampImg`/`csStampDel`), `uploadStamp`/`delStamp` a `/api/branding/stamp` REST-en. A `getCompanySettings` handler bővítve `hasStamp`/`stampMime`-mel. A meglévő logó-feltöltés + `stamps` (per-user) tábla érintetlen.

**Cache-bust:** `?v=20260827oa` (style.css + i18n.js + console-shared.js), `?v=20260827oa` (order-assignment.js ÚJ), `?v=20260827stamp` (company-settings.js). **996 Jest zöld** (981 → 996, +15 új eset `tests/integration/order-assignment.test.js`: szerep-kapuk, tenant-izoláció, cross-tenant védelem, csak Extern/sofőr-nélküli szűrés, mező-fehérlista, custom_number validáció, INSERT/UPDATE ágak).

**Multi-tenant + biztonság:** minden lekérdezés paraméteres + `company_id`-szűrt; a fuvar-tulajdon a save/get/attach ELŐTT ellenőrzött (a #94 audit tanulsága szerint); a `fields` JSONB fehérlistázva (`TRUCK_KINDS`/`FLAG_KEYS`/`STOP_FIELDS`); a PDF/rendered_pdf_base64 méret-korlátos (~3 MB); a szerver a `pdf-lib`-et NEM használja (klienses render), így nincs új npm-függőség.

**Utólagos kör (kérésre):** minden szerkesztő-mező egyetlen wizard-felületen, a fuvar-kiírás kártyás mintáját követő stílusban, erős kontraszttal (CSS `.oa-*` szabályok a `style.css` végén, additív blokk).

---

## 2026-08-26 — Sofőr főoldal duo-kártya finomítás + PWA-visszatérés session-overlay

**Két sofőr-visszajelzés a #377 kör után:**
1. **Duo-kártya vonal-eltolódás + túl magas:** a `border-right` a bal fél-kártyán 1px-t elvett a bal oszlopból (a `grid-template-columns: 1fr 1fr` a rács szélességét egyenlőre osztotta, de a border ezt aszimmetrikussá tette); plusz a `padding: 10px 12px` + 44px ikon együtt túl magas kártyát adott.
2. **PWA-visszatérés élő adathoz:** a sofőr PWA-ból kilépve és később visszalépve gyakran a cache-elt régi állapotot látta ("offline" érzés). Kellett egy garantált friss-adat-kérés a visszatéréskor.

**Változás:**
- **`public/sofer.css`**: a `border-right` helyett `.sofer-nav-card.sofer-nav-duo::after` pseudo-elem — `position: absolute; left: 50%; top: 12%; bottom: 12%; width: 1px; transform: translateX(-0.5px)` → a rács szélessége 50-50 marad, a vonal pontosan az 50%-nál (nem érinti az oszlopokat, nincs 1px eltolás). Wrapper `min-height: 58px; max-height: 62px` (74→62); ikon `44×44` → `40×40`; fél-kártya padding `10px 12px` → `6px 10px`. Kompakt, harmonikus.
- **`public/session-guard.js`**: új `hiddenAt` időbélyeg + `HIDDEN_MIN_RECOVER_MS = 30 * 1000` küszöb. A `visibilitychange` → `hidden` ágon rögzítjük a hidden-be-kerülés idejét; a `visible` ágon, ha `VS_INAPP_SESSION_RECOVER` (csak sofőr!) ÉS a hidden-ben töltött idő ≥30 mp → mindenképp `_tryInappRecover('resume')` (az overlay felugrik). Rövid háttér-villanás (push, app-switch <30 mp) nem trigger. Nem-sofőr felületet (admin/manager/developer) nem érint.
- **`public/sofer.js`**: `__vsShowSessionOverlay` a `resume` reason-t is kezeli.
- **`public/i18n.js`**: új `sof.sess.resume` (RO+HU): „🔄 Visszatértél az apphoz — friss adatért koppints a Frissítésre.".

**Cache-bust:** `?v=20260826duofix` (i18n.js + sofer.js + sofer.css + session-guard.js). **981 Jest zöld**, nincs regresszió. A Frissítés gomb változatlan — `window.location.reload()`, ami a network-first service worker miatt friss HTML+JS-t kap, tehát friss fuvar-adatot is.

---

## 2026-08-26 — Sofőr főoldal: Bemutatás + Cégadatok EGYETLEN kártya (közös keret + halvány elválasztó)

**Kérés:** a két különálló gomb kerete olvadjon össze, nézzen ki egy nagy gombként, csak középen egy halvány vonal válassza el (dizájnosabb).

**Változás:**
- `public/sofer.html`: a két `.sofer-nav-card` (`#soferTourNavCard` + `#soferCompanyInfoCard`) egy közös `<div class="sofer-nav-card sofer-nav-duo">` wrapperbe került, benne két `<div class="sofer-nav-half">`. Az ID-k a fél-kártyákra kerültek, így az `onclick` és az ikon-szín szabályok érintetlenek.
- `public/sofer.css`: új `.sofer-nav-duo` szabályok — a wrapper viszi a keretet + shadow-t + sheen-t; a `.sofer-nav-half` csupasz háttéren ül, ikon BAL + felirat KÖZÉPEN elrendezéssel. Elválasztó: `border-right: 1px solid rgba(148,163,184,0.35)` a bal fél-kártyán (nem rács-gap → a keret tömör marad). Hover: halvány kék háttér (`rgba(59,130,246,0.05)`); active: scale(0.965) + kissé sötétebb bg — a scale a fél-kártyán fut, nem az egészen (különben mindkét gomb együtt villanna).
- Ikonok: bemutató **kék→indigó** (`--sof-primary` → `--sof-accent`), cégadatok **teal→zöld** (`#0d9488` → `#059669`) — első ránézésre elválik a két akció, holott közös keret.
- Mobil-optimalizálás: `@media (max-width: 380px)` — 8px padding + 14px felirat, hogy a szoros telefonon se szoruljon szét.

**Cache-bust:** `?v=20260826cegduo` (sofer.html: i18n.js + sofer.js + sofer.css). **981 Jest zöld** (nincs regresszió). Csak megjelenés-változás, funkció-érintetlen.

---

## 2026-08-26 — Sofőr főoldal: új „🏢 Cégadatok" gomb + számlázási/azonosító mezők (vásárlásnál számlához)

**Gyökér:** a sofőr vásárláskor gyakran nem tudja fejből a cég CUI-ját, Reg.Com. számát vagy IBAN-ját — kellett egy gomb, ami egy kattintással előhozza a cég ÖSSZES számlázási adatát vágólapra másolható formában. A "🎓 Bemutatás" gomb eddig teljes szélességű sáv volt (grid-column: 1/-1) — most fél szélességű, mellette az új "🏢 Cégadatok" gomb.

**Új mezők (`db/company-invoice-info.sql`, idempotens):** `companies.cui/reg_com/euid/adresa/iban/banca/capital_social/tva_platitor/website`. A `nev/igazgato_nev/email_contact/telefon` már eddig is megvolt. Új mezők mind opcionálisak (NULL) — a meglévő cégeket nem töri.

**Handler (`handlers/companySettings.js`):**
- **`getMyCompanyInfo`** (ÚJ, Sofer|Admin|Manager) — read-only, `req.session.user.company_id` szerint tenant-szűrt; visszaadja az összes hivatalos adatot a sofőr modaljához. Az `eur_ron_rate`, PDF-fejléc, logó, menetlevél-prefix szándékosan NEM kerül át (nem a sofőr dolga).
- **`getCompanySettings`** kibővítve az új mezőkkel az Admin/Manager panelhez.
- **`saveCompanySettings`** kibővítve — `hasOwnProperty` alapon csak azt írja, amit ténylegesen küldünk; IBAN normalizálás (uppercase, csak alfanumerikus), TVA három-állapotú (true/false/null). Audit `changedFields` mezővel.

**Sofőr UI (`public/sofer.html` + `sofer.js` + `sofer.css`):**
- Új `#soferCompanyInfoCard` nav-kártya (teal→zöld akcens, megkülönböztetve a bemutató kék→indigo színétől).
- A `#soferTourNavCard` `grid-column: 1/-1` override VISSZAVÉVE → a Bemutatás + Cégadatok gomb PÁROSAN fér el a 2-oszlopos rácsban.
- Új `#companyInfoModal` — a `sof-modal` mintát követi (backdrop-blur + fehér kártya), scrollozható, ci-row-elrendezés (címke + érték + 📋 másoló gomb per mező).
- `openCompanyInfo()` / `closeCompanyInfo()` / `_ciRenderCard()` / `ciCopy(field)` — a másoló gomb a meglévő `soferCopy` mintát követi (Clipboard API + textarea fallback).
- Cache-bust `?v=20260826cegadat` (i18n.js + sofer.js + sofer.css + sofer.html scriptjei).

**Admin/Manager UI (`public/company-settings.js`):** a Beállítások → Cég & arculat panel új „🧾 Számlázási adatok" + „📞 Kapcsolat" szekciókkal — CUI/Reg.Com./EUID/TVA-fizető/Capital social/Website + Adresa (textarea) + IBAN/Bank + Ügyvezető/E-mail/Telefon. Csak Admin írhat (Manager csak megnéz, mint eddig). Cache-bust `?v=20260826cegadat` (admin.html + manager.html).

**i18n (`public/i18n.js`):** 20 új `sof.ci.*` kulcs (RO-alap + HU) + 15 új `comset.inv.*` kulcs (RO-alap + HU). A `sof.ci.tvaYes/tvaNo` labeleket az admin form is használja a `<select>` opcióiban.

**Teszt:** **981 Jest zöld** (nincs regresszió), 135 require-sweep zöld. A meglévő `tests/integration/company-settings.test.js` 25 esete zöld (a `hasOwnProperty`-alapú részleges update visszafelé kompatibilis: ha a kliens csak a régi mezőket küldi, az új mezők érintetlenek).

**Kapcsolódó fájlok:** `db/company-invoice-info.sql` (új), `handlers/companySettings.js`, `public/sofer.html`, `public/sofer.js`, `public/sofer.css`, `public/company-settings.js`, `public/i18n.js`, `public/admin.html`, `public/manager.html`.

---

## 2026-08-26 — Admin/Manager főmenü: világos + modern + kontrasztos + szimmetrikus sidebar + almenü-emojik eltávolítva

### Miért
Az admin/manager sidebar sötét (espresso/navy) volt, aszimmetrikus behúzásokkal és eltérő kontraszttal; az almenü-feliratok elején (📊/📥/🗑️/⏰/⛽/📝 stb.) színes emoji-ikonok versenyeztek a főmenü egységes monokróm SVG ikonjaival — vizuális zaj, kevésbé „profi”.

### Mit
1. **Új sidebar-arculat** (`public/style.css` fájl VÉGÉN, felülíró jogán él, ~170 sor, KIZÁRÓLAG `.sidebar`-ra szűkítve — más felületet és a sofőr-módot NEM érinti):
   - **Világos slate paletta**: háttér `linear-gradient(180deg,#f8fafc 0%,#eef2f7 100%)`, jobb szegély 1.5px `#cbd5e1` — felülírja a korábbi sötét/meleg `!important` blokkokat.
   - **Kontrasztos szöveg**: főmenü `#1e293b` (weight 600), almenü `#475569` (weight 500), aktív almenü `#3730a3` (indigó-900, weight 700), hover mindig `#0f172a`.
   - **Aktív főmenü** telített indigó gradiens (`#4f46e5 → #4338ca`) fehér felirattal + 10px indigó glow — jól kiugrik a világos alapból.
   - **Aktív almenü** világos indigó-tinta (`#e0e7ff`) + 3px bal akcent-csík (`#4f46e5`) — sofőr-mód azonos.
   - **Szimmetrikus ritmus**: minden főmenü 42px min-height + 11×13px padding, minden almenü 36px min-height + 8×12px padding; menü-csoport gap 2px; almenü indentálva 12px-en, saját `border-left:2px #e2e8f0` vezérlővonallal — professzionális egyenletesség.
   - **Chevron** kompakt (14px), halvány slate normál, sötétebb hover/nyitott állapotban; nyitott csoport-fejléc szubtilis háttér-tinta.
   - **Fókusz-gyűrű** (3px indigó, 28% opacity) minden interaktív elemen — billentyűzet-elérhetőség.
   - **Kilépés gomb + meBadge** világos tokenek (fehér bg + slate keret + `#0f172a` felirat).
   - **Görgetősáv** slate-en, visszafogott.
2. **Almenü-emojik eltávolítása** — `public/i18n.js` (RO+HU) + `public/admin.html` + `public/manager.html` fallback-szövegek:
   - Fuvarok: 🗑️/📝/📅/📋 kivéve (Törölt fuvarok · Árajánlatok · Tervezőtábla · Ügyfél kérések).
   - Flotta: ⏰/🔧/⛽ kivéve (Lejáratok · Szerviz & karbantartás · Üzemanyagkártya).
   - Pénzügy: 📤/📥/💱/📅 kivéve (Kimenő számlák · Bejövő számlák · BNR árfolyam · Fizetési ütemterv).
   - Dokumentumok: 📝/📦 kivéve (e-CMR · Raktár).
   - Statisztika: 📊 kivéve (Statisztika 2.0).
   - Adminisztráció: 🔐/🔔/✉️/📧 kivéve (Jogosultságok · Értesítések · Levél-napló · E-mail sablonok · E-mail szerkesztő & kiküldés). Manager: 📥 „E-mail feldolgozás" is emoji nélkül.
   - Beállítások: 👤/🏢/📄/💳/⭐ kivéve (Fiók · Cég & arculat · PDF-sablonok · Előfizetés · Kedvenc helyszínek).
   - A **főmenü monokróm SVG ikonjai VÁLTOZATLANOK** (Vezérlőpult, Fuvarok, Flotta, Pénzügy, Ügyfelek, Dokumentumok, Statisztika, Chat, Adminisztráció, Beállítások — mind currentColor, egységes vonalvastagsággal, aktívnál fehér).
3. **Cache-bust**: `admin.html`/`manager.html` `style.css` + `i18n.js` `?v=20260825ordfix2` → `?v=20260826navlight`.

### Fájlok
- `public/style.css` (+173 sor: új „Admin+Manager Sidebar" blokk a fájl végén).
- `public/i18n.js` (~24 `nav.*` kulcs — RO+HU emoji-strip).
- `public/admin.html` (~26 fallback szöveg + cache-bust).
- `public/manager.html` (~24 fallback szöveg + cache-bust).
- **Nincs séma-változás, nincs új szerver-út, nincs új handler.** Tisztán megjelenés.

### Teszt
- **981 Jest zöld** (61/68 suite, 45 skipped valós-DB). Nincs regresszió — a `data-tab` kulcsok, `pane`-ek, `toggleGroup`/`activateTab`/`applyFeatureFlags`/menü-logika mind érintetlen.

---

## 2026-08-25 — Fuvar-kiírás: wizard stop-scroll + autofill blokk + Kiosztás step 4 kontraszt + jármű-hozzáadás gomb (PR #369)

### Miért (4 sofőr-visszajelzés)
1. A step 2 „➕ Felrakó / ➕ Lerakó" kattintáskor az új stop-kártya NEM jött láthatóba (a step-váltás már középre görget, de a stop-hozzáadás nem).
2. A böngésző (Chrome/Safari) email + jelszó autofilt kínált a felrakó/lerakó CÉG és HELY mezőkön („mint a bejelentkezéskor").
3. A step 4 („Kiosztás") „SOFŐR TÍPUSA" 3 radio-label szövege (Belső/Külső/Sofőr nélkül) alig olvasható a light-témán.
4. A „SOFŐR TÍPUSA" alatti sofőr + jármű + pótkocsi választó listákban rákattintva „nem látszik egyértelműen hogy kilett választva" — csak halvány kék rendszer-highlight. Plusz: a régi „+ Új" kis kék gomb a `<label>`-en belül vertikálisan elnyújtotta a layoutot; kérés SZÉLESEBB de ALACSONYABB gomb „Jármű hozzáadás" / „Pótkocsi hozzáadás" felirattal + kompaktabb ritmus (nincs több nagy köz).

### Mit
1. **`public/order-wizard.js`** — új `_scrollToOpenStop()` helper (`requestAnimationFrame` + `scrollIntoView({block:'center'})`), hívva a `ocStopAdd` és `ocStopOpen` (akkordeon-nyit) után. A step 2 új stop-kártya mostantól automatikusan a képernyő közepére görget.
2. **Autofill BLOKK** — `autocomplete="off"` → `autocomplete="new-password"` (spec-alapú override, Chrome/Safari/Firefox respectelik) + `data-lpignore="true"` (LastPass) + `data-1p-ignore` (1Password) + `data-form-type="other"` (Chrome hint) + egyedi `name` attribútum (`vsord_*` / `vsoe_*` a jelszókezelő-minta-felismerés blokkolásához). Érintett mezők:
   - **Fuvar-kiírás pane** (`admin.html` + `manager.html`): `oClient`, `oLoad`, `oLoadFirma`, `oUnload`, `oUnloadFirma`, `oExternNume`, `oExternFirma`, `oExternTelefon`, `oCamionSearch`, `oRemorcaSearch`, `oInternSearch`, `oExternSearch`.
   - **Fuvar-szerkesztő modal** (admin+manager): `oeClient`, `oeLocInc`, `oeLocDesc`, `oeFirmaInc`, `oeFirmaDesc`, `oeNumeSoferExtern`, `oeFirmaExtern`.
   - **Dinamikus generátorok**: `order-wizard.js` `_renderStopsList` `oc-in-loc`/`oc-in-firma`; `console-shared.js` `addExtraStopRow` `oe-x-loc`/`oe-x-firma`.
3. **`public/style.css` — Kiosztás step 4 KONTRASZT + KIVÁLASZTÁS-KIEMELÉS** (a fájl végi additív blokk kiegészítése, `.pane[data-pane="orders-form"]` scope):
   - „SOFŐR TÍPUSA" 3 radio-label szövege az inline `color:var(--text)` = `#e9eef5` (majdnem fehér) felülírva `#0f172a`-ra (light) / `#f1f5f9`-re (dark), `font-weight:600`. Radio maga 20×20px + narancs accent.
   - `<select size>` listák (`#oInternDriver`, `#oExternSelect`, `#oCamionSelect`, `#oRemorcaSelect`) 2px keret + 12px sarok + 110px min-height; fókuszkor narancs keret + 4px 20% glow.
   - `option` sor padding 9×12px, 13.5px betű, 8px sarok; hover halvány narancs érintés.
   - **★ Kiválasztott sor** (`option:checked`) — feltűnő narancs→korall gradiens bg (`linear-gradient(90deg,#f6711e,#f6517b)`) + fehér `font-weight:800` szöveg + 2px narancs keret + baloldali fehér inset (`box-shadow:inset 4px 0 0 rgba(255,255,255,0.55)`) + `text-shadow`. Nem-kiválasztott sorokon diszkrét szürke bal-akcens (`inset 3px 0 0 rgba(148,163,184,0.35)`) → kártyaszerű ritmus. A `<option>` styling korlátozott, de `background`/`color`/`font-weight`/`border` MŰKÖDIK Chrome/Firefox/Safari-ban `size > 1` esetén.
4. **„+ Új" → „+ Jármű / Pótkocsi hozzáadása" gomb** (`admin.html` + `manager.html` + `i18n.js`):
   - HTML: a gomb KIVÉVE a `<label>`-ből, a `<select>` ALATT teljes szélességű, kompakt sor. Label mostantól tiszta szöveg (`data-i18n="form.tractorPlate/trailerPlate"`).
   - i18n: 2 új kulcs `form.addVehicleBtn` = „+ Adaugă vehicul" / „+ Jármű hozzáadása"; `form.addTrailerBtn` = „+ Adaugă remorcă" / „+ Pótkocsi hozzáadása" (RO-alap + HU).
   - CSS `.vs-veh-add`: `display:block; width:100%; margin-top:8px; padding:9×14px; min-height:38px; font-weight:700; 1.5px keret; 10px sarok; hover translateY(-1px)`.
   - Kompaktabb ritmus a jármű-blokkban (nincs több nagy köz): `#oInternBlock`/`#oExternBlock` `margin-bottom:10px`; `.grid-2 > .field` `margin-bottom:8px`; `.field` `gap:4px`; `.grid-2` `gap:12px`.
5. **Cache-bust**: `style.css` / `i18n.js` / `console-shared.js` / `order-wizard.js` mind `?v=20260825ordfix2` (admin.html + manager.html).

### Fájlok
- `public/order-wizard.js` (+ ~15 sor: `_scrollToOpenStop` helper + `ocStopAdd`/`ocStopOpen` hívások; a wizard stop-inputok autofill-blokkja).
- `public/console-shared.js` (`addExtraStopRow` extra-sor autofill-blokk).
- `public/style.css` (+ ~130 sor: 2. KONTRASZT + SZIMMETRIA blokk — radio-labelek, `<select size>` + `option:checked` kiemelés, `.vs-veh-add` gomb, kompakt ritmus).
- `public/admin.html` + `public/manager.html`: (a) minden érintett cég/hely input autofill-hardened; (b) tractor + trailer field-blokk restrukturálva a széles gombbal; (c) cache-bust.
- `public/i18n.js` (+ 2 kulcs: `form.addVehicleBtn`, `form.addTrailerBtn`).

### Nem érintett
- Wizard-motor `_findLegacyEl` (a `#oCamionSelect`/`#oRemorcaSelect` id-k változatlanok, az `.grid-2` szülő is; a step 4 body-ba mozgatás továbbra is működik).
- Szerver / DB / handlerek — nincsenek érintve, tisztán megjelenítés.
- Sofőr felület, Statisztika, más pane-ek — a scope-olt CSS csak a fuvar-kiírás pane-en érvényesül.

### Teszt
- **981 Jest zöld** (`npx jest --runInBand`, nincs regresszió; 45 skipped valós-DB).
- Node syntax-check: `order-wizard.js` + `console-shared.js` + `i18n.js` zöld.
- CSS zárójel-egyensúly: 952 open / 952 close.

---

## 2026-08-25 — Fuvar-kezelés + Fuvar-kiírás: kontraszt + szimmetria kör (admin+manager, PR #367)

### Miért
A `/admin` és `/manager` konzol **Fuvar-kezelés** (`orders-list`) és **Fuvar-kiírás** (`orders-form`) paneljén a tábla fejléc-színe (`#64748b`) alig olvasható volt a világos háttér előtt, a sor-elválasztók (1px halvány) beleolvadtak, a fuvar-szám cella nem emelkedett ki, a sor-akció gombok (✏️ + ⋯) eltérő méretűek voltak, a chip-számláló háttere túl halvány, a fuvar-kiírás mezői vegyes magasságúak (input+select+datetime-local eltérő min-height), a címkék (`.field label` `#64748b muted`) alig különböztek a placeholderektől.

### Mit
1. **Új „KONTRASZT + SZIMMETRIA KÖR" additív blokk a `public/style.css` VÉGÉN** (~230 sor). Scope: KIZÁRÓLAG `.main-content .pane[data-pane="orders-list"]` + `[data-pane="orders-form"]` + `[data-pane="orders-deleted"]` — más felület nem érintett (felülíró jogán él).
2. **Táblázat fejléc** (`#tblOrders thead th`) — szín `#64748b → #334155` (világos) / `#e2e8f0` (sötét), `font-weight:700`, letter-spacing 0.5px, alsó keret 1.5px `#cbd5e1`. A törölt fuvarok tábla is (`#tblOrdersDeleted`).
3. **Tbody sor-elválasztó** 1px halvány → **1.5px** `#e2e8f0` (világos) / `rgba(255,255,255,0.08)` (sötét); zebra kicsit erősebb (0.04 → 0.07). Sor-hover változatlan.
4. **Fuvar-szám cella** (`td.vsl-orow-first`) — `font-weight:800`, `color:#0f172a`/`#f1f5f9`, letter-spacing 0.2px, `font-size:13px`; a `text-muted` „—" szín érintetlen. **Bal-akcens csík 4→5px**.
5. **Státusz-pirula** (`select.vsl-pill`) — 1.5px keret, min-width 88px, +5px vertikális padding, `font-weight:800`.
6. **Sofőr-avatar** 22→24px + jobb shadow; sofőr-név `font-weight:600` + `#0f172a`/`#f1f5f9`.
7. **Sor-akció gombok (✏️ + ⋯)** — 1.5px keret, **uniform 38×34px** min-méret, 6px margin-left a ⋯-re, `td.vs-row-actions` min-width 96px, `display:inline-flex; align-items:center; justify-content:center` (a két gomb szimmetrikus).
8. **Chip-bar** (`.vs-chip`) — 1.5px keret, 7×13px padding, min-height 32px. **Chip-számláló** (`.vs-chip-n`) `#cbd5e1` bg + `#1e293b` szöveg + 1px `#94a3b8` keret (aktív chipen fehér átlátszó). Sötét-módra külön override.
9. **Kereső-sáv** — `#orderSearch` + `#orderStatusFilter` + reset gomb **uniform 40px min-height**, 1.5px keret, placeholder `#64748b` (világos) / `#94a3b8` (sötét).
10. **Metric-band ↔ chip-bar** egyenletes **14px** margin-bottom (a tábla előtti ritmus szimmetrikus).
11. **Sticky kijelölt-fuvar sáv** (`#orderSelBar`) — 1.5px keret `rgba(37,99,235,0.55)`, 14×20px padding, `border-radius:14px`, `#orderSelCount` `font-size:14px` + `font-weight:800`, `.btn` min-height 38px + 1.5px keret + `font-weight:700`.
12. **Fuvar-kiírás pane — címkék** (`.field label`) — `color:#334155`, `font-weight:600`, `font-size:13px`.
13. **Fuvar-kiírás mezők** (`.input`/`.select`/`.textarea`) — **uniform 46px min-height**, 1.5px keret, `font-weight:500`; placeholder kontraszt (`#94a3b8` / sötét `#64748b`).
14. **„TÖBB FELRAKÁSI / LERAKÁSI PONT" doboz** (`#oExtraStopsBox`) — 1.5px dashed keret, fejléc-cím `#334155` + `font-weight:700`.
15. **Sofőr-típus radio** (Intern/Extern/None) — 17×17px, `accent-color:#3b82f6`. Belső/Extern lista + vontató/pótkocsi legördülő 1.5px keret + 6×8px padding.
16. **„Fuvarfeladat mentése" gomb** — 52px magas, `font-size:15px`, `font-weight:800`, `letter-spacing:0.3px`, kék-narancs shadow (`0 6px 20px rgba(246,113,30,0.28)`).
17. **AI-scan + CSV-import gombok** (`#ordScanBtnBox`, `#ordersImportBtnBox`) — uniform 40px min-height + 1.5px keret + 10px sarok + `font-weight:700`.
18. **Cache-bust**: `admin.html` + `manager.html` `style.css?v=20260825navin → ?v=20260825ordfix`.

### Fájlok
- `public/style.css` — ~230 sor additív blokk a fájl végén (a meglévő szabályok érintetlenek → visszavonható).
- `public/admin.html` + `public/manager.html` — cache-bust.

### Nem érintett
- HTML struktúra / szerver-oldal / DB — teljesen érintetlen (tisztán megjelenítés).
- `.vsl-*` osztályok inline stílus-logikája (a státusz `bgMap` háttér/szín/keret az inline style-ból jön; itt csak a keret-vastagságot / min-width-et / betűket erősítjük).
- Sofőr felület, Statisztika, Beállítások, Tervezőtábla — a pane-szintű scope miatt nem érvényesülnek.
- A táblázat funkciói (méretezés, oszlop-átrendezés, kijelölés, dropdown, sticky selection bar) érintetlenek — a scope-olás vizuális felülíró réteg.

### Teszt
- **981 Jest zöld** (`npx jest --runInBand`, nincs regresszió; 45 skipped valós-DB).
- CSS zárójel-egyensúly ellenőrizve (934 open / 934 close).

---

## 2026-08-25 — Sofőr jármű-kártya: márka helyett Online/Offline állapot-pirula + koppintásra újratölt (PR #596)

### Miért
A sofőr jelezte, hogy „pár perc után ha visszalépek, ki kell jelentkeznem és vissza, hogy élő adatot lássak". A meglévő védőháló (visibilitychange-alapú refresh + 8 órás session, offline overlay) csak akkor sül el, ha ténylegesen tab-váltás történik — telefonon PWA-ban, ha végig előtérben van, sosem futott. A sofőrnek NEM volt vizuális visszajelzése arról, hogy a kliens tudja-e érni a szervert, és NEM tudta explicit módon frissíteni kijelentkezés nélkül.

### Mit
1. **`public/sofer.js` `loadMyAssignedVehicle`** — a jármű-kártya vontató-során a márka-mező (`.mv-brand` „Mercedes Actros") helyére kompakt Online/Offline állapot-gomb (`#myVehStatusBtn`) kerül. `onclick="vehStatusClick()"`, ARIA-label a szerep-JS-ből.
2. **Új `_vehStatus*` helper-blokk** (`sofer.js`): `_vehStatusSet(state)` festi a gombot (`is-online`/`is-offline`/`is-checking`); `_vehStatusPing(cb)` a `/healthz`-re fetchel (AbortController 6 mp timeout, `cache:'no-store'`); `_vehStatusStart()` idempotens indító — böngésző-`online`/`offline` események + első ping 5 mp múlva + 45 mp-es időzített ping (kihagyva ha `document.hidden`, kímélet + mobil-throttle). Automatikusan indul a `loadMyAssignedVehicle` végén.
3. **`vehStatusClick()`** — 2 mp debounce (`_vehStatusLastPingAt`); `_vehStatusSet('checking')` → `_vehStatusPing`. Ha OK → `is-online` + azonnal újratölti: `loadDashOrders`, `loadSoferMiniStats`, `loadMyAssignedVehicle`, `renderPendingReceipts` (mind `try/catch`-ben, hogy hiányzó fn ne buktassa) + „Frissítve" toast. Ha hibás → `is-offline` + „Fără conexiune la server" toast. Kijelentkezés-belépés MÁR NEM SZÜKSÉGES az élő adathoz.
4. **`public/sofer.css`** új `.mv-status-btn` blokk (`.sofer-wrap #myVehicleBox` szűkítéssel): kompakt pirula (5×10 px padding, 999px border-radius, uppercase 11.5px, 700 font-weight), 8×8 px `.mv-status-dot`. Online = halványzöld `rgba(22,163,74,0.10)` + 1.5px keret + zöld pont halo (24V-os teherautó akkumulátor színszabályhoz igazodik). Offline = borostyán `rgba(217,119,6,0.14)` + kettős keret + shadow + halvány pulzus (`@keyframes mvStatusPulse`) — szelíd de feltűnő. Checking = kék, gyorsabb pulzus.
5. **`public/i18n.js`** 5 új kulcs (`sof.stateOnline`/`stateOffline`/`stateChecking`/`stateOfflineHint`/`refreshed`, RO-alap + HU); cache-bust `sofer.html` `i18n.js`+`sofer.css`+`sofer.js` `?v=20260825onstat`.
6. **Miért `/healthz`, nem `/api/execute`?** A `routes/health.js` `/healthz`-je auth nélküli, gyors JSON — nem terheli az RPC-t; egy sikeres válasz elegendő „a szerver él" jelzésnek. A cél NEM az adat-frissítés per se (azt a koppintás-triggerelt `loadDash*` teszi), csak a rendelkezésre-állás ellenőrzése.

### Fájlok / végpontok
- **Kliens**: `public/sofer.js` (a `loadMyAssignedVehicle` render-blokkja + új ~90 sor `_vehStatus*` helper), `public/sofer.css` (+75 sor, `.mv-brand` blokk után), `public/i18n.js` (+5 kulcs).
- **HTML cache-bust**: `sofer.html` mindhárom eszközre `?v=20260825onstat`.
- **Szerver / DB érintetlen** — a `/healthz` már régóta él (`server.js:149`).

### Nem érintett
- A `_soferOrdersCache` és a többi cache érintetlen — a manuális frissítés az explicit koppintás. Az önmagától történő 45 mp-es ping CSAK az állapot-jelzőt frissíti, NEM tölt le fuvar-listát (kímélet + adatforgalom).
- A `vsSyncDriverModeUI` / admin-oldali jármű-kártya (`console-shared.js`) érintetlen — csak a sofőr-nézet gombja.
- A `_loadMyVehicleBattery` (🔋 sor) érintetlen — továbbra is a jármű-kártya alján, best-effort.

### Teszt
- **981 Jest zöld** (`npx jest --runInBand`, 8 sofőr-suite / 173 sofőr-teszt zöld) — nincs regresszió.
- Node syntax-check zöld (`node --check public/sofer.js`+`i18n.js`).
- A meglévő `session-guard.js` overlay (`window.__vsShowSessionOverlay`) érintetlen — csak akkor lő, ha a szerver-session ténylegesen lejárt; a pirula ettől független (hálózati elérhetőség jelzése).

---

## 2026-08-25 — Sofőr multi-stop lista: elvégzett (✅) stopok 1-sor magasak → nyitott stop jobban kiemelkedik (PR #364)

### Miért
A kiosztott multi-stop fuvar-kártyán az elvégzett (`✅` `.fd-stop-done`) stopok 2 sor magasak voltak (badge/label + kompakt summary a következő sorban, mert a `.fd-stop-sum` `flex:1 1 100%` új sorra tört). A képen látszik: 8+ stop hosszú listában a done sorok bevonzják a szemet, a valódi cselekvést igénylő nyitott „ez jön" stop kevésbé emelkedik ki.

### Mit
1. **`public/sofer.css` új `:has()` szabályok** (nincs JS-változás, a szülő `.fd-stop-block.fd-stop-coll` kártyát célozzuk a gyerek `.fd-stop-done` alapján — modern böngészők, Chrome 105+ / Safari 15.4+, a sofőr PWA célközönségén magas lefedettségű):
   - **Done stopok 1-sor kompakt** (`:has(.fd-stop-done):not(.open)`) — fejléc `flex-wrap:nowrap`, summary INLINE (`flex:1 1 auto; padding-left:6px`) ellipzises, 6px padding, `margin-bottom:6px`, halvány zöld háttér `rgba(34,197,94,0.05)` + 3px zöld bal-akcens keret `#16a34a`, opacity 0.88; betűk kisebbek (title 12.5px szín `#334155`, sum 11.5px szín `#64748b`) → visszahúzódik.
   - **Open stop hangsúlyosabb** (`.fd-stop-block.fd-stop-coll.open`) — 12px padding, `margin-bottom:12px`, halvány kék bg + kettős shadow (`0 0 0 2px rgba(96,165,250,0.20), 0 4px 12px rgba(59,130,246,0.10)`). A kompakt done sorok között felnyomja a fókuszt.
   - **Pending stopok** (`:has(.fd-stop-todo):not(.open)`) opacity 0.92 — finom vizuális ritmus, közel a normálhoz.

### Fájlok / végpontok
- **Kliens**: `public/sofer.css` (+60 sor a fájl végén), `public/sofer.html` cache-bust `sofer.css?v=20260825symfix` → `?v=20260825done1r`.
- **Szerver / DB / JS érintetlen** — tisztán CSS `:has()` szelektor.
- Csak `.fd-stop-block.fd-stop-coll` szelektorokat érint (multi-stop akkordeon a fuvar-kártya kinyíló részében); klasszikus 1 felrakó + 1 lerakó fuvar érintetlen.

### Ellenőrzés
- **981 Jest zöld** (61/68 suite, 45 skip valós-DB) — nincs regresszió.

---

## 2026-08-25 — Sofőr főoldal szimmetria fix: kiosztott jármű 2-soros kártya + teljes-szélességű nav-kártyák uniform row-elrendezésben (PR #362)

### Miért
A sofőr főoldalon két vizuális aszimmetria maradt a #360 kontraszt-kör után:
1. A **„Nekem kiosztott jármű"** kártyán a vontató + pótkocsi plate egyetlen sorban lógott inline stílusokkal — nem-igazított, „vegyes" kép (a képen: `B104VLR Mercedes Actros ... CJ36VSN` széthúzva).
2. A **teljes-szélességű nav-kártyák** stílus-eltérése: a `Bemutatás` oszlopos (icon TOP + label BOTTOM, nagy magas tömb), a `Kilépés` viszont kompakt sor (icon LEFT + label center) — vizuális párbaj, egymás alatt asszimetrikus.

### Mit
1. **`public/sofer.js` `loadMyAssignedVehicle`** — az inline HTML kicserélve strukturált `.mv-card > .mv-row × 2` elrendezésre, uniform 24px ikon-oszloppal: sor 1 `🚚 [tractor plate]` + `Mercedes Actros` a jobb szélen, sor 2 `🚛 [trailer plate]`. A plate-ek FÜGGŐLEGESEN igazodnak; a `.mv-brand` `margin-left:auto` + `text-overflow:ellipsis` hosszú márka-névre. Szaggatott elválasztó a sorok közt (a battery-sor előtt is).
2. **`public/sofer.css` új blokk a fájl VÉGÉN** (a #360 KONTRASZT+SZIMMETRIA kör után) — `.mv-*` szabályok (kék gradient bg, 1.5px kék keret, tömör shadow, ikon 24px oszlop, plate `font-weight:800; letter-spacing:0.02em; font-variant-numeric:tabular-nums`).
3. **Teljes-szélességű nav-kártyák uniform row-elrendezésben**: `#soferTourNavCard`-ra ugyanaz a `flex-direction:row; max-height:74px; justify-content:center` layout jár, mint a `.logout`-ra; a `nav-label` mindkettőn `text-align:left; padding:0`. Ikon 44×44px, border-radius 14 — uniform méret + ritmus. A Kilépés is `justify-content:center` (a pár középre húzódik).
4. **`sofer.js?v=20260825symfix` + `sofer.css?v=20260825symfix`** cache-bust.

### Fájlok / végpontok
- **Kliens**: `public/sofer.js` (`loadMyAssignedVehicle` renderer), `public/sofer.css` (~90 sor a fájl végén), `public/sofer.html` (cache-bust ×2).
- **Szerver / DB / handler érintetlen**.

### Ellenőrzés
- **981 Jest zöld** (61/68 suite, 45 skip valós-DB) — nincs regresszió.

---

## 2026-08-25 — Sofőr felület: teljes kontraszt + szimmetria kör (PR #360)

### Miért
A sofőr felület kártyái, keretei, gombjai és modáljai stílusban keveredtek — helyenként vékony (1px) halvány szürke keret (`#e2e8f0`) alig látszott a világos háttéren, a címke-szövegek muted-szürkéje (`#64748b`) beleolvadt a fehér card-okba, és a padding-értékek nem egyeztek (különböző kártya-típusok között 13-15px vegyesen). Kérés: a teljes sofőr-oldal legyen KONTRASZTOSABB és SZIMMETRIKUSABB.

### Mit
1. **`public/sofer.css` — új „KONTRASZT + SZIMMETRIA KÖR" blokk a fájl VÉGÉN** (~230 sor, additív; a scope `.sofer-wrap` + a toast/modal wrapperekre szűkítve → más felületet nem érint; a fájl végén → felülíró jogán él).
2. **Design-tokenek per-scope felülírva:** `--sof-border` `#e2e8f0` → **`#94a3b8`** (jól látható kék-szürke); `--sof-border-soft` `#eef2f7` → **`#cbd5e1`**; `--sof-muted` `#64748b` → **`#334155`** (címke/metaadat kontraszt++).
3. **Kártyák uniform 1.5px keret + egységes shadow-lépcső:** `.sofer-glass` / `.fuvar-card` / `.sof-mstat` / `.dyn-row` / `#myVehicleBox`. Padding-ritmus: glass+fuvar 16px, mstat 14px 6px, dyn-row 14px; border-radius 16/14/14. Nav-kártyák szintén 1.5px + hover-glow; logout-kártya piros keret `#fca5a5`.
4. **Formok:** `.input` / `.textarea` / `select.input` **1.5px** keret; szöveg `#0f172a` + font-weight 600; placeholder `#64748b`; fókusz `#1d4ed8` kék + 4px 20% glow. Címkék (`.field label` / `.section-head` / `.sof-mstat-lbl` / `.fd-lbl` / `.kiosztott-title`) `#334155` — jól olvasható.
5. **Gombok uniform 48px min-height** (`.sofer-btn` / `.sh-btn` / `.back-btn`); ghost/secondary 1.5px szürke keret + tinta-kitöltés, aktív állapotban `#f1f5f9`; primary mélyebb kék gradient `#2563eb → #4f46e5` + `0 8px 22px rgba(37,99,235,0.36)` glow; resume zöld gradient `#16a34a → #15803d`. Fuvar-akciógombok gap 8→10px szimmetriára; `.sh-btn` padding 12px 14px.
6. **Fuvar-kártya részletek:** 1.5px szaggatott szeparátor a details-nél; `.fd-sec-h` mélyebb kék `#1d4ed8` (jobban kiválik a fehér card-ból); `.fd-firma` / `.fd-val` tömör fekete `#0f172a`; `.fd-ms-row.done` szintén `#0f172a`; időpontok `#1d4ed8`. Fuvar-szám pill mélyebb kék gradient `#2563eb → #1d4ed8`. Státusz-pilulák 1.5px keret + font-weight 800.
7. **Toast + modálok** (9 modal: sofConfirm / sofTime / sofChoice / wbConfirm / wbLoc / orderPicker / receiptReview / pendingAdd / orphRange / hoModal / bugModal): egységes 1.5px `#94a3b8` keret + `0 20px 55px rgba(15,23,42,0.28)` shadow. Toast tömör ok/err színek (`#15803d` / `#b91c1c` szöveg, `#16a34a` / `#dc2626` keret).
8. **Bug FAB:** 1.5px sárga `#f59e0b` keret + erősebb shadow. **PTR pill:** 1.5px + font-weight 700.
9. **Havi mini-statisztika:** gap 4→6px szimmetria; `.sof-mstat-val` `#0f172a`; `.sof-mstat-prev` `#475569` + font-weight 600 (olvashatóbb kontraszt).
10. **Menetlevél step2 punct sum pill-ek:** mélyebb kék `#1d4ed8` index-buborék; edit gomb `#1d4ed8`/`#1e3a8a`; del gomb `#dc2626`/`#991b1b`.

### Fájlok / végpontok
- **Kliens**: `public/sofer.css` (+230 sor a fájl végén, kontraszt + szimmetria pass); `public/sofer.html` cache-bust `sofer.css?v=20260825wbcard2` → `?v=20260825contrast`.
- **Szerver / DB / handler érintetlen** — tisztán megjelenés.

### Ellenőrzés
- **981 Jest zöld** (61/68 suite, 45 skip valós-DB) — nincs regresszió.
- A blokk `.sofer-wrap` + toast/modal wrapperekre szűkítve → az admin/manager/routing/portál/carrier felületet NEM érinti.

---

## 2026-08-25 — Fuvar-kiírás wizard: Vissza+Tovább a nyitott card BELSEJÉBEN + auto-center + kontrasztos keret (PR #358)

### Miért
A fuvar-kiírás 6-lépéses wizardján a nav-sáv (Vissza + Tovább / ✅ Mentés) a nyitott step-card ALATT lebegett, elkülönült elemként (`.oc-nav` a `.oc-body` közvetlen gyereke, DOM-mozgatva a nyitott card mögé). A képen látszik: a „Tovább" gomb a card KERETÉN KÍVÜL, jobb alul lóg. Kérés: a gomb a card része legyen, mellette a Vissza gomb, és step-váltás után az új card a képernyő közepén jelenjen meg (ne kelljen csúsztatni), plusz a card-kerete legyen kontrasztosabb.

### Mit
1. **`public/order-wizard.js` `_refreshView`** — a `#ocNav` mostantól a nyitott `.oc-step-card` `.oc-step-open` végére DOM-mozgatva (`openWrap.appendChild(navEl)`), nem a card mellé. Így a Vissza + Tovább gomb a card részévé válik.
2. **Vissza gomb mindig látszik** — `back.style.visibility = 'visible'`, `back.disabled = (OC.step <= 1)`. Step 1-en disabled (opacity 0.45), de vizuálisan ott van a Tovább mellett → a felhasználó látja, hogy vissza-lépési lehetőség létezik.
3. **Auto-center step-váltáskor** — `scrollIntoView({behavior:'smooth', block:'center'})` (eddig `block:'start'` volt). Mobilon a Tovább kattintás után az új nyitott card a képernyő KÖZEPÉN jelenik meg — nem kell külön csúsztatni.
4. **Kontrasztosabb kártya-keretek** (`public/style.css`) — `.oc-step-card` alap keret 1px → 2px, szín `var(--border, #e2e8f0)` → `#94a3b8` szürke; nyitott step-card `border-color: #2563eb` (eddig `#3b82f6`), erősebb kék glow (`box-shadow 0 6px 22px rgba(37,99,235,0.18)`), akcent-csík 4px → 5px, szín gradient `#2563eb → #4f46e5`. Done state: zöld (`#16a34a`) keret+akcent. Pending state: szaggatott szürke (`border-style: dashed`). Sötét-módra külön overrideok (`#60a5fa` open, `#475569` pending).
5. **Nav belső elrendezés** (`.oc-nav`) — felül elválasztó vonal (`border-top: 1px solid rgba(148,163,184,0.35)`), `padding: 14px 0 4px; margin-top: 18px`; a Vissza (ghost) gomb 1.5px szürke keretes tinta-kitöltéssel (világos+sötét téma külön), disabled állapotban opacity 0.45.

### Fájlok / végpontok
- **Kliens**: `public/order-wizard.js` (`_refreshView` DOM-mozgatás + `scrollIntoView block:'center'`), `public/style.css` (kontraszt-kör). Cache-bust: `?v=20260825navin` (order-wizard.js + style.css az admin.html/manager.html-ben).
- **Szerver / DB / handler érintetlen** — tisztán a `.pane[data-pane="orders-form"]` wizardját érinti.

### Ellenőrzés
- **981 Jest zöld** (61/68 suite, 45 skip valós-DB) — nincs regresszió; `node -c public/order-wizard.js` szintaxis OK.
- Kézi ellenőrzés (élesben): `/admin` és `/manager` → Fuvarok → Fuvar kiírás → Tovább kattintás → új card a képernyő közepén, a Vissza+Tovább gombok a card belsejében, a card-kerete kontrasztos (kék 2px + akcent-csík).

---

## 2026-08-25 — Sofőr DEMÓ FIX: a `data-i18n` kulcsok most tényleg megjelennek (kulcs-ütközés + regisztráció-hiány)

### Miért
Az előző kör (PR #353) után a sofőr még mindig nyers kulcs-neveket látott a mockupban (`dm.mock.allocated`, `dm.badge`, `dm.brandNote` stb.), és a bemutató kilépés-gombján „Teljes nézet" jelent meg. Két gyökér-ok:
1. **Kulcs-ütközés**: a `dm.*` prefix már foglalt volt az i18n.js közös DICT-jében (`dm.enter=Sofőr mód`, `dm.exit=Teljes nézet` a driver-mode togglenek) — a demo `dm.exit=← Ieșire` felülíródott az `Teljes nézet`-re.
2. **Regisztráció-hiány**: az inline `_DM_FALLBACK` szótár csak a wizard-panel `_t()` függvényén át élt; az `i18n.js` `applyI18n()` a `[data-i18n]` attribútumokat a KÖZÖS `DICT`-ből olvasta — ahol a `dm.mock.*` / `dm.badge` kulcsok NEM léteztek → nyers kulcs jelent meg minden mockup-elemen.

### Mit
1. **`public/sofer-demo.html`** — mind a 261 `dm.*` előfordulás átnevezve `demo.*`-ra (261 sorban) `sed`-del: `dm.mock.*` → `demo.mock.*`, `dm.g.*` → `demo.g.*`, `dm.guide.*` → `demo.guide.*`, `dm.badge`/`dm.brandNote`/`dm.exit` → `demo.*`. A `dm.enter`/`dm.exit` (driver-mode toggle) az i18n.js-ben érintetlen.
2. **Új `DEMO_DICT` (RO + HU)** — 138 kulcs, mind a mockup, mind a wizard-panel; a valós Romanian felirat + magyar párja. A régi RO-only fallback szótár helyett most nyelvváltásra is helyesen reagál.
3. **Regisztráció az `i18n.js` közös DICT-jébe** — az inline script tetején (SZINKRON, még a DOMContentLoaded ELŐTT — mert az inline script a body VÉGÉN van, tehát parse-time során fut, mielőtt `i18n.js` `boot()`-ja az `applyI18n(document)`-tel elkezdi olvasni a `[data-i18n]`-eket). `Object.keys(DEMO_DICT).forEach(function(k){ window.I18N.dict[k] = DEMO_DICT[k]; });`
4. **`window._DM_FALLBACK`** most a `DEMO_DICT.ro` értékekből derivált (a HU-t a valós i18n intézi) — az inline `_t()` biztonsági fallback marad, ha az `i18n.js` valamiért nem érné el.
5. **~150 sor holt kód törölve** (a régi RO-only fallback szótár, ami mostantól redundáns).
6. **`tests/integration/sofer-demo-page.test.js`** — a 13 wizard-lépés elvárás `dm.g.s*` → `demo.g.s*`-ra frissítve. **5/5 teszt zöld.**

Cache-bust: `i18n.js?v=20260825demofix`. **981 Jest zöld** (nincs regresszió). Csak a `/sofer-demo` oldalt érinti.

---

## 2026-08-25 — Sofőr DEMÓ: a nevek/mezők a valós felülethez igazítva + realista menetlevél-mockup

### Miért
Sofőr visszajelzés a `/sofer-demo` sandbox oldalról: (1) a nav-gombok feliratai kevertek a valódival („Frontieră" a demóban vs. „Trecere frontieră" élesben; „Foaie parcurs" vs. „Foaie de parcurs"; „Documente" vs. „Documente / CMR"); (2) a fuvar-kártya a mockupban a MEGBÍZÓ nevét („Client: DEMO Client SRL") mutatta — de a valós `renderFuvarCard` szándékosan SEHOL nem jeleníti meg a `o.client`-et (kommentbe rögzítve); (3) a menetlevél-bemutató 3 mezőre redukálva (Km început, Km sfârșit, Alte mențiuni) — az éles menetlevél viszont 8 szekcióval fut: vontató+pótkocsi rendszám, km-óra + GPS gomb, Timpi cursă (automat), Treceri frontieră (automat + diurna), Puncte de traseu (Plecare/Încărcare/Descărcare/Sosire típusokkal), Stare combustibil + GPS, Alimentări, Achiziții, Alte mențiuni. A sofőr tehát belépéskor teljesen mást lát, mint amit a demóban gyakorolt.

### Mit

1. **`public/sofer-demo.html` (~910 sor) teljes újraírás** — a mockup mind a nav-gombok, mind a fuvar-kártya, mind a menetlevél-kitöltő a valós Romanian felirat + szerkezet szerint épül fel.
2. **Nav-gomb feliratok szinkronizálva** a valós `sofer.navBorder=Trecere frontieră` / `sofer.navWaybill=Foaie de parcurs` / `sofer.navDocs=Documente / CMR` (RO) i18n kulcsokkal — a `dm.mock.nav*` fallback szótár is frissítve.
3. **Fuvar-kártya realista szerkezete**: (a) fejléc: `#1 badge + 📅 azi · 📍 Cluj-Napoca` + `↓ 📅 mâine · 📍 București` (matches valós `_cityOf` + kettős fel-/lerakás sor), (b) kinyíló panel: `🚛` rendszám sor + `⚖️` súly+FTL, majd KÜLÖN `⬆️ Încărcare` és `⬇️ Descărcare` szekció (mint a valós `.p-fd-sec-h` + `.p-fd-sec-b`) — Firmă / Adresă / Dată mezőkkel. **A megbízó (`o.client`) neve SEHOL nem jelenik meg** (megfelel a valós renderFuvarCard komment-rögzített szabálynak). (c) az állomás-idővonal (📍→📦→📍→✅) és az `⛔ Predare marfă` gomb is ott van, mint élesben.
4. **„Nekem kiosztott jármű" kártya** hozzáadva a scene tetejére (mint a valós `#myVehicleBox`) — vontató + pótkocsi rendszám monospace formában.
5. **Menetlevél STEP 2 teljes újraírás** — a mockup pontosan a valós `sofer.html` `#fuvarStep2` szerkezetét tükrözi:
   - Kiválasztott fuvarok összesítő sáv + „✏️ Gestionare curse" gomb
   - Vontató+pótkocsi rendszám (Număr camion / remorcă)
   - Km început / sfârșit (📍 GPS mező-ikon)
   - „🕐 Timpi cursă (automat)" info-doboz
   - „🛂 Treceri frontieră (automat)" + diurna-példa doboz
   - „📍 Puncte de traseu" — 4 példa-sor típus-badge-ekkel (`Plecare` kék / `Încărcare` zöld / `Descărcare` piros / `Sosire` lila) + `➕ Adaugă punct` gomb
   - „🛢 Stare combustibil" — Cantitate început/sfârșit (⛽ GPS gomb)
   - „⛽ Alimentări" — példa-sor (MOL Cluj · 150 L · Card flotă · 900 RON) + `➕ Adaugă alimentare` + `📷 Scanare bon (AI)` gomb
   - „🛒 Achiziții" — példa-sor (Kaufland · Apă · Numerar · 45 RON) + add + scan
   - „Alte mențiuni" textarea + „💡 Salvare automată" hint
6. **Wizard 12 → 13 lépés** — új `dm.g.s8` lépés a menetlevél MEZŐINEK bemutatására: „Ce câmpuri sunt pe foaia de parcurs" — végigmutatja a scene-en, mit lát a sofőr, és bátorítja, hogy próbáljon rá minden szekcióra (mind kattintható a mockupban). A régi lépések 8-11 → 9-12-re csúsztak.
7. **`tests/integration/sofer-demo-page.test.js`** — a „12 wizard-lépés" elvárás → „13"-ra; a for-loop `i < 12` → `i < 13`. **5/5 teszt zöld.**

Cache-bust: `sofer-demo.html` inline `i18n.js?v=20260825demo`. Nincs séma-változás, nincs új szerver-handler, nincs új i18n kulcs (a `_DM_FALLBACK` szótár tartalmazza az összes új demo-feliratot). **Csak a `/sofer-demo` oldalt érinti** — a valós `/sofer` felület érintetlen.

---

## 2026-08-24 — Wizard: nav-gomb közvetlen a nyitott card alá + kontraszt-javítás (chip / step-bar / stop-bar / .ocr-legs)

### Miért
Két visszajelzés a PR #350–#351 után: (1) a Tovább/Vissza nav-sáv a wizard aljára ragadt — a nyitott card ALATT rögtön a jövőbeli (pending) step-bar-ok jöttek, nem a Tovább gomb. Természetes olvasás-irány: kész lépések ▸ aktuális card ▸ Tovább gomb ▸ mi jön még. (2) Több kontraszt-hiba a nemrég bevezetett elemeken: a nyitott stop bar-ja `opacity:0.4`-en szinte olvashatatlan volt; a pending step-bar `opacity:0.55`-nél is túl halvány; sötét témán a `.oc-stop-card` régi `#f8fafc` háttere feltűnő mismatch a `#0f172a` step-card ellenében.

### Mit

1. **Nav-gomb áthelyezés** (`public/order-wizard.js`) — a `.oc-nav` mostantól a `.oc-body` gyereke `id="ocNav"`-val. A `_refreshView` végén DOM-mozgatva a jelenlegi nyitott `.oc-step-card` KÖZVETLEN utána (`openCard.parentNode.insertBefore(navEl, openCard.nextSibling)`). Ha nincs nyitott card (fallback: OC.step=6+ review), a nav a body végén marad.
2. **Nav vizuális erősítés** (`style.css`) — a nav most sáv-szerű padding (12px 4px), a border-top felül elhagyva (nem kell választóvonal, a card kerete jelöli a határt). A primary „Tovább" gomb kap egy erős kék gradient + shadow-t (`0 4px 12px -3px rgba(59,130,246,0.4)`); hover-nél `translateY(-1px)`.
3. **Pending step-bar opacity** 0.55 → 0.72. A `_stepBarSum` szöveg is átvált `var(--muted)`-re a pending állapotban (a done-nál `#334155`/`#cbd5e1` — erős olvashatóság). A pending card kap egy `background:transparent` + finom szürke `.oc-sb-idx` badge-et.
4. **Sötét-mód `.oc-stop-card`** — a régi `#f8fafc` háttér lecserélve `rgba(255,255,255,0.03)`-ra, border `rgba(255,255,255,0.10)`-re. Nyitott állapotban `rgba(59,130,246,0.06)` háttér + `#3b82f6` border (kiemelt aktív). A toggle/ord gombok és field-label sötét-mód színei is javítva.
5. **Nyitott stop-bar opacity** 0.4 → 0.85 (a nyitott állomás fejlécén a bar szinte olvashatatlan volt).
6. **`.vs-chip` erősítés** — explicit `background:#ffffff` + `color:#0f172a` a világos módra (nem függ a `--panel` fallbacktől); hover `#1d4ed8` kék szín + `rgba(59,130,246,0.08)` háttér. Sötét-mód: `rgba(255,255,255,0.05)` bg, `#e2e8f0` szöveg, hover `#93c5fd`. A chip-n badge kontrasztosabb `#e2e8f0`/`#475569`.
7. **`.vs-chip-bar` sötét-mód bg** `#0c1218` → `#111c30` (matches `--bg-panel-raised`) — kevésbé feltűnő átmenet a `.glass` felett.
8. **`.ocr-legs` (leg-breakdown) erősítés** — bg `0.06` → `0.08` (világos) / `0.10` → `0.12` (sötét); border `0.18` → `0.25` / `0.25` → `0.35`. Head szín `#3b82f6` → `#2563eb` (világos) / új `#93c5fd` (sötét); km-szám `#3b82f6` → `#1d4ed8` / `#60a5fa` (sötét). A leg-sorra explicit `color: #0f172a` (világos) / `#e2e8f0` (sötét) — nem függ tokenektől.
9. **Nincs séma-, szerver- vagy handler-változás.** Cache-bust `?v=20260824navcnt` (style.css + order-wizard.js) mind admin.html + manager.html.

### Teszt
- Szintaxis-check `order-wizard.js` — zöld
- **981 Jest zöld** (0 törött, 45 skipped valós-DB)
- Vizuális ellenőrzés élesben (mindkét téma)

## 2026-08-24 — Comenzi (fuvar-kezelés) tábla: sticky chip-szűrő + súly-badge + tömörebb sorok (Routena-tömör kinézet)

### Miért
A fuvar-lista funkcionálisan erős (oszlop-átméretezés/átrendezés, csekbox+tömeges letöltés, státusz-inline-váltó, radar), de vizuálisan zsúfoltabb volt mint a Routena — sok fehér-tér és szín-inkonzisztencia. Kérés: kompaktabb kinézet, gyors-szűrő chipek (Aktív / Kiosztásra vár / Extern / Lezárt / Áru-leadás / Törölt), és a Marfă cellába a meglévő FTL/LTL+méret mellé a súly is jelenjen meg.

### Mit
1. **Kompaktabb sorok** (`style.css`) — `#tblOrders tbody td` padding 8px 10px + font-size 12.5px + line-height 1.4; fejléc uppercase 11px betű. Zebra `nth-child(even)` halvány szürke + erősebb kék hover (téma-érzékeny). Bal-akcens-csík 3px→4px hogy a tömörebb sorban is jól látszódjon.
2. **Sticky chip-szűrő** (`console-shared.js` + `admin.html`/`manager.html`) — új `renderOrdersChipBar` a `renderOrdersMetricBand` után hívva. 7 chip: Mind · Aktív · Kiosztásra vár · Alvállalkozói · Lezárt · Áru-leadás · Törölt. Élő darabszám a chip-en. Sticky (`position:sticky; top:0`), horizontal scroll mobilon. Aktív chip lila gradiens.
3. **Chip-filter logika** (`filterOrders`) — új `window._orderChipFilter` állapot + `_ORDER_CHIP_GROUPS` mapping csoport → státusz-lista (pl. `active: ['Alocat','In Curs','Extern']`). Additív a meglévő szöveges + státusz-dropdown szűrővel; nincs új szerver-hívás. `chipOrdersFilter(key)` átvált, `renderOrdersChipBar` újrarajzol.
4. **Marfă súly-badge** (`loadTypeBadge`) — új harmadik paraméter `weightKg`. Ha van (>0), lila `⚖ 14 000 kg` pill jelenik meg az FTL/LTL badge mellett és a méret előtt. `ro-RO` locale-lel formázva (14 000). `renderFilteredOrders` átadja a `c.suly_kg`-ot.
5. **A `filterOrders` `fuvar_no`-t is keres** — eddig csak a belső `orders.id`-re szűrt szöveges keresésre; mostantól az ember-olvasható `CMD-YYYY-XXXX` fuvar-számra is.
6. **i18n** — 8 új kulcs: `list.chipAll/chipActive/chipAvailable/chipExtern/chipFinalized/chipHandover/chipCancelled` + `cs.tt.cargoWeight`. RO-alap+HU. Cache-bust `?v=20260824comenzi` (style.css + console-shared.js + i18n.js) mind admin.html + manager.html.

### Amit NEM változtat
- Szerver-oldal érintetlen — pusztán kliens megjelenés + kliens-szűrés
- A meglévő `orderSearch` + `orderStatusFilter` dropdown megmarad, a chip csak MELLÉ jön (additív szűrő)
- Oszlop-átméretezés/átrendezés + kijelölés + tömeges letöltés + státusz-inline-váltó változatlan
- A KPI-band (Összes/Aktív/Vár/Lezárt) érintetlen

### Teszt
- **981 Jest zöld** (0 törött, 45 skipped valós-DB)
- Szintaxis-check `console-shared.js` + `i18n.js` — zöld

## 2026-08-24 — Fuvar-kiírás: cardosított wizard + Step 2 akkordeon + multi-stop route & toll (seq-order)

### Miért
Két kifogás a Routena-összehasonlításból: (1) a fuvar-kiírás wizard még sok mezőt egyszerre mutatott keret nélkül; (2) a km- és útdíj-számítás CSAK az első felrakó és első lerakó közti távolságot adta — a multi-drop fuvar többi állomását teljesen ignorálta. A kliens `_rmBuildWps` csak a top-mezőket és a térkép-`via` pontokat használta; a wizard extra állomásait (`window.__ocStopsSeq` és `#oExtraStopsList`) átugrotta. A backend `estimateRoute` már tudott N pontos láncot, csak nem kapta meg.

### Mit

1. **Wizard cardosítás** (`public/order-wizard.js` + `style.css`) — minden 6 lépés önálló `.oc-step-card` (1.5px keret, 14px sugarú sarok, bal-oldali akcent-csík). Három állapot per card: `open` (nyitva, kék akcent + kiemelt keret), `done` (előző lépés, zöld akcent, csak 1-soros összegző bar), `pending` (jövőbeli lépés, halvány bar, nem kattintható). A done bar-ra kattintva vissza lehet ugrani (mint az `ocGoStep`).
2. **Step-bar tartalom** (`_renderStepBarSummary`) — minden lépés kiírja a lényeget 1 sorban: 1. Ügyfél + Referencia · 2. Első helyszín → Utolsó helyszín + felrakó/lerakó darabszám · 3. FTL/LTL · Súly · Méret · 4. Sofőr · vontató · pótkocsi · 5. Ár · km · UIT. A ✏️ jelzi hogy kattintható.
3. **Step 2 állomás-akkordeon** — az `.oc-stop-card` mostantól `open` VAGY `collapsed` állapotú; alapból csak EGY nyitva egyszerre (`OC.openStopIdx`). Új állomás hozzáadásakor az előző automatikusan bezáródik → az új nyílik. Csukott állomás egy soros bar: `#N · badge · 📍 helyszín · 🏢 cég · 📅 dátum · [⬆⬇✕✏️]`. Kattintásra az adott bar nyílik és bezárja az előzőt. Nyitott állomásban új „▲ Bezárás" gomb.
4. **Multi-stop route + toll (seq-order)** — `console-shared.js` `_rmBuildWps` mostantól három forrásból tud waypoint-láncot építeni (prioritás sorrendben): (a) `window.__ocStopsSeq` — wizard közvetlen igazságforrás, a bevitel (seq_index) sorrendjében; (b) top-mezők + `#oExtraStopsList` (create) vagy `#oeExtraStopsList` (edit) DOM-sorrendben — top felrakó FIRST, extras a DOM-ban látott sorrendben, top lerakó LAST; (c) klasszikus 1 felrakó + térkép-`via` pontok + 1 lerakó (fallback). A számítás MINDIG a megadott sorrendben fűzi össze — semmilyen geográfiai optimalizálás.
5. **Backend leg-breakdown** (`lib/routeEstimate.js`) — `estimateRoute` visszaad `legs: [{fromLabel, toLabel, km, durationSeconds}]` tömböt is; waypoint-limit 9 → 20 (OSRM fair-use határon belül; egy tipikus multi-drop fuvar 3-5 stop, komplex esetek 10-15). `handlers/routePlannerHandlers.js` `orderRouteEstimate` átadja a `legs` tömböt.
6. **Toll (`estimateToll`)** — a handler már eddig is a `route_geo.waypoints` alapján dolgozott, ami mostantól MINDEN stopot tartalmaz (az `orderRouteRecalc` sikeres válasza után az `st.waypoints` kimenti a `buildRouteGeo` révén az `orders.route_geo`-ba a szerkesztő 💾 gomb hatására). Multi-stop chain esetén az országonkénti km-bontás pontosan a teljes láncra vonatkozik.
7. **Review-lap szakasz-bontás** — Step 5 új panel (`.ocr-legs`): ha ≥2 szakasz (multi-stop), listázza őket sorszámmal (`#1 · Cluj → Timișoara · 500 km`, `#2 · Timișoara → Wien · 700 km` …); a `_cityShort` heurisztika kiszűri az utca-prefixet és irszámot a jobb olvashatóság kedvéért. A `window.__ocOnRouteChanged` callback (a `orderRouteRecalc` végén hívva) frissíti a review-t ha nyitva van.
8. **i18n** — 7 új kulcs (`oc.stopsHintAcc`, `oc.stopCollapse`, `oc.stopEmpty`, `oc.empty`, `oc.legsHead`, `oc.legsUnit`; a `oc.stopsHint` felváltva). RO-alap + HU pár. Cache-bust `?v=20260824wcard` — `style.css`, `console-shared.js`, `order-wizard.js`, `i18n.js` mind (admin.html + manager.html).

### Amit NEM változtat
- Szerver-oldali fuvar-mentés (`comCreate`, multi-stop payload, `stops[]` seq_index) érintetlen — a wizard továbbra is a legacy `createOrder()`-t hívja
- A `_commitStopsToLegacy` viselkedés változatlan (top-mezőkbe elsőnek beírt pickup/delivery, `#oExtraStopsList`-be a többi interleaved-sorrendben)
- A klasszikus 1 felrakó + 1 lerakó fuvar-flow változatlan, a térkép-`via` funkció megmarad
- A többi 4 pane (Beérkező, Ügyfél kérések, stb.) nincs érintve

### Teszt
- Szintaxis-check mind az 5 módosított JS-fájlra (order-wizard.js, console-shared.js, routeEstimate.js, routePlannerHandlers.js, i18n.js) — zöld
- **981 Jest zöld** (0 törött, 45 skipped valós-DB); nincs regresszió
- Vizuális ellenőrzés a jelenlegi cache-bust utáni élesben teendő

## 2026-08-24 — Sofőr fuvar-kártya: multi-stop akkordeon — minden stop külön csukható, alapból CSAK a következő van nyitva

### Miért
A multi-drop fuvarnál (interleaved: pu→de→pu…) a „🛣️ Útvonal (a diszpécser sorrendjében)" szekció **egyszerre az ÖSSZES stopot** kinyitva mutatta — a sofőrnek végig kellett görgetnie a listát, hogy megtudja, épp mi jön. A stopok között nem volt hierarchia; a következő teendő nem ugrott ki.

### Mit tesz
1. **`public/sofer.js` `renderFuvarCard` (interleaved ág)** — minden `.fd-stop-block.fd-stop-seq` mostantól **egyénileg összecsukható** (`fd-stop-coll`); a fejlécen státusz-badge + kind-ikon + `stop_index` # + `seq_index` sorszám mellé kompakt összegzés (📍 város · 🏢 cég) került, hogy csukott állapotban is azonosítható. Az első nem-elvégzett (`!done_at`) stop kap **narancs „ez jön / urmează" badge**-et + kék halo keretet, ÉS alapból nyitva van; az összes többi csukva.
2. **Új `toggleFuvarStop(orderId, seqIdx)` (`public/sofer.js`)** — akkordeon: másik stop nyitásakor a korábban nyitva lévő automatikusan bezáródik. A `fdstop_<orderId>_<seqIdx>` prefix miatt más fuvar stopjai érintetlenek. Enter/Space is működik (billentyűzet-elérhetőség).
3. **`public/sofer.css`** — új `.fd-stop-coll` blokk: kattintható fejléc hover-rel, chevron ▸/▾ a fejléc jobb szélén, kompakt sum-sor csukott állapotban, „ez jön" narancs pilula (`.fd-stop-next`), és a nyitott stop kártya diszkrét kék keret + halo (`0 0 0 2px rgba(96,165,250,0.15)`) — egy pillantással kiderül, épp mi jön.
4. **i18n** — 1 új kulcs (`sof.det.next`, RO+HU). Cache-bust `sofer.html` `?v=20260824stopacc` (i18n.js + sofer.js + sofer.css).
5. **Nem érintett** — klasszikus fuvar (1 fel + 1 lerakó, VAGY tisztán pu…→de…) marad a jól ismert kétszekciós ⬆️/⬇️ elrendezésben (fázis-vezérelt open/close); a fuvar-kártya összecsukott fejléce (dátum · cég · város) érintetlen; állomás-idővonal (🚚 Fuvar állapota) érintetlen; állomás-akciógomb (`driverStopAction`) érintetlen; multi-drop UIT-gomb minden lerakónál a kinyitott stop-blokkban látszik (mint eddig).

### Regresszió-védelem
- `tests/integration/sofer-client-flow.test.js` + `sofer-tour.test.js` — **52 zöld** (nincs regresszió az állomás-léptetésben / draft-restore / offline outbox / demó-intercept fluxusokban).

### Kockázat
Alacsony — tisztán kliens-oldali render + CSS + egy új top-level segéd (`toggleFuvarStop`); szerver-oldal, DB és háló-hívás érintetlen.

---

## 2026-08-24 — Fuvar-kiírás: állomás-sorrend megőrzése (interleaved) + autocomplete mostantól MINDEN cím-/cég-mezőn

### Miért
A diszpécser bevitele „2 felrakó → 5 lerakó → 3 felrakó → 1 lerakó" sorrendben eddig ELVESZETT: a szerver a `order_stops` táblát kind-en belüli `stop_index` szerint tárolta, a sofőr felülete pedig két külön szekcióban (ELÖL az ÖSSZES felrakó, HÁTUL az ÖSSZES lerakó) rendelte. A sofőrnek nem volt látható a bevitel valós sorrendje, és „ugyanaz a cím" második beírása is a hátsó szakaszba került → úgy tűnt, „nem enged duplikálni". Emellett a wizard step 2 + Extra stops sorok nem használták a `getOrderFieldSuggestions` autocomplete-et, tehát a korábban beírt cím/cég ott NEM javasolódott.

### Mit tesz
1. **Új `order_stops.seq_index` oszlop** (`db/order-stops-seq.sql`, idempotens migráció) — GLOBÁLIS bevitel-sorrend (0..N-1) a fuvaron belül. A kind-en belüli `stop_index` megmarad (mirror-trigger és per-kind indexelés arra épül). Backfill: régi soroknál `pickups-elöl, deliveries-utána` — bit-azonos a régi UI-val.
2. **`lib/orderStops.js` `normalizeStops(o)` — ordered `stops[]` bemenet elsőbbség** — a szerver mostantól elsőként az `o.stops[]` egyetlen ordered tömbjét használja (megőrzi az interleaved sorrendet). A régi `pickups[]/deliveries[]` út visszamenőleg működik (fallback). A visszaadott `normalized` új `seq` mezőt tartalmaz (a bevitel sorrendje). `replaceStopsForOrder` INSERT-el `seq_index`-et.
3. **`handlers/orders.js`** — `getMySoferOrders` / `getOrderById` / `comList` JSON_AGG mostantól `seq_index`-et is olvas és `ORDER BY COALESCE(s.seq_index, 999999) ASC` szerint rendez. A régi kind DESC / stop_index ASC csak fallback.
4. **`public/order-wizard.js` `_commitStopsToLegacy`** — publikálja az `OC.stops` interleaved tömbjét `window.__ocStopsSeq`-be; a top-mezőkbe a BEVITEL SORRENDJÉBEN első pickup + első delivery kerül; az `oExtraStopsList` sorai szintén DOM-hű interleaved rendben (nem pickups-elöl-deliveries-utána). `_syncStopsFromLegacyIfEmpty` elsősorban a `__ocStopsSeq`-ből tölt vissza (Vissza/Tovább lépés).
5. **`public/console-shared.js` `createOrder` / `saveOrderEdit`** — küldi az új ordered `stops[]` payloadot (a wizard-ból VAGY top+extras DOM-sorrendből). A régi `pickups[]/deliveries[]` mezőket is elküldjük visszafelé kompatibilis fallback-ként. `populateExtraStopsFromOrder` a szerkesztő újratöltésénél `seq_index` szerint iterál, és pontosan azt a pickup/delivery-t hagyja ki, amely a top-mezőket tükrözi (stop_index=0 pickup + MAX(stop_index) delivery) — nincs duplikáció, a sorrend megőrizve.
6. **`public/sofer.js` `renderFuvarCard`** — új `_seqStops` (seq_index szerinti sorrend). Ha 2+ kind-váltás történik a sorrendben (valódi interleaved, pl. pu→de→pu), egyetlen 🛣️ „Útvonal (a diszpécser sorrendjében)" szekció, minden stop kind-badge + státusz + `stop_index` #-szám + `seq_index` sorszámmal. Klasszikus fuvarnál (1 fel + 1 lerakó vagy pu…→de…) marad a jól ismert kétszekciós ⬆️/⬇️ elrendezés. `_computeNextStopOptions` szintén seq_index szerint jár: az első nem-lezárt stop a következő akció horgonya.
7. **Autocomplete kiterjesztése** — a `getOrderFieldSuggestions` (`handlers/orders.js`) új UNIÓS `loc` és `firma` kulcsokat is visszaad: minden korábbi fuvar `loc_incarcare`/`loc_descarcare`/`order_stops.loc` és `firma_incarcare`/`firma_descarcare`/`order_stops.firma` értékét EGY listába uniózva. A wizard step 2 inputjai (`ocStopLoc_i`/`ocStopFirma_i`) és az `addExtraStopRow` új extra-sorok `data-sg="loc"`/`data-sg="firma"` attribútumot kapnak → a közös `ensureOrderSgDelegate` legördülő automatikusan felkínálja ugyanazokat a javaslatokat, mint a top-mezőknél. Az extra-sorok Photon-autocomplete-et + ⭐ FavLocations pickert is kapnak (kind-hű szűrés: pickup→load, delivery→unload).
8. **Duplikáció mostantól explicit engedélyezett** — a fenti fix mellékhatása: ugyanazt a mentett helyet több stop-on bármikor kiválasztható; ugyanaz a cím/cég többször beírható (autocomplete csak javasol, sosem tilt).

### Fájl-lista
- Új: `db/order-stops-seq.sql`.
- Módosított: `lib/orderStops.js`, `handlers/orders.js`, `public/order-wizard.js`, `public/console-shared.js`, `public/sofer.js`, `public/i18n.js` (`sof.det.route` új kulcs RO+HU), `public/admin.html`+`manager.html`+`sofer.html` cache-bust `?v=20260824seq`.
- Teszt: `tests/unit/orderStops.test.js` — új „stops[] ordered — interleaved sorrend megőrizve seq_index-ben" eset (4-stop interleaved bevitel → seq_index [0,1,2,3] + kind [pu,de,pu,de]); a régi replaceStopsForOrder-teszt oszlop-sorrend frissítve (arrived_at $10). **981 Jest zöld** (0 törött, 45 skipped valós-DB).

---

## 2026-08-24 — Sofőr BEMUTATÓ V2 — teljes újratervezés: önálló `/sofer-demo` sandbox oldal (mindenben nyomogatható)

### Miért
Sofőr visszajelzés: **„nem használható ez, nem lehet szimulálni a használatot"**. A valós felületre rakott overlay-tour (PR #344 → #346) alapvetően nem működött jól — a demó fuvart injektáltuk a valós cache-be, a valós fetch-eket próbáltuk mockolni interceptekkel, ami sok ponton szivárogó és félrevezető volt. A sofőr nem tudta „megélni" a felületet.

### Mit tesz — TELJES ÚJRATERVEZÉS
1. **Új önálló oldal `/sofer-demo`** (`public/sofer-demo.html`, ~800 sor standalone HTML+CSS+JS) — a valós felülettől TELJESEN ELSZIGETELT sandbox. Nincs backend-hívás; minden lokális `in-memory` state-ben él. A sofőr TÉNYLEG végigkoppintja: kártya kinyit, állomás-gomb léptet (📍→📦→📍→✅ vizuálisan), határátlépés BE/KI mock napló, menetlevél mock kitöltés (km, mentés-toast), iratok, chat, PTR, bug FAB.
2. **Telefon-mockup a képernyő közepén** — sötét telefon-keret, világos képernyő a valós sofer-felület stílusában (fejléc + kártyák + nagy gombok). Bal oldalon (asztalon) vagy alul (mobilon) egy magyarázat-panel: „N/12 lépés" progressbar + cím + törzs + hint + Vissza/Tovább/Kihagyás gombok.
3. **12 lépéses interaktív wizard**: (1) Welcome → (2) Főoldal áttekintés → (3) Fuvar-kártya kinyit → (4) Állomás-gomb (kattintásra léptet) → (5) Menü-áttekintés → (6) Határátlépés (kattintásra napló) → (7) Menetlevél → (8) „Menetlevél létrehozása" (kattintásra 2. lépés form) → (9) Iratok → (10) Chat → (11) PTR (pill villan) → (12) 🎉 Kész + „Nyisd meg az igazi appot" gomb.
4. **A wizard reagál a mockup-interakcióra** — az interaktív lépéseken (`waitAction: true`): ha a sofőr rákoppint a mockup megfelelő gombjára, a wizard AUTOMATIKUSAN továbblép; ha nem találja, a jobb oldalon „Tovább →" gombbal kézzel is léphet.
5. **Auto-átirányítás első belépéskor** — `sofer.js` az `authMe.then()`-ben: ha `!localStorage['vs_sofer_demo_seen']` és a GDPR-banner nem látszik és nincs mentett menetlevél-piszkozat → 1.2 s után `window.location.href = '/sofer-demo'`. A demó Kilépés gombja beállítja a `vs_sofer_demo_seen=1` jelzőt, így legközelebb már nem irányít újra.
6. **„🎓 Bemutatás" nav-kártya a főoldalon** — a `/sofer-demo`-ra ugrik (nem indít overlay-tour-t). Bárki bármikor újranyithatja tanulásra.
7. **Régi overlay-tour ELTÁVOLÍTVA a valós appról** — a `sofer-tour.js` betöltése kikerült a `sofer.html`-ből (a fájl a diszken marad opcionális törléshez); a `sofer.js`-ben az intercept-guardok (`window.SoferTour && …`) biztonságosan false-ra esnek, tehát a valós fetch-ek tisztán futnak.

### Szerver / DB
- **1 új route** `routes/pages.js`: `GET /sofer-demo` `Sofer|Admin|Manager` szerep-védelemmel, statikus HTML-t szolgál ki. Nincs séma-változás, nincs új handler.

### Kliens
- **ÚJ `public/sofer-demo.html`** — önálló standalone oldal (HTML + CSS + JS + fallback szótár).
- **`public/sofer.html`** — a „🎓 Bemutatás" nav-kártya `onclick` `/sofer-demo`-ra ugrik; a `sofer-tour.js` betöltés kivéve; cache-bust `?v=20260824demo`.
- **`public/sofer.js`** — az `authMe.then()` auto-start ág átirányít `/sofer-demo`-ra (a régi `SoferTour.start(true)` helyett), figyelembe véve a `vs_sofer_demo_seen` localStorage jelzőt + GDPR-banner + mentett draft.
- **`routes/pages.js`** — új `/sofer-demo` route.

### Teszt
- **ÚJ `tests/integration/sofer-demo-page.test.js`** (5 új eset): route regisztrálva Sofer/Admin/Manager védelemmel; HTML fő struktúra (mockup + 5 scene + wizard nav + Kilépés → `/sofer`); mind a 12 wizard-lépés i18n kulcsa; inline JS szintaxis-tiszta + minden publikus fn exportálva; VM-ben boot: `guideNext` / `mockNavToScene` / `mockBorderTap` / `mockStopStep` / `mockWbCreate` / `mockToast` hibamentesen fut.
- **Frissítve `tests/integration/sofer-tour.test.js`**: az auto-start regressziós teszt most a `/sofer-demo` átirányítást ellenőrzi (`vs_sofer_demo_seen` + `window.location.href = '/sofer-demo'`) a régi `SoferTour.start(true)` helyett.
- **980 Jest zöld** (előző 975 → 980, +5 új demo-teszt), 45 skip valós-DB. Nincs regresszió.

---

## 2026-08-23 — Sofőr bemutató: átlátszó overlay (a valós app végig látszik) + „Bemutatás" gomb dupla széles

### Miért
Sofőr visszajelzés: „nem lett a legjobb mert elhomályosítja a hátteret nem a valós appot mutassa be plusz a bemutato gomb dupla szeles legyen". Két gyökér-ok:
1. Az overlay `rgba(15,23,42,0.62)` fátylat rakott a valós app-ra, és a spotlight `box-shadow: 0 0 0 9999px rgba(...,0.62)` a lyukon kívül is elsötétített → a sofőr a bemutatóban nem a valós felületet látta, hanem egy sötét fátyolt egy kis lyukkal.
2. A „🎓 Bemutatás" nav-kártya csak egy oszlopot foglalt a 2-oszlopos gridben — apró volt, könnyen elveszett.

### Mit tesz
1. **Overlay teljesen átlátszó** — `background: transparent` (a `pointer-events: auto` marad, hogy a mellé-kattintást elfogja és ne kattintson a sofőr másra véletlenül a spotlighton kívül).
2. **Spotlight 4-rétegű vastag narancs kiemelés** (`box-shadow`) — belső narancs keret + fehér kontraszt-gyűrű + narancs glow + széles halo → a valós app végig látszik, a spotlight a fátyol nélkül is jól kiugrik.
3. **Pulzáló gyűrű erősebb** — nagyobb (`scale 1.15`) és halványabb (`opacity 0.3`) alsó pontig, hogy fátyol nélkül is figyelemfelkeltő legyen.
4. **„🎓 Bemutatás" nav-kártya dupla széles** — `style="grid-column: 1 / -1"` (teljes szélesség egy sorban). Konzisztencia miatt a **Kilépés kártya is span 2**-re állítva → két nagy sáv a nav-grid alján a Határátlépés/Menetlevél/Iratok/Chat 2×2 rácsa alatt.
5. **Cache-bust** `sofer.html` `?v=20260823tour3`.

### Szerver / DB
- Nincs változás — tisztán kliens-oldali CSS + inline stílus.

### Kliens
- **`public/sofer-tour.js`** — `.st-ov` `background` `rgba(15,23,42,0.62)` → `transparent`, `backdrop-filter:blur(3px)` törölve. `.st-spot` `box-shadow` átírva 4-rétegűre (narancs keret + fehér gyűrű + glow + halo, a `9999px` sötétítő fátyol EL). `.st-spot.pulse::after` `scale(1.08)`→`scale(1.15)`, `opacity .35`→`.3`.
- **`public/sofer.html`** — a `#soferTourNavCard` + a `logout` nav-kártya inline `style="grid-column: 1 / -1"`; script cache-bust `?v=20260823tour3`.

### Teszt
- **975 Jest zöld** (nincs regresszió). A tour-teszt visszafelé kompatibilis (a demó-injekció és a `SoferTour` API viselkedése azonos, csak a megjelenés változott).

---

## 2026-08-23 — Sofőr bemutató UX-fix: tooltip max-magasság + belső scroll + sticky footer, MINDEN lépésen „Tovább" gomb

### Miért
A PR #344 után a sofőr jelezte, hogy a bemutató alatt „van ami kiesik a képernyőből és nem katintható tovább". Két gyökér:
1. A tooltip `position: fixed` volt magasság-korlát nélkül — hosszú szövegű + calloutos lépésen kis képernyőn (alacsony viewport) a Vissza/Tovább/Kihagyom gombsor lelógott a viewport-ból, elérhetetlen lett.
2. A `waitClick` lépéseken nem volt „Tovább" primary gomb — csak a valódi kiemelt gomb megkoppintása léptetett (vagy a Kihagyom, ami leállította a teljes tour-t). Ha a sofőr nem találta / nem tudta megnyomni a kiemelt gombot (pl. a spotlight alatt más elemre koppint), beragadt.

### Mit tesz
1. **`.st-tip` átalakítás** — `display: flex; flex-direction: column; max-height: calc(100vh - 24px); box-sizing: border-box`. A tartalom két részre bomlik:
   - **`.st-body`** — görgethető törzs (`overflow-y: auto`, `min-height: 0`): progressbar + cím + magyarázat + callout + „👉 Koppints a kiemelt gombra vagy nyomd a Tovább-ot" hint. Ha a szöveg nem fér, itt scrollál.
   - **`.st-footer`** — sticky lábléc (`position: sticky; bottom: 0; background: #fff`): a Vissza/Tovább gombsor + halvány „Kihagyom a bemutatót" link MINDIG látszik.
2. **MINDEN nem-utolsó lépésen primary „Tovább →" gomb** — a `waitClick` esetekben is (eddig csak a Kihagyom volt). Ha a sofőr nem találja a kiemelt gombot vagy a spotlight nem működik, kézzel léphet. A valódi klikk továbbra is működik (spotlight átengedi + capture-listener léptet).
3. **`_positionTooltip` finomítás** — új „egyik sem fér el" fallback: ha se alul se felül nem fér a teljes tooltip, viewport-belülre kényszerítjük (`top = max(12, vh - th - 12)`), és a belső scroll biztosítja, hogy minden elérhető.
4. **Kompaktabb tooltip** — kisebb padding (14/16), kisebb betű (13.5px a gombokon, 11.5px a hint-en), 80px min-width a gombokon (kis képernyőn három gomb is elfér egy sorban).
5. **1 új i18n kulcs** (`sof.tour.tapReal`, RO+HU) + cache-bust `sofer.html` `?v=20260823tour2`.

### Szerver / DB
- Nincs változás — tisztán kliens-oldali CSS + JS finomítás.

### Kliens
- **`public/sofer-tour.js`** — CSS blokk a `.st-tip`-re és gyerekeire átírva (max-height, flex, sticky footer); `_renderTooltip` szétosztva `.st-body` + `.st-footer` szerkezetre; `_positionTooltip` új „nem fér el" fallback ág.
- **`public/i18n.js`** — új `sof.tour.tapReal` (RO+HU).
- **`public/sofer.html`** — `sofer-tour.js` + `i18n.js` cache-bust `?v=20260823tour2`.

### Teszt
- Szintaxis-ellenőrzés + teljes suite: **975 Jest zöld** (nincs regresszió); a `sofer-tour.test.js` mind a 10 esete zöld (a struktúra-változás visszafelé kompatibilis — a `SoferTour` API és a demó-injekció viselkedése azonos).

---

## 2026-08-23 — Sofőr: interaktív első-belépéses BEMUTATÓ (DEMÓ fuvarral) + „🎓 Bemutatás" gomb az újranyitáshoz

### Miért
Az új sofőrt eddig kézzel kellett betanítani a felületre — mi micsoda, mi függ össze mivel, mit ne bántson. Volt aki az „állomás-gombot" nem merte megnyomni, mert nem tudta hogy VISSZAVONHATATLAN, más a menetlevelet nem találta meg, harmadik a bon-scannerről nem tudott. Kérés: **az első regisztrációba legyen példa fuvar és példa menetlevél is, hogy tényleg nyomogassa végig, és legyen „Demó" gomb, amivel bármikor újranyithatja** — így képzés nélkül is megtanulja magától.

### Mit tesz
1. **Új önálló modul `public/sofer-tour.js`** (~700 sor, IIFE) — `window.SoferTour = { start(force), stop(), isDone(), resetSeen(), demoIntercept(kind, action), _next(), _prev(), _reflow() }`. Semmi új szerver-oldal; tisztán kliens.
2. **DEMÓ fuvar injektálva a főoldali `_soferOrdersCache`-be** (`id: 'CMD-DEMO-001'`, `_isDemo: true`, Cluj-Napoca → București, DEMO-01/DEMO-02 rendszám, FTL 22 000 kg, 2 stop-tömb). A rendes `renderFuvarCard` renderelni tudja; a wrapper `data-order-id` + `data-tour-demo="1"` markert kap, a kártya tetejére napnyugta gradiens **📚 DEMÓ** badge kerül — sose téveszti össze valós fuvarral.
3. **14 lépéses coach-mark walkthrough** (RO-alap + HU): 👋 Welcome center-card → topbar/nyelvváltó → kiosztott fuvarok szekció → DEMÓ kártya kinyitása (várja a valódi klikket) → állomás-gomb (várja a valódi klikket, léptet: 📍→📦→📍→✅) → 🛂 Határátlépés menü → 🇷🇴 RO BE gomb (várja a klikket) → 📄 Menetlevél menü → „📄 Menetlevél létrehozása" gomb → 📷 Bon szkennelés (AI) → 📁 Iratok/CMR → 💬 Chat → ↓ Pull-to-refresh → 🐛 Bug FAB → 🎉 Kész center-card.
4. **Interaktív, tényleg végigkoppintható** — a lépések nagy része (kártya-kinyitás, állomás-gomb, határátlépés BE, menetlevél/iratok/chat nav) a valódi UI-elemre vár koppintás-figyelővel (globális `click` capture). A sofőr **tényleg megnyomja** a valós gombot; a demó-intercept guardolja, hogy ne menjen a szerverre.
5. **Demó-intercept 6 kritikus akcióra** (`driverStopAction`, `driverMilestone`, `sendBorderCross`, `submitFuvarlevel`, `uploadDoc`, `submitHandover`): a `sofer.js` a függvény elején hívja a `SoferTour.demoIntercept()`-et — ha aktív tour vagy DEMÓ id, azonnal `return` (nincs fetch, nincs bizonylat, nincs riasztás), csak egy „✅ DEMÓ: …" toast + auto-továbblép a következő lépésre. A DEMÓ id-re a védőháló akkor is él, ha a tour már véget ért (racing-védelem).
6. **Az állomás-gomb a DEMÓ kártyán is „élőben" léptet vizuálisan** — a `driverStopAction`-ba tett intercept-ág a demó `stops` tömbjén elvégzi a lokális lépést (`arrived_at`/`done_at` NOW), és újrarajzolja a kártyát → a következő gomb-felirat is stimmel (📍→📦→📍→✅), a sofőr érezhető visszajelzést kap.
7. **„🎓 Bemutatás" nav-kártya a főoldal grid-jén** (a Kilépés fölött) — kék-indigó szaggatott keretes; koppintásra `SoferTour.start(true)` → az adott sofőr bármikor újranyithatja tanulásra. `localStorage['vs_sofer_tour_done:<email>'] = '1'` csak azt jelzi, hogy egyszer már látta (auto-start feltétele) — nem tiltja az újrafuttatást.
8. **Első belépés auto-start** — a `sofer.js` `authMe.then()` végén, a `_meData` betöltése után 1.2 s késleltetéssel: ha `!SoferTour.isDone()` ÉS a GDPR-banner nem látszik (annak elsőbbsége van) → `SoferTour.start(true)`. Aki már látta, nem kap újra automatán, csak ha rákoppint a gombra.
9. **Overlay UX** — teljes-képernyős fátyol + spotlight-lyuk a célon (átengedi a valós koppintást) + tooltip-kártya (progressbar, cím, magyarázat, opcionális callout, Vissza/Tovább gombok + halvány „Kihagyom a bemutatót" link). A tooltip a cél alatt/fölött pozicionál (viewport-tudatos), a spotlight körül pulzáló sárga gyűrű. Center-card a welcome/kész lépéshez. Nyelvváltásra `_reflow()` újrarajzol.

### Szerver / DB
- **Nincs séma-változás, nincs új szerver-handler** — tisztán kliens-oldali. A demó SEMMILYEN valós adatot nem hoz létre (a demó-intercept a fetch előtt jár).

### Kliens
- **ÚJ `public/sofer-tour.js`** (~700 sor). Cache-bust `?v=20260823tour`.
- **`public/sofer.html`** — új `<div class="sofer-nav-card" id="soferTourNavCard">🎓 Bemutatás</div>` a nav-grid-en (Kilépés fölött); új `<script src="/sofer-tour.js?v=20260823tour"></script>` a `sofer.js` után; `i18n.js` cache-bust `?v=20260823tour`.
- **`public/sofer.js`** — (a) auto-start ág az `authMe.then()`-ben (1.2 s után, GDPR-banner elsőbbség); (b) demó-intercept guard a 6 kritikus akció elején (`driverStopAction`, `driverMilestone`, `sendBorderCross`, `submitFuvarlevel`, `uploadDoc`, `submitHandover`); (c) `renderFuvarCard` a wrapperre `data-order-id="…"` + demó esetén `data-tour-demo="1"` + tetejére `.st-demo-badge` — a tour így találja meg a kártyát és a benne lévő valós gombokat.
- **`public/i18n.js`** — **48 új `sof.tour.*` kulcs** (RO-alap + HU): navigációs feliratok (`navBtn`, `demoBadge`, `demoRef`, `demoToast`, `next`/`prev`/`skip`/`stop`), és a 15 lépés címei + törzsei + calloutjai (`s0.title`/`s0.body`/`s0.start`, `s1.title/body`, …, `s14.title/body/close`).

### Teszt
- **ÚJ `tests/integration/sofer-tour.test.js` (10 új eset)**: IIFE hibamentesen betölt és exportálja az API-t; `isDone`/`resetSeen`/`stop(true)` perzisztencia; `start()` a welcome center-modalt a body-hoz csatolja (VallorSoft + Kezdés szöveg); `_next()` × 2 → DEMÓ fuvar bekerül a cache-be, `_isDemo=true`, kirenderelődik a `#kiosztottList`-be `data-tour-demo="1"` markerrel; `stop()` eltávolítja a DEMÓ fuvart ÉS a tour DOM-ot; `demoIntercept` aktív tour alatt border/waybill/doc/handover→true, egyéb→false; tour NÉLKÜL a DEMÓ id-re továbbra is true (védőháló); regresszió-védelem: a sofer.js 6 kritikus útján és a `renderFuvarCard`-ban ott vannak az intercept-hívások + a demó-markerek; az auto-start ág is bent van. **975 Jest zöld** (előző 965 → 975, +10; nincs regresszió).

---

## 2026-08-22 — Sofőr: lehúzással frissítés (pull-to-refresh, natív PWA-érzet)

### Miért
A sofőr felület mobil PWA-ban (kezdőképernyőre telepítve) a natív böngésző pull-to-refresh-t elveszti — a `body`-n szándékos `overflow:hidden` + `overscroll-behavior:none` blokkolja (különben a menetlevél-form billentyűzet-visszapattanása véletlenül refresh-hez vezetne). A sofőrök jelezték, hogy a többi mobil-appban ezt megszokták → új adat lekérésére most az al-menük közötti nav-kattintás vagy az app újranyitás kell.

### Mit tesz
1. **Új közös pull-to-refresh** (`initSoferPullToRefresh` IIFE a `public/sofer.js` végén) — a látható `.pane-sofer` (fő görgethető panel) tetején, ha a `scrollTop === 0` és a sofőr lefelé húz, egy pill jelenik meg középen felül: `↓ Húzd le a frissítéshez` → küszöb (70 px lassított útból) fölött zöld gradiensre vált `↑ Elengedéskor frissítés` → elengedéskor spinner + `Frissítés…`.
2. **Aktív szekció szerinti újratöltés** — `sec-dash` esetén `loadDashOrders` + `loadSoferMiniStats` + `loadMyAssignedVehicle` + `renderPendingReceipts` + `applyBonScanVisibility`; `sec-fuvar`-nál (csak step1-en) `loadSoferOrders` + `renderDraftResume` + `renderPendingReceipts` — a step2 menetlevél-űrlap adatait NEM bántja; `sec-border` → `loadBorderLog`; `sec-docs` → `loadDocOrderOptions`; `sec-chat` (WhatsApp-átirányítós) érintetlen.
3. **Blokkolt esetek** — folyamatban lévő frissítés, nyitott modal (`hoModal`/`bugModal`/`wbConfirmModal`/`receiptReviewModal`/`orderPickerModal`/`wbLocModal`/`sofConfirmModal`/`sofTimeModal`/`sofChoiceModal`/`pendingAddModal`/`orphRangeModal`), bevitel közben (INPUT/TEXTAREA/SELECT/contentEditable). Ha a húzás közben a sofőr feljebb görget (scrollTop > 0), a PTR megszakad.
4. **Csak érintőképernyős eszközön aktív** — `hasTouch` = `'ontouchstart' in window || navigator.maxTouchPoints > 0`; asztali gépnél az IIFE azonnal return-ol, semmi nem történik.
5. **CSS** (`public/sofer.css` új blokk): `.sof-ptr` pill (fixed top center, kék→zöld gradiens ready/refresh állapotban, `env(safe-area-inset-top)` figyelembevétel a notchos telefonokhoz), `@keyframes sof-ptr-spin` a spinnerhez. A pill `pointer-events:none` — nem zavarja meg a görgetést, csak vizuális.
6. **Sub-mp visszatérés** — a `refreshCurrent` fire-and-forget indítja a betöltőket, 900 ms után a pill visszahúzódik és unlockolja a következő húzást. A háttérben az egyes handlerek folytatják az adatlekérést és renderelést a saját ütemükben.

### Szerver / DB
- **Nincs séma-változás, nincs új szerver-handler** — tisztán kliens-oldali fluxus a meglévő `load*` handlereket használva.

### Kliens
- **`public/sofer.js`** — új `initSoferPullToRefresh` IIFE a fájl végén (~185 sor): `ensurePill` / `setState` / `visiblePane` / `isModalOpen` / `refreshCurrent` / `onStart` / `onMove` / `onEnd` (touch event handlerek), THRESHOLD/MAX_PULL/DAMP konstansok.
- **`public/sofer.css`** — új `.sof-ptr` + `.sof-ptr.ready` + `.sof-ptr.refresh` + `.sof-ptr-icon` + `@keyframes sof-ptr-spin` blokk a fájl végén.
- **`public/i18n.js`** — 3 új kulcs (`sof.ptr.pull`, `sof.ptr.release`, `sof.ptr.refreshing`, RO-alap + HU). Cache-bust `sofer.html` `sofer.js`+`sofer.css`+`i18n.js` `?v=20260822ptr`.

### Teszt
- Szintaxis-ellenőrzés + teljes suite: **965 Jest zöld** (nincs regresszió, 42/42 sofer-client-flow zöld). A PTR IIFE a teszt-sandboxban azonnal return-ol (`hasTouch` = false → nincs touch-event a JSDOM-mentes stubban), így nincs mit tesztelni belőle unit-szinten; a hozzáférhető szempontok (tartja a `_meData`-t stb.) érintetlenek.

---

## 2026-08-22 — Sofőr menetlevél: bon-scan orphan bin, „mentett" és „elkezdett" menetlevél összeolvasztása, pending-add popup

### Miért
Ha a sofőr rácsapott a `📷 Bon szkennelés (AI)` gombra, DE közben nem volt megkezdett menetlevele, a rendszer az `rrAccept`-nél **automatikusan létrehozott egy teljesen üres draft-ot** csak azért, hogy legyen hová tenni a scannelt tétel. Ez a következő menetlevél-nyitáskor mint „megkezdett menetlevél" jelent meg és folytatásra kínálta magát. Ráadásul volt egy külön „Mentett menetlevelek (telefonon)" szekció is (a manuális `saveLocalDraft`-hoz), ami két szinte azonos rendszert működtetett párhuzamosan → tipikus zavaró élmény. Ha a sofőr törölte a piszkozatot, a beírt / bon-alapú tankolás/vásárlás sorok **elvesztek**.

### Mit tesz
1. **Az `rrAccept` NEM hoz létre üres draft-ot** többé. Ha nincs step2 és nincs megkezdett draft → a scannelt tétel az **orphan binbe** (`vs_sofer_orphan_items`, per-sofőr localStorage) kerül. Van megkezdett draft → mint eddig, oda kerül.
2. **A menetlevél Plecare-je után új „📋 Korábbi tétel — hozzáadod?" popup** — az orphan bin sorai + a queue ready-státuszú scannelt bonjai egyetlen listában, alapból mind pipálva, `Mind` / `Egy sem` gyors-választással. `✓ Hozzáadás`: a kijelöltek a szerkesztőbe kerülnek + a forrásból (bin / queue + kép) törlődnek. `Kihagyás`: érintetlen, a beküldés előtt még egyszer szólunk.
3. **A törölt draft tankolás/vásárlás sorai megmaradnak** — `fuvarCreate` „TÖRLÉS"-ága és `discardDraft` egyaránt az orphan binbe menti az alim/ach sorokat, MIELŐTT a draft-ot törli (csak a valódi tartalmú sorokat, üres „➕" sorokat kihagyva). A következő menetlevél nyitásakor a popup magától felajánlja őket.
4. **„Mentett menetlevelek (telefonon)" szekció eltávolítva** — a sofer.html-ből a szakasz-fejléc + lista + a step2 `💾 Mentés a telefonra` gomb kikerült. Csak az automatikusan-mentett draft él (per-sofőr localStorage-ban, éppúgy mint eddig), tehát a sofőr NEM lát külön „mentett" és „elkezdett" listát. Az offline outbox mechanizmus háttérben tovább használja a `soferLoadLocalDrafts` array-t `pendingSubmit=true` jelzővel — funkcionálisan érintetlen, csak nincs manuális UI hozzá.
5. **Beküldés előtti figyelmeztetés** — a `_submitFuvarlevelFinal`-ban, a `wbConfirmOpen` ELŐTT: ha az orphan binben van olyan tétel, aminek DÁTUMA (óra nem számít, ahogy a felhasználó kérte) az indulás–érkezés napok közé esik, a `orphRangeModal` felugrik. A sofőr eldönti: `✓ Hozzáadás` (a menetlevélre + törlés a binből) / `🗑 Törlés` (nem ide tartozik, dupla-confirm-mel törli a binből) / `Mégse` (folytatja a beküldést, a bin változatlan).

### Szerver / DB
- **Nincs séma-változás, nincs új szerver-handler** — a fluxus tisztán kliens-oldali. A meglévő `scanReceipt` / `confirmReceiptExtraction` / `fuvarlevel-save` végpontok érintetlenek.

### Kliens
- **`public/sofer.js`** — új orphan-bin szekció (`LS_ORPHAN_KEY`, `orphanLoad/Store/AddAlim/AddAch/ClearAll/Count/SaveFromDraft`); új pending-add popup szekció (`_pendingAddRows` állapot, `_receiptToRow`, `_collectPendingAddItems`, `openPendingAddModal`, `pendingAddSelectAll`, `pendingAddConfirm`, `pendingAddSkip`, `_pendingAddClose`); új orphan-range szekció (`_orphanRangeItems`, `_openOrphanRangeModal`, `orphRangeAdd`, `orphRangeDelete`, `orphRangeCancel`, `_closeOrphRange`). Módosítva: `rrAccept` (no-draft → orphan bin), `fuvarCreate` (delete-ág → `orphanSaveFromDraft`), `discardDraft` (ua.), `_startFreshWaybill` (Plecare után `openPendingAddModal` → `fuvarStep2`), `fuvarStep2` (a `_pendingAddRows` konzumálása az alim/ach konténerbe), `_submitFuvarlevelFinal` (orphan-range check a `wbConfirmOpen` előtt).
- **`public/sofer.html`** — `#localDraftsBox` szekció-fejléc eltávolítva, a hordozó div `display:none`-ra váltva (a legacy `renderLocalDrafts` hívások nem törnek). `💾 Mentés a telefonra` gomb kivéve a step2-ből. Új modálok: `#pendingAddModal` (📋 Korábbi tétel — hozzáadod?) és `#orphRangeModal` (⚠️ Mentett tétel a menetlevél időszakában) — a projekt sof-modal mintáját követve (glass, ujjbarát gombok, világos/sötét téma).
- **`public/i18n.js`** — 15 új kulcs (`sof.pa.*` × 8 + `sof.or.*` × 6 + `sof.resume.discarded` átfogalmazva); az `sof.offlineHint` szöveg is átfogalmazva („nincs mentett vs. elkezdett — csak elkezdett" konvencióhoz igazítva). Cache-bust: `sofer.html` `sofer.js`+`i18n.js` `?v=20260822orphan`.

### Teszt
- **`tests/integration/sofer-client-flow.test.js`** +8 új eset a `describe('orphan bin — árva tankolás/vásárlás sorok megőrzése')`-ben: (a) rrAccept nincs draft → orphan binbe, NEM keletkezik üres draft; (b) rrAccept van draft → a draftba, orphan érintetlen; (c) `fuvarCreate` DELETE-ág → alim/ach az orphan binbe; (d) `discardDraft` → alim/ach átmenődik; (e) `orphanSaveFromDraft` üres sort NEM ment; (f) `_orphanRangeItems` DÁTUM-alapú (nem óra) szűrés; (g) `openPendingAddModal` üres kollekcióra azonnal callback; (h) van orphan → modal nyílik, `pendingAddSkip` → cb + bin érintetlen. **965 Jest zöld** (957 → 965, +8; 7 skip valós-DB), nincs regresszió.

### Jövőbeli takarítás (nem sürgős)
- A `saveLocalDraft` / `loadLocalDraft` / `deleteLocalDraft` / `renderLocalDrafts` függvények megmaradtak (az offline outbox mechanizmus + a `renderLocalDrafts()` hívások a kódban), de UI-ból eltávolítva. Ha az offline outbox-ot később külön adat-struktúrára cseréljük, ezek is elhagyhatók.

---

## 2026-08-21 — Szerviz-napló: Halasztás / Elvégezve modal + pipálható tétel-lista + jelzés-újratervezés

### Miért
Amikor a rendszer szerviz-esedékességet jelez (vezérlőpult sárga/piros sáv „🔧 Revizii scadente"), eddig csak egy `activateTab('service-log')` link volt — a felhasználó átment a szerviz-naplóra és kézzel új sort írt. Nem volt gyors út **halasztani** (pl. „még 2000 km múlva"), és nem volt strukturált mód rögzíteni, MIT csinált (olaj + olajszűrő + levegőszűrő stb.) — csak szabad szöveget.

### Mit tesz
1. **Vezérlőpult riasztási sáv chip-jei kattinthatók** (`renderDashServiceAlert`) — minden érintett jármű `🔧 rendszám — X km túllépve` chip-je gombként viselkedik: rákattintva a szerviz-esedékesség **döntés-modalja** nyílik (Halasztás vagy Elvégezve). A többi szó (🔧 ikon, cím) a szerviz-naplóra ugrik (régi viselkedés).
2. **Szerviz-napló táblán is új gombok** — minden nyitott (nem `closed_at`, van `next_due_*`) sornál `🕐 Halasztás` + `✅ Elvégezve` gomb a törlő mellett. Lezárt sor `🔒 Lezárva` badge, halasztott sor `🕐 N×` badge (postpone_count), pipált tételek `✓ N tétel` badge (tooltip a teljes lista).
3. **Halasztás-modal** — új dátum + új km mező + preset gombok (`+7 / +14 / +30 / +60 / +90 nap`, `+1000 / +2000 / +5000 / +10000 km`) + opc. megjegyzés (az `[Amânat] …` a leírás végére csatolódik, a régi tartalmat NEM írja felül). A régi sor `next_due_*` felülíródik, `postpone_count++`, `last_alert_at=NULL` (a scheduler újra tud jelezni a KÖVETKEZŐ esedékességnél).
4. **Elvégezve-modal** — dátum + km + leírás + költség + kategória + **pipálható tétel-lista** (Olaj / Olajszűrő / Üzemanyag-szűrő motorina / Levegőszűrő / Pollenszűrő / AdBlue szűrő / Levegőszárító szűrő / Fékbetét / Féktárcsa / Hűtőfolyadék / Váltóolaj / Differenciálolaj / Gumi / Ablaktörlő / Akkumulátor / Vezérműszíj) + `Egyéb` szabad-szöveg — 16 fehérlistás kulcs + `other`. A modal alján **következő esedékesség** blokk (új `next_due_date` + `next_due_km`, alapból mai + 1 év / aktuális km + 40 000 — felülírható). Ha egyik sincs kitöltve, dupla-confirm.
5. **A régi sor megmarad** — `closed_at=NOW()`, `closed_by_service_id=új_id`, `next_due_*=NULL` (a scheduler többé nem jelez rá); az új sor önálló bejegyzés a most elvégzett munkával + saját köv. esedékességgel — a szerviz-napló így teljes történetet mutat.

### Szerver
- **Új migráció `db/service-postpone-and-items.sql`** (idempotens): `vehicle_service_log.items JSONB DEFAULT '[]'` (pipált tételek fehérlistás kulccsal + `other` szabad-szöveg note), `postpone_count INTEGER DEFAULT 0`, `last_postponed_at TIMESTAMPTZ`, `closed_at TIMESTAMPTZ`, `closed_by_service_id INTEGER REFERENCES vehicle_service_log(id) ON DELETE SET NULL`.
- **`handlers/fleetCompliance.js` — 2 új RPC handler** (Admin/Manager, cégre szűrt, audit-elt, `_isAdminOrManager` szerep-kapu):
  - `servicePostpone(id, {next_due_date?, next_due_km?, note?})` — `UPDATE vehicle_service_log SET next_due_* = COALESCE(...), postpone_count++, last_postponed_at=NOW(), last_alert_at=NULL WHERE id=$1 AND company_id=$2 AND closed_at IS NULL`. Legalább egyik új érték (dátum vagy km) kötelező. A régi `description`-höz `[Amânat] <note>` fűződik (nem írja felül).
  - `serviceComplete(id, {service_date, km, cost_ron, description, category, items[], next_due_date, next_due_km})` — **tranzakcióban**: (a) `SELECT FOR UPDATE` cégre szűrve + `closed_at IS NULL`, (b) `INSERT` új sor a most elvégzett munkával + a friss `next_due_*` értékkel, (c) `UPDATE` régi sor `closed_at=NOW(), closed_by_service_id=<új_id>, next_due_km=NULL, next_due_date=NULL, last_alert_at=NULL`. A `_normalizeServiceItems` a bemenetet fehérlistázza (`SERVICE_ITEM_SET` — 17 kulcs), duplikátumokat szűr, note ≤120 char, max 32 tétel.
- **`serviceList` bővítve** — visszaadja az `items`, `postpone_count`, `last_postponed_at`, `closed_at`, `closed_by_service_id` mezőket + a válasz-tetején `item_keys` fehérlistát (a kliens innen tudja a modal-checkboxokat renderelni). A régi hívók visszafelé-kompatibilisek.
- **`serviceCreate` kiterjesztve** — új `items` mező (opc.), ugyanaz a `_normalizeServiceItems` fehérlistával, audit-elve.
- **`computeServiceDueAlerts`** — a `last_srv` WITH-CTE bővült `AND s.closed_at IS NULL`-lel → lezárt sor SOSEM jelez tovább (a scheduler push/e-mail/dashboard mind ebből dolgozik).

### Kliens
- **`public/fleet-extra.js`** — új közös segédek: `SVC_ITEM_KEYS_FALLBACK` (17 kulcs), `_svLastItems` + `_svItemKeys` + `_svModalItemId` state, `_svFindItem(id)` (szerviz-napló cache + dashboard riasztás-cache), `_svEnsureModal()` (a projekt `.modal-back` + `.modal.glass` mintája + kattintás-a-háttérre-bezár), `svCloseModal`, `_svOpen(id)` (fejléc-info: rendszám + márka/típus + km/dátum-esedékesség). Új publikus API: `svOpenDecide`, `svOpenPostpone`, `svPostDatePreset`, `svPostKmPreset`, `svSubmitPostpone`, `svOpenComplete`, `svSubmitComplete`, `svCloseModal`.
- **`renderDashServiceAlert`** — a chip-ek `svOpenDecide(id)`-ot hívnak (`event.stopPropagation()`), a többi kattintás a szerviz-naplóra ugrik. A dashboard `window._svAlertCache = r.items` — a modal a szerviz-napló betöltése nélkül is elérheti a jármű-adatokat.
- **`loadServiceLog` táblán** — új badge-ek (`✓ N tétel` / `🔒 Lezárva` / `🕐 N×`), a sor-akciók helyén 🕐 Halasztás + ✅ Elvégezve + ✕ Törlés; a lezárt sorok `opacity:0.75`.
- **`public/i18n.js`** — 45 új i18n kulcs (`fe.sv.decideTitle`/`postponeBtn`/`postponeHint`/`doneBtn`/`doneHint`/`postponeTitle`/`newDate`/`newKm`/`days`/`postponeNote`/`postponeNotePh`/`postponeSubmit`/`needDateOrKm`/`postponed`/`doneTitle`/`descPh`/`itemsHead`/`itemsShort`/`otherNote`/`otherNotePh`/`nextHead`/`nextHint`/`noNextConfirm`/`doneSubmit`/`completed`/`closed`/`postponeCountTip`/`currentNextKm`/`currentNextDate` + 17 `fe.sv.item.*` tétel-címke + `fe.dash.chipTip`) — RO-alap + HU. Cache-bust: `admin.html`/`manager.html` `i18n.js?v=20260821svcpost` + `fleet-extra.js?v=20260821svcpost`.

### Biztonság + Multi-tenant
- Minden új SQL `company_id=$X`-re szűr; a `serviceComplete` `SELECT FOR UPDATE` + `INSERT` + `UPDATE` cégre-szűrt tranzakcióban → idegen cég sora sosem érinthető.
- `_normalizeServiceItems` fehérlistázza a beérkező tömböt (ismeretlen kulcs csendesen eldobva, note ≤120 char, max 32 tétel) → nincs JSONB-injekció.
- `_isAdminOrManager` szerep-kapu ELŐBB, MINT `pool.connect()` (nincs kapcsolat-foglalás jogosulatlan hívásra).
- Audit minden íráson (`service.postpone`/`service.complete`/`service.create` — a régi + új id-vel + tétel-számmal).

### Teszt
- Új `tests/integration/service-postpone-complete.test.js` — 9 új eset: Sofer-tiltás, üres bemenet, sikeres halasztás (`postpone_count++`, `last_alert_at=NULL`, cégre szűrt WHERE), lezárt/idegen sor visszautasítása, Sofer serviceComplete-tiltás, tranzakciós ROLLBACK üres SELECT-nél, teljes lifecycle (BEGIN → SELECT → INSERT → UPDATE → COMMIT + fehérlista alkalmazása + `closed_by_service_id`), multi-tenant SELECT WHERE, `serviceList` visszaadja az `items` + `item_keys` mezőt.
- **957 Jest zöld** (948 → 957, 45 skip valós-DB), nincs regresszió.

---

## 2026-08-21 — Sofőr menetlevél: elvégzett állomások automatikus felvétele (nincs pipálgatás)

### Miért
A menetlevél kezdésekor a sofőr eddig egy pickerben kézzel pipálta ki, melyik fuvarok kerüljenek fel — közben a rendszer már tudta a sofőr állomás-gombjaiból (📍 odaért / 📦 elvégezte), hogy melyik felrakás/lerakás elvégzett. Kérés: a Plecare után automatikusan tegye fel az elvégzett (`done_at NOT NULL`, `waybilled_at IS NULL`) állomásokat, a Plecare pillanata után. A picker csak explicit „✏️ Fuvarok kezelése" gombra nyíljon.

### Mi történik most
1. **`_startFreshWaybill`** (fresh menetlevél) — Plecare-dialog után NEM nyit pickert. Meghívja az új `_autoCollectCompletedStops()`-ot: végigmegy a `_soferOrdersCache`-en, összeszedi a `done_at NOT NULL && !waybilled_at && done_at >= plecareStartIso` stopokat. Ebből épül a `_selectedOrderIds` és az új `_autoStopFilter = { since, byOrder: { orderId: {stopId:true,...} } }`.
2. **`_buildWaybillPuncteForOrder(o, filter)`** — új `filter` paraméter. Ha be van állítva, csak a filter által engedélyezett stopokat rakja fel (auto-collect: csak elvégzett; picker-diff: filter nélkül, teljes nem-waybill-ezett stopokkal). Így egy multi-stop fuvarnál a még NYITOTT lerakás nem szennyezi be a menetlevelet — az a következő kör témája, amikor a sofőr azt is elvégzi.
3. **`fuvarStep2`** — az `_autoStopFilter`-t átadja a `_buildWaybillPuncteForOrder`-nek. A Plecare és Sosire sor a régi módon jön (Plecare-dialog / draft-restore / submit-modal), közé kerülnek az elvégzett állomások (típus + helyszín + dátum).
4. **`_continueSavedDraft`** — a piszkozat folytatásakor sem nyílik automatikusan a picker; a mentett rows úgy maradnak, ahogy voltak. A sofőr utólag a step2 „✏️ Fuvarok kezelése" gombjával hívhatja elő a pickert (`fuvarPickAgain`).
5. **`_plecareStartIso()`** új segéd — Plecare időpont ISO stringben a stop-szűréshez (`YYYY-MM-DDTHH:MM:SS`). Prioritás: `_pendingPlecare` (frissen bekért) → DOM Plecare sor → `_plecareStartDay()`. Óra nélkül `00:00`.
6. **Visszavonhatóság kézben:** ha a sofőr félrenyomta az állomás-gombot, az admin a PR #322 „🔁 Lezárás visszavonása" + sofőr új idő-picker modal (PR-ok az elmúlt körökből) továbbra is működik. Az `_autoStopFilter` csak a jelenlegi menetlevél felépítésére hat, DB-ben nem tárolódik.

### Felület
- **Fresh menetlevél:** „📄 Menetlevél létrehozása" → Plecare-modal → EGYENESEN step2 (picker átugorva). Toast az első pillanatban: „✅ N elvégzett fuvar automatikusan hozzáadva" VAGY „Nincs Plecare óta elvégzett fuvar — üresen kezdesz".
- **Utólagos módosítás:** step2-ben „✏️ Fuvarok kezelése" gombbal a picker felnyílik (mint korábban), a diff filter nélkül dolgozik → a hozzáadott új fuvar TELJES nem-waybill-ezett stopokkal jön (a sofőr tudatosan felveszi a nyitott állomásokat is).
- **Piszkozat folytatása:** a picker automatikus felnyílása megszűnt — a mentett rows megmaradnak, a sofőr utólag módosíthatja.

### Fájlok
- `public/sofer.js` — új `_autoStopFilter`, `_autoCollectCompletedStops()`, `_plecareStartIso()`; `_startFreshWaybill` / `_continueSavedDraft` / `fuvarNoOrder` / submit-success mind reseteli az `_autoStopFilter`-t; `_buildWaybillPuncteForOrder(o, filter)`; `fuvarStep2` átadja a filtert.
- `public/i18n.js` — 2 új kulcs: `sof.auto.added`, `sof.auto.empty` (RO-alap + HU).
- `public/sofer.html` — cache-bust `?v=20260821autowb` (sofer.js + i18n.js).
- `tests/integration/sofer-client-flow.test.js` — 4 érintett teszt frissítve az új viselkedésre + 1 új eset (auto-collect üres → step2 mégis megnyílik).

### Teszt
- `npm test`: **948 Jest zöld** (45 skip valós-DB), sofer-client-flow suite 34/34 zöld (33 → 34, +1 új eset). Nincs regresszió.

---

## 2026-08-21 — Sofőr főoldal: élő jármű-akkumulátor feszültség a kiosztott jármű kártyán (CargoTrack GPS-ből)

### Miért
A sofőr csak az útközben derül ki, ha az akkumulátor gyengül (téli hidegben kritikus). A CargoTrack (Ruptela FM-Track) `coordinates` végpont a `calculated_inputs`-ban visszaadja a jármű akku-feszültségét — csak nem húztuk ki. Egy sor a saját jármű-kártyán elég ahhoz, hogy a sofőr induláskor lássa („🔋 12.4 V"), gyenge érték esetén figyelmeztetést kapjon.

### Mit
- **`services/cargotrack.js` `getLatestStatus` bővítés** — új `battery_voltage` mező a válaszban. Defenzív mezőnév-lista (`external_voltage`/`power_supply_voltage`/`ext_voltage`/`main_voltage`/`vehicle_battery_voltage`/`battery_voltage_ext`/`battery_voltage`/`voltage`) mind a `calculated_inputs` mind a `raw_inputs` bemenetből — a Ruptela eszközök eszközfüggően eltérő kulcsokon adják vissza. Ha egyik sem jön → null → a felület elrejti.
- **`lib/vehiclePositions.js` `getReadingsForPlate`** — átadja a `battery_voltage`-et; az `available` gate kiterjed rá (voltage-only eszköz sem esik ki „nem elérhető"-re).
- **`handlers/orders.js` `getCurrentGpsReadings`** — visszaadja a nyers `battery_voltage`-et (nincs korrekció, mint a fuel-nél; a kliens dönti el a küszöböt).
- **`public/sofer.js`** — új `_loadMyVehicleBattery(plate)` a `loadMyAssignedVehicle` VÉGÉN meghívva (best-effort, a jármű-kártya már látszik amikor kér); ha van érték, egy `.sof-batt-line` sor kerül a kártya végére: 🔋 X.X V, kettős küszöb-heurisztikával (>20V → 24V teherautó rendszer, warn <22.5V / danger <22.0V; ≤20V → 12V rendszer, warn <12.0V / danger <11.5V), színes érték + „acumulator slab" figyelmeztetés-badge. Ha a CargoTrack nem adja az értéket (eszközfüggő), a kártya változatlan.
- **Új i18n kulcs `sof.battWarn`** (RO „acumulator slab" / HU „gyenge akkumulátor"); cache-bust `sofer.js` + `i18n.js` `?v=20260821batt`.

### Nem érinti
- Az admin/manager Vezérlőpult térképe és a `getPositions` (nem hozza a voltage-et — a Vezérlőpult célja a pozíció-áttekintés, nem az eszköz-diagnosztika). A menetlevél záró km / fuel-lekérés érintetlen.
- Szerep-kapu változatlan: sofőr CSAK a saját kiosztott vontatójára kap voltage-et; admin/manager bármelyik cégen belüli vontatóra. Nincs cross-tenant szivárgás.

### Teszt
`getReadingsForPlate` mockolt a meglévő `sofer-handlers.test.js`-ben (a `battery_voltage` opcionális) → **947 Jest zöld** (45 skip valós-DB). Új teszt nem kellett; a felület a null-t elrejti (a régi mockok null-t adnak → a kártyához nem kerül új sor).

---

## 2026-08-20 — UIT-kód egyszerűsítés: 1 kitölthető mező kiíráskor + több UIT / fuvar + 📷 fotó→AI kiolvasás + képmegőrzés

### Miért
A régi UIT-kezelés több lépcsős volt (deep-link a szolgáltatóhoz, sofőr csak 0 UIT-ig adhatott hozzá, minden bevitel eltérő formátumú). A napi gyakorlat egyszerűbb: a diszpécser a fuvar-kiíráskor egy mezőbe beírja a UIT-ot, a sofőr a fuvar-kártyáján a 🚛 UIT gombra kattintva egy bezárható ablakban látja, és papírról több kódot is felvihet — kézzel vagy 📷 fotóval, az AI-kiolvasás mindegyiket felismeri.

### Mit
- **Új `lib/uitFormat.js` + `public/uit-format.js`** — közös UIT-formázó: normalizál (uppercase + csak A-Z0-9 + max 16 kar.), formáz („XXXX-XXXX-XXXX-XXXX", 4-esével kötőjel), és az input-mezőre köti az élő formázást (kurzor-pozíció-megőrzéssel). A DB-be normalizált forma kerül, a felület mindig formázottan mutatja.
- **Új `handlers/uitScan.js` (`scanUitFromImage` RPC, registry-be regisztrálva)** — a papírra írt UIT-ot Gemini-vel kiolvasás; `codes[]` tömböt ad (több kód/fotó, duplikátum-szűrt, ≤ 20). Kapuk: Sofer|Admin|Manager + `ai-kiolvasas` csomag-flag + `GEMINI_API_KEY`. Max 8 MB, kép-only (PDF nem). Audit CSAK metaadat (a base64 SOHA nem kerül logba/DB-be).
- **`routes/uit.js` bővítés** — a bemenetet `normalizeUit` szűri (kötőjelek/szóközök kivágva); a `/api/orders/:id/uit` (Admin/Manager) és `/api/sofer/orders/:id/uit` (Sofer) elfogad `photo_b64`/`photo_mime`/`source` mezőket; a sofőr MOSTANTÓL TÖBB UIT-ot is felvihet (a régi „csak ha 0 van" korlát megszűnt); új `GET /api/uit/:uid/photo` a képet inline data-URL-ként adja, auth-védett.
- **`db/order-uit-photo.sql`** (idempotens migráció) — `order_uit_codes` új oszlopai: `photo_b64 TEXT`, `photo_mime TEXT`, `source TEXT DEFAULT 'manual'`. Auto-fut induláskor.
- **`handlers/orders.js` `comCreate`** — új `uit_codes` payload-mező (array); a fuvar mentése után best-effort UIT-beszúrás `order_uit_codes`-ba (`source='manual'`). Hibaesetén a fuvar mentve marad, a UIT-et utólag is felviheti.
- **`public/admin.html` + `public/manager.html`** — fuvar-kiírás űrlap új `#oUit` mezője (auto-format), és a fuvar-szerkesztő (`orderEditModal`) új UIT-blokkja: input + ➕ Hozzáadás + lista a meglévőkről (kép-linkkel + törlővel). A `console-shared.js` `createOrder` és `openOrderEdit`/`loadOeUitList`/`oeAddUit`/`oeDeleteUit` bekötve.
- **`public/order-wizard.js`** — a Step 5 (Ár és távolság → most „Ár, távolság és UIT") elfogadja a `#oUit` mezőt; a review-lapon is szerepel a formázott UIT.
- **`public/sofer-uit.js`** — teljes átírás: bezárható modal (💠 X gomb, backdrop-click), lista a fuvar UIT-jaival (📷 AI vs. ✋ kézi + 🖼️ fotó-megnyitás + 🔗 deep-link), új „📷 Fotó" gomb (mobil-kamera → canvas 1600px JPEG q=0.85 → Gemini → minden felismert kódra külön mentés a fotóval). Élő formázás (`UitFmt.attach`) az input-on.
- **`public/uit-panel.js`** — ugyanazon UX az Admin/Manager oldalon (⋯ → UIT-kódok gomb). Egységes stílus, kép-megnyitás, 📷 gomb, deep-link.
- **`public/i18n.js`** — új kulcsok: `form.uit`/`form.uitHint`/`form.uitPh`, `edit.uit`/`edit.uitHint`/`edit.uitAdd`/`edit.uitEmpty`, `cs.uit.needCode`/`cs.uit.added`/`cs.uit.delConfirm` (RO-alap + HU). Az `oc.step5Title` „Ár, távolság és UIT" névre bővült.
- **Cache-bust**: `admin.html` + `manager.html` + `sofer.html` — `i18n.js`/`console-shared.js`/`sofer-uit.js`/`uit-panel.js`/`order-wizard.js` → `?v=20260820uit`, `uit-format.js` bekötve.

### Teszt
- **947 Jest zöld** (926 → 947, +21 új):
  - `tests/unit/uit-format.test.js` (11): normalizál (kötőjel/szóköz/ékezet/max 16), formáz (4-es blokkok), validál (üres/kizárólag jelek → invalid).
  - `tests/unit/uit-scan.test.js` (10): szerep/env/csomag kapuk, MIME-fehérlista, `_sanitize` (kötőjel-eltávolítás, duplikátum-szűrés, hosszú lista → 20-ra vág), Gemini mock-út (siker + 429 hiba).
- **135 modul require-sweep zöld**; **17 web-smoke** eset zöld — a `routes/uit.js` új végpontjai (`/api/uit/:uid/photo`) és a `handlers/uitScan.js` a route-listába tisztán bemount.

### Biztonság / adatszivárgás
- Minden UIT-lekérdezés `company_id`-szűrt; a `_sanitizePhoto` MIME-white-list + méret-limit (8 MB).
- A fotó tárolt formája base64 az `order_uit_codes.photo_b64`-ban, csak auth-védett endpoint (`/api/uit/:uid/photo`) adja ki, ownership-ellenőrzéssel.
- A Gemini-hívás base64-je SOHA nem kerül audit-logba/DB-be — csak a hívás alatt él memóriában.
- A UIT-input hosszkorlát a szerveroldalon (`normalizeUit` → 16 kar.) is érvényes (kliens-oldali maxLength=19 csak UX).

---

## 2026-08-20 — Sofőr fuvar-kártya: 📋 vágólap-másoló gomb visszatért a felrakó/lerakó cégre és címre (multi-drop is)

### Miért
Az előző körben (CMD → olvasható formátum) a sofőr fuvar-kártyájának kinyíló részén ELTŰNT a 📋 vágólap-másoló gomb a helyszín, cég és megjegyzés mezőkről — pedig ez a napi művelet (a sofőr a felrakó/lerakó cég címét beteszi a navigációba). Gyökér-ok: a MIGRÁLT (multi-drop) fuvarok a `_stopRows(s)` úton mennek, amely `copyKind=null`-t adott át a `detRow`-nak → a `soferCopy` gomb suppress-elődött. A régi (nem-migrált) fuvarnál a legacy ág `'load'`/`'unload'` copyKind-et adott — ott működött, de a cég-mezőre AZ SEM.

### Mit
- **`public/sofer.js`** `_fuvarCopy[o.id]` bővítése — a legacy `load`/`unload`/`note` mellett új kulcsok: `load_firma`/`unload_firma` (legacy cég-nevekhez), és minden per-stop `pickup_<i>_loc`/`pickup_<i>_firma`/`delivery_<i>_loc`/`delivery_<i>_firma` (a `o.stops` tömbből, `pickup`/`delivery` szeparált 0-alapú indexszel, `stop_index` szerint rendezve). Így multi-drop fuvarnál MINDEN felrakó/lerakó cége és címe külön másolható.
- **`_stopRows(s, kind, idx)`** aláírás-bővítés: a helyszín ÉS a cég 📋-gombja csak akkor jelenik meg, ha a mező nem üres (`s.firma ? firmaKey : null`). A dátumhoz továbbra sincs 📋-gomb (nem szokás vágólapra tenni).
- **Legacy (nem-migrált) ág** — `loadSec`/`unloadSec` `detRow('sof.det.company', …)` mostantól `'load_firma'`/`'unload_firma'` kulcsot ad üres cégnél `null`-lal (nem villan felesleges gomb). A `note` (`ref`) továbbra is másolható.
- **`soferCopy(id, kind)`** változatlan (map-lookup + Clipboard API + textarea-fallback + toast) — a bővítés az adat-oldalon van.
- **Cache-bust**: `sofer.html` `sofer.js` → `?v=20260820copy`. `soferCopy` XSS-biztos marad: a kulcs (a copyKind string) beépített, nem user-input; az érték a MAP-ből jön, HTML-escape a toast-szövegre nem kell (a Clipboard API nem HTML-t másol).

### Teszt
- **924 Jest zöld** (nincs regresszió).
- Kézi trace: multi-drop fuvar (`o.stops = [{pickup,idx:0,loc:'Arad',firma:'ACME'},{delivery,idx:1,loc:'Cluj',firma:'Beta'}]`) → `_fuvarCopy[id]` tartalmaz `pickup_0_loc='Arad'`/`pickup_0_firma='ACME'`/`delivery_0_loc='Cluj'`/`delivery_0_firma='Beta'` → mindegyikre 📋 megjelenik, kattintásra a `soferCopy` a helyes szöveget másolja.

---

## 2026-08-20 — Sofőr fuvar-lista + kezelés-tábla átláthatóság: CMD-azonosító helyett dátum · cég · város

### Miért
A sofőr felület három helyén (dokumentum-feltöltő fuvar-választó, menetlevél-picker modal, főoldali fuvar-kártya) a fuvart a belső, véletlen `orders.id` (pl. `CMD-MT181GD5NBL`) + teljes utca+irsz+ország cím azonosította. Ez a mobil-viewporton (kis fuvar-választón is) 2-3 sort tolt egyetlen fuvarra, a CMD-kód semmit nem mondott a sofőrnek, a hosszú cím pedig eltakarta a lényeget (mikor · kinek · hova). Kérés: helyette **felrakás dátum · cég · város → lerakás dátum · város · cég**; a rendszer maga ismerje fel a város-nevet a teljes címből (a fuvar-űrlapon nincs külön város-mező). Emellett a fuvar-kezelés (admin/manager) első cellájában a „CMD-szám" mostantól **kizárólag a rendszer által kiosztott, ember-olvasható `fuvar_no`** (CMD-YYYY-XXXX) — a belső, véletlen id NEM kerül a cellába.

### Mit
- **`public/sofer.js`** — új `_cityOf(loc)` heurisztika (a fejléc-`esc` mellett): vesszőnkénti bontás, kiszűri a street-prefixeket (`Strada`/`Bd.`/`Calea`/`Aleea`/`Sat`/`Cart.`/…), az irányítószámot (önmagában és „555400 Copșa Mică" vezetéken), az ország-nevet (RO/HU/DE/…), a „cod NNNNNN" / „cp NNNNNN" / „irsz." típusú postal-prefixet és az önálló házszámot; az első maradék rész a város. Ha csak megye („Jud. Covasna") marad, azt tartja fallback-nek. Backward-compat: csak-város input érintetlen. 13 verifikációs eset zöld.
- **Menetlevél-picker modal** (`_openOrderPicker`, `sofer.js`): op-item eddigi `<b>o.client</b> 📅 date → date` + `📍 loc_incarcare → loc_descarcare` helyett új kétsoros olvasható formátum — `📅 dátum · 🏢 firma_incarcare · 📍 város  ↓  📅 dátum · 📍 város · 🏢 firma_descarcare`. Fázis-badge / „⚠️ lezáráshoz kell" / rendszám érintetlen.
- **Dokumentum-feltöltő fuvar-választó** (`loadDocOrderOptions`, `sofer.js`): a `<option>` szöveg mostantól `dátum · cég · város  →  dátum · város · cég` — a value (`o.id`) változatlan, tehát a fetch payload érintetlen.
- **Sofőr főoldali fuvar-kártya** (`renderFuvarCard`, `sofer.js`): összecsukott fejléc új felépítése — `#N` sorszám-badge + `<span class="fuvar-head-pick">…</span> → <span class="fuvar-head-drop">…</span>`; a `📅 nap · 🏢 cég · 📍 város` mindkét oldalon. Bővített nézet (`metaHtml`) — kiszedve az `<span>#o.id</span>` (belső CMD-azonosító), marad a kamion + státusz. A `sof.det.company`/`sof.det.date` már meglévő i18n kulcsokat használjuk.
- **(Rejtett) `loadSoferOrders` lista** (`sofer.js`): a `soferOrderList` DOM display:none-ban van (PR #294 óta), de a jövőbeli visszakapcsolhatóság miatt itt is átvezetve az olvasható formátumra.
- **Fuvar kezelés (admin/manager) idCell** (`renderFilteredOrders`, `console-shared.js`): `c.fuvar_no ? '<b>'+fuvar_no+'</b>' : '<b class="text-muted">—</b>'` — a régi fallback (belső véletlen `orders.id` a cellába) törölve; támogatáshoz továbbra is a `title` tooltipben marad. A régi „Cancelled orders" fuvarlista `idCell`-e (`getCancelledOrders`) érintetlen — az is `fuvar_no`-t részesíti előnyben; visszaesési fallback ott marad, mert az anulált fuvar szerkeszthetetlen.
- **`public/sofer.css`** — új `.fuvar-headtxt .fuvar-head-pick/.fuvar-head-drop/.fuvar-head-arrow` szabályok: asztalon egysoros ` → ` nyíllal, `@media (max-width:640px)` alatt a felrakás és lerakás külön sorra, a nyíl középre. Nincs layout-változás a többi elemen.
- **Cache-bust**: `sofer.html` `sofer.js`+`sofer.css` `?v=20260820rocity`; `admin.html`+`manager.html` `console-shared.js?v=20260820rocity`.

### Teszt
- **924 Jest zöld** (nincs regresszió). A `_cityOf` heurisztika 13 külön eset (RO/HU/rövid/hosszú/házszám/megye-fallback/„cod NNNNNN") mind zöld.
- Node-harnesszel a `_openOrderPicker` sor-renderelő stringje verifikálva a screenshoton szereplő címekkel (`Strada Pictor Rosenthal, 107061, Ploiești, România` → `Ploiești`; `Strada Uzinei, 555400 Copșa Mică` → `Copșa Mică`; `Strada Poetului 101B, 310479, Arad, România` → `Arad`).

---

## 2026-08-20 — Wizard top-tools: kompakt egy-soros elrendezés mobilon és PC-n (PR #329)

### Miért
A PR #328 után a két „belépő" gomb (📄 AI kiolvasás + 📥 CSV import) egymás mellé került, DE mobil-viewporton (390px) a `flex-wrap: wrap` engedte őket alá törni, és a hosszú feliratok kilógtak a viewportról. Kérés: mobilon is mindig egymás mellett, kompaktabb, a felirat 2 sorban is elférjen.

### Mit
- **`public/style.css`** `.oc-top-tools` `flex-wrap: wrap → nowrap` (mindig egy sorban); a boxok `flex:1 1 0 + min-width:0 + display:flex; flex-direction:column` (az AI-status doboz az AI-gomb ALATT marad, nem szélesíti a row-t). Gombok kisebbek (`padding:8px 10px !important; font-size:12px !important; line-height:1.25 !important; min-height:48px; box-sizing:border-box`), és a felirat sortörhető (`white-space:normal !important; word-break:break-word; overflow-wrap:anywhere`) — a „Megrendelő feltöltése + AI kiolvasás" / „CSV import — több fuvar egyszerre" szépen 2 sorban ül.
- **Mobil-tuning** `@media (max-width:520px)`: `.oc-shell` `padding:22→14px; border-radius:16→12px`; `.oc-top-tools` `gap:8→6px`; gombok `padding:8×6px; font-size:11px; min-height:52px`. A shell-en `box-sizing:border-box; max-width:100%; overflow:hidden` — soha nem lóg túl a viewporton.
- **`public/admin.html` + `manager.html`** — cache-bust `style.css` → `?v=20260820wiz3`.

### Teszt
- Vizuális ellenőrzés headless Chromiummal — 480px szélességű viewporton a shell 453px, mindkét gomb 209px, felirat 2 sorra tördel, semmi nem lóg túl; 1400px-en egy soros, kompakt.
- Nincs JS-változás → tesztek változatlanul zöldek.

---

## 2026-08-20 — Wizard top-tools: CSV import + AI kiolvasás egymás mellett, hint nélkül (PR #328)

### Miért
A wizard tetején a két „belépő" gomb (📥 CSV import + 📄 Megrendelő feltöltése + AI kiolvasás) eddig egymás alatt volt, és mindegyik alá ki volt írva egy apró szürke hint (pl. „gyári fuvarlista (.csv) — oszlop-párosítással" / „PDF / JPG / PNG — az AI kitölti a mezőket, a fájl a fuvarhoz csatolódik"). Kérés: legyen a két gomb egymás mellett, és a hint alattuk NE látszódjon — a gomb-felirat elég önmagában.

### Mit
- **`public/style.css`** `.oc-top-tools` — `flex-direction: column → row` + `flex-wrap: wrap` (mobilon még mindig két sorra tud törni); `align-items: flex-start`. Új szabály: `.oc-top-tools .text-muted { display:none }` — a legacy `#ordersImportBtnBox` + `#ordScanBtnBox` box-okban lévő hint-spaneket elrejti. Az AI-scan élő állapot-doboz (`#ordScanStatus`) továbbra is az AI-gomb ALATT marad, mert az futásidejű visszajelzés.
- **`public/admin.html` + `manager.html`** — cache-bust `style.css` → `?v=20260820wiz2`.

### Teszt
- Vizuális ellenőrzés headless Chromiummal — a két gomb egymás mellett a wizard tetején, hint-textek nem látszanak, layout kompakt.
- Nincs JS-változás → 924 Jest zöld megmarad (a wiz PR-ben már bizonyítva).

---

## 2026-08-20 — Fuvar-kiírás wizard: 5 lépéses folyamat + PDF-szerű ellenőrző lap (PR #327)

### Miért
Az admin/manager **Fuvar → Kiírás** oldalán eddig egy hosszú, egyoldalas űrlap volt (ügyfél, referencia, sorozat, ár, km, súly, FTL/LTL, méretek, felrakó/lerakó cím+cég+dátum, extra multi-drop pontok külön blokkban, sofőr-radio, belső/külső sofőr, vontató, pótkocsi, egy nagy „Mentés" gomb) — sok mező egyszerre, a több felrakó/lerakó pont pedig egy külön „TÖBB FELRAKÁSI / LERAKÁSI PONT" szekcióban, elszigetelten. Kérés: **lépcsős menetű kiírás** — egyesivel/csoportosítva dobja fel a mezőket, a felrakó/lerakó pontokat pedig **egységes, egymás után adódó kártyaként**, minden ponthoz X-elés (felrakó vagy lerakó) + saját adatok, és a végén egy **PDF-szerű ellenőrző lap** minden szekció mellett „✏️ Javítás" gombbal + a fel/lerakó pontok fel/le átrendezhetők, ha a sorrend nem lenne jó.

### Mit
1. **Új `public/order-wizard.js`** (~430 sor) — wizard motor:
   - `ocInit()` átveszi a `.pane[data-pane="orders-form"]`-t: elrejti a legacy `.glass` panelt, létrehozza az `#ocWizardShell`-t (AI-scan + CSV-import a tetején, progress-sáv, 6 step, alul `[← Vissza] [Tovább →]` / `[✅ Fuvar mentése]` nav).
   - **A legacy `.field`-eket / blokkokat átmozgatja (`.appendChild`) a step-body-kba** — id-k változatlanok, az összes meglévő JS (client-picker, ANAF, autocomplete, jármű/sofőr-választók, `refreshDimReq`, `loadTypeExclusive`, `onSoferTypeChange`, `orderRouteRecalc`) továbbra is működik.
   - **Step 1 (Ügyfél)** — client-picker + ref + sorozat. **Step 2 (Állomások)** — **SAJÁT UI** kártya-listával (⬆⬇✕ átrendezés + ⬆️ Felrakás / ⬇️ Lerakás X-toggle + helység + cég + dátum + opc. idő; a wizard `vsAttachAutocomplete` + `FavLocations.attachPicker`-t hív a saját input-jaira). **Step 3 (Áru)** — FTL/LTL + súly + méretek. **Step 4 (Kiosztás)** — sofőr-radio + belső/külső sofőr + vontató/pótkocsi. **Step 5 (Ár és távolság)** — ár + km (🗺️).
   - **`_commitStopsToLegacy()`** — a wizard `_ocStops[]` listáját a Tovább pillanatában a legacy mezőkbe szinkronizálja: első pickup → `oLoad`/`oLoadFirma`/`oLoadDate`, első delivery → `oUnload`/`oUnloadFirma`/`oUnloadDate`, a többi → `oExtraStopsList` a meglévő `addExtraStopRow` hívással. Fordított irányban (`_syncStopsFromLegacyIfEmpty`) az AI-scan / CSV-import által kitöltött legacy mezőket a wizard-listába szippantja.
   - **Step 6 (Ellenőrzés)** — **PDF-szerű review**: fehér oldal-szerű dokumentum, minden szekció mellett `✏️ Javítás` gomb (`ocGoStep(N)` visszaugrik az adott step-re), a végén nagy `✅ Fuvar mentése` — ami a MEGLÉVŐ `createOrder()`-t hívja (payload/formátum + szerver-oldal 100%-ban változatlan; multi-stop `pickups[]/deliveries[]` a szerverre változatlan). Sikeres mentés után `_ocStops` üres, wizard step 1-re visszaáll.
   - **Validáció** — step 1: ügyfél kötelező; step 2: legalább 1 felrakó + 1 lerakó; step 3: FTL/LTL kötelező (LTL-nél méretek is), kliens + szerver ugyanaz.
2. **`public/style.css` wizard blokk** — `.oc-shell` / `.oc-progress` (6 pöttyes sáv, aktív gradiens, kész zöld pipa) / `.oc-step-*` / `.oc-stops` + `.oc-stop-card` (kártya + fel/le/✕ gombok + toggle-sor) / `.oc-review` + `.ocr-doc` (PDF-szerű fehér oldal, sötét téma is), világos + sötét téma-érzékeny, reszponzív ≤820px (progress-címkék elrejtve, kártya 2 oszlop) / ≤520px (kártya 1 oszlop, nav-gombok flex).
3. **`public/i18n.js`** — 30+ új `oc.*` kulcs (`oc.step1Title`..`oc.step6Title`, `oc.p1`..`oc.p6`, `oc.back`/`next`/`submit`/`edit`, `oc.stopsHint`/`addPickup`/`addDelivery`/`pickup`/`delivery`/`moveUp`/`moveDown`, `oc.stopLoc`/`stopFirma`/`stopDate`/`stopTime`, `oc.noStops`/`needStops`, `oc.reviewTitle`/`reviewHint`, `oc.pickupCount`/`deliveryCount`) — mind RO-alap + HU.
4. **`public/admin.html` + `manager.html`** — `order-wizard.js` script include a szerep-JS előtt; cache-bust `style.css`/`i18n.js`/`admin.js`/`manager.js` → `?v=20260820wiz`.
5. **`public/admin.js` + `manager.js`** — a `loadTab('orders-form')` most: `loadOrderFormData(); mountClientPicker(); populateOrderSeriaSelect(); setTimeout(ocInit, 0);` (a wizard mount a legacy mezők DOM-ba kerülése UTÁN fusson).

### Miért működik / miért nem törnek a meglévő funkciók
- A wizard **kizárólag a UI-t rendezi át** — a `createOrder()` payloadja, a `comCreate`/`bulkCreateOrders`/inbound-`/approve` szerver-oldal érintetlen. A multi-stop `pickups[]/deliveries[]` logika (`db/order-stops.sql`, `lib/orderStops.js`) változatlan.
- Az id-k (`#oClient`, `#oLoad*`, `#oUnload*`, `#oExtraStopsList`, `#oFtl`/`#oLtl`, `#oInternDriver`, `#oCamionSelect`, `#oExternNume`, stb.) mind megmaradnak → a `client-picker.js`, `orderScanFill()` (AI-kiolvasás), `openQuickVehicle()`, `filterInternDrivers()`, `filterCamions()`, `refreshDimReq()`, `loadTypeExclusive()`, `orderRouteRecalc()` mind ugyanúgy találkoznak a mezőikkel.
- Az AI-scan (megrendelő PDF feltöltés → Gemini kiolvasás) és a CSV-import gombok a wizard **tetején mindig láthatók** (a legacy `#ordScanBtnBox` + `#ordersImportBtnBox` átmozgatva); a scan a legacy `oLoad`/`oUnload`/... mezőkbe ír, amit a step 2 megnyitásakor a `_syncStopsFromLegacyIfEmpty` a wizard-lista kártyáiba szippant → **a felhasználó a wizardon látja, amit az AI kiolvasott**.

### Teszt
- **924 Jest zöld** (56 suite, 7 skipped valós-DB) — nincs regresszió a szerver-oldalon (a wizard tisztán kliens).
- **Szintaxis-check** (`new Function`) — zöld.
- **Jsdom integrációs teszt** (`scratchpad/wizard-integration.js`): mount + step-body-populálás (client, ref, sorozat / driverType / vehicles / pret / km); wizard-step2 saját UI (`#ocStopsList` létrejön); add-stops (pickup + delivery); ⬆⬇ reorder (index-swap); kind-toggle (pickup↔delivery); validáció: üres ügyfél / hiányzó FTL-LTL → blokkol + toast; `_commitStopsToLegacy` — első pickup a `oLoad`-ba, első delivery a `oUnload`-ba, `oLoadDate=2026-08-25T00:00`, extra delivery a `#oExtraStopsList`-be (`addExtraStopRow` hívva); review-lap tartalma (Test Kft / Arad / Bucuresti / Cluj / FTL) + `ocGoStep(1..5)` edit-gombok mind renderelve — **minden zöld**.
- **Vizuális ellenőrzés** headless Chromiummal — a wizard-shell, a progress-sáv, a stops-kártyák és a PDF-review együttesen olvasható és arányos (mockup a 2. és 6. lépésről).

### Kompatibilitás
- **A régi funkciók mind megmaradnak** — csak a menete változott. A tervezőtáblás/radaros kiosztás, az AI-scan, a CSV-import, a szerkesztő-modal (`openOrderEdit`) érintetlen.
- **Kikapcsolható a wizard?** Nincs feature-flag rá (nem kértél) — a menete végig egységes. Ha később ki kell kapcsolni, elég az `ocInit()` hívást kikommentelni a `loadTab`-okban → a legacy `.glass` visszakerül `display:''`-re.

---

## 2026-08-06 — CargoTrack GPS whitelist-figyelő (`services/cargotrack-monitor.js`) + Fly egress IP allokálva

### Miért
A CargoTrack (Ruptela FM-Track) **2026-08-04-től IP-alapú hozzáférés-védelmet** aktivált a Public API-hoz. 2026-08-20-ig el kellett küldeni a szerver kimenő IP-jét, különben a GPS-integráció (`services/cargotrack.js` → `api.fm-track.com`) lehal. Elvégezve: allokáltunk egy dedikált Fly-egress IPv4-et (`209.71.106.103`) + IPv6-ot (`2a09:8280:e612:1:0:138:b1f1:0`) `fra` régióra, és megküldtük mind CargoTrack-nek, mind Ruptelának. **Utólagos biztonsági háló**: az API-hívások 401/403 státuszainak figyelése — ha mégis kiesnénk a whitelistből, e-mailt kapunk.

### Változások

#### 1) Új Fly.io GitHub Actions workflow (PR #324 + #325)
- `.github/workflows/fly-egress-ip.yml`: manuálisan indítható (workflow_dispatch), a meglévő `FLY_API_TOKEN` secrettel allokál dedikált egress IP-t.
- Két mód: `list` (csak listáz), `allocate` (allokál a `fra` régióra).
- Mobilról használható a GitHub Actions felületről — nem kell Termux/flyctl a telefonra.
- PR #324 először a deprecated `fly machine egress-ip allocate` (per-gép) paranccsal → PR #325 lecserélte a modern `fly ips allocate-egress -a vallorsoft -r fra` (app-scoped, per-régió) parancsra. Költség: **1 × $3.60/hó** (IPv6 ingyen jár mellé), régiónként max 64 gépet kiszolgál.

#### 2) Új `services/cargotrack-monitor.js` — hitelesítési hiba-figyelő
- `recordAuthFailure(status)` — a `services/cargotrack.js` `fmGet`-je hívja minden 401/403 válaszra. Fire-and-forget, sosem dob.
- Rolling window (10 perc) + küszöb (3 hiba) + debounce (6 óra) — egy riasztási burstből EGY e-mail megy, utána 6 órán át néma.
- Az e-mail a `DEV_NOTIFY_EMAIL` env-re (fallback: `vallorsoft@gmail.com`) megy a KÖZÖS VallorSoft Brevo feladóról (`sendClientEmail`), tartalmazza a valószínű okot (IP-whitelist / kulcs-visszavonás) + a Fly egress IP-t + teendő-listát.
- Konfigurálható env-vel: `CARGOTRACK_ALERT_WINDOW_MS` / `_THRESHOLD` / `_DEBOUNCE_MS` (alapok: 10 perc / 3 hiba / 6 óra).
- **Nincs séma-változás, nincs DB-függőség** — process-live in-memory state.

#### 3) `services/cargotrack.js` bekötés
- Csak 3 sor változás: `const _monitor = require('./cargotrack-monitor')` + `try { _monitor.recordAuthFailure(res.status); } catch(_){}` a `!res.ok` ágban. Az fmGet kimenő viselkedése változatlan (a monitor sosem dob).

### Teszt
- Új `tests/unit/cargotrack-monitor.test.js` — **10 új eset**: küszöb alatt / küszöb elérésekor / env-fallback / debounce / debounce lejárta után / ablakon kívüli hibák / csak 401-403 / e-mail-küldés dobás elnyelése / nem-számbeli status / `fmGet` integrációs bekötés.
- **Teljes suite 924 zöld** (913 → 924).

### Fájlok
- `services/cargotrack.js` (bekötés, 3 sor)
- `services/cargotrack-monitor.js` (ÚJ, ~90 sor)
- `tests/unit/cargotrack-monitor.test.js` (ÚJ, ~130 sor)
- `.github/workflows/fly-egress-ip.yml` (ÚJ; PR #324 + #325 külön PR-ek)

---

## 2026-08-06 — Admin milestone-szerkesztő + 🔁 „Lezárás visszavonása" — a beragadt fuvarok javítására

### Miért
A PR #322-vel a jövőbeli menetlevél-beküldések már nem tudják automatikusan Finalizat-ra váltani a driver-owned fuvart — DE a **régi bug által már beragadt** fuvarokat javítani kell tudni admin-oldalról. A `CMD-MS8NDEHONVF` kép ezt mutatja: `descarcat_at = 03.08 15:00` (a régi bug tette be a puncte-sor `data:'2026-08-03'`-ból), miközben a driver 05.08 23:43-kor tényleg megérkezett a lerakóhoz — de a `descarcat_at` már be volt égve, így a driver nem tud továbblépni, és a fuvar `Finalizat`-ban ragad inkonzisztens időpontokkal.

### Változások

#### 1) Admin milestone-időbélyeg-szerkesztő (`handlers/orders.js` `comUpdate`)
- A `comUpdate` új opcionális mezőket fogad: `sosit_incarcare_at`, `incarcat_at`, `sosit_descarcare_at`, `descarcat_at`.
- ISO string → parseolt `timestamptz` az UPDATE-be; `null` / `''` → `SET oszlop = NULL` (törlés). Érvénytelen érték → némán skip (a többi mező akkor is menthető).
- Bit-azonos a többi mezővel (`values.push`/`updates.push`), Admin/Manager-only kapu változatlan.

#### 2) 🔁 `resetOrderMilestones(orderId, { scope })` új handler
- **Admin/Manager only**, cégre szűrt, audit-naplózott.
- `scope: 'unload'` (alapértelmezett): a **lerakó-ágat teljesen NULL-ra hozza** — `orders.sosit_descarcare_at` + `descarcat_at` + minden `delivery` `order_stops.arrived_at`/`done_at`/`waybilled_at`. Ha a fuvar `Finalizat` volt, `In Curs`-ra visszaáll (`finalized_at` is NULL). A felrakó ág érintetlen.
- `scope: 'all'`: teljes reset (mind a 4 milestone + minden stop). A státusz az eredeti hozzárendelés szerint (Alocat / Extern / Disponibil).
- A `order_stops` reset szükséges, mert a mirror-trigger a következő stops-mutációkor visszaírná a NULL-ra állított `orders.*_at`-ot.

#### 3) UI (`public/admin.html` + `manager.html` + `console-shared.js` + `i18n.js`)
- Fuvar-szerkesztő modal új **„🚚 Sofőr-állomás időpontok"** blokk: 4 `datetime-local` mező, előtöltve a fuvar `sosit_incarcare_at` / `incarcat_at` / `sosit_descarcare_at` / `descarcat_at`-ból (helyi időzóna).
- **🔁 „Lezárás visszavonása"** gomb (borostyán/warn) a blokk fejlécén — dupla-confirm után `resetOrderMilestones` `scope:'unload'`.
- Mentéskor (`saveOrderEdit`): a 4 mező bekerül a `comUpdate` payload-jába (üres → `null`, különben ISO).
- 8 új i18n kulcs (`oe.milestonesHead/Hint/sositIncarcare/incarcat/sositDescarcare/descarcat/resetUnload/resetUnloadConfirm/resetUnloadDone`, RO-alap + HU).

### Teszt
- **913 Jest zöld** (45 skipped valós-DB, +7 új):
  - `orders.test.js` +2: `comUpdate` milestone-mezők (érvényes ISO → UPDATE, `null` → SET NULL; érvénytelen → némán skip).
  - `orders.test.js` +5: `resetOrderMilestones` (Sofer 403, Anulat elutasítás, `unload` NULL-ozás + Finalizat→In Curs, `all` mind + státusz-visszaléptetés, invalid scope).
- Cache-bust: `console-shared.js?v=20260806mile`, `i18n.js?v=20260806mile` (admin + manager).

### A `CMD-MS8NDEHONVF` javítása
1. Admin/Manager megnyitja a fuvart „✏️ Editează"-vel.
2. A „🚚 Sofőr-állomás időpontok" blokkban rákattint a **🔁 „Lezárás visszavonása"** gombra → megerősítés → a lerakó-ág NULL-ozódik, a fuvar `In Curs`-ra visszavált.
3. A sofőr a fuvar-kártyáján megnyomja a lerakás gombot → idő-picker modal (a PR #322-ből) → beállítja a valós lerakási időt (pl. `06.08 08:30`) → a fuvar `Finalizat` lesz konzisztens időbélyeggel.

Alternatíva a lépés 3 helyett: az admin a blokkban közvetlenül beírja a `descarcat_at`-ot (pl. `06.08 08:30`) és menti — a `comUpdate` beteszi a `orders.descarcat_at`-ot; a fuvar státuszát a Státusz-dropdownon manuálisan is `Finalizat`-ra állíthatja.

---

## 2026-08-06 — Sofőr-oldali kontrollok: fuvar-lezárás CSAK a sofőr kezében + idő-picker gombokra + session-recovery overlay

### Miért
Egy konkrét fuvarnál (CMD-MS8NDEHONVF) a lerakó tervezett dátuma be volt írva, de a sofőr még nem rögzítette a valódi lerakást — a rendszer mégis automatikusan Finalizat-ra állította. A gyökér: a menetlevél-beküldés (puncte a tervezett dátummal) `done_at`-et állított a stopokra → a `descarcat_at` mirror-mező NOT NULL lett → a végén auto-Finalizat. A menetlevél DOKUMENTUM (fuvar-lista összesítő), nem esemény; belső sofőrnél a tényleges felrakás/lerakás időpontját a driver a fuvar-kártya állomás-gombjaival rögzíti.

A gomb-nyomás körüli UX is bővült: eddig egy sima „biztos?" kérdés jött, ami félrenyomva rögtön rossz időt írt. Új idő-picker modal: mai idő az alapérték, de a sofőr utólag pótolhatja / szerkesztheti a valós időt.

Végül a session-lejáráskori élmény javult a driver-oldalon: eddig azonnal /login-re dobta a felületet, ami félrevezető volt („azt hittem be voltam jelentkezve"). Új saját overlay: „🔌 A munkamenet lejárt" + 🔄 Frissítés / Kilépés — offline állapotban is a szemünk előtt marad a felület.

### Változások

#### 1) Fuvar-lezárás CSAK a sofőr kezében (`routes/soferApi.js`)
- A `fuvarlevel-save` végpontban új szabály: **belső sofőrhöz kiosztott fuvarnál** (`email_sofer NOT NULL` ÉS státusz nem Extern) a menetlevél puncte-sorai CSAK `waybilled_at`-et állítanak; a `done_at`-et NEM. Így a mirror trigger sem állít `descarcat_at`-ot, és az auto-Finalizat SQL sem fut (a végén az `externOrders` tömbre szűkítve).
- **Extern / nincs internal driver** esetén a régi viselkedés marad: `done_at` is beállítódik + auto-Finalizat futhat — a külsős fuvarnál ugyanis nincs milestone-gomb.
- Belső fuvar státuszát a driver az „Elvégeztem" utolsó gomb-nyomásával zárja Finalizat-ra (`routes/ordersRest.js` `_applyStopEvent` — érintetlen).
- Új regressziós tesztek: `tests/integration/fuvarlevel-save-driver-owned.test.js` (+2 eset, mock-alapú).

#### 2) Idő-picker modal (`sofTimeConfirm`, `public/sofer.js`+`html`+`css`+`i18n.js`)
- Új `sofTimeModal` HTML + CSS a `sofConfirm` mellett: cím + magyarázó szöveg + `datetime-local` input (mai idő az alapérték, „Most" gombbal újra visszaállítható) + Igen/Mégse.
- Új kliens-függvények: `sofTimeConfirm(opts, onOk)` (`onOk` egy ISO string-et kap), `sofTimeOk`/`sofTimeCancel`/`sofTimeSetNow`.
- Átépítve: `driverMilestone`, `driverStopAction` (egy-opció ág), `sofChoice` (több lerakó → először stop-választás, aztán idő-picker), `sendBorderCross` (mindkét irányra).
- A `_driverMilestoneGo` / `_soferStopEventGo` / `_sendBorderCrossGo` új opcionális `atIso` paraméter → a fetch body-jában `at` ISO-string; üresen hagyva a szerver `NOW()`-t használ.
- Új i18n kulcsok: `sof.timeConfirm.at`/`now`/`hint` + `sof.sess.*` (session-overlay). A `sof.ms.confirmMsg` / `sof.ms.confirmStop` / `sof.crossConfirmMsg` szövegek frissítve („ha lekésted, lentebb a valós időt beállíthatod").

#### 3) Szerver-oldali `at` bemenet validációja
- **`routes/ordersRest.js`** új közös `parseAtInput(at)` (`MAX_BACKDATE_MS=7 nap`, `MAX_FUTURE_MS=2 perc`): érvénytelen/hiányzó → `null`, hívó a régi `NOW()`-ra esik vissza. Bekötve: `POST /api/orders/:id/driver-milestone` (mind a per-stop, mind a legacy 4-lépéses ág) és `POST /api/orders/:id/stop-event`.
- **`routes/soferApi.js`** ugyanez a szűrő `_parseBorderAt(at)`: a `POST /api/border-cross` INSERT-be explicit `created_at`-tal ír, ha kap érvényes ISO-t; egyébként a tábla default `NOW()`-t használ.
- Új tesztek: `sofer-routes.test.js` (+5 eset — érvényes `at`, jövőbeli/túl régi/nem-ISO → `NOW()`-fallback; border-cross `at` INSERT-be kerül).

#### 4) Session-recovery overlay (`public/session-guard.js` + `public/sofer.js` + `.html` + `.css` + `i18n.js`)
- A `session-guard.js` új „in-app recovery" ág: ha a hivo oldal beállítja a `window.VS_INAPP_SESSION_RECOVER = true`-t, a `visibilitychange` során expired session esetén NEM redirectel /login-re; helyette meghívja a `window.__vsShowSessionOverlay(reason)`-t. Offline állapotban is (a fetch-hívás előtt) ezt hívjuk.
- **`sofer.html`** új `#vsSessionOverlay` (🔌 ikon + cím + üzenet + státusz + 🔄 Frissítés / Kilépés gombok). **`sofer.css`** téma-egységes stílus.
- **`sofer.js`** `VS_INAPP_SESSION_RECOVER = true` + `__vsShowSessionOverlay` + `vsSessionRefresh` (reload) + `vsSessionLogout` (best-effort `authLogout` + `/login`). Új `online` esemény-figyelő: ha a hálózat visszajön ÉS az overlay látszik, csendes `authMe`-t próbál — ha a szerver megismer, bezárul; ha nem, a státusz frissül.
- Az admin/manager/developer oldalakat NEM érinti (a `VS_INAPP_SESSION_RECOVER` flag ott nem áll be → régi redirect-viselkedés).

### Teszt/verifikáció
- 906 Jest teszt zöld (45 skipped valós-DB). Új: `fuvarlevel-save-driver-owned.test.js` (+2), `sofer-routes.test.js` (+5), `sofer-client-flow.test.js` átírva (+1 új eset: üres input → nincs `at`).
- Cache-bust: `sofer.html` → `sofer.js/css/i18n.js?v=20260806evt`, `session-guard.js?v=20260806sess`.

### Ismert korlátok
- A `parseAtInput` `MAX_BACKDATE_MS = 7 nap` — ha a sofőr ennél régebbi eseményt akar utólag pótolni, a szerver `NOW()`-ra esik vissza (a diszpécser a menetlevél-szerkesztőben tudja korrigálni).
- A session-overlay offline állapotban valóban csak visszaengedi a felületre — a szerver-akciók (állomás-léptetés, menetlevél-beküldés) továbbra is szerver-hozzáférést igényelnek. A perzisztens localStorage-piszkozat + IndexedDB kép-megőrzés + offline outbox érintetlen.

---

## 2026-08-05 — Statisztika 2.0 utólagos kör: 🔎 Drill-in adatlap + 🆚 Multi-select összehasonlítás (max 5)

### Miért
A felhasználó kérése után: egy adott sofőrre / járműre / ügyfélre KATTINTVA a teljes tevékenysége látszódjon (aktív + lezárt fuvarok, dokumentumok, decont, tankolás-történet), és **legalább 5 entitást** ki lehessen jelölni oldalankénti összehasonlításhoz.

### Változások

#### Drill-in adatlap (`public/stats-v2/detail-modal.js` ÚJ, ~230 sor)
- Publikus API: `VS_STATS_V2_DETAIL.open('driver'|'vehicle'|'client', arg)`
- A modal a MEGLÉVŐ `handlers/entityDetail.js` handlereket hívja — nincs új szerver-oldal:
  - **Sofőr**: alap-adatok (e-mail, tel) + lejáratok (badge severity) + előlegek összesítő
  - **Jármű**: modell/típus/névl. fogyasztás + üzemanyagkártya-összesítő + lejáratok + szerviz-napló + tankolás-történet
  - **Ügyfél**: CUI/e-mail/fizetési határidő + fuvarok/összbevétel KPI + fuvarok táblája + számlák táblája
- Read-only — a szerkesztés/számlázás/POD a már létező (auditált) modulokon megy
- Reszponzív 2-oszlopos vagy 1-oszlopos elrendezés (`.sv2-det-cols`)

#### Multi-select összehasonlítás (`public/stats-v2/compare.js` ÚJ, ~170 sor)
- Publikus API: `VS_STATS_V2_CMP.{init, toggle, isSel, chkHtml, clear, setContext, openScope, openWith}`
- **Max 5 sor kijelölhető** ('drivers'/'clients'/'vehicles' külön scope), MIN 2 kell az összehasonlításhoz
- Kijelöléskor **floating action bar** jelenik meg (jobb alul): `N kijelölve  [Törlés]  [🆚 Összehasonlítás]`
- Compare modal: minden mutató sorban, entitás oszloponként, **best/worst automatikusan kiemelve** (zöld=legjobb, piros=leggyengébb, a `higherIsBetter` flag alapján)

#### Bekötés
- **Sofőrök tábla** (`pages/people.js`): checkbox oszlop, sorra kattintás → `_openDriver(email)` → modal; 6 metrika összehasonlítva (fuvar/lezárt/km/bevétel/L100km/avg_curr)
- **Ügyfelek tábla** (`pages/people.js`): checkbox oszlop, sorra kattintás → `_openClient(id)` → modal; 4-6 metrika (finance-jogtól függően, kintlévőség/átlag fiz. nap)
- **Jármű-kártyák** (`pages/fleet.js`): kis checkbox a kártya jobb felső sarkában, kártyára kattintva → `_openVehicle(id)` → modal; 7 metrika (fuvar/lezárt/km/bevétel/L100km/üzemanyag/szerviz)

#### Backend kiegészítés
- **`handlers/statisticsHandlers.js` `getClientStats`**: `MAX(o.client_id) AS client_id` a válaszban — a stats-v2 drill-in modal-hoz kell (az entitás-adatlap id-t vár). A régi kliens érintetlen (új mező, opcionális).

#### CSS + i18n
- `shell.css`: `.sv2-detail-*` (modal shell + 2-col layout), `.sv2-det-*` (metadata/KPI/panel), `.sv2-click-row` (kattintható sorok hover), `.sv2-sel-chk` (checkbox), `.sv2-compare-bar` (floating action bar animált slide-up-pal), `.sv2-cmp-table` (best/worst highlighting)
- `i18n.js`: **56 új** kulcs (34 `sv2.det.*` + 8 `sv2.cmp.*`), RO-alap + HU
- Cache-bust `?v=20260805k`

### Tesztek
- **898 Jest zöld** — a szerver-oldal minimál kiegészítése (`getClientStats` egy plusz oszlopa) nem törte a meglévő teszteket; a kliens-oldal tisztán frontend.

---

## 2026-08-05 — Statisztika 2.0 (PR #11): Legacy stats-menü elrejtve + záró dokumentálás

### Miért
A PR #1–#10 során a stats-v2 mint párhuzamos rendszer épült fel a régi `stats.js` mellé, hogy semmit ne törjön. Most, hogy mind az 5 fő tab kész, a régi 8 legacy sub-menü tétel elrejthető — az új rendszer az elsődleges (és egyetlen felkínált) statisztika-belépési pont.

### Változások
1. **`public/admin.html`** + **`public/manager.html`** — a Statisztika főmenü alól törölve a 8 legacy sub-tab (`stats-overview`, `stats-fuel`, `stats-purchases`, `stats-drivers`, `stats-vehicles`, `stats-clients`, `stats-co2`, `stats-sla`); marad az egyetlen aktív bejegyzés: `📊 Statisztika 2.0` (`stats-v2`).
2. **NEM eltávolítva** (rollback + biztonság miatt):
   - `public/stats.js` (~1500 sor) — továbbra is betöltődik, mert a `stats-permissions` handler-lookup (Admin-only jogosultság-kezelő) benne él.
   - A régi 8 `.pane[data-pane="stats-*"]` div-ek — a HTML-ben maradnak, csak a menü nem hivatkozik rájuk. Fallback deep-link-hez / kliens-oldali navigációhoz működnek.
   - `handlers/statisticsHandlers.js` a MEGLÉVŐ 23 handlerével — a stats-v2 oldalak MIND erre épülnek (get StatsOverview, getFinanceStats, getCarrierApAging, getVehicleStats, getFuelStats, getVehicleIdleStats, getServiceForecast, getCo2Report, getSlaStats, getOrderFunnel, getPurchaseStats, getDriverStats, getClientStats, getSoferConsumptionOverview).
3. **CLAUDE.md „Felületek és kinézet" `Statisztika & Riport` szekció újraírva** a stats-v2 új architektúrára — 5 fő tab, közös váz, új handlerek (statsV2/statsInsights/statsReports), új táblák (stats_views/stats_goals/stats_report_schedules), scheduler bekötés.

### Cache-bust
Nincs új v-verzió — a HTML-módosítás önmagában elég (böngésző-frissítés).

### Tesztek
- **898 Jest zöld** (nincs regresszió) — a régi menü tételeinek elrejtése kizárólag HTML-szerkesztés.

### Statisztika 2.0 tervezett 11 PR mindegyike KÉSZ:
| # | Cím | Merge-elt PR |
|---|---|---|
| 1 | Alap: közös váz + globális szűrő + mentett nézetek infra | #308-311 sorozat |
| 2 | 🏠 Áttekintés fül (Executive dashboard) | #311 |
| 3 | getStatsInsights aggregátor (anomália-központ) | #312 |
| 4 | 💰 Pénzügy fül (3 sub-tab) | #313 |
| 5 | 📈 Operáció fül (SLA + Funnel + Vásárlások) | #314 |
| 6 | 🚚 Flotta fül (jármű-kártyák + üzemanyag + CO₂) | #315 |
| 7 | 👥 Emberek fül (Sofőrök · Ügyfelek · Alvállalkozók) | #316 |
| 8 | 🎯 Cél-értékek UI + KPI-torony cél-jelzés | #317 |
| 9 | 📥 Egységes export-központ + nyomtatás-optimalizált nézet | #318 |
| 10 | 📧 Időzített e-mail riportok | #319 |
| 11 | Legacy stats-menü elrejtve + záró dokumentálás | ez a PR |

---

## 2026-08-05 — Statisztika 2.0 (PR #10): 📧 Időzített e-mail riportok

### Miért
A `stats_report_schedules` tábla (PR #1) eddig üresen élt. Ez a PR bekötötte a full workflow-t: Admin időzítést állít be (napi/heti/havi), a scheduler óránként ellenőrzi az esedékes riportokat, és e-mailben elküldi a KÖZÖS VallorSoft feladó-címről.

### Változások
1. **`handlers/statsReports.js`** (ÚJ, `routes/execute.js`-be regisztrálva) — `statsReportSchedule{List,Save,Delete}`. Írás **Admin only**, olvasás Admin/Manager. `schedule` fehérlista (`daily`/`weekly`/`monthly`), max 20 címzett, EMAIL_RE-validáció, tenant-védelem (cross-tenant view_id → 0 sor → elutasítás). Audit.
2. **`services/scheduler.js`** — új `startStatsReportScheduler`: óránként pörgeti a `enabled=true` sorokat; a `isDue()` a `schedule` + `last_run_at` alapján dönt (napi ≥22h, heti ≥6.5nap, havi ≥28nap). Egyszerű HTML-snapshot (előző hó KPI-k: lezárt fuvar / bevétel / km / kintlévőség) — `sendClientEmail`-en (KÖZÖS VallorSoft feladó, mint a monthly report), mailType `stats_report`. Sikeres küldés után `UPDATE last_run_at=NOW()`.
3. **`server.js`** — `startStatsReportScheduler()` bekötve a többi scheduler mellé.
4. **UI** (`public/stats-v2/shell.js`) — új 📧 gomb a szűrő-sáv jobb szélén (Admin only, a 🎯 mellett). Modal: név + gyakoriság (napi/heti/havi) + opcionális nézet-kötés + címzett-lista (vesszős) + „Aktív" pipa + „Utoljára futott" oszlop; sor-szintű aktiválás/kikapcsolás pipa + törlés gomb.
5. **`public/i18n.js`** — 20 új `sv2.rep.*` kulcs (RO-alap + HU).
6. **Nem PDF** — HTML-body a Brevo/SMTP-n át (a PDF-rendereléshez `puppeteer` kellene, ami ~150MB dependencia + memória; a HTML-riport ma is átmegy az e-mail kliensen).

### Tesztek
- **`tests/unit/statsReports.test.js`** (ÚJ, 14 új eset): szerep-védelem (Sofer/Manager tiltás), input-validáció (üres név, érvénytelen frekvencia, e-mail nélkül vagy érvénytelen e-mail), cross-tenant védelem (view_id 0 sor + schedule 0 sor), sikeres create/update/delete, string-recipients splitelés e-mail listára. **898 Jest zöld** (884 → 898); require-sweep 132 modul.

Cache-bust: `stats-v2/shell.js` `?v=20260805j`.

---

## 2026-08-05 — Statisztika 2.0 (PR #9): 📥 Egységes export-központ + nyomtatás-optimalizált nézet

### Miért
Eddig minden oldalnak volt ad-hoc CSV-exportja, kezelése inkonzisztens. Új közös `VS_STATS_V2_EXPORT` modul: egy `.button({...})` hívás — a hozzá tartozó menü automatikusan CSV / JSON / nyomtatás gombokat kínál.

### Változások
1. **`public/stats-v2/exporter.js`** (ÚJ, ~110 sor) — publikus API `VS_STATS_V2_EXPORT.{csv, json, copy, print, button, _menu, _doCsv, _doJson, _doPrint}`. A CSV BOM-mel (Excel-barát), a JSON pretty-printelve. A `button({data, columns, filename})` egy `<button>` HTML-t ad — click → floating menü, ami a 3 opciót kínálja.
2. **`public/stats-v2/shell.css`** — új `.sv2-exp-btn` + `.sv2-exp-menu` blokk (téma-érzékeny hover); print-mode media query, ami a szűrő-sávot és a tab-sort elrejti nyomtatáskor.
3. **Bekötés** (mintaként a főbb táblákhoz — a többi oldalt inkrementálisan lehet bővíteni ugyanezzel a pattern-nel):
   - `pages/finance.js` — a Kintlévőség sub-tab „Nyitott fuvarok (fizetetlen)" tábla export-gombot kap
   - `pages/people.js` — a Sofőr teljesítmény tábla export-gombot kap
   - `pages/fleet.js` — a Járművenkénti fogyasztás tábla export-gombot kap
4. **`public/admin.html`** + **`public/manager.html`** — `exporter.js` include ELÖL, cache-bust `?v=20260805i`.

### Tesztek
- **884 Jest zöld** — tisztán frontend.

Cache-bust: `stats-v2/exporter.js` + `shell.css` + érintett `pages/*.js` `?v=20260805i`.

---

## 2026-08-05 — Statisztika 2.0 (PR #8): 🎯 Cél-értékek UI + KPI-torony cél-jelzés

### Miért
A PR #1-ben az `stats_goals` tábla + a `statsGoalSet/List/Delete` handlerek felkerültek, de a felhasználó nem tudta kezelni őket a felületről, és a KPI-tornyok sem használták őket. Ez az UI-lezáró.

### Változások
1. **`public/stats-v2/shell.js`** — új 🎯 gomb a fent ragadó szűrő-sáv jobb szélén (Admin only, `state.is_admin` alapján). Modal: 8 kiválasztható metrika (revenue/profit/closed_orders/active_orders/consum_l100/km_month/utilization/on_time_pct) × 3 időszak (havi/negyedéves/éves) + célérték + pénznem + megjegyzés + törlés. A `statsGoalSet` upsert (UNIQUE per company_id+metric_key+period), a `statsGoalList` frissítés a mentés után. Publikus API: `VS_STATS_V2.getGoal(metric_key, period)`.
2. **`public/stats-v2/pages/overview.js`** — a KPI-tornyok most a `state.goals`-ból veszik a cél-értéket (revenue / closed_orders / consum_l100). Ha van, egy „Cél: X EUR" alsó sor jelenik meg a spark-line fölött (a PR #2 `kpiTower` `goalRow` már benne volt, csak a `goal:` mező tölti meg).
3. **`public/i18n.js`** — 24 új `sv2.goals.*` kulcs (RO-alap + HU).
4. **Cache-bust** `shell.js` + `pages/overview.js` `?v=20260805h`.

### Biztonság
- 🎯 gomb csak `is_admin` esetén jelenik meg (`statsGoalSet` szerver-oldali Admin-védelme a PR #1 unit-tesztjeivel fedve; a modal csak Admin-nak kínálja fel).
- Fehérlistán validált metric_key + period a szerveren; kliens is ugyanezt kínálja fel a dropdownokban.

### Tesztek
- **884 Jest zöld** (nincs regresszió) — a szerver-oldali handlerek a PR #1 `statsV2.test.js`-ben (7 eset a goal-utakhoz) már fedve; a klienshez nincs új szerver-teszt.

Cache-bust: `stats-v2/shell.js` + `pages/overview.js` `?v=20260805h`.

---

## 2026-08-05 — Statisztika 2.0 (PR #7): 👥 Emberek fül (Sofőrök · Ügyfelek · Alvállalkozók)

### Miért
A régi Statisztikában a Sofőr teljesítmény + Ügyfél riport 2 külön fülön élt, a fogyasztás-összehasonlítás egy 3.-on — a kliens-oldali kereső egyik táblán sem működött. Új Emberek fül alá 3 sub-tabra konszolidálva, mindegyik táblához azonos gépelős kereső.

### Változások
1. **`public/stats-v2/pages/people.js`** (ÚJ, ~230 sor) — `VS_STATS_V2.registerTab('people', {...})`. 3 belső sub-tab:
   - **👤 Sofőrök** — 3 KPI (aktív sofőrök, össz bevétel, cég-átlag fogyasztás küszöbbel) + kereső mező (név/e-mail) + teljesítmény-tábla avatar-monogrammal (determinisztikus szín, névből hash-elt): fuvar/lezárt/km/bevétel/L100km/**Δ vs. cég-átlag** (küszöb ±2.5 L/100km fölött ⚠️ warn háttérrel) / eredmény (EUR profit, ha van eur_ron_rate).
   - **🏢 Ügyfelek** — KPI-k + kereső (név/CUI) + avatar-os tábla: fuvar/lezárt/km/bevétel + (pénzügy-joggal) kintlévőség + átlag fizetési nap.
   - **🚚 Alvállalkozók** — placeholder-panel, ami átirányít a Pénzügy fül AP tabra (ott van a lényeg).
2. **`public/stats-v2/shell.css`** — új `.sv2-avatar` blokk (28×28 kör, monogram, kliens-oldali determinisztikus szín).
3. **Adatforrás**: MEGLÉVŐ `getDriverStats` + `getClientStats` + `getSoferConsumptionOverview` (a cég-átlag + Δ számításhoz) — nincs új szerver-oldal. A `finance` mező védi a pénzügyi oszlopokat (Manager engedély nélkül nem látja).
4. **`public/admin.html`** + **`public/manager.html`** — `people.js` include, cache-bust `?v=20260805g`.
5. **`public/i18n.js`** — 23 új `sv2.pp.*` kulcs (RO-alap + HU).

### Tesztek
- **884 Jest zöld** — tisztán frontend.

Cache-bust: `stats-v2/pages/people.js` + `shell.css` `?v=20260805g`.

---

## 2026-08-05 — Statisztika 2.0 (PR #6): 🚚 Flotta fül (jármű-kártyák + üzemanyag + állásidő + CO₂)

### Miért
A régi Statisztikában a flotta 3-4 fülre volt szétszórva (Jármű kihasználtság, Fogyasztás, CO₂, Járművek fülön az állásidő + szerviz-előrejelzés). Egy Flotta fül alá 4 sub-tabra konszolidálva, kliens-oldali keresővel.

### Változások
1. **`public/stats-v2/pages/fleet.js`** (ÚJ, ~330 sor) — `VS_STATS_V2.registerTab('fleet', {...})`. 4 belső sub-tab:
   - **🚚 Áttekintés** — 3 KPI (össz jármű, bevétel, km) + kliens-oldali kereső (rendszám/márka) + jármű-kártya rács (kártyánként rendszám monospace + aktív/inaktív badge + márka/model/év + 4 mini-KPI: fuvar, km, L/100km ± névleges, EUR); bal-oldali státusz-csík: zöld=OK, sárga=fogyasztás >15% eltérés, piros=>30%, szürke=inaktív.
   - **⛽ Fogyasztás** — 2 KPI (össz L + költség + RON/L) + havi tankolás oszlop (Motorină + AdBlue stacked) + jármű-fogyasztás tábla (menetlevelek, km, L, L/100km, névleges, eltérés % badge).
   - **💤 Állásidő + szerviz** — 3 KPI (átlag üres nap, sürgős szerviz, közelgő) + üres napok tábla (rendszám, szüne(te)k, átlag/össz/max nap) + szerviz-előrejelzés tábla (aktuális km, esedékesség km/dátum, hátralévő hét severity badge).
   - **🌱 CO₂** — 4 KPI (össz t CO₂, tankolt L, kg/100km, fa-egyenérték) + havi CO₂ oszlop + Top 10 jármű CO₂ tábla.
2. **`public/stats-v2/shell.css`** — új `.sv2-veh-*` blokk (jármű-kártya rács, státusz-csík változatok, aktív/inaktív badge, 2-oszlopos mini-KPI grid, hover-emelés).
3. **Adatforrás**: MEGLÉVŐ `getVehicleStats` + `getFuelStats` + `getVehicleIdleStats` + `getServiceForecast` + `getCo2Report` — nincs új szerver-oldal.
4. **`public/admin.html`** + **`public/manager.html`** — `fleet.js` include, cache-bust `?v=20260805f`.
5. **`public/i18n.js`** — 41 új `sv2.fl.*` kulcs (RO-alap + HU).

### Tesztek
- **884 Jest zöld** (nincs regresszió) — tisztán frontend.

Cache-bust: `stats-v2/pages/fleet.js` + `shell.css` `?v=20260805f`.

---

## 2026-08-05 — Statisztika 2.0 (PR #5): 📈 Operáció fül (SLA + Funnel + Vásárlások)

### Miért
A Statisztika operatív mutatói (SLA/életciklus, fuvar-státusz funnel, vásárlások) korábban 3 külön fülön éltek. A v2 vázon EGY „Operáció" fül alá 3 sub-tabra konszolidálva.

### Változások
1. **`public/stats-v2/pages/ops.js`** (ÚJ, ~230 sor) — `VS_STATS_V2.registerTab('ops', {...})`. 3 belső sub-tab:
   - **⏱️ SLA** — 4 KPI (kézbesítési arány, lemondási arány, kiszámlázási arány, átlag tranzit nap) + havi lezárt/törölt oszlopdiagram.
   - **🔻 Funnel** — vizuális fuvar-státusz funnel (kiírt → felrakóhoz → felrakva → lerakóhoz → leürít), gradiens-sáv az első lépéshez viszonyított %-kal + konverziós % lépések között; alatta táblázat az átlagos lépés-időkkel (perc/óra/nap auto-formázás) + teljes átfutás órákban.
   - **🛒 Vásárlások** — 2 KPI (össz + darabszám) + havi vásárlások oszlopdiagram + Top 10 termék + Top 10 sofőr tábla.
2. **`public/stats-v2/shell.css`** — új `.sv2-fnl*` blokk (funnel: 200/1fr/100 rács, indigó→lila gradiens-sáv, mobil-adaptív).
3. **Adatforrás**: a MEGLÉVŐ `getSlaStats` + `getOrderFunnel` + `getPurchaseStats` handlerek — nincs új szerver-oldal.
4. **`public/admin.html`** + **`public/manager.html`** — `ops.js` include, cache-bust `?v=20260805e`.
5. **`public/i18n.js`** — 27 új `sv2.ops.*` kulcs (RO-alap + HU).

### Tesztek
- **884 Jest zöld** (nincs regresszió) — a PR tisztán frontend.

Cache-bust: `stats-v2/pages/ops.js` + `shell.css` `?v=20260805e`.

---

## 2026-08-05 — Statisztika 2.0 (PR #4): 💰 Pénzügy fül (3 belső tab)

### Miért
A Pénzügy a régi Statisztikában egyetlen zsúfolt lapon élt (KPI-k + havi bevétel + öregítés + kintlévő fuvarok tábla + AP mind egyszerre). A v2 vázon 3 belső tabra bontva: Bevétel, Kintlévőség, Alvállalkozói AP — mindegyik saját fókusszal.

### Változások
1. **`public/stats-v2/pages/finance.js`** (ÚJ, ~280 sor) — `VS_STATS_V2.registerTab('finance', {...})`-en át. Belső sub-tab sáv (`.sv2-subtabs`) 3 gombbal:
   - **📊 Bevétel** — 3 KPI (bevétel + EUR/km, km, átlag fizetési idő) + havi bevétel/beszedett oszlopdiagram + beszedési arány % (line, 0-100 skálán).
   - **⏳ Kintlévőség** — 4 KPI (össz + 0-30 zöld / 31-60 sárga / 60+ piros) + doughnut chart + top 8 legnagyobb kintlévőség lista (severity szín) + top 30 nyitott fuvar tábla (client, összeg, fizetve, maradék, lezárva, esedékesség + lejárt/napok badge).
   - **📥 Alvállalkozói AP** — 4 KPI (össz + 0-30/31-60/60+) + doughnut + top 30 alvállalkozói nyitott számla tábla.
2. **`public/stats-v2/shell.css`** — új `.sv2-subtabs`/`.sv2-subtab.active` blokk (téma-érzékeny: sötét kártya kiemelés vs. világos árnyék).
3. **Adatforrás**: a MEGLÉVŐ `getFinanceStats` + `getCarrierApAging` handlerek — nincs új szerver-oldal. A pénzügyi jog kliens- és szerver-oldalon is védve: Manager `_canSeeFinance` engedély nélkül `🔒 nincs hozzáférés" üzenetet kap.
4. **`public/admin.html`** + **`public/manager.html`** — `finance.js` include; cache-bust `shell.css` + `finance.js` `?v=20260805d`.
5. **`public/i18n.js`** — 27 új `sv2.fin.*` kulcs (RO-alap + HU).

### Tesztek
- **884 Jest zöld** (nincs regresszió). A PR tisztán frontend — új szerver-teszt nincs; a pénzügy-védelmet a meglévő `getFinanceStats` tesztjei és a PR #1 `statsV2` tesztjei fedik.

Cache-bust: `stats-v2/pages/finance.js` + `shell.css` `?v=20260805d`.

---

## 2026-08-05 — Statisztika 2.0 (PR #3): `getStatsInsights` aggregátor (anomália-központ)

### Miért
A PR #2 Áttekintés fül eddig kliens-oldalon fésülte össze 3 külön handler (`getStatsOverview.alerts` + `getServiceForecast` + `getCarrierApAging`) kimenetét — ez korlátozott (nincs benne dokumentum-lejárat, UIT-hiány, lejáró UIT), és a jövőbeni PR-ek (Op / Fleet / People) is ugyanezekhez az anomáliákhoz nyúlnának. Egyetlen szerver-oldali handler: EGY forrás, EGY rendezés (severity + value), 1 fetch a klienstől.

### Változások
1. **`handlers/statsInsights.js`** (ÚJ, `routes/execute.js`-be regisztrálva) — `getStatsInsights`: 7 anomália-forrás egy handlerbe.
   - **Fogyasztás-anomália** (fuel_high): jármű 90-napos ténylegese >1.15× névleges (min 300 km). Dev >30% → danger, egyébként warn.
   - **Lejárt kintlévőség** (ar_overdue): a fizetési határidőn túli, nem fizetett fuvarok.
   - **Szerviz-előrejelzés** (service_due): a szerviz esedékessége <2 hét → danger, <6 hét → warn (GPS km-óra + havi átlag km alapján).
   - **AP-öregítés** (ap_60p/ap_31_60): alvállalkozói szállítói számla 60+ nap → danger, 31-60 → warn.
   - **Dokumentum-lejárat** (doc_expiry): ITP/RCA/tahográf stb. — 7 napon belül lejáró → danger, 30 napon belül → warn, egyébként info.
   - **Lejáró UIT** (uit_expiring): 2 napon belül lejáró, még nem leállított UIT-kód.
   - **Hiányzó UIT** (uit_missing): `orders.needs_uit=true`, de nincs aktív kód.
2. **Válasz-alak**: `{ ok, insights[], count_by_severity{danger,warn,info}, count_by_area{finance,fleet,ops,people}, can_finance }`.
   Minden insight objektum kliens-barát: `id`, `area`, `severity`, `icon`, `key`, `title`, `detail`, `value`, `tab`, `entity_type`, `entity_id`. A rendezés `severity` (danger > warn > info) + azonos szinten `value` csökkenőleg.
3. **Adatszivárgás-védelem**: minden lekérdezés `company_id`-szűrt, paraméteres SQL; a pénzügyi mutatók csak `_canSeeFinance` mellett — a Manager pénzügy-jog nélkül csak a nem-pénzügyi anomáliákat kapja. Az opcionális táblák (`order_uit_codes`, `document_expiries`, `gps_month_end_snapshots`) körül try/catch → migráció-tudatos, hiba esetén az adott forrás csendben üresre esik.
4. **`public/stats-v2/pages/overview.js`** — átáll az új `getStatsInsights`-re; ha nincs elérhető (átmeneti deploy előtt), a régi 3-handleres legacy összefésülés a fallback (`collectInsightsLegacy`).
5. **Bug-fix a rendezésben**: a `SEV_ORDER['danger']=0` érték a `||` operátorral falsy-ként `9`-re esett volna (a `danger` a rendezés végére került volna); `??` (nullish coalescing) javítva.
6. **Teszt** (`tests/unit/statsInsights.test.js`, 9 új eset): szerep-védelem (Sofer tiltva, Manager pénzügy-jog nélkül nem lát finance-t), üres források kezelés, rendezés (danger > warn > value), Admin bypass pénzügyi mutatókkal, multi-tenant company_id-vizsgálat. **884 Jest zöld** (875 → 884); require-sweep +1 modul (131 összesen), 0 hiba.

Cache-bust: `stats-v2/pages/overview.js` `?v=20260805c`.

---

## 2026-08-05 — Statisztika 2.0 (PR #2): 🏠 Áttekintés fül újraépítve (Executive dashboard)

### Miért
A PR #1-ben felállított v2 váz alá az első valódi tartalom: egy „10 mp alatt látszik minden" főoldal a régi 4 csempés Áttekintés helyett — KPI-tornyok spark-line-nal + trend Δ-vel, insight-sáv (top 3 fejlemény, kattintva a megfelelő fülre ugrik), havi bevétel/költség/eredmény idősor, top 5 ügyfél + top 5 útvonal, kattintható teendő-lista. Külön szerver-oldal NEM kell — a MEGLÉVŐ `getStatsOverview` + `getClientStats` + `getServiceForecast` + `getCarrierApAging` handlerekre épít (a PR #3 egyetlen `getInsights`-be fogja összegyűjteni).

### Változások
1. **`public/stats-v2/pages/overview.js`** (ÚJ, ~260 sor) — `VS_STATS_V2.registerTab('overview', {...})`-en át regisztrálva. 4 KPI-torony (bevétel + spark + Δ%, lezárt fuvar, cég-átlag fogyasztás, kintlévőség vagy anomáliák — jog-alapú), insight-sáv (getStatsOverview.alerts + service forecast sürgős + AP-öregítés 60+ nap → top 3 fejlemény kattintható link a megfelelő tabhoz), grafikon (havi bevétel + költség + eredmény ha van `eur_ron_rate`), top 5 ügyfél + top 5 útvonal, teendő-lista (severity szín: danger/warn/info).
2. **`public/stats-v2/shell.css`** — új PR #2 blokk: `.sv2-kpi-grid`/`.sv2-kpi` (bal-oldali akcens-csík, hover-emelés, spark), `.sv2-insight`/`.sv2-insight-ok`, `.sv2-grid-2col` (900px alatt 1 oszlop), `.sv2-todos`/`.sv2-todo-{danger,warn,info}`, `.sv2-rank`, `.sv2-chart-wrap`. Világos + sötét téma.
3. **`public/admin.html`** + **`public/manager.html`** — új `pages/overview.js?v=20260805b` include; cache-bust `shell.css?v=20260805b`.
4. **`public/i18n.js`** — 30 új `sv2.ov.*` kulcs (RO-alap + HU).

### Biztonság / adatszivárgás
Nincs új szerver-út — a meglévő handlerek `_isAdminOrManager` kapui + `_canSeeFinance` pénzügy-védelme érvényben van; a Sofer a `stats-v2` fület egyáltalán nem éri el (menü-elrejtés + `statsV2Init` kapu).

### Tesztek
- **875 Jest zöld** (a PR #1 tesztjei benn, PR #2 tisztán frontend — külön unit-teszt nincs; a lap élő adatokon rendereleődik). Nincs regresszió; require-sweep 130 modul 0 hiba.

Cache-bust: `stats-v2/pages/overview.js` + `shell.css` `?v=20260805b`.

---

## 2026-08-05 — Statisztika 2.0 (PR #1): közös váz + globális szűrő + mentett nézetek + KPI cél-értékek

### Miért
A jelenlegi 7-9 füles / 23-handleres Statisztika oldal átláthatatlan: minden fülnek külön szűrője van, nincs mentett nézet, nincs cél-érték, nincs egységes összehasonlítás („vs. előző időszak"). A teljes újraépítés első lépése egy közös v2 váz — a régi fülek érintetlenek, párhuzamosan futnak, amíg az új fő tabok (Áttekintés/Pénzügy/Flotta/Emberek/Operáció) fel nem épülnek a következő PR-ekben.

### Változások
1. **`db/stats-v2-init.sql`** (ÚJ, idempotens) — 3 tábla: `stats_views` (mentett nézet: config JSONB, is_shared), `stats_goals` (KPI cél-értékek per metric_key + period, `UNIQUE (company_id, metric_key, period)`), `stats_report_schedules` (időzített PDF-riport a PR #10-hez, most még üres).
2. **`handlers/statsV2.js`** (ÚJ, `routes/execute.js`-be regisztrálva) — 7 handler: `statsV2Init` (kezdeti csomag: szerep, pénzügy-jog, tab-lista, cél-értékek), `statsView{List,Save,Delete}`, `statsGoal{List,Set,Delete}`. Multi-tenant: minden lekérdezés `company_id`-szűrt, paraméteres SQL, audit. Saját nézet szerkeszthető; megosztottat csak a létrehozó vagy Admin írhat. Cél-értéket csak Admin állíthat. Config-korlát 32 KB, `metric_key`/`period` fehérlista.
3. **`public/stats-v2/shell.js`** (ÚJ, ~280 sor) — a v2 KÖZÖS váz: fent ragadó szűrő-sáv (időszak-preset ma/hét/hó/előző/negyedév/12h/év/egyedi + összehasonlítás vs. előző időszak / vs. előző év), fő tab-sor (Áttekintés/Pénzügy/Flotta/Emberek/Operáció), mentett nézetek dropdown (betöltés/mentés/törlés). Publikus API `VS_STATS_V2.registerTab(key, {label, render, onFilter?})` — a következő PR-ek ezen keresztül regisztrálják a tab-tartalmakat. Az egyes tab-tartalmak placeholderrel jelzik, hogy a következő körben érkeznek.
4. **`public/stats-v2/shell.css`** (ÚJ) — v2-specifikus stílusok (`[data-pane="stats-v2"]`-re szűkített), világos + sötét téma, mobil-adaptív, sticky topbar, saved-views dropdown.
5. **`public/admin.html`** + **`public/manager.html`** — új sidebar-tétel „📊 Statisztika 2.0" (`data-tab="stats-v2"`) a régi Statisztika főmenü tetejére; új `stats-v2` pane + CSS/JS include. **`admin.js`** + **`manager.js`** `loadTab` — stats-v2 → `VS_STATS_V2.load()`.
6. **`public/feature-catalog.js`** — új `stats-v2` kulcs (a régi `stats-*` kulcsok érintetlenek → a cég átmenetileg mindkettőt láthatja).
7. **`public/i18n.js`** — 32 új `sv2.*` + `nav.statsV2` kulcs (RO-alap + HU).
8. **Teszt** — `tests/unit/statsV2.test.js` (ÚJ, 23 eset): szerep-kapuk (Sofer tiltva, Manager pénzügy-jog nélkül), tenant-izoláció (más cég sora nem elérhető), tulajdon-védelem (más user nézetét Manager nem írhatja, Admin igen), cross-tenant védelem, cél-értékek fehérlistája + upsert. **898 Jest zöld** (875 → 898); require-sweep 130 modul 0 hiba.

Cache-bust: `stats-v2/shell.js`+`shell.css` `?v=20260805a`.

---

## 2026-08-04 — Fuvar több felrakó/lerakó pont (multi-drop) + menetlevél-láthatóság bug-fix

### Miért
Két hiány egyszerre:
1. **Bug**: ha egy fuvar `In Curs` állapotban került menetlevélbe (csak a felrakási pontja), pénteken beküldve, hétfőn lerakódott → `Finalizat`, a sofőr csak pénteken foglalkozik a menetlevéllel, de a fuvar addigra **eltűnt a menetlevél-pickerből** (mert már ≥1 menetlevélen szerepelt). A záró lerakási pontot már nem lehetett rögzíteni. Adatvesztés.
2. **Új funkció**: eddig egy fuvar CSAK 1 felrakási + 1 lerakási címet tárolt (`orders.loc_incarcare` / `loc_descarcare`). A valóságban gyakori az 1 felrakás → N (2-5-10) lerakási pontos fuvar; ehhez kézzel több fuvart kellett kiírni, ami statisztikailag/számlázásban rossz.

### Változások

1. **`db/order-stops.sql`** (ÚJ, idempotens) — `order_stops` tábla (kind = 'pickup'|'delivery', stop_index, loc, firma, data, ref, arrived_at, done_at, waybilled_at). A régi `orders.loc_incarcare/loc_descarcare/data_*/firma_*/sosit_*_at/incarcat_at/descarcat_at` mezők visszamenőleges kompatibilitás miatt MEGMARADNAK, származékként; egy `AFTER INSERT/UPDATE/DELETE ON order_stops` trigger tartja szinkronban őket (első pickup / utolsó delivery mint mirror; a `descarcat_at` csak akkor NOT NULL, ha ÖSSZES delivery done). Backfill: minden meglévő fuvarhoz 1 pickup#0 + 1 delivery#0 a régi top-mezőkből, időbélyegekkel; és a meglévő menetlevelek `puncte`-jából `waybilled_at` visszatöltés (orderId+role → kind).

2. **`lib/orderStops.js`** (ÚJ) — közös helper: `normalizeStops(o)` (pickups[]/deliveries[]/stops[] vagy top-fields fallback), `replaceStopsForOrder(db,orderId,cid,norm)` (törlés + upsert, az arrived_at/done_at/waybilled_at megőrzésével azonos kind+stop_index-en), `syncSingleStopFromTopFields(...)` (a régi kliens top-mező szerkesztésekor a pickup#0/delivery#0 stopot frissíti). Multi-tenant + input-validáció (255 char, 20 sor/kind).

3. **`handlers/orders.js`** — `comCreate`, `bulkCreateOrders`, `comUpdate`: elfogadják a `pickups[]`/`deliveries[]`/`stops[]` payloadot; ha nincs, top-szintű mezőkből legacy 1+1 stop. `comUpdate` „csak stops-módosítás" is érvényes szerkesztés. `getOrderById` visszaadja a `stops` tömböt. `comList` és `getMySoferOrders` LATERAL JOIN-nal `stops_json`, `stop_count`, `pickup_count`, `delivery_count`, `wb_open_pickup`, `wb_open_delivery` mezőket ad.

4. **Bug-fix — `getMySoferOrders` `waybill_visible`** (a fő kérés): a fuvar addig marad a menetlevél-pickerben, AMÍG VAN OLYAN STOP-JA, AMI NEM WAYBILLED (`waybilled_at IS NULL`). A régi „≥1 menetlevél → azonnal eltűnik" viselkedés eltűnt. Amikor MINDEN stop waybilled → azonnal eltűnik (nincs türelmi idő). Fallback: ha nincs egyetlen stop sem (nem-migrált sor), a régi szabály. Új `waybill_phase`: 'loading' amíg pickup-stop kell, 'unloading' amíg delivery-stop kell, 'complete' ha minden waybilled.

5. **`routes/ordersRest.js`** — új `POST /api/orders/:id/stop-event` `{stopId,event:'arrive'|'done'}`: ownership + tenant védett per-stop léptetés; első pickup arrive-nál `Disponibil/Alocat/Extern → In Curs`; ÖSSZES delivery done után `→ Finalizat`. A régi `POST /api/orders/:id/driver-milestone` MEGMARAD (visszafelé kompat): ha van legalább 1 order_stops sor, automatikusan a per-stop útra vált (szerver dönti el a következő nyitott stopot); ha nincs (nem-migrált/mock), a régi 4-fix-oszlopos ág fut.

6. **Sofőr-kártya UI** (`public/sofer.js` `renderFuvarCard`): a fuvar-kártya kinyíló része a `o.stops` alapján listázza az ÖSSZES pickup/delivery pontot (státusz-badge-dzsel: ✅ done / 📍 arrived / ○ todo). Az „állomás-gomb" az új `driverStopAction(orderId)`-t hívja: ha 1 opció van, mint eddig (confirm → POST /stop-event); ha több (több nyitott delivery), új `sofChoice()` előugró választó modal (nagy gombok függőlegesen — vezetés után is nyomható). A régi `driverMilestone` fallback nem-migrált fuvaroknál. A `getMySoferOrders` válasz `_soferOrdersCache`-ben tárolva.

7. **`public/sofer.html`** — új `#sofChoiceModal` (stop-választó, több nyitott delivery-nél). Cache-bust `?v=20260730multi` (sofer.html/js/css/i18n).

8. **`public/sofer.css`** — új `.fd-stop-block` (stop-kártya a kinyíló részben), `.fd-stop-done/arrived/todo` státusz-badge-ek. A `#sofChoiceModal` gombjai teljes szélességben, egymás alatt.

9. **Admin/manager fuvar-kiíró és -szerkesztő UI** (`public/admin.html`, `manager.html`, `console-shared.js`): új „TÖBB FELRAKÁSI / LERAKÁSI PONT (opcionális)" blokk mind a kiíró (`#oExtraStopsBox`/`#oExtraStopsList`), mind a szerkesztő (`#oeExtraStopsList`) modálban. Új `addExtraStopRow(kind, listId, seed)`, `_collectExtraStops(listId)`, `populateExtraStopsFromOrder(order, listId)` a `console-shared.js`-ben. Az első pickup / delivery a top-szintű mezőkben marad (visszafelé kompat); az extra sorok generálják a további `pickups[]`/`deliveries[]` elemeket. `createOrder` és `saveOrderEdit` küldi a payload-ba.

10. **AI kiolvasás** (`services/order-ai/gemini.js`): a `FIELDS` bővítve `pickups`/`deliveries` tömbökre + a prompt tanítja: „DACĂ SUNT MAI MULTE PUNCTE de încărcare / descărcare (ex. 1 încărcare + 5 descărcări), completează pickups[] și deliveries[] cu obiecte { loc, firma, data }". `handlers/orderScan.js` `sanitize` fehérlistázza a stopokat (255 char, 20 sor limit, csak loc/firma/data mező). `routes/inbound-orders.js` `/approve` a `ex.pickups`/`ex.deliveries`-t átadja az `orderStops.replaceStopsForOrder`-nek (best-effort, a fuvar mentése akkor is fut ha a stops elhasal).

11. **Menetlevél** (`public/sofer.js` + `routes/soferApi.js`): a puncte-sorok mostantól `data-stop-id` attribútumot is kapnak; a `_collectPuncte` visszaadja `stopId`-vel. Új közös `_buildWaybillPuncteForOrder(o)` — a `waybilled_at IS NULL` stopokat listázza (multi-stop-aware). A `/api/fuvarlevel-save` szerver: minden `puncte[i]`-re, ha van `stopId` (ownership-védett), az `order_stops` konkrét sorát jelöli done_at + waybilled_at-tel; ha nincs, az első még-nem-waybilled kind-ű stopra esik (fallback: legacy `orders.*_at` beírás nem-migrált sorra). A trigger frissíti a mirror mezőket; az auto-Finalizat léptetés csak akkor, ha az `orders.descarcat_at IS NOT NULL` (ÖSSZES delivery done a trigger által számolva).

12. **i18n** — új kulcsok: `sof.ms.confirmStop`, `sof.ms.nextStep`, `sof.ms.chooseStop(Msg)`, `sof.ms.allDone`, `sof.det.pickup/delivery/stops`, `form.extraStopsHead`, `form.addPickup/addDelivery`, `form.pickupExtra/deliveryExtra`, `form.locPh` (RO-alap + HU).

13. **Tesztek** — új: `tests/unit/orderStops.test.js` (7 eset: normalizeStops + replaceStopsForOrder mock DB), `tests/unit/get-my-sofer-orders-stops.test.js` (3 eset: SQL a stops LATERAL JOIN-nal + wb_open_* mezők + DB-hiba). Frissítve: `tests/integration/sofer-routes.test.js` (a legacy driver-milestone teszteknél extra `order_stops` üres SELECT mock), `tests/integration/orders-handover.test.js` (`getOrderById` új `stops` mező), `tests/unit/orderScan.test.js` (fehérlista + `pickups`/`deliveries` kulcsok). **851 Jest zöld** (843 → 851).

### Példa a bug-fix működésére (Peto-eset)
- Péntek 18:00: sofőr menetlevél-picker: fuvar #123 megjelenik `waybill_phase=loading`; sofőr felrakási pontot rakja fel, beküldi menetlevél → `waybilled_at` a pickup#0-ra. `wb_open_pickup=0`, `wb_open_delivery=1` → `waybill_visible=true`.
- Hétfő reggel: sofőr a lerakóhoz ér, koppint az állomás-gombra → delivery#0 done_at. Trigger frissíti `orders.descarcat_at`-ot → státusz `Finalizat`.
- Péntek 20:00 (következő menetlevél): a fuvar #123 MÉG MINDIG látszik a menetlevél-pickerben (`waybill_phase=unloading`, `wb_open_delivery=1`), a sofőr felrakja a lerakási pontot, beküldi. Ekkor `wb_open_delivery=0` → `waybill_visible=false` → azonnal eltűnik.



### Miért
A sofőr a menetlevél lezárásakor eddig kézzel írta be a záró km-óra állást és a záró üzemanyag-szintet — a vontatón álló műszerről leolvasva, gyakran memóriából. Fárasztó és hibaforrás (elgépelt km → hamis fogyasztás → sofőr-figyelmeztetés). A CargoTrack GPS eddig is szolgáltatta mind a két értéket (`mileage` + `fuel_level`) — ezt egy gombra le lehet kérni. A tartály-szintnél viszont a GPS gyakran eltér a valóstól (érzékelő-kalibráció, tartály-forma), ezért az admin jármű-adatlapon +/- literes korrekció adható, amit a szerver AUTOMATIKUSAN alkalmaz mielőtt a sofőr látja.

### Változások

1. **`db/vehicle-fuel-correction.sql`** (ÚJ, idempotens): `vehicles.fuel_correction_l NUMERIC(6,1)` — a GPS-mért tartály-szint és a valós tartály-szint közti fix eltérés (liter, +/-, NULL = nincs korrekció, csak Vontatóra értelmezett). NEM a L/100km fogyasztás — az továbbra is a `fuel_per_100km` mezőben.
2. **`lib/vehiclePositions.js`** — új exportált `getReadingsForPlate(cid, plate)`: cégen belül a rendszám-normalizált CargoTrack-lekérés (mileage + fuel_level + datetime). NEM cache-elt (a `getPositions` térkép-cache érintetlen). Multi-tenant szűrés, best-effort (nincs GPS/nincs kulcs → `available:false`).
3. **`handlers/orders.js`** — új `getCurrentGpsReadings(plate)` RPC:
   - Kapu: **Sofer|Admin|Manager**.
   - **Sofőr EXTRA szigor:** csak akkor kap választ, ha a jármű `assigned_driver_email` a bejelentkezett sofőrre mutat → más sofőr autójának GPS-adata NEM elérhető.
   - A `fuel_level` a jármű `fuel_correction_l` offsetjével **KORRIGÁLVA** megy vissza (a nyers GPS-érték SOSEM kerül a kliensbe). Negatív display 0-ra vág.
   - Példa: GPS 500 L + korrekció −20 L = a sofőr 480 L-t lát.
4. **`handlers/fleet.js` `vehicleUpdate`** — új `fuel_correction_l` mező fogadva a jármű-adatlap mentésekor. `vehicleList` (SELECT *) automatikusan visszaadja.
5. **Admin/Manager jármű-modal** (`admin.html` + `manager.html`) — új „GPS tartály-szint korrekció (L)" mező a Fogyasztás (L/100km) MELLETT, egyértelmű hint-szöveggel (NEM a fogyasztás; a sofőr menetlevél „⛽ GPS" gombjához alkalmazzuk); `console-shared.js` `editVehicle` betölti, `saveVehicle` küldi.
6. **Sofőr menetlevél** (`public/sofer.html`) — új **📍 GPS** gomb a záró km (`fKmSf`) mellett + új **⛽ GPS** gomb a záró üzemanyag (`fCantSf`) mellett; közös `.gps-input-row` + `.gps-fetch-btn` CSS (zöld gradiens, kompakt, ujjbarát, disabled állapot).
7. **Sofőr JS** (`public/sofer.js`) — új `fetchGpsEndKm()` / `fetchGpsEndFuel()`:
   - Rendszám a `#fCamion` mezőből vagy a `_myAssignedVehicle` cache-ből.
   - Közös `_sofGpsFetch(btnId, onOk)` helper: gomb-zár + spinner + `getCurrentGpsReadings` RPC + toast.
   - Sikerre a mezőt **FELÜLÍRJA** (ez EXPLICIT sofőr-akció, nem csendes prefill), kilövi az `input` eventet (a `#kmFuelCheck` élő ellenőrzés + `draftSave` újrafut).
8. **i18n** (`public/i18n.js`) — 11 új kulcs (RO-alap + HU): `vm.fuelCorr` + `vm.fuelCorrHint` (jármű-modal); `sof.gpsGetKmHint` / `sof.gpsGetFuelHint` (tooltip), `sof.gpsNoPlate` / `sof.gpsNoData` / `sof.gpsNoKm` / `sof.gpsNoFuel` / `sof.gpsError` (hiba-toastok), `sof.gpsKmFetched` / `sof.gpsFuelFetched` (`{val}` placeholder — sikeres toast).
9. **Teszt** (`tests/integration/sofer-handlers.test.js`) — új `getCurrentGpsReadings` describe blokk 13 eset: szerep-kapu (Konyvelo tiltva, bejelentkezés nélkül tiltva), üres rendszám → available:false, jármű nem található, MÁS sofőrhöz kiosztott jármű (nincs GPS-hívás!), sofőr saját járműve korrekció nélkül, negatív korrekció (−20 → 480), pozitív korrekció (+15 → 315), nagyon nagy negatív → 0-ra vág, Admin/Manager nincs assigned-check, csak mileage van (fuel_level:null), GPS nem elérhető, rendszám-normalizálás („b 1-2-3 vlr" → „B123VLR"), DB-hiba (nincs stack-szivárgás).
10. **Cache-bust** `?v=20260730gps` (sofer.html/js/css, admin.html/manager.html i18n + console-shared).

### Kompatibilitás
- Nincs törésváltozás. Ha nincs `fuel_correction_l` megadva, a nyers GPS-érték megy a sofőrhöz (mint eddig lenne, ha lenne ilyen gomb).
- Ha a jármű nincs CargoTrack-hoz párosítva / nincs `gps-integracio` flag → a gomb kilövi a hiba-toastot („Nincs friss GPS-adat…"), a sofőr kézzel folytathatja.
- A `fuel_per_100km` (fogyasztás) mező ÉS a korábbi `getLastVehicleReadings` (kezdő km + kezdő üzemanyag prefill előző menetlevélből) VÁLTOZATLAN.

### PR & Teszt
- Branch: `claude/sofor-gps-fuel-buttons-ibwcix`
- **840 Jest zöld** (45 skipped valós-DB), require-sweep 82 modul 0 hiba.

---

## 2026-07-29 — Fuvar-menetlevél életciklus: kötelező elhelyezés + azonnali eltűnés + dátum a pickerben

### Miért
A sofőr oldalon a Finalizat fuvarok a menetlevélbe helyezés után türelmi ideig (3 nap / 15 perc) látszottak a picker-ben — ez zavaró volt és felesleges. Emellett a fuvar-picker modal CMD-azonosítót mutatott, ami a sofőrnek semmitmondó; a felrakási/lerakási dátum informatívabb.

### Változások

1. **`handlers/orders.js` `getMySoferOrders`** — `waybill_visible` egyszerűsítve:
   - **Finalizat + 0 menetlevél = `true`** — KÖTELEZŐEN rá kell tenni menetlevélre (nem kerülheti el).
   - **Finalizat + ≥1 menetlevél = `false`** — AZONNAL eltűnik (nincs 3 napos / 15 perces türelmi idő).
   - **Aktív státuszok** (Alocat/In Curs/Parkolt/Raktarban) = `true` (változatlan).
   - `waybill_phase` egyszerűsítve: `loading` (aktív) / `unloading` (Finalizat, menetlevél nélkül) / `complete`.
   - `dash_visible` érintetlen (csak Alocat/In Curs = true).

2. **`public/sofer.js` `_openOrderPicker`** — a fuvar-kártyán a `#CMD-XXXXXXXXX` helyett a **felrakási → lerakási dátum** jelenik meg (`📅 2026-07-28 → 2026-07-30`), `data_incarcare`/`data_descarcare`-ból.

### Tesztek
859 Jest zöld (7 skipped valós-DB). Nincs regresszió.

---

## 2026-07-29 — Menetlevél: a „✏️ Fuvarok kezelése" gomb kitűnő, tömör kék lett (PR #305)

### Miért
A menetlevél 2. lépésén a „✏️ Fuvarok kezelése (hozzáadás/eltávolítás)" szaggatott keretes, átlátszó „szellem-gomb" volt (`background:transparent`, 1px dashed) — a világos lapon alig látszott, pedig ez nyitja a fuvar-pickert, és a lezárási védőháló (`_validateNoLeftoverOrders`) is ide küldi vissza a sofőrt.

### Mi változott
1. **`public/sofer.html`** — a beégetett inline stílus lekerült a gombról, helyette `class="submit-btn wb-manage"`. (Az `onclick`/`data-i18n` változatlan.)
2. **`public/sofer.css`** — új `.submit-btn.wb-manage`: tömör, a beküldő gombbal AZONOS családú, de **sötétebb/hidegebb kék** (`#0ea5e9 → #0369a1`, 1.5px `#075985` keret, kék glow). Így egyértelműen gomb és kitűnik, de nem versenyez a fő művelettel (a „📄 Menetlevél létrehozása" / „📤 Véglegesítés" marad a kék-indigó gradiens).
3. Cache-bust `?v=20260729ui` → `?v=20260729wbm`.

**Szerver-oldal, DB és minden JS-logika érintetlen** — tisztán megjelenés. **871 Jest zöld** (45 skipped valós-DB), headless Chromium (393 px) vizuális ellenőrzéssel.

---

## 2026-07-29 — Sofőr-felület: saját megerősítő modal + kontraszt-kör + fázis-vezérelt fel-/lerakás (PR #304)

### Miért
Három kérés egy körben: (1) a megerősítés a natív `confirm()` helyett a felület saját stílusában; (2) a teljes sofőr-felület legyen kontrasztos — a gombok tűnjenek ki, a menetlevél legyen egyértelmű, és ami lenyílik, azon legyen látható lenyíló-ikon; (3) a kiosztott fuvar kártyáján felrakodás előtt CSAK a felrakó látszódjon (a lerakó külön lenyitható), felrakodás után forduljon — és a megbízó cég neve ne jelenjen meg.

### Mi változott
1. **Saját megerősítő modal** (`#sofConfirmModal` + `sofConfirm(opts, onOk)` / `sofConfirmOk()` / `sofConfirmCancel()`): ikon + cím + magyarázat + két, egymástól jól elkülönülő gomb (semleges „Mégse" · hangsúlyos, `tone` szerint színezett igen). Az állomás-léptetés (`driverMilestone`) és a határátlépés (`sendBorderCross`) ezt használja; a tényleges művelet a `_driverMilestoneGo` / `_sendBorderCrossGo` ágon fut, tehát az „igen" nélkül SEMMI nem megy ki (a határátlépésnél GPS-lekérés sem). Ha a modal hiányozna a DOM-ból (beragadt régi HTML), a `sofConfirm` a natív `confirm()`-ra esik vissza — némán sosem hajtjuk végre a műveletet.
2. **Kontraszt-kör** (`public/sofer.css`, additív blokk a fájl VÉGÉN, könnyen visszavonható): erősebb tokenek (`--sof-border` #e2e8f0 → #cbd5e1, `--sof-muted` #64748b → #475569); a másodlagos gombok fehér helyett halvány-tinta kitöltést + 1.5px markáns keretet + sötét feliratot kaptak (`.sh-btn`, `.fd-copy`, `.add-row-btn`, `.back-btn`), az „⛔ Áru leadása" borostyán lett (a halvány lila felirat fehér alapon gyakorlatilag eltűnt); űrlap-címkék sötétebbek/vastagabbak, mezők 1.5px kerettel + erősebb fókusz-gyűrűvel; szekció-fejlécek sötét felirat + bal oldali gradiens akcent-csík; státusz-pirulák telített háttérrel.
3. **Egységes lenyíló-ikon**: minden összecsukható elem (fuvar-kártya fej, menetlevél-szekciók, fel-/lerakás blokk) kerek, keretes chevron-jelzőt kapott — **csukva ▸, nyitva ▾** (eddig a kártyafej ▾/▴-t használt, a szekciók ▸/▾-t).
4. **Fázis-vezérelt fuvar-kártya** (`renderFuvarCard`): a fel- és lerakás külön összecsukható blokk (`fdPhaseSec` + `toggleFuvarSec(id, kind)`). Amíg nincs `incarcat_at`, a **felrakás** van nyitva és elöl, a lerakó egy koppintással lenyitható; felrakodás után a **lerakás** kerül előre nyitva, a felrakó marad lenyithatóként. A csukott fejlécen ott a helyszín-összegzés, hogy egy pillantásból látszódjon.
5. **A megbízó cég neve (`orders.client`) sehol nem jelenik meg a sofőrnek** — sem a kártyán (meta-sor + korábbi `fd-firma`), sem a fuvar-pickerben, sem a menetlevél kiválasztott-fuvarok összegzőjében (helyette a fuvar-szám ill. a felrakó → lerakó útvonal azonosít). A **felrakó/lerakó cég** (`firma_incarcare` / `firma_descarcare`) továbbra is látszik — az a sofőr munkája.
6. **i18n**: a `sof.ms.confirmAsk` / `sof.crossConfirmAsk` egysoros kulcsok cím + magyarázat párra bomlottak (`sof.ms.confirmTitle`/`Msg`, `sof.crossConfirmTitle`/`Msg`), + `sof.cfm.yes`. Cache-bust `?v=20260729ui` (`i18n.js`, `sofer.js`, `sofer.css`).

### Nem érintett
Szerver-oldal és DB változatlan. A `getMySoferOrders` már eddig is visszaadta a 4 állomás-időbélyeget, ezért a fázis-váltás új lekérdezés nélkül működik.

### Teszt
`tests/integration/sofer-client-flow.test.js` — a 7 régi `confirm()`-alapú eset átírva a modalra, +5 új: a hívás önmagában nem küld (modal nyílik) · Mégse → semmi · Igen → POST · a modal címe a soron következő állomást / az irányt nevezi meg · fallback-ág; továbbá a `renderFuvarCard` fázis-logikája (nyitott/csukott blokk + sorrend), a megbízó-név hiánya és a `toggleFuvarSec` ikon-váltása. **866 → 871 Jest zöld** (45 skipped valós-DB). Vizuális ellenőrzés headless Chromiummal (393 px), a VALÓDI `renderFuvarCard`-kimenettel és a valódi `sofer.css`-szel.

---

## 2026-07-29 — Sofőr: a határátlépés BE/KI gomb is megerősítést kér (PR #303)

### Miért
Ugyanaz a minta, mint az állomás-gomboknál (PR #302), a második egykoppintásos, visszavonhatatlan műveletre. A `🇷🇴 ROMÁNIA BE` / `KI` gomb eddig azonnal rögzítette az átlépést a jelenlegi idővel + GPS-pozícióval. A sofőr a saját felületéről **nem tudja törölni** a rossz sort, és a menetlevél **diurnáját KÖZVETLENÜL ebből számoljuk** (`lib/tripCrossings.js` → `calculateDiurna` 12:00-szabály) — egy félrenyomott BE/KI a napidíjat (extern/intern napok) rontja el, ami pénzben mérhető hiba.

### Mi változott
1. **`public/sofer.js` `sendBorderCross(tip, tara)`** — a rögzítés (és a GPS-lekérés) ELŐTT `confirm()`. A kérdés az **irányt** nevezi meg (`sof.crossIn` / `sof.crossOut`), és jelzi, hogy most rögzül az idő + GPS-pozíció, ebből számoljuk a diurnát, és nem vonható vissza. Mégse → **még GPS-t sem kér** (nincs felesleges pozíció-lekérés).
2. **`public/i18n.js`** — új `sof.crossConfirmAsk` kulcs (RO-alap + HU), `{act}` placeholderrel. A szöveg szándékosan KÜLÖN az állomás-gombokétól (ott „az iroda értesítést kap", itt a diurna a tét).
3. **`public/sofer.html`** — cache-bust `?v=20260729msask` → `?v=20260729ask2` (`i18n.js` + `sofer.js`).

### Nem érintett
Szerver-oldal és DB változatlan (`routes/soferApi.js` `POST /api/border-cross` + a PR #300-as bemenet-szigorítás); a menetlevél „🚛 Határátlépés rögzítése" gombja továbbra is csak a rögzítő-képernyőre navigál (`goSec('border')`), maga nem ír.

### Teszt
+3 eset a `tests/integration/sofer-client-flow.test.js`-ben: `confirm=false` → **nincs** `/api/border-cross` hívás ÉS nincs `getCurrentPosition`; `confirm=true` → POST a helyes `tip`/`tara` payloaddal; a kérdés külön nevezi meg a BE-t és a KI-t. **863 → 866 Jest zöld** (45 skipped valós-DB).

---

## 2026-07-29 — Sofőr: az állomás-gomb (odaért / felrakodott / stb.) megerősítést kér (PR #302)

### Miért
A sofőr fuvar-kártyáján az állomás-léptető gomb (`➜ Megérkeztem a felrakóhoz` / `Felrakodtam` / `Megérkeztem a lerakóhoz` / `Leürítettem`) eddig **egyetlen koppintásra azonnal** rögzítette az időbélyeget és értesítette az irodát. Ez a napi 4× használt művelet, és a gomb a kártya **fejlécén** ül (`fuvar-head-action`) — épp azért, hogy vezetés után, kesztyűs kézzel ne kelljen előbb kinyitni a kártyát; ugyanez teszi könnyen félrenyomhatóvá. Az állomás **nem vonható vissza**: a szerver mindig a következő üres állomást tölti ki, az első `In Curs`-ra, az utolsó `Finalizat`-ra lépteti a fuvart.

### Mi változott
1. **`public/sofer.js` `driverMilestone(id, stepIdx)`** — a fetch ELŐTT `confirm()`. A kérdés a soron következő állomást nevezi meg („Biztos, hogy »Felrakodtam«?"), és jelzi, hogy az időpont most rögzül + az iroda értesítést kap + nem vonható vissza. A `stepIdx` CSAK a kérdés szövegéhez kell — a döntést továbbra is a **szerver** hozza (a `d.step`-ből jövő toast változatlan). Érvénytelen/hiányzó index (beragadt régi HTML) → általános kérdés, de **kérdez**; némán sosem küld.
2. **Mindkét hívó** (kinyíló rész `actionBtn` + fejléc-gomb `headActionBtn`) átadja a már kiszámolt `msNextIdx`-et.
3. **`public/i18n.js`** — új `sof.ms.confirmAsk` kulcs (RO-alap + HU), `{act}` placeholderrel (a `t(key, vars)` már támogatja).
4. **`public/sofer.html`** — cache-bust `?v=20260728pick` → `?v=20260729msask` (`i18n.js` + `sofer.js`), hogy a beragadt mobil-cache lecserélődjön.

### Nem érintett
Szerver-oldal és DB változatlan (`routes/ordersRest.js` `POST /api/orders/:id/driver-milestone`); az irodai idővonal (`public/entity-detail.js` saját `_MS_STEPS`, read-only) szintén.

### Teszt
+4 eset a `tests/integration/sofer-client-flow.test.js`-ben (a valódi `public/sofer.js` VM-mel, DOM-stubon): `confirm=false` → **nincs** `/driver-milestone` hívás; `confirm=true` → POST a helyes végpontra; a kérdés a soron következő állomást nevezi meg (`stepIdx=2` → `arriveUnload`); hiányzó/tartományon kívüli `stepIdx` → általános kérdés, de továbbra is kérdez. **859 → 863 Jest zöld** (45 skipped valós-DB).

---

## 2026-07-29 — Sofőr-funkciók teljes lefedettsége (+84 új teszt) + 2 XSS-fix a naplórenderben + border-cross bemenet-validáció

### Miért
Kérés: „csinálj teszteket minden sofőr-funkcióval, és javítsd a hibákat, mostantól élesbe hibamentesen". A #299/#300 kör után átvizsgáltam, mit tesztel már valami (getMySoferOrders, scanReceipt, handover-lánc, GDPR export, getFuvarlevelFieldSuggestions, getMySoferStats, tripCrossings stb.) és mit nem — a hiánylistát pótoltam, közben találtam két valódi hibát.

### Hozzáadott tesztek

**`tests/integration/sofer-handlers.test.js` (+37 eset):**
- `getMyAssignedVehicle` — szerep-kapu (csak Sofer), cég+email kisbetűs illesztés, DB-hiba kecses lezárás.
- `getLastVehicleReadings` — Sofer/Admin/Manager engedélyezett, rendszám normalizálása („B 123" → „B123"), újabb GPS-snapshot **felülír** menetlevél-értéket, régebbi NEM ír felül, snapshot-lekérdezés hibája nem buktatja el (best-effort).
- `previewTripDiurna` — bejelentkezés-kapu, hiányzó dátum → ready:false, sofőrnek **nem** látszik externDays/internDays (csak Admin/Managernek).
- `getBonScanSettings` / `setBonScanEnabled` / `deleteBonScanSample` — szerep-kapu, `SELF_ALLOWED_KEYS` fehérlista (ismeretlen kulcs → `ai-bon-scan`-re esik), samples-lekérdezés hibatűrése, idegen cég mintája nem törölhető (rowCount=0), az érvénytelen id (0/negatív/NaN/string) elutasítva.
- `getMyBonScanEnabled` — bejelentkezés-kapu, idegen szerep (Konyvelo) tiltva, GEMINI_API_KEY hiányában `hasKey:false`+`usable:false`.
- `getMyPrivacyNotice` — nincs notice → notice:null, friss ack → acknowledged:true, régi ack az újabb frissítéshez → acknowledged:false.
- `ackPrivacyNotice` — X-Forwarded-For első IP-je kerül be, company_id+user_id+kind='privacy_notice' a WHERE-ben.

**`tests/integration/sofer-routes.test.js` (+30 eset):**
- `POST /api/border-cross` — bejelentkezés-kapu, DB-hívás session-adatokkal (email/nume a szerverről), gps lat/lng parseFloat, hiányzó tip → 'Iesire' default.
- `POST /api/doc-upload` — orderId nélkül safeOrderId=null, **idegen cég fuvar-ID → NULL-ra vág** (nincs cross-tenant csatolás, ownership-check WHERE-je cégre szűrt), saját cég fuvar-ID megőrzve.
- `GET /api/doc-download/:id` — Sofer csak SAJÁT dokumentumot lát (WHERE tartalmazza az email-szűrőt), Admin/Manager cégen belül minden dokumentumot, data-URL PDF → inline, nyers base64 → attachment, üres storage_url → 404.
- `POST /api/orders/:id/driver-status` — nem-Sofer 403, érvénytelen státusz → nem hívja a DB-t, tulajdon-ellenőrzés WHERE-je (id + company_id + LOWER(email)), happy path (In Curs → UPDATE + push).
- `POST /api/orders/:id/driver-milestone` — nem-Sofer 403, idegen fuvar → tulajdon-ellenőrzés, Finalizat/Anulat/Parkolt/Raktarban → nem léptet, minden állomás kész → hibaüzenet, első állomás → status='In Curs', utolsó → status='Finalizat', köztes állomás NEM módosít státuszt, Extern státuszból a 2. állomásnál nem lép In Curs-ra.

**`tests/integration/sofer-client-flow.test.js` (+20 eset):**
Kliens-oldali `public/sofer.js` VM-alapú futtatása minimál DOM-stubbal:
- `fuvarCreate` fluxus (nincs draft / FOLYTAT / TÖRÖL / MÉGSE), `_opToggle` bejelöl/levesz, `opAccept` / `opCancel`.
- `_validateNoLeftoverOrders` — nincs indulási nap → engedi, indulás UTÁN elvégzett Finalizat → false + err-toast + picker újranyitása, INDULÁS ELŐTT elvégzett Finalizat kimaradása engedve, bepipálva engedi.
- IndexedDB képmegőrzés (#299 regresszió-védelem) — `_rcptImgPut/Get/Del` körforgás, `rcptQueueRemove` egyetlen ponton törli a képet, `_rcptImgPrune` MÁS sofőr képéhez nem nyúl, IndexedDB nélkül kecses leromlás.
- Offline outbox — `_outboxSendOne` a locPlecare/locSosire-t TÍPUS szerint tölti (nem első/utolsó), `outboxFlush` pending tétel sikeres → törlődik, offline állapotban nem próbálkozik.
- Per-sofőr storage kulcs: `vs_sofer_state:<email>` formátumban él.

### 2 valós XSS-javítás és 1 bemenet-szigorítás

**`public/sofer.js` `loadBorderLog`** — a `border_crossings.locatie` DB-ből jön (a sofőr saját beküldése), és eddig **escape nélkül** került `innerHTML`-be. Rosszindulatú `/api/border-cross` hívás (nem a kliensről, hanem közvetlen POST) tárolt XSS-t okozhatott a sofőr saját fuvarnaplójában. Javítás: `esc(l.locatie)`.

**`public/sofer.js` `renderPendingReceipts`** — a bon-scan kártya cím/hibaüzenet mezői (`f.loc`, `f.suma`, `f.valuta`, `it.error`) Gemini-válaszból/szerver-hibaüzenetből jönnek. A `_sanitize` fehérlistázza a hosszot, de HTML-t **nem** escape-el, viszont a `title` közvetlenül `innerHTML`-be került. Javítás: `esc(...)` mindenütt.

**`routes/soferApi.js` `POST /api/border-cross`** — a `tip` mezőt eddig szabadon fogadta (VARCHAR(20) → csendes megcsonkolás), a `gps_lat/lng`-t `parseFloat`-tal (`NaN`/`Infinity`/tartományon kívüli érték is a DB-be kerülhetett), és a `locatie` hossz-korlát sem volt. Szigorítás: `tip` fehérlista (`Intrare`/`Iesire`, egyébként `Iesire` default), `tara`→50 char, `locatie`→255 char, `gps_lat`/`gps_lng` `|n| ≤ 180 && Number.isFinite`, különben NULL.

### Teszt
**856 → 859 Jest zöld** (7 skipped valós-DB, változatlan baseline). +84 új teszt, +3 zöld a bemenet-validáció szigorítása után is (nincs regresszió). Napirend: CHANGELOG.md, CLAUDE.md, AUDIT.md (18. lépés — a két XSS-fix + border-cross bemenet-védelem).

---

## 2026-07-28 — Menetlevél: fuvar-picker (a fuvar-lista csak akkor jön elő, amikor kell) + mentett-piszkozat folytat/töröl dialog + kimaradt Finalizat blokkolja a lezárást

### Miért
A menetlevél 1. lépése eddig egy zsúfolt képernyő volt: minden kiosztott fuvar listája + „Menetlevél létrehozása" gomb + AI-scan + „mentett menetlevél folytatása" sáv. A sofőr rögtön szembesült a fuvar-listával, mielőtt eldöntötte volna, hogy egyáltalán ÚJ menetlevelet készít, vagy a mentettet folytatja. Emellett a mentett piszkozat kezelése is homályos volt: a „Menetlevél létrehozása" gomb bemutatta a fuvar-lista bepipálását, majd a step2-t nyitotta — mentett tartalom + új fuvar keveredett anélkül, hogy a sofőr választhatott volna. Végül a lezárás nem védte magát: ha egy fuvar a menetlevél indulása UTÁN lett elvégezve és kimaradt, a sofőr így véglegesítette az MT-YYYY-XXXX bizonylatot.

### Mi változott (`public/sofer.html`, `sofer.js`, `sofer.css`, `i18n.js`)
1. **Csak 3 dolog látszik a menetlevél kezdőképernyőjén:** „📄 Menetlevél létrehozása" gomb · „📷 Bon szkennelés (AI)" · a mentett-piszkozat folytatás sáv (ha van). A régi bepipálós fuvar-lista (`#soferOrderList`) `display:none`-nal maradt (a `loadSoferOrders` cache-e ugyanúgy tölt, csak nem rajzol).
2. **„Menetlevél létrehozása" → mentett piszkozat kezelése.** Ha van megkezdett menetlevél: dialog kérdez. **FOLYTAT** → `resumeDraft()` (rögtön step2), majd megnyílik a picker `continue` módban (a jelenlegi kijelölés pre-checked, add/remove). **TÖRÖL** → két külön koppintás (visszavonhatatlan → biztonsági megerősítés): a piszkozat és a kijelölés is ürül, majd a fresh folyamat indul. **MÉGSE** → semmi nem történik.
3. **Új fuvar-picker modal** (`#orderPickerModal`, `_openOrderPicker(mode, cb)`): a `_soferOrdersCache`-ből (waybill_visible=true) mutatja a fuvarokat, indulási dátum szerint rendezve. Phase-badge (📤 loading / 📥 unloading) és `⚠️ lezáráshoz kell` jelzés az indulás után elvégzett Finalizat sorokon. „→ Tovább" / „← Mégse" — Mégse a fresh úton visszatart step2-től.
4. **„✏️ Fuvarok kezelése" gomb a step2-ben** — a picker utólag is nyitható. A visszaadott új kijelölésre a `_applyPickerDiff(newIds)` illeszti a `puncte`-t: levett fuvar tag-elt sorai törlődnek, hozzáadott fuvar Incarcare/Descarcare sorai a Sosire ELÉ kerülnek (a fázis szerint egyet vagy kettőt), a meglévő sorok érintetlenek (a sofőr által beírt dátum/óra nem vész el).
5. **Lezárási védőháló** (`_validateNoLeftoverOrders`): `submitFuvarlevel` első lépéseként fut. Ha van olyan Finalizat fuvar a `_soferOrdersCache`-ben, aminek `finalized_at > Plecare-dátum` és nincs a menetlevélen, blokkolja a beküldést, err-toasttal figyelmeztet, és rögtön megnyitja a pickert (a sofőr bepipálja, majd újra ráüt a lezárásra). Az indulás előtti Finalizat kimaradása megengedett (történelmi).
6. **`_plecareStartDay()`** közös segéd (DOM Plecare sor → piszkozat → `_pendingPlecare`) — a lezárás-validáció és a picker `⚠️ lezáráshoz kell` badge is ebből dolgozik → konzisztens ítélet.
7. **13 új i18n kulcs** (RO-alap + HU), új CSS blokk a picker-modalra (világos kártya, ugyanaz a stílus, mint a többi mobil modal); cache-bust `?v=20260728pick`. Szerver-oldal és DB érintetlen (a `getMySoferOrders` amúgy is visszaadja a `finalized_at`-et, `waybill_phase`-t, `waybill_visible`-t).

### Teszt
**772 Jest zöld** (változatlan baseline) + DOM-shim harness a picker-fluxusra (18 eset): nincs draft → Plecare + picker + step2; VAN draft/FOLYTAT → resumeDraft + continue picker; VAN draft/TÖRÖL → draft+kijelölés ürül, fresh picker; MÉGSE → semmi nem történik; leftover-validátor kimaradt Finalizatra false + err-toast + picker újranyitása; bepipálva engedi; nincs indulási dátum → engedi.

---

## 2026-07-28 — Bon-scan: a lefotózott bon a kiolvasás elfogadásáig MEGMARAD (IndexedDB) + 15 mp-es holt idő megszüntetve

### Miért
Kérdés érkezett, hogy a sofőr által feltöltött képet canvas-szal átalakítjuk-e, vagy nyersen kezeljük. **Átalakítjuk** — mindkét feltöltési út canvas-on megy (bon-scan 1600px, dokumentum 2000px, JPEG q=0.85; PDF szándékosan nyers marad). A valódi hiány a kép **megőrzése** volt:

1. **A lefotózott bon elveszett, ha bármi közbejött.** A várólista `localStorage`-ba CSAK a 128px-es thumbnailt írta; a teljes kép kizárólag a `_scanReceiptTry` closure-jében élt. Ha az OS kilőtte a háttérben lévő appot, a sofőr elhagyta a képernyőt, vagy mind a 3 auto-retry elbukott, a fotó **véglegesen** eltűnt: a tétel `error`-ra váltott, ahol egyetlen gomb volt, a ✕. Újra kellett fotózni — csakhogy a `receiptScanFile` input `capture="environment"`-tel a kamerát nyitja, a kép sok készüléken **nem kerül be a galériába**, a papír bon pedig addigra gyakran már a kukában van.
2. **Minden bon-scan 15 másodpercet várt az ELSŐ kérés előtt.** A `_scanReceiptTry` `var wait = BACKOFFS[attempt] || 15000` sora: `BACKOFFS[0]` értéke `0`, ami **hamis**, így a `||` minden első próbánál 15 000-re váltott. A sofőr ennyit nézte a spinnert, mielőtt bármi elindult volna — ez érdemben hozzájárult a „nem működik a bon-scan" élményhez (a #287–#289 körök más gyökereket javítottak).

### Mi változott (`public/sofer.js`, `i18n.js`, `sofer.html`)
1. **Teljes kép az IndexedDB-be** (új `_rcptIdbOpen`/`_rcptImgPut`/`_rcptImgGet`/`_rcptImgDel`/`_rcptImgPrune`). **Miért nem localStorage:** egy 1600px-es JPEG base64-je 100–500 KB, a lista max 20 tétel → akár 10 MB, miközben a localStorage kvótája ~5 MB, és azon **osztozik a menetlevél-piszkozattal** — ez volt a #298-as adatvesztés gyökere. Az IndexedDB külön, nagyságrenddel nagyobb tárterület → a piszkozat sosem szorul ki.
2. **A kép a hálózati hívás ELŐTT mentődik** (`scanReceiptStart`), a tétel `hasImage` jelzőt kap. A kép törlése **egyetlen ponton**, a `rcptQueueRemove`-ban történik — amit az elfogadás (`rrAccept`) és az eldobás (`rrRemove`/`rrDiscard`) is hív → sem idő előtti törlés, sem visszamaradt szemét.
3. **Új `rrRetry(id)` + 🔄 gomb** az `error` tételen: a megőrzött képből indítja újra a kiolvasást, **újrafotózás nélkül**. A hibaüzenet mellett kiírjuk, hogy a fotó megvan.
4. **Induláskor magától folytatódik** a megszakadt feldolgozás (`rcptQueueMaint`): a 3 percnél régebben „processing" tétel, ha van képe, újraindul; ha nincs, marad az őszinte `error`. A karbantartás **az authMe UTÁNRA került** — a lista kulcsa per-sofőr (`_driverStoreKey`), így a `_meData` nélkül futó régi hívás a csupasz legacy kulcsról olvasott, azaz a sofőr tételeit meg sem látta.
5. **Backoff-fix:** `(attempt < BACKOFFS.length) ? BACKOFFS[attempt] : 15000` → az első próba tényleg azonnal indul (0s → 5s → 15s, a komment szerint).
6. **Takarítás** (`_rcptImgPrune`): a jelenlegi sofőr listájáról már lekerült képek + bármely sofőr 14 napnál régebbi képe. Közös telefonon a **másik sofőr képéhez nem nyúl** (`driver` mező). Ha az IndexedDB nem elérhető (privát mód, régi böngésző), minden a régi módon fut — csak a megőrzés marad el, semmi nem törik el.
7. **Review-modal:** ha a thumbnailt a localStorage kvóta-védelme eldobta, a megőrzött teljes képből pótoljuk (a sofőr lássa, melyik bont nézi át). 2 új i18n kulcs (`sof.rr.retry`, `sof.rr.photoKept`, RO-alap + HU), cache-bust `?v=20260728img`.

### Teszt
**772 Jest zöld** (változatlan baseline) + DOM-shim harness az IndexedDB-réteghez (16 eset): kép-megőrzés, a localStorage érintetlensége, újraindítás a tárolt képből, induláskori auto-folytatás, elfogadáskori törlés, kép nélküli tétel őszinte error-ja, közös telefon / másik sofőr izolációja, IndexedDB nélküli kecses leromlás, és a 15 mp-es holt idő hiánya (ez a harness mérte ki a backoff-hibát).

---

## 2026-07-28 — Sofőr UX-kör: km-validáció, állomás-gomb a kártyán, offline outbox, tartós piszkozat, összecsukható szekciók, helyszín-javaslatok

### Miért
A sofőr-oldal átvilágítása után a prioritás-lista tételei egy körben. A legsúlyosabb kettő valódi adatvesztés volt:

1. **A telefonos mentés „hosszabb idő után" elvesztette a beírt adatot.** Gyökér: a menetlevél auto-piszkozata `sessionStorage`-ban élt, ami a tab/PWA élettartamáig tart — amint az OS memória-nyomás miatt kilőtte a háttérben lévő appot (telefon-lock után tipikusan percek-órák), MINDEN beírt adat elveszett, és a sofőr elölről kezdhette. `localStorage`-ba csak az explicit „💾 Mentés a telefonra" gomb írt, amit a sofőr nem feltétlenül nyomott meg.
2. **A hibás km csendben 0-ra vágódott.** A szerver `Math.max(0, kmSf - kmInc)`-et számolt: egy elgépelt záró km (kisebb a kezdőnél) 0 km + 0 fogyasztás lett, figyelmeztetés nélkül — és a hibás menetlevél hivatalos bizonylattá vált (MT-YYYY-XXXX).

### Mit
1. **TARTÓS piszkozat** — az auto-mentés `sessionStorage` → **per-sofőr `localStorage`** (`vs_sofer_state:<email>`), ugyanaz a kulcs-séma, mint a mentett piszkozatoknál. Túléli az app-kilövést, az újraindítást és a kijelentkezést is (a `stateClear` mostantól a navigációs állapotot dobja, a piszkozatot megtartja). A `sessionStorage`-ba tükrözünk (privát mód / tele tár esetére), és egyszeri migrációval átvesszük a régi munkamenet-értéket. Új **„📄 Van egy megkezdett menetleveled"** folytatás-sáv a menetlevél 1. lépésén, ha a navigációs állapot elveszett volna.
2. **Kvóta-védelem** — a `_perDriverSetJson` eddig NÉMÁN elnyelte a mentés-hibát: tele localStorage-nál a sofőr azt hitte, mentett, pedig semmi nem íródott ki. Most teli tárnál előbb helyet csinál (bon-thumbnailek eldobása), újrapróbál, és ha még így sem megy, **szól** (`sof.storageFull`).
3. **Élő km/üzemanyag ellenőrzés** (`#kmFuelCheck`) — megtett km + becsült fogyasztás (L/100km) élőben, a mezők alatt. Negatív km → piros, **blokkoló** (a beküldés a Sosire-dialógus ELŐTT áll meg, hogy ne kelljen feleslegesen kitölteni az érkezést); >5000 km vagy a 20–38 L/100km sávon kívüli fogyasztás → narancs figyelmeztetés; „záró üzemanyag > kezdő + tankolt" → jelzés. Az AdBlue kimarad a fogyasztásból.
4. **Állomás-gomb az ÖSSZECSUKOTT fuvar-kártyán** — a napi 4× használt művelet („megérkeztem a felrakóhoz" stb.) eddig két koppintás volt (kártya kinyit + gomb). Most a fejlécben is ott a soron következő állomás gombja; `stopPropagation`, tehát nem nyitja ki a kártyát.
5. **Offline OUTBOX** — a menetlevélnek eddig nem volt auto-újraküldése (a bon-scannernek igen): offline beküldésnél az adat elmentődött, de a sofőrnek KELLETT emlékeznie, hogy visszatérjen. Most a küldésre váró piszkozat „⏳ Küldésre vár" jelzést kap, és a rendszer magától elküldi, amint van hálózat (`online` esemény / app előtérbe kerül / indulás).
6. **Dokumentum-feltöltés** — a fotó feltöltés ELŐTT lekicsinyítve (max 2000px, JPEG q=0.85; egy mai telefon-fotó nyersen 3–8 MB, base64-ben 4–11 MB → mobilneten lassú, gyakran elhasal, és a `documents.storage_url` base64-ként hízott); **több fájl egyszerre** (`multiple` — egy CMR gyakran 3–4 lap), soros feltöltés haladásjelzővel; a gomb feltöltés alatt **letiltva** (eddig a dupla-koppintás két sort hozott létre).
7. **AI bon-scan: a gomb nem tűnik el némán** — eddig `usable=false` esetén (nincs `GEMINI_API_KEY` / a cégnél kikapcsolva) a kártya egyszerűen eltűnt, a sofőr csak annyit látott, hogy „nem működik az AI". Most letiltva marad, és kiírja a KONKRÉT okot.
8. **Összecsukható szekciók** a menetlevél 2. lépésén (pontok / tankolás / kiadás) — a fejlécben a lényeg („3 · 418 L"), az üres szekció alapból csukva → rövidebb, átláthatóbb lap. A mezők a DOM-ban maradnak, tehát minden gyűjtő/validáció/húzás változatlan.
9. **Helyszín-javaslatok a sofőrnek** — a `getFuvarlevelFieldSuggestions` (eddig Admin/Manager-only) mostantól a sofőrnek is válaszol (ugyanaz a `company_id`-szűrt halmaz: saját cégen belül MÁR beírt értékek, nincs új kitettség). A helyszín/termék mezők natív `<datalist>`-tel kínálják a korábbi értékeket — a sofőr vezetés után, egy kézzel gépel.
10. **Beküldés-összegző** — a menetlevél MT-YYYY-XXXX sorszámot kap és nem vonható vissza, ezért véglegesítés előtt egy áttekintő modal (időszak, rendszám, km, fogyasztás, pontok/tankolások/kiadások/fuvarok száma).
11. **`loc_plecare`/`loc_sosire` + helyszín-kötelezőség** — a Plecare/Sosire soron a helyszín is kötelező (a modal bekérte, a kézzel felvett sor kikerülte). Beégetett magyar placeholderek → román alap (RO-alap szabály).

**772 teszt zöld** valódi Postgres 16-tal; minden tétel headless Chromiummal (393px), futó szerverrel élesben verifikálva — köztük a bejelentett hiba pontos szimulációja (tab megszüntetése = app-kilövés → a piszkozat visszaáll). Cache-bust `?v=20260728keep`.

## 2026-07-28 — Menetlevél: a Plecare/Sosire ÓRÁJA is kötelező (pontos diurna) + a piszkozat többé nem dobja el az órát/fuvar-tageket

### Miért
Az előző körben a határátlépés a főoldali GPS-gombokból számol, de a diurna-ablak két végpontja (Plecare/Sosire) **óra nélkül** is elmenthető volt — ilyenkor a rendszer **12:00-ra** esett vissza. Ez a lehető legrosszabb alapérték: a 12:00 pontosan az a határ, aminél a `calculateDiurna` az **indulás napját** (`depHour >= 12` → kihagyva) és az **érkezés napját** (`arrHour <= 12` → kihagyva) NEM számolja. Egy valós 06:45 → 20:00 út így 4 nap helyett 3 napot kapott — a sofőr **csendben elvesztett egy nap napidíjat**.

Ráadásul kiderült, hogy a modálban megadott óra amúgy sem élte túl az első billentyűleütést: a `draftSave()` (600 ms-os auto-piszkozat) csak `tip`/`loc`/`data`-t gyűjtött, miközben a `draftRestore()` `time`/`orderId`/`role` mezőket is várt. Az óra tehát **mindig** elveszett — és vele a fuvar-visszakötő tag-ek is, amiktől a beküldés az `orders.incarcat_at`/`descarcat_at`-ot frissíti (a PR #292/#293 funkciója némán elromlott piszkozat-visszatöltés után).

### Mit
1. **Óra:perc KÖTELEZŐ a Plecare/Sosire modálban** (`wbLocDialog`) — üres vagy érvénytelen (óra 0–23, perc 0–59) érték esetén hibaüzenet, a modal nyitva marad. Két új i18n kulcs (`sof.wb.timeRequired`, `sof.wb.timeInvalid`).
2. **Alapérték a MOSTANI idő** — a sofőr az indulás/érkezés pillanatában nyitja meg a párbeszédet, így jellemzően csak jóváhagyja. Átírható.
3. **Az óra láthatóvá és szerkeszthetővé vált a pont-soron** (`.punct-time`, `type="time"`, a dátum mellett). Eddig a modal lefutása után nem lehetett javítani, csak a sor törlésével — pont annál az adatnál, ami a napidíjat befolyásolja.
4. **KÖZÖS sor-gyűjtők** (`_collectPuncte` / `_collectAlim` / `_collectAch`) — a három korábbi, egymástól eltérő másolat (auto-piszkozat, telefonra mentés, beküldés) helyett EGY forrás. Ez javítja a fenti adatvesztést: a piszkozat mostantól a `time` + `orderId` + `role` mezőket is megőrzi. A beküldés továbbra is számmá alakítja az értékeket (`numeric` kapcsoló), a piszkozat a nyers stringet tartja (a félig beírt szám se vesszen el).
5. **Beküldés-validáció** — ha a sofőr utólag kiüríti a Plecare/Sosire sor dátum- vagy óra-mezőjét, a beküldés blokkol, a hibás sorra görget és fókuszál (`sof.wb.tripTimeMissing`).
6. **`loc_plecare` / `loc_sosire` TÍPUS szerint** (nem pozíció szerint) — a PR #295 óta a pont-sorok húzással átrendezhetők, így a Plecare/Sosire nem feltétlenül az első/utolsó sor; a régi `puncte[0]` / `puncte[last]` olvasás rossz helyszínt menthetett. Fallback a régi viselkedésre.
7. **`_syncTripTimesFromPuncte`** a sor `.punct-time` mezőjéből olvas (a `data-time` attribútum megszűnt — egyetlen igazságforrás). A 12:00 fallback már csak a régi, óra nélkül mentett piszkozatokra vonatkozik.
8. Cache-bust `?v=20260728hour`. **772 teszt zöld**; a kötelező óra, az érvénytelen-óra blokk, a soron látható óra, az auto-piszkozat óra-megőrzése és a beküldés-blokk headless Chromiummal (393px) élesben verifikálva.

## 2026-07-28 — Menetlevél: a határátlépés KIZÁRÓLAG a főoldali 2 gombból (GPS) — kézi bevitel megszűnt, a diurna ebből számol

### Miért
A határátlépés eddig **kétszer** volt bekérve, két egymásról nem tudó rendszerben: a sofőr a határon megnyomta a főoldali „🇷🇴 ROMÁNIA BE / KI" gombot (GPS-koordinátával, `border_crossings` tábla), majd a menetlevél kitöltésekor **ugyanazt az átlépést újra beírta kézzel** (`datetime-local` sorok → `fuvarlevelek.hataratok`). A napidíjat (diurna) a **kézi** bevitel határozta meg — a valós GPS-rögzítést a menetlevél soha nem olvasta be. Ez dupla munka volt, és a pénzt egy elgépelhető, utólag emlékezetből pótolt adat döntötte el.

### Mit
1. **Kézi bevitel TÖRÖLVE a menetlevélről** — `public/sofer.html`: a „🛂 Határátlépések" szekció + `#hatarContainer` + „➕ Átlépés hozzáadása" gomb eltávolítva. `public/sofer.js`: `addHatarRow()` és `collectHataratok()` törölve, minden hívási pontjukkal együtt (piszkozat-mentés/-visszaállítás, beküldés-payload, űrlap-reset). A kliens **nem küld** többé `hataratok` mezőt.
2. **Új közös segéd `lib/tripCrossings.js`** — `fetchTripCrossings(pool, email, indulasDt, erkezesDt)`. Az ablak a menetlevél **naptári napjait** fedi (indulás napjának 00:00 → érkezés napjának 23:59), mert a diurna naptári napokban számol és a sofőr a határon gyakran a menetlevélbe írt óra előtt/után koppint. Az `'Iesire'/'Intrare'` → `'OUT'/'IN'` fordítás itt, egy helyen. Multi-tenant: mindig a **bejelentkezett** sofőr e-mailjére szűr (a `border_crossings` e-mail-kulcsú, nincs company_id oszlopa).
3. **SEED — az ablak előtti utolsó átlépés is beleszámít.** A diurna-motor alapból „Romániában van" állapotból indul; ha a sofőr már az ELŐZŐ menetlevélen kilépett és még nem tért vissza, e nélkül tévesen INTERN napokat számolnánk. A seed a **számításba** bekerül, a menetlevél naplójába **nem** (ott csak az időszak tényleges átlépései látszanak).
4. **Szerver — `routes/soferApi.js` `/api/fuvarlevel-save`**: a klienstől érkező `hataratok` **szándékosan eldobva** (régi, gyorsítótárazott `sofer.js` még küldhetné); a `fuvarlevelek.hataratok`-ba a GPS-rögzítések kerülnek (`source:'gps'`, hely, irány, időbélyeg), a diurna pedig a **meglévő** `calculateDiurna(dep, arr, crossings)` 12:00-szabályával számol — a számítási logika NEM változott.
5. **Új handler `previewTripDiurna`** (`handlers/documents.js`) — a menetlevél-űrlap élő előnézete UGYANAZT a lekérdezést és UGYANAZT a `calculateDiurna` hívást használja, mint a mentés → az előnézet és a mentett érték **nem térhet el**. (A régi kliens-oldali becslés `Math.ceil(napok)+1` volt, ami eltért a szerver 12:00-szabályától.) **Szerep-függő válasz:** az EXTERN/INTERN napszám (pénzügyi adat) CSAK Admin/Manager-nek megy — a sofőr a napló + a napok számát látja, a diurna a felületén továbbra sem jelenik meg (mint a menetlevél-PDF-en sem).
6. **Új olvasható napló-doboz a menetlevélen** (`.diurna-box`, `sofer.css`) — időszak + átlépés-lista (irány-badge, időpont, GPS-helyszín) + magyarázat + nagy „🚛 Határátlépés rögzítése" gomb, ami a főoldali rögzítőre ugrik. Így a sofőr **beküldés előtt** látja, ha lemaradt egy átlépés, és még pótolhatja. Üres időszaknál narancs figyelmeztető állapot.
7. **Admin kézi menetlevél is egységes** (`fuvarlevelCreate`) — eddig üres átlépés-listával számolt (mindig INTERN); mostantól a kiválasztott sofőr GPS-átlépéseiből, és a naplót is eltárolja. A kézzel beírt diurna-napok felülbírálása változatlanul működik.
8. **6 új i18n kulcs** (`sof.dr.*`, RO-alap + HU); a beégetett magyar előnézet-szöveg (`'🕐 Út: … nap … határátlépés rögzítve'`) és a `placeholder="Dátum + óra"` megszűnt. Cache-bust `?v=20260728border`.
9. **Teszt** — új `tests/unit/tripCrossings.test.js` (10 eset: nap-alapú ablak, irány-fordítás, seed be/ki hatása a diurnára, e-mail-szűrés, szerep-függő válasz) + 2 új valódi-DB integrációs eset (`fuvarlevelek-db.test.js`: a kliens hamis `hataratok`-ja NEM használódik; belföldi út → 0 extern nap). A `tests/helpers/real-db.js` `truncateAll` kiegészítve a `border_crossings` táblával (nincs FK a companies-ra → a CASCADE nem vitte, átszivárgott a tesztek közt). **772 teszt zöld** valódi Postgres 16-tal.

## 2026-07-28 — Sofőr menetlevél: útvonal-pontok átrendezhetők (hosszan nyomva → húzás, beszúrás-jelző vonallal)

### Miért
A menetlevél útvonal-pontjai eddig abban a sorrendben álltak, ahogy létrejöttek (Plecare → a kiválasztott fuvarok fel-/lerakásai → Sosire). Ha a sofőr a valóságban más sorrendben járta be a pontokat (pl. két fuvar lerakása felcserélődött), csak úgy tudta javítani, hogy a mezőket egyesével átgépelte. Kérés: a pont **egyben** (típus + dátum + helység) legyen mozgatható, **telefonról főként hosszan nyomva tartva** — a kártya „ugorjon ki", és egy vonal előre jelezze, melyik két pont közé kerül.

### Mit
1. **`public/sofer.js` — új pointer-alapú átrendező** (`_punctDragInit` + `_punctPointerDown`/`Move`/`Up`/`Cancel`, `_punctDragActivate`/`Update`/`End`). Hosszan nyomva (**400 ms**) a sor „kiugrik" (kiemelt árnyék + `scale(1.03)`, `navigator.vibrate(30)` tapintható visszajelzés) és követi az ujjat; felengedésre a jelzett helyre kerül. Nem a natív HTML5 drag&drop (mobilon használhatatlan), hanem **Pointer Events** → érintés és egér ugyanazon az úton.
2. **Beszúrás-jelző vonal** (`.punct-drop-line`) — a konténerhez képest **abszolút** pozicionált, így a sorok NEM ugrálnak húzás közben; a cél-pozíció a többi sor függőleges felezőpontjához mérve dől el.
3. **Görgetés-barát**: a long-press LEJÁRTA ELŐTT >10px elmozdulás = görgetési szándék → nincs húzás. Aktív húzás közben nem-passzív `touchmove` + `preventDefault` tiltja a lapgörgetést, a képernyő szélénél automatikus görgetés fut, és a közben elmozduló görgetés-pozíciót korrigáljuk (nem csúszik ki a sor az ujj alól). `pointercancel` (a böngésző elvette a gesztust) → **nem** rendez át.
4. **Fogantyú-sáv minden pont-soron** (`.punct-grip`): **sorszám-buborék (1..N)** + `⠿` ikon + „Ține apăsat pentru a muta" jelzés. A húzás a fogantyúról, a címkékről és a sor üres felületéről indul; a **beviteli mezőkről NEM** (a szerkeszthetőség/kijelölés érintetlen).
5. **Sorrend-változás kezelése**: a payload-gyűjtők eleve DOM-sorrendben olvasnak, ezért a csere után elég a `draftSave()` + `_syncTripTimesFromPuncte()` (az „Út időpontjai" horgony **első Plecare / utolsó Sosire** — átrendezés után változhat) + `_punctRenumber()`. Ha a sofőr ugyanoda engedi vissza a sort, index-alapú összehasonlítás ismeri fel → nincs felesleges mentés. Új `punctRowRemove()` a pont-sor ✕ gombjára (a régi inline `parentNode.remove()` helyett) → törlés után is helyes a számozás + az idő-szinkron.
6. **`public/sofer.css`** — `.punct-grip`/`.punct-grip-idx`/`.punct-grip-ico`/`.punct-grip-hint`, `.punct-dragging` (kiemelés), `.punct-dropped` (letevés-villanás), `.punct-drop-line` (jelző-vonal), `#puncteContainer{position:relative}` + `user-select:none` a címkéken/húzás közben (nincs szöveg-kijelölés / iOS callout).
7. **i18n** 1 új kulcs (`sof.dragHint`, RO-alap + HU). Cache-bust `?v=20260728drag` (sofer.html/js/css + i18n.js). A **tankolás/vásárlás sorok NEM mozgathatók** (csak a `punct-row` osztályú pont-sorok), a szerver-oldal **érintetlen**.

### Ellenőrzés
**716 Jest zöld** (45 suite, 43 valós-DB skip). A húzó-logika DOM-shim harnesszel verifikálva (**22 eset**): sorszámozás, fölfelé/lefelé mozgatás, görgetési szándék elkülönítése, mezőről nem indul húzás, egy sor esetén nincs húzás, ugyanoda visszaengedve nincs mentés, jelző-vonal pozíciója, dragging/drop osztályok, törlés utáni újraszámozás.

---

## 2026-07-28 — Sofőr: MINDEN localStorage memoria per-sofőr + Plecare/Sosire dátum kötelező + Út időpontjai automatikusan a Plecare/Sosire-ból

### Miért
Az előző körben csak a Plecare/Sosire garaj-memoriál lett per-sofőr; a **mentett menetlevél-piszkozatok** (`vs_sofer_local_drafts`) és a **bon-scan AI várólista** (`vs_sofer_receipt_queue`) még mindig közös localStorage kulcsban éltek — közös telefonon másik sofőr láthatta/módosíthatta őket. Emellett a menetlevélen a Plecare/Sosire dátum + a régi „Út időpontjai" (Plecare/Sosire datetime-local) redundáns volt: két helyen kellett beírni ugyanazt.

### Mi készült
1. **Per-sofőr JSON storage helper** (`public/sofer.js` `_perDriverGetJson` / `_perDriverSetJson`) — a `_driverStoreKey(base)` (email-suffixes kulcs) általánosítva: minden a következő menetlevélre megjegyzett localStorage-érték ezen megy át. Legacy fallback: első alkalommal az esetleges közös kulcs átvevődik a per-driver kulcsba, onnantól csak a per-driver kulcsba írunk.
2. **`soferLoadLocalDrafts`/`soferStoreLocalDrafts` és `rcptQueueLoad`/`rcptQueueStore` átvezetve** a per-driver helper-re. Ugyanazon a telefonon két sofőr külön mentett piszkozatokat és külön AI-scan várólistát lát.
3. **sessionStorage-draft leak-védelem** — a `stateSave` mostantól `driverEmail: <me.email>` mezőt is ír a piszkozatba; az `authMe` befutása után, ha a sessionStorage-draftban az email nem egyezik a jelenlegi sofőrrel, kidobjuk. Közös telefonon a másik sofőr session-jéből ottragadt piszkozat így nem tér vissza.
4. **Plecare/Sosire modal DÁTUM kötelező** (`wbLocDialog`) — a `wbLocDate` mostantól strict validált (`YYYY-MM-DD`): a kiürítés + OK toast-hibát dob (`sof.wb.dateRequired`, RO+HU). A helyszín már eddig is kötelező volt; az óra:perc opcionális marad.
5. **Régi „Út időpontjai" mezők (fIndulasDt/fErkezesDt) automatizálva** — a `public/sofer.html`-ben a két `datetime-local` input `type="hidden"`-re cserélve, a látható szekció informatív magyarázó dobozzá alakítva (RO+HU: „a Plecare/Sosire dátumából számoljuk"). Új `_syncTripTimesFromPuncte()` a Plecare (első) + Sosire (utolsó) sorból képezi az `fIndulasDt` / `fErkezesDt` értékét (`YYYY-MM-DDTHH:MM`, `data-time` attribútum vagy 12:00 default). Delegated `input`/`change` listener a puncte-container-en → a sor-módosítás magától frissíti a rejtett input-okat, a `updateDiurnaPreview` is újrafut.
6. **Beküldés + piszkozat-visszaállítás sync** — a `_submitFuvarlevelFinal` mindig `_syncTripTimesFromPuncte()`-t hív a payload olvasása előtt; a `fuvarStep2` a puncte-építés után; a `draftRestore` (offline mentés visszaállítás) is. A szerver (`routes/soferApi.js`) érintetlen — ugyanabban a formátumban kapja az `indulasDt`/`erkezesDt`-t, mint eddig.
7. **A menetlevél sor dátuma közvetlenül szerkeszthető** — a Plecare/Sosire sor `.punct-data` input-ja (a `addPunctRow` DOM-alap) natív `type="date"` mező, kattintásra a rendszer naptára nyílik. A hidden input-ok auto-szinkron miatt a change azonnal hat az Út időpontjaira és a diurna-előnézetre.
8. **3 új i18n kulcs** (`sof.wb.dateRequired`, `sof.tripTimesAutoHead`, `sof.tripTimesAutoHint`, RO-alap + HU). Cache-bust `?v=20260728pers`. Szerver-oldal ÉRINTETLEN — **716 Jest zöld**; per-driver storage + trip-time-sync DOM-shim harnesszel verifikálva (12 eset zöld: A ment / B nem lát / A visszatér / legacy fallback / óra nélkül → 12:00 / több Plec-Sos első-utolsó nyer / nincs Plec-Sos → üres / rossz dátum → üres).

---

## 2026-07-28 — Menetlevél: per-sofőr Plecare/Sosire memoriál + a driver-beírt lerakás auto-Finalizat + LEZÁRT FUVAR bucket a `descarcat_at`-ra is

### Miért
Az előző kör (Plecare/Sosire modálok) a „legutóbbi garaj" értéket **közös** localStorage kulcsban tárolta — ha ugyanazon a telefonon több sofőr is használja az appot, felülírták egymást. A driver által beírt lerakási dátum a fuvarra átment (`descarcat_at`), de a fuvar státusza aktív maradt → a főoldali „LEZÁRT FUVAR" mini-csempe nem számolt a driver-beírt kész fuvarokkal.

### Mi készült
1. **Per-sofőr Plecare/Sosire memoriál** (`public/sofer.js` `_driverStoreKey` + `_getLastLoc`/`_setLastLoc`) — a `vs_sofer_garaj_start`/`_end` kulcshoz mostantól a bejelentkezett `_meData.email` fűződik: pl. `vs_sofer_garaj_start:peto@example.com`. Ugyanazon a telefonon két sofőr külön értéket lát/ment. **Visszafelé kompatibilis**: ha még nincs per-driver érték, egyszer a régi közös kulcsot használja fallback-ként; onnantól csak a per-driver kulcsba ír (a közös érték érintetlen). DOM-shim harnesszel verifikálva (A ment „Depou-Arad", B ment „Bara-Timisoara", A visszatér → saját érték).
2. **Auto-Finalizat aktív fuvarokra a driver menetlevél-beküldésekor** (`routes/soferApi.js` `/api/fuvarlevel-save`) — ha a driver puncte-ban `role='unloading'` sor van érvényes dátummal, és az adott fuvar státusza `Alocat`/`In Curs`, a szerver a `descarcat_at` UPDATE után átállítja a státuszt `Finalizat`-ra (a `finalized_at` trigger magától fut). **Extern / Parkolt / Raktarban** érintetlen (azokat a diszpécser zárja). Tenant-szűrt, best-effort — hiba nem buktatja a mentést.
3. **LEZÁRT FUVAR mini-stat a `descarcat_at`-ra is bucketol** (`handlers/statisticsHandlers.js` `getMySoferStats`) — a hónap-bucket lánc `COALESCE(finalized_at, descarcat_at, data_descarcare, created_at)`; a driver-beírt tényleges lerakás így pontos hónapba kerül akkor is, ha a `finalized_at` trigger utólag más időt írt (pl. késői mentés). A `WHERE status='Finalizat'` szűrés változatlan. **716 Jest zöld**.

---

## 2026-07-28 — Menetlevél: Plecare/Sosire (garaj-garaj) modálok + fuvar felrakási/lerakási dátum autofill + tényleges dátum a fuvar-kártyán

### Miért
A sofőr eddig kézzel írta be a menetlevélbe a felrakó/lerakó pontokhoz a dátumot, pedig a fuvar kártyáján a diszpécser már megadta a tervezett dátumokat. Emellett a menetlevél nem tükrözte, hogy a nap honnan indult (pl. Garaj-Arcus) és hova ért — a puncte lista rögtön az első felrakóval kezdődött. A fuvarkártyán is csak a tervezett dátum látszott; a sofőr által beírt tényleges rakodási dátum sehol nem jelent meg.

### Mi készült
1. **Új Plecare + Sosire típus a puncte dropdownban** (`public/sofer.js`) — a `Pont típusa` legördülő `['Plecare','Încărcare','Descărcare','Tranzit','Vamă','Parcare','Sosire','Altele']`; a menetlevél mindig egy Plecare (indulási pont) sorral kezdődik és egy Sosire (érkezési pont) sorral zárul.
2. **Modal a Plecare-ra a „📄 Menetlevél létrehozása" gombra** (`public/sofer.html` `#wbLocModal` + `public/sofer.js` `wbLocDialog('start', cb)`) — kötelező helyszín (alap: „Garaj-Arcus", localStorage-ban memoriál `vs_sofer_garaj_start`), kötelező dátum (alap: ma), opcionális óra + perc. OK → a puncte-be `Plecare` sor kerül; Mégse → marad az 1. lépésen. Ha a piszkozatban már van Plecare (visszalépés), nem kérdez újra.
3. **Modal a Sosire-ra a „📤 Menetlevél elküldése" gombra** — ugyanaz a modal, „🏁 Hová érkeztél?" fejléccel + `vs_sofer_garaj_end` memória. Csak a **beküldéskor** kérdez (nem a „💾 Mentés a telefonra" úton). Ha már van Sosire sor (retry), rögtön küld.
4. **Fuvar felrakási/lerakási dátumok autofill a puncte-ba** — a `fuvarStep2` a kiválasztott fuvarokból generálja az `Incarcare`/`Descarcare` sorokat, és **előtölti a dátumot** a fuvar `data_incarcare`/`data_descarcare` mezőjéből (`_ymdOf`). A sor `data-order-id` + `data-role` (loading/unloading) tag-et kap → a beküldéskor a szerver ez alapján köti vissza a fuvarra.
5. **Szerver — driver puncte dátumai → `orders.incarcat_at`/`descarcat_at`** (`routes/soferApi.js` `/api/fuvarlevel-save`, INSERT után) — a tagelt puncte-sorokból `UPDATE orders SET incarcat_at|descarcat_at = $data::timestamp WHERE id=$orderId AND company_id=$cid` (multi-tenant kapu; dátum-validáció `YYYY-MM-DD`, 12:00 UTC időzóna-biztosnak). Best-effort — hiba nem buktatja a menetlevél mentését. A **tervezett `data_incarcare`/`data_descarcare` érintetlen** (a diszpécser szemszögéből marad).
6. **Fuvar-kártya kinyíló részén kettős dátum** (`renderFuvarCard`) — ha a tervezett és tényleges dátum megegyezik / csak egyik van, egy érték látszik; ha eltér, „**Terv.**: 2026-07-28 · **Tényl.**: 2026-07-29" formában (`_fmtDualDate`). A `sof.det.planShort`/`sof.det.actualShort` i18n kulcsok (RO+HU).
7. **Piszkozat + soferCollectFull** — a puncte-hoz mostantól átmennek az `orderId`/`role`/`time` tag-ek is (session-piszkozat, offline helyi mentés, visszaállítás mind). `draftRestore` ezekkel hívja `addPunctRow`-t → visszalépéskor a Plecare + tagelt felrakó/lerakó sorok megmaradnak.
8. **10 új i18n kulcs** (`sof.wb.startTitle`/`endTitle`/`startHint`/`endHint`/`loc`/`date`/`time`/`ok`/`locRequired`, `sof.det.planShort`/`actualShort`, RO-alap + HU); cache-bust `sofer.html` `?v=20260728garaj`. Szerver-oldalon egyetlen best-effort UPDATE — **716 Jest zöld**; a modal + tag-áthaladás + szerver-oldali szűrés DOM-shim harnesszel verifikálva.

---

## 2026-07-28 — Sofőr menetlevél: a 2 létrehozó gomb EGY „📄 Menetlevél létrehozása" gombbá olvasztva + AI bon-kiolvasás ugyanoda

### Miért
A sofőr menetlevél 1. lépésén KÉT gomb állt egymás alatt („Tovább → Menetlevél kitöltése" és „➕ Menetlevél fuvar nélkül"), pedig a kettő ugyanoda vezet — az egyetlen különbség, hogy van-e bepipálva fuvar. Aki fuvar nélkül akart menetlevelet, annak a második gombot kellett megtalálnia; aki elfelejtett pipálni, hibaüzenetet kapott. Kérés: EGY gomb legyen, ami magától kezeli mindkét esetet (bepipált fuvar → bekerül; nincs pipa → fuvar nélküli menetlevél), és az AI bon/számla-kiolvasás is ide kerüljön.

### Mi készült
1. **EGY gomb (`public/sofer.html`)** — a két gomb helyén egy „📄 Menetlevél létrehozása" gomb (`fuvarCreate()`), alatta egy halvány magyarázó sor: *„A bejelölt fuvarok bekerülnek a menetlevélbe; pipa nélkül fuvar nélküli menetlevél készül."* Mindkét korábbi gomb tudása megmarad, az útvonal ugyanaz (`fuvarStep2`) — a kiválasztott fuvarok összesítője, a rendszám/km/üzemanyag/dátum-előtöltés és az útvonal-pont generálás változatlan; pipa nélkül a `sof.noOrderSummary` jelzés + kézi kitöltés (a szerver üres `order_ids`-t elfogad, a statisztika a sofőr e-mailjéhez kötődik).
2. **Nincs többé „jelölj be legalább egy fuvart" akadály** (`public/sofer.js`) — a `fuvarStep2` blokkoló guardja kivéve (az `allowEmpty` paraméter visszafelé-kompatibilitásból marad); a `fuvarNoOrder` megmarad vékony aliasként, hogy a beragadt (gyorsítótárazott) régi `sofer.html` se hasaljon el.
3. **AI bon-kiolvasás a menetlevél 1. lépésén is** — új „📷 Bon szkennelés (AI)" gomb a létrehozó gomb alatt, a főoldali kártyával AZONOS háttér-feldolgozásra (`scanReceiptPickFromDash()` → ugyanaz a perzisztens `localStorage` várólista, ugyanaz a `scanReceipt` RPC; nincs párhuzamos scan-út). A 2. lépés fuel/purchase scan-gombjai érintetlenek.
4. **Közös várólista-render** — a `renderPendingReceipts` mostantól MINDEN `.pending-receipts-box` konténerbe rendel (főoldali kártya + új `#fuvarStep1PendingBox`), így a menetlevél-képernyőn is látszik a „⏳ Feldolgozás…" / „Áttekintés" tétel; a `goSec('fuvar')` is újrarajzolja. Az elfogadott sorok ugyanúgy a piszkozatba kerülnek (a `fuvarStep2` visszatölti őket).
5. **Funkció-kapcsoló tisztelve** — a `_setBonScanVisible` (`ai-bon-scan` flag) az új 1. lépéses gombot és várólista-dobozt is elrejti, ha a cégnél ki van kapcsolva.
6. **i18n** 3 új kulcs (`sof.createWaybill`, `sof.createWaybillHint`, `sof.scanReceiptAny`, RO-alap + HU); cache-bust `sofer.html` → `i18n.js`/`sofer.js` `?v=20260728wbone`. Szerver-oldal ÉRINTETLEN — **716 Jest zöld**; a többdobozos render DOM-shim harnesszel verifikálva.

---

## 2026-07-28 — ÚJ: fuvar-kiírás — megrendelő feltöltése (PDF/JPG) + AI kiolvasás → előtöltött mezők + a fájl a fuvarhoz csatolva

### Miért
A megrendelő eddig KÉT úton juthatott be automatikusan kiolvasva: e-mail-intake (IMAP) vagy ügyfél-portál. Ha a diszpécser kapja meg a megrendelőt (WhatsApp, kézbe adott papír, letöltött PDF), végig kézzel gépelte be a fuvar-kiíró űrlapot. Kérés: a kiíráson EGY gomb, ami feltölt (PDF/JPG/stb.), az AI ugyanúgy kiolvassa mint az e-mailes megrendelőt, a mezők előtöltődnek, és a „Fuvarfeladat mentése" után a feltöltött fájl a fuvar dokumentumai közé kerül.

### Mi készült
1. **Új handler `handlers/orderScan.js`** (`scanOrderDocument` RPC, `routes/execute.js` registry-be regisztrálva) — a feltöltött fájlt a **KÖZÖS `services/order-ai`-ra** adja (UGYANAZ a prompt/mező-készlet + `lib/geminiJson` modell-lánc, mint az e-mail-intake kiolvasásnál; NINCS párhuzamos AI-logika). Kapuk: bejelentkezés + **Admin|Manager** + `ai-kiolvasas` csomag-flag. Formátum-fehérlista (PDF/JPEG/PNG/WEBP/HEIC), max **8 MB**. PDF-nél a `services/pdf-extract` szöveg-kinyerés is lefut → AI-hiba vagy hiányzó `GEMINI_API_KEY` esetén a **heurisztikus tartalék** tölt (`ai_used:false` jelzéssel, nem hibázik el). A válasz **fehérlistán validált** (nincs „kreatív" kulcs-szivárgás a kliensbe): számok számmá, dátum csak ISO, `load_type` csak FTL/LTL, rendszám nagybetűsítve, `greutate → suly_kg`. Audit-naplózva (`order.scan`) — **CSAK metaadat**, a fájl tartalma sosem kerül naplóba.
2. **`services/order-ai/gemini.js` általánosítva** — a régi PDF-only inline hívás mellé `fileBuffer`+`mimeType` (kép VAGY PDF) út; a `pdfBuffer` hívási forma (e-mail intake) byte-azonosan működik tovább. A `FIELDS`/prompt **6 új mezővel** bővült: `firma_incarcare`, `firma_descarcare`, `load_type`, `hossz_cm`, `szel_cm`, `mag_cm` (a kiíró űrlapnak mind van mezője) — így az **e-mailes megrendelés is** többet olvas ki.
3. **`routes/inbound-orders.js` `/approve`** — a két új cégmező (`firma_incarcare`/`firma_descarcare`) bekötve az INSERT-be (a `load_type`/dimenziók/`greutate` már eddig is mappelve voltak) → a kiolvasott adat nem esik el a jóváhagyásnál sem.
4. **Kliens (`public/console-shared.js`, KÖZÖS admin/manager kód)** — új `orderScanPick`/`orderScanFile`/`orderScanFill`/`renderOrdScanStatus`/`orderScanClear`/`_ordScanAttachTo`. A kép kliens-oldalon canvas-szal 1600px-re kicsinyítve (JPEG q=0.85) megy az AI-hoz, a **csatolmány viszont az EREDETI fájl** data-URL-je. A kitöltés csak a NEM üres AI-értékeket írja (a kézi tartalmat null mező nem törli); a dátum-csak érték `T00:00`-tal egészül ki a `datetime-local` mezőnek; a rendszám csak akkor kerül be, ha a cég flottájában VAN ilyen jármű (szóköz/kisbetű-független illesztés); FTL/LTL a két kizáró pipára + `refreshDimReq()`; a végén `orderRouteRecalc('create')` (a kiolvasott km-et nem írja felül). A mezőn kívüli info (CUI/pénznem/megjegyzés) a status-kártyán látszik, hogy ne veszjen el.
5. **Csatolás mentés után** — a `createOrder` sikeres válaszában `_ordScanAttachTo(r.id)` a **meglévő `orderDocUpload`** RPC-t hívja (tenant-ellenőrzött, nincs új upload-út) → a megrendelő a fuvar dokumentumai közt van, a meglévő aláírás/letöltés flow-val. A status-kártya „csatolás" pipája kikapcsolható; hiba esetén a fuvar akkor is elmentve marad (figyelmeztetés + a Feltöltött iratok fülön pótolható).
6. **UI + i18n** — új `#ordScanBtnBox` a Fuvar kiírás pane-en (admin + manager), a CSV-import gomb alatt; a gomb az `ai-kiolvasas` csomag-kapcsolóra rejtődik (`applyFeatureFlags`, alapból be). 17 új i18n kulcs (`form.aiScan*`, `cs.os.*`) RO-alap + HU. Cache-bust `?v=20260728ordscan` (admin/manager html → console-shared.js + i18n.js).
7. **Teszt** — új `tests/unit/orderScan.test.js` (13 eset: szerep-/csomag-/formátum-/méret-kapuk, PDF+kép út, teljes mező-normalizálás, ismeretlen kulcs nem propagál, érvénytelen dátum/típus → null, kulcs nélküli + 429-es tartalék). Plusz jsdom-harness a VALÓDI `admin.html` űrlapja ellen (mező-kitöltés, rendszám-illesztés, csatolás-hívás). **Teljes suite 716 Jest zöld** (43 skip valós DB).

## 2026-07-23 — FIX: bon-scan IGAZI gyökérok — `keepalive:true` 64 KiB body-limit → base64 kép el se ment a szerverre

### Miért
A megelőző körben (PR #288) a Gemini-lánc végre stabil lett (6 flash modell + 404-tolerancia), a szerver-oldal jó — de a sofőr főoldalán a bon-scan MÉG mindig hiába dob „Nem sikerült beolvasni a bont"-ot. A képernyőkép elárulta, hogy a kártya kizárólag a KLIENS-oldali fallback-szöveget (`t('sof.scanFailed')`) mutatja — szerver-oldali `err` mező nélkül. Ez a szöveg csak a `.catch()`-ből jön, ami azt jelenti: a fetch magától elhasal, még az /api/execute be se érkezik.

### Gyökérok
A `scanReceiptStart` (`public/sofer.js` PR #284) a fetch-et `keepalive:true`-val indítja, hogy az oldal-elhagyás után is befejeződjön. **A Fetch-specifikáció 64 KiB-re korlátozza a `keepalive:true` kérések body-jét** (a whatwg spec kifejezetten „throw a TypeError"-t ír elő body > 64 KiB esetén). Egy 1600px-re méretezett JPEG (q=0.85) base64-je azonban jellemzően 100–500 KB → a Chrome / mobil böngésző MÉG a küldés előtt eldobja TypeError-ral → a fetch `.catch()`-e fut → a kártya a fallback-szöveget mutatja. Ez a hiba PR #284 óta latens (kezdettől ott van), a felhasználó eddigi „működött korábban" észlelése valószínűleg apró tesztképekre vonatkozott, amelyek épp beléptek a 64 KiB alá.

### Mit csinál
1. **`public/sofer.js` `_scanReceiptTry`** — a `keepalive: true` KIVÉVE a scan-fetch-ből (körüljárva kommentelve, hogy miért nem tehető vissza). A confirm-fetch (`confirmReceiptExtraction`, ~200 bájt JSON) érintetlen — az beleférne a 64 KiB-be és néha kell is az oldal-elhagyáskor.
2. **`scanReceiptStart` fej-komment frissítve** a gyökérok magyarázatával (jövőbeli regresszió-védelem: aki visszatenné a `keepalive:true`-t, azonnal látja, miért nem szabad).
3. **`public/sofer.html` cache-bust** `?v=20260723retry` → `?v=20260723keepalive` → a mobil-cache-be beragadt régi JS mindenképp lecserélődik.

### Miért így
- A perzisztens localStorage-queue (`vs_sofer_receipt_queue`) + a `queueMaint` 3 perces takarítása fedezi az oldal-elhagyás esetét: ha a sofőr épp a fetch alatt lép ki, a következő nyitáskor a folyamatban lévő tétel error-ra vált (nem ragad be), és újra fotózható. A `keepalive` „akkor is befejeződik" garantálhatta volna ezt, de a 64 KiB-korlát miatt a fetch úgyse indul el — tehát az egész trade-off értelmetlen a mi image-body-nkra.
- **Szerver-oldalon (PR #288 óta) minden rendben van** — a szerver az /api/execute-ra érkező scanReceipt-et helyesen dolgozza fel; csak sose kapott kérést, mert a böngésző eldobta.

### Regresszió-védelem
- 237 Jest zöld (a fix kliens-oldali, teszt nélküli — a body-limit specifikációs viselkedés, nem szerver-logika).
- Cache-bust: a régi (kliens-oldalon cache-elt) `sofer.js` biztos lecserélődik minden mobilon.

## 2026-07-23 — FIX: bon-scan „nem működik" a sofőr főoldalon — retired/paid modellek kiszedve a láncból + 404-tolerancia

### Miért
A sofőr jelezte: az előző körös lánc-bővítés (PR #287, 6 → 11 modell) ÓTA a bon-scanner nem működik. Egy már működő platform HTML-doku (`geminidoc.html`) egy egyszerűbb 6-modellos ingyenes láncot mutat (a HTML explicit kimondja: „Fizetős modell — `gemini-pro`/`ultra`/`1.5-pro` — szándékosan nincs a listában"). Innen jött az össze-hasonlítás.

### Gyökérok
Az előző körben (PR #287) a láncba bekerült pro/exp/1.5-pro modellek jelentős része **retired vagy fizetős**:
- `gemini-1.5-flash` / `-flash-8b` / `-1.5-pro` / `-1.5-pro-002` — Google 2025-09-24-én deprecated-elte, sok esetben 404-et ad.
- `gemini-2.0-flash-exp` / `gemini-exp-1206` — kísérleti/preview, gyakran 404.
- `gemini-2.5-pro` — GA, de mikroszkopikus ingyenes keret (2 RPM / 50 RPD).

A régi `extractJson` viszont **csak 429/503-on** ugrott tovább a következő modellre. A 4 flash után az első visszavont modell 404-et dobott → azonnali `throw` → a lánc leállt, a maradék modellek sose futottak, a felhasználó „nem sikerült beolvasni"-t kapott.

### Mit csinál
1. **`lib/geminiJson.js` `DEFAULT_MODELS` 11 → 6 stabil ingyenes flash modell** (a HTML `FREE_CHAIN`-hez igazítva): `2.0-flash`, `2.0-flash-lite`, `2.5-flash`, `2.5-flash-lite`, `1.5-flash`, `1.5-flash-8b`. Pro / experimental / exp-1206 kikerült.
2. **`extractJson` fallback-lista bővítve 404 + 500-zal**: a 429/503 mellé (a callGemini már 3-szor retryzott 5xx-re — a persistent 500 „next model"; a 404 = „ez a modell erre a kulcsra / régióra nem elérhető", pl. később visszavont modell). A 400/401/403 továbbra is azonnal áll (a bemenet/auth a hibás, nem a modell).
3. **`tests/unit/geminiJson.test.js`** új eset: 404 az elsőn → továbblép a következő modellre (regresszió-védelem a jövőbeli lánc-változtatások ellen).

### Miért így
- A HTML-alapú lánc STABIL: csak azok a modellek, amelyeknek gyakorlatilag garantált ingyenes napi kerete van — 6 × ~1500 RPD keret bőven fedi egy közepes flotta bon-forgalmát (~9000/nap).
- A 404-tolerancia **defenzív**: ha a jövőben egy modell visszavonódik és nem vesszük észre, a lánc nem hasal el hangosan — csendben átugrik.

### Regresszió-védelem
- 237 Jest zöld (tests/unit).

## 2026-07-23 — Bővítés: Gemini modell-lánc 6 → 11 modell (pro + exp variánsok is) + részletes AI-hiba diagnosztika

### Miért
A sofőr jelezte: egy tiszta MOL bon fotózásra „Nem sikerült beolvasni" hibát kap még 3 retry után is. A gyökér-lehetőség: valamennyi (mind a 6) Gemini modell napi ingyenes kvótája elfogyott (a felhasználó testel + több sofőr fotózik). A megoldás: több modell a láncba → több független napi keret → ~10× több scan naponta.

### Mit csinál
1. **`lib/geminiJson.js` `DEFAULT_MODELS` bővítve 6 → 11 modellre** — a meglévő flash modellek mellett a Gemini pro-változatok és experimental variánsok is bekerülnek a láncba (mind KÜLÖN napi ingyenes kerettel):
   - Flash (magas napi keret, elsődleges): `2.0-flash`, `2.5-flash`, `2.0-flash-lite`, `2.5-flash-lite`, `1.5-flash`, `1.5-flash-8b`
   - Flash preview/exp: `2.0-flash-exp`
   - Pro (erősebb, kisebb napi keret, jó fallback nehezebb bonokhoz): `2.5-pro`, `1.5-pro-002`, `1.5-pro`
   - Végső fallback experimental: `exp-1206`
2. **Részletes AI-hiba diagnosztika**:
   - `lib/geminiJson.js`: minden modell-kudarc egy `attempts[]` tömbben gyűjtve; ha végül minden modell elhasal, a napló mutatja modellenként (`gemini-2.0-flash:429, gemini-2.5-flash:429, ...`). Sikeres modell után is naplózva, ha voltak előtte kudarcok.
   - Az utolsó modell státuszkódja belekerül a felhasználói hibaüzenetbe („supraîncărcate (429)"), és a modellek száma is („Toate cele 11 modele…"). A base64 sosem kerül a naplóba.
3. **`handlers/receiptScan.js`** AI-hiba naplózás bővítve (`status` + `msg` + `attempts` — a base64 nem).

### Miért így
- **A pro modellek később jönnek** a láncban, mert kisebb ingyenes kerettel rendelkeznek — a flash 1500 RPD helyett a pro csak ~50/nap. Így nem égetjük el a kis keretet feleslegesen; csak akkor jön a pro, ha az összes flash már kifogyott (vagy pl. Google-oldali szerver-túlterhelés miatt 503-at ad).
- **11 modell × külön keret** → egy napra ~15–20 000 scan is lehet ingyenesen, ami messze több, mint amennyi bon egy nap alatt születik egy közepes flottánál.
- **A napló + hibaüzenet** most már diagnosztizálható: ha ismét „nem sikerül", a fly-log megmutatja, melyik modell adta a nem-recoverable hibát (pl. 400 = rossz kép, 401 = kulcs-probléma, 403 = gate).

### Regresszió-védelem
- 701 Jest zöld. Az existing modell-lánc szemantika érintetlen (429/503 → next; 400/401/403 → azonnal áll).

---

## 2026-07-23 — Fix: bon-scan auto-retry átmeneti hibáknál (429/503/5xx/network) — nem esik le első hibára

### Miért
A sofőr azt jelezte: fotózás után a queue-tétel „Nem sikerült beolvasni a bont" hibára esett és nem próbálta újra. A régi kód az első hibára `error` státuszra váltott (nem különböztette meg az átmeneti / végleges hibákat), és nem próbálta újra.

### Mi történt
1. **Új `_scanReceiptTry(id, payload, attempt)` (`public/sofer.js`)** — a `scanReceiptStart` most csak elindítja az első próbát, a fetch-loop külön függvényben él. Rekurzív: sikertelenség esetén saját magát hívja +1 `attempt`-tel.
2. **Átmeneti hibák → retry, legfeljebb 3× (backoff 0s → 5s → 15s ≈ 20s max)**:
   - HTTP 429 (kvóta/rate-limit), 503 (Gemini túlterhelés), 5xx (belső hiba) — a szerver a `status`-t hozzácsatolja a válaszhoz.
   - Hálózati hiba (`.catch`) — mindig átmeneti.
3. **Végleges hibák → azonnali error, NINCS retry**: 400 (rossz kérés), 403 (tiltás), egyéb 4xx (pl. `Serviciul AI nu este configurat`, `Functie AI nedisponibila`, `Format nesuportat`). Ezeknél az újrapróbálás értelmetlen.
4. **UI visszajelzés**: a queue-tétel a retry alatt `processing` státuszban marad (nem villog error-t); a badge mutatja a próbálkozás-számot („⏳ Feldolgozás… (2/3)"); a cím „🔄 Újrapróbálkozás…" szöveget mutat. A payload (base64) végig a closure-ban él — nem kell újra fotózni.
5. **Cleanup küszöb bumpolva 60s → 3 perc** — hogy a legrosszabb esetben (3 retry × 30s Gemini timeout + 20s backoff ≈ 110s) se törjük meg egy még FUTÓ folyamatot a page-load védőháló.
6. **Új i18n**: `sof.rr.retrying` (RO+HU). Cache-bust `?v=20260723retry` (sofer.html/js/css + i18n.js).

### Miért így
- **Átmeneti vs. végleges elválasztása** azért fontos, hogy ne pörögjön értelmetlenül 3-szor egy 400-as hibán (a szerver ugyanazt válaszolja), viszont egy Gemini 503 vagy 4G-drop után rögtön ne feladja.
- **Rövid backoff** (5s + 15s), hogy a sofőr még mindig a képernyőn legyen, amikor a szám ready-re vált.
- **A payload memóriában marad** (nem tároljuk localStorage-ban) — biztonságos + nem foglal helyet. Cserébe: ha a sofőr a retry közben bezárja az app-ot, a payload elvész → a 3 perces cleanup magától „error"-ra állítja.

### Regresszió-védelem
- 701 Jest zöld (szerver-oldal érintetlen — csak kliens `sofer.js`).

---

## 2026-07-23 — ÚJ: külön `ai-bon-scan` feature-flag + admin/manager önkiszolgáló BE/KI kapcsoló a Menetlevelek fülön + betanult minták nézet/törlés + sofőr főoldalon a gomb csak ha be van kapcsolva

### Miért
Az admin kérte: (1) a bon-szkennelő NE az e-mail-parser `ai-kiolvasas` flag-jével legyen egybegyúrva — legyen KÜLÖN kapcsolható. (2) A cég Admin/Manager-je ne várjon a developerre, ha a saját cégére akarja engedélyezni/tiltani — ez a Menetlevelek fülön legyen a helyén. (3) Legyen látható, milyen mintákat tanult meg a rendszer (MOL/OMV/Kaufland…), és rosszul betanultat lehessen törölni. (4) A sofőr NE lásson gombot, ha úgyis csak hibaüzenetet kapna (a cég kikapcsolta / nincs API-kulcs).

### Mi történt

1. **Feature-flag split** (`public/feature-catalog.js`): a régi `ai-kiolvasas` most csak az e-mail-kiolvasásé (címke frissítve: „AI kiolvasás — e-mail 🤖"); az új **`ai-bon-scan`** („AI bon-szkennelés 📷") a bon-scannerre él. A `handlers/receiptScan.js` (`scanReceipt` + `confirmReceiptExtraction`) mostantól az új kulcsra gate-el. Új kulcs → nincs `company_features` / `plan_features` sor → `featureEnabled()` default `true` → visszafelé kompatibilis (minden meglévő cégnél magától be van kapcsolva; az admin kikapcsolhatja).

2. **Önkiszolgáló handlerek** (`handlers/receiptScan.js`):
   - **`getBonScanSettings`** (Admin/Manager, read-only): a jelenlegi flag-állapot (`featureEnabled` a teljes hierarchián) + a cég-override (`company_features.enabled` ha van) + a `receipt_scan_samples` teljes lista (minden merchantonként).
   - **`setBonScanEnabled`** (Admin/Manager, audit-naplózott): fehérlistás kulcsra (`SELF_ALLOWED_KEYS = ['ai-bon-scan']`) INSERT/UPDATE a `company_features` táblába. Nem `ai-bon-scan` kulcsot próbálni → felülírja `ai-bon-scan`-re (nincs cross-flag módosítás). A developer-oldal továbbra is minden kulcsot kezelhet — ez csak a saját cégre, csak erre az egy kulcsra.
   - **`deleteBonScanSample`** (Admin/Manager, audit): egy betanult mintát töröl a cégéből (`DELETE ... WHERE id=$1 AND company_id=$2`); ha nem SAJÁT sor → 0 érintett sor → hiba.
   - **`getMyBonScanEnabled`** (Sofer|Admin|Manager, read-only): egy bool + `hasKey` (van-e `GEMINI_API_KEY`) + `usable = (flag && hasKey)`. Nem szivárog cég-belső infó; a sofőr UI ez alapján rejt/mutat gombot.

3. **Admin/Manager UI — Menetlevelek fül** (`public/admin.html` + `public/manager.html`):
   - Új `#bonScanCard` a `pane[data-pane="received-fuv"]` legelső blokkjaként.
   - `console-shared.js` új közös függvények: **`loadBonScanCard`** (fetch + render), **`_renderBonScanCard`** (címke + kapcsoló + override-badge + minta-lista), **`_renderBonScanSamples`** (táblázat: merchant, stabil mezők, sample_count, updated_at, 🗑 gomb), **`setBonScanEnabled`** (kapcsoló change → RPC + toast + újratöltés), **`deleteBonScanSample`** (confirm + RPC + toast + újratöltés). A `loadTab('received-fuv')` mindkét felületen meghívja.

4. **Sofőr — a gomb csak ha usable** (`public/sofer.js`):
   - Új **`applyBonScanVisibility`** (`getMyBonScanEnabled`) → ha nem `usable`, a `.dash-scan-card` (főoldali narancs gomb + várólista-doboz) és a `#fuvarStep2 .scan-btn` gombok `display:none`. Ha a hívás sikertelen (régi szerver stb.) → biztonságosabb: MUTAT (a szerver úgyis eldönti).
   - Beindítás: sofőr boot után (a `loadDashOrders/loadSoferMiniStats/loadMyAssignedVehicle` mellett).

5. **i18n** — 15 új `bscan.*` kulcs (RO-alap + HU) a kapcsolóhoz, override-badge-hez, minta-táblázat fejléceihez, confirm/toast szövegekhez.

6. **Cache-bust** — `admin.html`/`manager.html`/`sofer.html`: `console-shared.js` + `i18n.js` + `sofer.js` `?v=20260723bscan`; `sofer.css` `?v=20260723bscanq`.

7. **Teszt** — **10 új eset** a `tests/unit/receiptScan.test.js`-ben (`getBonScanSettings` szerep-kapu + válasz-alak; `setBonScanEnabled` szerep-kapu + fehérlistás kulcs-védelem + UPSERT; `deleteBonScanSample` szerep-kapu + `WHERE company_id` + 0-rows-hiba; `getMyBonScanEnabled` bool + no-key eset; `SELF_ALLOWED_KEYS` invariáns). Teljes suite **701 zöld** (691 → 701).

### Miért így
- **Whitelist a self-service handleren**: az admin nem tud tetszőleges `feature_key`-t állítani a saját cégére (nem tudja felülírni pl. az `ai-kiolvasas`-t vagy `konyvelo-szerepkor`-t). Csak az explicit engedélyezett `ai-bon-scan`. Új user-controlled flag-hez explicit bővítés kell → nincs tolerancia hiba.
- **Fresh-branch a merged PR után**: PR #284 mergelve → új munka új commit-sor main-ről (CLAUDE.md 7. szabály); nem stackelünk merged PR fölé.
- **Sofer-UI fail-open**: ha a `getMyBonScanEnabled` bármi okból hibázik, MUTATJA a gombot (a szerver úgyis a végső döntés). Régi szerver + új kliens kombó nem fagyasztja el a felhasználót.
- **A tanulás megmarad**: a `receipt_scan_samples` tábla és a few-shot promptolás változatlan. Az admin csak a KAPCSOLÓT és a nézetet kapja meg.

---

## 2026-07-23 — ÚJ: bon-scanner TANULÁS (few-shot per merchant) + közös `lib/geminiJson` helper + nem-szivárgás megerősítés

### Miért
Az előző körben (lentebb) beépített bon-scanner mindig „üresen" hívta a Gemini-t. Ugyanakkor egy adott töltőállomás (MOL/OMV/Petrom/Kaufland stb.) bonja gyakorlatilag EGYFORMA a láncon belül — ha a rendszer emlékezne, hogy a MOL-nál hol vannak a mezők, a KÖVETKEZŐ MOL bon pontosabb lenne. Kérés: „tanulja meg adott bonon az adatok hol találhatók". Kérés #2: a modell-lánc + fetch logika legyen egy közös segédben (ne duplikálva a fuvar-inbound `reparse`-ban és a bon-scannerben). Kérés #3: „ha menti a képet, ne szivárogjon ki".

### Mi történt

1. **Közös `lib/geminiJson.js` helper** (ÚJ) — a Gemini modell-lánc (429/503 → következő modell külön napi kerettel), a 5xx-es retry (max 3 attempt), a hibaüzenetek + a fetch (kulcs headerben, timeout, JSON-parse) EGYETLEN forráson él. Egyszerű API: `extractJson({ systemPrompt, parts, models? })` → `{ json, model }`; dobás `e.status`-szal. Env: `GEMINI_MODELS` (vesszős lista) vagy `GEMINI_MODEL` (egy modell) felülírja a 6-elemű alapláncot.

2. **`services/order-ai/gemini.js` REFAKTOR** — a helyi `callGemini` + modell-lánc + retry kód TÖRÖLVE; az `extract()` most `lib/geminiJson`-t hív. A 429/503-nál a régi „Sistemul a comutat pe citirea integrată…" emberbaráti kiegészítés megőrizve → az `order-ai/index.js` fallback szemantikája változatlan (semmi nem törik).

3. **`handlers/receiptScan.js` REFAKTOR + TANULÁS** — a helyi callGemini/DEFAULT_MODELS TÖRÖLVE, a helyére `extractJson` hívás. **Új tanuló-réteg:**
   - **Migráció `db/receipt-scan-samples.sql`** (idempotens): `receipt_scan_samples (id, company_id, merchant_key, merchant_label, fields, sample_count, created_at, updated_at)` + `UNIQUE (company_id, merchant_key)` — cégenként/merchantonként EGY aktív minta (a legutóbb megerősített felülírja a régit → self-healing).
   - **`scanReceipt` few-shot**: minden hívás előtt lekéri a cég legutóbbi 5 EGYEDI merchant-mintáját (`DISTINCT ON (merchant_key) ORDER BY updated_at DESC LIMIT 5`), és a Gemini system-promptjához függeszti őket példaként. **CSAK STABIL mezőket** ad példaként (kind/loc/tip/plata/valuta/produs); a per-transaction mezőket (data/suma/litru/km) SZÁNDÉKOSAN kihagyja, hogy a Gemini ne másolja azokat az ÚJ bonhoz. Válaszban `learned_from: N` jelzi, hány mintát használt.
   - **Új `confirmReceiptExtraction` handler**: a sofőr Elfogadás gombjára hívva. Sanitize a mezőket, kinyeri a `merchant_key`-t (`normalizeMerchant`: `loc` első jelentős szava, legalább 3 hosszú + betűt tartalmaz → „MOL Arad" → „mol"; „OMV Petrom" → „omv"; „SC MOL SRL" → „mol"; „1300" → üres → nem tárol), majd `INSERT … ON CONFLICT (company_id, merchant_key) DO UPDATE SET fields = EXCLUDED.fields, sample_count = +1`. Kapuk: bejelentkezés + `Sofer|Admin|Manager` + `ai-kiolvasas` (konzisztens a `scanReceipt`-tel). Audit-naplózva (`receipt.confirm`). **DB-hiba (tábla hiányzik / permission) → csendes noop** — a UI menete független.
   - **Kliens (`public/sofer.js` `rrAccept`)**: a modal Elfogadás után best-effort `fetch(scanReceiptExtraction ...)` `keepalive:true`-vel; a sofőr átléphet más képernyőre, a tanulás a háttérben elmegy. Hiba esetén nem törik semmi (a menetlevél-piszkozatba már bekerült a sor).

4. **NEM-SZIVÁRGÁS védőháló + megerősítés**:
   - **Audit** (mind `scanReceipt`, mind `confirmReceiptExtraction`): CSAK metaadat (modell / kind / confidence / minta-szám / merchant-kulcs). A **base64 kép SOHA** nem kerül audit-logba / DB-be — csak a Gemini-hívás alatt él memóriában, utána V8 GC.
   - **Request-log** (`middleware/requestLog.js`): csak metódus/útvonal/státusz/ms/request-id — **NEM logol body-t** (verifikálva).
   - **Global error handler** (`server.js`): csak `err.message`/`err.stack`/`req.path` — nem logol body-t.
   - **Hibaválasz csonkolva 300 karakterre** (`scanReceipt` catch): egy esetleges „echo-back" Gemini-hiba sem szivárogtathat vissza többet a kliensre.
   - **localStorage queue** (kliens): csak 128px thumbnail — a teljes base64-et SOSEM tárolja (perzisztencia + méret-védelem).
   - **Új-táblás `fields` JSONB**: csak bon-mezők (loc, kind, tip, plata, valuta, produs, + per-transaction data/suma/litru/km) — sofőr-név, kártyaszám, sofőr-email SOHA nem kerül ide.

5. **Teszt** — **19 új eset**, teljes suite **691 Jest zöld** (43 skip valós DB):
   - `tests/unit/geminiJson.test.js` (ÚJ, 8 eset): siker, 429→next model, 400→azonnal áll, minden modell 429→végső hiba, nincs API-kulcs→NO_KEY, kulcs header-ben (nem query), DEFAULT_MODELS.
   - `tests/unit/receiptScan.test.js` (+11 új eset): `_normalizeMerchant` határesetek (MOL Arad/Timișoara/SC MOL SRL/tiszta szám/üres/null), few-shot bekerül a system-promptba, üres mintáknál változatlan alap-promt, stabil mezők vs per-transaction mezők szétválasztása (data/suma NEM megy példaként!), samples-lekérdezés hibája nem törik el a scan-t, confirm szerep-kapu, mezők nélküli confirm → noop, valós confirm → UPSERT normalizált merchant-key-vel, confirm DB-hiba → csendes noop, hibaüzenet 300 karakteren csonkolva.

### Miért így
- **Few-shot > fingerprint**: az image-alapú fingerprintelés (pHash) merchant-azonosítást igényelne még Gemini előtt (bonyolult, egy extra AI-hívás vagy heurisztika). A few-shot kisebb overhead (5 × ~150 token = ~750 token per hívás, gemini-flash-en filléres) és Gemini pattern-matching-jét használja: az IMAGE önmagában tartalmazza a layout-ot, a példák csak konzisztens értelmezést nudge-olnak.
- **DISTINCT ON merchant_key**: 5 különböző lánc mintáját adjuk példaként — Gemini így többféle layout-ot lát, és a fizikai bon-képhez a leginkább illeszkedőt „választja". Nem kell tudnunk előre, melyik merchant-tól jött a bon.
- **Per-transaction mezők KIHAGYVA a példákból**: a Gemini ne másolja a régi bon összegét/dátumát az újba! A régi bon példa csak a STRUKTÚRÁT tanítja, nem az értékeket.
- **Csendes DB-fallback**: ha a `receipt_scan_samples` migráció még nem futott le (első deploy), a scan tovább megy hint nélkül; ha a confirm DB-je hibázik, a sofőr UI-ja nem törik el.

### Regresszió-védelem
- **Teljes suite 691 Jest zöld** (require-sweep 125 modul 0 hiba). Az e-mail-inbound `reparse` (order-ai) útja változatlan viselkedésű — az integrációs tesztek verifikálják.
- A `sanitize` továbbra is fehérlistán szűr, most a confirm bemenetét is ellenőrzi (nem lehet a DB-be írni tetszőleges `plata`-t vagy nem-ISO dátumot).
- Cache-bust `?v=20260723learn` (sofer.html/js/css + i18n.js).

---

## 2026-07-22 — ÚJ: főoldali „📷 Bon szkennelés" gomb + háttér-feldolgozás + perzisztens elfogadás-várólista

### Miért
Az előző körben (lentebb) a bon-fotózás a menetlevél 2. lépésén belül működött csak — és blokkolt: amíg a Gemini válaszolt, a sofőr a spinnert nézte. Kérés: a **főoldalról egy gomb** fotózzon; a feldolgozás **háttérben** menjen, hogy a sofőr közben dolgozhasson; ha időközben kilép a képernyőről, később **rákattinthasson és elfogadhassa** a kiolvasott adatokat.

### Mi történt
1. **Főoldali kártya (`sec-dash`)** — új „📷 Bon szkennelés (AI) — háttérben feldolgozódik" narancs gomb (`sof.dashScanBtn`) a mini-statisztika alatt; koppintásra a natív kamerát/galériát nyitja. A gomb + a várólista egyetlen `dash-scan-card` kártyában él.

2. **Fire-and-forget fetch + perzisztens várólista** (`localStorage` `vs_sofer_receipt_queue`, max 20 tétel FIFO) — a `scanReceiptStart(file)` a kép kliens-oldali átméretezése (1600px hosszú oldal, JPEG q=0.85) után egy új `processing` státuszú tételt ír a várólistába (thumbnail + időbélyeg), majd elindítja a `fetch(/api/execute { keepalive:true })`-t → a válasz **nem várt** módon később futtatja a callbacket, ami a tételt `ready` (mezőkkel) vagy `error` státuszra írja át. A sofőr közben szabadon lép más képernyőre. A `keepalive:true` garantálja, hogy még a képernyő elhagyásakor is befejeződik a kérés. Toast: „Feltöltve — folytathatod, majd elfogadhatod".

3. **Elfogadás-modal (`#receiptReviewModal`)** — a főoldali várólistában minden `ready` tétel „Áttekintés" gombja megnyit egy modalt, amiben a sofőr **szerkesztheti** a kiolvasott mezőket (Gemini nem tévedhetetlen), és tetszés szerint fuel↔purchase **típust is válthat** (a közös mezők — helyszín/dátum/összeg/fizetés — átkerülnek a másik nézetbe). Elfogadáskor a mezők egy új `alim`/`ach` sorként a menetlevél-piszkozatba (`sessionStorage`) kerülnek; ha a menetlevél 2. lépés éppen nyitva van, a DOM sor is beszúródik azonnal (`addAlimRow`/`addAchRow` + `draftSave`). Ha még nincs piszkozat, egy alap-vázlat automatikusan létrejön → a következő menetlevél-nyitáskor a `draftRestore` visszaállítja.

4. **Elvetés** — „✕" gombbal (confirm-mel) a tétel törlődik a várólistából.

5. **Robusztusság** — oldal-betöltéskor minden 60 mp-nél régebbi `processing` tétel automatikusan `error` státuszra vált (`sof.rr.interrupted`: „A feldolgozás megszakadt — kérlek fotózz újra") — így nem ragad örökké függőben, ha a fetch egy szélsőséges esetben (app kill, hálózat) nem tudott befejeződni. A `visibilitychange` (tab-visszatérés) is újrarajzolja a várólistát, és a `goSec('dash')` is.

6. **A menetlevél 2. lépésén megmarad a fuel/purchase gomb-pár** (a gyors, közvetlen kiválasztásra), de mindkét út **ugyanabba a perzisztens várólistába** ír — a sofőr átléphet a főoldalra, és a lépés 2. gombbal indított feldolgozás is a főoldali kártyán jelenik meg.

7. **HALMOZOTT + MEGLÉVŐ ROKON — `fuvarStep2` restore** — a `rrAccept` (step2 zárva úton) a scannelt sort a sessionStorage-piszkozatba pusholja; a `fuvarStep2` a konténerek üresre-állítása után **visszaolvassa a piszkozatot** (`_dr.alimentari.forEach → addAlimRow`, `_dr.achizitii.forEach → addAchRow`). **Kezelt esetek:** (a) a sofőr kézzel bevisz 2 tankolást, majd a főoldalról scannel egy 3.-at → mindhárom megmarad; (b) 3 külön bont fényképez → 3 különálló queue-tétel, 3 külön elfogadás, 3 külön `addAlimRow`/`addAchRow` (append, nem cserél); (c) fresh menetlevélnél is: a fuvarStep2-t megnyitva a scannelt sorok megjelennek, nem vesznek el a következő `draftSave`-nél. Cache-bust `?v=20260722scanq2`.

8. **i18n** — 17 új `sof.dashScanBtn`/`sof.scanQueued`/`sof.rr.*` kulcs (RO-alap + HU).

### Regresszió-védelem
- **Szerver-oldal (`handlers/receiptScan.js`) ÉRINTETLEN** — az előző körös 12 Jest-teszt továbbra is zöld; teljes suite **672 zöld** (43 skip valós DB-teszt). Require-sweep 125 modul 0 hiba.
- A `sanitize` (backend fehérlista) minden mezőt védetten enged át → a szerkeszthető modalba is csak fehérlistás mezők (fuel: tip/litru/km/plata/suma; purchase: produs/plata/suma; közös: loc/data) kerülnek.
- **Nincs séma-változás**, nincs új szerver-modul, nincs új függőség.

---

## 2026-07-22 — ÚJ: sofőr menetlevél — bon (tankolás/vásárlás) fotózás → AI (Gemini) kiolvasás → új sor előtöltve

### Miért
A sofőrök gyakran útközben tankolnak vagy vásárolnak (mosás, gumi, olaj, autópálya-matrica stb.), és a menetlevélbe a bonrol kézzel kellett átvezetniük minden mezőt (helyszín, dátum, liter, összeg, fizetés-mód). Ez időt visz és hibalehetőség (elgépelt liter, rossz dátum). Kérés: fotózza le a bont, az AI olvassa ki, és a menetlevél Tankolások/Kiadások szekciójába egy előtöltött sor kerüljön — amit a sofőr átnéz és a többi mezővel együtt menti; a hiányzó mezők üresen maradnak.

### Mi történt
1. **Új backend handler `handlers/receiptScan.js` (`scanReceipt` RPC)** — a sofőr/admin/manager egy base64-esbe csomagolt bon-fotót vagy PDF-et küld; a handler bon-specifikus rendszer-prompttal hívja a Google Gemini-t (ugyanaz a modell-lánc mint a fuvar-inbound `reparse`-nál: `gemini-2.0-flash` → `-flash-lite` → `-2.5-flash` → `-2.5-flash-lite` → `-1.5-flash` → `-1.5-flash-8b`; 429/503 esetén automatikusan a következő modellre vált, mert minden modellnek külön napi ingyenes kerete van). A Gemini a bont a `kind: "fuel"|"purchase"` mezővel is besorolja (Motorină/AdBlue = fuel; minden más = purchase), és visszaadja a `loc`/`data (YYYY-MM-DD)`/`tip (Motorină|AdBlue)`/`litru`/`km`/`plata (Card|Cash|Flota Card|DKV)`/`suma`/`valuta`/`produs`/`confidence` mezőket. A handler **fehérlistán validál** minden érkező mezőt (`plata`/`tip` csak a menetlevél-űrlap opcióiból; `data` csak ISO YYYY-MM-DD; számokat számmá konvertál) — nem propagál "kreatív" Gemini-kulcsokat a kliensbe. Kapuk: bejelentkezés + `Sofer|Admin|Manager` szerep + `ai-kiolvasas` csomag-flag (a fuvar-inbound `reparse` gate-jével egyenlő) + `GEMINI_API_KEY` env. Base64-méret korlát 8 MB (mobil-fotó bőven belefér). Audit-naplózva (`receipt.scan`).

2. **Sofőr UI (`public/sofer.html` + `sofer.js`)** — a menetlevél 2. lépésén (⛽ Tankolások / 🛒 Kiadások) az „➕ Tankolás/Kiadás hozzáadása" gomb MELLÉ egy **narancs „📷 Bon szkennelés (AI)" gomb** került (kétnyelvű `data-i18n`). Koppintásra a rejtett `<input type="file" accept="image/*,application/pdf" capture="environment">` a natív kamerát/galériát nyitja. A kép **kliens-oldalon átméretezve** (max 1600px hosszú oldal, JPEG q=0.85, canvas) — a mobil-fotó (5–15 MB) is elfér a szerver 8 MB-os korlátjában, és a Gemini gyorsabban válaszol. Kiolvasás közben egy narancs „🔎 Bon feldolgozása AI-val…" sáv látszik. A válasz mezői a Gemini `kind`-jét követve **egy új `addAlimRow(f)` vagy `addAchRow(f)` sorba** töltődnek (a `sof.alim-*`/`ach-*` mezőkbe — pontosan úgy, mintha a sofőr kézzel írta volna be), majd `draftSave()` a piszkozatba menti — a sofőr átnézheti és javíthatja mielőtt beküldi a menetlevelet.

3. **i18n** — 6 új `sof.scan*` kulcs a `public/i18n.js`-ben (`scanReceiptFuel`/`scanReceiptPurchase`/`scanBusy`/`scanOk`/`scanFailed`/`scanReadErr`), RO-alap + HU.

4. **Regisztráció + cache-bust** — a `handlers/receiptScan` bekötve a `routes/execute.js` registry-be. Cache-bust: `sofer.html` `sofer.js?v=20260722scan` + `i18n.js?v=20260722scan`.

5. **Teszt (`tests/unit/receiptScan.test.js`, 12 eset)** — Gemini `fetch`-e mockolva: szerep-kapuk (sofer/admin/manager engedve, más tiltva; nincs bejelentkezés → tiltva), csomag-kapu (feature ki → tiltva), env-kapu (`GEMINI_API_KEY` nélkül → jelezve), fájl-validáció (rossz mimetype, üres, >8 MB), fuel + purchase kiolvasás fehérlistázva, `_sanitize` (ismeretlen `plata`/`tip`/nem-ISO `data`/nem-szám `confidence` mind kiszűrve), modell-lánc (mind 429 → érthető végső hiba; 400 → azonnal áll). **12/12 zöld → teljes suite 672 Jest zöld (43 skip valós DB-teszt).**

### Miért így
- **Nincs séma-változás** — a bon-fotó a menetlevél-piszkozatba egy új tankolás/vásárlás sorként érkezik; a szerver nem ment külön táblát a nyers képhez (a fotó a menetlevél-beküldéskor a meglévő `fuvarlevelek` folyamaton át kerülhet, ha kell — külön kör). Ez a leggyorsabb, legkevesebbet érintő megoldás.
- **A Gemini rendszer-promt bon-specifikus** — nem az `order-ai` (fuvar-megrendelés) prompt egy általánosítása, mert a bon-mezők (kind/litru/km/plata/tip/produs) mások, és a Gemini akkor a legpontosabb, ha egyértelmű, mit várunk. A modell-lánc + fetch pattern viszont a bevált (order-ai `gemini.js`) kód mintáját követi.
- **Csomag-kapu ugyanaz** (`ai-kiolvasas`) — az AI-kiolvasás egyetlen csomag-flag mögé rendezve; nincs új feature-flag, ami menedzselni kell.
- **A Gemini `kind`-je felülbírálja a gomb-választást** — ha a sofőr a „Vásárlás"-gombra koppintott, de az AI fuel-bonnak látja (vagy fordítva), a Gemini besorolását követjük. Így a rossz gombra koppintva sem raked el semmit.

### Regresszió-védelem
- **12 új Jest** (szerep/env/csomag-kapu + fájl-validáció + siker fuel/purchase + `_sanitize` + modell-lánc + azonnali-hiba). **Teljes suite 672 zöld** (require-sweep 125 zöld).
- A `sanitize` **fehérlistán** engedi át a mezőket → egy jövőbeli Gemini-modell-váltás sem szivárogtathat váratlan kulcsot a kliensbe.
- A kliens **kép-átméretezés** biztosítja, hogy a mobil-fotó ne blokkoljon a szerver 8 MB-os határánál (silent), és a Gemini inline-limitjéhez is bőven fér.

---

## 2026-07-22 — FIX: sofőr mobil-app „telefon-lock után nem működik, csak Kilépés+újralépés után" — visibility-alapú session-recovery + 8 órás idle-limit + főoldali auto-refresh

### Miért
Sofőrök jelezték: ha a telefon lockol/az app 30–60+ percig háttérben van, majd visszatérnek, az app „nem működik" — a kártyák üresek, kattintások nem történnek, csak akkor jön rendbe, ha manuálisan kijelentkeznek és újra belépnek. Két gyökér:
1. **Túl agresszív idle-timeout.** A közös `public/session-guard.js` 30 perc inaktivitás után kényszerkilépést dob (`doLogout('idle')`), de mobilon a `setInterval` háttérbe kerülve throttolódik (iOS/Chrome max. 1×/perc), és amikor a felhasználó visszatér, a döntés késve fut le — közben a képernyő-koppintás resetelheti a `lastActivity`-t → a kliens fut tovább „bejelentkezettként", miközben lehet, hogy a szerver-session már megszűnt. Sofőrre 30 perc egyébként is túl rövid (vezetés közben óráig nem koppint a kijelzőre).
2. **Nincs `visibilitychange` figyelő.** A tab feléledésekor sem az idle-döntés, sem egy „session még él?" ping nem futott le — a stale UI + esetleg halott szerver-session csak az első backend-hívásnál derül ki, de a `sofer.js` egyetlen fetch-je sem kezeli a 401-et (csak az induló `authMe` redirectel). Innen a „Kilépés → belépés = megoldás" tapasztalat.

### Mi változott
1. **`public/session-guard.js`** — új `visibilitychange` figyelő: amikor a tab újra láthatóvá válik (`document.visibilityState === 'visible'`), (a) azonnal ellenőrzi az idle-t → ha a limit fölött van, a szokásos `doLogout('idle')` fut (tiszta `/login?timeout=1` redirect); (b) különben egy csendes `authMe` pinget indít — ha a válasz `result: null` (a szerver-session megszűnt), azonnal `/login?timeout=1`-re irányít, hogy a sofőrnek NE kelljen manuálisan Kilépést nyomnia. `authPingInFlight` őr a duplikáció ellen. `IDLE_LIMIT_MS` mostantól konfigurálható: `window.VS_IDLE_LIMIT_MIN` (perc) felülírja az alap 30-at.
2. **`public/sofer.html`** — sofőr-app-specifikus felülírás: `<script>window.VS_IDLE_LIMIT_MIN = 480;</script>` a session-guard betöltése ELŐTT → 8 óra idle-limit (a szerver-cookie 7 nap; addig nem kényszerkilépés vezetés közben). A többi konzol (admin/manager/developer/utvonaltervezes/email-builder) marad az alap 30 percen — a mögöttük álló felhasználó folyamatosan a gépnél van, ott a szigorúbb kilépés indokolt.
3. **`public/sofer.js`** — új `visibilitychange` figyelő: a tab-visszatéréskor, ha a főoldal (`#sec-dash`) van előtérben, újratölti a kiosztott fuvarokat (`loadDashOrders`), a havi mini-statisztikát (`loadSoferMiniStats`) és a kiosztott jármű blokkot (`loadMyAssignedVehicle`) — így a friss adat azonnal látszik, nem a hátterezés előtti stale UI. 20 mp-es rate-limit (`_visRefreshLastAt`), hogy gyors tab-váltogatásnál ne köpködjön kéréseket. **A menetlevél-piszkozat / beírt űrlap NEM nulázódik**: csak `sec-dash`-en fut, más aloldalon nem.
4. **Cache-bust minden érintett HTML-en** — `session-guard.js` régi `?v=20260614qa` → `?v=20260722sess` mind a hat oldalon (`sofer.html`, `admin.html`, `manager.html`, `developer.html`, `email-builder.html`, `utvonaltervezes.html`), hogy a fejlesztést mindenki friss verzióval kapja. `sofer.html` `?v=20260721dashnum` → `?v=20260722sess`.
5. **Nem érintett**: a szerver-oldali `express-session` (7 napos cookie), a `handlers/auth.js` `authLogout`, a `middleware/pageGuard.js` — mindegyik változatlan. A javítás tisztán kliens-oldali. **702 Jest zöld** (a session-guard tisztán DOM-oldal, nem tesztelt egységként; a szerver oldali auth/session tesztek érintetlenek).

---

## 2026-07-22 — Sofőr főoldal mini-statisztika: diurna csempe kivéve (csak Admin/Manager látja); 3 csempe egymás mellett szorosan + ~15%-kal magasabb

### Miért
A sofőr havi mini-statisztikáján 4 csempe volt (LEZÁRT / KM / DIURNA / TANKOLVA). A diurna napok száma pénzügyi/elszámolási információ — a sofőr főoldalán feleslegesen látszott. A kérés: a diurnát csak Admin/Manager lássa, a menetlevélen (PDF-ben) továbbra is szerepeljen mint eddig — csak a sofőr saját PDF-nézetéből tűnjön el.

### Mi változott
1. **`public/sofer.js` `loadSoferMiniStats`** — a `tile('🗓️', ..., 'statDiurna', ...)` sor eltávolítva; a `sof-mstat-grid` mostantól 3 csempét renderel: LEZÁRT / KM / TANKOLVA. A `getMySoferStats` handler változatlan (a diurna adat továbbra is jön a válaszban, csak nem jelenítjük meg — a sofőr statisztika-jogosultsága nem változik, más felületet nem érint).
2. **`public/sofer.css` `.sof-mstat-grid`** — `grid-template-columns: repeat(2, 1fr)` → `repeat(3, 1fr)`, `gap: 8px` → `4px` (szoros egymás mellett). `.sof-mstat` `padding: 9px 6px` → `14px 5px` — ~15%-kal magasabb csempe, hogy a TANKOLVA prev-sorok (múlt hó, e havi átlagfogyasztás, opcionális warn) kényelmesen kiférjenek. A csempe többi tokene (border-radius, akcentek, tipográfia, `.sof-mstat-prev`/`.sof-mstat-warn`) érintetlen.
3. **`routes/soferApi.js` `/api/pdf-download/:id`** — a menetlevél HTML/PDF a `Diurnă externă:` + `Diurnă internă:` sort mostantól csak akkor rendereli, ha a néző NEM sofőr (`isSofer` már meg volt: `req.session.user.pozicio === 'Sofer'`). Admin/Manager (diszpécser) a saját cége bármely menetlevelén továbbra is látja — a menetlevél többi mezője (útvonal-pontok, tankolások, kiadások, fogyasztás, mentések) minden szerepnek változatlan.
4. **A diurna kalkuláció változatlan** (`routes/soferApi.js` `/api/fuvarlevel-save` a `calculateDiurna(indulasDt, erkezesDt, hataratok)`-ból tölti a `diurna_externa`/`diurna_interna` oszlopokat). A sofőr menetlevél-űrlapján az „Út időpontjai" + „Határátlépések" szekció + `#diurnaPreview` (a rövid „🕐 Út: dep → arr · N nap · X határátlépés" trip-összegző) érintetlen — ezek a kalkuláció bemeneti mezői, nem diurna-értéket mutatnak.
5. **Regresszió-védelem** — a `tests/integration/fuvarlevelek-db.test.js` `GET /api/pdf-download/:id` tesztjei Admin-ként futnak → a `'zile'` felirat továbbra is megjelenik a PDF-ben (nincs teszt-módosítás). A `sofer-mini-stats.test.js` a handler adat-alakját teszteli, nem a UI csempéket, ezért érintetlen. Cache-bust: `sofer.html` `?v=20260721dashnum` → `?v=20260722diurna` (mind CSS, mind JS).

---

## 2026-07-22 — FIX: sofőr átlagfogyasztás (`avg_curr`/`avg_prev`) PER-TÉTEL DÁTUM szerint — konzisztens a UI-n megjelenő TANKOLVA-val

### Gyökér

A **2026-07-21-i per-tétel dátum** bevezetése után (menetlevél tankolás/vásárlás sorai
külön naptáras `data` mezőt kaptak, és a `getFuelStats`/`getPurchaseStats` per-tétel
dátum szerint bucketolt), a sofőr főoldali **TANKOLVA csempéjén** megjelenő e havi
átlagfogyasztás (`avg_curr`) inkonzisztens értéket adott a mellette megjelenő
**TANKOLVA liter-értékkel** (`tl_curr`):

- **`tl_curr` (kijelzés — HELYES):** per-tétel dátum szerint bucketolva — a
  júliusi menetlevélbe utólag beírt június-dátumú tétel a **júniusi kosárba** kerül.
- **`avg_curr` képlet — HIBÁS volt:** a `calcAvg` `tanked`-e a menetlevél TELJES
  `alimentari`-tömbjét összegezte (`fls.reduce(SUM(litru))`), **függetlenül** a
  tételek per-tétel dátumától → a júliusi menetlevélbe utólag beírt júniusi
  tankolás is bekerült a júliusi képletbe → **hamisan magas L/100km**.

**Peto konkrét esete** (7215 km, TANKOLVA: 2018 L, kijelzett avg: **36.6 L/100km**):
- Egyszerű arány: 2018/72.15 = 27.97 L/100km
- Kijelzett: 36.6 → a képlet ~2640 L-lel számolt (~620 L eltérés)
- Ez pontosan az inkonzisztencia jele: a `tl_curr` a július-dátumú tételekre szűrt
  (2018 L), a képlet viszont a menetlevél összes tételét beszámolta (~2640 L,
  beleértve a júniusi dátumú vagy más hónapba tartozó tételeket).

### Fix (`handlers/statisticsHandlers.js`)

Mindkét érintett handler `calcAvg` képlete új opcionális `tanked` paramétert kapott
— ha megadva, azt használja tanked-nek (ez a per-tétel dátum szerint bucketolt
liter-érték, ugyanaz mint a UI-n megjelenő TANKOLVA), különben fallback = a régi
menetlevél-alimentari SUM (backward-compat, régi hívók).

1. **`getMySoferStats` `calcAvg`** — új opcionális `tanked` paraméter. A két
   hívási hely (`avg_prev`/`avg_curr`) most explicit átadja a fő-ciklusban már
   helyesen kiszámolt `tl_prev`/`tl_curr` értéket → a képlet és a UI ugyanazt a
   liter-értéket használja.
2. **`getSoferConsumptionOverview` `calcAvg`** — ugyanaz a paraméter-bővítés,
   plusz új helyi `_bucketWaybillLiters(fl)` / `sumBucketLiters(fls)` segéd, ami
   sofőrönként bucketolja a menetlevelek `alimentari` tömbjeit per-tétel dátum
   szerint (a `getMySoferStats` fő-ciklusával azonos szemantika: nem-átívelő
   waybill → dátumozott tétel a saját hónapjához, dátum nélküli → érkezés-hónap;
   átívelő → dátumozott tétel a saját hónapjához, dátum nélküli → napok szerinti
   arányos fallback). A `calcAvg` mindkét hívása most a bucketolt `curr`/`prev`
   értéket kapja `tanked`-ként.

### Nem érintett

- A `tl_curr`/`tl_prev` mezők értéke változatlan — csak az `avg_curr`/`avg_prev`
  képletbe kerülnek most helyesen bekötve.
- A `getFuelStats` (jármű-oldali fogyasztás) képlete változatlan — az menetlevél-
  alapú `motorina_folosit / total_km` aggregátumot mutat, ami önmagában
  konzisztens (`f.eff_date` szerint).
- A `motorina_folosit` mentése (menetlevél `cant_inc + total_alim - cant_sf`)
  változatlan — az adattárolás alsóbb szintjén NEM avatkozunk be.

### Teszt

- **`tests/integration/sofer-mini-stats.test.js`** — új eset (18. teszt):
  „PETO-ESET: júl. menetlevél jún.-dátumú tétellel — avg_curr per-tétel dátum
  szerint, NEM a teljes alimentari-SUM". 7215 km + 2 tankolás (500 L jún.
  28-i + 2018 L júl. 10-i dátummal). A régi buggy képlet ~34.90 L/100km-t
  adott (2518 L tanked), az új helyes érték ~27.97 L/100km (2018 L tanked).
- **`tests/integration/sofer-consumption-overview.test.js`** — új eset (9.
  teszt): ugyanaz a Peto-eset admin cross-sofőr panelben. Egységes viselkedés.
- **703 Jest zöld** (700 → 703, 43 skip valós-DB nélkül).



### Cél

Négy új, adott adatokból származó statisztika a rendszerben (a felhasználó
kérésére) + a Sofőrök / Járművek / Ügyfelek statisztika-táblák bővítése
**kereső mezővel** és **2 sor összehasonlítási** UI-val.

### Új szerver-handlerek (`handlers/statisticsHandlers.js`)

Mind `_isAdminOrManager` kapu + `company_id`-szűrt + paraméteres SQL,
automatikusan bekötve a `routes/execute.js` registry-en át.

- **`getVehicleIdleStats`** — Jármű állásidő (üres napok fuvarok közt):
  ablak-függvénnyel (LAG) az előző Finalizat `finalized_at` → következő
  aktív fuvar `data_incarcare` pozitív különbségeinek átlaga, össze és
  max járművenként. Az időszak-szűrő a következő fuvar `created_at`-jére.
  Járművek fülre.
- **`getServiceForecast`** — Szerviz-előrejelzés (esedékesség hetekben):
  az utolsó `vehicle_service_log.next_due_km` + jármű utolsó 90 napos
  menetlevél-km átlaga + GPS hó-vég snapshot `mileage`-ből. Sürgős (≤2
  hét), figyelmeztető (≤6 hét), normál — kliens színez. Járművek fülre.
- **`getOrderFunnel`** — Fuvar-státusz funnel (kiírt → felrakóhoz →
  felrakva → lerakóhoz → leürít) + minden lépés közti átlagos idő
  percben/órában, a 4 új milestone-időbélyeg (`sosit_incarcare_at` /
  `incarcat_at` / `sosit_descarcare_at` / `descarcat_at`) alapján. SLA
  fülre.
- **`getCarrierApAging`** — Alvállalkozói AP-öregítés (0-30/31-60/60+
  nap) a `carrier_invoices`-ból, effektív esedékesség `due_date` →
  `issue_date+30` → `created_at+30` fallback lánccal. Pénzügyi jog-védett
  (`_canSeeFinance`); legrégebbi kintlévő szállítói számlák listája
  (max 200). Pénzügy fülre.

### Kliens — közös kereső + összehasonlítás segédek

`public/stats.js` — új moduláris helper (`_stCmpState` map + 5 függvény):

- **`stCompareToolbarHtml(pane, placeholder)`** — a tábla fejlécében
  kereső input + kijelölés-info + „🆚 Összehasonlítás" gomb.
- **`stCompareCellHtml(pane, key)`** — soronkénti checkbox-cella (első
  oszlop, `data-cmp-pane` + `data-cmp-key`).
- **`stCompareInit(pane, cfg)`** — a load() után hívva; a kereső
  eseményt felteszi (`data-cmp-label` alapú kliens-szűrés a
  `tr[data-cmp-key]` sorokra) + a delegált checkbox-kezelést a
  `box._stCmpBound` flag-gel EGYSZER regisztrálja, max 2 sort enged,
  a 3.-at visszaveszi (toast).
- **`openCompare(pane)`** — overlay-modal, metrikánként párhuzamosan
  mutatja a két entitást (érték + Δ, jobbik zöldre színezve;
  `higherIsBetter:false`-val a fogyasztás/RON-költség „kevesebb a jobb";
  `noWinner:true` szöveges cellához).
- Bekötés: **Sofőrök** (`loadDrivers` — 9 metrika: fuvarok/lezárt/
  bevétel/km/L100km/üzemanyag/vásárlás/diurna/menetlevél), **Járművek**
  (`loadVehiclesStats` — 9 metrika: fuvarok/lezárt/bevétel/EUR-km/
  km/üzemanyag/szerviz/L100km/névleges), **Ügyfelek** (`loadClients` —
  4-6 metrika finance-jogtól függően).

### Új panelek a meglévő pane-eken

- **Járművek pane**: „💤 Állásidő" + „🔧 Szerviz-előrejelzés" — a Top
  chart alatt, alul a meglévő GPS-km panelekhez sorolva.
- **Pénzügy pane**: „🧾 Alvállalkozói AP-öregítés" — a fuvar-profit
  panel alá.
- **SLA pane**: „🔻 Fuvar-státusz funnel + átlagos idők" — a KPI-sáv
  alá. Progressbar-vizu (bal→jobb csökkenő) + %-os konverzió az előző
  lépéshez + `fmtDuration` perc/óra/nap az átlagos idő-mezőknél.

### i18n

~30 új kulcs RO-alap + HU:
- `st.ve.pIdle`/`gapCount`/`avgIdleDays`/`totalIdleDays`/`maxIdleDays`/`idleHint`
- `st.ve.pService`/`currentKm`/`nextDueKm`/`nextDueDate`/`monthlyKm`/`dueIn`/`dueNow`/`weeks`/`serviceHint`
- `st.fin.pCarrierAp`/`noCarrierAp`/`cInvoice`/`cAmount`/`cIssue`/`daysShort`/`carrierApHint`
- `st.sla.pFunnel`/`stKiirt`/`stFelrakohoz`/`stFelrakva`/`stLerakohoz`/`stLeurit`/`avgLbl`/`totalTime`
- `st.cmp.*` — közös: `search`/`searchDriver`/`searchVehicle`/`searchClient`/`btn`/`selected`/`max2`/`title`/`metric`

Cache-bust: `stats.js?v=20260722cmp`.

### Tesztek

Új: `tests/integration/stats-new-handlers.test.js` — 10 mock-eset:
- Szerep-kapu (Sofer NEM hívhatja mind a 4 handlert).
- `getVehicleIdleStats` visszaadja a jarmuvek listát + company_id
  kényszerítve.
- `getServiceForecast` sürgős/figyelmeztető helyesen jelölve; rendezés
  sürgős-elöl.
- `getOrderFunnel` funnel + lepesek válasz-alak; null-átlag is átmegy.
- `getCarrierApAging`: Manager pénzügyi jog nélkül → `forbidden:true`;
  Admin: aging + lista visszaadva.

**700 Jest zöld** (690 → 700; valós Postgres 16-tal + mock).

### Deploy

Fly.io szerver-restart (nincs migráció) + böngésző hard refresh a
cache-bust érvényesítéséhez.

---

## 2026-07-21 — Sofőr főoldal: elvégzett + parkolt/raktári fuvar CSAK a menetlevélbe kerül + fuvar-kártyák sorszámmal (#1..N) + összecsukott fejléc = szám + felrakás dátuma + felrakási hely

### Gyökér

Két összefüggő UX-igény:
1. A `Finalizat` (elvégzett) fuvar eddig a sofőr **főoldalán** is látszott a
   teljesítés utáni türelmi ideig (0 menetlevélig „örökké", 1× után 3 nap,
   2× után 15 perc). Ugyanígy a `Parkolt`/`Raktarban` (áru-leadás) fuvar is
   ott maradt a főoldalon, ha az `email_sofer` még a sofőrre mutatott. A
   sofőr főoldalon már lezárt/leadott fuvarokkal találkozott — a **kész +
   leadott fuvar helye a menetlevél**, nem a főoldal.
2. Az összecsukott fuvar-kártya csak a `felrakó → lerakó` címeket mutatta,
   sorszám nem volt → a sofőr nem látta, hányadik fuvarát kell csinálnia.

### Változtatás

**`handlers/orders.js` `getMySoferOrders`** — a `dash_visible` szigorodott:
mostantól CSAK a **valóban élő** aktív fuvar (`Alocat`, `In Curs`) látszik
a főoldalon; a `Finalizat` + `Parkolt` + `Raktarban` mind `dash_visible=false`
(függetlenül a menetlevél-számtól és a `finalized_at` időtől). A
`waybill_visible` (menetlevél-picker) logikája **változatlan** — a
lezárt/leadott fuvar ott a mentett menetlevélig / 3 napig / 15 percig
továbbra is kiválasztható (a Parkolt/Raktarban továbbra is `true`
horgonnyal).

**`public/sofer.js` `loadDashOrders`** — a szűrt aktív listát megfordítjuk
(szerver `created_at DESC` → kliens ASC, legrégebbi fuvar = #1), és a
`renderFuvarCard(o, idx)` 1-alapú `idx`-et kap. Így új kiosztás nem üti át
a meglévő fuvarok sorszámát: a régiek maradnak (#1, #2), az újak a végére
kerülnek (#3, #4, #5). Amikor egy fuvar lezárul (Finalizat / Parkolt /
Raktarban), kiesik a listából — a következő kiosztás így újra 1-től számoz
(nem `#5,#6,#7`, hanem `#3,#4,#5` példa: 4 aktívból 2 lezárul → maradék
2 = #1,#2 → új 3 kiosztás = #3,#4,#5). A kliens-oldali defenzív fallback
(dash_visible mező hiányában) is szigorodott: csak `Alocat`/`In Curs`.

**`public/sofer.js` `renderFuvarCard`** — az összecsukott fejléc új
felépítése: `#N` badge + `📅 felrakás dátuma` + `📍 felrakási hely` + `▾`.
A lerakó és minden további részlet (ügyfél, cégek, dátumok, állomás-idővonal,
UIT/leadás gombok) marad a kinyíló részben (kattintásra → változatlan). A
felrakás dátumát a meglévő `fmtFuvarDay(data_incarcare)` formázza.

**`public/sofer.js` `loadDocOrderOptions`** — a Feltöltött iratok fuvar-
választója átvált `dash_visible`-ről `waybill_visible`-re, hogy a
nemrég lezárt fuvarhoz utólag POD/CMR fotót is csatolni lehessen
(különben a szigorúbb főoldal-szűrő ezt is elrejtette volna).

**`public/sofer.css`** — új `.fuvar-num` szám-badge (kék `--sof-primary`
kör, fehér 12px félkövér); a `.fuvar-destination` `flex`-re vált (szám +
szöveg + nyíl egy sorban); `.fuvar-headtxt` `flex: 1 1 auto` a hosszú
felrakási cím elipszisezéséhez.

### Teszt

`tests/integration/db-orders.test.js` — a régi „Finalizat menetlevél
nélkül SOSEM tűnik el" eset a `dash_visible`-re már nem érvényes; helyette
elkülönített `dash_visible` (csak aktív) + `waybill_visible` (menetlevél-
horgony) elvárás-blokk (`CMD-A/P/R/FN/FO/FW`). **647 Jest zöld**
(41 suite / 43 skip DB nélkül). Cache-bust `sofer.css/js?v=20260721dashnum`.

### Fájlok

`handlers/orders.js` (dash_visible egyszerűsítés + komment),
`public/sofer.js` (loadDashOrders reverse + idx, renderFuvarCard(o,idx)
új fejléc, docs picker → waybill_visible),
`public/sofer.css` (`.fuvar-num` badge + `.fuvar-destination` flex),
`public/sofer.html` (cache-bust),
`tests/integration/db-orders.test.js` (elvárás-frissítés),
`CHANGELOG.md` + `CLAUDE.md`.

---

---

## 2026-07-21 — Menetlevél: tankolás/vásárlás per-tétel DÁTUM (naptár-választó, mai alapérték) → statisztika is per-tétel dátum szerint

### Gyökér

A menetlevél tankolás (`alimentari`) és vásárlás (`achizitii`) sorai eddig
egyetlen szabadszöveges „Locație & Dată" mezőt kaptak, dátum-mező nem
tartozott a tételhez. Emiatt egy átívelő menetlevélben (pl. jún. 28 → júl. 3)
a júniusi tankolás a júliusi statisztikába csúszott (a hónap-szűrés a
menetlevél `eff_date`-je alapján történt), és a sofőr havi mini-statisztikája
a tankolt litert **napok szerint arányosan** bontotta a két hónap közt.

### Változtatás

**Sofőr menetlevél űrlap** (`public/sofer.html`+`sofer.js`): a régi „Locație
& Dată" szövegmező **szétvált**: `Locație` (szabadszöveg) + **`Data`**
(natív `type="date"` naptár-picker). Alapérték a **mai (helyi) dátum**, óra
NINCS. A `draftSave` / `soferCollectFull` / `submitFuvarlevel` gyűjtő
tömbök a `data` mezőt is beszúrják (backward-compatible: hiányzó `data`
= üres string). A `sof.alimLocPh` placeholder „pl. Győr"-ra egyszerűsödött
(a dátum kikerült).

**Admin/Manager menetlevél-szerkesztő** (`public/console-shared.js`
`feRowAlim`/`feRowAch`): új `type="date"` oszlop, közös `_feTodayLocalDate`
alap, meglévő értéket visszaállít; `saveFuvEdit` beolvassa a `data` mezőt
(`.fe-a-data`/`.fe-c-data`).

**PDF export** (`routes/soferApi.js` `/api/pdf-download/:id`): Alimentări +
Achiziții táblák új „Data" oszloppal (`Loc | Data | …`); `_fmtItemDate`
YYYY-MM-DD-re vágja a tárolt értéket.

**Statisztika per-tétel dátum szerint** (`handlers/statisticsHandlers.js`):
- `getFuelStats`, `getPurchaseStats`: közös
  `ITEM_DATE = COALESCE(NULLIF(elem->>'data','')::date, f.eff_date::date)`
  kifejezéssel szűr/csoportosít — a hónap-bontás mostantól a tétel saját
  dátuma szerint. Régi (dátum nélküli) tétel fallback: menetlevél `eff_date`.
- `getMySoferStats`: a tankolt liter tétel-alapon sorolódik a jelen/előző
  havi kosárba. Nem-átívelő menetlevélben is: ha egy tétel dátuma más
  hónapba esik (pl. utólag rögzített), a helyes hónap kosarába kerül.
  Dátum nélküli tétel = napi arány / eff-hónap fallback. Diurna + km
  változatlanul (nincs per-tétel dátum ezekhez).

Adatbázis-változás nincs (a JSONB már eleve tetszőleges kulcsokat őriz).

### Teszt

`tests/integration/sofer-mini-stats.test.js` — 3 új eset a per-tétel
dátum-viselkedésre (átívelő tétel-alapú 400 jún./300 júl., dátum nélküli
tétel napi arány fallback, utólag beírt más-hónapos tétel). **647 Jest
zöld** (644 → 647).

### Deploy

Fly.io szerver-restart (nincs migráció) + böngésző hard refresh (cache-bust
`?v=20260721itemdate` a `sofer.js`/`console-shared.js`-hez).

---

## 2026-07-18 — Ideiglenes WhatsApp-alapú chat: sofőr → cég WhatsApp, manager → sofőr WhatsApp

A belső Firebase-alapú chat átmenetileg **WhatsApp-átirányításra** vált. A cél,
hogy a sofőrök egy kattintással a manager/admin által beállított cég
WhatsApp-számára jussanak (natív app vagy WhatsApp Web nyílik), a manager/admin
oldalon pedig a chat fül a sofőrjeit listázza, kattintásra pedig az adott
sofőr saját `users.tel` számára nyitja a WhatsApp-ot. A régi Firebase-chat
kód érintetlen — csak nincs meghívva, így könnyen visszaállítható.

- **Migráció** `db/company-whatsapp-chat.sql` (idempotens): `companies.whatsapp_number VARCHAR(30)` — a manager/admin által beállított WhatsApp-szám. NEM módosítjuk a meglévő `companies.telefon` mezőt (az a cég kapcsolattartó telefonja, más lehet, mint a sofőrökkel operatív számra).
- **`handlers/whatsappChat.js`** (ÚJ, regisztrálva a `routes/execute.js`-ben) 3 RPC:
  - `getCompanyWhatsapp` — Admin/Manager/Sofer, olvasás; `company_id`-szűrt; normalizált (csak számjegyek) számot ad vissza vagy `null`-t.
  - `saveCompanyWhatsapp` — Admin/Manager, írás; E.164 normalizálás (7–15 számjegy), üres → törlés (NULL), audit (`company.whatsapp_save`).
  - `listDriversForWhatsapp` — Admin/Manager, csak SAJÁT cég belső sofőrjei (`pozicio='Sofer' AND COALESCE(blocked,false)=false`); a válasz `tel_normalized` mezője a WhatsApp-nyitóhoz.
  - Belső segéd `_normalizePhone` **nem-enumerable exportként** — a `routes/execute.js` `Object.assign` registry-je NEM veszi föl, `/api/execute`-en át NEM hívható (regressziós teszttel is fedve).
- **Sofőr oldal** (`public/sofer.html` + `sofer.js`): a chat nav-kártya `onclick`-je `openWhatsAppFromChatCard()` — a szerverről kéri a cég számát és a `wa.me/<szám>`-ra ugrik (mobilon natív app, weben WhatsApp Web). Ha nincs beállítva: barátságos jelzés + a `sec-chat` pane belül is látszik a hint. A régi `initFirebaseChat` HÍVÁS eltávolítva (a függvény érintetlen).
- **Admin/Manager oldal** (`public/console-shared.js` + `admin.js`/`manager.js`): a `chatPane` div-be dinamikusan injektálódik két kártya — (1) „Cég WhatsApp száma" kártya (mentés/törlés Admin/Managernek), (2) sofőr-lista (avatar + név + telefon; kattintva `wa.me/<sofer_tel>` új tabon). Az `initFirebaseChatPanel` HÍVÁS mindkét szerep-JS-ben eltávolítva (a függvény érintetlen); a `loadTab('chat')` hívja az új közös `loadWhatsappChatPane()`-t.
- **i18n** (`public/i18n.js`, RO-alap + HU): új `sof.wa*` kulcsok (átirányítás-cím/hint/gomb/hibaüzenetek) + `wa.*` kulcsok (kártya-címek, telefonmező-címke, „nincs sofőr"/„nincs telefon" jelzések).
- **Teszt** `tests/integration/whatsapp-chat.test.js` (16 új eset): `_normalizePhone` határesetek (7/15 jegy, +/szóköz/kötőjel eltűnik, túl rövid/hosszú → null); szerep-kapu (Sofer NEM írhat/nem listázhat, bejelentkezés nélkül 401); `company_id` szűrés a SELECT/UPDATE-ben; érvénytelen tárolt szám → `null` a válaszban; üres bejövő szám → törlés (NULL írás); registry-védelem (`_normalizePhone` nem hívható `/api/execute`-en át — „Functie necunoscuta"). **644 Jest zöld** (628 → 644).
- **Cache-bust:** `admin.html`/`manager.html` `?v=20260718wa`, `sofer.html` `?v=20260718wa`.

---

## 2026-07-18 — Fuvarkezelés: Törölt fuvarok almenü + mező-autocomplete + auto-szakasz eltávolítva

Három admin/manager UX-javítás egy körben a fuvar-modulhoz.

1. **🗑️ Törölt fuvarok almenü.** A `comDelete`-tel törölt (`Anulat`) fuvarok
   mostantól **eltűnnek a fő fuvarlistából** (a `handlers/orders.js` `comList`
   `WHERE o.company_id = $1 AND o.status <> 'Anulat'`), és egy külön
   „**🗑️ Törölt fuvarok**" almenüben jelennek meg (Fuvarok csoport, admin +
   manager). A pane a `getCancelledOrders` handlerből (cégre szűrt, csak
   Anulat, Admin/Manager) tölti az adatot; minden sor „↩️ Visszaállítás"
   gombbal jár, ami a `restoreOrder(id)`-vel `Anulat → Disponibil` állapotra
   hozza (audit, granulált jog: Manager csak `orders_delete` engedéllyel).
   `feature-catalog.js` új kulcs: `orders-deleted` (developer ki/be
   kapcsolhatja). i18n: `nav.ordersDeleted`, `del.*` (RO-alap + HU).

2. **📝 Mező-autocomplete a fuvar-kiíráson és a szerkesztőben.** Minden
   szöveges mezőnél (Ügyfél, Referencia, Felrakási/Lerakási cég, Külső sofőr
   neve/cége/telefonja + szerkesztőben Rakodás/Lerakás helye) gépeléskor a
   cég eddigi (nem Anulat) fuvarjaiba **ugyanabba a mezőbe** már beírt egyedi
   értékek jelennek meg legördülőben — a mintát a menetlevél-szerkesztő
   `getFuvarlevelFieldSuggestions`-ból örököltük. Új handler
   `getOrderFieldSuggestions` (Admin/Manager, cégre szűrt, mezőnként max 300
   érték); kliens: `data-sg` attribútum a mezőkön + globális, delegált
   `data-sg` handler `public/console-shared.js`-ben, ami a body-hoz fűzött
   DD-t (`_feSgDD`) újrahasznosítja (fuvar-modálon belül a menetlevél
   szuggeszcióit adja, kívül a fuvar-adatokat). `ocSgLoad()` előmelegítés
   `loadOrders`/`loadOrderFormData`-ból, így az első fókusz azonnal kínál.

3. **➖ Auto-szakasz eltávolítva.** A `handlers/orders.js` `comCreate`,
   `bulkCreateOrders` és a `routes/inbound-orders.js` `/approve` út **NEM**
   hoz létre automatikusan kezdő `order_legs` sort — a fuvar egyetlen INSERT-
   tel jön létre; szakasz csak explicit „➕ Szakasz" gombra (`addOrderLeg`)
   keletkezik. A `syncOrderTopFromActiveLeg` viselkedése nem változott:
   0 szakasz esetén a top-szintű `orders.*` marad az igazságforrás; szakasz-
   felvételkor a top a legutolsó szakaszra állítódik (visszafelé kompatibilis).

**Tesztek:** `tests/integration/db-orders.test.js` frissítve az új
semantikára (nincs auto-leg; a deleteOrderLeg-teszt 2 explicit `addOrderLeg`-
gel indul, a top-visszaesés így verifikálható). **627 Jest zöld**.

---

## 2026-07-18 — Statisztika Sofőrök: km-oszlopok is a fogyasztás-összehasonlításban (E havi km, Múlt hó GPS/leadott)

A sofőr főoldali mini-csempéin megjelenő „teljes hó: X / leadott: Y" km-értékek és
az „e havi + múlt havi átlagfogyasztás" mostantól a manager/admin
**Statisztika → Sofőrök → ⛽ Fogyasztás összehasonlítás** panel táblájában is
láthatók — sofőrönként, egyben áttekinthetően.

1. **`handlers/statisticsHandlers.js` `getSoferConsumptionOverview`** kiegészítve:
   sofőrönként új mezők a válaszban — `km_curr` (jelen havi menetlevél-alap
   total_km összeg érkezés-hó horgony szerint), `km_prev` (múlt havi menetlevél-
   alap, ugyanaz), `km_prev_gps` (múlt havi GPS-alap „teljes hónap": a sofőrhöz
   kiosztott járművek prev / prev-prev hó-vég snapshotjainak deltájának összege
   — `gps_month_end_snapshots`). A menetlevél-query a `total_km` mezővel bővítve;
   a GPS-delta a már betöltött `snapMap`/`snapMapPP` + `platesByEmail` map-ekből
   számol → nincs új query. `company_id`-szűrés, `_isAdminOrManager` kapu, sofőr
   NEM éri el.
2. **`public/stats.js` `loadDrivers`** — a fogyasztás-összehasonlítás tábla 3
   új oszloppal bővül az avg oszlopok elé: **E havi km**, **Múlt hó — teljes
   (GPS)**, **Múlt hó — leadott**. Ha a GPS-alap > 5%-kal nagyobb, mint a
   leadott (menetlevél-alap), a „teljes (GPS)" cella narancsszín + `+X%` badge
   → jelzi, hogy hiányzó menetlevél lehet. A meglévő sofőr-teljesítmény tábla
   (`getDriverStats`, időszak-szűrős) érintetlen.
3. **`public/i18n.js`** — 6 új kulcs (RO-alap + HU-váltó): `st.dr.cKmCurr`,
   `st.dr.cKmCurrTip`, `st.dr.cKmPrevGps`, `st.dr.cKmPrevGpsTip`,
   `st.dr.cKmPrevWb`, `st.dr.cKmPrevWbTip` (a tooltip elmagyarázza a forrást).
4. **Teszt** `tests/integration/sofer-consumption-overview.test.js` — 3 új eset:
   (a) `km_curr`/`km_prev` menetlevél total_km összegzés érkezés-hó horgony
   szerint; (b) `km_prev_gps` kiosztott járművek delta-összege rendszám-
   normalizálással (pl. „B 111" ↔ „B111"); (c) `km_prev_gps = 0`, ha csak az
   egyik snapshot van meg. **627 Jest zöld** (624 → 627).

---

## 2026-07-18 — Sofőr-fogyasztás cross-comparison a Statisztika oldalon (manager/admin only)

A Statisztika → Sofőrök oldalra új szekció került: **⛽ Fogyasztás összehasonlítás
(L/100km)** — minden belső sofőr e havi + előző havi átlagfogyasztása egy
táblázatban, cég-átlaggal és eltérés-oszloppal. A > **2.5 L/100km** cég-átlagtól
való eltérésű sofőrök **narancs háttérrel + ⚠️** kiemelve, rendezés eltérés-
csökkenő sorrendben. **Sofőr NEM éri el** ezt az adatot (csak Admin/Manager).

1. **`handlers/statisticsHandlers.js` `getSoferConsumptionOverview`** (ÚJ,
   `_isAdminOrManager` kapu) — a cég belső Sofer-userjeire aggregátumos
   avg_curr + avg_prev + avg_diff számítás ugyanazzal a képlettel, mint a
   `getMySoferStats` ((`start_tank + tankolt − end_tank) × 100 / km`).
   GPS-elsőbbség (snapshotok) → menetlevél-fallback. Válasz: `sofers[]` +
   `company_avg` + `threshold: 2.5`. Sofőrönként `deviation_from_avg` +
   `deviates` (bool). Rendezés: kiemeltek elöl.
2. **Kliens (`public/stats.js` `loadDrivers`)** — a meglévő sofőr-teljesítmény-
   tábla ALÁ új panel: „⛽ Fogyasztás összehasonlítás (L/100km)". Fejlécben
   a cég-átlag + eltérés-küszöb, táblában sofőrönként: e havi átlag / múlt
   havi átlag / hó-közti eltérés / cég-átlagtól való eltérés (⚠️ ha
   deviates). Deviates sorok narancs háttérrel + félkövér narancs eltérés-
   érték. Best-effort: hiba esetén szimplán nem jelenik meg (a régi
   tábla látszik).
3. **i18n** új kulcsok (RO+HU): `st.dr.pFuelCompare`, `st.dr.pFuelCompareAvg`,
   `st.dr.pFuelCompareThr`, `st.dr.cAvgCurr`, `st.dr.cAvgPrev`, `st.dr.cAvgDiff`,
   `st.dr.cDevFromAvg`. Cache-bust `stats.js` `?v=20260718fuelx`.
4. **Teszt (`tests/integration/sofer-consumption-overview.test.js`)** —
   szerep-kapu (Sofer tiltva, Admin/Manager átmegy), üres sofőrlista,
   két sofőr eltérő avg-gel (cég-átlag + deviates flag helyes), nagy
   eltérés (mindkettő deviates, rendezés). **624 Jest zöld** (619 → 624).

## 2026-07-18 — Sofőr TANKOLVA csempe: átlagfogyasztás L/100km + anomália-figyelmeztetés

A sofőr TANKOLVA csempéjén két új sor jelenik meg: **e havi eddigi átlag** (a
legutolsó menetlevél km/tankolásig) és **múlt hó átlag** (a teljes előző hó).
Ha az érték kívül esik a 20–38 L/100km sávon, VAGY a két hó közti eltérés
> 4.5 L/100km, a csempe alján figyelmeztetés jelenik meg. A manager külön push
+ notification-t kap, ha az eltérés > 2.5 L/100km.

**Képlet** (mindkét ág): `(start_tank + tankolt − end_tank) × 100 / megtett_km`

1. **`handlers/statisticsHandlers.js` `getMySoferStats`** — új
   `avg_curr`/`avg_prev`/`avg_diff` mezők a válaszban, plusz `warn_range` (érték
   <20 vagy >38), `warn_diff` (|Δ| > 4.5, sofőr), `manager_warn_diff` (|Δ| > 2.5,
   manager). Új: menetlevél query kiegészítve `cant_inceput`/`cant_sfarsit`
   mezőkkel; snapshot query kiegészítve `fuel_level`-lel; snapMap/snapMapPP
   most `{mileage, fuel_level}` objektumot tárol.
2. **Adatforrás-szabály:**
   - **GPS-elsőbbség**: prev-prev-hó-vég snapshot (start_tank/km) + prev-hó-vég
     snapshot (end_tank/km, ill. jelen hónál a legutolsó menetlevél end);
     tankolt SUM az alimentari-ból.
   - **Menetlevél-fallback**: az adott havi menetlevelek közül az elsőnek
     `cant_inceput`/`km_inceput` a start; az utolsónak `cant_sfarsit`/`km_sfarsit`
     az end; tankolt = alimentari SUM.
   - Több kiosztott jármű esetén az aggregátum snapshot érték (SUM per jármű).
3. **Manager push + notification** (best-effort, dedup 1× per sofőr/hónap):
   `notifications` tábla `type='fuel_deviation'` + push az Admin/Manager felé.
   A dedup a `body`-ban egy egyedi kulcsot keres (sofőr email + hónap).
4. **Kliens (`sofer.js` `loadSoferMiniStats`)** — a TANKOLVA csempe új három
   sort jelenít meg: „e havi átlag: X L/100km", „múlt hó átlag: Y L/100km",
   opcionális warn-sor „⚠️ Elmaradt menetlevél beadása" (range warn) vagy
   „⚠️ Nézze át a menetlevelet, tankolást" (diff warn). Új CSS
   `.sof-mstat-warn` (narancs, félkövér). i18n `sof.avgCurr` / `sof.avgPrev`
   / `sof.warnRange` / `sof.warnDiff` (RO+HU). Cache-bust
   `sofer.js`/`sofer.css`/`i18n.js` `?v=20260718fuel`.
5. **Teszt** — 4 új eset: normál sáv (nincs warn), Peto-eset (nincs waybill →
   avg = null, nincs warn), nagy diff (>4.5, sofőr+manager warn), közepes diff
   (>2.5 de ≤4.5, csak manager warn). **619 Jest zöld** (615 → 619).

## 2026-07-18 — Sofőr mini-statisztika: „teljes hó" (GPS) + „leadott" (menetlevél) külön a KM csempén

A múlt havi KM csempén mostantól KÉT sor jelenik meg:
- **„teljes hó: X"** — GPS-alapú (két egymást követő hó-vég snapshot deltája)
- **„leadott: Y"** — menetlevél-alapú (SUM(total_km) waybillekből)

Így a sofőr lát ha hiányos a menetlevél-leadása (Peto-eset: valós 11 188 km, de 0
menetlevél → csempe: „teljes hó: 11 188 / leadott: 0"). Motivációs cél: hívja
fel a figyelmet a hiányzó bevitelre.

1. **`handlers/statisticsHandlers.js` `getMySoferStats`** — új mező a válaszban:
   `km_prev_gps` (GPS-alap = „teljes hónap"). A régi `km_prev` (menetlevél-alap =
   „leadott") **változatlan**. A számítás: a sofőr KIOSZTOTT járműveire
   (`vehicles.assigned_driver_email = saját email`) → a prev-month-end és
   prev-prev-month-end snapshot deltáinak összege. Ha a prev-prev snapshot
   hiányzik, `km_prev_gps = 0`.
2. **Kliens (`public/sofer.js` `loadSoferMiniStats.tile()`)** — a KM csempe
   most KÉT prev-sort tud megjeleníteni: ha van GPS-teljes (`km_prev_gps > 0`),
   akkor „teljes hó: X" + „leadott: Y" két sorban; ha nincs (GPS off vagy nincs
   snapshot), a régi egy soros „múlt hó: X" marad. A többi csempe (LEZÁRT
   FUVAR, DIURNA, TANKOLVA) egyforrású → egy „múlt hó" sor.
3. **i18n** — két új kulcs: `sof.mstatFull` (HU „teljes hó" / RO „lună completă")
   + `sof.mstatSubmitted` (HU „leadott" / RO „livrat"). Cache-bust
   `sofer.js`/`sofer.css`/`i18n.js` `?v=20260718gps`.
4. **Snapshot lookup bővítés** — a snapshot query mostantól KÉT hónap-vég
   snapshotát kéri le egyszerre (prev-month + prev-prev-month) egy SELECT-tel.
   A prev-month-end tovább szolgál az átívelő menetlevelek splittelésénél is.
5. **Teszt** — 4 új eset a dual-mező viselkedésre (Peto-eset, mindkettő
   párhuzamosan, több jármű, hiányzó prev-prev). Régi MAX-alapú teszt
   frissítve az új szétválasztott mezőkre. **615 Jest zöld** (611 → 615).

## 2026-07-18 — Sofőr mini-statisztika: hónap-határon átívelő menetlevél SZÉTBONTÁSA

A sofőr főoldali mini-statisztikában (getMySoferStats) a **hónap-határon átívelő
menetlevél** (pl. jún. 28 → júl. 3) mostantól automatikusan szétosztódik a két
hónap közt — a sofőr EGY menetlevelet tölt ki, a rendszer háttérben szétvágja
a statisztikai bevitelt (km + diurna + tankolt liter).

Példa a júl. előző körben bevezetett GPS snapshot alapján: **jún. 28 → júl. 3
menetlevél** (km_inceput 99 800, km_sfarsit 100 500) + **jún. 30. 23:59 GPS
snapshot 100 000** → jún. 200 km + júl. 500 km; napok szerinti 3-3 arány →
diurna + tankolt liter fele-fele.

1. **`handlers/statisticsHandlers.js` `getMySoferStats`** — a régi FILTER-es
   SQL-t felváltotta egy nyers menetlevél-lekérdezés + JS-alapú aggregáció.
   Új lekérdezések: (a) menetlevelek nyers mezők (id, plate, indulas_dt,
   erkezes_dt, km_inceput, km_sfarsit, total_km, diurna_*, alimentari), (b)
   hónap-határok SQL-ből (`m_curr`, `m_prev`), (c) az előző hó GPS-snapshotjai
   a cégre.
2. **Szétbontási szabály (JS-oldal):**
   - **Nem-átívelő** menetlevél (`indulas_dt` és `erkezes_dt` ugyanabban a
     hónapban): teljes érték az érkezés-hónaphoz. Változatlan viselkedés.
   - **Átívelő + van snapshot** a járműre az előző hó végén:
     - **KM**: prev = max(0, snapshot − km_inceput); curr = max(0, km_sfarsit
       − snapshot). Pontos, GPS-alapú.
     - **DIURNA + TANKOLT LITER**: napok szerinti arányosítás (a menetlevél
       naptári napjai közt, hónap-váltás nap egészben a saját hónapjához).
       A diurna intrinsic per-napi, a fuel-t sajnos nem tudjuk per-tétel
       dátumhoz kötni (az `alimentari` nem tárol dátumot), ezért ez a
       legjobb becslés.
   - **Átívelő + nincs snapshot** (GPS ki, vagy még nem futott le): KM is
     napok szerinti arányos (fallback).
3. **Menetlevél-számláló** (`menetlevelek`) — továbbra is érkezés-hónap
   alapján (a menetlevél mint EGYSÉG az érkezés-hónapba tartozik; a szám
   nem bomlik).
4. **Teszt (`tests/integration/sofer-mini-stats.test.js`)** — teljesen
   átírva a 4-lekérdezéses chainre: szerep-kapu, üres, nem-átívelő
   (jún.+júl. tisztán), átívelő + snapshot (jún. 28 → júl. 3), átívelő
   snapshot nélkül (napok arányos fallback), vegyes eset (átívelő + tiszta
   júliusi együtt). **611 Jest zöld** (609 → 611).

## 2026-07-18 — Hó-végi GPS km + üzemanyag-szint snapshot → következő menetlevél pre-fillje

A CargoTrack GPS-ből a hónap **utolsó napjának 23:59-hez legközelebbi** olvasása
(km-óra + üzemanyag-szint) automatikusan rögzül minden párosított járműre; ez a
következő hónap első menetlevelénél a **kezdő km + kezdő üzemanyag** pre-fill
alapja lesz. A hónap-határon átívelő menetlevél (pl. jún. 28 → júl. 3) NEM
csorbul: a júl. 3-i menetlevél záró értéke újabb mint a jún. 30-i snapshot, ezért
azt a legutolsó menetlevelet a snapshot nem írja felül.

1. **Migráció `db/gps-month-end-snapshot.sql`** (idempotens, auto-fut) —
   új `gps_month_end_snapshots` tábla: `(company_id, rendszam, year, month,
   mileage, fuel_level, snapped_at)`, `UNIQUE (company_id, rendszam, year, month)`
   + index. A `fuel_level` a CargoTrack `calculated_inputs.fuel_level` nyers
   értéke (eszköz-függő: liter vagy %, ha az eszköz méri; a sofőr felülírhatja).
2. **Ütemező `services/scheduler.js` `startMonthEndSnapshotScheduler`** —
   20 perces ciklus. Europe/Bucharest zóna alapján ellenőrzi, hogy ma van-e a
   hónap utolsó napja ÉS az óra ≥ 23. Ha igen, minden CargoTrack-cégnél minden
   párosított járműre `getLatestStatus` → mileage + fuel_level upsert
   (`ON CONFLICT UPDATE`, a hó-végi 23:00-23:59 ablakban 3 tick fut →
   ~23:40 vagy 23:59-hez legközelebbi olvasás marad). Bind `server.js`-ben.
   A CargoTrack service hiánya esetén no-op (`try/catch require`).
3. **Handler `handlers/orders.js` `getLastVehicleReadings`** — a meglévő
   utolsó-menetlevél sub-select kiegészülve az `erkezes_dt` (fallback
   `indulas_dt`) mezővel. Új: a `gps_month_end_snapshots` legfrissebb sora a
   járműre. Ha `snapshot.snapped_at > last_arrival`, akkor a snapshot
   `mileage` + `fuel_level` felülírja a pre-fillt. Best-effort try/catch a
   snapshot-táblára → migráció nélkül a régi viselkedés érvényben marad
   (visszafelé kompatibilis). Cross-tenant izoláció változatlan (cégre + plate-re
   szűrt lekérdezés).
4. **Teszt `tests/integration/gps-month-end-snapshot.test.js`** (mock-db,
   9 eset): nincs snapshot / snapshot újabb (jún. 30 → júl. 5 nyer) / snapshot
   régebbi (jún. 28 → júl. 3 átívelő nyer) / snapshot nélkül üres menetlevél /
   csak mileage a snapshotban (fuel a menetlevélből) / tábla-hiba fallback /
   auth-hiba / üres rendszám / cégre + normalizált rendszámra szűrt lekérdezés.
   **609 Jest zöld** (600 → 609, +9).

## 2026-07-17 — CI: Render-deploy kivéve, éles CSAK Fly.io

A Rendert többé NEM használjuk / NEM deployoljuk — az éles oldal a **Fly.io**-n fut
(`vallorsoft.fly.dev`, `FLY-DEPLOY.md`).

1. **`.github/workflows/ci.yml`** — a `deploy` job (Render deploy-hook `curl`) TÖRÖLVE.
   Marad: `test` (Jest, Node 22 + Postgres 16) + `deploy-fly`
   (`superfly/flyctl-actions`, `FLY_API_TOKEN` secret). A workflow-fejléc kommentje is
   frissítve. A `RENDER_DEPLOY_HOOK_URL` GitHub secret elhagyható.
2. **`CLAUDE.md` ELSŐ SZABÁLY** — új 7. pont: „Éles deploy = CSAK Fly.io. A Rendert
   NEM használjuk / NEM deployoljuk. Ne állítsd vissza a Render-lépést, ne javasold
   Renderre költözést. Fly deploy elakadásnál azt javítsd — NE tegyél oda
   Render-fallbacket." A múltbeli történelmi Render-bejegyzések (2026-06-14 kör,
   ANAF-log, APP_URL-fix hivatkozások) érintetlenek — csak az élő deploy útvonala
   változott.

## 2026-07-17 — Sofőr havi mini-statisztika: előző havi érték minden csempén (viszonyítás)

A sofőr főoldali 4 mini-csempéjén (LEZÁRT FUVAR / KM / DIURNA / TANKOLVA) mostantól az
**aktuális havi érték MELLETT az előző havi is** megjelenik — kicsiben, halványan („múlt
hó: X" / RO: „lună trecută: X"), a csempe méretét és a rácsot érintetlenül hagyva.
Motivációs viszonyítási pont: 0 esetén is kiírja.

1. **Szerver (`handlers/statisticsHandlers.js` `getMySoferStats`)** — ugyanabban az egy
   SELECT-ben számoljuk a jelen és az előző havi értékeket `FILTER (WHERE …)`
   segédzáradékokkal. Új mezők a válaszban: `lezart_prev`, `km_prev`, `diurna_ext_prev`,
   `diurna_int_prev`, `tankolt_l_prev`. A jelen havi és előző havi szűrők a **beírt
   út-dátum** (menetlevél: `COALESCE(erkezes_dt, indulas_dt, data_completare)` — eff_date)
   ill. a **lezárás** (fuvar: `COALESCE(finalized_at, data_descarcare, created_at)`)
   szerint mennek — ugyanaz a robusztus horgony, mint a jelen havi mutatóknál. Az előző
   havi ablak: `>= DATE_TRUNC('month', NOW() - INTERVAL '1 month')` ÉS
   `< DATE_TRUNC('month', NOW())`. A tenant-védelem változatlan: `company_id` +
   `LOWER(email_sofer) = LOWER(saját email)`.
2. **Kliens (`public/sofer.js` `loadSoferMiniStats` / `tile()`)** — a csempe HTML-je
   kiegészült egy másodlagos `<div class="sof-mstat-prev">` sorral, ami a `*_prev`
   értéket jeleníti meg. Új CSS (`sofer.css` `.sof-mstat-prev`): 11px, `#94a3b8`, halvány
   — a csempe padding/rács változatlan. i18n új kulcs `sof.lastMonthShort` (HU „múlt hó" /
   RO „lună trecută"). Cache-bust `sofer.js`/`sofer.css`/`i18n.js` `?v=20260717prev`.
3. **Teszt (`tests/integration/sofer-mini-stats.test.js`)** — mock-db harness 4 esettel:
   szerep-kapu (nem-sofőr elutasítva), a válasz tartalmazza az összes új `*_prev` mezőt,
   a jelen + előző havi horgony megjelenik a menetlevél-SQL-ben (`km_prev`,
   `tankolt_l_prev`, `NOW() - INTERVAL '1 month'` regex), és 0 érték is kiírásra kerül
   (motivációs hatás). **600 Jest zöld** (a korábbi 596 + 4 új).

## 2026-07-17 — Régi/törölt sofőr adatainak VÉGLEGES törlése + sofőr mini-statisztika forrás-megerősítés

1. **Szellem-sofőr törlése (Belső sofőrök fül)** — a „🔀 Régi sofőr menetleveleinek
   átrendezése" kártyán minden szellem-sofőr sorában új **🗑️ Törlés** gomb (megerősítő
   ablakkal). Új `purgeDriverData(email)` handler (`handlers/documents.js`, Admin/Manager,
   audit): **véglegesen** törli az adott email menetleveleit + feltöltött dokumentumait
   (→ eltűnik a statisztikából), bontja a jármű-hozzárendelést, és ha maradt hozzá
   Sofer-felhasználó a cégben, azt is törli. Csak a SAJÁT cég adatait érinti
   (`company_id`-horgony/cég-user); önmagát (admint) nem törölheti. A kártya akkor is
   megjelenik, ha nincs átrendezési cél-sofőr (a törlés így is elérhető). i18n `cs.gd.delete*`.
2. **Sofőr havi mini-statisztika forrás-megerősítés** (`getMySoferStats`) — a **LEZÁRT
   FUVAR** a tényleges lezárt (`Finalizat`) fuvarokból számol (robusztus hónap-szűrő:
   `COALESCE(finalized_at, data_descarcare, created_at)` — hiányzó `finalized_at` sem rejt
   el fuvart); a **KM / DIURNA / TANKOLVA** a sofőrre kiosztott VAGY általa készített
   menetlevelekből (`email_sofer` = sofőr, beírt út-dátum szerinti hónap). *(Ha a mutatók
   0-t mutatnak, az adat jellemzően egy másik/törölt e-mail alatt van — a szellem-sofőr
   kártyán átrendezhető a helyes sofőrre.)*

Cache-bust `console-shared.js`/`i18n.js` `?v=20260717purge`. **596 Jest zöld** + mock-db teszt.

## 2026-07-16 — UX: bezárható fuvarkérés-értesítő + sofőr telefonos vissza-gomb + kézi sofőrnév védelme

Három kliens-oldali UX-javítás (nincs szerver-/séma-változás):

1. **Bezárható „beérkező fuvarkérés" értesítő** — a lebegő `#inboundAlert` sáv (admin/
   manager) most **✕ gombot** kapott (`console-shared.js`): bezárva elrejtődik, és csak
   akkor jön vissza, ha **újabb** kérés érkezik (a feldolgozatlan szám a bezáráskori fölé
   nő — `window._inboundDismissedCount`). CSS `.ia-x` (`_inboundEnsureStyle`).
2. **Sofőr telefonos „vissza" gomb — appon belüli visszalépés, nincs kijelentkezés**
   (`sofer.js`): a rendszer-vissza gombot elkapjuk (History API csapda) — (a) menetlevél
   2. lépésén → vissza az 1. lépésre; (b) nyitott modal → bezárás; (c) al-oldalon → vissza
   a főoldalra; (d) a főoldalon **dupla** visszával lép ki (a session megmarad). Egyetlen
   vissza-nyomás többé nem jelentkeztet ki. i18n `sof.backExitHint` (RO+HU).
3. **Kézi sofőrnév védelme a menetlevél-szerkesztőben** (`console-shared.js` `feDriverPicked`):
   a sofőr-választóból történő választás a nevet **CSAK akkor tölti ki, ha a mező üres** — a
   kézzel beírt/módosított nevet **soha nem írja felül**. A választó a statisztika-horgonyt
   (`email_sofer`) állítja, a megjelenített név kézzel szabadon marad.

Cache-bust `console-shared.js`/`i18n.js`/`sofer.js` `?v=20260716uxfix`. **596 Jest zöld**
+ DOM-shim harness (kézi név megmarad / üres név kitöltődik / banner-dismiss logika).

## 2026-07-16 — Régi/törölt sofőr menetleveleinek tömeges átrendezése aktuális sofőrre (statisztika-szellem megszüntetése)

A törölt sofőr helyreállított (company_id-horgonyzott) menetlevelei a statisztikában
külön soron („szellemként") jelentek meg a régi e-mailje alatt — és az új sofőr nem
kapta meg ezeket, csak egyenkénti szerkesztő-átkötéssel. Most egy kattintással
tömegesen átrendezhetők.

- **`handlers/documents.js`** — `getWaybillDrivers` (Admin/Manager): a cég
  menetleveleiben előforduló sofőr-emailek + név + darabszám + `is_current` (aktuális
  cég-felhasználó-e). A `reassignDriverWaybills(fromEmail, toEmail)` (Admin/Manager):
  a régi/szellem sofőr ÖSSZES menetlevelét (és POD-dokumentumát) átköti egy **aktuális
  cég-sofőrre** (validált cél; `email_sofer`+`nume_sofer` frissítés) → a statisztika
  ekkor az új sofőrhöz sorolja, a szellem eltűnik. Csak a cég adatait érinti
  (`company_id`-horgony/cég-user), audit-naplózva.
- **Belső sofőrök fül** — új „🔀 Régi sofőr menetleveleinek átrendezése" kártya
  (`#ghostDriverBox`, `loadGhostDrivers`/`reassignGhostDriver`): a szellem-sofőrök
  listája darabszámmal + aktuális-sofőr választó + „→ Átrendez". Az e-mailt
  gyorsítótárból olvassuk (nem az onclick-be ágyazva — nincs injekció).
- i18n `cs.gd.*` (RO-alap + HU), cache-bust `console-shared.js`/`i18n.js`
  `?v=20260716ghost`. **596 Jest zöld** + mock-db handler-teszt.

## 2026-07-16 — MINDEN menetlevél-szűrés/rendezés/statisztika a beírt út-dátum szerint (nem a kitöltés dátuma)

A menetlevél korábban sok helyen a **kitöltés/létrehozás** dátuma (`data_completare`)
szerint szűrődött/rendeződött/összesítődött. Kérésre mostantól MINDENHOL a
sofőr/manager/admin által beírt **tényleges út-dátum** számít: az érkezési
(`erkezes_dt`), fallback indulási (`indulas_dt`), végső fallback a kitöltés
(`data_completare`, csak a dátum nélküli régi soroknál).

- **Statisztika** (`handlers/statisticsHandlers.js`) — a közös `FUV_FROM` blokk új
  `eff_date` = `COALESCE(erkezes_dt, indulas_dt, data_completare)` oszlopot ad; MINDEN
  menetlevél-alapú szűrés/havi-bontás (`WHERE`/`TO_CHAR`/`ORDER BY`) erre vált
  (Áttekintés bevétel/km/diurna/fogyasztás idősor, Üzemanyag, Vásárlások, Sofőrök,
  Járművek). A `getMySoferStats` (sofőr havi mini-stat) is a beírt út-dátum szerint
  számol. A megjelenített dátum-oszlopok is az út-dátumot mutatják (`AS data_completare`).
- **Fuvarlevelek lista** (`handlers/documents.js`) — rendezés
  `COALESCE(erkezes_dt, indulas_dt, data_completare) DESC`.
- **Sofőr-elszámolás (decont), szerviz-esedékesség km, üzemanyag/vásárlás riport**
  (`handlers/fleetCompliance.js`) — a dátum-szűrők az út-dátumra váltva.
- **Globális kereső** (`handlers/globalSearch.js`) + **developer árva-menetlevél lista**
  (`handlers/developer.js`) — rendezés az út-dátum szerint.
- **Havi e-mail riport** (`services/scheduler.js`) — a menetlevél-aggregáció az
  út-dátum szerint.
- Szerver-only; a `finalized_at`/`created_at` alapú **fuvar (orders)** metrikák
  változatlanok (azok nem a menetlevél kitöltés-dátuma). **596 Jest zöld** + valós
  Postgres 16 verifikáció (a júniusban ÉRKEZETT, de júliusban KITÖLTÖTT menetlevél a
  júniusi hónaphoz számít).

## 2026-07-16 — Menetlevél sorbavétel a beírt indulási/érkezési dátum szerint (km/üzemanyag-átvitel)

A következő menetlevél kezdő km/üzemanyag értékét (a `getLastVehicleReadings`
átvitel) eddig a **kitöltés/létrehozás** dátuma (`data_completare`) szerinti
„legutóbbi" menetlevélből vettük. A helyes sorrend a sofőr/manager/admin által a
menetlevélbe **beírt út-dátumok** szerinti — így a valóban legkésőbb ÉRKEZETT út
záró értéke lesz a következő menetlevél kezdő értéke.

- **`getLastVehicleReadings` (`handlers/orders.js`)** — a „legutóbbi" menetlevél
  sorbavétele mostantól `ORDER BY COALESCE(erkezes_dt, indulas_dt) DESC NULLS LAST`
  (érkezési, fallback indulási dátum), NEM `data_completare` szerint. A beírt
  dátummal nem rendelkező sor csak akkor jöhet szóba, ha nincs dátumozott
  (`NULLS LAST`). A `cant_sfarsit>0` / `km_sfarsit>0` szűrő + a cégre-szűrés
  változatlan.
- Szerver-only (a kliens hívása változatlan). **596 Jest zöld** + valós Postgres
  16 verifikáció: a később KITÖLTÖTT, de korábban ÉRKEZETT menetlevél már nem
  „üti felül" a valóban utolsó utat.

## 2026-07-16 — FIX: a kézi menetlevél bevétele megjelenik a sofőr statisztikájában

Sofőrre osztás után a menetlevél km/diurna/fogyasztás adatai már megjelentek a
Sofőrök (stats-drivers) nézetben, DE a **bevétel** (kézi menetlevél `total_pret`)
nem — mert a per-sofőr bevétel eddig CSAK a fuvarokból (`orders`) számolt. Így a
menetlevél „bevétele" nem látszott a sofőrnél (miközben az Áttekintés összbevétele
már tartalmazta — inkonzisztencia).

- **`getDriverStats` (`handlers/statisticsHandlers.js`)** — a menetlevél-oldali
  aggregáció most a `SUM(f.total_pret)`-et is lekéri (`menetlevel_bevetel`), és a
  sofőr `bevetel`-éhez adja (a fuvar-bevétel megmarad). Így a Sofőrök nézet a fuvar
  ÉS a kézi menetlevél bevételét is mutatja, összhangban az Áttekintéssel. A
  csak-kézi-menetlevéllel rendelkező sofőr is megjelenik a helyes bevétellel.
- Szerver-only változás (a kliens már a `s.bevetel`-t rajzolja). **596 Jest zöld**
  + mock-db teszt (fuvar+menetlevél összeg / csak-kézi-menetlevél sofőr).

> **Megjegyzés a dátum-szűrőhöz:** a Statisztika alapból az **utolsó 12 hónapot**
> mutatja (`data_completare` szerint). Ha egy visszakapott menetlevél ennél régebbi,
> a dátum-tartományt kézzel kell kitágítani, hogy megjelenjen.

## 2026-07-16 — Menetlevél átköthető aktuális sofőrre (szerkesztőben) — statisztika-horgony

A visszakapott (törölt sofőrtől származó) menetlevelek a cég Fuvarlevelek oldalán
megjelennek, de a `nume_sofer`/`email_sofer` a régi (törölt) sofőrre mutatott — így
nem számítottak egy AKTUÁLIS sofőr statisztikájába. Most a menetlevél-szerkesztőben
átköthetők:

1. **`fuvarlevelUpdate` (`handlers/documents.js`)** — új `email_sofer` mező: ha a
   kliens egy sofőrt választ, és az a **saját cég** felhasználója, a menetlevél
   `email_sofer`-e (a statisztika-/tenant-horgony) átíródik rá; üres/idegen esetén a
   meglévő marad (COALESCE) → nincs cross-tenant átkötés, és a régi horgony nem vész el.
2. **Szerkesztő UI (`public/console-shared.js`)** — a sofőr-választó legördülő (eddig
   csak a kézi „Új menetlevél" módban) most a **szerkesztésnél is** látszik, előre a
   menetlevél jelenlegi sofőrjére állítva (`fePopulateDriverPicker`); mentéskor a
   `saveFuvEdit` az `email_sofer`-t is küldi. Így a törölt sofőrtől visszakapott
   menetlevél egy kattintással egy aktuális sofőrhöz rendelhető, és bekerül annak
   statisztikájába.
3. Cache-bust `console-shared.js?v=20260716drvbind`. **596 Jest zöld** + mock-db
   handler-teszt (érvényes cég-sofőr átköt / üres marad / idegen elutasít).

## 2026-07-16 — Árva menetlevél helyreállítás bővítése: rendszám-alapú backfill + developer kézi hozzárendelő

Az admin által **kézzel** létrehozott menetlevélnek jellemzően NINCS fuvar-
hivatkozása (`order_ids` üres — időszaki keresetből születik), ezért a fuvar-alapú
backfill nem éri el, ha a menetlevelet egy azóta törölt sofőrhöz rendelték. Két új
helyreállítási út:

1. **Rendszám-alapú backfill** — `db/fuvarlevelek-company-id-plate-backfill.sql`
   (idempotens, valós Postgres 16-on verifikálva): az árva menetlevél `numar_camion`
   (majd `numar_remorca`) rendszámát a cégek járműveihez (`vehicles.rendszam`)
   illeszti; ha **egyértelműen** egyetlen céghez tartozik, annak a horgonyát kapja.
   Kétértelmű rendszámnál NEM állít vissza → nincs cross-tenant elszivárgás.
2. **Developer „🧾 Árva menetlevelek" fül** (`public/developer.html` +
   `handlers/developer.js` `devListOrphanWaybills`/`devAssignWaybillCompany`, is_dev):
   a maradék, automatikusan nem visszaállítható menetlevelek (törölt sofőr + nincs
   fuvar/egyértelmű rendszám) listája az azonosító adatokkal + a rendszámból **tippelt
   cég**; a developer egy legördülővel a helyes céghez rendeli (audit-naplózva).
   Garantált manuális helyreállítás bármely árva sorra.

**596 Jest zöld** + mock-db handler-teszt + valós Postgres backfill-verifikáció.

## 2026-07-16 — FIX: belső sofőr törlésekor a menetlevelei/dokumentumai NE vesszenek el

**Gyökérok:** a menetlevél (`fuvarlevelek`) és a sofőr-dokumentum (`documents`)
eddig CSAK az `email_sofer` → `users.company_id` joinon át kötődött a céghez.
Amikor egy belső sofőrt (Belső sofőrök fül → `userDelete`) töröltek, a `users`
sor eltűnt, a join megszakadt → a sofőr menetlevelei/dokumentumai **eltűntek a
cég nézetéből** (bár fizikailag megmaradtak a táblában). Így lehetett egy cégnek
0 látható menetlevele, pedig valójában több is volt (pl. `vallorteam23@gmail.com`).

**Javítás — közvetlen `company_id` horgony, ami túléli a sofőr törlését:**
1. **Migráció `db/fuvarlevelek-documents-company-id.sql`** (idempotens, valós
   Postgres 16-on verifikálva) — `company_id` oszlop a `fuvarlevelek` + `documents`
   táblára, visszamenőleges feltöltés két forrásból: (a) a még létező sofőr
   `users.company_id`-ja (email-egyezés); (b) az **árva** soroknál (törölt sofőr) a
   hivatkozott fuvar cége (`order_ids[0]` / `documents.order_id` → `orders.company_id`)
   → a MÁR törölt sofőrök menetlevelei is visszakerülnek a helyes céghez.
2. **`userDelete` (`handlers/users.js`)** — a `users` sor törlése ELŐTT rögzíti a
   `company_id`-t a sofőr menetleveleire/dokumentumaira (best-effort) → jövőbeli
   törlésnél sem veszik el semmi.
3. **Beszúrás-horgonyzás** — minden új menetlevél/dokumentum eleve kap `company_id`-t:
   `routes/soferApi.js` (`fuvarlevel-save`, `doc-upload`), `handlers/documents.js`
   (`fuvarlevelCreate`).
4. **Olvasás-oldal `company_id`-tudatos** (elsődleges `company_id`, fallback a régi
   email-join): `getFuvarlevelek`, `getFuvarlevelDetail`, `fuvarlevelUpdate`,
   `getOrdersMissingWaybill`, `getDriverDocs` (`handlers/documents.js`);
   `getLastVehicleReadings` (`handlers/orders.js`); a **statisztika** közös
   `FUV_FROM` blokkja (`handlers/statisticsHandlers.js`) → minden riport egyszerre;
   PDF/dok letöltés (`routes/soferApi.js`); a fuvar-email POD-fotó lista+csatolás
   (`handlers/orderEmail.js`); developer cég-összesítő + export
   (`handlers/developer.js`, `routes/developer-export.js`). A **feltöltött POD/CMR
   képek** (`documents` tábla) ugyanígy `company_id`-horgonyt kapnak (feltöltéskor
   `doc-upload`), és a migráció a `documents.order_id`→`orders.company_id` alapján
   az árva (törölt sofőr) fotókat is visszaköti. Az `order_documents` (fuvarhoz
   csatolt iratok) **eleve** `company_id`-horgonyzott volt — azt a törlés sosem
   érintette.
5. **Teszt** — `documents.test.js` frissítve (üres user-listánál is lekérdez a
   `company_id`-horgony miatt). **596 Jest zöld**; a recovery valós Postgres-en
   verifikálva (árva menetlevelek visszakerülnek a céghez, idempotens újrafuttatás).

> **Megjegyzés:** egy **fuvar nélküli** menetlevél (`order_ids` üres) egy MÁR törölt
> sofőrtől nem állítható vissza automatikusan (nincs cég-jel a soron); az újak és a
> törlés-előtti horgonyzás viszont ezt is lefedik a jövőre nézve.

## 2026-07-16 — Menetlevél-automatizáció: km-óra átvitel + hiányzó menetlevél lista + fogyasztási anomália-jelző

Három, a meglévő adatra épülő automatizálás (nincs séma-változás). **596 Jest zöld**
+ mock-db és DOM-shim harness.

1. **Km-óra átvitel (az üzemanyag-átvitel ikertestvére)** — a `getLastFuelLevel`
   handler átalakítva `getLastVehicleReadings`-re (`handlers/orders.js`): egy
   rendszámhoz a cég utolsó menetleveléből a záró **üzemanyag-szint** (`cant_sfarsit`)
   ÉS a záró **km-óra állás** (`km_sfarsit`) is (egymástól függetlenül, a legutóbbi
   nem-nulla értékből; visszafelé kompatibilis `level`=fuel mező). A sofőr menetlevél
   kitöltője (`prefillWaybillReadings`, `sofer.js`) a `Cantitate început`-ot ÉS a
   `Km început`-et is ebből tölti elő (mindkettőt csak ha üres/0 — beírt értéket nem
   ír felül; rendszám kézi váltásakor újratölt). Így a záró km automatikusan a
   következő menetlevél kezdő km-je → hézagmentes km-nyilvántartás.
2. **Hiányzó menetlevél teendő-lista (Admin/Manager)** — új `getOrdersMissingWaybill`
   handler (`handlers/documents.js`, cégre szűrt, read-only): a **lezárt** (`Finalizat`)
   fuvarok, amelyekhez még egyetlen menetlevél sem készült (a fuvar id-ja egyetlen
   `fuvarlevelek.order_ids` tömbben sem szerepel — `@> to_jsonb`). A FUVARLEVELEK
   oldal tetején sárga teendő-sáv (`#missingWaybillBand`, `loadMissingWaybills` a
   `console-shared.js`-ben) fuvar-számmal/ügyféllel/útvonallal/sofőrrel.
3. **Fogyasztási anomália-jelző (üzemanyag-lopás gyanú)** — a `getFuvarlevelek`
   (`handlers/documents.js`) minden menetlevél `consum_100`-ját a jármű
   `fuel_per_100km` alapértékéhez hasonlítja (rendszám szerint, normalizálva); >25%
   eltérésnél `consum_anomaly` ='high' (▲ túlfogyasztás, piros) / 'low' (▼, kék) +
   `consum_dev_pct`. A menetlevél-listában ⚠️ badge a fájlnév mellett (`fuvAnomalyBadge`),
   tooltipben a tényleges vs. alapérték fogyasztás. Csak Admin/Manager listáján számol.
4. **i18n** `cs.missingWbTitle`/`cs.missingWbHint`/`cs.anomTitle` (RO-alap + HU).
   Cache-bust `console-shared.js`/`i18n.js`/`sofer.js` `?v=20260716auto3`.

## 2026-07-16 — Sofőr: kiosztott jármű kiírása + menetlevél rendszám-/üzemanyag-előtöltés

Tisztán a meglévő párosításra épül (nincs séma-változás): a sofőr↔vontató
(`vehicles.assigned_driver_email`) + vontató↔alapértelmezett pótkocsi
(`vehicles.default_trailer_id`) párosítást az Admin/Manager **már eddig is**
beállítja a Belső sofőrök fülön (`assignDriverVehicle`/`assignDefaultTrailer`).
Ez a kör a **sofőr-oldalt** egészíti ki. **596 Jest zöld** + mock-db és DOM-shim harness.

1. **Sofőr látja a neki kiosztott járművet** — új `getMyAssignedVehicle` handler
   (`handlers/orders.js`, Sofer, cégre szűrt): a bejelentkezett sofőrhöz rendelt
   vontató + alapértelmezett pótkocsi rendszáma. A sofőr főoldal tetején új
   `#myVehicleBox` kártya (🚚 vontató-rendszám + márka/típus, 🚛 pótkocsi-rendszám),
   csak ha van párosítás (`sofer.html`/`sofer.js` `loadMyAssignedVehicle`).
2. **Menetlevél rendszám-előtöltés (szerkeszthető)** — `fuvarStep2` (`sofer.js`):
   ha a kiválasztott fuvarban nincs rendszám (pl. fuvar nélküli menetlevél), a
   `Număr camion`/`Număr remorcă` a nekem kiosztott járműből töltődik alapértékként
   (üres mezőt nem ír felül, a sofőr szabadon átírja).
3. **Üzemanyag-szint átvitel a következő menetlevélre** — új `getLastFuelLevel(plate)`
   handler (`handlers/orders.js`, Sofer+Admin/Manager, cégre szűrt, normalizált
   rendszám-illesztés): egy adott jármű legutóbbi menetleveléből a záró szint
   (`cant_sfarsit`, ha >0). A menetlevél kitöltő a `Cantitate început`-ot ebből
   tölti elő (`prefillFuelStart`) — az első menetlevél 0-ról indul, de ha rögzítve
   volt pl. kezdő 100 L / záró 380 L, a következő menetlevél kezdő szintje 380 L
   lesz (a sofőr felül tudja írni). Rendszám kézi módosításakor újratölt (csak ha
   a kezdő mező üres/0).
4. **i18n** `sof.myVehicle` (RO-alap + HU). Cache-bust `sofer.js`/`i18n.js` `?v=20260716pair`.

## 2026-07-16 — Sofőr: menetlevél kiválasztott fuvar nélkül is

Tisztán kliens-oldali (HTML/JS/i18n), nincs szerver-/séma-változás — a
`/api/fuvarlevel-save` végpont már eddig is elfogadott üres `orderIds`-t.
**596 Jest zöld** + DOM-shim harness verifikáció.

1. **Új „➕ Menetlevél fuvar nélkül" gomb** a sofőr menetlevél 1. lépésén
   (`public/sofer.html`) — a fuvar-választó lista alatt, másodlagos (nem-kék)
   stílussal. A sofőr így kiválasztott fuvar nélkül is elkészítheti a
   menetlevelet (pl. üres/tervezés-alatti menet, magánmenet), a km/rendszám/
   pont-adatokat kézzel beírva.
2. **`fuvarStep2(allowEmpty)` + `fuvarNoOrder()` (`public/sofer.js`)** — a
   léptető most opcionális `allowEmpty` jelzőt kap: `true` esetén üres
   fuvar-listával is a kitöltő lépésre visz (a „legalább egy fuvar" toast csak
   a normál `fuvarStep2()` úton él). Üres kiválasztásnál az összesítő a
   „menetlevél fuvar nélkül" jelzést mutatja; a rendszám/dátum/pont-előtöltés
   üres listánál kihagyódik (meglévő guard-ok). A beküldés `orderIds: []`-t
   küld → a statisztika a sofőr e-mailjéhez kötődik, mint eddig.
3. **i18n** (`public/i18n.js`) — `sof.noOrderWaybill` + `sof.noOrderSummary`
   (RO-alap + HU). Cache-bust `sofer.js`/`i18n.js` `?v=20260716noord`.
4. **Megjegyzés:** az Admin/Manager kézi menetlevél-készítés (sofőr-választó +
   statisztika-kötés az `email_sofer`→`users.company_id` joinon át) már korábban
   kész volt (`fuvarlevelCreate`, 2026-06-29); ez a kör a sofőr-oldalt egészíti ki.

## 2026-07-16 — Mobil UI rendberakás: admin/manager felső sáv + sofőr főoldal

Tisztán kliens-oldali (HTML/CSS/JS), nincs szerver-/séma-változás. **596 Jest zöld.**

1. **Admin/Manager felső sáv (`.vs-topbar`) mobilon nem lóg ki / nem takar (`public/style.css`)** —
   gyökérok: a sáv (breadcrumb + kereső `flex:1` + jobb-oldali gombok: nyelv/sofőr-mód/
   téma/értesítés) egy sorba préselődött → a jobb-oldali gombok kilógtak és a
   `overflow-x:hidden` levágta őket (a téma-kapcsoló „eltűnt"), a kereső ráült a
   breadcrumb-ra. Javítás: a `@media (max-width:768px)` alatt a sáv **tördel**
   (`flex-wrap`), 1. sor = breadcrumb + gombok (mind látszik), 2. sor = teljes
   szélességű kereső; a negatív margó a 12px-es mobil paddinghoz igazítva. `≤380px`:
   a breadcrumb elbújik, a gombok teljes szélességben `space-between`. Minden admin/
   manager oldalt érint (a sáv globális).
2. **Sofőr havi statisztika 2×2, ~20%-kal kisebb (`public/sofer.css`+`sofer.js`)** —
   gyökérok: a `soferMiniStats` inline `grid-template-columns:repeat(2,1fr)`-t adott,
   de a sofőr oldal a `style.css`-t is betölti, amelynek mobil felülírója
   (`[style*="display:grid"][style*="grid-template-columns"] → 1fr`) a rácsot
   **egyoszloposra** törte (4 nagy, egymás alatti kártya). Javítás: a rács + csempék
   most **osztályból** (`.sof-mstat-grid`/`.sof-mstat`) kapják a méretet (a felülíró
   osztályt nem talál el) → valódi 2×2, kompaktabb (padding 12→9, ikon 20→16, érték
   18→15px), teljes szélességű.
3. **Sofőr kiosztott-fuvar kártya: összecsukva CSAK a fel-/lerakó cím (`public/sofer.js`)** —
   a kártya összecsukott állapotban most kizárólag a `📍 felrakó → lerakó` címet + nyilat
   mutatja; a meta-sor (#szám, ügyfél, kamion, státusz), a részletek és az akciógombok
   (UIT / állomás-léptetés / áru-leadás) a **kinyíló** részbe kerültek → kattintásra
   megnő a „buborék", a fejlécre újra kattintva összecsukható.
4. **Sofőr felső sáv: a nyelvváltó nem lóg a névre (`sofer.html`+`sofer.css`)** —
   eddig nem volt `#langSwitch` konténer, ezért az i18n.js **fixen, lebegve** rakta a
   HU/RO váltót a jobb felső sarokba, rátakarva a név-jelvényt. Most inline `#langSwitch`
   a fejlécben (logó | nyelvváltó + név), világos, olvasható pill-stílussal.

---

## 2026-07-15 — Állomás-visszajelzés kiegészítés: irodai idővonal + menetlevél-előtöltés + kozmetika

Három fejlesztés a sofőr 4 lépéses állomás-visszajelzéséhez (mind kliens-oldali,
nincs szerver-/séma-változás):

1. **Irodai idővonal** (`public/entity-detail.js`) — az admin/manager **fuvar-adatlap**
   Áttekintés fülén megjelenik a „🚚 Fuvar állapota (sofőr-visszajelzés)" idővonal:
   a 4 állomás ✅ + időbélyeggel / ○ hátralévővel. Így a diszpécser egy pillantással
   látja, hol tart a fuvar (nem csak a röpke push-ból). A `getOrderDetail` `o.*`-ot ad,
   így az időbélyegek már elérhetők; új `ed.ms.*` i18n kulcsok (RO+HU). Csak aktív
   fuvaron vagy ha van rögzített állomás jelenik meg.
2. **Menetlevél-előtöltés** (`public/sofer.js` `fuvarStep2`) — a menetlevél „Út
   időpontjai" indulás/érkezés mezőjét a rendszer **előtölti a tényleges állomás-
   dátumból** (`incarcat_at` → indulás, `descarcat_at` → érkezés), fallback a fuvar
   tervezett `data_incarcare`/`data_descarcare` dátumára. **Csak a dátumot** tölti
   (óra 00:00 → a sofőr állítja); üres mezőt piszkozat-visszatöltéskor nem ír felül;
   több fuvarnál a legkorábbi felrakás / legkésőbbi lerakás.
3. **Kozmetika** (`public/sofer.js`) — a `Finalizat` fuvar kártyáján **CSAK akkor**
   jelenik meg az állomás-idővonal, ha van rögzített állomás (különben — pl. az admin
   kézzel zárta le — nem mutat üres `○ ○ ○ ○`-t). Aktív fuvaron továbbra is mindig látszik.

Cache-bust `?v=20260715ofc`. DOM-shim harnesszel verifikálva (idővonal-láthatóság +
dátum-logika); **596 Jest zöld**.

## 2026-07-15 — Sofőr: a Finalizat fuvar menetlevél nélkül SOSEM tűnik el

- **Követelmény:** amíg egy fuvarból **nem készült menetlevél**, addig a lezárt
  (`Finalizat`) fuvar **semmiképp** nem eshet ki a sofőr felületéről (eddig 3 nap
  után menetlevél nélkül is kiesett).
- **`handlers/orders.js` `getMySoferOrders`** — mind a `dash_visible` (főoldali
  kártya), mind a `waybill_visible` (menetlevél-választó) CASE kap egy új ágat:
  `Finalizat AND waybill_count = 0 → true` (mindig látszik). A meglévő fade változatlan:
  ≥2 menetlevél → 15 perc az utolsó mentés után; 1 menetlevél → 3 nap a lezárástól.
  Az aktív státuszok (Alocat/In Curs/Parkolt/Raktarban) továbbra is mindig látszanak.
- **Teszt** (`tests/integration/db-orders.test.js`) frissítve az új viselkedésre:
  5 napos Finalizat menetlevél nélkül → `true`; 5 napos Finalizat 1 menetlevéllel →
  `false`. Valós Postgres-en verifikálva; **637 teszt zöld** (a teljes valódi-DB
  készlettel).

## 2026-07-15 — Sofőr: 4 lépéses állomás-visszajelzés (odaért → megrakodott → odaért → leürített)

- **Egy gomb fuvar-kártyánként**, ami lenyomásra végiglépteti a fuvar 4 állomását,
  mindegyik **külön időbélyeget** kap, és minden lépésnél **push** megy az irodának
  (Admin/Manager):
  1. 📍 megérkezett a felrakóhoz (`sosit_incarcare_at`) → a fuvar `In Curs` lesz,
  2. 📦 felrakodott (`incarcat_at`),
  3. 📍 megérkezett a lerakóhoz (`sosit_descarcare_at`),
  4. ✅ leürített (`descarcat_at`) → a fuvar `Finalizat` lesz.
- **Szerver-oldali léptetés** (`routes/ordersRest.js` `POST /api/orders/:id/driver-milestone`,
  Sofer role): a szerver dönti el a KÖVETKEZŐ üres állomást (nem lehet kihagyni /
  visszajátszani), időbélyeget ír `NOW()`-val, státuszt léptet (első→In Curs,
  utolsó→Finalizat), tulajdon-ellenőrzött (`company_id` + `email_sofer`), push best-effort.
- **Migráció** `db/order-driver-milestones.sql` — 4 `TIMESTAMPTZ` oszlop (idempotens,
  auto-fut). A meglévő status-logika (Alocat/In Curs/Finalizat) érintetlen.
- **Sofőr-kártya** (`public/sofer.js`): a régi „Elfogadom"/„Elvégeztem" két gombot
  **egyetlen léptető gomb** váltja (a következő lépés felirata); a kinyíló panel egy
  **állomás-idővonalat** mutat (✅ kész + időbélyeg / ○ hátralévő). `getMySoferOrders`
  visszaadja a 4 időbélyeget; `sofer.css` idővonal-stílus; `i18n.js` 7 új `sof.ms.*`
  kulcs (RO-alap+HU), cache-bust `?v=20260715ms`. DOM-shim harnesszel verifikálva
  (léptetés + idővonal + Finalizat/Parkolt esetek); **596 Jest zöld**.

## 2026-07-15 — Fuvar: külön felrakási / lerakási cégnév (feladó / címzett)

- **Új adatmezők:** az `orders` eddig egyetlen cégmezőt tárolt (`client` =
  megrendelő). Most **külön felrakási cég** (`firma_incarcare`) és **lerakási cég**
  (`firma_descarcare`) is rögzíthető — a sofőrnek gyakran a konkrét feladó/címzett
  cég neve kell. Migráció: `db/order-load-unload-firma.sql` (idempotens, auto-fut).
- **Admin/Manager fuvar-űrlap** (kiíró + szerkesztő): „Felrakási cég" a felrakás
  helye mellett, „Lerakási cég" a lerakás helye mellett (opcionális). Bekötve:
  `comCreate` (INSERT), `comUpdate` (feltételes UPDATE, üres → törlés), `getOrderById`
  (`SELECT *` → a szerkesztő előtölti). Input-korlát 255, paraméteres SQL.
- **Sofőr fuvar-kártya:** a kinyíló részlet-panel Felrakás/Lerakás szekciója
  mostantól a **cég nevét is** kiírja (a helyszín + időpont fölött). Szerver:
  `getMySoferOrders` visszaadja a `firma_incarcare`/`firma_descarcare` mezőt.
- **Kliens:** `admin.html`/`manager.html` (kiíró + szerkesztő mezők),
  `console-shared.js` (beolvasás/reset/előtöltés/mentés), `sofer.js` (kártya),
  `i18n.js` (`form.loadFirma`/`form.unloadFirma`/`form.firmaPh`/`sof.det.company`,
  RO-alap+HU), cache-bust `?v=20260715firma`. **596 Jest zöld.**

## 2026-07-15 — Sofőr: kattintható fuvar-kártya + kinyíló fel-/lerakási részletek (másolható)

- **Sofőr főoldal, kiosztott fuvarok:** a fuvar-kártya **fejléce mostantól
  kattintható** → kinyílik egy részlet-panel:
  - 🏢 **Ügyfél** (a fuvar `client` mezője),
  - ⬆️ **Felrakás**: helyszín + időpont (dátum),
  - ⬇️ **Lerakás**: helyszín + időpont (dátum),
  - 📝 **Megjegyzés** (a fuvar `ref`/referencia mezője), ha van.
- **Vágólapra másolás:** a felrakó helyszín, a lerakó helyszín és a megjegyzés
  mellett **📋 gomb** — gombnyomásra a szöveg a vágólapra kerül (Clipboard API,
  `execCommand('copy')` tartalékkal), visszajelző toasttal. A másolandó szöveg
  biztonságos JS-map-ből jön (nincs felhasználói adat onclick-attribútumban).
- **Szerver (`handlers/orders.js`):** a `getMySoferOrders` mostantól a
  `data_incarcare`/`data_descarcare` dátumot is visszaadja (a `client`/`ref` már
  eddig is). Nincs séma-változás.
- **Kliens:** `public/sofer.js` (`renderFuvarCard` + `toggleFuvarDetails`/`soferCopy`/
  `fmtFuvarDay`), `public/sofer.css` (részlet-panel + 📋 gomb + kattintható fejléc),
  `public/i18n.js` (10 új `sof.det.*` kulcs, RO-alap+HU), cache-bust `?v=20260715fdet`.
  Az akciógombok (UIT / Elfogadom / Elvégeztem / Áru leadása) érintetlenek. DOM-shim
  harnesszel verifikálva; **596 Jest zöld**.

## 2026-07-15 — Fix: fuvar-kiírás cím-autocomplete — Nominatim tartalék a Photon mellé

- **Gyökérok:** a fuvar-kiírás felrakó/lerakó cím-mezőjének autocomplete-je
  KIZÁRÓLAG a publikus `photon.komoot.io`-ra támaszkodott, és a `jsonGet` a
  nem-OK választ (429 rate-limit / 5xx / blokk / nem-JSON) **csendben `{}`-ra
  nyelte** → a felület üres találati listát kapott („nem ad találatokat").
- **Javítás (`lib/mapsProvider.js`):**
  1. `jsonGet` mostantól **dob** nem-OK HTTP-státusznál (nem nyeli el csendben),
     így a hívó a tartalékra eshet.
  2. `_acFree` = **Photon → Nominatim fallback**: ha a Photon hibázik VAGY nem ad
     találatot, a hívás a **Nominatim** (OSM hivatalos geocoder, RO/HU/MD/BG/RS
     bias) tartalékra esik; a címkék tiszták (nincs utcanév-duplikáció), lat/lng-t
     is ad. `_geoFree` (km-becslés geokódolás) ugyanígy Photon→Nominatim.
  3. A kulcsos HERE/Google út érintetlen (továbbra is elsőbbség, majd ingyenes fallback).
- Tisztán szerver-oldali, nincs séma-/UI-változás. Mock-fetch harnesszel
  verifikálva (Photon-leállás → Nominatim találat; Photon-jó út); **596 Jest zöld**.

## 2026-07-14 — Sofőr mód: ~15%-kal kisebb megjelenítés + letisztult fejléc

- **~15%-kal kisebb** az egész sofőr-mód (a korábbi „nagy" méretek finomítva):
  űrlapmezők/gombok **56px→48px**, betűméret 17→15px, címkék 15.5→13.5px, alap
  tartalom-betű 15.5→14px, szakasz-cím 23→20px, checkbox/rádió 22→19px; a
  hamburger-menü menüpontjai is kisebbek (19→16.5px főmenü, 64→56px sorok), de
  továbbra is nagyok/egykezesek.
- **Letisztult fejléc:** a felső sávban az oldalnév (breadcrumb) **nem vágódik le**
  többé („k" helyett a teljes név, hosszúnál „…" ellipszissel) — a `vs-tb-left`
  `flex:1`+`min-width:0`, a név `text-overflow:ellipsis`; kompaktabb hamburger +
  téma/mód gombok (56→48px), kisebb HU/RO nyelvváltó, alacsonyabb sáv (76→64px).
- **A fejléc sem lóg ki:** a felső sáv **negatív oldal-margóit nulláztuk** (a `-16px`
  full-bleed margó a 12px-es padding mellett ~4px-et túlnyúlt a képernyőn kétoldalt → ez
  volt a fejléc-túllógás egyik oka), a vezérlők kompaktabbak (téma/mód gomb 44px, harang
  40px, kisebb HU/RO, kisebb térköz), a breadcrumb rugalmasan zsugorodik (ellipszis) →
  a jobb szélső gomb (☀️) sem lóg ki. NINCS `overflow:hidden` a sávon (különben a
  harang-értesítő legördülője levágódna).
- Csak megjelenés, `body.vs-dm` + `@media (max-width:1024px)`, a fájl végén (felülírja
  a korábbi méreteket). Cache-bust `style.css?v=20260714hdrfit`. Headless Chromiummal
  verifikálva: nincs oldalgörgetés (pageOver=0), a ☀️ befér, a hosszú oldalnév „…"-tal
  csonkol. 596 Jest zöld; a teljes/normál nézet érintetlen.

## 2026-07-14 — Sofőr mód: teljes szélességű tartalom + vastag fejléc + nagy hamburger-menü

- **Nincs üres oldalsáv:** a korábbi 600px-es középre-zárt oszlop **eltávolítva** → a
  tartalom (űrlap, kártyák) és a felső sáv a **képernyő teljes szélességét** használja
  (a „2 szél" eltűnt), a fejléc és a tartalom **egy vonalban** van.
- **Vastagabb fejléc, nagyobb gombok:** a felső sáv `min-height:76px`, nagyobb padding;
  a hamburger + téma/mód gombok **56px**, a nyelvváltó (HU/RO) nagyobb, az oldalnév 19px.
- **Nagy, egykezes hamburger-menü:** a drawer **90vw** (max 400px, közel teljes képernyős),
  nagy menüpontok (**19px** főmenü / 18px almenü, 64/60px magas sorok, 26px ikon) → nagy
  betűkkel, hüvelykujjal kényelmesen.
- **Szél-levágás MINDEN oldalon:** `body.vs-dm` + `.main-content` `overflow-x:hidden` +
  `max-width:100vw` minden panelra → a lap sehol nem húzogatható oldalra (a széles
  táblák a saját dobozukban görgetnek).
- Csak megjelenés, `body.vs-dm` + `@media (max-width:1024px)`. Cache-bust
  `style.css?v=20260714fullwidth`. Headless Chromiummal (900px + 393px) verifikálva:
  full-width tartalom (input a teljes szélességben), 0px oldalgörgetés, nagy drawer-menü.
  596 Jest zöld; a teljes/normál nézet érintetlen.

## 2026-07-14 — Sofőr mód: nagyobb ujjbarát méretek ≤1024px-en + tiszta fejléc

- **Gyökérok:** a telefon gyakran **769–1024px logikai szélességen** renderel („asztali
  nézet" / nagy DPR), ezért a korábbi nagy/érintő-barát méretek (amik `@media
  max-width:768px`-re szóltak) **nem érvényesültek** a telefonon → minden „kicsinek"
  tűnt (a kisebb asztali-mód méretek látszottak).
- **Javítás (`public/style.css`, csak `body.vs-dm` + `@media max-width:1024px`):**
  - **Nagyobb, ujjbarát űrlapmezők:** input/select/textarea **56px** magas, **17px**
    betű, nagyobb padding + rádió/checkbox 22px; nagyobb címkék (15.5px, félkövér) és
    mező-térköz (20px); a gombok **56px**; szakasz-cím 23px. → Kényelmesen kitölthető.
  - **Tisztább fejléc:** a felső sávban a 🏠 + „›" elrejtve, csak az **aktuális oldalnév**
    marad (félkövér, nagyobb); a hamburger + téma/mód gombok **50px** (nagy tap-target);
    a nyelvváltó (HU/RO) nagyobb.
- **FIX szélességű, középre zárt tartalom-oszlop:** a tartalom-panelek (űrlap, kártyák)
  max. **600px** széles, középre zárt oszlopba kerülnek → a beviteli mező **nem lesz túl
  széles** asztali-nézetű telefonon (900px-en 600px, nem 840px), a lap **soha nem lóg ki
  oldalra**, és minden befér. A felső sáv teljes szélességű marad.
- Cache-bust `style.css?v=20260714fixwidth`. Headless Chromiummal **393px + 900px**-en
  verifikálva: nincs oldalgörgetés egyik szélességen sem (mért 0px túllógás), az input
  393px-en teljes szélességű, 900px-en 600px-re zárt. 596 Jest zöld. A teljes nézet érintetlen.

## 2026-07-14 — Sofőr mód: teljes mobil-barát pass — nincs oldalirányú húzogatás + nagyobb

- **A LAP soha nem lóg ki oldalra** sofőr-módban telefonon (≤1024px): `body.vs-dm` +
  `.main-content` `overflow-x:hidden` + `max-width:100vw` → **nincs bal-jobb húzogatás**
  egyetlen oldalon sem.
- **A széles táblázatok** (Fuvarlevelek, Belső sofőrök stb. — a már kártyás Fuvar-kezelés
  kivételével) a **saját dobozukon belül** görgethetők vízszintesen (`display:block;
  overflow-x:auto`) → a lap maga fix marad, és **semmilyen adat nem tűnik el** (nem vágjuk
  le az oszlopokat). Az oszlop-igazítás megmarad.
- **Nagyobb / barátibb:** nagyobb alap-betűméret a tartalomban (15.5px), nagyobb
  szakasz-címek (21px) és űrlap-címkék (14px); a Méretek (Hossz/Szél./Mag.) és hasonló
  flexes input-sorok szükség esetén új sorba törnek (nem lógnak ki).
- **Csak megjelenés (kliens-oldal):** `public/style.css` additív, `body.vs-dm` +
  `@media (max-width:1024px)`-re szűkítve — a teljes/normál nézet és a Tervezőtábla
  (saját `.p2-*` scroll) érintetlen. Cache-bust `style.css?v=20260714mobilefit`.
- **Verifikáció:** headless Chromiummal (390px) — 9-oszlopos széles tábla: a **lap nem
  lóg ki** (over=0px), a tábla a saját dobozában görgethető, az oszlopok igazítva; a
  fuvar-kiírás egy oszlop + a kezelés-kártya 2 oszlop változatlanul jó. 596 Jest zöld.

## 2026-07-14 — PWA-telepítő gomb a jobb alsó sarokban (sofőr + sofőr-mód admin/manager)

- **Új kis „⬇️ telepítés" FAB** a jobb alsó sarokban, ami a böngésző natív PWA-telepítő
  ablakát nyitja meg (`beforeinstallprompt`) → a felhasználó a **kezdőképernyőre teheti**
  az appot. A **sofőr felületen mindig** látszik, az **admin/manager felületen CSAK
  sofőr-módban** (a téma-gomb melletti 🚚 kapcsoló bekapcsolt állapotában).
- **Okos megjelenés:** a gomb csak akkor jelenik meg, ha a böngésző valóban
  telepíthetőnek jelzi az appot (Chrome/Edge/Android) ÉS még nincs telepítve
  (standalone módban / telepítés után elrejtőzik). A bug-jelentő FAB fölé van igazítva
  (nincs átfedés).
- **Hogyan (kliens-oldal, nincs szerver-/DB-változás):** `public/pwa-install.js` (ÚJ,
  közös) — `beforeinstallprompt` elkapása + FAB + `window.VS_PWA_INSTALL.setEnabled(bool)`;
  `public/sofer.html` betölti (alapból engedélyezve); `public/admin.html`/`manager.html`
  betölti (`window.__pwaInstallDefault=false`), és a `console-shared.js` `vsSyncDriverModeUI`
  kapcsolja a sofőr-móddal együtt. Cache-bust `pwa-install.js?v=20260714pwa`,
  `console-shared.js?v=20260714drvmode5`.
- **Verifikáció:** a valódi FAB-logika DOM-shim harnessen: install-prompt→megjelenik,
  setEnabled(false/true)→rejt/mutat, kattintás→`prompt()`, telepítés után→elrejtőzik.
  596 Jest zöld.

## 2026-07-14 — Sofőr mód telefon-finomítás: kiírás egy oszlopban, kezelés-kártya 2 oszlopban

- **Fuvar-KIÍRÁS űrlap telefonon egy oszlopban:** sofőr-módban (≤1024px) minden beviteli
  mező **egymás alá** kerül (a `.grid-2`/`.grid-3`/`.grid-4` → 1 oszlop, a `grid-column:span`
  resetelve) → a korábban jobb oldalon **kilógó/levágott** mezők (Referencia, Ár, Súly,
  Méretek, Felrakás/Lerakás ideje, Pótkocsi) most teljes szélességben látszanak.
- **Fuvar-KEZELÉS kártya 2 oszlopban:** a mobil-kártya mostantól **2 mező soronként**
  (ID | Ügyfél · KM | Ár · Vontató | Státusz), a hosszú/rich cellák (Útvonal, Sofőr,
  Műveletek) teljes szélességben → rövidebb, áttekinthetőbb kártya, ami kitölti a telefon
  képernyőjét (a korábbi 1-mező-soronkénti, túl hosszú nézet helyett).
- **Csak megjelenés (kliens-oldal):** `public/style.css` additív, `body.vs-dm`-re +
  `@media (max-width:1024px)`-re szűkítve — a teljes/normál nézet érintetlen. Cache-bust
  `style.css?v=20260714drvmode4`. Headless Chromiummal (390px) verifikálva.

## 2026-07-14 — Sofőr menetlevél: offline mentés a telefonra (PWA), internet csak a beküldéshez

- **Új „💾 Mentés a telefonra" gomb** a sofőr menetlevél-kitöltő oldalán: indulás
  előtt a sofőr beír pár adatot, gombnyomásra **a telefonjára menti** (localStorage),
  és az **offline is látható** a PWA-ban, offline szerkeszthető. Internet **csak a
  beküldéshez** kell.
- **„📥 Mentett menetlevelek (telefonon)" lista** a menetlevél 1. lépésén: a mentett
  piszkozatok címkével + időbélyeggel, „Megnyitás" (betöltés a szerkesztőbe) és „🗑"
  (törlés) gombbal. Offline is megjelenik.
- **Offline-biztos beküldés:** ha a beküldéskor nincs internet, az adat NEM vész el —
  automatikusan helyi piszkozatként a telefonra mentődik, és a sofőr jelzést kap
  („Nincs internet — mentve a telefonra. Küldd el később."). Sikeres beküldés után a
  hozzá tartozó helyi piszkozat automatikusan törlődik.
- **PWA offline betöltés (Fly.io):** a service worker (`sw.js`) most **network-first +
  futásidejű cache** — a sikeres azonos-eredetű oldal/JS/CSS válaszokat elmenti, így a
  sofőr-oldal a helyi piszkozatokkal **offline is betöltődik**. A SW azonos-eredetű
  (`self.location.origin`), tehát automatikusan a kiszolgáló hostot (fly.io) követi.
  CACHE `v5`→`v6` (frissülés kikényszerítése).
- **Hogyan (kliens-oldal, nincs szerver-/DB-változás):** `public/sofer.js` — perzisztens
  local-draft réteg (`soferCollectFull`/`soferApplyFull`/`saveLocalDraft`/`loadLocalDraft`/
  `deleteLocalDraft`/`renderLocalDrafts`) a meglévő (sessionStorage-os) auto-draft mellé;
  `public/sofer.html` — gomb + lista + offline-tipp; `public/i18n.js` — 10 új `sof.*` kulcs
  (RO-alap+HU); `public/sw.js` — offline cache. Cache-bust `sofer.js/i18n.js/sofer.css?v=20260714offline`.
- **Verifikáció:** a valódi local-draft kód node-harnessen: üres→„nincs mentett", mentés→1
  elem (fişă/határátlépés is elmentve), újramentés→marad 1 (nem duplikál), lista renderel,
  törlés→0. **596 Jest zöld.**

## 2026-07-14 — Sofőr mód: hamburger menü + mobil-kártyás fuvar-táblázat

- **Hamburger menü a sofőr-módban:** új ☰ gomb a felső sávban (`vs-dm-burger`).
  A 769–1024px sávban (telefon „asztali nézetben" / kis tablet) sofőr-módban a
  sidebar **off-canvas drawerré** válik, a hamburger nyitja/zárja, a tartalom
  teljes szélességű lesz. ≤768px-en a meglévő mobil felső sáv hamburgere marad.
- **A KIÍRT FUVAROK táblázata mobilon kártyás nézet (≤1024px, sofőr-módban):** a
  fejléc elrejtve, minden fuvar egy **kártya**, a cellák a `data-label` alapján
  címkézve (Ügyfél / Útvonal / KM / Ár / Sofőr / Vontató / Státusz), a fuvar-szám
  kiemelten a kártya tetején, a művelet-gombok nagyok/tapinthatók, a checkbox-oszlop
  (tömeges kijelölés — asztali funkció) rejtve. A `.table { min-width:560px }` mobil-
  szabály felülírva → nincs vízszintes túlfolyás.
- **Hogyan (kliens-oldal, nincs szerver-/DB-változás):** `public/console-shared.js`
  `renderFilteredOrders` — `data-label` a cellákon (a teljes nézetet nem érinti);
  `toggleDriverMode` a drawer-állapotot visszaállítja (`closeSidebar`).
  `public/admin.html`/`manager.html` — ☰ gomb a `vs-topbar`-ban. `public/style.css`
  additív, **kizárólag `body.vs-dm`-re szűkített** blokk. Cache-bust `?v=20260714drvmode3`.
- **Verifikáció:** headless Chromiummal (a valódi `style.css`-re) 390px és 900px szélességen
  renderelve — a kártyás nézet és a 900px-es hamburger+drawer helyesen jelenik meg. 596 Jest zöld.

## 2026-07-14 — CI: automatikus Fly.io deploy (az éles oldal Fly-on fut, nem Renderen)

- **Tünet:** a mainre mergelt változások (pl. a 🚚 Sofőr mód, a cancel-fix) **nem
  jelentek meg az éles oldalon** (`vallorsoft.fly.dev`).
- **Gyökérok:** az éles környezet átköltözött **Render → Fly.io**-ra (lásd
  `FLY-DEPLOY.md`), de a CI (`.github/workflows/ci.yml`) `deploy` jobja **csak a Render
  deploy-hookot** hívta (`RENDER_DEPLOY_HOOK_URL`). Így a main-merge egy elavult Render
  környezetet frissített, az éles Fly.io alkalmazást **soha** — az csak kézi
  `fly deploy`-jal frissült.
- **Javítás (`.github/workflows/ci.yml`):** új **`deploy-fly`** job — sikeres tesztek
  után, main-push-ra `flyctl deploy --remote-only` (`superfly/flyctl-actions`). **Egyszeri
  teendő:** a `FLY_API_TOKEN` GitHub secret beállítása (Repo → Settings → Secrets →
  Actions; token: `fly tokens create deploy`). Ha a secret hiányzik, a lépés **kecsesen
  kihagyódik** (a CI nem lesz piros). A meglévő Render job megmarad (szintén secret-guard
  mögött), így semmi nem törik el.

## 2026-07-14 — Fix: lemondott (cancelled) cég reaktiválása nem maradt meg („aktiválom, de visszavált")

- **Tünet:** egy `cancelled` státuszú, regisztrált cég a developer felületről (vagy
  akár közvetlenül Neonban) **nem volt véglegesen aktiválható** — státusza visszaállt
  `cancelled`-re / „nem íródott át".
- **Gyökérok:** a developer **szerkesztő modálja** (`saveCeg`) MINDIG küld `paid_until`-t
  (üres mezőnél explicit `null`-t). A régi reaktiválás-blokk csak akkor futott, ha
  `paid_until === undefined` (a „🔓 Activare" gomb útja), így a modál-úton **a
  `subscription_cancel_at` lemondás-jelző bent maradt**, a `paid_until` pedig NULL/múlt
  lett. A napi **cancel-scheduler** (`services/scheduler.js`) ezután a lejárt
  `paid_until` + beállított `subscription_cancel_at` miatt visszaállította a státuszt
  `cancelled`-re. Ugyanez történt kézi Neon-szerkesztésnél is.
- **Javítás (`handlers/developer.js`):** a reaktiválás mostantól **IDEMPOTENS és minden
  úton egységes**. `devCompanyUpdate` — ha a cél státusz `active`, **MINDIG** törli a
  `subscription_cancel_at` + `cancel_lastday_notified` jelzőt, és a `paid_until`-t
  érvényes (jövőbeli) értékre hozza: explicit jövőbeli dátumot tisztel, NULL/múlt/nincs
  esetén `NOW()+30 nap`, egy már meglévő jövőbeli dátumot viszont nem rövidít.
  `devActivatePayment` (fizetés-aktiválás) is törli a lemondás-jelzőt. Így „minden
  felhasználással" (gomb, modál, fizetés-aktiválás) a cég valóban használható marad.
- **Teszt (`tests/integration/dev-company-reactivate.test.js`):** +2 eset (modál-út
  explicit `null` és múlt `paid_until`), a NULL-esetes assert frissítve (cancel-jelző
  MINDIG törlődik); **596 Jest zöld**.

## 2026-07-14 — Sofőr mód: mobil-optimalizált, nagyobb & áttekinthetőbb kezelőfelület

- A „Sofőr mód" (🚚) mostantól **érintő-barát, egyszerű kezelést** is ad, nem csak
  menü-szűrést: bekapcsolva a `body` megkapja a `vs-dm` osztályt, és a felület
  nagyobb, letisztultabb lesz.
- **Mit ad (csak sofőr-módban, csak `body.vs-dm`-re szűrve — a teljes nézet változatlan):**
  - **Nagyobb menüpontok** (54–60px magas sorok, nagyobb betű + ikon) → könnyebb koppintás.
  - **Nagyobb, jól látható gombok** (min. 46px, mobilon 52px) és **nagyobb űrlapmezők**
    (min. 46–50px) → egyszerűbb kitöltés.
  - **Egyszerűbb felső sáv:** a globális kereső (`Ctrl+K`) elrejtve, a téma/mód gombok
    nagyobbak; mobilon nagyobb hamburger + szélesebb menü-drawer + nagyobb logó.
- **Hogyan (kliens-oldal, nincs szerver-/DB-változás):** `public/console-shared.js`
  `vsSyncDriverModeUI()` a `body.vs-dm` osztályt kapcsolja; `public/style.css`
  additív, **kizárólag `body.vs-dm`-re szűkített** blokk a fájl végén (desktop + mobil
  ≤768px media query). Cache-bust `style.css?v=20260714drvmode2` +
  `console-shared.js?v=20260714drvmode2`.
- **Verifikáció:** a valódi `vsSyncDriverModeUI` a `body.vs-dm` osztályt mindkét irányban
  helyesen kapcsolja (be/ki), CSS zárójel-egyensúly OK; **594 Jest zöld**.

## 2026-07-14 — ÚJ: „Sofőr mód" — egygombos egyszerűsített diszpécser nézet (admin + manager)

- **Miért:** az admin/manager gyakran csak a **sofőrrel való kapcsolattartáshoz** használja
  a konzolt (fuvarokat ír ki, kezeli a menetleveleket) — a teljes menü ilyenkor zavaró.
- **Mit:** a felső sávban új **🚚 gomb** (`driverModeToggle`, a téma-kapcsoló mellett) —
  gombnyomásra a sidebar leegyszerűsödik, és CSAK a sofőr-releváns menüpontok látszanak:
  **Vezérlőpult · Fuvar kiírás · Fuvar kezelés · Tervezőtábla · Fuvarlevelek ·
  Feltöltött iratok & CMR-ek · Belső sofőrök · Belső chat · Beállítások**. Bekapcsolva a
  fuvar-kezelésre ugrik; a gomb meleg akcenttel jelzi az aktív állapotot. A választás
  `localStorage`-ban őrződik (`vs-driver-mode`), belépéskor visszaáll.
- **Hogyan (nincs szerver-/DB-változás):** `public/console-shared.js` (KÖZÖS szekció) —
  új `VS_DRIVER_MODE_TABS` fehérlista + `vsRecomputeSidebar()` (a **csomag-kapcsoló +
  sofőr-mód szűrő EGY közös számításból**, így a két szűrő nem üti egymást),
  `toggleDriverMode()`/`vsSyncDriverModeUI()`. Az `applyFeatureFlags` erre a közös
  számításra épül át (funkció-lekérés hibája esetén is lefut). `admin.html`/`manager.html`
  topbar-gomb, `style.css` `.dm-toggle.active`, `i18n.js` `dm.enter`/`dm.exit` (RO-alap+HU).
  Cache-bust `?v=20260714drvmode`.
- **Verifikáció:** a valódi kód (`vsRecomputeSidebar`) DOM-modell elleni ellenőrzése:
  OFF=mind az 51 menüpont, ON=pontosan a 9-elemű fehérlista (üres szülő-csoportok
  becsukva), OFF-ra visszaállva teljes restore, és a csomag-kapcsoló sofőr-módban is
  felülír. **594 Jest zöld** (37 suite; DB-s suite-ok DATABASE_URL nélkül kihagyva).

## 2026-07-09 — Fix: developer reaktiválás — a `paid_until` is auto-hosszabbodik trial-lejárat után (PR #233)

- **Bug:** a developer cégkártya **„🔓 Activare"** gombja (`unblockCeg` → `devCompanyUpdate`)
  csak a `subscription_status`-t állította `'active'`-ra, a `paid_until` a múltban maradt
  (trial regisztrációnál `NOW()+14 nap`, utána lejárt). Így a felhasználó **mégsem tudott
  belépni**: a login-kapu (`routes/auth.js:136`, `paid_until < NOW()`) tovább elutasította
  „Abonamentul firmei a expirat (dátum)" üzenettel. Emellett a napi `startCancelReminderScheduler`
  másnap újra `'cancelled'`-re állította volna a státuszt, ha volt `subscription_cancel_at`.
- **Javítás** (`handlers/developer.js` `devCompanyUpdate`): ha reaktiválás (`status='active'`)
  és nincs explicit `paid_until` a hívásban, és a jelenlegi `paid_until` NULL vagy múlt →
  auto-hosszabbítás **`NOW() + 30 nap`**, `trial_email_sent=false` reset, és (ha be van
  állítva) `subscription_cancel_at=NULL` + `cancel_lastday_notified=false` törlés.
- **Nem érinti:** explicit `paid_until` a szerkesztő modálból (`saveCeg`) — tiszteletben tartva;
  jövőbeli `paid_until` — nem íródik felül; blokkolás (`status='inactive'`) — `paid_until`
  érintetlen; `devActivatePayment` (payment_request út) — már helyes volt.
- **Teszt:** `tests/integration/dev-company-reactivate.test.js` — 6 új eset (nem-dev
  interzis, múlt paid_until + cancel_at, NULL paid_until, jövőbeli megtartás, explicit
  paid_until, inactive-set). **246 Jest zöld** (240 → 246).

---

## 2026-06-29 — Kézi menetlevél-készítés (Admin/Manager) + össz-bevétel mező

- **Új „➕ Új menetlevél" gomb a FUVARLEVELEK oldalon** (admin + manager): az Admin/Manager
  pont úgy hozhat létre menetlevelet, mint ahogy egy beküldöttet szerkeszt — a meglévő
  szerkesztő-modált használja újra (üres mezőkkel). A **sofőr kiválasztható a cég belső
  sofőrjei közül** (legördülő, `getInternalDrivers`) **vagy szabadon beírható egy név**.
  A sor **ugyanúgy beleszámít a statisztikába** (tenant-kötés az `email_sofer` → `users.company_id`
  joinon át): kiválasztott sofőrnél az ő e-mailje, kézi névnél a létrehozó (Admin/Manager)
  e-mailje a tenant-horgony.
- **Új össz-bevétel mező** (`fuvarlevelek.total_pret`, nettó EUR) — mivel a kézi menetlevél
  nem egy kiírt fuvarból születik, egy önálló mezőbe írható az adott időszak teljes nettó
  keresete; a Statisztika **Áttekintés** fülén a fuvar-bevételhez adódik (KPI + havi idősor).
- **`db/fuvarlevel-price.sql`** (ÚJ, idempotens) — `total_pret NUMERIC(12,2) DEFAULT 0`.
  **`handlers/documents.js`** új `fuvarlevelCreate` (Admin/Manager, `genDocId('FUV')`,
  cégenkénti MT-YYYY-XXXX sorszám, szerveroldali derivált km/üzemanyag/diurna), `fuvarlevelUpdate`
  +`total_pret` (COALESCE — sofőr-beküldést nem nulláz), `getFuvarlevelek` admin-lista a cég
  ÖSSZES felhasználójára (a kézi menetlevél is megjelenik). **`handlers/statisticsHandlers.js`**
  `getStatsOverview` bevétel = kiírt fuvar (Finalizat) + kézi menetlevél `total_pret`.
- **UI:** a `#fuvEditModal` kétmódú (edit/create); sofőr-választó + 💶 össz-bevétel mező;
  `public/console-shared.js` `openFuvCreate`/`feDriverPicked`/mód-váltó + `saveFuvEdit` elágazás.
  i18n `fed.addNew`/`fed.createTitle`/`fed.pickDriver`/`fed.totalPret`… (RO-alap+HU), cache-bust
  `?v=20260629fuvcreate`. Valós DB nélkül 240 Jest zöld (+ require-sweep).

## 2026-06-28 — Fuvarlap nyomtatás CSAK románul + kezdő/végző dátum óra nélkül (PR #227)

- **Nyomtatott fuvarlap (PDF) — minden magyar felirat eltávolítva**, csak román:
  `routes/soferApi.js` `/api/pdf-download/:id` — a szekciócímek magyar glosszái
  törölve (`Puncte de traseu (Útvonal pontok)` → `Puncte de traseu`, ugyanígy
  Alimentări/Achiziții/Alte mențiuni); `Fuvar ID-k` → `ID-uri cursă`; `... nap` →
  `... zile`; `Data / ora plecare/sosire` (időponttal) → `Data plecare`/`Data sosire`
  **dátum óra nélkül** (új `fmtDateRo`, UTC-formázás a nap-stabilitásért).
- **Kezdő + végző dátum szerkeszthető óra nélkül (Admin/Manager):** `admin.html`/
  `manager.html` két új `type="date"` mező (`feIndulasDate`/`feErkezesDate` →
  `indulas_dt`/`erkezes_dt`); `console-shared.js` `openFuvEdit` feltölt
  (`feToDateInput`, UTC dátum-rész) + `saveFuvEdit` beolvas; `handlers/documents.js`
  `fuvarlevelUpdate` perzisztál (`::timestamptz`, UTC-éjfél, hiányzó→`COALESCE`).
- i18n `fed.startDate`/`fed.endDate`; cache-bust `?v=20260628fed2`.
- Teszt: `fuvarlevelek-db.test.js` +2 eset (PDF csak-román őr + kezdő/végző dátum);
  valós DB-vel **281 teszt zöld**.

---

## 2026-06-28 — Menetlevél: a dátum és a fuvar ID-k is szerkeszthetők (Admin/Manager) (PR #226)

- A menetlevél-szerkesztő modálban (Admin/Manager) most a **Dátum** (`data_completare`,
  `datetime-local`) és a **Fuvar ID-k** (`order_ids`, vesszővel elválasztva) is
  szerkeszthető — eddig csak megjelentek, de nem lehetett őket módosítani.
- **`public/admin.html` + `public/manager.html`** — két új mező a modal rácsában
  (`feDataCompletare`, `feOrderIds`); `data-i18n` (RO-alap + HU).
- **`public/console-shared.js`** — `openFuvEdit` feltölti a két mezőt (`feToLocalDtInput`
  helyi datetime-local konverzió; order_ids → vesszős lista); `saveFuvEdit` beolvassa
  (trim + üres kiszűrése).
- **`handlers/documents.js` `fuvarlevelUpdate`** — perzisztálja a `data_completare`-t
  (`::timestamp`) és az `order_ids`-t (`::jsonb`); hiányzó/üres érték → a meglévő marad
  (`COALESCE`), érvénytelen dátum → szintén marad.
- `i18n.js` `fed.dataCompletare`/`fed.orderIds`; cache-bust `?v=20260628fed`.
- Teszt: `tests/integration/fuvarlevelek-db.test.js` +2 eset (szerkesztés + COALESCE-megtartás);
  valós DB-vel **279 teszt zöld**.

---

## 2026-06-28 — Belső tesztek bővítése: require-sweep + web-smoke + menetlevél valós-DB (PR #225)

- **`tests/unit/require-sweep.test.js`** (ÚJ) — automatizált require-sweep: MINDEN
  modul a `handlers/`/`routes/`/`services/`/`lib/`/`middleware/` alól betöltődik-e
  hiba nélkül (a `../db` mockolva, nincs valódi kapcsolat). Syntax-/export-hibát
  azonnal elkap (a CLAUDE.md-ben eddig kézi „require-sweep" volt).
- **`tests/integration/web-smoke.test.js`** (ÚJ) — a teljes web-réteg (a server.js
  route-listája) felmountolódik-e; publikus oldalak 200; védett oldalak login
  nélkül → `/login`; szerep-eltérés → saját oldalra; `/healthz` 200. DB mockolva.
- **`tests/integration/fuvarlevelek-db.test.js`** (ÚJ, valós DB) — menetlevél teljes
  út: `POST /api/fuvarlevel-save` (indulas/erkezes/hataratok oszlopokkal),
  **`GET /api/pdf-download/:id` regresszió-őr** (a `companies.nev` join — a korábbi
  `c.denumire` bug ezt 500-ra vitte), `getFuvarlevelek`/`getFuvarlevelDetail`/
  `fuvarlevelUpdate`, és a `getFuvarlevelFieldSuggestions` (distinct + szerep-védelem
  + cross-tenant izoláció).
- Eredmény: **valós DB-vel 277 teszt zöld** (31 suite); DB nélkül 240 zöld + 37 skip
  (a valós-DB suite-ok). A CI Postgres 16 service-szel a teljes készlet fut.

---

## 2026-06-28 — Menetlevél-szerkesztő: mező-autocomplete a korábbi értékekből (PR #224)

- Admin/Manager menetlevél-szerkesztésekor minden szöveges mező gépelés közben
  felkínálja a cég eddigi menetleveleibe UGYANABBA a mezőbe már beírt, egyedi
  értékeket (autocomplete).
- **`handlers/documents.js`** — ÚJ `getFuvarlevelFieldSuggestions` (Admin/Manager,
  `company_id`-szűrt, csak olvasás): top-szintű mezők (nume_sofer, numar_camion,
  numar_remorca, alte_mentiuni) + a JSONB tömbök kulcsai (puncte tip/loc,
  alimentari loc/tip/plata, achizitii loc/produs/plata); egyedi, nem üres, max 300/mező.
- **`public/console-shared.js`** — könnyű, a szerkesztő-modálra delegált
  autocomplete-motor (megosztott, body-hoz fűzött fixed legördülő, téma-érzékeny);
  statikus mezők + dinamikusan hozzáadott sorok `data-sg`-n át; textarea is.
- Numerikus mezők (km/cantitate/litri/sumă/preț) szándékosan kimaradnak.
- Cache-bust `console-shared.js?v=20260628sg`. Valós Postgres 16-on verifikálva
  (Admin javaslatok, Sofer tiltva, nincs cross-tenant szivárgás); 130 Jest zöld.

---

## 2026-06-28 — Fix: menetlevél PDF letöltés „Eroare de server" (PR #223)

- **Gyökérok:** a `routes/soferApi.js` `/api/pdf-download/:id` útvonala a `companies`
  táblát `c.denumire`-ként kérdezte le, de a `companies` névoszlopa `nev` (a `denumire`
  a `clients` tábláé) → `column c.denumire does not exist` → a route `500 Eroare de
  server`-rel válaszolt, és a menetlevél PDF semmilyen adatot nem mutatott.
- **Javítás:** `c.denumire` → `c.nev` (alias `company_denumire` változatlan).
- Teljes kódbázis-átvizsgálás `denumire`-re: ez volt az EGYETLEN hely, ahol a `companies`
  táblát tévesen `denumire`-ként hivatkozták (máshol a `c.denumire` a `clients` tábláé,
  a cégnév `co.nev`). Valós Postgres 16-on reprodukálva + verifikálva; 130 Jest zöld.

---

## 2026-06-21 — Kedvenc helyszínek: autocomplete + koordináta-kezelés (PR #221)

- `lib/mapsProvider.js` — `_acFree` (Photon) és `_acHere` mostantól `lat`/`lng`-t is visszaad
- `public/console-shared.js` `vsAttachAutocomplete` — kézi gépeléskor koordináta törlése;
  autocomplete-választáskor `input._vsLat`/`_vsLng` beállítása; `onPick(lat, lng)` (visszafelé kompatibilis)
- `public/console-shared.js` `_rmBuildWps` — ismert koordináta átadása a waypoint-ba
  → geokódolás kihagyható, gyorsabb és pontosabb km-becslés
- `public/fav-locations.js` — cím-mező Photon autocomplete-tel; mentéskor lat/lng tárolás;
  📍 badge a táblában és a picker menüben; fuvar-kiírásból választáskor koordináta beállítva

---

## 2026-06-21 — Photon autocomplete javítás: Romania bias + POI cég-találatok

- `lib/mapsProvider.js` — Romania területi bias (`lat=45.9&lon=24.9&location_bias_scale=0.5`),
  limit 6→8, POI-típus felismerés (amenity/shop/office/craft/...) → utca+házszám a
  label-ben, duplikáció-szűrés. A cím-autocomplete mostantól az OSM-ben szereplő
  romániai cégeket/üzleteket is jobban megtalálja.

---

## 2026-06-21 — Blog rendszer: EasyMDE szerkesztő + slug-alapú URL-ek + sitemap.xml

- **`db/blog-posts.sql`** (ÚJ, idempotens) — `blog_posts` tábla: SERIAL id, egyedi slug,
  kétnyelvű mezők (title/content/excerpt/meta_desc RO+HU), cover_image_url, is_published,
  published_at. A meglévő 3 blog cikk (`developer_settings` `blog_post_1/2/3`) automatikusan
  átmigrál predefinált slug-okkal.
- **`routes/blog.js`** (FELÜLÍRVA) — `GET /api/blog/list` (közzétett cikkek listája),
  `GET /api/blog/:slug` (visszafelé kompatibilis: slug ÉS numerikus id is elfogadott),
  `GET /sitemap.xml` (dinamikus XML-sitemap: statikus oldalak + közzétett blog cikkek).
- **`handlers/developer.js`** (bővítve) — `devListBlogPosts`, `devGetBlogPost`,
  `devSaveBlogPost` (slug validáció, unique constraint kezelés), `devCreateBlogPost`,
  `devPublishBlogPost`, `devDeleteBlogPost` — mind is_dev gated + audit.
- **`public/blog-editor.html`** (ÚJ) — developer blog kezelő (`/developer/blog`): kétpaneles
  elrendezés (lista + szerkesztő), EasyMDE 2.18.0 Markdown szerkesztő RO+HU nyelven,
  slug auto-generálás ékezetleítéssel, SEO meta leírás karakterszámlálóval, cover image URL,
  közzététel/törlés gombok.
- **`public/blog.html`** (ÚJ) — publikus blog lista oldal (`/blog`): kártyás elrendezés
  cover képpel vagy emoji fallbackkel, RO/HU kétnyelvű, API-ból töltve.
- **`public/blog-post.html`** (FELÜLÍRVA) — slug-alapú blog cikk oldal: dinamikus meta tagek,
  OG tagek, Article structured data (ld+json), marked.js Markdown→HTML renderelés, CTA blokk.
- **`public/landing-editor.html`** (egyszerűsítve) — a régi 3-accordion blog szerkesztő
  eltávolítva; helyette link a `/developer/blog` szerkesztőbe.
- **`public/index.html`** — blog kártyák linkjei `/blog/1|2|3` → slug-alapú URL-ekre frissítve.
- **`routes/pages.js`** — `/blog` és `/blog/:slug` route-ok bekötve, `/developer/blog` gated.

---

## 2026-06-21 — Fuvar-sorozatok: cégenként állítható/választható fuvar-szám előtag

- **Igény:** a fuvar-szám előtagja eddig fixen `CMD` volt. Mostantól a cég SAJÁT MAGÁNAK
  állíthatja (mint a menetlevél-szériát): alapból `CMD`, de **új sorozatot is felvehet,
  átnevezhet**, beállíthat alapértelmezettet, és **fuvar-kiíráskor választhat** közülük.
- **Háttér-garancia:** a fuvar valódi azonosítója továbbra is a háttérben generált,
  cégfüggetlen véletlen kulcs (`orders.id`), és minden lekérdezés `company_id`-szűrt →
  két cég fuvarjai sosem keverednek, akkor sem, ha azonos fuvar-számot választanak.
- **`db/order-series.sql`** (ÚJ, idempotens) — `order_series` tábla (megjelenített
  `prefix` + belső `seq_key` + `is_default`); minden meglévő cég kap egy alapértelmezett
  `CMD` szériát (`seq_key='CMD'` → a meglévő `document_series` `CMD` számláló folytatódik).
  A `prefix` ELVÁLIK a `seq_key`-től → az előtag átnevezhető a számlálás megszakítása nélkül.
- **`lib/orderNo.js`** — `getDefaultSeries` + `resolveOrderSeries(db,cid,seriesId)` (idegen
  szériát sosem ad — a cég alapértelmezettjére esik vissza) + `nextFuvarNo(db,cid,year,series)`.
- **`handlers/orderSeries.js`** (ÚJ, regisztrálva) — `orderSeriesList` (Admin/Manager),
  `orderSeriesSave` (létrehozás/átnevezés), `orderSeriesSetDefault`, `orderSeriesDelete`
  (az alapértelmezett nem törölhető); CSAK Admin írhat, company_id-szűrt, `prefix`
  validáció (`[A-Z0-9]{1,10}`, `MT` foglalt), audit minden íráson.
- **Bekötés:** `handlers/orders.js` `comCreate` (`series_id`) + `bulkCreateOrders`
  (importonként egy közös széria) + `routes/inbound-orders.js` approve — mind a választott
  vagy alapértelmezett szériát használja.
- **UI:** a fuvar-kiíró űrlap „Fuvar-sorozat" választója (`oSeria`, alapértelmezett ★);
  a Beállítások → Cég & arculat → 📋 Számozás alatt **🚚 Fuvar-sorozatok** kezelő (lista
  következő számmal, alapértelmezett-jelölés, átnevezés, törlés, új felvétele). i18n
  `form.seria` + `comset.os.*` (RO-alap+HU); cache-bust `?v=20260621os`.
- **Verifikáció:** valós Postgres 16-on — default folytatás, új széria független számláló,
  átnevezés-folytonosság, cross-tenant fallback (idegen széria → saját default), migráció
  idempotencia; 100 Jest zöld + require-sweep.

## 2026-06-20 — ÚJ: ember-olvasható fuvar-szám (CMD-YYYY-XXXX)

- **Gyökér-igény:** a fuvar azonosítója eddig csak a belső, véletlenszerű kulcs volt
  (`orders.id`, pl. `CMD-MBKZ41X07AF`) — gép-barát, de csúnya és nem sorszámozott.
  Most minden fuvar kap egy cégenként/évenként növekvő, ember-olvasható fuvar-számot
  (pl. `CMD-2026-0001`); a belső `orders.id` VÁLTOZATLAN marad (minden FK/hivatkozás
  rá épül) — a fuvar-szám csak megjelenítési/keresési érték.
- **`db/order-fuvar-no.sql`** (ÚJ migráció, idempotens) — `orders.fuvar_no VARCHAR(30)`
  + `idx_orders_fuvar_no (company_id, fuvar_no)`; **visszamenőleges feltöltés** a meglévő
  fuvarokra (cégenként/évenként, `created_at`-sorrendben) + a `document_series` `CMD`
  számláló szinkronizálása a backfillelt maximumra, hogy az ÚJ fuvarok onnan folytassák.
  A sorszámozás a meglévő `document_series` mintát használja (mint a menetlevél MT-YYYY-XXXX).
- **`lib/orderNo.js`** (ÚJ) — `nextFuvarNo(db, companyId, year)`: cégenként/évenként növekvő
  fuvar-szám a `document_series`-ből (`doc_type='CMD'`); a `db` lehet pool vagy tranzakciós
  kliens. Bekötve a 3 fuvar-létrehozó úton (mind best-effort: hiba esetén `fuvar_no=NULL`,
  a fuvar mentése akkor is fut): **`handlers/orders.js`** `comCreate` + `bulkCreateOrders`,
  **`routes/inbound-orders.js`** approve.
- **Megjelenítés:** `comList` visszaadja a `fuvar_no`-t; a **fuvar-lista** első cellája a
  fuvar-számot mutatja (a belső id tooltipben), az **entitás-adatlap** (`getOrderDetail`/
  `entity-detail.js`) „Nr. cursă / Fuvar-szám" sorral; a **globális kereső** is keres rá és
  azt jeleníti meg. i18n `ed.o.fuvarNo` (RO-alap+HU); cache-bust `?v=20260620fno`.
- **Verifikáció:** valós Postgres 16-on a backfill (cégenként/évenként 1..N), a
  `document_series` szinkron, a `nextFuvarNo` folytatása és a migráció idempotenciája
  ellenőrizve; 100 Jest zöld + require-sweep.

## 2026-06-19 — Fix: ANAF CUI-lekérdezés robusztusság — timeout 25s, SSL cause-logging, jobb hibaüzenetek

- **`services/clients.js`** — `fetchJson` timeout 12 s → 25 s (ANAF lassú); hibaüzenet enrichment: a Node.js `undici`
  (`err.cause`) SSL/hálózati hiba részletei is megjelennek a szerver-naplóban és a kliens hibaüzenetben; `!r.ok` és
  `!r.data` esetén külön, érthetőbb román hibaüzenet (`Eroare ANAF (HTTP 5xx)` / `răspuns invalid`).
- **`routes/clients.js`** — `console.error` naplózás az ANAF-hibáknál (CUI + hibaüzenet → Render-logban látszik).

---

## 2026-06-19 — Fix: HERE útdíj-becslés sosem adott vissza HERE-eredményt (`bump` nem volt exportálva)

- **`lib/mapsProvider.js`** — a `bump()` függvény hozzáadva az `module.exports`-hoz. A `handlers/toll.js`
  `maps.bump(cid, 'here')`-t hívott a sikeres HERE-hívás után, de a függvény nem volt exportálva →
  `TypeError` → try/catch elkapta → a HERE-eredmény elveszett, a kód visszaesett az ingyenes becslésre.
  Megoldás: `bump` exportálva. A „🎯 Pontos (HERE)" jelölőnégyzet + beállított per-cég HERE-kulcs esetén
  mostantól valóban HERE-eredmény érkezik (`source: 'here'`).

---

## 2026-06-19 — Galéria-sablonok: minden gomb működik vagy eltűnik (nincs „halott" gomb)

> Folytatás: a sablonok ÖSSZES beépített gombja vagy valódi linkre mutat (reagál kattintásra),
> vagy — ha nincs link — **eltűnik a levélből** (nem marad rákattinthatatlan `href="#"` gomb).

- **`public/email-gallery.js`** — a `btn`/`gbtn` alapértelmezett linkje `#` helyett `{{action_url}}`;
  az 5 inline CTA-gomb (DESCOPERĂ, Află mai mult, Rămânem în legătură, Hai să începem, [ EXECUTĂ ])
  is `{{action_url}}`-t kap; a követő-gombok `{{track_url}}`-t. A footer Dezabonare/Contact linkek
  változatlanok (nem gombok).
- **Küldéskori behelyettesítés + tisztítás** (`handlers/orderEmail.js` `_applyBuilderVars`,
  `handlers/emailBuilder.js` `applyVars`): a `{{track_url}}`/`{{action_url}}` üres értéke egy
  eltávolító-jelölővé (`__VS_REMOVE__`) fordul, majd egy záró regex a **teljes `<a>` gombot törli**.
  Így link nélkül nem marad gomb; linkkel működik.
- **`public/order-email.js`** — új opcionális „🔗 Link a sablon gombjaihoz" mező (`button_link`,
  csak http/https) → a `{{action_url}}` gombok ide mutatnak; a „követés" gomb a fuvar `/t/<token>`
  linkjét használja. i18n `oe.btnLink`/`oe.btnLinkNote` (RO-alap + HU). Cache-bust
  `?v=20260619btn`. 100 Jest zöld.

## 2026-06-19 — Galéria-sablonok: céges logó a fejlécbe + működő követő-gomb ({{logo}}/{{track_url}})

> A 30 beépített e-mail-galéria sablon mostantól a **cég feltöltött logóját** jeleníti meg a
> fejlécben, és a „Urmărește" gombok a megosztott **követő-linkre** mutatnak (eddig `href="#"` volt).

- **`public/email-gallery.js`** — mind a 30 sablon fejléccellájába bekerült a `{{logo}}` helyőrző
  (fehér „chip" mögötte → bármilyen háttéren látszik; üres, ha nincs feltöltött logó → a fejléc
  változatlan). A két követő-gomb (✅ visszaigazolás, 🚚 fuvar-állapot) `href="{{track_url}}"`-t kap
  (`btn`/`gbtn` opcionális `href` paraméter).
- **`handlers/orderEmail.js`** — `_applyBuilderVars` a `{{logo}}`-t nyers HTML-ként (céges logó-kép,
  escape-elt URL) helyettesíti, a `{{track_url}}`-t a fuvar publikus `/t/<token>` linkjére (token-gen,
  ha a `tracking` funkció elérhető; különben `#`). A logó a feltöltött `company_branding`-ből.
- **`handlers/emailBuilder.js`** — `applyVars` + `ebSend` ugyanezt: `{{logo}}` a cég logója,
  `{{track_url}}` → `#` (a builder-küldésnek nincs fuvar-kontextusa). company_id-szűrt logó-feloldás.
- **Megjegyzés:** a korábban már elmentett saját sablonok a token nélkül készültek — a logó/követő-gomb
  a galériából **újra használt** (újra mentett) sablonoknál jelenik meg. Cache-bust
  `email-gallery.js?v=20260619logo`. 100 Jest zöld.

## 2026-06-19 — „Email a fuvarról": vizuális sablon-választó + céges logó a fejlécben

> A fuvar ✉️ „Email despre cursă" dialógusában mostantól a mentett **vizuális sablonok**
> (e-mail szerkesztő + galériából mentett) közül is lehet választani, és a kiküldött
> levél fejlécében a cég **feltöltött logója** jelenik meg (ha nincs, marad a „vallorSoft").

- **`handlers/orderEmail.js`** — `getOrderEmailData` mostantól visszaadja a cég
  `email_builder_templates` sablonjait is (`builder_templates`: id/név/tárgy, company_id-szűrt).
  `sendOrderEmail` új `builder_template_id` paraméter: ha választott, a sablon teljes
  HTML-je lesz a levél törzse, a `{{változók}}` ({{nev}}/{{cegnev}}/{{datum}} + fuvar-mezők
  order_id/route/status/pret/km) escape-elt behelyettesítéssel feloldva (ownership: id+company_id).
- **Céges logó az e-mail fejlécében** — a kiküldött levél (valós ÉS teszt) fejlécében a cég
  feltöltött logója (`company_branding`, `/branding/logo/<cid>.png`), ha nincs feltöltve,
  az alapértelmezett „vallorSoft" felirat marad. A branding-keret közös segéddé emelve
  (`services/email.js` `wrapBrandedEmail`, exportálva); a `sendClientEmail` is ezt használja.
  Vizuális sablonnál NEM csomagoljuk be újra (a sablon a saját arculatát hozza).
- **`public/order-email.js`** — második „Vizuális sablon (szerkesztő / galéria)" választó;
  kiválasztáskor a tárgy előtöltődik + jelzés, hogy a levél a sablon HTML-jével megy ki.
  i18n `oe.tplVisual`/`oe.tplVisualNote` (RO-alap + HU); cache-bust `order-email.js?v=20260619oetpl`,
  `i18n.js?v=20260619oetpl`. 100 Jest zöld.

---

## 2026-06-18 — Alvállalkozói GPS-követés mint developer funkció-kapcsoló (csomag + cég)

> Ellenőrzés: az új funkciók kezelhetők-e a developernél (csomagban engedélyezni/kivenni ÉS cégenként)? A legtöbb új funkció már a `VS_FEATURES` katalógusban van → a developer mind csomag- (`getPlanFeatures`/`setPlanFeature`), mind cégszinten (`devGetCompanyFeatures`/`devSetCompanyFeature`) kapcsolja. **Egyetlen kivétel volt: az alvállalkozói jármű-GPS** — nem volt önálló kulcsa (a `carrier-portal`/`tracking` alá bújt). Most külön kapcsolható.

- **`public/feature-catalog.js`** — új `carrier-gps` kulcs (Alvállalkozói jármű GPS-követés 🛰️). Alapból BE (hiányzó sor = engedélyezett → nem törő), a developer csomag- és cégszinten letilthatja.
- **Szerver-gate-ek** (`featureEnabled(cid,'carrier-gps')`): `handlers/carriers.js` `carrierVehicleSetGps` (diszpécser mentés tiltva, ha ki); `routes/carrier-portal.js` POST/PUT — GPS-mezők csak ha be (kikapcsolva a tárolt adat érintetlen marad); `routes/track.js` — az ügyfél követő-oldalon az alvállalkozói pozíció/külső-link csak ha be; `/api/carrier/me` `gps_enabled` jelző.
- **Kliens:** a diszpécser jármű-tábla „GPS" oszlopa/gombja + az alvállalkozói portál GPS-mezői (add-form + inline szerkesztő) elrejtve, ha a funkció ki van kapcsolva (`window._vsFeatures` / `me.gps_enabled`).
- 100 Jest zöld; require-sweep OK. Cache-bust `feature-catalog/console-shared/carrier ?v=20260618cgps2`.

## 2026-06-18 — Szerep-oldalak kétnyelvűsítés lezárása (sofőr/portál/alvállalkozó/könyvelő)

> A teljes admin+manager kör után a maradék szerep-oldalak átnézése. Eredmény: ezek **már nagyrészt i18n-eltek** voltak (a sofer.js/portal.js/carrier.js/konyvelo.js bőven `t()`-zik, a HTML-labelek `data-i18n`/`<span data-i18n>` mintát használnak). Egyetlen valódi maradék: az alvállalkozói portál GDPR jármű-modalja egymás mellett RO/HU volt.

- **`public/carrier.html`** — a GDPR jármű-figyelmeztető modal (cím, szöveg, „Mégsem"/„Értem →" gombok) és a vissza-link RO/HU-inline helyett `data-i18n`-re; **`i18n.js`** +6 `car.*` kulcs (`backHome`/`gdprVehTitle`/`gdprVehText`/`gdprCancel`/`gdprOk`).
- **Ellenőrzés:** sofer/portal/konyvelo HTML-ben 0 bekötetlen felirat; a JS-ekben nincs beégetett `toast/confirm/alert` (mind `t()`); minden hivatkozott kulcs létezik; `i18n.js` parse OK; 100 Jest zöld. Cache-bust `i18n.js?v=20260618roles`.
- *(A **developer** felület szándékosan kimarad — `is_dev`-only belső eszköz, HU-központú a konvenció szerint.)*

## 2026-06-18 — Teljes admin+manager panel-kétnyelvűsítés (minden felirat bekötve)

> Az admin és manager konzol ÖSSZES paneljének és moduljának beégetett magyar felirata bekötve az i18n-be (RO-alap + HU-váltó): mezőcímkék, gombok, szekció-/modal-fejlécek, `<option>`-ök, táblázat-fejlécek, hint-szövegek, placeholderök és tooltip-ek.

- **`public/admin.html` + `public/manager.html`** — ~**260 elem** kapott `data-i18n` / `data-i18n-ph` / `data-i18n-html` / `data-i18n-title` attribútumot (a két konzol azonos modaljai — user-szerkesztő, jármű-szerkesztő, külső-sofőr, gyors-jármű, menetlevél, fizetés, hibajelentés — KÖZÖS kulcsokkal). Csak attribútum-hozzáadás: az `id`/`onclick`/`class`/logika **bájtra változatlan** (onclick-darabszám 86=86 admin, 82=82 manager; id 316=316).
- **`public/i18n.js`** — **161 új kulcs** (RO+HU), a meglévők újrahasználva. A gyerek-kontrollos labeleknél a szöveg `<span data-i18n>`-be került (nincs gyermek-törlés).
- A nem fordítandó értékek szándékosan érintetlenek: státusz-kódok (`Disponibil/Alocat/...`), pénznemek (`EUR/RON`), szerepkörök.
- **Ellenőrzés:** 0 maradék beégetett `<label>` mindkét fájlban; minden hivatkozott kulcs létezik; nincs duplikált kulcs; nincs gyerek-kontrollos `data-i18n` label; `i18n.js` parse OK; 100 Jest zöld. Cache-bust `i18n.js?v=20260618panes`.

## 2026-06-18 — Kétnyelvűsítés folyt.: szerep-oldalak nav-ellenőrzés + Beállítások profil-szekció

> A menü/almenü kör után a többi szerep-oldal navigációja és a Beállítások panel látható feliratai.

- **Nav-ellenőrzés (nincs hiba):** a **sofőr** alsó-nav (`sofer.nav*`) és a **könyvelő** tab-jai (`kon.tab*`) már `data-i18n`-eltek, a kulcsok léteznek; az **ügyfél-portál** és **alvállalkozói portál** nem tab-alapú. → a navigáció minden szerep-oldalon RO-alap + HU-váltó.
- **Beállítások panel — Profil adatok (admin + manager):** a beégetett mezőcímkék i18n-eltek: **`i18n.js`** +5 kulcs (`set.fullName`/`set.emailReadonly`/`set.phone`/`set.position`/`set.saveProfile`); **`admin.html`**+**`manager.html`** `data-i18n`(+`data-i18n-ph`). Cache-bust `i18n.js?v=20260618set`; 100 Jest zöld.
- *(A panel-tartalmak teljes kétnyelvűsítése iteratív — ez a profil-szekcióval indult; a többi panel külön körökben.)*

## 2026-06-18 — Menü/almenü kétnyelvűsítés: a maradék emojis almenük (Fiók, Előfizetés)

> Az admin/manager sidebar menü- és almenüpontjai szinte mind `data-i18n`-eltek (RO+HU), de **3 színes-emojis almenü** beégetett magyar maradt → RO-ban is magyarul látszott.

- **`public/i18n.js`** — 2 új kulcs: `nav.account` (👤 Cont / 👤 Fiók), `nav.subscription` (💳 Abonament / 💳 Előfizetés).
- **`public/admin.html`** — „👤 Fiók" (`data-tab=settings`) → `data-i18n="nav.account"`; „💳 Előfizetés" (`data-tab=elofizetesek`) → `data-i18n="nav.subscription"`.
- **`public/manager.html`** — „👤 Fiók" → `data-i18n="nav.account"`.
- Ellenőrizve: az admin+manager sidebar **mind az 57 `nav.*` kulcsa** létezik az i18n.js-ben (nincs literálként megjelenő kulcs). Cache-bust `i18n.js?v=20260618navi`; 100 Jest zöld. Ezzel a két konzol teljes menüje RO-alap + HU-váltó.

## 2026-06-18 — Integrációk kártyák i18n: RO-alap + HU-váltó (egységes nyelv)

> Az Integrációk fülön a kártyák kevert RO/HU feliratúak voltak (a Feladó-fiók románul, az e-mail-intake / számlázó / CargoTrack beégetett magyarral). Most mind a konvenció szerinti: **RO-alap + HU-váltó** az i18n-en.

- **`public/i18n.js`** — ~95 új kulcs (RO+HU): `intg.*` (fül-fejlécek), `eic.*` (e-mail-intake), `bc.*` (számlázó), `ctc.*` (CargoTrack).
- **`public/admin.html`** — az Integrációk fül-fejlécek `data-i18n`/`data-i18n-html` (intro + Fuvar-számlázás + GPS/Flotta).
- **`public/email-intake-card.js`** + **`billing-card.js`** — teljes átírás `t()`-re (a render nyelvváltáskor frissül a `onLangChange → loadTab('integrations')` úton); dátum/relatív-idő a választott nyelv lokáljával.
- **`public/cargotrack-card.js`** — a statikus markup `data-i18n` attribútumokkal (`I18N.apply` a mount után), a dinamikus szövegek (badge/gombok/üzenetek) `t()`-vel.
- Cache-bust `i18n.js`/kártyák `?v=20260618i18n`; 100 Jest zöld. *(A Feladó-fiók kártya — `email-sender-card.js` — már korábban i18n-elt volt.)*

## 2026-06-18 — Feladó-fiók duplikáció megszüntetése (szerepfüggő)

> A „Cont expeditor / Feladó-fiók" (SMTP/Brevo) beállító kártya KÉT helyen jelent meg, ugyanazt a backend-konfigot szerkesztve (azonos `ebSender*` handlerek): az **Integrációk** oldalon (`email-sender-card.js`, csak Admin) ÉS az **E-mail szerkesztő** (`/email-builder`, Admin+Manager) „Cont expeditor" paneljén.

- **Szerepfüggő megoldás:** a Manager nem éri el az Integrációkat, ezért neki **az e-mail szerkesztőben marad** a feladó-fiók; az **Adminnál elrejtjük** az e-mail szerkesztőből (nála az Integrációk a forrás) → egy szerep sem látja két helyen.
- **`public/email-builder.js`** — `boot()`: `getMyFeatures.pozicio` alapján, ha NEM Manager, elrejti a „Feladó-fiók" nav-kártyát + `#sec-sender` panelt (`window.__ebHideSender`). `ebSwitch` guard: `sender` panelre Adminnál nem navigál (→ `/admin`). A párosítás-figyelmeztetés Adminnál az Integrációkra mutat. A küldés/párosítás változatlan.
- A backend (`ebSenderSave` „csak Admin") és az Integrációk `email-sender-card.js` **érintetlen**. Cache-bust `email-builder.js?v=20260618dedup`; 100 Jest zöld.

## 2026-06-18 — Integrációk oldal: egységes, szimmetrikus kártya-megjelenés

> Az Integrációk fülön három eltérő stílusú kártya keveredett (`.glass` 18–22px, a CargoTrack `.ct-card` beégetett fehérrel + `max-width:560px` + 16px, az e-mail-intake `.eic`), ezért aszimmetrikus volt. Most minden kártya azonos kinézetű.

- **`public/style.css`** (additív, a fájl végén, **csak `[data-pane="integrations"]` alá szűkítve**) — minden szekció-kártya azonos szélesség (full), padding (22px), sarok (`--radius-lg`), keret (világosban `#e2e8f0`) és térköz (20px); a **CargoTrack kártya a rendszer-témához igazítva** (világos+sötét: háttér/keret/szöveg/inputok/gombok), így már nem a beégetett fehér 560px-es widget. Más oldalt nem érint.
- **`public/billing-card.js`** — a számlázó-választó chipek **egyenlő oszlopos rácsban** (`repeat(auto-fit,minmax(120px,1fr))`, középre igazítva) a korábbi változó szélességű flex helyett → szimmetrikus sor.
- Cache-bust `style.css`/`billing-card.js` `?v=20260618sym`. 100 Jest zöld. *(A kártyák kevert RO/HU feliratai külön i18n-kör — ez a kör csak a vizuális szimmetria.)*

## 2026-06-18 — Jogi oldalak (RO) bővítése az alvállalkozói GPS-funkcióval

> Az alvállalkozói jármű GPS-követés bevezetése után a román jogi/GDPR oldalak frissítve, hogy lefedjék az új adatkezelést.

- **`public/privacy.html`** — új §4.4.1 (alvállalkozói járművek GPS-e: megosztott link és/vagy az alvállalkozó által megadott CargoTrack object_id+API-kulcs; az alvállalkozó önálló adatkezelő a saját sofőrjei felé, Legea 190/2018; a kulcs AES-256-GCM-mel titkosítva, sosem kerül vissza) + §4.4.2 (publikus követő-link minimális adattal, visszavonható token); §7 destinatari + a HU összefoglaló kiegészítve.
- **`public/terms.html`** — új §14.1 (az alvállalkozó/Ügyfél szavatolja, hogy joga van a link/kulcs megosztásához és tájékoztatta a sofőrjeit; a kulcsok titkosítva, a publikus link minimális adatot mutat).
- **`public/dpa.html`** — §5 új adatkategória-sor (alvállalkozói GPS) + §9 subprocesszor-sor (alvállalkozó saját GPS-rendszere). Verzió 1.1, dátum 18.06.2026 (privacy/terms/dpa).
- **`CLAUDE.md`** Jogi/GDPR szekció: subprocesszor-tábla + „Kezelt személyes adatok" kiegészítve. *(A statikus oldalak a dinamikus jogi rendszer fallbackjei; kötelező újra-visszaigazolás nem indul automatikusan — ha kell, a developer a `notify_version`-nel kérheti.)*

## 2026-06-18 — ÚJ: alvállalkozói (carrier) jármű GPS-követés — megosztott link + opc. CargoTrack kulcs

> Eddig csak a SAJÁT flotta GPS-ét lehetett követni (a cég CargoTrack-fiókján). Mostantól az **alvállalkozó (Extern fuvar) járművéhez** is köthető követés: (1) **megosztott publikus követő-link** (bármilyen GPS-rendszerből), és/vagy (2) **CargoTrack object_id + API-kulcs** az élő pozícióhoz a térképen. Felvitel az **alvállalkozói portálon** (a fuvarozó maga) ÉS a **diszpécser** oldaláról; a link az **ügyfél követő-oldalán** is megjelenik.

- **`db/carriers-vehicle-gps.sql`** (ÚJ migráció) — `carrier_vehicles` + `track_url`, `gps_object_id`, `gps_api_key_enc` (AES-256-GCM). A kulcs a kliensbe SOHA nem kerül vissza (csak „van-e kulcs" jelző). A fájlnév a `carriers-ap.sql` UTÁN rendeződik (a tábla onnan jön).
- **`routes/track.js`** — ha a saját flotta nem ad pozíciót, a `carrier_vehicles`-ből (rendszám-egyezés szóköz-/kisbetű-függetlenül) feloldja: élő CargoTrack pozíció (saját kulccsal) → autó-marker, és/vagy `external_url` → „Urmărire externă" gomb. Best-effort, cache-elt.
- **`handlers/carriers.js`** — `carrierVehicleList` már nem szivárogtatja a titkosított kulcsot (csak `has_gps_key`); új `carrierVehicleSetGps` (Admin/Manager, tulajdon-ellenőrzött, AES-titkosítás, jelszó-megőrzés, audit).
- **`routes/carrier-portal.js`** — a portál jármű-CRUD kezeli a `track_url` + `gps_object_id` + `gps_api_key` mezőket (titkosítva, link-validációval, kulcs-megőrzéssel).
- **UI:** diszpécser (Bejövő számlák → alvállalkozói jármű-tábla „GPS" oszlop + 📍 szerkesztő-modal), alvállalkozói portál (jármű add/edit GPS-mezők + 🛰️/🔗 jelző), publikus `track.html` („🛰️ Urmărire externă" gomb). Új i18n `trk.externalTrack` / `cs.cv.*` / `car.*` (RO-alap+HU); cache-bust `?v=20260618cargps`. 100 Jest zöld.

## 2026-06-18 — Tracking: élő GPS minden aktív státusznál (nem csak Alocat/In Curs)

> A követő-oldalon a térkép megjelent, de „Poziția GPS nu este disponibilă" volt akkor is, ha a jármű GPS-re volt kötve és párosítva — mert az élő pozíciót csak `Alocat`/`In Curs` státusznál kértük le. A `Disponibil` (Înregistrat) fuvarnál így sosem jött a pozíció.

- **`routes/track.js`** — az élő GPS-lekérés státusz-feltétele kibővítve **minden aktív státuszra**: `Disponibil`, `Alocat`, `Extern`, `In Curs`, `Parkolt`, `Raktarban`. A lezárt/törölt (`Finalizat`/`Anulat`) kizárva (ott a jármű már más fuvaron lehet → félrevezető lenne; a `Finalizat` a kézbesítve-jelzést kapja, a tervezett-útvonal térkép marad). Párosítás/kulcs/cache logika változatlan. 100 Jest zöld.

## 2026-06-18 — Tracking-oldal: tervezett útvonal térkép élő GPS nélkül is

> A publikus követő-oldal (`/t/<token>`) eddig élő GPS hiányában csak egy „Poziția GPS nu este disponibilă" szöveget mutatott, alatta üres oldallal. Mostantól, ha nincs élő GPS, a **felrakó → lerakó tervezett útvonal** jelenik meg térképen.

- **`routes/track.js`** — a `/api/track/:token` válasz új `route: { from, to }` mezőt ad: a felrakó/lerakó cím **geokódolva** (`lib/routeEstimate.geocodeCached`, `geo_cache` mögött + tokenenkénti 1 órás memória-cache; best-effort — hiba nem dönti el az oldalt). Minimális adatkiadás elve megőrizve (nincs új érzékeny mező).
- **`public/track.html`** — térkép-render: élő GPS → autó-pozíció (mint eddig); ha nincs GPS, de van geokódolt útvonal → **felrakó (zöld) → lerakó (piros) `circleMarker` + szaggatott összekötő vonal**, `fitBounds`-szal; ha egyik sincs → a régi szöveges jelzés. A markerek `circleMarker`-ek (nincs külső ikon-kép függés). 100 Jest zöld.

## 2026-06-18 — Fix (valódi gyökérok): hibás/markdown-os `APP_URL` env → minden e-mail-link érvénytelen

> A követő-link a `[https://...](https://...)/t/<token>` formában ment ki, mert maga az **`APP_URL` környezeti változó volt markdown-osan beállítva** (Render env): `base + '/útvonal'` így `[url](url)/útvonal`-t adott. A token mindig jó volt — a zárójelek (a hibás base) törték el. Ez minden APP_URL-ből épülő linket érintett (követés, meghívó, jelszó-reset, portál/alvállalkozó, előfizetés).

- **TEENDŐ a Renderen:** az `APP_URL` env-et tiszta URL-re kell állítani (`https://vallorsoft.onrender.com`), markdown/zárójel nélkül.
- **`lib/appUrl.js`** (ÚJ) — `appBaseUrl(fallback)`: a tiszta báziscímet adja vissza akkor is, ha az `APP_URL` markdown-osan/körítéssel lett megadva (kinyeri a `(...)`-ben lévő URL-t, ill. az első http(s) URL-t; záró `/` levágva). Így egy elgépelt env sem tudja eltörni a linkeket.
- **Bekötve** minden APP_URL-ből linket építő helyen: `handlers/orderEmail.js`, `services/email.js`, `routes/auth.js`, `handlers/clientPortal.js`, `handlers/carriers.js`, `routes/public-register.js`, `routes/trial-select.js`, `routes/subscription-cancel.js`, `services/scheduler.js`, `handlers/billingHandlers.js`, `handlers/emailTemplates.js`, `handlers/developer.js`, `handlers/stripe.js`, `routes/client-mail.js`.
- **`tests/unit/app-url.test.js`** (ÚJ) — markdown/záró-perjel/üres/körítés esetek. 100 Jest zöld. **Deploy/restart + a Render `APP_URL` javítása után él.**

## 2026-06-18 — Fix: követő-link érvénytelen e-mailben (markdown `[url](url)` zárójelek) — PR #199

> A kiküldött e-mailekben a publikus követő-link (`/t/<token>`) **érvénytelen** volt: markdown `[url](url)/t/token` formában jelent meg, és a levelező-/chat-appok a **zárójeleknél elvágták** a linket. A token mindig jó volt — csak a zárójelek rontották el.

- **Gyökérok:** a kód mindenhol rendes HTML `<a>` linket állít elő, de a leveleket **csak `htmlContent`-tel** küldtük ki → a **Brevo automatikusan generál sima-szöveges változatot, és a linkeket markdown formában (`[url](url)`) írja**. A plain-text részt mutató kliensek így törött linket kaptak. Renderen ez különösen érint, mert a kimenő levél a cégenkénti **Brevo fallbacken** megy.
- **`services/email.js`** — új `htmlToPlainText()` segéd (a linkeket **nyers URL-ként** adja vissza, sosem `[ ]`/`( )` köré csomagolva), és minden küldő-ágra explicit szöveges rész (`textContent` Brevónál, `text` nodemailernél): `sendClientEmail`, `_brevoSendCompany`, `getCompanyMailer` SMTP, valamint a meghívó/jelszó-reset/developer/lemondás rendszer-levelek. Exportálva teszteléshez.
- **`tests/unit/email-plaintext.test.js`** (ÚJ) — a követő-link nyers URL, nincs `()`/`[]`; eltérő linkszövegnél „szöveg: URL". 96 Jest zöld (30 kihagyott valódi-DB suite). **Deploy/restart után él.**

## 2026-06-18 — Sablon→csatolmány auto-pipa (opcionális) + pecsét/aláírás ráégetés CSP-fix

> Két dolog: (1) az „Email a fuvarról" sablon-választója bejelöli a megfelelő csatolmányt (opcionális, módosítható); (2) javítva a pecsét/aláírás ráégetés, ami CSP-blokk miatt nem működött.

- **`public/order-email.js`** — sablon kiválasztásakor a megfelelő csatolmány **automatikus (de opcionális) bejelölése**: `invoice_notify` → számla-PDF; `order_confirm_carrier` → megrendelő-dok (az **aláírt/pecsételt** verzió preferálva, ha van). Csak bejelöl (nem vesz le), a felhasználó szabadon módosítja. Cache-bust `?v=20260618oe3`.
- **`server.js` CSP-fix (pecsét/aláírás ráégetés)** — a `connectSrc` kibővítve: **`data:`** (a `pdf-lib` `fetch(dataURL)`-ja az aláírás/pecsét PNG-hez), **`https://cdnjs.cloudflare.com`** + **`blob:`** (a `pdf.js` worker letöltése → blob-worker; a `workerSrc` eddig is `'self' blob:` volt, de a cross-origin worker-URL-t a böngésző blokkolta, a fetch-fallbacket pedig a `connectSrc` tiltotta). Ezzel az aláíró-ablak renderel + a `buildSignedPdf` ráégeti a pecsétet/aláírást. **Deploy/restart után él.**

## 2026-06-18 — „Email a fuvarról" bővítés: követő-link pipa + mentett sablonok + teszt (közös cím)

> Az „Email a fuvarról" összeállító kiegészült: (1) pipálható a **követő-link** (fuvar elfogadva/visszaigazolva + autó-követés), (2) **mentett sablonokból** előtölthető a tárgy+üzenet, (3) **teszt** gomb, ami a **közös VallorSoft címről** a saját címedre küld (a valós küldés továbbra is csak a cég SMTP-jén megy).

- **`handlers/orderEmail.js`** — `getOrderEmailData` most ad `templates` (a cég mentett tranzakciós sablonjai, a fuvar adataival szövegesen előtöltve), `tracking_available`/`tracking_url` mezőt is. `sendOrderEmail`: új `include_tracking` (a publikus `/t/<token>` link beszúrása a body-ba — token-generálás a `tracking` feature-gate mögött) és `test` (a KÖZÖS címről `sendClientEmail`-lel a saját címre; a valós küldés a cég SMTP-jén). Csatolmányok a tesztben is mennek.
- **`handlers/emailTemplates.js`** — új NEM-enumerable `renderCompanyTemplates(cid,lang,vars)` segéd: a fehérlistás sablonok (tárolt vagy alapértelmezett) `{{vars}}`-behelyettesítve + HTML→szöveg, az összeállító előtöltéséhez.
- **`public/order-email.js`** — sablon-választó (előtölti a tárgyat+üzenetet), „🌍 Követő-link" checkbox (ha a funkció elérhető), „✉️ Teszt magamnak" gomb. i18n `oe.tracking/tpl/tplNone/test/testSentTo` (RO-alap+HU). Cache-bust `?v=20260618oe2`; 93 Jest zöld.

## 2026-06-18 — „Email a fuvarról": pipálós fuvar-adatok + csatolmányok (megrendelő/számla/fotók)

> Egy kiírt fuvarhoz tartozó levél tetszőleges címre (külső VAGY belső). Küldés előtt pipálással választod ki, MELY fuvar-adat kerüljön a szövegbe és MELY fájl menjen csatolmányként (megrendelő eredeti/aláírt-pecsételt, sofőr-POD-fotók, számla-PDF). Ami nincs pipálva, az nem kerül bele.

- **`services/email.js`** — a `getCompanyMailer.send` + `_brevoSendCompany` mostantól **csatolmányt** is küld (`attachments:[{name,contentBase64}]` → nodemailer `attachments` / Brevo `attachment`).
- **`handlers/orderEmail.js`** (ÚJ) — `getOrderEmailData(order_id)`: a fuvar kiválasztható adat-mezői (RO címkékkel) + ügyfél-e-mail + **elérhető csatolmányok felsorolása** (order_documents eredeti/aláírt, `documents` POD-fotók a fuvarhoz, `invoices` PDF-link) — mind `company_id`-szűrt, base64 nélkül. `sendOrderEmail`: a kipipált mezőkből épít adat-táblát + a kipipált csatolmányokat base64-ben feloldja (data-URI strip; külső URL/számla-PDF best-effort letöltés; darab- és méret-korlát), majd a **cég saját SMTP-/feladó-fiókján** küld (nincs beállítva → RO hiba). Admin/Manager, paraméteres, audit.
- **`public/order-email.js`** (ÚJ) — `openOrderEmail(orderId)` dialógus: címzett (ügyfél-e-mail előtöltve, bármilyen cím), tárgy, üzenet, **„Fuvar-adatok" checkbox-csoport** (alap: bepipálva), **„Csatolmányok" checkbox-csoport** (alap: kipipálatlan). A fuvar ⋯ menüjében „✉️ Email a fuvarról" váltja a korábbi egyszerű sablon-küldést.
- **i18n** `cs.ol.mOrderMail` + `oe.*` (RO-alap+HU); regisztráció `routes/execute.js`. Cache-bust `?v=20260618oe`; 93 Jest zöld.

## 2026-06-18 — Külső levelek a cég SMTP-jén, közös cím csak rendszer-értesítésre

> Tiszta szétválasztás: a cég KÜLSŐ levelei (sablonból küldés ügyfélnek/más cégnek, e-mail-szerkesztő) a **cég saját SMTP-fiókján** mennek (Integrációknál beállítva); a **közös VallorSoft cím** csak rendszer-értesítést küld (regisztráció, lejárat, szerviz) — és a teszt-leveleket.

- **`handlers/emailTemplates.js` `sendTemplatedEmail`** — valós küldés (külső címzett) mostantól a **cég saját feladó-fiókján** (`getCompanyMailer` → SMTP, Brevo-fallback). Ha nincs beállítva → RO hibaüzenet: „Configurați contul de e-mail (SMTP) în Integrări…". A **teszt** (`test:true`) a KÖZÖS VallorSoft címről a belépett felhasználó SAJÁT címére megy (a megadott címet figyelmen kívül hagyja — nem lehet vele bárhová küldeni).
- **`public/email-sender-card.js`** (ÚJ) — a feladó-fiók (SMTP/Brevo) beállító kártya az **Integrációk** fülön (`#emailSenderCardBox`, csak Admin), a meglévő `ebSenderGet/Save/Test/Delete` handlereken. Bekötve `admin.js` `loadTab('integrations')`-be.
- **`public/email-templates.js`** — a teszt-küldés `test:true`-val megy (saját címre); ~25 új `es.*` + `etpl.sentTest` i18n kulcs (RO-alap+HU).
- A **vizuális e-mail-szerkesztő** (`ebSend`) eddig is a cég SMTP-jén ment — változatlan, így a szabály egységes. Cache-bust `?v=20260618tpl2`; 93 Jest zöld.

## 2026-06-18 — Tranzakciós e-mail sablon: közvetlen küldés címzettnek + folyamatba kötés

> A „Șabloane e-mail" (tranzakciós sablonok) eddig csak szerkeszthető + teszt-küldés (saját címre) volt. Most bármely sablon közvetlenül elküldhető valódi címzettnek, és a fuvar- ill. számla-folyamatba is be van kötve.

- **`public/templated-email.js`** (ÚJ, közös) — `window.sendTemplatedEmailDialog({templateKey, keys, vars, toEmail, title})`: dialógus sablon-választóval (ha több kulcs), címzett-mezővel és a sablon `{{változó}}`-mezőivel; a meglévő `gas('sendTemplatedEmail')`-t hívja (cég sablonja, szerver-oldali escape). Bekötve admin/manager HTML-be.
- **E-mail sablonok oldal** (`public/email-templates.js`) — minden sablonhoz **„📧 Küldés címzettnek"** gomb (a teszt-küldés mellett) → a dialógust a sablon kulcsára rögzítve nyitja.
- **Fuvar-folyamat** (`public/console-shared.js`) — a fuvar-sor ⋯ menüjében **„📧 Sablonból e-mail"**: `vsSendOrderTplMail` a `_ordersAllCache`-ből (idézőjel-biztos) tölti elő az `order_id`/`route`/`client`/`status`-t.
- **Számla-folyamat** (`public/invoices-out.js`) — a Kimenő számlák során **📧** gomb: `invOutSendTpl` a `invoice_notify` sablont tölti elő (`client`/`invoice_no`/`order_id`).
- **i18n** (`public/i18n.js`) — `etpl.sendToBtn`, `cs.ol.mTplMail`, `etpl.var.*` (RO-alap+HU). Cache-bust `?v=20260618tpl`. A küldés a KÖZÖS VallorSoft Brevo-címről megy (mint eddig is a `sendTemplatedEmail`), `mail_log`-ba naplózva; 93 Jest zöld.
- **Címzett auto-kitöltés (követő commit):** a fuvar (`handlers/orders.js` `comList` → `clients.email` join `o.client_id`-n) és a számla (`routes/invoices.js` lista → `orders`→`clients` join) mostantól visszaadja az ügyfél e-mailjét, és a dialógus **előtölti a címzettet** (`vsSendOrderTplMail`/`invOutSendTpl` `toEmail`). Ha nincs `client_id`/e-mail, a mező üres marad (kézzel kitölthető). Cache-bust `?v=20260618tpl2`.

## 2026-06-18 — Szerviz-riasztás valós idejűvé tétele + részletes (autó+szerviz) e-mail

> A km-alapú szerviz-riasztás már nem a 12 órás seprésre vár, hanem a GPS-km friss leolvasása után azonnal megy; az e-mail pedig járművenként kiírja a teljes autó- és szerviz-adatot.

- **`services/scheduler.js` `startGpsMileageScheduler`** — a GPS km-óra leolvasás **24 óránként → óránként** (env `GPS_MILEAGE_INTERVAL_MIN`, alap 60, min 5; átfedés-őr). Minden cég km-frissítése **UTÁN AZONNAL** lefut a szerviz-esedékesség ellenőrzés (`_dispatchServiceAlerts`) → a km-alapú push + e-mail a leolvasási cikluson belül megy, nem 12 óra múlva.
- **Közös `_dispatchServiceAlerts(cid)`** kiemelve (push + Notifications + e-mail + `last_alert_at` hetente-egyszer őr). A `startServiceDueScheduler` (12 órás) megmaradt **seprés-biztonsági hálóként** (dátum-alapú esedékesség + GPS nélküli cégek).
- **Részletes e-mail** (`handlers/fleetCompliance.js` `computeServiceDueAlerts` + e-mail-törzs) — járművenként blokk: **autó-adat** (rendszám, márka/típus, aktuális km-óra) + **szerviz-adat** (esedékesség km/dátum, állapot, szerviz típusa RO-ul, utolsó szerviz dátuma, **költség RON**, **megjegyzés** teljes hosszában max 300 kar). A `_alertEmailBody` rugalmas (táblázat VAGY blokk). 93 Jest zöld.

## 2026-06-18 — Km-/dátum-alapú szerviz-esedékesség riasztás (GPS km) + e-mail értesítő a lejáratokról és szervizekről

> Két új, teljesen bekötött funkció: (1) a szerviz „köv. esedékes km" összevetése az élő GPS km-órával → push + vezérlőpult-sáv, amikor közeleg/elérte; (2) a lejáratokról ÉS az esedékes szervizekről e-mail is megy az Admin/Manager felhasználóknak a cég saját feladó-fiókjáról (RO).

- **`db/service-due-alert.sql`** (idempotens) — `vehicle_service_log.last_alert_at DATE` (hetente-egyszer duplikáció-őr a riasztás-ismétléshez, mint a `document_expiries`-nél). A `next_due_km`/`next_due_date` mezők már léteztek.
- **`handlers/fleetCompliance.js`** — új `computeServiceDueAlerts(cid, {onlyStale})` belső segéd (NEM-enumerable → `/api/execute`-en át nem hívható): járművenként a LEGUTÓBBI szerviz `next_due_km`-jét veti össze az aktuális kilométerórával (a nagyobbat veszi: élő GPS km-óra `gps_mileage_log` **VAGY** menetlevél-becslés = utolsó szerviz km + azóta megtett `fuvarlevelek.total_km` — így GPS-kilométeróra nélkül is működik), illetve a `next_due_date`-et a mai dátummal. Küszöb: 2000 km / 30 nap (vagy már túllépve). Új `getServiceDueAlerts` handler (Admin/Manager, read-only, `company_id`-szűrt, paraméteres).
- **`services/scheduler.js`** — új `startServiceDueScheduler` (12 órás): a küszöbön belüli/túllépett szervizekről **push** (`sendPushToRole` Admin/Manager) + **Notifications-központ** (`notify`) + **e-mail** (a **KÖZÖS VallorSoft címről** — `sendClientEmail` → `BREVO_SENDER`, pont mint a regisztrációs/rendszer-leveleknél; RO). Hetente ismétel (`last_alert_at`). A **`startExpiryScheduler`** is kap **e-mailt** a meglévő push/notify mellé (a lejáró dokumentumokról). Új közös segédek: `_alertEmailBody` (RO törzs; a fejlécet a `sendClientEmail` rakja rá) + `_emailAlertToAdmins` (a cég Admin/Manager felhasználóinak a közös címről, best-effort — Brevo nélkül csendben kihagyja).
- **Vezérlőpult-sáv:** `public/fleet-extra.js` `renderDashServiceAlert` (🔧 sáv: „még N km"/„N km túllépve"/„N nap"/„LEJÁRT", kattintásra a Szerviz-naplóra ugrik) — új `#dashServiceAlert` konténer az admin/manager vezérlőpulton, `loadDashboard` hívja (`console-shared.js`). 4 új i18n kulcs (`fe.dash.serviceDue/kmLeft/kmOver/toService`, RO-alap+HU).
- **Bekötés:** `server.js` `startServiceDueScheduler()`; cache-bust `i18n/console-shared/fleet-extra.js?v=20260618svc`. Multi-tenant + paraméteres SQL + best-effort e-mail; 93 Jest zöld.

## 2026-06-18 — Előfizetés lemondás (dezabonare) türelmi idővel + visszavonás

> Az Admin az Előfizetés pane-en lemondhatja az előfizetést, de a hozzáférés a már kifizetett időszak végéig megmarad. E-mail értesítő „M-am răzgândit" gombbal, és az utolsó napon emlékeztető.

- **`db/subscription-cancel.sql`** (idempotens) — `companies.subscription_cancel_at` (lemondás időpontja, NULL = nincs) + `cancel_lastday_notified`. A lemondás **NEM** állítja azonnal `cancelled`-re a státuszt (azt a login-kapu tiltaná) — a státusz `active`/`trial` marad, a hozzáférés a meglévő `paid_until`-kapun ér véget magától.
- **`handlers/billingHandlers.js`** — `cancelSubscription` (Admin; csak aktív/trial + hátralévő idő esetén; beteszi a jelzőt, RO értesítő e-mailt küld a `paid_until`-ig tartó hozzáférésről + „M-am răzgândit" linkkel; audit), `reactivateSubscription` (Admin; törli a jelzőt; audit). A `getMySubscription` mostantól ad `cancel_pending`/`cancel_at`/`can_cancel` mezőt is.
- **`routes/subscription-cancel.js`** — publikus `GET /abonament/reactivare?cid&tok` (bejelentkezés nélkül, az e-mail gombja): HMAC-token (a lemondás időpontjához kötve, timing-safe összevetés) → törli a jelzőt, meleg arculatú RO visszajelző oldal. A token újraaktiválás után érvénytelen.
- **`services/email.js` `sendSubscriptionCancelEmail`** — RO platform-értesítő (közös Brevo feladóról), „M-am răzgândit" zöld gombbal; lemondáskor és az utolsó napon is. `mail_log` (`type='subscription'`).
- **`services/scheduler.js` `startCancelReminderScheduler`** (24 órás) — az utolsó napon (`paid_until = ma`) emlékeztető e-mail a lemondott, de még hozzáférő cégeknek („még meggondolhatja magát"), majd a lejárt lemondott cégek véglegesítése `cancelled` státuszra.
- **UI:** Admin → Beállítások → 💳 Előfizetés státusz-kártyáján „Anulează abonamentul" gomb; lemondás után piros sáv a hátralévő napokkal + „↩️ M-am răzgândit" gomb. RO feliratok. Cache-bust `console-shared.js?v=20260618cancel`; 93 Jest zöld.

## 2026-06-17 — Beállítások pane-fix + PDF/e-mail kész sablon-galériák

> Két javítás: (1) az Admin **Beállítások** almenüinek pane-jei a teljes weblap aljára renderelődtek; (2) a PDF-sablonokhoz és a tranzakciós e-mail sablonokhoz is bekerült a „kész sablon" galéria (mint a vizuális e-mail-szerkesztőnél).

1. **HIBAJAVÍTÁS — Beállítások pane-ek a weblap alá csúsztak** (`public/admin.html`): a `company-settings`, `pdf-settings` és `elofizetesek` pane-ek a `#mainContent`/`app-layout` lezárása UTÁN voltak a DOM-ban (elárvult, 0-behúzású blokk), ezért az almenüre kattintva a tartalom a teljes oldal alján jelent meg, nem a normál content-területen. A három pane visszahelyezve a `#mainContent`-en belülre; a lezáró tagek a panek után. Div-egyensúly ellenőrizve (590/590). A `manager.html` már helyes volt.
2. **PDF kész sablonok** (`public/pdf-gallery.js` ÚJ — `window.PDF_PRESETS`): dokumentumtípusonként (Fuvar-lista/Menetlevél/CMR/Számla-kísérő) **≥3 kész preset**, az ELSŐ minden típusnál az „Implicit (sistem)" — a rendszer által automatikusan kitöltött kinézet, így a meglévő alap is választható/visszaállítható tételként jelenik meg. A presetek kódból jönnek (mindenkinek elérhető), egy kattintással az űrlapba töltődnek (fejléc/lábléc/akcent/logó), majd a felhasználó testreszabja és SAJÁT sablonként menti (meglévő `pdfTemplateSave`). UI: „✨ Kész sablonok" sor a `pdf-settings.js`-ben (`applyPreset`).
3. **Tranzakciós e-mail kész sablonok** (`public/email-templates-gallery.js` ÚJ — `window.ETPL_PRESETS`): kulcsonként (fuvar-visszaigazolás/státusz/árajánlat/számla/általános) **≥3 kétnyelvű (RO+HU) preset** (Implicit + Formális + Barátságos). Egy kattintással a kártya Tárgy/Törzs mezőibe töltődik, majd a meglévő `emailTemplateSave`-vel mentődik. UI a `email-templates.js`-ben (`applyPreset`).
4. **Wiring:** új script-ek az `admin.html`+`manager.html`-be (`pdf-gallery.js`, `email-templates-gallery.js`), cache-bust `?v=20260617tpl`; 4 új i18n kulcs (`pdfset.presets`/`presetLoaded`, `etpl.presets`/`presetLoaded`, RO-alap+HU). Backend érintetlen (a presetek kliens-oldaliak, a meglévő mentő-végpontokat hívják). 93 Jest zöld.
5. **PDF sablon-mockupok** (`public/pdf-template-mockups.html`, jóváhagyásra) — önálló, A4-stílusú, nyomtatható mockup 5 dokumentumról: **Listă comenzi**, **Notă însoțitoare factură**, **Aviz de însoțire a mărfii** (új opció), **CMR** (a hivatalos CMR/IRU formanyomtatvány hű mása: 1–24 dobozok, kitölthető `contenteditable` mezők, 5 példány-szín váltó + háromnyelvű változat RO·EN·DE / RO·EN·FR egymás alatti feliratokkal), **e-CMR** (digitális modell: QES aláírás 3/3 + observații + SHA-256/QR). Csak vizuális minta — a tényleges PDF-bekötés a jóváhagyás utáni külön kör.

## 2026-06-17 — E-mail galéria: 30 kész sablon mindenki számára (PR #180 + #181)

> A vizuális e-mail-szerkesztő (`/email-builder`) „🎨 Galéria" füle 30 beépített, kész e-mail-sablonnal — különböző színekben és formákban. Egy kattintással a szerkesztőbe tölthető, testreszabható és saját sablonként menthető.

- **`public/email-gallery.js`** — a sablonok **kódból** jönnek (nem cégenkénti DB-tétel) → minden cég ugyanazt a galériát látja, nincs cégenkénti feltöltés. 30 db:
  - **12 alap** (PR #180): 🌅 Napnyugta · 🌊 Óceán üzleti · ✅ Erdő visszaigazolás · 🖤 Espresso prémium · ⚪ Minimál · 🎉 Korall promó · 📰 Teal hírlevél · 🟣 Lila kreatív · 🔔 Borostyán emlékeztető · 🏢 Navy klasszikus · 🔴 Piros sürgős · 💗 Pasztel köszönő.
  - **+18 új** (PR #181) — **komolyabb/sűrűbb:** 🧾 Számla/kimutatás (tétel-tábla) · 📋 Részletes árajánlat (rúta-tábla) · 📊 Havi riport (stat-rács) · ⚖️ Hivatalos értesítés · 🗞️ Több szekciós hírlevél · 🚚 Fuvar-állapot tábla · 💲 Árlista · 📅 Időpont-visszaigazolás · 🏆 Éves összegzés; **futurisztikus:** ⚡ Neon · 🔮 Üveg-gradiens · 💻 Terminál/tech · 🌈 Holografikus · 🌃 Cyberpunk · 🔷 Elektromos minimál · 🌌 Kozmikus; **modern:** ☁️ Lágy modern · 🎨 Gradiens mesh.
- **E-mail-biztosság:** mind táblázatos elrendezés + inline CSS; a gradienses (futurisztikus) sablonoknál `solid` szín-fallback a nem támogató kliensekhez (pl. Outlook). Mindegyik a `{{nev}}` / `{{cegnev}}` / `{{datum}}` helyőrzőket használja.
- **UI:** új „🎨 Galéria" nav-kártya + panel — élő, kicsinyített (sandbox-olt iframe) előnézet + „✏️ Használ" (a GrapesJS-be tölti ÚJ sablonként → testreszabás + saját mentés) + 👁️ nagyítható előnézet. Új `darkWrap`/`gbtn` segédek a sötét/futurisztikus kártyákhoz. RO+HU nevek. **Tisztán kliensoldali** — backend/DB érintetlen. Cache-bust `?v=20260617eb4`; 93 Jest zöld.
- **Deploy-javítás:** a 30-sablonos PR (#181) main-push CI-futása a `concurrency: cancel-in-progress` miatt megszakadt, így a Render auto-deploy nem futott (élesen a 12-sablonos verzió maradt) → a `17470dd` commit CI-futásának **rerun**-jával a `deploy` job lefutott, az élesedés megtörtént.

## 2026-06-17 — ÚJ modul: vizuális e-mail szerkesztő + cég saját feladó-fiókról küldés

> Teljes vizuális (GrapesJS) e-mail-sablon szerkesztő KÜLSŐ kapcsolatoknak (ügyfél/jövőbeli ügyfél/alvállalkozó/egyéb) — NEM a platform felhasználóinak. A kimenő levelek a **cég SAJÁT e-mail-fiókjáról** mennek (SMTP nodemailer és/vagy cégenkénti Brevo), **nem egy közös címről**.

- **`public/email-builder.html` + `email-builder.js`** — őrzött `/email-builder` oldal (Admin/Manager, `email-builder` feature-kapu); GrapesJS + `grapesjs-preset-newsletter` a `cdn.jsdelivr.net`-ről. 5 nav-kártya: **Új sablon** (vizuális szerkesztő, logó-beszúrás a meglévő `/api/branding/logo`-ból, base64-kép), **Megtekintés/Szerkesztés**, **HTML-feltöltés** (kliensoldali FileReader), **Párosítás & Küldés** (kontaktok + sablon↔kontakt párosítás + kiküldés + napló), **📮 Feladó-fiók** (a cég saját küldő-fiókja). Meleg arculat + RO-alap/HU.
- **`handlers/emailBuilder.js`** — RPC: `ebTemplateList/Get/Save/Delete`, `ebContactList/Save/Delete`, `ebPairingGet/Save`, `ebSend`, `ebSendLog`, valamint **`ebSenderGet/Save/Test/Delete`** (feladó-fiók). Mind `company_id`-szűrt + paraméteres + tulajdon-ellenőrzött; sablon/kontakt/párosítás Admin/Manager, a feladó-fiók **csak Admin**. EMAIL_RE minden címzettre, `{{nev}}/{{cegnev}}/{{datum}}` **escape-elt** (nincs injekció), köteg-korlát 200, audit minden íráson/küldésen.
- **Cég saját feladás (`services/email.js` `getCompanyMailer`/`loadCompanySender`)** — a feladó-konfig `company_integrations` `provider='email_sender'`-ben, **AES-256-GCM** titkosítva (titok sosem megy ki, csak `has_pass`/`has_brevo_key`). **SMTP elsőbbség** (nodemailer, `verify()` a köteg előtt); ha a kapcsolat nem áll össze (pl. Render ingyenes csomag tiltja az 587/465-öt) ÉS van cégenkénti **Brevo** API-kulcs → arra esik vissza. Ha nincs feladó-fiók beállítva, **NEM** küld közös címről — egyértelmű figyelmeztetés. A küldés a meglévő `mail_log`-ba naplóz (`type='builder'`).
- **Tárolás:** `db/email-builder.sql` (idempotens) — `email_builder_templates` + `email_contacts` + `email_template_pairings`; a feladó-fiók a meglévő `company_integrations`-ban (nincs új tábla). **CSP:** egyetlen sor — `cdn.jsdelivr.net` a `styleSrc`-hez (GrapesJS CSS). `feature-catalog.js` (`email-builder`, Adminisztráció) + `i18n.js` (~95 `eb.*` kulcs RO+HU). Cache-bust `?v=20260617eb2`; 93 Jest zöld.

## 2026-06-17 — Új landing page (meleg arculat) — eredeti szöveggel, szerkesztő-kompatibilisen (PR #178)

> A publikus landing lecserélve a jóváhagyott meleg arculatra. 100% eredeti szöveg (semmi nem hasonlít a CargoTMS/xCargo/más RO TMS-re), a developer landing-szerkesztő végig működik.

- **`public/index.html` + `landing.css` + `landing.js`** — új design: sticky nav (RO/HU + portál-választó login-lenyíló + „Încearcă gratuit"), hero 60/40 dashboard-mockuppal, integráció-sáv, előnyök, modulok, „Cum funcționează", 4 csomag (havi/éves), vélemények, GYIK, CTA, lábléc a cég-adatokkal.
- **Originalitás:** a hero-szlogen lecserélve („Dispecerat, flotă și facturare — care lucrează în ritmul tău."); minden versenytárs-ízű felirat saját hangra átírva; a tiltott CargoTMS-frázisok ellenőrzötten **0** előfordulás.
- **Szerkesztő-kompatibilitás:** mind a **10 szekció** `data-vs-section`-t kap a szerkesztő `DEFAULT_ORDER`-jével (szakasz-sorrend + láthatóság működik), **158 szerkeszthető szöveg** `data-i18n` RO+HU lefedettséggel (`devSaveLandingTexts`/`/api/landing-texts` él), a blog-kártyák `/blog/:id` + kulcsok érintetlenek. A `landing-editor.html` nem igényelt változtatást.
- **Bekötés:** árazás a `/api/public-plans`-ból (havi/éves, éves=11×, TVA, EUR; RO fallback), „Încearcă gratuit" → `/register`, login-lenyíló → `/login`//`/portal`//`/carrier`, RO/HU váltó. Cache-bust `?v=20260617land`; 93 Jest zöld.

## 2026-06-17 — CargoTMS-hézagok Fázis D/2: PDF-sablon beállítások (PR #177) — a hiánylista A–D KÉSZ

> Per-cég, per-dokumentumtípus PDF-testreszabás (fejléc/lábléc/akcent/logó), a meglévő branding újrahasználásával. Ezzel a teljes CargoTMS-hiánylista (A–D, a Bursă kivételével) le van fedve.

- **`db/pdf-templates.sql`** (idempotens) — `pdf_templates(company_id, doc_type, header_text, footer_text, accent_color, show_logo, UNIQUE(company_id,doc_type))`; a logó + alap-szín a `company_branding`-ből (nincs duplikáció).
- **`handlers/pdfTemplates.js`** — `pdfTemplateList/Get` (Admin/Manager), `pdfTemplateSave` (**Admin**; `doc_type` fehérlista {order,waybill,cmr,invoice_note}, hex- + hossz-validáció, audit). Company_id-szűrt + paraméteres.
- **Bekötés (őszinte):** STÍLUSOZVA a fuvar-lista print/HTML export (`downloadSelectedOrders` — header/logó/lábléc/akcent). KIZÁRVA a szolgáltatói számlák (FGO/SmartBill/… — a provider rajzolja, jelölve a UI-ban). A `waybill/cmr/invoice_note` egyelőre tárolás + élő előnézet (jelölve), az aláírt-PDF (`buildSignedPdf`) érintetlen.
- **UI** `public/pdf-settings.js` — 📄 „PDF-sablonok" aloldal (Beállítások): per-típus űrlap + élő előnézet. `feature-catalog`+`i18n` (RO-alap+HU), cache-bust `?v=20260617d2`; 93 Jest zöld.

## 2026-06-17 — CargoTMS-hézagok Fázis D/1: Fuvar-adatlap + Ügyfél-profil (tabos drill-in) (PR #176)

> A listából megnyíló, tabos READ-nézet — a meglévő fuvar-szerkesztőt NEM írja át (csak olvasó-nézet + linkek a meglévő akciókra), a jármű/sofőr-adatlap mintájára.

- **`handlers/entityDetail.js`** — `getOrderDetail({id})` (tulajdon-ellenőrzés: `orders WHERE id=$1 AND company_id=$2`; majd `order_documents`/`documents` POD/`invoices`/`order_legs`/tracking + **`audit_log` idővonal cégre szűrve**, mert az `audit_log`-nak van `company_id`-ja) + `getClientProfile({id})` (ügyfél + fuvarai + számlái + portál-hozzáférés `pass_hash` nélkül). `_isAdminOrManager`, read-only, paraméteres.
- **UI** `public/entity-detail.js` — Fuvar: Áttekintés / Dokumentumok / Pénzügy / Szakaszok / **Aktivitás** / Portál; Ügyfél: Adatok / Fuvarok / Számlák / Portál. „🔎 Részletek" a fuvar-tábla `⋯` menüjébe (additív 7 soros blokk — a szerkesztő/státusz/akciók érintetlenek) és az ügyfél-listára. A szerkesztéshez a meglévő `openOrderEdit`/dok/számla akciókra linkel.
- `i18n` `ed.*` (RO-alap+HU), cache-bust `?v=20260617d1`; 93 Jest zöld; a `comUpdate`/orders-render érintetlen.

## 2026-06-17 — CargoTMS-hézagok Fázis C/5: E-mail sablon-kezelő (PR #175)

> Cégenkénti, kategorizált, kétnyelvű tranzakciós e-mail sablonok + sablonból küldés — a developer rendszer-sablonokat és a client-mail sablonokat NEM érintve.

- **`db/company-email-templates.sql`** (idempotens) — ÚJ `company_email_templates` tábla (`company_id`, `key`, `category`, `subject_ro/hu`, `body_ro/hu`, `active`, UNIQUE(company_id,key)). Külön tárolás (a developer `email_sys_*` a `developer_settings`-ben, a client-mail az `email_templates`-ben marad).
- **`handlers/emailTemplates.js`** — `emailTemplateList` (Admin/Manager, company-szűrt, a tárolt sorok a whitelist-defaultok fölé olvadva), `emailTemplateSave` (Admin/Manager, `key` fehérlista, hossz-korlát, upsert `(company_id,key)`-re, audit), `sendTemplatedEmail` (Admin/Manager; `EMAIL_RE` validáció, `template_key` fehérlista, company saját sablonja, `applyTemplateVars` **HTML-escape** → nincs injekció, a meglévő `sendClientEmail`+`logMail` küld). Kulcsok: order_confirm_carrier / order_status_change / quote_send / invoice_notify / generic (RO+HU default).
- **UI:** `public/email-templates.js` — ✉️ aloldal az Adminisztráció alatt (szerkesztő RO/HU + teszt-küldés); „📧 Sablonból küldés" gomb az **Árajánlatok** során (sablon + címzett, a kvótából előtöltött változókkal). `feature-catalog`+`i18n` (RO-alap+HU), cache-bust `?v=20260617c5`; 93 Jest zöld. **Ezzel a Fázis C teljes.**

## 2026-06-17 — CargoTMS-hézagok Fázis C/4: Cég-branding & beállítások (PR #174)

> Egységes „Cég & arculat" önkiszolgáló oldal — a meglévő branding/dok-széria/árfolyam infra újrahasználásával (nincs duplikáció).

- **`handlers/companySettings.js`** — `getCompanySettings` (Admin/Manager olvasás), `saveCompanySettings` (**csak Admin**): logó (a meglévő `/api/branding/logo` REST-en át), márka-szín (hex-validált), PDF-fejléc, `companies.eur_ron_rate`, és a menetlevél-prefix (a meglévő `document_series` upsert-logikájával). `company_id`-szűrt + paraméteres, audit.
- **`db/company-settings.sql`** (idempotens) — `company_branding.brand_color` + `pdf_header_text` (`ADD COLUMN IF NOT EXISTS`); meglévő oszlopot nem módosít. A számlázó `serie/TVA/pénznem` szándékosan a `billing_integrations`-ban marad (nincs duplikálva), a régi széria-widget és az aláírás-oldal érintetlen.
- **UI:** `public/company-settings.js` — Arculat (logó + szín + PDF-fejléc, élő előnézet) / Cég-adatok (EUR-RON) / Számozás; 🏢 „Cég & arculat" aloldal a Beállítások alatt; Manager csak olvas. `feature-catalog`+`i18n` (RO-alap+HU), cache-bust `?v=20260617c4`; 93 Jest zöld.

## 2026-06-17 — CargoTMS-hézagok Fázis C/3: Granulált jogosultságok + Fizetési ütemterv (PR #173)

> A meglévő `user_permissions` kiterjesztése Manager-jogokra (Admin mindig átmegy) + read-only cashflow-nézet. Nincs új tábla.

- **Granulált jogosultságok** — `handlers/permissions.js`: `getCompanyPermissions` (Admin), `setUserPermission` (Admin; a célfelhasználó cég-ellenőrzése, `perm_key` fehérlista, audit). Kulcsok: `stats_finance`, `orders_delete`, `invoice_issue`, `data_export`, `users_manage`. A `hasPerm()` segéd **nem-enumerable** (nem dispatchelhető). **Szerveroldali kapu (2, tiszta, Admin-bypass):** `comDelete` (Manager → `orders_delete`), `POST /api/orders/:id/invoice/emit` (Manager → `invoice_issue` middleware). A `data_export`/`users_manage` egyelőre UI-szintű (a meglévő útvonalak nem adnak tiszta egysoros kaput). UI: a Jogosultságok pane Manager × jog mátrix.
- **Fizetési ütemterv** (`payment-schedule`, Pénzügy, read-only) — `handlers/paymentSchedule.js`: bejövő (`carrier_invoices` due) + kimenő (az `invoices`-hoz a `finalized_at + clients.payment_term_days` proxy, az Operatív központtal konzisztensen); dátum-rendezett lista + totálok (be/ki/lejárt/7/30 nap). UI `vsMetricBand` + tábla irány/státusz-pillával.
- `feature-catalog` + `i18n` (RO-alap+HU), cache-bust `?v=20260617c3`. Minden lekérdezés `company_id`-szűrt + paraméteres; 93 Jest zöld; auth/billing/orders-logika érintetlen (csak additív kapuk).

## 2026-06-17 — CargoTMS-hézagok Fázis C/2: Értesítési központ + Mail-napló (PR #172)

> Értesítés-központ (🔔) + kiküldött-e-mail napló — multi-tenant, GDPR-tudatos. A két belső segéd (`notify`/`logMail`) **nem dispatchelhető** `/api/execute`-en (nem-enumerable) → nincs cross-tenant injekció.

- **`db/notifications.sql`** (idempotens) — `notifications` (company_id, user_id?, type, title, body, link_tab, read_at) + `mail_log` (company_id, to_email, subject, type, status, provider_id) + indexek.
- **`handlers/notifications.js`** — `notifList/notifUnreadCount/notifMarkRead/notifMarkAllRead` (scope `company_id=$1 AND (user_id IS NULL OR user_id=$2)`); `handlers/mailLog.js` — `mailLogList` **Admin/Manager** kapu (a címzett-e-mail PII). Belső `notify()`/`logMail()` `Object.defineProperty`-vel nem-enumerable (require-elérhető, de nem RPC).
- **Mail-napló bekötés:** `services/email.js` `_logMail()` minden küldő-ág végén (best-effort, try/catch — a küldést sosem buktatja); a `company_id` minden hívási útról átadva (invites/developer/auth-reset/carriers/client-mail/public-register/trial-select/billing/scheduler). Küldés-logika/szöveg/címzett változatlan.
- **Értesítés-bekötés (2 tiszta esemény):** portál-fuvarigény (`routes/portal.js`) + lejárat-scheduler (`services/scheduler.js`) a meglévő push mellé.
- **GDPR:** `handlers/gdpr.js` `exportCompanyData` kibővítve `notifications` + `mail_log`-gal (a 6. szabály szerint).
- **UI:** `public/notifications.js` (🔔 felső sáv dropdown + olvasatlan-badge, 60s poll) + `notifications` és `mail-log` aloldal az **Adminisztráció** alatt (`public/mail-log.js`). `feature-catalog`+`i18n` (RO-alap+HU). Cache-bust `?v=20260617c2`; 93 Jest zöld; auth/billing/küldés érintetlen.

## 2026-06-17 — CargoTMS-hézagok Fázis C/1: Árajánlatok (Quotes) modul (PR #171)

> Valódi ajánlat-kezelő — az elnyert ajánlatból egy kattintással fuvar lesz a MEGLÉVŐ fuvar-létrehozóval (nincs forkolt logika).

- **`db/quotes.sql`** (idempotens, valós PG16-on ellenőrizve) — `quotes` tábla (client_id/name, loc_from/to, price/valuta, status, valid_until, note, order_id, …) + `idx_quotes_company`.
- **`handlers/quotes.js`** — `quoteList` (bármely belépett, company-szűrt), `quoteSave` (Admin/Manager; update előtt tulajdon-ellenőrzés), `quoteSetStatus` (státusz-fehérlista {draft,sent,awarded,lost}), **`quoteToOrder`** (tulajdon-ellenőrzés → a meglévő `comCreate` hívása stub-res-szel; siker után `status='awarded'` + `order_id`). Mind paraméteres, audit minden íráson.
- **Frontend:** `public/quotes.js` (`Quotes.mount`) — KPI-sáv (Összes/Függő/Elnyert/Érték) + űrlap (ClientPicker újrahasználva) + tábla státusz-pillával és „→ Fuvar" gombbal. `quotes` aloldal a Fuvarok csoportban (admin+manager), `loadTab` bekötés, `feature-catalog.js` + `i18n.js` (`nav.quotes`+`qt.*`, RO-alap+HU). Cache-bust `?v=20260617c1`; 93 Jest zöld; orders/billing/auth érintetlen.

## 2026-06-17 — CargoTMS-hézagok Fázis B/2: Jármű- és sofőr-adatlap (tabos drill-in) (PR #170)

> A listából megnyíló, tabos entitás-adatlap — a Lejárat/Szerviz/Tankolás az adott járműre/sofőrre szűrve, és onnan is felvihető. A globális oldalak változatlanok.

- **`handlers/entityDetail.js`** — `getVehicleDetail({id})` + `getDriverDetail({email|id})`: **tulajdon-ellenőrzés elöl** (`SELECT … WHERE id=$1 AND company_id=$2` → ha nem a cégé, `{ok:false}`), majd az entitásra szűrt `document_expiries` (normalizált rendszám-egyezés) + `vehicle_service_log` (vehicle_id) + `fuel_card_transactions` (rendszám) / sofőrnél a `driver_advances` összegzés. Mind `company_id`-szűrt + paraméteres, `Admin/Manager` kapu, read-only.
- **Add-from-detail:** a Lejárat/Szerviz felvitel a Lejáratok/Szerviz fülről a **meglévő, auditált** `expirySave`/`serviceCreate`-et hívja, az entitással előtöltve — nincs párhuzamos mentő-logika.
- **UI:** `public/entity-detail.js` — „Részletek" gomb a jármű- és belső-sofőr táblákon → tabos modal (Adatok / Dokumentumok & Lejáratok / Szerviz / Tankolás; sofőrnél Decont, ha van). `vsAvatar`, warm stílus, egyetlen `#entityDetailModal` (nincs dup id).
- **Kihagyva (indokkal):** sofőr-tankolás (a `fuvarlevelek.alimentari` JSONB nem tisztán sofőrre köthető) — helyette a `driver_advances` összegzés. `i18n` `ed.*` (RO-alap+HU), cache-bust `?v=20260617b2`; 93 Jest zöld. Auth/global oldalak érintetlenek.

## 2026-06-17 — CargoTMS-hézagok Fázis B/1: Operatív központ + SLA-analitika (PR #169)

> Két read-only, aggregáló oldal a meglévő adatból — nincs új tábla, nincs írás, koholt adat nélkül.

- **Operatív központ** (`ops-center`, GENERAL) — `handlers/opsCenter.js` `getOpsCenter`: egyetlen `company_id`-szűrt aggregáció — aktív fuvar, mai fel-/lerakás, késő szállítás, **hiányzó UIT** (a `uit_active_count` logikával), hiányzó fuvarozó, lejáró AP-számla (`carrier_invoices` due≤7), lejáró dokumentum (`document_expiries`), kintlévőség-proxy (`finalized_at + clients.payment_term_days`, mert az `invoices`-nak nincs due-date oszlopa — kommentben jelölve). `_isAdminOrManager` kapu. UI: gyors-akció kártyák (`activateTab`), kattintható prioritás-sor, egészség-sor.
- **SLA & életciklus** (`stats-sla`, Statisztika) — `handlers/statisticsHandlers.js` `getSlaStats`: lemondási / kézbesített / kiszámlázási arány (invoices-join), átlag tranzit (`data_descarcare − data_incarcare`), havi trend (kész vs. lemondott). **Kihagyva (nem koholt):** pontos „visszaigazolási idő" — nincs per-esemény időbélyeg (jelölve `st.sla.note`). UI: `loadSla` (`vsMetricBand{tall}` + Chart.js + tábla).
- **Wiring:** `routes/execute.js`, `feature-catalog.js` (2 kulcs), `i18n.js` (`nav.opsCenter/slaStats` + `ops.*` + `st.sla.*`, RO-alap+HU). Cache-bust `?v=20260617b1`. Minden read `company_id`-szűrt + paraméteres, role-gated; 93 Jest zöld.

## 2026-06-17 — CargoTMS-hézagok Fázis A/2: Alvállalkozó-csoportok + Kedvenc helyszínek (PR #168)

> Két új funkció a hiánylistából — multi-tenant, tulajdon-ellenőrzéssel, audittal.

- **Alvállalkozó-csoportok** — `db/carrier-groups.sql` (idempotens): `carrier_groups` + `carriers.group_id`. `handlers/carriers.js`: `carrierGroupList/Save/Delete` + `carrierSetGroup`; a `carrierList` visszaadja a `group_name`-et, a `carrierSave` fogadja a `group_id`-t. **Biztonság:** a fuvarozó↔csoport kötés előtt MINDKÉT entitás tulajdon-ellenőrzése (`WHERE id=$1 AND company_id=$2`), `_am` (Admin/Manager) kapu, audit. UI a Külső sofőrök fülön: csoport-kezelő + szűrő + per-sor csoport-választó.
- **Kedvenc helyszínek** — `db/fav-locations.sql` (idempotens): `favorite_locations`. `handlers/favLocations.js`: `favLocationList` (bármely belépett), `favLocationSave/Delete` (Admin/Manager); `company_id`-szűrt, input-korlát (label≤120, address≤300), `type` fehérlista (load/unload/both), audit. UI: `fav-locations` aloldal (Beállítások; a manager Beállítások accordion-csoporttá alakítva) + **gyors-kitöltés** a fuvar-űrlap fel-/lerakó mezőihez (`FavLocations.attachPicker`, a Photon-autocomplete megőrizve, km/route újraszámítással).
- **Wiring:** `routes/execute.js` regisztráció, `feature-catalog.js` (`fav-locations` → Rendszer), `i18n.js` (`nav.favLocations`, `cs.cg.*`, `fav.*`, RO-alap+HU). Cache-bust `?v=20260617a2`. 93 Jest zöld; auth/AP/billing érintetlen.

## 2026-06-17 — CargoTMS-hézagok Fázis A/1: BNR + Teljesített fuvarok + Aktív flotta (PR #167)

> Három új, read-only oldal a meglévő adatból, menübe rendezve — a hiánylista (CargoTMS-összevetés) Fázis A első köre.

- **BNR árfolyam** (`bnr-rate`, Pénzügy) — `handlers/bnr.js` `getBnrRate`: a meglévő `services/bnr.js` élő EUR/RON + a cég `eur_ron_rate` (Admin/Manager kapu, `company_id=$1` paraméteres). Pane KPI-sávval + frissítés.
- **Teljesített fuvarok** (`orders-done`, Fuvarok) — `handlers/ordersDone.js` `getFinishedOrders`: `status='Finalizat'`, `company_id=$1` + opcionális `from/to` (validált), `COALESCE(finalized_at,created_at)`-re. Read-only archív tábla + KPI-sáv + CSV-export. A fő Fuvarok-kezelés érintetlen.
- **Aktív flotta** (`active-fleet`, Flotta) — a **meglévő** `getActiveVehiclePositions` + `getVehicleStatusSummary` újrahasználva: dedikált élő Leaflet-térkép (`#fleetMap`, világos csempe) + jármű-státusz lista + KPI-sáv. Nincs új GPS-logika, saját map-id (nem `dashMap`).
- **Wiring:** új `public/console-pages.js` (mindkét konzolon), `loadTab` (admin/manager), `feature-catalog.js` (3 kulcs), `i18n.js` (`nav.*`/`bnr.*`/`od.*`/`af.*`, RO-alap+HU). Cache-bust `?v=20260617a1`. Minden read `company_id`-szűrt + paraméteres, role-gated; auth/billing/orders-render érintetlen; 93 Jest zöld.

## 2026-06-16 — Pénzügy: Kimenő + Bejövő számlák almenük (PR #166)

> A Pénzügy csoport két új számla-aloldalt kap — a meglévő funkciók újrahasználásával (nincs duplikáció).

- **Backend (egyetlen új végpont):** `routes/invoices.js` `GET /api/invoices` — cégre szűrt kimenő számla-lista (`WHERE i.company_id=$1`, opcionális `?from=&to=` paraméteres, `ORDER BY created_at DESC LIMIT 500`, generikus hiba). A kiállítás/storno/státusz végpontok változatlanok.
- **📤 Kimenő számlák** (`invoices-out`, új `public/invoices-out.js`): a cég kimenő számláinak listája (szám/ügyfél/dátum/összeg/ÁFA/státusz-pirula/e-Factura/PDF), KPI-sávval (Összes/Kiállított/Sztornózott/Össz. érték a lekért listából). Műveletek a **meglévő** végpontokon: PDF (`pdf_link`), Storno (`/api/orders/:id/invoice/storno`), Státusz (`/api/invoices/:id/status`). A per-fuvar 🧾 kiállító gomb érintetlen.
- **📥 Bejövő számlák** (`invoices-in`): a kész alvállalkozói AP (`loadCarrierAp` + `carrierInvoice*` handlerek) **áthelyezve** ide a Külső sofőröktől — egyetlen `#carrierApBox` konzolonként (nincs duplikált id); az alvállalkozó-törzs a Külső sofőröknél marad.
- **Wiring:** `loadTab` (admin/manager.js) `invoices-out`→`loadInvoicesOut`, `invoices-in`→`loadCarrierAp`; `feature-catalog.js` (cégenként kapcsolható) + `i18n.js` (`nav.invoicesOut/In` + `invo.*`, RO-alap+HU). Cache-bust `?v=20260616inv`. **Biztonság:** az új végpont `company_id`-szűrt + paraméteres; auth/multi-tenant/billing-logika érintetlen. 93 Jest zöld.

## 2026-06-16 — Meleg paletta-hézagok lezárása (gombok, intake/chat, Útvonaltervezés) (PR #165)

> A warm-rollout befejezése: a konzol-skin által nem érintett hideg-kék/sötét pontok átszínezve. Csak szín — szöveg/szerkezet/logika érintetlen.

- **Gyökérok:** `public/style.css` `.main-content .btn.primary` egy régi redesign-blokkban **`!important` kék** gradienst használt, ami felülütötte a meleg szabályt → **minden konzol primary-gomb kék maradt** (GDPR „Adat-export", számlázó „Tovább", CargoTrack „Mentés"). A blokk most napnyugta gradiens (`#fb8c3a→#f6517b`), keret/glow meleg. (A `.stat-val`/`.stat-ico` régi indigó `!important` is melegre.)
- **Modul-kártyák:** `billing-card.js` (`ACCENT` `#6366f1`→`#f6711e`), `cargotrack-card.js`/`cargotrack-pairing.js` (`#2563eb`→`#f6711e`).
- **E-mail-intake kártya** (`email-intake-card.js` + `style.css` `.eic` téma-szabályok): a sötét navy → olvasható (világos = krém+sötét szöveg, sötét = espresso+világos szöveg).
- **Belső chat** (`style.css` `.chat-*` téma-szabályok): olvasható meleg (saját üzenet = napnyugta gradiens, másiké = világos/espresso kártya); az avatar-gradiens is meleg.
- **Útvonaltervezés oldal** (`utvonaltervezes.html`, saját inline stílus): háttér-radálok, mód-gombok („Autós/Útvonal tervezése"), kijelölt jármű, betöltő-marker, „Soft" logó → meleg; a Leaflet-térkép és vezérlők érintetlenek (zöld=GPS/piros=lerakó szemantika megtartva).
- Cache-bust `?v=20260616warm2`. `node --check` OK, 93 Jest zöld; backend/teszt/KPI-sáv/fuvar-tábla/e-mail-sablon nem érintve.

## 2026-06-16 — Meleg utánkövetés: KPI-sáv érték-HTML fix + e-mail sablonok átszínezése (PR #164)

> Élesben jelentett hiba + a warm-rollout befejezése. (1) A KPI-sávban az érték HTML-je escape-elve jelent meg a Statisztika-oldalakon; (2) az összes kimenő e-mail sablon a meleg palettára színezve.

- **`public/console-shared.js` `vsBandInner`** — **HIBAJAVÍTÁS:** a `v` (érték) **nem escape-elt** többé, mert a hívók (pl. a Statisztika a mértékegységet kis `<span>`-ban) megbízható megjelenítő HTML-t adnak — eddig `0 <span…>EUR</span>` nyersként jelent meg (CO₂/Áttekintés/Pénzügy). A címke (`l`)/sub/trend escape-elt marad (XSS-biztos; a `v` sosem nyers user-input). Cache-bust `console-shared.js?v=20260616fix`.
- **E-mail sablonok meleg átszínezése (csak szín):** `services/email.js` (meghívó/reset/üdvözlő-wrapper/developer-wrapper), `routes/trial-select.js` (fizetési e-mail + köszönő oldal), `services/scheduler.js` (havi riport + trial-emlékeztető), `routes/public-register.js` (üdvözlő). Kék/indigó → napnyugta narancs/korall + espresso/krém; a szöveg/link/`{{változó}}`/tárgy/küldés-logika **érintetlen**, a státusz-színek (zöld/piros/borostyán) megőrizve. 93 Jest zöld (incl. `invite-email.test.js`).
- **Még hátra (paletta-hézagok):** néhány modul-kártya gomb még kék (Integrációk: GDPR/számlázó/CargoTrack), az e-mail-intake + chat kártya sötét, és a külön Útvonaltervezés oldal (saját inline stílus) — következő körben.

## 2026-06-16 — Avatar + pirula a többi listatáblán (PR #163)

> A fuvar-tábla „avatar + pirula" kinézete kiterjesztve a többi konzol-listára. Display-only, additív — a gombok/oszlopok/akciók érintetlenek.

- **Közös `vsAvatar(name)`** (`public/console-shared.js`, `window`-re kitéve) — escape-elt monogram-avatar, determinisztikus szín; `.vs-av`/`.vs-cellpill` CSS (`public/style.css`, téma-érzékeny light+dark).
- Bekötve: **Munkatársak** (`admin.js`/`manager.js` — avatar a név elé, `pozicio` → `.vs-cellpill`), **Belső sofőrök** + **Külső sofőrök** (`console-shared.js` — avatar a név elé), **Ügyfelek** (`clients-page.js` — avatar a `denumire` elé; az ÁFA-pirula marad). Minden gomb (Szerk/Törlés/Anonimizálás/stb.) byte-pontosan megőrizve.
- Cache-bust `?v=20260616pill`. Backend/SQL/auth nem változott; 93 Jest zöld.

## 2026-06-16 — ÚJ modul: e-CMR (digitális CMR többfeles aláírással) (PR #162)

> Új, valódi modul a Dokumentumok alatt: egy fuvarhoz tartozó elektronikus CMR, amit max. 3 fél (feladó/fuvarozó/címzett) ír alá. EU-piaci alapelvárás (Transporeon/Timocom/Trans.eu). MVP: rögzítés + aláírás-állapot követés. Multi-tenant + GDPR-tudatos.

- **`db/ecmr.sql`** (ÚJ, idempotens migráció) — `order_ecmr` tábla: `company_id`, `order_id`, `status` (draft/partial/completed/cancelled), és per-fél `*_name`/`*_signed_at`/`*_ip`/`*_sig` oszlopok; index `(company_id, order_id)`. Auto-fut induláskor.
- **`handlers/ecmr.js`** (ÚJ) — `ecmrList/ecmrGet/ecmrCreate/ecmrSign`. **Biztonság:** `ecmrCreate` beszúrás ELŐTT ellenőrzi a fuvar tulajdonjogát (`orders WHERE id=$1 AND company_id=$2` → nincs cross-tenant write); minden SQL `company_id`-szűrt + paraméteres; az `ecmrSign` oszlopnév-interpoláció a `PARTIES` **fehérlistából** (a `party`-t a SQL előtt validálja); `isAdminManager` kapu az írásokon; input-korlátok (név 200 / sig 200 KB / IP 64); **audit** minden íráson; generikus hibaüzenet.
- **GDPR:** **`handlers/gdpr.js` `exportCompanyData` kibővítve** az `order_ecmr` aláírás-adataival (név/IP/időbélyeg; a rajzolt aláírás-kép kizárva) — a 6. szabály szerint a személyes adat bekerül a GDPR-exportba. Anonimizálás NEM (jogi megőrzés, Legea 82/1991 → 5 év, felülírja a törlést). A `routes/developer-export.js` céges-export is tartalmazza.
- **Frontend:** `public/ecmr.js` (lista per-fél aláírás-pillákkal, „létrehozás fuvarból", per-fél aláírás), `ecmr` aloldal a Dokumentumok csoportban (📝) admin+manager; `feature-catalog.js` (cégenként kapcsolható) + `i18n.js` (24 kulcs, RO-alap+HU). `routes/execute.js` regisztráció. Cache-bust `?v=20260616ecmr`. 93 Jest zöld.

## 2026-06-16 — ÚJ modul: CO₂ riport (valódi, olvasás-only) (PR #161)

> Új Statisztika-aloldal (`stats-co2`): a cég CO₂-kibocsátása a már tárolt üzemanyag-/km-adatból. EU fenntarthatósági elvárás; megkülönböztető marketing-érv. Read-only, nincs új tábla/migráció, nincs személyes adat.

- **`handlers/statisticsHandlers.js`** — `getCo2Report(req,res,args)`: `_isAdminOrManager` kapu (mint a többi stats-handler); minden SQL **`company_id`-szűrt + paraméteres** (üzemanyag: `company_id=$1`; km: `FUV_FROM` users-joinján át `u.company_id=$1`). Diesel **2,64 kg CO₂/liter**; AdBlue kizárva. Visszaad: össz. CO₂ (t), liter, CO₂/100km (ha van km), fa-egyenérték, havi bontás, jármű top-10. Olvasás-only, generikus hibaüzenet.
- **`public/stats.js`** — `loadCo2()`: `.tall` KPI-sáv + havi Chart.js oszlop + jármű-tábla + CSV; valós érték, nincs koholt trend.
- **`admin.html`/`manager.html`** — `stats-co2` aloldal a Statisztika csoportban (🌱) + pane; **`feature-catalog.js`** + **`i18n.js`** (RO-alap+HU). Cache-bust `?v=20260616co2`. 93 Jest zöld.

## 2026-06-16 — Landing page meleg átszínezés (PR #160)

> A publikus landing a konzol új **meleg arculatát** kapja: kék/indigó → napnyugta narancs/korall + krém + espresso + meleg teal. CSAK szín — a tartalom, layout, szövegek, i18n, JS-logika érintetlen.

- **`public/landing.css`** — a `--lp-*` paletta-tokenek meleg értékekre: primer `#3b82f6`→`#f6711e` (narancs), másodlagos `#6366f1`→`#f6517b` (korall), `--lp-grad` napnyugta gradiens, `--lp-teal #0d9488` pop, sötét szekciók navy→espresso (`#1e1812`/`#271f18`), világos `#f7f9fc`→krém `#faf6f0`, szöveg/keret meleg. A státusz-színek (zöld ok / piros hiba) megőrizve; a „Soft" logó a napnyugta gradiensen.
- **`public/index.html`** — cache-bust `landing.css?v=20260616warmland`. `landing.js` nem változott (csak osztálynevek, nem szín-értékek). 93 Jest zöld.

## 2026-06-16 — Fázis 2 (9. lépés): teljes meleg paletta a konzolon (PR #159)

> A admin/manager konzol egységes **meleg arculatot** kap (krém + espresso + napnyugta akcent), a kék/indigó helyett. **Additív, könnyen visszavonható** réteg: egyetlen, kommentelt blokk a `style.css` VÉGÉN — a meglévő szabályok érintetlenek, más oldalakat (login/portál/sofőr/developer/landing) nem érint.

- **`public/style.css`** — konzolra szűkített (`.main-content`/`.sidebar`/`.vs-topbar`) meleg-skin: **világos** (krém #faf6f0, krém kártyák, meleg keret/szöveg) és **sötét** (espresso #1e1812→#271f18, NEM navy) téma is; sidebar espresso-gradiens; primary gomb/link/aktív fül/fókusz/logó-akcent → napnyugta narancs; az „info/folyamatban" hideg kék → **meleg teal**. A KPI-sáv, a `.vsl-*` fuvar-tábla és a `.h-title` akcent érintetlen (harmonizál).
- **Tervezőtábla:** a layout/szélesség **változatlan** (csak átszínezés, nincs `width/grid/flex`); a Visszfuvar-radar panel meleg keretet kap.
- Cache-bust `style.css?v=20260616warm`. Tisztán additív (0 törölt sor), nincs JS/HTML/handler/biztonság-érintés; 93 Jest zöld. *(Vizuális finomhangolás élesben várható.)*

## 2026-06-16 — Fázis 2 (8. lépés): Fuvarok-kezelés tábla — vizuális gazdagítás (PR #158)

> A fuvar-tábla a mockup kinézetét kapja: vizuális útvonal (felrakó • ─→ 📍 lerakó), sofőr-monogram-avatar, státusz-pirula és sor-bal státuszcsík. **CSAK megjelenés** — minden interaktív funkció (oszlop-átméretezés/átrendezés, kijelölés, tömeges letöltés, inline státusz-váltó, akciógombok) byte-pontosan megőrizve; a 10 oszlop és sorrend változatlan.

- **`public/console-shared.js`** — `renderFilteredOrders`: a route/sofőr cella belső tartalma dekoratív burkot kap (`vsl-route`, `vslAvatar`), a státusz-`<select>` `vsl-pill` osztályt (az `onchange="quickStatusChange"`, `disabled`, opciók, inline szín változatlan), a `<tr>`/első cella státusz-osztályt a bal csíkhoz. Új `vslAvatar()` segéd (csak megjelenítés).
- **`public/style.css`** — `#tblOrders`-re **szűkített** `.vsl-*` szabályok (route/avatar/pill/sorcsík/akciógomb); nincs globális hatás.
- Cache-bust `console-shared.js`/`style.css` `?v=20260616olist`. Backend/SQL/auth/handler nem változott; a tábla-logika (resize/reorder/selection/download/dropdown) érintetlen; 93 Jest zöld.

## 2026-06-16 — Fázis 2 (7. lépés): egységes oldal-fej (gradiens akcent-csík a címek elé) (PR #157)

> A panel-/szekciócímek egységes ritmust kapnak: finom napnyugta-gradiens akcent-csík a `.h-title` elé. CSS-only, a konzolra szűkítve (`.main-content`), abszolút pozíciójú `::before` → nem rendezi át a cím gyerekeit; könnyen visszavonható. Nincs HTML-átírás, nincs funkció-érintés.

- **`public/style.css`** — `.main-content .h-title::before` (5px gradiens csík, `--vs-warm-grad`), `padding-left:15px`, finom `letter-spacing`/`.h-sub` ritmus. Cache-bust `style.css?v=20260616band6`.
- Backend/SQL/auth/HTML-szerkezet nem változott; 93 Jest zöld.

## 2026-06-16 — Fázis 2 (6. lépés): KPI-sáv a Beérkező megrendelések és Ügyfél kérések oldalon (PR #156)

> Az A (KPI-sávok) kör lezárása: a kompakt mutató-sáv a két beérkező-oldalra, a már lekért listából. Additív — a listák, elfogadás/elvetés, AI-kiolvasás érintetlenek.

- **`public/inbound-orders.js`** — `load()`: sáv a `#ioBand`-be a már lekért adatból: **Feldolgozatlan** (hero) / **Elintézett** / **Összes megrendelés**. (A lista `?exclude_source=portal` → nincs félrevezető e-mail/portál bontás, helyette pending/handled/total.)
- **`public/client-requests.js`** — `load()`: sáv a `#crBand`-be: **Összes kérés** (hero) / **Új/várakozik** / **Elvetett** (a meglévő status-mezőből; az üres ág előtt is renderel).
- **`public/i18n.js`** — `inb.kpi*` / `cr.kpi*` kulcsok (RO-alap + HU). Cache-bust `?v=20260616band5`. `typeof`-guard; backend/SQL/auth nem változott; 93 Jest zöld.
- Ezzel a KPI-sáv minden releváns konzol-oldalon él (a form/chat/beállítás-jellegű oldalakon a mockupban sem volt sáv).

## 2026-06-16 — Fázis 2 (5. lépés): KPI-sáv a Járművek és Ügyfelek oldalon (PR #155)

> A (kompakt) mutató-sáv a Járművek és Ügyfelek oldalra, a már lekért listából. Additív — a táblák, űrlapok, ANAF-keresés, portál-hozzáférés érintetlenek.

- **`public/console-shared.js`** — `loadVehicles`: a `vehicleList`-ből számolt sáv (Járművek összesen [hero] / Vontatók / Pótkocsik) a `#vehiclesMetricBand` konténerbe.
- **`public/clients-page.js`** — `loadList` → `renderBand`: a `/api/clients` válaszból (Ügyfelek összesen [hero] / Cégek `PJ` / Magánszemélyek `PF`) a `#clMetricBand`-be; `typeof`-guard, `window.t` fallback (IIFE-modul).
- **`public/admin.html` + `public/manager.html`** — `#vehiclesMetricBand` konténer a vehicles pane-ben; cache-bust `console-shared/i18n/clients-page ?v=20260616band4`.
- **`public/i18n.js`** — `veh.bandTotal`, `cl.bandTotal/bandPj/bandPf` (RO-alap+HU); `veh.tractors/trailers` újrahasználva. Backend/SQL/auth nem változott; 93 Jest zöld.

## 2026-06-16 — Fázis 2 (4. lépés): KPI-sáv a Lejáratok és Üzemanyagkártya oldalon (PR #154)

> A (kompakt) mutató-sáv a Flotta két riport-jellegű oldalára, a már kiszámolt adatból. Additív — az űrlapok, táblák, CSV-import, eltérés-riport érintetlenek.

- **`public/fleet-extra.js`** — `loadExpiries`: a `_expItems`-ből számolt sáv (Figyelt dok. [hero] / Hamarosan lejár / Lejárt / Rendben — a meglévő `days_left`/`alert_days` logikával). `fcLoadData`: a fuel-lista `total`-jából sáv (Tankolás [hero] / Liter / Költség). `typeof vsMetricBand === 'function'` guard, kompakt mód.
- **`public/i18n.js`** — új `fe.exp.kpi*` / `fe.fc.kpi*` kulcsok (RO-alap + HU); a `fe.fc.colLiter` újrahasználva.
- **`admin.html`/`manager.html`** — cache-bust `i18n.js?v=20260616band3`, `fleet-extra.js?v=20260616band3`. Backend/SQL/auth nem változott; `node --check` OK, 93 Jest zöld.

## 2026-06-16 — Fázis 2 (3. lépés): KPI mutató-sáv a Fuvarok-kezelés oldalon (PR #153)

> A (kompakt) mutató-sáv a Fuvarok-kezelés oldal tetejére, a már lekért fuvar-listából számolt értékekkel. Additív — a táblázat és minden funkciója érintetlen.

- **`public/console-shared.js`** — új `renderOrdersMetricBand(list)`; a `loadOrders` a `comList` teljes (szűretlen) eredményéből (`_ordersAllCache`) tölti a sávot: **Összes fuvar** (hero) · **Aktív** (In Curs/Alocat/Extern) · **Kiosztásra vár** (Disponibil) · **Lezárt** (Finalizat). A kliens-oldali szűrés csak a táblát rendezi, a KPI-k stabilak. Nincs új hálózati hívás, nincs koholt trend.
- **`public/admin.html` + `public/manager.html`** — `#ordersMetricBand` konténer a cím alatt, a szűrő-sor előtt; a táblázat (`#tblOrders`), oszlop-átméretezés/átrendezés, kijelölés, letöltés-sáv, státusz-dropdownok **érintetlenek**. Cache-bust `?v=20260616band2`.
- **`public/i18n.js`** — 2 új kulcs (`list.kpiWaiting`, `list.kpiClosed`, RO-alap+HU) az inline kétnyelvű feliratok helyett. `node --check` OK, 93 Jest zöld.

## 2026-06-16 — Fázis 2 (2. lépés): KPI mutató-sáv a Statisztikán és a Sofőr-elszámoláson (PR #152)

> A `.tall` (magas) mutató-sáv kiterjesztése a riport-oldalakra — a régi 4-csempés KPI-sorok helyett. Csak megjelenés; az adat, a grafikonok, a táblák és a szűrők változatlanok.

- **`public/stats.js`** — 4 KPI-csempesor cseréje `vsMetricBand([...],{tall:true})`-re: **Áttekintés** (5 alap mutató + feltételesen beszedett/kintlévőség, ill. eredmény — a jogosultság-feltételek megőrizve), **Pénzügy** (5), **Fogyasztás** (4), **Vásárlások** (3). A grafikonok, táblák, szűrő-sáv, CSV-export, BNR/ráta-sor érintetlen. (A Sofőr/Jármű/Ügyfél riport oldalakon nincs KPI-csempesor — ott nem volt mit cserélni.)
- **`public/fleet-extra.js`** — a `decont` (Sofőr-elszámolás) 4 csempéje (Előleg/Készpénz/Egyenleg/Diurna) → `vsMetricBand({tall:true})`; az alsó táblák, ráta-szerkesztő, nyomtatás érintetlen.
- Mindenhol az **eredeti i18n-címkék** (ikon + `t(...)`) és értékek; **nincs koholt trend/sparkline** (a riport-handlerek nem adnak idősort). Backend/SQL/auth/handler **nem változott**. `node --check` OK, **93 Jest zöld**.

## 2026-06-16 — Fázis 2 (1. lépés): interaktív KPI mutató-sáv a Vezérlőpulton (PR #151)

> A megjelenés-csiszolás első éles lépése: a Vezérlőpult 4 különálló KPI-négyzete helyett egy egységes, interaktív **mutató-sáv** (a jóváhagyott „C" minta alapján). Saját, meleg signature-akcent (napnyugta gradiens), a funkció és az adat változatlan.

- **`public/style.css`** — új `vsMetricBand` komponens (`.vsmb*`): 85/15 rács, balra nagy gradiens fő-szám (`--vs-warm-grad` napnyugta narancs→korall), jobbra 3 kis kocka egymás alatt; a kockák bal-csík árnyalata a **fontossági sorrendet** követi (`#ea580c → #f97316 → #fb923c → #fdba74`). Alap: alacsony (`min-height:120px`); `.tall` módban magasabb (Statisztikának). Téma-érzékeny (light/dark), reszponzív (mobilon a fő-szám felül, kockák alatta).
- **`public/console-shared.js`** — `vsMetricBand(metrics,opts)` + `vsBandPick(i)` közös renderelő: **kattintásra a kis kocka a grafikonra ugrik, a mostani fő-szám visszaugrik a helyére** (átúszással). A `t`/`s` (trend/idősor) opcionális → ahol nincs valós adat, elmarad (nincs koholt trend). `loadDashboard` átírva: `dashStats`+`userListAll`+`getFuvarlevelek` egy `Promise.all`-ban → a sávot **valós értékkel** tölti (Összes/Aktív fuvar, Felhasználók, Menetlevél).
- **`public/admin.html` + `public/manager.html`** — a `.dash-stats` 4 csempe helyén `#dashMetricBand` konténer; cache-bust `style.css?v=20260616band`, `console-shared.js?v=20260616band`. 93 Jest zöld.
- **Következő lépések:** a sáv kiterjesztése a többi listaoldalra + egységes oldal-fej/táblázat-csiszolás; a valós trend-grafikonokhoz (sparkline) egy könnyű history-lekérdezés; a meleg paletta fokozatos kiterjesztése. (A 3 javasolt ÚJ modul — Bursă / e-CMR / CO₂ — még csak prototípus, külön döntésre.)

## 2026-06-16 — Landing árazás: a csomag-feature-ek is a kiválasztott nyelven (DB-fix)

> Az előző kör után a landing árazásánál a **csomag-feature listák** még mindig magyarul látszottak (miközben a lap románul) — mert a `package-setup*.sql` migrációk **egynyelvű magyar string** tömbként írták a `subscription_plans.features`-t a kétnyelvű objektumok helyett. A render (`f[lang]`) csak objektumnál nyelv-helyes.

- **`db/zz-plan-features-bilingual-final.sql`** (ÚJ migráció) — a 4 csomag `features`-ét a mérvadó kétnyelvű `{ro,hu}` objektum formátumra állítja. A `zz-` előtag miatt a migráció-futtató ABC-sorrendjében MINDEN korábbi feature-állító (`package-setup*.sql`, `plan-features-*.sql`) UTÁN fut → friss DB-n is ez a végső; a meglévő (éles) DB-n új fájlként egyszer lefut a következő deploykor és felülírja a magyar stringeket. Idempotens.
- A `handlers/billingHandlers.js` `updateSubscriptionPlan` már megőrzi a bilingual objektumokat (nincs regresszió, ha a developer szerkeszti a csomagot).

## 2026-06-16 — Menü-átrendezés 1. fázis: domének szerinti csoportosítás (admin + manager) (PR #149)

> A CargoTMS-mintára áttekinthetőbb menüstruktúra — a saját kinézet (vonalas SVG ikonok, accordion, dizájn-tokenek) és a funkciók teljes megtartásával. CSAK a menüpontok csoportosítása változott domének szerint; a `data-tab` kulcsok, a `pane`-ek és minden logika érintetlen.

- **`public/admin.html` + `public/manager.html`** — a sidebar főmenü-csoportok átrendezve: a külön „Megrendelések" főmenü a **Fuvarok** alá olvasztva (beérkező + ügyfél-kérések); az **Üzemanyagkártya** a **Flotta** csoportba (Adminból); új **„Pénzügy"** csoport (Pénzügy-riport + Sofőr-elszámolás kiemelve a Statisztikából); a **Jogosultságok** (admin) + **Aláírás & bélyegző** az **Adminisztráció** csoportba; a **Statisztika** csoport ezután tisztán riport (a „& Pénzügy" elnevezés megszűnt). Admin és manager egységes vázon.
- **`public/i18n.js`** — 2 új csoport-fejléc kulcs: `nav.financeHead` (Finanțe/Pénzügy), `nav.statsHead` (Statistici/Statisztika), RO-alap + HU. Cache-bust `i18n.js?v=20260616menu`.
- Minden menü-logika `data-tab` / `[id$="ParentTab"]` alapú → a feature-flag rejtés, a single-open accordion és a beérkező-értesítő badge változatlanul működik. Nincs duplikált/elveszett menüpont (32 menüpont, mindnek van pane-je). 93 Jest zöld.
- **Következő (jóváhagyott, még nyitott):** 2. fázis — megjelenés-csiszolás (egységes oldal-fej + űrlap-kártya + táblázat-pillák); a Lejárat/Szerviz felvitele a jármű/sofőr adatlapról is.

## 2026-06-16 — Landing: nincs egymás melletti kétnyelvű felirat (árazás + oldal)

> A landing árazás-szekciója egymás mellett mutatta a két nyelvet (havi/éves váltó, kiegészítők cím). Kérés: SEHOL ne legyen két nyelv egyszerre — a nyelvváltó intézze, RO-alap.

- **`public/landing.js`** — a RO fordítás-objektum kétnyelvű értékei egynyelvűre javítva: `billingMonthly` `'Lunar / Havonta'`→`'Lunar'`, `billingAnnual` `'Anual / Éves'`→`'Anual'`, `billingAnnualBadge` `'−1 lună / −1 hó'`→`'−1 lună'`, `addonTitle` `'Resurse suplimentare / Kiegészítők'`→`'Resurse suplimentare'`. (A HU értékek már egynyelvűek voltak; a renderelés `f[lang]`-gal nyelv-helyes.)
- **`public/index.html`** — a `#pricing` statikus fallback javítva: a havi/éves váltó + kiegészítők-cím beégetett kétnyelvű szövege egynyelvűre; a 4 csomag fallback feature-listája magyarról **románra** (a lap alapnyelve RO; az API-betöltés úgyis felülírja, de a fallback se legyen rossz nyelvű); `loginDispatcher`/`Sub` fallback románra igazítva.
- Cache-bust: `landing.js?v=20260616pw` (eddig nem volt verziózva). 93 Jest zöld.

## 2026-06-16 — Regisztráció: nincs többé egymás melletti kétnyelvű felirat (i18n + RO-alap)

> A regisztrációs oldal ingyenes-trial űrlapja egymás mellett mutatta a két nyelvet (pl. „Cégnév / Numele companiei", „Jelszó / Parolă"). A felhasználó kérése: SEHOL ne legyen egymás mellett két nyelv — ezt a nyelvváltó kapcsoló intézze, alapértelmezett a román.

- **`public/register.html`** — az ingyenes-trial űrlap minden beégetett kétnyelvű/magyar szövege `data-i18n`/`data-i18n-ph`/`data-i18n-html` kulcsra cserélve (cégnév, teljes név, telefon, jelszó, megerősítés, beleegyezés-szövegek, gomb, váltó-linkek, alcím). A meghívókódos űrlap maradék beégetett szövegei is i18n-esítve (beleegyezés, „Nincs meghívókód?"). Az alcímet a `showFreeMode`/`showInviteMode` már `data-i18n` attribútummal állítja, így a váltó újrafordítja.
- **`public/i18n.js`** — 11 új `reg.*` kulcs (RO+HU): `freeSubtitle`, `companyName`, `companyNamePh`, `phoneOpt`, `acceptTermsHtml`, `acceptPrivacyHtml`, `freeSubmit`, `haveInvite`, `loginWithCode`, `noInvite`, `freeRegLink`. (A motor alapértelmezése már RO, és magától beilleszt egy 🇷🇴/🇭🇺 kapcsolót.)
- A jelszó-követelmény hint továbbra is **csak románul** (az előző kör szerint). Cache-bust `i18n.js?v=...pw3`. 93 Jest zöld.

## 2026-06-16 — Jelszó-szabály finomítás: követelmény csak románul + jelszó kétszer (megerősítés)

> A PR #144 utáni két kérés: (1) a jelszó-követelmény szövege CSAK románul jelenjen meg, (2) minden regisztrációnál és jelszó-cserénél kétszer kelljen megadni a jelszót, és csak egyezés esetén érvényes (elgépelés ellen).

- **Csak román követelmény-szöveg** — `lib/passwordPolicy.js` `POLICY_ERR` románra szűkítve (HU rész törölve); a kliens-feliratok és i18n-kulcsok (`rst.pwHint`, `rst.minLen`, `por.pwMin6`, `car.min6`, `cs.pwMin6`, register-hintek, `PW_ERR`) mind románul (a HU érték is a román szövegre állítva, hogy nyelvtől függetlenül románul mutassa).
- **Jelszó-megerősítés (kétszeri bevitel) a regisztrációnál** — `public/register.html`: mindkét reg-mód (nyilvános trial + meghívókódos) új „Jelszó megerősítése / Confirmă parola" mezőt kapott (`freeJelszo2`/`jelszo2`); a két jelszó eltérésekor `Cele două parole nu coincid.` és nem küld. (A reset/portál/alvállalkozó/saját-jelszó-csere már korábban is kétmezős volt.)
- **Admin/Manager user-szerkesztő jelszó-megerősítés** — `public/admin.html`/`manager.html` `uPwd2` mező; `admin.js`/`manager.js` `saveUser` egyezés- + erősség-ellenőrzés; közös `vsPwValid`/`VS_PW_ERR` a `console-shared.js`-ben (EGY forrás).
- **Cache-bust** bump (`...pw2`) az érintett JS-ekre. 93 Jest zöld.

## 2026-06-16 — Kötelező erős jelszó-szabály (min. 8 + kis/nagybetű + szám + szimbólum)

> Egy Google Jelszóvizsgálat-értesítés nyomán: a rendszerben gyenge/újrahasznált teszt-jelszavak voltak. Mostantól MINDEN új jelszó-beállításnál kötelező az erős jelszó. A belépést (`bcrypt.compare`) NEM érinti → a már regisztrált felhasználók (jelenleg a developer) régi jelszava változatlanul működik, nincs kényszerített csere.

- **`lib/passwordPolicy.js`** (ÚJ, közös — EGY forrás) — `validatePassword(pw)` → `{ ok, err }`: min. 8 karakter ÉS legalább 1 kisbetű + 1 nagybetű + 1 számjegy + 1 szimbólum (nem betű/szám, pl. `_`). Kétnyelvű (RO-alap + HU) hibaüzenet.
- **Szerveroldali kikényszerítés mind a 6 jelszó-beállító úton** (a régi `length < 6` csere): `handlers/auth.js` (meghívós regisztráció), `handlers/users.js` (admin által beállított jelszó + saját jelszó-csere), `routes/auth.js` (jelszó-reset), `routes/public-register.js` (nyilvános trial-regisztráció), `routes/portal.js` + `routes/carrier-portal.js` (ügyfél-/alvállalkozói portál belépő-beállítás).
- **Kliens-oldali validáció + feliratok** (azonos szabály, gyors visszajelzés): `public/register.html` (mindkét reg-mód + hint), `public/reset-password.html` (+hint), `public/portal.js`, `public/carrier.js`, `public/console-shared.js` (Beállítások → jelszó-csere); `public/i18n.js` 6 kulcs frissítve + `rst.pwHint` új.
- **Teszt:** `tests/unit/passwordPolicy.test.js` (8 eset); `tests/integration/execute.test.js` fixture-jelszó `titok123` → `Titok123_`. **20 suite / 93 Jest zöld** (6 valódi-DB suite kihagyva DB nélkül).

## 2026-06-16 — Sofőr mini-statisztika: 2×2 rács + világos-téma olvashatóság

- **`public/sofer.js`** — a főoldali motivációs havi mini-statisztika (lezárt fuvar / km / diurna / tankolás) `repeat(4,1fr)` egysoros rács helyett **2×2 rácsban** (2-2), így nem húzza el az oldalt. A csempék a sofőr **világos témájához** igazítva: fehér kártya (`--sof-card`) + sötét/akcentes érték (per-csempe szín: zöld/kék/indigó/borostyán) + muted címke — a korábbi `color:#fff` + áttetsző fehér háttér olvashatatlan volt világos alapon.
- **`public/sofer.html`** — `sofer.js` cache-bust `?v=20260616a`.

## 2026-06-16 — HERE/előfizetési számla a developer SAJÁT számlázójával (nem a célcég kulcsával)

> Biztonsági javítás: eddig a `generateHereInvoice` (developer) **dekódolta és használta a célcég számlázó-kulcsát** a HERE/előfizetési számla kiállításához (a developer hozzáfért a cég kulcsához, és eladó=vevő számla jött létre). **24 suite → 25 suite / 115 Jest teszt zöld.**

- **`handlers/billingHandlers.js`** — `generateHereInvoice`: a számlát mostantól a **VallorSoft (developer) saját** `billing_integrations` rekordja állítja ki (session `company_id`), a célcég kulcsához SOHA nem nyúl; **self-invoice tiltva** (ha `company_id == developer cége` → `Emitentul nu poate fi si client`); ha a developernek nincs számlázója → „Configurati mai intai integrarea de facturare VallorSoft". `buildHereInvoice` többé nem olvassa a célcég `credentials`-ét; `previewHereInvoice` a kiállító (VallorSoft) providerét mutatja.
- **`public/i18n.js`** — `dev.billingOwnDesc` pontosítva: a developer saját számlázója a szolgáltatási (előfizetés + HERE) számlákhoz, a cégek kulcsához nem nyúl. *(A developer billing-kártya UI — `developer.html` `devBillingCardBox` + BillingCard — már korábban létezett.)*
- **`tests/integration/here-invoice.test.js`** (új) — regressziós őr: csak developer hívhatja; self-invoice tilos (DB-t sem hív); hiányzó company_id.

## 2026-06-16 — Teljeskörű átvilágítás: biztonsági javítások + hiányosság-rendrakás

> Teljes audit (4 párhuzamos agent + valódi-DB tesztek). **24 suite / 112 Jest teszt zöld** élő Postgres ellen; require-sweep 91 modul 0 hiba; szerver-boot smoke OK.

**Biztonság (multi-tenant / szerepkör):**
- **`services/push.js` + `routes/push.js` + `handlers/handover.js`** — `sendPushToEmail` `company_id`-szűrést kapott: a `/api/chat-notify` `toEmails` listája eddig cégek között is kézbesített push-t (cross-tenant injekció) → a hívók átadják a session cég-azonosítóját, a lekérdezés `AND company_id=$` szerint szűr.
- **`handlers/users.js` `userUpdate`** — a Manager eddig egy Sofőrt Admin/Manager szerepre emelhetett (jogosultság-emelés) → a Manager már csak `Sofer` pozíciót állíthat (összhangban `invCreate`/`userDelete`).
- **`routes/soferApi.js`** — `doc-download`/`pdf-download`: a sofőr eddig a cégen belül más sofőr dokumentumát/menetlevelét is letölthette (`:id` léptetés) → Sofer szerepnél `email_sofer = saját email` kikötés; Admin/Manager (diszpécser) változatlanul mindent lát.
- **`lib/trialToken.js` (új) + `routes/trial-select.js` + `services/scheduler.js`** — a trial-link HMAC token két helyen duplikálódott (csonkolt 16 hex / 64 bit) → közös helper, teljes HMAC-SHA256 digest; a generálás és az ellenőrzés többé nem csúszhat szét.
- **`server.js`** — production fail-fast: `SESSION_SECRET` nélkül a szerver nem indul el éles módban.

**Hiányosság / „semmibe vezető" funkciók rendrakása:**
- **`handlers/orders.js` `comDelete` → soft-delete**: a fuvar fizikai törlése helyett `Anulat` státuszra állítás (látható marad, de nem szerkeszthető); `comUpdate`/`plannerAssign`/`routes/ordersRest.js` quick-status zárolja az Anulált fuvart; `public/console-shared.js` 🗑 Anulare-gomb + Anulat sorok letiltott vezérlőkkel.
- **Duplikáció megszüntetve** — a redundáns legacy `public/invoicing-card.js` (FGO-only, félrevezető „hamarosan" opciókkal) törölve; marad az univerzális `BillingCard` (mind az 5 provider). `admin.html`/`admin.js` takarítva.
- **ANAF strukturált cím** — `routes/clients.js`/`services/clients.js`/`public/clients-page.js`: a VIES endpoint törölve (csak ANAF marad); a cég-adatlekérés külön mezőket tölt (Stradă/Nr./Localitate/Județ/Cod poștal) egy sor helyett. Migráció: `db/clients-address-fields.sql`.
- **Halott kód törölve** — `handlers/developer.js` `devGetLandingTexts`, `handlers/mapsProvider.js` `mapsGetProvider/Save/Test`, `public/feature-catalog.js` `VS_HERE_FEATURES`, `public/landing.js` halott `#registerForm`/`#contactForm` listenerek; `landing.js` regisztráció-fetch `/api/register` → `/api/public-register`.

## 2026-06-15 — Admin Előfizetések almenü + developer fizetés-aktiválás (PR #138)

- **`public/admin.html`** — Beállítások sidebar: leaf tab → nav-head csoport két almenüvel (👤 Fiók / 💳 Előfizetés); régi subscriptionCard eltávolítva; új `data-pane="elofizetesek"` pane hozzáadva (státusz, csomag-választó, referencia-kártya, fizetési előzmények)
- **`handlers/billingHandlers.js`** — `requestSubscriptionExtension`: payment_request létrehozás, admin fizetési email (banki adatokkal, összeg EUR+RON+TVA), developer értesítő email (DEV_NOTIFY_EMAIL / vallorsoft@gmail.com); `getMyPaymentRequests`: admin látja a saját cégének kérelmeit
- **`handlers/developer.js`** — `devActivatePayment`: pending kérelmet paid-re állít, company paid_until + subscription_status frissítés (éves +12 hó, havi +1 hó, meglévő jövőbeli lejárattól számítva)
- **`public/developer.html`** — Fizetési kérelmek tábla: 9. Művelet oszlop, ✅ Aktiválás gomb pending sorokon
- **`public/console-shared.js`** — `loadElofizetesek`, `elofSetBilling`, `elofRenderPlans`, `elofLoadHistory`, `elofRequestPlan`; `loadSubscriptionCard` eltávolítva `loadSettingsPane`-ből
- **`public/admin.js`** — `loadTab` bővítve `elofizetesek` esettel

---

## 2026-06-15 — Emailek csak románul (PR #136)

- **`routes/trial-select.js`** — fizetési email + köszönő oldal: tábla-feliratok, szekció-fejlécek, instrukciók, CTA gomb, tárgy — mind csak román (HU szövegek eltávolítva)
- **`services/scheduler.js`** — havi riport email: tábla-feliratok, tárgy, footer-megjegyzés — csak román
- **`services/email.js`** — `buildInviteHtml` mindig `L='ro'`; `sendResetEmail` tárgy mindig román; DB sablon `body_ro` elsőbbséggel
- **`tests/unit/invite-email.test.js`** — elvárások frissítve román szövegekre (111 teszt zöld)

---

## 2026-06-15 — Add-on árak — landing chips + developer szerkesztő (PR #133)

- **`handlers/developer.js`** — `devGetAddonPrices` / `devSaveAddonPrices`: add-on árak `developer_settings` `addon_prices` JSONB kulcsban (alapértelmezett: jármű=3€, munkatárs=2€, sofőr=1€/hó)
- **`public/developer.html`** — 🏦 Banki adatok pane alján „Add-on árak" form; `loadBankDetails()` egyszerre tölti banki + addon adatot; `saveAddonPrices()` mentés
- **`public/index.html`** — `.lp-addon-section` chip-sor a #pricing szekció aljára (alapból rejtett, JS tölti fel)
- **`public/landing.css`** — `.lp-addon-section` / `.lp-addon-grid` / `.lp-addon-chip` stílusok
- **`public/landing.js`** — `_cachedAddonPrices` + `fetchAddons()` IIFE + `renderAddonPrices()` (kétnyelvű /lună|/hó); `applyLanguage()` re-rendereli; `addonTitle` i18n kulcs (RO+HU)

---

## 2026-06-15 — Kétnyelvű csomag feature-lista a landing árazási kártyákon (PR #129)

- **`db/plan-features-bilingual.sql`** — `subscription_plans.features` JSONB frissítve `[{"ro":"...","hu":"..."}]` formátumra mind a 4 csomagnál (28 bullet-pont RO+HU)
- **`public/landing.js`** — `renderPricingGrid`: objektum-elem esetén `f[lang]||f.ro` a megfelelő nyelv; visszafelé kompatibilis string fallback; nyelvváltáskor automatikusan újrarenderel
- **`public/subscription.html`** — `buildFeaturesList`: ugyanaz a logika `document.lang` alapján

---

## 2026-06-15 — Rendszer-emailek linkje kattinthatatlan volt — javítva (PR #128)

- **`db/fix-reset-email-template.sql`** — törli az összes hibás `email_sys_*` DB-sablont (reset/invite/welcome/trial_expiry); a beégetett, helyes HTML e-mailek lépnek életbe szerver-restart után
- **`services/email.js`** — `applyTemplateVars(text, vars, rawVars)`: a `rawVars`-ban lévő változók HTML-escape nélkül kerülnek be; `sendInviteEmail` + `sendResetEmail` átad `{{invite_url_btn}}`, `{{reset_url_btn}}`, `{{invite_url_link}}`, `{{reset_url_link}}` HTML-változókat jövőbeli sablonokhoz

---

## 2026-06-15 — Landing #pricing: 4 csomagos rács, per-csomag színek, kétnyelvű, ÁFA-megjegyzés (PR #126)

- **`public/landing.css`** — `--lp-green` token; `.lp-plan-green/.blue/.indigo/.dark` szín-módosítók `--plan-accent` CSS-változóval; 4 oszlopos rács (1024px → 2×2, 640px → 1 col); `.lp-plan-audience` célközönség-sor; `.lp-pricing-vat` ÁFA-megjegyzés
- **`public/landing.js`** — `_cachedPlans` + `renderPricingGrid` újraírás: `p.features` JSONB → bullet-lista; per-csomag szín/badge/CTA; `applyLanguage`-ban re-render; 8 új i18n kulcs (RO+HU): `planAlapAudience/Standard/Pro/Business`, `planStartBtn/ContactBtn/Popular`, `pricingVatNote`
- **`public/index.html`** — statikus fallback: 4 valós csomag (Alap/Standard/Pro/Business) helyes tartalommal, CSS osztályokkal és `#lpPricingVat` elemmel

---

## 2026-06-15 — Csomag finomítás: sofőr limitek + chat Standard-ra (PR #125)

- **`db/package-setup-v2.sql`** — delta migráció: meglévő szerveren is lefut
- `max_sofors` reálisabb arányra növelve: Alap=4 / Standard=10 / Pro=40 / Business=100
- `chat` kivéve az Alap csomagból → Standard-tól BE (kis cégnél nincs valódi igény)
- Marketing bullet-pontok frissítve (Alap: chat ki, Standard: chat be)

---

## 2026-06-15 — 4 csomag automatikus beállítása induláskor (PR #124)

- **`db/package-setup.sql`** — induláskor automatikusan beállítja a 4 csomagot
- Alap / Standard / Pro / Business: limitek, marketing bullet-pontok, plan_features
- Alap: 29 feature KI · Standard: 13 KI · Pro: 7 KI · Business: mind BE
- 2-menetes migráció-rendszerbe illeszkedik (függőségek pass 2-ben oldódnak)

---

## 2026-06-15 — 6 prémium feature gate + megosztott featureEnabled helper (PR #123)

- **`lib/featureEnabled.js`** — új megosztott helper: `company_features` (cég-override) > `plan_features` (csomag) > `true` hierarchia; cég-szintű egyedi beállítás felülírja a csomag-alapértéket
- **`public/feature-catalog.js`** — 6 új feature key: `visszfuvar-radar`, `toll-becsles`, `ai-kiolvasas`, `gps-integracio`, `szamlazas-integracio`, `konyvelo-szerepkor`
- **Szerver-oldali gate-ek bekötve:**
  - `handlers/orders.js` `getPlannerMatches` → `visszfuvar-radar` (üres matches, nem hiba)
  - `handlers/toll.js` `estimateToll` → `toll-becsles`
  - `routes/inbound-orders.js` `/reparse` → `ai-kiolvasas` (403 Gemini-hívás előtt)
  - `lib/vehiclePositions.js` `getPositions` → `gps-integracio` (üres pozíciók, nem hiba)
  - `handlers/billingHandlers.js` `saveBillingIntegration` + `testBillingIntegration` → `szamlazas-integracio`
  - `handlers/invites.js` `invCreate` (Konyvelo) + `routes/pages.js` `/konyvelo` → `konyvelo-szerepkor`
- **Developer (`is_dev`) mindig átmegy** minden gate-en
- `routes/pages.js`: helyi `featureEnabled` duplikáció eltávolítva → shared lib

---

## 2026-06-15 — Landing nav cleanup + vissza gomb szín javítás (PR #122)

- **`public/login.html` / `portal.html` / `carrier.html`** — vissza gomb stílus javítva: a világos háttéren (`#f7f9fc`) láthatatlan fehér/átlátszó stílus (`rgba(255,255,255,0.08)`) helyett sötét szöveg (`#475569`) és szürke keret (`#cbd5e1`) — jól olvasható kontraszttal
- **`public/index.html`** — „Ügyfél-portál" és „Alvállalkozói portál" linkek eltávolítva az asztali navigációból (megmaradnak a mobilos hamburger menüben `lp-mobile-only` osztállyal)
- **`public/landing.js` / `i18n.js`** — login dropdown Diszpécser/Admin alcíme frissítve: Admin · Manager · Könyvelő · Sofőr (HU) / Admin · Manager · Contabil · Șofer (RO)
- **`public/landing.css`** — `.lp-mobile-only` CSS: asztali nézeten rejtett, mobil ≤860px-en látható

---

## 2026-06-15 — Carrier járművek megjelenítése a planificatorban (PR #114)

- **`handlers/orders.js`** — `getPlannerData`: `carrier_vehicles JOIN carriers` lekérés (`company_id`-szűrt), `carrierVehicles` tömbként visszaadva
- **`public/planner.js`** — `_carrierVeh` állapot-változó; Gantt-nézetben elválasztó-fejléccel vizuálisan megkülönböztetett sorok (indigó szín, 🚚 ikon, `carrier_nev` felirat, fuvar-sávok drag&drop-pal); mobil napi nézetben szintén megjelenik a carrier-lista
- **`routes/carrier-portal.js`** — ellenőrizve: GET/POST/DELETE `/api/carrier/vehicles` mindhárom végpont `company_id AND carrier_id` szűrést tartalmaz (javítás nem volt szükséges)

---

## 2026-06-15 — Menetlevél form: indulás/érkezés + határátlépések + diurna (PR #113)

- **`db/fuvarlevel-trip-times.sql`** — új migráció: `fuvarlevelek.indulas_dt TIMESTAMPTZ`, `erkezes_dt TIMESTAMPTZ`, `hataratok JSONB DEFAULT '[]'` oszlopok
- **`lib/diurna.js`** — `calculateDiurna(departureDt, arrivalDt, crossings)`: menetlevél-alapú diurna számítás (12:00 szabály, Europe/Bucharest DST-biztos, nap EXTERN ha a sofőr 12:00-kor Románián kívül volt); visszafelé kompatibilis: ha az első arg tömb → régi `border_crossings` alapú legacy ág
- **`routes/soferApi.js`** — ha `indulasDt`+`erkezesDt` megvan → új form-alapú diurna; ha hiányzik → `border_crossings` GPS fallback; INSERT +3 paraméter (`$29`–`$31`)
- **`public/sofer.html`** — az auto-diurna üzenet helyett `🕐 Út időpontjai` (2 datetime-local mező) + `🛂 Határátlépések` dinamikus sor-szekció + `diurnaPreview` előnézet
- **`public/sofer.js`** — `addHatarRow()`, `collectHataratok()`, `updateDiurnaPreview()`; payload + reset kibővítve; DOMContentLoaded hallgatók
- **`public/i18n.js`** — 11 új i18n kulcs RO+HU párokkal (tripTimes, departureTime, arrivalTime, borderCrossings, addCrossing, crossingDate, crossingDir, crossOut, crossIn, days, crossingCount)

## 2026-06-15 — Vizuális landing szerkesztő + blog cikkek (PR #111)

- **🌐 `public/landing-editor.html`** — teljes képernyős vizuális szerkesztő: bal sidebar (szekciólista ▲▼ sorrendmozgatás + 👁 láthatóság-toggle, blog cikk szerkesztők), jobb oldal iframe az élő landing page-gel. Iframe-betöltés után injektált overlay: minden `[data-i18n]` elem duplaklikkel szerkeszthető (lebegő input/textarea → `editorTextChange(key, value)` a parent ablakba). RO/HU nyelv-toggle reloadolja az iframe-t a `vs-lang` localStorage kulccsal. Mentés: `devSaveLandingTexts` + `devSaveSectionOrder` egyszerre.
- **📰 Blog cikk részletes oldal** — `public/blog-post.html` (publikus, landing.css), `/blog/1|2|3` route (`routes/pages.js`); cikk tartalom (`GET /api/blog/:id`, `routes/blog.js`) a `developer_settings`-ből töltődik; RO+HU cím + HTML tartalom; landing blog kártyák „Citeste mai mult →" / „Tovább olvasom →" linkeket kaptak (`data-i18n="blogReadMore"`).
- **⚙️ Backend** — `GET /api/landing-texts` kibővítve: visszaadja a `sectionOrder` + `sectionVisibility` mezőket is; `handlers/developer.js`: `devSaveSectionOrder`, `devGetBlogPost`, `devSaveBlogPost`; új `routes/blog.js`; `/developer/landing-editor` + `/blog/:id` page route-ok.
- **🗂️ `public/index.html`** — minden fő szekció `data-vs-section` attribútumot kapott (hero/strip/how/features/stats/testimonials/pricing/blog/contact/cta).
- **🔄 `public/landing.js`** — `applySectionOrder()` + `applySectionVisibility()` funkciók; `blogReadMore` i18n kulcs (RO+HU).
- **🧹 `public/developer.html`** — régi `🌐 Landing szövegek` fül + pane + ~305 sor JS (`LANDING_KEY_HELP`, `LANDING_DEFAULTS`, `LANDING_SECTIONS` stb.) eltávolítva; helyette `🌐 Landing szerkesztő ↗` gomb (új ablakban nyit).
- 108 teszt zöld.

## 2026-06-15 — Developer szerkeszthető tartalmak: landing + email + csomag + push (PR #103)

- **🌐 Landing szövegek** (`routes/landing-texts.js`, `handlers/developer.js` `devGetLandingContent`/`devSaveLandingContent`) — a landing page marketing szövegei (hero H1/alcím/badge, 3 bullet, heroNote, USP cím/leírás) DB-ből töltődnek (`developer_settings` `landing_content` kulcs); `GET /api/landing-texts` publikus; developer szerkesztheti és mentheti.
- **✉️ Rendszer-email sablonok** (`services/email.js`, `handlers/developer.js` `devGetSystemEmailTemplate`/`devSaveSystemEmailTemplate`) — 4 email-típus szerkeszthető: meghívó, jelszó-reset, üdvözlő (trial cég-regisztráció), trial lejárat; tárgy + RO/HU törzs; `{{változó}}` lista; hardcoded fallback ha nincs sablon mentve.
- **📦 Csomag marketing bullet pontok** (`db/plan-features-bullets.sql`, `handlers/billingHandlers.js`, `public/subscription.html`) — `subscription_plans.features JSONB` tömb: developer a csomag-szerkesztőben szöveges bullet pontokat adhat meg; az előfizetés-oldalon ✓ jelölt listában jelenik meg.
- **🔔 Push értesítés sablonok** (`lib/pushTemplates.js`, `handlers/developer.js` `devGetPushTemplates`/`devSavePushTemplates`) — 5 push-típus title/body szerkeszthető RO+HU párban; in-memory cache `invalidateCache()`-szel; bekötve: portál beérkező kérés, áru-leadás (request/confirm/reject), fuvar sofőr-státusz; hardcoded DEFAULTS fallback.

## 2026-06-15 — Developer 📋 Jogi oldalak szerkesztő + kötelező visszaigazolás (PR #102)

- **`legal_consents` tábla** (`db/legal-consents.sql`) — visszaigazolás-napló: `user_type` (user/client_user/carrier_user), `user_id`, `page_key`, `version` (timestamp), `acknowledged_at`, `ip`.
- **`routes/legal.js`** — dinamikus `/terms`, `/privacy`, `/cookies`, `/dpa`, `/security` (DB tartalomból, fallback: statikus fájl) + `GET /api/legal/pending-ack` + `POST /api/legal/ack` (minden session-típusra: bejelentkezett user, ügyfél-portál, alvállalkozói portál).
- **`devGetLegalPage` + `devSaveLegalPage`** (`handlers/developer.js`) — Quill HTML → `developer_settings` DB; auto-frissíti az „Ultima actualizare" sort; bekezdés-szintű diff (zöld/piros); `notify_version` beállítása = kötelező visszaigazolás.
- **`public/legal-ack.js`** — fullscreen modal (nem bezárható, csak „Am luat la cunoștință" gombbal); diff megjelenítés (hozzáadott/törölt bekezdések); link az oldalhoz; több módosítás esetén egymás után; audit-naplózva.
- **Developer `📋 Jogi oldalak` fül** (`developer.html`) — Quill.js WYSIWYG szerkesztő (cdnjs); 5 oldal-fül; mentés + „Kötelező visszaigazolás küldése minden felhasználónak" checkbox.
- **`legal-ack.js` bekötve** 6 oldalba: `admin.html`, `manager.html`, `sofer.html`, `portal.html`, `carrier.html`, `konyvelo.html`.

## 2026-06-15 — Developer 📥 Regisztrációk fül — cég-lista + email sablon küldő (PR #101)

- **`developer_settings` tábla** (`db/developer-email-templates.sql`) — kulcs-érték JSONB tárolás; email sablon (`email_template` kulcs) itt él; auto-migráció induláskor.
- **`devGetTrialCompanies`** (`handlers/developer.js`) — az összes regisztrált céget listázza: cégnév, admin e-mail, csomag neve, előfizetési státusz, trial lejárat.
- **`devGetEmailTemplate` / `devSaveEmailTemplate`** — sablon olvasás / UPSERT (`developer_settings`); tárgy + HTML törzs.
- **`devSendCompanyEmail`** — sablon változóit behelyettesíti (`{{ceg_nev}}`, `{{email}}`, `{{paid_until}}`, `{{nap_maradt}}`, `{{subscription_url}}`), majd `sendDeveloperEmail`-en át Brevo-n küldi.
- **`sendDeveloperEmail`** (`services/email.js`) — VallorSoft branded (sötét, indigó #6366f1) Brevo e-mail; `escHtml` XSS-védelem; exportálva.
- **Developer UI** (`public/developer.html`) — `📥 Regisztrációk` tab a sidebarban; pane: email sablon szerkesztő (tárgy + HTML törzs + változó-lista) + regisztrált cégek táblázat per-cég `📧 Email` gombbal.

## 2026-06-15 — Landing page i18n hiányzó kulcsok + mobil optimalizálás (PR #100)

- **~58 hiányzó i18n kulcs pótolva** (`public/landing.js`) — RO módban is HU szöveg látszott a feature stripben, moduloknál, statisztikánál, testimonialsoknál, CTA szekciónál, footer fejléceknél, árazás fallbacknél.
- **Mobil navbar**: 860px-en `.lp-btn-ghost` (login szöveglink) elrejt — csak lang toggle + register gomb marad; 480px-en a register is elrejt, csak lang toggle látszik.
- **Hero mobile**: sofőr-hét timeline 640px alatt `display:none` helyett `order:-1` — megjelenik a szöveg felett (single-column); `lp-sofer-week { max-width: 100% }`.
- **Hamburger menü** (`index.html`): login link hozzáadva a mobilos nav listájához.

## 2026-06-14 — Developer csomag-limitek + plan_features funkció-kapcsolók (PR #99)

- **`plan_features` tábla** (`db/plan-features.sql`) — csomag-szintű funkció-kapcsolók: `plan_id + feature_key + enabled`; auto-migráció induláskor. `subscription_plans.max_sofors` új limit-oszlop.
- **Hierarchia**: `company_features` (cég-szintű dev override) > `plan_features` (csomag default) > `true` (alapból minden engedélyezett). `getMyFeatures` (dashboard.js) és `featureEnabled` (pages.js) egységesen.
- **Limit mezők a plan editorban** (`developer.html`) — `max_users`, `max_vehicles`, `max_orders_per_month`, `max_sofors`, `stripe_price_id`; 0=tiltott, üres=korlátlan (`planLimits.checkLimit` logika).
- **⚙️ Funkció-kapcsolók per csomag** — VS_FEATURES katalógus csoportosítva, három állapot (BE / KI / Alapértelmezett=BE); `getPlanFeatures` + `setPlanFeature` developer RPC-ek (`handlers/billingHandlers.js`).
- **`planLimits.js`** — `sofors` kind hozzáadva (`MAX(Sofer poziciójú userek)`).

## 2026-06-14 — Önkiszolgáló SaaS regisztráció + trial előfizetés-kezelés (PR #98)

- **Nyilvános cég-regisztráció** (`routes/public-register.js`, `POST /api/public-register`) — bárki létrehozhat céget meghívókód nélkül; 14 napos trial (`subscription_status='trial'`, `paid_until=NOW+14`), Admin user automatikus létrehozás, üdvözlő e-mail (RO/HU), IP-alapú rate-limit (3/óra).
- **`register.html` dual-mode** — URL paraméter alapján automatikusan vált: nincs `?kod=` → ingyenes cég-regisztráció (Cégnév + adatok + T&C + „14 napos ingyenes próba indítása" gomb); `?kod=VS-XXXX` → meglévő meghívókódos flow (változatlan). Toggle-link a két mód között.
- **Trial lejárat ütemező** (`startTrialExpiryScheduler`, `services/scheduler.js`) — naponta (60s késleltetés majd 24h ciklus) ellenőrzi az aznap lejáró trial-okat (`paid_until=CURRENT_DATE`), RO/HU e-mailt küld `/subscription` linkkel; `companies.trial_email_sent` flag megakadályozza a dupla küldést.
- **`/subscription` oldal** (`public/subscription.html`) — standalone, landing-skin oldalon 4 csomag a DB-ből (`GET /api/public-plans`), Stripe Checkout ha konfigurálva (`gas('createSubscriptionCheckout')`), fallback e-mail/banki kapcsolat ha nem; bejelentkezett Adminnak trial státusz banner.
- **`getMySubscription` RPC** (`handlers/billingHandlers.js`) — Admin saját előfizetési státusz: státusz, hátralévő napok, csomagnév, Stripe konfigurált-e.
- **Admin Beállítások → 💳 Előfizetés kártya** (`admin.html`, `console-shared.js` `loadSubscriptionCard`) — státusz + hátralévő napok megjelenítés, „Csomag választása" gomb trial/inaktív esetén.
- **Landing árazás** (`index.html`, `landing.js`) — `#lpPricingGrid` JS tölti be `/api/public-plans`-ból (4 csomag DB-ből, 2. kiemelt); statikus fallback megmarad hiba esetén.
- **Migráció** (`db/saas-trial.sql`) — `companies.trial_email_sent BOOLEAN DEFAULT false`.

## 2026-06-14 — Landing: sofőr-hét timeline + hero USP + „Hogyan működik" + brand-indigo (PR #97)

- **Brand szín frissítés** (`style.css`, `CLAUDE.md`) — a „Soft" logo betűje pirosról (`--brand-red #e10b1a`) indigóra (`--brand-indigo #6366f1`) váltott; `.vs-logo .soft` és `.chat-side .av` gradiens frissítve. `landing.css`-ben már helyes volt (`--lp-indigo`).
- **Hero jobb oldal: GPS monitor ki, sofőr-hét timeline be** (`index.html`, `landing.css`, `landing.js`) — animált glassmorphism kártya, 7 nap: fuvar rögzítés (dátum → diurna auto) · határátlépés → `🤖 +1 nap auto` · tankolás 📷 · vásárlás · visszalépés → `🤖 4 nap lezárva` · pótkocsi csere/raktározás push → diszpécser · menetlevél ① fuvar kijelölés → ② küldés → `MT-2026-0042 · Nyomtatható ✓`. JS-renderelt, RO+HU i18n.
- **Hero bal oldal: sofőr-centrikus USP szöveg** — badge/H1/alcím + 3 ✕ bullet (papíros menetlevél / napidíj / bizonylat) + heroNote CTA; RO+HU.
- **Showcase monitor ki → „Hogyan működik" szekció** — dashboard mockup törölve, helyette 3 lépéses `#how` szekció (meglévő i18n kulcsok: howTitle/step1-3). Navbar 3. link: `#about` → `#how`.
- **CSS nettó: −187 sor** (hero monitor + showcase + lp-dash-* CSS törölve; timeline + how + hero bullets hozzáadva).

---

## 2026-06-14 — Landing showcase finomítás: 1 monitor + valósághű Vezérlőpult + arányosabb hero/sáv

- **Showcase egyetlen monitorra egyszerűsítve** (`index.html`/`landing.css`) — a korábbi 3 monitor + 2 telefon zsúfolt összkép helyett **egy kiemelt monitor**, rajta **valósághű Vezérlőpult-mockup**: sötét sidebar (menü-csíkok + aktív kiemelés) · 4 KPI-kártya (27/5/4/7, kék/zöld/indigó/borostyán) · „Curse recente" fuvar-tábla státusz-pillákkal · **világos OSM-szerű térkép** élő piros pulse-marker-rel · jármű-státusz sor. Világos „képernyő" a sötét szekció-háttéren → screenshot-hatás. A holt mockup/telefon CSS (`.lp-shot-row*`, `.lp-phone*`, `.lp-mock-*`, `.lp-monitor-sm`) törölve. `<img onerror>` továbbra is a `/img/sc-dashboard.png`-re (friss képpel auto-csere).
- **Arányosabb felső blokk** — a **feature-strip** (felső világos sáv) megnagyobbítva (padding 40→76px, ikon 1.6→2.4rem, nagyobb cím/leírás), és **arányosan visszavéve a hero-ból** (`min-height` 100→80vh, kisebb padding) → kiegyensúlyozottabb oldal-összkép.
- CSS kiegyensúlyozott, `landing.js` érvényes, **108 teszt zöld**.

---

## 2026-06-14 — Landing: showcase szekció + integráció-felirat a footerbe

- **Új „A platform működés közben" showcase szekció** (`index.html`, `landing.css`) a hero után: **3 monitor + 2 telefon** eszköz-mockup, a `landing.js`-ben **már létező, de sosem beépített** i18n-kulcsokra (`showcaseTitle`/`showcaseSubtitle`, `mon1-3Label`, `phone1-2Label`). Tartalom: márka-konzisztens **CSS/SVG mockup** (Vezérlőpult-kártyák, fuvar-tábla státusz-pillákkal, statisztika-oszlopdiagram, sofőr-app trip-kártya, GPS mini-térkép animált pulse-szal) a hero-monitor stílusában, **sötét háttéren** (fehér→sötét→világos ritmus, hero-glow rímmel). Minden eszköz `<img onerror>`-ral a `/img/sc-*.png` útra mutat → **friss, aktuális képpel automatikusan lecserélődik** (a régi `monitor1.png`-t NEM használjuk, az elavult). Reszponzív (1024/640px), `.reveal` animáció, JS-módosítás nélkül.
- **Integrációs logó-szekció kivéve, egysoros felirattá alakítva** — a logós `#integrations` blokk (FGO/SmartBill/Oblio/iFactura/Facturis/ANAF/CargoTrack/Fomco/Stripe/Brevo) eltávolítva a nav- és footer-linkjeivel + a most árván maradt `.lp-int-*` CSS-sel együtt; helyette a **footer alsó sorában** (a nyelvváltó mellett) egy szépen megfogalmazott, **kétnyelvű (RO/HU)** felirat a GPS- és számlázó-integrációkról (`footerIntegrations` i18n-kulcs).
- CSS kiegyensúlyozott, `landing.js` érvényes, **108 teszt zöld**.

---

## 2026-06-14 — Single-open accordion menü + fix sidebar/fejléc (app-shell)

- **Accordion (single-open)** (`console-shared.js`): a `toggleGroup` mostantól bezárja a többi nyitott főmenüt, mielőtt a kattintottat nyitja — egyszerre csak egy főmenü van nyitva, és ha másik főmenüre kattintasz, az előző becsukódik (ugyanarra a fejlécre 2. kattintás becsuk). Az `activateTab` is bezárja a többi csoportot a navigált elem szülő-csoportjának nyitása előtt (globális keresőből/visszaállításból is konzisztens).
- **Fix sidebar + fix fejléc** (`style.css`, `@media min-width:769px` — app-shell): a bal panel (főmenük) ÉS a felső sáv (fejléc + kereső) **fixen marad görgetéskor**, csak a tartalom görgödik. `app-layout` height:100vh+overflow:hidden, `sidebar` height:100vh+overflow-y:auto (hosszú menü a sidebaron belül görgödik), `main-content` height:100vh (a `vs-topbar` sticky a tetején). A mobil (≤768px) drawer-elrendezés érintetlen + explicit `height:auto;overflow:visible` védelem. node --check zöld, CSS zárójel-egyensúly OK.

---

## 2026-06-14 — FGO-menü kattintás-regresszió javítva (admin + manager)

- **Hiba:** a sidebar kattintás-kötése (`admin.js`/`manager.js`) felülírta az új `.nav-head` fejlécek inline `toggleGroup`-ját, és csak a RÉGI parent-id-ket (orders/stats/userParentTab) kezelte → az új FGO-fejlécek (Megrendelések/Dokumentumok/Flotta) `data-tab` nélkül `activateTab(undefined)`-ot hívtak: **nem nyíltak le az almenük, és a tartalom kiürült**.
- **Javítás:** a kötés generikus lett — bármely `.nav-head` → `toggleGroup` (lenyit), levél (`data-tab`) → `activateTab` (pane nyit); a mobil-sidebar-záró kötés is a `.nav-head`-et zárja ki. Determinisztikus szimulációval verifikálva mind a 4 eset (fejléc/levél/almenü/link); a többi oldal nem érintett (nincs `.nav-head`). node --check zöld, cache-bust bump.

---

## 2026-06-14 — Manager FGO-menü + globális kereső bővítés

- **Manager konzol FGO-elrendezés** (`manager.html`) — az admin mintájára: ikonos (monokróm vonalas SVG) 10-főmenüs sidebar a manager TÉNYLEGES menüpontjaival (Integrációk + Jogosultságok kihagyva — nincs pane-jük; a manager-specifikus „📥 E-mail feldolgozás" megtartva), **fix felső sáv** (breadcrumb + `Ctrl+K` kereső + nyelv/téma a dash-topbarból áthelyezve), `global-search.js` bekötve. 30 `data-tab` ↔ 30 pane 1:1. Csak megjelenés, funkció változatlan.
- **Globális kereső bővítés** (`handlers/globalSearch.js`) — 3 új kategória a meglévő 5 mellé: **Megrendelések** (`inbound_orders`, portál→`client-requests`/e-mail→`inbound` tab), **Menetlevelek** (`fuvarlevelek`, tenant-szűrés a sofőr-e-mailen át a `users.company_id`-vel), **Számlák** (`invoices`, →`orders-list`). Paraméteres SQL, `company_id`-szűrt, role-gated (Admin/Manager), kategóriánként LIMIT 6. Élesben verifikálva: manager belépés → /manager 200; `globalSearch('MARFA')` mindhárom új kategóriát visszaadja; idegen tenant menetlevele kiszűrve; 108 teszt zöld. **Hátralévő:** landing page (következő fókusz); developer/könyvelő külön nézet.

---

## 2026-06-14 — Multi-tenant adatszivárgás audit + javítás (PR #94)

- **3 agentes tenant-izolációs átvizsgálás** (handlers / routes / services+lib, ~87 fájl): hogy minden cég adata a saját `company_id`-jén belül maradjon.
- **1 KRITIKUS javítva** — `handlers/documents.js` `orderDocUpload`: a kliens-megadta `orderId`-t ownership-ellenőrzés nélkül szúrta be → „A" cég dokumentumot fűzhetett „B" cég fuvarához (cross-tenant write). Fix: INSERT előtt `SELECT 1 FROM orders WHERE id=$1 AND company_id=$2`; élesben verifikálva (saját→OK, idegen→blokkolva).
- **Defenzív:** `services/push.js` `sendPushToRole` JOIN köti a `u.company_id = ps.company_id`-t is.
- **Verifikált biztonságos:** routes (portál `client_id`, alvállalkozó `carrier_id`, developer-export is_dev-gated), services cégenkénti ciklusai + cache-kulcsai; az e-mail-alapú joinok nem kihasználhatók (`users.email` globálisan UNIQUE). 108 teszt zöld. Részletek: `AUDIT.md` 11. lépés.

---

## 2026-06-14 — FGO-menü ikonjavítás + átfogó átvilágítás (PR #92–#93)

- **FGO-menü javítás (PR #92):** a közvetlen menüpontoknál (Vezérlőpult/Ügyfelek/Belső Chat/Beállítások) a `data-i18n` a `.tab`-on volt → az i18n felülírta a teljes tartalmat és kitörölte az SVG ikont; a `data-i18n` a belső `<span>`-ra került (ikon megmarad). A sidebar 20px-es menü-rése 3px-re szűkítve (FGO-tömör).
- **Átfogó átvilágítás + élesben tesztelés (PR #93):** 3 agentes teljes átvizsgálás (HTML / kliens-JS / szerver) + futó szerveres tesztelés. Javítva: `cookies.html` olvashatatlan `.cookie-pref-btn` → indigó; login 2FA-hint kontraszt (WCAG-AA); jogi oldalak maradék márka-pirosa → indigó; kliens-JS szín-maradékok (email-intake/billing/client-mail/uit-panel/sofer/planner/console-shared) → landing kék/indigó/teal; cache-bust bump. **Élesben verifikálva:** publikus oldalak 200, védettek 302→login, nincs 500, `globalSearch`/`comList`/`dashStats` autentikáltan működik; require-sweep 82 modul 0 hiba; i18n teljes; 24 suite / 108 teszt zöld.

---

## 2026-06-14 — Fix felső sáv + ikonos FGO-menü + globális kereső (admin, PR #91)

- **Ikonos FGO-stílusú navigáció** az admin konzolon (`admin.html`): 10 főmenü / 32 menüpont, monokróm vonalas (Feather) inline SVG ikonokkal, generikus lenyitással (`toggleGroup`). Csoportosítás: Vezérlőpult · Fuvarok ▾ · Megrendelések ▾ · Dokumentumok ▾ · Flotta ▾ · Statisztika & Pénzügy ▾ · Ügyfelek · Kommunikáció · Adminisztráció ▾ · Beállítások. Üzemanyagkártya átkerült a Flottából az Adminisztrációba. A `data-tab` kulcsok/funkciók változatlanok.
- **Fix felső sáv** (a landing mintájára, sticky + elmosott háttér): breadcrumb (az `activateTab` frissíti) + globális kereső-trigger (`Ctrl+K`) + nyelv/téma kapcsoló; light + dark.
- **Globális kereső — command palette** (`public/global-search.js`, `Ctrl+K`): menü/navigáció (32 menüpont) + ÉLŐ adatkeresés (`handlers/globalSearch.js` RPC — fuvarok/ügyfelek/járművek/sofőrök, `company_id`-szűrt paraméteres `ILIKE`, kategóriánként LIMIT 6); billentyű-navigáció. Valós Postgres-en cross-kategóriás találat verifikálva; 108 teszt zöld. (Egyelőre csak admin; manager + többi konzol következő kör.)

---

## 2026-06-14 — Teljes weboldal redesign: landing prémium kék/indigó (PR #87–#90)

- **Teljes frontend-átszabás** a landing letisztult, prémium dizájnjára (világos alap, kék #3b82f6 / indigó #6366f1 paletta, mélység-effektek: gradiens kártyák + felső fény-csillanás + kék glow gombok + lágy radiális háttér-fény + gradiens KPI). **Csak megjelenés — funkció/JS/ID/data-i18n/route/RPC változatlan.** 6 agenttel párhuzamosan.
  - **Konzol (admin/manager)** — `style.css` redesign-`:root` + light/dark téma a landing palettán (light alapértelmezett, dark navy #080f1a→#0d1526), vizuális mélység-réteg; sidebar aktív elem indigó (PR #88, #89).
  - **Auth + jogi** (login/register/reset/terms/privacy/dpa/cookies/security), **sofőr** (`sofer.css` teljes re-skin), **developer + útvonaltervezés** (lila→kék/indigó), **ügyfél-portál + követés**, **alvállalkozó + könyvelő** — page-scoped skin, a közös `style.css`-t nem törve (PR #90).
  - **Konzol-JS szín-takarítás** — státusz-badge-ek világos-olvashatóra, Chart.js paletta kék/indigó, márka-piros → indigó (piros csak danger); térkép-csempék végig világosak maradnak (PR #90).
  - Verifikáció: 8 JS `node --check` ✅, CSS zárójel-egyensúly ✅, 15 HTML tag-balansz ✅, 24 suite / 108 teszt zöld.

---

## 2026-06-14 — Developer cégenkénti hozzáférés-statisztika (PR #86)

- **Developer „👥 Hozzáférések" fül** (`handlers/developer.js` `devCompanyAccess` + `public/developer.html` + i18n) — a cég részletek-modaljában cégenként: felhasználók + alvállalkozók + ügyfelek bontásban összes / aktív / inaktív / meghívott számok + ki mikor lépett be utoljára (last_login táblázat). A fő userek aktív=nem tiltott, meghívott=aktív (fel nem használt) invite; a portál-belépők (carrier_users/client_users) aktív=aktivált+bekapcsolt, meghívott=`pass_hash` NULL, inaktív=`activ`=false.
- **`users.last_login`** (`db/user-last-login.sql`) — a fő belépés (`routes/auth.js` `/api/login` + 2FA verify) mostantól frissíti (a portál-usereknek már volt last_login).

---

## 2026-06-14 — Ügyfél-portál: beküldött kérések megjelenítése (PR #85)

- **Ügyfél-portál mutatja a beküldött kéréseket** (`routes/portal.js` `/api/portal/orders` + `public/portal.js`) — a „📦 Transporturile tale" eddig csak a valódi fuvarokat mutatta, a kliens által beküldött, még el nem fogadott (függő) vagy **elutasított** kérések sehol nem látszottak. Mostantól a portál egy „📋 Beküldött kéréseid" szekcióban jeleníti meg a kliens portál-kéréseit státusszal (feldolgozás alatt / elutasítva); az elfogadott kihagyva (az már fuvarként látszik, nincs duplikálás). Új i18n kulcsok (RO+HU).

---

## 2026-06-14 — Tervezőtábla minden aktív fuvar + ügyfél automatikus (PR #84)

- **Tervezőtábla — minden aktív fuvar behozása** (`handlers/orders.js` `getPlannerData`) — eddig csak a dátum-ablakba eső fuvarokat hozta be, így egy aktív (nem Finalizat/Anulat) fuvar, aminek a dátuma a látott héten kívül esett (pl. múlt heti, még `In Curs`), eltűnt a nézetből és a pool-ból is. Mostantól minden aktív státuszú fuvar (`Disponibil`/`Alocat`/`In Curs`/`Extern`/`Parkolt`/`Raktarban`) bekerül a dátumtól függetlenül; a dátumozott (akár Finalizat) az ablakban marad; `Anulat` kizárva.
- **Ügyfél kérés → fuvar: a megrendelő automatikus** — a diszpécsernek nem kell külön beírnia az ügyfelet. `client-requests.js` `collect()` az eredeti `extracted`-ből indul (a nem látható `client` kulcs nem vész el mentés/elfogadáskor); az `approve` szerver-oldalon a portál forrás-e-mailjéből (`client_users → clients.denumire`) feloldja az ügyfél nevét **és linkeli** a fuvart a meglévő ügyfél-rekordhoz (`orders.client_id`).

---

## 2026-06-14 — Ügyfél kérések fül + lebegő fuvarkérés-értesítő

- **Lebegő, oldalfüggetlen értesítő-sáv** (`console-shared.js` `startInboundWatcher`/`refreshInboundCount`) — minden admin/manager fülön látszik, amíg van feldolgozatlan beérkező (portál + e-mail intake); 45 mp-es polling (`GET /api/inbound-orders/count`), kattintásra a megfelelő fülre ugrik, sidebar-badge a „Megrendelések" (e-mail) és az „Ügyfél kérések" (portál) menüponton. Új beérkezésnél toast + web push az adminoknak/managereknek (`routes/portal.js` `sendPushToRole`, kétnyelvű RO/HU).
- **Új „📋 Ügyfél kérések" fül** a Fuvarfeladatok menüben (`public/client-requests.js`, `data-tab=client-requests`) — az ügyfél-portálról érkezett kérések (`inbound_orders` `source='portal'`) **ügyfelenként lenyitható szekcióban**, a kérések **dátum szerint naplózva**. Minden kérés teljes, szerkeszthető áru-adatlap; ha van csatolt dokumentum: „📄 Kiolvasás" (AI-reparse) → „✓ Elfogadás" valódi fuvarrá (Disponibil) / „✕ Elvetés". A portál-kérések **többé nem a „Megrendelések" (e-mail intake) fülön** jelennek meg (`?source=`/`?exclude_source=` szűrő a list-endpointon).
- **Bővített portál fuvar-igénylő űrlap** (`portal.html`/`portal.js`) — teljes áru-bevitel (referencia, fel-/lerakó, dátumok, súly, FTL/LTL, méretek, megjegyzés) **minden mező opcionális** + **opcionális dokumentum-feltöltés** (PDF/kép, max 10 MB, base64). Az approve a teljes áru-adatot átviszi a fuvarba (`suly_kg`/`load_type`/`hossz_cm`/`szel_cm`/`mag_cm`). Új i18n kulcsok (RO+HU).
- **Finomítás (PR #83):** az ügyfél-szekción belül a kérések alapból **összecsukott sorként** (sorszám beérkezés-sorrendben + „van/nincs csatolt fájl" jelző + dátum + státusz), **kattintásra nyílik** a teljes adatlap (a lenyitott állapot újratöltéskor megőrződik). **AI-kapcsoló** a fejlécben (cég-szintű, közös a Megrendelésekkel) — a „📄 Kiolvasás (AI)" a `reparse`-szal automatikusan kitölti a mezőket, mint a normál fuvar-kiolvasásnál.

---

## 2026-06-14 — Developer export 500 teljes javítás (PR #81)

- **PR #81 mergelt** — **`routes/developer-export.js` további 5 tábla oszlopnév-javítás + `lib/zip.js` mappa-struktúra.** A #80 csak az orders/order_legs lekérdezést igazította, de a clients (`cui`→`cui_cif`, `contact_person` törölve), vehicles (`marka`→`marca`, `tipus`→`tip`, `ev`→`an`), fuvarlevelek (`order_ids`/`data_completare`/`km_inceput` stb.), inbound_orders (`subject`/`confidence`/`source_email` stb.) és order_uit_codes (`valid_until`/`rendszam`/`provider`) is rossz neveket használt. A clients/vehicles nem volt `.catch`-elve → ezek dobták a tartós 500-at. `lib/zip.js` `uniqueName` mostantól megtartja a `/`-t mappa-elválasztóként (eddig `csv/orders.csv`→`csv_orders.csv` laposodott; a könyvelői hub is profitál). Valós Postgres 16-on verifikálva: mind a 14 export-lekérdezés hibamentes, a route 200-at ad érvényes ZIP-pel; 24 suite / 108 teszt zöld.

---

## 2026-06-14 — Automatikus Render deploy (PR #80)

- **PR #80 mergelt** — **CI auto-deploy** (`.github/workflows/ci.yml`): új `deploy` job, amely main-push esetén a tesztek sikeres lefutása után automatikusan élesít Render-re (`RENDER_DEPLOY_HOOK_URL` GitHub Secret curl POST hívással). PR-eken NEM fut, csak main-pushnál.

---

## 2026-06-14 — Developer cég-adatexport ZIP hibajavítás

- **PR mergelt** — **`routes/developer-export.js` SQL oszlopnév-javítás**: az export route az `orders` és `order_legs` táblákból nem létező oszlopneveket kérdezett le (`rendszam`, `felrako`, `lerako`, `indulas`, `erkezes`, `ar`, `ar_valuta`, `megjegyzes` az orders-nél; `cim`, `lat`, `lng`, `sorrend`, `tipus`, `megjegyzes` az order_legs-nél) → PostgreSQL azonnal hibát dobott → 500-as „Eroare de server" a UI-n. Javítva a tényleges mezőnevekre: `pret`, `loc_incarcare/descarcare`, `data_incarcare/descarcare`, `rendszam_camion/remorca`, `leg_number`, `loc_preluare/predare` stb.

---

## 2026-06-14 — Landing page teljes újraírás + 📦 gomb javítás

- **PR (jelen)** — **Landing page SaaS redesign** (`index.html` + `landing.css` teljes újraírás): sticky navbar, sötét gradiens hero (meglévő GPS SVG monitor megmaradva), 5-oszlopos feature strip, 8-kártyás modulszekció, 10 integrációs logo placeholder (`/fgologo.png` stb., onerror fallback), sötét stats sáv (98%/50+/1000+/24/7), 3 testimonial, 3 árazási terv (Professional kiemelt), CTA szekció, 4-oszlopos footer. `lp-` prefixes design token CSS, breakpointok 1024/640px.
- **PR (jelen)** — **📦 export gomb XSS-javítás** (`developer.html`): az `exportCeg` onclick attribútumból eltávolítva a `JSON.stringify(c.nev)` — csak `id` megy át, a nevet `_cegekCache`-ből olvassa a függvény (ugyanaz a minta mint `deleteCeg`/`openCegDetail`).

---

## 2026-06-14 — Jogi megfelelőség (GDPR/T&C) + Developer cég-adatexport ZIP

- **PR (jelen)** — **Jogi oldalak kiegészítése (terms, privacy, dpa, cookies, security) + regisztrációs checkbox (T&C / Privacy elfogadás).** A meglévő HTML-fájlokhoz pontosan a megadott szövegek hozzáadva; register.html-ben kötelező checkbox pár (Terms + Privacy) JS-validációval — a regisztráció nem indítható elfogadás nélkül. CLAUDE.md jogi/GDPR szekció hozzáadva (cégadatok, adatfeldolgozók, jogalapok, megőrzési idők, EU–US DPF).
- **PR (jelen)** — **Developer cég-adatexport ZIP** (szerződésbontási GDPR-kötelezettség). Új 📦 gomb a developer oldal minden cégkártyáján → `GET /api/developer/export/:id` (is_dev gated). A ZIP tartalmaz: `csv/` (orders, order_legs, clients, vehicles, carriers, users jelszó nélkül, invoices, carrier_invoices, fuvarlevelek, inbound_orders, order_uit_codes) + `documents/` (order_documents bináris) + `pod/` (POD fotók) + `carrier_docs/` (alvállalkozói dok). 400 MB vészfék. Forrás: `routes/developer-export.js` + `lib/zip.js` (meglévő).

---

## 2026-06-14 — UI/hibajavító kör (Ügyfelek oldal) + CI-zöldítés

- **PR #74** (`3367323`) — **Ügyfél-portál meghívó szerver-hiba javítva.** A „Meghívó
  küldése" gomb `Eroare de server`-t dobott: a `handlers/clientPortal.js` és a
  `routes/portal.js` (belépés + jelszó-beállítás) a NEM létező `clients.nev` oszlopra
  hivatkozott — a tábla név-oszlopa `denumire`. Javítva mindhárom helyen; a meghívó
  mostantól kecsesen leromlik e-mail-konfig nélkül is (set-password linket ad vissza
  `emailed:false`-szal, 500 helyett). Valós Postgres-szel reprodukálva + igazolva.
- **PR #73** (`236ab2b`) — **Világos/sötét téma szín-hibák az Ügyfelek oldalon.**
  Téma-érzékeny `.cp-client-drop` legördülő (világos: világos háttér + sötét betű;
  sötét: sötét háttér + világos betű) és a mentett-ügyfelek tábla (`clients-page.js`)
  sötét-módú felülírásai + a halvány világos-módú betű javítása.
- **PR #72** (`51d54c7`) — **CI-zöldítés (valódi ok):** a `dev-integrations` valódi-DB
  teszt a per-provider UIT API-ra igazítva (`uit_template` → `uit_templates` map +
  `uit_template_legacy` + `gps_providers`). A teszt csak `DATABASE_URL` mellett fut,
  ezért lokálisan kimaradt, a CI-ben viszont piros volt. Valós Postgres 16-tal
  verifikálva: 24 suite / 108 teszt zöld.
- **PR #71** (`bfdad61`) — **CI-zöldítés:** a `db/uit-deeplink-per-provider.sql`
  migráció `DO $$ IF EXISTS … $$` guardot kapott a régi `uit_deeplink_template`
  oszlopra (friss DB-n nem létezik → `column does not exist`).
- **`f83126e`** — Ügyfél-választó legördülő: `c.nev` → `c.denumire` mezőnév (a `#5/#6`
  helyett valódi nevek), data-attribútumos onclick (speciális karakterek nem törik),
  light-mode hover-szín.
- **PR #69** (`45e8a5f`) — **Ügyfél-portál: kereshető ügyfél-választó legördülő** a sima
  `<select>` helyett (kereső mező a tetején, a hozzáadott ügyfelekből választható).
- **PR #68** (`69c451c`) — **e-Factura automata státusz-lekérdezés** (3 órás scheduler,
  SmartBill/Oblio `getInvoice` valós API) **+ UIT deeplink refaktor** (GPS→ANAF küldés
  eltávolítva, per-provider deeplink sablon `companies.uit_deeplink_templates` JSONB,
  developer állítja GPS-providerenként) **+ ANAF CUI strukturált cím** (utca/helység/
  megye külön).

## 2026-06-14 előtti történet

A korábbi körök részletei a **`CLAUDE.md`** „Fejlesztési állapot" szekciójában
(kör-listák, legújabbtól visszafelé) és az **`AUDIT.md`** „Javítási napló (élő státusz)"
részében találhatók. Innentől minden új kör ebbe a fájlba is bekerül.
