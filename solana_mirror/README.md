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
- Current branch still needs deployment, stream subscription, instruction-level swap reconciliation, historical USD price enrichment, Jupiter quote adapter and paper execution before it can be called ready.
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

Historical retrieval uses Helius `getTransactionsForAddress` directly in `full` mode with `sortOrder: "asc"`, `limit: 1000`, `status: "succeeded"`, and `tokenAccounts: "balanceChanged"`. It stores the returned full transactions and balance-delta candidates in D1 using batched writes, then persists the pagination cursor. It follows `paginationToken` even on short pages and stops only when it is null. Helius full mode includes transaction metadata and associated token-account balance changes, so no separate `getTransaction` calls are needed. Transactions with multiple non-quote token mints are retained as raw history but not assigned a shared quote delta, avoiding duplicate/ambiguous trade attribution.


## Confirmed research target manifest
The four full public research addresses are recorded in `tracked-wallets.json`. Configure `TRACKED_WALLETS` from these exact manifest values, in the same order. The user's separately identified DD wallet is excluded.

Third-party wallet research pages currently describe all three as highly active Pump.fun sniper/bot-style wallets. Treat those labels and their displayed SOL/profit totals as third-party estimates, not independently audited performance. The backfill and our own realized-PnL reconstruction must verify the claims before strategy conclusions are made.


## Fourth research target added
- Label: `Pump.fun callout target #2 (user-provided)`
- Address: `8k1sAmVUjzaZkxqexeYkCPphjcQobYugQeGmCyvKtHNG`
- Public profile: https://pump.fun/profile/8k1sAmVUjzaZkxqexeYkCPphjcQobYugQeGmCyvKtHNG
- This target is included in the same historical backfill, webhook observation, wallet-flow graph and paper-research cohort as the original three.
- Public third-party sources disagree about what its ranking represents: one callout-reward analysis places it first by measured USDC rewards for its stated period, while current wallet analytics show materially negative recent realized P&L. Do not interpret callout/reward ranking as trading win rate or profitable copy-trading evidence. Recalculate the wallet's own results from full transaction history before assigning strategy weight.


## D1 upgrade notes
- Fresh D1 databases: apply `schema.sql`.
- Existing D1 databases created before quote metadata: apply `migrations/0002_add_swap_quote_metadata.sql` exactly once before deploying the updated Worker. This adds `quote_mint` and `fee_lamports` to the existing `observed_swaps` table.
- CI tests both a fresh schema and the legacy-schema migration path.


## Cloudflare deployment
A manual GitHub Actions deployment workflow is provided at `.github/workflows/deploy-solana-mirror.yml`. It deploys only this research Worker and initializes a dedicated D1 database named `solana-smart-money-mirror`; it must never point at the Coinbase paper ledger.

Before running it:
1. In Cloudflare, create a new D1 database named exactly `solana-smart-money-mirror` and copy its database UUID.
2. In the GitHub repository settings, add Actions secrets:
   - `CLOUDFLARE_API_TOKEN` — scoped to the correct Cloudflare account, with Workers Scripts Edit and D1 Edit permissions.
   - `CLOUDFLARE_ACCOUNT_ID` — the Cloudflare account ID.
   - `CF_D1_DATABASE_ID` — UUID of the new Solana-only D1 database.
   - `HELIUS_API_KEY` — Helius mainnet RPC API key.
   - `SOLANA_MIRROR_ADMIN_SECRET` — long random bearer secret for historical backfill.
   - `SOLANA_MIRROR_WEBHOOK_SECRET` — a separate long random bearer secret for webhook authentication.
3. Run the `Deploy Solana Smart Money Mirror` workflow manually from the `solana-smart-money-mirror` branch.

The workflow applies the fresh schema, uploads secrets to the Worker, and deploys it. It does not configure a Helius webhook or submit trades. After deployment, verify `/health`, then use the authenticated `POST /admin/backfill` endpoint in bounded batches. Do not paste API tokens, Helius keys, or bearer secrets into chat or commit them to Git.


