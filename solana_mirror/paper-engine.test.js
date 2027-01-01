import test from "node:test";
import assert from "node:assert/strict";
import {rankWallets,chooseLeader,buildPaperMirrorOrder} from "./src/paper-engine.js";
const NOW=1_800_000_000_000;
const trades=(wallet,values)=>values.map((net,i)=>({wallet,status:"CLOSED",netPnlUsd:net,closedAt:NOW-i*1000}));
test("ranks wallets on closed net results, not raw buy count",()=>{
 const ranked=rankWallets([...trades("A",[5,4,3,2,1]),...trades("B",[20,-1,-1,-1,-1])],NOW);
 assert.equal(ranked[0].wallet,"A");
});
test("excludes insufficient samples and net-losing wallets",()=>{
 const ranked=rankWallets([...trades("few",[9,9]),...trades("loss",[-1,-2,-3,-4,-5])],NOW);
 assert.equal(ranked.length,0);
});
test("retains current leader unless challenger clears switching margin",()=>{
 const ranked=[{wallet:"new",score:0.21},{wallet:"old",score:0.20}];
 assert.equal(chooseLeader(ranked,"old").wallet,"old");
 assert.equal(chooseLeader([{wallet:"new",score:0.5},{wallet:"old",score:0.2}],"old").wallet,"new");
});
const config={buyNotionalUsd:10,maxPositionUsd:50,maxSignalAgeSeconds:30,maxPriceImpactPct:2};
const quote={sellable:true,outUsdValue:9.8,priceImpactPct:0.5,routePlan:[{swapInfo:{}}]};
const base={classification:"instruction-reconciled",signature:"sig",wallet:"wallet",mint:"mint",blockTime:NOW/1000,side:"BUY"};
test("rejects unverified or stale signals",()=>{
 assert.equal(buildPaperMirrorOrder({...base,classification:"balance-delta-candidate"},null,quote,NOW/1000,config).ok,false);
 assert.equal(buildPaperMirrorOrder({...base,blockTime:NOW/1000-60},null,quote,NOW/1000,config).ok,false);
});
test("paper buys fixed bounded notional only with executable route",()=>{
 const r=buildPaperMirrorOrder(base,null,quote,NOW/1000,config);
 assert.equal(r.ok,true);assert.equal(r.notionalUsd,10);
 assert.equal(buildPaperMirrorOrder(base,null,{...quote,priceImpactPct:3},NOW/1000,config).ok,false);
});
test("paper sells the same fraction of its own position",()=>{
 const r=buildPaperMirrorOrder({...base,side:"SELL",sourceTokenBefore:100,sourceTokenSold:25},{tokenAmount:8},quote,NOW/1000,config);
 assert.equal(r.ok,true);assert.equal(r.tokenAmount,2);assert.equal(r.fraction,0.25);
});
