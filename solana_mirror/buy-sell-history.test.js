import test from "node:test";
import assert from "node:assert/strict";
import {matchWalletBuySellHistory} from "./src/buy-sell-history.js";
const e=(side,amount,time,extra={})=>({classification:"instruction-reconciled",status:"succeeded",wallet:"W",mint:"M",side,tokenAmount:amount,blockTime:time,signature:String(time),...extra});
test("matches later sells to earlier buys of the same mint and wallet",()=>{
 const r=matchWalletBuySellHistory([e("SELL",4,30),e("BUY",10,10),e("SELL",6,20)]);
 assert.equal(r.summary.length,1);assert.equal(r.summary[0].boughtAmount,10);assert.equal(r.summary[0].soldAmount,10);assert.equal(r.summary[0].openAmount,0);assert.equal(r.summary[0].exitCoverage,1);assert.equal(r.summary[0].fullyExited,true);assert.equal(r.summary[0].averageHoldingSeconds,15);assert.equal(r.walletSummary[0].averageHoldingSeconds,15);assert.equal(r.walletSummary[0].holdingSamples,2);
});
test("does not mix different mints or wallets",()=>{
 const r=matchWalletBuySellHistory([e("BUY",5,1),e("SELL",5,2,{mint:"OTHER"}),e("SELL",5,3,{wallet:"OTHER"})]);
 assert.equal(r.summary[0].openAmount,5);assert.equal(r.summary.length,3);
});
test("handles partial exits and FIFO holding time",()=>{
 const r=matchWalletBuySellHistory([e("BUY",3,10),e("BUY",2,20),e("SELL",4,30)]);
 assert.equal(r.summary[0].matchedAmount,4);assert.equal(r.summary[0].openAmount,1);assert.equal(r.matches.length,2);assert.equal(r.summary[0].fullyExited,false);assert.equal(r.summary[0].averageHoldingSeconds,15);assert.equal(r.summary[0].p75HoldingSeconds,20);
});
test("ignores unverified candidates and failed events",()=>{
 const r=matchWalletBuySellHistory([e("BUY",2,1,{classification:"balance-delta-candidate"}),e("SELL",2,2,{status:"failed"})]);
 assert.equal(r.summary.length,0);
});
