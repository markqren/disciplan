#!/usr/bin/env node
// Checks the bank feed adapter (js/bank-feed.js) against the real profiles and
// transformCSVRow. Run: node scripts/verify-bank-feed-adapter.js
const vm=require("vm"),fs=require("fs"),path=require("path");
const root=path.join(__dirname,"..");
const store={getItem(){return null},setItem(){},removeItem(){},key(){return null},length:0};
const ctx={console,localStorage:store,sessionStorage:store};
vm.createContext(ctx);
for(const f of ["js/constants.js","js/helpers.js","js/import-engine.js","js/bank-feed.js"]){
  vm.runInContext(fs.readFileSync(path.join(root,f),"utf8"),ctx,{filename:f});
}
const run=src=>vm.runInContext(src,ctx);
ctx.__in=null;
const call=(fn,...args)=>{ctx.__in=args;return run(`${fn}(...__in)`)};

let pass=0,fail=0;
function check(name,cond,detail){
  if(cond){pass++;console.log("  ok  "+name)}
  else{fail++;console.log("  FAIL "+name+(detail?"  "+JSON.stringify(detail):""))}
}
const feed=(o)=>({id:o.id||1,date:"2026-11-20",authorized_date:null,amount:0,name:"",merchant_name:null,pfc_primary:null,pfc_detailed:null,payment_channel:"online",hints:null,...o});
const one=(f,profile,pt)=>call("bankFeedToCandidates",[feed(f)],profile,pt,"","mark")[0];

console.log("chase card");
let c=one({amount:42.5,authorized_date:"2026-11-18",name:"SQ *BLUE BOTTLE",pfc_primary:"FOOD_AND_DRINK",pfc_detailed:"FOOD_AND_DRINK_COFFEE",payment_channel:"in store"},"chase","Chase Sapphire");
check("purchase: positive amount, authorized date, pending",c.amount_usd===42.5&&c.date==="2026-11-18"&&c._status==="pending",c);
check("purchase: bank category from PFC",c._bankCategory==="Food & Drink");
check("purchase: feed id, checklist fields",c._feedId===1&&c._monthlyChecklistTask==="credit"&&c._monthlyChecklistOwner==="mark");
c=one({amount:-19.99,name:"AMAZON MKTPL RETURN",pfc_primary:"GENERAL_MERCHANDISE",pfc_detailed:"GENERAL_MERCHANDISE_ONLINE_MARKETPLACES"},"chase","Chase Sapphire");
check("return: negative amount, not a payment",c.amount_usd===-19.99&&!c._isCCPayment&&c._bankCategory==="Shopping",c);
c=one({amount:-1200,name:"Payment Thank You-Mobile",pfc_primary:"LOAN_PAYMENTS",pfc_detailed:"LOAN_PAYMENTS_CREDIT_CARD_PAYMENT"},"chase","Chase Sapphire");
check("card payment: CC payment row, approved, negative",c._isCCPayment&&c.amount_usd===-1200&&c._status==="approved"&&c.category_id==="financial",c);
c=one({amount:55,name:"SHELL OIL",pfc_primary:"TRANSPORTATION",pfc_detailed:"TRANSPORTATION_GAS"},"chase","Chase Sapphire");
check("gas detail maps to Gas",c._bankCategory==="Gas");

