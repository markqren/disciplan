let state={tab:"income",year:2026,txnCount:0,page:0,pendingEmails:0,expandedGroups:new Set(),tagsView:{q:"",sort:"total"},view:(()=>{try{return localStorage.getItem("dc_view")||null}catch(e){return null}})()};

// In-session data cache (FEA-89)
// Prevents redundant API calls when switching tabs without making edits.
// Keyed by: 'is_<year>', 'crossyear', 'bs', 'portfolio'
const _dc=Object.create(null);
function dcGet(k){return Object.prototype.hasOwnProperty.call(_dc,k)?_dc[k]:null}
function dcSet(k,v){_dc[k]=v}
function dcDel(...keys){keys.forEach(k=>delete _dc[k])}
// Call after any transaction mutation (invalidates IS, cross-year, BS)
function dcInvalidateTxns(){for(const k in _dc)if(k.startsWith("is_")||k.startsWith("tax_all_")||k.startsWith("subs_"))delete _dc[k];['crossyear','bs'].forEach(k=>delete _dc[k])}
// Call after any portfolio mutation (lots, prices)
function dcInvalidatePortfolio(){delete _dc['portfolio']}
// Clear the entire in-session cache (e.g. when switching person view, since
// every cached aggregate is scope-specific).
function dcClearAll(){for(const k in _dc)delete _dc[k]}

// ── Per-view tab visibility (Settings) ───────────────────────────────────
// Some tabs are hidden per person-view (e.g. Cashback + Portfolio in Shilpa's
// view). Stored per-view in localStorage (key dc_hidden_tabs, exempt from the
// cache purge via PERSISTENT_KEYS) and editable in the footer Settings panel.
// DEFAULT_HIDDEN_TABS seeds the initial hidden set for a view the user hasn't
// customized; once they toggle in Settings, that view's full list is persisted.
const DEFAULT_HIDDEN_TABS={shilpa:["cashback","portfolio"]};
function _htKey(view){return view||"__solo__"}
function hiddenTabsFor(view){
  const k=_htKey(view);
  try{const raw=localStorage.getItem("dc_hidden_tabs");if(raw){const m=JSON.parse(raw);if(m&&Array.isArray(m[k]))return m[k]}}catch(e){}
  return DEFAULT_HIDDEN_TABS[k]||[];
}
function setHiddenTabsFor(view,list){
  const k=_htKey(view);
  let m={};try{m=JSON.parse(localStorage.getItem("dc_hidden_tabs")||"{}")||{}}catch(e){}
  m[k]=list;
  try{localStorage.setItem("dc_hidden_tabs",JSON.stringify(m))}catch(e){}
}


// Ensure a tag exists in the tags table; prompt user to create if new
// meta {start,end,tag_type} prefills the dates and type (bank feed hints).
async function ensureTagExists(tagName,meta){
  if(!tagName)return;
  const existing=await sb("tags?select=name");
  if(existing.some(t=>t.name.toLowerCase()===tagName.toLowerCase()))return;
  return new Promise(resolve=>{
    const bg=h("div",{class:"modal-bg",onClick:e=>{if(e.target===bg){bg.remove();resolve()}}});
    const modal=h("div",{class:"modal"});
    const hdr=h("div",{style:{marginBottom:"20px"}});
    hdr.append(h("h3",{style:{margin:"0"}},"New Tag Detected"));
    hdr.append(h("div",{style:{fontSize:"12px",color:"rgba(255,255,255,0.5)",marginTop:"6px"}},`"${tagName}" doesn't exist in the tags table yet.`));
    modal.append(hdr);
    const tStart=h("input",{class:"inp",type:"date",value:(meta&&meta.start)||""});
    const tEnd=h("input",{class:"inp",type:"date",value:(meta&&meta.end)||""});
    const tType=h("select",{class:"inp"});
    ["trip","event","recurring"].forEach(v=>tType.append(h("option",{value:v},v)));
    if(meta&&meta.tag_type&&["trip","event","recurring"].includes(meta.tag_type))tType.value=meta.tag_type;
    function mF(lbl,inp){const d=h("div");d.append(h("label",{class:"lbl"},lbl));d.append(inp);return d}
    function mR(...ch){const d=h("div",{style:{display:"grid",gridTemplateColumns:ch.length===2?"1fr 1fr":"1fr",gap:"12px",marginBottom:"14px"}});ch.forEach(x=>d.append(x));return d}
    modal.append(mR(mF("Start Date",tStart),mF("End Date",tEnd)));
    modal.append(mR(mF("Tag Type",tType)));
    const errEl=h("div",{style:{color:"var(--r)",fontSize:"11px",marginBottom:"8px",minHeight:"16px"}});
    modal.append(errEl);
    const btnRow=h("div",{style:{display:"grid",gridTemplateColumns:"1fr auto",gap:"8px"}});
    const createBtn=h("button",{class:"btn",style:{background:"rgba(129,178,154,0.2)",color:"var(--g)"},onClick:async()=>{
      if(!tStart.value||!tEnd.value){errEl.textContent="Start and end dates are required.";return}
      if(tEnd.value<tStart.value){errEl.textContent="End date must be after start date.";return}
      createBtn.textContent="Creating...";createBtn.disabled=true;
      try{
        await sb("tags",{method:"POST",headers:{"Prefer":"return=representation"},body:JSON.stringify({name:tagName,start_date:tStart.value,end_date:tEnd.value,tag_type:tType.value})});
        invalidateTagCatalog();
        bg.remove();resolve();
      }catch(e){errEl.textContent="Failed: "+e.message;createBtn.textContent="Create Tag";createBtn.disabled=false}
    }},"Create Tag");
    const skipBtn=h("button",{class:"btn",style:{background:"rgba(255,255,255,0.04)",color:"rgba(255,255,255,0.4)",width:"auto",padding:"12px 20px"},onClick:()=>{bg.remove();resolve()}},"Skip");
    btnRow.append(createBtn,skipBtn);
    modal.append(btnRow);
    bg.append(modal);
    document.body.append(bg);
  });
}
