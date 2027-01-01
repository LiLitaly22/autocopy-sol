const PAIRS = ["SOL-USD", "ETH-USD", "XRP-USD"];
const TRADE_USD = 3;
const MAX_EXPOSURE_USD = 100;
const FEE_RATE = 0.006; // estimate only; calibrate to actual Coinbase fee tier
const STOP_LOSS = 0.015;
const TAKE_PROFIT = 0.025;

function ema(values, period) {
  const alpha = 2 / (period + 1);
  const out = [values[0]];
  for (const value of values.slice(1)) out.push(alpha * value + (1 - alpha) * out[out.length - 1]);
  return out;
}
function rsi(values, period = 14) {
  const changes = values.slice(1).map((v, i) => v - values[i]);
  const recent = changes.slice(-period);
  const gain = recent.reduce((s, x) => s + Math.max(x, 0), 0) / period;
  const loss = recent.reduce((s, x) => s + Math.max(-x, 0), 0) / period;
  return loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
}
async function marketData(pair) {
  const base = `https://api.exchange.coinbase.com/products/${pair}`;
  const headers = { "User-Agent": "coinbase-paper-worker/1.0" };
  const [candleRes, tickerRes] = await Promise.all([
    fetch(`${base}/candles?granularity=60`, { headers }),
    fetch(`${base}/ticker`, { headers })
  ]);
  if (!candleRes.ok || !tickerRes.ok) throw new Error(`Coinbase market data error for ${pair}: ${candleRes.status}/${tickerRes.status}`);
  const raw = await candleRes.json();
  const ticker = await tickerRes.json();
  return { candles: raw.reverse(), bid: Number(ticker.bid), ask: Number(ticker.ask), last: Number(ticker.price) };
}
async function evaluatePair(env, pair) {
  const { candles, bid, ask, last } = await marketData(pair);
  if (candles.length < 30) return;
  const closed = candles.slice(0, -1); // exclude currently forming 1m candle
  const candleTime = Number(closed[closed.length - 1][0]);
  const db = env.DB;
  const p = await db.prepare("SELECT * FROM positions WHERE product=?").bind(pair).first();
  if (!p || candleTime <= p.last_candle) return;
  const closes = closed.map(c => Number(c[4]));
  const fast = ema(closes, 9);
  const slow = ema(closes, 21);
  const strength = rsi(closes);
  const crossUp = fast.at(-2) <= slow.at(-2) && fast.at(-1) > slow.at(-1);
  const crossDown = fast.at(-2) >= slow.at(-2) && fast.at(-1) < slow.at(-1);
  const wallet = await db.prepare("SELECT cash FROM wallet WHERE id=1").first();
  let cash = Number(wallet.cash), qty = Number(p.qty), entry = Number(p.entry), cost = Number(p.cost);
  let action = "HOLD", reason = "No confirmed entry or exit signal";
  if (qty <= 0 && crossUp && strength >= 45 && strength <= 70) {
    const exp = await db.prepare("SELECT COALESCE(SUM(qty * entry),0) AS total FROM positions").first();
    const availableExposure = Math.max(0, MAX_EXPOSURE_USD - Number(exp.total));
    const spend = Math.min(TRADE_USD, cash / (1 + FEE_RATE), availableExposure);
    if (spend >= 1) {
      const fee = spend * FEE_RATE;
      qty = spend / ask; cash -= spend + fee; entry = ask; cost = spend + fee;
      await db.prepare("INSERT INTO trades(product,side,price,qty,notional,fee,pnl,reason,candle_time) VALUES(?,?,?,?,?,?,?,?,?)")
        .bind(pair, "BUY", ask, qty, spend, fee, null, "EMA9 crossed above EMA21; RSI confirmation", candleTime).run();
      action = "PAPER_BUY"; reason = "Bullish EMA crossover with RSI confirmation";
    }
  } else if (qty > 0) {
    const move = (bid - entry) / entry;
    if (crossDown || move <= -STOP_LOSS || move >= TAKE_PROFIT) {
      reason = crossDown ? "Bearish EMA crossover" : move <= -STOP_LOSS ? "Protective stop loss" : "Take profit";
      const proceeds = qty * bid, fee = proceeds * FEE_RATE, pnl = proceeds - fee - cost;
      cash += proceeds - fee;
      await db.prepare("INSERT INTO trades(product,side,price,qty,notional,fee,pnl,reason,candle_time) VALUES(?,?,?,?,?,?,?,?,?)")
        .bind(pair, "SELL", bid, qty, proceeds, fee, pnl, reason, candleTime).run();
      qty = 0; entry = 0; cost = 0; action = "PAPER_SELL";
    } else reason = "Position open; exit conditions not met";
  }
  await db.batch([
    db.prepare("UPDATE wallet SET cash=?,updated_at=CURRENT_TIMESTAMP WHERE id=1").bind(cash),
    db.prepare("UPDATE positions SET qty=?,entry=?,cost=?,last_candle=?,updated_at=CURRENT_TIMESTAMP WHERE product=?")
      .bind(qty, entry, cost, candleTime, pair),
    db.prepare("INSERT INTO runs(product,candle_time,action,reason,bid,ask,last_price,rsi14,ema9,ema21) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .bind(pair, candleTime, action, reason, bid, ask, last, strength, fast.at(-1), slow.at(-1))
  ]);
  console.log(JSON.stringify({ pair, action, reason, bid, ask, rsi14: strength, cash, paper_only: true }));
}
export default {
  async scheduled(_event, env, ctx) {
    // Process pairs sequentially so their shared cash and exposure limits cannot race.
    for (const pair of PAIRS) {
      try {
        await evaluatePair(env, pair);
      } catch (err) {
        console.error(`Pair ${pair} failed`, err);
      }
    }
  },
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") return Response.json({ ok: true, pairs: PAIRS, paper_only: true, live_trading_enabled: false });
    if (url.pathname === "/status") {
      const wallet = await env.DB.prepare("SELECT cash,updated_at FROM wallet WHERE id=1").first();
      const positions = await env.DB.prepare("SELECT * FROM positions ORDER BY product").all();
      const totals = await env.DB.prepare("SELECT COUNT(*) AS trade_count, COALESCE(SUM(CASE WHEN side='SELL' THEN pnl ELSE 0 END),0) AS realized_net_pnl FROM trades").first();
      const trades = await env.DB.prepare("SELECT * FROM trades ORDER BY id DESC LIMIT 50").all();
      const exposure = positions.results.reduce((sum, p) => sum + Number(p.qty) * Number(p.entry), 0);
      return Response.json({ pairs: PAIRS, paper_only: true, live_trading_enabled: false, schedule: "every 1 minute", starting_cash: 1000, cash: Number(wallet.cash), trade_size_usd: TRADE_USD, max_open_exposure_usd: MAX_EXPOSURE_USD, current_open_exposure_usd: exposure, estimated_fee_rate_per_side: FEE_RATE, ...totals, positions: positions.results, latest_trades: trades.results });
    }
    return new Response("Not found", { status: 404 });
  }
};
