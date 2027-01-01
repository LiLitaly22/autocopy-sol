// Historical-only FIFO matching: did each watched wallet later sell the same mint it bought?
// Input events must be chronological and contain successful, instruction-reconciled swaps.
// This module makes no sellability inference and performs no trading.
export function matchWalletBuySellHistory(events){
 const ordered=[...(events||[])].filter(e=>e&&e.classification==="instruction-reconciled"&&e.status!=="failed"&&e.wallet&&e.mint&&["BUY","SELL"].includes(e.side)&&Number.isFinite(e.tokenAmount)&&e.tokenAmount>0&&Number.isFinite(e.blockTime)).sort((a,b)=>a.blockTime-b.blockTime||(a.slot||0)-(b.slot||0));
 const open=new Map(),summary=new Map(),matches=[];
 const key=(w,m)=>w+"|"+m;
 for(const e of ordered){
  const k=key(e.wallet,e.mint);
  if(!summary.has(k))summary.set(k,{wallet:e.wallet,mint:e.mint,buyCount:0,sellCount:0,boughtAmount:0,soldAmount:0,matchedAmount:0,openAmount:0,firstBuyAt:null,lastSellAt:null,holdingSeconds:[]});
  const s=summary.get(k);
  if(e.side==="BUY"){
   s.buyCount++;s.boughtAmount+=e.tokenAmount;s.firstBuyAt??=e.blockTime;
   const q=open.get(k)||[];q.push({remaining:e.tokenAmount,boughtAt:e.blockTime,buySignature:e.signature||null});open.set(k,q);
  }else{
   s.sellCount++;s.soldAmount+=e.tokenAmount;s.lastSellAt=e.blockTime;
   let remaining=e.tokenAmount;const q=open.get(k)||[];
   while(remaining>1e-12&&q.length){
    const lot=q[0],matched=Math.min(remaining,lot.remaining);
    matches.push({wallet:e.wallet,mint:e.mint,buySignature:lot.buySignature,sellSignature:e.signature||null,matchedAmount:matched,holdingSeconds:Math.max(0,e.blockTime-lot.boughtAt)});
    s.matchedAmount+=matched;s.holdingSeconds.push(Math.max(0,e.blockTime-lot.boughtAt));
    lot.remaining-=matched;remaining-=matched;if(lot.remaining<=1e-12)q.shift();
   }
   open.set(k,q);
  }
 }
 const walletBuckets=new Map();
 for(const [k,s] of summary){
  s.openAmount=(open.get(k)||[]).reduce((n,l)=>n+l.remaining,0);
  s.exitCoverage=s.boughtAmount>0?Math.min(1,s.matchedAmount/s.boughtAmount):0;
  s.fullyExited=s.openAmount<=Math.max(1e-9,s.boughtAmount*1e-8);
  const times=s.holdingSeconds.sort((a,b)=>a-b);
  s.holdingSamples=times.length;
  s.averageHoldingSeconds=times.length?times.reduce((a,b)=>a+b,0)/times.length:null;
  s.medianHoldingSeconds=times.length?times[Math.floor(times.length/2)]:null;
  s.p75HoldingSeconds=times.length?times[Math.min(times.length-1,Math.ceil(times.length*0.75)-1)]:null;
  const w=walletBuckets.get(s.wallet)||{wallet:s.wallet,mints:0,buyCount:0,sellCount:0,matchedAmount:0,boughtAmount:0,openAmount:0,holdingSamples:0,weightedHoldingSeconds:0,holdingTimes:[]};
  w.mints++;w.buyCount+=s.buyCount;w.sellCount+=s.sellCount;w.matchedAmount+=s.matchedAmount;w.boughtAmount+=s.boughtAmount;w.openAmount+=s.openAmount;w.holdingSamples+=times.length;
  for(const t of times){w.weightedHoldingSeconds+=t;w.holdingTimes.push(t);}
  walletBuckets.set(s.wallet,w);
  delete s.holdingSeconds;
 }
 const walletSummary=[...walletBuckets.values()].map(w=>{
  const t=w.holdingTimes.sort((a,b)=>a-b);
  w.averageHoldingSeconds=w.holdingSamples?w.weightedHoldingSeconds/w.holdingSamples:null;
  w.medianHoldingSeconds=w.holdingSamples?t[Math.floor(t.length/2)]:null;
  w.p75HoldingSeconds=w.holdingSamples?t[Math.min(t.length-1,Math.ceil(t.length*0.75)-1)]:null;
  w.exitCoverage=w.boughtAmount?Math.min(1,w.matchedAmount/w.boughtAmount):0;
  delete w.weightedHoldingSeconds;delete w.holdingTimes;
  return w;
 });
 return {summary:[...summary.values()],walletSummary,matches};
}
