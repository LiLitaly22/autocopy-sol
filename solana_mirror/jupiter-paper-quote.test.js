import test from "node:test";
import assert from "node:assert/strict";
import {getJupiterPaperQuote} from "./src/jupiter-paper-quote.js";
const key="test-key",mint="token-mint";
function fake(data,status=200){return async(url,opts)=>({ok:status>=200&&status<300,status,json:async()=>data,url,opts});}
test("prices a fixed-USD paper BUY from an exact-size Jupiter route",async()=>{
 let request;const fetchImpl=async(url,opts)=>{request={url,opts};return {ok:true,status:200,json:async()=>({outAmount:"2000000",inUsdValue:10,priceImpact:.3,routePlan:[{swapInfo:{label:"test dex"}}],contextSlot:7})};};
 const q=await getJupiterPaperQuote({side:"BUY",mint,tokenDecimals:6,notionalUsd:10,apiKey:key,fetchImpl});
 assert.equal(q.ok,true);assert.equal(q.priceUsd,.000005);assert.equal(q.priceImpactPct,.3);assert.equal(new URL(request.url).searchParams.get("amount"),"10000000");assert.equal(request.opts.headers["x-api-key"],key);
});
test("prices a paper SELL from exact token input and USD output",async()=>{
 const q=await getJupiterPaperQuote({side:"SELL",mint,tokenDecimals:6,tokenAmount:2,apiKey:key,fetchImpl:fake({outAmount:"8000000",outUsdValue:8,priceImpact:.5,routePlan:[{}]})});
 assert.equal(q.ok,true);assert.equal(q.priceUsd,4);assert.equal(q.sellable,true);
});
test("fails closed for missing key, no route, high impact, or invalid size",async()=>{
 assert.equal((await getJupiterPaperQuote({side:"BUY",mint,tokenDecimals:6})).ok,false);
 assert.equal((await getJupiterPaperQuote({side:"BUY",mint,tokenDecimals:6,apiKey:key,fetchImpl:fake({outAmount:"1",inUsdValue:10,priceImpact:0,routePlan:[]})})).ok,false);
 assert.equal((await getJupiterPaperQuote({side:"SELL",mint,tokenDecimals:6,tokenAmount:2,apiKey:key,fetchImpl:fake({outAmount:"1",outUsdValue:1,priceImpact:3,routePlan:[{}]})})).ok,false);
 assert.equal((await getJupiterPaperQuote({side:"SELL",mint,tokenDecimals:6,tokenAmount:0,apiKey:key,fetchImpl:fake({})})).ok,false);
});
