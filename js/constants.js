
const PARENT_CATS=["entertainment","food","home","health","personal","transportation","utilities","financial","other"];
const SUB_MAP={entertainment:["accommodation","games"],food:["groceries","restaurant"],home:["rent","furniture"],personal:["clothes","tech"]};
const CC={entertainment:"#E07A5F",accommodation:"#D4726A",games:"#C4625A",food:"#F2CC8F",groceries:"#E9C46A",restaurant:"#D4A373",home:"#4A6FA5",rent:"#3A5F95",furniture:"#5A7FB5",health:"#CB997E",personal:"#3D405B",clothes:"#8B687F",tech:"#9B8EA0",transportation:"#81B29A",utilities:"#6B9AC4",financial:"#A8DADC",other:"#7B6D8D",income:"#2A9D8F",investment:"#264653",adjustment:"#B0BEC5"};
const BUDGET_TARGETS={
  2019:{entertainment:4,accommodation:0,games:0,food:6,groceries:2.5,restaurant:3.5,home:25,rent:23.5,furniture:1.5,health:2.5,personal:3,clothes:1.5,tech:1.5,transportation:2.5,utilities:1.5,financial:0.5,other:1,_expenses:46,_savings:54},
  2020:{entertainment:2,accommodation:0,games:0,food:6,groceries:2.5,restaurant:3.5,home:25,rent:23.5,furniture:1.5,health:2.5,personal:3,clothes:1.5,tech:1.5,transportation:1.5,utilities:1.5,financial:0.5,other:1,_expenses:43,_savings:57},
  2021:{entertainment:4,accommodation:0,games:0,food:8,groceries:3.5,restaurant:4.5,home:25,rent:23.5,furniture:1.5,health:6,personal:3,clothes:1.5,tech:1.5,transportation:2.5,utilities:1.5,financial:0.5,other:1,_expenses:51.5,_savings:48.5},
  2022:{entertainment:5,accommodation:0,games:0,food:7,groceries:3,restaurant:4,home:21.5,rent:20,furniture:1.5,health:3,personal:2,clothes:1,tech:1,transportation:4,utilities:2,financial:0,other:1,_expenses:45.5,_savings:54.5},
  2023:{entertainment:8,accommodation:0,games:0,food:7,groceries:2,restaurant:5,home:21,rent:20,furniture:1,health:4,personal:2,clothes:1,tech:1,transportation:5,utilities:2,financial:0,other:1,_expenses:50,_savings:50},
  2024:{entertainment:7,accommodation:0,games:0,food:6,groceries:1,restaurant:5,home:19,rent:18,furniture:1,health:4,personal:3,clothes:1.5,tech:1.5,transportation:5,utilities:2,financial:0,other:1,_expenses:47,_savings:53},
  2025:{entertainment:7,accommodation:0,games:0,food:6,groceries:1,restaurant:5,home:19,rent:18,furniture:1,health:4,personal:3,clothes:1.5,tech:1.5,transportation:5,utilities:2,financial:0,other:1,_expenses:47,_savings:53}
};
const _budgetCache={};
function budgetTargetsFallback(year){
  const y=Number(year);
  if(BUDGET_TARGETS[y])return{...BUDGET_TARGETS[y]};
  const prior=Object.keys(BUDGET_TARGETS).map(Number).filter(k=>k<=y).sort((a,b)=>b-a);
  return{...BUDGET_TARGETS[prior[0]||2025]};
}
// Loads a year's targets from disciplan.budget_targets (the same rows the
// newsletter reads), falling back to the seeded map above when the table is
// empty. Any pre-existing localStorage overrides migrate into the table once.
async function ensureBudgetTargets(year){
  const y=Number(year);
  if(_budgetCache[y])return _budgetCache[y];
  let bgt=budgetTargetsFallback(y);
  try{
    const rows=await sb("budget_targets?year=eq."+y+"&select=category_id,pct_of_income"+householdQS());
    if(rows&&rows.length){
      bgt={...bgt};
      for(const r of rows)bgt[r.category_id]=parseFloat(r.pct_of_income);
    }
    const lsKey="budgetTargets_"+y;
    const saved=localStorage.getItem(lsKey);
    if(saved){
      try{
        bgt={...bgt,...JSON.parse(saved)};
        await saveBudgetTargets(year,bgt);
      }catch(e){}
    }
  }catch(e){}
  _budgetCache[y]=bgt;
  return bgt;
}
// Device-local last resort: keeps only the diff vs the seeded map, exactly as
// targets were stored before they moved to the database.
function stashBudgetTargetsLocally(year,bgt){
  const base=budgetTargetsFallback(year);
  const diff={};
  for(const k of Object.keys(bgt)){if(bgt[k]!==base[k])diff[k]=bgt[k]}
  if(Object.keys(diff).length)localStorage.setItem("budgetTargets_"+year,JSON.stringify(diff));
  else localStorage.removeItem("budgetTargets_"+year);
}
async function saveBudgetTargets(year,bgt){
  const y=Number(year);
  _budgetCache[y]={...bgt};
  if(currentHousehold==null)return stashBudgetTargetsLocally(y,bgt);
  const rows=Object.entries(bgt)
    .filter(([,v])=>v!=null&&!isNaN(v))
    .map(([k,v])=>({year:y,category_id:k,pct_of_income:v,household_id:currentHousehold}));
  if(!rows.length)return;
  try{
    await sb("budget_targets?on_conflict=household_id,year,category_id",{
      method:"POST",
      headers:{"Prefer":"resolution=merge-duplicates,return=minimal"},
      body:JSON.stringify(rows)
    });
    localStorage.removeItem("budgetTargets_"+y);
  }catch(e){
    console.warn("saveBudgetTargets",e);
    stashBudgetTargetsLocally(y,bgt);
  }
}
const ML=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const TCOLS=["#4A6FA5","#E07A5F","#81B29A","#F2CC8F","#3D405B","#D4A373","#9B8EA0","#6B9AC4","#CB997E","#8B687F"];
const CATS_LIST=[{id:"entertainment",l:"Entertainment (other)"},{id:"accommodation",l:"Accommodation"},{id:"games",l:"Games"},{id:"food",l:"Food (other)"},{id:"groceries",l:"Groceries"},{id:"restaurant",l:"Restaurant"},{id:"home",l:"Home (other)"},{id:"rent",l:"Rent"},{id:"furniture",l:"Furniture"},{id:"health",l:"Health"},{id:"personal",l:"Personal (other)"},{id:"clothes",l:"Clothes"},{id:"tech",l:"Tech"},{id:"transportation",l:"Transportation"},{id:"utilities",l:"Utilities"},{id:"financial",l:"Financial"},{id:"other",l:"Other"},{id:"income",l:"Income"},{id:"investment",l:"Investment"},{id:"adjustment",l:"Adjustment"}];
const PTS=["AMEX","AMEX Chequing","AMEX Rose Gold","AMEX US","Air Canada","Amazon","Apple","Bilt","Capital One","Cash","Charles Schwab","Chase Aeroplan","Chase Chequing","Chase Freedom","Chase Sapphire","Chase Savings","Chase United","Clipper","Fidelity","First Republic","HSA Invest","HealthEquity FSA","HealthEquity HSA","Home Trust","Kraken","Poker Stars","Presto","Rakuten","Splitwise","TD Chequing","TD Debit","TD Savings","TD TFSA","TD Visa","Transfer","Uber","Vanguard","Venmo","Venmo Credit","WageWorks","Walmart","Wealthsimple","Wells Fargo Checking","Wells Fargo Savings","eTrade","eTrade IRA"];
const CURS=["USD","CAD","EUR","GBP","JPY","MXN","INR","TND","CZK","TRY"];
const DFX={USD:1,CAD:0.73,EUR:1.08,GBP:1.26,JPY:0.0067,CZK:0.043,TRY:0.031,MXN:0.058,TND:0.32,INR:0.012};
async function fetchLiveFX(){
  try{
    const r=await fetch("https://api.frankfurter.dev/latest?from=USD");
    if(!r.ok)return;
    const d=await r.json();
    for(const[cur,rate]of Object.entries(d.rates)){if(DFX[cur]!==undefined&&rate>0)DFX[cur]=Math.round(1/rate*1e6)/1e6}
    DFX._live=d.date;
  }catch(e){/* silent fallback to defaults */}
}
const ACCRUAL_D={groceries:7,clothes:365,tech:730,furniture:730,rent:"month",utilities:"month"};
const BANK_PROFILES={chase:{detect:hd=>hd.includes("Transaction Date")&&hd.includes("Post Date")&&hd.includes("Memo"),columns:{date:"Transaction Date",description:"Description",amount:"Amount",bankCategory:"Category",type:"Type"},transformAmount:a=>-a,skipTypes:[],currency:"USD"},chase_checking:{detect:hd=>hd.includes("Posting Date")&&hd.includes("Details")&&hd.includes("Balance"),columns:{date:"Posting Date",description:"Description",amount:"Amount",bankCategory:"_none_",type:"Type"},transformAmount:a=>Math.abs(a),skipTypes:[],currency:"USD",isCheckingAccount:true,
  // Mark's Chase checking activity export. Paychecks are imported from paystubs.
  // Card bill pays belong to the card import and are flagged when that side is
  // missing. ATM withdrawals and cash moving between accounts are transfers.
  classifyRow:(row,rawAmt)=>{
    const d=row.Description||"";
    const u=d.toUpperCase();
    const t=(row.Type||"").toUpperCase();
    const zelle=d.match(/Zelle payment (to|from)\s+(.+)$/i);
    let bill=null;
    if(t==="LOAN_PMT"||/PAYMENT TO CHASE CARD ENDING/.test(u)||/CHASE CREDIT CRD\s+(AUTOPAY|EPAY|RETRY PYMT)/.test(u))bill="Chase Card Payment";
    else if(/AMERICAN EXPRESS ACH PMT/.test(u))bill="AMEX Payment";
    else if(/APPLECARD GSBANK/.test(u))bill="Apple Card Payment";
    else if(/WF CREDIT CARD\s+AUTO PAY/.test(u))bill="Wells Fargo Card Payment";
    else if(/WELLS FARGO CARD|BILT CARD|ORIG CO NAME:BILT/.test(u))bill="Bilt Payment";
    if(bill)return{_skip:"CC payment (logged via card import)",_desc:bill};
    if(/PAYROLL/.test(u)&&/PINTEREST|GOOGLE/.test(u))return{_payrollSkip:true};
    let to=null,desc=null;
    if(t==="ATM"||/ATM WITHDRAW/.test(u)){to="Cash";desc="ATM Withdrawal"}
    else if(/VENMO\s+CASHOUT/.test(u)){to="Venmo";desc="Venmo Cashout"}
    else if(/VENMO\s+PAYMENT/.test(u)){to="Venmo";desc="Venmo Payment"}
    else if(/SPLITWISE/.test(u)){to="Splitwise";desc="Splitwise"}
    else if(zelle||t==="CHASE_TO_PARTNERFI"||t==="PARTNERFI_TO_CHASE"||t==="QUICKPAY_DEBIT"||t==="QUICKPAY_CREDIT"){
      to="";
      if(zelle){
        const words=zelle[2].trim().split(/\s+/);
        const name=[];
        for(const w of words){if(/\d/.test(w)||(w.length>=8&&/[A-Z]{2,}[a-z]/.test(w)))break;name.push(w)}
        const titled=name.join(" ").toLowerCase().replace(/\b[a-z]/g,c=>c.toUpperCase());
        desc=(zelle[1].toLowerCase()==="to"?"Zelle to ":"Zelle from ")+(titled||"Zelle");
      }else desc="Zelle";
    }
    else if(t==="CHECK_DEPOSIT"||/REMOTE ONLINE DEPOSIT/.test(u)){to="";desc="Check Deposit"}
    else if(/PAYPAL/.test(u)&&(/RAKUTEN/.test(u)||(/TRANSFER|INST XFER/.test(u)&&!/PURCHASE/.test(u)&&rawAmt>0))){to="Rakuten";desc="Rakuten Payout"}
    else if(/PAYPAL\s+TRANSFER/.test(u)){to="";desc="PayPal Transfer"}
    else if(/WISE INC/.test(u)||(/REAL TIME TRANSFER/.test(u)&&/WISE/.test(u))){to="";desc="Wise Transfer"}
    if(to!==null)return{_transfer:true,_transferTo:to,_desc:desc};
    if(rawAmt>0)return{_income:true};
    return null;
  }},amex:{detect:hd=>hd.includes("Date")&&hd.includes("Description")&&hd.includes("Amount")&&(hd.includes("Category")||hd.includes("Extended Details")),columns:{date:"Date",description:"Description",amount:"Amount",bankCategory:"Category",type:"_none_"},transformAmount:a=>a,skipTypes:[],currency:"USD",detectPayment:row=>/^AUTOPAY|^ONLINE PAYMENT/i.test(row.Description||""),detectCredit:row=>/AMEX.*Credit/i.test(row.Description||"")},apple:{detect:hd=>hd.includes("Transaction Date")&&hd.includes("Clearing Date")&&hd.includes("Amount (USD)"),columns:{date:"Transaction Date",description:"Description",amount:"Amount (USD)",bankCategory:"Category",type:"Type"},transformAmount:a=>a,skipTypes:[],currency:"USD"},bilt:{detect:hd=>hd.includes("Transaction Date")&&hd.includes("Posted Date")&&!hd.includes("Memo")&&!hd.includes("Post Date"),columns:{date:"Transaction Date",description:"Description",amount:"Amount",bankCategory:"_none_",type:"_none_"},transformAmount:a=>a,skipTypes:[],currency:"USD",detectPayment:row=>/payment/i.test(row.Description||"")&&parseFloat(row.Amount)<0,detectRent:row=>/housing/i.test(row.Description||"")&&parseFloat(row.Amount)>0},bilt_legacy:{detect:hd=>hd.some(h=>/^\d{2}\/\d{2}\/\d{4}$/.test(h))&&hd.includes("*"),reparse:text=>parseCSV("Date,Amount,Flag,Empty,Description\n"+text),columns:{date:"Date",description:"Description",amount:"Amount",bankCategory:"_none_",type:"_none_"},transformAmount:a=>-a,skipTypes:[],currency:"USD",detectPayment:row=>/AUTOMATIC PAYMENT/i.test(row.Description||"")},
wells_fargo:{detect:hd=>hd.includes("DESCRIPTION")&&hd.includes("AMOUNT")&&hd.includes("CHECK #")&&hd.includes("STATUS"),columns:{date:"DATE",description:"DESCRIPTION",amount:"AMOUNT",bankCategory:"_none_",type:"_none_"},transformAmount:a=>Math.abs(a),skipTypes:[],currency:"USD",isCheckingAccount:true,
  // Returns a classification intent for a WF Checking/Savings row, or null to fall
  // through to the default AI-categorized expense path. See transformCSVRow.
  classifyRow:(row,rawAmt)=>{
    const d=(row.DESCRIPTION||"").toUpperCase();
    // CC payments — owned by the card-statement import; skip here (findCCImportMatches
    // later flags whether the card side is already in the ledger).
    if(row._cardPayment||/CHASE CREDIT CRD\s+(EPAY|AUTOPAY|RETRY PYMT)|BILT CARD\s+PMT|AMEX EPAYMENT|AMERICAN EXPRESS/.test(d))return{_skip:"CC payment (logged via card import)"};
    // Pronto/TAV payroll — captured by the payslip import; skip (net verified separately).
    if(/TAV EMPLOYER\s+PAYROLL|PRONTO\s*AI?\s+PAYROLL/.test(d))return{_payrollSkip:true};
    // Account-to-account transfers / withdrawals — paired as a financial swap.
    let to=null;
    if(/ONLINE TRANSFER/.test(d)&&(/SAVINGS/.test(d)||/WAY2SAVE/.test(d)))to="Wells Fargo Savings";
    else if(/ONLINE TRANSFER/.test(d)&&/CHECKING/.test(d))to="Wells Fargo Checking";
    else if(/ATM WITHDRAW/.test(d)&&!/FEE/.test(d))to="Cash";
    else if(/SCHWAB BROKERAGE/.test(d))to="Charles Schwab";
    else if(/VENMO\s+(PAYMENT|CASHOUT)/.test(d))to="Venmo";
    else if(/SPLITWISE/.test(d))to="Splitwise";
    else if(/PAYPAL/.test(d)&&!/PURCHASE/.test(d)&&(/RAKUTEN/.test(d)||(/TRANSFER|INST XFER/.test(d)&&rawAmt>0)))to="Rakuten";
    else if(/MORGAN STANLEY/.test(d))to=""; // unknown investment account — user picks
    else if(/WIRE TRANS|^WT \d/.test(d))to=""; // user picks counter-account
    if(to!==null)return{_transfer:true,_transferTo:to,_desc:to==="Rakuten"?"Rakuten Payout":null};
    // Income deposits (Google payroll, interest, IRS tax refund).
    if(/GOOGLE LLC\s+PAYROLL|INTEREST PAYMENT|IRS\s+TREAS.*TAX REF/.test(d))return{_income:true};
    // Zelle (either direction) — parked in "other" until per-payment context is added.
    if(/ZELLE (FROM|TO)/.test(d))return{_zelle:true};
    // Any other inflow defaults to income (correct sign); outflows fall through to expense.
    if(rawAmt>0)return{_income:true};
    return null;
  }},
// Schwab Investor Checking. Bank feed only (no CSV layout, so detect never matches):
// a debit/ATM account. Withdrawals fall through to the AI expense path, the month-end
// ATM fee rebate is a financial credit (the feed links it to the month's largest
// withdrawal), interest is income, and moves between Schwab accounts are skipped.
schwab:{detect:()=>false,columns:{date:"Date",description:"Description",amount:"Amount",bankCategory:"_none_",type:"_none_"},transformAmount:a=>Math.abs(a),skipTypes:[],currency:"USD",isCheckingAccount:true,
  classifyRow:(row,rawAmt)=>{
    const d=(row.Description||"").toUpperCase();
    if(/FUNDS\s+TRANSFER\s+(FROM|TO)\s+BROKERAGE/.test(d))return{_skip:"Transfer between Schwab accounts"};
    if(/ATM\s+(FEE\s+)?REBATE/.test(d))return{_income:true,_category:"financial",_desc:"Schwab ATM Fee Rebate"};
    if(/INTEREST\s+PAID/.test(d))return{_income:true,_desc:"Schwab Interest Paid"};
    if(rawAmt>0)return{_income:true};
    return null;
  }}};
