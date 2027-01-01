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
 if(req.method==="POST"&&url.pathname==="/admin/backfill"){
  if(!env.ADMIN_SECRET||!safeEq(req.headers.get("authorization")||"","Bearer "+env.ADMIN_SECRET))return json({error:"unauthorized"},401);
  if(!env.HELIUS_API_KEY)return json({error:"HELIUS_API_KEY is not configured"},503);
  const wallets=(env.TRACKED_WALLETS||"").split(",").map(x=>x.trim()).filter(Boolean);
  if(wallets.length!==3||wallets.some(x=>!isSolanaPublicKey(x)))return json({error:"TRACKED_WALLETS must contain exactly three valid 32-byte Solana public keys"},409);
  let maxPages=1;try{const b=await req.json();maxPages=Math.max(1,Math.min(3,Number(b.maxPages)||1));}catch{}
  const report=[];
  for(const wallet of wallets){
   const state=await env.DB.prepare("SELECT pagination_token,completed FROM wallet_sync_state WHERE wallet=?").bind(wallet).first();
   if(state?.completed){report.push({wallet,alreadyComplete:true,pages:0,inserted:0});continue;}
   let cursor=state?.pagination_token||null,pages=0,inserted=0,done=false;
   while(pages<maxPages){
    const config={transactionDetails:"signatures",sortOrder:"asc",limit:100,filters:{status:"succeeded",tokenAccounts:"balanceChanged"},...(cursor?{paginationToken:cursor}:{})};
    const response=await fetch("https://mainnet.helius-rpc.com/?api-key="+encodeURIComponent(env.HELIUS_API_KEY),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:"mirror-backfill",method:"getTransactionsForAddress",params:[wallet,config]})});
    if(!response.ok)throw new Error("Helius history request failed with HTTP "+response.status);
    const payload=await response.json();if(payload.error)throw new Error("Helius RPC: "+payload.error.message);
    const result=payload.result;if(!result||!Array.isArray(result.data))throw new Error("Helius returned an invalid history page");
    const signatures=result.data.filter(x=>x.signature);
    const full=[];
    for(let i=0;i<signatures.length;i+=8){
     const batch=signatures.slice(i,i+8);
     const txs=await Promise.all(batch.map(async entry=>{
      const fullResponse=await fetch("https://mainnet.helius-rpc.com/?api-key="+encodeURIComponent(env.HELIUS_API_KEY),{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({jsonrpc:"2.0",id:entry.signature,method:"getTransaction",params:[entry.signature,{encoding:"json",maxSupportedTransactionVersion:1,commitment:"finalized"}]})});
      if(!fullResponse.ok)throw new Error("Helius getTransaction failed with HTTP "+fullResponse.status);
      const fullPayload=await fullResponse.json();if(fullPayload.error)throw new Error("Helius getTransaction: "+fullPayload.error.message);
      return {signature:entry.signature,slot:entry.slot??null,blockTime:entry.blockTime??null,...(fullPayload.result?{transaction:fullPayload.result}:{}),unavailable:!fullPayload.result};
     }));
     full.push(...txs);
    }
    for(const tx of full){
     const saved=await env.DB.prepare("INSERT OR IGNORE INTO wallet_transactions(wallet,signature,slot,block_time,raw_json) VALUES(?,?,?,?,?)").bind(wallet,tx.signature,tx.slot,tx.blockTime,JSON.stringify(tx)).run();
     if(saved.meta?.changes)inserted++;
    }
    pages++;cursor=result.paginationToken??null;done=cursor===null;
    await env.DB.prepare("INSERT INTO wallet_sync_state(wallet,pagination_token,completed,pages_synced,transactions_synced,updated_at) VALUES(?,?,?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(wallet) DO UPDATE SET pagination_token=excluded.pagination_token,completed=excluded.completed,pages_synced=wallet_sync_state.pages_synced+excluded.pages_synced,transactions_synced=wallet_sync_state.transactions_synced+excluded.transactions_synced,updated_at=CURRENT_TIMESTAMP").bind(wallet,cursor,done?1:0,1,inserted).run();
    if(done)break;
   }
   report.push({wallet,pages,inserted,completed:done||Boolean(state?.completed),hasMore:!done});
  }
  return json({ok:true,mode:"historical-read-only",report});
 }
 if(req.method==="POST"&&url.pathname==="/webhook/helius"){
  if(!env.WEBHOOK_SECRET||!safeEq(req.headers.get("authorization")||"","Bearer "+env.WEBHOOK_SECRET))return json({error:"unauthorized"},401);
  const wallets=(env.TRACKED_WALLETS||"").split(",").map(x=>x.trim()).filter(Boolean);
  if(wallets.length!==3||wallets.some(x=>!isSolanaPublicKey(x)))return json({error:"TRACKED_WALLETS must contain exactly three valid 32-byte Solana public keys"},409);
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
