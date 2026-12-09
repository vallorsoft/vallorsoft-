-- ============================================================
--  VallorSoft — fuvar ETA (🛞 várható érkezés a fel-/lerakóhoz)
--  order_eta:            fuvaronként a legutóbbi becslés (háttér: 3 óránként,
--                        kézzel frissíthető). Csak HERE-kulcsos cégnél készül.
--  driver_drive_profile: sofőrönként tanult vezetési stílus a GPS-előzményből
--                        (HERE-menetidőhöz mért szorzó, napi vezetési idő).
--  Az útvonal-tanulás (ugyanazon a viszonylaton korábban megtett utak átlaga)
--  élőben számolódik az order_stops időbélyegeiből — nincs külön tábla.
-- ============================================================
CREATE TABLE IF NOT EXISTS order_eta (
  order_id     VARCHAR(20) PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  company_id   INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  ok           BOOLEAN NOT NULL DEFAULT false,
  status       VARCHAR(10),            -- ok | risk | late | none | stale
  err          TEXT,
  items        JSONB NOT NULL DEFAULT '[]'::jsonb,
  summary      JSONB NOT NULL DEFAULT '{}'::jsonb,
  gps_at       TIMESTAMPTZ,
  computed_at  TIMESTAMPTZ,
  manual_at    TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_order_eta_company ON order_eta(company_id);

CREATE TABLE IF NOT EXISTS driver_drive_profile (
  company_id    INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  driver_email  VARCHAR(255) NOT NULL,
  speed_factor  NUMERIC(5,3),          -- tényleges menetidő / HERE kamion-menetidő
  moving_kmh    NUMERIC(6,1),          -- átlagos menetsebesség (megállók nélkül)
  day_drive_h   NUMERIC(4,2),          -- tipikus napi vezetési idő
  samples       INTEGER NOT NULL DEFAULT 0,
  updated_at    TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (company_id, driver_email)
);
