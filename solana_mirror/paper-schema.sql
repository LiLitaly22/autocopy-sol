CREATE TABLE IF NOT EXISTS paper_config (
 id INTEGER PRIMARY KEY CHECK(id=1), starting_cash_usd REAL NOT NULL DEFAULT 1000,
 cash_usd REAL NOT NULL DEFAULT 1000, buy_notional_usd REAL NOT NULL DEFAULT 10,
 max_position_usd REAL NOT NULL DEFAULT 50, max_open_positions INTEGER NOT NULL DEFAULT 10,
 max_signal_age_seconds INTEGER NOT NULL DEFAULT 30, max_price_impact_pct REAL NOT NULL DEFAULT 2,
 min_closed_trades INTEGER NOT NULL DEFAULT 5, lookback_hours INTEGER NOT NULL DEFAULT 24,
 selected_wallet TEXT, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT OR IGNORE INTO paper_config(id) VALUES(1);
CREATE TABLE IF NOT EXISTS paper_wallet_trades (
 source_wallet TEXT NOT NULL, source_signature TEXT NOT NULL, mint TEXT NOT NULL,
 side TEXT NOT NULL CHECK(side IN ('BUY','SELL')), status TEXT NOT NULL,
 net_pnl_usd REAL, closed_at INTEGER, raw_json TEXT NOT NULL,
 PRIMARY KEY(source_wallet,source_signature,mint,side)
);
CREATE INDEX IF NOT EXISTS idx_paper_wallet_trades_closed ON paper_wallet_trades(status,closed_at);
CREATE TABLE IF NOT EXISTS paper_orders (
 id INTEGER PRIMARY KEY AUTOINCREMENT, source_wallet TEXT NOT NULL, source_signature TEXT NOT NULL,
 mint TEXT NOT NULL, side TEXT NOT NULL CHECK(side IN ('BUY','SELL')),
 notional_usd REAL, token_amount REAL, fill_price_usd REAL, fees_usd REAL NOT NULL DEFAULT 0,
 slippage_usd REAL NOT NULL DEFAULT 0, status TEXT NOT NULL, rejection_reason TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(source_wallet,source_signature,mint,side)
);
CREATE TABLE IF NOT EXISTS paper_positions_v2 (
 source_wallet TEXT NOT NULL, mint TEXT NOT NULL, token_amount REAL NOT NULL DEFAULT 0,
 cost_basis_usd REAL NOT NULL DEFAULT 0, realized_pnl_usd REAL NOT NULL DEFAULT 0,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(source_wallet,mint)
);
CREATE TABLE IF NOT EXISTS paper_ledger (
 id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER, entry_type TEXT NOT NULL,
 amount_usd REAL NOT NULL, cash_after_usd REAL NOT NULL, note TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS paper_wallet_scores (
 wallet TEXT PRIMARY KEY, closed_trades INTEGER NOT NULL DEFAULT 0,
 win_rate REAL, profit_factor REAL, net_pnl_usd REAL, max_drawdown_usd REAL,
 score REAL, eligible INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Each wallet/theory pair owns an independent virtual account and position book.
CREATE TABLE IF NOT EXISTS paper_strategy_accounts (
 source_wallet TEXT NOT NULL, strategy_id TEXT NOT NULL,
 starting_cash_usd REAL NOT NULL, cash_usd REAL NOT NULL,
 realized_pnl_usd REAL NOT NULL DEFAULT 0, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(source_wallet,strategy_id)
);
CREATE TABLE IF NOT EXISTS paper_strategy_positions (
 source_wallet TEXT NOT NULL, strategy_id TEXT NOT NULL, mint TEXT NOT NULL,
 token_amount REAL NOT NULL, cost_basis_usd REAL NOT NULL,
 opened_at INTEGER NOT NULL, source_entry_signature TEXT NOT NULL,
 updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(source_wallet,strategy_id,mint)
);
CREATE TABLE IF NOT EXISTS paper_strategy_orders (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 source_wallet TEXT NOT NULL, strategy_id TEXT NOT NULL,
 source_signature TEXT NOT NULL, mint TEXT NOT NULL,
 side TEXT NOT NULL CHECK(side IN ('BUY','SELL')),
 token_amount REAL NOT NULL, notional_usd REAL NOT NULL,
 fill_price_usd REAL NOT NULL, fees_usd REAL NOT NULL DEFAULT 0,
 slippage_bps REAL NOT NULL DEFAULT 0, realized_pnl_usd REAL,
 reason TEXT, created_at INTEGER NOT NULL,
 UNIQUE(source_wallet,strategy_id,source_signature,mint,side)
);
CREATE INDEX IF NOT EXISTS idx_paper_strategy_orders_wallet_time
 ON paper_strategy_orders(source_wallet,strategy_id,created_at);
CREATE TABLE IF NOT EXISTS paper_strategy_ledger (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 source_wallet TEXT NOT NULL, strategy_id TEXT NOT NULL,
 order_id INTEGER, entry_type TEXT NOT NULL,
 amount_usd REAL NOT NULL, cash_after_usd REAL NOT NULL,
 note TEXT, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS wallet_exit_profiles (
 wallet TEXT PRIMARY KEY,
 completed_positions INTEGER NOT NULL DEFAULT 0,
 first_sale_samples INTEGER NOT NULL DEFAULT 0,
 median_first_sell_seconds REAL, average_first_sell_seconds REAL,
 median_full_exit_seconds REAL, average_full_exit_seconds REAL,
 average_first_sale_fraction REAL, median_first_sale_fraction REAL,
 average_sell_fraction_remaining REAL, median_sell_fraction_remaining REAL,
 profile_json TEXT NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS paper_strategy_marks (
 mint TEXT PRIMARY KEY, price_usd REAL NOT NULL,
 source TEXT NOT NULL, block_id INTEGER, observed_at INTEGER NOT NULL
);

-- Versioned parallel-lab snapshots. Only READY runs become the active visible snapshot.
CREATE TABLE IF NOT EXISTS parallel_paper_runs (
 run_id TEXT PRIMARY KEY, status TEXT NOT NULL CHECK(status IN ('BUILDING','READY','FAILED')),
 event_count INTEGER NOT NULL DEFAULT 0, account_count INTEGER NOT NULL DEFAULT 0,
 order_count INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL,
 completed_at INTEGER, error TEXT
);
CREATE TABLE IF NOT EXISTS parallel_paper_active_run (
 id INTEGER PRIMARY KEY CHECK(id=1), run_id TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS parallel_paper_accounts (
 run_id TEXT NOT NULL, source_wallet TEXT NOT NULL, strategy_id TEXT NOT NULL,
 starting_cash_usd REAL NOT NULL, cash_usd REAL NOT NULL,
 realized_pnl_usd REAL NOT NULL, unrealized_pnl_usd REAL NOT NULL,
 closed_trades INTEGER NOT NULL, win_rate REAL, profit_factor REAL,
 PRIMARY KEY(run_id,source_wallet,strategy_id)
);
CREATE TABLE IF NOT EXISTS parallel_paper_positions (
 run_id TEXT NOT NULL, source_wallet TEXT NOT NULL, strategy_id TEXT NOT NULL,
 mint TEXT NOT NULL, token_amount REAL NOT NULL, cost_basis_usd REAL NOT NULL,
 unrealized_pnl_usd REAL, source_entry_signature TEXT, opened_at INTEGER,
 PRIMARY KEY(run_id,source_wallet,strategy_id,mint)
);
CREATE TABLE IF NOT EXISTS parallel_paper_orders (
 run_id TEXT NOT NULL, source_wallet TEXT NOT NULL, strategy_id TEXT NOT NULL,
 order_key TEXT NOT NULL, source_signature TEXT NOT NULL, mint TEXT NOT NULL,
 side TEXT NOT NULL CHECK(side IN ('BUY','SELL')), token_amount REAL NOT NULL,
 notional_usd REAL NOT NULL, fill_price_usd REAL NOT NULL,
 fees_usd REAL NOT NULL, realized_pnl_usd REAL, reason TEXT,
 created_at INTEGER NOT NULL,
 PRIMARY KEY(run_id,source_wallet,strategy_id,order_key)
);
CREATE INDEX IF NOT EXISTS idx_parallel_paper_orders_run_time
 ON parallel_paper_orders(run_id,created_at);

CREATE TABLE IF NOT EXISTS parallel_paper_events (
 event_key TEXT PRIMARY KEY, wallet TEXT NOT NULL, mint TEXT NOT NULL,
 event_type TEXT NOT NULL CHECK(event_type IN ('BUY','SELL','MARK')),
 time_seconds INTEGER NOT NULL, slot INTEGER NOT NULL DEFAULT 0,
 source_signature TEXT, raw_json TEXT NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_parallel_paper_events_time
 ON parallel_paper_events(time_seconds,slot);
