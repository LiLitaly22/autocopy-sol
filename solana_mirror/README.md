# Solana Smart Money Mirror — research and paper-first

Branch: `solana-smart-money-mirror`. Isolated from Coinbase Spot and PolyMaker.

## What it studies
- Historical and live decoded swaps for four configured public wallets.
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
- Four full, validated base58 public keys are required. Do not substitute the user's own wallet.
- Helius API key, deployed Cloudflare Worker and a separate D1 database are required for live observation.
- Current branch still needs a deployed historical backfill worker, stream subscription, additional protocol-aware swap decoding, historical USD price enrichment, Jupiter quote adapter and paper execution before it can be called ready.
- Existing abbreviated identifiers in old chat are insufficient. Previously suggested full addresses must be validated against the abbreviations and Solana public-key encoding before use.

## Safety
Paper-only. No wallet secret, seed phrase, signing key, or live order endpoint. No strategy should be promoted based on reported wallet win rate alone.


## Wallet relationship and token-flow research
The `src/flow-graph.js` module builds an evidence graph from parsed native/token transfers and swap events:
- directed wallet-to-wallet transfer edges with counts, mints and USD amounts where supplied;
- observed incoming funders and outgoing recipients;
- shared-funder candidate links between watched wallets;
- same-wallet quote-asset rotation candidates (for example, sell TOKEN A into USDC, then buy TOKEN B within a configurable research window).

Interpretation rules:
- Do not infer a real-world person's identity from public wallet activity.
- Shared funders, common timing, common DEX routes or repeated counterparties are weak-to-moderate clustering signals only. Exchanges, custodians, relayers, market makers and payment flows can create false links.
- A token rotation is not proof that the proceeds from one sale funded the next purchase; SOL/USDC are fungible. Label these as candidate flows, with transaction signatures and timestamps for manual review.
- Follow transfer trails only across public on-chain addresses and publicly labeled services; do not deanonymize people or claim beneficial ownership without independent evidence.
- Require multi-signal confidence, e.g. repeated direct funding, repeated synchronized trades, same token/amount patterns, and no known exchange/custody intermediary, before marking wallets as likely coordinated. Preserve contrary evidence.

## Data provenance
Every graph edge and rotation should retain source signatures, slot/time, mint, amount, parser/source, and confidence. Never collapse transfers, swaps, liquidity actions, fees, rent, wrapped-SOL operations or internal token-account movements into a single generic "money flow".

## Historical backfill endpoint (implemented; deployment still required)
The Worker now exposes (historical backfill is read-only and requires deployed D1 bindings/secrets):
- `POST /admin/backfill` — authenticated, read-only Helius history backfill. Processes at most 3 pages per wallet per request (up to 1,000 full transactions/page), stores raw transactions and reconstructed swap balance-delta events in D1 using batched writes, and persists pagination cursors so subsequent requests resume.
- `GET /research/backfill-status` — reports each wallet's cursor, completion flag, page count and stored transaction count.

Required Worker bindings/secrets:
- D1 binding: `DB`
- `HELIUS_API_KEY`
- `TRACKED_WALLETS`: exactly four comma-separated, validated base58 public keys
- `ADMIN_SECRET`: independent secret for admin backfill
- `WEBHOOK_SECRET`: bearer token for Helius webhook authentication

Run backfill by POSTing `{"maxPages":3}` to `/admin/backfill` with `Authorization: Bearer <ADMIN_SECRET>`. Repeat until each wallet reports `completed: 1`. The endpoint never signs or submits trades. Raw transactions are preserved for later parsing and audit.

Historical retrieval first uses Helius `getTransactionsForAddress` in signatures mode with `sortOrder: "asc"`, `status: "succeeded"`, and `tokenAccounts: "balanceChanged"` so associated-token-account activity is included. It then retrieves each full transaction with `getTransaction` in bounded batches of eight. The cursor advances only after all signatures in the page have been retrieved and stored; duplicate inserts are ignored. It follows the returned pagination token and never treats a short page as end-of-history. This two-step approach follows Helius documentation because the token-account filter is documented for signatures mode, while full transaction metadata is retrieved separately.


## Confirmed research target manifest
The three full public addresses are recorded in `tracked-wallets.json`. Their strings match the earlier abbreviated identifiers and each has a public explorer/research page. Configure `TRACKED_WALLETS` from these exact manifest values, in the same order. The user's separately identified DD wallet is excluded.

Third-party wallet research pages currently describe all three as highly active Pump.fun sniper/bot-style wallets. Treat those labels and their displayed SOL/profit totals as third-party estimates, not independently audited performance. The backfill and our own realized-PnL reconstruction must verify the claims before strategy conclusions are made.


## Fourth research target added
- Label: `Pump.fun callout target #2 (user-provided)`
- Address: `8k1sAmVUjzaZkxqexeYkCPphjcQobYugQeGmCyvKtHNG`
- Public profile: https://pump.fun/profile/8k1sAmVUjzaZkxqexeYkCPphjcQobYugQeGmCyvKtHNG
- This target is included in the same historical backfill, webhook observation, wallet-flow graph and paper-research cohort as the original three.
- Public third-party sources disagree about what its ranking represents: one callout-reward analysis places it first by measured USDC rewards for its stated period, while current wallet analytics show materially negative recent realized P&L. Do not interpret callout/reward ranking as trading win rate or profitable copy-trading evidence. Recalculate the wallet's own results from full transaction history before assigning strategy weight.
