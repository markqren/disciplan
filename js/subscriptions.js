// Subscriptions & recurring bills (FEA-130). Portal lives inside the Ledger tab
// (🔄 button); data comes from get_subscriptions / get_subscription_monthly and
// the subscriptions table. Detection + linking happen in the database
// (subscription_scan, transactions_link_subscription trigger).

const SUB_CADENCES=[["weekly","Weekly"],["monthly","Monthly"],["bimonthly","Every 2 months"],["quarterly","Quarterly"],["semiannual","Every 6 months"],["annual","Yearly"]];
const SUB_COLORS={subscription:"#81B29A",bill:"#6B9AC4"};
function subCadenceLabel(c){const m=SUB_CADENCES.find(x=>x[0]===c);return m?m[1]:"Irregular"}
function subEsc(s){return String(s??"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]))}
function subNum(v){return v==null?0:parseFloat(v)||0}

// Write RPCs bypass sbRPC's offline cache: a failed scan must not replay an old result.
async function subRPC(fn,params){
  const r=await fetch(`${SB_URL}/rest/v1/rpc/${fn}`,{method:"POST",headers:authHeaders(),body:JSON.stringify(params)});
  if(!r.ok)throw new Error(`${r.status}: ${await r.text()}`);
  return r.json();
}

async function fetchSubscriptionList(force){
  const key="subs_"+(state.view||"solo");
  if(!force){const c=dcGet(key);if(c)return c}
  const rows=await sbRPC("get_subscriptions",{p_owner:scopeOwner(),p_household_id:currentHousehold})||[];
  dcSet(key,rows);
  return rows;
}
function subInvalidate(){for(const k of Object.keys(_dc))if(k.startsWith("subs_"))dcDel(k)}

function subOwnerTag(owner){
  if(scopeOwner()!=null||householdMembers.length<2||!owner)return null;
  const meta=buildOwnerMeta()[owner]||{name:owner,color:"#888"};
  return h("span",{class:"badge",style:{marginRight:"6px",background:meta.color+"22",color:meta.color,fontSize:"10px"}},meta.name);
}

function subPriceNote(s){
  const r=subNum(s.renewal_amount),p=subNum(s.prev_amount);
  if(!r||!p||Math.abs(r-p)<Math.max(0.5,p*0.03))return "";
  return (r>p?"\u2191":"\u2193")+" from "+fmtF(p);
}

async function renderSubscriptionPortal(el){
  el.innerHTML="";
  const card=h("div",{class:"cd"});
  const hdr=h("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"center",gap:"8px",flexWrap:"wrap",marginBottom:"14px"}});
  const left=h("div",{style:{display:"flex",alignItems:"center",gap:"10px",flexWrap:"wrap"}});
  left.append(h("button",{class:"pg-btn",onClick:()=>{state.ledgerView="txns";renderLedger(el)}},"\u2190 Transactions"),h("h3",{style:{margin:0}},"Subscriptions & bills"));
  const msg=h("span",{class:"ok-msg hidden"});
  const right=h("div",{style:{display:"flex",gap:"8px",alignItems:"center"}});
  const scanOwners=(scopeOwner()!=null?[scopeOwner()]:householdMembers.map(m=>m.owner)).filter(o=>o&&canWriteOwner(o));
  const scanBtn=h("button",{class:"pg-btn",title:"Look through the ledger for new recurring charges"},"\uD83D\uDD0D Scan for new");
  scanBtn.onclick=async()=>{
    scanBtn.disabled=true;scanBtn.textContent="Scanning...";
    try{
      let added=0,review=0,linked=0;
      for(const o of scanOwners){const r=await subRPC("subscription_scan",{p_owner:o});added+=r.added||0;review+=r.review||0;linked+=r.linked||0}
      subInvalidate();dcInvalidateTxns();
      msg.textContent=added||review||linked?`${added} new \u00b7 ${review} to review \u00b7 ${linked} charges linked`:"Nothing new found";
      msg.classList.remove("hidden");setTimeout(()=>msg.classList.add("hidden"),5000);
      await load(true);
    }catch(e){alert("Scan failed: "+e.message)}
    scanBtn.disabled=false;scanBtn.textContent="\uD83D\uDD0D Scan for new";
  };
  right.append(msg);
  if(scanOwners.length)right.append(scanBtn);
  hdr.append(left,right);
  const body=h("div",{},"Loading...");
  card.append(hdr,body);
  el.append(card);

  let kindFilter=state.subKind||"all";
  let rows=[],monthly=[];

  async function load(force){
    try{
      [rows,monthly]=await Promise.all([
        fetchSubscriptionList(force),
        sbRPC("get_subscription_monthly",{p_owner:scopeOwner(),p_household_id:currentHousehold})
      ]);
      render();
    }catch(e){body.innerHTML="";body.append(h("div",{style:{color:"var(--r)"}},"Could not load subscriptions: "+e.message))}
  }

  function render(){
    body.innerHTML="";
    const vis=rows.filter(r=>kindFilter==="all"||r.kind===kindFilter);
    const active=vis.filter(r=>r.status==="active");
    const review=vis.filter(r=>r.status==="review").sort((a,b)=>(b.last_charge||"").localeCompare(a.last_charge||""));
    const cancelled=vis.filter(r=>r.status==="cancelled");
    const perMonth=active.reduce((s,r)=>s+subNum(r.monthly_amount),0);
    const t=today(),in30=shiftDate(t,30);
    const upcoming=active.filter(r=>r.next_renewal&&r.next_renewal<=in30).sort((a,b)=>a.next_renewal.localeCompare(b.next_renewal));

    const kpis=h("div",{class:"g4 kpi2"});
    kpis.append(statCard("\uD83D\uDD04","per month",fmtF(perMonth),"var(--g)"));
    kpis.append(statCard("\uD83D\uDCC5","per year",fmtN(perMonth*12),"var(--b)"));
    kpis.append(statCard("\u2705","active",String(active.length),"rgba(255,255,255,0.8)"));
    kpis.append(statCard("\u23F0","next 30 days",fmtF(upcoming.reduce((s,r)=>s+subNum(r.renewal_amount),0)),"var(--y)"));
    body.append(kpis);

    const bar=h("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"center",gap:"8px",flexWrap:"wrap",marginBottom:"12px"}});
    bar.append(segmented([["all","All"],["subscription","Subscriptions"],["bill","Bills"]],kindFilter,v=>{kindFilter=v;state.subKind=v;render()}));
    bar.append(h("button",{class:"pg-btn",title:"Every charge linked to a subscription",onClick:()=>{
      state.lf={...(state.lf||{}),subsOnly:true};state.page=0;state.ledgerView="txns";renderLedger(el);
    }},"All charges in ledger \u2192"));
    body.append(bar);

    body.append(subMonthlyChart(monthly,kindFilter));

    if(review.length){
      const rc=h("div",{class:"cd",style:{padding:"14px 16px",borderColor:"rgba(242,204,143,0.25)"}});
      rc.append(h("h3",{style:{margin:"0 0 4px",fontSize:"13px"}},`Needs review \u00b7 ${review.length}`));
      rc.append(h("div",{style:{fontSize:"11px",color:"rgba(255,255,255,0.4)",marginBottom:"10px"}},"These charges repeat, but they may not be subscriptions. Track the real ones; the rest won't be suggested again."));
      const SHOW=5;
      review.slice(0,SHOW).forEach(s=>rc.append(subReviewRow(s,()=>load(true))));
      if(review.length>SHOW){
        const more=h("button",{class:"pg-btn",style:"margin-top:8px",onClick:()=>{more.remove();review.slice(SHOW).forEach(s=>rc.append(subReviewRow(s,()=>load(true))))}},`Show all ${review.length}`);
        rc.append(more);
      }
      body.append(rc);
    }

    if(upcoming.length){
      const uc=h("div",{class:"cd",style:{padding:"14px 16px"}});
      uc.append(h("h3",{style:{margin:"0 0 8px",fontSize:"13px"}},"Renewing in the next 30 days"));
      upcoming.forEach(s=>{
        const r=h("div",{style:{display:"flex",justifyContent:"space-between",gap:"10px",padding:"6px 0",borderBottom:"1px solid rgba(255,255,255,0.04)",cursor:"pointer",fontSize:"12px"},onClick:()=>openSubscriptionDetail(s.id,()=>load(true))});
        const nm=h("div",{style:{minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}});
        const ot=subOwnerTag(s.owner);if(ot)nm.append(ot);
        nm.append(h("span",{class:"m",style:{color:s.next_renewal<t?"var(--y)":"rgba(255,255,255,0.45)",marginRight:"8px"}},s.next_renewal<t?"due "+fmtD(s.next_renewal):fmtD(s.next_renewal)),s.name);
        r.append(nm,h("span",{class:"m",style:{flexShrink:0}},fmtF(s.renewal_amount)));
        uc.append(r);
      });
      body.append(uc);
    }

    const listCard=h("div",{class:"cd",style:{padding:"14px 16px"}});
    listCard.append(h("h3",{style:{margin:"0 0 8px",fontSize:"13px"}},`Active \u00b7 ${active.length}`));
    listCard.append(active.length?subList(active,()=>load(true)):h("div",{style:{fontSize:"12px",color:"rgba(255,255,255,0.35)"}},"Nothing tracked yet. Use Scan for new, or tick Subscription on a transaction."));
    body.append(listCard);

    if(cancelled.length)body.append(uiCollapsible(`Cancelled \u00b7 ${cancelled.length}`,subList(cancelled,()=>load(true)),false));
  }

  load(false);
}

function subMonthlyChart(monthly,kindFilter){
  const wrap=h("div",{class:"cd",style:{padding:"14px 16px"}});
  wrap.append(h("h3",{style:{margin:"0 0 2px",fontSize:"13px"}},"Monthly spend"));
  wrap.append(h("div",{style:{fontSize:"11px",color:"rgba(255,255,255,0.35)",marginBottom:"8px"}},"Accrual basis, like the Income Statement: a yearly plan counts 1/12 each month."));
  const months=[...new Set((monthly||[]).map(m=>m.month))].sort();
  if(!months.length){wrap.append(h("div",{style:{fontSize:"12px",color:"rgba(255,255,255,0.35)"}},"No tracked charges in the last 12 months."));return wrap}
  const kinds=kindFilter==="all"?["subscription","bill"]:[kindFilter];
  const val=(mo,k)=>subNum((monthly.find(m=>m.month===mo&&m.kind===k)||{}).amount);
  const labels=months.map(mo=>{const[y,m]=mo.split("-");return MONTH_ABBR[+m-1]+(m==="01"?" "+y.slice(2):"")});
  const cid="subMonthlyChart";
  wrap.append(h("div",{style:{height:"200px",position:"relative"}},h("canvas",{id:cid})));
  setTimeout(()=>makeChart(cid,{type:"bar",data:{labels,datasets:kinds.map(k=>({label:k==="bill"?"Bills":"Subscriptions",data:months.map(mo=>Math.round(val(mo,k)*100)/100),backgroundColor:SUB_COLORS[k],borderRadius:4}))},
    options:{responsive:true,maintainAspectRatio:false,plugins:{legend:{display:kinds.length>1,position:"bottom",labels:{color:"rgba(255,255,255,0.5)",font:{size:10},boxWidth:8}},tooltip:{callbacks:{label:c=>c.dataset.label+": "+fmtF(c.raw)}}},
      scales:{x:{stacked:true,ticks:{color:"rgba(255,255,255,0.4)"},grid:{display:false}},y:{stacked:true,ticks:{color:"rgba(255,255,255,0.4)",callback:v=>fmtN(v)},grid:{color:"rgba(255,255,255,0.04)"}}}}}),50);
  return wrap;
}

function subList(list,onChange){
  return respList({
    columns:[
      {key:"name",label:"Name",priority:1,render:(s,desk)=>{
        const owner=scopeOwner()==null&&householdMembers.length>1?(buildOwnerMeta()[s.owner]||{name:s.owner}).name:"";
        const flag=s.lapsed?` \u26A0 no charge since ${fmtD(s.last_charge)}`:"";
        if(!desk)return (owner?owner+" \u00b7 ":"")+s.name+flag;
        return (owner?`<span style="color:rgba(255,255,255,0.4);font-size:11px">${subEsc(owner)} \u00b7 </span>`:"")
          +`<span style="color:rgba(255,255,255,0.85)">${subEsc(s.name)}</span>`
          +(s.kind==="bill"?` <span class="badge" style="background:${SUB_COLORS.bill}22;color:${SUB_COLORS.bill};font-size:9px">bill</span>`:"")
          +(flag?`<span style="color:var(--y);font-size:11px">${flag}</span>`:"");
      }},
      {key:"cadence",label:"Renews",render:s=>subCadenceLabel(s.cadence)},
      {key:"amount",label:"Amount",align:"right",render:(s,desk)=>{const n=subPriceNote(s);return desk&&n?`${fmtF(s.renewal_amount)} <span style="font-size:10px;color:var(--y)">${n}</span>`:fmtF(s.renewal_amount)}},
      {key:"monthly",label:"Per month",align:"right",priority:3,mobile:false,render:s=>fmtF(s.monthly_amount)},
      {key:"next",label:"Next renewal",render:s=>s.status==="active"&&s.next_renewal?(s.next_renewal<today()?"due "+fmtD(s.next_renewal):fmtD(s.next_renewal)):(s.last_charge?"last "+fmtD(s.last_charge):"")},
      {key:"payment_type",label:"Account",priority:3,render:s=>s.payment_type||""}
    ],
    rows:list,
    onRowClick:s=>openSubscriptionDetail(s.id,onChange)
  });
}

function subReviewRow(s,onChange){
  const row=h("div",{style:{display:"flex",justifyContent:"space-between",alignItems:"center",gap:"10px",padding:"8px 0",borderBottom:"1px solid rgba(255,255,255,0.05)",flexWrap:"wrap"}});
  const info=h("div",{style:{minWidth:0,flex:"1 1 200px",cursor:"pointer"},onClick:()=>openSubscriptionDetail(s.id,onChange)});
  const line=h("div",{style:{fontSize:"13px",color:"rgba(255,255,255,0.85)",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}});
  const ot=subOwnerTag(s.owner);if(ot)line.append(ot);
  line.append(s.name);
  info.append(line,h("div",{style:{fontSize:"11px",color:"rgba(255,255,255,0.4)",marginTop:"2px"}},
    `${subCadenceLabel(s.cadence)} \u00b7 ${fmtF(s.renewal_amount)} \u00b7 ${s.charge_count} charges \u00b7 last ${fmtD(s.last_charge)}`+(s.kind==="bill"?" \u00b7 bill":"")));
  row.append(info);
  if(canWriteOwner(s.owner)){
    const btns=h("div",{style:{display:"flex",gap:"6px",flexShrink:0}});
    const act=(label,action,style)=>{const b=h("button",{class:"pg-btn",style,onClick:async()=>{
      b.disabled=true;
      try{await subRPC("subscription_action",{p_id:s.id,p_action:action});subInvalidate();dcInvalidateTxns();onChange()}
      catch(e){alert("Failed: "+e.message);b.disabled=false}
    }},label);return b};
    btns.append(act("\u2713 Track","approve","color:var(--g);border-color:rgba(129,178,154,0.35)"),act("\u2715 Not recurring","reject",""));
    row.append(btns);
  }
  return row;
}

async function openSubscriptionDetail(id,onChange){
  const body=h("div",{style:{fontSize:"12px"}},"Loading...");
  const sheet=openSheet({title:"Subscription",body,maxWidth:"640px"});
  const changed=()=>{subInvalidate();dcInvalidateTxns();if(onChange)onChange()};
  const muted="rgba(255,255,255,0.4)";
  const kv=(k,v,color)=>{const r=h("div",{style:{display:"flex",justifyContent:"space-between",gap:"12px",padding:"3px 0"}});r.append(h("span",{style:{color:muted}},k),h("span",{class:"m",style:{color:color||"rgba(255,255,255,0.8)"}},v));return r};

  async function render(){
    body.innerHTML="";body.append(h("div",{style:{color:muted}},"Loading..."));
    let sub,stats,charges,siblings;
    try{
      [sub]=await sb(`subscriptions?id=eq.${id}&select=*`);
      if(!sub){body.innerHTML="";body.append(h("div",{style:{color:muted}},"This subscription no longer exists."));return}
      const all=await sbRPC("get_subscriptions",{p_owner:sub.owner,p_household_id:sub.household_id});
      stats=(all||[]).find(r=>r.id===id)||{};
      const sel="id,date,description,amount_usd,payment_type,category_id,service_start,service_end,owner";
      charges=sub.status==="review"
        ?(sub.candidate_ids.length?await sb(`transactions?id=in.(${sub.candidate_ids.join(",")})&select=${sel}&order=date.desc`):[])
        :await sb(`transactions?subscription_id=eq.${id}&select=${sel}&order=date.desc`);
      siblings=(all||[]).filter(r=>r.id!==id);
    }catch(e){body.innerHTML="";body.append(h("div",{style:{color:"var(--r)"}},"Could not load: "+e.message));return}
    const ttl=sheet.bg.querySelector("h2");if(ttl)ttl.textContent=sub.name;
    const can=canWriteOwner(sub.owner);
    body.innerHTML="";

    const statusLabel={active:"Active",cancelled:"Cancelled",review:"Needs review"}[sub.status]||sub.status;
    body.append(
      kv("Status",statusLabel+(stats.lapsed?" \u00b7 no charge since "+fmtD(stats.last_charge):""),sub.status==="active"?(stats.lapsed?"var(--y)":"var(--g)"):sub.status==="review"?"var(--y)":muted),
      kv("Renews",subCadenceLabel(stats.cadence)),
      kv("Renewal amount",fmtF(stats.renewal_amount)+(subPriceNote(stats)?"  "+subPriceNote(stats):"")),
      kv("Per month",fmtF(stats.monthly_amount)));
    if(sub.status==="active"&&stats.next_renewal)body.append(kv("Next renewal",(stats.next_renewal<today()?"due ":"")+fmtD(stats.next_renewal)));
    body.append(
      kv("Charges",`${stats.charge_count||0} \u00b7 ${fmtF(stats.total_spent)} total`+(stats.first_charge?` since ${fmtD(stats.first_charge)}`:"")),
      kv("Account",stats.payment_type||sub.payment_type||""));
    if(scopeOwner()==null&&householdMembers.length>1)body.append(kv("Whose",(buildOwnerMeta()[sub.owner]||{name:sub.owner}).name));

    if(can){
      const nameIn=h("input",{class:"inp",value:sub.name});
      const kindSel=h("select",{class:"inp"});kindSel.innerHTML=[["subscription","Subscription"],["bill","Recurring bill"]].map(([v,l])=>`<option value="${v}"${sub.kind===v?" selected":""}>${l}</option>`).join("");
      const cadSel=h("select",{class:"inp"});cadSel.innerHTML=`<option value="">Detect from charges</option>`+SUB_CADENCES.map(([v,l])=>`<option value="${v}"${sub.cadence===v?" selected":""}>${l}</option>`).join("");
      const notesIn=h("input",{class:"inp",value:sub.notes||"",placeholder:"e.g. family plan, cancel before May"});
      const fields=[uiField("Name",nameIn),uiField("Type",kindSel),uiField("Renews",cadSel)];
      let statusSel=null;
      if(sub.status!=="review"){
        statusSel=h("select",{class:"inp"});statusSel.innerHTML=[["active","Active"],["cancelled","Cancelled"]].map(([v,l])=>`<option value="${v}"${sub.status===v?" selected":""}>${l}</option>`).join("");
        fields.push(uiField("Status",statusSel));
      }
      const form=h("div",{style:{marginTop:"14px"}});
      form.append(formGrid(2,...fields),h("div",{style:{marginTop:"8px"}},uiField("Notes",notesIn)));
      const save=h("button",{class:"pg-btn",style:"margin-top:10px;color:var(--g);border-color:rgba(129,178,154,0.35)",onClick:async()=>{
        save.disabled=true;
        const patch={name:nameIn.value.trim()||sub.name,kind:kindSel.value,cadence:cadSel.value||null,notes:notesIn.value.trim()||null,updated_at:new Date().toISOString()};
        if(statusSel)patch.status=statusSel.value;
        try{await sb(`subscriptions?id=eq.${id}`,{method:"PATCH",headers:{"Prefer":"return=minimal"},body:JSON.stringify(patch)});changed();await render();flashSaved(body.firstChild)}
        catch(e){alert("Save failed: "+e.message);save.disabled=false}
      }},"Save changes");
      form.append(save);
      body.append(form);

      const acts=h("div",{style:{display:"flex",gap:"8px",flexWrap:"wrap",alignItems:"center",marginTop:"14px",paddingTop:"12px",borderTop:"1px solid rgba(255,255,255,0.08)"}});
      const doAction=async(action,target,btn)=>{
        btn.disabled=true;
        try{await subRPC("subscription_action",{p_id:id,p_action:action,p_target:target||null});changed();
          if(action==="merge"||action==="reject")sheet.close();else await render()}
        catch(e){alert("Failed: "+e.message);btn.disabled=false}
      };
      if(sub.status==="review"){
        const ok=h("button",{class:"pg-btn",style:"color:var(--g);border-color:rgba(129,178,154,0.35)"},"\u2713 Track it");ok.onclick=()=>doAction("approve",null,ok);
        acts.append(ok);
      }
      const merges=siblings.filter(r=>r.owner===sub.owner&&r.status!=="review");
      if(merges.length){
        const mSel=h("select",{class:"inp",style:{width:"auto",maxWidth:"220px",padding:"5px 8px",fontSize:"11px"}});
        mSel.innerHTML=`<option value="">Merge into\u2026</option>`+merges.map(r=>`<option value="${r.id}">${subEsc(r.name)} (${fmtF(r.renewal_amount)}${r.status==="cancelled"?", cancelled":""})</option>`).join("");
        const mBtn=h("button",{class:"pg-btn"},"Merge");
        mBtn.onclick=()=>{if(!mSel.value){mSel.focus();return}doAction("merge",+mSel.value,mBtn)};
        acts.append(mSel,mBtn);
      }
      const rej=h("button",{class:"pg-btn",style:"color:var(--r)"},"Not a subscription");
      rej.onclick=()=>{if(rej.dataset.confirm!=="1"){rej.dataset.confirm="1";rej.textContent="Confirm: unlink all charges";setTimeout(()=>{rej.dataset.confirm="0";rej.textContent="Not a subscription"},3000);return}doAction("reject",null,rej)};
      acts.append(rej);
      body.append(acts);
    }

    body.append(h("div",{style:{color:"rgba(255,255,255,0.7)",margin:"16px 0 6px"}},sub.status==="review"?"Charges that look like this subscription":"Charges"));
    const list=h("div",{style:{maxHeight:"280px",overflowY:"auto",border:"1px solid rgba(255,255,255,0.06)",borderRadius:"8px"}});
    if(!charges.length)list.append(h("div",{style:{padding:"12px",color:muted}},"No charges linked."));
    charges.forEach(c=>{
      const r=h("div",{style:{display:"flex",alignItems:"center",gap:"10px",padding:"7px 10px",borderBottom:"1px solid rgba(255,255,255,0.04)",cursor:"pointer"},onClick:async()=>{
        const full=await sb(`transactions?id=eq.${c.id}&select=*`);if(full.length){sheet.close();openLedgerEditModal(full[0],()=>{changed()})}
      }});
      r.append(h("span",{class:"m",style:{color:muted,flexShrink:0,width:"62px"}},fmtD(c.date)));
      r.append(h("span",{style:{flex:1,minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",color:"rgba(255,255,255,0.8)"}},c.description));
      r.append(h("span",{class:"m",style:{flexShrink:0}},fmtF(c.amount_usd)));
      if(can&&sub.status!=="review"){
        const x=h("button",{class:"pg-btn",title:"Not part of this subscription",style:{padding:"2px 8px",flexShrink:0},onClick:async e=>{
          e.stopPropagation();x.disabled=true;
          try{await sb(`transactions?id=eq.${c.id}`,{method:"PATCH",headers:{"Prefer":"return=minimal"},body:JSON.stringify({subscription_id:null})});changed();await render()}
          catch(err){alert("Failed: "+err.message);x.disabled=false}
        }},"\u2715");
        r.append(x);
      }
      list.append(r);
    });
    body.append(list);

    if(can&&sub.status!=="review"){
      const sw=h("div",{style:{marginTop:"12px"}});
      const sRow=h("div",{style:{display:"flex",gap:"8px"}});
      const sIn=h("input",{class:"inp",placeholder:"Find a charge to add (description)",style:{flex:1}});
      const sBtn=h("button",{class:"pg-btn"},"Search");
      const res=h("div",{style:{marginTop:"6px",maxHeight:"180px",overflowY:"auto"}});
      const run=async()=>{
        const q=sIn.value.trim();if(!q)return;
        sBtn.disabled=true;
        try{
          const found=await sb(`transactions?description=ilike.*${encodeURIComponent(q)}*&owner=eq.${encodeURIComponent(sub.owner)}&amount_usd=gt.0&order=date.desc&limit=40&select=id,date,description,amount_usd,subscription_id`);
          res.innerHTML="";
          const cands=found.filter(f=>f.subscription_id!==id);
          if(!cands.length)res.append(h("div",{style:{color:muted,padding:"6px 0"}},"No other matches."));
          cands.forEach(f=>{
            const fr=h("div",{style:{display:"flex",alignItems:"center",gap:"8px",padding:"5px 0",borderBottom:"1px solid rgba(255,255,255,0.04)"}});
            fr.append(h("span",{style:{flex:1,minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",color:"rgba(255,255,255,0.75)"}},`${fmtD(f.date)} \u00b7 ${f.description} \u00b7 ${fmtF(f.amount_usd)}`+(f.subscription_id?" (in another)":"")));
            const add=h("button",{class:"pg-btn",style:{padding:"2px 8px"},onClick:async()=>{
              add.disabled=true;
              try{await sb(`transactions?id=eq.${f.id}`,{method:"PATCH",headers:{"Prefer":"return=minimal"},body:JSON.stringify({subscription_id:id})});changed();await render()}
              catch(e){alert("Failed: "+e.message);add.disabled=false}
            }},"Add");
            fr.append(add);res.append(fr);
          });
        }catch(e){res.innerHTML="";res.append(h("div",{style:{color:"var(--r)"}},"Search failed: "+e.message))}
        sBtn.disabled=false;
      };
      sBtn.onclick=run;sIn.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();run()}});
      sRow.append(sIn,sBtn);sw.append(sRow,res);body.append(sw);
    }
  }
  render();
}
