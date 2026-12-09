import {record,save,paths} from './store.mjs';
import {rpc,reject,walletOf,createRequest,signatureFor,verifyCredit} from './solana.mjs';
const ledger=id=>'funding/'+id;
const pending=i=>i.state==='prepared'||i.state==='submitted';
const reserved=i=>pending(i)||i.state==='review'||i.state==='settled';
async function update(id,edit){
 for(let n=0;n<5;n++){
  const row=await record(ledger(id)),items=row?.items||[],result=edit(items);
  if(result===false)return;
  try{await save(ledger(id),{items},row?.tag);return result}catch{if(n===4)reject('Another payment is updating the bill. Please retry.',409)}
 }
}
function view(i,withWire=false){
 const {reference,billId,title,alias,donor,payer,recipient,cents,time,state,signature}=i;
 return {reference,billId,title,alias,donor,payer,recipient,cents,amount:cents/100,time,state,signature,...(withWire&&state==='prepared'?{wire:i.wire}:{})};
}
export async function prepare(name,bill,cents){
 const payer=await walletOf(name),recipient=bill.recipient||await walletOf(bill.alias);
 if(!payer||!recipient)reject('A verified sending and receiving wallet are required.',409);
 if(name===bill.alias||payer===recipient)reject('Choose a bill submitted by another person.');
 if(!Number.isSafeInteger(cents)||cents<1||cents>Math.round(bill.amount*100))reject('Invalid contribution.');
 await reconcileBill(bill.id);
 const previous=(await record(ledger(bill.id)))?.items.find(i=>i.donor===name&&pending(i));
 if(previous){if(previous.cents!==cents)reject('An earlier request is pending. Check Profile before trying again.',409);return view(previous,true)}
 const {blockhash,lastValidBlockHeight}=(await rpc('getLatestBlockhash',[{commitment:'confirmed'}])).value;
 const request={...await createRequest(payer,recipient,cents,blockhash,lastValidBlockHeight),billId:bill.id,title:bill.title,alias:bill.alias,donor:name,payer,recipient,cents,lastValidBlockHeight,time:Date.now(),state:'prepared'};
 const simulated=await rpc('simulateTransaction',[request.wire,{encoding:'base64',commitment:'confirmed',sigVerify:false}]);
 if(simulated.value.err)reject('This transfer could not be simulated. Check your mainnet USDC balance and SOL for fees or token account creation.');
 return update(bill.id,items=>{
  const prior=items.find(i=>i.donor===name&&pending(i));
  if(prior){if(prior.cents!==cents)reject('Another request is pending for this bill.',409);return view(prior,true)}
  const allocated=items.filter(reserved).reduce((sum,i)=>sum+i.cents,0);
  if(cents>Math.round(bill.amount*100)-allocated)reject('Some funds are already received or reserved. Please retry with a smaller amount.',409);
  items.push(request);return view(request,true);
 });
}
export async function broadcast(name,id,reference,signed){
 await update(id,items=>{
  const i=items.find(x=>x.reference===reference&&x.donor===name);
  if(!i)reject('Unknown payment.',404);
  if(i.state==='settled'||i.state==='submitted')return false;
  if(i.state!=='prepared')reject('This payment request expired. Start another.',409);
  i.signature=signatureFor(i,signed);i.signed=signed;i.state='submitted';return true;
 });
 // Store the signed transaction before sending. Retrying broadcasts the same signature.
 await reconcileBill(id);
 return view((await record(ledger(id))).items.find(i=>i.reference===reference));
}
async function inspect(i,height){
 const expired=height>i.lastValidBlockHeight;
 if(i.state==='prepared'&&!expired)return null;
 const signatures=i.signature?[i.signature]:(await rpc('getSignaturesForAddress',[i.reference,{limit:32,commitment:'finalized'}])).map(s=>s.signature);
 for(const signature of signatures){
  const r=await rpc('getTransaction',[signature,{commitment:'finalized',encoding:'base64',maxSupportedTransactionVersion:0}]);
  if(r?.meta?.err&&signature===i.signature)return {state:'failed'};
  if(r&&verifyCredit(i,r))return {state:'settled',signature,slot:r.slot};
  if(r&&signature===i.signature)return {state:'review'};
 }
 if(expired){
  if(i.signature&&(await rpc('getSignatureStatuses',[[i.signature],{searchTransactionHistory:true}])).value[0])return null;
  if(!i.signature&&signatures.length)return null;
  return {state:'expired'};
 }
 if(i.signed)await rpc('sendTransaction',[i.signed,{encoding:'base64',skipPreflight:false,preflightCommitment:'confirmed',maxRetries:2}]).catch(()=>{});
 return null;
}
export async function reconcileBill(id){
 const current=(await record(ledger(id)))?.items.filter(pending)||[];
 if(!current.length)return;
 const height=await rpc('getBlockHeight',[{commitment:'finalized'}]);
 for(const i of current){
  const change=await inspect(i,height);if(!change)continue;
  await update(id,items=>{
   const latest=items.find(item=>item.reference===i.reference);
   if(!latest||latest.state!==i.state)return false;
   Object.assign(latest,change);delete latest.signed;delete latest.wire;return true;
  });
 }
}
export async function totals(name=null,refresh=false){
 const byBill={},receipts=[],received=[],donors=new Map();
 for(const path of await paths('funding/')){
  const id=path.slice(8);
  if(refresh)await reconcileBill(id).catch(()=>{});
  for(const i of (await record(path))?.items||[]){
   if(name&&i.donor===name)receipts.push(view(i));
   if(i.state!=='settled')continue;
   if(name&&i.alias===name)received.push(view(i));
   byBill[id]=(byBill[id]||0)+i.cents;donors.set(i.donor,(donors.get(i.donor)||0)+i.cents);
  }
 }
 return {byBill,received:received.sort((a,b)=>b.time-a.time),cents:Object.values(byBill).reduce((a,b)=>a+b,0),receipts:receipts.sort((a,b)=>b.time-a.time),leaders:[...donors].sort((a,b)=>b[1]-a[1]).map(([name,cents])=>({name,cents}))};
}
