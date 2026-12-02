-- Add invoice_num column to season_payments for per-payment invoice tracking
ALTER TABLE season_payments ADD COLUMN IF NOT EXISTS invoice_num text;
