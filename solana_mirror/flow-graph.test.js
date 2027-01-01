import test from "node:test";
import assert from "node:assert/strict";
import {analyzeWalletFlows} from "./src/flow-graph.js";
test("finds shared funding-source links without claiming common ownership",()=>{
 const r=analyzeWalletFlows({transfers:[{from:"F",to:"A",amountUsd:20,direction:"in"},{from:"F",to:"B",amountUsd:30,direction:"in"}]});
 assert.equal(r.sharedFunderLinks.length,1);
 assert.match(r.sharedFunderLinks[0].signal,/not proof/);
});
test("detects a same-wallet quote-asset rotation candidate",()=>{
 const r=analyzeWalletFlows({quoteMints:["USDC"],swaps:[
 {wallet:"A",mint:"TOKEN1",side:"SELL",quoteMint:"USDC",quoteUsd:100,blockTime:100,signature:"s1"},
 {wallet:"A",mint:"TOKEN2",side:"BUY",quoteMint:"USDC",usdValue:90,blockTime:160,signature:"s2"}
 ]});
 assert.equal(r.tokenRotations.length,1);
 assert.equal(r.tokenRotations[0].toMint,"TOKEN2");
});
test("does not link transfers without both endpoints",()=>{
 const r=analyzeWalletFlows({transfers:[{from:"A",amountUsd:100}]});
 assert.equal(r.transferEdges.length,0);
});
