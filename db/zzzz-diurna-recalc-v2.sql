-- Diurna újraszámolás (2026-12-06): a menetlevél indulás/érkezés idejét a szerver
-- korábban UTC-ként olvasta (10:40 → 12:40, kiesett az indulás napja), és a hiányzó
-- határ-belépést/-kilépést nem pótolta a menetlevél útvonalából. A `diurna_v` < 2
-- menetleveleket a határátlépés-felismerő köre egyszer újraszámolja
-- (lib/waybillDiurna.recalcLegacy) — a kézzel felülírt értékhez nem nyúl.
ALTER TABLE fuvarlevelek ADD COLUMN IF NOT EXISTS diurna_v SMALLINT NOT NULL DEFAULT 1;
CREATE INDEX IF NOT EXISTS idx_fuvarlevelek_diurna_v ON fuvarlevelek (diurna_v) WHERE diurna_v < 2;
