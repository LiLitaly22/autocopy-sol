import asyncio, os, sqlite3, logging
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
import httpx
from fastapi import FastAPI

logging.basicConfig(level=logging.INFO)
log=logging.getLogger("coinbase-paper")
PAIR="SOL-USD"
POLL=int(os.getenv("POLL_SECONDS","15"))
START=float(os.getenv("PAPER_STARTING_CASH","1000"))
CAP=float(os.getenv("MAX_POSITION_USD","100"))
FEE=float(os.getenv("ESTIMATED_TAKER_FEE","0.006"))
DB=Path(os.getenv("PAPER_DB_PATH","./paper_ledger.sqlite3"))
LIVE_TRADING_ENABLED=False

def conn():
 d=sqlite3.connect(DB); d.row_factory=sqlite3.Row; return d
def init():
 DB.parent.mkdir(parents=True,exist_ok=True)
 with conn() as d:
  d.execute("CREATE TABLE IF NOT EXISTS state(id INTEGER PRIMARY KEY CHECK(id=1),cash REAL,qty REAL,entry REAL,cost REAL,last INTEGER,updated TEXT)")
  d.execute("CREATE TABLE IF NOT EXISTS trades(id INTEGER PRIMARY KEY AUTOINCREMENT,side TEXT,price REAL,qty REAL,fee REAL,pnl REAL,reason TEXT,created TEXT)")
  d.execute("INSERT OR IGNORE INTO state VALUES(1,?,0,0,0,0,?)",(START,datetime.now(timezone.utc).isoformat()))
def state():
 with conn() as d: return dict(d.execute("SELECT * FROM state WHERE id=1").fetchone())
def save(cash,qty,entry,cost,last):
 with conn() as d: d.execute("UPDATE state SET cash=?,qty=?,entry=?,cost=?,last=?,updated=? WHERE id=1",(cash,qty,entry,cost,last,datetime.now(timezone.utc).isoformat()))
def trade(side,price,qty,fee,pnl,reason):
 with conn() as d: d.execute("INSERT INTO trades(side,price,qty,fee,pnl,reason,created) VALUES(?,?,?,?,?,?,?)",(side,price,qty,fee,pnl,reason,datetime.now(timezone.utc).isoformat()))
def ema(xs,n):
 a=2/(n+1); out=[xs[0]]
 for x in xs[1:]: out.append(a*x+(1-a)*out[-1])
 return out
def rsi(xs,n=14):
 ds=[xs[i]-xs[i-1] for i in range(1,len(xs))]
 g=sum(max(x,0) for x in ds[-n:])/n; l=sum(max(-x,0) for x in ds[-n:])/n
 return 100 if l==0 else 100-100/(1+g/l)
async def tick(client):
 base="https://api.exchange.coinbase.com/products/"+PAIR
 h={"User-Agent":"coinbase-sol-paper-bot/1.0"}
 cr,tr=await asyncio.gather(client.get(base+"/candles",params={"granularity":60},headers=h),client.get(base+"/ticker",headers=h))
 cr.raise_for_status(); tr.raise_for_status()
 candles=list(reversed(cr.json()))
 if len(candles)<30:return
 closed=candles[:-1]
 stamp=int(closed[-1][0]); s=state()
 if stamp<=s["last"]:return
 xs=[float(c[4]) for c in closed]; f=ema(xs,9); slow=ema(xs,21); strength=rsi(xs)
 up=f[-2]<=slow[-2] and f[-1]>slow[-1]; down=f[-2]>=slow[-2] and f[-1]<slow[-1]
 t=tr.json(); bid=float(t["bid"]); ask=float(t["ask"])
 cash,qty,entry,cost=s["cash"],s["qty"],s["entry"],s["cost"]
 action,reason="HOLD","No confirmed signal"
 if qty==0 and up and 45<=strength<=70:
  spend=min(CAP,cash/(1+FEE))
  if spend>=1:
   fee=spend*FEE; qty=spend/ask; cash-=spend+fee; entry=ask; cost=spend+fee
   trade("BUY",ask,qty,fee,None,"EMA9/21 bullish crossover + RSI")
   action,reason="PAPER_BUY","Bullish EMA crossover with RSI confirmation"
 elif qty>0:
  move=(bid-entry)/entry
  if down or move<=-0.015 or move>=0.025:
   reason="Bearish crossover" if down else ("Stop loss" if move<=-0.015 else "Take profit")
   proceeds=qty*bid; fee=proceeds*FEE; pnl=proceeds-fee-cost; cash+=proceeds-fee
   trade("SELL",bid,qty,fee,pnl,reason); qty,entry,cost=0,0,0; action="PAPER_SELL"
  else:reason="Position open; exit conditions not met"
 save(cash,qty,entry,cost,stamp)
 log.info("%s %s bid=%.4f ask=%.4f rsi=%.1f cash=%.2f paper_only=true",action,reason,bid,ask,strength,cash)
async def loop():
 async with httpx.AsyncClient(timeout=10) as client:
  while True:
   try: await tick(client)
   except Exception: log.exception("Coinbase market poll failed")
   await asyncio.sleep(POLL)
@asynccontextmanager
async def lifespan(app):
 init(); task=asyncio.create_task(loop()); yield; task.cancel()
 try: await task
 except asyncio.CancelledError: pass
app=FastAPI(title="Coinbase SOL-USD Paper Bot",lifespan=lifespan)
@app.get("/health")
def health(): return {"ok":True,"pair":PAIR,"paper_only":True,"live_trading_enabled":False}
@app.get("/status")
def status():
 s=state()
 with conn() as d:
  trades=[dict(x) for x in d.execute("SELECT * FROM trades ORDER BY id DESC LIMIT 25")]
  totals=d.execute("SELECT COUNT(*) n,COALESCE(SUM(CASE WHEN side='SELL' THEN pnl ELSE 0 END),0) pnl FROM trades").fetchone()
 return {"pair":PAIR,"paper_only":True,"live_trading_enabled":False,"poll_seconds":POLL,"starting_cash":START,"cash":round(s["cash"],2),"position_qty":s["qty"],"entry_price":s["entry"],"max_position_usd":CAP,"estimated_fee_rate_per_side":FEE,"trade_count":totals["n"],"realized_net_pnl":round(totals["pnl"],4),"latest_trades":trades,"updated_at":s["updated"]}