## Competitive paper mirror engine
The paper-only engine is implemented in `src/paper-engine.js` with tests in `paper-engine.test.js`.
- Starts with a virtual $1,000 cash balance; default paper entry is $10, max position $50 and max 10 open positions.
- Ranks wallets using at least five closed trades in the rolling 24-hour window, net P&L, win rate, profit factor and drawdown. A wallet must have positive net P&L and profit factor above 1 to qualify.
- Keeps the current leader unless a challenger clears a switching margin, reducing noisy leader changes.
- Mirrors source sells by the fraction of the source wallet's position sold, not by blindly copying token units.
- Rejects events unless instruction-reconciled, fresh (30 seconds by default), and backed by a current executable quote with a route and price impact no greater than 2%.
- Uses a fixed virtual stake; it never reads wallet private keys or signs/submits transactions.

The paper ledger is isolated in `paper-schema.sql` and must be applied to the dedicated Solana D1 database after deployment. CI validates that schema independently from the Coinbase paper ledger.

**Important readiness boundary:** this commit adds and tests the decision/sizing engine and paper ledger schema. It does not yet connect a verified on-chain swap decoder to the engine or create paper fills from the current provisional balance-delta candidates. No real paper trades are counted until that instruction-level reconciliation and Jupiter executable-quote adapter are connected and the Worker is deployed. Do not treat the current wallet rank labels or raw wallet transfers as confirmed trades.


## Future live-trading track (not enabled)
A fail-closed eligibility policy is implemented in `src/live-gate.js`, with tests in `live-gate.test.js`. It is deliberately not an execution adapter and never signs or submits transactions.
- Live mode defaults to disabled.
- Requires the exact owner wallet to match a separately configured wallet; watched wallets are signal sources, never signing wallets.
- Requires a finalized, instruction-reconciled source swap and a fresh executable quote for the user's exact order size.
- Enforces configurable per-order cap (default $5), daily loss cap (default $20), open-position cap (default 3), price impact, slippage and signal-age limits.
- Sells are sized by the watched wallet's actual sold fraction, capped at 100%; no guessed token amount.
- Any missing field or failed check rejects the live candidate.

A watched wallet buying a token does **not** prove that another wallet can sell it later. The watched wallet may have entered earlier, used a different route, paid different fees, traded a smaller size, or sold before liquidity changed. Token freeze controls can prevent transfers, and liquidity can be removed. Therefore the system may mirror the watched wallet's decision, but it cannot safely skip checking whether the user's own exact trade has an executable route and acceptable price impact. See Solana and Jupiter risk documentation.

Live signing/submission, secure signer integration, transaction simulation, recovery/reconciliation, and separate explicit user activation remain unimplemented. Do not enable real funds on the basis of the paper engine or this eligibility gate alone.


## Failed-sell evidence research (read-only)
The Worker now has a separate, paginated failed-transaction backfill:
- `POST /admin/backfill-failures` — authenticated Helius history scan using `filters.status: "failed"` and `tokenAccounts: "all"`, with a separate cursor table so it does not interfere with the successful-transaction backfill.
- `GET /research/failed-attempts` — reports per-wallet failed transaction counts and scan completion.

This is only the first evidence-collection layer. A failed transaction is **not automatically a failed sell**: it could be a failed buy, transfer, account setup, or unrelated instruction. Instruction-level decoding must identify the attempted mint and direction before reporting failed sell rates. Successful swap history must also be instruction-reconciled and paired by mint to estimate how often buys are later exited, how long exits take, and which holdings remain open. A token never sold is not proof it was unsellable.

After deployment and D1 migration `migrations/0003_failed_transaction_research.sql`, run the normal successful backfill and failed backfill until both report completion for all four wallets. Do not infer a failure rate from the failed-transaction count alone.

## Low-latency mirroring design
- Helius Enhanced Webhooks deliver after transaction confirmation; persist and acknowledge quickly, deduplicate by signature, then process asynchronously. The current Worker endpoint is an ingestion prototype and does not yet meet the full asynchronous queue/latency target.
- For earlier signals, Helius documents Preconfirmations and preprocessed transaction streaming; these can arrive before final execution and may represent transactions that later fail or are dropped. Treat them as provisional signals only.
- For live orders, use the earliest signal as a preparation trigger (resolve mint, prepare quote, calculate size), then submit only when the source event is confirmed and the user's own transaction is still executable. Do not wait for finality if the platform's confirmed commitment is sufficient for the configured risk policy, but never treat a preconfirmation as a completed buy.
- Mirror the same mint and source sell fraction; do not assume equal token units. Maintain per-wallet source positions separately so a leader switch does not cause a sell from a wallet that did not originate the paper/live position.
- Fast-path safety checks should be minimal and concurrent: mint identity, current quote/route for the user's exact size, slippage/impact cap, sufficient SOL, position and daily-loss limits, and transaction simulation. A watched wallet's past exits are evidence for ranking, not a substitute for the follower's current execution check.


