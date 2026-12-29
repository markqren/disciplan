// ---- SPLIT QUEUE (FEA-136) ----
// An import saves its charges in one request, then creates each split one at a time:
// a reimbursement row, the other member's share, and the Splitwise expense (about 3s
// each). If the page closes or the phone sleeps partway, the rest used to be lost
// without a word. Every split is now written here before the first one runs and is
// removed only when all its parts are done, so whatever is left can be finished later.
// Kept in localStorage: it has to survive a reload, and it belongs to this device.

const SPLIT_QUEUE_KEY="dc_split_queue";// listed in PERSISTENT_KEYS (js/config.js)

function loadSplitQueue(){
  try{const q=JSON.parse(localStorage.getItem(SPLIT_QUEUE_KEY)||"[]");return Array.isArray(q)?q:[]}catch(e){return []}
}
function saveSplitQueue(q){
  const write=()=>q.length?localStorage.setItem(SPLIT_QUEUE_KEY,JSON.stringify(q)):localStorage.removeItem(SPLIT_QUEUE_KEY);
  try{write();return true}catch(e){
    // Storage full: cached reads are disposable, these splits are not.
    try{
      for(let i=localStorage.length-1;i>=0;i--){const k=localStorage.key(i);if(k&&k.startsWith(CACHE_PREFIX))localStorage.removeItem(k)}
      write();return true;
    }catch(e2){console.error("Split queue could not be saved:",e2);return false}
  }
}
function mySplitQueue(){return loadSplitQueue().filter(x=>x.owner===currentOwner)}
function queueSplits(items){
  const ids=new Set(items.map(x=>x.id));
  return saveSplitQueue(loadSplitQueue().filter(x=>!ids.has(x.id)).concat(items));
}
function dropQueuedSplits(pred){saveSplitQueue(loadSplitQueue().filter(x=>!pred(x)))}
function markQueuedSplit(id,patch){saveSplitQueue(loadSplitQueue().map(x=>x.id===id?Object.assign({},x,patch):x))}

function splitQueueItem(txn,spec,batchId){
  return{id:String(txn.id),owner:currentOwner,batchId:batchId||null,txn,spec,queuedAt:new Date().toISOString()};
}

// What an earlier, interrupted run already did for this charge. Returns null when the
// charge itself is gone, else {txn, r, expenseId}: r is the existing reimbursement.
async function findSplitProgress(txn,spec){
  const src=(await sb(`transactions?id=eq.${txn.id}&select=id,transaction_group_id,owner&limit=1`))[0];
  if(!src)return null;
  const fresh=Object.assign({},txn,{owner:src.owner,transaction_group_id:src.transaction_group_id||null});
  const share=Math.round(txn.amount_usd*(spec.ratio==null?0.5:spec.ratio)*100)/100;
  const desc=`Reimbursed - ${txn.description} - ${spec.person.split(" ")[0]}`;
  const near=a=>Math.abs(Math.abs(parseFloat(a))-share)<0.011;
  let hit=null;
  if(fresh.transaction_group_id){
    const sibs=await sb(`transactions?transaction_group_id=eq.${fresh.transaction_group_id}&amount_usd=lt.0&select=id,description,amount_usd,import_batch`);
    const re=sibs.filter(t=>/^Reimbursed - /i.test(t.description||""));
    hit=re.find(t=>t.description===desc)||re.find(t=>near(t.amount_usd))||null;
  }
  if(!hit){
    // Inserted but not linked yet: the page closed between those two requests.
    const loose=await sb(`transactions?date=eq.${txn.date}&description=eq.${encodeURIComponent(desc)}&transaction_group_id=is.null&id=gt.${txn.id}&owner=eq.${encodeURIComponent(src.owner)}&select=id,description,amount_usd,import_batch`);
    hit=loose.find(t=>near(t.amount_usd))||null;
    if(hit)fresh.transaction_group_id=await linkToGroup(fresh,{id:hit.id,transaction_group_id:null});
  }
  if(hit){
    // Two identical charges can share a group. A reimbursement already pushed for the
    // other one is not this charge's.
    const taken=await sb(`splitwise_expenses?reimburse_txn_id=eq.${hit.id}&select=expense_txn_id&limit=1`);
    if(taken[0]&&taken[0].expense_txn_id&&String(taken[0].expense_txn_id)!==String(txn.id))hit=null;
  }
  const exp=await sb(`splitwise_expenses?expense_txn_id=eq.${txn.id}&owner=eq.${encodeURIComponent(src.owner)}&select=expense_id&limit=1`);
  return{
    txn:fresh,
    r:hit?{newId:hit.id,groupId:fresh.transaction_group_id,originalId:txn.id,reimbAmount:parseFloat(hit.amount_usd),batch:hit.import_batch}:null,
    expenseId:exp[0]?exp[0].expense_id:null
  };
}

