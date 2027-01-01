# Coinbase Paper Bot — Cloudflare Workers

This is a Cloudflare Workers adaptation of the isolated Coinbase paper bot. It does not alter the existing Solana app or main branch.

## Settings
- SOL-USD, ETH-USD, XRP-USD
- $1,000 simulated wallet
- $3 paper entry per signal
- $100 maximum aggregate open exposure
- One scheduled scan per minute (Cloudflare Free Cron minimum practical cadence)
- EMA 9/21 crossover + RSI 45–70 confirmation
- 1.5% stop loss; 2.5% take profit
- Estimated fee 0.60% per side; set to actual Coinbase fee tier before interpreting results
- D1 ledger for positions, trades and scan records
- Live trading hard-disabled; this Worker contains no authenticated Coinbase endpoints or order placement

## Cloudflare setup
1. Create a D1 database named `coinbase-paper-ledger` in Workers & Pages > D1 SQL Database.
2. Open its Console and execute all SQL in `schema.sql`.
3. Copy the D1 database ID into `wrangler.toml`, replacing the placeholder.
4. In Workers & Pages, create a Worker from GitHub and connect branch `coinbase-sol-paper-bot`, root directory `cloudflare_worker`.
5. Ensure the GitHub build/deploy uses Wrangler and the Worker name is `coinbase-paper-bot`.
6. Deploy. Check `/health` and `/status`; verify the Cron Trigger shows every minute.
7. Keep Workers Free. Do not add a payment method or upgrade for this paper-only test.

## Free-tier caveats
Workers Free currently has 100,000 requests/day, 10 ms CPU per invocation and up to 5 Cron Triggers/account. D1 Free limits apply separately. The minute trigger scans three products; if it exceeds free CPU or request limits, reduce work or stop and inspect logs rather than upgrading automatically.
