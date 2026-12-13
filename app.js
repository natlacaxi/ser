import {firebaseConfig,OPTIONS as O} from './config.js';
const G='https://www.gstatic.com/firebasejs/10.14.1/firebase-';
const [{initializeApp},A,F,St]=await Promise.all(['app','auth','firestore','storage'].map(m=>import(G+m+'.js')));
const {getAuth,onAuthStateChanged,signInWithEmailAndPassword:siw,createUserWithEmailAndPassword:cuw,signOut}=A;
const {getFirestore,doc,getDoc,setDoc,updateDoc,deleteDoc,collection,getDocs,query,where,onSnapshot,serverTimestamp:ts,writeBatch}=F;
const {getStorage,ref,uploadBytesResumable,getDownloadURL}=St;
const fb=initializeApp(firebaseConfig),auth=getAuth(fb),db=getFirestore(fb),st=getStorage(fb);
if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});

/* ---------- utilitaires ---------- */
const app=document.getElementById('app');
const h=(t,a={},...c)=>{const e=document.createElement(t);for(const[k,v]of Object.entries(a)){if(k.startsWith('on'))e.addEventListener(k.slice(2),v);else if(k==='class')e.className=v;else if(v!==false&&v!=null)e.setAttribute(k,v===true?'':v)}e.append(...c.flat().filter(x=>x!=null&&x!==false));return e};
const mount=(...n)=>app.replaceChildren(...n.flat());
const toast=m=>{const t=document.getElementById('toast');t.textContent=m;t.classList.add('show');clearTimeout(t._t);t._t=setTimeout(()=>t.classList.remove('show'),3200)};
const sha=async s=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s)))].map(b=>b.toString(16).padStart(2,'0')).join('');
const shrink=(f,w,q=.78)=>new Promise((ok,ko)=>{const i=new Image();i.onload=()=>{const r=Math.min(1,w/i.width),c=document.createElement('canvas');c.width=i.width*r;c.height=i.height*r;c.getContext('2d').drawImage(i,0,0,c.width,c.height);ok(c.toDataURL('image/jpeg',q))};i.onerror=ko;i.src=URL.createObjectURL(f)});
const fmt=x=>{if(!isFinite(x))return'0:00';x=~~x;const H=~~(x/3600),M=~~(x%3600/60),s=String(x%60).padStart(2,'0');return H?`${H}:${String(M).padStart(2,'0')}:${s}`:`${M}:${s}`};
const out=()=>signOut(auth);
const S={u:null,admin:false,series:[],cols:[],prog:{},busy:false,notice:'',cleanup:null,tab:'users'};
const MSG={pending:'Ton compte attend l’activation par l’administrateur.',refused:'Ta demande a été refusée.',blocked:'Ton compte est bloqué. Contacte l’administrateur.',lock:'Compte bloqué après 3 essais. Contacte l’administrateur.',none:'Accès refusé.'};

/* ---------- données ---------- */
async function catalog(){
  const q=S.admin?collection(db,'series'):query(collection(db,'series'),where('published','==',true));
  const [a,b,p]=await Promise.all([getDocs(q),getDocs(collection(db,'collections')),getDocs(collection(db,'users',S.u.uid,'progress'))]);
  S.series=a.docs.map(d=>({id:d.id,...d.data()})).sort((x,y)=>x.title.localeCompare(y.title));
  S.cols=b.docs.map(d=>({id:d.id,...d.data()}));
  S.prog={};p.forEach(d=>S.prog[d.id]=d.data());
}
const getEps=async id=>(await getDocs(query(collection(db,'episodes'),where('serieId','==',id)))).docs.map(d=>({id:d.id,...d.data()})).sort((a,b)=>a.season-b.season||a.number-b.number);
const b2url=async k=>{const r=await fetch(O.b2.worker+'/sign',{method:'POST',headers:{Authorization:'Bearer '+await auth.currentUser.getIdToken(),'Content-Type':'application/json'},body:JSON.stringify({key:k})});if(!r.ok)throw Error('Accès vidéo refusé');return(await r.json()).url};
const srcOf=async e=>e.source==='b2'?b2url(e.ref):e.source==='storage'?getDownloadURL(ref(st,e.ref)):e.source==='drive'?'https://drive.google.com/uc?export=download&id='+encodeURIComponent(e.ref):e.ref;

/* ---------- session ---------- */
let unsub=null,ready=false;
async function enter(u){
  S.u=u;S.admin=(await getDoc(doc(db,'admins',u.uid))).exists();
  if(!S.admin){
    const d=await getDoc(doc(db,'users',u.uid)),s=d.exists()?d.data().status:'none';
    if(s!=='active')return deny(s);
    unsub=onSnapshot(doc(db,'users',u.uid),x=>{if(x.exists()&&x.data().status!=='active')deny(x.data().status)},()=>{});
  }
  route();
}
async function deny(s){S.notice=MSG[s]||MSG.none;S.busy=false;S.u=null;S.admin=false;unsub?.();unsub=null;await signOut(auth);route()}
onAuthStateChanged(auth,u=>{
  if(S.busy)return;
  if(u)enter(u);
  else{const was=S.u;S.u=null;S.admin=false;unsub?.();unsub=null;if(was||!ready)route()}
  ready=true;
});

