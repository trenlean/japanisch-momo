{
'use strict';
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const DAY=864e5, HOUR=36e5;
const pad2=n=>String(n).padStart(2,'0');
const dkey=t=>{const d=new Date(t-4*HOUR);return d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate())};
const today=()=>dkey(Date.now());
const dayStart=()=>{const d=new Date(Date.now()-4*HOUR);d.setHours(4,0,0,0);return d.getTime()};
const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
const LEVELS=['kana',5,4,3,2,1];
const LNAME=l=>l==='kana'?'Kana':'N'+l;
const POS={n:'Nomen',v1:'Verb, Gruppe 2 (る)',v5:'Verb, Gruppe 1 (う)',vs:'Verb mit する',vk:'Verb, unregelmäßig',ai:'い-Adjektiv',an:'な-Adjektiv',adv:'Adverb',expr:'Ausdruck',num:'Zahl',pron:'Pronomen',cnt:'Zählwort'};
const toast=m=>{const t=$('#toast');t.textContent=m;t.style.display='block';clearTimeout(toast.h);toast.h=setTimeout(()=>t.style.display='none',2600)};
const cu=n=>{try{return window.claude&&window.claude.use?window.claude.use(n).catch(()=>null):Promise.resolve(null)}catch(e){return Promise.resolve(null)}};

/* ---------- FSRS-5 ---------- */
const W=[0.40255,1.18385,3.173,15.69105,7.1949,0.5345,1.4604,0.0046,1.54575,0.1192,1.01925,1.9395,0.11,0.29605,2.2698,0.2315,2.9898,0.51655,0.6621];
const DECAY=-0.5,FACTOR=19/81,RET=0.9;
const clampD=d=>Math.min(10,Math.max(1,d));
const D0=g=>clampD(W[4]-Math.exp(W[5]*(g-1))+1);
const Rof=(t,s)=>Math.pow(1+FACTOR*t/s,DECAY);
const ivl=s=>Math.min(36500,Math.max(1,Math.round(s/FACTOR*(Math.pow(RET,1/DECAY)-1))));
function schedule(rec,g,now){
  // rec: [s,d,due,last,reps,lapses] or null
  let s,d,reps=0,lapses=0;
  if(!rec){s=W[g-1];d=D0(g)}
  else{
    [s,d]=rec;reps=rec[4];lapses=rec[5];
    const t=Math.max(0,(now-rec[3])/DAY), r=Rof(t,s);
    if(t<0.5){s=s*Math.exp(W[17]*(g-3+W[18]))}
    else if(g===1){s=Math.min(s,W[11]*Math.pow(d,-W[12])*(Math.pow(s+1,W[13])-1)*Math.exp(W[14]*(1-r)));lapses++}
    else{s=s*(1+Math.exp(W[8])*(11-d)*Math.pow(s,-W[9])*(Math.exp(W[10]*(1-r))-1)*(g===2?W[15]:1)*(g===4?W[16]:1))}
    const dd=-W[6]*(g-3), d1=d+dd*(10-d)/9;
    d=clampD(W[7]*D0(4)+(1-W[7])*d1);
  }
  s=Math.max(0.1,s);
  const days=g===1?1:ivl(s);
  return [+s.toFixed(3),+d.toFixed(3),dayStart()+days*DAY,now,reps+1,lapses];
}

/* ---------- Daten ---------- */
let KANA=[],KANJI=[],VOCAB=[],GRAM=[];
const ITEMS=new Map(); const ORDER={}; const KVOC=new Map(); const STROKES={};
async function loadData(){
  const get=async f=>{const r=await fetch('data/'+f);if(!r.ok)throw new Error(f);return r.json()};
  [KANA,KANJI,VOCAB,GRAM]=await Promise.all(['kana.json','kanji.json','vocab.json','grammar.json'].map(get));
  KANA.forEach(x=>ITEMS.set(x.id,{id:x.id,t:'kana',l:'kana',x}));
  KANJI.forEach(x=>ITEMS.set('j:'+x.k,{id:'j:'+x.k,t:'kanji',l:x.n,x}));
  VOCAB.forEach(x=>ITEMS.set(x.id,{id:x.id,t:'vocab',l:x.n,x}));
  GRAM.forEach(x=>ITEMS.set(x.id,{id:x.id,t:'gram',l:x.n,x}));
  ORDER.kana=[...KANA.filter(k=>k.s==='h'),...KANA.filter(k=>k.s==='k')].map(k=>k.id);
  for(const n of [5,4,3,2,1]){
    const streams=[KANJI.filter(k=>k.n===n).map(k=>'j:'+k.k),VOCAB.filter(v=>v.n===n).map(v=>v.id),GRAM.filter(g=>g.n===n).map(g=>g.id)];
    const all=[];streams.forEach(st=>st.forEach((id,i)=>all.push([(i+0.5)/st.length,id])));
    all.sort((a,b)=>a[0]-b[0]);ORDER[n]=all.map(a=>a[1]);
  }
  for(const v of VOCAB) for(const ch of v.w) if(/[一-鿿]/.test(ch)){if(!KVOC.has(ch))KVOC.set(ch,[]);KVOC.get(ch).push(v)}
}
async function strokesFor(ch){
  const isKana=/[぀-ヿ]/.test(ch);
  const key=isKana?'kana':'n'+(ITEMS.get('j:'+ch)?.l||1);
  if(!STROKES[key]){STROKES[key]=fetch('data/strokes-'+key+'.json').then(r=>r.json()).catch(()=>({}))}
  return (await STROKES[key])[ch]||null;
}

/* ---------- Zustand & Speicher ---------- */
const LS='nihongo-tagebuch-v1';
const fresh=()=>({set:{perDay:15,level:'auto',rev:false,auto:true},srs:{},log:{},cu:{},tests:{}});
let S=fresh();
try{const j=localStorage.getItem(LS);if(j)S=Object.assign(fresh(),JSON.parse(j))}catch(e){}
const chunkOf=id=>{if(id.startsWith('meta'))return 'meta';const it=ITEMS.get(id.startsWith('r:')?id.slice(2):id);return it?(it.l==='kana'?'kana':'n'+it.l):'misc'};
const CHUNKS=['meta','kana','n5','n4','n3','n2','n1','misc'];
let dirty=new Set(),db=null,uid=null,saveT=null,writing=Promise.resolve();
function touch(ch){S.cu[ch]=Date.now();if(ch==='meta'&&typeof reportState==='function')reportState();dirty.add(ch);try{localStorage.setItem(LS,JSON.stringify(S))}catch(e){}clearTimeout(saveT);saveT=setTimeout(flush,1500)}
function chunkData(ch){if(ch==='meta')return {set:S.set,log:S.log,tests:S.tests||{}};const o={};for(const k in S.srs)if(chunkOf(k)===ch)o[k]=S.srs[k];return o}
function flush(){
  if(!db||!uid||!dirty.size)return;
  const list=[...dirty];dirty.clear();
  writing=writing.then(async()=>{
    for(const ch of list){
      try{await db.collection('data/users/'+uid).doc(ch).set({j:JSON.stringify(chunkData(ch)),upd:S.cu[ch]||Date.now()});setSync('Gespeichert')}
      catch(e){dirty.add(ch);setSync('Nur auf diesem Gerät gespeichert')}
    }
  });
}
const setSync=t=>{$('#sync').textContent=t};
async function connectDb(){
  db=await cu('db');
  const user=await cu('user');
  if(!db||!user){setSync('Auf diesem Gerät gespeichert');return}
  try{uid=await user.id()}catch(e){uid=null}
  if(!uid){db=null;setSync('Auf diesem Gerät gespeichert');return}
  let changed=false;
  const timer=setTimeout(()=>setSync('Verbindung langsam …'),10000);
  try{
    for(const ch of CHUNKS){
      const snap=await db.collection('data/users/'+uid).doc(ch).get();
      if(!snap.exists)continue;
      const d=snap.data();
      if((d.upd||0)>(S.cu[ch]||0)){
        const o=JSON.parse(d.j);
        if(ch==='meta'){S.set=Object.assign(fresh().set,o.set);S.log=o.log||{};S.tests=o.tests||S.tests||{}}
        else{for(const k in S.srs)if(chunkOf(k)===ch)delete S.srs[k];Object.assign(S.srs,o)}
        S.cu[ch]=d.upd;changed=true;
      }else if((S.cu[ch]||0)>(d.upd||0))dirty.add(ch);
    }
    clearTimeout(timer);setSync('Synchronisiert');
    try{localStorage.setItem(LS,JSON.stringify(S))}catch(e){}
    if(dirty.size)flush();
    if(changed&&!$('#sheet').classList.contains('open'))route();
  }catch(e){clearTimeout(timer);setSync('Offline: Fortschritt lokal gespeichert')}
}
const logDay=(k,n=1)=>{const d=today();S.log[d]=S.log[d]||{};S.log[d][k]=(S.log[d][k]||0)+n;touch('meta')};
const L=()=>S.log[today()]||{};

/* ---------- Erinnerungen (Push über Supabase) ---------- */
const PUSH={url:'https://klexxrnvaglqywzblyna.supabase.co',key:'sb_publishable_BtJWWYyWVOsswrgyqX0J0w_pj771FJy',vapid:'BKq6fYjHzJkj6mnH2R9wQWl4PLstvCBBMcrh28aDII5csw1pbqY7dZaSNGofQtFm2EklUf2UTBEJa1qr13R3drE'};
const pushRpc=(n,a,keep)=>fetch(PUSH.url+'/rest/v1/rpc/'+n,{method:'POST',keepalive:!!keep,headers:{apikey:PUSH.key,'Content-Type':'application/json'},body:JSON.stringify(a)}).then(async r=>{if(!r.ok){let m='';try{const j=await r.json();m=j.message||j.msg||j.error||''}catch(e){}throw new Error('Server '+r.status+(m?': '+m:''))}},e=>{if(e&&e.message&&e.message.startsWith('Server'))throw e;throw new Error('Server nicht erreichbar')});
const b64u=s=>{const p='='.repeat((4-s.length%4)%4),b=atob((s+p).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(b,c=>c.charCodeAt(0))};
const isIOS=()=>/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
const pushOk=()=>'serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
const remindOn=()=>!!(S.set.remind&&S.set.remind.on)&&pushOk()&&Notification.permission==='granted';
async function getSub(){const reg=await navigator.serviceWorker.ready;return reg.pushManager.getSubscription()}
async function remindEnable(mode){
  if(!pushOk()){toast(isIOS()&&!standalone()?'Auf dem iPhone zuerst über Teilen → „Zum Home-Bildschirm“ installieren und von dort öffnen':'Dieses Gerät kann keine Benachrichtigungen');return false}
  const perm=await Notification.requestPermission();
  if(perm!=='granted'){toast('Benachrichtigungen sind in den Handy-Einstellungen blockiert');return false}
  try{
    const reg=await navigator.serviceWorker.ready;
    const sub=await reg.pushManager.getSubscription()||await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64u(PUSH.vapid)});
    const j=sub.toJSON();let tz='Europe/Berlin';try{tz=Intl.DateTimeFormat().resolvedOptions().timeZone||tz}catch(e){}
    await pushRpc('momo_save',{p_endpoint:j.endpoint,p_p256dh:j.keys.p256dh,p_auth:j.keys.auth,p_mode:mode,p_tz:tz});
    S.set.remind={on:true,mode};touch('meta');reportState(true);return true;
  }catch(e){toast('Erinnerung konnte nicht eingerichtet werden: '+(e.message||e));return false}
}
async function remindDisable(){
  S.set.remind=Object.assign({},S.set.remind,{on:false});touch('meta');
  try{const sub=await getSub();if(sub){await pushRpc('momo_drop',{p_endpoint:sub.endpoint}).catch(()=>{});await sub.unsubscribe()}}catch(e){}
}
let repT=null;
function reportState(now){
  clearTimeout(repT);if(!remindOn())return;
  const go=async()=>{try{const sub=await getSub();if(!sub)return;
    let last=null;for(const k in S.log){const x=S.log[k];if(((x.r||0)+(x.n||0))>0&&(!last||k>last))last=k}
    const learnedToday=last===today();const end=dayStart()+(learnedToday?2:1)*DAY;
    const due=Object.keys(S.srs).filter(id=>S.srs[id][2]<end).length;
    await pushRpc('momo_state',{p_endpoint:sub.endpoint,p_learned:last,p_due:due,p_streak:streak()},true)}catch(e){}};
  if(now)go();else repT=setTimeout(go,4000);
}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'&&repT){reportState(true)}});

