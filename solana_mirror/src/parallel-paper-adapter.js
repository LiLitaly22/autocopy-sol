// Converts reconciled source swaps plus fresh Jupiter quote marks into replay-lab events.
export function toParallelLabEvent(source,quote,{activeLeaderWallet=null,buyPressureRatio=null}={}){
 if(!source||source.classification!=="instruction-reconciled"||!source.signature||!source.wallet||!source.mint)return null;
 if(!quote||quote.sellable!==true||!Number.isFinite(Number(quote.priceUsd))||Number(quote.priceUsd)<=0)return null;
 if(!Number.isFinite(Number(source.blockTime)))return null;
 if(!["BUY","SELL"].includes(source.side))return null;
 if(source.side==="SELL"&&(!Number.isFinite(Number(source.sourceSoldFraction))||Number(source.sourceSoldFraction)<=0||Number(source.sourceSoldFraction)>1.0001))return null;
 return {
  type:source.side,classification:"instruction-reconciled",signature:source.signature,
  wallet:source.wallet,mint:source.mint,timeSeconds:Number(source.blockTime),
  slot:Number(source.slot)||0,priceUsd:Number(quote.priceUsd),
  sourceSoldFraction:source.sourceSoldFraction===null?null:Number(source.sourceSoldFraction),
  activeLeaderWallet,buyPressureRatio,quoteSource:quote.source||"jupiter-swap-v2-order",
  quoteAgeMs:Number(quote.quoteAgeMs)||0,priceImpactPct:Number(quote.priceImpactPct)||0,
 };
}
export function buildParallelMark(mint,timeSeconds,quote){
 if(!mint||!Number.isFinite(Number(timeSeconds))||!quote?.sellable||!Number.isFinite(Number(quote.priceUsd))||Number(quote.priceUsd)<=0)return null;
 return {type:"MARK",classification:"instruction-reconciled",mint,timeSeconds:Number(timeSeconds),priceUsd:Number(quote.priceUsd),quoteSource:quote.source||"jupiter-swap-v2-order",quoteAgeMs:Number(quote.quoteAgeMs)||0};
}