// employerMatch maps the employer name Claude reads off an unrecognized stub to a
// profile; an employer that matches none is blocked until a profile is added here.
const PAYSLIP_PROFILES={pinterest:{detect:t=>t.includes("Pinterest, Inc.")&&t.includes("Pay Period Begin"),employerMatch:/pinterest/i,company:"Pinterest",incomeItems:["Regular Salary Pay","Connectivity Reimbursement","GTL","Wellness Reimbursement","Home Office Setup Stipend","Sign on Bonus"],rsuIndicators:["RSU Gain"],postTaxExclude:["401(k) After-tax Deferral","RSU Gain Offset"],benefitEarnings:["GTL"]},
  // Rippling-generated stubs for Shilpa. PRONTO.AI is the employer; TAV EMPLOYER, LP is
  // its PEO/employer-of-record — both are the same income source, labeled "Pronto".
  pronto:{detect:t=>/rippling\.com/i.test(t)&&/PRONTO\.AI|TAV EMPLOYER/i.test(t),employerMatch:/pronto|tav employer/i,company:"Pronto",bank:"Wells Fargo Checking",k401Account:"Fidelity"}};
const CC_PAY_NAMES={"Chase Sapphire":["Bill Paid: Chase Sapphire","Chase Sapphire Bill Payment"],"Chase United":["Bill Paid: Chase United","Chase United Bill Payment"],"Chase Freedom":["Bill Paid: Chase Freedom","Chase Freedom Bill Payment"],"Chase Aeroplan":["Bill Paid: Chase Aeroplan","Chase Aeroplan Bill Payment"],"AMEX Rose Gold":["Bill Paid: AMEX Rose Gold","Amex Rose Gold Bill Payment"],"Bilt":["Bill Paid: Bilt","Bilt Card Payment"],"Apple":["Bill Paid: Apple","Apple Bill Payment"],"Venmo Credit":["Bill Paid: Venmo","Venmo Bill Payment"],"Capital One":["Bill Paid: Capital One","Capital One Bill Payment"],"Uber":["Bill Paid: Uber","Uber Bill Payment"]};
const CHASE_CAT_MAP={"Food & Drink":"restaurant","Groceries":"groceries","Travel":"transportation","Entertainment":"entertainment","Shopping":"personal","Bills & Utilities":"utilities","Health & Wellness":"health","Home":"home","Gas":"transportation","Personal":"personal"};
const AMEX_CAT_MAP={"Restaurant-Restaurant":"restaurant","Restaurant-Bar & Café":"restaurant","Merchandise & Supplies-Groceries":"groceries","Merchandise & Supplies-Department Stores":"personal","Merchandise & Supplies-Mail Order":"personal","Merchandise & Supplies-Internet Purchase":"personal","Transportation-Fuel":"transportation","Transportation-Taxis & Coach":"transportation","Transportation-Transit":"transportation","Transportation-Parking":"transportation","Transportation-Other":"transportation","Entertainment-General Attractions":"entertainment","Entertainment-Ticketing":"entertainment","Travel-Airline":"transportation","Travel-Lodging":"accommodation","Travel-Other":"transportation","Business Services-Health Care":"health","Fees & Adjustments-Fees & Adjustments":"financial","Communications-Cable & Internet":"utilities","Communications-Telephone":"utilities"};
const SPLIT_PRESETS=[{label:"100%",value:1},{label:"50%",value:0.5},{label:"33%",value:1/3},{label:"25%",value:0.25},{label:"Custom",value:null},{label:"Manual",value:"manual"}];
const PF_ACM={us_equity:{label:"US Equity",color:"#4A6FA5",target:70},intl_equity:{label:"International",color:"#81B29A",target:10},crypto:{label:"Crypto",color:"#E07A5F",target:5},balanced:{label:"Balanced",color:"#F2CC8F",target:5},money_market:{label:"Money Market",color:"#6B9AC4",target:5},target_date:{label:"Target Date",color:"#9B8EA0",target:5}};
const PF_ATL={retirement_401k:"401(k)",retirement_ira:"IRA",brokerage:"Brokerage",tax_free:"Tax-Free",hsa:"HSA",rsu:"RSU",crypto:"Crypto"};
const PF_ACCT_ANN_OVERRIDE={schwab_401k:7.3,vanguard_401k:null};

