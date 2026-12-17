# AutoCopy SOL — first MVP

This is an installable, iPhone-friendly **paper-trading prototype**.

## Run it
- Open `index.html` in a browser to try the interface.
- To install it as an iPhone home-screen app, host the folder on an HTTPS static host, open its URL in Safari, tap Share → Add to Home Screen.
- The app stores its settings and paper activity in browser local storage on that device.

## Current capabilities
- Local public-wallet watchlist (addresses are saved, but not monitored live)
- Adjustable simulated trade size, daily cap, max positions, and slippage setting
- Simulated buy and break-even close
- Paper balance and activity history

## Not implemented
- No live Pump.fun monitoring
- No live buy/sell execution
- No wallet connection or private-key handling
- No real token prices, fills, profit calculations, or guarantees

Never enter a seed phrase or private key. Live execution requires a separately designed backend, a reliable transaction/data provider, security review, and transaction fees. Public RPC endpoints may be rate-limited; do not assume continuous free service.
