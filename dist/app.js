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
const money=n=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(n);
let db, bills=[], payments=[], queue=[], filter='All', start=null, timer;
const modal=$('#modal'),receipt=$('.receipt');
function note(msg){$('#notice').textContent=msg;clearTimeout(timer);timer=setTimeout(()=>$('#notice').textContent='',3500)}
function store(name,mode,action){
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(name,mode),req=action(tx.objectStore(name));
  tx.oncomplete=()=>resolve(req.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
 });
}
async function load(){
 db=await new Promise((resolve,reject)=>{
  const req=indexedDB.open('on-my-tab',1);
  req.onupgradeneeded=()=>{for(const name of ['bills','payments'])req.result.createObjectStore(name,{keyPath:'id'})};
  req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)
 });
 bills=[...await store('bills','readonly',s=>s.getAll()),...samples];
 payments=await store('payments','readonly',s=>s.getAll());
 resetDeck();
}
function resetDeck(){
 queue=bills.filter(b=>(filter==='All'||filter===b.category)&&!payments.some(p=>p.id===b.id));render();
}
function render(){
 const b=queue[0];$('#position').textContent=queue.length+(queue.length===1?' bill in deck':' bills in deck');
 $('#category').textContent=b?b.category:'All clear';
 $('#title').textContent=b?b.title:'End of the stack';
 $('#amount').textContent=b?money(b.amount):'';
 $('#story').textContent=b?b.story:'Choose another category or submit a bill to the desk.';
 $('#alias').textContent=b?'@'+b.alias:'TAB';
 $('#currency').hidden=!b;
 const alias=b?.alias||'';
 $('.avatar').textContent=Array.from(alias).slice(0,2).join('').toUpperCase();
 $('.avatar').hidden=!b;
 $('.avatar').style.backgroundColor='hsl('+([...alias].reduce((n,c)=>n+c.codePointAt(0),0)%360)+' 38% 83%)';
 renderAttachment(b);
 $('.bill').scrollTop=0;
 $('#cover').disabled=!b;$('#pass').disabled=queue.length<2;
}
let attachments=[];
function renderAttachment(bill){
 for(const item of attachments)if(item.uploaded)URL.revokeObjectURL(item.url);
 const files=bill?.proofs??(bill?.proof?[bill.proof]:[]);
 attachments=files.map(file=>({url:URL.createObjectURL(file),name:file.name,pdf:file.type==='application/pdf',uploaded:true}));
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
function profile(){
 show('<h2 id="modalTitle">Your profile</h2><p>Activity saved in this browser.</p><div class="switch"><button id="picked">Picked up</button><button id="submitted">Submitted</button></div><div id="records"></div>');
 function display(submitted){
  $('#picked').setAttribute('aria-pressed',String(!submitted));
  $('#submitted').setAttribute('aria-pressed',String(submitted));
  const list=$('#records');list.replaceChildren();
  const entries=submitted?bills.filter(b=>!b.sample).sort((a,b)=>(b.time||0)-(a.time||0)):[...payments].sort((a,b)=>b.time-a.time);
  if(!entries.length)list.textContent=submitted?'Your submitted bills will appear here.':'Your picked-up bills will appear here.';
  for(const entry of entries){
   const status=submitted?(payments.some(p=>p.id===entry.id)?'Picked up':'Awaiting pickup'):'Preview pickup';
   activityRow(list,entry.title,'@'+entry.alias+' / '+status,entry.amount);
  }
 }
 $('#picked').onclick=()=>display(false);$('#submitted').onclick=()=>display(true);display(false);
}
function leaderboard(){
 show('<h2 id="modalTitle">Leaderboard</h2><p>Ranked by total amount picked up. This preview counts activity in this browser.</p><div id="rankings"></div>');
 const totals=new Map();
 for(const entry of payments){
  const donor=entry.donor||'You';
  const total=totals.get(donor)||{cents:0,count:0};
  total.cents+=Math.round(entry.amount*100);total.count++;totals.set(donor,total);
 }
 const list=$('#rankings');
 if(!totals.size){list.textContent='The first pickup opens the leaderboard.';return}
 const ranked=[...totals].sort((a,b)=>b[1].cents-a[1].cents||a[0].localeCompare(b[0]));
 ranked.forEach(([name,total],i)=>activityRow(list,(i+1)+'.  '+name,total.count+(total.count===1?' bill':' bills')+' picked up',total.cents/100));
}
function show(html){$('#content').onkeydown=null;$('#content').innerHTML=html;modal.setAttribute('aria-labelledby','modalTitle');modal.showModal()}
function cover(){
 const bill=queue[0];if(!bill||modal.open)return;
 show('<h2 id="modalTitle">Pick up this tab?</h2><strong id="confirmAmount"></strong><p id="confirmTitle"></p><p>This local preview adds the pickup to your profile. No money is transferred.</p><button class="primary" id="confirm">Confirm preview pickup →</button>');
 $('#confirmAmount').textContent=money(bill.amount);$('#confirmTitle').textContent=bill.title+' · @'+bill.alias;
 $('#confirm').onclick=async e=>{
  const btn=e.currentTarget;btn.disabled=true;
  const record={id:bill.id,title:bill.title,alias:bill.alias,amount:bill.amount,donor:'You',time:Date.now()};
  try{await store('payments','readwrite',s=>s.put(record));payments.push(record);resetDeck();modal.close();note('Pickup saved to your profile.')}
  catch{btn.disabled=false;note('Could not save the pickup. Please retry.')}
 };
}
function submitBill(){
 show('<h2 id="modalTitle">Submit a bill.</h2><p>Share a short story under a nickname. This submission stays in this browser.</p><form><label>Bill title<input name="title" required maxlength="58" placeholder="e.g. My electricity bill"></label><label>Category<select name="category"></select></label><label>Amount in USD<input name="amount" type="number" min="0.01" max="99999999" step="0.01" required></label><label>Your story<textarea name="story" rows="3" required maxlength="240"></textarea></label><label>Nickname<input name="alias" required maxlength="24"></label><label>Attachments (optional) &middot; JPG, PNG or PDF, 5 MB each<input name="proof" type="file" multiple accept="image/jpeg,image/png,application/pdf"></label><div id="selected-files"></div><p id="file-error" role="status"></p><button class="primary">Add to the bill desk →</button></form>');
 const form=$('form');for(const c of categories)form.elements.category.add(new Option(c,c));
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
  const bill={id:crypto.randomUUID(),time:Date.now(),category:f.get('category'),amount:Number(f.get('amount')),proofs:[...selected]};
  for(const key of ['title','story','alias']){bill[key]=f.get(key).trim();if(!bill[key]){form.elements[key].focus();return}}
  const btn=form.querySelector('button');btn.disabled=true;
  try{await store('bills','readwrite',s=>s.add(bill));bills.unshift(bill);choose('All');modal.close();location.hash='desk';note('Your bill is on the desk.')}
  catch{btn.disabled=false;note('Could not save this bill. Check browser storage and retry.')}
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
load().catch(()=>{render();$('[data-open]').disabled=true;note('Please enable browser storage to use the local desk.')});