// Do the parts of one split that are still missing. resumed=false is the first run, when
// nothing can exist yet, so the checks are skipped.
async function runSplit(item,resumed){
  const{txn,spec,batchId}=item;
  if(!resumed)return await applyStagedReimbursement(txn,spec,batchId);
  const was=await findSplitProgress(txn,spec);
  if(!was)return{gone:true};
  if(!was.r&&!was.expenseId)return await applyStagedReimbursement(was.txn,spec,batchId);
  if(was.r){
    if(batchId&&!was.r.batch){try{await sb(`transactions?id=eq.${was.r.newId}`,{method:"PATCH",headers:{"Prefer":"return=minimal"},body:JSON.stringify({import_batch:batchId})})}catch(e){}}
    const shares=await sb(`pending_shared_txns?source_txn_id=eq.${txn.id}&select=id&limit=1`);
    if(!shares.length){
      const ss=txn.service_start||txn.date,se=txn.service_end||txn.date;
      const amt=spec.householdShareAmt==null?Math.abs(was.r.reimbAmount):spec.householdShareAmt;
      await mirrorReimbursementToHousehold(was.txn,spec.person,amt,spec.paymentType||"Splitwise",ss,se,daysInclusive(ss,se));
    }
  }
  const shouldPush=!!(spec.swPayload||spec.pushSw);
  if(was.expenseId){
    await stampPendingSwExpense(txn.id,was.expenseId);
    return{r:was.r,swExpenseId:was.expenseId,swError:null,pushed:shouldPush,already:true};
  }
  if(!shouldPush)return{r:was.r,swExpenseId:null,swError:null,pushed:false,already:true};
  return Object.assign({r:was.r},await pushStagedSplit(was.txn,was.r,spec));
}

// One runner at a time, across tabs. Without the Locks API (old browsers) just run.
async function withSplitLock(fn){
  if(typeof navigator==="undefined"||!navigator.locks)return await fn();
  return await navigator.locks.request("dc_split_queue",{ifAvailable:true},lock=>lock?fn():null);
}

// Run queued splits in order. A split leaves the queue only when it is complete; one
// whose Splitwise expense failed stays, with the reason, so it can be tried again.
async function runQueuedSplits(items,opts){
  opts=opts||{};
  const results=[];let done=0,wake=null,handoff=false;
  const warn=e=>{e.preventDefault();e.returnValue=""};
  if(typeof window!=="undefined"&&window.addEventListener)window.addEventListener("beforeunload",warn);
  try{if(navigator.wakeLock)wake=await navigator.wakeLock.request("screen")}catch(e){}
  try{
    for(const item of items){
      if(opts.onProgress)opts.onProgress(done+1,items.length);
      const base={description:item.txn.description,person:item.spec.person};
      try{
        const out=await runSplit(item,!!opts.resumed);
        if(out&&out.handoff)handoff=true;
        if(out&&out.gone)results.push(Object.assign(base,{gone:true,ok:false,error:"This charge is no longer in the ledger"}));
        else if(out)results.push(Object.assign(base,{ok:!out.pushed||!!out.swExpenseId,pushed:out.pushed,expenseId:out.swExpenseId,error:out.swError,already:out.already}));
        if(out&&out.pushed&&!out.swExpenseId)markQueuedSplit(item.id,{error:out.swError||"Splitwise did not create it"});
        else dropQueuedSplits(x=>x.id===item.id);
      }catch(e){
        console.error("Split failed:",e);
        const error=(e&&e.message)||String(e);
        markQueuedSplit(item.id,{error});
        results.push(Object.assign(base,{ok:false,pushed:!!(item.spec.swPayload||item.spec.pushSw),failed:true,error}));
      }
      done++;
    }
  }finally{
    if(typeof window!=="undefined"&&window.removeEventListener)window.removeEventListener("beforeunload",warn);
    try{if(wake)await wake.release()}catch(e){}
  }
  if(handoff)checkPendingSharedTxns();// the shares to approve are in this login's inbox
  return results;
}

