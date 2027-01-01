import test from "node:test";
import assert from "node:assert/strict";
import {buildWalletExitProfiles} from "./src/wallet-exit-profile.js";
const base={classification:"instruction-reconciled",wallet:"W1",mint:"M",tokenAmount:100};
test("learns first-sale timing, partial-sale percentages and full exit timing per wallet",()=>{
 const p=buildWalletExitProfiles([
  {...base,side:"BUY",timeSeconds:100},
  {...base,side:"SELL",timeSeconds:160,tokenAmount:25},
  {...base,side:"SELL",timeSeconds:220,tokenAmount:75}
 ]).W1;
 assert.equal(p.completedPositions,1);
 assert.equal(p.medianFirstSellSeconds,60);
 assert.equal(p.medianFullExitSeconds,120);
 assert.equal(p.averageFirstSaleFractionOfOriginal,0.25);
 assert.equal(p.averageFirstSaleFractionOfRemaining,0.25);
 assert.equal(p.averageSellFractionOfRemaining,0.625);
 assert.equal(p.averageSellCount,2);
});
test("keeps wallet and mint histories separate and ignores unverified candidates",()=>{
 const p=buildWalletExitProfiles([
  {...base,side:"BUY",timeSeconds:100},
  {...base,side:"SELL",timeSeconds:120,tokenAmount:100},
  {...base,wallet:"W2",side:"BUY",timeSeconds:100},
  {...base,wallet:"W2",side:"SELL",timeSeconds:130,tokenAmount:100},
  {...base,wallet:"W3",classification:"balance-delta-candidate",side:"BUY",timeSeconds:100},
  {...base,wallet:"W3",classification:"balance-delta-candidate",side:"SELL",timeSeconds:110}
 ]);
 assert.equal(p.W1.medianFullExitSeconds,20);
 assert.equal(p.W2.medianFullExitSeconds,30);
 assert.equal(p.W3,undefined);
});
test("does not treat an unsold/open position as a completed exit sample",()=>{
 const p=buildWalletExitProfiles([{...base,side:"BUY",timeSeconds:100}]).W1;
 assert.equal(p.completedPositions,0);
 assert.equal(p.medianFirstSellSeconds,null);
 assert.equal(p.medianFullExitSeconds,null);
});
