import {runParallelPaperLab} from "./parallel-paper-lab.js";
const chunks=(xs,n)=>{const out=[];for(let i=0;i<xs.length;i+=n)out.push(xs.slice(i,i+n));return out;};
export async function rebuildParallelPaperSnapshot(db,events,wallets,{runId,nowSeconds=Math.floor(Date.now()/1000),config={}}={}){
 if(!db?.prepare||!db?.batch)throw new Error("A Cloudflare D1-compatible database is required");
 if(!runId||typeof runId!=="string")throw new Error("A unique runId is required");
 const results=runParallelPaperLab(events,{...config,wallets});
 const orders=results.flatMap(a=>a.orders.map((o,i)=>({account:a,order:o,index:i})));
 await db.prepare("INSERT INTO parallel_paper_runs(run_id,status,event_count,account_count,order_count,created_at) VALUES(?,'BUILDING',?,?,?,?)").bind(runId,events.length,results.length,orders.length,nowSeconds).run();
 try{
  const statements=[];
  for(const a of results){
   statements.push(db.prepare("INSERT INTO parallel_paper_accounts(run_id,source_wallet,strategy_id,starting_cash_usd,cash_usd,realized_pnl_usd,unrealized_pnl_usd,closed_trades,win_rate,profit_factor) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(runId,a.wallet,a.strategy,a.startingCashUsd,a.cashUsd,a.realizedPnlUsd,a.unrealizedPnlUsd,a.closedTrades,a.winRate,a.profitFactor));
   for(const p of a.openPositions)statements.push(db.prepare("INSERT INTO parallel_paper_positions(run_id,source_wallet,strategy_id,mint,token_amount,cost_basis_usd,unrealized_pnl_usd,source_entry_signature,opened_at) VALUES(?,?,?,?,?,?,?,?,?)").bind(runId,a.wallet,a.strategy,p.mint,p.quantity,p.costBasisUsd,p.unrealizedPnlUsd,p.sourceEntrySignature||null,p.openedAt??null));
  }
  for(const {account:a,order:o,index} of orders){
   const sig=o.sourceSignature||("synthetic:"+a.strategy+":"+o.mint+":"+o.time+":"+o.reason);
   const orderKey=sig+":"+index+":"+o.side;
   statements.push(db.prepare("INSERT INTO parallel_paper_orders(run_id,source_wallet,strategy_id,order_key,source_signature,mint,side,token_amount,notional_usd,fill_price_usd,fees_usd,realized_pnl_usd,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(runId,a.wallet,a.strategy,orderKey,sig,o.mint,o.side,o.tokenAmount??o.qty??0,o.notionalUsd??0,o.fillPrice??0,o.feeUsd??0,o.pnlUsd??null,o.reason??null,Number(o.time)||nowSeconds));
  }
  for(const batch of chunks(statements,100))await db.batch(batch);
  await db.batch([
   db.prepare("UPDATE parallel_paper_runs SET status='READY',completed_at=? WHERE run_id=?").bind(nowSeconds,runId),
   db.prepare("INSERT INTO parallel_paper_active_run(id,run_id) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET run_id=excluded.run_id").bind(runId)
  ]);
  return {ok:true,runId,eventCount:events.length,accountCount:results.length,orderCount:orders.length,accounts:results};
 }catch(error){
  await db.prepare("UPDATE parallel_paper_runs SET status='FAILED',completed_at=?,error=? WHERE run_id=?").bind(nowSeconds,String(error).slice(0,1000),runId).run();
  throw error;
 }
}
