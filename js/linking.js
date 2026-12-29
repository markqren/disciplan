// Strip cruft from a Rakuten store name so it matches the ledger description.
// Handles source prefixes, forwarding-note labels, and status trailers:
//   "Rakuten - Chewy"                                  -> "Chewy"
//   "Chewy is confirmed" / "Chewy!"                     -> "Chewy"
//   "Merchant: Priceline (Comfort Inn Hotel)\nCategory: Accommodation" -> "Priceline"
function cleanRakutenStore(s){
  return String(s||"")
    .replace(/^rakuten\s*[-\u2013]\s*/i,"")          // source prefix
    .replace(/^\s*merchant\s*[:\-]\s*/i,"")           // forwarding-note "Merchant:" label
    .split(/\r?\n/)[0]                                 // first line (notes append "Category: ...")
    .replace(/\bcategor(?:y|ies)\s*[:\-].*$/i,"")     // inline "Category: ..." trailer
    .replace(/\s*\([^)]*\)/g," ")                     // parentheticals e.g. "(Comfort Inn Hotel)"
    .replace(/\s+is\s+(?:now\s+)?confirmed\b.*$/i,"")
    .replace(/\s+is\s+now\b.*$/i,"")
    .replace(/[!.].*$/,"")
    .replace(/\s+/g," ")
    .trim();
}

// Find the original purchase a Rakuten cashback should attach to, and decide whether
// it is a strong enough match to auto-propose. Every candidate already name-matches
// (the ILIKE filter guarantees it); we then score amount + date proximity and only
// return a match at/above RAKUTEN_MATCH_BAR so weak guesses are left for manual
// linking. Returns the txn row (stamped with _confidence + _matchScore) or null.
//   name matched (guaranteed) ............ 40
//   order total matches (within 2%/$0.50)  45   -> "high"
//   order total plus tax (up to 12% over)  40   -> "high" (Rakuten quotes pre-tax totals)
//   date within 3 / 10 / 21 / 45 days .... 20 / 15 / 10 / 5
const RAKUTEN_MATCH_BAR=55;
const RAKUTEN_TAX_MAX=1.12;
// Card bill payments, transfers and payouts are never what a credit pays back.
// Same rule as isAccountMovement in supabase/functions/inbound-email/index.ts.
function isAccountMovement(t){
  return t.category_id==="financial"&&/\b(?:bill\s+pa(?:id|yment)|autopay|auto(?:matic)?\s+pay(?:ment)?|card\s+(?:pmt|payment)|credit\s+crd|payment\s+thank|transfer|payout)\b/i.test(t.description||"");
}
async function findRakutenParentMatch(storeName,orderAmount,searchDate){
  const clean=cleanRakutenStore(storeName);
  if(!clean)return null;
  const base=searchDate?new Date(searchDate+"T00:00:00"):new Date();
  if(isNaN(base))return null;
  const from=new Date(base.getTime()-45*864e5).toISOString().slice(0,10);
  const to=new Date(base.getTime()+15*864e5).toISOString().slice(0,10);
  const matches=(await sb(`transactions?description=ilike.*${encodeURIComponent(clean)}*&date=gte.${from}&date=lte.${to}&amount_usd=gt.0&order=date.desc&limit=25&select=id,date,description,amount_usd,category_id,payment_type,transaction_group_id,service_start,service_end`+ownerQS())).filter(m=>!isAccountMovement(m));
  if(!matches.length)return null;
  const daysFromBase=m=>Math.abs(new Date(m.date+"T00:00:00")-base)/864e5;
  const tol=orderAmount>0?Math.max(0.5,orderAmount*0.02):0;
  const uniqueBonus=matches.length===1?10:0; // a lone name match in-window is unambiguous
  const scoreOf=m=>{
    let s=40+uniqueBonus; // name matched (guaranteed by the ILIKE filter)
    const amt=Math.abs(m.amount_usd);
    if(orderAmount>0&&Math.abs(amt-orderAmount)<=tol)s+=45; // order total confirms it
    else if(orderAmount>0&&amt>orderAmount&&amt<=orderAmount*RAKUTEN_TAX_MAX+0.01)s+=40; // same total with tax on top
    const d=daysFromBase(m);
    if(d<=3)s+=20;else if(d<=10)s+=15;else if(d<=21)s+=10;else if(d<=45)s+=5;
    return s;
  };
  let best=null;
  for(const m of matches){
    const s=scoreOf(m);
    if(!best||s>best.score||(s===best.score&&daysFromBase(m)<daysFromBase(best.txn)))best={txn:m,score:s};
  }
  if(!best||best.score<RAKUTEN_MATCH_BAR)return null;
  best.txn._matchScore=best.score;
  best.txn._confidence=best.score>=80?"high":"medium";
  return best.txn;
}

// Words that show up in reimbursement labels but are not a merchant.
const EMAIL_LINK_STOP=new Set(["the","and","for","you","your","from","with","this","that","paid","payment","venmo","email","fwd","forwarded","reimbursement","reimbursed","reimburse","splitwise","cash","back","attribute","restaurant","note","transaction","into","onto","was","are","but","not","its","per","via"]);

// "on Chase Sapphire" in a note says which card paid. It is not the merchant.
// Single-word accounts (Uber, Apple, Amazon) are merchants too, so they stay.
function stripAccountNames(s){
  const names=PTS.concat(["Chase United Club"]).filter(p=>p.includes(" ")||p==="AMEX"||p==="Bilt").sort((a,b)=>b.length-a.length);
  let out=String(s||"").replace(/\s+/g," ");
  for(const n of names)out=out.replace(new RegExp("\\b"+n.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"\\b","gi")," xx ");
  return out;
}

// Merchant phrases from the description and the forwarding note. The counterparty's
// name is left out so "Sophie" does not become the thing we search for.
function emailLinkHints(c){
  const pd=c._parsedData||{};
  const person=new Set(String(pd.counterparty||"").toLowerCase().replace(/[^a-z\s]/g," ").split(/\s+/).filter(w=>w.length>=3));
  const blob=[c.description,pd.forwarding_note,pd.note].filter(Boolean).join(" ");
  const words=stripAccountNames(blob).toLowerCase().replace(/[^a-z0-9\s]/g," ").split(/\s+/).filter(Boolean);
  const keep=w=>w.length>=3&&!EMAIL_LINK_STOP.has(w)&&!person.has(w);
  const phrases=[];
  for(let i=0;i<words.length-1;i++){
    if(keep(words[i])&&keep(words[i+1]))phrases.push(words[i]+" "+words[i+1]);
  }
  return{phrases:[...new Set(phrases)].slice(0,4),date:c.date||"",category:c.category_id||""};
}

