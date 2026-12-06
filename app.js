const API='https://obadfiyarkhrjpawnxcb.supabase.co/rest/v1/rpc/';
const apiKey='sb_publishable_bF7mZfGiaBTzYFBg3k2MUw_TWfl4fAs';
const key=name=>'hf-winter-event/v1/'+name;
const read=(name,fallback)=>JSON.parse(localStorage.getItem(key(name))??JSON.stringify(fallback));
const write=(name,value)=>localStorage.setItem(key(name),JSON.stringify(value));
const $=id=>document.getElementById(id);
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const field=(label,id,type='text',attrs='')=>`<label>${label}<input id="${id}" type="${type}" ${attrs} required></label>`;
const options=(values,selected)=>values.map(([id,name])=>`<option value="${escape(id)}" ${String(selected)===String(id)?'selected':''}>${escape(name)}</option>`).join('');
const numbers=Array.from({length:18},(_,i)=>i+1);
const random=()=>crypto.randomUUID()+crypto.randomUUID();
const message=m=>{$('message').textContent=m};
let board=read('board',null), owner=read('owner',''), me=read('player',''), admin=sessionStorage.getItem(key('admin')), verified=false;
let hole=1, busy=false, refreshing=false, editPlayer='',lastRender='',lastSyncError='',connection='';
if(location.hash.startsWith('#admin=')){admin=location.hash.slice(7);sessionStorage.setItem(key('admin'),admin);history.replaceState(null,'','#admin')}
if(location.hash.startsWith('#restore=')){const [id,token]=location.hash.slice(9).split('.');if(id&&token){me=id;owner=token;write('player',id);write('owner',token);history.replaceState(null,'','#card')}}
const route=()=>location.hash.slice(1)||'card';
const player=()=>board?.players.find(p=>p.id===me);
const shots=(hcp,si)=>Math.floor((hcp+18-si)/18);
const points=(p,h,g)=>g===0?0:Math.max(0,2+board.pars[h-1]+shots(p.handicap,board.indexes[h-1])-g);
const total=p=>Object.entries(p.holes).reduce((s,[h,g])=>s+points(p,+h,g),0);
function pending(){return read('pending:'+me,{})}
function localHoles(p){return {...p.holes,...Object.fromEntries(Object.entries(pending()).map(([h,v])=>[h,v.strokes]))}}
function nextHole(p){return numbers.find(h=>localHoles(p)[h]===undefined)??18}
async function rpc(name,body={}){
 const response=await fetch(API+name,{method:'POST',headers:{apikey:apiKey,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
 if(!response.ok){let err=await response.json().catch(()=>({}));throw Error(err.message||'Could not reach the event')}
 return response.json();
}
const act=(action,payload={},claim=admin)=>rpc('event_action',{action,claim,payload});
function panel(title,body){return '<article><h2>'+title+'</h2>'+body+'</article>'}
function leaderboard(){
 const ranked=board.players.map(p=>({...p,pts:total(p),thru:Object.keys(p.holes).length})).sort((a,b)=>b.pts-a.pts||a.name.localeCompare(b.name));
 return panel(board.phase==='closed'?'Final leaderboard':'Live leaderboard',ranked.length?`<table><thead><tr><th>Pos</th><th>Player</th><th>Thru</th><th>Pts</th></tr></thead><tbody>${ranked.map(p=>`<tr><td>${p.thru?1+ranked.filter(x=>x.pts>p.pts).length:'–'}</td><td class="name">${escape(p.name)}</td><td>${p.thru}/18</td><td><strong>${p.pts}</strong></td></tr>`).join('')}</tbody></table><p class="status">${connection||'Updates automatically as scores arrive.'}</p>`:'<p>The field will appear here when players join.</p>');
}
function card(){
 const p=player();
 if(!p)return panel('Join the event',board.phase==='closed'?'<p>Scoring has closed.</p>':`<form id="join">${field('Your name','name','text','maxlength="40" autocomplete="given-name"')}<button>Join event</button></form>`);
 if(board.phase==='setup'||p.handicap===null)return panel(escape(p.name),'<p>'+ (board.phase==='closed'?'Scoring has closed.':board.phase==='setup'?'You’re on the list. The organiser will open scoring after setting the course.':'Your organiser needs to confirm your playing handicap before you score.')+'</p>');
 const holes=localHoles(p), value=holes[hole], allowance=shots(p.handicap,board.indexes[hole-1]);
 return panel('My scorecard',`<p>${escape(p.name)} · Playing handicap ${p.handicap}</p><label class="hole-select">Hole<select id="hole">${options(numbers.map(h=>[h,h+' of 18']),hole)}</select></label><p>Par <b>${board.pars[hole-1]}</b> · Stroke index ${board.indexes[hole-1]} · Handicap strokes ${allowance}</p>
 ${board.phase==='open'?`<form id="score"><label for="gross">Gross strokes</label><div class="step"><button type="button" class="secondary" id="minus" aria-label="Subtract one stroke">−</button><input type="number" inputmode="numeric" min="1" max="99" id="gross" required value="${value||board.pars[hole-1]}"><button type="button" class="secondary" id="plus" aria-label="Add one stroke">+</button></div><output id="preview"></output><div class="actions"><button>Save &amp; next hole</button><button type="button" id="pickup" class="secondary">Picked up · 0 pts</button></div></form>`:'<p>Scoring has closed.</p>'}
 <p class="status" id="sync"></p><details><summary>All 18 holes</summary><table><thead><tr><th>Hole</th><th>Par</th><th>Strokes</th><th>Pts</th></tr></thead><tbody>${numbers.map(h=>`<tr><td>${h}</td><td>${board.pars[h-1]}</td><td>${holes[h]===undefined?'–':holes[h]||'Picked up'}</td><td>${holes[h]===undefined?'–':points(p,h,holes[h])}</td></tr>`).join('')}</tbody></table></details>`);
}
function organiser(){
 if(!verified)return panel('Organiser access','<p>Open your private organiser link to manage the event.</p>');
 const p=board.players.find(p=>p.id===editPlayer)||board.players[0]; editPlayer=p?.id||'';
 return panel('Event setup',`<p>Scoring is <b>${board.phase}</b>.</p>
 ${board.players.some(p=>Object.keys(p.holes).length)?'':`<form id="setup">${field('Course','courseName','text','maxlength="100" value="'+escape(board.course)+'"')}${field('Tees','tees','text','maxlength="50" value="'+escape(board.tees)+'"')}${field('Pars, holes 1–18','pars','text','placeholder="18 values, separated by commas" value="'+(board.pars||[]).join(', ')+'"')}${field('Stroke indexes, holes 1–18','si','text','placeholder="Enter each number from 1 to 18 once" value="'+(board.indexes||[]).join(', ')+'"')}<button>Save course &amp; open scoring</button></form>`}
 ${board.phase!=='setup'?'<p><button class="secondary" id="phase">'+(board.phase==='closed'?'Reopen scoring':'Close scoring')+'</button></p>':''}`)+panel('Player administration',p?`<label>Player<select id="managePlayer">${options(board.players.map(p=>[p.id,p.name]),p.id)}</select></label><form id="hcp">${field('Playing handicap','hcpValue','number','min="-10" max="54" value="'+(p.handicap??'')+'"')}<button>Confirm handicap</button></form>
 ${board.phase==='open'&&p.handicap!==null?`<details><summary>Correct a hole</summary><form id="correct"><label>Hole<select id="correctHole">${options(numbers.map(h=>[h,h]),1)}</select></label>${field('Gross strokes (0 for pickup)','correctGross','number','min="0" max="99"')}<button>Save correction</button></form></details>`:''}
 <details><summary>Restore card on another phone</summary><p>Creating a replacement link moves scoring access to the new device. Share it privately with this player.</p><button id="recover" class="secondary">Create replacement link</button><output class="private" id="recovery"></output></details>`:'<p>Players appear here after joining.</p>');
}
function render(force=false){
 const r=route(), p=player();
 const signature=JSON.stringify([r,verified,board?.phase,board?.course,board?.tees,r==='board'?board?.players:r==='admin'?board?.players.map(p=>[p.id,p.handicap,Object.keys(p.holes).length>0]):p,hole,pending(),connection]);
 if(!force&&signature===lastRender)return;
 if(!force&&r==='admin'&&$('page').contains(document.activeElement))return;
 lastRender=signature;
 $('course').textContent=board?.course?[board.course,board.tees+' tees'].join(' · '):'Individual Stableford · Event registration';
 document.querySelectorAll('nav a').forEach(a=>a.setAttribute('aria-current',a.hash==='#'+r?'page':'false'));
 $('page').innerHTML=r==='share'?panel('Scan to join','<img class="qr" src="join-qr.png" alt="QR code linking to event registration"><div class="actions"><a class="button" href="join-qr.png" download>Download QR code</a><button id="share" class="secondary">Copy spectator link</button></div>'):!board?panel('Event connection',connection||'Loading the event…'):r==='board'?leaderboard():r==='admin'?organiser():card();
 bind();
}
async function refresh(){
 if(refreshing)return;refreshing=true;
 try{board=await rpc('event_board');write('board',board);connection='';render()}catch{connection='Connection unavailable. Reconnecting…';render()}finally{refreshing=false}
}
async function flush(){
 if(busy||!me||!owner)return;busy=true;
 try{for(const [h,entry] of Object.entries(pending())){
 await act('score',{player:me,hole:+h,strokes:entry.strokes},owner);
 const q=pending();if(q[h]?.revision===entry.revision){delete q[h];write('pending:'+me,q)}
 const p=player();if(p)p.holes[h]=entry.strokes;
 }lastSyncError=''}catch(e){lastSyncError=e.message}finally{busy=false;syncLabel()}
}
function syncLabel(){if($('sync'))$('sync').textContent=Object.keys(pending()).length?'Saved on phone · awaiting leaderboard. '+lastSyncError:connection||(Object.keys(player()?.holes||{}).length?'On leaderboard':'Ready to score')}
function save(g){const p=player();const q=pending();q[hole]={strokes:g,revision:random()};write('pending:'+me,q);hole=nextHole(p);render(true);flush()}
function handler(id,event,fn){const el=$(id);if(el)el.addEventListener(event,async e=>{e.preventDefault();message('');try{await fn(e)}catch(err){message(err.message)}})}
function bind(){
 handler('join','submit',async()=>{owner=owner||random();write('owner',owner);me=await act('join',{name:$('name').value.trim()},owner);write('player',me);await refresh();render(true)});
 handler('hole','change',()=>{hole=+$('hole').value;render(true)});
 const preview=()=>{if($('preview'))$('preview').textContent=points(player(),hole,+$('gross').value)+' Stableford points'};
 for(const [id,delta] of [['minus',-1],['plus',1]])handler(id,'click',()=>{$('gross').value=Math.max(1,Math.min(99,+$('gross').value+delta));preview()});
 handler('gross','input',preview);preview();syncLabel();
 handler('score','submit',()=>save(+$('gross').value));handler('pickup','click',()=>save(0));
 handler('managePlayer','change',()=>{editPlayer=$('managePlayer').value;render(true)});
 const update=async(action,payload)=>{await act(action,payload);await refresh();render(true);message('Changes saved.')};
 handler('setup','submit',()=>{const list=id=>$(id).value.trim().split(/[\s,]+/).map(Number);return update('configure',{course:$('courseName').value,tees:$('tees').value,pars:list('pars'),indexes:list('si')})});
 handler('hcp','submit',()=>update('handicap',{player:editPlayer,handicap:+$('hcpValue').value}));
 handler('correct','submit',()=>update('score',{player:editPlayer,hole:+$('correctHole').value,strokes:+$('correctGross').value}));
 handler('phase','click',()=>update('phase',{phase:board.phase==='closed'?'open':'closed'}));
 handler('recover','click',async()=>{const token=random();await act('recover',{player:editPlayer,newKey:token});$('recovery').textContent=location.origin+location.pathname+'#restore='+editPlayer+'.'+token});
 handler('share','click',async()=>{await navigator.clipboard.writeText(location.origin+location.pathname+'#board');message('Spectator link copied.')});
}
async function start(){render();await refresh();if(player())hole=nextHole(player());if(admin){try{verified=await act('verify')}catch(e){message(e.message)}}render(true);await flush()}
window.addEventListener('hashchange',()=>{message('');render(true)});
window.addEventListener('online',async()=>{await flush();await refresh()});
setInterval(async()=>{if(!document.hidden){await flush();await refresh()}},3500);
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
start();
