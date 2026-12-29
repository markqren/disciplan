// Bank feed (FEA-129): Plaid rows that Claude staged in bank_feed_txns, imported
// through the same pipeline as a statement CSV. Each staged row becomes a
// synthetic statement row for its BANK_PROFILES layout and goes through
// transformCSVRow unchanged. Plaid's sign matches amount_usd (positive = out).

const BANK_FEED_PROFILES=["chase","chase_checking","amex","bilt","apple","wells_fargo","schwab"];
const BANK_FEED_PFC_CAT={FOOD_AND_DRINK:"Food & Drink",GENERAL_MERCHANDISE:"Shopping",TRAVEL:"Travel",TRANSPORTATION:"Travel",ENTERTAINMENT:"Entertainment",RENT_AND_UTILITIES:"Bills & Utilities",MEDICAL:"Health & Wellness",PERSONAL_CARE:"Health & Wellness",HOME_IMPROVEMENT:"Home"};
// Mirrors disciplan.bank_feed_is_card_payment and chase_checking classifyRow.
const BANK_FEED_CARD_PAY_RE=/PAYMENT TO CHASE CARD ENDING|CHASE CREDIT CRD\s+(AUTOPAY|EPAY|RETRY PYMT)|AMERICAN EXPRESS ACH PMT|APPLECARD GSBANK|WF CREDIT CARD\s+AUTO PAY|WELLS FARGO CARD|BILT CARD|ORIG CO NAME:BILT/;
const BANK_FEED_HINT_SOURCES={gmail:"Gmail",shopping:"Shopping",trips:"Trips",disciplan_tags:"Trips",journal:"Journal",mark:"Mark",disciplan_rules:"Disciplan rule"};

