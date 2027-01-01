import test from "node:test";
import assert from "node:assert/strict";
import {runParallelPaperLab,PAPER_THEORIES} from "./src/parallel-paper-lab.js";
const M="mint-x",W1="wallet-1",W2="wallet-2";
const base={classification:"instruction-reconciled",mint:M,priceUsd:1,walletExitProfile:{firstSaleSamples:5,completedPositions:5,medianFirstSellSeconds:60,medianFullExitSeconds:120,averageFirstSaleFractionOfOriginal:.25}};
const row=(r,id,w=W1)=>r.find(x=>x.strategy===id&&x.wallet===w);
test("runs every theory in a separate paper account for every watched wallet",()=>{
 const r=runParallelPaperLab([{...base,type:"BUY",wallet:W1,timeSeconds:100},{...base,type:"BUY",wallet:W2,timeSeconds:105},{...base,type:"SELL",wallet:W1,timeSeconds:130,priceUsd:1.1,sourceSoldFraction:1}],{wallets:[W1,W2],feeBps:0,slippageBps:0});
 assert.equal(r.filter(x=>x.wallet===W1).length,PAPER_THEORIES.length-2);
 assert.equal(r.filter(x=>x.wallet===W2).length,PAPER_THEORIES.length-2);
 assert.equal(row(r,"mirror",W1).closedTrades,1);
 assert.equal(row(r,"mirror",W2).closedTrades,0);
 assert.ok(row(r,"mirror",W1).realizedPnlUsd>0);
});
test("profile early exits are based on that wallet's median first sale",()=>{
 const r=runParallelPaperLab([{...base,type:"BUY",wallet:W1,timeSeconds:100},{type:"MARK",classification:"instruction-reconciled",mint:M,timeSeconds:150,priceUsd:1.2}],{wallets:[W1],feeBps:0,slippageBps:0});
 assert.equal(row(r,"early10").closedTrades,1);
 assert.equal(row(r,"early10").closedTradeDetails[0].holdingSeconds,50);
 assert.equal(row(r,"firstSale").closedTrades,0);
});
test("average first-sale percentage is tested separately from full exit",()=>{
 const r=runParallelPaperLab([{...base,type:"BUY",wallet:W1,timeSeconds:100},{type:"MARK",classification:"instruction-reconciled",mint:M,timeSeconds:160,priceUsd:1.2},{type:"MARK",classification:"instruction-reconciled",mint:M,timeSeconds:220,priceUsd:1.3}],{wallets:[W1],feeBps:0,slippageBps:0});
 const a=row(r,"averageFirstSalePct");
 assert.equal(a.orders.filter(x=>x.side==="SELL").length,2);
 assert.equal(a.closedTrades,1);
 assert.equal(a.closedTradeDetails[0].holdingSeconds,120);
});
test("mirror and delayed theories follow the same source sale fraction independently",()=>{
 const r=runParallelPaperLab([{...base,type:"BUY",wallet:W1,timeSeconds:100},{...base,type:"SELL",wallet:W1,timeSeconds:120,priceUsd:.9,sourceSoldFraction:.5},{type:"MARK",classification:"instruction-reconciled",mint:M,timeSeconds:130,priceUsd:1.1}],{wallets:[W1],feeBps:0,slippageBps:0});
 assert.equal(row(r,"mirror").orders.filter(x=>x.side==="SELL").length,1);
 assert.equal(row(r,"delay10").orders.filter(x=>x.side==="SELL").length,1);
 assert.equal(row(r,"delay10").orders.find(x=>x.side==="SELL").reason,"delay-10");
});
test("provisional swap candidates never create paper buys",()=>{
 const r=runParallelPaperLab([{...base,type:"BUY",classification:"balance-delta-candidate",wallet:W1,timeSeconds:100}]);
 assert.ok(r.every(x=>x.orders.length===0));
});

