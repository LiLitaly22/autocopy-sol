CREATE TABLE IF NOT EXISTS tracked_wallets (
 address TEXT PRIMARY KEY, label TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1,
 added_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS observed_swaps (
 signature TEXT NOT NULL, wallet TEXT NOT NULL, mint TEXT NOT NULL,
 symbol TEXT, side TEXT NOT NULL CHECK(side IN ('BUY','SELL','UNKNOWN')),
 token_amount REAL, quote_amount REAL, quote_mint TEXT, fee_lamports INTEGER, price REAL, slot INTEGER, block_time INTEGER,
 source TEXT, raw_json TEXT, observed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(signature,wallet,mint)
);
CREATE INDEX IF NOT EXISTS idx_swaps_wallet_time ON observed_swaps(wallet,block_time);
CREATE INDEX IF NOT EXISTS idx_swaps_mint_time ON observed_swaps(mint,block_time);
CREATE TABLE IF NOT EXISTS paper_positions (
 wallet TEXT NOT NULL, mint TEXT NOT NULL, token_amount REAL NOT NULL DEFAULT 0,
 cost_basis_usd REAL NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(wallet,mint)
);
CREATE TABLE IF NOT EXISTS mirror_signals (
 id INTEGER PRIMARY KEY AUTOINCREMENT, source_wallet TEXT NOT NULL, signature TEXT NOT NULL,
 mint TEXT NOT NULL, side TEXT NOT NULL CHECK(side IN ('BUY','SELL')),
 status TEXT NOT NULL DEFAULT 'OBSERVED', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(source_wallet,signature,mint,side)
);

CREATE TABLE IF NOT EXISTS wallet_transactions (
 wallet TEXT NOT NULL, signature TEXT NOT NULL, slot INTEGER, block_time INTEGER,
 raw_json TEXT NOT NULL, ingested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(wallet,signature)
);
CREATE INDEX IF NOT EXISTS idx_wallet_transactions_time ON wallet_transactions(wallet,block_time);
CREATE TABLE IF NOT EXISTS wallet_sync_state (
 wallet TEXT PRIMARY KEY, pagination_token TEXT, completed INTEGER NOT NULL DEFAULT 0,
 pages_synced INTEGER NOT NULL DEFAULT 0, transactions_synced INTEGER NOT NULL DEFAULT 0,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS wallet_failed_transactions (
 wallet TEXT NOT NULL, signature TEXT NOT NULL, slot INTEGER, block_time INTEGER,
 raw_json TEXT NOT NULL, ingested_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(wallet,signature)
);
CREATE INDEX IF NOT EXISTS idx_wallet_failed_transactions_time ON wallet_failed_transactions(wallet,block_time);
CREATE TABLE IF NOT EXISTS wallet_failed_sync_state (
 wallet TEXT PRIMARY KEY, pagination_token TEXT, completed INTEGER NOT NULL DEFAULT 0,
 pages_synced INTEGER NOT NULL DEFAULT 0, transactions_synced INTEGER NOT NULL DEFAULT 0,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS worker_settings (
 key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS wallet_parsed_sync_state (
 wallet TEXT PRIMARY KEY, pagination_token TEXT, completed INTEGER NOT NULL DEFAULT 0,
 pages_synced INTEGER NOT NULL DEFAULT 0, swaps_synced INTEGER NOT NULL DEFAULT 0,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS reconciled_wallet_swaps (
 wallet TEXT NOT NULL, signature TEXT NOT NULL, mint TEXT NOT NULL,
 side TEXT NOT NULL CHECK(side IN ('BUY','SELL')),
 token_amount REAL NOT NULL, quote_mint TEXT NOT NULL, quote_amount REAL NOT NULL,
 price_in_quote REAL NOT NULL, price_usd REAL, source_sold_fraction REAL,
 slot INTEGER, block_time INTEGER, protocol TEXT, parser TEXT NOT NULL,
 raw_json TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(wallet,signature,mint)
);
CREATE INDEX IF NOT EXISTS idx_reconciled_swaps_wallet_time ON reconciled_wallet_swaps(wallet,block_time,slot);
CREATE INDEX IF NOT EXISTS idx_reconciled_swaps_mint_time ON reconciled_wallet_swaps(mint,block_time,slot);
CREATE TABLE IF NOT EXISTS wallet_position_state (
 wallet TEXT NOT NULL, mint TEXT NOT NULL, token_amount REAL NOT NULL DEFAULT 0,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(wallet,mint)
);
CREATE TABLE IF NOT EXISTS pending_parsed_signatures (
 wallet TEXT NOT NULL, signature TEXT NOT NULL,
 received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(wallet,signature)
);
