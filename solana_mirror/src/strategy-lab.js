// Independent paper-only strategy laboratory. Every strategy has its own virtual account.
// Inputs must be instruction-reconciled wallet swaps or executable market marks.
// No wallet keys, signing, or live order submission are used here.
export const STRATEGIES=Object.freeze([
 {id:"mirror",label:"Immediate source-wallet copy"},
 {id:"early5",label:"Exit 5 seconds before estimated wallet exit",leadSeconds:5},
 {id:"early10",label:"Exit 10 seconds before estimated wallet exit",leadSeconds:10},
 {id:"early20",label:"Exit 20 seconds before estimated wallet exit",leadSeconds:20},
 {id:"early30",label:"Exit 30 seconds before estimated wallet exit",leadSeconds:30},
 {id:"delay10",label:"Exit 10 seconds after source-wallet sale",delaySeconds:10},
 {id:"delay20",label:"Exit 20 seconds after source-wallet sale",delaySeconds:20},
 {id:"delay30",label:"Exit 30 seconds after source-wallet sale",delaySeconds:30},
 {id:"rebound20",label:"Wait 20 seconds after source sale for rebound buying pressure"},
 {id:"consensus",label:"Require two-wallet buy consensus and sell consensus"},
 {id:"leader",label:"Follow the currently selected best-performing wallet"},
 {id:"medianHold",label:"Exit at source wallet's median holding time"},
]);
export const DEFAULT_LAB_CONFIG=Object.freeze({
 startingCashUsd:1000,buyNotionalUsd:10,maxPositionUsd:50,maxOpenPositions:10,
 feeBps:100,slippageBps:100,consensusWindowSeconds:60,consensusWallets:2,
 reboundWaitSeconds:20,reboundMaxWaitSeconds:60,reboundMinPriceGainPct:0.2,
});
const finite=x=>Number.isFinite(Number(x));
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function account(id,label,cfg){return {id,label,cashUsd:cfg.startingCashUsd,positions:new Map(),orders:[],closedTrades:[],realizedPnlUsd:0};}
function fillPrice(price,side,bps){return price*(side==="BUY"?1+bps/10000:1-bps/10000);}
function openPosition(a,event,price,cfg,now){
 if(a.positions.has(event.mint)||a.positions.size>=cfg.maxOpenPositions||a.cashUsd<=0)return;
 const notional=Math.min(cfg.buyNotionalUsd,cfg.maxPositionUsd,a.cashUsd/(1+cfg.feeBps/10000));
 if(notional<=0)return;
 const px=fillPrice(price,"BUY",cfg.slippageBps),qty=notional/px,fee=notional*cfg.feeBps/10000;
 if(a.cashUsd<notional+fee)return;
 a.cashUsd-=notional+fee;
 a.positions.set(event.mint,{mint:event.mint,quantity:qty,costUsd:notional+fee,openedAt:now,entryPrice:price,sourceWallet:event.wallet,sourceWallets:new Set([event.wallet]),sourceMedianHoldSeconds:Math.max(1,Number(event.walletMedianHoldSeconds)||60),sourceSellAt:null,sourceSellPrice:null,pendingSellFraction:0,pendingExits:[],consensusSellers:new Set(),realizedPnlUsd:0});
 a.orders.push({time:now,side:"BUY",mint:event.mint,notionalUsd:notional,fillPriceUsd:px,feeUsd:fee,sourceWallet:event.wallet});
}
function closeFraction(a,mint,fraction,price,cfg,now,reason){
 const p=a.positions.get(mint);if(!p||!finite(price)||Number(price)<=0)return;
 const f=clamp(Number(fraction)||0,0,1),qty=p.quantity*f;if(qty<=0)return;
 const allocatedCost=p.costUsd*f,px=fillPrice(Number(price),"SELL",cfg.slippageBps),gross=qty*px,fee=gross*cfg.feeBps/10000,net=gross-fee,pnl=net-allocatedCost;
 a.cashUsd+=net;a.realizedPnlUsd+=pnl;p.realizedPnlUsd+=pnl;p.quantity-=qty;p.costUsd-=allocatedCost;
 a.orders.push({time:now,side:"SELL",mint,tokenAmount:qty,fillPriceUsd:px,feeUsd:fee,reason,netProceedsUsd:net,realizedPnlUsd:pnl});
 if(p.quantity<=1e-12){
  a.closedTrades.push({mint,sourceWallet:p.sourceWallet,openedAt:p.openedAt,closedAt:now,holdingSeconds:now-p.openedAt,netPnlUsd:p.realizedPnlUsd,reason});
  a.positions.delete(mint);
 }
}
export function runStrategyLab(events,config={}){
 const cfg={...DEFAULT_LAB_CONFIG,...config};
 const accounts=STRATEGIES.map(s=>account(s.id,s.label,cfg));
 const buySignals=new Map(),lastMarks=new Map();
 const ordered=[...(events||[])].filter(e=>e&&finite(e.timeSeconds)).sort((a,b)=>Number(a.timeSeconds)-Number(b.timeSeconds)||(Number(a.slot)||0)-(Number(b.slot)||0));
 for(const e of ordered){
  const now=Number(e.timeSeconds),price=Number(e.priceUsd);
  if(e.type==="BUY"&&e.classification==="instruction-reconciled"&&e.wallet&&e.mint&&price>0){
   const list=buySignals.get(e.mint)||[];
   if(!list.some(x=>x.wallet===e.wallet&&x.time===now))list.push({wallet:e.wallet,time:now});
   const recent=list.filter(x=>now-x.time<=cfg.consensusWindowSeconds);buySignals.set(e.mint,recent);
   for(const a of accounts){
    if(a.id==="consensus"&&new Set(recent.map(x=>x.wallet)).size<cfg.consensusWallets)continue;
    if(a.id==="leader"&&e.wallet!==e.activeLeaderWallet)continue;
    openPosition(a,e,price,cfg,now);
    const p=a.positions.get(e.mint);if(p&&a.id==="consensus")for(const x of recent)p.sourceWallets.add(x.wallet);
   }
  }else if(e.type==="SELL"&&e.classification==="instruction-reconciled"&&e.wallet&&e.mint&&price>0){
   const fraction=clamp(Number(e.sourceSoldFraction)||0,0,1);
   for(const a of accounts){
    const p=a.positions.get(e.mint);if(!p)continue;
    if(a.id==="mirror"||(a.id==="leader"&&e.wallet===p.sourceWallet)){
     if(a.id==="mirror"||e.wallet===p.sourceWallet)closeFraction(a,e.mint,fraction,price,cfg,now,"source-wallet-sell");
    }else if((a.id==="delay10"||a.id==="delay20"||a.id==="delay30")&&p.sourceWallet===e.wallet){
     const delay=STRATEGIES.find(s=>s.id===a.id).delaySeconds;
     p.pendingExits.push({dueAt:now+delay,fraction,reason:"source-sell-delay-"+delay+"s"});
    }else if(a.id==="rebound20"&&p.sourceWallet===e.wallet){
     p.pendingExits.push({dueAt:now+cfg.reboundWaitSeconds,fraction,reason:"20s-rebound",sourceSellAt:now,sourceSellPrice:price,timeoutAt:now+cfg.reboundMaxWaitSeconds});
    }else if(a.id==="consensus"&&p.sourceWallets.has(e.wallet)){
     p.consensusSellers.add(e.wallet);
     if(p.consensusSellers.size>=cfg.consensusWallets)closeFraction(a,e.mint,fraction,price,cfg,now,"wallet-consensus-sell");
     else p.sourceSellAt??=now;
    }
   }
  }else if(e.type==="MARK"&&price>0&&e.mint){
   lastMarks.set(e.mint,price);
   for(const a of accounts){
    const p=a.positions.get(e.mint);if(!p)continue;
    if(["early5","early10","early20","early30"].includes(a.id)){
     const lead=STRATEGIES.find(s=>s.id===a.id).leadSeconds;
     const exitAt=p.openedAt+Math.max(1,p.sourceMedianHoldSeconds-lead);
     if(now>=exitAt)closeFraction(a,e.mint,1,price,cfg,now,"predicted-early-exit-"+lead+"s");
    }else if(a.id==="medianHold"&&now-p.openedAt>=p.sourceMedianHoldSeconds){
     closeFraction(a,e.mint,1,price,cfg,now,"wallet-median-hold-time");
    }else if(a.id==="delay10"||a.id==="delay20"||a.id==="delay30"){
     const due=p.pendingExits.filter(x=>x.dueAt<=now);p.pendingExits=p.pendingExits.filter(x=>x.dueAt>now);
     for(const x of due)closeFraction(a,e.mint,x.fraction,price,cfg,now,x.reason);
    }else if(a.id==="rebound20"){
     const due=p.pendingExits.filter(x=>x.dueAt<=now);
     for(const x of due){
      const rebounds=price>=x.sourceSellPrice*(1+cfg.reboundMinPriceGainPct/100)&&Number(e.buyPressureRatio)>=1;
      if(rebounds||now>=x.timeoutAt){closeFraction(a,e.mint,x.fraction,price,cfg,now,rebounds?x.reason:"rebound-timeout");p.pendingExits=p.pendingExits.filter(y=>y!==x);}
     }
    }else if(a.id==="consensus"&&p.sourceSellAt!==null&&now-p.sourceSellAt>=cfg.reboundMaxWaitSeconds){
     closeFraction(a,e.mint,1,price,cfg,now,"consensus-exit-timeout");
    }
   }
  }
 }
 return accounts.map(a=>{
  const openPositions=[...a.positions.values()].map(p=>{
   const mark=lastMarks.get(p.mint),unrealizedPnlUsd=finite(mark)?p.quantity*Number(mark)-p.costUsd:null;
   return {mint:p.mint,quantity:p.quantity,costBasisUsd:p.costUsd,openedAt:p.openedAt,sourceWallet:p.sourceWallet,unrealizedPnlUsd};
  });
  const wins=a.closedTrades.filter(t=>t.netPnlUsd>0).length;
  const grossWin=a.closedTrades.filter(t=>t.netPnlUsd>0).reduce((s,t)=>s+t.netPnlUsd,0);
  const grossLoss=Math.abs(a.closedTrades.filter(t=>t.netPnlUsd<0).reduce((s,t)=>s+t.netPnlUsd,0));
  const unrealizedPnlUsd=openPositions.reduce((s,p)=>s+(p.unrealizedPnlUsd??0),0);
  return {strategy:a.id,label:a.label,startingCashUsd:cfg.startingCashUsd,cashUsd:a.cashUsd,realizedPnlUsd:a.realizedPnlUsd,unrealizedPnlUsd,equityUsd:a.cashUsd+openPositions.reduce((s,p)=>s+(p.unrealizedPnlUsd===null?p.costBasisUsd:p.costBasisUsd+p.unrealizedPnlUsd),0),closedTrades:a.closedTrades.length,winRate:a.closedTrades.length?wins/a.closedTrades.length:null,profitFactor:grossLoss?grossWin/grossLoss:(grossWin?null:0),openPositions,orders:a.orders,closedTradeDetails:a.closedTrades};
 });
}