console.log("amex card");
c=one({amount:15.79,authorized_date:"2026-11-26",date:"2026-11-26",name:"REST EL MORO ALVAR OCIUDAD DE MEX",pfc_primary:"FOOD_AND_DRINK",pfc_detailed:"FOOD_AND_DRINK_RESTAURANT"},"amex","AMEX Rose Gold");
check("purchase: amount as-is, date",c.amount_usd===15.79&&c.date==="2026-11-26"&&c._status==="pending",c);
c=one({amount:-346.54,name:"AplPay AIRBNB * HMT9SAN FRANCISCO",pfc_primary:"TRAVEL",pfc_detailed:"TRAVEL_LODGING"},"amex","AMEX Rose Gold");
check("refund: negative credit, not a payment",c.amount_usd===-346.54&&!c._isCCPayment,c);
c=one({amount:-785.56,name:"AUTOPAY PAYMENT - THANK YOU",pfc_primary:"LOAN_PAYMENTS",pfc_detailed:"LOAN_PAYMENTS_CREDIT_CARD_PAYMENT"},"amex","AMEX Rose Gold");
check("autopay: CC payment via detectPayment",c._isCCPayment&&c.amount_usd===-785.56,c);
c=one({amount:-500,name:"MOBILE PAYMENT - THANK YOU",pfc_primary:"LOAN_PAYMENTS",pfc_detailed:"LOAN_PAYMENTS_CREDIT_CARD_PAYMENT"},"amex","AMEX Rose Gold");
check("other payment wording still a CC payment",c._isCCPayment&&c.amount_usd===-500,c);

console.log("bilt card");
const bilt=f=>one(f,"bilt","Bilt");
c=bilt({amount:19.51,authorized_date:"2026-11-18",name:"PayPal",pfc_primary:"GENERAL_MERCHANDISE"});
check("purchase: amount as-is, authorized date",c.amount_usd===19.51&&c.date==="2026-11-18"&&c._status==="pending"&&!c._isCCPayment,c);
c=bilt({amount:3495,date:"2026-12-01",name:"Bilt Housing Payment",merchant_name:"Bilt",pfc_primary:"RENT_AND_UTILITIES",pfc_detailed:"RENT_AND_UTILITIES_RENT"});
check("housing charge: rent accrued over the month",c._isRent&&c.category_id==="rent"&&c.service_start==="2026-12-01"&&c.service_end==="2026-12-31"&&c.amount_usd===3495,c);
c=bilt({amount:-3495,date:"2026-12-01",name:"Payment - Bilt Housing",pfc_primary:"RENT_AND_UTILITIES",pfc_detailed:"RENT_AND_UTILITIES_RENT"});
check("housing payoff: CC payment, not rent",c._isCCPayment&&!c._isRent&&c.amount_usd===-3495,c);
c=bilt({amount:-2233.23,name:"Autopay Payment",pfc_primary:"LOAN_PAYMENTS",pfc_detailed:"LOAN_PAYMENTS_CREDIT_CARD_PAYMENT"});
check("autopay: CC payment named for Bilt",c._isCCPayment&&c.description==="Bill Paid: Bilt"&&c.amount_usd===-2233.23,c);
c=bilt({amount:-100,name:"THANK YOU",pfc_primary:"LOAN_PAYMENTS",pfc_detailed:"LOAN_PAYMENTS_CREDIT_CARD_PAYMENT"});
check("payment without the word still a CC payment",c._isCCPayment&&c.amount_usd===-100,c);
c=bilt({amount:-25,name:"AMAZON MKTPL REFUND",pfc_primary:"GENERAL_MERCHANDISE"});
check("refund: negative credit, not a payment",c.amount_usd===-25&&!c._isCCPayment,c);

