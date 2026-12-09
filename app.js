const $ = s => document.querySelector(s);
const categories = ['Utilities','Housing','Car','Debt','Crypto loss'];
const samples = [
 ['June power bill','Utilities',184.72,'My hours got cut just as the summer heat kicked in. A little help keeping the lights on would go a long way.','nightowl'],
 ['A mortgage instalment','Housing',1260,'One missed shift turned into a tight month. This would cover my share of the mortgage.','maple'],
 ['Keeping the car','Car',318.45,'This car gets me to the early shift before the buses start running. One payment is coming up.','earlybird'],
 ['Last student loan payment','Debt',246,'After years of chipping away, this is the last payment on my student loan.','smallsteps'],
 ['A rough trade','Crypto loss',92.6,'I closed a losing position. Sharing the loss here in case someone feels like picking it up.','paperhands'],
 ['Water for the month','Utilities',67.18,'My first water bill after moving into a place of my own.','westwindow']
].map(([title,category,amount,story,alias],i)=>({id:'sample-'+i,title,category,amount,story,alias,sample:true}));
const tokenAmount=new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
const money=n=>tokenAmount.format(n)+' USDC';
let user=null,bills=[],payments=[],queue=[],filter='All',timer;
const modal=$('#modal'),receipt=$('.receipt');
function note(msg){$('#notice').textContent=msg;clearTimeout(timer);timer=setTimeout(()=>$('#notice').textContent='',3500)}
async function api(op,body){
 const response=await fetch('/api/tab?op='+op,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
 const result=await response.json();
 if(!response.ok){const err=new Error(result.error||'Could not reach TAB.');err.status=response.status;throw err}
 return result;
}
function updateAccount(me){
 user=me.user;payments=me.picks||[];
 $('#profileButton span').textContent=user?'@'+user:'Profile';
 $('#profileButton').title=user?'Profile: @'+user:'Profile';
}
async function load(){
 const [me,shared]=await Promise.all([api('me'),api('feed')]);
 updateAccount(me);bills=[...shared,...samples];resetDeck();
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
 $('#cover').disabled=!remaining;
}
function render(){
 const b=queue[0];
 $('#category').textContent=b?b.category:'All clear';
 $('#title').textContent=b?b.title:'End of the stack';
 $('#amount').textContent=b?tokenAmount.format(b.amount):'';
 $('#story').textContent=b?b.story:'Choose another category or submit a bill to the desk.';
 $('#alias').textContent=b?'@'+b.alias:'TAB';
 $('#currency').hidden=!b;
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
 if(bill?.sample){
  const id=bill.id.split('-')[1];
  attachments.push({url:'statements/'+id+'.png',name:'Statement'});
  if(id==='0')attachments.push({url:'statements/0-detail.png',name:'Billing detail'});
 }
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
 show('<h2 id="modalTitle">Your profile</h2><p id="profileName"></p><div class="switch"><button id="picked">Picked up</button><button id="submitted">Submitted</button></div><div id="records"></div><button class="account-secondary" id="signout">Sign out</button>');
 $('#profileName').textContent='@'+user;
 $('#signout').onclick=async e=>{
  const btn=e.currentTarget;btn.disabled=true;
  try{await api('logout',{});updateAccount({user:null});resetDeck();modal.close();note('Signed out.')}
  catch(error){note(error.message);btn.disabled=false}
 };
 function display(submitted){
  $('#picked').setAttribute('aria-pressed',String(!submitted));
  $('#submitted').setAttribute('aria-pressed',String(submitted));
  const list=$('#records');list.replaceChildren();
  const entries=submitted?bills.filter(b=>!b.sample&&b.alias===user).sort((a,b)=>(b.time||0)-(a.time||0)):[...payments].sort((a,b)=>b.time-a.time);
  if(!entries.length)list.textContent=submitted?'Your submitted bills will appear here.':'Your picked-up bills will appear here.';
  for(const entry of entries){
   const status=submitted?'Published':'Preview pickup';
   activityRow(list,entry.title,'@'+entry.alias+' / '+status,entry.amount);
  }
 }
 $('#picked').onclick=()=>display(false);$('#submitted').onclick=()=>display(true);display(false);
}
function leaderboard(){
 show('<h2 id="modalTitle">Leaderboard</h2><p>Donors are ranked by confirmed payments.</p><div id="rankings">No settled donations yet.</div>');
}
function show(html){$('#content').onkeydown=null;$('#content').innerHTML=html;modal.setAttribute('aria-labelledby','modalTitle');modal.showModal()}
function cover(){
 const bill=queue[0];if(!bill||modal.open)return;
 const {remaining}=fundingFor(bill);if(!remaining)return;
 show('<h2 id="modalTitle">Help pay this bill</h2><p id="confirmTitle"></p><form id="helpForm"><label for="helpAmount">Your contribution (USDC)</label><input id="helpAmount" type="number" inputmode="decimal" step="0.01" min="0.01" required><div class="portions" role="group" aria-label="Percentage of remaining balance"></div><small id="portionBasis"></small><p>Payment preview. No money will be transferred.</p><p role="status" id="helpError"></p><button class="primary" id="confirm">Save preview</button></form>');
 $('#confirmTitle').textContent=bill.title+' / @'+bill.alias;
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
 amount.oninput=()=>{for(const item of group.children)item.setAttribute('aria-pressed','false')};
 form.onsubmit=async e=>{
  e.preventDefault();
  const cents=Math.round(amount.valueAsNumber*100),btn=$('#confirm');btn.disabled=true;
  try{
   if(!await authenticate())return;
   await api('preview',{id:bill.id,cents});updateAccount(await api('me'));resetDeck();modal.close();note('Preview saved. No payment was made.');
  }catch(error){$('#helpError').textContent=error.message;updateMetrics()}
  finally{btn.disabled=false}
 };
}
function submitBill(){
 show('<h2 id="modalTitle">Submit a bill.</h2><p>Your username, story and attachments will be public. Remove private details before sharing.</p><form><label>Bill title<input name="title" required maxlength="58" placeholder="e.g. My electricity bill"></label><label>Category<select name="category"></select></label><label>Funding target in USDC<input name="amount" type="number" min="0.01" max="99999999" step="0.01" required></label><label>Your story<textarea name="story" rows="3" required maxlength="240"></textarea></label><label>Attachments (optional) &middot; Up to 8 JPG, PNG or PDF files, 5 MB each<input name="proof" type="file" multiple accept="image/jpeg,image/png,application/pdf"></label><div id="selected-files"></div><p id="file-error" role="status"></p><button class="primary">Add to the bill desk →</button></form>');
 const form=$('#content form');for(const c of categories)form.elements.category.add(new Option(c,c));
 const selected=[];
 const picker=form.elements.proof;
 function renderFiles(){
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
   btn.textContent='Publishing?';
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
load().catch(()=>{bills=[...samples];resetDeck();note('Could not load the shared desk. Refresh to retry.')});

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
  $('#registeredCount').textContent=data.registered.toLocaleString('en-US');
  $('#postedCount').textContent=data.published.toLocaleString('en-US');
  $('#receivedTotal').textContent=money(data.receivedCents/100);
  for(const bill of bills)bill.raisedCents=data.byBill?.[bill.id]||0;
  renderFunding(queue[0]);
 }catch{
  for(const id of ['registeredCount','postedCount','receivedTotal'])document.getElementById(id).textContent='\u2014';
 }finally{metricsPending=false}
}
document.addEventListener('visibilitychange',updateMetrics);
setInterval(updateMetrics,55000);
updateMetrics();