// "12 splits didn't finish" under the header. Hidden while a run is in progress.
async function checkUnfinishedSplits(){
  const old=document.getElementById("splitQueueBanner");
  const items=mySplitQueue();
  const busy=await splitRunActive();
  if(old)old.remove();
  if(!items.length||busy)return;
  const banner=document.createElement("div");
  banner.id="splitQueueBanner";
  banner.style.cssText="background:rgba(242,204,143,0.14);color:#F2CC8F;text-align:center;padding:8px 12px;font-size:12px;border-bottom:1px solid rgba(242,204,143,0.25);cursor:pointer";
  banner.innerHTML=`${items.length} split${items.length>1?"s":""} from an import didn't finish \u2014 <b>Review</b>`;
  banner.onclick=()=>showUnfinishedSplits();
  const hdr=document.querySelector(".hdr");if(hdr)hdr.after(banner);
}
async function splitRunActive(){
  try{
    if(!navigator.locks||!navigator.locks.query)return false;
    return((await navigator.locks.query()).held||[]).some(l=>l.name==="dc_split_queue");
  }catch(e){return false}
}

function showUnfinishedSplits(){
  const items=mySplitQueue();
  if(!items.length)return checkUnfinishedSplits();
  const bg=h("div",{class:"modal-bg",onClick:e=>{if(e.target===bg&&!busy)bg.remove()}});
  const modal=h("div",{class:"modal",style:{maxWidth:"540px"}});
  let busy=false;
  modal.append(h("h3",{style:{margin:"0 0 6px"}},"Finish splits"));
  modal.append(h("div",{style:{fontSize:"12px",color:"rgba(255,255,255,0.5)",marginBottom:"14px"}},
    "The charges are saved, but the page closed or something failed before these were split. Parts that were already done won't be repeated."));
  items.forEach(it=>{
    const share=Math.round(it.txn.amount_usd*(it.spec.ratio==null?0.5:it.spec.ratio)*100)/100;
    const row=h("div",{style:{background:"rgba(255,255,255,0.04)",borderRadius:"8px",padding:"10px 12px",marginBottom:"8px"}});
    const top=h("div",{style:{display:"flex",justifyContent:"space-between",gap:"12px"}});
    top.append(h("span",{style:{color:"#fff",fontSize:"13px"}},it.txn.description||"Expense"),
      h("span",{style:{fontFamily:"var(--mono)",color:"rgba(255,255,255,0.6)",whiteSpace:"nowrap"}},fmtF(share)));
    row.append(top,h("div",{style:{fontSize:"11px",color:"rgba(255,255,255,0.45)",marginTop:"4px"}},
      `${fmtD(it.txn.date)} \u00b7 ${it.spec.person}'s share of ${fmtF(it.txn.amount_usd)}`));
    if(it.error)row.append(h("div",{style:{fontSize:"11px",color:"var(--y)",marginTop:"4px"}},it.error));
    modal.append(row);
  });
  const btns=h("div",{style:{display:"grid",gridTemplateColumns:"1fr auto",gap:"8px",marginTop:"10px"}});
  const go=h("button",{class:"btn",style:{background:"rgba(129,178,154,0.2)",color:"var(--g)"},onClick:async()=>{
    busy=true;go.disabled=drop.disabled=true;
    const results=await withSplitLock(()=>runQueuedSplits(items,{resumed:true,onProgress:(i,n)=>{go.textContent=`Splitting ${i} of ${n}\u2026 keep this open`}}));
    bg.remove();
    if(!results)alert("Another tab is already finishing these splits.");
    else await showSplitwiseImportResult({swResults:results});
    checkUnfinishedSplits();
  }},`Finish ${items.length} split${items.length>1?"s":""}`);
  let sure=false;
  const drop=h("button",{class:"btn",style:{background:"rgba(255,255,255,0.04)",color:"rgba(255,255,255,0.4)",width:"auto",padding:"12px 20px"},onClick:()=>{
    if(!sure){sure=true;drop.textContent="Tap again to discard";return}
    const ids=new Set(items.map(x=>x.id));
    dropQueuedSplits(x=>x.owner===currentOwner&&ids.has(x.id));
    bg.remove();checkUnfinishedSplits();
  }},"Don't split");
  btns.append(go,drop);modal.append(btns);
  bg.append(modal);document.body.append(bg);
}

