// Import review extras: subscription prediction + override per row, and
// selecting rows to stage one Splitwise split across them. Both write the same
// candidate fields the single-row editors use (_subChoice, _reimburse), so
// commitImport / commitEmailImports apply them unchanged.

// c._subMatch: undefined = not checked yet, null = no match, else {id,name,status}.
// c._subChoice: undefined = follow the prediction; true/false = the reviewer's call.
// c._subHint: the email parser read "subscription"/"monthly" in the forwarding note.
function importSubEligible(c){
  return !c._isTransfer&&!c._isCCPayment&&(parseFloat(c.amount_usd)||0)>0&&!["income","investment","financial","adjustment"].includes(c.category_id);
}
function importSubOn(c){
  if(!importSubEligible(c))return false;
  return c._subChoice!==undefined?c._subChoice:!!(c._subMatch||c._subHint);
}
function importSubLabel(c){
  return c._subMatch?c._subMatch.name:"New subscription";
}
// Insert fields. NULL lets the database decide (rows the preview never saw).
function importSubFields(c){
  if(!importSubEligible(c))return{is_subscription:false,subscription_id:null};
  if(c._subChoice===undefined&&c._subMatch===undefined&&!c._subHint)return{is_subscription:null,subscription_id:null};
  if(!importSubOn(c))return{is_subscription:false,subscription_id:null};
  return{is_subscription:true,subscription_id:c._subMatch?c._subMatch.id:null};
}

async function prefetchImportSubMatches(candidates,onChange){
  if(candidates._subBusy){candidates._subAgain=true;return}
  const owner=writeOwner();
  const todo=[];
  candidates.forEach(c=>{
    if(c._subHint===undefined)c._subHint=!!(c._parsedData&&c._parsedData.is_subscription);
    if(c._status==="committed")return;
    const description=c.description||c._rawDescription||"";
    const amount=parseFloat(c.amount_usd)||0;
    const key=owner+"|"+description+"|"+amount;
    if(c._subMatchKey!==key)todo.push({c,description,amount,key});
  });
  if(!todo.length)return;
  candidates._subBusy=true;
  try{
    const ask=todo.filter(x=>x.amount>0&&x.description);
    const res=ask.length?await subRPC("subscription_match_preview",{p_owner:owner,p_items:ask.map((x,i)=>({i,description:x.description,amount:x.amount}))}):[];
    const hit=new Map((res||[]).map(r=>[ask[r.i],{id:r.subscription_id,name:r.name,status:r.status}]));
    let changed=false;
    todo.forEach(x=>{
      const m=hit.get(x)||null;
      if(x.c._subMatch===undefined||(x.c._subMatch&&x.c._subMatch.id)!==(m&&m.id))changed=true;
      x.c._subMatch=m;x.c._subMatchKey=x.key;
    });
    if(changed&&typeof onChange==="function")onChange();
  }catch(e){console.warn("Subscription preview failed:",e)}
  finally{
    candidates._subBusy=false;
    if(candidates._subAgain){candidates._subAgain=false;prefetchImportSubMatches(candidates,onChange)}
  }
}

// Table cell control: "🔄 Netflix" when on, a faint 🔄 when off.
function importSubChip(c,onToggle){
  if(!importSubEligible(c)||c._status==="committed")return null;
  const on=importSubOn(c);
  return h("button",{type:"button",class:"sub-chip"+(on?" on":""),
    title:on?(c._subMatch?"Links to "+c._subMatch.name+". Click if this isn't a subscription.":"Creates a new subscription on save. Click to undo."):(c._subMatch?"Won't link to "+c._subMatch.name+". Click to link it.":"Click to track as a subscription"),
    onClick:e=>{e.stopPropagation();c._subChoice=!on;onToggle()}},on?"\uD83D\uDD04 "+importSubLabel(c):"\uD83D\uDD04");
}

