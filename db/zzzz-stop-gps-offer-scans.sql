-- ============================================================
--  A sofőrnek felajánlott érkezés / felrakás / lerakás — háttér-keresés.
--  A tervezett lerakási nap (D) után összesen 3-szor fut: D 18:00,
--  D+1 08:00, D+1 18:00 (Europe/Bucharest). Ez a tábla jegyzi, melyik
--  fuvar melyik időpontja futott már le (egy időpont egy fuvarra egyszer),
--  és hány ajánlatot talált. Idempotens.
-- ============================================================
CREATE TABLE IF NOT EXISTS stop_gps_offer_scans (
  id          BIGSERIAL PRIMARY KEY,
  company_id  INTEGER NOT NULL,
  order_id    VARCHAR(20) NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  plan_day    DATE NOT NULL,
  slot_at     TIMESTAMPTZ NOT NULL,
  ran_at      TIMESTAMPTZ,
  found       INTEGER,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (order_id, slot_at)
);
CREATE INDEX IF NOT EXISTS idx_stop_gps_offer_scans_company ON stop_gps_offer_scans (company_id, slot_at);