// A reimbursement is often one person's share of a larger bill. The merchant
// named in the note decides the parent. An exact dollar match at a different
// merchant (Soba Noodle $50 for a Fish Cheeks dinner) does not.
function scoreEmailParent(txn,hints){
  const desc=String(txn.description||"").toLowerCase();
  if(/^reimbursed\b/.test(desc)||isAccountMovement(txn))return null;
  if(!hints.phrases.some(p=>desc.includes(p)))return null;
  let score=120;
  const pt=String(txn.payment_type||"");
  if(/splitwise/i.test(pt))score-=40;
  else if(!/venmo/i.test(pt))score+=12;
  if(hints.category&&txn.category_id===hints.category)score+=10;
  const base=hints.date?new Date(hints.date+"T00:00:00"):new Date();
  const days=Math.abs(new Date(String(txn.date)+"T00:00:00")-base)/864e5;
  if(days<=14)score+=12;else if(days<=45)score+=8;else if(days<=120)score+=4;
  return{score,days};
}

// Search the ledger for the card charge a pending reimbursement pays back.
// Returns {txn, confidence, reason} or null when the note names no merchant we have.
async function findEmailParentMatch(c){
  if(!(Number(c.amount_usd)<0||(c._parsedData&&c._parsedData.kind==="reimbursement")))return null;
  const hints=emailLinkHints(c);
  if(!hints.phrases.length)return null;
  const base=hints.date?new Date(hints.date+"T00:00:00"):new Date();
  if(isNaN(base.getTime()))return null;
  const from=new Date(base.getTime()-180*864e5).toISOString().slice(0,10);
  const select="id,date,description,amount_usd,category_id,payment_type,transaction_group_id";
  const seen=new Map();
  for(const phrase of hints.phrases){
    const rows=await sb(`transactions?description=ilike.*${encodeURIComponent(phrase)}*&amount_usd=gt.0&date=gte.${from}&order=date.desc&limit=8&select=${select}`+ownerQS());
    for(const r of rows||[])if(r&&r.id)seen.set(r.id,r);
  }
  let best=null;
  for(const txn of seen.values()){
    const scored=scoreEmailParent(txn,hints);
    if(!scored)continue;
    if(!best||scored.score>best.score||(scored.score===best.score&&scored.days<best.days))best={txn,score:scored.score,days:scored.days};
  }
  if(!best)return null;
  const split=/splitwise/i.test(best.txn.payment_type||"");
  return{
    txn:best.txn,
    confidence:split?"medium":"high",
    reason:split
      ?"Named in the note. Only a Splitwise copy of that merchant is on the ledger."
      :"Named in the note. Linked the card charge. The reimbursement is a share of that bill."
  };
}

// The note gave the transaction id. Nothing automatic replaces that link.
function hasExplicitLink(c){
  const link=c._parsedData&&c._parsedData.proposed_link;
  return !!(link&&link.id&&link.source==="explicit");
}

function applyEmailLink(c,match){
  const txn=match.txn;
  c._linkToTransactionId=txn.id;
  c._linkToGroupId=txn.transaction_group_id||null;
  c._linkConfidence=match.confidence;
  c._linkReason=match.reason||"";
  c._linkDisplay={description:txn.description,date:txn.date,amount_usd:txn.amount_usd,category_id:txn.category_id,payment_type:txn.payment_type};
  delete c._linkCleared;
  if(!c._parsedData)c._parsedData={};
  c._parsedData.proposed_link={
    id:txn.id,transaction_group_id:txn.transaction_group_id||null,
    description:txn.description,date:txn.date,amount_usd:Number(txn.amount_usd),
    category_id:txn.category_id,payment_type:txn.payment_type,
    confidence:match.confidence,reason:match.reason,source:"matched"
  };
  if(Number(c.amount_usd)<0&&txn.category_id)c.category_id=txn.category_id;
}

// Re-run parent matching for pending email rows and store the new link.
// Skips a row the reviewer already pointed at a specific transaction.
async function refreshEmailLinks(candidates){
  let updated=0;
  for(const c of candidates){
    if(c._status==="committed"||c._linkManual||hasExplicitLink(c))continue;
    if(c._parsedData&&c._parsedData.type==="cashback_earned")continue;
    const match=await findEmailParentMatch(c);
    if(!match||c._linkToTransactionId===match.txn.id)continue;
    applyEmailLink(c,match);
    if(c._id){
      await sb(`pending_imports?id=eq.${c._id}`,{method:"PATCH",headers:{"Prefer":"return=minimal"},body:JSON.stringify({parsed_data:c._parsedData,category_id:c.category_id})});
    }
    updated++;
  }
  return updated;
}

// Look for the purchase behind a Rakuten credit: by the description first, then by
// the store name alone ("Expedia" when the description is "Expedia - hotel in Montevideo").
async function findRakutenParentFor(c){
  const pd=c._parsedData||{};
  const amt=parseFloat(pd.order_amount)||0,when=pd.order_date||c.date;
  const tried=new Set();
  for(const name of [c.description,pd.store_name,String(c.description||"").replace(/^rakuten\s*[-\u2013]\s*/i,"").split(/\s[-\u2013]\s/)[0]]){
    const key=cleanRakutenStore(name).toLowerCase();
    if(!key||key==="unknown store"||tried.has(key))continue;
    tried.add(key);
    const parent=await findRakutenParentMatch(name,amt,when);
    if(parent)return parent;
  }
  return null;
}

