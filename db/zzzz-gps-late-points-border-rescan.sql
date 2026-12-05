-- ============================================================
--  GPS-napló: késve érkező pontok pótlása + határátlépés újrafelismerés.
--  A nyomkövető térerő nélkül (külföldön) tárolja a pontokat és később tölti
--  fel; a friss, hiányos napokat a gyűjtő ritkuló ütemben újra letölti
--  (heal_count / heal_at). A határ-felismerő javult (ismert kiinduló oldal,
--  hézag-becslés) → az utolsó 45 nap egyszer újra átnézésre kerül; a
--  duplikátum-őr (azonos irány a hézagon belül) nem enged kettőzést. Idempotens.
-- ============================================================
ALTER TABLE gps_track_days ADD COLUMN IF NOT EXISTS heal_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE gps_track_days ADD COLUMN IF NOT EXISTS heal_at    TIMESTAMPTZ;

UPDATE gps_track_days SET border_scanned_at = NULL
 WHERE day >= CURRENT_DATE - 45 AND point_count > 0 AND border_scanned_at IS NOT NULL;
