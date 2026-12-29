function syncServiceStartToEnd(startInput,endInput){
  if(startInput.value&&endInput.value&&endInput.value<startInput.value)startInput.value=endInput.value;
}

function normalizeCandidateServicePeriod(c){
  if(c.service_start&&c.service_end&&c.service_end<c.service_start)c.service_start=c.service_end;
  if(c.service_start&&c.service_end&&c.amount_usd!=null){
    c.service_days=daysInclusive(c.service_start,c.service_end);
    c.daily_cost=Math.round(c.amount_usd/c.service_days*1e6)/1e6;
  }
}

// Fingerprint of fields a reviewer can change. Compared to the snapshot taken
// when the review first rendered, so a second Import click can warn before it
// discards unsaved work. Committed rows are ignored — those edits are saved.
function importEditFingerprint(c){
  const reimb=c._reimburse?JSON.stringify(c._reimburse):"";
  const link=c._linkToTransactionId||(c._linkToStagedIdx==null?"":"staged:"+c._linkToStagedIdx);
  const funding=c._ccPaymentPair&&c._ccPaymentPair.payment_type||"";
  return[
    c._status,c.date,c.description||"",c.amount_usd,c.category_id,
    c.service_start,c.service_end,c.payment_type||"",c.tag||"",c.credit||"",
    c._isCashback?1:0,c._transferTo||"",funding,link,reimb
  ].join("\u001f");
}

function snapshotImportReview(candidates){
  return (candidates||[]).map(importEditFingerprint);
}

function importReviewUnsavedEdits(candidates,baseline){
  if(!candidates||!candidates.length||!baseline)return 0;
  if(candidates.length!==baseline.length){
    return candidates.filter(c=>c._status!=="committed").length;
  }
  let n=0;
  for(let i=0;i<candidates.length;i++){
    if(candidates[i]._status==="committed")continue;
    if(importEditFingerprint(candidates[i])!==baseline[i])n++;
  }
  return n;
}

// Returns true when Import may proceed. Cancel leaves the current review in place.
function confirmDiscardImportEdits(candidates,baseline){
  const n=importReviewUnsavedEdits(candidates,baseline);
  if(!n)return true;
  const noun=n===1?"transaction has":"transactions have";
  return confirm(n+" imported "+noun+" unsaved edits. Importing again discards them.\n\nContinue?");
}

function importIsCashbackElected(c){
  if(c._isCashback===false)return false;
  if(c._isCashback===true)return true;
  return c._parsedData?.type==="cashback_earned";
}

function importCashbackField(c,amtInp){
  const wrap=h("div",{style:{display:"flex",alignItems:"flex-end",paddingBottom:"4px"}});
  const chk=h("input",{type:"checkbox",style:{accentColor:"#F2CC8F",cursor:"pointer"}});
  chk.checked=importIsCashbackElected(c);
  const label=h("label",{style:{display:"flex",alignItems:"center",gap:"6px",fontSize:"12px",color:"rgba(255,255,255,0.6)",cursor:"pointer"},title:"Show this credit in the Cashback tab"});
  label.append(chk,document.createTextNode("\uD83C\uDFC6 Cashback"));
  wrap.append(label);
  function syncVis(){
    const show=parseFloat(amtInp.value)<0;
    wrap.style.visibility=show?"visible":"hidden";
    if(!show)chk.checked=false;
  }
  amtInp.addEventListener("input",syncVis);
  syncVis();
  wrap.read=()=>parseFloat(amtInp.value)<0&&chk.checked;
  return wrap;
}

// A forwarded email belongs to whoever forwarded it (the inbound function records that as
// sent_by), not to the ledger that happens to be open. Unknown: whoever is signed in.
function emailImportOwner(row){
  const o=row&&(row.owner||(row.parsed_data&&row.parsed_data.sent_by));
  return o&&(householdMembers||[]).some(m=>m.owner===o)?o:currentOwner;
}
// Someone who can only write their own ledger only sees their own emails.
function emailInboxQS(){
  if(currentOwner==null||isAdmin())return"";
  const o=encodeURIComponent(currentOwner);
  return`&or=(parsed_data->>sent_by.eq.${o},parsed_data->>sent_by.is.null)`;
}
function emailOwnerNote(c){
  if(!c._owner||c._owner===writeOwner())return"";
  const m=(householdMembers||[]).find(x=>x.owner===c._owner);
  return`Saves to ${(m&&m.display_name)||c._owner}'s ledger`;
}

async function commitElectedCashback(valid,inserted){
  const posts=[];
  for(let i=0;i<valid.length;i++){
    const c=valid[i];
    if(!importIsCashbackElected(c)||!(c.amount_usd<0))continue;
    if(c._parsedData?.type==="cashback_earned")continue;
    const ins=inserted[i];if(!ins?.id)continue;
    const dv=Math.abs(parseFloat(c.amount_usd)||0);
    if(!(dv>0))continue;
    posts.push({date:c.date,item:c.description,payment_type:c.payment_type,
      cashback_type:"Dollar Value",redemption_amount:dv,redemption_rate:1,
      dollar_value:dv,transaction_id:ins.id,...(ins.owner?{owner:ins.owner}:{})});
  }
  if(posts.length)await sb("cashback_redemptions",{method:"POST",headers:{"Prefer":"return=minimal"},body:JSON.stringify(posts)});
}

async function undoImportBatchTxns(batchId){
  const txns=await sb(`transactions?import_batch=eq.${encodeURIComponent(batchId)}&select=id`);
  const ids=(txns||[]).map(t=>t.id);
  if(ids.length){
    try{await sb(`cashback_redemptions?transaction_id=in.(${ids.join(",")})`,{method:"DELETE"});}catch(e){}
  }
  await sb(`transactions?import_batch=eq.${encodeURIComponent(batchId)}`,{method:"DELETE"});
  dropQueuedSplits(x=>x.batchId===batchId);
}

function scheduleReviewRerender(container,candidates){
  if(container._reviewRerender)return;
  container._reviewRerender=true;
  setTimeout(()=>{container._reviewRerender=false;renderReviewTable(container,candidates)},0);
}
// Background refreshes wait until the reviewer leaves a field they're typing in
// or a picker they have open, so a late network reply never closes it.
function deferReviewRerender(container,candidates,render){
  render=render||(()=>scheduleReviewRerender(container,candidates));
  const a=document.activeElement;
  if(a&&container.contains(a)&&/^(SELECT|INPUT|TEXTAREA)$/.test(a.tagName)){a.addEventListener("blur",()=>setTimeout(render,0),{once:true});return}
  render();
}

// Output account for a financial row that is not already shown as a transfer.
// Picking one makes it a transfer, so saving posts the other side of the movement.
function flowAccountSelect(c,container,candidates,selStyle){
  const sel=h("select",{style:{...selStyle,marginTop:"4px",border:c._transferTo?selStyle.border:"1px solid var(--y)",display:"block"},onChange:e=>{
    const account=e.target.value;
    if(account==="Splitwise"){
      sel.value=c._transferTo||"";
      openTransferSplitwise(c,c,spec=>{
        c._isTransfer=false;delete c._transferTo;delete c._transferRaw;
        c.service_start=c.service_end=c.date;normalizeCandidateServicePeriod(c);
        c._reimburse=spec;c._status="approved";
        renderReviewTable(container,candidates);
      });
      return;
    }
    if(account){
      c.category_id="financial";
      c._isTransfer=true;
      c._transferTo=account;
      c._transferRaw=-(parseFloat(c.amount_usd)||0);
      c.service_start=c.service_end=c.date;
      normalizeCandidateServicePeriod(c);
      delete c._reimburse;
    }else{
      c._isTransfer=false;delete c._transferTo;delete c._transferRaw;
    }
    renderReviewTable(container,candidates);
  }});
  fillPtSelect(sel,{selected:c._transferTo||null,keep:["Cash","Venmo","Splitwise","Rakuten"]});
  sel.insertBefore(h("option",{value:""},"\u2014 to account \u2014"),sel.firstChild);
  sel.value=c._transferTo||"";
  return sel;
}

// Ledger filtered to an import's date range, and to its account when every
// imported row shares one (statement and bank feed imports always do).
function viewImportedInLedger(rows){
  const dates=(rows||[]).map(c=>c.date).filter(Boolean).sort();
  const pts=[...new Set((rows||[]).map(c=>c.payment_type).filter(Boolean))];
  dcInvalidateTxns();
  state.tab="ledger";
  state.lf={cat:"",pt:pts.length===1?pts[0]:"",tag:"",dfrom:dates[0]||"",dto:dates[dates.length-1]||"",q:"",subsOnly:false};
  state.page=0;renderTabs();renderContent();
}

// Save Approved for the review table and the one-at-a-time flow. btn is the
// button to disable and relabel while saving (optional).
async function saveImportApproved(container,candidates,btn){
  function setBtn(disabled,label){if(!btn)return;btn.disabled=disabled;if(label)btn.textContent=label}
    if(candidates._saving)return;
    const approved=candidates.filter(c=>c._status==="approved");
    if(!approved.length)return alert("No approved transactions to save.");
    if(approved.some(c=>c._isCCPayment&&(!c._ccPaymentPair||!c._ccPaymentPair.payment_type))){
      return alert("Pick the checking account used for each approved credit-card payment.");
    }
    candidates._saving=true;setBtn(true);
    if(!await confirmRebalanceBackdating(candidates)){candidates._saving=false;setBtn(false);return}
    const proceed=await confirmRentSplits(candidates);
    if(!proceed){candidates._saving=false;setBtn(false,"Save Approved");return}
    const swProceed=await confirmSplitwisePushes(candidates);
    if(!swProceed){candidates._saving=false;setBtn(false,"Save Approved");return}
    setBtn(true,"Saving...");
    try{
      const bf=candidates._bankFeed;
      // Bank rows are marked as soon as the charges are in, before the slow splits, so an
      // interrupted save can't leave them waiting to be imported a second time.
      let early=[];
      const summary=await commitImport(candidates,{
        batchPrefix:bf?"bankfeed":undefined,
        onInserted:bf?async s=>{early=await bankFeedAfterSave(candidates,s)||[]}:null,
        onProgress:(i,n)=>setBtn(true,`Splitting ${i} of ${n}\u2026 keep this open`)
      });
      if(bf)summary.feedIds=[...early,...(await bankFeedAfterSave(candidates,summary)||[])];
      renderReviewTable(container,candidates);
      showUndo(`\u2713 Imported ${summary.count} transactions`,async()=>{
        await undoImportBatchTxns(summary.batchId);
        if(summary.feedIds)await bankFeedUndo(summary.feedIds);
        state.txnCount-=summary.count;document.getElementById("dbStatus").textContent=`\u25CF ${state.txnCount.toLocaleString()} txns`;
      });
      const sumEl=h("div",{class:"preview",style:{marginTop:"12px"}});
      sumEl.innerHTML=`<div style="color:var(--g);font-weight:600;margin-bottom:6px">\u2713 Imported ${summary.count} transactions \u00b7 ${summary.skipped} skipped \u00b7 ${summary.dupes} duplicates</div>`;
      if(summary.swFails&&summary.swFails.length){
        sumEl.innerHTML+=`<div style="color:var(--y);font-size:12px;margin-bottom:6px">Ledger saved, but Splitwise push failed:<br>${summary.swFails.map(s=>String(s).replace(/</g,"")).join("<br>")}</div>`;
      }
      await showSplitwiseImportResult(summary);
      const viewBtn=h("button",{class:"pg-btn",style:"color:var(--b);border-color:rgba(74,111,165,0.3);margin-top:4px",onClick:()=>{
        viewImportedInLedger(summary.imported);
      }},"View in Ledger \u2192");
      sumEl.append(viewBtn);
      container.append(sumEl);
      candidates._saving=false;
      setBtn(true,"Saved");
      if(candidates._bankFeed)bankFeedPromptNext(candidates);
    }catch(e){
      console.error("commitImport error:",e);
      alert("Error saving: "+e.message);
      candidates._saving=false;
      setBtn(false,"Save Approved");
    }
}

// Status tap: pending -> approved -> skipped -> pending. Returns false when the
// row cannot be approved yet (transfer or card payment without its account).
function cycleImportStatus(c){
  if(c._status==="committed")return false;
  if(c._isDuplicate&&c._status==="skipped")c._status="pending";
  else if(c._status==="pending"){
    if(c._isTransfer&&!c._transferTo){alert("Pick the account this transfer pairs to first.");return false}
    if(c._isCCPayment&&(!c._ccPaymentPair||!c._ccPaymentPair.payment_type)){alert("Pick the checking account used for this card payment first.");return false}
    c._status="approved";
  }
  else if(c._status==="approved")c._status="skipped";
  else c._status="pending";
  return true;
}

// Phone list: one card per row; tapping opens the one-at-a-time review there.
function renderImportReviewCards(container,candidates){
  const list=h("div",{class:"imp-list"});
  const picking=!!candidates._selectMode;
  const rerender=()=>renderReviewTable(container,candidates);
  candidates.forEach((c,idx)=>{
    const st=c._status;
    const card=h("div",{class:"imp-card"+(st==="approved"?" ok":st==="skipped"?" skip":st==="committed"?" done":c._isDuplicate||c._ccMissing?" warn":"")+(picking&&c._sel?" sel":"")});
    const icon=st==="approved"||st==="committed"?"\u2713":st==="skipped"?"\u2715":"\u25CB";
    const toggleSel=()=>{if(importSelectable(c)){c._sel=!c._sel;rerender()}};
    if(picking)card.append(h("button",{type:"button",class:"imp-st imp-pick","aria-label":"Select",onClick:e=>{e.stopPropagation();toggleSel()}},importSelectable(c)?(c._sel?"\u2611":"\u2610"):icon));
    else card.append(h("button",{type:"button",class:"imp-st","aria-label":"Change status",onClick:e=>{e.stopPropagation();if(cycleImportStatus(c))rerender()}},icon));
    const main=h("div",{class:"imp-card-main",onClick:()=>{if(picking)toggleSel();else if(st!=="committed")openImportFlow(candidates,container,idx)}});
    const l1=h("div",{class:"imp-card-l1"});
    const pre=(c._isCCPayment?"\uD83D\uDCB3 ":"")+(c._isTransfer?"\u2194 ":"")+((c._linkToTransactionId||c._linkToStagedIdx!=null)?"\uD83D\uDD17 ":"");
    l1.append(h("span",{class:"imp-card-desc"},pre+(c.description||c._rawDescription||"")),
      h("span",{class:"imp-card-amt"+(c.amount_usd<0?" cr":"")},fmtF(c.amount_usd)));
    const bits=[fmtD(c.date)];
    if(c._isCCPayment){const f=c._ccPaymentPair&&c._ccPaymentPair.payment_type;bits.push(f?"from "+f:"pick checking account")}
    else if(c._isTransfer)bits.push(c._transferTo?(c.amount_usd<0?"from ":"to ")+c._transferTo:"pick account");
    else{const cat=CATS_LIST.find(x=>x.id===c.category_id);bits.push(cat?cat.l:"Uncategorized")}
    if(c.tag)bits.push(fmtTags(c.tag));
    if(c._reimburse)bits.push(reimburseHint(c._reimburse));
    if(importSubOn(c))bits.push("\uD83D\uDD04 "+importSubLabel(c));
    const need=(c._isCCPayment&&!(c._ccPaymentPair&&c._ccPaymentPair.payment_type))||(c._isTransfer&&!c._transferTo);
    main.append(l1,h("div",{class:"imp-card-l2"+(need?" need":"")},bits.join(" \u00b7 ")));
    if(c._skipReason&&st==="skipped")main.append(h("div",{class:"imp-card-why"},c._skipReason));
    else if(c._isDuplicate)main.append(h("div",{class:"imp-card-why"},"Possible duplicate"));
    else if(c._ccMissing)main.append(h("div",{class:"imp-card-why"},"Card payment not on a card import yet"));
    card.append(main);
    list.append(card);
  });
  container.append(list);
}

