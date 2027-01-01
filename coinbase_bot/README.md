# Coinbase SOL-USD Paper Bot

This directory is an isolated paper-trading service on the `coinbase-sol-paper-bot` branch. It does not modify the existing Solana bot files.

## Safety
- Paper trading only. No Coinbase API keys are read or required.
- No authenticated endpoints and no order-submission code.
- Live trading is hard-disabled in this build.

## Defaults
- Pair: SOL-USD
- Starting simulated cash: $1,000
- Maximum position notional: $100
- Market polling: every 15 seconds
- Candle interval: 1 minute
- Estimated taker fee: 0.60% per side (configurable; replace with your actual Coinbase fee tier)

## Strategy baseline
A long-only EMA 9/21 crossover with RSI confirmation. Entries require EMA 9 crossing above EMA 21 with RSI in the configured range. Exits use the reverse crossover, a protective stop, or a take-profit. These are test parameters, not a claim of profitability.

## Deploy
Render root directory: `coinbase_bot`
Build: `pip install -r requirements.txt`
Start: `uvicorn app:app --host 0.0.0.0 --port $PORT`
Health: `/health`
Status: `/status`

The SQLite ledger is on the service filesystem. Render's free web service can sleep when idle, and its filesystem is not a durable database; use an always-on worker and persistent database before relying on continuous monitoring or long-term performance records.
