import test from "node:test";
import assert from "node:assert/strict";
import {analyzeWallet,assessSellability} from "./src/intelligence.js";
const W="11111111111111111111111111111111", M="Mint111111111111111111111111111111111";
test("reconstructs a closed buy/sell lot and realized PnL after fees",()=>{
 const r=analyzeWallet([{wallet:W,mint:M,side:"BUY",amount:10,usdValue:100,feeUsd:1,blockTime:100},{wallet:W,mint:M,side:"SELL",amount:10,usdValue:130,feeUsd:1,blockTime:160}])[0];
 assert.equal(r.closedLots.length,1);assert.equal(r.realizedPnlUsd,28);assert.equal(r.winRate,1);assert.equal(r.openPositions.length,0);
});
test("keeps open inventory separate from realized PnL",()=>{
 const r=analyzeWallet([{wallet:W,mint:M,side:"BUY",amount:5,usdValue:50,feeUsd:1,blockTime:100}])[0];
 assert.equal(r.realizedPnlUsd,0);assert.equal(r.openPositions[0].quantity,5);
});
test("does not invent realized PnL when sell proceeds are unavailable",()=>{
 const r=analyzeWallet([{wallet:W,mint:M,side:"BUY",amount:5,usdValue:50,blockTime:100},{wallet:W,mint:M,side:"SELL",amount:5,blockTime:120}])[0];
 assert.equal(r.closedLots.length,0);assert.equal(r.ambiguousSells,1);
});
test("sellability requires every safety gate",()=>{
 const r=assessSellability({verified:true,freezeAuthority:null,mintAuthority:null,liquidityUsd:50000,quoteOutUsd:10,priceImpactPct:0.2,simulationOk:true,quoteFreshSeconds:2,routeFound:true});
 assert.equal(r.sellable,true);
});
test("rejects tokens with no sell route or failed simulation",()=>{
 const r=assessSellability({verified:true,freezeAuthority:null,liquidityUsd:50000,quoteOutUsd:10,priceImpactPct:0.2,simulationOk:false,quoteFreshSeconds:2,routeFound:false});
 assert.equal(r.sellable,false);assert.ok(r.failed.includes("routeAvailable"));assert.ok(r.failed.includes("simulationPassed"));
});