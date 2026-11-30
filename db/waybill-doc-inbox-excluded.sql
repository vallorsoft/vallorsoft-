-- Csoportos irat-feltöltés: kézi újrafuttatáskor a rendszer korábbi (rossz) tippje
-- kizárt hely lesz ennél az iratnál — a következő körben tovább keres.
ALTER TABLE waybill_doc_inbox ADD COLUMN IF NOT EXISTS excluded JSONB NOT NULL DEFAULT '[]'::jsonb;