## Historical same-token buy-to-sell study (current focus)
The immediate research question is strictly historical: for each of the four watched wallets, when it buys mint X, does that same wallet later sell mint X?
- `src/buy-sell-history.js` FIFO-matches each wallet's instruction-reconciled successful BUY lots to later SELL amounts for the exact same mint.
- Reports per wallet+mint: buy count, sell count, total bought, total sold, matched amount, remaining open amount, exit coverage, fully-exited flag and median matched holding time.
- Keeps wallets and mints separate; partial sells are matched proportionally against oldest buys first.
- Ignores failed transactions and provisional balance-delta candidates. It does not assume an unsold token was unsellable; it may simply still be held, transferred, or disposed through an unrecognized route.
- This is read-only historical research only. No paper or live orders are generated by this study. No real-time copy execution is being attempted in this phase.

The next data requirement is complete historical successful transactions for all four addresses and instruction-level swap decoding. The current Worker backfill stores raw transactions and provisional balance-delta candidates, but the FIFO study must only receive reconciled swap events. Until Cloudflare D1 and Helius are deployed/configured and backfill is completed, no wallet-specific exit-rate results can honestly be reported.


## Parallel strategy laboratory (expanded; paper-only)
`src/strategy-lab.js` runs independent virtual accounts for twelve competing theories:
1. Immediate source-wallet copy.
2. Exit 5 seconds before the source wallet's historical median holding-time estimate.
3. Exit 10 seconds before that estimate.
4. Exit 20 seconds before that estimate.
5. Exit 30 seconds before that estimate.
6. Exit 10 seconds after the source wallet sells.
7. Exit 20 seconds after the source wallet sells.
8. Exit 30 seconds after the source wallet sells.
9. Wait at least 20 seconds after a source sale, then exit on measured rebound price and buy pressure; force an exit at the configured maximum wait.
10. Require two distinct watched wallets to buy the same mint within a 60-second consensus window and use sell consensus for exits.
11. Follow the currently selected best-performing wallet (the event stream must carry the active leader chosen by the rolling ranker).
12. Exit at the source wallet's median holding time.

Every strategy has its own virtual cash, positions, orders, fees, slippage and realized P&L. Partial exits accumulate into the final position P&L rather than counting only the last partial sale. Events must be instruction-reconciled. Market marks must provide executable-price observations; wallet buy/sell signals alone are not assumed to be fills. The engine is a deterministic replay/simulation module with tests.

**Deployment/readiness boundary:** this laboratory is not yet connected to the Worker webhook, an instruction-level swap decoder, an executable Jupiter quote adapter, a live market-price/pressure feed, or persistent paper-ledger writes. The Cloudflare deploy workflow also requires the dedicated Solana D1 database ID and GitHub Actions secrets. The existing Coinbase D1 database must never be reused. Therefore no continuous paper trading is currently running and no paper fills are being counted yet.

The next implementation steps are:
1. Complete instruction-level decoding and quote/price enrichment for watched-wallet swaps.
2. Connect normalized events and market marks to all twelve isolated strategy accounts.
3. Persist every paper order, fill, fee, open position, and equity snapshot to the Solana-only D1 ledger.
4. Deploy the Worker and verify live ingestion, paper fills, and restart-safe balances.
5. Compare strategies on a rolling basis with sample-size checks and out-of-sample results.

Compare strategies using net realized P&L, unrealized P&L, win rate, profit factor, drawdown, trade count, average/median holding time, exposure time, and open inventory. Require a meaningful sample and out-of-sample period before promoting any strategy. Do not select on win rate alone.

Paper-only remains mandatory. No live order signing or submission is implemented.