/* ---------- Abfragen ---------- */
const rec=id=>S.srs[id];
const isLearned=id=>!!S.srs[id];
const isSolid=id=>S.srs[id]&&S.srs[id][0]>=21;
function dueList(){const end=dayStart()+DAY;return Object.keys(S.srs).filter(id=>S.srs[id][2]<end&&(ITEMS.has(id)||(id.startsWith('r:')&&ITEMS.has(id.slice(2))))).sort((a,b)=>S.srs[a][2]-S.srs[b][2])}
function currentLevel(){
  const g=gateLevel();
  if(S.set.level!=='auto'){const l=S.set.level==='kana'?'kana':+S.set.level;return g!=null&&LEVELS.indexOf(l)>LEVELS.indexOf(g)?g:l}
  for(const l of LEVELS)if(ORDER[l].some(id=>!isLearned(id))||!passed(l))return l;
  return 1;
}
function nextNew(n){
  const out=[];let l=currentLevel();const start=LEVELS.indexOf(l);
  for(let i=start;i<LEVELS.length&&out.length<n;i++){for(const id of ORDER[LEVELS[i]]){if(!isLearned(id)){out.push(id);if(out.length>=n)break}}
    if(!passed(LEVELS[i]))break}/* nächste Stufe erst nach bestandenem Abschlusstest */
  return out;
}
const newLeft=()=>Math.max(0,S.set.perDay+(L().bonus||0)-(L().n||0));
function streak(){let n=0;const d=new Date(Date.now()-4*HOUR);const has=k=>{const x=S.log[k];return x&&((x.r||0)+(x.n||0))>0};
  let k=dkey(Date.now());if(!has(k)){d.setDate(d.getDate()-1)}
  for(;;){k=d.getFullYear()+'-'+pad2(d.getMonth()+1)+'-'+pad2(d.getDate());if(has(k)){n++;d.setDate(d.getDate()-1)}else break}
  return n}

/* ---------- Audio ---------- */
let jaVoice=null,jaVoices=[];
/* Stimmen nach Qualität sortieren: neuronale/Online-Stimmen zuerst, alte Kompakt-Stimmen zuletzt */
function voiceScore(v){const n=v.name||'';let s=0;
  if(/natural|neural|online/i.test(n))s+=60;            // Edge/Windows: „Microsoft Nanami Online (Natural)“
  if(/premium/i.test(n))s+=55;if(/enhanced|erweitert|verbessert/i.test(n))s+=45; // iOS: heruntergeladene Stimmen
  if(/google/i.test(n))s+=40;                           // Android/Chrome: „Google 日本語“
  if(/nanami|keita|aoi|daichi|mayu|naoki|shiori/i.test(n))s+=20;
  if(/o-ren|kyoko|otoya|hattori|haruka|ayumi|ichiro|sayaka/i.test(n))s+=10;
  if(/compact|espeak/i.test(n))s-=50;if(!v.localService)s+=5;if(/^ja[-_]JP/i.test(v.lang))s+=3;return s}
function pickVoice(){try{jaVoices=speechSynthesis.getVoices().filter(v=>/^ja/i.test(v.lang)).sort((a,b)=>voiceScore(b)-voiceScore(a));
  const want=S&&S.set&&S.set.voice;jaVoice=(want&&jaVoices.find(v=>v.voiceURI===want))||jaVoices[0]||null}catch(e){}}
/* Momo-Stimme: fertige Aufnahmen (VOICEVOX) unter audio/<hash>.mp3, Hash wie in tools/voicevox_audio.py */
const useMomo=()=>!(S&&S.set&&S.set.voice)||S.set.voice==='momo';
function audioKey(t){let h=0x811c9dc5;for(let i=0;i<t.length;i++){h^=t.charCodeAt(i);h=Math.imul(h,0x01000193)>>>0}return h.toString(16).padStart(8,'0')}
let player=null,noAudio=new Set();
function stopAudio(){try{if(player){player.pause()}}catch(e){}try{speechSynthesis.cancel()}catch(e){}}
function playMomo(text,rate){return new Promise(res=>{
  if(noAudio.has(text))return res(false);
  const h=audioKey(text);if(!player){player=new Audio();player.preload='auto'}
  const p=player;let done=false;const end=ok=>{if(!done){done=true;p.onerror=null;if(!ok)noAudio.add(text);res(ok)}};
  p.onerror=()=>end(false);p.src='audio/'+h.slice(0,2)+'/'+h+'.mp3';
  try{p.preservesPitch=true;p.webkitPreservesPitch=true}catch(e){}
  p.defaultPlaybackRate=rate;p.playbackRate=rate;
  const pr=p.play();if(pr&&pr.then)pr.then(()=>end(true),e=>end(e&&e.name==='NotAllowedError'));else end(true)})}
if(window.speechSynthesis){pickVoice();speechSynthesis.onvoiceschanged=pickVoice;setTimeout(pickVoice,800)}
const voiceRate=()=>(S&&S.set&&S.set.rate)||1;
async function speak(text,rate=1){
  text=String(text).replace(/[\[\]]/g,'').trim();if(!text)return;stopAudio();
  if(useMomo()&&await playMomo(text,rate*voiceRate()))return;
  rate=rate*voiceRate()*.9; // Handystimmen etwas langsamer, dann klingen sie deutlicher
  if(window.speechSynthesis&&!jaVoice)pickVoice();
  if(window.speechSynthesis&&jaVoice){speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(text);u.lang=jaVoice.lang||'ja-JP';u.voice=jaVoice;u.rate=rate;u.pitch=1;speechSynthesis.speak(u);return}
  const t=await cu('tts');
  if(t){try{await t.speak(text,{language:'ja',rate:Math.max(.7,Math.min(1.5,rate))})}catch(e){if(e&&e.code==='not_granted')toast('Sprachausgabe ist ausgeschaltet')}return}
  if(window.speechSynthesis){speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(text);u.lang='ja-JP';u.rate=rate;speechSynthesis.speak(u);return}
  toast('Auf diesem Gerät gibt es keine japanische Stimme');
}
const SPK='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13"/></svg>';
const spkBtn=(t,label='Anhören',rate=1)=>`<button class="speak" data-say="${esc(t)}" data-rate="${rate}" aria-label="${esc(label)}" title="${esc(label)}">${SPK}</button>`;
document.addEventListener('click',e=>{const b=e.target.closest('[data-say]');if(b){speak(b.dataset.say,+b.dataset.rate||1)}});
const sayOf=it=>{const x=it.x;if(it.t==='kana')return x.c;if(it.t==='vocab')return x.r;if(it.t==='kanji')return [...x.on.slice(0,2),...x.kun.slice(0,2).map(k=>k.replace(/[.\-]/g,''))].join('、')||x.k;if(it.t==='gram')return x.ex[0][1];return ''};
const kunFmt=k=>esc(k).replace(/\.(.*)$/,'<span class="mute">$1</span>').replace(/-/g,'〜');

/* ---------- Schreibfeld & Strichfolge ---------- */
async function strokeSvg(el,ch,{animate=true,ghost=true}={}){
  const st=await strokesFor(ch);
  if(!st){el.innerHTML=`<svg viewBox="0 0 109 109"><text x="54.5" y="80" text-anchor="middle" font-size="80" font-family="Klee One" fill="currentColor" opacity=".18">${esc(ch)}</text></svg>`;return 0}
  el.innerHTML=`<svg viewBox="0 0 109 109" aria-label="Strichfolge ${esc(ch)}">${ghost?st.map(d=>`<path d="${esc(d)}" stroke="var(--line)" stroke-width="3.5"/>`).join(''):''}<g class="an">${st.map(d=>`<path d="${esc(d)}" stroke="var(--ink)" stroke-width="3.5"/>`).join('')}</g></svg>`;
  if(!animate)return st.length;
  const ps=[...el.querySelectorAll('.an path')];
  const reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
  ps.forEach(p=>{const L=p.getTotalLength();p.style.strokeDasharray=L;p.style.strokeDashoffset=L});
  let t=200;const tok=el.dataset.tok=Math.random();
  ps.forEach((p,i)=>{const L=p.getTotalLength(),dur=reduce?0:Math.max(250,L*9);setTimeout(()=>{if(el.dataset.tok!=tok)return;p.style.transition=`stroke-dashoffset ${dur}ms linear`;p.style.strokeDashoffset=0;p.style.stroke=i===ps.length-1?'var(--ink)':'var(--ink)'},t);t+=dur+(reduce?0:180)});
  return st.length;
}
function makePad(box){
  const c=document.createElement('canvas');box.appendChild(c);
  const ctx=c.getContext('2d');let drawing=false,last=null;
  const fit=()=>{const r=box.getBoundingClientRect(),dpr=devicePixelRatio||1;const img=c.width?ctx.getImageData(0,0,c.width,c.height):null;c.width=r.width*dpr;c.height=r.height*dpr;ctx.scale(dpr,dpr);ctx.lineCap='round';ctx.lineJoin='round';ctx.lineWidth=Math.max(5,r.width*0.032);ctx.strokeStyle=getComputedStyle(document.body).color};
  const ro=new ResizeObserver(fit);ro.observe(box);
  const pos=e=>{const r=c.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top]};
  c.addEventListener('pointerdown',e=>{drawing=true;last=pos(e);c.setPointerCapture(e.pointerId);ctx.beginPath();ctx.arc(last[0],last[1],ctx.lineWidth/2,0,7);ctx.fillStyle=ctx.strokeStyle;ctx.fill()});
  c.addEventListener('pointermove',e=>{if(!drawing)return;const p=pos(e);ctx.beginPath();ctx.moveTo(...last);ctx.lineTo(...p);ctx.stroke();last=p});
  const up=()=>{drawing=false};c.addEventListener('pointerup',up);c.addEventListener('pointercancel',up);
  return{clear:()=>ctx.clearRect(0,0,c.width,c.height)};
}
function writingBlock(ch,hint){
  const id='w'+Math.random().toString(36).slice(2);
  setTimeout(async()=>{
    const ani=document.getElementById(id+'a'),pd=document.getElementById(id+'p');if(!ani)return;
    const n=await strokeSvg(ani,ch);
    document.getElementById(id+'n').textContent=n?n+' Striche':'';
    const g=document.getElementById(id+'g');await strokeSvg(g,ch,{animate:false,ghost:true});g.querySelector('.an')?.remove();
    const pad=makePad(pd);
    document.getElementById(id+'c').onclick=()=>pad.clear();
    document.getElementById(id+'r').onclick=()=>strokeSvg(ani,ch);
    document.getElementById(id+'t').onclick=()=>{g.style.visibility=g.style.visibility==='hidden'?'visible':'hidden'};
  });
  return `<div class="write"><div><div class="pad" id="${id}a"></div><div class="row" style="justify-content:center;margin-top:8px"><button class="btn sm" id="${id}r">Strichfolge abspielen</button><span class="small mute" id="${id}n"></span></div></div>
  <div><div class="pad" id="${id}p"><div id="${id}g" style="position:absolute;inset:0"></div></div><div class="row" style="justify-content:center;margin-top:8px"><button class="btn sm" id="${id}c">Löschen</button><button class="btn sm" id="${id}t">Vorlage an/aus</button></div>${hint?`<p class="small mute" style="text-align:center">${hint}</p>`:''}</div></div>`;
}

/* ---------- Lektions- und Detailinhalt ---------- */
function clozeHtml(s,show){return esc(s).replace(/\[(.+?)\]/g,(m,a)=>show?`<span class="hl">${a}</span>`:`<span class="gap" aria-label="Lücke">${'　'.repeat(Math.max(1,Math.min(4,a.length)))}</span>`)}
const plain=s=>s.replace(/[\[\]]/g,'');
function lessonHtml(it){
  const x=it.x;
  if(it.t==='kana'){
    const row=KANA.filter(k=>k.s===x.s&&k.g===x.g&&Math.floor(k.o/5)===Math.floor(x.o/5)&&k.g==='Grundzeichen');
    const twin=KANA.find(k=>k.s!==x.s&&k.o===x.o);
    return `<div class="face"><div class="big">${esc(x.c)}</div><div class="mid">${esc(x.r)} ${spkBtn(x.c)}</div><div class="mute small">${x.s==='h'?'Hiragana':'Katakana'} · ${esc(x.g)}${twin?` · ${x.s==='h'?'Katakana':'Hiragana'}: <span class="jp">${esc(twin.c)}</span>`:''}</div></div>
    ${row.length>1?`<p class="small mute">Zeile: <span class="jp" style="font-size:20px">${row.map(k=>esc(k.c)).join(' ')}</span></p>`:''}
    ${x.g!=='Yōon (Kombinationen)'?writingBlock(x.c,'Zeichne mit dem Finger oder der Maus nach.'):''}`;
  }
  if(it.t==='kanji'){
    const words=(KVOC.get(x.k)||[]).slice(0,5);
    return `<div class="face"><div class="big">${esc(x.k)}</div><div class="mid" style="font-size:26px">${esc(x.m)}${x.en?' <span class="chip">englisch</span>':''}</div></div>
    <dl class="kv"><dt>On-Lesung</dt><dd class="jp" style="font-size:20px">${x.on.map(esc).join('、')||'–'} ${x.on.length?spkBtn(x.on.join('、'),'On-Lesung anhören'):''}</dd><dt>Kun-Lesung</dt><dd class="jp" style="font-size:20px">${x.kun.map(kunFmt).join('、')||'–'}</dd><dt>Striche</dt><dd>${x.s}</dd><dt>Stufe</dt><dd>N${x.n}</dd></dl>
    ${words.length?`<h3>Wörter mit ${esc(x.k)}</h3>${words.map(v=>`<div class="ex"><span class="jp">${esc(v.w)}</span> <span class="r">${esc(v.r)}</span> ${spkBtn(v.r)}<br>${esc(v.m)}</div>`).join('')}`:''}
    ${writingBlock(x.k)}`;
  }
  if(it.t==='vocab'){
    const ks=[...x.w].filter(c=>ITEMS.has('j:'+c)).map(c=>ITEMS.get('j:'+c).x);
    return `<div class="face"><div class="mid jp">${esc(x.w)}</div>${x.w!==x.r?`<div class="jp" style="font-size:22px">${esc(x.r)}</div>`:''}<div style="font-size:22px;margin-top:6px">${esc(x.m)} ${spkBtn(x.r)}</div><div class="small mute">${esc(POS[x.p]||x.p)} · ${x.s?'Ergänzung (JMdict)':esc(x.t)} · N${x.n}</div></div>
    ${ks.length?`<h3>Kanji im Wort</h3><div class="row">${ks.map(k=>`<span class="chip"><span class="jp" style="font-size:18px">${esc(k.k)}</span> ${esc(k.m)}</span>`).join('')}</div>`:''}`;
  }
  if(it.t==='gram'){
    return `<div class="lesson"><span class="chip red">Grammatik N${x.n}</span><h2 style="margin-top:10px" class="jp">${esc(x.t)}</h2><p style="font-size:19px;margin:0">${esc(x.m)}</p><p>${esc(x.x)}</p>
    ${x.ex.map(e=>`<div class="ex"><div class="jp">${clozeHtml(e[0],true)} ${spkBtn(e[1])}</div><div class="r jp">${esc(e[1])}</div><div>${esc(e[2])}</div></div>`).join('')}</div>`;
  }
  return '';
}