console.log("apple card");
const apple=f=>one(f,"apple","Apple");
c=apple({amount:42.1,authorized_date:"2026-11-18",name:"WHOLEFDS SFO 10234",merchant_name:"Whole Foods",pfc_primary:"FOOD_AND_DRINK",pfc_detailed:"FOOD_AND_DRINK_GROCERIES"});
check("purchase: amount as-is, authorized date, bank category",c.amount_usd===42.1&&c.date==="2026-11-18"&&c._status==="pending"&&c._bankCategory==="Groceries"&&!c._isCCPayment,c);
c=apple({amount:-850,name:"ACH DEPOSIT INTERNET TRANSFER FROM ACCOUNT ENDING IN 1234",pfc_primary:"LOAN_PAYMENTS",pfc_detailed:"LOAN_PAYMENTS_CREDIT_CARD_PAYMENT"});
check("payment: CC payment named for Apple",c._isCCPayment&&c.description==="Bill Paid: Apple"&&c.amount_usd===-850,c);
c=apple({amount:-18.5,name:"AMAZON.COM RETURN",pfc_primary:"GENERAL_MERCHANDISE"});
check("refund: negative credit, not a payment",c.amount_usd===-18.5&&!c._isCCPayment,c);
const appleCSV=call("parseCSV",'Transaction Date,Clearing Date,Description,Merchant,Category,Type,Amount (USD),Purchased By\n11/18/2026,11/19/2026,"UBER *TRIP HELP.UBER.COM","Uber","Transportation","Purchase","23.45","Mark Ren"\n11/20/2026,11/20/2026,"ACH DEPOSIT INTERNET TRANSFER","Ach Deposit Internet Transfer","Payment","Payment","-500.00","Mark Ren"');
const appleProf=call("detectBankProfile",appleCSV.headers);
check("Apple CSV detected as apple",appleProf&&appleProf.name==="apple",appleProf&&appleProf.name);
const ac=appleCSV.rows.map((r,i)=>call("transformCSVRow",r,appleProf,"Apple","",i));
check("Apple CSV purchase and payment",ac[0].amount_usd===23.45&&ac[0].date==="2026-11-18"&&!ac[0]._isCCPayment&&ac[1]._isCCPayment&&ac[1].amount_usd===-500,ac);

console.log("chase checking");
const chk=f=>one(f,"chase_checking","Chase Chequing");
c=chk({amount:23.1,name:"COSTCO WHSE #0144",payment_channel:"in store",pfc_primary:"GENERAL_MERCHANDISE"});
check("debit purchase: positive expense, pending, debit checklist",c.amount_usd===23.1&&c._status==="pending"&&!c._isTransfer&&c._monthlyChecklistTask==="debit",c);
c=chk({amount:200,name:"ATM WITHDRAWAL 001234 11/20 MISSION ST",pfc_primary:"TRANSFER_OUT",pfc_detailed:"TRANSFER_OUT_WITHDRAWAL",payment_channel:"in store"});
check("ATM: transfer to Cash",c._isTransfer&&c._transferTo==="Cash"&&c.amount_usd===200,c);
c=chk({amount:85,name:"Zelle payment to Shilpa Ren JPM99abc123",pfc_primary:"TRANSFER_OUT",pfc_detailed:"TRANSFER_OUT_ACCOUNT_TRANSFER"});
check("Zelle out: transfer, named",c._isTransfer&&c.description==="Zelle to Shilpa Ren"&&c.amount_usd===85,c);
c=chk({amount:-40,name:"Zelle payment from Alex Kim WFCT0abc",pfc_primary:"TRANSFER_IN"});
check("Zelle in: transfer, inflow negative",c._isTransfer&&c.amount_usd===-40,c);
c=chk({amount:-6123.45,name:"PINTEREST INC PAYROLL PPD ID: 123",pfc_primary:"INCOME",pfc_detailed:"INCOME_WAGES"});
check("payroll: skipped (payslip owns it)",c._isPayroll&&c._status==="skipped",c);
c=chk({amount:60,name:"VENMO PAYMENT 1034567 WEB ID: 3264681992",pfc_primary:"TRANSFER_OUT"});
check("Venmo: transfer to Venmo",c._isTransfer&&c._transferTo==="Venmo",c);
c=chk({amount:785.56,name:"AMERICAN EXPRESS ACH PMT M1234 WEB ID: 2005032111",pfc_primary:"LOAN_PAYMENTS",pfc_detailed:"LOAN_PAYMENTS_CREDIT_CARD_PAYMENT"});
check("card payment from checking: skipped bill pay",c._isBillPay&&c._status==="skipped"&&c.description==="AMEX Payment",c);
c=chk({amount:1200,name:"Payment to Chase card ending in 1234 11/20",pfc_primary:"LOAN_PAYMENTS"});
check("Chase card payment from checking: skipped bill pay",c._isBillPay&&c._status==="skipped",c);
c=chk({amount:-12.5,name:"REFUND FROM MERCHANT",pfc_primary:"TRANSFER_IN"});
check("other credit: income candidate",c._isCredit&&c.amount_usd===-12.5,c);

