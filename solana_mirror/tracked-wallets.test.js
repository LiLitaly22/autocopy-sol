import test from "node:test";
import assert from "node:assert/strict";
import targets from "./tracked-wallets.json" with { type: "json" };
test("research manifest contains exactly three unique valid-looking Solana public keys",()=>{
 assert.equal(targets.wallets.length,3);
 const addresses=targets.wallets.map(x=>x.address);
 assert.equal(new Set(addresses).size,3);
 for(const address of addresses)assert.match(address,/^[1-9A-HJ-NP-Za-km-z]{32,44}$/);
});
test("manifest excludes the user's separately identified DD wallet",()=>{
 assert.ok(targets.wallets.every(x=>x.address!=="DDaQQV6uaNRApN2F3nJbcJcXYPyoP27jNEpnRJZbGd7F"));
});
