const json = (data, status=200) => new Response(JSON.stringify(data), {status, headers:{"content-type":"application/json","cache-control":"no-store"}});
const safeEq = (a,b) => { if(!a || !b || a.length!==b.length) return false; let x=0; for(let i=0;i<a.length;i++) x |= a.charCodeAt(i)^b.charCodeAt(i); return x===0; };
function extractEvents(payload) {
  const arr = Array.isArray(payload) ? payload : [payload];
  const out=[];
  for (const tx of arr) {
    const sig=tx.signature || tx.transaction?.signatures?.[0];
    if(!sig) continue;
    const accountKeys=tx.accountData || tx.transaction?.message?.accountKeys || [];
    const accounts=new Set(accountKeys.map(x=>typeof x==="string"?x:(x.account||x.pubkey||"")));
    const walletCandidates=[...accounts];
    const tokenTransfers=tx.tokenTransfers || tx.events?.tokenTransfers || [];
    for(const t of tokenTransfers) {
      const mint=t.mint || t.tokenMint;
      if(!mint) continue;
      const owner=t.userAccount || t.owner || t.fromUserAccount || t.toUserAccount;
      const pre=Number(t.preAmount?.uiAmount ?? t.preTokenAmount ?? 0);
      const post=Number(t.postAmount?.uiAmount ?? t.postTokenAmount ?? 0);
      const amount=Number(t.tokenAmount ?? t.amount ?? Math.abs(post-pre));
      if(!Number.isFinite(amount) || amount<=0) continue;
      const side=(t.toUserAccount || t.toOwner) ? "BUY" : ((t.fromUserAccount || t.fromOwner) ? "SELL" : "UNKNOWN");
      out.push({signature:sig,mint,side,amount,owner,slot:tx.slot,blockTime:tx.timestamp || tx.blockTime,source:tx.source || tx.type || "helius",raw:tx});
    }
  }
  return out;
}
export default {
 async fetch(req,env) {
  const url=new URL(req.url);
  if(req.method==="GET" && url.pathname==="/health") return json({ok:true,service:"solana-smart-money-mirror",mode:"paper-only"});
  if(req.method==="GET" && url.pathname==="/status") {
    const r=await env.DB.prepare("SELECT COUNT(*) n FROM observed_swaps").first();
    const wallets=await env.DB.prepare("SELECT address,label,enabled FROM tracked_wallets ORDER BY label").all();
    return json({ok:true,mode:"paper-only",observed_swaps:r?.n||0,wallets:wallets.results||[]});
  }
  if(req.method==="POST" && url.pathname==="/webhook/helius") {
    const secret=req.headers.get("x-webhook-secret") || "";
    if(!safeEq(secret,env.WEBHOOK_SECRET||"")) return json({error:"unauthorized"},401);
    const configured=(env.TRACKED_WALLETS||"").split(",").map(x=>x.trim()).filter(Boolean);
    if(configured.length!==3) return json({error:"TRACKED_WALLETS must contain exactly three complete public addresses"},409);
    const payload=await req.json();
    const events=extractEvents(payload);
    let inserted=0,signals=0;
    for(const e of events) {
      const wallet=configured.find(w=>e.owner===w || (Array.isArray(e.raw.accountData)&&e.raw.accountData.some(a=>(a.account||a.pubkey)===w)));
      if(!wallet) continue;
      const res=await env.DB.prepare("INSERT OR IGNORE INTO observed_swaps(signature,wallet,mint,side,token_amount,slot,block_time,source,raw_json) VALUES(?,?,?,?,?,?,?,?,?)")
       .bind(e.signature,wallet,e.mint,e.side,e.amount,e.slot||null,e.blockTime||null,e.source,JSON.stringify(e.raw)).run();
      if(res.meta?.changes) inserted++;
      if(e.side!=="UNKNOWN") {
       const s=await env.DB.prepare("INSERT OR IGNORE INTO mirror_signals(source_wallet,signature,mint,side,status) VALUES(?,?,?,?, 'OBSERVED')").bind(wallet,e.signature,e.mint,e.side).run();
       if(s.meta?.changes) signals++;
      }
    }
    return json({ok:true,received:events.length,inserted,signals,mode:"paper-only"});
  }
  return json({error:"not found"},404);
 }
};
