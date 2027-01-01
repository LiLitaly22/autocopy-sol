# Solana Smart Money Mirror (paper-first)

Separate branch: `solana-smart-money-mirror`. This work does not touch the Coinbase paper bot branch or PolyMaker.

## Purpose
Monitor exactly three public Solana wallets, decode swap activity, build a trade history and create paper-only mirror signals. No private keys, wallet signing, or live orders.

## Important setup status
The earlier chat only retained abbreviated wallet strings (`Fvg7nex…sB6e`, `CekgnQ…m3qN`, `Bwdh18…uNc`). Those are not valid complete watch addresses. Your own wallet is `DDaQQV6uaNRApN2F3nJbcJcXYPyoP27jNEpnRJZbGd7F` and is NOT one of the three watched wallets. Do not substitute it.

## Cloudflare Worker setup
1. Create a separate D1 database named `solana-smart-money-ledger`.
2. Run `schema.sql` in its D1 console.
3. Configure a Worker with `wrangler.toml` and bind D1 as `DB`.
4. Set secrets `WEBHOOK_SECRET` and `TRACKED_WALLETS` (exactly three comma-separated full public addresses).
5. Configure Helius parsed transaction webhooks to POST to `/webhook/helius`, with header `x-webhook-secret`.
6. Check `/health` and `/status`.

## Current implementation limits
This initial ingestion scaffold stores Helius token transfer events and emits paper-only signals. It does not yet reconstruct wallet-level swap deltas reliably for every router/pool, compute realized wallet P&L, or execute even simulated fills. Before enabling paper mirroring, implement protocol-aware swap parsing, token balance-delta attribution, quote conversion, and reconciliation against address history. Unknown/ambiguous transactions must be retained for review, not guessed.

## Data source
Use Helius Parsed Events for backfill and a webhook or Parsed Streams/LaserStream feed for live monitoring. See https://helius.mintlify.app/docs/parsed-events and https://helius.mintlify.app/docs/parsed-streams.

## Safety
Paper-only. Never add seed phrases/private keys. No live trading endpoint exists.