## Expanded multi-wallet paper research (January 1, 2027)
The research manifest now contains 13 public wallet candidates:
- Original targets: Fvg7nex, CekgnQ, Bwdh18 and the user-provided Pump.fun callout wallet.
- Additional candidates: FcSCwP, rYFDrf, 4MDkF, 4AEtA7, DSMrc, D2t7, 24at, 9hQ3 and 6ycd.
- The separately identified user-owned DD-prefixed wallet remains excluded from the public research cohort.

These are research candidates, not endorsements. Current tracker snapshots differ significantly by sample size and activity; rank by fresh rolling net results before selecting a leader.

### Learned wallet exit profiles
`src/parsed-swap.js` normalizes Helius Parsed Events only when:
- parser status and transaction status are OK;
- the transaction-level summary is a swap;
- a recognized swap instruction is present;
- the watched wallet is the actual owner receiving the bought token or sending the sold token;
- the route has exactly one quote side (SOL/WSOL, USDC or USDT) and one traded token.

The parser derives each source wallet's sold fraction only when its pre-sale token balance is known. SOL-quoted historical swaps retain their quote price but do not invent a historical USD price.

`src/wallet-exit-profile.js` builds each wallet's profile from reconciled swaps:
- median and average seconds to first sale;
- median and average seconds to full exit;
- average/median percentage sold on the first sale;
- average/median fraction sold on each partial-sale event;
- completed-position sample counts.

Only completed positions contribute to full-exit timing. Unverified balance-delta candidates and non-swap transfers are excluded.

### Parallel theory laboratory
`src/parallel-paper-lab.js` creates separate virtual accounts for every watched wallet and runs 12 wallet-specific theories simultaneously:
1. Mirror the source wallet's partial sells.
2. Exit 5 seconds before its median first sale.
3. Exit 10 seconds before its median first sale.
4. Exit 20 seconds before its median first sale.
5. Exit 30 seconds before its median first sale.
6. Exit at its median first-sale time.
7. Sell its historical average first-sale percentage at that time, then exit the remainder at median full-exit time.
8. Exit at median full-exit time.
9. Exit 10 seconds after each source sale.
10. Exit 20 seconds after each source sale.
11. Exit 30 seconds after each source sale.
12. Wait for a measured rebound after the source sale, with a maximum wait.

Two additional global accounts test two-wallet same-mint consensus and the currently selected best-performing wallet. With 13 watched wallets, this is 158 independent paper accounts (13 × 12 + 2). All accounts have isolated virtual cash, positions, and order histories. The user-owned DD wallet is not included.

### Wallet enrollment and Helius setup
After deployment:
- `GET /research/wallets` lists the current research cohort.
- `POST /admin/wallets` adds or disables a public address (Bearer `ADMIN_SECRET` required).
- `POST /admin/sync-helius-webhook` creates or updates the Helius SWAP webhook for all enabled addresses.
- `POST /admin/parsed-backfill` runs bounded Parsed Events history pages (1–5 pages per request) in chronological order, reconstructs source wallet balances, stores instruction-reconciled swaps and rebuilds exit profiles.

- Live webhook deliveries are first queued by wallet/signature and acknowledged; the Worker then uses `ctx.waitUntil` to parse up to 100 signatures through Parsed Events. `POST /admin/process-pending` is the authenticated manual retry/processing endpoint. Pending events are deduplicated by wallet+signature before source balances and exit profiles are updated.
- `GET /research/parsed-backfill-status` and `GET /research/exit-profiles` report progress and learned behavior.

Helius Parsed Events is the current successor to its legacy Enhanced Transactions API. Parsed Events exposes decoded instructions and wallet-owned token transfers; its documented price is 10 credits per request. Parsed Streams is the preferred low-latency stream for new real-time integrations. Do not use provisional preconfirmations as completed source swaps.

### Current readiness boundary
The new wallet cohort, dynamic wallet enrollment, Helius webhook sync endpoint, Parsed Events history parser, exit-profile learner, D1 tables, and parallel theory engine are committed and CI-tested. **The Worker has not been deployed from this branch, Helius has not been connected to the new Worker endpoint, Parsed Events history has not been backfilled, and the parallel lab is not yet writing persistent paper fills. No paper trades are currently running.**

