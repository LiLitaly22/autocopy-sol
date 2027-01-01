// Deterministic, paper-only wallet selector and copy sizing helpers.
export const DEFAULT_PAPER_CONFIG=Object.freeze({
 startingCashUsd:1000,
 buyNotionalUsd:10,
 maxPositionUsd:50,
 maxOpenPositions:10,
 maxSignalAgeSeconds:30,
 maxPriceImpactPct:2,
 minClosedTrades:5,
 lookbackHours:24,
});
export function rankWallets(trades,nowMs=Date.now(),config=DEFAULT_PAPER_CONFIG){
 const cutoff=nowMs-config.lookbackHours*3600_000;
 const byWallet=new Map();
 for(const t of trades||[]){
  if(t.status!=="CLOSED"||!Number.isFinite(t.closedAt)||t.closedAt<cutoff||!Number.isFinite(t.netPnlUsd))continue;
  const a=byWallet.get(t.wallet)||{wallet:t.wallet,n:0,wins:0,grossWin:0,grossLoss:0,net:0,peak:0,equity:0,maxDrawdown:0};
  a.n++;a.net+=t.netPnlUsd;a.equity+=t.netPnlUsd;a.peak=Math.max(a.peak,a.equity);a.maxDrawdown=Math.max(a.maxDrawdown,a.peak-a.equity);
  if(t.netPnlUsd>0){a.wins++;a.grossWin+=t.netPnlUsd;}else if(t.netPnlUsd<0)a.grossLoss+=Math.abs(t.netPnlUsd);
  byWallet.set(t.wallet,a);
 }
 return [...byWallet.values()].filter(x=>x.n>=config.minClosedTrades).map(x=>{
  const winRate=x.wins/x.n,profitFactor=x.grossLoss?x.grossWin/x.grossLoss:(x.grossWin?5:0);
  const netReturn=x.net/Math.max(1,x.n);
  const score=0.45*Math.max(-1,Math.min(1,netReturn/10))+0.25*(winRate*2-1)+0.20*Math.max(-1,Math.min(1,(Math.min(profitFactor,5)-1)/2))-0.10*Math.min(1,x.maxDrawdown/Math.max(1,x.grossWin+x.grossLoss));
  return {...x,winRate,profitFactor,score,eligible:x.net>0&&profitFactor>1};
 }).filter(x=>x.eligible).sort((a,b)=>b.score-a.score||b.net-a.net||b.n-a.n);
}
export function chooseLeader(ranked,currentWallet=null){
 if(!ranked.length)return {wallet:null,reason:"No wallet has enough positive, closed-trade evidence in the lookback window."};
 const best=ranked[0];
 if(currentWallet){
  const current=ranked.find(x=>x.wallet===currentWallet);
  // Avoid leader churn on tiny score differences; switch only with 10% score advantage.
  if(current&&best.wallet!==currentWallet&&best.score<current.score+Math.max(0.02,Math.abs(current.score)*0.10))return {wallet:currentWallet,reason:"Current leader retained; challenger has not cleared the switching margin."};
 }
 return {wallet:best.wallet,reason:"Highest risk-adjusted score among wallets meeting the minimum closed-trade sample."};
}
export function buildPaperMirrorOrder(event,position,quote,nowSeconds=Math.floor(Date.now()/1000),config=DEFAULT_PAPER_CONFIG){
 if(!event||event.classification!=="instruction-reconciled")return {ok:false,reason:"Source event is not instruction-reconciled."};
 if(!event.signature||!event.wallet||!event.mint||!["BUY","SELL"].includes(event.side))return {ok:false,reason:"Incomplete source swap identity."};
 if(!Number.isFinite(event.blockTime)||nowSeconds-event.blockTime>config.maxSignalAgeSeconds||event.blockTime>nowSeconds+5)return {ok:false,reason:"Source signal is stale or has an invalid timestamp."};
 if(!quote||quote.sellable!==true||!Number.isFinite(quote.outUsdValue)||quote.outUsdValue<=0||!Number.isFinite(quote.priceImpactPct)||quote.priceImpactPct>config.maxPriceImpactPct||!Array.isArray(quote.routePlan)||!quote.routePlan.length)return {ok:false,reason:"No fresh executable route within paper risk limits."};
 if(event.side==="BUY"){
  const notional=Math.min(config.buyNotionalUsd,config.maxPositionUsd);
  return {ok:true,side:"BUY",wallet:event.wallet,mint:event.mint,sourceSignature:event.signature,notionalUsd:notional,estimatedOutUsd:quote.outUsdValue,priceImpactPct:quote.priceImpactPct};
 }
 const held=Number(position?.tokenAmount||0),sourceBefore=Number(event.sourceTokenBefore||0),sourceSold=Number(event.sourceTokenSold||0);
 if(held<=0||sourceBefore<=0||sourceSold<=0)return {ok:false,reason:"No paper position or reliable source sell fraction."};
 const fraction=Math.max(0,Math.min(1,sourceSold/sourceBefore));
 const tokenAmount=held*fraction;
 if(!Number.isFinite(tokenAmount)||tokenAmount<=0)return {ok:false,reason:"Invalid mirrored sell size."};
 return {ok:true,side:"SELL",wallet:event.wallet,mint:event.mint,sourceSignature:event.signature,tokenAmount,fraction,estimatedOutUsd:quote.outUsdValue,priceImpactPct:quote.priceImpactPct};
}
