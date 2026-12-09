function explorerLink(signature){
 const a=document.createElement('a');a.href='https://explorer.solana.com/tx/'+encodeURIComponent(signature);
 a.target='_blank';a.rel='noopener noreferrer';a.textContent='View transaction on Solana Explorer';return a;
}
function connectWallet(){
 const dialog=$('#walletDialog'),list=$('#walletList');
 $('#walletError').textContent='';
 return new Promise((resolve,reject)=>{
  let selected=null,working=false;
  function draw(){
   if(working)return;
   list.replaceChildren();
   for(const wallet of TabWallet.wallets()){
    const button=document.createElement('button');button.className='account-secondary';button.textContent=wallet.name;
    button.onclick=async()=>{
     if(working)return;working=true;button.disabled=true;
     try{
      const connected=await TabWallet.connect(wallet,boundWallet);
      if(!boundWallet){
       const {message}=await api('challenge',{address:connected.address});
       const signature=await connected.signMessage(message);
       const data=await api('bind',{address:connected.address,signature});boundWallet=data.address;
      }
      adapter=connected;selected=connected;dialog.close();
     }catch(error){$('#walletError').textContent=error.message||'Wallet request declined.'}
     finally{working=false;button.disabled=false}
    };list.append(button);
   }
   if(!list.children.length){
    const p=document.createElement('p');p.textContent='No compatible wallet detected. Open TAB in your Solana wallet browser or enable a Wallet Standard extension.';list.append(p);
    const link=document.createElement('a');link.textContent='Open in Phantom';link.href='https://phantom.app/ul/browse/'+encodeURIComponent('https://tab-bill-desk.vercel.app/')+'?ref='+encodeURIComponent('https://tab-bill-desk.vercel.app');list.append(link);
   }
  }
  const stop=TabWallet.watch(draw);draw();dialog.onclose=()=>{stop();if(selected)resolve(selected);else reject(new Error('Wallet connection cancelled.'))};
  $('#walletClose').onclick=()=>dialog.close();dialog.showModal();
 });
}
async function payBill(bill,cents,button){
 const wallet=adapter&&adapter.address===boundWallet?adapter:await connectWallet();
 button.textContent='Preparing payment...';
 let intent=await api('prepare',{id:bill.id,cents});
 if(intent.state==='prepared'){
  button.textContent='Approve in wallet...';
  const signed=await wallet.signTransaction(intent.wire);
  button.textContent='Sending to Solana...';
  intent=await api('broadcast',{id:bill.id,reference:intent.reference,signed});
 }
 show('<h2 id="modalTitle">Payment status</h2><p role="status" id="paymentStatus"></p><div id="receiptLink"></div>');
 const el=$('#paymentStatus'),link=$('#receiptLink');
 function display(entry){
  const labels={settled:'Received and verified on Solana.',failed:'Transaction failed.',expired:'Request expired.',review:'Under verification.'};
  el.textContent=money(entry.amount)+' / '+(labels[entry.state]||'Awaiting final confirmation. You can close this window and check Profile later.');
  link.replaceChildren();if(entry.signature)link.append(explorerLink(entry.signature));
 }
 display(intent);
 for(let n=0;n<36&&modal.open&&el.isConnected&&intent.state==='submitted';n++){
  await new Promise(done=>setTimeout(done,5000));if(!user||!el.isConnected)break;
  const me=await api('me');updateAccount(me);intent=me.picks.find(i=>i.reference===intent.reference)||intent;display(intent);
 }
 await updateMetrics();
}
