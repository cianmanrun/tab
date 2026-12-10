import designActivity from '../server/design-activity.json' with {type:'json'};
import {waitUntil} from '@vercel/functions';
import {walletOf,bind,challenge} from '../server/solana.mjs';
import {prepare,broadcast,totals,reconcileBill} from '../server/funding.mjs';
import {randomBytes,randomUUID,createHash,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {record,save,read,write,size,paths,remove} from '../server/store.mjs';
const derive=promisify(scrypt), sha=s=>createHash('sha256').update(s).digest('hex');
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const validTypes=['image/jpeg','image/png','application/pdf'];
const categories=['Utilities','Housing','Car','Debt','Crypto loss'];
const local=Boolean(process.env.TAB_LOCAL_DB)&&!process.env.VERCEL;
const cookie=local?'tab_local':'__Host-tab_session';
const ttl=60*60*24*7;
function fail(status,message){throw Object.assign(new Error(message),{status})}
function check(condition,message){if(!condition)fail(400,message)}
function textValue(v,max){return typeof v==='string'&&v.trim().length>0&&v.length<=max}
function setCookie(res,token,age){res.setHeader('Set-Cookie',cookie+'='+token+'; HttpOnly; Path=/; SameSite=Strict; Max-Age='+age+(local?'':'; Secure'))}
async function current(req){
 const match=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(cookie+'='));
 const token=match?.slice(cookie.length+1);
 if(!/^[0-9a-f]{64}$/.test(token||''))return null;
 const key='sessions/'+sha(token),s=await record(key);
 return s&&s.until>Date.now()?{name:s.name,key}:null;
}
async function limit(bucket,id,max){
 const key='limits/'+sha(bucket+':'+id+':'+Math.floor(Date.now()/600000));
 for(let attempt=0;attempt<5;attempt++){
  const item=await record(key);if((item?.n||0)>=max)fail(429,'Too many attempts. Try again in ten minutes.');
  try{await save(key,{n:(item?.n||0)+1},item?.tag);return}catch{if(attempt===4)fail(429,'Please try again shortly.')}
 }
}
function publicBill(b){return {id:b.id,recipient:b.recipient||null,title:b.title,amount:b.amount,category:b.category,story:b.story,alias:b.alias,time:b.time,media:b.files.map((f,index)=>({name:f.name,type:f.type,url:'/api/tab?op=file&id='+b.id+'&index='+index}))}}
const chunkSize=2*1024*1024;
function chunkKey(name,file,index){return 'files/'+name+'/'+file+'/'+index}
export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');
 try{
  const url=new URL(req.url,'https://tab.invalid'),op=url.searchParams.get('op');
  const json=value=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(value))};
  const studio=process.env.TAB_DESK_MODE==='mixed';
  if(req.method==='GET'&&op==='file'){
   const id=url.searchParams.get('id'),index=Number(url.searchParams.get('index'));check(uuid.test(id)&&Number.isInteger(index),'Invalid attachment.');
   const bill=await record('bills/'+id),file=bill?.files[index];if(!file)fail(404,'Attachment unavailable.');
   res.setHeader('Content-Type',file.type);res.setHeader('Content-Security-Policy',"sandbox; default-src 'none'");res.setHeader('Content-Disposition',file.type==='application/pdf'?'attachment; filename="bill.pdf"':'inline');
   for(let i=0;i<Math.ceil(file.bytes/chunkSize);i++){const part=await read(chunkKey(bill.alias,file.id,i));if(!part)fail(404,'Attachment unavailable.');res.write(part.bytes)}
   res.end();return;
  }
  if(req.method==='GET'&&op==='feed'){
   const [keys,funding]=await Promise.all([paths('bills/'),totals()]);const rows=[];
   for(let i=0;i<keys.length;i+=16)rows.push(...await Promise.all(keys.slice(i,i+16).map(record)));
   const live=await Promise.all(rows.filter(Boolean).sort((a,b)=>b.time-a.time).map(async b=>({...publicBill(b),recipient:b.recipient||await walletOf(b.alias),raisedCents:funding.byBill[b.id]||0})));
   json(studio?live.concat(designActivity.feed):live);return;
  }
  if(req.method==='GET'&&op==='metrics'){
   const [accounts,billKeys,funding]=await Promise.all([paths('accounts/'),paths('bills/'),totals(null,true)]);
   const sample=studio?designActivity.metrics:null;
   json({leaders:funding.leaders,registered:accounts.length,published:billKeys.length+(sample?.published||0),receivedCents:funding.cents,byBill:{...sample?.byBill,...funding.byBill},...(sample?{simulation:{registered:sample.registered,cents:sample.receivedCents,leaders:sample.leaders}}:{})});return;
  }
  const session=await current(req);
  if(req.method==='GET'&&op==='me'){
   if(!session){json({user:null,wallet:null,picks:[]});return}
   const [wallet,funding]=await Promise.all([walletOf(session.name),totals(session.name,true)]);
   json({user:session.name,wallet,picks:funding.receipts,received:funding.received});return;
  }
  if(req.method!=='POST')fail(405,'Method unavailable.');
  if(!req.headers.origin||new URL(req.headers.origin).host!==req.headers.host)fail(403,'Open the TAB website to continue.');
  if(!req.headers['content-type']?.startsWith('application/json'))fail(415,'JSON required.');
  const body=req.body||{};
  if(op==='register'||op==='login'){
   const name=String(body.name||'').toLowerCase();
   check(/^[a-z0-9_]{3,24}$/.test(name),'Use 3-24 letters, numbers or underscores.');
   check(typeof body.password==='string'&&body.password.length>=10&&body.password.length<=128,'Use a password between 10 and 128 characters.');
   const ip=req.headers['x-vercel-forwarded-for']||req.socket?.remoteAddress||'unknown';
   await limit(op,ip,op==='register'?6:30);
   if(op==='login')await limit('account-login',name,20);
   const key='accounts/'+name,account=await record(key);
   if(op==='register'&&account)fail(409,'This username is already taken.');
   const salt=account?.salt||randomBytes(16).toString('hex'),hash=await derive(body.password,salt,64);
   if(op==='login'&&(!account||!timingSafeEqual(hash,Buffer.from(account.hash,'hex'))))fail(401,'Incorrect username or password.');
   if(op==='register'){try{await save(key,{salt,hash:hash.toString('hex')})}catch{fail(409,'Could not reserve that username. Please retry.')}}
   const token=randomBytes(32).toString('hex');await save('sessions/'+sha(token),{name,until:Date.now()+ttl*1000});
   if(session)await remove(session.key);
   setCookie(res,token,ttl);json({user:name});return;
  }
  if(op==='logout'){if(session)await remove(session.key);setCookie(res,'',0);json({ok:true});return}
  if(!session)fail(401,'Please sign in.');
  const name=session.name;
  if(op==='challenge'){await limit('wallet',name,30);json(await challenge(session,body.address,req.headers.origin));return}
  if(op==='bind'){json(await bind(session,body.address,body.signature));return}
  if(op==='prepare'||op==='broadcast'){
   check(uuid.test(body.id),'Choose a published bill.');
   if(op==='prepare'){
    await limit('prepare',name,24);
    const bill=await record('bills/'+body.id);if(!bill)fail(404,'Bill unavailable.');
    json(await prepare(name,bill,body.cents));
   }else{
    check(typeof body.reference==='string'&&body.reference.length<=44,'Invalid payment reference.');
    await limit('broadcast',name,30);
    const result=await broadcast(name,body.id,body.reference,body.signed);
    if(process.env.VERCEL&&result.state==='submitted'){
     waitUntil((async()=>{
      for(let n=0;n<8;n++){
       await new Promise(resolve=>setTimeout(resolve,4500));
       await reconcileBill(body.id).catch(()=>{});
       const row=await record('funding/'+body.id);
       if(row?.items.find(i=>i.reference===body.reference)?.state!=='submitted')break;
      }
     })());
    }
    json(result);
   }
   return;
  }
  if(op==='chunk'){
   check(uuid.test(body.file)&&Number.isInteger(body.index)&&body.index>=0&&body.index<=2,'Invalid attachment.');
   check(typeof body.data==='string'&&body.data.length<=4*Math.ceil(chunkSize/3),'Invalid attachment size.');
   const bytes=Buffer.from(body.data,'base64');check(bytes.length>0&&bytes.length<=chunkSize,'Invalid attachment size.');
   await limit('upload',name,60);
   const key=chunkKey(name,body.file,body.index);
   try{await write(key,bytes)}catch{const prev=await read(key);if(!prev||!prev.bytes.equals(bytes))fail(409,'Upload conflict.')}
   json({ok:true});return;
  }
  if(op==='submit'){
   const recipient=await walletOf(name);if(!recipient)fail(409,'Link a receiving wallet before publishing.');
   check(uuid.test(body.id)&&textValue(body.title,58)&&textValue(body.story,240)&&categories.includes(body.category),'Check the bill details.');
   const cents=Math.round(body.amount*100);check(Number.isFinite(body.amount)&&cents>=1&&cents<=9999999900,'Check the amount.');
   check(Array.isArray(body.files)&&body.files.length<=8,'Choose up to eight attachments.');
   const key='bills/'+body.id,existing=await record(key);
   if(existing){if(existing.alias===name){json(publicBill(existing));return}fail(409,'Bill ID already used.')}
   await limit('submit',name,12);
   const files=[];
   for(const f of body.files){
    check(f&&uuid.test(f.id)&&textValue(f.name,255)&&validTypes.includes(f.type)&&Number.isInteger(f.bytes)&&f.bytes>0&&f.bytes<=5*1024*1024,'Invalid attachment.');
    const first=await read(chunkKey(name,f.id,0));check(first,'Attachment upload incomplete.');
    const bytes=first.bytes;
    const matches=f.type==='application/pdf'?bytes.subarray(0,5).toString()==='%PDF-':f.type==='image/png'?bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a':bytes.subarray(0,3).toString('hex')==='ffd8ff';
    check(matches,'File contents do not match the selected file type.');
    for(let i=0;i<Math.ceil(f.bytes/chunkSize);i++)check((i?await size(chunkKey(name,f.id,i)):bytes.length)===Math.min(chunkSize,f.bytes-i*chunkSize),'Attachment upload incomplete.');
    files.push({id:f.id,name:f.name,type:f.type,bytes:f.bytes});
   }
   const bill={id:body.id,recipient,currency:'USDC',title:body.title.trim(),story:body.story.trim(),category:body.category,amount:cents/100,files,alias:name,time:Date.now()};
   await save(key,bill);json(publicBill(bill));return;
  }
  fail(404,'Unknown action.');
 }catch(error){
  if(res.headersSent){res.end();return}
  res.statusCode=error.status||500;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({error:error.status?error.message:'Service unavailable. Please retry.'}));
 }
}