test("13 watched wallets create 158 independent accounts (12 each plus two global)",()=>{
 const wallets=Array.from({length:13},(_,i)=>"wallet-"+i);
 const r=runParallelPaperLab([],{wallets});
 assert.equal(PAPER_THEORIES.length,14);
 assert.equal(r.length,158);
 assert.equal(r.filter(x=>x.strategy==="consensus").length,1);
 assert.equal(r.filter(x=>x.strategy==="leader").length,1);
 for(const w of wallets)assert.equal(r.filter(x=>x.wallet===w).length,12);
});

test("selected leader is chosen from five profitable completed mirror trades",()=>{
 const events=[];
 for(let i=0;i<5;i++){
  const mint="leader-mint-"+i,baseEvent={classification:"instruction-reconciled",wallet:W1,mint,priceUsd:1,timeSeconds:100+i*10,signature:"buy-"+i};
  events.push({...baseEvent,type:"BUY"});
  events.push({...baseEvent,type:"SELL",priceUsd:1.2,timeSeconds:105+i*10,signature:"sell-"+i,sourceSoldFraction:1});
 }
 events.push({...base,type:"BUY",wallet:W1,mint:"leader-next",timeSeconds:200,signature:"leader-next-buy"});
 const r=runParallelPaperLab(events,{wallets:[W1,W2],feeBps:0,slippageBps:0});
 const leader=r.find(x=>x.strategy==="leader");
 assert.equal(leader.orders.length,1);
 assert.equal(leader.orders[0].sourceSignature,"leader-next-buy");
 assert.ok(leader.openPositions.some(x=>x.mint==="leader-next"));
});
test("paper orders retain the source transaction signature for ledger reconciliation",()=>{
 const r=runParallelPaperLab([{...base,type:"BUY",wallet:W1,timeSeconds:100,signature:"entry-sig"},{...base,type:"SELL",wallet:W1,timeSeconds:120,signature:"exit-sig",sourceSoldFraction:1,priceUsd:1.1}],{wallets:[W1],feeBps:0,slippageBps:0});
 const orders=row(r,"mirror").orders;
 assert.equal(orders[0].sourceSignature,"entry-sig");
 assert.equal(orders[1].sourceSignature,"exit-sig");
});

test("selected leader is chosen from five profitable completed mirror trades",()=>{
 const events=[];
 for(let i=0;i<5;i++){
  const mint="leader-mint-"+i,baseEvent={classification:"instruction-reconciled",wallet:W1,mint,priceUsd:1,timeSeconds:100+i*10,signature:"buy-"+i};
  events.push({...baseEvent,type:"BUY"});
  events.push({...baseEvent,type:"SELL",priceUsd:1.2,timeSeconds:105+i*10,signature:"sell-"+i,sourceSoldFraction:1});
 }
 events.push({...base,type:"BUY",wallet:W1,mint:"leader-next",timeSeconds:200,signature:"leader-next-buy"});
 const r=runParallelPaperLab(events,{wallets:[W1,W2],feeBps:0,slippageBps:0});
 const leader=r.find(x=>x.strategy==="leader");
 assert.equal(leader.orders.length,1);
 assert.equal(leader.orders[0].sourceSignature,"leader-next-buy");
 assert.ok(leader.openPositions.some(x=>x.mint==="leader-next"));
});
test("paper orders retain the source transaction signature for ledger reconciliation",()=>{
 const r=runParallelPaperLab([{...base,type:"BUY",wallet:W1,timeSeconds:100,signature:"entry-sig"},{...base,type:"SELL",wallet:W1,timeSeconds:120,signature:"exit-sig",sourceSoldFraction:1,priceUsd:1.1}],{wallets:[W1],feeBps:0,slippageBps:0});
 const orders=row(r,"mirror").orders;
 assert.equal(orders[0].sourceSignature,"entry-sig");
 assert.equal(orders[1].sourceSignature,"exit-sig");
});
