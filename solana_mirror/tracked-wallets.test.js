import test from "node:test";
import assert from "node:assert/strict";
import targets from "./tracked-wallets.json" with { type: "json" };
test("research manifest contains 13 unique full Solana public-key candidates",()=>{
 assert.equal(targets.wallets.length,13);
 const addresses=targets.wallets.map(x=>x.address);
 assert.equal(new Set(addresses).size,13);
 for(const address of addresses)assert.match(address,/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
});
test("manifest excludes the user's separately identified DD wallet",()=>{
 assert.ok(targets.wallets.every(x=>!x.address.startsWith("DD")));
});
test("every candidate has a label and provenance",()=>{
 assert.ok(targets.wallets.every(x=>x.label&&x.source));
});
