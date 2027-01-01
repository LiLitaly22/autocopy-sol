-- Apply once to an existing Solana Smart Money Mirror D1 database.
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