The remaining integration is to:
1. Deploy the Solana-only Worker and D1 using the repository's dedicated Cloudflare secrets.
2. Seed the 13-wallet manifest and sync the Helius webhook.
3. Run Parsed Events backfill until all 13 addresses complete; inspect the learned exit profiles.
4. Connect fresh executable market marks/quotes and the parallel lab to persistent D1 strategy accounts.
5. Verify paper orders, fills, fees, open positions, cash, and P&L survive Worker restarts.

Jupiter Price API V3 is a reference-price feed, not a guaranteed execution price. For each paper entry/exit, use a fresh amount-specific Jupiter Swap quote where available and apply fees, price impact and slippage. Do not claim a paper fill where there is no executable route or current mark. No live order signing or submission is enabled.


## January 1, 2027 parallel-paper integration work
- The 13-wallet cohort creates 158 independent accounts: 12 wallet-specific theories per wallet plus two global strategies.
- Reconciled source events now have a tested adapter into the lab's required BUY/SELL/MARK event format. The lab now records source signatures on simulated orders and chooses its global leader from wallets with at least five profitable closed mirror-paper trades.
- Added an exact-amount Jupiter Swap V2 /order quote adapter. BUY quotes use a fixed USDC paper stake; SELL quotes use the specified token amount. It rejects missing routes, missing/over-limit price impact, invalid amounts, and stale responses. Quotes are read-only: no transaction is assembled, signed, or submitted.
- Deployment now requires the GitHub Actions secret JUPITER_API_KEY, uploaded to the Solana Worker as JUPITER_API_KEY. Create a key in the Jupiter Developer Portal; never paste it into chat or commit it.
- STILL NOT RUNNING PAPER TRADES: the new quote adapter and lab event adapter are tested modules, but they are not yet connected to a persistent event-ingestion/replay endpoint. The 158 strategy ledgers are schema-only until that integration is completed and the Worker is deployed. Do not report simulated profits as live paper results before D1 contains quote-backed orders.


## Current status after persistent paper-lab wiring
The latest branch now connects the live observation path end-to-end in code:
1. Helius webhook notifications are queued by wallet/signature and parsed through Parsed Events.
2. Successful swaps are reconciled against the watched wallet's owned token transfers and reconstructed source position.
3. A fresh, exact-size Jupiter Swap V2 quote is requested for the paper-side BUY or source-size SELL. Missing routes or quotes above the 2% impact guard are rejected.
4. Each accepted source signal and its quote mark are stored in `parallel_paper_events`.
5. The full event history is replayed into all 158 isolated accounts and saved as a versioned D1 snapshot. Only a completed READY snapshot becomes active; failed builds do not replace the previous active run.
6. The global leader theory follows the wallet with the strongest positive mirror-paper result after at least five completed positions.

New endpoints:
- `GET /research/paper-lab-status` — active run, event count, account/order counts and aggregate P&L.
- `GET /research/paper-lab-accounts` — all 158 account balances and realized/unrealized P&L.
- `POST /admin/rebuild-paper-lab` — authenticated replay from stored quote-backed events.
- Helius webhook processing now automatically attempts a small pending batch when both Helius and Jupiter keys are configured. `POST /admin/process-pending` remains the manual retry route.

The quote-backed ingestion and persistence path is now connected in code and covered by CI's 87 passing tests. **No real paper trades are running yet:** the Worker has not been deployed, the Solana D1 database has not been verified as provisioned, the Helius webhook has not been registered against the deployed Worker, and no live source events have yet produced quote-backed D1 orders. Deployment requires the Cloudflare account/token, dedicated Solana D1 UUID, Helius API key, Jupiter API key, and the two separate admin/webhook secrets described above. After deployment, verify the 13-wallet cohort, backfill wallet history to learn exit profiles, sync the Helius webhook, then confirm the first paper run reports 158 accounts and nonzero quote-backed orders.

Paper orders are simulations using fresh Jupiter quotes with configured 1% fee and 1% slippage assumptions. They are not guaranteed fills. The quote is read-only and no transaction is signed or submitted. Strategy exits that depend on elapsed time are evaluated on the next recorded quote mark; this implementation does not yet provide a sub-minute independent price-polling clock.
