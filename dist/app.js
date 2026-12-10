const $ = s => document.querySelector(s);
const categories = ['Utilities','Housing','Car','Debt','Crypto loss'];
const tokenAmount=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const money=n=>tokenAmount.format(n)+' USDC';
let boundWallet=null,adapter=null,received=[],leaders=[],botLeaders=[],user=null,bills=[],payments=[],queue=[],filter='All',timer;
const modal=$('#modal'),receipt=$('.receipt');
function note(msg){$('#notice').textContent=msg;clearTimeout(timer);timer=setTimeout(()=>$('#notice').textContent='',3500)}
async function api(op,body){
 const response=await fetch('/api/tab?op='+op,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
 const result=await response.json();
 if(!response.ok){const err=new Error(result.error||'Could not reach TAB.');err.status=response.status;throw err}
 return result;
}
function updateAccount(me){
 if(user!==me.user)adapter=null;
 user=me.user;boundWallet=me.wallet||null;payments=me.picks||[];received=me.received||[];
 $('#profileButton span').textContent=user?'@'+user:'Profile';
 $('#profileButton').title=user?'Profile: @'+user:'Profile';
}
async function load(){
 const [me,shared]=await Promise.all([api('me'),api('feed')]);
 updateAccount(me);bills=shared;resetDeck();
}
let accountRequest=null,registering=false;
function authMode(register){
 registering=register;
 $('#authTitle').textContent=register?'Create your TAB account':'Sign in to TAB';
 $('#authSubmit').textContent=register?'Create account':'Sign in';
 $('#authMode').textContent=register?'Use an existing account':'Create an account';
 $('#authForm').elements.password.autocomplete=register?'new-password':'current-password';
 $('#authError').textContent='';
}
function authenticate(){
 if(user)return Promise.resolve(true);
 if(accountRequest)return accountRequest;
 const dialog=$('#authDialog');$('#authForm').reset();authMode(false);dialog.showModal();
 accountRequest=new Promise(resolve=>dialog.addEventListener('close',()=>{accountRequest=null;resolve(Boolean(user))},{once:true}));
 return accountRequest;
}
$('#closeAuth').onclick=()=>$('#authDialog').close();
$('#authMode').onclick=()=>authMode(!registering);
$('#authForm').onsubmit=async e=>{
 e.preventDefault();const form=e.currentTarget,button=$('#authSubmit');button.disabled=true;
 try{
  await api(registering?'register':'login',{name:form.elements.name.value.trim(),password:form.elements.password.value});
  updateAccount(await api('me'));resetDeck();updateMetrics();form.reset();$('#authDialog').close();
 }catch(error){$('#authError').textContent=error.message}
 finally{button.disabled=false}
};
async function uploadFiles(selected){
 const files=[],chunkSize=2*1024*1024;
 for(const file of selected){
  const id=crypto.randomUUID();
  for(let offset=0;offset<file.size;offset+=chunkSize){
   const data=await new Promise((resolve,reject)=>{
    const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.onerror=()=>reject(new Error('Could not read attachment.'));r.readAsDataURL(file.slice(offset,offset+chunkSize));
   });
   await api('chunk',{file:id,index:offset/chunkSize,data});
  }
  files.push({id,name:file.name,bytes:file.size,type:file.type});
 }
 return files;
}
function resetDeck(){
 queue=bills.filter(b=>filter==='All'||filter===b.category);render();
}
function fundingFor(bill){
 const target=Math.round(bill.amount*100),raised=bill.raisedCents||0;
 return {target,raised,remaining:Math.max(0,target-raised)};
}
function renderFunding(bill){
 $('#funding').hidden=!bill;
 $('#cover').disabled=!bill;
 if(!bill)return;
 const {target,raised,remaining}=fundingFor(bill);
 $('#fundBar').max=target;$('#fundBar').value=Math.min(raised,target);
 $('#fundRaised').textContent=money(raised/100)+' raised';
 $('#fundLeft').textContent=remaining?money(remaining/100)+' left':'Fully funded';
 $('#cover').disabled=!remaining||(!bill.recipient&&!bill.showcase)||bill.alias===user;
}
function render(){
 const b=queue[0];
 $('#category').textContent=b?b.category+(b.showcase?' / Example bill':''):'All clear';
 $('#title').textContent=b?b.title:(filter==='All'?'No public bills yet':'No matching bills');
 $('#amount').textContent=b?tokenAmount.format(b.amount):'';
 $('#story').textContent=b?b.story:'Publish a bill with your verified receiving wallet to accept USDC.';
 $('#alias').textContent=b?'@'+b.alias:'TAB';
 $('#currency').hidden=!b;
 $('#emptySubmit').hidden=Boolean(b);
 const alias=b?.alias||'';
 $('.avatar').textContent=Array.from(alias).slice(0,2).join('').toUpperCase();
 $('.avatar').hidden=!b;
 $('.avatar').style.backgroundColor='hsl('+([...alias].reduce((n,c)=>n+c.codePointAt(0),0)%360)+' 38% 83%)';
 renderAttachment(b);
 $('.bill').scrollTop=0;
 renderFunding(b);$('#pass').disabled=queue.length<2;
}
let attachments=[];
function renderAttachment(bill){
 for(const item of attachments)if(item.uploaded)URL.revokeObjectURL(item.url);
 const files=bill?.proofs??(bill?.proof?[bill.proof]:[]);
 attachments=files.map(file=>({url:URL.createObjectURL(file),name:file.name,pdf:file.type==='application/pdf',uploaded:true}));
 if(bill?.media)attachments=bill.media.map(f=>({url:f.url,name:f.name,pdf:f.type==='application/pdf'}));
 const strip=$('#attachments');strip.replaceChildren();strip.hidden=!attachments.length;
 attachments.slice(0,4).forEach((item,i)=>{
  const btn=document.createElement('button');btn.type='button';btn.className='proof-tile';
  btn.setAttribute('aria-label','Open attachment '+(i+1)+' of '+attachments.length);
  if(item.pdf){btn.textContent='PDF'}else{
   const image=new Image();image.src=item.url;image.alt='';image.draggable=false;btn.append(image);
  }
  if(i===3&&attachments.length>4){
   const more=document.createElement('span');more.textContent='+'+(attachments.length-4);btn.append(more);
  }
  btn.onclick=()=>openAttachment(i);strip.append(btn);
 });
}
function openAttachment(index){
 if(busy||!attachments[index])return;
 show('<h2 id="modalTitle">Bill attachments</h2><div id="proof-view"></div><div class="proof-nav"><button id="prev-proof">Previous</button><span id="proof-position" aria-live="polite"></span><button id="next-proof">Next</button></div>');
 function display(){
  const item=attachments[index],view=$('#proof-view');view.replaceChildren();
  if(item.pdf){
   const link=document.createElement('a');link.textContent='Open PDF: '+item.name;link.href=item.url;link.target='_blank';link.rel='noopener';view.append(link);
  }else{
   const img=new Image();img.className='proof-image';img.alt=item.name||'Bill attachment';img.src=item.url;view.append(img);
  }
  $('#proof-position').textContent=(index+1)+' / '+attachments.length;
  $('#prev-proof').disabled=index===0;$('#next-proof').disabled=index===attachments.length-1;
 }
 function step(delta){index=Math.max(0,Math.min(attachments.length-1,index+delta));display()}
 $('#prev-proof').onclick=()=>step(-1);$('#next-proof').onclick=()=>step(1);
 $('#content').onkeydown=e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();step(e.key==='ArrowLeft'?-1:1)}};
 display();
}
function pass(){
 if(queue.length<2)return;
 const index=1+Math.floor(Math.random()*(queue.length-1));
 const [next]=queue.splice(index,1);queue.push(queue.shift());queue.unshift(next);render();
}
function activityRow(container,title,detail,value){
 const row=document.createElement('div'),info=document.createElement('div');
 const caption=document.createElement('span'),amount=document.createElement('strong');
 row.className='row';info.textContent=title;caption.textContent=detail;
 amount.textContent=money(value);info.append(caption);row.append(info,amount);container.append(row);
}
async function profile(){
 if(!await authenticate())return;
 try{updateAccount(await api('me'))}catch{note('Could not refresh your profile.');return}
 show('<h2 id="modalTitle">Your profile</h2><p id="profileName"></p><p class="break" id="walletAddress"></p><button class="account-secondary" id="manageWallet">Link wallet</button><div class="switch"><button id="picked">Sent</button><button id="incoming">Received</button><button id="submitted">Submitted</button></div><div id="records"></div><button class="account-secondary" id="signout">Sign out</button>');
 $('#profileName').textContent='@'+user;
 $('#walletAddress').textContent=boundWallet?'Solana: '+boundWallet:'Link a wallet to publish or pay.';
 $('#manageWallet').hidden=Boolean(boundWallet);
 $('#manageWallet').onclick=async()=>{try{await connectWallet();profile()}catch(error){note(error.message)}};
 $('#signout').onclick=async e=>{
  const btn=e.currentTarget;btn.disabled=true;
  try{await api('logout',{});updateAccount({user:null});resetDeck();modal.close();note('Signed out.')}
  catch(error){note(error.message);btn.disabled=false}
 };
 function display(tab){
  for(const key of ['picked','incoming','submitted'])$('#'+key).setAttribute('aria-pressed',String(key===tab));
  const list=$('#records');list.replaceChildren();
  const sent=tab==='picked',posted=tab==='submitted';
  const entries=posted?bills.filter(b=>b.alias===user):sent?payments:received;
  if(!entries.length)list.textContent=posted?'Your submitted bills will appear here.':sent?'Your payment requests will appear here.':'Verified incoming payments will appear here.';
  for(const entry of entries){
   const detail=posted?money((entry.raisedCents||0)/100)+' received':(sent?'To @'+entry.alias:'From @'+entry.donor)+' / '+entry.state;
   activityRow(list,entry.title,detail,entry.amount);
   if(!posted&&entry.signature)list.append(explorerLink(entry.signature));
  }
 }
 for(const key of ['picked','incoming','submitted'])$('#'+key).onclick=()=>display(key);
 display('picked');
}
function leaderboard(){
 show('<h2 id="modalTitle">Leaderboard</h2><p>Confirmed on Solana</p><div id="rankings"></div>');
 const list=$('#rankings');if(!leaders.length)list.textContent='No settled donations yet.';
 leaders.forEach((item,i)=>activityRow(list,(i+1)+'. @'+item.name,'Verified contributions',item.cents/100));
 if(botLeaders.length){
  const heading=document.createElement('h3');heading.textContent='Example entries';list.append(heading);
  botLeaders.forEach((item,i)=>activityRow(list,(i+1)+'. @'+item.name,'Bot account',item.cents/100));
 }
}
function show(html){$('#content').onkeydown=null;$('#content').innerHTML=html;modal.setAttribute('aria-labelledby','modalTitle');modal.showModal()}
function cover(){
 const bill=queue[0];if(!bill||(!bill.recipient&&!bill.showcase)||modal.open)return;
 const {remaining}=fundingFor(bill);if(!remaining)return;
 show('<h2 id="modalTitle">Help pay this bill</h2><p id="confirmTitle"></p><form id="helpForm"><label for="helpAmount">Your contribution (USDC)</label><input id="helpAmount" type="number" inputmode="decimal" step="0.01" min="0.01" required><div class="portions" role="group" aria-label="Percentage of remaining balance"></div><small id="portionBasis"></small><p class="break" id="recipient"></p><p>Your wallet sends USDC directly to this address. You pay the SOL network fee and any cost to create the receiving token account.</p><p role="status" id="helpError"></p><button class="primary" id="confirm">Continue to wallet</button></form>');
 $('#confirmTitle').textContent=bill.title+' / @'+bill.alias;$('#recipient').textContent='Recipient: '+bill.recipient;
 const amount=$('#helpAmount'),form=$('#helpForm'),group=$('.portions');
 amount.max=(remaining/100).toFixed(2);
 $('#portionBasis').textContent='Percentages apply to the '+money(remaining/100)+' still needed.';
 for(const pct of [10,25,50,100]){
  const button=document.createElement('button');button.type='button';button.textContent=pct+'%';
  button.setAttribute('aria-pressed','false');
  button.onclick=()=>{amount.value=(Math.max(1,Math.round(remaining*pct/100))/100).toFixed(2);for(const item of group.children)item.setAttribute('aria-pressed',String(item===button))};
  group.append(button);
 }
 group.firstElementChild.click();
 if(bill.showcase){
  $('#recipient').textContent='Bot account. Choose a user-posted bill to contribute real USDC.';
  $('#recipient').nextElementSibling.hidden=true;
  $('#confirm').textContent='Payments disabled';$('#confirm').disabled=true;
  form.onsubmit=e=>e.preventDefault();return;
 }
 amount.oninput=()=>{for(const item of group.children)item.setAttribute('aria-pressed','false')};
 form.onsubmit=async e=>{
  e.preventDefault();
  const cents=Math.round(amount.valueAsNumber*100),btn=$('#confirm');btn.disabled=true;
  try{
   if(!await authenticate())return;
   await payBill(bill,cents,btn);
  }catch(error){const el=$('#helpError')||$('#paymentStatus');if(el)el.textContent=error.message+' Check Profile before retrying a signed payment.';updateMetrics()}
  finally{btn.disabled=false;btn.textContent='Continue to wallet'}
 };
}
function submitBill(){
 show('<h2 id="modalTitle">Submit a bill.</h2><p>Your username, story and attachments will be public. Remove private details before sharing.</p><form><label>Bill title<input name="title" required maxlength="58" placeholder="e.g. My electricity bill"></label><label>Category<select name="category"></select></label><label>Funding target in USDC<input name="amount" type="number" min="0.01" max="99999999" step="0.01" required></label><label>Your story<textarea name="story" rows="3" required maxlength="240"></textarea></label><label>Attachments (optional) &middot; Up to 8 JPG, PNG or PDF files, 5 MB each</label><input name="proof" type="file" multiple accept="image/jpeg,image/png,application/pdf" hidden><div class="upload-action"><button type="button" id="chooseFiles">Choose files</button><span id="fileCount" role="status">No files selected</span></div><div id="selected-files"></div><p id="file-error" role="status"></p><button class="primary">Add to the bill desk →</button></form>');
 const form=$('#content form');for(const c of categories)form.elements.category.add(new Option(c,c));
 const selected=[];
 const picker=form.elements.proof;
 $("#chooseFiles").onclick=()=>picker.click();
 function renderFiles(){
  $('#fileCount').textContent=selected.length ? selected.length+' file'+(selected.length===1?'':'s')+' selected' : 'No files selected';
  const list=$('#selected-files');list.replaceChildren();
  selected.forEach((file,index)=>{
   const row=document.createElement('div'),name=document.createElement('span'),remove=document.createElement('button');
   name.textContent=file.name;remove.type='button';remove.textContent='Remove';
   remove.setAttribute('aria-label','Remove '+file.name);
   remove.onclick=()=>{selected.splice(index,1);renderFiles()};
   row.append(name,remove);list.append(row);
  });
 }
 picker.onchange=()=>{
  const invalid=[];
  for(const file of picker.files){
   if(file.size>5*1024*1024||!['image/jpeg','image/png','application/pdf'].includes(file.type)){invalid.push(file.name);continue}
   selected.push(file);
  }
  picker.value='';renderFiles();
  $('#file-error').textContent=invalid.length?'Unsupported type or over 5 MB: '+invalid.join(', '):'';
 };
 form.onsubmit=async e=>{
  e.preventDefault();const f=new FormData(form);
  if(selected.length>8){$('#file-error').textContent='Choose up to eight attachments.';return}
  const title=f.get('title').trim(),story=f.get('story').trim();
  if(!title||!story){$('#file-error').textContent='Add a title and story.';return}
  if(!await authenticate())return;
  const btn=form.querySelector('.primary');btn.disabled=true;
  const id=form.dataset.billId||(form.dataset.billId=crypto.randomUUID());
  try{
   if(!boundWallet)await connectWallet();
   btn.textContent='Publishing...';
   const bill=await api('submit',{id,title,story,category:f.get('category'),amount:Number(f.get('amount')),files:await uploadFiles(selected)});
   bills=[bill,...bills.filter(b=>b.id!==bill.id)];choose('All');modal.close();note('Your bill is on the desk.');updateMetrics();
  }catch(error){$('#file-error').textContent=error.message;if(error.status===401)updateAccount({user:null})}
  finally{btn.disabled=false;btn.textContent='Publish bill'}

 };
}
const billFilter=$('.bill-filter');
function choose(value){
 filter=value;$('#filterName').textContent=value==='All'?'All bills':value;
 for(const input of $('#filters').elements)input.checked=input.value===value;
 billFilter.open=false;resetDeck();
}
for(const category of ['All',...categories]){
 const label=document.createElement('label'),input=document.createElement('input');
 input.type='radio';input.name='desk-filter';input.value=category;input.checked=category===filter;
 input.onchange=()=>{choose(category);billFilter.querySelector('summary').focus()};
 label.append(input,category==='All'?'All bills':category);$('#filters').append(label);
}
document.addEventListener('pointerdown',e=>{if(!billFilter.contains(e.target))billFilter.open=false});
billFilter.addEventListener('keydown',e=>{if(e.key==='Escape'){billFilter.open=false;billFilter.querySelector('summary').focus()}});
$('#emptySubmit').onclick=submitBill;
$('#profileButton').onclick=profile;
$('#rankButton').onclick=leaderboard;
$('.close').onclick=()=>modal.close();
$('[data-open]').onclick=submitBill;
const reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
let busy=false,pointer=null,dragX=0,dragging=false,suppressClick=false;
const clamp=(value,min,max)=>Math.min(max,Math.max(min,value));
function highlight(direction){
 $('#pass').classList.toggle('intent',direction<0);
 $('#cover').classList.toggle('intent',direction>0);
}
async function swipe(direction){
 if(busy||modal.open||(direction<0?$('#pass'):$('#cover')).disabled){
  receipt.style.transform='';return;
 }
 busy=true;
 const current=queue[0];
 try{
  if(!reducedMotion.matches){
   const from=getComputedStyle(receipt).transform;
   const exit=receipt.animate([{transform:from,opacity:1},{transform:'translateX('+direction*receipt.offsetWidth*.85+'px) rotate('+direction*16+'deg)',opacity:0}],{duration:190,easing:'ease-in',fill:'forwards'});
   await exit.finished;exit.cancel();
  }
  receipt.style.transform='';
  if(queue[0]===current && !modal.open){if(direction<0)pass();else cover()}
  if(!modal.open&&!reducedMotion.matches)receipt.animate([{opacity:.45,transform:'scale(.97)'},{opacity:1,transform:'none'}],{duration:160});
 }finally{busy=false;highlight(0)}
}
$('#pass').onclick=()=>swipe(-1);$('#cover').onclick=()=>swipe(1);
receipt.onkeydown=e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();swipe(e.key==='ArrowLeft'?-1:1)}};
receipt.onpointerdown=e=>{
 if(!e.isPrimary||e.button!==0||busy)return;
 pointer={id:e.pointerId,x:e.clientX,y:e.clientY};dragX=0;dragging=false;suppressClick=false;
};
receipt.onpointermove=e=>{
 if(!e.isPrimary||busy)return;
 const bounds=receipt.parentElement.getBoundingClientRect();
 if(!reducedMotion.matches){
  receipt.style.setProperty('--light-x',clamp(100*(e.clientX-bounds.left)/bounds.width,0,100)+'%');
  receipt.style.setProperty('--light-y',clamp(100*(e.clientY-bounds.top)/bounds.height,0,100)+'%');
 }
 if(pointer?.id!==e.pointerId)return;
 dragX=e.clientX-pointer.x;
 if(!dragging){
  if(Math.abs(dragX)<6||Math.abs(dragX)<Math.abs(e.clientY-pointer.y))return;
  dragging=true;receipt.setPointerCapture(e.pointerId);receipt.classList.add('dragging');
 }
 receipt.style.transform='translateX('+dragX*.86+'px) rotate('+clamp(dragX/17,-15,15)+'deg)';
 highlight(Math.abs(dragX)>28?Math.sign(dragX):0);
};
function finish(e,commit){
 if(pointer?.id!==e.pointerId)return;
 const distance=e.clientX-pointer.x;
 const acts=commit&&dragging&&Math.abs(distance)>Math.min(62,receipt.offsetWidth*.16);
 suppressClick=dragging;pointer=null;dragging=false;
 receipt.classList.remove('dragging');
 if(acts)swipe(Math.sign(distance));else{receipt.style.transform='';highlight(0)}
 receipt.style.removeProperty('--light-x');receipt.style.removeProperty('--light-y');
}
window.addEventListener('pointerup',e=>finish(e,true));
window.addEventListener('pointercancel',e=>finish(e,false));
receipt.addEventListener('click',e=>{if(suppressClick){e.preventDefault();e.stopImmediatePropagation();suppressClick=false}},true);
load().catch(()=>{bills=[];resetDeck();note('Could not load the shared desk. Refresh to retry.')});

