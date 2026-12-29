function fmtN(n){if(n==null||isNaN(n))return"$0";const a=Math.abs(n);let r;if(a>=1e6)r=`$${(a/1e6).toFixed(1)}M`;else if(a>=1e4)r=`$${(a/1e3).toFixed(0)}K`;else if(a>=1e3)r=`$${(a/1e3).toFixed(1)}K`;else r=`$${a.toLocaleString(undefined,{maximumFractionDigits:0})}`;return n<0?`(${r})`:r}
function fmtT(n){if(n==null||isNaN(n))return"$0";const a=Math.abs(n);const r=`$${a.toLocaleString(undefined,{minimumFractionDigits:0,maximumFractionDigits:0})}`;return n<0?`(${r})`:r}
function fmtF(n){if(n==null||isNaN(n))return"$0.00";const r=`$${Math.abs(n).toLocaleString(undefined,{minimumFractionDigits:2,maximumFractionDigits:2})}`;return n<0?`(${r})`:r}
function fmtD(d){if(!d)return"";const p=d.split("-");return`${+p[1]}/${+p[2]}/${p[0].slice(2)}`}
function today(){
  const d=new Date();
  const y=d.getFullYear(),m=String(d.getMonth()+1).padStart(2,"0"),day=String(d.getDate()).padStart(2,"0");
  return `${y}-${m}-${day}`;
}
// Date helpers below are pure UTC arithmetic on YYYY-MM-DD strings. Building a
// LOCAL-midnight Date and formatting it with toISOString() (UTC) shifts the day
// back by one at any positive UTC offset, which is how endOfMonth returned Jan 30
// in Asia and hung expectedPaycheckPeriods' month cursor. Never mix the two.
function startOfMonth(d){const p=(d||"").split("-");return p.length===3?`${p[0]}-${p[1]}-01`:d}
function endOfMonth(d){const p=(d||"").split("-").map(Number);if(p.length!==3||p.some(isNaN))return d;return new Date(Date.UTC(p[0],p[1],0)).toISOString().slice(0,10)}
function addDays(d,n){return shiftDate(d,n-1)}
function daysInclusive(start,end){const a=(start||"").split("-").map(Number),b=(end||"").split("-").map(Number);if(a.length!==3||b.length!==3||a.some(isNaN)||b.some(isNaN))return 1;return Math.max(1,Math.round((Date.UTC(b[0],b[1]-1,b[2])-Date.UTC(a[0],a[1]-1,a[2]))/864e5)+1)}
function shiftDate(d,n){const p=(d||"").split("-").map(Number);if(p.length!==3||p.some(isNaN))return d;const dt=new Date(Date.UTC(p[0],p[1]-1,p[2]+n));return dt.toISOString().slice(0,10)}
function startOfWeek(d){const p=(d||"").split("-").map(Number);if(p.length!==3||p.some(isNaN))return d;const day=new Date(Date.UTC(p[0],p[1]-1,p[2])).getUTCDay();return shiftDate(d,-((day+6)%7))}
function endOfWeek(d){return shiftDate(startOfWeek(d),6)}
function overlapDays(aStart,aEnd,bStart,bEnd){const s=aStart>bStart?aStart:bStart,e=aEnd<bEnd?aEnd:bEnd;if(!s||!e||s>e)return 0;const a=s.split("-").map(Number),b=e.split("-").map(Number);return Math.round((Date.UTC(b[0],b[1]-1,b[2])-Date.UTC(a[0],a[1]-1,a[2]))/864e5)+1}
function weekLabel(d){const p=(d||"").split("-").map(Number);return p.length===3&&!p.some(isNaN)?`${p[1]}/${p[2]}`:d}
// ---- Default service period ----
// A category has a usual period (ACCRUAL_D). Utilities default to a month because most
// are bills, but plenty are not: in-flight Wi-Fi, an eSIM for a trip, a locker, postage.
// utilityPeriod reads what a charge covers from its text and context, and the month is
// used only when nothing says otherwise.
// ctx: {trip:{start,end} of its tag, days: the categorizer's reading, sub: a subscription, amount}.
const UTIL_MON="jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec";
const UTIL_RANGE=new RegExp(`\\b(${UTIL_MON})[a-z]*\\.?\\s+(\\d{1,2})(?:,?\\s*(20\\d\\d))?\\s*(?:-|\u2013|\u2014|to)\\s*(?:(${UTIL_MON})[a-z]*\\.?\\s+)?(\\d{1,2})(?!\\d)(?:,?\\s*(20\\d\\d))?`,"i");
const UTIL_HOME=/pg&?e\b|pgande|astound|xfinity|comcast|at&t|\batt\b|verizon|t-mobile|tmobile|sonic\.net|spectrum|google fi|visible|mint mobile|\bbell\b|rogers|telus|\bwater\b|sewer|electric|\bgas (co|bill|company)|garbage|recology|insurance/i;
const UTIL_INFLIGHT=/in-?\s?flight|on-?board|gogo\b|viasat|panasonic avionics|anuvu|intelsat|boingo/i;
const UTIL_AIR_NET=/\b(united|delta|american|alaska|southwest|jetblue|hawaiian|air canada|westjet|tap|lufthansa|latam|aeromexico|qantas|ana|jal|emirates|cathay|singapore air\w*)\b.*\b(wi-?fi|internet)\b/i;
const UTIL_ONE_DAY=/\bwi-?fi\b|hotspot|\bday pass\b|\blockers?\b|luggage storage|\b(ups|usps|fedex|dhl|canada post)\b|locksmith|keysmith|laundr|lavander|dry clean|wash (&|and) fold/i;
const UTIL_ESIM=/\be-?sims?\b|airalo|saily|holafly|nomad esim|ubigi|travel ?pass/i;
function utilityPeriod(text,date,ctx){
  if(!date)return null;
  ctx=ctx||{};
  const t=String(text||""),span=n=>({start:date,end:addDays(date,n)});
  // Dates written in the text.
  const iso=t.match(/(20\d\d-\d\d-\d\d)\s*(?:-|\u2013|to)\s*(20\d\d-\d\d-\d\d)/);
  if(iso&&iso[2]>=iso[1])return{start:iso[1],end:iso[2]};
  const r=t.match(UTIL_RANGE);
  if(r){
    const mo=m=>UTIL_MON.split("|").indexOf(m.toLowerCase())+1,pad=n=>String(n).padStart(2,"0");
    const m1=mo(r[1]),m2=r[4]?mo(r[4]):m1,d1=+r[2],d2=+r[5],y0=+date.slice(0,4);
    if(d1>=1&&d1<=31&&d2>=1&&d2<=31){
      const y=r[3]?+r[3]:r[6]?+r[6]-(m2<m1?1:0):[y0-1,y0,y0+1].map(v=>[Math.abs(Date.parse(`${v}-${pad(m1)}-01`)-Date.parse(date)),v]).sort((a,b)=>a[0]-b[0])[0][1];
      const start=`${y}-${pad(m1)}-${pad(d1)}`,end=`${m2<m1?y+1:y}-${pad(m2)}-${pad(d2)}`;
      if(end>=start&&daysInclusive(start,end)<=400)return{start,end};
    }
  }
  // A length written in the text.
  if(/\b(annual|yearly|1[- ]?year|12[- ]?months?|20\d\d\s*[-\u2013]\s*20\d\d)\b/i.test(t))return span(365);
  if(ctx.sub||/\b(subscription|monthly|per month|membership)\b/i.test(t))return null;
  const len=t.match(/\b(\d{1,3})\s*-?\s*(day|night|week|hour|hr)s?\b/i);
  if(len&&+len[1]>0){
    const u=len[2].toLowerCase(),n=+len[1];
    return span(u==="week"?n*7:u==="hour"||u==="hr"?Math.ceil(n/24):n);
  }
  if(/\bweekly\b/i.test(t))return span(7);
  // What it is.
  if(UTIL_INFLIGHT.test(t)||UTIL_AIR_NET.test(t))return span(1);
  if(/starlink/i.test(t)&&Math.abs(parseFloat(ctx.amount)||99)<15)return span(1);
  if(UTIL_HOME.test(t))return null;
  const trip=ctx.trip&&ctx.trip.start&&ctx.trip.end&&daysInclusive(ctx.trip.start,ctx.trip.end)<=45?ctx.trip:null;
  if(UTIL_ESIM.test(t)){
    if(trip&&date<=trip.end)return{start:date>trip.start?date:trip.start,end:trip.end};
  }else if(UTIL_ONE_DAY.test(t))return span(1);
  if(ctx.days>=1&&ctx.days<=400)return ctx.days>=28&&ctx.days<=31?null:span(Math.round(ctx.days));
  if(trip&&!UTIL_ESIM.test(t))return span(1);// bought for a trip, and not a bill
  return null;
}
// Tag windows seen so far (any tags fetch fills it), so a charge's trip dates are at hand.
const TAG_WINDOWS={};
function rememberTagWindows(rows){
  (rows||[]).forEach(r=>{if(r&&r.name&&r.start_date&&r.end_date)TAG_WINDOWS[String(r.name).toLowerCase()]={start:r.start_date,end:r.end_date}});
  return rows;
}
function tripWindow(tags){
  const w=parseTags(tags).map(t=>TAG_WINDOWS[t.toLowerCase()]).filter(Boolean);
  return w.sort((a,b)=>daysInclusive(a.start,a.end)-daysInclusive(b.start,b.end))[0]||null;
}
function getDefStart(cat,d,text,ctx){
  const u=cat==="utilities"&&d&&utilityPeriod(text,d,ctx);if(u)return u.start;
  const r=ACCRUAL_D[cat];if(!r||!d)return d;if(r==="month")return startOfMonth(d);return d}
