// Momo Japanisch: alles offline verfügbar. Bei Änderungen die Versionsnummer erhöhen.
const V='momo-v7';
const AUDIO='momo-audio-1'; // Aufnahmen bleiben über Versionen hinweg gespeichert
const CORE=['./','./index.html','./app.js','./manifest.json','./icon-192.png','./icon-512.png','./icon-maskable-512.png','./apple-touch-icon.png','./favicon.png',
  './data/kana.json','./data/kanji.json','./data/vocab.json','./data/grammar.json','./data/strokes-kana.json','./data/strokes-n5.json','./data/strokes-n4.json'];
const LATER=['./data/strokes-n3.json','./data/strokes-n2.json','./data/strokes-n1.json'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(CORE.map(u=>new Request(u,{cache:'reload'}))).then(()=>c.addAll(LATER.map(u=>new Request(u,{cache:'reload'}))).catch(()=>{}))));self.skipWaiting()});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V&&x!==AUDIO).map(x=>caches.delete(x)))).then(()=>self.clients.claim()))});
self.addEventListener('fetch',e=>{
  const r=e.request;if(r.method!=='GET')return;
  const u=new URL(r.url);
  const font=u.hostname==='fonts.googleapis.com'||u.hostname==='fonts.gstatic.com';
  if(u.origin!==location.origin&&!font)return;
  // Momo-Aufnahmen: erst Speicher, sonst Netz (nur erfolgreiche Antworten merken)
  if(u.origin===location.origin&&u.pathname.includes('/audio/')){
    e.respondWith(caches.open(AUDIO).then(c=>c.match(r).then(m=>m||fetch(r).then(res=>{if(res.ok)c.put(r,res.clone());return res}))));return}
  // Seite und Code: erst Netz (Updates kommen sofort), sonst Speicher
  if(u.origin===location.origin&&!u.pathname.includes('/data/')){
    e.respondWith(fetch(r,{cache:'no-cache'}).then(res=>{if(res.ok){const cp=res.clone();caches.open(V).then(c=>c.put(r,cp))}return res}).catch(()=>caches.match(r,{ignoreSearch:true}).then(m=>m||caches.match('./index.html'))));return}
  // Lerndaten und Schriften: erst Speicher, sonst Netz
  e.respondWith(caches.match(r).then(m=>m||fetch(r).then(res=>{if(res.ok||res.type==='opaque'){const cp=res.clone();caches.open(V).then(c=>c.put(r,cp))}return res})));
});
// Lern-Erinnerungen
self.addEventListener('push',e=>{let d={};try{d=e.data.json()}catch(x){d={body:e.data?e.data.text():''}}
  e.waitUntil(self.registration.showNotification(d.title||'Momo Japanisch',{body:d.body||'Zeit für Japanisch!',icon:'icon-192.png',badge:'favicon.png',tag:d.tag||'momo',renotify:true,data:{url:d.url||'./'}}))});
self.addEventListener('notificationclick',e=>{e.notification.close();const url=(e.notification.data&&e.notification.data.url)||'./';
  e.waitUntil(clients.matchAll({type:'window',includeUncontrolled:true}).then(ws=>{for(const w of ws){if('focus' in w){if(w.navigate)w.navigate(url).catch(()=>{});return w.focus()}}return clients.openWindow(url)}))});
