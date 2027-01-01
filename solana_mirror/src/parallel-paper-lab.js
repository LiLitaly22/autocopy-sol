// Independent paper accounts per wallet and per theory. Paper-only; no signer or live order path.
export const PAPER_THEORIES=[
 {id:"mirror",label:"Mirror source partial sells"},
 {id:"early5",label:"Exit 5s before median first sale",lead:5},
 {id:"early10",label:"Exit 10s before median first sale",lead:10},
 {id:"early20",label:"Exit 20s before median first sale",lead:20},
 {id:"early30",label:"Exit 30s before median first sale",lead:30},
 {id:"firstSale",label:"Exit at median first sale"},
 {id:"averageFirstSalePct",label:"Sell average first-sale percentage at median first-sale time"},
 {id:"fullExit",label:"Exit at median full-exit time"},
 {id:"delay10",label:"Exit 10s after each source sale",delay:10},
 {id:"delay20",label:"Exit 20s after each source sale",delay:20},
 {id:"delay30",label:"Exit 30s after each source sale",delay:30},
 {id:"rebound20",label:"Wait 20s for rebound after source sale"},
 {id:"consensus",label:"Two-wallet same-mint consensus"},
 {id:"leader",label:"Follow selected best-performing wallet"}
];
const globalIds=new Set(["consensus","leader"]),finite=x=>Number.isFinite(Number(x)),clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const make=(wallet,theory,cfg)=>({wallet,strategy:theory.id,label:theory.label,cash:cfg.startingCashUsd,positions:new Map(),orders:[],closed:[],realized:0});
function fill(price,side,bps){return price*(side==="BUY"?1+bps/10000:1-bps/10000);}
function buy(a,e,cfg,now,sourceWallets=[e.wallet]){
 if(a.positions.has(e.mint)||a.positions.size>=cfg.maxOpenPositions)return;
 const amount=Math.min(cfg.buyNotionalUsd,cfg.maxPositionUsd,a.cash/(1+cfg.feeBps/10000));if(amount<=0)return;
 const price=fill(e.priceUsd,"BUY",cfg.slippageBps),fee=amount*cfg.feeBps/10000,qty=amount/price;
 a.cash-=amount+fee;
 a.positions.set(e.mint,{mint:e.mint,qty,cost:amount+fee,entry:price,openedAt:now,sourceEntrySignature:e.signature||null,sourceWallet:e.wallet,sourceWallets:new Set(sourceWallets),profile:e.walletExitProfile||{},pending:[],sellers:new Set(),pnl:0,firstSalePctDone:false});
 a.orders.push({time:now,side:"BUY",mint:e.mint,notionalUsd:amount,tokenAmount:qty,fillPrice:price,feeUsd:fee,sourceWallet:e.wallet,sourceSignature:e.signature||null,reason:"source-buy"});
}
function sell(a,mint,fraction,price,cfg,now,reason,sourceSignature=null){
 const p=a.positions.get(mint);if(!p||!finite(price)||price<=0)return;
 const f=clamp(Number(fraction)||0,0,1),qty=p.qty*f;if(qty<=0)return;
 const cost=p.cost*f,fillPrice=fill(price,"SELL",cfg.slippageBps),gross=qty*fillPrice,fee=gross*cfg.feeBps/10000,pnl=gross-fee-cost;
 a.cash+=gross-fee;a.realized+=pnl;p.pnl+=pnl;p.qty-=qty;p.cost-=cost;
 a.orders.push({time:now,side:"SELL",mint,qty,notionalUsd:gross,fillPrice,feeUsd:fee,pnlUsd:pnl,reason,sourceWallet:p.sourceWallet,sourceSignature:sourceSignature||null});
 if(p.qty<=1e-12){a.closed.push({mint,sourceWallet:p.sourceWallet,sourceEntrySignature:p.sourceEntrySignature,openedAt:p.openedAt,closedAt:now,holdingSeconds:now-p.openedAt,netPnlUsd:p.pnl,reason});a.positions.delete(mint);}
}
export function runParallelPaperLab(events,config={}){
 const cfg={startingCashUsd:1000,buyNotionalUsd:10,maxPositionUsd:50,maxOpenPositions:10,feeBps:100,slippageBps:100,consensusWindowSeconds:60,consensusWallets:2,minProfileSamples:3,reboundWaitSeconds:20,reboundMaxWaitSeconds:60,reboundMinPriceGainPct:.2,...config};
 const ordered=[...(events||[])].filter(e=>e&&finite(e.timeSeconds)).sort((a,b)=>a.timeSeconds-b.timeSeconds||(a.slot||0)-(b.slot||0));
 const wallets=[...new Set([...(cfg.wallets||[]),...ordered.map(e=>e.wallet).filter(Boolean)])],accounts=new Map();
 for(const w of wallets)for(const t of PAPER_THEORIES.filter(x=>!globalIds.has(x.id)))accounts.set(w+"|"+t.id,make(w,t,cfg));
 for(const t of PAPER_THEORIES.filter(x=>globalIds.has(x.id)))accounts.set("__"+t.id,make("__"+t.id,t,cfg));
 const by=(w,t)=>accounts.get(w+"|"+t),global=id=>accounts.get("__"+id),signals=new Map(),marks=new Map();
 const currentLeader=()=>wallets.map(w=>by(w,"mirror")).filter(a=>a&&a.closed.length>=5&&a.realized>0).sort((a,b)=>b.realized-a.realized||b.closed.length-a.closed.length)[0]?.wallet||null;
 for(const e of ordered){
  const now=Number(e.timeSeconds),price=Number(e.priceUsd);
  if(e.classification!=="instruction-reconciled"||!e.mint)continue;
  if(e.type==="BUY"&&e.wallet&&price>0){
   const list=(signals.get(e.mint)||[]).filter(x=>now-x.time<=cfg.consensusWindowSeconds);
   if(!list.some(x=>x.wallet===e.wallet))list.push({wallet:e.wallet,time:now});signals.set(e.mint,list);
   for(const t of PAPER_THEORIES.filter(x=>!globalIds.has(x.id)))buy(by(e.wallet,t.id),e,cfg,now);
   const unique=[...new Set(list.map(x=>x.wallet))];if(unique.length>=cfg.consensusWallets&&!global("consensus").positions.has(e.mint))buy(global("consensus"),{...e,wallet:unique[0]},cfg,now,unique);
   if(e.wallet===currentLeader()&&!global("leader").positions.has(e.mint))buy(global("leader"),e,cfg,now);
  }else if(e.type==="SELL"&&e.wallet&&price>0&&finite(e.sourceSoldFraction)&&e.sourceSoldFraction>0){
   const f=Number(e.sourceSoldFraction);
   for(const t of PAPER_THEORIES.filter(x=>!globalIds.has(x.id))){
    const a=by(e.wallet,t.id),p=a?.positions.get(e.mint);if(!p)continue;
    if(t.id==="mirror")sell(a,e.mint,f,price,cfg,now,"source-partial-sale",e.signature);
    else if(t.delay)p.pending.push({due:now+t.delay,f,reason:"delay-"+t.delay});
    else if(t.id==="rebound20")p.pending.push({due:now+cfg.reboundWaitSeconds,f,sourcePrice:price,timeout:now+cfg.reboundMaxWaitSeconds,reason:"rebound20"});
   }
   const l=global("leader"),lp=l.positions.get(e.mint);if(lp?.sourceWallet===e.wallet)sell(l,e.mint,f,price,cfg,now,"selected-leader-sale",e.signature);
   const c=global("consensus"),cp=c.positions.get(e.mint);if(cp?.sourceWallets.has(e.wallet)){cp.sellers.add(e.wallet);if(cp.sellers.size>=cfg.consensusWallets)sell(c,e.mint,f,price,cfg,now,"sell-consensus",e.signature);else cp.firstSellAt??=now;}
  }else if(e.type==="MARK"&&price>0){
   marks.set(e.mint,price);
   for(const a of accounts.values()){
    const p=a.positions.get(e.mint);if(!p)continue;const prof=p.profile||{},elapsed=now-p.openedAt;
    if(a.strategy.startsWith("early")&&Number(prof.firstSaleSamples)>=cfg.minProfileSamples&&finite(prof.medianFirstSellSeconds)){
     const lead=PAPER_THEORIES.find(x=>x.id===a.strategy).lead;if(elapsed>=Math.max(1,prof.medianFirstSellSeconds-lead))sell(a,e.mint,1,price,cfg,now,"profile-early-"+lead,e.signature);
    }else if(a.strategy==="firstSale"&&Number(prof.firstSaleSamples)>=cfg.minProfileSamples&&finite(prof.medianFirstSellSeconds)&&elapsed>=prof.medianFirstSellSeconds)sell(a,e.mint,1,price,cfg,now,"profile-median-first-sale",e.signature);
    else if(a.strategy==="averageFirstSalePct"&&!p.firstSalePctDone&&Number(prof.firstSaleSamples)>=cfg.minProfileSamples&&finite(prof.medianFirstSellSeconds)&&elapsed>=prof.medianFirstSellSeconds){
     const f=clamp(Number(prof.averageFirstSaleFractionOfOriginal)||0,0,1);if(f>0){sell(a,e.mint,f,price,cfg,now,"profile-average-first-sale-pct",e.signature);p.firstSalePctDone=true;}
    }else if(a.strategy==="averageFirstSalePct"&&p.firstSalePctDone&&finite(prof.medianFullExitSeconds)&&elapsed>=prof.medianFullExitSeconds)sell(a,e.mint,1,price,cfg,now,"profile-full-exit",e.signature);
    else if(a.strategy==="fullExit"&&Number(prof.completedPositions)>=cfg.minProfileSamples&&finite(prof.medianFullExitSeconds)&&elapsed>=prof.medianFullExitSeconds)sell(a,e.mint,1,price,cfg,now,"profile-median-full-exit",e.signature);
    else if(a.strategy.startsWith("delay")){
     const due=p.pending.filter(x=>x.due<=now);p.pending=p.pending.filter(x=>x.due>now);for(const x of due)sell(a,e.mint,x.f,price,cfg,now,x.reason,e.signature);
    }else if(a.strategy==="rebound20"){
     for(const x of [...p.pending].filter(x=>x.due<=now)){const rebound=price>=x.sourcePrice*(1+cfg.reboundMinPriceGainPct/100)&&Number(e.buyPressureRatio)>=1;if(rebound||now>=x.timeout){sell(a,e.mint,x.f,price,cfg,now,rebound?x.reason:"rebound-timeout",e.signature);p.pending=p.pending.filter(y=>y!==x);}}
    }else if(a.strategy==="consensus"&&p.firstSellAt!==undefined&&now-p.firstSellAt>=cfg.reboundMaxWaitSeconds)sell(a,e.mint,1,price,cfg,now,"consensus-timeout",e.signature);
   }
  }
 }
 return [...accounts.values()].map(a=>{
  const open=[...a.positions.values()].map(p=>{const mark=marks.get(p.mint);return {mint:p.mint,sourceWallet:p.sourceWallet,sourceEntrySignature:p.sourceEntrySignature,openedAt:p.openedAt,quantity:p.qty,costBasisUsd:p.cost,unrealizedPnlUsd:finite(mark)?p.qty*mark-p.cost:null};});
  const wins=a.closed.filter(x=>x.netPnlUsd>0).length,gw=a.closed.filter(x=>x.netPnlUsd>0).reduce((s,x)=>s+x.netPnlUsd,0),gl=Math.abs(a.closed.filter(x=>x.netPnlUsd<0).reduce((s,x)=>s+x.netPnlUsd,0));
  return {wallet:a.wallet,strategy:a.strategy,label:a.label,startingCashUsd:cfg.startingCashUsd,cashUsd:a.cash,realizedPnlUsd:a.realized,unrealizedPnlUsd:open.reduce((s,x)=>s+(x.unrealizedPnlUsd??0),0),closedTrades:a.closed.length,winRate:a.closed.length?wins/a.closed.length:null,profitFactor:gl?gw/gl:(gw?null:0),openPositions:open,orders:a.orders,closedTradeDetails:a.closed};
 });
}
