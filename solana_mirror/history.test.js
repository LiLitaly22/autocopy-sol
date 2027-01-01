import test from "node:test";
import assert from "node:assert/strict";
import {paginateAddressHistory,extractWalletBalanceChanges,buildRotationCandidates} from "./src/history.js";
test("paginates until paginationToken is null even after a short page",async()=>{
 const seen=[];let i=0;const pages=[{data:[{signature:"a"}],paginationToken:"1:2"},{data:[{signature:"b"}],paginationToken:null}];
 const rpc=async(method,params)=>{seen.push(params[1]);return pages[i++];};
 const got=[];for await(const page of paginateAddressHistory(rpc,"Wallet",{limit:10}))got.push(...page);
 assert.deepEqual(got.map(x=>x.signature),["a","b"]);assert.equal(seen.length,2);assert.equal(seen[1].paginationToken,"1:2");
});
test("extracts wallet-owned token balance deltas and adjusts SOL fee",()=>{
 const tx={slot:1,blockTime:10,transaction:{signatures:["sig"],message:{accountKeys:["Wallet","Program"],instructions:[{programId:"Program"}]}},meta:{err:null,fee:5000,preBalances:[100000,0],postBalances:[80000,0],preTokenBalances:[{owner:"Wallet",mint:"MintA",uiTokenAmount:{amount:"100",decimals:0}}],postTokenBalances:[{owner:"Wallet",mint:"MintA",uiTokenAmount:{amount:"0",decimals:0}},{owner:"Wallet",mint:"MintB",uiTokenAmount:{amount:"50",decimals:0}}]}};
 const r=extractWalletBalanceChanges(tx,"Wallet");
 assert.equal(r.changes.find(x=>x.mint==="MintA").uiDelta,-100);assert.equal(r.changes.find(x=>x.mint==="MintB").uiDelta,50);assert.equal(r.solDeltaLamports,-15000);assert.equal(r.swapCandidate,true);
});
test("does not label one-sided transfer as swap",()=>{
 const tx={transaction:{message:{accountKeys:["Wallet"]}},meta:{err:null,preBalances:[10],postBalances:[9],preTokenBalances:[],postTokenBalances:[{owner:"Wallet",mint:"Mint",uiTokenAmount:{amount:"2",decimals:0}}]}};
 const r=extractWalletBalanceChanges(tx,"Wallet");assert.equal(r.swapCandidate,false);assert.match(r.classification,/single-asset/);
});
test("does not parse failed transaction as successful wallet activity",()=>{
 const r=extractWalletBalanceChanges({meta:{err:{InstructionError:[0,"x"]}}},"Wallet");assert.equal(r.ok,false);
});
test("builds token rotation candidate only from known quote-asset sell",()=>{
 const r=buildRotationCandidates("Wallet",[{wallet:"Wallet",mint:"A",side:"SELL",quoteMint:"USDC",quoteUsd:100,blockTime:10,signature:"s1"},{wallet:"Wallet",mint:"B",side:"BUY",quoteMint:"USDC",blockTime:40,signature:"s2"}],{quoteMints:["USDC"]});
 assert.equal(r.length,1);assert.equal(r[0].toMint,"B");assert.equal(r[0].confidence,"candidate-only");
});

import {analyzeHoldingTimes} from "./src/history.js";
const ev=(wallet,mint,side,tokenAmount,blockTime,extra={})=>({wallet,mint,side,tokenAmount,blockTime,classification:"instruction-reconciled",status:"succeeded",...extra});
test("calculates average and median holding time for each wallet and mint",()=>{
 const r=analyzeHoldingTimes([ev("W1","A","BUY",10,100),ev("W1","A","SELL",5,110),ev("W1","A","SELL",5,130),ev("W2","A","BUY",4,200),ev("W2","A","SELL",4,230)]);
 const w1=r.wallets.find(x=>x.wallet==="W1"),w2=r.wallets.find(x=>x.wallet==="W2");
 assert.equal(w1.averageHoldingSeconds,20);assert.equal(w1.medianHoldingSeconds,20);assert.equal(w1.p90HoldingSeconds,28);
 assert.equal(w2.averageHoldingSeconds,30);assert.equal(r.matches.length,3);
});
test("tracks partially exited and still-open amounts separately",()=>{
 const r=analyzeHoldingTimes([ev("W","M","BUY",10,10),ev("W","M","SELL",4,20)]);
 assert.equal(r.summary[0].matchedAmount,4);assert.equal(r.summary[0].openAmount,6);assert.equal(r.summary[0].fullyExited,false);
});
test("does not mix wallet or mint holding lots and ignores unverified events",()=>{
 const r=analyzeHoldingTimes([ev("W","A","BUY",5,1),ev("X","A","SELL",5,2),ev("W","B","SELL",5,3),ev("W","A","BUY",2,4,{classification:"balance-delta-candidate"})]);
 assert.equal(r.summary.length,2);assert.equal(r.summary.find(x=>x.mint==="A").openAmount,5);assert.equal(r.summary.find(x=>x.mint==="B").matchedAmount,0);
});