async function linkRakutenCashback(rakutenCandidates,allValid,createdTxns){
  for(const c of rakutenCandidates){
    const idx=allValid.indexOf(c);
    const newTxn=createdTxns[idx];
    if(!newTxn?.id)continue;
    const store=c.description||c._parsedData.store_name;
    try{
      // Use the link the reviewer saw/confirmed before approving; otherwise search.
      // An explicit unlink (_linkCleared) suppresses the fallback search.
      let parent=null;
      if(c._linkToTransactionId){
        const got=await sb(`transactions?id=eq.${c._linkToTransactionId}&limit=1&select=id,date,description,amount_usd,category_id,payment_type,transaction_group_id,service_start,service_end`);
        parent=got&&got[0];
      }
      if(!parent&&!c._linkCleared)parent=await findRakutenParentFor(c);
      if(parent){
        await linkToGroup(parent,{id:newTxn.id,transaction_group_id:newTxn.transaction_group_id||null});
        // Inherit category and service dates from the parent purchase.
        const patch={};
        if(parent.category_id)patch.category_id=parent.category_id;
        if(parent.service_start)patch.service_start=parent.service_start;
        if(parent.service_end)patch.service_end=parent.service_end;
        if(parent.service_start&&parent.service_end){
          const sd=daysInclusive(parent.service_start,parent.service_end);
          patch.service_days=sd;
          patch.daily_cost=Math.round(c.amount_usd/sd*1e6)/1e6;
        }
        if(Object.keys(patch).length)await sb(`transactions?id=eq.${newTxn.id}`,{method:"PATCH",headers:{"Prefer":"return=minimal"},body:JSON.stringify(patch)});
      }
      // Record in the rewards ledger unless the reviewer unchecked Cashback.
      if(c._isCashback!==false){
        const dv=Math.abs(c.amount_usd);
        await sb("cashback_redemptions",{method:"POST",headers:{"Prefer":"return=minimal"},body:JSON.stringify({
          date:c.date,item:c.description,payment_type:"Rakuten",
          cashback_type:"Dollar Value",redemption_amount:dv,redemption_rate:1,
          dollar_value:dv,transaction_id:newTxn.id,...(newTxn.owner?{owner:newTxn.owner}:{})
        })});
      }
      console.log(parent
        ?`Rakuten: linked "${c.description}" to "${parent.description}" (cat: ${parent.category_id}) + cashback record`
        :`Rakuten: no parent found for "${store}" around ${c.date} \u2014 cashback record only`);
    }catch(e){console.error(`Rakuten link error for "${store}":`,e)}
  }
}

// Rakuten cashback often lands before its purchase is imported, so it saves
// unlinked. An unlinked Rakuten credit is the "waiting for parent" marker:
// each scan looks for the purchase again and proposes the link for confirmation.
async function findCashbackLinks(){
  const cutoff=new Date(Date.now()-90*864e5).toISOString().slice(0,10);
  const orphans=await sb(
    `transactions?payment_type=eq.Rakuten&amount_usd=lt.0&transaction_group_id=is.null`+
    `&description=ilike.Rakuten*&date=gte.${cutoff}&order=date.desc&limit=50`+
    `&select=id,date,description,amount_usd,category_id,tag,tags`+ownerQS()
  );
  const links=[];const used=new Set();
  for(const cb of orphans||[]){
    try{
      const parent=await findRakutenParentMatch(cb.description,0,cb.date);
      if(!parent||used.has(parent.id)||/rakuten/i.test(parent.payment_type||"")||/^rakuten\b/i.test(parent.description||""))continue;
      if(isLinkRejected(cb.id,parent.id))continue;
      used.add(parent.id);
      links.push({reimbursement:cb,expense:parent,score:parent._matchScore,kind:"cashback"});
    }catch(e){console.warn("Cashback parent lookup failed:",e)}
  }
  return links;
}

async function scanForReimbursementLinks(){
  try{
    let cashbackLinks=[];
    try{cashbackLinks=await findCashbackLinks()}catch(e){console.error("Cashback link scan error:",e)}
    const cutoff=new Date(Date.now()-90*864e5).toISOString().slice(0,10);
    const reimbursements=await sb(
      `transactions?payment_type=eq.Venmo&amount_usd=lt.0`+
      `&transaction_group_id=is.null&date=gte.${cutoff}`+
      `&select=id,date,description,amount_usd,category_id,tag,tags`
    );
    if(!reimbursements.length){
      if(cashbackLinks.length)showLinkConfirmModal(cashbackLinks);
      return;
    }
    const expandedCutoff=new Date(Date.now()-120*864e5).toISOString().slice(0,10);
    const expenses=await sb(
      `transactions?amount_usd=gt.0&transaction_group_id=is.null`+
      `&date=gte.${expandedCutoff}`+
      `&select=id,date,description,amount_usd,category_id,payment_type,tag,tags,service_start,service_end,transaction_group_id`
    );
    const links=[];
    for(const reimb of reimbursements){
      const reimbAmt=Math.abs(reimb.amount_usd);
      const noteMatch=reimb.description.match(/Reimbursed - (.+?)(?:\s*\(.+?\))?\s*-\s*\w+$/);
      const reimbNote=noteMatch?noteMatch[1].toLowerCase().trim():"";
      let bestMatch=null,bestScore=0;
      for(const exp of expenses){
        let score=0;
        if(reimbAmt>exp.amount_usd*1.05)continue;
        const ratio=reimbAmt/exp.amount_usd;
        const CLEAN_FRACTIONS=[1,1/2,1/3,1/4,1/5,2/3,3/4,2/5,3/5,4/5];
        const isCleanFraction=CLEAN_FRACTIONS.some(f=>Math.abs(ratio-f)<0.03);
        if(Math.abs(reimbAmt-exp.amount_usd)<1.0)score+=40;
        else if(isCleanFraction)score+=35;
        else if(reimbAmt<exp.amount_usd)score+=10;
        const daysDiff=Math.abs((new Date(reimb.date)-new Date(exp.date))/864e5);
        if(daysDiff<=3)score+=25;
        else if(daysDiff<=14)score+=20;
        else if(daysDiff<=30)score+=10;
        else if(daysDiff<=90)score+=5;
        else continue;
        const expDesc=exp.description.toLowerCase();
        if(reimbNote&&expDesc.includes(reimbNote))score+=35;
        else if(reimbNote){
          const words=reimbNote.split(/\s+/).filter(w=>w.length>=3);
          const matches=words.filter(w=>expDesc.includes(w));
          if(matches.length>0)score+=15*(matches.length/words.length);
        }
        if(reimb.category_id&&reimb.category_id===exp.category_id)score+=10;
        if(txnTags(reimb).some(t=>txnTags(exp).includes(t)))score+=10;
        if(score>bestScore){bestScore=score;bestMatch=exp}
      }
      if(bestMatch&&bestScore>=60){
        links.push({reimbursement:reimb,expense:bestMatch,score:bestScore});
        expenses.splice(expenses.indexOf(bestMatch),1);
      }
    }
    // Filter out previously rejected pairs
    const filtered=links.filter(l=>!isLinkRejected(l.reimbursement.id,l.expense.id)).concat(cashbackLinks);
    if(filtered.length>0)showLinkConfirmModal(filtered);
  }catch(e){console.error("Link scan error:",e)}
}

