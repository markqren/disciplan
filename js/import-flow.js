// One-at-a-time import review (FEA-129C): a full-screen page per staged row with
// the same edit form as the desktop modal (buildImportEditForm), Skip / Approve,
// and Save Approved once every row has a decision. Works for CSV, PDF and Bank feed.

function openImportFlow(candidates,container,startIdx){
  const order=candidates.map((c,i)=>i).filter(i=>candidates[i]._status!=="committed");
  if(!order.length)return;
  const firstPending=order.find(i=>candidates[i]._status==="pending");
  let pos=Math.max(0,order.indexOf(startIdx!=null?startIdx:firstPending!=null?firstPending:order[0]));
  let form=null,showingDone=false;

  const root=h("div",{class:"flow",role:"dialog","aria-modal":"true"});
  const top=h("div",{class:"flow-top"});
  const body=h("div",{class:"flow-body"});
  const foot=h("div",{class:"flow-ft"});
  root.append(top,body,foot);
  document.body.append(root);
  document.body.classList.add("flow-open");

  const cand=()=>candidates[order[pos]];
  const count=st=>order.filter(i=>candidates[i]._status===st).length;
  function keep(){if(form&&!showingDone)form.apply(false)}
  function close(){
    keep();
    root.remove();
    document.body.classList.remove("flow-open");
    renderReviewTable(container,candidates);
  }
  function go(p){keep();pos=p;showingDone=false;render()}
  // Next row still pending after the current one (wrapping), else the done page.
  function advance(){
    for(let k=1;k<=order.length;k++){
      const p=(pos+k)%order.length;
      if(candidates[order[p]]._status==="pending"){pos=p;form=null;render();return}
    }
    form=null;renderDone();
  }

  function renderTop(label){
    top.innerHTML="";
    const done=order.length-count("pending");
    const pct=v=>(v/order.length*100).toFixed(2)+"%";
    const bar=h("div",{class:"flow-bar"},
      h("i",{style:{width:pct(count("approved")),background:"var(--g)"}}),
      h("i",{style:{width:pct(count("skipped")),background:"rgba(224,122,95,0.6)"}}));
    const prog=h("div",{class:"flow-prog"},
      h("div",{class:"flow-prog-t"},h("span",{},label),h("span",{},`${done} of ${order.length} decided`)),bar);
    top.append(h("button",{type:"button",class:"flow-x","aria-label":"Close",onClick:close},"\u2715"),prog);
  }

  function note(text,tone){return h("div",{class:"flow-note"+(tone?" "+tone:"")},text)}

  function render(){
    showingDone=false;
    const idx=order[pos],c=cand();
    renderTop(`${pos+1} / ${order.length}`);
    body.innerHTML="";body.scrollTop=0;

    const st=c._status;
    const conf=c.ai_confidence;
    const head=h("div",{class:"flow-head"});
    const pills=h("div",{class:"flow-pills"});
    pills.append(h("span",{class:"flow-pill "+(st==="approved"?"ok":st==="skipped"?"skip":"")},st==="approved"?"Approved":st==="skipped"?"Skipped":"To review"));
    if(conf)pills.append(h("span",{class:"flow-pill"},h("i",{class:"flow-dot",style:{background:conf==="high"?"var(--g)":conf==="medium"?"var(--y)":"var(--r)"}}),`AI ${conf}`));
    if(c._isCCPayment)pills.append(h("span",{class:"flow-pill"},"Card payment"));
    if(c._isTransfer)pills.append(h("span",{class:"flow-pill"},"Transfer"));
    if(c._isRent)pills.append(h("span",{class:"flow-pill"},"Rent"));
    head.append(pills);
    head.append(h("div",{class:"flow-amt"+(c.amount_usd<0?" cr":"")},fmtF(c.amount_usd)));
    head.append(h("div",{class:"flow-sub"},[c.payment_type,fmtD(c.date)].filter(Boolean).join(" \u00b7 ")));
    body.append(head);

    if(c._skipReason&&st==="skipped")body.append(note(c._skipReason,"warn"));
    if(c._isDuplicate)body.append(note("Looks like a row already in the ledger. Skip it unless it is a separate charge.","warn"));
    if(c._ccMissing)body.append(note("This card payment isn't on a card import yet.","warn"));
    if(c._hhZelle&&c._linkToTransactionId){
      const z=c._hhZelle;
      body.append(note(`Pairs with ${z.who.split(" ")[0]}'s Zelle on ${fmtD(z.date)}${c._hhSharedTxn?", adds your Splitwise share":z.share?", Splitwise share already in":""}`,"ok"));
    }
    if(c._hints&&typeof bankFeedHintLine==="function"){
      const hl=bankFeedHintLine(c,()=>{keep();openImportReimburse(c,render)});
      if(hl)body.append(h("div",{class:"flow-hint"},hl));
    }
    if(c._reimburse)body.append(note(reimburseHint(c._reimburse),"ok"));

    form=buildImportEditForm(candidates,idx,{onResolved:advance});
    body.append(form.el);

    if(!c._isCCPayment){
      const split=h("button",{type:"button",class:"btn flow-split",onClick:()=>{
        if(!form.apply(true))return;
        openImportReimburse(c,render);
      }},c._reimburse?"Edit split":"\uD83D\uDCB8 Split / Reimburse");
      const sync=()=>{split.style.display=form.canReimburse()?"":"none"};
      form.el.addEventListener("input",sync);form.el.addEventListener("change",sync);sync();
      body.append(split);
    }

    foot.innerHTML="";
    const inner=h("div",{class:"flow-ft-in"});
    const prev=h("button",{type:"button",class:"flow-nav","aria-label":"Previous",onClick:()=>go(pos-1)},"\u2039");
    prev.disabled=pos===0;
    const next=h("button",{type:"button",class:"flow-nav","aria-label":"Next",onClick:()=>pos<order.length-1?go(pos+1):(keep(),renderDone())},"\u203A");
    const skip=h("button",{type:"button",class:"btn flow-skip",onClick:()=>{form.apply(false);c._status="skipped";advance()}},st==="skipped"?"Skipped":"Skip");
    const ok=h("button",{type:"button",class:"btn flow-ok",onClick:()=>{
      if(!form.apply(true))return;
      c._status="approved";
      propagateEdits(candidates,idx);
      advance();
    }},st==="approved"?"\u2713 Approved":"\u2713 Approve");
    inner.append(prev,skip,ok,next);
    foot.append(inner);
  }

  function renderDone(){
    showingDone=true;
    renderTop("Review");
    body.innerHTML="";body.scrollTop=0;
    const approved=order.filter(i=>candidates[i]._status==="approved");
    const left=count("pending");
    const box=h("div",{class:"flow-done"});
    box.append(h("div",{class:"flow-done-t"},left?`${left} still to review`:"All reviewed"));
    const g=h("div",{class:"flow-done-g"});
    [["Approved",approved.length,"var(--g)"],["Skipped",count("skipped"),"var(--r)"],["To review",left,"rgba(255,255,255,0.6)"]].forEach(([l,v,col])=>
      g.append(h("div",{},h("div",{class:"flow-done-v",style:{color:col}},String(v)),h("div",{class:"flow-done-l"},l))));
    box.append(g);
    body.append(box);
    if(left){
      const firstLeft=order.findIndex(i=>candidates[i]._status==="pending");
      body.append(h("button",{type:"button",class:"btn flow-split",onClick:()=>go(firstLeft)},`Review the ${left} left`));
    }
    body.append(h("button",{type:"button",class:"btn flow-split",onClick:close},"Back to list"));

    foot.innerHTML="";
    const inner=h("div",{class:"flow-ft-in done"});
    const back=h("button",{type:"button",class:"flow-nav","aria-label":"Back",onClick:()=>go(order.length-1)},"\u2039");
    const save=h("button",{type:"button",class:"btn flow-ok",onClick:()=>{
      root.remove();document.body.classList.remove("flow-open");
      renderReviewTable(container,candidates);
      saveImportApproved(container,candidates,null);
    }},approved.length?`Save ${approved.length} approved`:"Nothing approved");
    save.disabled=!approved.length;
    inner.append(back,save);
    foot.append(inner);
  }

  if(firstPending==null&&startIdx==null)renderDone();
  else render();
}
