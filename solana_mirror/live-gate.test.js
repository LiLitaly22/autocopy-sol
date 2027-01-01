import test from "node:test";
import assert from "node:assert/strict";
import {evaluateLiveOrderEligibility,DEFAULT_LIVE_POLICY} from "./src/live-gate.js";
const now=1800000000;
const event={classification:"instruction-reconciled",finality:"finalized",signature:"sig",wallet:"watched",mint:"mint",side:"BUY",blockTime:now};
const quote={sellable:true,routePlan:[{}],outUsdValue:9.8,priceImpactPct:0.3,slippageBps:40,orderUsd:5};
const policy={...DEFAULT_LIVE_POLICY,enabled:true,ownerWallet:"my-wallet"};
const args={event,quote,ownerWallet:"my-wallet",policy,nowSeconds:now,dailyLossUsd:0,openPositions:0};
test("live execution is disabled by default",()=>assert.equal(evaluateLiveOrderEligibility({...args,policy:DEFAULT_LIVE_POLICY}).ok,false));
test("requires exact designated owner wallet",()=>assert.equal(evaluateLiveOrderEligibility({...args,ownerWallet:"other"}).ok,false));
test("requires finalized instruction-reconciled source transaction",()=>{
 assert.equal(evaluateLiveOrderEligibility({...args,event:{...event,finality:"confirmed"}}).ok,false);
 assert.equal(evaluateLiveOrderEligibility({...args,event:{...event,classification:"balance-delta-candidate"}}).ok,false);
});
test("requires a current executable route and bounded price impact/slippage",()=>{
 assert.equal(evaluateLiveOrderEligibility({...args,quote:{...quote,sellable:false}}).ok,false);
 assert.equal(evaluateLiveOrderEligibility({...args,quote:{...quote,priceImpactPct:2}}).ok,false);
 assert.equal(evaluateLiveOrderEligibility({...args,quote:{...quote,slippageBps:300}}).ok,false);
});
test("enforces order cap, daily loss limit and position cap",()=>{
 assert.equal(evaluateLiveOrderEligibility({...args,quote:{...quote,orderUsd:6}}).ok,false);
 assert.equal(evaluateLiveOrderEligibility({...args,dailyLossUsd:20}).ok,false);
 assert.equal(evaluateLiveOrderEligibility({...args,openPositions:3}).ok,false);
});
test("accepts a compliant buy only as eligibility, not execution",()=>{
 const result=evaluateLiveOrderEligibility(args);
 assert.equal(result.ok,true);assert.equal(result.mode,"live-eligible-after-separate-executor-review");
});
test("sizes a source partial sell fraction and rejects unknown fraction",()=>{
 const sell={...event,side:"SELL",sourceTokenBefore:100,sourceTokenSold:25};
 const result=evaluateLiveOrderEligibility({...args,event:sell});
 assert.equal(result.ok,true);assert.equal(result.sourceSellFraction,0.25);
 assert.equal(evaluateLiveOrderEligibility({...args,event:{...sell,sourceTokenSold:0}}).ok,false);
});
