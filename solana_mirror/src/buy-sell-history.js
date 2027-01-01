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
 for(const [k,s] of summary){s.openAmount=(open.get(k)||[]).reduce((n,l)=>n+l.remaining,0);s.exitCoverage=s.boughtAmount>0?Math.min(1,s.matchedAmount/s.boughtAmount):0;s.fullyExited=s.openAmount<=Math.max(1e-9,s.boughtAmount*1e-8);s.medianHoldingSeconds=s.holdingSeconds.length?[...s.holdingSeconds].sort((a,b)=>a-b)[Math.floor(s.holdingSeconds.length/2)]:null;delete s.holdingSeconds;}
 return {summary:[...summary.values()],matches};
}
