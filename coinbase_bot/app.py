import asyncio, os, sqlite3, logging
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
import httpx
from fastapi import FastAPI

logging.basicConfig(level=logging.INFO)
log=logging.getLogger("coinbase-paper")
PAIRS=("SOL-USD","ETH-USD","XRP-USD")
POLL=int(os.getenv("POLL_SECONDS","15"))
START=float(os.getenv("PAPER_STARTING_CASH","1000"))
TRADE_SIZE=float(os.getenv("PAPER_TRADE_USD","3"))
MAX_EXPOSURE=float(os.getenv("MAX_OPEN_EXPOSURE_USD","100"))
FEE=float(os.getenv("ESTIMATED_TAKER_FEE","0.006"))
STOP=float(os.getenv("STOP_LOSS_PCT","0.015"))
TARGET=float(os.getenv("TAKE_PROFIT_PCT","0.025"))
DB=Path(os.getenv("PAPER_DB_PATH","./paper_ledger.sqlite3"))
LIVE_TRADING_ENABLED=False  # hard lock; no authenticated order endpoint exists
PAPER_BOT_ENABLED=os.getenv("PAPER_BOT_ENABLED","true").lower()=="true"

def conn():
 d=sqlite3.connect(DB); d.row_factory=sqlite3.Row; return d

def init():
 DB.parent.mkdir(parents=True,exist_ok=True)
 with conn() as d:
  d.execute("CREATE TABLE IF NOT EXISTS wallet(id INTEGER PRIMARY KEY CHECK(id=1),cash REAL NOT NULL,updated TEXT NOT NULL)")
  d.execute("""CREATE TABLE IF NOT EXISTS positions(
    product TEXT PRIMARY KEY,qty REAL NOT NULL,entry REAL NOT NULL,cost REAL NOT NULL,
    last INTEGER NOT NULL,updated TEXT NOT NULL)""")
  d.execute("""CREATE TABLE IF NOT EXISTS trades(
    id INTEGER PRIMARY KEY AUTOINCREMENT,product TEXT,side TEXT,price REAL,qty REAL,
    notional REAL,fee REAL,pnl REAL,reason TEXT,candle INTEGER,created TEXT)""")
  d.execute("INSERT OR IGNORE INTO wallet VALUES(1,?,?)",(START,datetime.now(timezone.utc).isoformat()))
  for pair in PAIRS:
   d.execute("INSERT OR IGNORE INTO positions VALUES(?,0,0,0,0,?)",(pair,datetime.now(timezone.utc).isoformat()))

def wallet():
 with conn() as d: return dict(d.execute("SELECT * FROM wallet WHERE id=1").fetchone())

def position(pair):
 with conn() as d: return dict(d.execute("SELECT * FROM positions WHERE product=?",(pair,)).fetchone())

def exposure():
 with conn() as d:
  row=d.execute("SELECT COALESCE(SUM(qty*entry),0) value FROM positions").fetchone()
  return float(row["value"])

def save_wallet(cash):
 with conn() as d: d.execute("UPDATE wallet SET cash=?,updated=? WHERE id=1",(cash,datetime.now(timezone.utc).isoformat()))

def save_position(pair,qty,entry,cost,last):
 with conn() as d:
  d.execute("UPDATE positions SET qty=?,entry=?,cost=?,last=?,updated=? WHERE product=?",
    (qty,entry,cost,last,datetime.now(timezone.utc).isoformat(),pair))

def record(pair,side,price,qty,fee,pnl,reason,candle):
 with conn() as d:
  d.execute("""INSERT INTO trades(product,side,price,qty,notional,fee,pnl,reason,candle,created)
   VALUES(?,?,?,?,?,?,?,?,?,?)""",
   (pair,side,price,qty,price*qty,fee,pnl,reason,candle,datetime.now(timezone.utc).isoformat()))

def ema(xs,n):
 a=2/(n+1); out=[xs[0]]
 for x in xs[1:]: out.append(a*x+(1-a)*out[-1])
 return out

def rsi(xs,n=14):
 ds=[xs[i]-xs[i-1] for i in range(1,len(xs))]
 gains=[max(x,0) for x in ds][-n:]; losses=[max(-x,0) for x in ds][-n:]
 ag=sum(gains)/n; al=sum(losses)/n
 return 100 if al==0 else 100-100/(1+ag/al)

