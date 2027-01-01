// Helius historical sync helpers. Never infer a swap from a one-sided transfer.
const QUOTE_MINTS=new Set([
 "So11111111111111111111111111111111111111112",
 "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
 "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"
]);
const pubkey=x=>typeof x==="string"?x:(x?.pubkey||x?.toBase58?.()||"");
export async function* paginateAddressHistory(rpcCall,address,{limit=100,sortOrder="asc",status="succeeded",tokenAccounts="balanceChanged",maxPages=10000}={}){
 if(!address)throw new Error("address is required");
 let paginationToken=null,pages=0;
 do{
  if(++pages>maxPages)throw new Error("history pagination exceeded maxPages");
  const config={transactionDetails:"full",maxSupportedTransactionVersion:1,sortOrder,limit,filters:{status,tokenAccounts},...(paginationToken?{paginationToken}:{})};
  const result=await rpcCall("getTransactionsForAddress",[address,config]);
  if(!result||!Array.isArray(result.data))throw new Error("invalid Helius history response");
  yield result.data;
  paginationToken=result.paginationToken??null;
 }while(paginationToken);
}
export function extractWalletBalanceChanges(tx,wallet,{quoteMints=[...QUOTE_MINTS]}={}){
 const meta=tx?.meta;if(!meta||meta.err) return {ok:false,reason:"missing or failed transaction metadata",changes:[]};
 const message=tx.transaction?.message||tx.message||{};
 const keys=(message.accountKeys||tx.accountKeys||[]).map(pubkey);
 const walletIndex=keys.indexOf(wallet);
 const pre=meta.preTokenBalances||[],post=meta.postTokenBalances||[];
 const byMint=new Map();
 for(const b of pre){if(b.owner!==wallet)continue;const x=byMint.get(b.mint)||{mint:b.mint,pre:0,post:0,decimals:b.uiTokenAmount?.decimals??0};x.pre+=Number(b.uiTokenAmount?.amount||0);byMint.set(b.mint,x);}
 for(const b of post){if(b.owner!==wallet)continue;const x=byMint.get(b.mint)||{mint:b.mint,pre:0,post:0,decimals:b.uiTokenAmount?.decimals??0};x.post+=Number(b.uiTokenAmount?.amount||0);x.decimals=b.uiTokenAmount?.decimals??x.decimals;byMint.set(b.mint,x);}
 const changes=[...byMint.values()].map(x=>({mint:x.mint,rawDelta:x.post-x.pre,decimals:x.decimals,uiDelta:(x.post-x.pre)/10**x.decimals})).filter(x=>x.rawDelta!==0);
 let solDeltaLamports=null;
 if(walletIndex>=0&&meta.preBalances?.[walletIndex]!=null&&meta.postBalances?.[walletIndex]!=null){
  solDeltaLamports=Number(meta.postBalances[walletIndex])-Number(meta.preBalances[walletIndex]);
  if(meta.fee!=null)solDeltaLamports+=Number(meta.fee); // remove network fee from wallet's net flow
 }
 const qset=new Set(quoteMints),negative=changes.filter(x=>x.rawDelta<0),positive=changes.filter(x=>x.rawDelta>0);
 const quoteChanges=changes.filter(x=>qset.has(x.mint));
 const nonQuoteChanges=changes.filter(x=>!qset.has(x.mint));
 const programIds=[...(message.instructions||[]),...(meta.innerInstructions||[]).flatMap(x=>x.instructions||[])].map(ix=>ix.programId||keys[ix.programIdIndex]||null).filter(Boolean);
 const signature=tx.transaction?.signatures?.[0]||tx.signature||null;
 return {ok:true,signature,slot:tx.slot??null,blockTime:tx.blockTime??null,wallet,changes,solDeltaLamports,programIds,swapCandidate:negative.length>0&&positive.length>0,quoteAssetChanges:quoteChanges,nonQuoteAssetChanges:nonQuoteChanges,classification:negative.length>0&&positive.length>0?"multi-asset balance change; decode instructions before labeling swap":changes.length===1?"single-asset movement; likely transfer or incomplete data":"no token balance changes"};
}
export function buildRotationCandidates(wallet,walletEvents,{quoteMints=[...QUOTE_MINTS],windowSeconds=3600}={}){
 const quotes=new Set(quoteMints),events=[...walletEvents].filter(e=>e.wallet===wallet&&e.signature&&e.mint&&Number.isFinite(Number(e.blockTime))).sort((a,b)=>Number(a.blockTime)-Number(b.blockTime));
 const out=[];let sale=null;
 for(const e of events){
  const quote=e.quoteMint||null;
  if(e.side==="SELL"&&quote&&quotes.has(quote)&&Number(e.quoteUsd)>0){sale=e;continue;}
  if(e.side==="BUY"&&sale&&Number(e.blockTime)>=Number(sale.blockTime)&&Number(e.blockTime)-Number(sale.blockTime)<=windowSeconds){
   if(!e.quoteMint||e.quoteMint===sale.quoteMint){out.push({wallet,fromMint:sale.mint,toMint:e.mint,quoteMint:sale.quoteMint,priorSaleUsd:Number(sale.quoteUsd),secondsBetween:Number(e.blockTime)-Number(sale.blockTime),saleSignature:sale.signature,buySignature:e.signature,confidence:"candidate-only"});sale=null;}
  }
 }
 return out;
}