/* ---------- Sitzung ---------- */
let Q=[],qi=0,sess=null;
function openSheet(){$('#sheet').classList.add('open');document.body.style.overflow='hidden'}
function closeSheet(){$('#sheet').classList.remove('open');document.body.style.overflow='';sess=null;stopAudio();route()}
$('#sclose').onclick=closeSheet;
function startSession(mode){
  Q=[];qi=0;sess={mode,graded:new Set(),start:Date.now(),ok:0,n:0};
  const due=dueList();
  if(mode==='all'||mode==='rev')shuffle(due.slice(0,250)).forEach(id=>Q.push({k:'quiz',id}));
  if(mode==='all'||mode==='new'){
    const ids=nextNew(newLeft());
    for(let i=0;i<ids.length;i+=5){const b=ids.slice(i,i+5);b.forEach(id=>Q.push({k:'lesson',id}));shuffle(b.slice()).forEach(id=>Q.push({k:'quiz',id,fresh:true}))}
  }
  if(mode==='all'||mode==='write'){writeChars().forEach(ch=>Q.push({k:'write',ch}))}
  if(mode==='all'||mode==='speak'){speakSents().forEach(s=>Q.push({k:'speak',s}))}
  Q.push({k:'done'});
  if(Q.length===1&&mode!=='all'){const tw=testWaiting();toast(mode==='rev'?'Heute ist nichts mehr fällig.':tw?`Bestehe zuerst den Abschlusstest ${LNAME(tw)}.`:'Für heute ist nichts mehr offen.');sess=null;return}
  openSheet();show();
}
function writeChars(){
  const ids=Object.keys(S.srs).filter(id=>{const it=ITEMS.get(id);return it&&(it.t==='kanji'||(it.t==='kana'&&it.x.g!=='Yōon (Kombinationen)'))}).sort((a,b)=>S.srs[b][3]-S.srs[a][3]);
  let pick=ids.slice(0,6);shuffle(pick);pick=pick.slice(0,3);
  if(!pick.length)pick=nextNew(20).filter(id=>{const it=ITEMS.get(id);return it&&(it.t==='kana'||it.t==='kanji')}).slice(0,3);
  return pick.map(id=>{const it=ITEMS.get(id);return it.t==='kana'?it.x.c:it.x.k});
}
function speakSents(){
  const learnedG=GRAM.filter(g=>isLearned(g.id));
  let pool=[];(learnedG.length?learnedG:GRAM.slice(0,4)).forEach(g=>g.ex.forEach(e=>pool.push(e)));
  const lv=VOCAB.filter(v=>isLearned(v.id));
  if(pool.length<5)lv.forEach(v=>pool.push([v.w,v.r,v.m]));
  return shuffle(pool).slice(0,5);
}
function prog(){const tot=Q.length-1;$('#sprog').style.width=(tot?Math.min(100,qi/tot*100):100)+'%';$('#scount').textContent=Q[qi]&&Q[qi].k!=='done'&&Q[qi].k!=='tdone'?`${qi+1} / ${tot}`:''}
function next(){qi++;show()}
function show(){
  prog();const q=Q[qi],b=$('#sbody');b.scrollTop=0;window.scrollTo(0,0);
  if(!q)return closeSheet();
  if(q.k==='lesson'){const it=ITEMS.get(q.id);b.innerHTML=`<div class="qkind">Neu · ${kindName(it)}</div>${lessonHtml(it)}<button class="btn pri" id="go">Verstanden, weiter</button>`;$('#go').onclick=next;$('#go').focus({preventScroll:true});if(S.set.auto&&it.t!=='gram')speak(sayOf(it));return}
  if(q.k==='quiz')return quiz(q);
  if(q.k==='write'){b.innerHTML=`<div class="qkind">Schreiben</div><h2 style="margin:0">Schreib <span class="jp">${esc(q.ch)}</span> drei Mal nach</h2><p class="mute" style="margin:0">Schau dir zuerst die Strichfolge an, dann schreib im rechten Kästchen. Mit „Vorlage an/aus“ versteckst du die Hilfslinien.</p>${writingBlock(q.ch)}<button class="btn pri" id="go">Fertig, weiter</button>`;$('#go').onclick=()=>{logDay('w');next()};return}
  if(q.k==='speak')return speakCard(q);
  if(q.k==='done')return doneCard();
  if(q.k==='test')return testCard(q);
  if(q.k==='tdone')return testDone();
}
const kindName=it=>({kana:it&&it.x.s==='h'?'Hiragana':'Katakana',kanji:'Kanji',vocab:'Vokabel',gram:'Grammatik'})[it.t];
function quiz(q){
  const b=$('#sbody'),rev=q.id.startsWith('r:'),it=ITEMS.get(rev?q.id.slice(2):q.id),x=it.x;
  if(it.t==='kana'){
    b.innerHTML=`<div class="qkind">${kindName(it)} · Wie liest man das?</div><div class="deck"><div class="face"><div class="big">${esc(x.c)}</div></div></div>
    <input class="txt" id="inp" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="in Romaji tippen, z. B. ka" aria-label="Lesung in Romaji"><div id="fb"></div><div class="row"><button class="btn pri" id="chk">Prüfen</button><button class="btn" id="idk">Weiß ich nicht</button></div>`;
    const inp=$('#inp');setTimeout(()=>inp.focus(),30);
    const check=(given)=>{const a=(given??inp.value).trim().toLowerCase();const ok=a&&(a===x.r||x.alt.includes(a));inp.disabled=true;
      $('#fb').innerHTML=`<div class="fb ${ok?'ok':'no'}">${ok?'Richtig':'Richtig ist'}: <b>${esc(x.r)}</b> ${spkBtn(x.c)}</div>`;speak(x.c);
      b.querySelector('.row').innerHTML=`<button class="btn pri" id="nx">Weiter</button>${!ok&&a?'<button class="btn" id="ovr">Ich lag richtig (Tippfehler)</button>':''}`;
      const go=g=>{grade(q,g)};$('#nx').onclick=()=>go(ok?3:1);$('#nx').focus();const o=$('#ovr');if(o)o.onclick=()=>go(3)};
    $('#chk').onclick=()=>check();$('#idk').onclick=()=>check('');inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();check()}};
    return;
  }
  let front='',back='',label='';
  if(it.t==='kanji'){label='Kanji · Bedeutung und Lesung?';front=`<div class="big">${esc(x.k)}</div>`;
    back=`<div class="mid" style="font-size:26px">${esc(x.m)}</div><dl class="kv" style="text-align:left;margin-top:10px"><dt>On</dt><dd class="jp" style="font-size:20px">${x.on.map(esc).join('、')||'–'}</dd><dt>Kun</dt><dd class="jp" style="font-size:20px">${x.kun.map(kunFmt).join('、')||'–'}</dd></dl>${(KVOC.get(x.k)||[]).slice(0,2).map(v=>`<div class="small"><span class="jp" style="font-size:18px">${esc(v.w)}</span> ${esc(v.r)} – ${esc(v.m)}</div>`).join('')}`}
  if(it.t==='vocab'&&!rev){label='Vokabel · Lesung und Bedeutung?';front=`<div class="mid jp">${esc(x.w)}</div>`;
    back=`${x.w!==x.r?`<div class="jp" style="font-size:24px">${esc(x.r)}</div>`:''}<div style="font-size:22px">${esc(x.m)} ${spkBtn(x.r)}</div><div class="small mute">${esc(POS[x.p]||'')}</div>`}
  if(it.t==='vocab'&&rev){label='Vokabel · Wie heißt das auf Japanisch?';front=`<div class="mid" style="font-size:30px">${esc(x.m)}</div><div class="small mute">${esc(POS[x.p]||'')}</div>`;
    back=`<div class="mid jp">${esc(x.w)}</div>${x.w!==x.r?`<div class="jp" style="font-size:22px">${esc(x.r)}</div>`:''}${spkBtn(x.r)}`}
  if(it.t==='gram'){const r=rec(q.id),e=x.ex[((r?r[4]:0)+(q.fresh?0:1))%x.ex.length];label='Grammatik · Ergänze die Lücke';
    front=`<div style="font-size:18px;margin-bottom:10px">${esc(e[2])}</div><div class="sent">${clozeHtml(e[0],false)}</div>`;
    back=`<div class="sent">${clozeHtml(e[0],true)} ${spkBtn(e[1])}</div><div class="jp mute">${esc(e[1])}</div><div class="small" style="margin-top:8px"><b class="jp">${esc(x.t)}</b> · ${esc(x.m)}</div>`}
  b.innerHTML=`<div class="qkind">${label}${q.again?' · Nochmal':''}</div><div class="deck"><div class="face" id="face">${front}</div></div><div id="act"><button class="btn pri" id="rv" style="width:100%">Antwort zeigen <span class="small">(Leertaste)</span></button></div>`;
  $('#rv').focus({preventScroll:true});
  $('#rv').onclick=()=>{
    $('#face').insertAdjacentHTML('beforeend',`<div class="back">${back}</div>`);
    if(S.set.auto)speak(it.t==='gram'?plain(x.ex[0][1]):sayOf(it));
    const r=rec(q.id),pv=g=>{if(q.again)return '';const n=schedule(r,g,Date.now());const d=Math.round((n[2]-dayStart())/DAY);return g===1?'heute nochmal':d<31?`${d} T.`:d<365?`${Math.round(d/30)} Mon.`:`${(d/365).toFixed(1)} J.`};
    $('#act').innerHTML=`<div class="grades"><button class="g1" data-g="1">Nochmal<small>${pv(1)}</small></button><button data-g="2">Schwer<small>${pv(2)}</small></button><button class="g3" data-g="3">Gut<small>${pv(3)}</small></button><button data-g="4">Leicht<small>${pv(4)}</small></button></div><p class="small mute" style="text-align:center">Tasten 1–4</p>`;
    $('#act').querySelectorAll('[data-g]').forEach(bt=>bt.onclick=()=>grade(q,+bt.dataset.g));
    $('#act [data-g="3"]').focus({preventScroll:true});
  };
}
function grade(q,g){
  if(!q.again&&!sess.graded.has(q.id)){
    sess.graded.add(q.id);
    const wasNew=!S.srs[q.id];
    S.srs[q.id]=schedule(S.srs[q.id],g,Date.now());
    if(wasNew){logDay('n');if(S.set.rev){const it=ITEMS.get(q.id);if(it&&it.t==='vocab'&&!S.srs['r:'+q.id]){/* Umkehrkarte morgen fällig */S.srs['r:'+q.id]=[W[2],D0(3),dayStart()+DAY,Date.now(),0,0]}}}
    else{logDay('r');if(g>1)logDay('ok')}
    touch(chunkOf(q.id));
  }
  if(g===1){Q.splice(Math.min(Q.length-1,qi+4),0,{k:'quiz',id:q.id,again:true})}
  next();
}
function speakCard(q){
  const [jp,rd,de]=q.s,b=$('#sbody');let step=0;
  const render=()=>{
    b.innerHTML=`<div class="qkind">Hören &amp; Nachsprechen</div>
    <div class="face">${step===0?`<p style="font-size:19px;margin:0 0 12px">Hör erst nur zu. Was verstehst du?</p><div class="row" style="justify-content:center">${spkBtn(plain(rd),'Normal anhören')}<button class="btn sm" data-say="${esc(plain(rd))}" data-rate="0.7">Langsam</button></div>`
    :`<div class="sent">${esc(plain(jp))}</div><div class="jp mute">${esc(plain(rd))}</div><div style="font-size:18px;margin-top:6px">${esc(de)}</div><div class="row" style="justify-content:center;margin-top:12px">${spkBtn(plain(rd),'Normal anhören')}<button class="btn sm" data-say="${esc(plain(rd))}" data-rate="0.7">Langsam</button></div>`}</div>
    <p class="mute" style="margin:0">${step===0?'Spiel den Satz ein- bis zweimal ab und versuche, ihn zu verstehen.':'Sprich den Satz jetzt dreimal laut nach, direkt nach der Stimme. Achte auf Takt und Melodie, nicht nur auf die Wörter.'}</p>
    <button class="btn pri" id="go">${step===0?'Text zeigen':'Dreimal nachgesprochen, weiter'}</button>`;
    $('#go').onclick=()=>{if(step===0){step=1;render();speak(plain(rd))}else{logDay('sp');next()}};
  };
  render();setTimeout(()=>speak(plain(rd)),250);
}
function doneCard(){
  const s=sess,mins=Math.max(1,Math.round((Date.now()-s.start)/60000));
  const l=L();logDay('min',mins);
  $('#sbody').innerHTML=`<div class="done-pic"><div class="hanko stamp" lang="ja">済</div><p class="yuji" lang="ja" style="margin:0;font-size:30px;color:var(--red)">おつかれさま！</p><h1 style="justify-content:center">Gut gemacht!</h1><p class="mute" style="margin:0 auto">${s.graded.size} Karten in ${mins} Min. · Serie: ${streak()} ${streak()===1?'Tag':'Tage'}</p></div>
  <div class="card"><dl class="kv"><dt>Wiederholt</dt><dd>${l.r||0} heute</dd><dt>Neu gelernt</dt><dd>${l.n||0} heute</dd><dt>Geschrieben</dt><dd>${l.w||0} Zeichen</dd><dt>Gesprochen</dt><dd>${l.sp||0} Sätze</dd></dl></div>
  <button class="btn pri tap" id="go" style="min-height:52px">Zurück zu Momo</button>`;$('#go').onclick=closeSheet;
}
document.addEventListener('keydown',e=>{
  if(!$('#sheet').classList.contains('open')||e.target.tagName==='INPUT')return;
  if(e.key===' '&&$('#rv')){e.preventDefault();$('#rv').click()}
  else if(/^[1-4]$/.test(e.key)&&$('#act [data-g]')){$(`#act [data-g="${e.key}"]`).click()}
  else if(/^[1-4]$/.test(e.key)&&$('#sbody [data-o]')){const o=$(`#sbody [data-o="${+e.key-1}"]`);if(o)o.click()}
  else if(e.key==='Escape')closeSheet();
});

