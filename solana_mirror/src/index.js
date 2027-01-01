const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
const safeEq=(a,b)=>{if(!a||!b||a.length!==b.length)return false;let x=0;for(let i=0;i<a.length;i++)x|=a.charCodeAt(i)^b.charCodeAt(i);return x===0;};
const B58="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function isSolanaPublicKey(value){
 if(typeof value!=="string"||value.length<32||value.length>44)return false;
 let n=0n;for(const ch of value){const d=B58.indexOf(ch);if(d<0)return false;n=n*58n+BigInt(d);}
 let bytes=0;while(n>0n){bytes++;n>>=8n;}
 for(const ch of value){if(ch!=="1")break;bytes++;}
 return bytes===32;
}
export function extractEvents(payload,trackedWallets){
 const txs=Array.isArray(payload)?payload:[payload],out=[];
 for(const tx of txs){
  if(!tx||tx.transactionError||String(tx.type||"").toUpperCase()!=="SWAP")continue;
  const sig=tx.signature||tx.transaction?.signatures?.[0];if(!sig)continue;
  const keys=tx.accountData||tx.accountKeys||tx.transaction?.message?.accountKeys||[];
  const touched=new Set(keys.map(k=>typeof k==="string"?k:(k.account||k.pubkey||k.key||"")));
  const transfers=tx.tokenTransfers||tx.events?.tokenTransfers||[];
  for(const wallet of trackedWallets){
   if(!touched.has(wallet)&&!transfers.some(t=>t.fromUserAccount===wallet||t.toUserAccount===wallet||t.userAccount===wallet||t.owner===wallet))continue;
   for(const t of transfers){
    const mint=t.mint||t.tokenMint;if(!mint)continue;
    const from=t.fromUserAccount||t.fromOwner||null,to=t.toUserAccount||t.toOwner||null;
    const side=to===wallet&&from!==wallet?"BUY":from===wallet&&to!==wallet?"SELL":"UNKNOWN";
    const amount=Number(t.tokenAmount??t.amount??0);if(side==="UNKNOWN"||!Number.isFinite(amount)||amount<=0)continue;
    out.push({signature:sig,wallet,mint,side,amount,slot:tx.slot??null,blockTime:tx.timestamp??tx.blockTime??null,source:tx.source||"helius",raw:tx});
   }
  }
 }
 return out;
}