function bankFeedMDY(iso){const[y,m,d]=String(iso||"").slice(0,10).split("-");return m&&d?`${m}/${d}/${y}`:""}
function bankFeedShift(iso,n){const d=new Date(iso+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
function bankFeedDayDiff(a,b){return Math.abs((new Date(a+"T00:00:00Z")-new Date(b+"T00:00:00Z"))/864e5)}

function bankFeedBankCategory(f){
  const d=f.pfc_detailed||"";
  if(/GAS/.test(d))return "Gas";
  if(/GROCERIES/.test(d))return "Groceries";
  return BANK_FEED_PFC_CAT[f.pfc_primary]||"";
}

function bankFeedIsCardPayment(f){
  return f.pfc_detailed==="LOAN_PAYMENTS_CREDIT_CARD_PAYMENT"||BANK_FEED_CARD_PAY_RE.test((f.name||"").toUpperCase());
}

// Chase checking Type, so classifyRow takes the same branch as for the CSV.
function bankFeedCheckingType(f){
  const u=(f.name||"").toUpperCase();
  const out=Number(f.amount)>0;
  // The Chase export marks only Chase card payments LOAN_PMT; other issuers' payments
  // are ACH rows that classifyRow names from the description.
  const otherIssuer=BANK_FEED_CARD_PAY_RE.test(u)&&!/CHASE/.test(u);
  if(bankFeedIsCardPayment(f)&&!otherIssuer)return "LOAN_PMT";
  if(/\bATM\b/.test(u)&&!/FEE/.test(u))return "ATM";
  if(/ZELLE/.test(u))return out?"QUICKPAY_DEBIT":"QUICKPAY_CREDIT";
  if(!out)return "ACH_CREDIT";
  return f.payment_channel==="in store"?"DEBIT_CARD":"ACH_DEBIT";
}

// One staged row in the column layout of its statement profile.
function bankFeedRow(f,profileName){
  const amt=Number(f.amount)||0;
  const name=f.name||f.merchant_name||"";
  if(profileName==="chase_checking"){
    return{"Posting Date":bankFeedMDY(f.date),Description:name,Amount:String(-amt),Type:bankFeedCheckingType(f)};
  }
  if(profileName==="wells_fargo"){
    // No Type column in the WF export; _cardPayment carries Plaid's card-payment read to classifyRow.
    return{DATE:bankFeedMDY(f.date),DESCRIPTION:name,AMOUNT:String(-amt),"CHECK #":"",STATUS:"Posted",_cardPayment:amt>0&&bankFeedIsCardPayment(f)};
  }
  if(profileName==="schwab"){
    return{Date:bankFeedMDY(f.date),Description:name,Amount:String(-amt)};
  }
  const date=bankFeedMDY(f.authorized_date||f.date);
  const cat=bankFeedBankCategory(f);
  const isPay=bankFeedIsCardPayment(f)||f.pfc_primary==="LOAN_PAYMENTS"||/PAYMENT\s*-?\s*THANK YOU|AUTOMATIC PAYMENT/i.test(name);
  if(profileName==="amex"){
    const desc=isPay&&!BANK_PROFILES.amex.detectPayment({Description:name})?"ONLINE PAYMENT - "+name:name;
    return{Date:date,Description:desc,Amount:String(amt),Category:cat};
  }
  if(profileName==="bilt"){
    // BANK_PROFILES.bilt finds payments by "payment" in a negative row and rent by
    // "housing" in a positive one; Plaid's Bilt names already match the CSV.
    const desc=isPay&&amt<0&&!/payment/i.test(name)?"Payment - "+name:name;
    return{"Transaction Date":date,"Posted Date":bankFeedMDY(f.date),Description:desc,Amount:String(amt)};
  }
  if(profileName==="apple"){
    return{"Transaction Date":date,"Clearing Date":bankFeedMDY(f.date),Description:name,Merchant:f.merchant_name||"",Category:cat,
      Type:isPay?"Payment":amt<0?"Credit":"Purchase","Amount (USD)":String(amt)};
  }
  return{"Transaction Date":date,Description:name,Amount:String(-amt),Category:cat,Type:isPay?"Payment":amt<0?"Return":"Sale"};
}

function bankFeedToCandidates(feedRows,profileName,paymentType,bulkTag,owner){
  const profile={name:profileName,...BANK_PROFILES[profileName]};
  const task=profile.isCheckingAccount?"debit":"credit";
  return feedRows.map((f,i)=>{
    const c=transformCSVRow(bankFeedRow(f,profileName),profile,paymentType,bulkTag,i);
    c._feedId=f.id;c._feedRow=f;c._hints=f.hints||null;
    c._monthlyChecklistTask=task;c._monthlyChecklistOwner=owner;
    return c;
  });
}

function bankFeedHintHash(hn){
  if(!hn)return "";
  const s=JSON.stringify(hn);let x=5381;
  for(let i=0;i<s.length;i++)x=((x<<5)+x)^s.charCodeAt(i);
  return(x>>>0).toString(36);
}

function bankFeedNeedsAI(c){return c._status!=="skipped"&&!c._isTransfer&&!c._isCCPayment&&!c._isBillPay&&!c._isPayroll&&!c._isRent}

// Claude's hints, applied after applyAIResults. linkInfo: {txn_id: {transaction_group_id}}.
function applyBankFeedHints(candidates,tagNames,linkInfo){
  for(const c of candidates){
    const hn=c._hints;
    if(!hn||c._status==="skipped"||c._isCCPayment||c._isTransfer)continue;
    if(hn.confidence==="high"){
      if(hn.category_id&&CATS_LIST.some(x=>x.id===hn.category_id)&&hn.category_id!==c.category_id){
        c.category_id=hn.category_id;
        setDefaultPeriod(c);
      }
      if(hn.description)c.description=hn.description;
      if(hn.category_id)c.ai_confidence="high";
    }
    const sp=hn.service_period;
    const t=String(hn.tag||"").toLowerCase().trim();
    if(t&&(tagNames.has(t)||hn.tag_meta)&&!parseTags((c.tag||"").toLowerCase()).includes(t)){
      c.tag=fmtTags(parseTags(c.tag).concat(t));
      if(!tagNames.has(t))c._tagMeta=Object.assign({},hn.tag_meta,{name:t});
    }
    // A better description or the trip tag can say what a utility charge covers.
    if(c.category_id==="utilities")setDefaultPeriod(c);
    if(sp&&/^\d{4}-\d{2}-\d{2}$/.test(sp.start||"")&&/^\d{4}-\d{2}-\d{2}$/.test(sp.end||"")&&sp.end>=sp.start){
      c.service_start=sp.start;c.service_end=sp.end;
    }
    c.service_days=daysInclusive(c.service_start,c.service_end);
    c.daily_cost=Math.round(c.amount_usd/c.service_days*1e6)/1e6;
    const lid=hn.link&&Number(hn.link.txn_id);
    if(lid&&linkInfo&&linkInfo[lid]){
      c._linkToTransactionId=lid;
      c._linkToGroupId=linkInfo[lid].transaction_group_id||null;
    }
  }
}

// A Schwab ATM fee rebate whose withdrawal is still waiting in the same review
// (bank_feed_precover left review_detail.rebate_for_feed_id) links to that staged row.
function linkBankFeedRebates(candidates){
  candidates.forEach(c=>{
    const fid=c._feedRow&&c._feedRow.review_detail&&Number(c._feedRow.review_detail.rebate_for_feed_id);
    if(!fid||c._linkToTransactionId||c._status==="skipped")return;
    const si=candidates.findIndex(o=>o._feedId===fid&&o!==c&&o._status!=="skipped");
    if(si>=0)c._linkToStagedIdx=si;
  });
}

// Emailed rows (FEA-129E) come without Claude's trip hints, so suggest the trip
// whose dates cover the purchase. Only the owner's own (or unowned) trips set the
// tag; another member's trip just gets a note. Runs after applyAIResults.
const BANK_FEED_NO_TRIP_CATS=new Set(["rent","utilities","financial","income","investment","adjustment"]);
function suggestBankFeedTrips(candidates,tagRows,owner){
  const trips=(tagRows||[]).filter(t=>t.start_date&&t.end_date&&(t.tag_type==="trip"||t.tag_type==="event")
    &&bankFeedDayDiff(t.start_date,t.end_date)<45);
  if(!trips.length)return;
  const len=t=>bankFeedDayDiff(t.start_date,t.end_date);
  for(const c of candidates){
    const f=c._feedRow;
    if(!f||f.source!=="plaid_email"||c._hints||c._status==="skipped"||!(c.amount_usd>0))continue;
    if(c._isTransfer||c._isCCPayment||c._isBillPay||c._isPayroll||c._isRent||c._isCredit)continue;
    if(BANK_FEED_NO_TRIP_CATS.has(c.category_id)||daysInclusive(c.service_start,c.service_end)>31)continue;
    const d=f.authorized_date||f.date;
    const hits=trips.filter(t=>d>=t.start_date&&d<=t.end_date).sort((a,b)=>len(a)-len(b));
    if(!hits.length)continue;
    const mine=hits.find(t=>!t.owner||t.owner===owner);
    const t=mine||hits[0];
    const span=fmtServiceSpan(t.start_date,t.end_date);
    const who=t.owner?t.owner.charAt(0).toUpperCase()+t.owner.slice(1):"";
    c._hints=mine
      ?{source:"disciplan_tags",confidence:"medium",tag:t.name,note:`Dated during ${t.name} (${span})`}
      :{source:"disciplan_tags",confidence:"medium",note:`Dated during ${who}'s ${t.name} trip (${span}); add the tag if you were there`};
  }
}

// Second check behind the RPC's auto-cover: an existing ledger row on the same
// account, amount within $0.02, within 3 days of date or authorized_date, not
// already claimed by another staged row or candidate.
function markFeedLedgerMatches(candidates,ledger,claimedIds){
  const used=new Set(claimedIds||[]);
  for(const c of candidates){
    const f=c._feedRow;
    if(!f||c._status==="skipped")continue;
    const amt=Number(f.amount);
    const hit=ledger.find(e=>!used.has(e.id)&&Math.abs(Number(e.amount_usd)-amt)<0.02
      &&(bankFeedDayDiff(e.date,f.date)<=3||(f.authorized_date&&bankFeedDayDiff(e.date,f.authorized_date)<=3)));
    if(!hit)continue;
    used.add(hit.id);
    c._isDuplicate=true;c._status="skipped";c._feedMatchTxnId=hit.id;
    c._skipReason="Duplicate (in Disciplan: "+(hit.description||"#"+hit.id)+")";
  }
}

// A card payment whose funding leg is staged on a checking account (same amount,
// within 3 days) gets that account as its funding account.
function matchFeedCCFunding(candidates,stagedOther){
  for(const c of candidates){
    if(!c._isCCPayment||!c._ccPaymentPair||c._ccPaymentPair.payment_type)continue;
    const amt=Math.abs(Number(c.amount_usd)||0);
    const hit=stagedOther.find(s=>Number(s.amount)>0&&Math.abs(Number(s.amount)-amt)<0.02
      &&bankFeedDayDiff(s.date,c.date)<=3&&bankFeedIsCardPayment(s));
    if(hit)c._ccPaymentPair.payment_type=hit.payment_type;
  }
}

// Balance line numbers. Ledger balance = -SUM(amount_usd), so approving a row moves it by -amount_usd.
function bankFeedBalanceLine(bf,candidates){
  const pt=bf.acct.payment_type;
  const impact=candidates.filter(c=>c._status==="approved"&&c.payment_type===pt)
    .reduce((s,c)=>s-(Number(c.amount_usd)||0),0);
  const after=Math.round((bf.ledger+impact)*100)/100;
  return{bank:bf.bank,now:bf.ledger,after,gap:bf.bank==null?null:Math.round((bf.bank-after)*100)/100};
}

// ---- Data ----

async function bankFeedAccounts(){
  const qs=writeOwnerQS();
  const[maps,waiting,corr]=await Promise.all([
    sb(`bank_account_map?is_active=eq.true&select=id,payment_type,profile,name,mask,balance_kind,owner${qs}`),
    sb(`bank_feed_txns?status=eq.waiting&select=account_map_id,amount${qs}`),
    sb(`bank_feed_corrections?status=eq.open&select=account_map_id${qs}`).catch(()=>[])
  ]);
  const n={},impact={},nc={};
  (waiting||[]).forEach(w=>{n[w.account_map_id]=(n[w.account_map_id]||0)+1;impact[w.account_map_id]=(impact[w.account_map_id]||0)-Number(w.amount)});
  (corr||[]).forEach(c=>{nc[c.account_map_id]=(nc[c.account_map_id]||0)+1});
  return(maps||[]).map(m=>({...m,waiting:n[m.id]||0,corrections:nc[m.id]||0,waitingImpact:Math.round((impact[m.id]||0)*100)/100}))
    .sort((a,b)=>b.waiting-a.waiting||a.payment_type.localeCompare(b.payment_type));
}

async function refreshBankFeedBadge(){
  try{
    const accts=await bankFeedAccounts();
    const n=accts.reduce((s,a)=>s+a.waiting+a.corrections,0);
    if(n!==(state.bankFeedWaiting||0)){state.bankFeedWaiting=n;renderTabs()}
    return accts;
  }catch(e){return[]}
}

async function bankFeedAI(candidates,profile,onStatus){
  const[patterns,samples,subs,rules]=await Promise.all([fetchMerchantPatterns(),fetchSampleDescriptions(),fetchSubscriptions(),fetchAIRules()]);
  const results=[],fresh=[];
  candidates.forEach((c,i)=>{
    if(!bankFeedNeedsAI(c))return;
    const ar=c._feedRow.ai_result;
    if(ar&&ar.cat&&ar.hint_hash===bankFeedHintHash(c._hints))results.push({i,cat:ar.cat,conf:ar.conf,desc:ar.desc,days:ar.days});
    else fresh.push(i);
  });
  if(fresh.length&&aiAvailable()){
    const sub=fresh.map(i=>candidates[i]);
    const hintsByIndex={};sub.forEach((c,j)=>{if(c._hints)hintsByIndex[j]=c._hints});
    onStatus(`AI categorizing ${fresh.length} new row${fresh.length===1?"":"s"}${results.length?` (${results.length} cached)`:""}...`);
    const res=await aiCategorize(sub,patterns,samples,!!profile.isCheckingAccount,profile.name,subs,rules,null,{hintsByIndex});
    const saves=[];
    for(const r of res||[]){
      const i=fresh[r.i];if(i==null)continue;
      results.push({...r,i});
      const c=candidates[i];
      saves.push(sb(`bank_feed_txns?id=eq.${c._feedId}`,{method:"PATCH",headers:{"Prefer":"return=minimal"},
        body:JSON.stringify({ai_result:{cat:r.cat,conf:r.conf,desc:r.desc,days:r.days,hint_hash:bankFeedHintHash(c._hints),model:getAIModel()}})}));
    }
    Promise.allSettled(saves).then(s=>{const bad=s.filter(x=>x.status==="rejected");if(bad.length)console.warn("bank feed ai_result save failed:",bad[0].reason)});
  }
  return{results:results.length?results:null,subs};
}

async function findFeedLedgerMatches(candidates,acct){
  const live=candidates.filter(c=>c._feedRow&&c._status!=="skipped");
  if(!live.length)return;
  const dates=live.flatMap(c=>[c._feedRow.date,c._feedRow.authorized_date].filter(Boolean)).sort();
  const from=bankFeedShift(dates[0],-3),to=bankFeedShift(dates[dates.length-1],3);
  const qs=writeOwnerQS();
  const[ledger,claimed]=await Promise.all([
    sb(`transactions?payment_type=eq.${encodeURIComponent(acct.payment_type)}&date=gte.${from}&date=lte.${to}&select=id,date,amount_usd,description&order=date.asc,id.asc${qs}`),
    sb(`bank_feed_txns?account_map_id=eq.${acct.id}&txn_id=not.is.null&status=in.(imported,covered)&select=txn_id${qs}`)
  ]);
  markFeedLedgerMatches(candidates,ledger||[],(claimed||[]).map(r=>r.txn_id));
}

async function prefillFeedCCFunding(candidates,acct){
  const pays=candidates.filter(c=>c._isCCPayment&&c._ccPaymentPair&&!c._ccPaymentPair.payment_type);
  if(!pays.length)return;
  const dates=pays.map(c=>c.date).sort();
  const staged=await sb(`bank_feed_txns?account_map_id=neq.${acct.id}&date=gte.${bankFeedShift(dates[0],-3)}&date=lte.${bankFeedShift(dates[dates.length-1],3)}&select=payment_type,amount,date,name,pfc_detailed${writeOwnerQS()}`);
  matchFeedCCFunding(candidates,staged||[]);
}

async function loadBankFeedBalances(bf){
  const[chk,led]=await Promise.all([
    sb(`bank_balance_checks?account_map_id=eq.${bf.acct.id}&order=created_at.desc&limit=1&select=bank_equiv,as_of`).catch(()=>[]),
    sbRPC("get_ledger_balances_scoped",{p_owner:writeOwner(),p_household_id:currentHousehold}).catch(()=>[])
  ]);
  bf.bank=chk&&chk[0]&&chk[0].bank_equiv!=null?Number(chk[0].bank_equiv):null;
  bf.asOf=chk&&chk[0]?chk[0].as_of:null;
  const r=(led||[]).find(x=>x.payment_type===bf.acct.payment_type);
  bf.ledger=r?Number(r.net_balance):0;
}

async function loadBankFeedCovered(bf){
  try{
    bf.covered=await sb(`bank_feed_txns?account_map_id=eq.${bf.acct.id}&status=eq.covered&order=date.desc,id.desc&limit=50&select=id,date,amount,name,cover_reason,txn_id${writeOwnerQS()}`)||[];
  }catch(e){bf.covered=[]}
}

// Full pipeline for one account, matching the CSV path in entry.js plus the feed hooks.
async function buildBankFeedReview(acct,bulkTag,onStatus){
  if(!BANK_FEED_PROFILES.includes(acct.profile))throw new Error(`No bank feed adapter for the ${acct.profile} layout yet.`);
  const profile={name:acct.profile,...BANK_PROFILES[acct.profile]};
  const pt=acct.payment_type;
  onStatus("Loading staged bank rows...");
  const rows=await sb(`bank_feed_txns?account_map_id=eq.${acct.id}&status=eq.waiting&order=date.asc,id.asc&select=*${writeOwnerQS()}`);
  const candidates=bankFeedToCandidates(rows||[],acct.profile,pt,bulkTag,writeOwner());
  const{results,subs}=await bankFeedAI(candidates,profile,onStatus);
  applyAIResults(candidates,results,subs);
  const linkIds=[...new Set(candidates.map(c=>c._hints&&c._hints.link&&Number(c._hints.link.txn_id)).filter(Boolean))];
  const[tagRows,links]=await Promise.all([
    sb("tags?select=name,start_date,end_date,tag_type,owner").catch(()=>[]),
    linkIds.length?sb(`transactions?id=in.(${linkIds.join(",")})&select=id,transaction_group_id`).catch(()=>[]):Promise.resolve([])
  ]);
  const linkInfo={};(links||[]).forEach(l=>{linkInfo[l.id]=l});
  rememberTagWindows(tagRows);
  candidates.forEach(c=>{if(c.category_id==="utilities"&&c.tag&&c._status!=="skipped"&&!c._isTransfer&&!c._isCCPayment)setDefaultPeriod(c)});
  suggestBankFeedTrips(candidates,tagRows,writeOwner());
  applyBankFeedHints(candidates,new Set((tagRows||[]).map(t=>String(t.name).toLowerCase())),linkInfo);
  linkBankFeedRebates(candidates);
  onStatus("Checking for duplicates...");
  await findDuplicates(candidates,pt);
  await findFeedLedgerMatches(candidates,acct);
  await findHouseholdZelleMatches(candidates);
  await findTransferPairs(candidates);
  await findCCImportMatches(candidates);
  await prefillFeedCCFunding(candidates,acct);
  for(const c of candidates){
    c._feedAutoSkip=c._status==="skipped";
    c._feedProposal={cat:c.category_id,desc:c.description,tag:c.tag||""};
  }
  const bf={acct};
  await Promise.all([loadBankFeedBalances(bf),loadBankFeedCovered(bf)]);
  candidates._bankFeed=bf;
  return candidates;
}

// ---- Save write-back ----

function bankFeedWriteBody(c,ins,now){
  if(c._status==="committed"){
    const p=c._feedProposal||{};
    return{status:"imported",txn_id:(ins&&ins.id)||null,review_flag:null,
      final_category_id:c.category_id||null,final_description:c.description||null,final_tag:c.tag||null,
      was_edited:p.cat!==c.category_id||p.desc!==c.description||p.tag!==(c.tag||""),resolved_at:now};
  }
  if(c._status!=="skipped"||c._ccMissing)return null;
  if(c._feedAutoSkip)return{status:"covered",cover_reason:"review_skip:"+(c._skipReason||"skipped"),txn_id:c._feedMatchTxnId||null,resolved_at:now};
  return{status:"dismissed",dismissed_at:now};
}

// Saved rows become imported, pipeline skips covered, rows Mark skipped dismissed.
// Pending rows and card payments still waiting on the card import stay waiting.
async function bankFeedAfterSave(candidates,summary){
  const bf=candidates._bankFeed;
  const insBy=new Map();
  (summary.imported||[]).forEach((c,i)=>insBy.set(c,(summary.inserted||[])[i]));
  const now=new Date().toISOString();
  const jobs=[],ids=[];
  for(const c of candidates){
    if(!c._feedId||c._feedWritten)continue;
    const body=bankFeedWriteBody(c,insBy.get(c),now);
    if(!body)continue;
    c._feedWritten=true;ids.push(c._feedId);
    jobs.push(sb(`bank_feed_txns?id=eq.${c._feedId}`,{method:"PATCH",headers:{"Prefer":"return=minimal"},body:JSON.stringify(body)}));
  }
  const settled=await Promise.allSettled(jobs);
  const failed=settled.filter(s=>s.status==="rejected");
  if(failed.length){console.error("bank feed write-back:",failed[0].reason);alert(`Saved to the ledger, but ${failed.length} bank feed row${failed.length===1?"":"s"} could not be marked. They will show again next time and be caught as duplicates.`)}
  summary.feedIds=ids;
  if(bf)await Promise.all([loadBankFeedBalances(bf),loadBankFeedCovered(bf)]);
  refreshBankFeedBadge();
  return ids;
}

async function bankFeedUndo(ids){
  if(!ids||!ids.length)return;
  await sb(`bank_feed_txns?id=in.(${ids.join(",")})`,{method:"PATCH",headers:{"Prefer":"return=minimal"},body:JSON.stringify({
    status:"waiting",txn_id:null,cover_reason:null,final_category_id:null,final_description:null,final_tag:null,
    was_edited:null,resolved_at:null,dismissed_at:null})});
  refreshBankFeedBadge();
}

// ---- UI ----

function bankFeedHintLine(c,onSplit){
  const hn=c._hints;
  if(!hn)return null;
  const src=BANK_FEED_HINT_SOURCES[hn.source]||"Claude";
  const line=h("div",{style:{fontSize:"10px",color:"#F2CC8F",marginTop:"1px",display:"flex",gap:"6px",alignItems:"center",minWidth:"0"}});
  const note=h("span",{title:hn.note||"",style:{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",cursor:"help"},onClick:e=>{
    e.stopPropagation();
    note.style.whiteSpace=note.style.whiteSpace==="normal"?"nowrap":"normal";
  }},"\u2726 "+src+(hn.note?" \u00b7 "+hn.note:""));
  line.append(note);
  const sug=hn.split_suggestion;
  if(sug&&sug.person&&!c._reimburse&&c._status!=="committed"&&c.amount_usd>0){
    line.append(h("button",{type:"button",class:"pg-btn",style:{fontSize:"10px",padding:"1px 6px",flexShrink:"0",color:"var(--g)"},title:sug.why||"",onClick:e=>{e.stopPropagation();onSplit()}},
      `Split with ${sug.person}${sug.share?" "+Math.round(sug.share*100)+"%":""}`));
  }
  return line;
}

function bankFeedReviewHeader(container,candidates){
  const bf=candidates._bankFeed;
  const wrap=h("div",{style:{marginBottom:"12px",fontSize:"12px"}});
  const b=bankFeedBalanceLine(bf,candidates);
  const gapOk=b.gap!=null&&Math.abs(b.gap)<0.01;
  const line=h("div",{class:"m",style:{color:"rgba(255,255,255,0.6)",lineHeight:"1.6"}});
  line.append(
    document.createTextNode((b.bank==null?"Bank \u2014":"Bank "+fmtF(b.bank))+" \u00b7 Disciplan "+fmtF(b.now)+" now \u00b7 "+fmtF(b.after)+" after this import \u00b7 "),
    h("span",{style:{color:b.gap==null?"rgba(255,255,255,0.4)":gapOk?"var(--g)":"var(--y)"}},b.gap==null?"gap \u2014":"gap "+fmtF(b.gap)));
  if(bf.asOf){
    const d=new Date(bf.asOf);
    const local=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
    line.append(h("span",{style:{color:"rgba(255,255,255,0.3)"}}," \u00b7 synced "+fmtD(local)));
  }
  wrap.append(line);

  const open=candidates.filter(c=>c._feedId&&!c._feedWritten&&c._status==="skipped"&&!c._ccMissing);
  if(open.length&&!candidates.some(c=>c._status==="approved")){
    wrap.append(h("button",{type:"button",class:"pg-btn",style:{marginTop:"6px",color:"rgba(255,255,255,0.6)"},onClick:async e=>{
      e.target.disabled=true;
      await bankFeedAfterSave(candidates,{imported:[],inserted:[]});
      renderReviewTable(container,candidates);
      bankFeedPromptNext(candidates);
    }},`Mark ${open.length} skipped row${open.length===1?"":"s"} as handled`));
  }

  const cov=bf.covered||[];
  if(cov.length){
    const list=h("div",{class:"hidden",style:{marginTop:"6px"}});
    const toggle=h("div",{style:{cursor:"pointer",color:"rgba(255,255,255,0.4)",marginTop:"6px"},onClick:()=>{
      list.classList.toggle("hidden");
      toggle.firstChild.textContent=list.classList.contains("hidden")?"\u25B8 ":"\u25BE ";
    }},h("span",{},"\u25B8 "),`Matched to existing Disciplan rows (${cov.length})`);
    cov.forEach(r=>{
      const item=h("div",{style:{display:"flex",gap:"8px",alignItems:"center",padding:"3px 0",borderBottom:"1px solid rgba(255,255,255,0.04)",color:"rgba(255,255,255,0.55)"}});
      item.append(
        h("span",{class:"m",style:{whiteSpace:"nowrap"}},fmtD(r.date)),
        h("span",{style:{flex:"1",minWidth:"0",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"},title:r.cover_reason||""},r.name||""),
        h("span",{class:"m",style:{whiteSpace:"nowrap"}},fmtF(Number(r.amount))),
        h("button",{type:"button",class:"pg-btn",style:{fontSize:"10px",padding:"1px 6px"},onClick:async e=>{
          e.target.disabled=true;
          try{
            await sb(`bank_feed_txns?id=eq.${r.id}`,{method:"PATCH",headers:{"Prefer":"return=minimal"},body:JSON.stringify({status:"waiting",txn_id:null,cover_reason:null,review_flag:"possible_duplicate",resolved_at:null})});
            item.remove();
            e.target.textContent="Sent";
            refreshBankFeedBadge();
          }catch(err){alert("Could not send back: "+err.message);e.target.disabled=false}
        }},"Review again"));
      list.append(item);
    });
    wrap.append(toggle,list);
  }
  return wrap;
}

// "Bank feed" source in the Import card. ui: {ptSel,tagInp,apiKeyInp,status,review,canStart,onLoaded}.
function bankFeedSource(ui){
  const acctSel=h("select",{class:"inp hidden"});
  const btn=h("button",{type:"button",class:"btn",style:{background:"rgba(242,204,143,0.12)",color:"#F2CC8F"}},"Bank feed");
  const ctl=h("div",{style:{display:"flex",flexDirection:"column",gap:"8px"}});
  const corrLine=h("div",{class:"hidden",style:{fontSize:"11px"}});
  ctl.append(acctSel,btn,corrLine);
  const wrap=formGrid(1,uiField("Bank feed",ctl,{hint:"rows Claude synced from Plaid"}));
  wrap.classList.add("hidden");
  let accts=[];
  const acctName=a=>`${a.payment_type}${a.mask?" \u00b7\u00b7"+a.mask:""}`;
  function fill(list){
    accts=list||[];
    const prev=acctSel.value;
    acctSel.innerHTML="";
    accts.forEach(a=>acctSel.append(h("option",{value:String(a.id)},`${acctName(a)} \u00b7 ${a.waiting} new`)));
    if(accts.some(a=>String(a.id)===prev))acctSel.value=prev;
    acctSel.classList.toggle("hidden",accts.length<2);
  }
  function sync(){
    const a=accts.find(x=>String(x.id)===acctSel.value)||accts[0];
    if(!a)return;
    const ok=BANK_FEED_PROFILES.includes(a.profile);
    btn.disabled=!ok||!a.waiting;
    btn.style.opacity=btn.disabled?"0.5":"1";
    btn.textContent=!ok?`Bank feed \u00b7 ${a.profile} not supported yet`:`Bank feed \u00b7 ${a.waiting} new`;
  }
  function showCorr(){
    const n=accts.reduce((s,a)=>s+(a.corrections||0),0);
    corrLine.innerHTML="";
    corrLine.classList.toggle("hidden",!n);
    if(!n)return;
    corrLine.append(h("span",{style:{cursor:"pointer",color:"var(--y)"},onClick:()=>openBankFeedCorrections(()=>
      refreshBankFeedBadge().then(list=>{fill(list);sync();showCorr()}))},
      `${n} correction${n===1?"":"s"} from the bank to review \u203A`));
  }
  acctSel.addEventListener("change",sync);
  refreshBankFeedBadge().then(list=>{
    fill(list);
    if(!accts.length)return;
    wrap.classList.remove("hidden");
    sync();showCorr();
    bankFeedStatuses(accts).then(sts=>{if(sts.length)ctl.append(bankFeedStatusLine(sts))}).catch(()=>{});
  });
  btn.addEventListener("click",()=>start(accts.find(x=>String(x.id)===acctSel.value)||accts[0]));
  _bankFeedSrc={
    refresh:list=>{if(list&&list.length){fill(list);sync();showCorr()}},
    start:a=>{
      acctSel.value=String(a.id);sync();
      wrap.scrollIntoView({behavior:"smooth",block:"start"});
      return start(a);
    }
  };
  async function start(a){
    if(!a||!ui.canStart())return;
    const keyVal=ui.apiKeyInp.value.trim();
    if(keyVal)setApiKey(keyVal);
    else if(!aiAvailable()&&!confirm("No API key set. Import with basic category mapping (no AI description cleanup)?"))return;
    btn.disabled=true;
    const label=btn.textContent;btn.textContent="Loading...";
    ui.status.classList.remove("hidden");ui.status.style.color="rgba(255,255,255,0.4)";
    const say=t=>{ui.status.textContent=t};
    try{
      if(![...ui.ptSel.options].some(o=>o.value===a.payment_type))ui.ptSel.append(h("option",{value:a.payment_type},a.payment_type));
      ui.ptSel.value=a.payment_type;
      const candidates=await buildBankFeedReview(a,ui.tagInp.value.trim(),say);
      const pending=candidates.filter(c=>c._status==="pending").length;
      say(!candidates.length?"No waiting rows for this account.":pending?`${candidates.length} bank feed rows \u00b7 ${a.payment_type}`:"All bank feed rows are already in Disciplan or skipped.");
      await acctLabelsReady();
      renderReviewTable(ui.review,candidates);
      ui.onLoaded(candidates);
    }catch(e){
      say("Error: "+e.message);ui.status.style.color="var(--r)";
    }
    btn.textContent=label;sync();
  }
  return wrap;
}

// Set by the mounted bank feed source so a finished account can hand off to the next.
let _bankFeedSrc=null;

// Once an account has no waiting rows left, offer the next account that has some.
async function bankFeedPromptNext(candidates){
  const bf=candidates&&candidates._bankFeed;
  if(!bf||!_bankFeedSrc)return;
  const list=await refreshBankFeedBadge();
  _bankFeedSrc.refresh(list);
  const cur=list.find(a=>a.id===bf.acct.id);
  if(cur&&cur.waiting)return;
  const todo=list.filter(a=>a.id!==bf.acct.id&&a.waiting&&BANK_FEED_PROFILES.includes(a.profile));
  if(!todo.length)return;
  const next=todo[0];
  const name=`${next.payment_type}${next.mask?" \u00b7\u00b7"+next.mask:""}`;
  const body=h("div",{style:{fontSize:"13px",lineHeight:"1.6",color:"rgba(255,255,255,0.7)"}},
    `${name} has ${next.waiting} new row${next.waiting===1?"":"s"} waiting.`+(todo.length>1?` ${todo.length-1} more account${todo.length===2?"":"s"} after that.`:""));
  const sheet=openSheet({title:`${bf.acct.payment_type} is done`,body,
    primary:{label:`Review ${next.payment_type}`,onClick:()=>{sheet.close();_bankFeedSrc.start(next)}},
    secondary:[{label:"Not now",onClick:()=>sheet.close()}]});
}

// ---- Corrections from later emails ----
// A later sync changed or retracted a transaction that is already in the ledger.
// Nothing changes until the owner applies (or deletes) here.

async function bankFeedCorrections(){
  return await sb(`bank_feed_corrections?status=eq.open&order=created_at.asc,id.asc&select=id,kind,payment_type,old,new,txn_id,created_at,ledger:transactions(id,date,description,amount_usd,transaction_group_id)${writeOwnerQS()}`)||[];
}

function bankFeedCorrectionCard(c,onResolved){
  const card=h("div",{style:{border:"1px solid rgba(255,255,255,0.08)",borderRadius:"8px",padding:"10px 12px",marginBottom:"10px",fontSize:"12px",lineHeight:"1.6"}});
  const o=c.old||{},n=c.new||{},t=c.ledger;
  const bankDate=o.authorized_date||o.date;
  card.append(h("div",{style:{display:"flex",justifyContent:"space-between",gap:"8px",color:"rgba(255,255,255,0.85)",fontWeight:"600"}},
    h("span",{style:{minWidth:"0",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}},o.name||o.merchant_name||"Bank transaction"),
    h("span",{class:"m",style:{flexShrink:"0"}},fmtF(Number(o.amount)))));
  card.append(h("div",{style:{color:"rgba(255,255,255,0.4)",fontSize:"11px"}},`${c.payment_type||""} \u00b7 ${fmtD(bankDate)}`));
  const what=h("div",{style:{marginTop:"6px",color:"rgba(255,255,255,0.7)"}});
  let blocked="";
  if(c.kind==="removed"){
    what.append(h("div",{style:{color:"var(--y)"}},"The bank no longer lists this transaction."));
  }else{
    what.append(h("div",{style:{color:"var(--y)"}},"The bank changed this transaction:"));
    const diff=(lbl,a,b,fmt)=>{if(String(a??"")!==String(b??""))what.append(h("div",{class:"m"},`${lbl}: ${a==null?"\u2014":fmt(a)} \u2192 ${b==null?"\u2014":fmt(b)}`))};
    diff("Amount",o.amount,n.amount,v=>fmtF(Number(v)));
    diff("Posted",o.date,n.date,fmtD);
    diff("Authorized",o.authorized_date,n.authorized_date,fmtD);
    if((o.name||"")!==(n.name||""))what.append(h("div",{style:{color:"rgba(255,255,255,0.45)"}},`Name: ${n.name||"\u2014"}`));
    if(t&&Math.abs(Math.abs(Number(t.amount_usd))-Math.abs(Number(o.amount)))>=0.005)
      blocked=`The ledger row is ${fmtF(Number(t.amount_usd))}, not the bank's old ${fmtF(Number(o.amount))}. Edit it by hand, then ignore this.`;
  }
  card.append(what);
  const led=h("div",{style:{marginTop:"6px",fontSize:"11px",color:"rgba(255,255,255,0.5)"}});
  if(t){
    led.append(`In the ledger: ${t.description||""} \u00b7 ${fmtD(t.date)} \u00b7 ${fmtF(Number(t.amount_usd))}`);
    if(c.kind==="removed"&&t.transaction_group_id)led.append(h("div",{style:{color:"rgba(255,255,255,0.4)"}},"Linked with other rows. Only this row is deleted."));
  }else led.append("Not linked to a ledger row. Applying only updates the bank record.");
  card.append(led);
  if(blocked)card.append(h("div",{style:{marginTop:"6px",fontSize:"11px",color:"var(--r)"}},blocked));
  const msg=h("div",{style:{fontSize:"11px",color:"var(--r)",marginTop:"4px"}});
  const row=h("div",{style:{display:"flex",gap:"8px",marginTop:"8px",flexWrap:"wrap"}});
  async function act(action,b){
    row.querySelectorAll("button").forEach(x=>x.disabled=true);
    msg.textContent="";
    try{
      const r=await subRPC("bank_feed_correction_resolve",{p_id:c.id,p_action:action});
      if(r&&r.ok===false&&r.status==="open"){msg.textContent=r.message||"Could not apply.";row.querySelectorAll("button").forEach(x=>x.disabled=false);return}
      card.style.opacity="0.45";
      row.replaceWith(h("div",{style:{fontSize:"11px",color:"var(--g)",marginTop:"8px"}},
        action==="ignore"?(c.kind==="removed"?"Kept in the ledger":"Ignored"):action==="delete"?"Deleted from the ledger":
          `Applied${r&&r.ledger_amount!=null?": "+fmtF(Number(r.ledger_amount))+(r.ledger_date?" on "+fmtD(r.ledger_date):""):""}`));
      onResolved(action);
    }catch(e){msg.textContent=e.message;row.querySelectorAll("button").forEach(x=>x.disabled=false)}
  }
  const btn=(label,style,fn)=>h("button",{type:"button",class:"pg-btn",style:{padding:"6px 12px",...style},onClick:fn},label);
  if(c.kind==="removed"){
    const del=btn("Delete from ledger",{color:"var(--r)",borderColor:"rgba(224,122,95,0.35)"},()=>{
      if(t&&del.dataset.confirm!=="1"){del.dataset.confirm="1";del.textContent="Tap again to delete";setTimeout(()=>{del.dataset.confirm="0";del.textContent="Delete from ledger"},3000);return}
      act("delete");
    });
    row.append(del,btn("Keep",{},()=>act("ignore")));
  }else{
    const ap=btn("Apply to ledger",{color:"var(--g)",borderColor:"rgba(129,178,154,0.35)"},()=>act("apply"));
    if(blocked)ap.disabled=true;
    row.append(ap,btn("Ignore",{},()=>act("ignore")));
  }
  card.append(row,msg);
  return card;
}

async function openBankFeedCorrections(onDone){
  const body=h("div",{},h("div",{style:{fontSize:"12px",color:"rgba(255,255,255,0.4)"}},"Loading\u2026"));
  let changed=false;
  const sheet=openSheet({title:"Bank corrections",body,maxWidth:"560px"});
  const obs=new MutationObserver(()=>{if(!sheet.bg.isConnected){obs.disconnect();if(changed&&onDone)onDone()}});
  obs.observe(document.body,{childList:true});
  let list;
  try{list=await bankFeedCorrections()}catch(e){body.innerHTML="";body.append(h("div",{style:{color:"var(--r)",fontSize:"12px"}},"Could not load corrections: "+e.message));return}
  body.innerHTML="";
  body.append(h("div",{style:{fontSize:"12px",color:"rgba(255,255,255,0.5)",marginBottom:"12px",lineHeight:"1.5"}},
    "A later bank sync changed or removed these after they were already in the ledger. The ledger stays as is until you choose."));
  if(!list.length)body.append(h("div",{style:{fontSize:"12px",color:"rgba(255,255,255,0.4)"}},"Nothing to review."));
  list.forEach(c=>body.append(bankFeedCorrectionCard(c,()=>{changed=true;if(typeof dcInvalidateTxns==="function")dcInvalidateTxns()})));
}

// Entry tab label suffix for waiting bank feed rows.
function bankFeedTabLabel(id,label){
  return id==="entry"&&state.bankFeedWaiting>0?`${label} \u00b7 ${state.bankFeedWaiting}`:label;
}

// ---- Reconciliation (FEA-129D) ----

// Same math as the RPC balance check, recomputed live:
// gap = bank_equiv − (ledger now + waiting staged rows).
function bankFeedStatusOf(acct,check,ledger){
  const bank=check&&check.bank_equiv!=null?Number(check.bank_equiv):null;
  const gap=bank==null?null:Math.round((bank-(ledger+(acct.waitingImpact||0)))*100)/100;
  return{acct,bank,ledger,gap,asOf:check?check.as_of:null,checkedAt:check?check.created_at:null,
    status:gap==null?"no_balance":Math.abs(gap)<0.01?"ok":"mismatch"};
}

function bankFeedStatusSummary(statuses){
  const checked=statuses.filter(s=>s.status!=="no_balance");
  const off=statuses.filter(s=>s.status==="mismatch").sort((a,b)=>Math.abs(b.gap)-Math.abs(a.gap));
  return{total:statuses.length,match:checked.length-off.length,off};
}

async function bankFeedStatuses(accts){
  accts=accts||await bankFeedAccounts();
  if(!accts.length)return[];
  const owners=[...new Set(accts.map(a=>a.owner))];
  const[checks,...ledgers]=await Promise.all([
    sb(`bank_balance_checks?select=account_map_id,bank_equiv,as_of,created_at&order=created_at.desc,id.desc&limit=200${writeOwnerQS()}`).catch(()=>[]),
    ...owners.map(o=>sbRPC("get_ledger_balances_scoped",{p_owner:o,p_household_id:currentHousehold}).catch(()=>[]))
  ]);
  const latest={};(checks||[]).forEach(c=>{if(!latest[c.account_map_id])latest[c.account_map_id]=c});
  const ledgerOf=(owner,pt)=>{const r=(ledgers[owners.indexOf(owner)]||[]).find(x=>x.payment_type===pt);return r?Number(r.net_balance):0};
  return accts.map(a=>bankFeedStatusOf(a,latest[a.id],ledgerOf(a.owner,a.payment_type)));
}

function bankFeedAgo(ts){
  if(!ts)return "never";
  const m=Math.round((Date.now()-new Date(ts))/60000);
  if(m<1)return "just now";
  if(m<60)return m+"m ago";
  if(m<48*60)return Math.round(m/60)+"h ago";
  return Math.round(m/1440)+"d ago";
}

function bankFeedLocalDate(ts){
  const d=new Date(ts);
  return`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}

function bankFeedDotColor(status){return status==="ok"?"var(--g)":status==="mismatch"?"var(--y)":"rgba(255,255,255,0.25)"}

// Import card: "4 accounts · 3 match · Chase Chequing off by $412.18 ›"
function bankFeedStatusLine(statuses){
  const s=bankFeedStatusSummary(statuses);
  const line=h("div",{style:{fontSize:"11px",color:"rgba(255,255,255,0.45)"}});
  if(!s.total)return line;
  line.append(`${s.total} account${s.total===1?"":"s"} \u00b7 ${s.match} match`);
  const worst=s.off[0];
  const target=worst||statuses.find(x=>x.status==="no_balance")||statuses[0];
  const link=h("span",{style:{cursor:"pointer",color:worst?"var(--y)":"rgba(255,255,255,0.55)"},onClick:()=>openBankFeedDiagnostics(target)},
    worst?` \u00b7 ${worst.acct.payment_type} off by ${fmtF(Math.abs(worst.gap))}${s.off.length>1?` (+${s.off.length-1} more)`:""} \u203A`:" \u00b7 details \u203A");
  line.append(link);
  return line;
}

// Balance Sheet: dot + "Bank $X · checked 2h ago" inline on each mapped account row.
async function decorateBankFeedBS(container){
  let statuses;
  try{statuses=await bankFeedStatuses()}catch(e){return}
  for(const st of statuses){
    const row=container.querySelector(`.acct-row[data-acct="${CSS.escape(st.acct.payment_type)}"]`);
    if(!row||row.dataset.bankFeed)continue;
    row.dataset.bankFeed="1";
    const open=()=>openBankFeedDiagnostics(st);
    const name=row.firstElementChild;
    if(name)name.prepend(h("span",{title:"Bank feed status",style:{display:"inline-block",width:"7px",height:"7px",borderRadius:"50%",marginRight:"7px",verticalAlign:"1px",background:bankFeedDotColor(st.status),cursor:"pointer"},onClick:open}));
    const meta=h("span",{class:"acct-feed m",style:{color:st.status==="mismatch"?"var(--y)":"rgba(255,255,255,0.3)"},
      title:st.status==="mismatch"?"Off by "+fmtF(st.gap):"",onClick:open},
      (st.bank==null?"Bank \u2014":"Bank "+fmtF(st.bank))+" \u00b7 checked "+bankFeedAgo(st.checkedAt));
    row.classList.add("has-feed");
    row.insertBefore(meta,row.lastElementChild);
  }
}

function bankFeedTrendText(d){
  const prev=(d.history||[]).slice(-2)[0];
  if(d.trend==="no_check")return "No balance check yet. Ask Claude to sync Disciplan.";
  if(d.trend==="first")return "First balance check for this account.";
  if(d.trend==="stable")return `Gap unchanged since the previous sync, so it most likely predates the feed (feed starts ${fmtD(d.account.feed_start_date)}).`;
  return `Gap changed since the previous sync (was ${fmtF(Number(prev&&prev.gap)||0)}), so something new happened.`;
}

async function openBankFeedDiagnostics(st){
  const acct=st.acct;
  const body=h("div",{style:{fontSize:"12px"}});
  const sheet=openSheet({title:`${acct.payment_type}${acct.mask?" \u00b7\u00b7"+acct.mask:""}`,body,maxWidth:"560px"});
  const reload=async()=>{
    body.innerHTML="";
    body.append(h("div",{style:{color:"rgba(255,255,255,0.4)"}},"Loading diagnostics..."));
    let d=null,err=null;
    try{d=await sbRPC("bank_feed_diagnostics",{p_account_map_id:acct.id})}catch(e){err=e}
    body.innerHTML="";
    renderBankFeedDiagnostics(body,st,d,err,{reload,close:sheet.close});
  };
  reload();
}

function renderBankFeedDiagnostics(body,st,d,err,ctl){
  const acct=st.acct;
  const cur=d&&d.ok?d.current:{bank_equiv:st.bank,ledger_balance:st.ledger,unimported_impact:acct.waitingImpact,gap:st.gap,status:st.status,as_of:st.asOf,checked_at:st.checkedAt};
  const gap=cur.gap==null?null:Number(cur.gap);
  const muted="rgba(255,255,255,0.4)";
  const kv=(k,v,color)=>{const r=h("div",{style:{display:"flex",justifyContent:"space-between",gap:"12px",padding:"3px 0"}});r.append(h("span",{style:{color:muted}},k),h("span",{class:"m",style:{color:color||"rgba(255,255,255,0.8)"}},v));return r};
  body.append(
    kv("Bank",cur.bank_equiv==null?"\u2014":fmtF(Number(cur.bank_equiv))),
    kv("Disciplan now",fmtF(Number(cur.ledger_balance)||0)),
    kv("Waiting to import",fmtF(Number(cur.unimported_impact)||0)),
    kv("Gap",gap==null?"\u2014":fmtF(gap),bankFeedDotColor(cur.status)));
  body.append(h("div",{style:{color:muted,fontSize:"11px",margin:"4px 0 12px"}},
    (cur.as_of?"Bank balance as of "+fmtD(bankFeedLocalDate(cur.as_of))+" \u00b7 ":"")+"checked "+bankFeedAgo(cur.checked_at)));
  if(!d||!d.ok){
    body.append(h("div",{style:{color:"var(--y)"}},err&&/404|PGRST202|bank_feed_diagnostics/.test(String(err.message))?"Detailed diagnostics need the FEA-129D migration, which isn't applied yet.":"Could not load diagnostics: "+((err&&err.message)||(d&&d.error)||"unknown error")));
    return;
  }
  body.append(h("div",{style:{marginBottom:"12px",color:"rgba(255,255,255,0.65)"}},bankFeedTrendText(d)));

  const act=(label,fn,color)=>h("button",{type:"button",class:"pg-btn",style:{fontSize:"10px",padding:"1px 7px",flexShrink:"0",color:color||"rgba(255,255,255,0.7)"},onClick:async e=>{
    e.target.disabled=true;
    try{await fn()}catch(x){alert(x.message);e.target.disabled=false}
  }},label);
  const restore=id=>sb(`bank_feed_txns?id=eq.${id}`,{method:"PATCH",headers:{"Prefer":"return=minimal"},body:JSON.stringify({status:"waiting",dismissed_at:null,resolved_at:null})}).then(()=>{refreshBankFeedBadge();ctl.reload()});
  const reviewAgain=id=>sb(`bank_feed_txns?id=eq.${id}`,{method:"PATCH",headers:{"Prefer":"return=minimal"},body:JSON.stringify({status:"waiting",txn_id:null,cover_reason:null,review_flag:"possible_duplicate",resolved_at:null})}).then(()=>{refreshBankFeedBadge();ctl.reload()});
  const openTxn=async id=>{
    const rows=await sb(`transactions?id=eq.${id}&select=*`);
    if(!rows||!rows.length)throw new Error("Transaction not found.");
    ctl.close();
    openLedgerEditModal(rows[0],()=>{dcClearAll();renderContent()});
  };
  const actionFor=(kind,id)=>kind==="dismissed"?act("Restore",()=>restore(id),"var(--g)"):kind==="covered"?act("Review again",()=>reviewAgain(id)):act("Open",()=>openTxn(id),"var(--b)");

  const item=(date,label,amount,extra,highlight,button)=>{
    const r=h("div",{style:{display:"flex",gap:"8px",alignItems:"center",padding:"4px 6px",borderBottom:"1px solid rgba(255,255,255,0.04)",borderLeft:highlight?"3px solid var(--y)":"3px solid transparent",color:"rgba(255,255,255,0.65)"}});
    const mid=h("div",{style:{flex:"1",minWidth:"0"}});
    mid.append(h("div",{style:{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}},label||""));
    if(extra)mid.append(h("div",{style:{fontSize:"10px",color:muted,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}},extra));
    r.append(h("span",{class:"m",style:{whiteSpace:"nowrap",fontSize:"11px"}},fmtD(date)),mid,h("span",{class:"m",style:{whiteSpace:"nowrap"}},fmtF(Number(amount))));
    if(button)r.append(button);
    return r;
  };
  const section=(title,rows,open)=>{
    if(!rows.length)return;
    const det=h("details",{style:{marginBottom:"10px"}});
    if(open)det.open=true;
    det.append(h("summary",{style:{cursor:"pointer",color:"rgba(255,255,255,0.7)",padding:"4px 0"}},title));
    rows.forEach(r=>det.append(r));
    body.append(det);
  };

  if(d.matches&&d.matches.length){
    section(`Could explain the gap (${d.matches.length})`,d.matches.map(mt=>{
      const box=h("div",{style:{padding:"6px 0",borderBottom:"1px solid rgba(255,255,255,0.06)"}});
      box.append(h("div",{style:{fontSize:"10px",color:muted,marginBottom:"2px"}},(mt.size===1?"One row":"Two rows")+" accounting for the "+fmtF(Number(mt.total))+" gap"));
      mt.items.forEach(it=>box.append(item(it.date,it.label,it.kind==="ledger_only"?it.explains:-it.explains,it.kind==="ledger_only"?"In Disciplan, not at the bank":it.kind==="dismissed"?"At the bank, dismissed in review":"At the bank, matched to an existing row",true,actionFor(it.kind,it.id))));
      return box;
    }),true);
  }else if(gap!=null&&Math.abs(gap)>=0.01){
    body.append(h("div",{style:{color:muted,marginBottom:"10px"}},"No single row or pair of rows adds up to the gap."));
  }
  section(`Waiting to import (${d.waiting.length})`,d.waiting.map(r=>item(r.date,r.name,r.amount,r.review_flag==="waiting_card_import"?"Card payment waiting for the card import":r.review_flag==="possible_duplicate"?"Possible duplicate":null,false,null)));
  section(`Dismissed (${d.dismissed.length})`,d.dismissed.map(r=>item(r.date,r.name,r.amount,"Dismissed in review",r.equals_gap,actionFor("dismissed",r.id))),d.dismissed.some(r=>r.equals_gap));
  section(`In Disciplan, not at the bank (${d.ledger_only.length})`,d.ledger_only.map(r=>item(r.date,r.description,r.amount_usd,[r.after_sync?"After the last sync":null,r.import_batch||"Manual entry"].filter(Boolean).join(" \u00b7 "),r.equals_gap,actionFor("ledger_only",r.id))),d.ledger_only.some(r=>r.equals_gap));
  section(`Matched to existing rows (${d.covered.length})`,d.covered.map(r=>item(r.date,r.name,r.amount,(r.cover_reason||"").replace(/^review_skip:/,"Skipped in review: ").replace(/_/g," "),r.equals_gap,actionFor("covered",r.id))),d.covered.some(r=>r.equals_gap));
  if(d.history&&d.history.length>1){
    section(`Gap history (${d.history.length} syncs)`,d.history.slice().reverse().map(c=>{
      const r=h("div",{class:"m",style:{display:"flex",justifyContent:"space-between",padding:"2px 0",fontSize:"11px",color:"rgba(255,255,255,0.55)"}});
      r.append(h("span",{},fmtD(bankFeedLocalDate(c.created_at))),h("span",{style:{color:c.status==="ok"?"var(--g)":"var(--y)"}},c.gap==null?"\u2014":fmtF(Number(c.gap))));
      return r;
    }));
  }
  const adj=(d.suggestions||[]).find(s=>s.action==="adjustment");
  if(adj){
    const btn=h("button",{type:"button",class:"btn",style:{marginTop:"8px",background:"rgba(242,204,143,0.12)",color:"#F2CC8F"},onClick:()=>{
      ctl.close();
      showBalanceAdjustment(acct.payment_type,acct.balance_kind==="asset",Number(cur.ledger_balance)||0,{target:Number(adj.target)});
    }},`Balance adjustment: set Disciplan to ${fmtF(Number(adj.target))}`);
    body.append(btn,h("div",{style:{fontSize:"10px",color:muted,marginTop:"4px"}},"Only after checking the rows above. Sets Disciplan to the bank balance minus the rows still waiting."));
  }
}