/* ---------- Ansichten ---------- */
const main=$('#main');
const PETAL='M0 0 C-7 -6 -7 -15 -2.5 -17 L0 -14 L2.5 -17 C7 -15 7 -6 0 0 Z';
const flower=(t,sc,st)=>`<g transform="${t}">${[0,72,144,216,288].map(r=>`<path d="${PETAL}" fill="#F7C5CF" ${st?'stroke="#FFFFFF" stroke-width="1.2"':''} transform="rotate(${r})"/>`).join('')}<circle r="3.3" fill="#E5A93A"/></g>`;
const FACE=`<ellipse cx="100" cy="104" rx="54" ry="50" fill="#FFE6D8"/><g class="blink"><ellipse cx="78" cy="110" rx="9" ry="12" fill="#1E2747"/><ellipse cx="78" cy="115" rx="6" ry="6" fill="#3C4880"/><circle cx="81" cy="105" r="3.6" fill="#fff"/><circle cx="75" cy="116" r="1.8" fill="#fff"/><ellipse cx="122" cy="110" rx="9" ry="12" fill="#1E2747"/><ellipse cx="122" cy="115" rx="6" ry="6" fill="#3C4880"/><circle cx="125" cy="105" r="3.6" fill="#fff"/><circle cx="119" cy="116" r="1.8" fill="#fff"/></g><ellipse cx="64" cy="128" rx="9" ry="5" fill="#F59AAE" opacity=".75"/><ellipse cx="136" cy="128" rx="9" ry="5" fill="#F59AAE" opacity=".75"/><path d="M92 127 Q100 139 108 127 Z" fill="#A82833"/><path class="ahoge" d="M102 36 Q96 14 117 9 Q106 20 108 34" fill="none" stroke="#2A3360" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><path d="M40 80 Q38 126 50 148 Q58 128 62 84 Z" fill="#2A3360"/><path d="M160 80 Q162 126 150 148 Q142 128 138 84 Z" fill="#2A3360"/><path d="M42 100 Q40 38 100 34 Q160 38 158 100 Q150 86 140 90 Q134 72 120 80 Q112 64 98 76 Q86 62 76 80 Q62 72 58 92 Q50 88 42 100 Z" fill="#2A3360"/>`;
const HAIR=`<path d="M40 96 Q38 30 100 26 Q162 30 160 96 L162 142 Q150 152 138 144 L136 112 L64 112 L62 144 Q50 152 38 142 Z" fill="#2A3360"/>`;
const MOMO_SMALL=`<svg width="36" height="39" viewBox="30 4 140 150" aria-hidden="true">${HAIR}${FACE}${flower('translate(138 60) scale(1.15)')}</svg>`;
const MOMO_BIG=`<svg width="168" height="202" viewBox="0 0 200 240" aria-hidden="true"><ellipse class="shadow" cx="100" cy="233" rx="40" ry="5" fill="#1E2747" opacity=".14"/><g class="float"><g class="wave"><path d="M114 170 Q134 166 146 140 L160 146 Q150 178 122 188 Z" fill="#A82833"/><circle cx="153" cy="133" r="9" fill="#FFE6D8"/></g><path d="M86 170 Q66 176 58 200 L71 207 Q78 190 92 186 Z" fill="#A82833"/><circle cx="63" cy="207" r="8" fill="#FFE6D8"/>${HAIR}<rect x="92" y="146" width="16" height="22" fill="#F9CFBF"/><path d="M72 230 Q66 188 86 164 L114 164 Q134 188 128 230 Q100 236 72 230 Z" fill="#CF3440"/><path d="M90 164 L100 182 L110 164 Z" fill="#F9CFBF"/><path d="M86 162 L100 186 L114 162" fill="none" stroke="#fff" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/><rect x="75" y="198" width="50" height="13" rx="4" fill="#F7C5CF"/><rect x="75" y="203" width="50" height="3" fill="#E5A93A"/>${FACE}<path d="M64 56 Q80 44 102 43" fill="none" stroke="#46528C" stroke-width="5" stroke-linecap="round"/>${flower('translate(138 60)',1,1)}</g></svg>`;
const FLAME=`<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5c1.2 3.6 5.5 6 5.5 11.2a5.5 5.5 0 0 1-11 0c0-2.6 1.3-4.2 2.6-5.4c.2 1.7 1 2.8 2.2 3.2C12.6 9 11 5.6 12 2.5z" fill="#E5A93A"/><path d="M12 13.2c1 1.2 2.4 2.1 2.4 3.8a2.4 2.4 0 0 1-4.8 0c0-1.4.9-2.3 2.4-3.8z" fill="#F7D58A"/></svg>`;
const PLAY=`<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.9l10.2-6.5a1 1 0 0 0 0-1.7L9.5 4.6A1 1 0 0 0 8 5.5z" fill="#fff"/></svg>`;
const petals=()=>[[30,8,-2,14,'#fff'],[110,9,-6,12,'#EE8FA6'],[190,7.5,-3.5,16,'#fff'],[250,8.5,-1,13,'#EE8FA6'],[300,10,-7,15,'#fff'],[150,11,-9,12,'#fff'],[70,9.5,-4.5,14,'#EE8FA6']].map(([l,d,dl,sz,c])=>`<span class="petal" aria-hidden="true" style="left:${l}px;animation-duration:${d}s;animation-delay:${dl}s"><svg width="${sz}" height="${sz}" viewBox="-9 -18 18 19"><path d="${PETAL}" fill="${c}"/></svg></span>`).join('');
const WAVES=`<svg class="waves" viewBox="0 0 350 92" preserveAspectRatio="xMidYMax slice" aria-hidden="true"><defs><pattern id="seigaiha" width="40" height="20" patternUnits="userSpaceOnUse"><g fill="var(--pink)" stroke="#fff" stroke-width="1.4" stroke-opacity=".85">${[[0,10],[40,10],[20,20]].map(([x,y])=>[19,14,9,4].map(r=>`<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')).join('')}</g></pattern></defs><rect width="350" height="92" fill="url(#seigaiha)"/></svg>`;
function heatHtml(weeks=18){
  const cells=[];
  const start=new Date(Date.now()-4*HOUR);start.setDate(start.getDate()-((start.getDay()+6)%7)-(weeks-1)*7);
  for(let i=0;i<weeks*7;i++){const x=new Date(start);x.setDate(start.getDate()+i);const k=x.getFullYear()+'-'+pad2(x.getMonth()+1)+'-'+pad2(x.getDate());const v=S.log[k]?(S.log[k].r||0)+(S.log[k].n||0):0;
    const fut=x>new Date(Date.now()-4*HOUR);cells.push(`<i class="${fut?'':v>=60?'l3':v>=20?'l2':v>0?'l1':''}" title="${k}: ${v} Karten" ${fut?'style="opacity:.3"':''}></i>`)}
  return `<div class="heat" aria-label="Lerntage der letzten ${weeks} Wochen">${cells.join('')}</div>`;
}
let momoTaps=0;
function momoLines(){
  const due=dueList().length,nl=Math.min(newLeft(),nextNew(newLeft()).length),st=streak(),l=L(),h=new Date().getHours();
  const greet=h<11?['おはよう！','Guten Morgen!']:h<18?['こんにちは！','Hallo!']:['こんばんは！','Guten Abend!'];
  const lines=[];
  if(!Object.keys(S.srs).length)lines.push([greet[0],'Ich bin Momo. Lass uns mit Hiragana anfangen, Schritt für Schritt.']);
  else if(testWaiting()&&!due)lines.push(['がんばって！',`Dein Abschlusstest ${LNAME(testWaiting())} wartet. Schaffst du mindestens ${PASS}?`]);
  else if(due||nl)lines.push([greet[0],`${greet[1]} Heute warten ${due} Wiederholungen und ${nl} neue Inhalte.`]);
  else lines.push(['おつかれさま！','Für heute ist alles geschafft. Morgen geht’s weiter!']);
  if(st>1)lines.push(['すごい！',`${st} Tage am Stück gelernt. Weiter so!`]);
  lines.push(['がんばって！','Sag jede Antwort laut, bevor du die Karte umdrehst.']);
  lines.push(['いっしょに！','Komm, wir üben zusammen ein paar Karten.']);
  lines.push(['ちょっとずつ','Lieber jeden Tag ein bisschen als selten viel.']);
  return lines;
}
function vHeute(){
  const due=dueList().length,nl=Math.min(newLeft(),nextNew(newLeft()).length),l=L(),st=streak(),lvl=currentLevel(),tw=testWaiting();
  const nx=nextNew(1)[0];const nxi=nx&&ITEMS.get(nx);
  const ch=nxi?(nxi.t==='kana'?nxi.x.c:nxi.t==='kanji'?nxi.x.k:nxi.t==='vocab'?([...nxi.x.w].find(c=>/[\u4e00-\u9fff]/.test(c))||nxi.x.w[0]):'文'):'完';
  const steps=[
    ['復','Wiederholen',due?`${due} Karten sind heute fällig`:'Alles wiederholt',!due,'rev'],
    tw&&!nl?['試','Abschlusstest',`${LNAME(tw)} abschließen, mindestens ${PASS}`,false,'test']:
    ['新','Neu lernen',nl?`${nl} neue Inhalte aus ${LNAME(lvl)}`:(l.n?`${l.n} neue Inhalte gelernt`:'Tageslimit erreicht'),!nl,'new'],
    ['書','Schreiben','Drei Zeichen mit Strichfolge',(l.w||0)>=3,'write'],
    ['話','Hören & Sprechen','Fünf Sätze nachsprechen',(l.sp||0)>=5,'speak']];
  const doneN=steps.filter(s=>s[3]).length,allDone=doneN===4;
  const lines=momoLines(),line=lines[momoTaps%lines.length];
  const lv=VOCAB.filter(v=>isLearned(v.id));const pool=lv.length?lv:VOCAB.filter(v=>v.n===5&&/[\u4e00-\u9fff]/.test(v.w));
  const dayN=Math.floor(dayStart()/DAY);const wod=pool[dayN%pool.length];
  const off=151-151*doneN/4;
  main.innerHTML=`<header class="top"><div class="brand"><span class="ava">${MOMO_SMALL}</span><h1><span class="yuji" lang="ja">もも</span><small>Momo</small></h1></div>
   <p class="pill" aria-label="${st} Tage Serie">${FLAME}<b>${st}</b><span>${st===1?'Tag':'Tage'}</span></p></header>
  <section class="stage" aria-label="Momo begrüßt dich"><span class="disc" aria-hidden="true"></span>${WAVES}${petals()}
   <div class="momo ${momoTaps===0?'drop':momoTaps%2?'hopA':'hopB'}"><button class="tap" id="momo" aria-label="Momo antippen">${MOMO_BIG}</button></div>
   <div class="bubble ${momoTaps===0?'popA':momoTaps%2?'popA':'popB'}" aria-live="polite"><p class="yuji" lang="ja">${esc(line[0])}</p><p class="de">${esc(line[1])}</p></div>
   <p class="hint"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#CF3440" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V10"/><path d="M12 9.5a1.5 1.5 0 0 1 3 0V11"/><path d="M15 10.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-.8a5 5 0 0 1-4-2L5 15.5a1.5 1.5 0 0 1 2.3-1.9L9 15"/></svg>Tippe auf Momo</p>
  </section>
  <button class="next tap" id="startAll"><span class="sq" lang="ja" aria-hidden="true">${esc(ch)}</span><span class="tx"><small>${allDone?'Heute geschafft · freiwillig weiterüben':'Tageslektion · '+LNAME(lvl)}</small><b>${nxi&&!allDone?esc(kindName(nxi))+': '+esc(nxi.t==='gram'?nxi.x.t:nxi.t==='vocab'?nxi.x.m:nxi.t==='kanji'?nxi.x.m:nxi.x.r):allDone?'Hören & Sprechen':'Wiederholen'}</b>
   <span class="prog"><span class="tr"><i class="grow" style="width:${doneN/4*100}%"></i></span><span>${doneN}/4</span></span></span><span class="play" aria-hidden="true">${PLAY}</span></button>
  <div class="duo"><article><h2>Tagesziel</h2><div class="row" style="gap:10px;flex-wrap:nowrap"><svg width="56" height="56" viewBox="0 0 56 56" aria-hidden="true"><circle cx="28" cy="28" r="24" fill="none" stroke="var(--pink2)" stroke-width="7"/><circle class="ring" cx="28" cy="28" r="24" fill="none" stroke="var(--red)" stroke-width="7" stroke-linecap="round" stroke-dasharray="151" stroke-dashoffset="${off}" transform="rotate(-90 28 28)"/></svg>
    <p style="margin:0;display:flex;flex-direction:column"><b style="font-size:24px;font-weight:900;line-height:1.1">${doneN}</b><span class="small mute">von 4 Schritten</span></p></div><p class="small mute" style="margin:0">${allDone?'Stempel für heute verdient!':`Noch ${4-doneN} ${4-doneN===1?'Schritt':'Schritte'} für heute`}</p></article>
   <article><h2>Wort des Tages</h2><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><span class="jp" lang="ja" style="font-size:${wod.w.length>2?30:44}px;line-height:1;color:var(--red)">${esc(wod.w)}</span>${spkBtn(wod.r,'Aussprache abspielen')}</div>
    <p style="margin:0;display:flex;flex-direction:column;gap:2px"><span lang="ja" style="font-size:15px;font-weight:900">${esc(wod.r)}</span><span class="small mute">${esc(wod.m)}</span></p></article></div>
  ${tw?testBanner(tw):''}
  <h2>Deine Schritte heute</h2>
  <ol class="steps">${steps.map((s,i)=>`<li class="${s[3]?'done':''}"><span class="ic" aria-hidden="true">${s[0]}</span><span><b>${i+1}. ${s[1]}</b><small>${s[2]}</small></span><button class="btn sm tap" data-start="${s[4]}">${s[3]?'Extra':'Start'}</button></li>`).join('')}</ol>
  <div class="card"><b>Tipp von Momo</b><p class="small" style="margin:4px 0 0;color:var(--body)">${esc(TIPS[(new Date().getDate())%TIPS.length])}</p></div>`;
  $('#momo').onclick=()=>{momoTaps++;const y=window.scrollY;vHeute();window.scrollTo(0,y)};
  $('#startAll').onclick=()=>startSession(allDone?'speak':'all');
  main.querySelectorAll('[data-start]').forEach(b=>b.onclick=()=>{const m=b.dataset.start;if(m==='test')startTest(tw);else if(m==='new'&&!newLeft())extraNew();else startSession(m)});
  main.querySelectorAll('[data-test]').forEach(b=>b.onclick=()=>startTest(b.dataset.test==='kana'?'kana':+b.dataset.test));
}
function extraNew(){logDay('bonus',5);toast('5 zusätzliche neue Inhalte freigeschaltet');startSession('new')}
const TIPS=['Sag bei jeder Karte die Antwort laut, bevor du sie aufdeckst. Das trainiert Sprechen und Gedächtnis zugleich.','Drück lieber einmal zu oft „Nochmal“ als zu selten. Ehrliches Bewerten macht die Wiederholungen kürzer.','Lerne lieber jeden Tag 15 Minuten als einmal pro Woche zwei Stunden.','Die Partikel は wird „wa“ gesprochen, を „o“ und へ „e“.','Japanische Verben stehen immer am Satzende. Warte beim Hören bis zum Schluss!','Lange Vokale zählen doppelt: おばさん (Tante) und おばあさん (Großmutter).','Schreib neue Kanji mit dem Finger auf den Tisch, wenn du gerade kein Papier hast.','Beschrifte Dinge in deiner Wohnung mit Haftzetteln auf Japanisch.','Schau eine Serie mit japanischem Ton und japanischen Untertiteln. Schon fünf Minuten am Tag helfen.','Wenn du einen Tag verpasst, mach am nächsten Tag nur die Wiederholungen und keine neuen Inhalte.'];
let kursL=null,kursT=null,kursV='pfad';
/* ---------- Lernpfad ---------- */
const PATHS={};
function pathFor(l){
  if(PATHS[l])return PATHS[l];
  const units=[];
  if(l==='kana'){
    for(const [sc,name] of [['h','Hiragana'],['k','Katakana']]){const ks=KANA.filter(k=>k.s===sc);
      for(const g of [...new Set(ks.map(k=>k.g))]){const a=ks.filter(k=>k.g===g),lessons=[];
        for(let i=0;i<a.length;i+=5){const b=a.slice(i,i+5);lessons.push({ids:b.map(k=>k.id),title:b.map(k=>k.c).join(' ')})}
        units.push({t:name,jp:g,k:a[0].c,lessons})}}
  }else{
    const ids=ORDER[l],ls=[];for(let i=0;i<ids.length;i+=10)ls.push(ids.slice(i,i+10));
    for(let u=0;u*5<ls.length;u++){const lessons=ls.slice(u*5,u*5+5).map(b=>({ids:b,title:b.slice(0,3).map(itemLabel).join(' · ')}));
      const all=lessons.flatMap(x=>x.ids).map(id=>ITEMS.get(id));const cnt={};
      for(const it of all)if(it.t==='vocab')cnt[it.x.t]=(cnt[it.x.t]||0)+(it.x.s?1:3);
      const theme=Object.keys(cnt).sort((a,b)=>cnt[b]-cnt[a])[0]||'Grammatik';
      const kj=all.find(it=>it.t==='kanji');const gr=all.find(it=>it.t==='gram');
      units.push({t:'Einheit '+(u+1)+' · '+theme,jp:gr?gr.x.t:'',k:kj?kj.x.k:'文',lessons})}
  }
  return PATHS[l]=units;
}
function itemLabel(id){const it=ITEMS.get(id);if(!it)return '';const x=it.x;return it.t==='kana'?x.c:it.t==='kanji'?x.k:it.t==='vocab'?x.w:x.t}
const pathOpen={},pathSel={};
function startLesson(ids){
  const fresh=ids.filter(id=>!isLearned(id));
  Q=[];qi=0;sess={mode:'new',graded:new Set(),start:Date.now(),ok:0,n:0};
  if(!fresh.length)shuffle(ids.slice()).forEach(id=>Q.push({k:'quiz',id}));
  for(let i=0;i<fresh.length;i+=5){const b=fresh.slice(i,i+5);b.forEach(id=>Q.push({k:'lesson',id}));shuffle(b.slice()).forEach(id=>Q.push({k:'quiz',id,fresh:true}))}
  Q.push({k:'done'});openSheet();show();
}
function pathHtml(l){
  const units=pathFor(l);const ldone=x=>x.ids.every(isLearned);const gate=!unlocked(l),gl=gateLevel();
  let cur=gate?-2:units.findIndex(u=>!u.lessons.every(ldone));
  const stamped=units.filter(u=>u.lessons.every(ldone)).length;
  if(!(l in pathOpen))pathOpen[l]=cur;
  const LOCK='<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  const CHECK='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  const html=units.map((u,i)=>{
    const nd=u.lessons.filter(ldone).length,done=nd===u.lessons.length,isCur=i===cur,locked=gate?!done:cur>=0&&i>cur,open=pathOpen[l]===i;
    const learnedIn=u.lessons.reduce((a,x)=>a+x.ids.filter(isLearned).length,0),tot=u.lessons.reduce((a,x)=>a+x.ids.length,0);
    const off=132-132*(learnedIn/tot);
    const icon=done?`<span class="st stamp" lang="ja" style="transform:rotate(${(i%3-1)*7}deg)">${esc(u.k)}</span>`:
      isCur?`<svg class="ring" width="48" height="48" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="21" fill="none" stroke="var(--pink2)" stroke-width="4"/><circle cx="24" cy="24" r="21" fill="none" stroke="var(--red)" stroke-width="4" stroke-linecap="round" stroke-dasharray="132" stroke-dashoffset="${off.toFixed(1)}" transform="rotate(-90 24 24)"/></svg><span class="k" lang="ja">${esc(u.k)}</span>`:
      `<span class="lk" lang="ja">${esc(u.k)}</span><span class="lock">${LOCK}</span>`;
    let body='';
    if(open){
      if(locked)body=`<p class="unote">${gate?`Öffnet sich, sobald du den Abschlusstest ${LNAME(gl)} bestanden hast.`:`Öffnet sich, sobald du „${esc(units[i-1].t)}“ abgeschlossen hast.`}</p>`;
      else{
        const key=l+':'+i;let sel=pathSel[key];if(sel==null){sel=u.lessons.findIndex(x=>!ldone(x));if(sel<0)sel=0}
        const firstOpen=u.lessons.findIndex(x=>!ldone(x));
        const grid=`<ol class="lgrid" aria-label="Lektionen">${u.lessons.map((x,j)=>{const d=ldone(x),c=!d&&j===firstOpen;return `<li><button class="${d?'d':c?'c':''}" data-ls="${i}:${j}" aria-pressed="${j===sel}" aria-label="Lektion ${j+1}${d?', erledigt':c?', als Nächstes':''}">${d?CHECK:j+1}</button></li>`}).join('')}</ol>`;
        const x=u.lessons[sel],xd=ldone(x),left=x.ids.filter(id=>!isLearned(id)).length;
        const chips=`<div class="lchips">${x.ids.map(id=>`<button class="${isLearned(id)?'ok':''}" data-id="${esc(id)}" lang="ja">${esc(itemLabel(id))}</button>`).join('')}</div>`;
        body=grid+`<div class="lnext"><p><small>${xd?'Erledigt':'Lektion '+(sel+1)+' · '+left+' neu'}</small><b lang="ja">${esc(x.title)}</b></p><button class="btn ${xd?'':'pri'}" data-start="${i}:${sel}" style="width:auto;padding:0 20px">${xd?'Üben':'Starten'}</button></div>`+chips+
          (done?`<p class="unote">Alle Lektionen geschafft. Der Stempel liegt in deinem Stempelbuch.</p>`:'');
      }
    }
    return `<article class="unit${isCur?' cur':''}${open?' open':''}"><button class="uh tap" data-u="${i}" aria-expanded="${open}"><span class="uic" aria-hidden="true">${icon}</span><span class="ut"><b>${esc(u.t)}${u.jp?` <span lang="ja" style="font-weight:500">${esc(u.jp)}</span>`:''}</b><span>${locked?'Gesperrt':nd+' von '+u.lessons.length+' Lektionen'}</span></span><svg class="chev" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--mute)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>${body?`<div class="ubody">${body}</div>`:''}</article>`}).join('');
  return (gate?`<div class="tlock">${LOCK}<span>${LNAME(l)} ist noch gesperrt. Bestehe zuerst den Abschlusstest ${LNAME(gl)} mit mindestens ${PASS}.</span></div>`:'')+
    `<p class="small mute" style="margin:0">${stamped} von ${units.length} ${l==='kana'?'Kapiteln':'Einheiten'} gestempelt</p><div class="path">${html}</div>${testItem(l)}`;
}
/* ---------- Abschlusstests ---------- */
const GRADES=[['A+',97],['A',92],['B+',86],['B',80],['C',70],['D',60],['E',50],['F',35],['F-',0]];
const PASS='B',PASS_PCT=80;
const gradeOf=p=>GRADES.find(g=>p>=g[1])[0];
const passed=l=>!!(S.tests&&S.tests[l]&&S.tests[l].ok);
const unlocked=l=>LEVELS.slice(0,LEVELS.indexOf(l)).every(passed);
const gateLevel=()=>{const g=LEVELS.find(l=>!passed(l));return g===undefined?null:g};
const levelDone=l=>ORDER[l].every(isLearned);
const testWaiting=()=>{const g=gateLevel();return g!=null&&levelDone(g)?g:null};
const nextLevel=l=>LEVELS[LEVELS.indexOf(l)+1];
const shortM=m=>String(m).split(';').slice(0,2).join(';');
function choices(right,pool,f,n=4){
  const s=new Set([right]);let t=0;
  while(s.size<n&&t++<300&&pool.length){const v=f(pool[Math.floor(Math.random()*pool.length)]);if(v&&!s.has(v))s.add(v)}
  return shuffle([...s]);
}
function buildTest(l){
  const pick=(a,n)=>shuffle(a.slice()).slice(0,n);const qs=[];
  if(l==='kana'){
    for(const sc of ['h','k']){const pool=KANA.filter(k=>k.s===sc),nm=sc==='h'?'Hiragana':'Katakana';
      pick(pool,15).forEach((x,i)=>{
        if(i%2===0)qs.push({k:'test',type:'type',id:x.id,label:nm+' · Wie liest man das?',prompt:`<div class="big">${esc(x.c)}</div>`,ans:[x.r,...x.alt],sol:`${x.c} = ${x.r}`});
        else{const o=choices(x.c,pool,y=>y.r!==x.r&&!x.alt.includes(y.r)?y.c:null);
          qs.push({k:'test',type:'mc',id:x.id,label:nm+' · Welches Zeichen ist das?',prompt:`<div class="mid">„${esc(x.r)}“</div>`,opts:o,jp:true,ans:x.c,sol:`${x.r} = ${x.c}`})}
      })}
    return shuffle(qs);
  }
  const K=KANJI.filter(k=>k.n===l),V=VOCAB.filter(v=>v.n===l),V0=V.filter(v=>!v.s),V1=V.filter(v=>v.s),G=GRAM.filter(g=>g.n===l);
  const KP=K.length>=8?K:KANJI;
  pick(K,8).forEach(x=>qs.push({k:'test',type:'mc',id:'j:'+x.k,label:'Kanji · Was bedeutet das?',prompt:`<div class="big">${esc(x.k)}</div>`,opts:choices(x.m,KP,y=>y.m),ans:x.m,sol:`${x.k} = ${x.m}`}));
  const nCore=Math.min(V0.length,V1.length?17:24),vs=shuffle([...pick(V0,nCore),...pick(V1,24-nCore)]);
  vs.forEach((x,i)=>{
    const same=V.filter(y=>y.p===x.p),pool=same.length>=12?same:V,m=shortM(x.m);
    const hasK=/[一-鿿]/.test(x.w)&&x.w!==x.r;
    if(i<6&&hasK){const rp=V.filter(y=>Math.abs(y.r.length-x.r.length)<=1);
      qs.push({k:'test',type:'mc',id:x.id,label:'Vokabel · Wie liest man das?',prompt:`<div class="mid jp">${esc(x.w)}</div>`,opts:choices(x.r,rp.length>=8?rp:V,y=>y.r),jp:true,ans:x.r,sol:`${x.w} = ${x.r} (${m})`})}
    else if(i<16)qs.push({k:'test',type:'mc',id:x.id,label:'Vokabel · Was bedeutet das?',prompt:`<div class="mid jp">${esc(x.w)}</div>${x.w!==x.r?`<div class="jp mute" style="font-size:18px">${esc(x.r)}</div>`:''}`,opts:choices(m,pool,y=>shortM(y.m)),ans:m,sol:`${x.w} = ${m}`});
    else qs.push({k:'test',type:'mc',id:x.id,label:'Vokabel · Wie heißt das auf Japanisch?',prompt:`<div class="mid" style="font-size:28px">${esc(m)}</div>`,opts:choices(x.w,pool,y=>shortM(y.m)!==m?y.w:null),jp:true,ans:x.w,sol:`${m} = ${x.w}${x.w!==x.r?' ('+x.r+')':''}`});
  });
  const gaps=[];GRAM.filter(g=>Math.abs(g.n-l)<=1).forEach(g=>g.ex.forEach(e=>{const m=e[0].match(/\[(.+?)\]/);if(m)gaps.push(m[1])}));
  pick(G,8).forEach(x=>{const e=x.ex[Math.floor(Math.random()*x.ex.length)],m=e[0].match(/\[(.+?)\]/);if(!m)return;
    const sent=esc(e[0].replace(m[0],'\u0000')).replace(/\[(.+?)\]/g,'$1').replace('\u0000',`<span class="gap" aria-label="Lücke">${'　'.repeat(Math.max(1,Math.min(4,m[1].length)))}</span>`);
    qs.push({k:'test',type:'mc',id:x.id,label:'Grammatik · Was gehört in die Lücke?',prompt:`<div style="font-size:18px;margin-bottom:10px">${esc(e[2])}</div><div class="sent">${sent}</div>`,opts:choices(m[1],gaps,y=>y),jp:true,ans:m[1],sol:`${plain(e[0])} (${e[2]})`})});
  return shuffle(qs);
}
function startTest(l){
  if(l==null)return;
  if(!unlocked(l)){toast(`Bestehe zuerst den Abschlusstest ${LNAME(gateLevel())}.`);return}
  Q=buildTest(l);qi=0;sess={mode:'test',level:l,graded:new Set(),start:Date.now(),answers:[]};
  if(!Q.length){toast('Für diese Stufe gibt es noch keine Testfragen.');sess=null;return}
  Q.push({k:'tdone'});openSheet();show();
}
function testCard(q){
  const b=$('#sbody');
  const answer=(ok,given)=>{sess.answers.push({q,ok,given});next()};
  b.innerHTML=`<div class="qkind">Abschlusstest ${LNAME(sess.level)} · ${esc(q.label)}</div><div class="deck"><div class="face">${q.prompt}</div></div>`+
    (q.type==='type'?`<input class="txt" id="inp" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="in Romaji tippen" aria-label="Lesung in Romaji"><div class="row"><button class="btn pri" id="tgo">Weiter</button><button class="btn" id="tskip">Weiß ich nicht</button></div>`
    :`<div class="opts">${q.opts.map((o,i)=>`<button class="opt" data-o="${i}"><span class="n" aria-hidden="true">${i+1}</span><span${q.jp?' class="jp" lang="ja"':''}>${esc(o)}</span></button>`).join('')}</div><button class="btn" id="tskip">Weiß ich nicht</button>`)+
    `<p class="small mute" style="text-align:center;margin:0">Im Test gibt es keine Hilfe. Die Lösungen siehst du am Ende.</p>`;
  if(q.type==='type'){const inp=$('#inp');setTimeout(()=>inp.focus(),30);
    const go=()=>{const a=inp.value.trim().toLowerCase();if(!a)return inp.focus();answer(q.ans.includes(a),a)};
    $('#tgo').onclick=go;inp.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();go()}}}
  else b.querySelectorAll('[data-o]').forEach(o=>o.onclick=()=>{const v=q.opts[+o.dataset.o];answer(v===q.ans,v)});
  $('#tskip').onclick=()=>answer(false,'');
}
const GRADE_MSG={'A+':'Perfekt! Das sitzt wirklich.','A':'Sehr stark! Fast alles richtig.','B+':'Gut gemacht, du hast bestanden.','B':'Bestanden! Ein paar Lücken gibt es noch, schau sie dir unten an.',
  'C':'Knapp daneben. Übe deine Fehler und versuch es dann nochmal.','D':'Noch nicht sicher genug. Übe deine Fehler und wiederhole ein paar Tage, dann nochmal.',
  'E':'Da fehlt noch einiges. Mach ein paar Tage lang deine Wiederholungen, dann versuch es wieder.','F':'Das sitzt noch nicht. Geh die Lektionen dieser Stufe in Ruhe nochmal durch.','F-':'Fang die Stufe am besten nochmal in Ruhe an. Schritt für Schritt klappt das!'};
