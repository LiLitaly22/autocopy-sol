import test from "node:test";
import assert from "node:assert/strict";
import {extractEvents} from "./src/index.js";
const A="11111111111111111111111111111111";
const B="22222222222222222222222222222222";
const M1="Mint111111111111111111111111111111111";
const M2="Mint222222222222222222222222222222222";
test("attributes inbound token movement as BUY to exact watched wallet",()=>{
 const events=extractEvents([{type:"SWAP",signature:"sig1",accountData:[{account:A}],tokenTransfers:[{mint:M1,fromUserAccount:B,toUserAccount:A,tokenAmount:4}]}],[A]);
 assert.equal(events.length,1);assert.equal(events[0].side,"BUY");assert.equal(events[0].wallet,A);
});
test("attributes outbound token movement as SELL",()=>{
 const events=extractEvents([{type:"SWAP",signature:"sig2",accountData:[{account:A}],tokenTransfers:[{mint:M1,fromUserAccount:A,toUserAccount:B,tokenAmount:2}]}],[A]);
 assert.equal(events.length,1);assert.equal(events[0].side,"SELL");
});
test("keeps multiple mints from one signature",()=>{
 const events=extractEvents([{type:"SWAP",signature:"sig3",accountData:[{account:A}],tokenTransfers:[{mint:M1,fromUserAccount:B,toUserAccount:A,tokenAmount:1},{mint:M2,fromUserAccount:A,toUserAccount:B,tokenAmount:3}]}],[A]);
 assert.equal(events.length,2);assert.deepEqual(events.map(x=>x.mint),[M1,M2]);
});
test("ignores failed transactions and unrelated wallets",()=>{
 const failed=extractEvents([{type:"SWAP",signature:"sig4",transactionError:"failed",accountData:[{account:A}],tokenTransfers:[{mint:M1,fromUserAccount:B,toUserAccount:A,tokenAmount:1}]}],[A]);
 const unrelated=extractEvents([{type:"SWAP",signature:"sig5",accountData:[{account:B}],tokenTransfers:[{mint:M1,fromUserAccount:B,toUserAccount:B,tokenAmount:1}]}],[A]);
 assert.equal(failed.length,0);assert.equal(unrelated.length,0);
});
test("does not guess unknown transfer direction",()=>{
 const events=extractEvents([{type:"SWAP",signature:"sig6",accountData:[{account:A}],tokenTransfers:[{mint:M1,userAccount:A,tokenAmount:1}]}],[A]);
 assert.equal(events.length,0);
});