function getDefEnd(cat,ss,text,ctx){
  const u=cat==="utilities"&&ss&&utilityPeriod(text,ss,ctx);if(u)return u.end;
  const r=ACCRUAL_D[cat];if(!r||!ss)return ss;if(r==="month")return endOfMonth(ss);return addDays(ss,r)}
// "(Auto: full month)" next to a service end field.
function autoPeriodLabel(cat,ss,text,ctx){
  const u=cat==="utilities"&&ss&&utilityPeriod(text,ss,ctx);
  if(u){const n=daysInclusive(u.start,u.end);return `(Auto: ${n} day${n===1?"":"s"})`}
  const r=ACCRUAL_D[cat];
  return r?(r==="month"?"(Auto: full month)":`(Auto: ${r} days)`):"";
}
// The same for an import row, which knows its bank text, tag, subscription and AI reading.
function rowPeriodText(c){return[c._rawDescription,c.description].filter(Boolean).join(" | ")}
function rowPeriodCtx(c){
  return{trip:tripWindow(c.tag),days:c._svcDays,amount:c.amount_usd,sub:!!(c.is_subscription||(typeof importSubOn==="function"&&importSubOn(c)))};
}
function setDefaultPeriod(c,date){
  const d=date||c.date,t=rowPeriodText(c),x=rowPeriodCtx(c);
  c.service_start=getDefStart(c.category_id,d,t,x)||d;
  c.service_end=getDefEnd(c.category_id,c.service_start,t,x)||c.service_start;
  c.service_days=daysInclusive(c.service_start,c.service_end);
  if(c.amount_usd!=null)c.daily_cost=Math.round(c.amount_usd/c.service_days*1e6)/1e6;
}
function getQuarterlyVestingPeriod(d){const dt=new Date(d+"T00:00:00"),y=dt.getFullYear(),m=dt.getMonth();if(m<3)return{start:`${y}-01-01`,end:`${y}-03-31`};if(m<6)return{start:`${y}-04-01`,end:`${y}-06-30`};if(m<9)return{start:`${y}-07-01`,end:`${y}-09-30`};return{start:`${y}-10-01`,end:`${y}-12-31`}}
function convertMMDDYYYY(s){const p=s.split("/");return`${p[2]}-${p[0].padStart(2,"0")}-${p[1].padStart(2,"0")}`}
const MONTH_NAMES=["January","February","March","April","May","June","July","August","September","October","November","December"];
function monthLabel(d){const dt=new Date(d+"T00:00:00");if(isNaN(dt))return"";return`${MONTH_NAMES[dt.getMonth()]} ${dt.getFullYear()}`}
// Rewrite a trailing "(Month YYYY)" or "- Month YYYY" suffix to match the given
// date's month. The AI tends to copy a stale month from the few-shot examples
// (e.g. "April 2026" on a June charge), so we correct it deterministically while
// preserving whichever format the model chose. No-op when no suffix is present.
function fixMonthSuffix(desc,d){
  if(!desc||!d)return desc;
  const ml=monthLabel(d);if(!ml)return desc;
  const mo="(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
  const paren=new RegExp(`\\s*\\(\\s*${mo}\\s+20\\d{2}\\s*\\)\\s*$`,"i");
  if(paren.test(desc))return desc.replace(paren,` (${ml})`);
  const dash=new RegExp(`\\s*-\\s*${mo}\\s+20\\d{2}\\s*$`,"i");
  if(dash.test(desc))return desc.replace(dash,` - ${ml}`);
  return desc;
}

