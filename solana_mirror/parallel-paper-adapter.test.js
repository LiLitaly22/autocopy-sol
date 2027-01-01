import test from "node:test";
import assert from "node:assert/strict";
import {toParallelLabEvent,buildParallelMark} from "./src/parallel-paper-adapter.js";
const source={classification:"instruction-reconciled",signature:"sig",wallet:"wallet",mint:"mint",side:"BUY",blockTime:100,slot:2,sourceSoldFraction:null};
const quote={sellable:true,priceUsd:.5,priceImpactPct:.2,quoteAgeMs:30,source:"jupiter"};
test("maps normalized BUY side to replay lab type and preserves source identity",()=>{const e=toParallelLabEvent(source,quote);assert.equal(e.type,"BUY");assert.equal(e.wallet,"wallet");assert.equal(e.priceUsd,.5);});
test("rejects stale-unverified, missing, or non-sellable quotes",()=>{assert.equal(toParallelLabEvent(source,null),null);assert.equal(toParallelLabEvent(source,{...quote,sellable:false}),null);assert.equal(toParallelLabEvent({...source,classification:"balance-delta-candidate"},quote),null);});
test("requires reliable source sell fraction for SELL events",()=>{assert.equal(toParallelLabEvent({...source,side:"SELL"},quote),null);assert.equal(toParallelLabEvent({...source,side:"SELL",sourceSoldFraction:.5},quote).type,"SELL");});
test("builds mark events only from usable quote observations",()=>{assert.equal(buildParallelMark("mint",101,quote).type,"MARK");assert.equal(buildParallelMark("mint",101,{...quote,sellable:false}),null);});