// Edit-form checkbox. read() returns the reviewer's choice, or undefined when untouched.
function importSubField(c,amtInp,catSel,xferChk){
  const was=importSubOn(c);
  const chk=h("input",{type:"checkbox",style:{accentColor:"var(--g)",cursor:"pointer",width:"18px",height:"18px"},onChange:sync});
  chk.checked=was;
  const hint=h("span",{style:{fontSize:"11px",color:"rgba(255,255,255,0.4)"}});
  const label=h("label",{class:"imp-check",style:{marginBottom:"2px"}});
  label.append(chk,document.createTextNode("\uD83D\uDD04 Subscription"));
  const wrap=h("div",{style:{marginBottom:"14px"}},label,hint);
  function eligible(){
    return importSubEligible({amount_usd:parseFloat(amtInp.value),category_id:catSel.value,_isTransfer:xferChk&&xferChk.checked,_isCCPayment:c._isCCPayment});
  }
  function sync(){
    const ok=eligible();
    wrap.style.display=ok?"":"none";
    const m=c._subMatch;
    hint.textContent=chk.checked?(m?"Links to "+m.name+(m.status==="cancelled"?" (cancelled, will reactivate)":""):"Creates a new subscription on save")
      :(m?"Won't link to "+m.name:"");
  }
  [amtInp,catSel,xferChk].forEach(x=>x&&x.addEventListener(x.tagName==="INPUT"&&x.type!=="checkbox"?"input":"change",sync));
  sync();
  return{el:wrap,read:()=>eligible()&&chk.checked!==was?chk.checked:undefined};
}

// ── Row selection ──────────────────────────────────────────────────────────
function importSelected(candidates){return candidates.filter(c=>c._sel&&c._status!=="committed")}
function importSelectable(c){return c._status!=="committed"}

function importSelectAllBox(candidates,rerender){
  const pool=candidates.filter(importSelectable);
  const n=pool.filter(c=>c._sel).length;
  const cb=h("input",{type:"checkbox",title:"Select all",style:{width:"auto",margin:0,cursor:"pointer",accentColor:"var(--b)"},onChange:()=>{
    const on=cb.checked;pool.forEach(c=>{c._sel=on});rerender();
  }});
  cb.checked=pool.length>0&&n===pool.length;
  cb.indeterminate=n>0&&n<pool.length;
  return cb;
}
function importRowBox(c,rerender){
  if(!importSelectable(c))return h("span");
  const cb=h("input",{type:"checkbox",style:{width:"auto",margin:0,cursor:"pointer",accentColor:"var(--b)"},onClick:e=>e.stopPropagation(),onChange:()=>{c._sel=cb.checked;rerender()}});
  cb.checked=!!c._sel;
  return cb;
}

// Floating bar for the current selection. Removed and rebuilt on every render.
function renderImportSelectionBar(container,candidates,rerender){
  document.querySelectorAll(".imp-selbar").forEach(b=>b.remove());
  const sel=importSelected(candidates);
  if(!sel.length)return;
  const splittable=sel.filter(importSplittable);
  const subable=sel.filter(importSubEligible);
  const bar=h("div",{class:"batch-bar imp-selbar"});
  const guard=fn=>()=>{if(!container.isConnected){bar.remove();return}fn()};
  bar.append(h("span",{class:"bb-count"},`${sel.length} selected`));
  if(splittable.length&&!candidates._noSplit)bar.append(h("button",{type:"button",class:"bb-btn bb-link",onClick:guard(()=>openBatchSplit(splittable,rerender))},`\uD83D\uDCB8 Split ${splittable.length}`));
  if(sel.some(c=>c._reimburse))bar.append(h("button",{type:"button",class:"bb-btn",onClick:guard(()=>{sel.forEach(c=>delete c._reimburse);rerender()})},"Clear split"));
  bar.append(h("button",{type:"button",class:"bb-btn bb-copy",onClick:guard(()=>openBatchTag(sel,rerender))},"\uD83C\uDFF7 Tag"));
  if(subable.length){
    const allOn=subable.every(importSubOn);
    bar.append(h("button",{type:"button",class:"bb-btn bb-edit",onClick:guard(()=>{subable.forEach(c=>{c._subChoice=!allOn});rerender()})},allOn?"Not subscriptions":"\uD83D\uDD04 Subscriptions"));
  }
  bar.append(h("button",{type:"button",class:"bb-btn",onClick:guard(()=>{
    sel.forEach(c=>{if(c._status!=="skipped"&&!(c._isTransfer&&!c._transferTo)&&!(c._isCCPayment&&!(c._ccPaymentPair&&c._ccPaymentPair.payment_type)))c._status="approved"});
    rerender();
  })},"\u2713 Approve"));
  bar.append(h("button",{type:"button",class:"bb-btn",onClick:guard(()=>{candidates.forEach(c=>{c._sel=false});candidates._selectMode=false;rerender()})},"\u2715"));
  document.body.append(bar);
}