// Historical holding-time analysis for successful, instruction-reconciled swaps.
// A sell is matched FIFO to the same wallet's prior buys of the exact mint.
// Transfers, failed swaps and provisional balance-delta candidates must be excluded upstream.
export function analyzeHoldingTimes(events){
 const rows=[...(events||[])].filter(e=>e&&e.classification==="instruction-reconciled"&&e.status!=="failed"&&e.wallet&&e.mint&&["BUY","SELL"].includes(e.side)&&Number(e.tokenAmount)>0&&Number.isFinite(Number(e.blockTime))).sort((a,b)=>Number(a.blockTime)-Number(b.blockTime)||(Number(a.slot)||0)-(Number(b.slot)||0));
 const lots=new Map(),stats=new Map(),matches=[];
 const key=(wallet,mint)=>wallet+"|"+mint;
 for(const e of rows){
  const k=key(e.wallet,e.mint);
  if(!stats.has(k))stats.set(k,{wallet:e.wallet,mint:e.mint,buyCount:0,sellCount:0,boughtAmount:0,soldAmount:0,matchedAmount:0,openAmount:0,holdingSeconds:[],firstBuyAt:null,lastSellAt:null});
  const s=stats.get(k);
  if(e.side==="BUY"){
   s.buyCount++;s.boughtAmount+=Number(e.tokenAmount);s.firstBuyAt??=Number(e.blockTime);
   const q=lots.get(k)||[];q.push({remaining:Number(e.tokenAmount),boughtAt:Number(e.blockTime),buySignature:e.signature||null});lots.set(k,q);
  }else{
   s.sellCount++;s.soldAmount+=Number(e.tokenAmount);s.lastSellAt=Number(e.blockTime);
   let remain=Number(e.tokenAmount);const q=lots.get(k)||[];
   while(remain>1e-12&&q.length){
    const lot=q[0],amount=Math.min(remain,lot.remaining),seconds=Math.max(0,Number(e.blockTime)-lot.boughtAt);
    matches.push({wallet:e.wallet,mint:e.mint,buySignature:lot.buySignature,sellSignature:e.signature||null,amount,holdingSeconds:seconds});
    s.matchedAmount+=amount;s.holdingSeconds.push(seconds);lot.remaining-=amount;remain-=amount;if(lot.remaining<=1e-12)q.shift();
   }
   lots.set(k,q);
  }
 }
 const quantile=(a,p)=>{if(!a.length)return null;const x=[...a].sort((m,n)=>m-n),i=(x.length-1)*p,lo=Math.floor(i),hi=Math.ceil(i);return x[lo]+(x[hi]-x[lo])*(i-lo);};
 const perWallet=new Map();
 const summary=[...stats.values()].map(s=>{
  s.openAmount=(lots.get(key(s.wallet,s.mint))||[]).reduce((n,l)=>n+l.remaining,0);
  s.exitCoverage=s.boughtAmount?Math.min(1,s.matchedAmount/s.boughtAmount):0;
  s.averageHoldingSeconds=s.holdingSeconds.length?s.holdingSeconds.reduce((a,b)=>a+b,0)/s.holdingSeconds.length:null;
  s.medianHoldingSeconds=quantile(s.holdingSeconds,.5);s.p90HoldingSeconds=quantile(s.holdingSeconds,.9);
  s.fullyExited=s.openAmount<=Math.max(1e-9,s.boughtAmount*1e-8);
  const w=perWallet.get(s.wallet)||{wallet:s.wallet,tokenPositions:0,closedMatchedLots:0,totalMatchedAmount:0,totalOpenAmount:0,weightedHoldingSeconds:0,holdingTimes:[]};
  w.tokenPositions++;w.closedMatchedLots+=s.holdingSeconds.length;w.totalMatchedAmount+=s.matchedAmount;w.totalOpenAmount+=s.openAmount;
  for(let i=0;i<s.holdingSeconds.length;i++){w.weightedHoldingSeconds+=s.holdingSeconds[i];w.holdingTimes.push(s.holdingSeconds[i]);}
  perWallet.set(s.wallet,w);delete s.holdingSeconds;return s;
 });
 const wallets=[...perWallet.values()].map(w=>({...w,averageHoldingSeconds:w.holdingTimes.length?w.weightedHoldingSeconds/w.holdingTimes.length:null,medianHoldingSeconds:quantile(w.holdingTimes,.5),p90HoldingSeconds:quantile(w.holdingTimes,.9),fullyExitedPositions:summary.filter(s=>s.wallet===w.wallet&&s.fullyExited).length,deleteHoldingTimes:undefined})).map(({deleteHoldingTimes,...w})=>w);
 return {summary,wallets,matches,method:"FIFO matched successful buys to later successful sells by exact wallet and mint; holding times are matched-lot durations, not guaranteed future exit times."};
}
