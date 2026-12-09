import {createPublicKey,verify,randomBytes} from 'node:crypto';
import bs58 from 'bs58';
import {ed25519} from '@noble/curves/ed25519.js';
import {AccountRole,isAddress,isOffCurveAddress,createNoopSigner,createTransactionMessage,setTransactionMessageFeePayer,setTransactionMessageLifetimeUsingBlockhash,appendTransactionMessageInstructions,compileTransaction,getBase64EncodedWireTransaction,getTransactionDecoder,getCompiledTransactionMessageDecoder} from '@solana/kit';
import {TOKEN_PROGRAM_ADDRESS,findAssociatedTokenPda,getCreateAssociatedTokenIdempotentInstruction,getTransferCheckedInstruction} from '@solana-program/token';
import {record,save} from './store.mjs';
export const MINT='EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
export function reject(message,status=400){throw Object.assign(new Error(message),{status})}
const endpoints=[...new Set([process.env.SOLANA_MAINNET_RPC,'https://solana-rpc.publicnode.com','https://api.mainnet-beta.solana.com'].filter(Boolean))];
const checked=new Set();
export async function rpc(method,params=[]){
 async function call(url,method,params){
  const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',method,params,id:1}),signal:AbortSignal.timeout(5500)});
  if(!r.ok)throw new Error();const data=await r.json();if(data.error)throw new Error(data.error.message);return data.result;
 }
 for(const url of endpoints){
  try{
   if(!checked.has(url)){if(await call(url,'getGenesisHash',[])!=='5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d')continue;checked.add(url)}
   return await call(url,method,params);
  }catch{/* Try another mainnet node. */}
 }
 reject('Solana RPC unavailable. Please retry shortly.',503);
}
function publicKey(text){
 if(typeof text==='string'&&isAddress(text)&&!isOffCurveAddress(text)){
  const bytes=Buffer.from(bs58.decode(text));
  try{const point=ed25519.Point.fromBytes(bytes);if(!point.isSmallOrder()&&point.isTorsionFree())return bytes}catch{}
 }
 reject('Choose a valid Solana signing wallet.');
}
export async function walletOf(name){return (await record('wallets/'+name))?.address||null}
const challengeKey=s=>'wallet-challenges/'+s.key.split('/').pop();
export async function challenge(session,address,origin){
 publicKey(address);
 const existing=await walletOf(session.name);if(existing&&existing!==address)reject('Connect the wallet bound to this account.',409);
 const key=challengeKey(session),prev=await record(key),expires=Date.now()+300000;
 const message=['TAB wallet ownership verification',origin,'Account: '+session.name,'Wallet: '+address,'Nonce: '+randomBytes(24).toString('hex'),'Expires: '+new Date(expires).toISOString(),'This signature links your wallet. It does not authorize a payment.'].join('\n');
 await save(key,{message,expires,address},prev?.tag);return {message};
}
export async function bind(session,address,signature){
 const pub=publicKey(address),key=challengeKey(session),c=await record(key);
 if(!c||c.used||c.address!==address||c.expires<Date.now())reject('Wallet challenge expired. Connect again.');
 const sig=Buffer.from(String(signature),'base64'),der=Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),pub]);
 if(sig.length!==64||!verify(null,Buffer.from(c.message),createPublicKey({key:der,format:'der',type:'spki'}),sig))reject('Wallet signature did not verify.',403);
 await save(key,{used:true},c.tag);
 if(!await walletOf(session.name)){try{await save('wallets/'+session.name,{address})}catch{}}
 if(await walletOf(session.name)!==address)reject('A different wallet is already bound.',409);
 return {address};
}
export async function createRequest(payer,recipient,cents,blockhash,lastValidBlockHeight){
 publicKey(payer);publicKey(recipient);
 const reference=bs58.encode(randomBytes(32)),signer=createNoopSigner(payer);
 const [[source],[destination]]=await Promise.all([payer,recipient].map(owner=>findAssociatedTokenPda({owner,mint:MINT,tokenProgram:TOKEN_PROGRAM_ADDRESS})));
 const create=getCreateAssociatedTokenIdempotentInstruction({payer:signer,ata:destination,owner:recipient,mint:MINT});
 const transfer=getTransferCheckedInstruction({source,mint:MINT,destination,authority:signer,amount:BigInt(cents)*10000n,decimals:6});
 const tagged={...transfer,accounts:[...transfer.accounts,{address:reference,role:AccountRole.READONLY}]};
 let message=setTransactionMessageFeePayer(payer,createTransactionMessage({version:'legacy'}));
 message=setTransactionMessageLifetimeUsingBlockhash({blockhash,lastValidBlockHeight:BigInt(lastValidBlockHeight)},message);
 message=appendTransactionMessageInstructions([create,tagged],message);
 return {reference,source,destination,wire:getBase64EncodedWireTransaction(compileTransaction(message))};
}
const decodeWire=b64=>getTransactionDecoder().decode(Buffer.from(b64,'base64'));
export function signatureFor(intent,wire){
 if(typeof wire!=='string'||wire.length>1800)reject('Invalid signed transaction.');
 let tx;try{tx=decodeWire(wire)}catch{reject('Invalid signed transaction.')}
 const expected=decodeWire(intent.wire),sig=tx.signatures[intent.payer];
 const der=Buffer.concat([Buffer.from('302a300506032b6570032100','hex'),publicKey(intent.payer)]);
 if(!sig||!Buffer.from(expected.messageBytes).equals(Buffer.from(tx.messageBytes))||!verify(null,tx.messageBytes,createPublicKey({key:der,format:'der',type:'spki'}),sig))reject('The wallet signed a different transaction.');
 return bs58.encode(sig);
}
export function verifyCredit(intent,receipt){
 if(!receipt?.meta||receipt.meta.err!==null)return false;
 let signature;try{signature=signatureFor(intent,receipt.transaction[0])}catch{return false}
 if(intent.signature&&signature!==intent.signature)return false;
 const accounts=getCompiledTransactionMessageDecoder().decode(decodeWire(receipt.transaction[0]).messageBytes).staticAccounts;
 function delta(owner){
  const idx=accounts.indexOf(owner===intent.payer?intent.source:intent.destination);
  const before=receipt.meta.preTokenBalances?.find(r=>r.accountIndex===idx),after=receipt.meta.postTokenBalances?.find(r=>r.accountIndex===idx);
  if(!after||[before,after].filter(Boolean).some(r=>r.mint!==MINT||r.owner!==owner||r.uiTokenAmount.decimals!==6))return null;
  return BigInt(after.uiTokenAmount.amount)-BigInt(before?.uiTokenAmount.amount||'0');
 }
 const expected=BigInt(intent.cents)*10000n;
 return delta(intent.recipient)===expected&&delta(intent.payer)===-expected;
}
