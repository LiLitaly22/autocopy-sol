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
