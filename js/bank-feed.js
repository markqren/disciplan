// Bank feed (FEA-129): Plaid rows that Claude staged in bank_feed_txns, imported
// through the same pipeline as a statement CSV. Each staged row becomes a
// synthetic statement row for its BANK_PROFILES layout and goes through
// transformCSVRow unchanged. Plaid's sign matches amount_usd (positive = out).

const BANK_FEED_PROFILES=["chase","chase_checking","amex"];
const BANK_FEED_PFC_CAT={FOOD_AND_DRINK:"Food & Drink",GENERAL_MERCHANDISE:"Shopping",TRAVEL:"Travel",TRANSPORTATION:"Travel",ENTERTAINMENT:"Entertainment",RENT_AND_UTILITIES:"Bills & Utilities",MEDICAL:"Health & Wellness",PERSONAL_CARE:"Health & Wellness",HOME_IMPROVEMENT:"Home"};
// Mirrors disciplan.bank_feed_is_card_payment and chase_checking classifyRow.
const BANK_FEED_CARD_PAY_RE=/PAYMENT TO CHASE CARD ENDING|CHASE CREDIT CRD\s+(AUTOPAY|EPAY|RETRY PYMT)|AMERICAN EXPRESS ACH PMT|APPLECARD GSBANK|WF CREDIT CARD\s+AUTO PAY|WELLS FARGO CARD|BILT CARD|ORIG CO NAME:BILT/;
const BANK_FEED_HINT_SOURCES={shopping:"Shopping",trips:"Trips",disciplan_tags:"Trips",journal:"Journal",mark:"Mark"};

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
  const date=bankFeedMDY(f.authorized_date||f.date);
  const cat=bankFeedBankCategory(f);
  const isPay=bankFeedIsCardPayment(f)||f.pfc_primary==="LOAN_PAYMENTS"||/PAYMENT\s*-?\s*THANK YOU|AUTOMATIC PAYMENT/i.test(name);
  if(profileName==="amex"){
    const desc=isPay&&!BANK_PROFILES.amex.detectPayment({Description:name})?"ONLINE PAYMENT - "+name:name;
    return{Date:date,Description:desc,Amount:String(amt),Category:cat};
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
        c.service_start=getDefStart(c.category_id,c.date)||c.date;
        c.service_end=getDefEnd(c.category_id,c.service_start)||c.service_start;
      }
      if(hn.description)c.description=hn.description;
      if(hn.category_id)c.ai_confidence="high";
    }
    const sp=hn.service_period;
    if(sp&&/^\d{4}-\d{2}-\d{2}$/.test(sp.start||"")&&/^\d{4}-\d{2}-\d{2}$/.test(sp.end||"")&&sp.end>=sp.start){
      c.service_start=sp.start;c.service_end=sp.end;
    }
    c.service_days=daysInclusive(c.service_start,c.service_end);
    c.daily_cost=Math.round(c.amount_usd/c.service_days*1e6)/1e6;
    const t=String(hn.tag||"").toLowerCase().trim();
    if(t&&!c.tag&&(tagNames.has(t)||hn.tag_meta)){
      c.tag=t;
      if(!tagNames.has(t))c._tagMeta=hn.tag_meta;
    }
    const lid=hn.link&&Number(hn.link.txn_id);
    if(lid&&linkInfo&&linkInfo[lid]){
      c._linkToTransactionId=lid;
      c._linkToGroupId=linkInfo[lid].transaction_group_id||null;
    }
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
  const[maps,waiting]=await Promise.all([
    sb(`bank_account_map?is_active=eq.true&select=id,payment_type,profile,name,mask,balance_kind,owner${qs}`),
    sb(`bank_feed_txns?status=eq.waiting&select=account_map_id${qs}`)
  ]);
  const n={};(waiting||[]).forEach(w=>{n[w.account_map_id]=(n[w.account_map_id]||0)+1});
  return(maps||[]).map(m=>({...m,waiting:n[m.id]||0})).sort((a,b)=>b.waiting-a.waiting||a.payment_type.localeCompare(b.payment_type));
}

async function refreshBankFeedBadge(){
  try{
    const accts=await bankFeedAccounts();
    const n=accts.reduce((s,a)=>s+a.waiting,0);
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
    if(ar&&ar.cat&&ar.hint_hash===bankFeedHintHash(c._hints))results.push({i,cat:ar.cat,conf:ar.conf,desc:ar.desc});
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
        body:JSON.stringify({ai_result:{cat:r.cat,conf:r.conf,desc:r.desc,hint_hash:bankFeedHintHash(c._hints),model:getAIModel()}})}));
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
    sb("tags?select=name").catch(()=>[]),
    linkIds.length?sb(`transactions?id=in.(${linkIds.join(",")})&select=id,transaction_group_id`).catch(()=>[]):Promise.resolve([])
  ]);
  const linkInfo={};(links||[]).forEach(l=>{linkInfo[l.id]=l});
  applyBankFeedHints(candidates,new Set((tagRows||[]).map(t=>String(t.name).toLowerCase())),linkInfo);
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
  ctl.append(acctSel,btn);
  const wrap=formGrid(1,uiField("Bank feed",ctl,{hint:"rows Claude synced from Plaid"}));
  wrap.classList.add("hidden");
  let accts=[];
  function sync(){
    const a=accts.find(x=>String(x.id)===acctSel.value)||accts[0];
    if(!a)return;
    const ok=BANK_FEED_PROFILES.includes(a.profile);
    btn.disabled=!ok||!a.waiting;
    btn.style.opacity=btn.disabled?"0.5":"1";
    btn.textContent=!ok?`Bank feed \u00b7 ${a.profile} not supported yet`:`Bank feed \u00b7 ${a.waiting} new`;
  }
  acctSel.addEventListener("change",sync);
  refreshBankFeedBadge().then(list=>{
    accts=list||[];
    if(!accts.length)return;
    acctSel.innerHTML="";
    accts.forEach(a=>acctSel.append(h("option",{value:String(a.id)},`${a.payment_type}${a.mask?" \u00b7\u00b7"+a.mask:""} \u00b7 ${a.waiting} new`)));
    acctSel.classList.toggle("hidden",accts.length<2);
    wrap.classList.remove("hidden");
    sync();
  });
  btn.addEventListener("click",async()=>{
    const a=accts.find(x=>String(x.id)===acctSel.value)||accts[0];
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
  });
  return wrap;
}

// Entry tab label suffix for waiting bank feed rows.
function bankFeedTabLabel(id,label){
  return id==="entry"&&state.bankFeedWaiting>0?`${label} \u00b7 ${state.bankFeedWaiting}`:label;
}