function parseCSV(text){
  const s=text.charCodeAt(0)===0xFEFF?text.slice(1):text;
  const lines=[];let cur="",inQ=false;
  for(let i=0;i<s.length;i++){
    const c=s[i];
    if(c==='"'){if(inQ&&s[i+1]==='"'){cur+='"';i++}else inQ=!inQ}
    else if(c===","&&!inQ){lines.length?lines[lines.length-1].push(cur):lines.push([cur]);cur=""}
    else if((c==="\n"||(c==="\r"&&s[i+1]==="\n"))&&!inQ){
      if(c==="\r")i++;
      if(lines.length)lines[lines.length-1].push(cur);else lines.push([cur]);
      cur="";lines.push([])
    }else cur+=c;
  }
  if(cur||lines.length&&lines[lines.length-1].length)
    {if(lines.length)lines[lines.length-1].push(cur);else lines.push([cur])}
  const filtered=lines.filter(r=>r.length>1||r[0]!=="");
  if(!filtered.length)return{headers:[],rows:[]};
  const headers=filtered[0].map(v=>v.trim());
  const rows=filtered.slice(1).map(r=>{const o={};headers.forEach((hd,i)=>o[hd]=r[i]?r[i].trim():"");return o})
    .filter(r=>{const vals=Object.values(r);return vals.some(v=>v!=="")&&vals.some(v=>/\d/.test(v))});
  return{headers,rows};
}

function detectBankProfile(headers){
  for(const[k,p]of Object.entries(BANK_PROFILES))if(p.detect(headers))return{name:k,...p};
  return null;
}


