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
