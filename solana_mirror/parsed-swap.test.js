import test from "node:test";
import assert from "node:assert/strict";
import {normalizeParsedWalletSwap,QUOTE_MINTS} from "./src/parsed-swap.js";
const W="wallet-owner",M="token-mint",S="sig";
function envelope({side="BUY",positionBefore=null}={}){
 const buy=side==="BUY",quote=QUOTE_MINTS.WSOL;
 return {signature:S,parserStatus:"OK",parsed:{
  transactionStatus:"OK",blockTime:1000,slot:99,error:null,
  summary:{type:"swap",parsedData:{protocol:"jupiter",input_mint:buy?quote:M,output_mint:buy?M:quote,in_amount:buy?"1000000000":"5000000",actual_out_amount:buy?"5000000":"1200000000"}},
  instructions:[{programId:"jupiter-program",instructionName:"route",summary:{type:"swap"},decoded:{args:{}}}],
  tokenTransfers:buy?[
   {mint:quote,fromUserAccount:W,toUserAccount:"router",rawTokenAmount:1000000000,decimals:9},
   {mint:M,fromUserAccount:"router",toUserAccount:W,rawTokenAmount:5000000,decimals:6}
  ]:[
   {mint:M,fromUserAccount:W,toUserAccount:"router",rawTokenAmount:2000000,decimals:6},
   {mint:quote,fromUserAccount:"router",toUserAccount:W,rawTokenAmount:1200000000,decimals:9}
  ]
 }};
}
test("normalizes an instruction-decoded wallet BUY using wallet-owned token receipt",()=>{
 const e=normalizeParsedWalletSwap(envelope(),W);
 assert.equal(e.side,"BUY");assert.equal(e.mint,M);assert.equal(e.tokenAmount,5);assert.equal(e.quoteAmount,1);assert.equal(e.priceInQuote,.2);assert.equal(e.classification,"instruction-reconciled");
});
test("normalizes SELL and computes source sold fraction from known pre-sell holding",()=>{
 const e=normalizeParsedWalletSwap(envelope({side:"SELL"}),W,4);
 assert.equal(e.side,"SELL");assert.equal(e.tokenAmount,2);assert.equal(e.sourceSoldFraction,.5);
});
test("rejects unparsed, failed, non-swap, or undecoded transactions",()=>{
 const base=envelope();
 assert.equal(normalizeParsedWalletSwap({...base,parserStatus:"ERROR"},W),null);
 const failed=structuredClone(base);failed.parsed.transactionStatus="ERROR";
 assert.equal(normalizeParsedWalletSwap(failed,W),null);
 const transfer=structuredClone(base);transfer.parsed.summary.type="transfer";
 assert.equal(normalizeParsedWalletSwap(transfer,W),null);
 const undecoded=structuredClone(base);undecoded.parsed.instructions=[{programId:"x",instructionName:null,decoded:null}];
 assert.equal(normalizeParsedWalletSwap(undecoded,W),null);
});
test("rejects token transfers not owned by the watched wallet",()=>{
 const x=envelope();x.parsed.tokenTransfers[1].toUserAccount="another-wallet";
 assert.equal(normalizeParsedWalletSwap(x,W),null);
});
test("does not invent USD prices for SOL-quoted historical swaps",()=>{
 const e=normalizeParsedWalletSwap(envelope(),W);
 assert.equal(e.priceUsd,null);
});
