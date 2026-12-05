-- ============================================================
--  VallorSoft — A sofőrnek felajánlott érkezés / felrakás / lerakás a GPS-naplóból
--  Inkrementális migráció (idempotens) — automatikusan lefut induláskor.
--
--  A régi „elfelejtett gomb automatikus pótlása" (a rendszer a sofőr helyett
--  beírta a done_at-ot, utólag a sofőr átnézte) megszűnt. Helyette a rendszer
--  csak FELAJÁNLJA a GPS-ből talált időt; a sofőr jóváhagyása rögzít
--  (lib/stopGpsOffers + handlers/stopGpsOffers).
--
--  gps_confirmed_at         — a sofőr a GPS-ből felajánlott időt fogadta el (javítás nélkül)
--  stop_gps_offer_dismiss   — az elvetett látogatás (állomás + esemény + kezdés) többé nem jön fel
--  A régi auto_* oszlopok adatmegőrzésből maradnak, de semmi nem írja őket.
-- ============================================================

ALTER TABLE order_stops ADD COLUMN IF NOT EXISTS gps_confirmed_at TIMESTAMPTZ;

-- a régi rendszerben a sofőr által jóváhagyott beírás = elfogadott GPS-idő
UPDATE order_stops SET gps_confirmed_at = auto_ack_at
 WHERE gps_confirmed_at IS NULL AND auto_filled IS NOT NULL AND auto_ack_at IS NOT NULL
   AND auto_ack_action = 'ok' AND done_at IS NOT NULL;

-- a még át nem nézett, a sofőr helyett beírt időket a FOLYAMATBAN LÉVŐ fuvarokon
-- visszavonjuk — az új rendszer ezeket felajánlja, és a sofőr dönt róluk
-- (a sofőr saját gombnyomását nem bántjuk: 'done' esetén az érkezés az övé)
UPDATE order_stops s SET
       done_at = NULL,
       arrived_at = CASE WHEN s.auto_filled = 'both' THEN NULL ELSE s.arrived_at END,
       auto_filled = NULL, auto_filled_at = NULL,
       updated_at = NOW()
  FROM orders o
 WHERE o.id = s.order_id AND o.company_id = s.company_id
   AND o.status IN ('Alocat','In Curs')
   AND s.auto_filled IS NOT NULL AND s.auto_ack_at IS NULL;

CREATE TABLE IF NOT EXISTS stop_gps_offer_dismiss (
  id            BIGSERIAL PRIMARY KEY,
  company_id    INTEGER NOT NULL,
  stop_id       BIGINT NOT NULL,
  event         VARCHAR(8) NOT NULL,
  visit_from    TIMESTAMPTZ NOT NULL,
  dismissed_by  VARCHAR(255),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (stop_id, event, visit_from)
);
CREATE INDEX IF NOT EXISTS idx_stop_gps_offer_dismiss_stop ON stop_gps_offer_dismiss (company_id, stop_id);
