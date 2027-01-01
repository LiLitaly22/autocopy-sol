// Independent paper-only strategy laboratory. Each strategy receives its own virtual account.
// Input events must be normalized, instruction-reconciled wallet swaps or executable market marks.
export const STRATEGIES=Object.freeze([
 {id:"mirror",label:"Immediate source-wallet copy"},
 {id:"early5",label:"Exit 5 seconds before estimated wallet exit",leadSeconds:5},
 {id:"early10",label:"Exit 10 seconds before estimated wallet exit",leadSeconds:10},
 {id:"early20",label:"Exit 20 seconds before estimated wallet exit",leadSeconds:20},
 {id:"rebound20",label:"Wait 20 seconds after source sell for rebound"},
 {id:"consensus",label:"Require two-wallet buy consensus"},
 {id:"leader",label:"Follow current best-performing wallet"},
 {id:"medianHold",label:"Exit at wallet median holding time"},
]);
export const DEFAULT_LAB_CONFIG=Object.freeze({
 startingCashUsd:1000,buyNotionalUsd:10,maxPositionUsd:50,maxOpenPositions:10,
 feeBps:100,slippageBps:100,consensusWindowSeconds:60,consensusWallets:2,
 reboundWaitSeconds:20,reboundMaxWaitSeconds:60,reboundMinPriceGainPct:0.2,
});
const finite=(x)=>Number.isFinite(Number(x));
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function account(id,label,cfg){return {id,label,cashUsd:cfg.startingCashUsd,positions:new Map(),orders:[],closedTrades:[],realizedPnlUsd:0};}
function fillPrice(price,side,bps){return price*(side==="BUY"?1+bps/10000:1-bps/10000);}
function openPosition(a,event,price,cfg,now){
 if(a.positions.has(event.mint)||a.positions.size>=cfg.maxOpenPositions||a.cashUsd<=0)return;
 const notional=Math.min(cfg.buyNotionalUsd,cfg.maxPositionUsd,a.cashUsd);
 if(notional<=0)return;
 const px=fillPrice(price,"BUY",cfg.slippageBps),qty=notional/px,fee=notional*cfg.feeBps/10000;
 if(a.cashUsd<notional+fee)return;
 a.cashUsd-=notional+fee;
 a.positions.set(event.mint,{mint:event.mint,quantity:qty,costUsd:notional+fee,openedAt:now,entryPrice:price,sourceWallet:event.wallet,sourceWallets:new Set([event.wallet]),sourceMedianHoldSeconds:Math.max(1,Number(event.walletMedianHoldSeconds)||60),sourceSellAt:null,sourceSellPrice:null,pendingSellFraction:0,consensusSellers:new Set()});
 a.orders.push({time:now,side:"BUY",mint:event.mint,notionalUsd:notional,fillPriceUsd:px,feeUsd:fee,sourceWallet:event.wallet});
}
function closeFraction(a,mint,fraction,price,cfg,now,reason){
 const p=a.positions.get(mint);if(!p||!finite(price)||Number(price)<=0)return;
 const f=clamp(Number(fraction)||0,0,1),qty=p.quantity*f;if(qty<=0)return;
 const allocatedCost=p.costUsd*f,px=fillPrice(Number(price),"SELL",cfg.slippageBps),gross=qty*px,fee=gross*cfg.feeBps/10000,net=gross-fee,pnl=net-allocatedCost;
 a.cashUsd+=net;a.realizedPnlUsd+=pnl;p.quantity-=qty;p.costUsd-=allocatedCost;
 a.orders.push({time:now,side:"SELL",mint,tokenAmount:qty,fillPriceUsd:px,feeUsd:fee,reason,netProceedsUsd:net,realizedPnlUsd:pnl});
 if(p.quantity<=1e-12){a.closedTrades.push({mint,sourceWallet:p.sourceWallet,openedAt:p.openedAt,closedAt:now,holdingSeconds:now-p.openedAt,netPnlUsd:pnl,reason});a.positions.delete(mint);}
}
export function runStrategyLab(events,config={}){
 const cfg={...DEFAULT_LAB_CONFIG,...config};
 const accounts=STRATEGIES.map(s=>account(s.id,s.label,cfg));
 const buySignals=new Map(),walletClosed= new Map();
 const ordered=[...(events||[])].filter(e=>e&&finite(e.timeSeconds)).sort((a,b)=>Number(a.timeSeconds)-Number(b.timeSeconds)||(Number(a.slot)||0)-(Number(b.slot)||0));
 for(const e of ordered){
  const now=Number(e.timeSeconds),price=Number(e.priceUsd);
  if(e.type==="BUY"&&e.classification==="instruction-reconciled"&&e.wallet&&e.mint&&price>0){
   const list=buySignals.get(e.mint)||[];list.push({wallet:e.wallet,time:now});buySignals.set(e.mint,list);
   const recent=list.filter(x=>now-x.time<=cfg.consensusWindowSeconds);
   for(const a of accounts){
    const strat=STRATEGIES.find(s=>s.id===a.id);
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
    }else if(a.id==="rebound20"&&p.sourceWallet===e.wallet){
     p.sourceSellAt=now;p.sourceSellPrice=price;p.pendingSellFraction=Math.max(p.pendingSellFraction,fraction);
    }else if(a.id==="consensus"&&p.sourceWallets.has(e.wallet)){
     p.consensusSellers.add(e.wallet);
     if(p.consensusSellers.size>=cfg.consensusWallets)closeFraction(a,e.mint,fraction,price,cfg,now,"wallet-consensus-sell");
     else p.sourceSellAt??=now;
    }
   }
  }else if(e.type==="MARK"&&price>0&&e.mint){
   for(const a of accounts){
    const p=a.positions.get(e.mint);if(!p)continue;
    if(a.id==="early5"||a.id==="early10"||a.id==="early20"){
     const lead=STRATEGIES.find(s=>s.id===a.id).leadSeconds;
     const exitAt=p.openedAt+Math.max(1,p.sourceMedianHoldSeconds-lead);
     if(now>=exitAt)closeFraction(a,e.mint,1,price,cfg,now,"predicted-early-exit-"+lead+"s");
    }else if(a.id==="medianHold"&&now-p.openedAt>=p.sourceMedianHoldSeconds){
     closeFraction(a,e.mint,1,price,cfg,now,"wallet-median-hold-time");
    }else if(a.id==="rebound20"&&p.sourceSellAt!==null){
     const age=now-p.sourceSellAt,rebounds=price>=p.sourceSellPrice*(1+cfg.reboundMinPriceGainPct/100)&&Number(e.buyPressureRatio)>=1;
     if(age>=cfg.reboundWaitSeconds&&(rebounds||age>=cfg.reboundMaxWaitSeconds))closeFraction(a,e.mint,p.pendingSellFraction||1,price,cfg,now,rebounds?"20s-rebound":"rebound-timeout");
    }else if(a.id==="consensus"&&p.sourceSellAt!==null&&now-p.sourceSellAt>=cfg.reboundMaxWaitSeconds){
     closeFraction(a,e.mint,1,price,cfg,now,"consensus-exit-timeout");
    }
   }
  }
 }
 return accounts.map(a=>{
  const openPositions=[...a.positions.values()].map(p=>({mint:p.mint,quantity:p.quantity,costBasisUsd:p.costUsd,openedAt:p.openedAt,sourceWallet:p.sourceWallet}));
  const wins=a.closedTrades.filter(t=>t.netPnlUsd>0).length,losses=a.closedTrades.filter(t=>t.netPnlUsd<0).length;
  const grossWin=a.closedTrades.filter(t=>t.netPnlUsd>0).reduce((s,t)=>s+t.netPnlUsd,0);
  const grossLoss=Math.abs(a.closedTrades.filter(t=>t.netPnlUsd<0).reduce((s,t)=>s+t.netPnlUsd,0));
  return {strategy:a.id,label:a.label,startingCashUsd:cfg.startingCashUsd,cashUsd:a.cashUsd,realizedPnlUsd:a.realizedPnlUsd,closedTrades:a.closedTrades.length,winRate:a.closedTrades.length?wins/a.closedTrades.length:null,profitFactor:grossLoss?grossWin/grossLoss:(grossWin?null:0),openPositions,orders:a.orders,closedTradeDetails:a.closedTrades};
 });
}
