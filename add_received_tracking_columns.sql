-- Add received tracking columns to season_ledger
ALTER TABLE season_ledger
  ADD COLUMN IF NOT EXISTS received_qty integer,
  ADD COLUMN IF NOT EXISTS received_amount numeric(10,2);
