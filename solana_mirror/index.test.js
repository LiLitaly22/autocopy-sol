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

const USDC="EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const {extractSwapBalanceDeltas}=await import("./src/index.js");
function balanceTx({signature="balance-swap",wallet=A,tokenMint=M1,preToken=0,postToken=1000000,preUsdc=50000000,postUsdc=0,preSol=1000000000,postSol=900000000,fee=5000}={}){
 return {signature,slot:10,blockTime:100,transaction:{signatures:[signature],message:{accountKeys:[wallet]}},meta:{err:null,fee,preBalances:[preSol],postBalances:[postSol],preTokenBalances:[{owner:wallet,mint:tokenMint,uiTokenAmount:{amount:String(preToken),decimals:6}},{owner:wallet,mint:USDC,uiTokenAmount:{amount:String(preUsdc),decimals:6}}],postTokenBalances:[{owner:wallet,mint:tokenMint,uiTokenAmount:{amount:String(postToken),decimals:6}},{owner:wallet,mint:USDC,uiTokenAmount:{amount:String(postUsdc),decimals:6}}]}};
}
test("reconstructs a BUY from opposing token and USDC balance deltas",()=>{
 const e=extractSwapBalanceDeltas(balanceTx(),A);
 assert.equal(e.length,1);assert.equal(e[0].side,"BUY");assert.equal(e[0].tokenAmount,1);assert.equal(e[0].quoteMint,USDC);assert.equal(e[0].quoteAmount,50);assert.equal(e[0].feeLamports,5000);assert.equal(e[0].classification,"balance-delta-candidate");assert.equal(e[0].needsInstructionReconciliation,true);
});
test("reconstructs a SELL from opposing token and SOL balance deltas",()=>{
 const tx=balanceTx({signature:"sell",preToken:1000000,postToken:0,preUsdc:0,postUsdc:0,preSol:900000000,postSol:1000000000});
 const e=extractSwapBalanceDeltas(tx,A);
 assert.equal(e.length,1);assert.equal(e[0].side,"SELL");assert.equal(e[0].quoteAmount,0.100005); // gross SOL proceeds reconstructed before the separately recorded fee
 assert.equal(e[0].feeLamports,5000);
});
test("does not classify a one-sided token transfer as a swap",()=>{
 const tx=balanceTx({preUsdc:0,postUsdc:0,preSol:1000000000,postSol:1000000000});
 assert.deepEqual(extractSwapBalanceDeltas(tx,A),[]);
});
test("does not parse failed or unrelated wallet transactions",()=>{
 const failed=balanceTx();failed.meta.err={InstructionError:[0,"Custom"]};
 const unrelated=balanceTx();unrelated.transaction.message.accountKeys=[B];
 assert.deepEqual(extractSwapBalanceDeltas(failed,A),[]);
 assert.deepEqual(extractSwapBalanceDeltas(unrelated,A),[]);
});

test("recognizes wrapped SOL token-account deltas as quote asset",()=>{
 const WSOL="So11111111111111111111111111111111111111112";
 const tx=balanceTx({preUsdc:0,postUsdc:0,preSol:1000000000,postSol:1000000000});
 tx.meta.preTokenBalances.push({owner:A,mint:WSOL,uiTokenAmount:{amount:"250000000",decimals:9}});
 tx.meta.postTokenBalances.push({owner:A,mint:WSOL,uiTokenAmount:{amount:"150000000",decimals:9}});
 const e=extractSwapBalanceDeltas(tx,A);
 assert.equal(e.length,1);assert.equal(e[0].side,"BUY");assert.equal(e[0].quoteMint,WSOL);assert.equal(e[0].quoteAmount,0.1);
});

test("does not assign one quote-asset delta to multiple traded mints",()=>{
 const tx=balanceTx({preUsdc:100000000,postUsdc:0});
 tx.meta.preTokenBalances.push({owner:A,mint:M2,uiTokenAmount:{amount:"5000000",decimals:6}});
 tx.meta.postTokenBalances.push({owner:A,mint:M2,uiTokenAmount:{amount:"0",decimals:6}});
 assert.deepEqual(extractSwapBalanceDeltas(tx,A),[]);
});
test("supports Helius parsed account-key objects",()=>{
 const tx=balanceTx();
 tx.transaction.message.accountKeys=[{pubkey:A,signer:true,writable:true}];
 const e=extractSwapBalanceDeltas(tx,A);
 assert.equal(e.length,1);assert.equal(e[0].wallet,A);
});
test("aggregates multiple associated token accounts for the same mint",()=>{
 const tx=balanceTx({preToken:1000000,postToken:3000000});
 tx.meta.preTokenBalances.push({owner:A,mint:M1,uiTokenAmount:{amount:"2000000",decimals:6}});
 tx.meta.postTokenBalances.push({owner:A,mint:M1,uiTokenAmount:{amount:"4000000",decimals:6}});
 const e=extractSwapBalanceDeltas(tx,A);
 assert.equal(e.length,1);assert.equal(e[0].tokenAmount,4);
});
