const USDC="EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const API="https://api.jup.ag/swap/v2/order";
const finite=x=>x!==null&&x!==undefined&&x!==""&&Number.isFinite(Number(x));
export async function getJupiterPaperQuote({side,mint,tokenAmount,tokenDecimals,notionalUsd=10,apiKey,fetchImpl=fetch,now=Date.now(),maxQuoteAgeMs=5000,maxPriceImpactPct=2}){
 if(!apiKey)return {ok:false,reason:"JUPITER_API_KEY is not configured"};
 if(!mint||!Number.isInteger(Number(tokenDecimals))||Number(tokenDecimals)<0||Number(tokenDecimals)>18)return {ok:false,reason:"Token mint or decimals are invalid"};
 if(!["BUY","SELL"].includes(side))return {ok:false,reason:"Side must be BUY or SELL"};
 let inputMint,outputMint,amount;
 if(side==="BUY"){
  if(!finite(notionalUsd)||Number(notionalUsd)<=0)return {ok:false,reason:"Buy notional is invalid"};
  inputMint=USDC;outputMint=mint;amount=String(Math.floor(Number(notionalUsd)*1e6));
 }else{
  if(!finite(tokenAmount)||Number(tokenAmount)<=0)return {ok:false,reason:"Sell token amount is invalid"};
  inputMint=mint;outputMint=USDC;amount=String(Math.floor(Number(tokenAmount)*10**Number(tokenDecimals)));
 }
 if(!/^\\d+$/.test(amount)||BigInt(amount)<=0n)return {ok:false,reason:"Exact quote amount is invalid"};
 const url=new URL(API);url.searchParams.set("inputMint",inputMint);url.searchParams.set("outputMint",outputMint);url.searchParams.set("amount",amount);
 const started=now;let response,data;
 try{response=await fetchImpl(url.toString(),{headers:{"x-api-key":apiKey}});data=await response.json();}
 catch(error){return {ok:false,reason:"Jupiter quote request failed",detail:String(error)};}
 if(!response.ok)return {ok:false,reason:"Jupiter quote rejected",status:response.status,detail:data};
 const receivedAt=Date.now(),age=Math.max(0,receivedAt-started);
 if(!Array.isArray(data.routePlan)||data.routePlan.length===0)return {ok:false,reason:"No Jupiter route exists for this exact amount"};
 const impact=finite(data.priceImpact)?Number(data.priceImpact):finite(data.priceImpactPct)?Number(data.priceImpactPct)*100:null;
 if(impact===null||impact<0||impact>maxPriceImpactPct)return {ok:false,reason:"Quote price impact is missing or exceeds configured limit",priceImpactPct:impact};
 const inputUsd=finite(data.inUsdValue)?Number(data.inUsdValue):side==="BUY"?Number(amount)/1e6:null;
 const outputUsd=finite(data.outUsdValue)?Number(data.outUsdValue):side==="SELL"&&finite(data.outAmount)?Number(data.outAmount)/1e6:null;
 const tokenOut=side==="BUY"?Number(data.outAmount)/10**Number(tokenDecimals):null;
 const tokenIn=side==="SELL"?Number(amount)/10**Number(tokenDecimals):null;
 const priceUsd=side==="BUY"?(inputUsd>0&&tokenOut>0?inputUsd/tokenOut:null):(outputUsd>0&&tokenIn>0?outputUsd/tokenIn:null);
 if(!finite(priceUsd)||Number(priceUsd)<=0)return {ok:false,reason:"Jupiter quote did not provide a reliable USD unit price"};
 if(age>maxQuoteAgeMs)return {ok:false,reason:"Jupiter quote exceeded maximum age",quoteAgeMs:age};
 return {ok:true,sellable:true,side,mint,priceUsd:Number(priceUsd),priceImpactPct:impact,quoteAgeMs:age,source:"jupiter-swap-v2-order",routePlan:data.routePlan,inputAmount:amount,outputAmount:data.outAmount,inputUsdValue:inputUsd,outputUsdValue:outputUsd,contextSlot:data.contextSlot??null,quotedAt:receivedAt};
}