// ── Batch tag ──────────────────────────────────────────────────────────────
// Add (default), replace or remove tags on the selected rows. Tags that don't
// exist yet get the usual New Tag prompt when the import is saved.
function openBatchTag(rows,onDone){
  let mode="add";
  const counts=new Map();
  rows.forEach(c=>parseTags(c.tag).forEach(t=>{const k=t.toLowerCase();counts.set(k,{name:(counts.get(k)||{}).name||t,n:((counts.get(k)||{}).n||0)+1})}));
  const inp=attachTagSuggestions(h("input",{class:"inp",type:"text",placeholder:"e.g. japan2027, wedding",autocapitalize:"none"}));
  const current=h("div",{style:{display:"flex",flexWrap:"wrap",gap:"6px",marginTop:"10px"}});
  const removed=new Set();
  function drawCurrent(){
    current.innerHTML="";
    if(!counts.size){current.append(h("span",{style:{fontSize:"11px",color:"rgba(255,255,255,0.35)"}},"None of these rows has a tag yet."));return}
    counts.forEach((v,k)=>{
      const off=removed.has(k);
      current.append(h("button",{type:"button",class:"sub-chip"+(off?"":" on"),style:{maxWidth:"none",fontSize:"11px",padding:"4px 9px",textDecoration:off?"line-through":"none"},
        title:off?"Keep this tag":"Remove this tag from the selected rows",onClick:()=>{off?removed.delete(k):removed.add(k);drawCurrent()}},`${v.name} \u00b7 ${v.n}${off?"":" \u2715"}`));
    });
  }
  drawCurrent();
  const modeSeg=segmented([["add","Add to existing"],["replace","Replace all"]],mode,v=>{mode=v;currentWrap.style.display=v==="replace"?"none":""});
  const currentWrap=h("div",{style:{marginTop:"14px"}},h("div",{class:"lbl"},"Tags on these rows \u00b7 tap to remove"),current);
  const body=h("div",{},formGrid(1,uiField("Tags",inp,{hint:"comma-separated"})),modeSeg,currentWrap);
  const sheet=openSheet({title:`\uD83C\uDFF7 Tag ${rows.length} row${rows.length===1?"":"s"}`,body,maxWidth:"480px",
    primary:{label:"Apply",onClick:()=>{
      const add=parseTags(inp.value);
      rows.forEach(c=>{
        const keep=mode==="replace"?[]:parseTags(c.tag).filter(t=>!removed.has(t.toLowerCase()));
        c.tag=fmtTags(keep.concat(add));
      });
      sheet.close();
      onDone();
    }},
    secondary:[{label:"Cancel",onClick:()=>sheet.close()}]});
  if(!isMobile())setTimeout(()=>inp.focus(),50);
}

// ── Batch split ────────────────────────────────────────────────────────────
function importSplittable(c){
  return c._status!=="committed"&&!c._isCCPayment&&!c._isTransfer&&isReimbursableTxn({amount_usd:parseFloat(c.amount_usd),category_id:c.category_id});
}
function r2(x){return Math.round(x*100)/100}