function renderReviewTable(container,candidates){
  container.innerHTML="";
  // Load the active view's account labels for payment/transfer pickers; re-render
  // once they arrive so scoped options replace the PTS fallback. Defer so we
  // never destroy a focused native <select> (Safari/iOS treats that as a reload).
  if(!_acctLabels.length)acctLabelsReady().then(l=>{if(l&&l.length)scheduleReviewRerender(container,candidates)});
  prefetchImportSubMatches(candidates,()=>deferReviewRerender(container,candidates));
  const rerender=()=>renderReviewTable(container,candidates);
  renderImportSelectionBar(container,candidates,rerender);
  if(candidates._bankFeed)container.append(bankFeedReviewHeader(container,candidates));
  const skipped=candidates.filter(c=>c._status==="skipped");
  const dupes=candidates.filter(c=>c._isDuplicate);
  const hi=candidates.filter(c=>c.ai_confidence==="high"&&c._status!=="skipped");
  const med=candidates.filter(c=>c.ai_confidence==="medium"&&c._status!=="skipped");
  const lo=candidates.filter(c=>c.ai_confidence==="low"&&c._status!=="skipped");

  const ccMissing=candidates.filter(c=>c._ccMissing).length;
  const stats=h("div",{style:{fontSize:"12px",color:"rgba(255,255,255,0.5)",marginBottom:"12px"}},
    `${candidates.length} parsed \u00b7 ${skipped.length} auto-skipped \u00b7 ${dupes.length} duplicates \u00b7 ${hi.length} high \u00b7 ${med.length} medium \u00b7 ${lo.length} low confidence${ccMissing?` \u00b7 ${ccMissing} CC payment${ccMissing===1?"":"s"} not yet on a card import`:""}`);
  container.append(stats);

  const mob=isMobile();
  const bulkBar=h("div",{class:mob?"imp-bulk":"",style:{display:"flex",gap:"8px",flexWrap:"wrap",marginBottom:"12px"}});
  bulkBar.append(h("button",{class:"pg-btn",style:"color:var(--g);border-color:rgba(129,178,154,0.3)",onClick:()=>{
    candidates.forEach(c=>{if(c.ai_confidence==="high"&&c._status==="pending"&&!(c._isTransfer&&!c._transferTo)&&!(c._isCCPayment&&(!c._ccPaymentPair||!c._ccPaymentPair.payment_type)))c._status="approved"});
    renderReviewTable(container,candidates);
  }},mob?"\u2713 All high":"\u2713 Approve All High-Confidence"));
  bulkBar.append(h("button",{class:"pg-btn",style:"color:var(--b);border-color:rgba(74,111,165,0.3)",onClick:()=>{
    candidates.forEach(c=>{if(c._status==="pending"&&!(c._isTransfer&&!c._transferTo)&&!(c._isCCPayment&&(!c._ccPaymentPair||!c._ccPaymentPair.payment_type)))c._status="approved"});
    renderReviewTable(container,candidates);
  }},mob?"\u2713 All":"\u2713 Approve All"));
  const saveBtn=h("button",{class:"pg-btn",style:"color:#fff;background:rgba(129,178,154,0.2);border-color:rgba(129,178,154,0.4);font-weight:600",onClick:()=>saveImportApproved(container,candidates,saveBtn)},"Save Approved");
  bulkBar.append(saveBtn);
  const toGo=candidates.filter(c=>c._status==="pending").length;
  const flowBtn=h("button",{type:"button",class:mob?"btn imp-flow-btn":"pg-btn",style:mob?"":"color:#F2CC8F;border-color:rgba(242,204,143,0.35)",onClick:()=>openImportFlow(candidates,container)},
    toGo?`Review one by one \u00b7 ${toGo} to go`:"Review one by one");
  if(mob){
    bulkBar.append(h("button",{class:"pg-btn",style:candidates._selectMode?"color:var(--b);border-color:var(--b)":"",onClick:()=>{
      candidates._selectMode=!candidates._selectMode;
      if(!candidates._selectMode)candidates.forEach(c=>{c._sel=false});
      rerender();
    }},candidates._selectMode?"Done":"Select"));
    container.append(flowBtn,bulkBar);
    renderImportReviewCards(container,candidates);
    return;
  }
  bulkBar.prepend(flowBtn);
  container.append(bulkBar);

  const wrap=h("div",{style:{overflowX:"auto"}});
  const tbl=h("table");
  const thead=h("thead");
  thead.innerHTML=`<tr><th style="width:28px"></th><th style="width:36px"></th><th>Date</th><th>Description</th><th class="r">Amount</th><th>Category</th><th class="hide-m" title="Subscription">\uD83D\uDD04</th><th class="hide-m">Svc Period</th><th class="hide-m">Tags</th><th class="hide-m">Bank Cat</th></tr>`;
  thead.querySelector("th").append(importSelectAllBox(candidates,rerender));
  tbl.append(thead);
  const tbody=h("tbody");

  candidates.forEach((c,idx)=>{
    const tr=h("tr",{style:{borderLeft:c._status==="approved"?"3px solid var(--g)":c._ccMissing||c._isDuplicate?"3px solid var(--y)":"3px solid transparent",opacity:c._ccMissing?"0.75":c._status==="skipped"?"0.4":"1",background:c._sel?"rgba(74,111,165,0.08)":""}});
    tr.append(h("td",{style:{textAlign:"center"}},importRowBox(c,rerender)));

    const statusIcon=c._status==="approved"?"\u2713":c._status==="skipped"?"\u2715":c._status==="committed"?"\u2713":"\u25CB";
    const statusColor=c._status==="approved"?"var(--g)":c._status==="skipped"?"var(--r)":c._status==="committed"?"var(--b)":"rgba(255,255,255,0.3)";
    tr.append(h("td",{style:{cursor:c._status==="committed"?"default":"pointer",textAlign:"center",fontSize:"14px",color:statusColor,userSelect:"none"},onClick:()=>{if(cycleImportStatus(c))renderReviewTable(container,candidates)}},statusIcon));

    tr.append(h("td",{class:"m",style:{color:"rgba(255,255,255,0.55)",whiteSpace:"nowrap",cursor:"pointer"},onClick:()=>{if(c._status!=="committed")openImportEditModal(candidates,idx,container)}},fmtD(c.date)));

    const descTd=h("td",{style:{maxWidth:"220px",cursor:"pointer"},onClick:()=>{if(c._status!=="committed")openImportEditModal(candidates,idx,container)}});
    const descText=(c._isCCPayment?"\uD83D\uDCB3 ":"")+(c._isTransfer?"\u2194 ":"")+(importIsCashbackElected(c)?"\uD83C\uDFC6 ":"")+(c.description||c._rawDescription)+((c._linkToTransactionId||c._linkToStagedIdx!=null)?" \uD83D\uDD17":"");
    const descMain=h("div",{style:{color:c._status==="skipped"?"rgba(255,255,255,0.35)":"rgba(255,255,255,0.85)",textDecoration:c._status==="skipped"?"line-through":"none",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}});
    descMain.textContent=descText;
    let ccPairHint=null,xferPairHint=null;
    if(c._isCCPayment){
      const funding=c._ccPaymentPair&&c._ccPaymentPair.payment_type;
      ccPairHint=h("span",{style:{color:funding?"rgba(255,255,255,0.3)":"var(--y)",fontSize:"11px"}},funding?(" \u2192 "+funding):" \u2192 pick checking account");
      descMain.append(ccPairHint);
    }
    if(c._isTransfer){xferPairHint=h("span",{style:{color:c._transferTo?"rgba(255,255,255,0.3)":"var(--y)",fontSize:"11px"}},c._transferTo?(" \u2192 "+c._transferTo):" \u2192 pick account");descMain.append(xferPairHint)}
    const descSub=h("div",{style:{fontSize:"10px",color:c._ccMissing?"var(--y)":"rgba(255,255,255,0.25)",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}});
    descSub.textContent=c._skipReason?c._skipReason+(c._rawDescription?" \u00b7 "+c._rawDescription:""):c._rawDescription;
    descTd.append(descMain,descSub);
    if(c._hints&&typeof bankFeedHintLine==="function"){
      const hl=bankFeedHintLine(c,()=>openImportReimburse(c,()=>renderReviewTable(container,candidates)));
      if(hl)descTd.append(hl);
    }
    if(c._reimburse){
      const hint=h("div",{style:{fontSize:"10px",color:"var(--g)",marginTop:"1px",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}},reimburseHint(c._reimburse));
      descTd.append(hint);
    }
    if(c._hhZelle&&c._linkToTransactionId){
      const z=c._hhZelle;
      descTd.append(h("div",{style:{fontSize:"10px",color:"var(--g)",marginTop:"1px",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}},
        `Pairs with ${z.who.split(" ")[0]}'s Zelle \u00b7 ${fmtD(z.date)}${c._hhSharedTxn?" \u00b7 adds your Splitwise share":z.share?" \u00b7 Splitwise share already in":""}`));
    }
    if(c._isTransfer){
      const flowAmt=parseFloat(c.amount_usd)||0;
      const mag=fmtF(Math.abs(flowAmt));
      const dest=c._transferTo;
      descTd.append(h("div",{style:{fontSize:"10px",color:dest?"var(--g)":"var(--y)",marginTop:"1px",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}},
        flowAmt<0?(dest?`In ${mag} \u2190 ${dest}`:`In ${mag} \u2190 pick account`):(dest?`Out ${mag} \u2192 ${dest}`:`Out ${mag} \u2192 pick account`)));
    }
    tr.append(descTd);

    tr.append(h("td",{class:"r m",style:{color:c.amount_usd<0?"var(--g)":"rgba(255,255,255,0.75)"}},fmtF(c.amount_usd)));

    const catTd=h("td");
    const selStyle={background:"rgba(255,255,255,0.04)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:"5px",padding:"3px 6px",color:"#e8e8e4",fontSize:"11px",fontFamily:"var(--sans)",cursor:"pointer",outline:"none"};
    if(c._isCCPayment){
      // Card-payment rows require the importing owner to choose the cash account
      // that funded this bill; never infer a household member's default account.
      const funding=c._ccPaymentPair&&c._ccPaymentPair.payment_type;
      const fundingSel=h("select",{style:{...selStyle,border:funding?selStyle.border:"1px solid var(--y)"},onChange:e=>{
        if(!c._ccPaymentPair)c._ccPaymentPair={description:c.description||"",payment_type:"",amount:Math.abs(c.amount_usd)};
        c._ccPaymentPair.payment_type=e.target.value;
        fundingSel.style.border=c._ccPaymentPair.payment_type?selStyle.border:"1px solid var(--y)";
        if(ccPairHint){
          ccPairHint.textContent=c._ccPaymentPair.payment_type?(" \u2192 "+c._ccPaymentPair.payment_type):" \u2192 pick checking account";
          ccPairHint.style.color=c._ccPaymentPair.payment_type?"rgba(255,255,255,0.3)":"var(--y)";
        }
      }});
      fillCashAcctSelect(fundingSel,funding||"",c.payment_type);
      catTd.append(fundingSel);
      tr.append(catTd);
    }else if(c._isTransfer){
      // Transfer rows pick a counter-account (not a category — they stay financial).
      const xferSel=h("select",{style:{...selStyle,border:c._transferTo?selStyle.border:"1px solid var(--y)"},onChange:e=>{
        c._transferTo=e.target.value;
        if(c._transferTo==="Splitwise")openTransferSplitwise(c,c,spec=>{
          c._isTransfer=false;delete c._transferTo;
          c.service_start=c.service_end=c.date;normalizeCandidateServicePeriod(c);
          c._reimburse=spec;c._status="approved";
          renderReviewTable(container,candidates);
        });
        xferSel.style.border=c._transferTo?selStyle.border:"1px solid var(--y)";
        if(xferPairHint){
          xferPairHint.textContent=c._transferTo?(" \u2192 "+c._transferTo):" \u2192 pick account";
          xferPairHint.style.color=c._transferTo?"rgba(255,255,255,0.3)":"var(--y)";
        }
      }});
      fillPtSelect(xferSel,{selected:c._transferTo||null,keep:["Cash","Venmo","Splitwise","Rakuten"]});
      if(!c._transferTo){xferSel.insertBefore(h("option",{value:"",selected:true},"\u2014 pick account \u2014"),xferSel.firstChild);xferSel.value=""}
      catTd.append(h("span",{style:{fontSize:"11px",color:"rgba(255,255,255,0.35)",marginRight:"4px"}},"\u2194"));
      catTd.append(xferSel);
      tr.append(catTd);
    }else{
    catTd.append(h("span",{style:{display:"inline-block",width:"6px",height:"6px",borderRadius:"50%",marginRight:"4px",background:c.ai_confidence==="high"?"var(--g)":c.ai_confidence==="medium"?"var(--y)":"var(--r)"}}));
    const catSel2=h("select",{style:selStyle,onChange:e=>{
      c.category_id=e.target.value;
      if(c.category_id==="financial"&&!c._isTransfer){
        const to=flowDestination((c._rawDescription||"")+" "+(c.description||""),c.amount_usd);
        if(to){c._isTransfer=true;c._transferTo=to;c._transferRaw=-(parseFloat(c.amount_usd)||0);c.service_start=c.service_end=c.date}
      }
      if(c.category_id!=="financial"){c._isTransfer=false;delete c._transferTo;delete c._transferRaw}
      if(c._isTransfer){c.service_start=c.service_end=c.date;normalizeCandidateServicePeriod(c)}else setDefaultPeriod(c);
      propagateEdits(candidates,idx);
      scheduleReviewRerender(container,candidates);
    }});
    CATS_LIST.forEach(cat=>{const o=h("option",{value:cat.id},cat.l);if(cat.id===c.category_id)o.selected=true;catSel2.append(o)});
    catTd.append(catSel2);
    if(c.category_id==="financial")catTd.append(flowAccountSelect(c,container,candidates,selStyle));
    tr.append(catTd);
    }

    tr.append(h("td",{class:"hide-m"},importSubChip(c,rerender)||""));

    tr.append(h("td",{class:"m hide-m",style:{color:"rgba(255,255,255,0.4)",whiteSpace:"nowrap",fontSize:"11px"}},
      c.service_start===c.service_end?fmtD(c.date):`${fmtD(c.service_start)}\u2013${fmtD(c.service_end)}`));

    const tagTd=h("td",{class:"hide-m"});
    tagTd.append(attachTagSuggestions(h("input",{type:"text",value:c.tag||"",style:{background:"rgba(255,255,255,0.04)",border:"1px solid rgba(255,255,255,0.06)",borderRadius:"5px",padding:"3px 6px",color:"#e8e8e4",fontSize:"11px",width:"70px",fontFamily:"var(--sans)",outline:"none"},onInput:e=>{c.tag=e.target.value}})));
    tr.append(tagTd);

    tr.append(h("td",{class:"hide-m",style:{color:"rgba(255,255,255,0.25)",fontSize:"11px"}},c._bankCategory));
    tbody.append(tr);
  });

  tbl.append(tbody);
  wrap.append(tbl);
  container.append(wrap);
}

// Edit fields for one staged import row, shared by the desktop modal and the
// one-at-a-time review (openImportFlow). apply(true) validates and writes the
// fields back to the candidate; apply(false) writes without blocking on a missing
// transfer or card-payment account. hooks.onResolved runs when a sub-form (Splitwise
// transfer) finishes the row on its own.
function buildImportEditForm(candidates,idx,hooks){
  hooks=hooks||{};
  const c=candidates[idx];
  let seManual=false;
  const el=h("div",{class:"imp-form"});

  const mDate=h("input",{class:"inp",type:"date",value:c.date,onInput:updatePreview});
  const mDesc=h("input",{class:"inp",type:"text",value:c.description||c._rawDescription});
  const descField=uiField("Description",mDesc);
  if(c._rawDescription)descField.append(h("div",{style:{fontSize:"10px",color:"rgba(255,255,255,0.25)",marginTop:"4px",overflowWrap:"anywhere"}},"Bank: "+c._rawDescription));

  const mAmt=h("input",{class:"inp",type:"number",step:"0.01",inputmode:"decimal",value:c.amount_usd,onInput:updatePreview});

  const mCat=h("select",{class:"inp",onChange:()=>{
    if(!seManual){mSs.value=getDefStart(mCat.value,mDate.value||c.date,...svcArgs())||mSs.value;mSe.value=getDefEnd(mCat.value,mSs.value,...svcArgs())||mSs.value;updateHint()}
    updatePreview();syncXfer();
  }});
  CATS_LIST.forEach(cat=>{const o=h("option",{value:cat.id},cat.l);if(cat.id===c.category_id)o.selected=true;mCat.append(o)});

  const mSs=h("input",{class:"inp",type:"date",value:c.service_start,onInput:()=>{
    if(!seManual){mSe.value=getDefEnd(mCat.value,mSs.value,...svcArgs())||mSs.value}
    updatePreview();
  }});
  const mSe=h("input",{class:"inp",type:"date",value:c.service_end,onInput:()=>{
    seManual=true;mSe.style.borderColor="rgba(242,204,143,0.3)";syncServiceStartToEnd(mSs,mSe);updateHint();updatePreview();
  }});
  const seField=uiField("Service End",mSe);
  const hintSpan=h("span",{style:{color:"rgba(129,178,154,0.6)",textTransform:"none",letterSpacing:"0",fontWeight:"400",fontSize:"10px"}});
  seField.firstChild.append(" ",hintSpan);
  function updateHint(){hintSpan.textContent=seManual?"":autoPeriodLabel(mCat.value,mSs.value,...svcArgs())}
  function svcArgs(){return[[c._rawDescription,mDesc.value].filter(Boolean).join(" | "),rowPeriodCtx(c)]}
  updateHint();

  const mPt=h("select",{class:"inp"});
  fillPtSelect(mPt,{selected:c.payment_type,keep:["Transfer"]});
  acctLabelsReady().then(()=>fillPtSelect(mPt,{selected:c.payment_type,keep:["Transfer"]}));
  const ptField=uiField("Payment Account",mPt);
  const mTag=attachTagSuggestions(h("input",{class:"inp",type:"text",value:c.tag||"",placeholder:"e.g. japan, honeymoon"}));

  // Card payments need the cash account that paid the bill; never inferred.
  let mFund=null;
  if(c._isCCPayment){
    mFund=h("select",{class:"inp",onChange:()=>{mFund.style.borderColor=mFund.value?"":"var(--y)"}});
    fillCashAcctSelect(mFund,(c._ccPaymentPair&&c._ccPaymentPair.payment_type)||"",c.payment_type);
    mFund.style.borderColor=mFund.value?"":"var(--y)";
  }

  // Same transfer controls as the Entry tab: a financial row can pair to a
  // counter-account (ATM -> Cash, Zelle -> Splitwise, etc.).
  const mTo=h("select",{class:"inp",onChange:()=>{
    xferChk.checked=!!mTo.value;
    syncXfer();
    if(mTo.value!=="Splitwise")return;
    openTransferSplitwise(c,{description:mDesc.value,amount_usd:parseFloat(mAmt.value),date:mDate.value,category_id:mCat.value,tag:mTag.value},spec=>{
      xferChk.checked=false;
      if(!apply(true))return;
      c._reimburse=spec;c._status="approved";
      if(hooks.onResolved)hooks.onResolved();
    });
  }});
  function fillTo(){
    const cur=mTo.value||c._transferTo||"";
    fillPtSelect(mTo,{selected:cur||null,keep:["Cash","Venmo","Splitwise","Rakuten","Transfer"]});
    mTo.insertBefore(h("option",{value:""},"\u2014 pick account \u2014"),mTo.firstChild);
    mTo.value=cur;
  }
  fillTo();
  acctLabelsReady().then(fillTo);
  const xferChk=h("input",{type:"checkbox",style:{accentColor:"var(--b)",cursor:"pointer",width:"18px",height:"18px"},onChange:syncXfer});
  xferChk.checked=!!c._isTransfer;
  const xferLabel=h("label",{class:"imp-check"});
  xferLabel.append(xferChk,document.createTextNode("Balance transfer / withdrawal"));
  const toGrid=formGrid(1,uiField("To Account",mTo));
  const xferBlock=h("div",{style:{marginBottom:"14px"}});
  xferBlock.append(xferLabel,toGrid);
  function syncXfer(){
    const fin=mCat.value==="financial"&&!c._isCCPayment;
    xferBlock.style.display=fin?"":"none";
    if(!fin)xferChk.checked=false;
    const on=xferChk.checked;
    ptField.firstChild.textContent=on?"From Account":"Payment Account";
    mTo.style.borderColor=on&&!mTo.value?"var(--y)":"";
  }

  const cbField=importCashbackField(c,mAmt);
  const cbRow=h("div",{style:{marginBottom:"14px"}},cbField);
  function syncCb(){cbRow.style.display=parseFloat(mAmt.value)<0&&!c._isCCPayment&&!xferChk.checked?"":"none"}
  mAmt.addEventListener("input",syncCb);
  xferChk.addEventListener("change",syncCb);
  const subField=importSubField(c,mAmt,mCat,xferChk);

  // Accrual preview
  const previewEl=h("div",{class:"preview hidden"});
  function updatePreview(){
    const a=parseFloat(mAmt.value);if(isNaN(a)||!mSs.value||!mSe.value){previewEl.classList.add("hidden");return}
    if(mSe.value<mSs.value){previewEl.classList.add("hidden");return}
    const days=daysInclusive(mSs.value,mSe.value);
    if(days<2){previewEl.classList.add("hidden");return}
    const daily=a/days;
    previewEl.classList.remove("hidden");
    previewEl.innerHTML=`<div style="font-size:10px;color:rgba(255,255,255,0.35);text-transform:uppercase;letter-spacing:0.05em;margin-bottom:8px">Accrual Preview</div>
    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;overflow-wrap:anywhere">
      <div><div style="font-size:10px;color:rgba(255,255,255,0.25)">USD Amount</div><div style="font-size:17px;font-weight:700;color:#fff;font-family:var(--mono)">${fmtF(a)}</div></div>
      <div><div style="font-size:10px;color:rgba(255,255,255,0.25)">Service Days</div><div style="font-size:17px;font-weight:700;color:var(--b);font-family:var(--mono)">${days}</div></div>
      <div><div style="font-size:10px;color:rgba(255,255,255,0.25)">Daily Cost</div><div style="font-size:17px;font-weight:700;color:var(--g);font-family:var(--mono)">${fmtF(daily)}/d</div></div>
    </div>`;
  }

  // Link to Transaction section
  const linkSection=h("div",{style:{marginTop:"12px",marginBottom:"4px"}});
  const linkBody=h("div");
  function renderImportLink(){
    linkBody.innerHTML="";
    const hasLink=c._linkToTransactionId||c._linkToStagedIdx!=null;
    if(hasLink){
      const info=c._linkDisplay||{};
      const isStaged=c._linkToStagedIdx!=null;
      const row=h("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"6px 8px",background:isStaged?"rgba(242,204,143,0.12)":"rgba(74,111,165,0.12)",borderRadius:"4px",marginTop:"6px"}});
      const left=h("div");
      left.innerHTML=`<div style="color:rgba(255,255,255,0.7)">${isStaged?`<span style="font-size:9px;background:rgba(242,204,143,0.25);color:#F2CC8F;padding:1px 5px;border-radius:3px;margin-right:4px">Staged</span>`:""} ${info.description||"Transaction #"+(c._linkToTransactionId||"staged")}</div><div style="color:rgba(255,255,255,0.35);font-size:10px">${info.date?fmtD(info.date):""} \u00b7 ${info.category_id||""} \u00b7 ${info.payment_type||""}</div>`;
      row.append(left);
      const right=h("div",{style:{display:"flex",alignItems:"center",gap:"8px"}});
      if(info.amount_usd!=null)right.append(h("span",{style:{fontFamily:"var(--mono)",color:info.amount_usd<0?"var(--g)":"rgba(255,255,255,0.6)",whiteSpace:"nowrap"}},fmtF(info.amount_usd)));
      right.append(h("button",{class:"pg-btn",style:{fontSize:"9px",color:"rgba(224,122,95,0.7)",padding:"2px 6px"},onClick:()=>{
        delete c._linkToTransactionId;delete c._linkToGroupId;delete c._linkDisplay;delete c._linkToStagedIdx;
        renderImportLink();
      }},"Unlink"));
      row.append(right);
      linkBody.append(row);
      const changeBtn=h("button",{class:"pg-btn",style:{fontSize:"10px",color:"var(--b)",marginTop:"6px"},onClick:()=>{changeBtn.style.display="none";buildImportLinkSearch(linkBody)}},"\u2026 Change Link");
      linkBody.append(changeBtn);
    }else{
      const linkToggle=h("button",{class:"pg-btn",style:{fontSize:"10px",color:"var(--b)"},onClick:()=>{linkToggle.style.display="none";buildImportLinkSearch(linkBody)}},"\uD83D\uDD17 Link to Transaction");
      linkBody.append(linkToggle);
    }
  }
  function buildImportLinkSearch(container){
    const lsWrap=h("div",{style:{marginTop:"6px"}});
    const lsRow=h("div",{style:{display:"flex",gap:"6px",marginBottom:"8px"}});
    const lsInput=h("input",{class:"inp",type:"text",placeholder:"Search description...",style:{flex:"1",fontSize:"11px",padding:"5px 8px"}});
    const lsBtn=h("button",{class:"pg-btn",style:{fontSize:"10px",padding:"5px 10px"}},"Search");
    lsRow.append(lsInput,lsBtn);lsWrap.append(lsRow);
    const lsResults=h("div",{style:{maxHeight:"250px",overflowY:"auto"}});lsWrap.append(lsResults);
    async function doSearch(){
      const q=lsInput.value.trim();if(!q){lsResults.innerHTML="<div style='color:rgba(255,255,255,0.3);padding:8px'>Type a description to search</div>";return}
      lsBtn.textContent="...";lsBtn.disabled=true;
      try{
        // Search staged candidates first
        const ql=q.toLowerCase();
        const staged=candidates.map((sc,si)=>({sc,si})).filter(({sc,si})=>si!==idx&&sc._status!=="skipped"&&sc._status!=="committed"&&(sc.description||sc._rawDescription||"").toLowerCase().includes(ql)).slice(0,10);
        lsResults.innerHTML="";
        if(staged.length){
          lsResults.append(h("div",{style:{fontSize:"9px",color:"rgba(255,255,255,0.3)",textTransform:"uppercase",letterSpacing:"0.05em",padding:"4px 8px",borderBottom:"1px solid rgba(255,255,255,0.06)"}},"Staged in this import"));
          staged.forEach(({sc,si})=>{
            const row=h("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"6px 8px",cursor:"pointer",borderBottom:"1px solid rgba(255,255,255,0.04)",borderRadius:"4px"},onClick:()=>{
              delete c._linkToTransactionId;delete c._linkToGroupId;
              c._linkToStagedIdx=si;
              c._linkDisplay={description:sc.description||sc._rawDescription,date:sc.date,amount_usd:sc.amount_usd,category_id:sc.category_id,payment_type:sc.payment_type};
              lsWrap.remove();renderImportLink();
            }});
            row.innerHTML=`<div><div style="color:rgba(255,255,255,0.7)"><span style="font-size:9px;background:rgba(242,204,143,0.25);color:#F2CC8F;padding:1px 5px;border-radius:3px;margin-right:4px">Staged</span>${sc.description||sc._rawDescription}</div><div style="color:rgba(255,255,255,0.35);font-size:10px">${fmtD(sc.date)} \u00b7 ${sc.category_id||""} \u00b7 ${sc.payment_type||""}</div></div><div style="font-family:var(--mono);color:rgba(255,255,255,0.6);white-space:nowrap;margin-left:8px">${fmtF(sc.amount_usd)}</div>`;
            lsResults.append(row);
          });
        }
        // Then search DB
        const rows=await sb(`transactions?description=ilike.*${encodeURIComponent(q)}*&order=date.desc&limit=20&select=id,date,description,amount_usd,category_id,payment_type,transaction_group_id`);
        if(rows.length){
          if(staged.length)lsResults.append(h("div",{style:{fontSize:"9px",color:"rgba(255,255,255,0.3)",textTransform:"uppercase",letterSpacing:"0.05em",padding:"4px 8px",borderBottom:"1px solid rgba(255,255,255,0.06)",marginTop:"4px"}},"Existing transactions"));
          rows.forEach(r=>{
            const row=h("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"6px 8px",cursor:"pointer",borderBottom:"1px solid rgba(255,255,255,0.04)",borderRadius:"4px"},onClick:()=>{
              delete c._linkToStagedIdx;
              c._linkToTransactionId=r.id;c._linkToGroupId=r.transaction_group_id||null;
              c._linkDisplay={description:r.description,date:r.date,amount_usd:r.amount_usd,category_id:r.category_id,payment_type:r.payment_type};
              lsWrap.remove();renderImportLink();
            }});
            const inGroup=!!r.transaction_group_id;
            row.innerHTML=`<div><div style="color:rgba(255,255,255,0.7)">${r.description}${inGroup?" <span style='font-size:9px;color:rgba(255,255,255,0.3)'>(in group)</span>":""}</div><div style="color:rgba(255,255,255,0.35);font-size:10px">${fmtD(r.date)} \u00b7 ${r.category_id} \u00b7 ${r.payment_type||""}</div></div><div style="font-family:var(--mono);color:rgba(255,255,255,0.6);white-space:nowrap;margin-left:8px">${fmtF(r.amount_usd)}</div>`;
            lsResults.append(row);
          });
        }
        if(!staged.length&&!rows.length)lsResults.innerHTML="<div style='color:rgba(255,255,255,0.3);padding:8px'>No transactions found</div>";
      }catch(e){lsResults.innerHTML=`<div style='color:var(--r);padding:8px'>Error: ${e.message}</div>`}
      finally{lsBtn.textContent="Search";lsBtn.disabled=false}
    }
    lsBtn.addEventListener("click",doSearch);
    lsInput.addEventListener("keydown",e=>{if(e.key==="Enter")doSearch()});
    container.append(lsWrap);
    lsInput.focus();
  }
  renderImportLink();
  linkSection.append(linkBody);

  function apply(strict){
    const xfer=xferChk.checked;
    if(strict&&xfer&&!mTo.value){alert("Pick the account this transfer pairs to first.");return false}
    if(strict&&xfer&&mTo.value===mPt.value){alert("Pick two different accounts for a transfer.");return false}
    if(strict&&mFund&&!mFund.value){alert("Pick the checking account used for this card payment first.");return false}
    const amt=parseFloat(mAmt.value);
    c.date=mDate.value||c.date;c.description=mDesc.value;
    if(!isNaN(amt)){c.amount_usd=amt;c.original_amount=amt}
    c.category_id=mCat.value;
    c.service_start=mSs.value||c.date;c.service_end=mSe.value||c.service_start;
    c.payment_type=mPt.value;c.tag=mTag.value;
    c._isTransfer=xfer;
    if(xfer){
      c.service_start=c.service_end=c.date;
      c._transferTo=mTo.value||undefined;c._transferRaw=-c.amount_usd;
      delete c._reimburse;
    }else delete c._transferTo;
    if(mFund){
      if(!c._ccPaymentPair)c._ccPaymentPair={description:c.description||"",payment_type:"",amount:Math.abs(c.amount_usd)};
      c._ccPaymentPair.payment_type=mFund.value;
    }
    c._isCashback=cbField.read();
    const subChoice=subField.read();
    if(subChoice!==undefined)c._subChoice=subChoice;
    normalizeCandidateServicePeriod(c);
    return true;
  }
  function canReimburse(){
    return !c._isCCPayment&&!xferChk.checked&&isReimbursableTxn({amount_usd:parseFloat(mAmt.value),category_id:mCat.value});
  }

  el.append(formGrid(1,descField));
  el.append(formGrid(1,uiField("Amount (USD)",mAmt)));
  const dc=formGrid(2,uiField("Date",mDate),uiField("Category",mCat));dc.classList.add("keep2");el.append(dc);
  const svc=formGrid(2,uiField("Service Start",mSs),seField);svc.classList.add("keep2");el.append(svc);
  const pt=formGrid(2,ptField,uiField("Tags",mTag));pt.classList.add("keep2");el.append(pt);
  if(mFund)el.append(formGrid(1,uiField("Paid From",mFund,{hint:"checking account that paid this card"})));
  el.append(cbRow,subField.el,xferBlock,previewEl,linkSection);
  syncXfer();syncCb();updatePreview();
  return{el,apply,canReimburse};
}

