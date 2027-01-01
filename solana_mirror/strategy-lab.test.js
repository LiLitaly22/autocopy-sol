import test from "node:test";
import assert from "node:assert/strict";
import {runStrategyLab,STRATEGIES} from "./src/strategy-lab.js";
const W1="wallet-one",W2="wallet-two",M="mint-one";
const base={classification:"instruction-reconciled",mint:M,priceUsd:1,walletMedianHoldSeconds:60};
const find=(r,id)=>r.find(x=>x.strategy===id);
test("runs all theories in isolated virtual accounts",()=>{
 const r=runStrategyLab([{...base,type:"BUY",wallet:W1,timeSeconds:100,signature:"b1"},{...base,type:"SELL",wallet:W1,timeSeconds:130,priceUsd:1.2,sourceSoldFraction:1,signature:"s1"}],{feeBps:0,slippageBps:0});
 assert.equal(r.length,STRATEGIES.length);assert.equal(find(r,"mirror").closedTrades,1);assert.equal(find(r,"early10").closedTrades,0);assert.equal(find(r,"early10").openPositions.length,1);
 assert.equal(find(r,"mirror").cashUsd,1002);
});
test("early-exit variants close before estimated wallet exit",()=>{
 const r=runStrategyLab([{...base,type:"BUY",wallet:W1,timeSeconds:100,signature:"b1"},{type:"MARK",mint:M,timeSeconds:145,priceUsd:1.1},{type:"MARK",mint:M,timeSeconds:155,priceUsd:1.1}],{feeBps:0,slippageBps:0});
 assert.equal(find(r,"early5").closedTrades,1);assert.equal(find(r,"early10").closedTrades,1);assert.equal(find(r,"early20").closedTrades,1);
 assert.equal(find(r,"medianHold").closedTrades,0);
});
test("rebound strategy waits 20 seconds and exits on rebound buying pressure",()=>{
 const r=runStrategyLab([{...base,type:"BUY",wallet:W1,timeSeconds:100,signature:"b1"},{...base,type:"SELL",wallet:W1,timeSeconds:120,priceUsd:0.8,sourceSoldFraction:1,signature:"s1"},{type:"MARK",mint:M,timeSeconds:139,priceUsd:0.81,buyPressureRatio:1.5},{type:"MARK",mint:M,timeSeconds:140,priceUsd:0.81,buyPressureRatio:1.5}],{feeBps:0,slippageBps:0});
 assert.equal(find(r,"rebound20").closedTrades,1);assert.equal(find(r,"rebound20").closedTradeDetails[0].reason,"20s-rebound");
});
test("consensus strategy waits for two distinct wallets before entry",()=>{
 const r=runStrategyLab([{...base,type:"BUY",wallet:W1,timeSeconds:100,signature:"b1"},{...base,type:"BUY",wallet:W2,timeSeconds:110,signature:"b2"},{...base,type:"SELL",wallet:W1,timeSeconds:120,priceUsd:1.1,sourceSoldFraction:1,signature:"s1"},{...base,type:"SELL",wallet:W2,timeSeconds:121,priceUsd:1.1,sourceSoldFraction:1,signature:"s2"}],{feeBps:0,slippageBps:0});
 assert.equal(find(r,"consensus").orders.filter(x=>x.side==="BUY").length,1);assert.equal(find(r,"consensus").closedTrades,1);
});
test("rejects provisional balance-delta candidates",()=>{
 const r=runStrategyLab([{...base,type:"BUY",classification:"balance-delta-candidate",wallet:W1,timeSeconds:100,signature:"b1"}]);
 assert.equal(r.every(x=>x.orders.length===0),true);
});