function openBatchSplit(rows,onDone){
  const prior=rows.map(c=>c._reimburse).find(Boolean);
  let person=(prior&&prior.person)||defaultSplitPerson();
  let mode=prior?"keep":"0.5",pct=50,fixed=0;
  const over=new Map();

  let swFriends=[],swGroups=[],swMe=null,swMapped=null;
  const members=[];// {m, cb}
  const body=h("div",{class:"bsplit"});
  const err=h("div",{style:{color:"var(--r)",fontSize:"11px",minHeight:"16px",marginTop:"6px"}});

  // Person
  const dl=h("datalist",{id:"bsplitPeople"});
  const personInp=h("input",{class:"inp",type:"text",value:person,list:"bsplitPeople",placeholder:"Who owes you",onInput:()=>{person=personInp.value.trim();swMapped=null;scheduleSw();update()}});
  fetchReimburseFriends().then(fr=>(fr||[]).forEach(n=>dl.append(h("option",{value:n})))).catch(()=>{});

  // Splitwise target
  const swMsg=h("div",{style:{fontSize:"11px",color:"rgba(255,255,255,0.45)",marginBottom:"6px"}},"Loading Splitwise\u2026");
  const groupSel=h("select",{class:"inp",onChange:()=>{buildMembers();syncPush(true)}});
  const friendSel=h("select",{class:"inp",style:{marginTop:"6px"},onChange:()=>{syncPush(true);persistMap();update()}});
  const memWrap=h("div",{style:{marginTop:"8px"}});
  const pushChk=h("input",{type:"checkbox",style:{width:"auto",margin:0,accentColor:"var(--g)"},onChange:update});
  const pushRow=h("label",{class:"imp-check",style:{marginTop:"8px",marginBottom:0}},pushChk,document.createTextNode("Also create these expenses in Splitwise"));
  const swBox=h("div",{style:{padding:"10px 12px",background:"rgba(255,255,255,0.03)",borderRadius:"8px",marginBottom:"14px"}},swMsg,groupSel,friendSel,memWrap,pushRow);

  function group(){const id=Number(groupSel.value);return id?swGroups.find(g=>g.id===id):null}
  function friend(){const id=Number(friendSel.value);return id?swFriends.find(f=>f.id===id):null}
  function checkedMembers(){return members.filter(x=>x.cb.checked).map(x=>x.m)}
  function groupActive(){return !!group()&&checkedMembers().length>0}
  function buildMembers(){
    memWrap.innerHTML="";members.length=0;
    const g=group();
    friendSel.style.display=g?"none":"";
    const others=g?(g.members||[]).filter(m=>m.id!==swMe):[];
    if(g&&!others.length)memWrap.append(h("div",{style:{fontSize:"11px",color:"rgba(255,255,255,0.4)"}},"No other members in this group."));
    if(others.length)memWrap.append(h("div",{class:"lbl",style:{marginBottom:"4px"}},"Split equally with"));
    others.forEach(m=>{
      const cb=h("input",{type:"checkbox",style:{width:"auto",margin:0,accentColor:"var(--b)"},onChange:groupChanged});
      cb.checked=true;
      memWrap.append(h("label",{class:"imp-check",style:{marginBottom:"2px",minHeight:"28px"}},cb,document.createTextNode(m.name)));
      members.push({m,cb});
    });
    if(groupActive()&&mode==="0.5"&&!over.size)mode="equal";
    groupChanged();
  }
  function groupChanged(){
    if(mode==="equal"&&!groupActive())mode="0.5";
    drawModes();syncPush(false);update();
  }
  function syncPush(force){
    const can=groupActive()||!!friend();
    pushRow.style.display=can?"flex":"none";
    if(!can)pushChk.checked=false;else if(force)pushChk.checked=true;
  }
  function persistMap(){const f=friend();if(person&&f)saveSwFriendMap(person,f,group()).catch(()=>{})}
  let swTimer=null,swKey=null;
  function scheduleSw(){clearTimeout(swTimer);swTimer=setTimeout(lookupMap,300)}
  async function lookupMap(){
    const key=person.toLowerCase();if(!person||key===swKey||!swFriends.length&&!swGroups.length)return;
    swKey=key;
    const m=await getSwFriendMap(person);
    if(person.toLowerCase()!==key)return;
    swMapped=m&&m.sw_user_id?Number(m.sw_user_id):null;
    const hit=m?swFriends.find(f=>f.id===Number(m.sw_user_id)):matchSwFriend(swFriends,person);
    if(hit){friendSel.value=String(hit.id);swMapped=swMapped||hit.id}
    if(m&&m.sw_group_id&&swGroups.some(g=>g.id===m.sw_group_id)){groupSel.value=String(m.sw_group_id);buildMembers()}
    syncPush(!!hit);update();
  }
  Promise.all([swFetchFriends(),swFetchGroups()]).then(([fr,gr])=>{
    swFriends=fr||[];swGroups=(gr&&gr.groups)||[];swMe=(gr&&gr.me)||null;
    swMsg.textContent=swFriends.length||swGroups.length?"Splitwise: pick a group to split with several people, or one friend.":"No Splitwise friends or groups found.";
    groupSel.innerHTML="";groupSel.append(h("option",{value:"0"},"No group (one friend)"));
    swGroups.slice().sort((a,b)=>(b.id||0)-(a.id||0)).forEach(g=>groupSel.append(h("option",{value:String(g.id)},g.name)));
    friendSel.innerHTML="";friendSel.append(h("option",{value:""},"\u2014 Not on Splitwise \u2014"));
    swFriends.forEach(f=>friendSel.append(h("option",{value:String(f.id)},f.name)));
    swKey=null;lookupMap();syncPush(false);update();
  }).catch(e=>{swMsg.textContent="Couldn't reach Splitwise ("+e.message+"). Splits will be saved in the ledger only.";groupSel.style.display=friendSel.style.display="none";syncPush(false)});
  groupSel.append(h("option",{value:"0"},"No group (one friend)"));
  syncPush(false);

  // Split amount
  const modeWrap=h("div",{style:{display:"flex",gap:"6px",flexWrap:"wrap"}});
  const pctInp=h("input",{class:"inp",type:"number",inputmode:"decimal",step:"1",value:pct,style:{width:"90px"},onInput:()=>{pct=parseFloat(pctInp.value)||0;over.clear();update()}});
  const fixedInp=h("input",{class:"inp",type:"number",inputmode:"decimal",step:"0.01",placeholder:"0.00",style:{width:"110px"},onInput:()=>{fixed=parseFloat(fixedInp.value)||0;over.clear();update()}});
  const modeExtra=h("div",{style:{marginTop:"6px"}});
  function drawModes(){
    modeWrap.innerHTML="";
    const opts=[["equal","Equal"],["0.5","50%"],["0.333","33%"],["0.25","25%"],["1","100%"],["pct","Custom %"],["fixed","$ each"]];
    if(mode==="keep")opts.unshift(["keep","As set"]);
    opts.forEach(([v,l])=>{
      if(v==="equal"&&!groupActive())return;
      modeWrap.append(h("button",{type:"button",class:"pg-btn",style:{padding:"6px 12px",fontSize:"11px",background:mode===v?"rgba(74,111,165,0.3)":"",borderColor:mode===v?"var(--b)":"rgba(255,255,255,0.1)"},onClick:()=>{mode=v;if(v!=="keep")over.clear();drawModes();update()}},l));
    });
    modeExtra.innerHTML="";
    if(mode==="pct")modeExtra.append(h("span",{style:{fontSize:"11px",color:"rgba(255,255,255,0.45)",marginRight:"6px"}},"They owe"),pctInp,h("span",{style:{fontSize:"11px",color:"rgba(255,255,255,0.45)",marginLeft:"6px"}},"% of each charge"));
    if(mode==="fixed")modeExtra.append(h("span",{style:{fontSize:"11px",color:"rgba(255,255,255,0.45)",marginRight:"6px"}},"They owe $"),fixedInp,h("span",{style:{fontSize:"11px",color:"rgba(255,255,255,0.45)",marginLeft:"6px"}},"per charge"));
  }

  function baseShare(c){
    const cost=r2(c.amount_usd);
    const n=checkedMembers().length,equal=groupActive()?cost*n/(n+1):cost*0.5;
    let s;
    if(mode==="equal")s=equal;
    else if(mode==="pct")s=cost*pct/100;
    else if(mode==="fixed")s=Math.min(fixed,cost);
    else if(mode==="keep")s=c._reimburse&&c._reimburse.person===person?(c._reimburse.reimbAmt!=null?c._reimburse.reimbAmt:cost*c._reimburse.ratio):equal;
    else s=cost*parseFloat(mode);
    return r2(Math.max(0,Math.min(s,cost)));
  }
  function share(c){return over.has(c)?over.get(c):baseShare(c)}

  // Rows
  const list=h("div",{class:"bsplit-rows"});
  const inputs=new Map();
  rows.forEach(c=>{
    const inp=h("input",{class:"inp bsplit-amt",type:"number",inputmode:"decimal",step:"0.01",onInput:()=>{
      const v=parseFloat(inp.value);
      if(isNaN(v))over.delete(c);else over.set(c,r2(Math.max(0,Math.min(v,r2(c.amount_usd)))));
      update(true);
    }});
    inputs.set(c,inp);
    list.append(h("div",{class:"bsplit-row"},
      h("div",{class:"bsplit-desc"},h("div",{class:"bsplit-name"},c.description||c._rawDescription||""),h("div",{class:"bsplit-sub"},`${fmtD(c.date)} \u00b7 ${fmtF(c.amount_usd)}`)),
      inp));
  });
  const total=h("div",{style:{fontSize:"12px",color:"rgba(255,255,255,0.6)",marginTop:"8px"}});

  // Ledger leg
  const ptSel=h("select",{class:"inp",onChange:()=>{creditRow.style.display=ptSel.value==="Transfer"?"":"none"}});
  fillPtSelect(ptSel,{prefer:["Splitwise"],keep:["Splitwise","Venmo","Transfer"]});
  acctLabelsReady().then(()=>fillPtSelect(ptSel,{prefer:["Splitwise"],keep:["Splitwise","Venmo","Transfer"]}));
  const credit=buildCreditSelect("");
  const creditRow=formGrid(1,uiField("Credit Sub-Account",credit));creditRow.style.display="none";
  const noteInp=h("input",{class:"inp",type:"text",placeholder:"optional context"});

  function membersFor(c,s){
    const ms=checkedMembers();
    if(!ms.length)return[];
    const each=Math.floor(s/ms.length*100)/100;
    const out=ms.map(m=>({user_id:m.id,owed:each,name:m.name}));
    out[0].owed=r2(s-each*(ms.length-1));
    return out;
  }
  function householdShare(c,s){
    if(!groupActive()||!resolveHouseholdOwner(person))return s;
    const key=person.toLowerCase(),first=key.split(/\s+/)[0];
    const p=membersFor(c,s).find(x=>(swMapped&&Number(x.user_id)===swMapped)||(x.name||"").toLowerCase()===key||(x.name||"").toLowerCase().split(/\s+/)[0]===first);
    return p?p.owed:null;
  }

  function update(fromRow){
    let sum=0,mine=0,zero=0;
    rows.forEach(c=>{
      const s=share(c);sum+=s;mine+=r2(c.amount_usd)-s;if(!(s>0))zero++;
      const inp=inputs.get(c);
      if(!fromRow||document.activeElement!==inp)inp.value=s.toFixed(2);
      inp.classList.toggle("over",over.has(c));
    });
    const first=groupActive()?"The group":(person||"They").split(" ")[0];
    total.textContent=`${first} owes ${fmtF(r2(sum))} across ${rows.length-zero} charge${rows.length-zero===1?"":"s"} \u00b7 you keep ${fmtF(r2(mine))}`+(zero?` \u00b7 ${zero} at $0 stay unsplit`:"");
    err.textContent="";
  }

  body.append(
    formGrid(1,uiField("Person",personInp)),dl,swBox,
    h("label",{class:"lbl"},"Their share"),modeWrap,modeExtra,
    h("div",{class:"lbl",style:{marginTop:"14px"}},"Charges \u00b7 edit any share"),list,total,
    h("div",{style:{height:"14px"}}),
    formGrid(1,uiField("Payment Method",ptSel)),creditRow,
    formGrid(1,uiField("Note",noteInp)),err);
  drawModes();update();

  const sheet=openSheet({title:`\uD83D\uDCB8 Split ${rows.length} charge${rows.length===1?"":"s"}`,body,maxWidth:"560px",
    primary:{label:"Set splits",onClick:()=>{
      if(!person){err.textContent="Type who owes you.";return}
      const specs=[];
      for(const c of rows){
        const s=share(c);
        if(!(s>0)){specs.push([c,null]);continue}
        const hh=householdShare(c,s);
        if(hh==null){err.textContent=`Check ${person}'s box in the Splitwise group first.`;return}
        let swPayload=null;
        if(pushChk.checked){
          const base={group_id:Number(groupSel.value)||0,cost:r2(c.amount_usd),date:c.date,description:(c.description||c._rawDescription||"Expense"),currency_code:"USD",details:noteInp.value||""};
          if(groupActive())swPayload=Object.assign(base,{participants:membersFor(c,s).map(({user_id,owed})=>({user_id,owed}))});
          else if(friend())swPayload=Object.assign(base,{friend_user_id:friend().id,friend_owed:s});
        }
        specs.push([c,{person,ratio:s/r2(c.amount_usd),reimbAmt:s,paymentType:ptSel.value,note:noteInp.value,
          credit:ptSel.value==="Transfer"?credit.getValue():"",householdShareAmt:hh,swPayload}]);
      }
      specs.forEach(([c,spec])=>{
        if(spec){c._reimburse=spec;if(c._status!=="skipped")c._status="approved"}
        else delete c._reimburse;
        c._sel=false;
      });
      persistMap();
      sheet.close();
      onDone();
    }},
    secondary:[{label:"Cancel",onClick:()=>sheet.close()}]});
}
