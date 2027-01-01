// On-chain flow graph and token-rotation research. Links are evidence signals, not identity claims.
const n=v=>Number.isFinite(Number(v))?Number(v):0;
const key=(a,b)=>[a,b].sort().join("|");
export function analyzeWalletFlows({transfers=[],swaps=[],quoteMints=[]}={}){
 const quotes=new Set(quoteMints);
 const edges=new Map(), funders=new Map(), funded=new Map(), rotations=[], links=[];
 for(const t of transfers){
  const from=t.fromWallet||t.from||null,to=t.toWallet||t.to||null;
  if(!from||!to||from===to)continue;
  const amount=n(t.usdValue??t.amountUsd);
  const mint=t.mint||"UNKNOWN";
  const id=key(from,to);
  const e=edges.get(id)||{from,to,transferCount:0,totalUsd:0,mints:new Set(),signatures:[]};
  e.transferCount++;if(amount>0)e.totalUsd+=amount;e.mints.add(mint);if(t.signature)e.signatures.push(t.signature);
  edges.set(id,e);
  if(t.direction==="in"||t.toWallet||t.to)funders.set(to,(funders.get(to)||new Set()).add(from));
  funded.set(from,(funded.get(from)||new Set()).add(to));
 }
 const rows=[...swaps].filter(s=>s.wallet&&s.mint&&["BUY","SELL"].includes(s.side)).sort((a,b)=>n(a.blockTime)-n(b.blockTime));
 const byWallet=new Map();for(const s of rows){if(!byWallet.has(s.wallet))byWallet.set(s.wallet,[]);byWallet.get(s.wallet).push(s);}
 for(const [wallet,items] of byWallet){
  let lastQuoteSale=null;
  for(const s of items){
   const quote=s.quoteMint||s.counterMint||null;
   if(s.side==="SELL" && quote && quotes.has(quote) && n(s.quoteUsd??s.usdValue)>0){
    lastQuoteSale={wallet,mint:s.mint,quoteMint:quote,quoteUsd:n(s.quoteUsd??s.usdValue),time:n(s.blockTime),signature:s.signature};
   } else if(s.side==="BUY" && lastQuoteSale && n(s.blockTime)>=lastQuoteSale.time && n(s.blockTime)-lastQuoteSale.time<=3600){
    const buyQuote=s.quoteMint||s.counterMint||null;
    if(!buyQuote||buyQuote===lastQuoteSale.quoteMint){
     rotations.push({wallet,fromMint:lastQuoteSale.mint,toMint:s.mint,quoteMint:lastQuoteSale.quoteMint,priorSaleUsd:lastQuoteSale.quoteUsd,secondsBetween:n(s.blockTime)-lastQuoteSale.time,saleSignature:lastQuoteSale.signature,buySignature:s.signature,relationship:"same-wallet quote-asset rotation candidate"});
     lastQuoteSale=null;
    }
   }
  }
 }
 const edgeRows=[...edges.values()].map(e=>({...e,mints:[...e.mints]}));
 const allWallets=new Set([...funders.keys(),...funded.keys()]);
 const wallets=[...allWallets].map(wallet=>({wallet,observedFunders:[...(funders.get(wallet)||[])],observedRecipients:[...(funded.get(wallet)||[])]}));
 for(const [a,af] of funders)for(const [b,bf] of funders){if(a>=b)continue;const shared=[...af].filter(x=>bf.has(x));if(shared.length)links.push({walletA:a,walletB:b,sharedFundingSources:shared,signal:"shared incoming funder; could be exchange/service/custody or common controller, not proof of common ownership"});}
 return {transferEdges:edgeRows,walletFundingProfiles:wallets,sharedFunderLinks:links,tokenRotations:rotations,limitations:["Transfers may represent exchange deposits, custody, payroll, payments, or internal account routing rather than trading capital.","A shared funder or common transaction timing does not establish common beneficial ownership or a single person.","A sale followed by a later buy is a candidate rotation only; on-chain proceeds are fungible and attribution is not guaranteed."]};
}
