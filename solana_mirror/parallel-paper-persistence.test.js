import test from "node:test";
import assert from "node:assert/strict";
import {rebuildParallelPaperSnapshot} from "./src/parallel-paper-persistence.js";
function fakeDb(){
 const calls=[];
 const statement=(sql,values=[])=>({sql,values,run:async()=>{calls.push({kind:"run",sql,values});return {success:true};}});
 return {calls,prepare(sql){return {bind(...values){return statement(sql,values);},run:async()=>{calls.push({kind:"run",sql,values:[]});return {success:true};}};},batch:async statements=>{calls.push({kind:"batch",statements});return statements.map(()=>({success:true}));}};
}
test("persists a complete 158-account snapshot and only then activates it",async()=>{
 const db=fakeDb(),wallets=Array.from({length:13},(_,i)=>"wallet-"+i);
 const r=await rebuildParallelPaperSnapshot(db,[],wallets,{runId:"run-1",nowSeconds:100});
 assert.equal(r.accountCount,158);assert.equal(r.orderCount,0);
 const accountInserts=db.calls.flatMap(x=>x.statements||[]).filter(x=>x.sql.startsWith("INSERT INTO parallel_paper_accounts"));
 assert.equal(accountInserts.length,158);
 const final=db.calls.at(-1);assert.equal(final.kind,"batch");assert.ok(final.statements.some(x=>x.sql.includes("status='READY'")));
 assert.ok(final.statements.some(x=>x.sql.includes("parallel_paper_active_run")));
});
test("persists paper orders with source signatures and simulated fill details",async()=>{
 const db=fakeDb(),events=[{classification:"instruction-reconciled",type:"BUY",signature:"entry-sig",wallet:"wallet-1",mint:"mint-1",timeSeconds:100,priceUsd:1},{classification:"instruction-reconciled",type:"SELL",signature:"exit-sig",wallet:"wallet-1",mint:"mint-1",timeSeconds:110,priceUsd:1.2,sourceSoldFraction:1}];
 const r=await rebuildParallelPaperSnapshot(db,events,["wallet-1"],{runId:"run-2",nowSeconds:120,config:{feeBps:0,slippageBps:0}});
 assert.ok(r.orderCount>0);
 const inserts=db.calls.flatMap(x=>x.statements||[]).filter(x=>x.sql.startsWith("INSERT INTO parallel_paper_orders"));
 assert.ok(inserts.some(x=>x.values.includes("entry-sig")));
 assert.ok(inserts.some(x=>x.values.includes("exit-sig")));
});
