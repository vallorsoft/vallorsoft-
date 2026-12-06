-- Menetlevél kézi ellenőrzése (az iroda indítja a szerkesztőből): a futás
-- állapota + a pontonkénti jelentés. Lásd lib/waybillManualCheck.js.
ALTER TABLE fuvarlevelek ADD COLUMN IF NOT EXISTS manual_check JSONB;