// Ledger select mode: split several saved charges with the other member at once.
function openBatchSplit(txns,onDone){
  const can=txns.filter(isReimbursableTxn);
  if(!can.length)return alert("None of the selected rows can be split. Pick charges, not income, transfers or refunds.");
  const person=defaultSplitPerson(),first=person.split(" ")[0];
  const bg=h("div",{class:"modal-bg",onClick:e=>{if(e.target===bg&&!busy)bg.remove()}});
  const modal=h("div",{class:"modal",style:{maxWidth:"540px"}});
  let busy=false;
  const total=can.reduce((a,t)=>a+Math.round(parseFloat(t.amount_usd)*50)/100,0);
  modal.append(h("h3",{style:{margin:"0 0 6px"}},`Split ${can.length} with ${first}`));
  modal.append(h("div",{style:{fontSize:"12px",color:"rgba(255,255,255,0.5)",marginBottom:"14px"}},
    `50% each. ${first}'s share is ${fmtF(total)} in total. Rows that are already split are left as they are.`+
    (can.length<txns.length?` ${txns.length-can.length} selected row${txns.length-can.length>1?"s":""} can't be split and will be skipped.`:"")));
  const cb=h("input",{type:"checkbox",style:{width:"auto",margin:"0"}});cb.checked=true;
  modal.append(h("label",{style:{display:"flex",alignItems:"center",gap:"6px",fontSize:"12px",color:"#fff",cursor:"pointer",marginBottom:"14px"}},cb,h("span",{},"Create on Splitwise")));
  const go=h("button",{class:"btn",style:{background:"rgba(129,178,154,0.2)",color:"var(--g)"},onClick:async()=>{
    busy=true;go.disabled=true;
    const items=can.map(t=>splitQueueItem(
      {id:t.id,owner:t.owner,date:t.date,description:t.description,category_id:t.category_id,amount_usd:Math.round(parseFloat(t.amount_usd)*100)/100,
        service_start:t.service_start,service_end:t.service_end,transaction_group_id:t.transaction_group_id||null,tags:txnTags(t)},
      {person,ratio:0.5,paymentType:"Splitwise",note:"",credit:"",pushSw:cb.checked},null));
    const results=await withSplitLock(()=>{queueSplits(items);return runQueuedSplits(items,{resumed:true,onProgress:(i,n)=>{go.textContent=`Splitting ${i} of ${n}\u2026 keep this open`}})});
    bg.remove();
    if(!results)return alert("Another tab is already creating splits. Try again when it is done.");
    await showSplitwiseImportResult({swResults:results});
    checkUnfinishedSplits();
    if(onDone)onDone();
  }},`Split ${can.length}`);
  modal.append(go);
  bg.append(modal);document.body.append(bg);
}