async def evaluate(client,pair):
 base="https://api.exchange.coinbase.com/products/"+pair
 headers={"User-Agent":"coinbase-paper-bot/1.0"}
 candles_resp,ticker_resp=await asyncio.gather(
  client.get(base+"/candles",params={"granularity":60},headers=headers),
  client.get(base+"/ticker",headers=headers))
 candles_resp.raise_for_status(); ticker_resp.raise_for_status()
 candles=list(reversed(candles_resp.json()))
 if len(candles)<30:
  log.warning("%s waiting for 30 candles; received %d",pair,len(candles)); return
 closed=candles[:-1]  # never trade from an incomplete minute
 candle=int(closed[-1][0]); p=position(pair)
 if candle<=p["last"]: return
 closes=[float(x[4]) for x in closed]
 fast,slow=ema(closes,9),ema(closes,21); strength=rsi(closes)
 crossed_up=fast[-2]<=slow[-2] and fast[-1]>slow[-1]
 crossed_down=fast[-2]>=slow[-2] and fast[-1]<slow[-1]
 ticker=ticker_resp.json(); bid=float(ticker["bid"]); ask=float(ticker["ask"])
 w=wallet(); cash=float(w["cash"]); qty=float(p["qty"])
 entry=float(p["entry"]); cost=float(p["cost"])
 action,reason="HOLD","No confirmed entry or exit signal"
 if qty<=0 and crossed_up and 45<=strength<=70:
  available_exposure=max(0,MAX_EXPOSURE-exposure())
  spend=min(TRADE_SIZE,cash/(1+FEE),available_exposure)
  if spend>=1:
   fee=spend*FEE; qty=spend/ask; cash-=spend+fee; entry=ask; cost=spend+fee
   record(pair,"BUY",ask,qty,fee,None,"EMA9 crossed above EMA21; RSI confirmation",candle)
   action,reason="PAPER_BUY","Bullish EMA crossover with RSI confirmation"
 elif qty>0:
  move=(bid-entry)/entry if entry else 0
  if crossed_down or move<=-STOP or move>=TARGET:
   reason="Bearish EMA crossover" if crossed_down else ("Stop loss" if move<=-STOP else "Take profit")
   proceeds=qty*bid; fee=proceeds*FEE; pnl=proceeds-fee-cost; cash+=proceeds-fee
   record(pair,"SELL",bid,qty,fee,pnl,reason,candle)
   qty,entry,cost=0,0,0; action="PAPER_SELL"
  else: reason="Open paper position; exit conditions not met"
 save_wallet(cash); save_position(pair,qty,entry,cost,candle)
 log.info("%s %s %s bid=%.6f ask=%.6f rsi=%.1f cash=%.2f exposure=%.2f paper_only=true",
  pair,action,reason,bid,ask,strength,cash,exposure())

async def poll_pair(client,pair):
 try:
  await evaluate(client,pair)
 except Exception:
  log.exception("%s market poll failed; retrying next cycle",pair)

async def poll_loop():
 async with httpx.AsyncClient(timeout=httpx.Timeout(10,connect=5)) as client:
  while True:
   if PAPER_BOT_ENABLED:
    await asyncio.gather(*(poll_pair(client,pair) for pair in PAIRS))
   else:
    log.warning("PAPER BOT EMERGENCY STOP ACTIVE")
   await asyncio.sleep(POLL)

@asynccontextmanager
async def lifespan(app):
 init(); task=asyncio.create_task(poll_loop()); yield; task.cancel()
 try: await task
 except asyncio.CancelledError: pass

app=FastAPI(title="Coinbase Multi-Pair Paper Bot",lifespan=lifespan)

@app.get("/health")
def health():
 return {"ok":True,"pairs":PAIRS,"paper_only":True,"live_trading_enabled":False}

@app.get("/status")
def status():
 w=wallet()
 with conn() as d:
  positions=[dict(x) for x in d.execute("SELECT * FROM positions ORDER BY product")]
  trades=[dict(x) for x in d.execute("SELECT * FROM trades ORDER BY id DESC LIMIT 50")]
  totals=d.execute("""SELECT COUNT(*) n,
   COALESCE(SUM(CASE WHEN side='SELL' THEN pnl ELSE 0 END),0) pnl
   FROM trades""").fetchone()
 return {"pairs":PAIRS,"paper_only":True,"live_trading_enabled":False,
  "poll_seconds":POLL,"paper_bot_enabled":PAPER_BOT_ENABLED,"starting_cash":START,"cash":round(w["cash"],2),
  "trade_size_usd":TRADE_SIZE,"max_open_exposure_usd":MAX_EXPOSURE,
  "current_open_exposure_usd":round(exposure(),4),"estimated_fee_rate_per_side":FEE,
  "trade_count":totals["n"],"realized_net_pnl":round(totals["pnl"],4),
  "positions":positions,"latest_trades":trades}
