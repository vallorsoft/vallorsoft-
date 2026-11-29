-- Fuvar-ár pénzneme (orders.valuta).
-- Alapból EUR (a meglévő fuvarok ára eddig is nettó EUR volt), választható:
-- EUR (alap) → RON → egyéb. Idempotens.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS valuta VARCHAR(3) DEFAULT 'EUR';
UPDATE orders SET valuta = 'EUR' WHERE valuta IS NULL OR valuta = '';