console.log("wells fargo checking");
const wf=f=>one(f,"wells_fargo","Wells Fargo Checking");
c=wf({amount:64.2,name:"TRADER JOE S #236 SAN FRANCISCO CA",payment_channel:"in store",pfc_primary:"FOOD_AND_DRINK",pfc_detailed:"FOOD_AND_DRINK_GROCERIES"});
check("debit purchase: positive expense, pending, debit checklist",c.amount_usd===64.2&&c.date==="2026-11-20"&&c._status==="pending"&&!c._isTransfer&&c._monthlyChecklistTask==="debit",c);
c=wf({amount:-3100,name:"GOOGLE LLC PAYROLL 261120",pfc_primary:"INCOME",pfc_detailed:"INCOME_WAGES"});
check("Google payroll: income, inflow negative",c.amount_usd===-3100&&c.category_id==="income",c);
c=wf({amount:-2.11,name:"INTEREST PAYMENT",pfc_primary:"INCOME"});
check("interest: income",c.amount_usd===-2.11&&c.category_id==="income",c);
c=wf({amount:500,name:"ONLINE TRANSFER TO KANCHARLA S WAY2SAVE SAVINGS XXXXXX1234",pfc_primary:"TRANSFER_OUT"});
check("transfer to savings: transfer to Wells Fargo Savings",c._isTransfer&&c._transferTo==="Wells Fargo Savings"&&c.amount_usd===500,c);
c=wf({amount:120,name:"VENMO PAYMENT 1034567",pfc_primary:"TRANSFER_OUT"});
check("Venmo: transfer to Venmo",c._isTransfer&&c._transferTo==="Venmo",c);
c=wf({amount:980.4,name:"CHASE CREDIT CRD EPAY 261120",pfc_primary:"LOAN_PAYMENTS",pfc_detailed:"LOAN_PAYMENTS_CREDIT_CARD_PAYMENT"});
check("Chase card payment (CSV wording): skipped",c._status==="skipped",c);
c=wf({amount:450,name:"Chase Credit Card Payment",pfc_primary:"LOAN_PAYMENTS",pfc_detailed:"LOAN_PAYMENTS_CREDIT_CARD_PAYMENT"});
check("card payment Plaid names differently: still skipped",c._status==="skipped",c);
c=wf({amount:-450,name:"Chase Credit Card Payment",pfc_detailed:"LOAN_PAYMENTS_CREDIT_CARD_PAYMENT"});
check("inflow is never a card payment skip",c._status!=="skipped"&&c.amount_usd===-450,c);
c=wf({amount:-45,name:"ZELLE FROM PRIYA K ON 11/20",pfc_primary:"TRANSFER_IN"});
check("Zelle in: inflow negative",c.amount_usd===-45,c);
const wfCSV=call("parseCSV",'DATE,DESCRIPTION,AMOUNT,CHECK #,STATUS\n11/20/2026,"TRADER JOE S #236",-64.20,,Posted\n11/20/2026,"CHASE CREDIT CRD EPAY 261120",-980.40,,Posted');
const wfProf=call("detectBankProfile",wfCSV.headers);
check("WF CSV detected as wells_fargo",wfProf&&wfProf.name==="wells_fargo",wfProf&&wfProf.name);
const wc=wfCSV.rows.map((r,i)=>call("transformCSVRow",r,wfProf,"Wells Fargo Checking","",i));
c=wf({amount:64.2,name:"TRADER JOE S #236"});
check("feed row and CSV row agree",wc[0].amount_usd===c.amount_usd&&wc[0].date===c.date&&wc[0]._status===c._status&&wc[1]._status==="skipped",{csv:wc[0],feed:c});