const USDC_MINT="EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const WSOL_MINT="So11111111111111111111111111111111111111112";
const accountKeyValue=k=>typeof k==="string"?k:(k?.pubkey||k?.toBase58?.()||"");
export function extractSwapBalanceDeltas(entry,wallet){
 const tx=entry?.transaction?entry:{transaction:entry};
 const transaction=tx.transaction||{},meta=tx.meta||transaction.meta;
 if(!meta||meta.err||!transaction.message)return [];
 const keys=(transaction.message.accountKeys||[]).map(accountKeyValue);
 const walletIndex=keys.indexOf(wallet);if(walletIndex<0)return [];
 const pre=meta.preTokenBalances||[],post=meta.postTokenBalances||[];
 const deltas=new Map();
 for(const b of [...pre,...post]){
  if(b.owner!==wallet||!b.mint)continue;
  const k=b.mint;
  if(!deltas.has(k))deltas.set(k,{pre:0n,post:0n,decimals:Number(b.uiTokenAmount?.decimals??b.decimals??0)});
 }
 for(const b of pre)if(b.owner===wallet&&deltas.has(b.mint))deltas.get(b.mint).pre+=BigInt(b.uiTokenAmount?.amount??"0");
 for(const b of post)if(b.owner===wallet&&deltas.has(b.mint))deltas.get(b.mint).post+=BigInt(b.uiTokenAmount?.amount??"0");
 const nativePre=Number(meta.preBalances?.[walletIndex]??0),nativePost=Number(meta.postBalances?.[walletIndex]??0);
 const fee=Number(meta.fee??0);
 const nativeDelta=nativePost-nativePre+fee;
 const events=[];
 // A single wallet transaction can touch multiple non-quote mints (for example,
 // token-to-token routes). The aggregate SOL/USDC delta cannot be safely assigned
 // to each mint, so retain those transactions as raw history for instruction parsing.
 const tradedMints=[...deltas.entries()].filter(([mint,d])=>mint!==USDC_MINT&&mint!==WSOL_MINT&&d.post!==d.pre);
 if(tradedMints.length!==1)return [];
 for(const [mint,d] of tradedMints){
  const rawDelta=d.post-d.pre;if(rawDelta===0n)continue;
  const amount=Number(rawDelta<0n?-rawDelta:rawDelta)/10**d.decimals;
  const tokenDirection=rawDelta>0n?"BUY":"SELL";
  let quoteMint=null,quoteAmount=0;
  const usdc=deltas.get(USDC_MINT);
  if(usdc){
   const usdcDelta=usdc.post-usdc.pre;
   if((tokenDirection==="BUY"&&usdcDelta<0n)||(tokenDirection==="SELL"&&usdcDelta>0n)){
    quoteMint=USDC_MINT;quoteAmount=Number(usdcDelta<0n?-usdcDelta:usdcDelta)/10**usdc.decimals;
   }
  }
  const wsol=deltas.get(WSOL_MINT);
  if(!quoteMint&&wsol){
   const wsolDelta=wsol.post-wsol.pre;
   if((tokenDirection==="BUY"&&wsolDelta<0n)||(tokenDirection==="SELL"&&wsolDelta>0n)){
    quoteMint=WSOL_MINT;quoteAmount=Number(wsolDelta<0n?-wsolDelta:wsolDelta)/10**wsol.decimals;
   }
  }
  if(!quoteMint&&((tokenDirection==="BUY"&&nativeDelta<0)||(tokenDirection==="SELL"&&nativeDelta>0))){
   quoteMint=WSOL_MINT;quoteAmount=Math.abs(nativeDelta)/1e9;
  }
  if(!quoteMint)continue; // transfers and one-sided token movements are not trades
  events.push({signature:entry.signature||transaction.signatures?.[0]||null,wallet,mint,side:tokenDirection,tokenAmount:amount,quoteMint,quoteAmount,quoteUsd:null,feeLamports:fee,classification:"balance-delta-candidate",needsInstructionReconciliation:true,slot:entry.slot??null,blockTime:entry.blockTime??null,source:"helius-rpc-balance-delta",raw:entry});
 }
 return events;
}