function rejectedLinkKey(idA,idB){return[idA,idB].sort((a,b)=>a-b).join(":")}
function isLinkRejected(idA,idB){
  try{const s=localStorage.getItem("rejected_links");if(!s)return false;return JSON.parse(s).includes(rejectedLinkKey(idA,idB))}
  catch(e){return false}
}
function rejectLinks(links){
  try{
    const s=localStorage.getItem("rejected_links");
    const existing=s?JSON.parse(s):[];
    links.forEach(l=>{const k=rejectedLinkKey(l.reimbursement.id,l.expense.id);if(!existing.includes(k))existing.push(k)});
    localStorage.setItem("rejected_links",JSON.stringify(existing));
  }catch(e){console.warn("Failed to save rejected links:",e)}
}
function lotRejKey(r){return`${r.symbol}:${String(r.lot_date).slice(0,10)}:${parseFloat(r.shares).toFixed(4)}`}
function isLotRejected(r){
  try{const s=localStorage.getItem("rejected_lots");if(!s)return false;return JSON.parse(s).includes(lotRejKey(r))}
  catch(e){return false}
}
function persistLotRejection(r,rejected){
  try{
    const s=localStorage.getItem("rejected_lots");const existing=s?JSON.parse(s):[];const k=lotRejKey(r);
    const idx=existing.indexOf(k);
    if(rejected&&idx<0)existing.push(k);
    else if(!rejected&&idx>=0)existing.splice(idx,1);
    localStorage.setItem("rejected_lots",JSON.stringify(existing));
  }catch(e){console.warn("Failed to save rejected lot:",e)}
}

async function applyReimbursementLinks(links){
  for(const link of links){
    const expDate=link.expense.date,expSS=link.expense.service_start||expDate,expSE=link.expense.service_end||expDate;
    const reimbSD=daysInclusive(expSS,expSE);
    const reimbDC=link.reimbursement.amount_usd/reimbSD;
    const groupId=link.expense.transaction_group_id||Math.min(link.expense.id,link.reimbursement.id);
    // Cashback keeps its own earned date (the rewards ledger uses it) and takes
    // the purchase's category, like a cashback linked at import.
    const cashback=link.kind==="cashback";
    await sb(`transactions?id=eq.${link.reimbursement.id}`,{method:"PATCH",headers:{"Prefer":"return=representation"},body:JSON.stringify({
      transaction_group_id:groupId,
      ...(cashback?{}:{date:expDate}),
      service_start:expSS,service_end:expSE,
      service_days:reimbSD,daily_cost:reimbDC,
      ...((cashback||link.reimbursement.category_id==="other")&&link.expense.category_id?{category_id:link.expense.category_id}:{})
    })});
    if(!link.expense.transaction_group_id){
      await sb(`transactions?id=eq.${link.expense.id}`,{method:"PATCH",headers:{"Prefer":"return=representation"},body:JSON.stringify({transaction_group_id:groupId})});
    }
  }
  console.log(`Linked ${links.length} reimbursement(s)`);
}

