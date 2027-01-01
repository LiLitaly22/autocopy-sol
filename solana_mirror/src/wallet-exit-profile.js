// Learn each watched wallet's own exit timing and partial-sale pattern.
// Only successful, instruction-reconciled swaps are admissible. Candidate balance deltas are excluded.
const median=xs=>{if(!xs.length)return null;const a=[...xs].sort((x,y)=>x-y),m=Math.floor(a.length/2);return a.length%2?a[m]:(a[m-1]+a[m])/2;};
const mean=xs=>xs.length?xs.reduce((s,x)=>s+x,0)/xs.length:null;
const key=(wallet,mint)=>wallet+"|"+mint;
export function buildWalletExitProfiles(events){
 const positions=new Map(),cyclesByWallet=new Map();
 const ordered=[...(events||[])].filter(e=>e?.classification==="instruction-reconciled"&&e.wallet&&e.mint&&Number.isFinite(Number(e.timeSeconds))&&Number(e.tokenAmount)>0&&["BUY","SELL"].includes(e.side))
  .sort((a,b)=>Number(a.timeSeconds)-Number(b.timeSeconds)||(Number(a.slot)||0)-(Number(b.slot)||0));
 for(const e of ordered){
  const k=key(e.wallet,e.mint);let p=positions.get(k);
  if(e.side==="BUY"){
   if(!p){p={wallet:e.wallet,mint:e.mint,openedAt:Number(e.timeSeconds),held:0,totalBought:0,firstSellSeconds:null,firstSellFractionOfOriginal:null,firstSellFractionOfRemaining:null,sellFractions:[],sellCount:0};positions.set(k,p);}
   p.held+=Number(e.tokenAmount);p.totalBought+=Number(e.tokenAmount);
   continue;
  }
  if(!p||p.held<=0)continue;
  const sold=Math.min(Number(e.tokenAmount),p.held),fractionOfRemaining=sold/p.held;
  if(p.firstSellSeconds===null){
   p.firstSellSeconds=Number(e.timeSeconds)-p.openedAt;
   p.firstSellFractionOfOriginal=sold/Math.max(p.totalBought,1e-18);
   p.firstSellFractionOfRemaining=fractionOfRemaining;
  }
  p.sellFractions.push(fractionOfRemaining);p.sellCount++;p.held-=sold;
  if(p.held<=Math.max(1e-12,p.totalBought*1e-9)){
   const done={wallet:p.wallet,mint:p.mint,openedAt:p.openedAt,firstSellSeconds:p.firstSellSeconds,fullExitSeconds:Number(e.timeSeconds)-p.openedAt,firstSellFractionOfOriginal:p.firstSellFractionOfOriginal,firstSellFractionOfRemaining:p.firstSellFractionOfRemaining,averageSellFractionOfRemaining:mean(p.sellFractions),sellCount:p.sellCount};
   const a=cyclesByWallet.get(e.wallet)||[];a.push(done);cyclesByWallet.set(e.wallet,a);positions.delete(k);
  }
 }
 const wallets=new Set([...cyclesByWallet.keys(),...[...positions.values()].map(x=>x.wallet)]);
 const out={};
 for(const wallet of wallets){
  const completed=cyclesByWallet.get(wallet)||[];
  const first=completed.filter(x=>x.firstSellSeconds!==null);
  const openFirst=[...positions.values()].filter(x=>x.wallet===wallet&&x.firstSellSeconds!==null);
  const firstSamples=[...first,...openFirst.map(x=>({firstSellSeconds:x.firstSellSeconds,firstSellFractionOfOriginal:x.firstSellFractionOfOriginal,firstSellFractionOfRemaining:x.firstSellFractionOfRemaining,averageSellFractionOfRemaining:mean(x.sellFractions)}))];
  const firstTimes=firstSamples.map(x=>x.firstSellSeconds).filter(Number.isFinite);
  const fullTimes=completed.map(x=>x.fullExitSeconds).filter(Number.isFinite);
  const firstPct=firstSamples.map(x=>x.firstSellFractionOfOriginal).filter(Number.isFinite);
  const firstRemaining=firstSamples.map(x=>x.firstSellFractionOfRemaining).filter(Number.isFinite);
  const sellFractions=completed.map(x=>x.averageSellFractionOfRemaining).filter(Number.isFinite);
  out[wallet]={
   wallet,completedPositions:completed.length,firstSaleSamples:firstSamples.length,
   medianFirstSellSeconds:median(firstTimes),averageFirstSellSeconds:mean(firstTimes),
   medianFullExitSeconds:median(fullTimes),averageFullExitSeconds:mean(fullTimes),
   averageFirstSaleFractionOfOriginal:mean(firstPct),medianFirstSaleFractionOfOriginal:median(firstPct),
   averageFirstSaleFractionOfRemaining:mean(firstRemaining),medianFirstSaleFractionOfRemaining:median(firstRemaining),
   averageSellFractionOfRemaining:mean(sellFractions),medianSellFractionOfRemaining:median(sellFractions),
   averageSellCount:mean(completed.map(x=>x.sellCount)),sampleCycles:completed
  };
 }
 return out;
}
