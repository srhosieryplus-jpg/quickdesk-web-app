ALTER TABLE season_ledger
  ADD COLUMN IF NOT EXISTS received_shipments jsonb;