function generateGroupLabel(members){
  if(!members.length)return"Linked group";
  // Prefer the primary (non-reimbursement/adjustment) transaction's description
  const secondary=/^(reimburs|cashback|reimb|bill paid|payment)/i;
  const primary=members.find(m=>!secondary.test(m.description)&&m.amount_usd>0)||members.find(m=>!secondary.test(m.description))||members[0];
  let label;
  if(members.length===2)label=primary.description;
  else{
    const descs=members.map(m=>m.description);
    const roots=descs.map(d=>d.split(/\s+/).slice(0,3).join(" ").replace(/\d{1,2}\/\d{1,2}|\d{4}|#\d+/g,"").trim());
    const freq={};roots.forEach(r=>{const k=r.toLowerCase();freq[k]=(freq[k]||0)+1});
    const sorted=Object.entries(freq).sort((a,b)=>b[1]-a[1]);
    const top=sorted[0];
    if(top[1]===members.length)label=`${primary.description} x${members.length}`;
    else if(top[1]>members.length/2)label=`${primary.description} +${members.length-1}`;
    else label=primary.description+` +${members.length-1}`;
  }
  return applyServicePeriodLabel(label,members);
}

const MONTH_ABBR=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
function fmtServiceSpan(ss,se){
  if(!ss)return"";
  const a=ss.split("-").map(Number);
  if(a.length!==3||a.some(isNaN)||a[1]<1||a[1]>12)return"";
  const start=`${MONTH_ABBR[a[1]-1]} ${a[2]}`;
  if(!se||se===ss)return start;
  const b=se.split("-").map(Number);
  if(b.length!==3||b.some(isNaN)||b[1]<1||b[1]>12)return start;
  if(a[0]===b[0]&&a[1]===b[1])return `${MONTH_ABBR[a[1]-1]} ${a[2]}-${b[2]}`;
  return `${start}-${MONTH_ABBR[b[1]-1]} ${b[2]}`;
}
function sharedServicePeriod(members){
  if(!members||!members.length)return null;
  const ss=members[0].service_start||null;
  const se=members[0].service_end||ss;
  if(!ss)return null;
  if(!members.every(m=>(m.service_start||null)===ss&&(m.service_end||m.service_start||null)===se))return null;
  return{ss,se};
}
// When a parent/group label includes a date, it must be the service period (pay
// period, stay, etc.), never the posted/bank date. Payroll posted Oct 28 for
// Jun 16-30 should read "Jun 16-30", not "Oct 16-31".
function applyServicePeriodLabel(label,members){
  if(!label)return label;
  const p=sharedServicePeriod(members);if(!p)return label;
  const span=fmtServiceSpan(p.ss,p.se);if(!span)return label;
  const mo="(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
  const range=new RegExp(`\\s+${mo}\\s+\\d{1,2}(?:\\s*[-–]\\s*(?:${mo}\\s+)?\\d{1,2})?\\s*$`,"i");
  if(range.test(label))return label.replace(range," "+span);
  if(/payroll|paycheck|payslip|\bincome\b/i.test(label))return label.replace(/\s+$/,"")+" "+span;
  return label;
}
function grpLabelKey(gid){return `grp_label_v2_${gid}`}

function normalizeMerchant(desc){
  return desc.replace(/\s*\([^)]*\)\s*$/,"").replace(/\s*-\s*(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+20\d{2}.*$/i,"").replace(/^(SQ \*|TST\*|CLIP MX\*|TCB\*)/i,"").trim().toLowerCase().split(/\s+/).slice(0,2).join(" ");
}

// Tax transaction detection (FEA-73)
const TAX_RE=/\btax\b|\birs\b|\bftb\b/i;
async function fetchAllTaxTxns(){
  const key='tax_all_'+state.view;
  let rows=dcGet(key);
  if(!rows){
    // Fetch all financial-category transactions; filter client-side by description
    rows=await sb("transactions?category_id=eq.financial&order=date.asc&select=id,date,description,amount_usd,payment_type"+ownerQS());
    rows=rows.filter(t=>TAX_RE.test(t.description));
    dcSet(key,rows);
  }
  return rows;
}

let creditNames=[];
let _linkScanDone=false;
async function fetchCreditNames(){
  if(creditNames.length)return;
  const rows=await sb("transactions?select=credit&credit=neq.&limit=5000");
  creditNames=[...new Set(rows.map(r=>r.credit).filter(Boolean))].sort();
}

function buildCreditSelect(currentVal){
  const wrap=h("div");
  const sel=h("select",{class:"inp"});
  sel.append(h("option",{value:""},"\u2014 none \u2014"));
  creditNames.forEach(n=>{const o=h("option",{value:n},n);if(n===currentVal)o.selected=true;sel.append(o)});
  sel.append(h("option",{value:"__other__"},"Other\u2026"));
  const txtInp=h("input",{class:"inp",type:"text",placeholder:"Type credit name",style:{display:"none"}});
  sel.addEventListener("change",()=>{
    if(sel.value==="__other__"){sel.style.display="none";txtInp.style.display="";txtInp.focus()}
  });
  wrap.append(sel,txtInp);
  wrap.getValue=()=>{
    if(txtInp.style.display!=="none")return txtInp.value.trim();
    return sel.value==="__other__"?"":sel.value;
  };
  wrap.reset=()=>{sel.value="";sel.style.display="";txtInp.style.display="none";txtInp.value=""};
  return wrap;
}

// ── Owner-scoped payment-account labels (multi-user separation) ──────────────
// Payment-account pickers must offer the accounts the ACTIVE person-view holds,
// not the global PTS vocabulary. PTS mixes every household member's legacy
// account names (so Shilpa sees Mark's Chase Sapphire/Bilt/etc.) AND omits
// custom accounts added in Onboarding (e.g. "Chase United Club" lives in
// accounts.label, never in PTS). Reads accounts.label scoped by ownerQS(),
// cached per active view so one render doesn't refetch. Falls back to the full
// PTS list before accounts load, or for users/views with no accounts (legacy
// single-user, Combined pre-migration). Mirrors the Ledger payment filter.
let _acctLabels=[],_cashAcctLabels=[],_acctLabelsView="\u0000",_acctLabelsFetch=null;
function acctLabelsReady(){
  const view=(typeof state!=="undefined"&&state.view)||null;
  if(_acctLabelsFetch&&_acctLabelsView===view)return _acctLabelsFetch;
  _acctLabelsView=view;_acctLabels=[];_cashAcctLabels=[]; // drop stale view's labels until refetch
  _acctLabelsFetch=sb("accounts?select=label,account_type&order=display_order"+ownerQS())
    .then(rows=>{
      _acctLabels=(rows||[]).map(r=>r.label).filter(Boolean);
      _cashAcctLabels=(rows||[]).filter(r=>r.account_type==="checking"||r.account_type==="savings").map(r=>r.label).filter(Boolean);
      return _acctLabels;
    })
    .catch(()=>{_acctLabels=[];_cashAcctLabels=[];return _acctLabels});
  return _acctLabelsFetch;
}
// Force a refetch next time (e.g. after an account is added in Onboarding).
function invalidateAcctLabels(){_acctLabels=[];_cashAcctLabels=[];_acctLabelsView="\u0000";_acctLabelsFetch=null}

// Populate a <select> with the active view's payment-account options.
// opts.selected  – a row's existing payment_type; always kept + preselected
//                  (preserves legacy values not present as accounts).
// opts.keep      – pseudo/generic values that must always appear (e.g.
//                  "Transfer", "Splitwise") even when the viewer holds no
//                  matching account.
// opts.prefer    – ordered default picks used when nothing is preselected.
// Preserves the user's current manual selection across the async refill.
// Returns the value left selected.
function fillPtSelect(sel,opts){
  opts=opts||{};
  const keep=opts.keep||[];
  let labels=_acctLabels.length?_acctLabels.slice():PTS.slice();
  for(let i=keep.length-1;i>=0;i--){const k=keep[i];if(k&&!labels.includes(k))labels.unshift(k)}
  if(opts.selected&&!labels.includes(opts.selected))labels.unshift(opts.selected);
  const prev=sel.value;
  sel.innerHTML="";
  labels.forEach(p=>sel.append(h("option",{value:p},p)));
  let want=opts.selected||null;
  if(want==null&&prev&&labels.includes(prev))want=prev;
  if(want==null&&opts.prefer)for(const p of opts.prefer){if(labels.includes(p)){want=p;break}}
  if(want==null)want=labels[0]||"";
  sel.value=want;
  return want;
}

// Populate a funding-account picker with only the active owner's cash accounts.
// No legacy fallback is used: bill payments must name a configured checking or
// savings account rather than silently assigning another household member's.
function fillCashAcctSelect(sel,selected,exclude){
  const labels=_cashAcctLabels.filter(l=>l!==exclude);
  sel.innerHTML="";
  sel.append(h("option",{value:""},"\u2014 pick checking account \u2014"));
  if(!labels.length)sel.append(h("option",{value:"",disabled:"true"},"No checking/savings accounts in this view"));
  labels.forEach(l=>sel.append(h("option",{value:l},l)));
  sel.value=selected&&labels.includes(selected)?selected:"";
  return sel.value;
}

// A transaction carries any number of tags (transactions.tags, text[]); the
// legacy tag column mirrors tags[0]. Tag inputs take comma-separated names.
function parseTags(v){
  const seen=new Set(),out=[];
  for(const raw of Array.isArray(v)?v:String(v||"").split(",")){
    const t=String(raw||"").trim(),k=t.toLowerCase();
    if(t&&!seen.has(k)){seen.add(k);out.push(t)}
  }
  return out;
}
function txnTags(t){
  if(!t)return[];
  if(Array.isArray(t.tags))return parseTags(t.tags.length?t.tags:t.tag);
  return parseTags(t.tag);
}
function fmtTags(v){return parseTags(v).join(", ")}
function tagsFilterQS(name){
  return "tags=cs."+encodeURIComponent('{"'+String(name).replace(/["\\]/g,"\\$&")+'"}');
}
async function ensureTagsExist(tags,meta){for(const t of parseTags(tags))await ensureTagExists(t,meta)}

// Shared tag autocomplete. Empty inputs show recent tags; typed text ranks
// prefix matches before other substring matches. Suggestions complete the
// last comma-separated segment and skip tags already in the input.
let _tagCatalogPromise=null;
function invalidateTagCatalog(){_tagCatalogPromise=null}
function tagCatalog(){
  if(!_tagCatalogPromise)_tagCatalogPromise=sb("tags?select=name,start_date,end_date&order=start_date.desc.nullslast")
    .then(rows=>{
      rememberTagWindows(rows);
      const seen=new Set();
      return(rows||[]).filter(t=>{
        const key=(t.name||"").trim().toLowerCase();
        if(!key||seen.has(key))return false;
        seen.add(key);return true;
      });
    }).catch(()=>[]);
  return _tagCatalogPromise;
}
function attachTagSuggestions(input){
  if(!input||input.dataset.tagSuggestions)return input;
  input.dataset.tagSuggestions="1";
  input.setAttribute("autocomplete","off");
  let menu=null,renderSeq=0,active=-1,blurTimer=null,choosing=false,inline=false;
  function hide(){
    if(menu){menu.remove();menu=null}
    window.removeEventListener("resize",hide);
    window.removeEventListener("scroll",hide,true);
    if(window.visualViewport)window.visualViewport.removeEventListener("resize",reveal);
    active=-1;
  }
  // Phones: the on-screen keyboard covers the bottom of the page without
  // changing innerHeight, so the chip row is scrolled above the visual viewport.
  function reveal(){
    const vv=window.visualViewport;
    if(!menu||!vv)return;
    const r=menu.getBoundingClientRect(),over=r.bottom+8-(vv.offsetTop+vv.height);
    if(over<=0)return;
    let el=menu.parentElement;
    while(el&&el!==document.body){
      const oy=getComputedStyle(el).overflowY;
      if((oy==="auto"||oy==="scroll")&&el.scrollHeight>el.clientHeight){el.scrollTop+=over;return}
      el=el.parentElement;
    }
    window.scrollBy(0,over);
  }
  function place(){
    if(!menu)return;
    const r=input.getBoundingClientRect(),gap=4;
    menu.style.left=Math.max(8,Math.min(r.left,window.innerWidth-menu.offsetWidth-8))+"px";
    const below=window.innerHeight-r.bottom-gap;
    menu.style.top=(below>=Math.min(menu.offsetHeight,220)?r.bottom+gap:Math.max(8,r.top-menu.offsetHeight-gap))+"px";
  }
  function segments(){
    const v=input.value||"",i=v.lastIndexOf(",");
    return{head:i<0?"":v.slice(0,i+1),cur:(i<0?v:v.slice(i+1)).trim()};
  }
  function choose(name){
    choosing=true;
    try{
      const{head}=segments();
      input.value=head?head.trimEnd()+" "+name:name;
      input.dispatchEvent(new Event("input",{bubbles:true}));
      input.dispatchEvent(new Event("change",{bubbles:true}));
    }finally{choosing=false}
    hide();input.focus();
  }
  function setActive(next){
    if(!menu)return;
    const options=[...menu.querySelectorAll("button")];
    if(!options.length)return;
    active=(next+options.length)%options.length;
    options.forEach((el,i)=>el.style.background=i===active?"rgba(74,111,165,0.28)":"transparent");
    options[active].scrollIntoView({block:"nearest"});
  }
  async function render(){
    const seq=++renderSeq,{head,cur}=segments(),q=cur.toLowerCase();
    const taken=new Set(parseTags(head).map(t=>t.toLowerCase()));
    const tags=(await tagCatalog()).filter(t=>!taken.has((t.name||"").toLowerCase()));
    if(seq!==renderSeq||document.activeElement!==input)return;
    const matching=q
      ?tags.filter(t=>(t.name||"").toLowerCase().startsWith(q))
        .concat(tags.filter(t=>{const n=(t.name||"").toLowerCase();return!n.startsWith(q)&&n.includes(q)}))
      :tags;
    const mobile=isMobile();
    const visible=matching.slice(0,mobile?10:6);
    hide();
    if(!visible.length)return;
    inline=mobile;
    if(mobile){
      menu=h("div",{class:"tag-chips"});
      visible.forEach(t=>menu.append(h("button",{type:"button",class:"tag-chip",onMousedown:e=>e.preventDefault(),onClick:()=>choose(t.name)},t.name)));
      const ps=input.parentElement&&getComputedStyle(input.parentElement);
      if(ps&&ps.display.includes("flex")&&!ps.flexDirection.startsWith("column"))input.parentElement.after(menu);
      else input.after(menu);
      reveal();
      if(window.visualViewport)window.visualViewport.addEventListener("resize",reveal);
      return;
    }
    menu=h("div",{style:{position:"fixed",zIndex:"10020",minWidth:Math.max(180,input.getBoundingClientRect().width)+"px",maxWidth:"calc(100vw - 16px)",maxHeight:"220px",overflowY:"auto",background:"#17191d",border:"1px solid rgba(255,255,255,0.13)",borderRadius:"7px",boxShadow:"0 10px 28px rgba(0,0,0,0.45)",padding:"4px"}});
    menu.append(h("div",{style:{padding:"4px 8px 3px",fontSize:"9px",textTransform:"uppercase",letterSpacing:"0.06em",color:"rgba(255,255,255,0.3)"}},q?"Matching tags":"Recent tags"));
    visible.forEach(t=>{
      const btn=h("button",{type:"button",style:{display:"block",width:"100%",border:"0",borderRadius:"5px",background:"transparent",color:"rgba(255,255,255,0.8)",fontFamily:"var(--sans)",fontSize:"12px",padding:"8px",textAlign:"left",cursor:"pointer"},onMouseenter:()=>{
        const options=[...menu.querySelectorAll("button")];setActive(options.indexOf(btn));
      },onMousedown:e=>{e.preventDefault();choose(t.name)}},t.name);
      menu.append(btn);
    });
    document.body.append(menu);place();
    window.addEventListener("resize",hide);
    window.addEventListener("scroll",hide,true);
  }
  input.addEventListener("focus",()=>{clearTimeout(blurTimer);render()});
  input.addEventListener("input",()=>{if(!choosing)render()});
  input.addEventListener("blur",()=>{blurTimer=setTimeout(hide,inline?250:120)});
  input.addEventListener("keydown",e=>{
    if(e.key==="ArrowDown"){e.preventDefault();if(!menu)render();else setActive(active+1)}
    else if(e.key==="ArrowUp"){e.preventDefault();if(menu)setActive(active-1)}
    else if(e.key==="Enter"&&menu&&active>=0){e.preventDefault();const btn=menu.querySelectorAll("button")[active];if(btn)choose(btn.textContent)}
    else if(e.key==="Escape")hide();
  });
  return input;
}

// Description autocomplete for New Transaction. Empty field shows recent unique
// descriptions from the active view; typed text searches the ledger and ranks
// prefix matches first. Each row shows category / date / payment so you can
// copy how a similar item was entered.
let _descRecentPromise=null,_descRecentKey="";
function invalidateDescSuggestions(){_descRecentPromise=null;_descRecentKey=""}
function descSuggestionScope(){return typeof ownerQS==="function"?ownerQS():""}
function uniqDescriptions(rows,limit){
  const seen=new Set(),out=[];
  for(const r of rows||[]){
    const description=(r.description||"").trim();
    if(!description)continue;
    const key=description.toLowerCase();
    if(seen.has(key))continue;
    seen.add(key);
    out.push({description,category_id:r.category_id||"",date:r.date||"",payment_type:r.payment_type||""});
    if(out.length>=limit)break;
  }
  return out;
}
async function fetchDescSuggestions(q){
  const qs=descSuggestionScope();
  const limit=q?80:150;
  let path=`transactions?select=description,category_id,date,payment_type&order=date.desc&limit=${limit}${qs}`;
  if(q)path+=`&description=ilike.*${encodeURIComponent(q)}*`;
  else{
    const key=qs+"|"+limit;
    if(_descRecentPromise&&_descRecentKey===key)return _descRecentPromise;
    _descRecentKey=key;
    _descRecentPromise=sb(path).then(rows=>uniqDescriptions(rows,8)).catch(()=>[]);
    return _descRecentPromise;
  }
  const rows=await sb(path);
  const items=uniqDescriptions(rows,8);
  const ql=q.toLowerCase();
  items.sort((a,b)=>{
    const as=a.description.toLowerCase().startsWith(ql)?0:1;
    const bs=b.description.toLowerCase().startsWith(ql)?0:1;
    if(as!==bs)return as-bs;
    return 0;
  });
  return items;
}
function attachDescriptionSuggestions(input,opts){
  if(!input||input.dataset.descSuggestions)return input;
  input.dataset.descSuggestions="1";
  input.setAttribute("autocomplete","off");
  opts=opts||{};
  let menu=null,renderSeq=0,active=-1,blurTimer=null,choosing=false,visible=[],timer=null;
  function hide(){
    if(menu){menu.remove();menu=null}
    window.removeEventListener("resize",hide);
    window.removeEventListener("scroll",hide,true);
    active=-1;visible=[];
  }
  function place(){
    if(!menu)return;
    const r=input.getBoundingClientRect(),gap=4;
    menu.style.left=Math.max(8,Math.min(r.left,window.innerWidth-menu.offsetWidth-8))+"px";
    const below=window.innerHeight-r.bottom-gap;
    menu.style.top=(below>=Math.min(menu.offsetHeight,260)?r.bottom+gap:Math.max(8,r.top-menu.offsetHeight-gap))+"px";
  }
  function choose(row){
    choosing=true;
    try{
      input.value=row.description;
      input.dispatchEvent(new Event("input",{bubbles:true}));
      input.dispatchEvent(new Event("change",{bubbles:true}));
      if(typeof opts.onChoose==="function")opts.onChoose(row);
    }finally{choosing=false}
    hide();input.focus();
  }
  function setActive(next){
    if(!menu)return;
    const options=[...menu.querySelectorAll("button")];
    if(!options.length)return;
    active=(next+options.length)%options.length;
    options.forEach((el,i)=>el.style.background=i===active?"rgba(74,111,165,0.28)":"transparent");
    options[active].scrollIntoView({block:"nearest"});
  }
  async function render(){
    const seq=++renderSeq,q=(input.value||"").trim();
    let items=[];
    try{items=await fetchDescSuggestions(q)}catch(e){items=[]}
    if(seq!==renderSeq||document.activeElement!==input)return;
    hide();
    if(!items.length)return;
    visible=items;
    menu=h("div",{style:{position:"fixed",zIndex:"10020",minWidth:Math.max(240,input.getBoundingClientRect().width)+"px",maxWidth:"min(420px, calc(100vw - 16px))",maxHeight:"260px",overflowY:"auto",background:"#17191d",border:"1px solid rgba(255,255,255,0.13)",borderRadius:"7px",boxShadow:"0 10px 28px rgba(0,0,0,0.45)",padding:"4px"}});
    menu.append(h("div",{style:{padding:"4px 8px 3px",fontSize:"9px",textTransform:"uppercase",letterSpacing:"0.06em",color:"rgba(255,255,255,0.3)"}},q?"Matching descriptions":"Recent descriptions"));
    items.forEach((row,idx)=>{
      const meta=[row.category_id,row.date?fmtD(row.date):"",row.payment_type].filter(Boolean).join(" \u00b7 ");
      const btn=h("button",{type:"button",style:{display:"block",width:"100%",border:"0",borderRadius:"5px",background:"transparent",color:"rgba(255,255,255,0.85)",fontFamily:"var(--sans)",fontSize:"12px",padding:"8px",textAlign:"left",cursor:"pointer"},onMouseenter:()=>setActive(idx),onMousedown:e=>{e.preventDefault();choose(row)}});
      btn.append(h("div",{style:{overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}},row.description));
      if(meta)btn.append(h("div",{style:{fontSize:"10px",color:"rgba(255,255,255,0.35)",marginTop:"2px"}},meta));
      menu.append(btn);
    });
    document.body.append(menu);place();
    window.addEventListener("resize",hide);
    window.addEventListener("scroll",hide,true);
  }
  function scheduleRender(){
    clearTimeout(timer);
    timer=setTimeout(render,(input.value||"").trim()?140:0);
  }
  input.addEventListener("focus",()=>{clearTimeout(blurTimer);scheduleRender()});
  input.addEventListener("input",()=>{if(!choosing)scheduleRender()});
  input.addEventListener("blur",()=>{blurTimer=setTimeout(hide,120)});
  input.addEventListener("keydown",e=>{
    if(e.key==="ArrowDown"){e.preventDefault();if(!menu)render();else setActive(active+1)}
    else if(e.key==="ArrowUp"){e.preventDefault();if(menu)setActive(active-1)}
    else if(e.key==="Enter"&&menu&&active>=0){e.preventDefault();if(visible[active])choose(visible[active])}
    else if(e.key==="Escape")hide();
  });
  return input;
}

function h(tag,attrs,...rest){
  const el=document.createElement(tag);
  if(attrs)for(const[k,v]of Object.entries(attrs)){if(k==="style"&&typeof v==="object")Object.assign(el.style,v);else if(k==="dataset"&&typeof v==="object")Object.assign(el.dataset,v);else if(k.startsWith("on"))el.addEventListener(k.slice(2).toLowerCase(),v);else el.setAttribute(k,v)}
  const children=rest.length>1?rest:rest[0];
  if(children!=null){if(Array.isArray(children))children.forEach(c=>{if(c!=null)el.append(typeof c==="string"?document.createTextNode(c):c)});else if(typeof children==="string")el.textContent=children;else el.append(children)}
  return el;
}

// Global undo toast
let _undoTimer=null;
function showUndo(label,undoFn){
  document.querySelector('.undo-toast')?.remove();
  if(_undoTimer)clearTimeout(_undoTimer);
  const toast=h("div",{class:"undo-toast"});
  toast.append(h("span",{},label));
  const btn=h("button",{onClick:async()=>{
    btn.disabled=true;btn.textContent="Undoing...";
    try{await undoFn();toast.remove()}
    catch(e){btn.textContent="Failed";setTimeout(()=>toast.remove(),2000)}
  }},"Undo");
  const dismiss=h("button",{class:"undo-dismiss",onClick:()=>{if(_undoTimer)clearTimeout(_undoTimer);toast.remove()}},"\u2715");
  toast.append(btn,dismiss);
  document.body.append(toast);
  if(typeof flashSaved==="function")flashSaved(toast);
  _undoTimer=setTimeout(()=>toast.remove(),10000);
}

// Chart instances to destroy before recreating
let charts={};
function makeChart(id,cfg){if(charts[id]){charts[id].destroy()}const ctx=document.getElementById(id);if(!ctx)return null;charts[id]=new Chart(ctx,cfg);return charts[id]}
function bindChartDoubleClick(id,onIndex){const canvas=document.getElementById(id);if(!canvas)return;canvas.ondblclick=e=>{const chart=charts[id];if(!chart)return;const pts=chart.getElementsAtEventForMode(e,"index",{intersect:false},true);if(pts.length)onIndex(pts[0].index,e)}}

// Payslip PDF parsing (FEA-45)
