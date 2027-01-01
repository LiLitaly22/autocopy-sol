-- Apply once to an existing D1 database created before quote metadata was added.
-- Fresh databases should use schema.sql instead.
ALTER TABLE observed_swaps ADD COLUMN quote_mint TEXT;
ALTER TABLE observed_swaps ADD COLUMN fee_lamports INTEGER;
