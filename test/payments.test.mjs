import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {randomUUID,randomBytes,generateKeyPairSync,sign} from 'node:crypto';
import {getTransactionDecoder,getBase64EncodedWireTransaction} from '@solana/kit';
import bs58 from 'bs58';

test('ownership, concurrent reservations, executed SPL transfer, automatic and idempotent settlement',async()=>{
 process.env.TAB_LOCAL_DB=':memory:';
 const {default:handler}=await import('../api/tab.mjs');
 const {verifyCredit}=await import('../server/solana.mjs');
 const {record}=await import('../server/store.mjs');
 const history=new Map();let height=900,sendCount=0,confirmed=false;
 const original=global.fetch;
 global.fetch=async(_url,opts)=>{
  const {method,params}=JSON.parse(opts.body);
  let result;
  switch(method){
   case 'getGenesisHash':result='5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d';break;
   case 'getLatestBlockhash':result={value:{blockhash:bs58.encode(randomBytes(32)),lastValidBlockHeight:height+150}};break;
   case 'simulateTransaction':result={value:{err:null}};break;
   case 'getBlockHeight':result=height;break;
   case 'getSignaturesForAddress':result=[];break;
   case 'getTransaction':result=confirmed?history.get(params[0])||null:null;break;
   case 'sendTransaction':{
    const sig=bs58.encode(Object.values(getTransactionDecoder().decode(Buffer.from(params[0],'base64')).signatures)[0]);
    if(!history.has(sig)){
     const vm=spawnSync(process.env.PYTHON||'python',['test/execute_transfer.py'],{input:JSON.stringify({wire:params[0]}),encoding:'utf8'});
     assert.equal(vm.status,0,vm.stderr);history.set(sig,JSON.parse(vm.stdout));sendCount++;
    }
    result=sig;break;
   }
   default:throw new Error('Unexpected RPC method '+method);
  }
  return Response.json({result});
 };
 async function request(op,body,cookie){
  const req={url:'/api/tab?op='+op,method:body?'POST':'GET',headers:{host:'tab.test',origin:'https://tab.test','content-type':'application/json',cookie},body};
  const res={statusCode:200,headers:{},setHeader(k,v){this.headers[k]=v},end(s){this.data=JSON.parse(s)}};
  await handler(req,res);return res;
 }
 async function ok(op,body,cookie){
  const r=await request(op,body,cookie);assert.equal(r.statusCode,200,JSON.stringify(r.data));return r.data;
 }
 async function account(name){
  const r=await request('register',{name,password:randomUUID()});assert.equal(r.statusCode,200);
  const cookie=r.headers['Set-Cookie'].split(';')[0],kp=generateKeyPairSync('ed25519'),address=bs58.encode(kp.publicKey.export({format:'der',type:'spki'}).subarray(-32));
  const {message}=await ok('challenge',{address},cookie);
  assert.equal((await request('bind',{address,signature:'invalid'},cookie)).statusCode,403);
  const key=kp.privateKey;
  const proof={address,signature:sign(null,Buffer.from(message),key).toString('base64')};await ok('bind',proof,cookie);
  assert.equal((await request('bind',proof,cookie)).statusCode,400);return {cookie,kp,address};
 }
 try{
  const receiver=await account('receiver'),payer=await account('contributor'),other=await account('another');
  const id=randomUUID(),bill={id,title:'Test',category:'Car',amount:100,story:'Test bill',files:[]};
  await ok('submit',bill,receiver.cookie);
  assert.equal((await ok('feed'))[0].recipient,receiver.address);
  assert.equal((await request('prepare',{id,cents:100},receiver.cookie)).statusCode,400);
  assert.equal((await request('prepare',{id,cents:100})).statusCode,401);
  const prepared=await ok('prepare',{id,cents:5000},payer.cookie);
  assert.equal((await request('prepare',{id,cents:5100},other.cookie)).statusCode,409);
  const tx=getTransactionDecoder().decode(Buffer.from(prepared.wire,'base64'));
  const signed=getBase64EncodedWireTransaction({...tx,signatures:{[payer.address]:sign(null,tx.messageBytes,payer.kp.privateKey)}}),payload={id,reference:prepared.reference,signed};
  assert.equal((await request('broadcast',payload,other.cookie)).statusCode,404);
  assert.equal((await request('broadcast',{...payload,signed:prepared.wire},payer.cookie)).statusCode,400);
  const submitted=await ok('broadcast',payload,payer.cookie);
  assert.equal(submitted.state,'submitted');assert.equal(sendCount,1);
  assert.equal((await ok('metrics')).receivedCents,0);
  const intent=(await record('funding/'+id)).items[0],receipt=history.get(submitted.signature);
  assert.ok(verifyCredit(intent,receipt));
  for(const mutation of [r=>{r.meta.err={failed:true}},r=>{r.meta.postTokenBalances.at(-1).mint=payer.address},r=>{r.meta.postTokenBalances.at(-1).uiTokenAmount.amount='1'}]){
   const bad=structuredClone(receipt);mutation(bad);assert.equal(verifyCredit(intent,bad),false);
  }
  confirmed=true;
  assert.equal((await ok('metrics')).byBill[id],5000);
  assert.equal((await ok('broadcast',payload,payer.cookie)).state,'settled');
  assert.equal((await ok('metrics')).receivedCents,5000);assert.equal(sendCount,1);
  const me=await ok('me',undefined,payer.cookie);assert.equal(me.picks[0].signature,submitted.signature);
  assert.deepEqual((await ok('metrics')).leaders,[{name:'contributor',cents:5000}]);
  await ok('prepare',{id,cents:5000},other.cookie);height+=200;
  await ok('metrics');assert.equal((await ok('me',undefined,other.cookie)).picks[0].state,'expired');
 }finally{global.fetch=original}
});