console.log("trip suggestions for emailed rows");
const tags=[
  {name:"cdmx26",owner:"mark",tag_type:"trip",start_date:"2026-11-25",end_date:"2026-12-02"},
  {name:"girlstrip",owner:"shilpa",tag_type:"trip",start_date:"2026-11-27",end_date:"2026-11-30"},
  {name:"bub-wedding",owner:"shilpa",tag_type:"trip",start_date:"2026-09-01",end_date:"2029-02-01"},
  {name:"rent26",owner:null,tag_type:"recurring",start_date:"2026-11-01",end_date:"2026-11-30"}];
let cs=call("bankFeedToCandidates",[
  feed({id:41,source:"plaid_email",date:"2026-11-28",amount:30,name:"TACOS"}),
  feed({id:42,source:"plaid_email",date:"2026-11-26",amount:30,name:"TACOS"}),
  feed({id:43,source:"plaid_email",date:"2026-11-10",amount:30,name:"TACOS"}),
  feed({id:44,source:"plaid_claude",date:"2026-11-28",amount:30,name:"TACOS"}),
  feed({id:45,source:"plaid_email",date:"2026-11-28",amount:-30,name:"REFUND"}),
  feed({id:46,source:"plaid_email",date:"2026-11-28",amount:30,name:"PG&E"}),
  feed({id:47,source:"plaid_email",date:"2026-11-28",amount:30,name:"X",hints:{tag:"cdmx26",confidence:"high"}})
],"wells_fargo","Wells Fargo Checking","","shilpa");
cs.forEach(x=>{x.category_id="restaurant"});cs[5].category_id="utilities";
call("suggestBankFeedTrips",cs,tags,"shilpa");
check("own short trip wins over a longer one: tag hint",cs[0]._hints&&cs[0]._hints.tag==="girlstrip"&&/Nov 27-30/.test(cs[0]._hints.note),cs[0]._hints);
check("other member's trip: note only, no tag",cs[1]._hints&&!cs[1]._hints.tag&&/Mark's cdmx26 trip/.test(cs[1]._hints.note),cs[1]._hints);
check("long trips and recurring tags never match",!cs[2]._hints,cs[2]._hints);
check("Claude-synced rows untouched",!cs[3]._hints);
check("inflows untouched",!cs[4]._hints);
check("utilities untouched",!cs[5]._hints);
check("existing hints kept",cs[6]._hints.confidence==="high");
call("applyBankFeedHints",cs,new Set(["cdmx26","girlstrip"]),{});
check("suggested tag applied by applyBankFeedHints",cs[0].tag==="girlstrip"&&cs[1].tag==="",{a:cs[0].tag,b:cs[1].tag});

console.log("ledger safety net");
cs=call("bankFeedToCandidates",[
  feed({id:11,date:"2026-11-21",authorized_date:"2026-11-19",amount:30,name:"AplPay PAR*MARUGAME"}),
  feed({id:12,date:"2026-11-21",authorized_date:"2026-11-19",amount:30,name:"AplPay PAR*MARUGAME"}),
  feed({id:13,date:"2026-11-25",amount:12,name:"Uber"})
],"amex","AMEX Rose Gold","","mark");
call("markFeedLedgerMatches",cs,[{id:900,date:"2026-11-18",amount_usd:30,description:"Restaurant - Marugame"},{id:901,date:"2026-11-10",amount_usd:12,description:"Uber"}],[]);
check("first twin matches the ledger row (authorized date within 3 days)",cs[0]._status==="skipped"&&cs[0]._feedMatchTxnId===900,cs[0]);
check("second twin stays pending (row already claimed)",cs[1]._status==="pending");
check("date outside 3 days stays pending",cs[2]._status==="pending");
cs=call("bankFeedToCandidates",[feed({id:14,date:"2026-11-21",amount:30})],"amex","AMEX Rose Gold","","mark");
call("markFeedLedgerMatches",cs,[{id:900,date:"2026-11-21",amount_usd:30}],[900]);
check("ledger row claimed by an imported feed row is not reused",cs[0]._status==="pending");
cs=call("bankFeedToCandidates",[feed({id:15,date:"2026-11-21",amount:-30})],"amex","AMEX Rose Gold","","mark");
call("markFeedLedgerMatches",cs,[{id:902,date:"2026-11-21",amount_usd:30}],[]);
check("opposite sign is not a match",cs[0]._status==="pending");

console.log("card payment funding");
cs=call("bankFeedToCandidates",[feed({id:16,date:"2026-11-12",amount:-785.56,name:"AUTOPAY PAYMENT - THANK YOU",pfc_detailed:"LOAN_PAYMENTS_CREDIT_CARD_PAYMENT"})],"amex","AMEX Rose Gold","","mark");
call("matchFeedCCFunding",cs,[{payment_type:"Chase Chequing",amount:785.56,date:"2026-11-14",name:"AMERICAN EXPRESS ACH PMT M1234",pfc_detailed:null}]);
check("funding account prefilled from staged checking row",cs[0]._ccPaymentPair.payment_type==="Chase Chequing",cs[0]._ccPaymentPair);
cs=call("bankFeedToCandidates",[feed({id:17,date:"2026-11-12",amount:-785.56,name:"AUTOPAY PAYMENT - THANK YOU"})],"amex","AMEX Rose Gold","","mark");
call("matchFeedCCFunding",cs,[{payment_type:"Chase Chequing",amount:785.56,date:"2026-11-12",name:"TRADER JOES",pfc_detailed:null}]);
check("non-payment checking row with the same amount is ignored",cs[0]._ccPaymentPair.payment_type==="");

console.log("hints");
cs=call("bankFeedToCandidates",[
  feed({id:21,date:"2026-11-26",amount:15.79,name:"REST EL MORO",hints:{tag:"cdmx26",confidence:"high",category_id:"restaurant",description:"Restaurant - El Moro",source:"disciplan_tags"}}),
  feed({id:22,date:"2026-11-28",amount:29.38,name:"MERCADOPAGO*ELDESCAN",hints:{tag:"cdmx26",confidence:"medium",category_id:"groceries",description:"Groceries - X"}}),
  feed({id:23,date:"2026-08-10",amount:900,name:"AIRBNB",hints:{confidence:"high",category_id:"accommodation",service_period:{start:"2026-11-25",end:"2026-11-30"},tag:"newtrip",tag_meta:{start:"2026-11-25",end:"2026-11-30",tag_type:"trip"},link:{txn_id:555}}}),
  feed({id:24,date:"2026-11-20",amount:10,name:"X",hints:{tag:"unknowntag"}})
],"amex","AMEX Rose Gold","","mark");
cs.forEach(x=>{x.category_id="other";x.description="AI desc";x.ai_confidence="medium"});
call("applyBankFeedHints",cs,new Set(["cdmx26"]),{555:{id:555,transaction_group_id:77}});
check("high hint overrides category, description, confidence; existing tag set",cs[0].category_id==="restaurant"&&cs[0].description==="Restaurant - El Moro"&&cs[0].ai_confidence==="high"&&cs[0].tag==="cdmx26",cs[0]);
check("medium hint leaves AI result, still tags",cs[1].category_id==="other"&&cs[1].description==="AI desc"&&cs[1].tag==="cdmx26",cs[1]);
check("service period hint moves accrual",cs[2].service_start==="2026-11-25"&&cs[2].service_end==="2026-11-30"&&cs[2].service_days===6&&cs[2].daily_cost===150,cs[2]);
check("new tag with tag_meta carries meta for the New Tag modal",cs[2].tag==="newtrip"&&cs[2]._tagMeta.tag_type==="trip");
check("link hint sets link and group",cs[2]._linkToTransactionId===555&&cs[2]._linkToGroupId===77);
check("unknown tag without meta is not set",cs[3].tag==="");
check("hint hash is stable and changes with the hint",call("bankFeedHintHash",{a:1})===call("bankFeedHintHash",{a:1})&&call("bankFeedHintHash",{a:1})!==call("bankFeedHintHash",{a:2})&&call("bankFeedHintHash",null)==="");

console.log("balance line");
cs=call("bankFeedToCandidates",[feed({id:31,amount:53.23}),feed({id:32,amount:-346.54}),feed({id:33,amount:6.42})],"amex","AMEX Rose Gold","","mark");
cs[0]._status="approved";cs[1]._status="approved";
let b=call("bankFeedBalanceLine",{acct:{payment_type:"AMEX Rose Gold"},bank:-1509.97,ledger:-1629.13},cs);
check("after = ledger minus approved amounts",b.after===Math.round((-1629.13-53.23+346.54)*100)/100,b);
check("gap = bank minus after",b.gap===Math.round((-1509.97-b.after)*100)/100,b);
b=call("bankFeedBalanceLine",{acct:{payment_type:"AMEX Rose Gold"},bank:null,ledger:0},cs);
check("no balance check: gap unknown",b.gap===null);

console.log("write-back");
const now="2026-12-07T00:00:00Z";
const wb=(o,ins)=>call("bankFeedWriteBody",o,ins,now);
let w=wb({_status:"committed",category_id:"restaurant",description:"Restaurant - El Moro",tag:"cdmx26",_feedProposal:{cat:"restaurant",desc:"Restaurant - El Moro",tag:"cdmx26"}},{id:42});
check("committed -> imported with txn_id, not edited",w.status==="imported"&&w.txn_id===42&&w.was_edited===false,w);
w=wb({_status:"committed",category_id:"groceries",description:"Y",tag:"",_feedProposal:{cat:"restaurant",desc:"Y",tag:""}},{id:43});
check("edited category -> was_edited",w.was_edited===true);
w=wb({_status:"skipped",_feedAutoSkip:true,_skipReason:"Duplicate",_feedMatchTxnId:900});
check("pipeline skip -> covered review_skip",w.status==="covered"&&w.cover_reason==="review_skip:Duplicate"&&w.txn_id===900,w);
w=wb({_status:"skipped",_feedAutoSkip:false});
check("skipped by Mark -> dismissed",w.status==="dismissed");
check("card payment waiting on card import stays waiting",wb({_status:"skipped",_feedAutoSkip:true,_ccMissing:true})===null);
check("pending stays waiting",wb({_status:"pending"})===null);

console.log("reconciliation status");
let st=call("bankFeedStatusOf",{payment_type:"AMEX Rose Gold",waitingImpact:119.16},{bank_equiv:"-1509.97",as_of:"2026-12-08T04:16:39Z"},-1629.13);
check("Amex live: ledger + waiting = bank -> ok",st.status==="ok"&&st.gap===0,st);
st=call("bankFeedStatusOf",{payment_type:"Chase Chequing",waitingImpact:0},{bank_equiv:"5000.00"},4587.82);
check("checking off by 412.18 -> mismatch",st.status==="mismatch"&&st.gap===412.18,st);
check("no balance check -> no_balance",call("bankFeedStatusOf",{payment_type:"X",waitingImpact:0},undefined,10).status==="no_balance");
const sum=call("bankFeedStatusSummary",[
  call("bankFeedStatusOf",{payment_type:"A",waitingImpact:0},{bank_equiv:1},1),
  call("bankFeedStatusOf",{payment_type:"B",waitingImpact:0},{bank_equiv:5},1),
  call("bankFeedStatusOf",{payment_type:"C",waitingImpact:0},{bank_equiv:500},1),
  call("bankFeedStatusOf",{payment_type:"D",waitingImpact:0},undefined,1)]);
check("summary: 4 accounts, 1 match, worst first",sum.total===4&&sum.match===1&&sum.off.length===2&&sum.off[0].acct.payment_type==="C",sum);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