function testDone(){
  const s=sess,l=s.level,a=s.answers,n=a.length,ok=a.filter(x=>x.ok).length,pct=Math.round(ok/n*100),g=gradeOf(pct),pass=pct>=PASS_PCT;
  S.tests=S.tests||{};const t=S.tests[l]||{n:0},first=pass&&!t.ok;
  t.n++;t.last={g,pct,at:Date.now()};if(t.bestPct==null||pct>t.bestPct){t.best=g;t.bestPct=pct}if(pass)t.ok=true;S.tests[l]=t;
  // Fehler kommen sofort in die Wiederholung
  const wrong=a.filter(x=>!x.ok),chs=new Set();
  for(const w of wrong){const id=w.q.id;if(S.srs[id]){const r=schedule(S.srs[id],1,Date.now());r[2]=Date.now();S.srs[id]=r;chs.add(chunkOf(id))}}
  chs.forEach(touch);touch('meta');logDay('min',Math.max(1,Math.round((Date.now()-s.start)/60000)));
  const nx=nextLevel(l);
  $('#sbody').innerHTML=`<div class="done-pic"><div class="hanko grade ${pass?'stamp':'fail'}" aria-label="Note ${g}">${esc(g)}</div>
    <h1 style="justify-content:center">${pass?'Bestanden!':'Nicht bestanden'}</h1>
    <p class="mute" style="margin:0 auto">${ok} von ${n} richtig · ${pct} %${pass?'':` · zum Bestehen brauchst du mindestens ${PASS} (${PASS_PCT} %)`}</p></div>
    <div class="card"><p style="margin:0">${esc(GRADE_MSG[g])}${first?(nx!=null?` <b>${LNAME(nx)} ist jetzt freigeschaltet.</b>`:' <b>Du hast alle Stufen gemeistert!</b>'):''}</p>${chs.size?`<p class="small mute" style="margin:8px 0 0">Deine Fehler sind ab sofort in den Wiederholungen.</p>`:''}</div>
    ${wrong.length?`<h2>Deine Fehler</h2><div class="list">${wrong.map(w=>`<div class="item terr"><span style="font-size:17px;font-weight:700">${esc(w.q.sol)}</span><span class="small mute">Deine Antwort: ${w.given?esc(w.given):'keine'}</span></div>`).join('')}</div>`:''}
    <div class="row" style="flex-direction:column;align-items:stretch">${!pass&&wrong.length?'<button class="btn pri tap" id="tpr" style="min-height:52px">Fehler jetzt üben</button>':''}
    ${pass?'':'<button class="btn tap" id="tre">Test nochmal machen</button>'}<button class="btn ${pass?'pri':''} tap" id="go" style="min-height:52px">Zurück zu Momo</button></div>`;
  $('#go').onclick=closeSheet;
  const re=$('#tre');if(re)re.onclick=()=>startTest(l);
  const pr=$('#tpr');if(pr)pr.onclick=()=>{
    const ids=[...new Set(wrong.map(w=>w.q.id))];Q=[];qi=0;sess={mode:'rev',graded:new Set(),start:Date.now(),ok:0,n:0};
    const fr=ids.filter(id=>!isLearned(id));fr.forEach(id=>Q.push({k:'lesson',id}));
    shuffle(ids.slice()).forEach(id=>Q.push({k:'quiz',id,fresh:!isLearned(id)}));Q.push({k:'done'});show()};
}
const LOCK_I='<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
function testItem(l){
  const t=S.tests&&S.tests[l],ok=passed(l),open=unlocked(l),done=levelDone(l),ids=ORDER[l],left=ids.filter(id=>!isLearned(id)).length;
  const st=ok?`Bestanden mit ${esc(t.best)} · ${t.n} ${t.n===1?'Versuch':'Versuche'}`:!open?`Gesperrt, bis ${LNAME(gateLevel())} bestanden ist`:
    t?`Letzter Versuch: ${esc(t.last.g)} (${t.last.pct} %) · mindestens ${PASS} nötig`:done?`Bereit! Mindestens ${PASS} zum Bestehen`:`Noch ${left} Inhalte offen · du kannst ihn schon vorziehen`;
  const icon=ok?`<span class="tg stamp">${esc(t.best)}</span>`:open?`<span class="tg open" lang="ja">試</span>`:`<span class="tg lk">${LOCK_I}</span>`;
  const btn=!open?'':`<button class="btn sm ${!ok&&done?'pri':''} tap" data-test="${l}">${ok?'Nochmal':t?'Wiederholen':done?'Starten':'Vorziehen'}</button>`;
  return `<article class="titem${!ok&&open&&done?' due':''}">${icon}<span class="ut"><b>Abschlusstest ${LNAME(l)}</b><span>${st}</span></span>${btn}</article>`;
}
function testBanner(l){return `<button class="next tap tbanner" data-test="${l}"><span class="sq" lang="ja" aria-hidden="true">試</span><span class="tx"><small>Abschlusstest wartet</small><b>${LNAME(l)} abschließen</b><span class="small">Mit mindestens ${PASS} geht es ${nextLevel(l)!=null?'mit '+LNAME(nextLevel(l))+' weiter':'zum Ziel'}.</span></span><span class="play" aria-hidden="true">${PLAY}</span></button>`}
function testsHtml(){
  return `<section class="card"><h2 style="margin:0 0 6px">So funktionieren die Tests</h2><p class="small" style="margin:0 0 10px;color:var(--body)">Am Ende jeder Stufe wartet ein Abschlusstest mit 30 bis 40 Fragen, zufällig aus der ganzen Stufe. Erst wenn du mindestens <b>${PASS}</b> schaffst, kommen neue Inhalte aus der nächsten Stufe. Sonst übst du deine Fehler und versuchst es nochmal, so oft du willst.</p>
   <div class="gscale">${GRADES.map((g,i)=>`<span class="${g[1]>=PASS_PCT?'ok':''}"><b>${esc(g[0])}</b>${i===GRADES.length-1?'unter '+GRADES[i-1][1]:'ab '+g[1]} %</span>`).join('')}</div></section>
   <div class="tlist">${LEVELS.map(testItem).join('')}</div>`;
}
function vKurs(){
  kursL=kursL??currentLevel();
  const subs=kursL==='kana'?[['h','Hiragana'],['k','Katakana']]:[['kanji','Kanji'],['vocab','Vokabeln'],['gram','Grammatik']];
  if(!subs.some(s=>s[0]===kursT))kursT=subs[0][0];
  let body='';
  const cls=id=>isSolid(id)?'m':isLearned(id)?'l':'';
  if(kursL==='kana'){const ks=KANA.filter(k=>k.s===kursT);const groups=[...new Set(ks.map(k=>k.g))];
    body=groups.map(g=>`<h3>${esc(g)}</h3><div class="tiles">${ks.filter(k=>k.g===g).map(k=>`<button class="tile tap ${cls(k.id)}" data-id="${esc(k.id)}" aria-label="${esc(k.c)} ${esc(k.r)}">${esc(k.c)}<small>${esc(k.r)}</small></button>`).join('')}</div>`).join('');}
  else if(kursT==='kanji'){const ks=KANJI.filter(k=>k.n===kursL);body=`<p class="small mute" style="margin:0">${ks.length} Kanji, sortiert nach Häufigkeit.</p><div class="tiles">${ks.map(k=>`<button class="tile tap ${cls('j:'+k.k)}" data-id="j:${esc(k.k)}" title="${esc(k.m)}">${esc(k.k)}</button>`).join('')}</div>`}
  else if(kursT==='vocab'){const vs=VOCAB.filter(v=>v.n===kursL);const th=[...new Set(vs.map(v=>v.t))];
    const row=v=>`<button class="item" data-id="${esc(v.id)}"><span class="jp">${esc(v.w)}</span><span>${esc(v.m)}${v.w!==v.r?` <span class="small mute jp">${esc(v.r)}</span>`:''}</span><span class="dot ${cls(v.id)}"></span></button>`;
    const core=th.filter(t=>!vs.find(v=>v.t===t).s),sup=th.filter(t=>vs.find(v=>v.t===t).s);
    body=`<p class="small mute" style="margin:0">${vs.filter(v=>!v.s).length} Kernwörter nach Thema, dazu ${vs.filter(v=>v.s).length} Ergänzungswörter aus dem Wörterbuch.</p>`+core.map(t=>`<h3>${esc(t)}</h3><div class="list">${vs.filter(v=>v.t===t).map(row).join('')}</div>`).join('')+
    (sup.length?`<h2>Ergänzungswortschatz</h2><p class="small mute" style="margin:0">Häufige Wörter mit Kanji dieser Stufe, deutsche Bedeutungen aus JMdict. Sie kommen nach den Kernwörtern dran.</p>`+sup.map(t=>{const a=vs.filter(v=>v.t===t);return `<details class="card"><summary>${esc(t)} <span class="small mute">${a.filter(v=>isLearned(v.id)).length} / ${a.length}</span></summary><div class="list">${a.map(row).join('')}</div></details>`}).join(''):'')}
  else{const gs=GRAM.filter(g=>g.n===kursL);body=`<div class="list">${gs.map(g=>`<button class="item" data-id="${esc(g.id)}"><span class="jp">${esc(g.t)}</span><span>${esc(g.m)}</span><span class="dot ${cls(g.id)}"></span></button>`).join('')}</div>`}
  const ids=kursL==='kana'?ORDER.kana:ORDER[kursL];const ln=ids.filter(isLearned).length;
  const stampsGot=LEVELS.filter(l=>ORDER[l].every(isLearned)).length;
  main.innerHTML=`<header><h1>Lernen <span class="yuji" lang="ja">学ぶ</span></h1><p class="sub">${stampsGot} von 6 Stufen gestempelt · Tippe auf ein Element für Details</p></header>
  <a class="next tap" href="#grundlagen" style="text-decoration:none;color:inherit"><span class="sq" lang="ja" aria-hidden="true" style="background:var(--navy)">基</span><span class="tx"><small>Schrift, Satzbau, Partikeln, Aussprache, JLPT</small><b>Grundlagen lesen</b></span><span class="play" aria-hidden="true">${PLAY}</span></a>
  <div class="tabs" role="group" aria-label="Ansicht"><button aria-pressed="${kursV==='pfad'}" data-v="pfad">Lernpfad</button><button aria-pressed="${kursV==='tests'}" data-v="tests">Abschlusstests</button><button aria-pressed="${kursV==='alle'}" data-v="alle">Alle Inhalte</button></div>
  ${kursV==='tests'?testsHtml():`<div class="seg" role="group" aria-label="Stufe">${LEVELS.map(l=>`<button aria-pressed="${l===kursL}" data-l="${l}">${LNAME(l)}</button>`).join('')}</div>
  <div class="card"><div class="barrow" style="margin:0"><span>${LNAME(kursL)}</span><div class="bar"><i style="width:${ids.length?ln/ids.length*100:0}%"></i><i style="width:${ids.length?ids.filter(isSolid).length/ids.length*100:0}%"></i></div><span>${ln} / ${ids.length}</span></div>
   <p class="small mute" style="margin:8px 0 0"><span class="dot l"></span> gelernt &nbsp; <span class="dot m"></span> gefestigt (Abstand ≥ 3 Wochen)</p></div>
  ${kursV==='pfad'?pathHtml(kursL):`<div class="tabs" role="group" aria-label="Bereich">${subs.map(s=>`<button aria-pressed="${s[0]===kursT}" data-t="${s[0]}">${s[1]}</button>`).join('')}</div>${body}`}`}`;
  main.querySelectorAll('[data-v]').forEach(b=>b.onclick=()=>{kursV=b.dataset.v;vKurs()});
  main.querySelectorAll('[data-u]').forEach(b=>b.onclick=()=>{const i=+b.dataset.u;pathOpen[kursL]=pathOpen[kursL]===i?-1:i;vKurs()});
  main.querySelectorAll('[data-ls]').forEach(b=>b.onclick=()=>{const [i,j]=b.dataset.ls.split(':').map(Number);pathSel[kursL+':'+i]=j;vKurs()});
  main.querySelectorAll('[data-start]').forEach(b=>b.onclick=()=>{const [i,j]=b.dataset.start.split(':').map(Number);startLesson(pathFor(kursL)[i].lessons[j].ids)});
  main.querySelectorAll('[data-l]').forEach(b=>b.onclick=()=>{kursL=b.dataset.l==='kana'?'kana':+b.dataset.l;kursT=null;vKurs()});
  main.querySelectorAll('[data-t]').forEach(b=>b.onclick=()=>{kursT=b.dataset.t;vKurs()});
  main.querySelectorAll('[data-id]').forEach(b=>b.onclick=()=>detail(b.dataset.id));
  main.querySelectorAll('[data-test]').forEach(b=>b.onclick=()=>startTest(b.dataset.test==='kana'?'kana':+b.dataset.test));
}
function detail(id){
  const it=ITEMS.get(id),r=rec(id);
  $('#mbox').innerHTML=`<div class="row" style="justify-content:space-between"><span class="chip">${esc(kindName(it))} · ${LNAME(it.l)}</span><button class="btn sm" id="mx">Schließen</button></div>${lessonHtml(it)}
  <div class="card">${r?`<div class="small">Nächste Wiederholung: <b>${new Date(r[2]).toLocaleDateString('de-DE')}</b> · Stabilität ${r[0]<1?'unter 1 Tag':Math.round(r[0])+' Tage'} · ${r[4]}× geübt</div>`:'<div class="small mute">Noch nicht gelernt.</div>'}
  <div class="row" style="margin-top:10px">${r?'<button class="btn sm" id="mreset">Neu lernen</button>':'<button class="btn sm" id="mknow">Kenne ich schon</button>'}</div></div>`;
  $('#modal').classList.add('open');$('#mx').focus();
  $('#mx').onclick=closeModal;
  const k=$('#mknow');if(k)k.onclick=()=>{S.srs[id]=[30,4,dayStart()+30*DAY,Date.now(),1,0];touch(chunkOf(id));closeModal();toast('Als bekannt markiert. Kommt in 30 Tagen zur Kontrolle.')};
  const rs=$('#mreset');if(rs)rs.onclick=()=>{delete S.srs[id];touch(chunkOf(id));closeModal();toast('Zurückgesetzt. Kommt wieder als neuer Inhalt.')};
}
function closeModal(){$('#modal').classList.remove('open');route()}
$('#modal').addEventListener('click',e=>{if(e.target.id==='modal')closeModal()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('#modal').classList.contains('open'))closeModal()});
let wSet='h',wCh=null;
function vSchreiben(){
  const sets=[['h','ひらがな'],['k','カタカナ'],['5','N5'],['4','N4'],['3','N3'],['2','N2'],['1','N1']];
  const chars=wSet==='h'||wSet==='k'?KANA.filter(k=>k.s===wSet&&k.g!=='Yōon (Kombinationen)').map(k=>k.c):KANJI.filter(k=>k.n===+wSet).map(k=>k.k);
  if(!wCh||!chars.includes(wCh))wCh=chars[0];
  const info=wSet==='h'||wSet==='k'?KANA.find(k=>k.c===wCh):KANJI.find(k=>k.k===wCh);
  main.innerHTML=`<header><h1>Schreiben <span class="yuji" lang="ja">書く</span></h1><p class="sub">Strichfolge ansehen, dann im rechten Kästchen nachschreiben.</p></header>
  <div class="seg" role="group" aria-label="Zeichensatz" style="overflow-x:auto">${sets.map(s=>`<button aria-pressed="${s[0]===wSet}" data-w="${s[0]}" ${s[1].length>3?'lang="ja" style="font-size:13px"':''}>${s[1]}</button>`).join('')}</div>
  <div class="card" style="display:flex;flex-direction:column;gap:12px"><div class="row" style="justify-content:space-between;flex-wrap:nowrap"><div class="row" style="gap:12px;flex-wrap:nowrap"><span class="jp" style="font-size:44px;line-height:1;color:var(--red)">${esc(wCh)}</span><span><b style="font-size:17px">${esc(info.r||info.m)}</b>${info.on?`<br><span class="small mute jp">${esc(info.on.slice(0,2).join('、'))} ${info.kun.slice(0,2).map(kunFmt).join('、')}</span>`:''}</span></div>${spkBtn(info.c||sayOf(ITEMS.get('j:'+info.k)))}</div>${writingBlock(wCh)}</div>
  <h2>Zeichen</h2><div class="tiles">${chars.map(c=>`<button class="tile tap ${c===wCh?'on':''}" data-c="${esc(c)}">${esc(c)}</button>`).join('')}</div>`;
  main.querySelectorAll('[data-w]').forEach(b=>b.onclick=()=>{wSet=b.dataset.w;wCh=null;vSchreiben()});
  main.querySelectorAll('[data-c]').forEach(b=>b.onclick=()=>{wCh=b.dataset.c;vSchreiben();window.scrollTo({top:0,behavior:'smooth'})});
}
function vKarten(){
  const due=dueList(),nl=Math.min(newLeft(),nextNew(newLeft()).length);
  const by={kana:0,kanji:0,vocab:0,gram:0};due.forEach(id=>{const it=ITEMS.get(id.startsWith('r:')?id.slice(2):id);if(it)by[it.t]++});
  const fc=[];const ds=dayStart();for(let i=0;i<7;i++){fc.push(Object.values(S.srs).filter(r=>i===0?r[2]<ds+DAY:r[2]>=ds+i*DAY&&r[2]<ds+(i+1)*DAY).length)}
  const mx=Math.max(1,...fc);
  main.innerHTML=`<header><h1>Karten <span class="yuji" lang="ja">単語</span></h1><p class="sub">Heute fällig: ${due.length} ${due.length===1?'Karte':'Karten'}</p></header>
  <div class="deck"><div class="face" style="padding:26px 18px"><div class="jp" style="font-size:96px;line-height:1.1;color:${due.length?'var(--ink)':'var(--red)'}">${due.length?esc((ITEMS.get(due[0].replace(/^r:/,''))||{x:{}}).x.k||(ITEMS.get(due[0].replace(/^r:/,''))||{x:{}}).x.c||'復'):'完'}</div>
   <p style="margin:8px auto 0;font-weight:900;font-size:18px">${due.length?'Bereit zum Wiederholen':'Alles wiederholt!'}</p>
   <p class="small mute" style="margin:4px auto 0">${due.length?`${by.kana} Kana · ${by.kanji} Kanji · ${by.vocab} Wörter · ${by.gram} Grammatik`:'Neue Karten warten trotzdem auf dich.'}</p></div></div>
  <div class="duo" style="margin-top:6px"><button class="btn pri tap" id="kRev" style="min-height:56px;border-radius:28px" ${due.length?'':'disabled'}>Wiederholen</button><button class="btn tap" id="kNew" style="min-height:56px;border-radius:28px;color:var(--red)">Neue lernen${nl?` (${nl})`:''}</button></div>
  <button class="btn tap" id="kSpk" style="min-height:52px;border-radius:26px">Hören &amp; Sprechen üben</button>
  <section class="card"><h2 style="margin:0 0 8px">Die nächsten 7 Tage</h2>${fc.map((n,i)=>`<div class="barrow"><span>${i===0?'Heute':new Date(ds+i*DAY+6*HOUR).toLocaleDateString('de-DE',{weekday:'short',day:'numeric'})}</span><div class="bar"><i style="width:${n/mx*100}%;background:var(--red)"></i></div><span>${n} Karten</span></div>`).join('')}</section>
  <p class="small mute" style="margin:0">Tasten am PC: Leertaste dreht die Karte um, 1–4 bewertet. So plant Momo: „Nochmal“ kommt heute wieder, „Gut“ in ein paar Tagen, „Leicht“ deutlich später.</p>`;
  $('#kRev').onclick=()=>startSession('rev');
  $('#kNew').onclick=()=>{if(!newLeft())extraNew();else startSession('new')};
  $('#kSpk').onclick=()=>startSession('speak');
}
function vGrundlagen(){
  main.innerHTML=$('#t-grundlagen').innerHTML;
  main.querySelectorAll('[data-to]').forEach(a=>a.onclick=e=>{e.preventDefault();document.getElementById(a.dataset.to).scrollIntoView({behavior:'smooth'})});
}
function vFortschritt(){
  const lvl=currentLevel();
  const words=VOCAB.filter(v=>isLearned(v.id)).length,kanaSolid=ORDER.kana.filter(isSolid).length,kanaL=ORDER.kana.filter(isLearned).length;
  const wk=[];const base=new Date(Date.now()-4*HOUR);const mon=new Date(base);mon.setDate(base.getDate()-((base.getDay()+6)%7));
  for(let i=0;i<7;i++){const x=new Date(mon);x.setDate(mon.getDate()+i);const k=x.getFullYear()+'-'+pad2(x.getMonth()+1)+'-'+pad2(x.getDate());const v=S.log[k];const ok=v&&((v.r||0)+(v.n||0))>0;const now=k===today();
    wk.push(`<div><span class="d ${ok?'ok stamp':now?'now':''}" aria-label="${['Mo','Di','Mi','Do','Fr','Sa','So'][i]}: ${ok?'gelernt':'nicht gelernt'}">${ok?`<svg width="18" height="18" viewBox="-18 -18 36 36" aria-hidden="true">${[0,72,144,216,288].map(r=>`<path d="${PETAL}" fill="currentColor" transform="rotate(${r})"/>`).join('')}</svg>`:''}</span>${['Mo','Di','Mi','Do','Fr','Sa','So'][i]}</div>`)}
  const SK={kana:'あ',5:'五',4:'四',3:'三',2:'二',1:'一'};
  const stamps=LEVELS.map(l=>{const ids=ORDER[l],p=ids.filter(isLearned).length/ids.length,got=p>=1;return `<div><span class="st ${got?'got stamp':''}" lang="ja" style="${got?'transform:rotate(-6deg)':''}" aria-label="${LNAME(l)}: ${Math.round(p*100)} %">${SK[l]}${got?'':`<i style="height:${Math.round(p*100)}%"></i>`}</span>${LNAME(l)}<br>${passed(l)?'Note '+esc(S.tests[l].best):Math.round(p*100)+' %'}</div>`}).join('');
  const rows=LEVELS.map(l=>{
    const ids=ORDER[l];
    const parts=l==='kana'?[['Hiragana',ids.filter(i=>i.startsWith('h:'))],['Katakana',ids.filter(i=>i.startsWith('k:'))]]:[['Kanji',ids.filter(i=>i.startsWith('j:'))],['Vokabeln',ids.filter(i=>i.startsWith('v:'))],['Grammatik',ids.filter(i=>i.startsWith('g:'))]];
    return `<div style="padding:10px 0;border-bottom:1px solid var(--line)"><b class="yuji" style="color:var(--red);font-size:18px">${LNAME(l)}</b>${parts.filter(p=>p[1].length).map(([n,a])=>{const ln=a.filter(isLearned).length,so=a.filter(isSolid).length;return `<div class="barrow"><span>${n}</span><div class="bar" role="img" aria-label="${n}: ${ln} von ${a.length} gelernt, ${so} gefestigt"><i style="width:${ln/a.length*100}%"></i><i style="width:${so/a.length*100}%"></i></div><span>${ln} / ${a.length}</span></div>`}).join('')}</div>`}).join('');
  let rv=0,ok=0;for(let i=0;i<30;i++){const k=dkey(Date.now()-i*DAY),x=S.log[k];if(x){rv+=x.r||0;ok+=x.ok||0}}
  const mins=Object.values(S.log).reduce((a,x)=>a+(x.min||0),0);const st=streak();
  main.innerHTML=`<header class="row" style="flex-wrap:nowrap;gap:14px"><span class="ava" style="width:60px;height:60px;border-radius:30px">${MOMO_SMALL}</span><div><h1>Profil <span class="yuji" lang="ja">わたし</span></h1><p class="sub">Stufe ${LNAME(lvl)} · ${Object.keys(S.srs).length} Inhalte gelernt</p></div></header>
  <div class="stats3"><div><b>${st} ${FLAME}</b><span>Tage am Stück</span></div><div><b>${words}</b><span>Wörter gelernt</span></div><div><b>${kanaSolid}<span style="font-size:14px;color:var(--mute)">/208</span></b><span>Kana sicher (${kanaL} gelernt)</span></div></div>
  <section class="card"><h2 style="margin:0 0 12px">Diese Woche</h2><div class="week">${wk.join('')}</div></section>
  <section class="card"><div class="row" style="justify-content:space-between;margin-bottom:12px"><h2 style="margin:0">Stempelbuch</h2><span class="small mute">${LEVELS.filter(l=>ORDER[l].every(isLearned)).length} von 6</span></div><div class="stamps">${stamps}</div></section>
  <section class="card"><h2 style="margin:0">Fortschritt pro Stufe</h2><p class="small mute" style="margin:4px 0 0">Hell: gelernt · Rot: gefestigt (≥ 3 Wochen sicher)</p>${rows}
   <div class="row" style="justify-content:space-between;margin-top:12px"><span class="small mute">Trefferquote 30 Tage</span><b>${rv?Math.round(ok/rv*100)+' %':'–'}</b></div>
   <div class="row" style="justify-content:space-between"><span class="small mute">Gesamte Lernzeit</span><b>${mins} Min.</b></div></section>
  <section class="card"><h2 style="margin:0 0 10px">Lerntage</h2>${heatHtml(20)}</section>
  <section class="card"><h2 style="margin:0 0 4px">Einstellungen</h2>
   <label class="set"><span>Neue Inhalte pro Tag</span><select class="sel" id="perDay">${[5,10,15,20,30,40].map(n=>`<option ${S.set.perDay===n?'selected':''}>${n}</option>`).join('')}</select></label>
   <label class="set"><span>Neue Inhalte aus</span><select class="sel" id="lvl"><option value="auto">Automatisch (${LNAME(currentLevel())})</option>${LEVELS.map(l=>`<option value="${l}" ${String(S.set.level)===String(l)?'selected':''}>${LNAME(l)}</option>`).join('')}</select></label>
   <label class="set"><span>Momo spricht<small>Aussprache automatisch abspielen</small></span><input type="checkbox" class="switch" id="auto" ${S.set.auto?'checked':''}></label>
   <label class="set"><span>Stimme<small>Momo klingt am deutlichsten. Fehlt eine Aufnahme, spricht das Handy.</small></span><select class="sel" id="voice"><option value="momo" ${useMomo()?'selected':''}>Momo (Aufnahme)</option>${jaVoices.map(v=>`<option value="${esc(v.voiceURI)}" ${!useMomo()&&jaVoice&&jaVoice.voiceURI===v.voiceURI?'selected':''}>Handy: ${esc(v.name.replace(/^Microsoft /,''))}</option>`).join('')}</select></label>
   <label class="set"><span>Sprechtempo</span><select class="sel" id="rate">${[[.7,'Langsam'],[.85,'Etwas langsamer'],[1,'Normal']].map(([r,n])=>`<option value="${r}" ${voiceRate()===r?'selected':''}>${n}</option>`).join('')}</select></label>
   <div class="set"><span>Probe<small>Kurzer Satz mit der gewählten Stimme</small></span><button class="btn" id="vTest" type="button">Anhören</button></div>
   <label class="set"><span>Erinnerungen<small>${remindOn()?'Momo meldet sich, solange du heute noch nicht gelernt hast':isIOS()&&!standalone()?'Auf dem iPhone erst zum Home-Bildschirm hinzufügen':'Momo erinnert dich übers Handy ans Lernen'}</small></span><input type="checkbox" class="switch" id="rem" ${remindOn()?'checked':''}></label>
   <label class="set" id="remRow" ${remindOn()?'':'hidden'}><span>Wie oft</span><select class="sel" id="remT"><option value="4" ${((S.set.remind&&S.set.remind.mode)||4)==4?'selected':''}>Über den Tag verteilt</option><option value="1" ${(S.set.remind&&S.set.remind.mode)==1?'selected':''}>Einmal abends</option></select></label>
   <label class="set"><span>Umgekehrt abfragen<small>Vokabeln auch Deutsch → Japanisch</small></span><input type="checkbox" class="switch" id="rev" ${S.set.rev?'checked':''}></label>
   <div class="set"><span>Kana schon gelernt?</span><span class="row" style="justify-content:flex-end"><button class="btn sm" data-known="h:">Hiragana kann ich</button><button class="btn sm" data-known="k:">Katakana kann ich</button></span></div>
   <div class="set" style="flex-wrap:wrap"><button class="btn sm" id="exp">Sicherung kopieren</button><button class="btn sm" id="impB">Sicherung einfügen</button><button class="btn sm" id="rst" style="color:var(--red)">Alles zurücksetzen</button></div>
   <div id="impBox" hidden><textarea id="impT" rows="4" style="width:100%;font:14px monospace;border-radius:16px;padding:10px;background:var(--bg);color:var(--ink);border:2px solid var(--line)" placeholder="Sicherung hier einfügen"></textarea><button class="btn sm ind" id="impGo">Wiederherstellen</button></div>
  </section>
  <p class="small mute" style="margin:0">Dein Fortschritt wird auf diesem Gerät gespeichert. Mach ab und zu eine Sicherung. Quellen und Lizenzen stehen unter <a href="#grundlagen">Grundlagen</a>.</p>`;
  $('#perDay').onchange=e=>{S.set.perDay=+e.target.value;touch('meta')};
  $('#lvl').onchange=e=>{S.set.level=e.target.value==='auto'||e.target.value==='kana'?e.target.value:+e.target.value;touch('meta');vFortschritt()};
  $('#auto').onchange=e=>{S.set.auto=e.target.checked;touch('meta')};
  $('#voice').onchange=e=>{S.set.voice=e.target.value;touch('meta');noAudio.clear();pickVoice();speak('こんにちは。わたしはモモです。')};
  $('#rate').onchange=e=>{S.set.rate=+e.target.value;touch('meta');speak('こんにちは。わたしはモモです。')};
  $('#vTest').onclick=()=>speak('こんにちは。わたしはモモです。いっしょに日本語を勉強しましょう。');
  $('#rem').onchange=async e=>{const box=e.target;box.disabled=true;if(box.checked){const ok=await remindEnable(+$('#remT').value);if(ok)toast('Erinnerungen sind an. Momo meldet sich!');}else{await remindDisable();toast('Erinnerungen sind aus')}vFortschritt()};
  $('#remT').onchange=async e=>{if(remindOn()&&await remindEnable(+e.target.value))toast(e.target.value==='1'?'Momo meldet sich nur noch abends':'Momo meldet sich über den Tag verteilt')};
  $('#rev').onchange=e=>{S.set.rev=e.target.checked;if(S.set.rev){let n=0;for(const v of VOCAB)if(S.srs[v.id]&&!S.srs['r:'+v.id]){S.srs['r:'+v.id]=[W[2],D0(3),dayStart()+DAY+(n++%7)*DAY,Date.now(),0,0]}['n5','n4','n3','n2','n1'].forEach(touch)}touch('meta')};
  main.querySelectorAll('[data-known]').forEach(b=>b.onclick=()=>{if(b.dataset.armed){ORDER.kana.filter(i=>i.startsWith(b.dataset.known)&&!S.srs[i]).forEach((i,n)=>{S.srs[i]=[20,4,dayStart()+(5+n%15)*DAY,Date.now(),1,0]});touch('kana');toast('Markiert. Die Zeichen kommen verteilt zur Kontrolle.');vFortschritt()}else{b.dataset.armed=1;b.textContent='Sicher? Nochmal tippen'}});
  $('#exp').onclick=async()=>{try{await navigator.clipboard.writeText(JSON.stringify(S));toast('Sicherung kopiert')}catch(e){toast('Kopieren nicht möglich')}};
  $('#impB').onclick=()=>{$('#impBox').hidden=!$('#impBox').hidden};
  $('#impGo').onclick=()=>{try{const o=JSON.parse($('#impT').value);if(!o.srs)throw 0;S=Object.assign(fresh(),o);CHUNKS.forEach(touch);toast('Wiederhergestellt');route()}catch(e){toast('Das ist keine gültige Sicherung')}};
  $('#rst').onclick=e=>{const b=e.target;if(b.dataset.armed){const set=S.set;S=fresh();S.set=set;CHUNKS.forEach(touch);toast('Zurückgesetzt');route()}else{b.dataset.armed=1;b.textContent='Wirklich alles löschen? Nochmal tippen'}};
}
const VIEWS={heute:vHeute,kurs:vKurs,schreiben:vSchreiben,karten:vKarten,grundlagen:vGrundlagen,fortschritt:vFortschritt};
function route(){
  const h=(location.hash||'#heute').slice(1);const v=VIEWS[h]?h:'heute';const tab=v==='grundlagen'?'kurs':v;
  document.querySelectorAll('nav.tabbar a').forEach(a=>{if(a.getAttribute('href')==='#'+tab)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});
  try{VIEWS[v]()}catch(e){main.innerHTML=`<p>Fehler beim Anzeigen: ${esc(e.message)}</p>`;console.error(e)}
}
window.addEventListener('hashchange',()=>{if($('#sheet').classList.contains('open')){$('#sheet').classList.remove('open');document.body.style.overflow='';sess=null}$('#modal').classList.remove('open');route();window.scrollTo(0,0)});
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
try{navigator.storage&&navigator.storage.persist&&navigator.storage.persist()}catch(e){}
loadData().then(()=>{route();connectDb();reportState(true)}).catch(e=>{main.innerHTML=`<p>Die Lerninhalte konnten nicht geladen werden. Bitte lade die Seite neu.</p><p class="small mute">${esc(e.message)}</p>`});
}