/* ---------- connexion / inscription ---------- */
const pinInput=done=>{
  const i=h('input',{class:'pin-in',type:'password',inputmode:'numeric',pattern:'[0-9]*',maxlength:6,autocomplete:'off','aria-label':'Code PIN à 6 chiffres'});
  const d=h('div',{class:'dots'},...Array.from({length:6},()=>h('i')));
  i.addEventListener('input',()=>{i.value=i.value.replace(/\D/g,'').slice(0,6);[...d.children].forEach((x,k)=>x.className=k<i.value.length?'on':'');if(i.value.length===6)done(i.value)});
  setTimeout(()=>i.focus(),60);
  return h('div',{class:'pin',onclick:()=>i.focus()},d,i);
};
async function attempt(email,a,b){
  const lr=doc(db,'lockouts',await sha(email)),ls=await getDoc(lr);
  if(ls.exists()&&ls.data().fails>=3)return{err:MSG.lock};
  let user=null;S.busy=true;
  if(a===b){
    try{user=(await siw(auth,email,a)).user}
    catch(e){if(['auth/network-request-failed','auth/too-many-requests'].includes(e.code)){S.busy=false;return{err:e.code==='auth/too-many-requests'?'Trop de tentatives. Réessaie plus tard.':'Connexion impossible. Vérifie ton réseau.'}}}
  }
  if(!user){
    const n=(ls.exists()?ls.data().fails:0)+1;
    await(ls.exists()?updateDoc(lr,{fails:n,updatedAt:ts()}):setDoc(lr,{email,fails:n,updatedAt:ts()})).catch(()=>{});
    S.busy=false;
    return{err:n>=3?MSG.lock:`Code ou e-mail incorrect. Il te reste ${3-n} essai${3-n>1?'s':''}.`};
  }
  if(ls.exists())deleteDoc(lr).catch(()=>{});
  S.busy=false;await enter(user);
}
function authView(){
  const box=h('div',{class:'card auth'}),notice=S.notice;S.notice='';
  const logo=h('div',{class:'logo'},h('b',{},'T'),h('h1',{},'TalcoSeries'));
  let email='',a='';
  const link=(t,f)=>h('a',{href:'#',onclick:e=>{e.preventDefault();f()}},t);
  const start=(msg=notice)=>{
    const i=h('input',{type:'email',placeholder:'E-mail',autocomplete:'username',required:true});
    box.replaceChildren(h('h2',{},'Connexion'),h('p',{class:'err'},msg),h('form',{onsubmit:e=>{e.preventDefault();email=i.value.trim().toLowerCase();pin1()}},i,h('button',{class:'btn pri'},'Continuer')),h('div',{class:'alt'},link('Créer un compte',signup),link('Admin',admin)));
  };
  const pin1=()=>box.replaceChildren(h('h2',{},'Code PIN'),h('p',{class:'mu'},'Saisis ton code à 6 chiffres.'),pinInput(v=>{a=v;pin2()}));
  const pin2=()=>box.replaceChildren(h('h2',{},'Confirmation'),h('p',{class:'mu'},'Saisis-le une seconde fois.'),pinInput(async b=>{
    box.replaceChildren(h('p',{class:'mu'},'Vérification…'));
    const r=await attempt(email,a,b).catch(e=>({err:e.message}));
    if(r?.err)start(r.err);
  }));
  const admin=()=>{
    const e=h('input',{type:'email',placeholder:'E-mail admin',autocomplete:'username',required:true}),p=h('input',{type:'password',placeholder:'Mot de passe',autocomplete:'current-password',required:true}),m=h('p',{class:'err'});
    box.replaceChildren(h('h2',{},'Administrateur'),m,h('form',{onsubmit:async ev=>{
      ev.preventDefault();S.busy=true;
      try{const c=await siw(auth,e.value.trim(),p.value);
        if((await getDoc(doc(db,'admins',c.user.uid))).exists()){S.busy=false;await enter(c.user)}
        else{await signOut(auth);S.busy=false;m.textContent='Accès refusé.'}}
      catch{S.busy=false;m.textContent='Identifiants incorrects.'}
    }},e,p,h('button',{class:'btn pri'},'Se connecter')),h('div',{class:'alt'},link('← Retour',()=>start(''))));
  };
  const signup=()=>{
    const f={};const inp=(k,ph,a={})=>f[k]=h('input',{placeholder:ph,required:true,...a});
    const m=h('p',{class:'err'});
    box.replaceChildren(h('h2',{},'Créer un compte'),m,h('form',{onsubmit:async ev=>{
      ev.preventDefault();m.textContent='';
      const v=Object.fromEntries(Object.entries(f).map(([k,x])=>[k,x.value.trim()]));v.email=v.email.toLowerCase();
      if(!/^\d{6}$/.test(v.pin))return m.textContent='Le code PIN doit contenir 6 chiffres.';
      if(v.pin!==v.pin2)return m.textContent='Les deux codes PIN sont différents.';
      if(/^(\d)\1{5}$/.test(v.pin)||['123456','654321','012345'].includes(v.pin))return m.textContent='Choisis un code moins évident.';
      S.busy=true;
      try{
        const c=await cuw(auth,v.email,v.pin);
        await setDoc(doc(db,'users',c.user.uid),{firstName:v.firstName,lastName:v.lastName,email:v.email,phone:v.phone,status:'pending',createdAt:ts()});
        const E=O.emailjs;if(E.serviceId)fetch('https://api.emailjs.com/api/v1.0/email/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({service_id:E.serviceId,template_id:E.templateId,user_id:E.publicKey,template_params:{name:v.firstName+' '+v.lastName,email:v.email,phone:v.phone}})}).catch(()=>{});
        await signOut(auth);S.busy=false;
        box.replaceChildren(h('h2',{},'Demande envoyée'),h('p',{class:'mu'},'L’administrateur doit activer ton compte. Tu pourras ensuite te connecter.'),h('button',{class:'btn pri',onclick:()=>start('')},'Retour'));
      }catch(e){S.busy=false;if(S.u===null&&auth.currentUser)await signOut(auth).catch(()=>{});m.textContent=e.code==='auth/email-already-in-use'?'Cette adresse e-mail est déjà utilisée.':e.code==='auth/invalid-email'?'Adresse e-mail invalide.':'Inscription impossible : '+(e.code||e.message)}
    }},inp('firstName','Prénom',{autocomplete:'given-name'}),inp('lastName','Nom',{autocomplete:'family-name'}),inp('email','E-mail',{type:'email',autocomplete:'email'}),inp('phone','Téléphone',{type:'tel',autocomplete:'tel'}),inp('pin','Code PIN (6 chiffres)',{type:'password',inputmode:'numeric',pattern:'[0-9]{6}',maxlength:6,autocomplete:'new-password'}),inp('pin2','Confirme le code PIN',{type:'password',inputmode:'numeric',pattern:'[0-9]{6}',maxlength:6,autocomplete:'off'}),h('button',{class:'btn pri'},'Envoyer ma demande')),h('div',{class:'alt'},link('← Retour',()=>start(''))));
  };
  start();
  return h('div',{class:'authw'},h('div',{},logo,box));
}

/* ---------- mise en page & routeur ---------- */
const shell=(main,tab)=>{
  const nav=[['#/','Accueil','⌂'],...(S.admin?[['#/admin','Admin','⚙']]:[])];
  return[h('header',{class:'top'},h('a',{class:'brand',href:'#/'},h('b',{},'T'),'TalcoSeries'),h('nav',{},nav.map(([l,t])=>h('a',{href:l,class:tab===l?'on':''},t)),h('button',{class:'lnk',onclick:out},'Quitter'))),h('main',{},main),h('nav',{class:'tabs'},nav.map(([l,t,i])=>h('a',{href:l,class:tab===l?'on':''},h('span',{},i),t)),h('button',{onclick:out},h('span',{},'⎋'),'Quitter'))];
};
async function route(){
  S.cleanup?.();S.cleanup=null;
  if(S.busy)return;
  if(!S.u)return mount(authView());
  const[,p,a]=location.hash.split('/');
  try{p==='s'?await serieView(a):p==='w'?await watchView(a):p==='admin'&&S.admin?await adminView():await homeView()}
  catch(e){console.error(e);mount(shell(h('p',{class:'mu'},'Erreur de chargement : '+(e.code||e.message)),'#/'))}
}
addEventListener('hashchange',route);

/* ---------- accueil & série ---------- */
const poster=s=>h('a',{class:'poster',href:'#/s/'+s.id},s.poster?h('img',{src:s.poster,alt:'',loading:'lazy'}):h('div',{class:'ph'},s.title),h('span',{},s.title));
async function homeView(){
  mount(shell(h('p',{class:'mu'},'Chargement…'),'#/'));await catalog();
  const by=Object.fromEntries(S.series.map(s=>[s.id,s])),f=[...S.series].sort((a,b)=>(b.createdAt||0)-(a.createdAt||0))[0];
  const rec=Object.values(S.prog).filter(p=>by[p.serieId]&&p.position>5&&p.position<p.duration-20).sort((a,b)=>b.at-a.at).slice(0,10);
  const row=(t,it)=>it.length>0&&h('section',{class:'row'},h('h2',{},t),h('div',{class:'rail'},it));
  mount(shell(f?[
    h('section',{class:'hero'},(f.banner||f.poster)&&h('img',{class:'bg',src:f.banner||f.poster,alt:''}),h('div',{},h('h1',{},f.title),h('p',{},f.synopsis||''),h('a',{class:'btn pri',href:'#/s/'+f.id},'Voir la série'))),
    row('Reprendre la lecture',rec.map(p=>{const s=by[p.serieId];return h('a',{class:'cont',href:'#/w/'+p.epId},h('img',{src:s.banner||s.poster||null,alt:''}),h('b',{},s.title),h('span',{class:'mu'},p.label),h('div',{class:'bar'},h('i',{style:`width:${p.position/p.duration*100}%`})))})),
    S.cols.map(c=>row(c.title,S.series.filter(s=>(c.serieIds||[]).includes(s.id)).map(poster))),
    row('Toutes les séries',S.series.map(poster))
  ]:h('p',{class:'mu'},S.admin?'Aucune série. Ouvre Admin pour en ajouter.':'Aucune série pour le moment.'),'#/'));
}
async function serieView(id){
  if(!S.series.length)await catalog();
  const s=S.series.find(x=>x.id===id);
  if(!s)return mount(shell(h('p',{class:'mu'},'Série introuvable.'),'#/'));
  const eps=await getEps(id),seasons=[...new Set(eps.map(e=>e.season))].sort((a,b)=>a-b);let cur=seasons[0];
  const last=eps.filter(e=>S.prog[e.id]).sort((a,b)=>S.prog[b.id].at-S.prog[a.id].at)[0];
  const done=last&&S.prog[last.id].position>=S.prog[last.id].duration-20;
  const target=last?(done?eps[eps.indexOf(last)+1]||last:last):eps[0];
  const list=h('div'),tabs=h('div',{class:'tabbar'});
  const draw=()=>{
    tabs.replaceChildren(...seasons.map(n=>h('button',{class:'btn sm'+(n===cur?' pri':''),onclick:()=>{cur=n;draw()}},'Saison '+n)));
    list.replaceChildren(...eps.filter(e=>e.season===cur).map(e=>{const p=S.prog[e.id];return h('a',{class:'ep',href:'#/w/'+e.id},h('b',{},e.number),h('div',{class:'grow'},e.title,p&&h('div',{class:'bar'},h('i',{style:`width:${Math.min(100,p.position/p.duration*100)}%`}))),h('span',{class:'mu'},'▶'))}));
  };
  draw();
  mount(shell(h('div',{},
    h('section',{class:'hero sm'},(s.banner||s.poster)&&h('img',{class:'bg',src:s.banner||s.poster,alt:''}),h('div',{},h('h1',{},s.title),h('p',{class:'mu'},[s.year,...(s.genres||[])].filter(Boolean).join(' · ')),h('p',{},s.synopsis||''),target&&h('a',{class:'btn pri',href:'#/w/'+target.id},last&&!done?'Reprendre':'Lire'))),
    eps.length?[seasons.length>1&&tabs,list]:h('p',{class:'mu'},'Aucun épisode pour le moment.')),'#/'));
}

/* ---------- lecteur ---------- */
async function watchView(id){
  const d=await getDoc(doc(db,'episodes',id));if(!d.exists())throw Error('Épisode introuvable');
  const ep={id,...d.data()};if(!S.series.length)await catalog();
  const s=S.series.find(x=>x.id===ep.serieId)||{title:''},eps=await getEps(ep.serieId),i=eps.findIndex(e=>e.id===id);
  const prev=eps[i-1],next=eps[i+1],label=`S${ep.season} · É${ep.number} — ${ep.title}`;
  const el=h('div',{class:'pl'},h('a',{class:'back',href:'#/s/'+ep.serieId},'← '+s.title),h('h1',{},label));
  const pl=h('div');pl.innerHTML=`<div class="vw"><video playsinline preload="metadata"></video><div class="ov"><button class="big" aria-label="Lecture">▶</button><p class="msg"></p></div></div>
<div class="ctl"><div class="sk"><span class="t0">0:00</span><input type="range" min="0" max="1000" value="0" aria-label="Position"><span class="t1">0:00</span></div>
<div class="cr"><div><button class="cb b10" aria-label="Reculer de 10 secondes">↶<small>10</small></button><button class="cb pri pp" aria-label="Lecture/Pause">▶</button><button class="cb f10" aria-label="Avancer de 10 secondes">↷<small>10</small></button></div>
<div><button class="cb mu" aria-label="Son">🔊</button><input class="vol" type="range" min="0" max="1" step=".05" value="1" aria-label="Volume"><button class="cb fs" aria-label="Plein écran">⛶</button></div></div></div>
<div class="vn"><button class="btn pv">← Précédent</button><div><b></b>épisode</div><button class="btn nx">Suivant →</button></div>`;
  el.append(pl);mount(shell(el,'#/'));
  const q=x=>pl.querySelector(x),v=q('video'),ov=q('.ov'),msg=q('.msg'),sk=q('.sk input'),t0=q('.t0'),t1=q('.t1'),pp=q('.pp'),big=q('.big'),vol=q('.vol'),mu=q('.mu'),vw=q('.vw');
  q('.vn b').textContent=`${i+1} / ${eps.length}`;
  const pv=q('.pv'),nx=q('.nx');pv.disabled=!prev;nx.disabled=!next;
  pv.onclick=()=>location.hash='#/w/'+prev.id;nx.onclick=()=>location.hash='#/w/'+next.id;
  if(/iP(hone|ad|od)/.test(navigator.userAgent))vol.hidden=true;
  let seeking=false,last=0,drive=false,retried=false;
  const save=()=>{if(!v.duration||!S.u)return;const p={position:~~v.currentTime,duration:~~v.duration,serieId:ep.serieId,epId:id,label,serieTitle:s.title,at:Date.now()};S.prog[id]=p;localStorage.setItem('tsp:'+id,p.position);setDoc(doc(db,'users',S.u.uid,'progress',id),p).catch(()=>{})};
  const state=()=>{const on=!v.paused&&!v.ended;pp.textContent=big.textContent=on?'Ⅱ':'▶';ov.classList.toggle('off',on)};
  const tog=()=>{clearTimeout(S.nt);v.paused?v.play().catch(()=>msg.textContent='Lecture impossible.'):v.pause()};
  try{v.src=await srcOf(ep);msg.textContent='Chargement…'}catch{msg.textContent='Vidéo inaccessible (accès refusé ou fichier absent).'}
  v.onerror=()=>{
    if(ep.source==='b2'&&!retried){retried=true;const t=v.currentTime||0;srcOf(ep).then(u=>{v.src=u;v.addEventListener('loadedmetadata',()=>{v.currentTime=t;v.play().catch(()=>{})},{once:true})}).catch(()=>msg.textContent='Accès vidéo refusé.')}
    else if(ep.source==='drive'&&!drive){drive=true;v.remove();vw.prepend(h('iframe',{src:`https://drive.google.com/file/d/${ep.ref}/preview`,allow:'autoplay; fullscreen',allowfullscreen:true}));pl.querySelector('.ctl').hidden=true;ov.hidden=true}
    else msg.textContent='Lecture impossible : vérifie le lien ou les droits.';
  };
  v.onloadedmetadata=()=>{t1.textContent=fmt(v.duration);const p=S.prog[id]?S.prog[id].position:(+localStorage.getItem('tsp:'+id)||0);if(p>5&&p<v.duration-15){v.currentTime=p;msg.textContent='Reprise à '+fmt(p)}else msg.textContent=''};
  v.ontimeupdate=()=>{t0.textContent=fmt(v.currentTime);if(!seeking&&v.duration)sk.value=Math.round(v.currentTime/v.duration*1000);if(Date.now()-last>15000){last=Date.now();save()}};
  v.onplay=()=>{state();msg.textContent=''};v.onpause=()=>{state();save()};
  v.onended=()=>{state();save();if(next){msg.textContent='Épisode suivant dans 5 s — touche le lecteur pour annuler';S.nt=setTimeout(()=>location.hash='#/w/'+next.id,5000)}};
  pp.onclick=big.onclick=v.onclick=tog;
  q('.b10').onclick=()=>v.currentTime=Math.max(0,v.currentTime-10);
  q('.f10').onclick=()=>v.currentTime=Math.min(v.duration||0,v.currentTime+10);
  mu.onclick=()=>{v.muted=!v.muted;mu.textContent=v.muted?'🔇':'🔊'};
  vol.oninput=()=>{v.volume=+vol.value;v.muted=v.volume===0;mu.textContent=v.muted?'🔇':'🔊'};
  sk.oninput=()=>{seeking=true;if(v.duration)t0.textContent=fmt(sk.value/1000*v.duration)};
  sk.onchange=()=>{if(v.duration)v.currentTime=sk.value/1000*v.duration;seeking=false};
  q('.fs').onclick=()=>{if(document.fullscreenElement||document.webkitFullscreenElement)(document.exitFullscreen||document.webkitExitFullscreen).call(document);else if(vw.requestFullscreen)vw.requestFullscreen();else if(vw.webkitRequestFullscreen)vw.webkitRequestFullscreen();else v.webkitEnterFullscreen?.()};
  const key=e=>{if(/INPUT|TEXTAREA/.test(document.activeElement?.tagName)&&e.code==='Space')return;
    if(e.code==='Space'){e.preventDefault();tog()}
    else if(e.altKey&&e.key==='ArrowLeft'&&prev)location.hash='#/w/'+prev.id;
    else if(e.altKey&&e.key==='ArrowRight'&&next)location.hash='#/w/'+next.id;
    else if(e.key==='ArrowLeft')q('.b10').click();else if(e.key==='ArrowRight')q('.f10').click()};
  const vis=()=>document.hidden&&save();
  addEventListener('keydown',key);document.addEventListener('visibilitychange',vis);
  if('mediaSession' in navigator){
    const ms=navigator.mediaSession,on=(a,f)=>{try{ms.setActionHandler(a,f)}catch{}};
    ms.metadata=new MediaMetadata({title:label,artist:s.title,album:'TalcoSeries'});
    on('play',tog);on('pause',tog);on('seekbackward',()=>q('.b10').click());on('seekforward',()=>q('.f10').click());
    on('previoustrack',prev?()=>pv.click():null);on('nexttrack',next?()=>nx.click():null);
  }
  S.cleanup=()=>{save();v.pause();clearTimeout(S.nt);removeEventListener('keydown',key);document.removeEventListener('visibilitychange',vis)};
}

/* ---------- administration ---------- */
function form(title,fields,save){
  const g={},m=h('div',{class:'modal',onmousedown:e=>e.target===m&&m.remove()}),f=h('form',{class:'card form'},h('h3',{},title));
  for(const x of fields){
    let el;
    if(x.t==='check'){const i=h('input',{type:'checkbox',checked:x.v});g[x.k]=()=>i.checked;el=h('label',{class:'chk'},i,x.l)}
    else if(x.t==='multi'){const bs=x.o.map(([v,l])=>[v,h('input',{type:'checkbox',checked:x.v.includes(v)}),l]);g[x.k]=()=>bs.filter(b=>b[1].checked).map(b=>b[0]);el=h('div',{},h('span',{class:'mu'},x.l),bs.map(b=>h('label',{class:'chk'},b[1],b[2])))}
    else if(x.t==='img'){let val=x.v||'';const pv=h('img',{class:'pv',src:val||null,alt:''}),i=h('input',{type:'file',accept:'image/*'});i.onchange=async()=>{val=await shrink(i.files[0],x.w);pv.src=val};g[x.k]=()=>val;el=h('label',{},x.l,i,pv)}
    else{const i=x.t==='select'?h('select',{},x.o.map(([v,l])=>h('option',{value:v,selected:v===x.v},l))):x.t==='textarea'?h('textarea',{rows:4},x.v||''):h('input',{type:x.t||'text',value:x.t==='file'?null:(x.v??''),required:x.req,accept:x.t==='file'?'video/*':null});g[x.k]=()=>x.t==='file'?i.files[0]:i.value;el=h('label',{},x.l,i)}
    f.append(el);
  }
  const b=h('button',{class:'btn pri'},'Enregistrer');
  f.append(h('div',{class:'rowc'},b,h('button',{type:'button',class:'btn',onclick:()=>m.remove()},'Annuler')));
  f.onsubmit=async e=>{e.preventDefault();const o={};for(const k in g)o[k]=g[k]();b.disabled=true;try{await save(o);m.remove()}catch(er){toast(er.message||er.code);b.disabled=false}};
  m.append(f);document.body.append(m);
}
const up=(file,p)=>new Promise((ok,ko)=>{const t=uploadBytesResumable(ref(st,p),file);t.on('state_changed',s=>toast('Envoi '+Math.round(s.bytesTransferred/s.totalBytes*100)+' %'),ko,ok)});
const delEps=async(sid,season)=>{const b=writeBatch(db);(await getEps(sid)).filter(e=>season==null||e.season===season).forEach(e=>b.delete(doc(db,'episodes',e.id)));await b.commit()};

async function adminView(){
  const box=h('div'),bar=h('div',{class:'tabbar'});
  const tabs=[['users','Utilisateurs',usersTab],['series','Séries',seriesTab],['cols','Collections',colsTab],['io','Import / export',ioTab]];
  const go=async t=>{S.tab=t;bar.replaceChildren(...tabs.map(([k,l])=>h('button',{class:'btn sm'+(k===t?' pri':''),onclick:()=>go(k)},l)));box.replaceChildren(h('p',{class:'mu'},'Chargement…'));
    try{await tabs.find(x=>x[0]===t)[2](box,()=>go(t))}catch(e){box.replaceChildren(h('p',{class:'err'},e.code||e.message))}};
  mount(shell(h('div',{},h('h1',{},'Administration'),bar,box),'#/admin'));go(S.tab);
}
async function usersTab(box,re){
  const[u,l]=await Promise.all([getDocs(collection(db,'users')),getDocs(collection(db,'lockouts'))]);
  const lk=new Set(l.docs.filter(d=>d.data().fails>=3).map(d=>d.id)),ord={pending:0,active:1,blocked:2,refused:3};
  const rows=await Promise.all(u.docs.map(async d=>({id:d.id,...d.data(),lock:lk.has(await sha(d.data().email))})));
  rows.sort((a,b)=>ord[a.status]-ord[b.status]);
  const setS=async(r,s)=>{await updateDoc(doc(db,'users',r.id),{status:s});if(s==='active')await deleteDoc(doc(db,'lockouts',await sha(r.email))).catch(()=>{});toast('Compte mis à jour');re()};
  const B=(t,r,s,c='')=>h('button',{class:'btn sm '+c,onclick:()=>setS(r,s)},t);
  const L={pending:'En attente',active:'Actif',blocked:'Bloqué',refused:'Refusé'};
  box.replaceChildren(rows.length?rows.map(r=>h('div',{class:'rowc'},h('div',{class:'grow'},h('b',{},r.firstName+' '+r.lastName),h('div',{class:'mu'},r.email+' · '+r.phone)),h('span',{class:'pill '+(r.lock?'blocked':r.status)},r.lock?'3 essais ratés':L[r.status]),
    r.status==='pending'?[B('Accepter',r,'active','pri'),B('Refuser',r,'refused')]:r.status==='active'?(r.lock?B('Débloquer',r,'active','pri'):B('Bloquer',r,'blocked')):B('Réactiver',r,'active','pri'))):h('p',{class:'mu'},'Aucun utilisateur.'));
}
async function seriesTab(box,re){
  await catalog();
  const edit=s=>form(s?'Modifier la série':'Nouvelle série',[{k:'title',l:'Titre',v:s?.title,req:1},{k:'year',l:'Année',v:s?.year},{k:'genres',l:'Genres (séparés par des virgules)',v:(s?.genres||[]).join(', ')},{k:'synopsis',l:'Synopsis',t:'textarea',v:s?.synopsis},{k:'poster',l:'Affiche',t:'img',w:500,v:s?.poster},{k:'banner',l:'Bannière',t:'img',w:1280,v:s?.banner},{k:'published',l:'Visible par les utilisateurs',t:'check',v:s?s.published:true}],
    async o=>{const d={...o,genres:o.genres.split(',').map(x=>x.trim()).filter(Boolean)};s?await updateDoc(doc(db,'series',s.id),d):await setDoc(doc(collection(db,'series')),{...d,seasons:[{n:1}],createdAt:Date.now()});re()});
  const rm=async s=>{if(!confirm('Supprimer « '+s.title+' » et tous ses épisodes ?'))return;await delEps(s.id);await deleteDoc(doc(db,'series',s.id));re()};
  box.replaceChildren(h('button',{class:'btn pri',onclick:()=>edit()},'+ Nouvelle série'),h('p'),...S.series.map(s=>h('div',{class:'rowc'},s.poster&&h('img',{src:s.poster,alt:''}),h('div',{class:'grow'},h('b',{},s.title),h('div',{class:'mu'},s.published?'Visible':'Brouillon')),h('button',{class:'btn sm',onclick:()=>manage(box,s.id,re)},'Saisons & épisodes'),h('button',{class:'btn sm',onclick:()=>edit(s)},'Modifier'),h('button',{class:'btn sm',onclick:()=>rm(s)},'Supprimer'))));
}
async function manage(box,sid,back){
  const sd=await getDoc(doc(db,'series',sid)),s={id:sid,...sd.data()},eps=await getEps(sid),re=()=>manage(box,sid,back),seasons=s.seasons||[];
  const epForm=(n,e)=>form(e?'Modifier l’épisode':'Nouvel épisode — saison '+n,[
    {k:'number',l:'Numéro',t:'number',v:e?.number??eps.filter(x=>x.season===n).length+1,req:1},{k:'title',l:'Titre',v:e?.title,req:1},
    {k:'source',l:'Source',t:'select',o:[...(O.b2?.worker?[['b2','Backblaze B2 (via Worker)']]:[]),['drive','Google Drive'],['url','Lien MP4 direct'],...(O.storageVideos?[['storage','Firebase Storage']]:[])],v:e?.source||(O.b2?.worker?'b2':'drive')},
    {k:'ref',l:'B2 : chemin (videos/…mp4) · Drive : ID · MP4 : lien',v:e?.ref},...(O.storageVideos?[{k:'file',l:'Fichier vidéo à envoyer (Storage)',t:'file'}]:[])],
    async o=>{let source=o.source,r=o.ref;
      if(o.file){source='storage';r=`videos/${sid}/${Date.now()}-${o.file.name.replace(/[^\w.]/g,'_')}`;await up(o.file,r)}
      else if(source==='drive')r=(r.match(/[-\w]{25,}/)||[r])[0];
      if(!r)throw Error('Source manquante');
      const d={serieId:sid,season:n,number:+o.number,title:o.title,source,ref:r};
      e?await updateDoc(doc(db,'episodes',e.id),d):await setDoc(doc(collection(db,'episodes')),d);re()});
  const addSeason=async()=>{await updateDoc(doc(db,'series',sid),{seasons:[...seasons,{n:Math.max(0,...seasons.map(x=>x.n))+1}]});re()};
  const rmSeason=async n=>{if(!confirm('Supprimer la saison '+n+' et ses épisodes ?'))return;await delEps(sid,n);await updateDoc(doc(db,'series',sid),{seasons:seasons.filter(x=>x.n!==n)});re()};
  const rmEp=async e=>{if(confirm('Supprimer « '+e.title+' » ?')){await deleteDoc(doc(db,'episodes',e.id));re()}};
  box.replaceChildren(h('button',{class:'btn sm',onclick:back},'← Séries'),h('h2',{},s.title),h('p'),
    ...seasons.map(se=>h('section',{class:'card',style:'margin-bottom:12px'},h('div',{class:'rowc'},h('h3',{class:'grow'},'Saison '+se.n),h('button',{class:'btn sm pri',onclick:()=>epForm(se.n)},'+ Épisode'),h('button',{class:'btn sm',onclick:()=>rmSeason(se.n)},'Supprimer')),
      ...eps.filter(e=>e.season===se.n).map(e=>h('div',{class:'rowc'},h('div',{class:'grow'},e.number+'. '+e.title),h('span',{class:'pill'},e.source),h('button',{class:'btn sm',onclick:()=>epForm(se.n,e)},'Modifier'),h('button',{class:'btn sm',onclick:()=>rmEp(e)},'×'))))),
    h('button',{class:'btn',onclick:addSeason},'+ Saison'));
}
async function colsTab(box,re){
  await catalog();
  const edit=c=>form(c?'Modifier la collection':'Nouvelle collection',[{k:'title',l:'Titre',v:c?.title,req:1},{k:'serieIds',l:'Séries',t:'multi',o:S.series.map(s=>[s.id,s.title]),v:c?.serieIds||[]}],async o=>{c?await updateDoc(doc(db,'collections',c.id),o):await setDoc(doc(collection(db,'collections')),o);re()});
  const rm=async c=>{if(confirm('Supprimer « '+c.title+' » ?')){await deleteDoc(doc(db,'collections',c.id));re()}};
  box.replaceChildren(h('button',{class:'btn pri',onclick:()=>edit()},'+ Nouvelle collection'),h('p'),...S.cols.map(c=>h('div',{class:'rowc'},h('div',{class:'grow'},h('b',{},c.title),h('div',{class:'mu'},(c.serieIds||[]).length+' série(s)')),h('button',{class:'btn sm',onclick:()=>edit(c)},'Modifier'),h('button',{class:'btn sm',onclick:()=>rm(c)},'Supprimer'))));
}
async function ioTab(box,re){
  const file=h('input',{type:'file',accept:'application/json'});
  file.onchange=async()=>{try{
    const data=JSON.parse(await file.files[0].text());
    for(const s of data.series||[]){
      const sr=doc(collection(db,'series'));
      await setDoc(sr,{title:s.title,synopsis:s.synopsis||'',year:s.year||'',genres:s.genres||[],published:s.published!==false,poster:s.poster||'',banner:s.banner||'',seasons:(s.seasons||[]).map(x=>({n:x.n})),createdAt:Date.now()});
      const b=writeBatch(db);(s.seasons||[]).forEach(se=>(se.episodes||[]).forEach(e=>b.set(doc(collection(db,'episodes')),{serieId:sr.id,season:se.n,number:e.number,title:e.title||'Épisode '+e.number,source:e.source||'url',ref:e.ref})));await b.commit();
    }toast('Import terminé');re()}catch(e){toast('Import impossible : '+(e.code||e.message))}};
  const exp=async()=>{await catalog();const all=await Promise.all(S.series.map(async s=>({...s,id:undefined,seasons:(s.seasons||[]).map(se=>({n:se.n,episodes:[]}))})));
    for(let k=0;k<S.series.length;k++){(await getEps(S.series[k].id)).forEach(e=>all[k].seasons.find(x=>x.n===e.season)?.episodes.push({number:e.number,title:e.title,source:e.source,ref:e.ref}))}
    const a=h('a',{href:URL.createObjectURL(new Blob([JSON.stringify({series:all},null,1)],{type:'application/json'})),download:'talcoseries-sauvegarde.json'});a.click()};
  box.replaceChildren(h('div',{class:'card'},h('h3',{},'Importer un fichier JSON'),h('p',{class:'mu'},'Format : { "series": [ { "title", "seasons": [ { "n", "episodes": [ { "number", "title", "source", "ref" } ] } ] } ] }'),file),h('p'),h('button',{class:'btn',onclick:exp},'Exporter une sauvegarde'));
}