const donationAddress=$('#copyDonation code').textContent.trim();
$('#copyDonation').onclick=async()=>{
 try{await navigator.clipboard.writeText(donationAddress);note('Solana address copied.')}
 catch{const range=document.createRange();range.selectNodeContents($('#copyDonation code'));const selection=getSelection();selection.removeAllRanges();selection.addRange(range);note('Address selected. Copy it to your clipboard.')}
};
let metricsPending=false;
async function updateMetrics(){
 if(document.hidden||metricsPending)return;
 metricsPending=true;
 try{
  const data=await api('metrics');
  leaders=data.leaders||[];
  botLeaders=data.simulation?.leaders||[];
  const bots=data.simulation;
  $('#registeredCount').textContent=(data.registered+(bots?.registered??0)).toLocaleString('en-US');
  $('#postedCount').textContent=data.published.toLocaleString('en-US');
  $('#receivedTotal').textContent=money((data.receivedCents+(bots?.cents??0))/100);
  $('#activityBreakdown').hidden=!bots;
  if(bots){
   $('#activityBreakdown').textContent='Confirmed receipts: '+money(data.receivedCents/100)+' / Example entries: '+money(bots.cents/100);
  }
  if(data.published!==bills.length&&!modal.open&&!busy){
   const current=queue[0]?.id;
   bills=await api('feed');resetDeck();
   const index=queue.findIndex(b=>b.id===current);
   if(index>0){queue.unshift(...queue.splice(index,1));render()}
  }
  for(const bill of bills)bill.raisedCents=data.byBill?.[bill.id]||0;
  renderFunding(queue[0]);
 }catch{
  $('#activityBreakdown').hidden=true;
  for(const id of ['registeredCount','postedCount','receivedTotal'])document.getElementById(id).textContent='\u2014';
 }finally{metricsPending=false}
}
document.addEventListener('visibilitychange',updateMetrics);
setInterval(updateMetrics,55000);
updateMetrics();