async function trackedWalletAddresses(env){
 const rows=await env.DB.prepare("SELECT address FROM tracked_wallets WHERE enabled=1 ORDER BY added_at,address").all();
 const db=(rows.results||[]).map(x=>x.address).filter(Boolean);
 const configured=(env.TRACKED_WALLETS||"").split(",").map(x=>x.trim()).filter(Boolean);
 return [...new Set(db.length?db:configured)];
}
export default {async fetch(req,env){
 const url=new URL(req.url);
 if(req.method==="GET"&&url.pathname==="/health")return json({ok:true,service:"solana-smart-money-mirror",mode:"paper-only"});
 if(req.method==="GET"&&url.pathname==="/status"){
  const count=await env.DB.prepare("SELECT COUNT(*) n FROM observed_swaps").first();
  const wallets=await env.DB.prepare("SELECT address,label,enabled FROM tracked_wallets ORDER BY label").all();
  return json({ok:true,mode:"paper-only",observed_swaps:count?.n||0,wallets:wallets.results||[]});
 }
 if(req.method==="GET"&&url.pathname==="/research/backfill-status"){
  const states=await env.DB.prepare("SELECT wallet,pagination_token,completed,pages_synced,transactions_synced,updated_at FROM wallet_sync_state ORDER BY wallet").all();
  return json({ok:true,mode:"historical-read-only",wallets:states.results||[]});
 }
 if(req.method==="GET"&&url.pathname==="/research/wallets"){
  const wallets=await trackedWalletAddresses(env);
  const rows=await env.DB.prepare("SELECT address,label,enabled,added_at FROM tracked_wallets ORDER BY label").all();
  return json({ok:true,count:wallets.length,limit:100,source:(rows.results||[]).length?"d1":"worker-config",wallets:rows.results?.length?rows.results:wallets.map(address=>({address,label:address,enabled:1}))});
 }
 if(req.method==="POST"&&url.pathname==="/admin/wallets"){
  if(!env.ADMIN_SECRET||!safeEq(req.headers.get("authorization")||"","Bearer "+env.ADMIN_SECRET))return json({error:"unauthorized"},401);
  let body;try{body=await req.json();}catch{return json({error:"invalid JSON"},400);}
  const address=String(body.address||"").trim(),label=String(body.label||address).trim().slice(0,80),enabled=body.enabled===false?0:1;
  if(!isSolanaPublicKey(address))return json({error:"address must be a valid 32-byte Solana public key"},400);
  const existing=await env.DB.prepare("SELECT COUNT(*) AS n FROM tracked_wallets WHERE enabled=1").first();
  const already=await env.DB.prepare("SELECT address FROM tracked_wallets WHERE address=?").bind(address).first();
  if(!already&&enabled&&(existing?.n||0)>=100)return json({error:"100-wallet monitoring limit reached"},409);
  await env.DB.prepare("INSERT INTO tracked_wallets(address,label,enabled) VALUES(?,?,?) ON CONFLICT(address) DO UPDATE SET label=excluded.label,enabled=excluded.enabled").bind(address,label,enabled).run();
  return json({ok:true,address,label,enabled,webhookSyncRequired:true,note:"Run POST /admin/sync-helius-webhook to update Helius monitoring."},201);
 }
 if(req.method==="POST"&&url.pathname==="/admin/sync-helius-webhook"){
  if(!env.ADMIN_SECRET||!safeEq(req.headers.get("authorization")||"","Bearer "+env.ADMIN_SECRET))return json({error:"unauthorized"},401);
  if(!env.HELIUS_API_KEY||!env.WEBHOOK_SECRET)return json({error:"HELIUS_API_KEY and WEBHOOK_SECRET are required"},503);
  const wallets=await trackedWalletAddresses(env);if(!wallets.length||wallets.length>100)return json({error:"Configure 1 to 100 tracked wallets first"},409);
  const setting=await env.DB.prepare("SELECT value FROM worker_settings WHERE key='helius_webhook_id'").first();
  const webhookURL=new URL(req.url).origin+"/webhook/helius";
  const body={webhookURL,transactionTypes:["SWAP"],accountAddresses:wallets,webhookType:"enhanced",authHeader:"Bearer "+env.WEBHOOK_SECRET};
  const endpoint="https://api-mainnet.helius-rpc.com/v0/webhooks"+(setting?.value?"/"+encodeURIComponent(setting.value):"")+"?api-key="+encodeURIComponent(env.HELIUS_API_KEY);
  const response=await fetch(endpoint,{method:setting?.value?"PUT":"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
  const result=await response.json();if(!response.ok)return json({error:"Helius webhook update failed",status:response.status,details:result},502);
  const id=result.webhookID||setting?.value;if(!id)return json({error:"Helius did not return a webhook ID",details:result},502);
  await env.DB.prepare("INSERT INTO worker_settings(key,value) VALUES('helius_webhook_id',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=CURRENT_TIMESTAMP").bind(id).run();
  return json({ok:true,webhookID:id,webhookURL,monitoredWallets:wallets.length,transactionTypes:["SWAP"],active:result.active??null});
 }
 if(req.method==="POST"&&url.pathname==="/admin/backfill"){
  if(!env.ADMIN_SECRET||!safeEq(req.headers.get("authorization")||"","Bearer "+env.ADMIN_SECRET))return json({error:"unauthorized"},401);
  if(!env.HELIUS_API_KEY)return json({error:"HELIUS_API_KEY is not configured"},503);
  const wallets=await trackedWalletAddresses(env);
  if(!wallets.length||wallets.length>100||wallets.some(x=>!isSolanaPublicKey(x)))return json({error:"Configure 1 to 100 valid tracked wallet addresses"},409);
  let maxPages=1;try{const b=await req.json();maxPages=Math.max(1,Math.min(3,Number(b.maxPages)||1));}catch{}
  const report=[];
  for(const wallet of wallets){
   const state=await env.DB.prepare("SELECT pagination_token,completed FROM wallet_sync_state WHERE wallet=?").bind(wallet).first();
   if(state?.completed){report.push({wallet,alreadyComplete:true,pages:0,inserted:0});continue;}
   let cursor=state?.pagination_token||null,pages=0,inserted=0,done=false;
   while(pages<maxPages){
    const config={transactionDetails:"full",maxSupportedTransactionVersion:1,sortOrder:"asc",limit:1000,filters:{status:"succeeded",tokenAccounts:"balanceChanged"},...(cursor?{paginationToken:cursor}:{})};
    const response=await fetch("https://mainnet.helius-rpc.com/?api-key="+encodeURIComponent(env.HELIUS_API_KEY),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:"mirror-backfill",method:"getTransactionsForAddress",params:[wallet,config]})});
    if(!response.ok)throw new Error("Helius history request failed with HTTP "+response.status);
    const payload=await response.json();if(payload.error)throw new Error("Helius RPC: "+payload.error.message);
    const result=payload.result;if(!result||!Array.isArray(result.data))throw new Error("Helius returned an invalid history page");
    const txStatements=[],eventStatements=[];
    for(const tx of result.data){
     const sig=tx.signature||tx.transaction?.signatures?.[0];if(!sig)continue;
     const stored={...tx,signature:sig};
     txStatements.push(env.DB.prepare("INSERT OR IGNORE INTO wallet_transactions(wallet,signature,slot,block_time,raw_json) VALUES(?,?,?,?,?)").bind(wallet,sig,tx.slot??null,tx.blockTime??null,JSON.stringify(stored)));
     for(const e of extractSwapBalanceDeltas(stored,wallet)){
      eventStatements.push(env.DB.prepare("INSERT OR IGNORE INTO observed_swaps(signature,wallet,mint,side,token_amount,quote_amount,quote_mint,fee_lamports,slot,block_time,source,raw_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").bind(sig,wallet,e.mint,e.side,e.tokenAmount,e.quoteAmount,e.quoteMint,e.feeLamports,e.slot,e.blockTime,e.source,JSON.stringify(e)));
     }
    }
    for(let i=0;i<txStatements.length;i+=100){
     const results=await env.DB.batch(txStatements.slice(i,i+100));
     inserted+=results.filter(x=>x.meta?.changes).length;
    }
    for(let i=0;i<eventStatements.length;i+=100)await env.DB.batch(eventStatements.slice(i,i+100));
    pages++;cursor=result.paginationToken??null;done=cursor===null;
    await env.DB.prepare("INSERT INTO wallet_sync_state(wallet,pagination_token,completed,pages_synced,transactions_synced,updated_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(wallet) DO UPDATE SET pagination_token=excluded.pagination_token,completed=excluded.completed,pages_synced=wallet_sync_state.pages_synced+excluded.pages_synced,transactions_synced=wallet_sync_state.transactions_synced+excluded.transactions_synced,updated_at=CURRENT_TIMESTAMP").bind(wallet,cursor,done?1:0,1,inserted).run();
    if(done)break;
   }
   report.push({wallet,pages,inserted,completed:done||Boolean(state?.completed),hasMore:!done});
  }
  return json({ok:true,mode:"historical-read-only",report});
 }
 if(req.method==="POST"&&url.pathname==="/admin/backfill-failures"){
  if(!env.ADMIN_SECRET||!safeEq(req.headers.get("authorization")||"","Bearer "+env.ADMIN_SECRET))return json({error:"unauthorized"},401);
  if(!env.HELIUS_API_KEY)return json({error:"HELIUS_API_KEY is not configured"},503);
  const wallets=await trackedWalletAddresses(env);
  if(!wallets.length||wallets.length>100||wallets.some(x=>!isSolanaPublicKey(x)))return json({error:"Configure 1 to 100 valid tracked wallet addresses"},409);
  let maxPages=1;try{const b=await req.json();maxPages=Math.max(1,Math.min(3,Number(b.maxPages)||1));}catch{}
  const report=[];
  for(const wallet of wallets){
   const state=await env.DB.prepare("SELECT pagination_token,completed FROM wallet_failed_sync_state WHERE wallet=?").bind(wallet).first();
   if(state?.completed){report.push({wallet,alreadyComplete:true,pages:0,inserted:0});continue;}
   let cursor=state?.pagination_token||null,pages=0,inserted=0,done=false;
   while(pages<maxPages){
    const config={transactionDetails:"full",maxSupportedTransactionVersion:1,sortOrder:"asc",limit:1000,filters:{status:"failed",tokenAccounts:"all"},...(cursor?{paginationToken:cursor}:{})};
    const response=await fetch("https://mainnet.helius-rpc.com/?api-key="+encodeURIComponent(env.HELIUS_API_KEY),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:"mirror-failed-backfill",method:"getTransactionsForAddress",params:[wallet,config]})});
    if(!response.ok)throw new Error("Helius failed-transaction history request failed with HTTP "+response.status);
    const payload=await response.json();if(payload.error)throw new Error("Helius RPC: "+payload.error.message);
    const result=payload.result;if(!result||!Array.isArray(result.data))throw new Error("Helius returned an invalid failed-history page");
    const statements=[];
    for(const tx of result.data){
     const sig=tx.signature||tx.transaction?.signatures?.[0];if(!sig)continue;
     statements.push(env.DB.prepare("INSERT OR IGNORE INTO wallet_failed_transactions(wallet,signature,slot,block_time,raw_json) VALUES(?,?,?,?,?)").bind(wallet,sig,tx.slot??null,tx.blockTime??null,JSON.stringify({...tx,signature:sig})));
    }
    for(let i=0;i<statements.length;i+=100){
     const results=await env.DB.batch(statements.slice(i,i+100));
     inserted+=results.filter(x=>x.meta?.changes).length;
    }
    pages++;cursor=result.paginationToken??null;done=cursor===null;
    await env.DB.prepare("INSERT INTO wallet_failed_sync_state(wallet,pagination_token,completed,pages_synced,transactions_synced,updated_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(wallet) DO UPDATE SET pagination_token=excluded.pagination_token,completed=excluded.completed,pages_synced=wallet_failed_sync_state.pages_synced+excluded.pages_synced,transactions_synced=wallet_failed_sync_state.transactions_synced+excluded.transactions_synced,updated_at=CURRENT_TIMESTAMP").bind(wallet,cursor,done?1:0,1,inserted).run();
    if(done)break;
   }
   report.push({wallet,pages,inserted,completed:done||Boolean(state?.completed),hasMore:!done});
  }
  return json({ok:true,mode:"historical-failed-transaction-research-only",report});
 }
 if(req.method==="GET"&&url.pathname==="/research/failed-attempts"){
  const states=await env.DB.prepare("SELECT wallet,pagination_token,completed,pages_synced,transactions_synced,updated_at FROM wallet_failed_sync_state ORDER BY wallet").all();
  const counts=await env.DB.prepare("SELECT wallet,COUNT(*) AS failed_transactions FROM wallet_failed_transactions GROUP BY wallet ORDER BY wallet").all();
  return json({ok:true,mode:"read-only-research",warning:"Failed transactions are not automatically classified as failed sells. Instruction decoding is required to determine whether a failed transaction attempted a token exit.",sync:states.results||[],counts:counts.results||[]});
 }
 if(req.method==="POST"&&url.pathname==="/webhook/helius"){
  if(!env.WEBHOOK_SECRET||!safeEq(req.headers.get("authorization")||"","Bearer "+env.WEBHOOK_SECRET))return json({error:"unauthorized"},401);
  const wallets=await trackedWalletAddresses(env);
  if(!wallets.length||wallets.length>100||wallets.some(x=>!isSolanaPublicKey(x)))return json({error:"Configure 1 to 100 valid tracked wallet addresses"},409);
  let payload;try{payload=await req.json();}catch{return json({error:"invalid JSON"},400);}
  const events=extractEvents(payload,wallets);let inserted=0,signals=0;
  for(const e of events){
   const result=await env.DB.prepare("INSERT OR IGNORE INTO observed_swaps(signature,wallet,mint,side,token_amount,slot,block_time,source,raw_json) VALUES(?,?,?,?,?,?,?,?,?)").bind(e.signature,e.wallet,e.mint,e.side,e.amount,e.slot,e.blockTime,e.source,JSON.stringify(e.raw)).run();
   if(result.meta?.changes){inserted++;const s=await env.DB.prepare("INSERT OR IGNORE INTO mirror_signals(source_wallet,signature,mint,side,status) VALUES(?,?,?,?,'OBSERVED')").bind(e.wallet,e.signature,e.mint,e.side).run();if(s.meta?.changes)signals++;}
  }
  return json({ok:true,received:events.length,inserted,signals,mode:"paper-only"});
 }
 return json({error:"not found"},404);
}};