function showLinkConfirmModal(links){
  const bg=h("div",{class:"modal-bg"});
  const modal=h("div",{class:"modal",style:{maxWidth:"560px"}});
  const hdr=h("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:"16px"}});
  const hdrText=h("div",{});
  hdrText.append(h("h3",{style:{margin:"0",fontSize:"18px"}},"Confirm Auto-Links"));
  hdrText.append(h("div",{style:{fontSize:"12px",color:"rgba(255,255,255,0.4)",marginTop:"4px"}},`${links.length} suggested link${links.length>1?"s":""} — uncheck to reject permanently`));
  hdr.append(hdrText);
  const closeBtn=h("button",{style:{background:"rgba(255,255,255,0.06)",border:"none",borderRadius:"8px",width:"32px",height:"32px",cursor:"pointer",color:"rgba(255,255,255,0.5)",fontSize:"16px"},onClick:()=>bg.remove()},"✕");
  hdr.append(closeBtn);
  modal.append(hdr);
  const checkboxes=[];
  links.forEach((link,i)=>{
    const row=h("div",{style:{background:"rgba(255,255,255,0.04)",borderRadius:"8px",padding:"12px 14px",marginBottom:"8px",display:"flex",gap:"12px",alignItems:"flex-start"}});
    const chk=h("input",{type:"checkbox",checked:true,style:{marginTop:"3px",flexShrink:"0"}});
    checkboxes.push(chk);
    const info=h("div",{style:{flex:"1",fontSize:"13px"}});
    const reimbColor=link.reimbursement.amount_usd<0?"#81B29A":"rgba(255,255,255,0.7)";
    const expRow=h("div",{style:{display:"flex",justifyContent:"space-between",marginBottom:"4px"}});
    expRow.append(h("span",{style:{color:"rgba(255,255,255,0.7)"}},link.expense.description));
    expRow.append(h("span",{style:{fontFamily:"var(--mono)",color:"rgba(255,255,255,0.5)"}},fmtF(link.expense.amount_usd)));
    const reimbRow=h("div",{style:{display:"flex",justifyContent:"space-between",marginBottom:"6px"}});
    reimbRow.append(h("span",{style:{color:reimbColor}},link.reimbursement.description));
    reimbRow.append(h("span",{style:{fontFamily:"var(--mono)",color:reimbColor}},fmtF(link.reimbursement.amount_usd)));
    const meta=h("div",{style:{fontSize:"11px",color:"rgba(255,255,255,0.25)"}},`${fmtD(link.expense.date)} · ${link.expense.payment_type||""} · score ${link.score}`);
    info.append(expRow,reimbRow,meta);
    row.append(chk,info);
    modal.append(row);
  });
  const errEl=h("div",{style:{color:"var(--r)",fontSize:"11px",minHeight:"16px",marginBottom:"4px"}});
  modal.append(errEl);
  const btnRow=h("div",{style:{display:"grid",gridTemplateColumns:"1fr auto",gap:"8px",marginTop:"8px"}});
  const confirmBtn=h("button",{class:"btn",style:{background:"rgba(129,178,154,0.2)",color:"var(--g)"},onClick:async()=>{
    const selected=links.filter((_,i)=>checkboxes[i].checked);
    const rejected=links.filter((_,i)=>!checkboxes[i].checked);
    if(rejected.length)rejectLinks(rejected);
    if(!selected.length){bg.remove();return}
    confirmBtn.textContent="Linking...";confirmBtn.disabled=true;
    try{await applyReimbursementLinks(selected);bg.remove()}
    catch(e){errEl.textContent="Failed: "+e.message;confirmBtn.textContent="Link Selected";confirmBtn.disabled=false}
  }},"Link Selected");
  const rejectAllBtn=h("button",{class:"btn",style:{background:"rgba(255,255,255,0.04)",color:"rgba(255,255,255,0.4)",width:"auto",padding:"12px 20px"},onClick:()=>{rejectLinks(links);bg.remove()}},"Reject All");
  btnRow.append(confirmBtn,rejectAllBtn);
  modal.append(btnRow);
  bg.append(modal);
  document.body.append(bg);
}

async function linkToGroup(txnA,txnB){
  const gA=txnA.transaction_group_id,gB=txnB.transaction_group_id;
  let targetGroup;
  if(gA&&gB&&gA!==gB){
    targetGroup=Math.min(gA,gB);const oldGroup=Math.max(gA,gB);
    await sb(`transactions?transaction_group_id=eq.${oldGroup}`,{method:"PATCH",headers:{"Prefer":"return=representation"},body:JSON.stringify({transaction_group_id:targetGroup})});
  }else if(gA){targetGroup=gA}
  else if(gB){targetGroup=gB}
  else{targetGroup=Math.min(txnA.id,txnB.id)}
  const ids=[txnA.id,txnB.id].filter(id=>{const t=id===txnA.id?txnA:txnB;return t.transaction_group_id!==targetGroup});
  if(ids.length){await sb(`transactions?id=in.(${ids.join(",")})`,{method:"PATCH",headers:{"Prefer":"return=representation"},body:JSON.stringify({transaction_group_id:targetGroup})})}
  txnA.transaction_group_id=targetGroup;txnB.transaction_group_id=targetGroup;
  return targetGroup;
}

// After deleting transaction(s), any group left with a single member is no
// longer a real link — clear that lone member's group so it reads as unlinked.
// Returns [{id, groupId}] of the members cleared, so a delete-undo can relink.
async function pruneOrphanGroups(groupIds){
  const cleared=[];const seen=new Set();
  for(const gid of groupIds){
    if(gid==null||seen.has(gid))continue;seen.add(gid);
    try{
      const remaining=await sb(`transactions?transaction_group_id=eq.${gid}&select=id`);
      if(remaining.length===1){
        await sb(`transactions?id=eq.${remaining[0].id}`,{method:"PATCH",headers:{"Prefer":"return=minimal"},body:JSON.stringify({transaction_group_id:null})});
        cleared.push({id:remaining[0].id,groupId:gid});
      }
    }catch(e){console.warn("pruneOrphanGroups failed for group",gid,e)}
  }
  return cleared;
}

async function unlinkFromGroup(txnId,groupId){
  await sb(`transactions?id=eq.${txnId}`,{method:"PATCH",headers:{"Prefer":"return=representation"},body:JSON.stringify({transaction_group_id:null})});
  const remaining=await sb(`transactions?transaction_group_id=eq.${groupId}&select=id`);
  if(remaining.length<=1&&remaining.length>0){
    await sb(`transactions?id=eq.${remaining[0].id}`,{method:"PATCH",headers:{"Prefer":"return=representation"},body:JSON.stringify({transaction_group_id:null})});
  }
}

async function fetchReimburseFriends(){
  const seen={};const result=[];
  function add(name){
    const n=String(name||"").trim();if(!n)return;
    const key=n.toLowerCase();if(seen[key])return;seen[key]=true;result.push(n);
  }
  try{
    if(typeof householdMembers!=="undefined"&&householdMembers){
      const me=splitOwner();householdMembers.forEach(m=>{if(m.owner!==me)add(m.display_name)});
    }
  }catch(e){}
  const reimbRows=await sb("transactions?description=like.Reimbursed*&amount_usd=lt.0&select=description,date&order=date.desc&limit=5000");
  for(const r of reimbRows){const m=r.description.match(/-\s*(\w+)\s*$/);if(m)add(m[1])}
  return result.slice(0,15);
}

// Whose charge is being split. Mark can work in Shilpa's ledger from his own login, so
// "me" in a split is the owner of the charge (or of the open ledger), never the login.
function splitOwner(txn){
  const o=txn&&txn.owner;
  if(o!=null&&(typeof canWriteOwner!=="function"||canWriteOwner(o)))return o;
  return typeof writeOwner==="function"?writeOwner():currentOwner;
}
// Splitwise records the login that calls it as the payer, so a charge someone else paid
// can't be pushed from here. When the other side is a household member their share waits
// as "not on Splitwise", and approving it adds the expense with the right payer (FEA-137).
function splitwiseHandoff(txn,person){
  const me=splitOwner(txn);
  if(me==null||me===currentOwner)return false;
  if(resolveHouseholdOwner(person,me))return true;
  const m=(householdMembers||[]).find(x=>x.owner===me);
  throw new Error(`${(m&&m.display_name)||me} paid this, so it has to be added to Splitwise from their login`);
}

async function createReimbursement(originalTxn,person,splitRatio,paymentType,note,credit,householdShareAmount){
  const reimbAmount=Math.round(-(originalTxn.amount_usd*splitRatio)*100)/100;
  const ss=originalTxn.service_start||originalTxn.date;
  const se=originalTxn.service_end||originalTxn.date;
  const serviceDays=daysInclusive(ss,se);
  const dailyCost=Math.round(reimbAmount/serviceDays*1e6)/1e6;
  const firstName=person.split(" ")[0];
  const description=`Reimbursed - ${originalTxn.description} - ${firstName}`;
  const newTxn={
    date:originalTxn.date,
    service_start:ss,
    service_end:se,
    description,
    category_id:originalTxn.category_id,
    original_amount:reimbAmount,
    currency:"USD",
    fx_rate:1,
    amount_usd:reimbAmount,
    payment_type:paymentType,
    tags:parseTags(txnTags(originalTxn).map(t=>t.toLowerCase())),
    daily_cost:dailyCost,
    service_days:serviceDays,
    credit:paymentType==="Transfer"?(credit||""):""
  };
  const me=splitOwner(originalTxn);
  if(me!=null)newTxn.owner=me;
  const result=await sb("transactions",{method:"POST",headers:{"Prefer":"return=representation"},body:JSON.stringify(newTxn)});
  const newId=result[0]?.id;
  let groupId=null;
  if(newId){
    const newTxnObj={id:newId,transaction_group_id:null};
    groupId=await linkToGroup(originalTxn,newTxnObj);
  }
  state.txnCount++;
  // Cross-person mirror: if the reimbursing party is a household member, queue
  // a pending expense in their ledger for approval (plan Phase 5).
  try{
    const mirrorAmount=householdShareAmount==null?Math.abs(reimbAmount):householdShareAmount;
    await mirrorReimbursementToHousehold(originalTxn,person,mirrorAmount,paymentType,ss,se,serviceDays);
  }
  catch(e){console.warn("Household reimbursement mirror failed:",e)}
  // Return linkage so the caller can optionally push to Splitwise (FEA-29C).
  return{result,newId,groupId,originalId:originalTxn.id,reimbAmount};
}

// Push a rent split to Splitwise using the remembered friend/group mapping for
// `person` (falling back to a name match against the live friend list). Mirrors
// the payload the manual Reimburse form builds (group participants vs 1:1 friend).
async function pushRentSplitToSplitwise(rentTxn,r,person){
  const reimbAmt=Math.abs((r&&r.reimbAmount)||0);
  if(!(reimbAmt>0))return;
  let map=await getSwFriendMap(person);
  if(!map){const fn=person.split(" ")[0];if(fn&&fn!==person)map=await getSwFriendMap(fn)}
  let friendId=map&&map.sw_user_id;
  const groupId=(map&&map.sw_group_id)||0;
  if(!friendId){
    try{
      const friends=await swFetchFriends();
      const hit=matchSwFriend(friends,person);
      if(hit)friendId=hit.id;
    }catch(e){}
  }
  if(!friendId)throw new Error(`no Splitwise friend mapping for "${person}"`);
  const base={
    group_id:groupId||0,
    cost:Math.round(rentTxn.amount_usd*100)/100,
    date:rentTxn.date,
    description:(rentTxn.description||"Rent").replace(/^Reimbursed\s*-\s*/i,""),
    currency_code:"USD",details:"",
    expense_txn_id:rentTxn.id,
    reimburse_txn_id:r&&r.newId,
    transaction_group_id:r&&r.groupId
  };
  const payload=groupId
    ?{...base,participants:[{user_id:friendId,owed:reimbAmt}]}
    :{...base,friend_user_id:friendId,friend_owed:reimbAmt};
  const res=await swCreateExpense(payload);
  if(res&&res.expense_id&&rentTxn.id){
    try{await sb(`pending_shared_txns?source_txn_id=eq.${rentTxn.id}&sw_expense_id=is.null`,{method:"PATCH",headers:{"Prefer":"return=minimal"},body:JSON.stringify({sw_expense_id:res.expense_id})})}catch(e){}
  }
  return res;
}

// ── Splitwise write-back (FEA-29C) ──
// Call the auth-gated splitwise-sync Edge Function with a write action.
async function swCallEdge(payload){
  const token=(typeof currentSession!=="undefined"&&currentSession?.access_token)||SB_KEY;
  const r=await fetch(`${SB_URL}/functions/v1/splitwise-sync`,{
    method:"POST",
    headers:{"Authorization":`Bearer ${token}`,"apikey":SB_KEY,"Content-Type":"application/json"},
    body:JSON.stringify(payload||{})
  });
  const txt=await r.text();
  let data;try{data=txt?JSON.parse(txt):{}}catch(e){throw new Error(txt||"Bad response")}
  if(!r.ok){
    const msg=typeof data.error==="string"?data.error:(data.error?JSON.stringify(data.error):String(r.status));
    const det=data.detail==null?"":(typeof data.detail==="string"?data.detail:JSON.stringify(data.detail));
    throw new Error(det?msg+": "+det:msg);
  }
  return data;
}
async function swFetchFriends(){const d=await swCallEdge({action:"friends"});return d.friends||[]}
async function swFetchGroups(){const d=await swCallEdge({action:"groups"});return {groups:d.groups||[],me:d.current_user_id||null}}
async function swCreateExpense(payload){return await swCallEdge({...(payload||{}),action:"create_expense"})}
// Per-account connection (FEA-29D): each logged-in user connects their own key.
async function swAccountStatus(){return await swCallEdge({action:"account_status"})}
async function swSetKey(apiKey){return await swCallEdge({action:"set_key",api_key:apiKey})}
async function swDisconnect(){return await swCallEdge({action:"disconnect"})}
async function swRegisterImported(expenseId,txnId){return await swCallEdge({action:"register_imported",expense_id:expenseId,txn_id:txnId})}

// Persisted label -> Splitwise friend mapping, scoped to the ledger being written.
function normPersonLabel(s){return String(s||"").trim().toLowerCase()}
function swMapOwnerQS(){
  let qs="";
  if(currentHousehold!=null)qs+=`&household_id=eq.${currentHousehold}`;
  const o=typeof writeOwner==="function"?writeOwner():currentOwner;
  if(o!=null)qs+=`&owner=eq.${encodeURIComponent(o)}`;
  return qs;
}
function matchSwFriend(friends,label){
  const key=normPersonLabel(label);if(!key||!friends||!friends.length)return null;
  const first=key.split(/\s+/)[0];
  const named=friends.filter(f=>{
    const n=normPersonLabel(f.name);
    return n===key||n===first||n.split(/\s+/)[0]===first;
  });
  if(!named.length)return null;
  const exact=named.find(f=>normPersonLabel(f.name)===key);
  return exact||named[0];
}
async function getSwFriendMap(label){
  const key=normPersonLabel(label);if(!key)return null;
  try{
    const rows=await sb(`splitwise_friend_map?person_label=eq.${encodeURIComponent(key)}&limit=1${swMapOwnerQS()}`);
    return (rows&&rows[0])||null;
  }catch(e){console.warn("getSwFriendMap failed:",e);return null}
}
async function saveSwFriendMap(label,friend,group){
  const key=normPersonLabel(label);if(!key||!friend||!friend.id)return;
  try{await sb(`splitwise_friend_map?person_label=eq.${encodeURIComponent(key)}${swMapOwnerQS()}`,{method:"DELETE",headers:{"Prefer":"return=minimal"}});}catch(e){}
  const row={person_label:key,sw_user_id:friend.id,sw_name:friend.name||""};
  if(group&&group.id){row.sw_group_id=group.id;row.sw_group_name=group.name||""}
  await sb("splitwise_friend_map",{method:"POST",headers:{"Prefer":"return=minimal"},body:JSON.stringify(row)});
}

// Resolve a free-text person name to another household member's owner key.
function resolveHouseholdOwner(person,me=splitOwner()){
  if(!person||!householdMembers||!householdMembers.length)return null;
  const p=person.trim().toLowerCase();
  if(!p)return null;
  for(const m of householdMembers){
    if(m.owner===me)continue;
    const dn=(m.display_name||"").toLowerCase();
    const fn=dn.split(" ")[0];
    if(dn===p||fn===p||m.owner.toLowerCase()===p||(fn&&p.startsWith(fn)))return m.owner;
  }
  return null;
}

// Queue the other person's share as a pending expense in their ledger.
async function mirrorReimbursementToHousehold(originalTxn,person,reimbAmount,paymentType,ss,se,serviceDays){
  if(currentOwner==null||currentHousehold==null)return;
  const fromOwner=splitOwner(originalTxn);
  const toOwner=resolveHouseholdOwner(person,fromOwner);
  if(!toOwner)return;
  const shareAmt=Math.abs(reimbAmount);
  if(!(shareAmt>0))return;
  const proposed={
    date:originalTxn.date,
    service_start:ss,service_end:se,
    description:originalTxn.description,
    category_id:originalTxn.category_id,
    original_amount:shareAmt,currency:"USD",fx_rate:1,
    amount_usd:shareAmt,
    payment_type:paymentType,
    tags:parseTags(txnTags(originalTxn).map(t=>t.toLowerCase())),
    daily_cost:Math.round(shareAmt/serviceDays*1e6)/1e6,
    service_days:serviceDays,
    credit:"",
    owner:toOwner,
    household_id:currentHousehold
  };
  await sb("pending_shared_txns",{method:"POST",headers:{"Prefer":"return=minimal"},body:JSON.stringify({
    household_id:currentHousehold,
    from_owner:fromOwner,
    to_owner:toOwner,
    source_txn_id:originalTxn.id,
    proposed_txn:proposed,
    status:"pending"
  })});
}

// Join an accepted household share to the same linked group as the source
// charge (the txn the other person reimbursed). Combined view then shows
// charge + their reimbursement + your share together; person views stay
// owner-filtered (ledger backfill uses ownerQS).
async function linkAcceptedSharedToSource(sourceTxnId,newTxn){
  if(!sourceTxnId||!newTxn||!newTxn.id)return;
  try{
    const src=await sb(`transactions?id=eq.${sourceTxnId}&select=id,transaction_group_id&limit=1`);
    const parent=src&&src[0];
    if(!parent)return;
    await linkToGroup(
      {id:parent.id,transaction_group_id:parent.transaction_group_id||null},
      {id:newTxn.id,transaction_group_id:newTxn.transaction_group_id||null}
    );
  }catch(e){console.warn("Shared txn parent link failed:",e)}
}

// Approve a pending household share: claim it (so the inbox and an import can't
// both add it), insert it into my ledger, and join it to the source's group.
// Returns the new transaction id, or null if it was already resolved.
// Put a share that never reached Splitwise there, with its sender as the payer (FEA-137).
// Safe to repeat: the function finds an expense it already created.
async function pushShareToSplitwise(r){
  if(r.sw_expense_id)return r.sw_expense_id;
  const token=(typeof currentSession!=="undefined"&&currentSession?.access_token)||SB_KEY;
  const res=await fetch(`${SB_URL}/functions/v1/splitwise-share`,{method:"POST",
    headers:{"Authorization":`Bearer ${token}`,"apikey":SB_KEY,"Content-Type":"application/json"},body:JSON.stringify({share_id:r.id})});
  const out=await res.json().catch(()=>({}));
  if(!res.ok||!out.expense_id)throw new Error(out.error||`Splitwise: ${res.status}`);
  r.sw_expense_id=out.expense_id;
  return out.expense_id;
}
async function approveSharedTxn(r){
  const claimed=await sb(`pending_shared_txns?id=eq.${r.id}&status=eq.pending`,{method:"PATCH",headers:{"Prefer":"return=representation"},body:JSON.stringify({status:"approved",resolved_at:new Date().toISOString()})});
  if(!claimed||!claimed.length)return null;
  let newId=null;
  try{
    const ins=await sb("transactions",{method:"POST",headers:{"Prefer":"return=representation"},body:JSON.stringify(r.proposed_txn||{})});
    newId=ins&&ins[0]&&ins[0].id;
  }catch(e){
    await sb(`pending_shared_txns?id=eq.${r.id}`,{method:"PATCH",headers:{"Prefer":"return=minimal"},body:JSON.stringify({status:"pending",resolved_at:null})}).catch(()=>{});
    throw e;
  }
  if(newId)await linkAcceptedSharedToSource(r.source_txn_id,{id:newId,transaction_group_id:null});
  // If this share was also pushed to Splitwise, pre-register the shared expense
  // as imported so my own Splitwise sync won't re-import it.
  if(r.sw_expense_id){try{await swRegisterImported(r.sw_expense_id,newId||null)}catch(e){console.warn("Splitwise dedup register failed:",e)}}
  dcInvalidateTxns();state.txnCount++;
  return newId;
}

// Inbox: surface pending shared transactions addressed to the signed-in user.
async function checkPendingSharedTxns(){
  if(currentOwner==null)return;
  try{
    const rows=await sb(`pending_shared_txns?to_owner=eq.${encodeURIComponent(currentOwner)}&status=eq.pending&order=created_at.desc`);
    const old=document.getElementById("sharedTxnBanner");if(old)old.remove();
    if(!rows||!rows.length)return;
    const banner=document.createElement("div");
    banner.id="sharedTxnBanner";
    banner.style.cssText="background:rgba(129,178,154,0.15);color:var(--g);text-align:center;padding:6px 12px;font-size:11px;border-bottom:1px solid rgba(129,178,154,0.2);cursor:pointer";
    banner.innerHTML=`\uD83E\uDD1D ${rows.length} shared transaction${rows.length>1?"s":""} to review \u2014 <b>Review</b>`;
    banner.onclick=()=>showSharedTxnApprovalModal(rows);
    const hdr=document.querySelector(".hdr");if(hdr)hdr.after(banner);
  }catch(e){console.warn("Shared txn check failed:",e)}
}

function showSharedTxnApprovalModal(rows){
  const existing=document.querySelector(".modal-bg");if(existing)existing.remove();
  const bg=h("div",{class:"modal-bg",onClick:e=>{if(e.target===bg&&!running)bg.remove()}});
  const modal=h("div",{class:"modal",style:{maxWidth:"560px"}});
  const hdr=h("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:"16px"}});
  const hdrText=h("div",{});
  hdrText.append(h("h3",{style:{margin:"0",fontSize:"18px"}},"Shared Transactions"));
  hdrText.append(h("div",{style:{fontSize:"12px",color:"rgba(255,255,255,0.4)",marginTop:"4px"}},"Approve to add to your ledger, or reject"));
  hdr.append(hdrText);
  hdr.append(h("button",{style:{background:"rgba(255,255,255,0.06)",border:"none",borderRadius:"8px",width:"32px",height:"32px",cursor:"pointer",color:"rgba(255,255,255,0.5)",fontSize:"16px"},onClick:()=>bg.remove()},"\u2715"));
  modal.append(hdr);
  const list=h("div",{});
  const bulk=h("div",{});
  modal.append(bulk,list);
  // Shares whose sender never got them onto Splitwise: add them on approval.
  const pushCb=h("input",{type:"checkbox",style:{width:"auto",margin:"0"}});pushCb.checked=true;
  const needsPush=r=>!r.sw_expense_id&&(r.proposed_txn||{}).payment_type==="Splitwise";
  let running=false;
  async function approveOne(r){
    if(pushCb.checked&&needsPush(r))await pushShareToSplitwise(r);
    await approveSharedTxn(r);
    r.status="approved";
  }
  function renderBulk(pend){
    bulk.innerHTML="";
    const missing=pend.filter(needsPush);
    if(pend.length<2&&!missing.length)return;
    const total=pend.reduce((a,r)=>a+(parseFloat((r.proposed_txn||{}).amount_usd)||0),0);
    const box=h("div",{style:{background:"rgba(129,178,154,0.08)",borderRadius:"8px",padding:"12px 14px",marginBottom:"12px"}});
    if(missing.length){
      const who=[...new Set(missing.map(r=>memberName(r.from_owner)))].join(" and ");
      box.append(h("label",{style:{display:"flex",alignItems:"flex-start",gap:"8px",fontSize:"12px",color:"rgba(255,255,255,0.8)",cursor:"pointer",marginBottom:"10px"}},pushCb,
        h("span",{},`${missing.length} ${missing.length>1?"are":"is"} not on Splitwise yet. Add ${missing.length>1?"them":"it"} when approved, as paid by ${who}.`)));
    }
    const msg=h("div",{style:{color:"var(--r)",fontSize:"11px",marginTop:"6px"}});
    const all=h("button",{class:"btn",style:{background:"rgba(129,178,154,0.2)",color:"var(--g)"},onClick:async()=>{
      if(running)return;running=true;all.disabled=true;
      let wake=null;try{if(navigator.wakeLock)wake=await navigator.wakeLock.request("screen")}catch(e){}
      const fails=[];
      for(let i=0;i<pend.length;i++){
        all.textContent=`Approving ${i+1} of ${pend.length}\u2026 keep this open`;
        try{await approveOne(pend[i])}catch(e){fails.push(e.message);pend[i]._err=e.message}
      }
      try{if(wake)await wake.release()}catch(e){}
      running=false;
      document.getElementById("dbStatus").textContent=`\u25CF ${state.txnCount.toLocaleString()} txns`;
      renderRows();
      if(fails.length)alert(`${pend.length-fails.length} approved. ${fails.length} failed and are still here to try again.`);
    }},`Approve all ${pend.length} \u00b7 ${fmtF(total)}`);
    box.append(all,msg);bulk.append(box);
  }

  function memberName(owner){const m=(householdMembers||[]).find(x=>x.owner===owner);return m?m.display_name:owner}

  function renderRows(){
    list.innerHTML="";
    const pend=rows.filter(r=>r.status==="pending");
    if(!pend.length){bg.remove();const b=document.getElementById("sharedTxnBanner");if(b)b.remove();return}
    renderBulk(pend);
    pend.forEach(r=>{
      const p=r.proposed_txn||{};
      const row=h("div",{style:{background:"rgba(255,255,255,0.04)",borderRadius:"8px",padding:"12px 14px",marginBottom:"8px"}});
      const top=h("div",{style:{display:"flex",justifyContent:"space-between",marginBottom:"6px"}});
      top.append(h("span",{style:{color:"rgba(255,255,255,0.85)",fontSize:"13px"}},p.description||"(no description)"));
      top.append(h("span",{style:{fontFamily:"var(--mono)",color:"var(--r)",fontSize:"13px"}},fmtF(p.amount_usd||0)));
      const meta=h("div",{style:{fontSize:"11px",color:"rgba(255,255,255,0.35)",marginBottom:"8px"}},
        `${fmtD(p.date)} \u00B7 ${p.category_id||""} \u00B7 ${p.payment_type||""} \u00B7 from ${memberName(r.from_owner)}${needsPush(r)?" \u00B7 not on Splitwise":""}`);
      const btns=h("div",{style:{display:"flex",gap:"8px"}});
      const err=h("div",{style:{color:"var(--r)",fontSize:"11px",minHeight:"14px",marginTop:"6px"}},r._err||"");
      const approve=h("button",{class:"btn",style:{background:"rgba(129,178,154,0.2)",color:"var(--g)",padding:"8px 16px",width:"auto"},onClick:async()=>{
        if(running)return;
        approve.disabled=true;approve.textContent="Adding...";
        try{
          await approveOne(r);
          document.getElementById("dbStatus").textContent=`\u25CF ${state.txnCount.toLocaleString()} txns`;
          renderRows();
        }catch(e){err.textContent="Failed: "+e.message;approve.disabled=false;approve.textContent="Approve"}
      }},"Approve");
      const reject=h("button",{class:"btn",style:{background:"rgba(255,255,255,0.04)",color:"rgba(255,255,255,0.4)",padding:"8px 16px",width:"auto"},onClick:async()=>{
        reject.disabled=true;reject.textContent="...";
        try{
          await sb(`pending_shared_txns?id=eq.${r.id}`,{method:"PATCH",headers:{"Prefer":"return=minimal"},body:JSON.stringify({status:"rejected",resolved_at:new Date().toISOString()})});
          r.status="rejected";renderRows();
        }catch(e){err.textContent="Failed: "+e.message;reject.disabled=false;reject.textContent="Reject"}
      }},"Reject");
      btns.append(approve,reject);
      row.append(top,meta,btns,err);
      list.append(row);
    });
  }
  renderRows();
  bg.append(modal);document.body.append(bg);
}
