// Wallet intelligence utilities. Scores are heuristics, not proof of bot use.
const num = v => Number.isFinite(Number(v)) ? Number(v) : 0;
export function analyzeWallet(events) {
  const rows=[...events].filter(e=>e && e.wallet && e.mint && ["BUY","SELL"].includes(e.side) && num(e.tokenAmount??e.amount)>0)
    .sort((a,b)=>num(a.blockTime)-num(b.blockTime));
  const wallets=new Map();
  for(const e of rows){if(!wallets.has(e.wallet))wallets.set(e.wallet,[]);wallets.get(e.wallet).push(e);}
  return [...wallets].map(([wallet,items])=>{
    const positions=new Map(), closed=[], gaps=[], sizes=[], mintCounts=new Map(), dexCounts=new Map();
    let firstSeen=null,lastSeen=null,buys=0,sells=0,ambiguous=0;
    for(let i=0;i<items.length;i++){
      const e=items[i];
      const t=num(e.blockTime), q=num(e.tokenAmount??e.amount), usd=num(e.usdValue??e.quoteUsd), fee=num(e.feeUsd);
      if(t){firstSeen=firstSeen===null?t:Math.min(firstSeen,t);lastSeen=lastSeen===null?t:Math.max(lastSeen,t);}
      const p=positions.get(e.mint)||{qty:0,cost:0,costBasisComplete:true,firstBuy:null,buyCount:0,sellCount:0};
      mintCounts.set(e.mint,(mintCounts.get(e.mint)||0)+1);
      if(e.dex) dexCounts.set(e.dex,(dexCounts.get(e.dex)||0)+1);
      if(usd>0)sizes.push(usd);
      if(e.side==="BUY"){
        buys++;p.qty+=q;if(usd>0)p.cost+=usd+fee;else p.costBasisComplete=false;p.buyCount++;if(p.firstBuy===null)p.firstBuy=t||null;
      }else{
        sells++;const sold=Math.min(q,p.qty),avg=p.qty>0?p.cost/p.qty:0;
        if(sold>0 && usd>0 && p.costBasisComplete){const proceeds=usd*(sold/q)-fee*(sold/q);const cost=avg*sold;closed.push({mint:e.mint,quantity:sold,costUsd:cost,proceedsUsd:proceeds,pnlUsd:proceeds-cost,holdingSeconds:p.firstBuy&&t?Math.max(0,t-p.firstBuy):null});p.cost=Math.max(0,p.cost-cost);p.qty=Math.max(0,p.qty-sold);}
        else {ambiguous++;p.qty=Math.max(0,p.qty-sold);if(p.qty>0)p.costBasisComplete=false;}
        if(p.qty<=1e-12){p.qty=0;p.cost=0;p.costBasisComplete=true;p.firstBuy=null;}
        p.sellCount++;
      }
      positions.set(e.mint,p);
      const previous=items[i-1];if(previous && t && num(previous.blockTime))gaps.push(Math.max(0,t-num(previous.blockTime)));
    }
    const mean=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
    const median=a=>{if(!a.length)return null;const s=[...a].sort((x,y)=>x-y);return s[Math.floor(s.length/2)];};
    const wins=closed.filter(x=>x.pnlUsd>0).length, losses=closed.filter(x=>x.pnlUsd<0).length;
    const avgSize=mean(sizes),cv=avgSize?Math.sqrt(mean(sizes.map(x=>(x-avgSize)**2)))/avgSize:null;
    const rapid=gaps.filter(x=>x<=5).length;
    const score=Math.min(100,(gaps.length?35*rapid/gaps.length:0)+(cv!==null&&cv<0.08?20:0)+(items.length>=30?15:0)+(gaps.some(x=>x<1)?15:0)+(mintCounts.size>=10?15:0));
    return {wallet,tradeCount:items.length,buys,sells,distinctMints:mintCounts.size,firstSeen,lastSeen,closedLots:closed.length,realizedPnlUsd:closed.reduce((s,x)=>s+x.pnlUsd,0),winRate:closed.length?wins/closed.length:null,winningLots:wins,losingLots:losses,ambiguousSells:ambiguous,averageHoldingSeconds:mean(closed.map(x=>x.holdingSeconds).filter(x=>x!==null)),medianInterTradeSeconds:median(gaps),openPositions:[...positions].filter(([,p])=>p.qty>0).map(([mint,p])=>({mint,quantity:p.qty,knownCostBasisUsd:p.cost})),topDexes:[...dexCounts].sort((a,b)=>b[1]-a[1]).slice(0,5),botLikelihood:{score,features:{rapidIntervals:rapid,intervalCount:gaps.length,lowTradeSizeVariation:cv!==null&&cv<0.08,tradeCount:items.length},warning:"Heuristic only; automation cannot be proven from timing or trade sizes."},closedLots:closed};
  });
}
export function assessSellability({verified=false,freezeAuthority=null,mintAuthority=null,liquidityUsd=0,quoteOutUsd=0,priceImpactPct=100,simulationOk=false,quoteFreshSeconds=999,routeFound=false,maxImpactPct=1,maxQuoteAgeSeconds=10,minLiquidityUsd=10000}={}){
  const checks={mintVerified:verified,notFrozen:freezeAuthority===null,liquidityAdequate:num(liquidityUsd)>=minLiquidityUsd,routeAvailable:routeFound,quoteValuePositive:num(quoteOutUsd)>0,priceImpactAcceptable:num(priceImpactPct)<=maxImpactPct,simulationPassed:simulationOk,quoteFresh:num(quoteFreshSeconds)<=maxQuoteAgeSeconds};
  const failed=Object.entries(checks).filter(([,ok])=>!ok).map(([name])=>name);
  return {sellable:failed.length===0,checks,failed,warning:"A quote and simulation are snapshots, not a guarantee of execution. Recheck immediately before every trade.",mintAuthorityPresent:mintAuthority!==null};
}
