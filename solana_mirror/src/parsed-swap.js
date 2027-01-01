const WSOL="So11111111111111111111111111111111111111112";
const USDC="EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const USDT="Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";
const QUOTES=new Set([WSOL,USDC,USDT]);
const amountOf=t=>{
 const raw=t?.rawTokenAmount?.tokenAmount??t?.rawTokenAmount??t?.tokenAmount??t?.amount;
 const decimals=Number(t?.rawTokenAmount?.decimals??t?.decimals??0);
 const n=Number(raw);
 return Number.isFinite(n)&&n>=0?n/10**decimals:0;
};
const sumTransfers=(transfers,predicate,mint)=>transfers.filter(t=>t.mint===mint&&predicate(t)).reduce((s,t)=>s+amountOf(t),0);
export function normalizeParsedWalletSwap(envelope,wallet,positionBefore=null){
 if(!envelope||envelope.parserStatus!=="OK"||!wallet)return null;
 const p=envelope.parsed||{};
 if(p.transactionStatus!=="OK"||p.error||p.summary?.type!=="swap"||!Array.isArray(p.instructions)||!p.instructions.length)return null;
 const d=p.summary.parsedData||{},inputMint=d.input_mint,outputMint=d.output_mint;
 if(!inputMint||!outputMint)return null;
 const inputIsQuote=QUOTES.has(inputMint),outputIsQuote=QUOTES.has(outputMint);
 if(inputIsQuote===outputIsQuote)return null;
 const side=inputIsQuote?"BUY":"SELL",mint=inputIsQuote?outputMint:inputMint;
 const transfers=p.tokenTransfers||[];
 const tokenAmount=sumTransfers(transfers,side==="BUY"?t=>t.toUserAccount===wallet:t=>t.fromUserAccount===wallet,mint);
 if(!(tokenAmount>0))return null;
 const quoteMint=inputIsQuote?inputMint:outputMint;
 const quoteRaw=side==="BUY"?d.in_amount:d.actual_out_amount;
 const quoteDecimals=quoteMint===WSOL?9:6;
 const quoteAmount=Number(quoteRaw)/10**quoteDecimals;
 if(!Number.isFinite(quoteAmount)||quoteAmount<=0)return null;
 const sourceSoldFraction=side==="SELL"&&Number.isFinite(Number(positionBefore))&&Number(positionBefore)>0
  ?tokenAmount/Number(positionBefore):null;
 if(side==="SELL"&&sourceSoldFraction!==null&&(sourceSoldFraction>1.0001||sourceSoldFraction<=0))return null;
 const recognizedInstruction=p.instructions.some(i=>i?.summary?.type==="swap"||(i?.decoded&&/swap/i.test(i.instructionName||"")));
 if(!recognizedInstruction)return null;
 const blockTime=Number(p.blockTime);
 return {
  signature:envelope.signature,wallet,mint,side,tokenAmount,tokenDecimals:Number(transfers.find(t=>t.mint===mint)?.rawTokenAmount?.decimals??transfers.find(t=>t.mint===mint)?.decimals??0),quoteMint,quoteAmount,
  priceInQuote:quoteAmount/tokenAmount,priceUsd:quoteMint===USDC||quoteMint===USDT?quoteAmount/tokenAmount:null,
  sourceSoldFraction,blockTime:Number.isFinite(blockTime)?blockTime:null,
  slot:Number(p.slot)||null,protocol:d.protocol||null,
  classification:"instruction-reconciled",parser:"helius-parsed-events",
 };
}
export const QUOTE_MINTS={WSOL,USDC,USDT};
