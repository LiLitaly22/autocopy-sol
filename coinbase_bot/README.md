# Coinbase multi-pair paper bot

This isolated bot lives on branch `coinbase-sol-paper-bot`, under `coinbase_bot/`. The existing Solana app and the main branch are unchanged.

## User settings preserved
- SOL-USD primary; ETH-USD secondary; XRP-USD additional.
- $1,000 simulated starting cash.
- $3 per paper entry.
- $100 maximum total open exposure across all three pairs.
- Market scan every 15 seconds; signals evaluated once per completed 1-minute candle.
- Fee-aware simulated accounting; default estimated fee is 0.60% per side and must be calibrated to the user's Coinbase fee tier.
- Automatic paper trades and SQLite trade/P&L ledger.
- Emergency stop can be implemented as a service environment variable in a later safety pass; this build remains paper-only regardless.
- Live trading is hard-disabled; no authenticated Coinbase endpoints or order-submission code exists.

## Experimental spot strategy
EMA 9/21 crossover with RSI confirmation (45–70), 1.5% protective stop and 2.5% take-profit. This is a newly selected paper-test baseline, not a previously validated Coinbase strategy and not a profitability claim.

## Render
Root directory: `coinbase_bot`
Build: `pip install -r requirements.txt`
Start: `uvicorn app:app --host 0.0.0.0 --port $PORT`
Health: `/health`
Status: `/status`

The SQLite ledger uses the service filesystem. Render Free services sleep after 15 minutes without inbound traffic and lose local file changes when they sleep, restart, or redeploy. A continuous bot with durable paper history needs paid always-on compute and persistent storage. No paid resources have been created.
