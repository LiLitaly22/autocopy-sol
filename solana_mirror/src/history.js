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
