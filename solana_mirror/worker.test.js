import test from "node:test";
import assert from "node:assert/strict";
import {isSolanaPublicKey,extractEvents} from "./src/index.js";
const W1="Fvg7nexyiy9PtXrEfdrfHX55gzUxnXZC8UbhgtT9sB6e";
const W2="CekgnQ8uXndjwpM2RpSitgr46USTieTNJ3Zs6VkEm3qN";
const W3="Bwdh18LjinKvmaaygPVukBpjisPy1VkrnzKUAYuzHuNc";
const W4="8k1sAmVUjzaZkxqexeYkCPphjcQobYugQeGmCyvKtHNG";
test("validates all four configured addresses as 32-byte base58 public keys",()=>{
 for(const w of [W1,W2,W3,W4])assert.equal(isSolanaPublicKey(w),true,w);
 assert.equal(isSolanaPublicKey("DDaQQV6uaNRApN2F3nJbcJcXYPyoP27jNEpnRJZbGd7F"),true);
});
test("rejects invalid alphabet and wrong decoded key length",()=>{
 assert.equal(isSolanaPublicKey("0".repeat(32)),false);
 assert.equal(isSolanaPublicKey("11111111111111111111111111111111"),true);
 assert.equal(isSolanaPublicKey("1111111111111111111111111111111"),false);
});
test("attributes a buy only to the watched wallet receiving the token",()=>{
 const tx={type:"SWAP",signature:"sig-1",slot:1,timestamp:100,accountData:[{account:W1}],tokenTransfers:[{mint:"MINT",fromUserAccount:"POOL",toUserAccount:W1,tokenAmount:42}]};
 const e=extractEvents(tx,[W1,W2,W3,W4]);assert.equal(e.length,1);assert.equal(e[0].side,"BUY");assert.equal(e[0].wallet,W1);
});
test("attributes a sell only to the watched wallet sending the token",()=>{
 const tx={type:"SWAP",signature:"sig-2",accountData:[W2],tokenTransfers:[{mint:"MINT",fromUserAccount:W2,toUserAccount:"POOL",tokenAmount:7}]};
 const e=extractEvents(tx,[W1,W2,W3,W4]);assert.equal(e.length,1);assert.equal(e[0].side,"SELL");assert.equal(e[0].wallet,W2);
});
test("ignores non-swap transfers and unrelated wallets",()=>{
 const unrelated={type:"SWAP",signature:"sig-3",accountData:["OTHER"],tokenTransfers:[{mint:"MINT",fromUserAccount:"OTHER",toUserAccount:"POOL",tokenAmount:7}]};
 const transfer={type:"TRANSFER",signature:"sig-4",accountData:[W1],tokenTransfers:[{mint:"MINT",fromUserAccount:"POOL",toUserAccount:W1,tokenAmount:7}]};
 assert.equal(extractEvents([unrelated,transfer],[W1,W2,W3,W4]).length,0);
});