function openImportEditModal(candidates,idx,reviewContainer){
  const c=candidates[idx];
  const bg=h("div",{class:"modal-bg",onClick:e=>{if(e.target===bg)bg.remove()}});
  const modal=h("div",{class:"modal"});
  const done=()=>{bg.remove();renderReviewTable(reviewContainer,candidates)};
  const form=buildImportEditForm(candidates,idx,{onResolved:done});

  const hdr=h("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:"20px"}});
  hdr.append(h("h3",{style:{margin:"0"}},"Edit Transaction"),
    h("span",{style:{cursor:"pointer",fontSize:"18px",color:"rgba(255,255,255,0.3)",lineHeight:"1"},onClick:()=>bg.remove()},"\u2715"));
  modal.append(hdr,form.el);

  const btnRow=h("div",{class:"btn-row",style:{marginTop:"4px"}});
  const mSave=h("button",{class:"btn btn-primary",style:{background:"rgba(129,178,154,0.2)",color:"var(--g)"},onClick:()=>{
    if(!form.apply(true))return;
    c._status="approved";
    propagateEdits(candidates,idx);
    done();
  }},"Save & Approve");
  const mSkip=h("button",{class:"btn btn-ghost",style:{background:"rgba(224,122,95,0.15)",color:"var(--r)"},onClick:()=>{
    c._status="skipped";done();
  }},"Skip");
  const mCancel=h("button",{class:"btn btn-ghost",style:{background:"rgba(255,255,255,0.04)",color:"rgba(255,255,255,0.4)"},onClick:()=>bg.remove()},"Cancel");
  const mReimb=c._isCCPayment?null:h("button",{class:"btn btn-ghost",style:{background:"rgba(74,111,165,0.2)",color:"var(--b)"},onClick:()=>{
    if(!form.apply(true))return;
    bg.remove();
    openImportReimburse(c,()=>renderReviewTable(reviewContainer,candidates));
  }},c._reimburse?"Edit Split":"\uD83D\uDCB8 Reimburse");
  btnRow.append(mSave,mSkip);
  if(mReimb)btnRow.append(mReimb);
  btnRow.append(mCancel);
  function syncReimb(){if(mReimb)mReimb.style.display=form.canReimburse()?"":"none"}
  form.el.addEventListener("input",syncReimb);
  form.el.addEventListener("change",syncReimb);
  syncReimb();

  modal.append(btnRow);
  bg.append(modal);
  document.body.append(bg);
}

function openImportReimburse(c,onDone){
  const sug=c._hints&&c._hints.split_suggestion;
  openReimburseForm({
    description:c.description||c._rawDescription,
    amount_usd:c.amount_usd,date:c.date,category_id:c.category_id,
    service_start:c.service_start,service_end:c.service_end,tag:c.tag||""
  },{
    collectOnly:true,
    defaultRatio:(!c._reimburse&&sug&&sug.share>0&&sug.share<=1)?sug.share:undefined,
    defaultPerson:(c._reimburse&&c._reimburse.person)||(sug&&sug.person)||defaultSplitPerson(),
    submitLabel:"Set Split",
    onCollect:spec=>{
      c._reimburse=spec;
      if(c._status!=="skipped"&&c._status!=="committed")c._status="approved";
      if(typeof onDone==="function")onDone();
    }
  });
}

// Picking Splitwise as a transfer's counter-account opens the split form at 100%.
// Set Split stages a reimbursement instead of a transfer: the same +charge and
// -Splitwise rows, plus the person and an optional push to Splitwise.
// Cancel leaves the plain ledger transfer.
function openTransferSplitwise(c,txn,onSet){
  if(!(txn.amount_usd>0))return;
  const zelleTo=(txn.description||"").match(/^Zelle to (.+)$/i);
  openReimburseForm(Object.assign({},txn,{service_start:txn.date,service_end:txn.date}),{
    collectOnly:true,defaultRatio:1,submitLabel:"Set Split",
    defaultPerson:(c._reimburse&&c._reimburse.person)||(zelleTo&&zelleTo[1])||defaultSplitPerson(),
    onCollect:onSet
  });
}

// Default split partner: the other household member's name, else "Shilpa".
function defaultSplitPerson(){
  try{
    if(typeof householdMembers!=="undefined"&&householdMembers&&householdMembers.length){
      const me=splitOwner();const other=householdMembers.find(m=>m.owner!==me);
      if(other&&other.display_name)return other.display_name;
    }
  }catch(e){}
  return "Shilpa";
}

// Ask the user to confirm splitting each detected rent charge before committing.
// Sets c._splitRent={person,ratio,push} (or null) and c._splitDecided on each
// rent row, then resolves true to proceed. Resolves false only if the user
// dismisses via the backdrop. No rent rows -> resolves true immediately.
function confirmRentSplits(candidates){
  return new Promise(resolve=>{
    const rents=candidates.filter(c=>c._isRent&&c._status==="approved"&&!c._splitDecided&&!c._reimburse);
    if(!rents.length)return resolve(true);
    const person=defaultSplitPerson();
    const firstName=person.split(" ")[0];
    let done=false;
    const bg=h("div",{class:"modal-bg",onClick:e=>{if(e.target===bg)cleanup(false)}});
    const modal=h("div",{class:"modal",style:{maxWidth:"520px"}});
    function cleanup(v){if(done)return;done=true;bg.remove();resolve(v)}
    modal.append(h("h3",{style:{margin:"0 0 6px"}},"Split rent?"));
    modal.append(h("div",{style:{fontSize:"12px",color:"rgba(255,255,255,0.5)",marginBottom:"14px"}},
      `Detected ${rents.length} rent charge${rents.length>1?"s":""}. Confirm the split with ${firstName} \u2014 this also creates a matching Splitwise expense via the API.`));
    const rows=[];
    rents.forEach(c=>{
      const row=h("div",{style:{background:"rgba(255,255,255,0.04)",borderRadius:"8px",padding:"10px 12px",marginBottom:"8px"}});
      const top=h("div",{style:{display:"flex",justifyContent:"space-between",marginBottom:"8px"}});
      top.append(h("span",{style:{color:"#fff",fontSize:"13px"}},c.description));
      top.append(h("span",{style:{fontFamily:"var(--mono)",color:"rgba(255,255,255,0.6)"}},fmtF(c.amount_usd)));
      const ctrl=h("div",{style:{display:"flex",alignItems:"center",gap:"12px",flexWrap:"wrap"}});
      const cb=h("label",{style:{display:"flex",alignItems:"center",gap:"6px",fontSize:"12px",color:"#fff",cursor:"pointer"}});
      const cbInput=h("input",{type:"checkbox",style:{width:"auto",margin:"0"}});cbInput.checked=true;
      cb.append(cbInput,h("span",{},`Split with ${firstName}`));
      const pctWrap=h("label",{style:{display:"flex",alignItems:"center",gap:"4px",fontSize:"12px",color:"rgba(255,255,255,0.6)"}});
      const pct=h("input",{class:"inp",type:"number",step:"1",min:"1",max:"99",style:{width:"64px",margin:"0"}});pct.value="50";
      pctWrap.append(pct,h("span",{},"%"));
      const push=h("label",{style:{display:"flex",alignItems:"center",gap:"6px",fontSize:"12px",color:"rgba(255,255,255,0.6)",cursor:"pointer"}});
      const pushInput=h("input",{type:"checkbox",style:{width:"auto",margin:"0"}});pushInput.checked=true;
      push.append(pushInput,h("span",{},"Push to Splitwise"));
      ctrl.append(cb,pctWrap,push);
      row.append(top,ctrl);
      modal.append(row);
      rows.push({c,cbInput,pct,pushInput});
    });
    const btnRow=h("div",{style:{display:"grid",gridTemplateColumns:"1fr auto",gap:"8px",marginTop:"10px"}});
    const confirm=h("button",{class:"btn",style:{background:"rgba(129,178,154,0.2)",color:"var(--g)"},onClick:()=>{
      rows.forEach(({c,cbInput,pct,pushInput})=>{
        c._splitDecided=true;
        if(cbInput.checked){
          const ratio=Math.min(0.99,Math.max(0.01,(parseFloat(pct.value)||50)/100));
          c._splitRent={person,ratio,push:pushInput.checked};
        }else c._splitRent=null;
      });
      cleanup(true);
    }},"Confirm & Save");
    const skip=h("button",{class:"btn",style:{background:"rgba(255,255,255,0.04)",color:"rgba(255,255,255,0.4)",width:"auto",padding:"12px 20px"},onClick:()=>{
      rows.forEach(({c})=>{c._splitDecided=true;c._splitRent=null});
      cleanup(true);
    }},"Save without split");
    btnRow.append(confirm,skip);
    modal.append(btnRow);
    bg.append(modal);document.body.append(bg);
  });
}

function importSplitRows(candidates){
  const rows=[];
  (candidates||[]).forEach(c=>{
    if(c._status!=="approved")return;
    if(c._reimburse&&c._reimburse.person){
      const spec=c._reimburse;
      const amt=spec.reimbAmt!=null?spec.reimbAmt:Math.round((c.amount_usd||0)*(spec.ratio||0.5)*100)/100;
      rows.push({c,kind:"reimburse",person:spec.person,amt,willPush:!!(spec.swPayload||spec.pushSw)});
    }else if(c._splitRent&&c._splitRent.person){
      const s=c._splitRent;
      const amt=Math.round((c.amount_usd||0)*(s.ratio||0.5)*100)/100;
      rows.push({c,kind:"rent",person:s.person,amt,willPush:!!s.push});
    }
  });
  return rows;
}

// Confirm which staged splits should also create a Splitwise expense.
// Backdrop cancel aborts the save; "Save without Splitwise" keeps ledger splits.
function confirmSplitwisePushes(candidates){
  return new Promise(resolve=>{
    const splits=importSplitRows(candidates);
    if(!splits.length)return resolve(true);
    let done=false;
    const bg=h("div",{class:"modal-bg",onClick:e=>{if(e.target===bg)cleanup(false)}});
    const modal=h("div",{class:"modal",style:{maxWidth:"540px"}});
    function cleanup(v){if(done)return;done=true;bg.remove();resolve(v)}
    modal.append(h("h3",{style:{margin:"0 0 6px"}},"Confirm Splitwise"));
    modal.append(h("div",{style:{fontSize:"12px",color:"rgba(255,255,255,0.5)",marginBottom:"14px"}},
      "These splits will be saved in the ledger. Check Splitwise to also create the expense there."));
    const ctrls=[];
    splits.forEach(s=>{
      const row=h("div",{style:{background:"rgba(255,255,255,0.04)",borderRadius:"8px",padding:"10px 12px",marginBottom:"8px"}});
      const top=h("div",{style:{display:"flex",justifyContent:"space-between",gap:"12px",marginBottom:"8px"}});
      top.append(h("span",{style:{color:"#fff",fontSize:"13px"}},s.c.description||s.c._rawDescription||"Expense"));
      top.append(h("span",{style:{fontFamily:"var(--mono)",color:"rgba(255,255,255,0.6)",whiteSpace:"nowrap"}},fmtF(s.amt)));
      const meta=h("div",{style:{fontSize:"11px",color:"rgba(255,255,255,0.45)",marginBottom:"8px"}},
        `${fmtD(s.c.date)} \u00b7 split with ${s.person}`);
      const push=h("label",{style:{display:"flex",alignItems:"center",gap:"6px",fontSize:"12px",color:"#fff",cursor:"pointer"}});
      const cb=h("input",{type:"checkbox",style:{width:"auto",margin:"0"}});
      cb.checked=!!s.willPush;
      push.append(cb,h("span",{},"Create on Splitwise"));
      if(!s.willPush){
        row.append(top,meta,push,h("div",{style:{fontSize:"11px",color:"var(--y)",marginTop:"6px"}},
          "Ledger only unless you check this \u2014 no Splitwise friend was selected on the split."));
      }else{
        row.append(top,meta,push);
      }
      modal.append(row);
      ctrls.push({s,cb});
    });
    const btnRow=h("div",{style:{display:"grid",gridTemplateColumns:"1fr auto",gap:"8px",marginTop:"10px"}});
    const confirm=h("button",{class:"btn",style:{background:"rgba(129,178,154,0.2)",color:"var(--g)"},onClick:()=>{
      ctrls.forEach(({s,cb})=>{
        if(s.kind==="reimburse"&&s.c._reimburse){
          if(cb.checked){s.c._reimburse.pushSw=true}
          else{s.c._reimburse.pushSw=false;s.c._reimburse.swPayload=null}
        }else if(s.c._splitRent){
          s.c._splitRent.push=!!cb.checked;
        }
      });
      cleanup(true);
    }},"Confirm & Save");
    const skip=h("button",{class:"btn",style:{background:"rgba(255,255,255,0.04)",color:"rgba(255,255,255,0.4)",width:"auto",padding:"12px 20px"},onClick:()=>{
      ctrls.forEach(({s})=>{
        if(s.kind==="reimburse"&&s.c._reimburse){s.c._reimburse.pushSw=false;s.c._reimburse.swPayload=null}
        else if(s.c._splitRent)s.c._splitRent.push=false;
      });
      cleanup(true);
    }},"Save without Splitwise");
    btnRow.append(confirm,skip);
    modal.append(btnRow);
    bg.append(modal);document.body.append(bg);
  });
}

function showSplitwiseImportResult(summary){
  const results=(summary&&summary.swResults)||[];
  if(!results.length)return Promise.resolve();
  return new Promise(resolve=>{
    const bg=h("div",{class:"modal-bg",onClick:e=>{if(e.target===bg){bg.remove();resolve()}}});
    const modal=h("div",{class:"modal",style:{maxWidth:"540px"}});
    const ok=results.filter(r=>r.ok&&!r.already&&r.expenseId);
    const fail=results.filter(r=>!r.ok);
    modal.append(h("h3",{style:{margin:"0 0 6px"}},"Splitwise"));
    modal.append(h("div",{style:{fontSize:"12px",color:"rgba(255,255,255,0.5)",marginBottom:"14px"}},
      fail.length?`${ok.length} created on Splitwise \u00b7 ${fail.length} failed`:`${ok.length} expense${ok.length===1?"":"s"} created on Splitwise`));
    if(fail.some(r=>!r.gone))modal.append(h("div",{style:{fontSize:"12px",color:"var(--y)",marginBottom:"14px"}},
      "Failed splits are kept. Tap the yellow bar at the top of the page to try them again."));
    results.forEach(r=>{
      const row=h("div",{style:{background:"rgba(255,255,255,0.04)",borderRadius:"8px",padding:"10px 12px",marginBottom:"8px"}});
      const top=h("div",{style:{display:"flex",justifyContent:"space-between",gap:"12px"}});
      top.append(h("span",{style:{color:"#fff",fontSize:"13px"}},r.description||"Expense"));
      top.append(h("span",{style:{color:r.ok?"var(--g)":"var(--r)",fontSize:"12px",whiteSpace:"nowrap"}},!r.ok?"Failed":r.already?"Already done":r.expenseId?"Created":"Split saved"));
      row.append(top);
      row.append(h("div",{style:{fontSize:"11px",color:"rgba(255,255,255,0.45)",marginTop:"4px"}},
        r.ok?`Split with ${r.person||"friend"}${r.expenseId?" \u00b7 #"+r.expenseId:""}`:(r.error||"Splitwise did not create this expense")));
      modal.append(row);
    });
    const okBtn=h("button",{class:"btn",style:{background:"rgba(129,178,154,0.2)",color:"var(--g)",marginTop:"6px"},onClick:()=>{bg.remove();resolve()}},"Done");
    modal.append(okBtn);
    bg.append(modal);document.body.append(bg);
  });
}

// Internet-credit links stay inside the books the import writes to, so one
// member's Connectivity credit never groups with another member's bill.
function internetCreditOwnerQS(){return writeOwnerQS()}

// A balance adjustment trues an account up to its statement as of the adjustment
// date, so a row dated on or before it is already inside that balance. Saving one
// moves the account off the statement; confirm first. Resolves true to save.
async function confirmRebalanceBackdating(candidates){
  const rows=[];
  for(const c of candidates){
    if(c._status!=="approved"||!c.date)continue;
    if(c.payment_type)rows.push({pt:c.payment_type,date:c.date,amt:+c.amount_usd||0});
    if(c._isTransfer&&c._transferTo)rows.push({pt:c._transferTo,date:c.date,amt:-(+c.amount_usd||0)});
  }
  if(!rows.length)return true;
  const accts=[...new Set(rows.map(r=>r.pt))];
  let adjs;
  try{adjs=await sb(`transactions?category_id=eq.adjustment&payment_type=in.(${accts.map(a=>encodeURIComponent(`"${a}"`)).join(",")})&select=payment_type,date&order=date.desc${writeOwnerQS()}`)}
  catch(e){console.warn("Rebalance check skipped:",e);return true}
  const last={};for(const a of adjs)if(!last[a.payment_type])last[a.payment_type]=a.date;
  const lines=[];
  for(const a of accts){
    if(!last[a])continue;
    const back=rows.filter(r=>r.pt===a&&r.date<=last[a]);
    if(!back.length)continue;
    const move=-back.reduce((s,r)=>s+r.amt,0);
    lines.push(`${a}: ${back.length} row${back.length>1?"s":""} dated on or before its ${fmtD(last[a])} balance adjustment (balance moves ${move<0?"-":"+"}${fmtF(Math.abs(move))})`);
  }
  if(!lines.length)return true;
  return confirm(`Some rows are already included in a rebalanced account balance:\n\n${lines.join("\n")}\n\nSaving them counts that money twice unless you rebalance again afterward. Save anyway?`);
}

async function commitImport(candidates,opts){
  opts=opts||{};
  const approved=candidates.filter(c=>c._status==="approved");
  if(!approved.length)throw new Error("No approved transactions to save.");
  if(approved.some(c=>c._isCCPayment&&(!c._ccPaymentPair||!c._ccPaymentPair.payment_type))){
    throw new Error("A credit-card payment is missing its funding account.");
  }
  const valid=approved.filter(c=>c.date&&c.service_start&&c.service_end);
  if(valid.length<approved.length)console.warn(`commitImport: dropped ${approved.length-valid.length} rows with missing dates`);
  if(!valid.length)throw new Error("All approved transactions have invalid dates.");
  valid.forEach(normalizeCandidateServicePeriod);
  const batchId=(opts.batchPrefix||"import")+"-"+new Date().toISOString().slice(0,16);
  const rows=valid.map(c=>({
    date:c.date,service_start:c.service_start,service_end:c.service_end,
    description:c.description,category_id:c.category_id,
    original_amount:c.original_amount,currency:c.currency,fx_rate:c.fx_rate,
    amount_usd:Math.round(c.amount_usd*100)/100,
    payment_type:c.payment_type,tags:parseTags((c.tag||"").toLowerCase()),
    daily_cost:c.daily_cost,service_days:c.service_days,credit:c.credit||"",
    import_batch:batchId,bank_description:c._rawDescription||null,bank_category:c._bankCategory||null,
    ai_original:c._aiOriginal||null,...importSubFields(c)
  }));
  // Generate Side B rows for CC payments and track pairs for linking
  const ccPairs=valid.filter(c=>c._isCCPayment&&c._ccPaymentPair);
  const ccLinkPairs=[];// [{sideAIdx, sideBIdx}] — indices into rows array
  if(ccPairs.length){
    const ccDates=ccPairs.map(c=>c.date).sort();
    const fundingAccounts=[...new Set(ccPairs.map(c=>c._ccPaymentPair.payment_type))];
    const existingByAccount={};
    await Promise.all(fundingAccounts.map(async account=>{
      existingByAccount[account]=await sb(`transactions?payment_type=eq.${encodeURIComponent(account)}&date=gte.${ccDates[0]}&date=lte.${ccDates[ccDates.length-1]}&select=date,amount_usd${ownerQS()}`);
    }));
    for(const c of ccPairs){
      const p=c._ccPaymentPair;
      const isDupe=(existingByAccount[p.payment_type]||[]).some(e=>e.date===c.date&&Math.abs(Math.abs(e.amount_usd)-p.amount)<0.02);
      if(!isDupe){
        const sideAIdx=valid.indexOf(c);
        const sideBIdx=rows.length;
        ccLinkPairs.push({sideAIdx,sideBIdx});
        rows.push({
          date:c.date,service_start:c.service_start,service_end:c.service_end,
          description:p.description,category_id:"financial",
          original_amount:p.amount,currency:c.currency,fx_rate:c.fx_rate,
          amount_usd:Math.round(p.amount*100)/100,
          payment_type:p.payment_type,tags:parseTags((c.tag||"").toLowerCase()),
          daily_cost:p.amount,service_days:1,credit:"",
          import_batch:batchId,bank_description:null,bank_category:null,ai_original:null,is_subscription:false,subscription_id:null
        });
      }
    }
  }
  // Generate paired counter-legs for transfers (financial swap, nets to $0) and track for linking.
  // Imported leg posts -_transferRaw on the source account; the counter leg posts +_transferRaw.
  const xferPairs=valid.filter(c=>c._isTransfer&&c._transferTo);
  const xferLinkPairs=[];// [{sideAIdx, sideBIdx}]
  for(const c of xferPairs){
    const counterAmt=Math.round(c._transferRaw*100)/100;
    const sideAIdx=valid.indexOf(c);
    const sideBIdx=rows.length;
    xferLinkPairs.push({sideAIdx,sideBIdx});
    rows.push({
      date:c.date,service_start:c.date,service_end:c.date,
      description:c.description||c._rawDescription,category_id:"financial",
      original_amount:counterAmt,currency:c.currency,fx_rate:c.fx_rate,
      amount_usd:counterAmt,
      payment_type:c._transferTo,tags:parseTags((c.tag||"").toLowerCase()),
      daily_cost:counterAmt,service_days:1,credit:"",
      import_batch:batchId,bank_description:null,bank_category:null,ai_original:null,is_subscription:false,subscription_id:null
    });
  }
  for(const t of parseTags(rows.flatMap(r=>r.tags)))await ensureTagExists(t,(valid.find(c=>c._tagMeta&&c._tagMeta.name===t)||{})._tagMeta);
  const inserted=await sb("transactions",{method:"POST",headers:{"Prefer":"return=representation"},body:JSON.stringify(rows)});
  state.txnCount+=rows.length;
  document.getElementById("dbStatus").textContent=`\u25CF ${state.txnCount.toLocaleString()} txns`;
  // The charges are saved: write down every split still to do before anything else can
  // fail or the page can close, and mark the rows so a retry can't insert them twice.
  const splitItems=[];
  valid.forEach((c,i)=>{
    const spec=c._reimburse||(c._splitRent&&{person:c._splitRent.person||"Shilpa",ratio:c._splitRent.ratio||0.5,paymentType:"Splitwise",note:"",credit:"",pushSw:!!c._splitRent.push});
    if(!spec||!spec.person||!inserted[i]?.id)return;
    splitItems.push(splitQueueItem({id:inserted[i].id,owner:inserted[i].owner,date:c.date,description:c.description,category_id:c.category_id,amount_usd:Math.round(c.amount_usd*100)/100,service_start:c.service_start,service_end:c.service_end,transaction_group_id:inserted[i].transaction_group_id||null,tags:parseTags((c.tag||"").toLowerCase())},spec,batchId));
  });
  queueSplits(splitItems);
  valid.forEach(c=>c._status="committed");
  if(opts.onInserted){
    try{await opts.onInserted({imported:valid,inserted:inserted.slice(0,valid.length)})}
    catch(e){console.error("After-insert step failed:",e)}
  }
  // Link CC payment Side A ↔ Side B pairs
  for(const pair of ccLinkPairs){
    const sideA=inserted[pair.sideAIdx];
    const sideB=inserted[pair.sideBIdx];
    if(sideA?.id&&sideB?.id)await linkToGroup(sideA,sideB);
  }
  // Link transfer Side A (source) ↔ Side B (counter-account) pairs
  for(const pair of xferLinkPairs){
    const sideA=inserted[pair.sideAIdx];
    const sideB=inserted[pair.sideBIdx];
    if(sideA?.id&&sideB?.id)await linkToGroup(sideA,sideB);
  }
  // Apply pre-set links from import edit modal (DB links)
  for(let i=0;i<valid.length;i++){
    const c=valid[i];
    if(!c._linkToTransactionId)continue;
    const ins=inserted[i];if(!ins||!ins.id)continue;
    // linkToGroup merges groups, so a transfer's counter leg follows its row.
    await linkToGroup(ins,{id:c._linkToTransactionId,transaction_group_id:c._linkToGroupId||null});
  }
  // A household Zelle whose Splitwise leg is a pending share: approve it now.
  let sharesApproved=0;
  for(let i=0;i<valid.length;i++){
    const c=valid[i];
    if(!c._hhSharedTxn||!c._linkToTransactionId||!inserted[i]?.id)continue;
    try{if(await approveSharedTxn(c._hhSharedTxn))sharesApproved++}
    catch(e){console.error("Household share approve failed:",e)}
  }
  if(sharesApproved&&typeof checkPendingSharedTxns==="function")checkPendingSharedTxns();
  // Apply staged-to-staged links
  const stagedLinked=new Set();
  for(let i=0;i<valid.length;i++){
    const c=valid[i];
    if(c._linkToStagedIdx==null)continue;
    const linkedCand=candidates[c._linkToStagedIdx];
    const linkedIdx=valid.indexOf(linkedCand);
    if(linkedIdx===-1)continue;// linked candidate was skipped
    const pairKey=[Math.min(i,linkedIdx),Math.max(i,linkedIdx)].join(",");
    if(stagedLinked.has(pairKey))continue;// avoid double-linking A→B and B→A
    stagedLinked.add(pairKey);
    const insA=inserted[i],insB=inserted[linkedIdx];
    if(insA?.id&&insB?.id)await linkToGroup(insA,insB);
  }
  // Group each Bilt rent charge with its same-month card-payoff pair, matching the
  // manual grouping used in prior months (Rent + Bill Paid: Bilt + Bilt Card Payment),
  // then create the confirmed reimbursement split (+ Splitwise push) into that group.
  for(const rent of valid.filter(c=>c._isRent)){
    const rentIns=inserted[valid.indexOf(rent)];
    if(!rentIns?.id)continue;
    const pay=valid.find(c=>c._isCCPayment&&c._ccPaymentPair&&c.date.slice(0,7)===rent.date.slice(0,7)&&Math.abs(Math.abs(c.amount_usd)-Math.abs(rent.amount_usd))<0.02);
    if(pay){
      const payIns=inserted[valid.indexOf(pay)];
      if(payIns?.id){const g=await linkToGroup(payIns,{id:rentIns.id,transaction_group_id:rentIns.transaction_group_id||null});rentIns.transaction_group_id=g}
    }
  }
  // Splits run last, from the queue. The steps above may have grouped a charge since.
  splitItems.forEach(it=>{const ins=inserted.find(x=>String(x.id)===it.id);if(ins)it.txn.transaction_group_id=ins.transaction_group_id||null});
  const ran=splitItems.length?await withSplitLock(()=>runQueuedSplits(splitItems,{onProgress:opts.onProgress})):[];
  const splitResults=ran||[];
  const splitCount=splitResults.filter(r=>!r.failed).length;
  const swResults=splitResults.filter(r=>r.pushed||r.failed);
  if(typeof checkUnfinishedSplits==="function")checkUnfinishedSplits();
  // Auto-link Astound internet charges to an existing Connectivity Reimbursement Fund in the same month.
  // Home internet moved from AT&T to Astound in Nov 2026. AT&T rows are the mobile bill.
  const internetCharges=valid.filter(c=>/astound/i.test((c.description||"")+" "+(c._rawDescription||""))&&c.category_id==="utilities"&&c.amount_usd>0&&c.service_start&&c.service_end);
  const connQS=internetCreditOwnerQS();
  for(const bill of internetCharges){
    const billIdx=valid.indexOf(bill);
    if(!inserted[billIdx])continue;
    try{
      const [billFresh,reimbMatches]=await Promise.all([
        sb(`transactions?id=eq.${inserted[billIdx].id}&select=id,transaction_group_id&limit=1`),
        sb(`transactions?description=ilike.*Connectivity+Reimbursement*&service_start=gte.${bill.service_start.slice(0,8)}01&service_start=lte.${bill.service_end}&amount_usd=lt.0&select=id,transaction_group_id,description,amount_usd&order=date.asc&limit=1${connQS}`)
      ]);
      if(billFresh.length&&reimbMatches.length){
        // Spread the credit over the bill's service period, as the payslip-side link does.
        const credit=reimbMatches[0];
        const sd=daysInclusive(bill.service_start,bill.service_end);
        await sb(`transactions?id=eq.${credit.id}`,{method:"PATCH",headers:{"Prefer":"return=minimal"},body:JSON.stringify({service_start:bill.service_start,service_end:bill.service_end,service_days:sd,daily_cost:Math.round(parseFloat(credit.amount_usd)/sd*10000)/10000})});
        await linkToGroup(billFresh[0],credit);
        console.log(`Astound: auto-linked to "${credit.description}" (${bill.service_start}–${bill.service_end})`);
      }
    }catch(e){console.error("Astound connectivity auto-link:",e)}
  }
  await commitElectedCashback(valid,inserted);
  // A newly imported purchase may be the parent of cashback that arrived first.
  if(valid.some(c=>c.amount_usd>0))setTimeout(()=>scanForReimbursementLinks().catch(e=>console.error("Post-import link scan:",e)),1500);
  const checklistCandidate=valid.find(c=>c._monthlyChecklistTask&&c._monthlyChecklistOwner);
  if(checklistCandidate&&typeof completeMonthlyChecklistFromImport==="function"){
    await completeMonthlyChecklistFromImport(checklistCandidate._monthlyChecklistTask,checklistCandidate._monthlyChecklistOwner);
  }
  return{
    count:valid.length+splitCount,
    imported:valid,
    inserted:inserted.slice(0,valid.length),
    skipped:candidates.filter(c=>c._status==="skipped").length,
    dupes:candidates.filter(c=>c._isDuplicate).length,
    batchId,
    swResults,
    swFails:swResults.filter(r=>!r.ok).map(r=>(r.description||"")+" \u2014 "+(r.error||"failed"))
  };
}


// ---- EMAIL IMPORT REVIEW ----

// How the proposed link was chosen, for the line under each description.
// It goes first because phones cut off the end of the line.
function emailLinkSourceLabel(c){
  if(c._linkManual)return "Picked by you ";
  if(hasExplicitLink(c)&&c._parsedData.proposed_link.id===c._linkToTransactionId)return "From your note ";
  if(c._linkConfidence==="low")return "Check this link ";
  return c._linkConfidence?c._linkConfidence[0].toUpperCase()+c._linkConfidence.slice(1)+" match ":"";
}

function renderEmailReviewTable(container,candidates){
  container.innerHTML="";
  const rerender=()=>renderEmailReviewTable(container,candidates);
  prefetchImportSubMatches(candidates,()=>deferReviewRerender(container,candidates,rerender));
  const pending=candidates.filter(c=>c._status==="pending").length;
  const approved=candidates.filter(c=>c._status==="approved").length;
  const venmo=candidates.filter(c=>c._source==="venmo").length;
  const unknown=candidates.filter(c=>c._source==="unknown").length;
  const dupes=candidates.filter(c=>c._isDuplicate).length;

  container.append(h("div",{style:{fontSize:"12px",color:"rgba(255,255,255,0.5)",marginBottom:"12px"}},
    `${candidates.length} total \u00b7 ${pending} pending \u00b7 ${approved} approved${venmo?" \u00b7 "+venmo+" venmo":""}${unknown?" \u00b7 "+unknown+" unknown":""}${dupes?" \u00b7 "+dupes+" duplicates":""}`));
  if(container._linkNote){
    container.append(h("div",{style:{fontSize:"11px",color:"rgba(129,178,154,0.9)",marginTop:"-6px",marginBottom:"10px"}},container._linkNote));
  }

  const bulkBar=h("div",{style:{display:"flex",gap:"8px",flexWrap:"wrap",marginBottom:"12px"}});
  bulkBar.append(h("button",{class:"pg-btn",style:"color:var(--g);border-color:rgba(129,178,154,0.3)",onClick:()=>{
    candidates.forEach(c=>{if(c._status==="pending")c._status="approved"});
    renderEmailReviewTable(container,candidates);
  }},"\u2713 Approve All"));

  let refreshing=false;
  const refreshBtn=h("button",{class:"pg-btn",style:"color:var(--b);border-color:rgba(74,111,165,0.35)",onClick:async()=>{
    if(refreshing)return;
    refreshing=true;refreshBtn.disabled=true;refreshBtn.textContent="Refreshing...";
    try{
      const n=await refreshEmailLinks(candidates);
      container._linkNote=n?`Relinked ${n} to the merchant named in the note.`:"Nothing to change. Named merchants were already linked.";
      renderEmailReviewTable(container,candidates);
    }catch(e){
      alert("Refresh failed: "+e.message);
      refreshBtn.disabled=false;refreshBtn.textContent="Refresh links";refreshing=false;
    }
  }},"Refresh links");
  bulkBar.append(refreshBtn);

  let saving=false;
  const saveBtn=h("button",{class:"pg-btn",style:"color:#fff;background:rgba(129,178,154,0.2);border-color:rgba(129,178,154,0.4);font-weight:600",onClick:async()=>{
    if(saving)return;
    const appr=candidates.filter(c=>c._status==="approved");
    if(!appr.length)return alert("No approved transactions to save.");
    saving=true;saveBtn.disabled=true;
    if(!await confirmRebalanceBackdating(candidates)){saving=false;saveBtn.disabled=false;return}
    saveBtn.textContent="Saving...";
    try{
      const summary=await commitEmailImports(candidates);
      renderEmailReviewTable(container,candidates);
      showUndo(`\u2713 Imported ${summary.count} transactions`,async()=>{
        await undoImportBatchTxns(summary.batchId);
        for(const pid of summary.pendingIds)await sb(`pending_imports?id=eq.${pid}`,{method:"PATCH",headers:{"Prefer":"return=representation"},body:JSON.stringify({status:"approved",committed_at:null})});
        state.txnCount-=summary.count;document.getElementById("dbStatus").textContent=`\u25CF ${state.txnCount.toLocaleString()} txns`;
      });
      const sumEl=h("div",{class:"preview",style:{marginTop:"12px"}});
      sumEl.innerHTML=`<div style="color:var(--g);font-weight:600;margin-bottom:6px">\u2713 Committed ${summary.count} transactions \u00b7 ${summary.skipped} skipped \u00b7 ${summary.dupes} duplicates</div>`;
      sumEl.append(h("button",{class:"pg-btn",style:"color:var(--b);border-color:rgba(74,111,165,0.3);margin-top:4px",onClick:()=>{
        viewImportedInLedger(summary.imported);
      }},"View in Ledger \u2192"));
      container.append(sumEl);
      saveBtn.textContent="Saved";
    }catch(e){
      console.error("commitEmailImports error:",e);
      alert("Error saving: "+e.message);
      saveBtn.disabled=false;saveBtn.textContent="Save Approved";
    }
  }},"Save Approved");
  bulkBar.append(saveBtn);

  const skippedItems=candidates.filter(c=>c._status==="skipped");
  if(skippedItems.length){
    const dismissBtn=h("button",{class:"pg-btn",style:"color:var(--r);border-color:rgba(224,122,95,0.3)",onClick:async()=>{
      if(dismissBtn.dataset.confirm!=="1"){dismissBtn.dataset.confirm="1";dismissBtn.textContent="Confirm Dismiss";setTimeout(()=>{dismissBtn.dataset.confirm="0";dismissBtn.textContent="\u2715 Dismiss Skipped ("+skippedItems.length+")"},3000);return}
      dismissBtn.textContent="Dismissing...";dismissBtn.disabled=true;
      try{
        for(const c of skippedItems)await sb(`pending_imports?id=eq.${c._id}`,{method:"PATCH",headers:{"Prefer":"return=representation"},body:JSON.stringify({status:"dismissed"})});
        const remaining=candidates.filter(c=>c._status!=="skipped");
        candidates.length=0;candidates.push(...remaining);
        renderEmailReviewTable(container,candidates);
      }catch(e){alert("Dismiss failed: "+e.message);dismissBtn.textContent="\u2715 Dismiss Skipped ("+skippedItems.length+")";dismissBtn.disabled=false}
    }},"\u2715 Dismiss Skipped ("+skippedItems.length+")");
    bulkBar.append(dismissBtn);
  }

  container.append(bulkBar);

  const wrap=h("div",{style:{overflowX:"auto"}});
  const tbl=h("table");
  const thead=h("thead");
  thead.innerHTML=`<tr><th style="width:36px"></th><th>Date</th><th class="hide-m">Source</th><th>Description</th><th class="r">Amount</th><th>Category</th><th class="hide-m" title="Subscription">\uD83D\uDD04</th><th class="hide-m">Payment</th><th class="hide-m">Tags</th></tr>`;
  tbl.append(thead);
  const tbody=h("tbody");

  const srcColors={venmo:"rgba(74,111,165,0.3)",rakuten:"rgba(129,178,154,0.3)",chase:"rgba(242,204,143,0.3)",unknown:"rgba(255,255,255,0.1)"};

  candidates.forEach((c,idx)=>{
    const tr=h("tr",{style:{borderLeft:c._status==="approved"?"3px solid var(--g)":c._isDuplicate?"3px solid var(--y)":"3px solid transparent",opacity:c._status==="skipped"?"0.4":"1"}});

    const statusIcon=c._status==="approved"?"\u2713":c._status==="skipped"?"\u2715":c._status==="committed"?"\u2713":"\u25CB";
    const statusColor=c._status==="approved"?"var(--g)":c._status==="skipped"?"var(--r)":c._status==="committed"?"var(--b)":"rgba(255,255,255,0.3)";
    tr.append(h("td",{style:{cursor:c._status==="committed"?"default":"pointer",textAlign:"center",fontSize:"14px",color:statusColor,userSelect:"none"},onClick:()=>{
      if(c._status==="committed")return;
      if(c._isDuplicate&&c._status==="skipped")c._status="pending";
      else if(c._status==="pending")c._status="approved";
      else if(c._status==="approved")c._status="skipped";
      else c._status="pending";
      renderEmailReviewTable(container,candidates);
    }},statusIcon));

    tr.append(h("td",{class:"m",style:{color:"rgba(255,255,255,0.55)",whiteSpace:"nowrap",cursor:"pointer"},onClick:()=>{if(c._status!=="committed")openEmailEditModal(candidates,idx,container)}},fmtD(c.date)));

    tr.append(h("td",{class:"hide-m"},[h("span",{style:{padding:"2px 6px",borderRadius:"4px",fontSize:"10px",fontWeight:"600",background:srcColors[c._source]||srcColors.unknown}},c._source||"unknown")]));

    const descTd=h("td",{style:{maxWidth:"220px",cursor:"pointer"},onClick:()=>{if(c._status!=="committed")openEmailEditModal(candidates,idx,container)}});
    const descMain=h("div",{style:{color:c._status==="skipped"?"rgba(255,255,255,0.35)":"rgba(255,255,255,0.85)",textDecoration:c._status==="skipped"?"line-through":"none",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}});
    descMain.textContent=(importIsCashbackElected(c)?"\uD83C\uDFC6 ":"")+c.description+(c._linkToTransactionId?" \uD83D\uDD17":"");
    const linkWeak=!!c._linkToTransactionId&&c._linkConfidence==="low";
    const descSub=h("div",{style:{fontSize:"10px",color:linkWeak?"var(--y)":c._linkToTransactionId?"rgba(74,111,165,0.85)":"rgba(255,255,255,0.25)",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}});
    if(c._linkToTransactionId&&c._linkDisplay){
      descSub.textContent=`${emailLinkSourceLabel(c)}\u2192 ${c._linkDisplay.description||"transaction"} ${fmtF(c._linkDisplay.amount_usd)}${c._linkDisplay.date?" \u00b7 "+fmtD(c._linkDisplay.date):""}`;
      if(c._linkReason)descSub.title=c._linkReason;
    }else if(c._parsedData?.type==="cashback_earned"&&!c._skipReason){
      descSub.textContent="No purchase yet \u00b7 you'll be asked to link it when the purchase is imported";
    }else{
      descSub.textContent=c._skipReason||c._emailSubject||"";
    }
    descTd.append(descMain,descSub);
    const ownNote=emailOwnerNote(c);
    if(ownNote)descTd.append(h("div",{style:{fontSize:"10px",color:"var(--y)",marginTop:"2px"}},ownNote));
    if((c._parseErrors||[]).length&&c._status!=="committed"){
      descTd.append(h("div",{style:{fontSize:"10px",color:"var(--y)",marginTop:"1px",whiteSpace:"normal"}},"\u26A0 "+c._parseErrors.join(" ")));
    }
    if(isMobile()&&importSubOn(c))descTd.append(h("div",{style:{fontSize:"10px",color:"var(--g)",marginTop:"1px"}},"\uD83D\uDD04 "+importSubLabel(c)));
    tr.append(descTd);

    tr.append(h("td",{class:"r m",style:{color:c.amount_usd<0?"var(--g)":"rgba(255,255,255,0.75)"}},fmtF(c.amount_usd)));

    const catTd=h("td");
    catTd.append(h("span",{style:{display:"inline-block",width:"6px",height:"6px",borderRadius:"50%",marginRight:"4px",background:c.ai_confidence==="high"?"var(--g)":c.ai_confidence==="medium"?"var(--y)":"var(--r)"}}));
    const catSel=h("select",{style:{background:"rgba(255,255,255,0.04)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:"5px",padding:"3px 6px",color:"#e8e8e4",fontSize:"11px",fontFamily:"var(--sans)",cursor:"pointer",outline:"none"},onChange:e=>{
      c.category_id=e.target.value;
      setDefaultPeriod(c);
      renderEmailReviewTable(container,candidates);
    }});
    CATS_LIST.forEach(cat=>{const o=h("option",{value:cat.id},cat.l);if(cat.id===c.category_id)o.selected=true;catSel.append(o)});
    catTd.append(catSel);
    tr.append(catTd);

    tr.append(h("td",{class:"hide-m"},importSubChip(c,rerender)||""));

    tr.append(h("td",{class:"hide-m",style:{color:"rgba(255,255,255,0.4)",fontSize:"11px"}},c.payment_type));

    const tagTd=h("td",{class:"hide-m"});
    tagTd.append(attachTagSuggestions(h("input",{type:"text",value:c.tag||"",style:{background:"rgba(255,255,255,0.04)",border:"1px solid rgba(255,255,255,0.06)",borderRadius:"5px",padding:"3px 6px",color:"#e8e8e4",fontSize:"11px",width:"70px",fontFamily:"var(--sans)",outline:"none"},onInput:e=>{c.tag=e.target.value}})));
    tr.append(tagTd);
    tbody.append(tr);
  });

  tbl.append(tbody);
  wrap.append(tbl);
  container.append(wrap);
}


function renderPayslipReviewTable(container,candidates,skippedPages){
  container.innerHTML="";
  const pending=candidates.filter(c=>c._status==="pending").length;
  const approved=candidates.filter(c=>c._status==="approved").length;
  const dupes=candidates.filter(c=>c._isDuplicate).length;
  const committed=candidates.filter(c=>c._status==="committed").length;

  container.append(h("div",{style:{fontSize:"12px",color:"rgba(255,255,255,0.5)",marginBottom:"12px"}},
    `${candidates.length} transactions \u00b7 ${pending} pending \u00b7 ${approved} approved \u00b7 ${dupes} duplicates${committed?" \u00b7 "+committed+" committed":""}`));

  const bulkBar=h("div",{style:{display:"flex",gap:"8px",flexWrap:"wrap",marginBottom:"12px"}});
  bulkBar.append(h("button",{class:"pg-btn",style:"color:var(--g);border-color:rgba(129,178,154,0.3)",onClick:()=>{
    candidates.forEach(c=>{if(c._status==="pending"&&!c._pageData?._needsReview)c._status="approved"});
    renderPayslipReviewTable(container,candidates,skippedPages);
  }},"\u2713 Approve All"));

  let saving=false;
  const saveBtn=h("button",{class:"pg-btn",style:"color:#fff;background:rgba(129,178,154,0.2);border-color:rgba(129,178,154,0.4);font-weight:600",onClick:async()=>{
    if(saving)return;
    const appr=candidates.filter(c=>c._status==="approved");
    if(!appr.length)return alert("No approved transactions to save.");
    saving=true;saveBtn.disabled=true;
    if(!await confirmRebalanceBackdating(candidates)){saving=false;saveBtn.disabled=false;return}
    saveBtn.textContent="Saving...";
    try{
      const summary=await commitPayslipImport(candidates);
      renderPayslipReviewTable(container,candidates,skippedPages);
      showUndo(`\u2713 Imported ${summary.count} transactions`,async()=>{
        await undoImportBatchTxns(summary.batchId);
        state.txnCount-=summary.count;document.getElementById("dbStatus").textContent=`\u25CF ${state.txnCount.toLocaleString()} txns`;
      });
      const sumEl=h("div",{class:"preview",style:{marginTop:"12px"}});
      sumEl.innerHTML=`<div style="color:var(--g);font-weight:600;margin-bottom:6px">\u2713 Imported ${summary.count} transactions \u00b7 ${summary.skipped} skipped \u00b7 ${summary.dupes} duplicates</div>`;
      sumEl.append(h("button",{class:"pg-btn",style:"color:var(--b);border-color:rgba(74,111,165,0.3);margin-top:4px",onClick:()=>{
        viewImportedInLedger(summary.imported);
      }},"View in Ledger \u2192"));
      container.append(sumEl);
      saveBtn.textContent="Saved";
    }catch(e){
      console.error("commitPayslipImport error:",e);
      alert("Error saving: "+e.message);
      saveBtn.disabled=false;saveBtn.textContent="Save Approved";
    }
  }},"Save Approved");
  bulkBar.append(saveBtn);
  container.append(bulkBar);

  // Group by _group
  const groups=[];const groupMap={};
  candidates.forEach(c=>{
    if(!groupMap[c._group]){groupMap[c._group]=[];groups.push(c._group)}
    groupMap[c._group].push(c);
  });

  const wrap=h("div",{style:{overflowX:"auto"}});
  const tbl=h("table");
  const thead=h("thead");
  thead.innerHTML=`<tr><th style="width:36px"></th><th>Description</th><th class="r">Amount</th><th>Category</th><th class="hide-m">Service Period</th><th class="hide-m">Payment</th></tr>`;
  tbl.append(thead);
  const tbody=h("tbody");

  groups.forEach(grp=>{
    const grpTxns=groupMap[grp];
    const pd=grpTxns[0]?._pageData;

    // Group header row
    const hdrTr=h("tr",{style:{background:"rgba(255,255,255,0.03)"}});
    const hdrTd=h("td",{style:{padding:"8px 10px",fontSize:"12px",fontWeight:"600",color:"rgba(255,255,255,0.6)",borderBottom:"1px solid rgba(255,255,255,0.06)"}});
    hdrTd.setAttribute("colspan","6");
    hdrTd.textContent="\u2500\u2500 "+grp+" ";
    if(pd&&!pd.isRSU&&!pd.isSkip){
      const gap=payslipNetGap(pd),off=Math.abs(gap)>0.02;
      const chk=h("span",{style:{fontSize:"10px",fontWeight:"400",color:off?"var(--r)":"rgba(255,255,255,0.3)"}},
        ` \u00b7 Net Pay: ${fmtF(pd.netPay)}`+(off?` \u26a0 (expected ${fmtF(pd.netPay+gap)}; not included in Approve All)`:" \u2713"));
      hdrTd.append(chk);
    }
    if(pd?._aiParsed)hdrTd.append(h("span",{style:{fontSize:"10px",fontWeight:"600",color:"var(--y)",marginLeft:"6px"}},"AI-parsed"));
    hdrTr.append(hdrTd);
    tbody.append(hdrTr);

    // Transaction rows
    grpTxns.forEach(c=>{
      const idx=candidates.indexOf(c);
      const tr=h("tr",{style:{borderLeft:c._status==="approved"?"3px solid var(--g)":c._isDuplicate?"3px solid var(--y)":"3px solid transparent",opacity:c._status==="skipped"?"0.4":"1"}});

      const statusIcon=c._status==="approved"?"\u2713":c._status==="skipped"?"\u2715":c._status==="committed"?"\u2713":"\u25CB";
      const statusColor=c._status==="approved"?"var(--g)":c._status==="skipped"?"var(--r)":c._status==="committed"?"var(--b)":"rgba(255,255,255,0.3)";
      tr.append(h("td",{style:{cursor:c._status==="committed"?"default":"pointer",textAlign:"center",fontSize:"14px",color:statusColor,userSelect:"none"},onClick:()=>{
        if(c._status==="committed")return;
        if(c._isDuplicate&&c._status==="skipped")c._status="pending";
        else if(c._status==="pending")c._status="approved";
        else if(c._status==="approved")c._status="skipped";
        else c._status="pending";
        renderPayslipReviewTable(container,candidates,skippedPages);
      }},statusIcon));

      const descTd=h("td",{style:{maxWidth:"220px",cursor:"pointer"},onClick:()=>{if(c._status!=="committed")openPayslipEditModal(candidates,idx,container,skippedPages)}});
      const descMain=h("div",{style:{color:c._status==="skipped"?"rgba(255,255,255,0.35)":"rgba(255,255,255,0.85)",textDecoration:c._status==="skipped"?"line-through":"none",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}});
      descMain.textContent=(importIsCashbackElected(c)?"\uD83C\uDFC6 ":"")+c.description;
      const descSub=h("div",{style:{fontSize:"10px",color:"rgba(255,255,255,0.25)",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}});
      descSub.textContent=c._skipReason||"";
      descTd.append(descMain,descSub);
      tr.append(descTd);

      tr.append(h("td",{class:"r m",style:{color:c.amount_usd<0?"var(--g)":"rgba(255,255,255,0.75)"}},fmtF(c.amount_usd)));

      const catTd=h("td");
      const catSel=h("select",{style:{background:"rgba(255,255,255,0.04)",border:"1px solid rgba(255,255,255,0.08)",borderRadius:"5px",padding:"3px 6px",color:"#e8e8e4",fontSize:"11px",fontFamily:"var(--sans)",cursor:"pointer",outline:"none"},onChange:e=>{
        c.category_id=e.target.value;
        setDefaultPeriod(c,c.date||c.service_start);
        renderPayslipReviewTable(container,candidates,skippedPages);
      }});
      CATS_LIST.forEach(cat=>{const o=h("option",{value:cat.id},cat.l);if(cat.id===c.category_id)o.selected=true;catSel.append(o)});
      catTd.append(catSel);
      tr.append(catTd);

      tr.append(h("td",{class:"m hide-m",style:{color:"rgba(255,255,255,0.4)",whiteSpace:"nowrap",fontSize:"11px"}},
        c.service_start===c.service_end?fmtD(c.service_start):`${fmtD(c.service_start)}\u2013${fmtD(c.service_end)}`));

      tr.append(h("td",{class:"hide-m",style:{color:"rgba(255,255,255,0.4)",fontSize:"11px"}},c.payment_type));

      tbody.append(tr);
    });
  });

  // Skipped periods
  if(skippedPages&&skippedPages.length){
    skippedPages.forEach(p=>{
      const tr=h("tr",{style:{opacity:"0.35"}});
      const td=h("td",{style:{padding:"6px 10px",fontSize:"11px",fontStyle:"italic",color:"rgba(255,255,255,0.3)"}});
      td.setAttribute("colspan","6");
      td.textContent=`\u26a0 ${fmtD(p.payPeriodBegin)} \u2013 ${fmtD(p.payPeriodEnd)}: Skipped (YTD-only stub, $0 current pay)`;
      tr.append(td);
      tbody.append(tr);
    });
  }

  tbl.append(tbody);
  wrap.append(tbl);
  container.append(wrap);
}

function openEmailEditModal(candidates,idx,reviewContainer){
  const c=candidates[idx];
  let seManual=false;
  const bg=h("div",{class:"modal-bg",onClick:e=>{if(e.target===bg)bg.remove()}});
  const modal=h("div",{class:"modal"});

  const hdr=h("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:"20px"}});
  const hdrLeft=h("div");
  hdrLeft.append(h("h3",{style:{margin:"0"}},"Edit Email Import"));
  hdrLeft.append(h("div",{style:{fontSize:"10px",color:"rgba(255,255,255,0.25)",marginTop:"4px"}},c._emailSubject||""));
  const closeBtn2=h("span",{style:{cursor:"pointer",fontSize:"18px",color:"rgba(255,255,255,0.3)",lineHeight:"1"},onClick:()=>bg.remove()},"\u2715");
  hdr.append(hdrLeft,closeBtn2);
  modal.append(hdr);

  function mRow(...ch){const d=h("div",{style:{display:"grid",gridTemplateColumns:ch.length===3?"1fr 1fr 1fr":ch.length===2?"1fr 1fr":"1fr",gap:"12px",marginBottom:"14px"}});ch.forEach(x=>d.append(x));return d}
  function mField(lbl,inp){const d=h("div");d.append(h("label",{class:"lbl"},lbl));d.append(inp);return d}

  const mDate=h("input",{class:"inp",type:"date",value:c.date,onInput:emUpdatePreview});
  const mDesc=h("input",{class:"inp",type:"text",value:c.description});

  const mAmt=h("input",{class:"inp",type:"number",step:"0.01",value:c.amount_usd,onInput:emUpdatePreview});

  const mCat=h("select",{class:"inp",onChange:()=>{
    if(!seManual){mSs.value=getDefStart(mCat.value,c.date,...svcArgs())||mSs.value;mSe.value=getDefEnd(mCat.value,mSs.value,...svcArgs())||mSs.value;emUpdateHint()}
    emUpdatePreview();
  }});
  CATS_LIST.forEach(cat=>{const o=h("option",{value:cat.id},cat.l);if(cat.id===c.category_id)o.selected=true;mCat.append(o)});

  const mSs=h("input",{class:"inp",type:"date",value:c.service_start,onInput:()=>{
    if(!seManual){mSe.value=getDefEnd(mCat.value,mSs.value,...svcArgs())||mSs.value}
    emUpdatePreview();
  }});
  const mSe=h("input",{class:"inp",type:"date",value:c.service_end,onInput:()=>{
    seManual=true;mSe.style.borderColor="rgba(242,204,143,0.3)";syncServiceStartToEnd(mSs,mSe);emUpdatePreview();
  }});
  const emHintSpan=h("span",{style:{color:"rgba(129,178,154,0.6)",textTransform:"none",letterSpacing:"0",fontWeight:"400",fontSize:"10px"}});
  function emUpdateHint(){emHintSpan.textContent=seManual?"":autoPeriodLabel(mCat.value,mSs.value,...svcArgs())}
  function svcArgs(){return[[c._rawDescription,mDesc.value].filter(Boolean).join(" | "),rowPeriodCtx(c)]}
  emUpdateHint();
  const emSeLbl=h("label",{class:"lbl"});emSeLbl.append("Service End ");emSeLbl.append(emHintSpan);
  const emSeField=h("div");emSeField.append(emSeLbl);emSeField.append(mSe);

  const mPt=h("select",{class:"inp"});
  fillPtSelect(mPt,{selected:c.payment_type,keep:["Transfer"]});
  acctLabelsReady().then(()=>fillPtSelect(mPt,{selected:c.payment_type,keep:["Transfer"]}));
  const mTag=attachTagSuggestions(h("input",{class:"inp",type:"text",value:c.tag||"",placeholder:"e.g. japan, honeymoon"}));

  const emPreviewEl=h("div",{class:"preview hidden"});
  function emUpdatePreview(){
    const a=parseFloat(mAmt.value);if(isNaN(a)||!mSs.value||!mSe.value){emPreviewEl.classList.add("hidden");return}
    if(mSe.value<mSs.value){emPreviewEl.classList.add("hidden");return}
    const days=daysInclusive(mSs.value,mSe.value);
    const daily=a/days;
    emPreviewEl.classList.remove("hidden");
    emPreviewEl.innerHTML=`<div style="font-size:10px;color:rgba(255,255,255,0.35);text-transform:uppercase;letter-spacing:0.05em;margin-bottom:8px">Accrual Preview</div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px">
      <div><div style="font-size:10px;color:rgba(255,255,255,0.25)">USD Amount</div><div style="font-size:18px;font-weight:700;color:#fff;font-family:var(--mono)">${fmtF(a)}</div></div>
      <div><div style="font-size:10px;color:rgba(255,255,255,0.25)">Service Days</div><div style="font-size:18px;font-weight:700;color:var(--b);font-family:var(--mono)">${days}</div></div>
      <div><div style="font-size:10px;color:rgba(255,255,255,0.25)">Daily Cost</div><div style="font-size:18px;font-weight:700;color:var(--g);font-family:var(--mono)">${fmtF(daily)}/d</div></div>
    </div>`;
  }
  emUpdatePreview();

  // Email reference section
  const refSection=h("div",{style:{background:"rgba(255,255,255,0.02)",border:"1px solid rgba(255,255,255,0.06)",borderRadius:"8px",padding:"10px 14px",marginBottom:"14px",fontSize:"11px",color:"rgba(255,255,255,0.35)"}});
  const refLines=[];
  if(c._emailSubject)refLines.push("Email: "+c._emailSubject);
  refLines.push("Source: "+(c._source||"unknown"));
  if(c._source==="venmo"&&c._parsedData){
    if(c._parsedData.counterparty)refLines.push("Counterparty: "+c._parsedData.counterparty);
    if(c._parsedData.note)refLines.push("Note: "+c._parsedData.note);
  }else if(c._source==="unknown"&&c._emailBodyText){
    refLines.push("Body: "+c._emailBodyText.slice(0,200));
  }
  if(c._parsedData.forwarding_note){
    refLines.push("Forwarding note: "+c._parsedData.forwarding_note);
  }
  refSection.innerHTML=refLines.map(l=>`<div style="margin-bottom:2px">${l.replace(/</g,"&lt;")}</div>`).join("");

  // Link-to-transaction section (shows the parent purchase a Rakuten cashback will
  // attach to, and lets the reviewer change or remove it before approving).
  const linkSection=h("div",{style:{marginTop:"4px",marginBottom:"14px"}});
  const linkBody=h("div");
  function emRenderLink(){
    linkBody.innerHTML="";
    if(c._linkToTransactionId){
      const info=c._linkDisplay||{};
      const row=h("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"8px 10px",background:"rgba(74,111,165,0.12)",borderRadius:"6px"}});
      const left=h("div");
      const _cf=c._linkConfidence;
      const _cfBadge=_cf?`<span style="font-size:9px;background:${_cf==="high"?"rgba(129,178,154,0.22)":"rgba(242,204,143,0.2)"};color:${_cf==="high"?"var(--g)":"#F2CC8F"};padding:1px 5px;border-radius:3px;margin-left:6px">${hasExplicitLink(c)&&c._parsedData.proposed_link.id===c._linkToTransactionId?"from your note":"suggested \u00b7 "+_cf}</span>`:"";
      left.innerHTML=`<div style="color:rgba(255,255,255,0.75);font-size:12px">\uD83D\uDD17 ${(info.description||"Transaction #"+c._linkToTransactionId).replace(/</g,"&lt;")}${_cfBadge}</div><div style="color:rgba(255,255,255,0.4);font-size:10px">${info.date?fmtD(info.date):""}${info.category_id?" \u00b7 "+info.category_id:""}${info.payment_type?" \u00b7 "+info.payment_type:""}</div>`;
      row.append(left);
      const right=h("div",{style:{display:"flex",alignItems:"center",gap:"8px"}});
      if(info.amount_usd!=null)right.append(h("span",{style:{fontFamily:"var(--mono)",color:"rgba(255,255,255,0.6)",whiteSpace:"nowrap"}},fmtF(info.amount_usd)));
      right.append(h("button",{class:"pg-btn",style:{fontSize:"9px",color:"rgba(224,122,95,0.8)",padding:"2px 6px"},onClick:()=>{
        delete c._linkToTransactionId;delete c._linkToGroupId;delete c._linkDisplay;delete c._linkManual;c._linkCleared=true;emRenderLink();
      }},"Unlink"));
      row.append(right);
      linkBody.append(row);
      if(c._linkReason&&!c._linkManual)linkBody.append(h("div",{style:{fontSize:"10px",color:_cf==="low"?"var(--y)":"rgba(255,255,255,0.35)",marginTop:"4px"}},"Why: "+c._linkReason));
      const changeBtn=h("button",{class:"pg-btn",style:{fontSize:"10px",color:"var(--b)",marginTop:"6px"},onClick:()=>{changeBtn.style.display="none";emBuildLinkSearch(linkBody)}},"\u2026 Change Link");
      linkBody.append(changeBtn);
    }else{
      const toggle=h("button",{class:"pg-btn",style:{fontSize:"10px",color:"var(--b)"},onClick:()=>{toggle.style.display="none";emBuildLinkSearch(linkBody)}},"\uD83D\uDD17 Link to Transaction");
      linkBody.append(toggle);
    }
  }
  function emBuildLinkSearch(parent){
    const wrap=h("div",{style:{marginTop:"6px"}});
    const lsRow=h("div",{style:{display:"flex",gap:"6px",marginBottom:"8px"}});
    const lsInput=h("input",{class:"inp",type:"text",placeholder:"Search description...",value:cleanRakutenStore(c.description||""),style:{flex:"1",fontSize:"11px",padding:"5px 8px"}});
    const lsBtn=h("button",{class:"pg-btn",style:{fontSize:"10px",padding:"5px 10px"}},"Search");
    lsRow.append(lsInput,lsBtn);wrap.append(lsRow);
    const results=h("div",{style:{maxHeight:"250px",overflowY:"auto"}});wrap.append(results);
    async function doSearch(){
      const q=lsInput.value.trim();if(!q){results.innerHTML="<div style='color:rgba(255,255,255,0.3);padding:8px'>Type a description to search</div>";return}
      lsBtn.textContent="...";lsBtn.disabled=true;
      try{
        const rows=await sb(`transactions?description=ilike.*${encodeURIComponent(q)}*&order=date.desc&limit=20&select=id,date,description,amount_usd,category_id,payment_type,transaction_group_id`+ownerQS());
        results.innerHTML="";
        if(!rows.length){results.innerHTML="<div style='color:rgba(255,255,255,0.3);padding:8px'>No transactions found</div>";return}
        rows.forEach(r=>{
          const row=h("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"6px 8px",cursor:"pointer",borderBottom:"1px solid rgba(255,255,255,0.04)",borderRadius:"4px"},onClick:()=>{
            c._linkToTransactionId=r.id;c._linkToGroupId=r.transaction_group_id||null;delete c._linkCleared;c._linkManual=true;
            c._linkDisplay={description:r.description,date:r.date,amount_usd:r.amount_usd,category_id:r.category_id,payment_type:r.payment_type};
            c._linkConfidence=null;c._linkReason="";
            wrap.remove();emRenderLink();
          }});
          row.innerHTML=`<div><div style="color:rgba(255,255,255,0.7)">${(r.description||"").replace(/</g,"&lt;")}</div><div style="color:rgba(255,255,255,0.35);font-size:10px">${fmtD(r.date)} \u00b7 ${r.category_id||""} \u00b7 ${r.payment_type||""}</div></div><div style="font-family:var(--mono);color:rgba(255,255,255,0.6);white-space:nowrap;margin-left:8px">${fmtF(r.amount_usd)}</div>`;
          results.append(row);
        });
      }catch(e){results.innerHTML=`<div style='color:var(--r);padding:8px'>Error: ${e.message}</div>`}
      finally{lsBtn.textContent="Search";lsBtn.disabled=false}
    }
    lsBtn.addEventListener("click",doSearch);
    lsInput.addEventListener("keydown",e=>{if(e.key==="Enter")doSearch()});
    parent.append(wrap);lsInput.focus();doSearch();
  }
  emRenderLink();
  linkSection.append(linkBody);

  const btnRow=h("div",{style:{display:"grid",gridTemplateColumns:"1fr auto auto",gap:"8px",marginTop:"4px"}});
  btnRow.append(h("button",{class:"btn",style:{background:"rgba(129,178,154,0.2)",color:"var(--g)"},onClick:()=>{
    c.date=mDate.value;c.description=mDesc.value;c.amount_usd=parseFloat(mAmt.value);
    c.original_amount=c.amount_usd;c.category_id=mCat.value;
    c.service_start=mSs.value;c.service_end=mSe.value;
    c.payment_type=mPt.value;c.tag=mTag.value;
    c._isCashback=emCbField.read();
    const subChoice=emSubField.read();
    if(subChoice!==undefined)c._subChoice=subChoice;
    c.service_days=daysInclusive(c.service_start,c.service_end);
    c.daily_cost=Math.round(c.amount_usd/c.service_days*1e6)/1e6;
    c._status="approved";
    bg.remove();
    renderEmailReviewTable(reviewContainer,candidates);
  }},"Save & Approve"));
  btnRow.append(h("button",{class:"btn",style:{background:"rgba(224,122,95,0.15)",color:"var(--r)",width:"auto",padding:"12px 20px"},onClick:()=>{
    c._status="skipped";bg.remove();renderEmailReviewTable(reviewContainer,candidates);
  }},"Skip"));
  btnRow.append(h("button",{class:"btn",style:{background:"rgba(255,255,255,0.04)",color:"rgba(255,255,255,0.4)",width:"auto",padding:"12px 20px"},onClick:()=>bg.remove()},"Cancel"));

  modal.append(mRow(mField("Date",mDate),mField("Description",mDesc)));
  modal.append(mRow(mField("Category",mCat),mField("Amount (USD)",mAmt)));
  modal.append(mRow(mField("Service Start",mSs),emSeField));
  const emCbField=importCashbackField(c,mAmt);
  modal.append(mRow(mField("Payment Account",mPt),mField("Tags",mTag),emCbField));
  const emSubField=importSubField(c,mAmt,mCat,null);
  modal.append(emSubField.el);
  modal.append(emPreviewEl);
  modal.append(refSection);
  modal.append(linkSection);
  modal.append(btnRow);
  bg.append(modal);
  document.body.append(bg);
}


function openPayslipEditModal(candidates,idx,reviewContainer,skippedPages){
  const c=candidates[idx];
  let seManual=false;
  const bg=h("div",{class:"modal-bg",onClick:e=>{if(e.target===bg)bg.remove()}});
  const modal=h("div",{class:"modal"});

  const hdr=h("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"flex-start",marginBottom:"20px"}});
  const hdrLeft=h("div");
  hdrLeft.append(h("h3",{style:{margin:"0"}},"Edit Payslip Transaction"));
  hdrLeft.append(h("div",{style:{fontSize:"10px",color:"rgba(255,255,255,0.25)",marginTop:"4px"}},c._group||""));
  const closeBtn3=h("span",{style:{cursor:"pointer",fontSize:"18px",color:"rgba(255,255,255,0.3)",lineHeight:"1"},onClick:()=>bg.remove()},"\u2715");
  hdr.append(hdrLeft,closeBtn3);
  modal.append(hdr);

  function mRow(...ch){const d=h("div",{style:{display:"grid",gridTemplateColumns:ch.length===3?"1fr 1fr 1fr":ch.length===2?"1fr 1fr":"1fr",gap:"12px",marginBottom:"14px"}});ch.forEach(x=>d.append(x));return d}
  function mField(lbl,inp){const d=h("div");d.append(h("label",{class:"lbl"},lbl));d.append(inp);return d}

  const mDate=h("input",{class:"inp",type:"date",value:c.date,onInput:psUpdatePreview});
  const mDesc=h("input",{class:"inp",type:"text",value:c.description});
  const mAmt=h("input",{class:"inp",type:"number",step:"0.01",value:c.amount_usd,onInput:psUpdatePreview});

  const mCat=h("select",{class:"inp",onChange:()=>{
    if(!seManual){mSs.value=getDefStart(mCat.value,c.date||c.service_start,...svcArgs())||mSs.value;mSe.value=getDefEnd(mCat.value,mSs.value,...svcArgs())||mSs.value;psUpdateHint()}
    psUpdatePreview();
  }});
  CATS_LIST.forEach(cat=>{const o=h("option",{value:cat.id},cat.l);if(cat.id===c.category_id)o.selected=true;mCat.append(o)});

  const mSs=h("input",{class:"inp",type:"date",value:c.service_start,onInput:()=>{
    if(!seManual){mSe.value=getDefEnd(mCat.value,mSs.value,...svcArgs())||mSs.value}
    psUpdatePreview();
  }});
  const mSe=h("input",{class:"inp",type:"date",value:c.service_end,onInput:()=>{
    seManual=true;mSe.style.borderColor="rgba(242,204,143,0.3)";syncServiceStartToEnd(mSs,mSe);psUpdatePreview();
  }});
  const psHintSpan=h("span",{style:{color:"rgba(129,178,154,0.6)",textTransform:"none",letterSpacing:"0",fontWeight:"400",fontSize:"10px"}});
  function psUpdateHint(){psHintSpan.textContent=seManual?"":autoPeriodLabel(mCat.value,mSs.value,...svcArgs())}
  function svcArgs(){return[[c._rawDescription,mDesc.value].filter(Boolean).join(" | "),rowPeriodCtx(c)]}
  psUpdateHint();
  const psSeLbl=h("label",{class:"lbl"});psSeLbl.append("Service End ");psSeLbl.append(psHintSpan);
  const psSeField=h("div");psSeField.append(psSeLbl);psSeField.append(mSe);

  const mPt=h("select",{class:"inp"});
  fillPtSelect(mPt,{selected:c.payment_type,keep:["Transfer"]});
  acctLabelsReady().then(()=>fillPtSelect(mPt,{selected:c.payment_type,keep:["Transfer"]}));
  const mTag=attachTagSuggestions(h("input",{class:"inp",type:"text",value:c.tag||"",placeholder:"e.g. japan, honeymoon"}));

  const psPreviewEl=h("div",{class:"preview hidden"});
  function psUpdatePreview(){
    const a=parseFloat(mAmt.value);if(isNaN(a)||!mSs.value||!mSe.value){psPreviewEl.classList.add("hidden");return}
    if(mSe.value<mSs.value){psPreviewEl.classList.add("hidden");return}
    const days=daysInclusive(mSs.value,mSe.value);
    const daily=a/days;
    psPreviewEl.classList.remove("hidden");
    psPreviewEl.innerHTML=`<div style="font-size:10px;color:rgba(255,255,255,0.35);text-transform:uppercase;letter-spacing:0.05em;margin-bottom:8px">Accrual Preview</div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px">
      <div><div style="font-size:10px;color:rgba(255,255,255,0.25)">USD Amount</div><div style="font-size:18px;font-weight:700;color:#fff;font-family:var(--mono)">${fmtF(a)}</div></div>
      <div><div style="font-size:10px;color:rgba(255,255,255,0.25)">Service Days</div><div style="font-size:18px;font-weight:700;color:var(--b);font-family:var(--mono)">${days}</div></div>
      <div><div style="font-size:10px;color:rgba(255,255,255,0.25)">Daily Cost</div><div style="font-size:18px;font-weight:700;color:var(--g);font-family:var(--mono)">${fmtF(daily)}/d</div></div>
    </div>`;
  }
  psUpdatePreview();

  // Payslip page data reference
  const pd=c._pageData;
  const refSection=h("div",{style:{background:"rgba(255,255,255,0.02)",border:"1px solid rgba(255,255,255,0.06)",borderRadius:"8px",padding:"10px 14px",marginBottom:"14px",fontSize:"11px",color:"rgba(255,255,255,0.35)"}});
  const refLines=[];
  if(pd){
    refLines.push(`Period: ${fmtD(pd.payPeriodBegin)} \u2013 ${fmtD(pd.payPeriodEnd)}`);
    refLines.push(`Earnings: ${fmtF(pd.earningsTotal)} \u00b7 Taxes: ${fmtF(pd.employeeTaxTotal)}`);
    refLines.push(`Pre-Tax: ${fmtF(pd.preTaxTotal)} \u00b7 Post-Tax: ${fmtF(pd.postTaxTotal)}`);
    if(pd.gtl)refLines.push(`GTL: ${fmtF(pd.gtl)}`);
    if(pd.deferral401k)refLines.push(`401(k) Deferral: ${fmtF(pd.deferral401k)}`);
    if(pd.isRSU)refLines.push("Type: RSU Vesting");
    refLines.push(`Net Pay: ${fmtF(pd.netPay)} \u00b7 Gross Pay: ${fmtF(pd.grossPay)}`);
  }
  refSection.innerHTML=refLines.map(l=>`<div style="margin-bottom:2px">${l}</div>`).join("");

  const btnRow=h("div",{style:{display:"grid",gridTemplateColumns:"1fr auto auto",gap:"8px",marginTop:"4px"}});
  btnRow.append(h("button",{class:"btn",style:{background:"rgba(129,178,154,0.2)",color:"var(--g)"},onClick:()=>{
    c.date=mDate.value;c.description=mDesc.value;c.amount_usd=parseFloat(mAmt.value);
    c.original_amount=c.amount_usd;c.category_id=mCat.value;
    c.service_start=mSs.value;c.service_end=mSe.value;
    c.payment_type=mPt.value;c.tag=mTag.value;
    c._isCashback=psCbField.read();
    c.service_days=daysInclusive(c.service_start,c.service_end);
    c.daily_cost=Math.round(c.amount_usd/c.service_days*1e6)/1e6;
    c._status="approved";
    bg.remove();
    renderPayslipReviewTable(reviewContainer,candidates,skippedPages);
  }},"Save & Approve"));
  btnRow.append(h("button",{class:"btn",style:{background:"rgba(224,122,95,0.15)",color:"var(--r)",width:"auto",padding:"12px 20px"},onClick:()=>{
    c._status="skipped";bg.remove();renderPayslipReviewTable(reviewContainer,candidates,skippedPages);
  }},"Skip"));
  btnRow.append(h("button",{class:"btn",style:{background:"rgba(255,255,255,0.04)",color:"rgba(255,255,255,0.4)",width:"auto",padding:"12px 20px"},onClick:()=>bg.remove()},"Cancel"));

  modal.append(mRow(mField("Date",mDate),mField("Description",mDesc)));
  modal.append(mRow(mField("Category",mCat),mField("Amount (USD)",mAmt)));
  modal.append(mRow(mField("Service Start",mSs),psSeField));
  const psCbField=importCashbackField(c,mAmt);
  modal.append(mRow(mField("Payment Account",mPt),mField("Tags",mTag),psCbField));
  modal.append(psPreviewEl);
  modal.append(refSection);
  modal.append(btnRow);
  bg.append(modal);
  document.body.append(bg);
}

async function commitEmailImports(candidates){
  const approved=candidates.filter(c=>c._status==="approved");
  if(!approved.length)throw new Error("No approved transactions to save.");
  const valid=approved.filter(c=>c.date&&c.service_start&&c.service_end);
  if(valid.length<approved.length)console.warn(`commitEmailImports: dropped ${approved.length-valid.length} rows with missing dates`);
  if(!valid.length)throw new Error("All approved transactions have invalid dates.");
  valid.forEach(normalizeCandidateServicePeriod);
  const batchId="email-"+new Date().toISOString().slice(0,16);
  const rows=valid.map(c=>({
    date:c.date,service_start:c.service_start,service_end:c.service_end,
    description:c.description,category_id:c.category_id,
    original_amount:c.original_amount||c.amount_usd,currency:c.currency||"USD",fx_rate:c.fx_rate||1,
    amount_usd:Math.round(c.amount_usd*100)/100,
    payment_type:c.payment_type,tags:parseTags((c.tag||"").toLowerCase()),
    daily_cost:c.daily_cost,service_days:c.service_days,credit:c.credit||"",
    import_batch:batchId,...importSubFields(c),owner:c._owner||undefined
  }));
  await ensureTagsExist(rows.flatMap(r=>r.tags));
  const created=await sb("transactions",{method:"POST",headers:{"Prefer":"return=representation"},body:JSON.stringify(rows)});
  const now=new Date().toISOString();
  for(const c of valid){
    const wasEdited=!!(c.category_id!==c.ai_category||c.description!==c.ai_description);
    await sb(`pending_imports?id=eq.${c._id}`,{method:"PATCH",headers:{"Prefer":"return=representation"},body:JSON.stringify({status:"committed",committed_at:now,final_category_id:c.category_id,final_description:c.description,was_edited:wasEdited})});
  }
  // Apply pre-set links for non-Rakuten rows (Rakuten links + cashback records are
  // handled below by linkRakutenCashback so the category/service-date inheritance runs).
  for(let i=0;i<valid.length;i++){
    const c=valid[i];
    if(c._parsedData?.type==="cashback_earned")continue;
    if(!c._linkToTransactionId)continue;
    const ins=created[i];if(!ins?.id)continue;
    const targetGroup=c._linkToGroupId||Math.min(ins.id,c._linkToTransactionId);
    await sb(`transactions?id=eq.${ins.id}`,{method:"PATCH",headers:{"Prefer":"return=minimal"},body:JSON.stringify({transaction_group_id:targetGroup})});
    if(!c._linkToGroupId)await sb(`transactions?id=eq.${c._linkToTransactionId}`,{method:"PATCH",headers:{"Prefer":"return=minimal"},body:JSON.stringify({transaction_group_id:targetGroup})});
  }
  state.txnCount+=rows.length;
  document.getElementById("dbStatus").textContent=`\u25CF ${state.txnCount.toLocaleString()} txns`;
  valid.forEach(c=>c._status="committed");
  const banner=document.getElementById("emailImportBanner");
  if(banner)banner.remove();
  state.pendingEmails=0;
  // Trigger reimbursement auto-linking for newly committed Venmo reimbursements
  const newReimb=valid.filter(c=>c.amount_usd<0&&c.payment_type==="Venmo");
  if(newReimb.length)setTimeout(()=>scanForReimbursementLinks().catch(e=>console.error("Post-commit link scan:",e)),1000);
  // Auto-link Rakuten cashback to parent purchases and create cashback_redemptions
  const rakutenCB=valid.filter(c=>c._parsedData?.type==="cashback_earned");
  if(rakutenCB.length&&created?.length)setTimeout(()=>linkRakutenCashback(rakutenCB,valid,created).catch(e=>console.error("Rakuten cashback link:",e)),1000);
  await commitElectedCashback(valid,created);
  return{
    count:valid.length,
    imported:valid,
    skipped:candidates.filter(c=>c._status==="skipped").length,
    dupes:candidates.filter(c=>c._isDuplicate).length,
    batchId,
    pendingIds:valid.map(c=>c._id)
  };
}


async function commitPayslipImport(candidates){
  const approved=candidates.filter(c=>c._status==="approved");
  if(!approved.length)throw new Error("No approved transactions to save.");
  const valid=approved.filter(c=>c.date&&c.service_start&&c.service_end);
  if(valid.length<approved.length)console.warn(`commitPayslipImport: dropped ${approved.length-valid.length} rows with missing dates`);
  if(!valid.length)throw new Error("All approved transactions have invalid dates.");
  valid.forEach(normalizeCandidateServicePeriod);
  const batchId="payslip-"+new Date().toISOString().slice(0,16);
  const rows=valid.map(c=>({
    date:c.date,service_start:c.service_start,service_end:c.service_end,
    description:c.description,category_id:c.category_id,
    original_amount:c.amount_usd,currency:"USD",fx_rate:1,
    amount_usd:Math.round(c.amount_usd*100)/100,
    payment_type:c.payment_type,tags:parseTags((c.tag||"").toLowerCase()),
    daily_cost:c.daily_cost,service_days:c.service_days,credit:c.credit||"",
    import_batch:batchId
  }));
  await ensureTagsExist(rows.flatMap(r=>r.tags));
  const created=await sb("transactions",{method:"POST",headers:{"Prefer":"return=representation"},body:JSON.stringify(rows)});
  // Auto-link payslip groups by _group
  const groupMap={};
  valid.forEach((c,i)=>{if(c._group&&created[i]){if(!groupMap[c._group])groupMap[c._group]=[];groupMap[c._group].push(created[i].id)}});
  for(const ids of Object.values(groupMap)){
    if(ids.length<2)continue;
    const gid=Math.min(...ids);
    await sb(`transactions?id=in.(${ids.join(",")})`,{method:"PATCH",headers:{"Prefer":"return=representation"},body:JSON.stringify({transaction_group_id:gid})});
  }
  state.txnCount+=rows.length;
  document.getElementById("dbStatus").textContent=`\u25CF ${state.txnCount.toLocaleString()} txns`;
  await commitElectedCashback(valid,created);
  valid.forEach(c=>c._status="committed");
  // Auto-link Connectivity Reimbursement Fund to the Astound internet charge in the same calendar month.
  const connIndices=valid.map((c,i)=>c._source==="connectivity_reimb"?i:-1).filter(i=>i>=0);
  const connQS=internetCreditOwnerQS();
  for(const ci of connIndices){
    if(!created[ci])continue;
    const ss=valid[ci].service_start;
    const monthStart=ss.slice(0,8)+"01";
    const lastDay=new Date(new Date(monthStart+"T12:00:00Z").setMonth(new Date(monthStart+"T12:00:00Z").getMonth()+1,0));
    const monthEnd=lastDay.toISOString().slice(0,10);
    try{
      const [internetMatches,connFresh]=await Promise.all([
        sb(`transactions?or=(description.ilike.*Astound*,bank_description.ilike.*Astound*)&service_start=eq.${monthStart}&service_end=eq.${monthEnd}&category_id=eq.utilities&amount_usd=gt.0&select=id,transaction_group_id,description&limit=1${connQS}`),
        sb(`transactions?id=eq.${created[ci].id}&select=id,transaction_group_id&limit=1`)
      ]);
      if(internetMatches.length&&connFresh.length){
        // Stretch service period to match the internet bill's full month, then link
        const connAmt=valid[ci].amount_usd;
        const sd=daysInclusive(monthStart,monthEnd);
        await sb(`transactions?id=eq.${connFresh[0].id}`,{method:"PATCH",headers:{"Prefer":"return=representation"},body:JSON.stringify({service_start:monthStart,service_end:monthEnd,service_days:sd,daily_cost:Math.round(connAmt/sd*10000)/10000})});
        await linkToGroup(connFresh[0],internetMatches[0]);
        console.log(`Connectivity: auto-linked to "${internetMatches[0].description}" (${monthStart}–${monthEnd})`);
      }else{
        console.log(`Connectivity: no Astound charge found for ${monthStart}–${monthEnd}, left unlinked`);
      }
    }catch(e){console.error("Connectivity auto-link:",e)}
  }
  const checklistOwner=valid.find(c=>c._monthlyChecklistOwner)?._monthlyChecklistOwner;
  if(checklistOwner&&typeof completeMonthlyChecklistFromImport==="function"){
    await completeMonthlyChecklistFromImport("paychecks",checklistOwner);
  }
  return{
    count:valid.length,
    imported:valid,
    skipped:candidates.filter(c=>c._status==="skipped").length,
    dupes:candidates.filter(c=>c._isDuplicate).length,
    batchId
  };
}
