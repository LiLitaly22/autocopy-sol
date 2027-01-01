# Solana Smart Money Mirror — research and paper-first

Branch: `solana-smart-money-mirror`. Isolated from Coinbase Spot and PolyMaker.

## What it studies
- Historical and live decoded swaps for exactly three configured public wallets.
- Per-wallet trade frequency, token selection, DEX preference, entry/exit cadence and position changes.
- Closed-lot realized P&L only when both cost and proceeds are known; open inventory is reported separately.
- Bot-likelihood indicators are descriptive heuristics, never proof that a wallet uses a bot.

## Data plan
1. Backfill each full address with Helius `getTransactionsForAddress`, `transactionDetails: "full"`, `tokenAccounts: "balanceChanged"`, oldest-first and paginated until `paginationToken` is null.
2. Store raw transaction and token-balance deltas; decode swap instructions and inner instructions.
3. Reconcile token amounts and quote-side SOL/USDC deltas per wallet, excluding fees, rent, transfers, LP actions and internal account movements from swap P&L.
4. Subscribe to Helius Parsed Streams for ongoing account-filtered events and periodically reconcile with historical RPC.
5. Deduplicate by signature + wallet + mint + side.

## Sellability gates
Use Jupiter Token API metadata and risk indicators, current liquidity/market data, then request a fresh Jupiter quote for the exact amount to sell into SOL or USDC. Check route, output amount, price impact and quote age; simulate the actual candidate transaction where available. Reject if any required gate fails. A quote/simulation is not a guarantee; recheck immediately before execution.

## Study metrics
- Realized P&L by closed lots after fees; mark-to-market P&L separately.
- Win rate, average win/loss, profit factor, drawdown, expectancy and holding-time distribution.
- Entry latency from token/pool creation where reliable, buy scaling, partial exits, time-to-first-sell, DEX/program mix, and repeated sizing.
- Compare wallets separately and as a consensus signal; do not treat three wallets as independent if they fund or copy one another.

## Current setup requirements
- Three full, validated base58 public keys are required. Do not substitute the user's own wallet.
- Helius API key, deployed Cloudflare Worker and a separate D1 database are required for live observation.
- Current branch still needs full historical backfill worker, stream subscription, protocol-aware balance-delta parser, Jupiter quote adapter and paper execution before it can be called ready.
- Existing abbreviated identifiers in old chat are insufficient. Previously suggested full addresses must be validated against the abbreviations and Solana public-key encoding before use.

## Safety
Paper-only. No wallet secret, seed phrase, signing key, or live order endpoint. No strategy should be promoted based on reported wallet win rate alone.
