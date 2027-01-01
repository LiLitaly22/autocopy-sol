// Fail-closed readiness gate for a future live executor.
// This module never signs, submits, or holds wallet secrets.
export const DEFAULT_LIVE_POLICY=Object.freeze({
 enabled:false,
 ownerWallet:"",
 maxOrderUsd:5,
 maxDailyLossUsd:20,
 maxOpenPositions:3,
 maxPriceImpactPct:1,
 maxSlippageBps:100,
 maxSignalAgeSeconds:10,
 requireFinalizedSource:true,
});
export function evaluateLiveOrderEligibility({event,quote,ownerWallet,policy=DEFAULT_LIVE_POLICY,nowSeconds=Math.floor(Date.now()/1000),dailyLossUsd=0,openPositions=0}){
 const reject=reason=>({ok:false,reason,mode:"live-disabled-until-explicitly-configured"});
 if(policy.enabled!==true)return reject("Live trading is disabled. Explicit owner authorization and deployment configuration are required.");
 if(!policy.ownerWallet||!ownerWallet||policy.ownerWallet!==ownerWallet)return reject("Configured owner wallet does not exactly match the designated trading wallet.");
 if(!event||event.classification!=="instruction-reconciled"||event.finality!=="finalized")return reject("Source swap must be instruction-reconciled and finalized.");
 if(!event.signature||!event.wallet||!event.mint||!["BUY","SELL"].includes(event.side))return reject("Source swap identity is incomplete.");
 if(!Number.isFinite(event.blockTime)||nowSeconds-event.blockTime>policy.maxSignalAgeSeconds||event.blockTime>nowSeconds+5)return reject("Source signal is stale.");
 if(!quote||quote.sellable!==true||!quote.routePlan?.length||!Number.isFinite(quote.outUsdValue)||quote.outUsdValue<=0)return reject("No fresh executable route for this wallet's exact order size.");
 if(!Number.isFinite(quote.priceImpactPct)||quote.priceImpactPct>policy.maxPriceImpactPct)return reject("Price impact exceeds the configured live limit.");
 if(!Number.isFinite(quote.slippageBps)||quote.slippageBps>policy.maxSlippageBps)return reject("Quote slippage exceeds the configured live limit.");
 if(!Number.isFinite(quote.orderUsd)||quote.orderUsd<=0||quote.orderUsd>policy.maxOrderUsd)return reject("Order exceeds the configured per-trade notional cap.");
 if(!Number.isFinite(dailyLossUsd)||dailyLossUsd>=policy.maxDailyLossUsd)return reject("Daily loss limit reached; live execution is locked.");
 if(!Number.isInteger(openPositions)||openPositions>=policy.maxOpenPositions)return reject("Maximum open positions reached.");
 if(event.side==="SELL"&&(!Number.isFinite(event.sourceTokenBefore)||!Number.isFinite(event.sourceTokenSold)||event.sourceTokenBefore<=0||event.sourceTokenSold<=0))return reject("Cannot safely size source wallet's partial sell.");
 return {ok:true,mode:"live-eligible-after-separate-executor-review",ownerWallet,mint:event.mint,side:event.side,sourceSignature:event.signature,orderUsd:quote.orderUsd,sourceSellFraction:event.side==="SELL"?Math.min(1,event.sourceTokenSold/event.sourceTokenBefore):null};
}
