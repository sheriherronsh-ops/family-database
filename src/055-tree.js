// The family tree: tree, family and fan views drawn from the records in memory.
// It lives in its own shadow root, so its styles and ids stay apart from the rest of the app.
const familyTree = (() => {
const host=document.querySelector('#tree'),root=host.attachShadow({mode:'open'});
root.innerHTML=`<style>${TREE_STYLES}</style>${TREE_PAGE}`;
const $=i=>root.getElementById(i),VW=()=>host.clientWidth,VH=()=>host.clientHeight;
let P=new Map(),ROOT=0,first='',own='';
const yr=s=>(/\d{4}/.exec(s||'')||[''])[0];
const life=p=>p.life??=(()=>{const b=yr(p.b),d=yr(p.d);return b||d||p.l===1?`${b||'?'}–${d||(p.l===1?'Living':'?')}`:'Dates not recorded'})();
const list=(p,k)=>(p[k]||[]).map(i=>P.get(i)).filter(Boolean);
const serious=p=>(p.f||[]).some(f=>!f.startsWith('Other birth'));
const sibs=id=>{const s=new Set();for(const x of list(P.get(id),'p'))for(const c of x.c||[])if(c!==id&&P.has(c))s.add(c);return[...s]};
const face=(p,l=4)=>p.a?`<span class="pic" style="background-image:url(&quot;${safeUrl(p.a)}&quot;);background-position:50% 20%"></span>`:`<span class="pic ${p.s||'n'} l${l}"></span>`;
const store={get(k){try{return localStorage.getItem('tree-'+k)}catch{return null}},set(k,v){try{localStorage.setItem('tree-'+k,v)}catch{}}};
const calm=matchMedia('(prefers-reduced-motion:reduce)');
const view=$('view'),world=$('world'),side=$('side'),svg=$('lines');
let focus=0,sel=null,mode='tree',gens=3,open=new Map(),z=1,tx=0,ty=0,box=null,moved=false,queued=0,growing=0;
let rootFrom,rootGen; // each ancestor of the home person -> the child they were reached through, and the generation

const place=()=>world.style.transform=`translate(${tx}px,${ty}px) scale(${z})`;
const later=()=>{queued||=requestAnimationFrame(()=>{queued=0;place()})};
let gt;const glide=()=>{world.classList.add('glide');clearTimeout(gt);gt=setTimeout(()=>world.classList.remove('glide'),600);place()};
const still=()=>world.classList.remove('glide');

// ---------- Layout: "a" runs across generations, "c" along one generation ----------
// Line colors: 0 and 1 are the father's parents, 2 and 3 the mother's.
function layout(){
 const vert=mode==='family',nodes=[],links=[],W=vert?160:240,H=vert?148:78,GA=vert?66:60,GC=vert?20:16;
 const A=(vert?H:W)+GA,S=(vert?W:H)+GC;let next=0;
 const up=(id,d,key,trail,line)=>{const p=P.get(id),ps=(p.p||[]).filter(i=>P.has(i)&&!trail.has(i));
  const show=ps.length>0&&(open.has(key)?open.get(key):d<gens);let c;const kids=[];
  if(show){const row=[...ps],s0=P.get(ps[0]).s;if(ps.length===1&&s0)s0==='f'?row.unshift('Father'):row.push('Mother');
   const t=new Set(trail).add(id);
   row.forEach((q,i)=>{const j=Math.min(i,1),l=d===0?(j?2:0):d===1?line+j:line;kids.push(typeof q==='string'?{c:next++,none:q,d:d+1,k:'n'+key+q,line:l}:up(q,d+1,key+'.'+q,t,l))});
   c=(kids[0].c+kids[kids.length-1].c)/2}else c=next++;
  const n={id,c,d,key,has:ps.length,show,line,k:''+id};nodes.push(n);
  for(const k of kids){if(k.none)nodes.push(k);k.from=n;links.push([n,k,!!p.x?.[k.id]])}return n};
 const me=up(focus,0,'r',new Set(),5),p=P.get(focus);
 const mk=(id,c,d,role)=>{const n={id,c,d,role,line:4,k:''+id};nodes.push(n);return n};
 const mates=list(p,'w').map((s,i)=>mk(s.id,me.c+1+i,0,'mate')),ch=list(p,'c');
 const sb=vert?sibs(focus).map((s,i)=>mk(s,me.c-1-i,0,'sib')):[];
 const mid=mates.length?me.c+.5:me.c,kn=ch.map((k,i)=>mk(k.id,mid+i-(ch.length-1)/2,-1,'kid'));
 const seen={};for(const n of nodes){n.x=vert?n.c*S:n.d*A;n.y=vert?-n.d*A:n.c*S;const u=seen[n.k]=(seen[n.k]||0)+1;if(u>1)n.k+='#'+u}
 const out=[];const add=(d,c='',k='')=>out.push({d,c,k});
 const bend=(x1,y1,x2,y2)=>{const r=14;if(vert){const m=(y1+y2)/2,s=Math.sign(x2-x1),q=Math.min(r,Math.abs(x2-x1)/2),v=Math.sign(y2-y1);return s?`M${x1} ${y1}V${m-v*q}Q${x1} ${m} ${x1+s*q} ${m}H${x2-s*q}Q${x2} ${m} ${x2} ${m+v*q}V${y2}`:`M${x1} ${y1}V${y2}`}
  const m=(x1+x2)/2,s=Math.sign(y2-y1),q=Math.min(r,Math.abs(y2-y1)/2),v=Math.sign(x2-x1);return s?`M${x1} ${y1}H${m-v*q}Q${m} ${y1} ${m} ${y1+s*q}V${y2-s*q}Q${m} ${y2} ${m+v*q} ${y2}H${x2}`:`M${x1} ${y1}H${x2}`};
 for(const [n,k,q] of links)add(vert?bend(n.x+W/2,n.y,k.x+W/2,k.y+H):bend(n.x+W,n.y+H/2,k.x,k.y+H/2),'l'+k.line+(q?' q':''),k.key||'');
 if(mates.length){const l=mates[mates.length-1];add(vert?`M${me.x+W} ${me.y+H/2}H${l.x}`:`M${me.x+W/2} ${me.y+H}V${l.y}`)}
 for(const k of kn){if(!vert){add(bend(me.x,me.y+H/2,k.x+W,k.y+H/2));continue}
  const x0=me.x+W/2+(mates.length?S/2:0),y0=me.y+(mates.length?H/2:H),x=k.x+W/2,m=k.y-GA/2,q=Math.sign(x-x0)*Math.min(14,Math.abs(x-x0)/2);
  add(q?`M${x0} ${y0}V${m-14}Q${x0} ${m} ${x0+q} ${m}H${x-q}Q${x} ${m} ${x} ${m+14}V${k.y}`:`M${x0} ${y0}V${k.y}`)}
 if(sb.length&&me.show)for(const s of sb)add(`M${s.x+W/2} ${s.y}V${me.y-GA/2+14}Q${s.x+W/2} ${me.y-GA/2} ${s.x+W/2+14} ${me.y-GA/2}H${me.x+W/2}`);
 return{nodes,lines:out,W,H,me,vert}}

// ---------- Drawing: keep every card that is still on screen, move it, and only make the new ones ----------
const live=new Map();
const CH={u0:'M3 10l5-5 5 5',u1:'M3 6l5 5 5-5',s0:'M6 3l5 5-5 5',s1:'M10 3L5 8l5 5'};
function draw(){
 if(mode==='fan'){for(const e of live.values())e.remove();live.clear();svg.replaceChildren();return fan()}
 $('fan')?.remove();
 const L=box=layout(),{W,H,vert}=L,want=new Set(),fresh=[],at=(x,y)=>`translate(${x}px,${y}px)`;
 world.className=(vert?'v':'')+(world.classList.contains('glide')?' glide':'');
 for(const n of L.nodes){want.add(n.k);let e=live.get(n.k);
  if(!e){e=document.createElement('button');live.set(n.k,e);
   if(n.none)e.dataset.add=n.from.id;else e.dataset.id=n.id;const f=n.from||L.me;e.style.transform=at(f===n?n.x:f.x,f===n?n.y:f.y);e.style.opacity=0;fresh.push(e);world.append(e)}
  const sig=n.none?'x'+n.line:[n.line,n.id===focus].join();
  if(e.sig!==sig){e.sig=sig;if(n.none)e.innerHTML=`${face({s:n.none==='Father'?'m':'f'},n.line)}<span>Add ${n.none.toLowerCase()}</span>`;
   else{const p=P.get(n.id);e.innerHTML=`${face(p,n.line)}<span><b>${esc(p.n)}</b><small>${esc(life(p))}</small></span>${serious(p)?'<i class="dot" title="Needs checking">!</i>':''}`}}
  e.className='card'+(n.none?' none':'')+(n.id===focus?' me':'')+(n.id===sel&&sel!=null?' sel':'');n.el=e;
  if(n.key&&n.has){const k='+'+n.k;want.add(k);let b=live.get(k);
   n.bx=vert?n.x+W/2-16:n.x+W-3+(n.show?0:7);n.by=vert?n.y-29-(n.show?0:7):n.y+H/2-16;
   if(!b){b=document.createElement('button');b.className='more';live.set(k,b);b.style.transform=at(n.bx,n.by);b.style.opacity=0;fresh.push(b);world.append(b)}
   b.dataset.key=n.key;b.dataset.show=n.show?1:'';b.ariaLabel=(n.show?'Hide':'Show')+' parents of '+P.get(n.id).n;
   const c=(vert?'u':'s')+(n.show?1:0);if(b.sig!==c){b.sig=c;b.innerHTML=`<svg viewBox="0 0 16 16"><path d="${CH[c]}"/></svg>`}n.be=b}}
 for(const [k,e] of live)if(!want.has(k)){e.remove();live.delete(k)}
 if(fresh.length)world.offsetWidth;
 for(const n of L.nodes){n.el.style.transform=at(n.x,n.y);n.el.style.opacity='';if(n.be){n.be.style.transform=at(n.bx,n.by);n.be.style.opacity=''}}
 svg.innerHTML=L.lines.map(l=>`<path class="${l.c}" data-k="${l.k}" d="${l.d}"/>`).join('');trail(sel)}

// Light up the line of descent between the starting person and this one.
function trail(id){if(mode==='fan'||!box)return;const n=id!=null&&box.nodes.find(n=>n.id===id&&n.key&&n.d>0);svg.classList.toggle('trail',!!n);
 for(const p of svg.children){const k=p.dataset.k;p.classList.toggle('hot',!!n&&!!k&&(n.key===k||n.key.startsWith(k+'.')))}}

// ---------- Fan chart ----------
const R=[0,96,196,296,398,538,684,830,976],A0=-205,SW=230;
const pair=(id,seen)=>{const p=P.get(id),ps=(p.p||[]).filter(i=>P.has(i)&&!seen.has(i)&&p.x?.[i]!=='stepparent');if(!ps.length)return[];if(ps.length===1)return P.get(ps[0]).s==='f'?[,ps[0]]:[ps[0]];return ps.slice(0,2)};
const xy=(r,a)=>{const t=a*Math.PI/180;return[(r*Math.cos(t)).toFixed(1),(r*Math.sin(t)).toFixed(1)]};
function shorten(s,px,fs=15){const max=Math.floor(px/(fs*.56));if(s.length<=max)return s;
 const x=/ (Jr\.?|Sr\.?|I+)$/.exec(s)?.[0]||'',w=(x?s.slice(0,-x.length):s).split(' '),len=()=>w.join(' ').length;
 for(let i=w.length-2;i>0&&len()+x.length>max;i--)w[i]=w[i][0]+'.';let o=w.join(' ')+x;
 if(o.length>max)o=w.join(' ');if(o.length>max&&w.length>2)o=w[0]+' '+w[w.length-1];if(o.length>max)o=w[0][0]+'. '+w[w.length-1];
 return o.length>max?o.slice(0,Math.max(1,max-1))+'…':o}
function fan(){
 const G=Math.min(gens,7),out=[],defs=[];let row=[[focus,5,new Set()]],known=[];
 for(let g=1;g<=G;g++){const nx=[];for(const it of row){const ps=it?pair(it[0],it[2]):[],s=it&&new Set(it[2]).add(it[0]);for(const j of[0,1])nx.push(ps[j]!=null?[ps[j],g===1?j*2:g===2?it[1]+j:it[1],s]:null)}
  row=nx;const n=2**g,w=SW/n,r0=R[g],r1=R[g+1];known.push(row.filter(Boolean).length);
  row.forEach((it,i)=>{const a=A0+i*w,b=a+w,[x1,y1]=xy(r0,a),[x2,y2]=xy(r1,a),[x3,y3]=xy(r1,b),[x4,y4]=xy(r0,b),d=`M${x1} ${y1}L${x2} ${y2}A${r1} ${r1} 0 0 1 ${x3} ${y3}L${x4} ${y4}A${r0} ${r0} 0 0 0 ${x1} ${y1}Z`;
   if(!it){out.push(`<path class="e" d="${d}"/>`);return}
   const p=P.get(it[0]),op=1-(g-1)*.055;
   out.push(`<path class="s l${it[1]}${p.id===sel?' sel':''}" tabindex="0" role="button" aria-label="${esc(p.n)}, ${esc(life(p))}" data-id="${p.id}" d="${d}" fill-opacity="${op}"/>`);
   const m=(a+b)/2,mr=(r0+r1)/2;
   if(g<4){const arc=w*Math.PI/180;[[9,p.n,''],[-13,life(p),'y']].forEach(([o,t,c],q)=>{const r=mr+o,id=`t${g}-${i}-${q}`,[ax,ay]=xy(r,a),[bx,by]=xy(r,b);defs.push(`<path id="${id}" d="M${ax} ${ay}A${r} ${r} 0 0 1 ${bx} ${by}"/>`);out.push(`<text class="${c}"><textPath href="#${id}" startOffset="50%">${esc(shorten(t,arc*r-16,c?13:15))}</textPath></text>`)})}
   else{const left=Math.cos(m*Math.PI/180)<0,[x,y]=xy(mr,m),t=`translate(${x} ${y}) rotate(${left?m+180:m})`;const two=w*Math.PI/180*r0>40;
    out.push(`<text transform="${t}" y="${two?-2:5}">${esc(shorten(p.n,r1-r0-14))}</text>`+(two?`<text class="y" transform="${t}" y="16">${esc(life(p))}</text>`:''))}})}
 const p=P.get(focus),w=p.n.split(' ');
 const mid=w.length>2?[w.slice(0,-1).join(' '),w[w.length-1]]:w;
 out.push(`<circle class="s l5" tabindex="0" role="button" aria-label="${esc(p.n)}" data-id="${focus}" r="${R[1]-2}"/>`+mid.map((t,i)=>`<text class="c" y="${i*20-(mid.length>1?10:0)}" style="font-size:17px">${esc(shorten(t,170,17))}</text>`).join('')+`<text class="c y" y="34">${esc(life(p))}</text>`);
 let e=$('fan');if(!e){e=document.createElementNS('http://www.w3.org/2000/svg','svg');e.id='fan';e.setAttribute('width',1);e.setAttribute('height',1);world.append(e)}
 e.innerHTML=`<defs>${defs.join('')}</defs>${out.join('')}`;
 const r=R[G+1];box={fan:true,l:-r,t:-r,r,b:Math.max(R[1],r*Math.sin(25*Math.PI/180)),nodes:[],W:0,H:0}}

// ---------- Camera ----------
const pad=()=>({t:root.querySelector('header').offsetHeight+14+(growing?84:0),b:88});
const room=()=>{const g=pad(),sh=!side.hidden,big=VW()>600;return{w:VW()-(sh&&big&&(VW()>820||!box.fan)?400:0),h:VH()-g.t-(sh&&!big?VH()*.72:g.b),t:g.t}};
function ext(){if(box.fan)return box;let l=1/0,t=1/0,r=-1/0,b=-1/0;for(const n of box.nodes){l=Math.min(l,n.x);t=Math.min(t,n.y);r=Math.max(r,n.x);b=Math.max(b,n.y)}return{l,t:t-(box.vert?36:8),r:r+box.W+36,b:b+box.H}}
function fit(min=.04,move=true){const e=ext(),r=room(),m=VW()<600?12:28;z=Math.max(min,Math.min(1.05,(r.w-m*2)/(e.r-e.l),r.h/(e.b-e.t)));
 const w=(e.r-e.l)*z,h=(e.b-e.t)*z,me=box.me;
 if(box.fan||w<=r.w-m)tx=(r.w-w)/2-e.l*z;else tx=box.vert?r.w/2-(me.x+box.W/2)*z:m-me.x*z;
 if(box.fan||h<=r.h+2)ty=r.t+(r.h-h)/2-e.t*z;else ty=box.vert?r.t+r.h*.72-(me.y+box.H/2)*z:r.t+r.h/2-(me.y+box.H/2)*z;
 move?glide():place()}
const start=m=>fit(mode==='fan'?.04:VW()<600?.8:mode==='family'?.55:.74,m);
function centre(id,min=.85){const n=box.nodes.find(n=>n.id===id);if(!n)return;const r=room();z=Math.max(z,min);tx=r.w/2-(n.x+box.W/2)*z;ty=r.t+r.h/2-(n.y+box.H/2)*z;glide()}
function zoom(f,x=VW()/2,y=VH()/2){const k=Math.max(.04,Math.min(2.5,z*f));tx=x-(x-tx)*k/z;ty=y-(y-ty)*k/z;z=k}

// ---------- Profile ----------
const row=(p,extra,go='go')=>`<button class="row" data-${go}="${p.id}">${face(p,lineOf(p.id))}<span><b>${esc(p.n)}</b><small>${esc(extra?life(p)+', '+extra:life(p))}</small></span></button>`;
const group=(t,a,f)=>a.length?`<section class="box"><h3>${t}</h3>${a.map(x=>row(x,f?.(x))).join('')}</section>`:'';
const X='<button class="x" data-x aria-label="Close"><svg viewBox="0 0 12 12"><path d="M1.500 1.500l9 9M10.500 1.500l-9 9"/></svg></button>';
function pathTo(id){if(!rootFrom.has(id))return null;const out=[];for(let i=id;i!=null;i=rootFrom.get(i))out.unshift(i);return out}
function lineOf(id){const w=pathTo(id);if(!w)return 4;if(w.length<2)return 5;const j=(P.get(w[0]).p.indexOf(w[1])?1:0)*2;return w.length<3?j:j+(P.get(w[1]).s!==''&&P.get(w[2]).s==='f'?1:0)}
const HIST=[[1607,'Jamestown was founded'],[1620,'the Mayflower landed'],[1776,'the Declaration of Independence was signed'],[1861,'the Civil War began'],[1903,'the Wright brothers first flew'],[1917,'the US entered World War I'],[1929,'the stock market crashed'],[1941,'Pearl Harbor was attacked'],[1969,'people first walked on the Moon']];
const lived=p=>{const b=+yr(p.b),d=+yr(p.d)||(p.l===1?new Date().getFullYear():0);return b&&d?HIST.filter(([y])=>y>=b&&y<d&&d-b<105).map(([y,t])=>[y,t,y-b]):[]};
const panel=(h,c='')=>{const was=side.hidden;side.className='glass '+c;side.innerHTML=X+h;side.hidden=false;side.scrollTop=0;if(was&&box?.fan)fit()};
function mark(){for(const e of live.values())if(e.dataset.id)e.classList.toggle('sel',+e.dataset.id===sel);$('fan')?.querySelectorAll('.s').forEach(e=>e.classList.toggle('sel',+e.dataset.id===sel));trail(sel)}
function show(id){
 sel=id;const p=P.get(id),ev=[],fact=(k,d,w)=>(d||w)&&ev.push(`<dt>${k}</dt><dd>${esc(d||w)}${d&&w?`<small>${esc(w)}</small>`:''}</dd>`);
 fact('Born',p.b,p.bp);
 for(const [s,d,w] of p.m||[])ev.push(`<dt>Married</dt><dd>${esc(d||'Date not recorded')}<small>${esc(P.get(s)?.n||'')}${w?', '+esc(w):''}</small></dd>`);
 for(const [y,w,h] of p.z||[])ev.push(`<dt>${esc(y)} census</dt><dd>${esc(w||'Place not recorded')}${h?`<small>Listed as: ${esc(h)}</small>`:''}</dd>`);
 fact('Died',p.d,p.dp);fact('Buried','',p.bu);fact('Work',p.v);fact('Also known as',p.k);
 const own=new Set(p.p||[]),line=pathTo(id),h=lived(p),long=(p.t||'').length>420;
 panel(`<div class="head">${face(p,lineOf(id))}<h2>${esc(p.n)}</h2><p>${esc(life(p))}</p><p>${esc(p.r)}</p><div class="acts">${id!==focus?`<button class="pill main" data-focus="${id}">Start tree here</button>`:''}${line&&id!==ROOT?`<button class="pill" data-line="${id}">Show line from ${esc(first)}</button>`:''}${me.role==='viewer'?'':`<button class="pill" data-edit="${id}">Edit</button>`}<a class="pill" href="#/person/${id}">Full page</a></div></div>
 <div class="in">${p.f?`<section class="box flag"><h3>Needs checking</h3>${p.f.map(f=>`<p>${esc(f)}</p>`).join('')}</section>`:''}
 ${p.g?`<section class="box"><h3>Photos</h3><div class="strip">${p.g.map(([f,c,t],i)=>`<button data-photo="${i}" aria-label="Open ${esc(c)}"><img loading="lazy" src="${safeUrl(t)}" alt="${esc(c)}"></button>`).join('')}</div></section>`:''}
 <section class="box"><h3>Life events</h3>${ev.length?`<dl>${ev.join('')}</dl>`:'<p style="margin:0">No dates or places recorded yet.</p>'}</section>
 ${h.length?`<section class="box"><h3>History in their lifetime</h3><dl>${h.map(([y,t,a])=>`<dt>${y}</dt><dd>${a?'About '+a+' years old':'The year of birth'} when ${t}</dd>`).join('')}</dl></section>`:''}
 ${p.t?`<section class="box"><h3>Story</h3><p class="notes${long?' fold':''}">${esc(p.t)}</p>${long?'<button class="pill" data-unfold style="margin-top:10px">Read all</button>':''}</section>`:''}
 ${group('Parents',list(p,'p'),x=>({step:'may be a step-parent',unproven:'not proven',stepparent:'step-parent'})[p.x?.[x.id]])}${group((p.w||[]).length>1?'Spouses':'Spouse',list(p,'w'))}${group('Children',list(p,'c'))}
 ${group('Brothers and sisters',sibs(id).map(i=>P.get(i)),x=>own.size>1&&(x.p||[]).filter(i=>own.has(i)).length<2?'one shared parent recorded':'')}</div>`);mark()}
function close(){const was=side.hidden;sel=null;side.hidden=true;mark();if(!was&&box?.fan)fit()}

// ---------- Family facts ----------
const MO='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
const day=s=>{const m=/^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})$/.exec(s||'');return m&&MO.includes(m[2])?{d:+m[1],m:MO.indexOf(m[2]),y:+m[3]}:null};
const bars=a=>{const t=Math.max(...a.map(x=>x[2]||x[1]));return a.map(([n,v,of])=>`<div class="bar"><span>${esc(n)}</span><span>${v}${of?' of '+of:''}</span><i style="--w:${v/(of||t)*100}%"></i></div>`).join('')};
function facts(){
 sel=null;const anc=[...rootFrom.keys()].filter(i=>i!==ROOT).map(i=>P.get(i)),near=p=>rootFrom.has(p.id)||p.r.startsWith(own+' ')&&/^(husband|wife|spouse|son|daughter|child|brother|sister|sibling|uncle|aunt|aunt or uncle|nephew|niece|niece or nephew|1st cousin)$/.test(p.r.slice(own.length+1));
 const now=new Date(),t0=new Date(now.getFullYear(),now.getMonth(),now.getDate()),soon=[];
 const add=(p,s,txt)=>{const x=day(s);if(!x)return;let n=new Date(t0.getFullYear(),x.m,x.d);if(n<t0)n=new Date(t0.getFullYear()+1,x.m,x.d);soon.push([Math.round((n-t0)/864e5),p,txt(n.getFullYear()-x.y),`${MO[x.m]} ${x.d}`])};
 for(const p of P.values())if(near(p)||p.id===ROOT){add(p,p.b,n=>p.l===1?`turns ${n}`:`born ${n} years ago`);for(const [s,d] of p.m||[])if(P.has(s)&&(p.id<s||!near(P.get(s))))add(p,d,n=>`married ${P.get(s).n} ${n} years ago`)}
 soon.sort((a,b)=>a[0]-b[0]);
 const ages=anc.filter(p=>!serious(p)).map(p=>{const b=day(p.b),d=day(p.d);return b&&d&&[p,d.y-b.y-(d.m<b.m||d.m===b.m&&d.d<b.d?1:0)]}).filter(Boolean).sort((a,b)=>b[1]-a[1]);
 const big=[...anc].sort((a,b)=>(b.c||[]).length-(a.c||[]).length),old=anc.filter(p=>yr(p.b)).sort((a,b)=>yr(a.b)-yr(b.b))[0];
 const where={};for(const p of anc){const w=(p.bp||'').split(',').pop().trim();if(w)where[w]=(where[w]||0)+1}
 const names=['Parents','Grandparents','Great-grandparents','2nd great-grandparents','3rd great-grandparents','4th great-grandparents'],comp=[];
 let rw=[[ROOT,new Set()]];for(let g=1;g<7;g++){rw=rw.flatMap(([i,s])=>pair(i,s).filter(x=>x!=null).map(x=>[x,new Set(s).add(i)]));comp.push([names[g-1],rw.length,2**g])}
 panel(`<div class="head"><h2>Family facts</h2><p>${anc.length} recorded ancestors of ${esc(first)}, and ${P.size.toLocaleString()} people in all.</p></div><div class="in">
 <section class="box"><h3>Coming up</h3>${soon.slice(0,6).map(([n,p,t,d])=>row(p,'').replace(/<small>.*?<\/small>/,`<small>${n===0?'Today':n===1?'Tomorrow':d}, ${esc(t)}</small>`)).join('')}</section>
 <section class="box"><h3>Record holders</h3>${ages.slice(0,1).map(([p,a])=>row(p,`lived to ${a}`)).join('')}${big[0]?.c?row(big[0],big[0].c.length+' children recorded'):''}${old?row(old,'earliest recorded birth'):''}</section>
 <section class="box"><h3>How complete each generation is</h3>${bars(comp)}<button class="pill" data-stops style="margin-top:16px">See where lines stop</button></section>
 ${Object.keys(where).length?`<section class="box"><h3>Where ancestors were born</h3>${bars(Object.entries(where).sort((a,b)=>b[1]-a[1]).slice(0,8))}</section>`:''}</div>`,'facts');mark()}
function stops(){const by={};for(const [i,g] of rootGen){const p=P.get(i),n=(p.p||[]).filter(x=>p.x?.[x]!=='stepparent').length;if(n<2)(by[g]??=[]).push([p,n])}
 panel(`<div class="head"><h2>Where lines stop</h2><p>Ancestors with one or both parents missing, nearest to ${esc(first)} first. Choose one to see it in the tree.</p></div><div class="in">${Object.keys(by).map(g=>`<section class="box"><h3>${g} generations back</h3>${by[g].map(([p,n])=>row(p,n?(P.get(p.p[0]).s==='f'?'father missing':'mother missing'):'both parents missing','line')).join('')}</section>`).join('')}</div>`,'facts')}

// ---------- Moving around ----------
function go(id,keep){focus=id;open.clear();draw();start();title();if(!keep){const h='#/tree/'+id;if(location.hash!==h){history.pushState(null,'',h);lastRoute=h}}}
function setMode(m,quiet){mode=m;store.set('mode',m);root.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.mode===m));if(!quiet){draw();start();mark()}}
function line(id){const w=pathTo(id);if(mode==='fan')setMode('tree',true);if(focus!==ROOT)go(ROOT);let key='r';for(let i=0;i<w.length-1;i++){open.set(key,true);key+='.'+w[i+1]}show(id);draw();centre(id)}
const pick=id=>{if(pathTo(id))line(id);else{if(mode==='fan')setMode('tree',true);go(id);show(id);centre(id)}};
let tt;const toast=s=>{const t=$('toast');t.textContent=s;t.classList.remove('off');clearTimeout(tt);tt=setTimeout(()=>t.classList.add('off'),2800)};
const stopGrow=()=>{if(!growing)return;growing=0;$('era').classList.add('off');$('grow').lastElementChild.textContent='Grow'};
async function grow(){if(growing)return stopGrow();close();const run=growing=Date.now(),last=mode==='fan'?7:6,keep=gens;$('grow').lastElementChild.textContent='Stop';open.clear();
 if(focus!==ROOT)go(ROOT);
 for(let g=0;g<=last&&growing===run;g++){gens=g;draw();fit(mode==='fan'?.04:.05);
  const row=[...rootGen].filter(x=>x[1]===g).map(x=>+yr(P.get(x[0]).b)).filter(Boolean).sort((a,b)=>a-b),m=row[row.length>>1];
  $('era').innerHTML=`${m?(g?'Around '+m:m):''}<small>${g?['','Parents','Grandparents','Great-grandparents'][g]||`${g-2}${g===4?'nd':g===5?'rd':'th'} great-grandparents`:esc(first)}</small>`;$('era').classList.remove('off');await wait(g?1700:1100)}
 if(growing===run){stopGrow();fit(mode==='fan'?.04:.05);$('gen').value=gens}else if(gens<2){gens=keep;draw();start()}else $('gen').value=gens}

// ---------- Photos ----------
const D=$('pic'),reel=$('reel');let pi=0;
function photos(p,i){reel.innerHTML=p.g.map(([f,c,,who])=>`<figure><img src="${safeUrl(f)}" alt="${esc(c)}"><figcaption>${esc(c)}${who.length>1?`<br>${esc(who.join(', '))} (not in photo order)`:''}</figcaption></figure>`).join('');$('pp').hidden=$('pn').hidden=p.g.length<2;D.showModal();pi=i;reel.scrollTo({left:i*reel.clientWidth,behavior:'instant'})}
const turn=n=>{pi=Math.max(0,Math.min(reel.children.length-1,Math.round(reel.scrollLeft/reel.clientWidth)+n));reel.scrollTo({left:pi*reel.clientWidth,behavior:calm.matches?'instant':'smooth'})};
$('pp').onclick=()=>turn(-1);$('pn').onclick=()=>turn(1);$('px').onclick=()=>D.close();D.addEventListener('keydown',e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();turn(e.key==='ArrowLeft'?-1:1)}});

// ---------- Save as a picture (always drawn light, for paper) ----------
const LC=['#2f6fb3','#1f8576','#7d55b0','#b8436c','#77777d','#1d1d1f'],FF='Inter,Segoe UI,Arial,sans-serif';
async function picture(){
 const e=ext(),m=50,w=e.r-e.l+m*2,h=e.b-e.t+m*2+70,ios=/iP(hone|ad|od)|Mac.*Mobile/.test(navigator.userAgent)||navigator.maxTouchPoints>1&&/Mac/.test(navigator.userAgent);
 const s=Math.min(2.5,16000/Math.max(w,h),Math.sqrt((ios?16e6:9e7)/(w*h))),c=document.createElement('canvas');c.width=w*s;c.height=h*s;const g=c.getContext('2d');
 g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.scale(s,s);g.fillStyle='#1d1d1f';g.font=`700 34px ${FF}`;g.fillText(P.get(focus).n+' family tree',m,m+24);g.translate(m-e.l,m+70-e.t);
 const load=u=>new Promise(r=>{const i=new Image;i.onload=()=>r(i);i.onerror=()=>r(null);if(/^https/.test(u))i.crossOrigin='anonymous';i.src=u});
 if(box.fan){const v=`<svg xmlns="http://www.w3.org/2000/svg" width="${(e.r-e.l)*s}" height="${(e.b-e.t)*s}" viewBox="${e.l} ${e.t} ${e.r-e.l} ${e.b-e.t}"><style>${LC.map((x,i)=>`.l${i}{fill:${x}}`).join('')}.s,.e{stroke:#fff;stroke-width:3}.e{fill:#ececf0}text{fill:#fff;font:600 15px ${FF};text-anchor:middle}text.y{font-weight:400;font-size:13px}</style>${$('fan').innerHTML}</svg>`;
  const i=await load('data:image/svg+xml;charset=utf-8,'+encodeURIComponent(v));if(!i)throw 0;g.drawImage(i,e.l,e.t,e.r-e.l,e.b-e.t)}
 else{const {W,H,vert}=box;g.lineWidth=2;
  for(const l of box.lines){const x=/l(\d)/.exec(l.c);g.strokeStyle=x?LC[x[1]]:'#c3c3ca';g.setLineDash(/ q/.test(l.c)?[4,6]:[]);g.stroke(new Path2D(l.d))}g.setLineDash([]);
  const pics=new Map(await Promise.all(box.nodes.filter(n=>n.id&&P.get(n.id).a).map(async n=>[n.id,await load(P.get(n.id).a)])));
  for(const n of box.nodes){const p=n.none?{n:n.none+' not known'}:P.get(n.id),me=n.id===focus;g.beginPath();g.roundRect(n.x,n.y,W,H,18);g.fillStyle=me?'#1d1d1f':'#fff';g.fill();g.strokeStyle='#d2d2d7';g.lineWidth=1.500;g.stroke();
   const cx=vert?n.x+W/2:n.x+36,cy=vert?n.y+39:n.y+H/2,i=pics.get(n.id);g.save();g.beginPath();g.arc(cx,cy,25,0,7);g.clip();g.fillStyle=LC[n.line];g.fillRect(cx-25,cy-25,50,50);
   if(i){const q=Math.min(i.naturalWidth,i.naturalHeight);g.drawImage(i,(i.naturalWidth-q)/2,(i.naturalHeight-q)*.2,q,q,cx-25,cy-25,50,50)}else{g.fillStyle='#ffffffe6';g.beginPath();g.arc(cx,cy-5,8,0,7);g.fill();g.beginPath();g.ellipse(cx,cy+25,16,17,0,0,7);g.fill()}g.restore();
   g.fillStyle=me?'#fff':'#1d1d1f';g.font=`600 15.5px ${FF}`;g.textAlign=vert?'center':'left';const mx=vert?W-18:W-88,ls=[''];
   for(const t of p.n.split(' ')){const k=ls.length-1,j=(ls[k]+' '+t).trim();if(ls[k]&&g.measureText(j).width>mx&&ls.length<2)ls.push(t);else ls[k]=j}
   const x=vert?cx:n.x+73,all=n.none?ls.length:ls.length+1;let y=vert?n.y+86:n.y+H/2-(all-1)*9.500+5;
   for(const t of ls){g.fillText(t,x,y,mx);y+=19}if(!n.none){g.font=`400 13.5px ${FF}`;g.fillStyle=me?'#d0d0d4':'#65656b';g.fillText(life(p),x,y,mx)}}}
 return new Promise((r,j)=>c.toBlob(b=>b?r(b):j(0),'image/png'))}
$('save').onclick=async()=>{const b=$('save');if(b.disabled)return;b.disabled=true;toast('Preparing your picture…');const name=`${P.get(focus).n} family tree.png`;
 try{const f=await picture(),file=new File([f],name,{type:'image/png'});
  if(matchMedia('(pointer:coarse)').matches&&navigator.canShare?.({files:[file]}))await navigator.share({files:[file]});
  else{const a=document.createElement('a');a.href=URL.createObjectURL(f);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000)}toast('Picture ready')}
 catch(e){if(e?.name!=='AbortError')toast('The picture could not be made. Try fewer generations.')}b.disabled=false};

// ---------- Keyboard ----------
root.addEventListener('pointerdown',e=>{if(growing&&!e.target.closest('#grow'))stopGrow()});
document.addEventListener('keydown',e=>{const t=e.composedPath()[0];if(host.hidden||D.open||dlg.open||/^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)||e.ctrlKey||e.metaKey||e.altKey)return;
 if(e.key==='Escape'){stopGrow();close()}else if(e.key==='/'){e.preventDefault();document.querySelector('#q').focus()}
 else if(/^Arrow/.test(e.key)&&sel!=null&&!box.fan&&!t.closest('aside')){const c=box.nodes.find(n=>n.id===sel);if(!c)return;e.preventDefault();const [dx,dy]={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];let b,bs=1/0;
  for(const n of box.nodes){if(!n.id||n===c)continue;const x=n.x-c.x,y=n.y-c.y,f=x*dx+y*dy,s=Math.abs(x*dy)+Math.abs(y*dx);if(f>20&&f+s*2<bs){bs=f+s*2;b=n}}if(b){show(b.id);centre(b.id,.5);b.el.focus({preventScroll:true})}}});

// ---------- Pan, wheel and pinch ----------
const pts=new Map();let last=null;
const Y=e=>e.clientY-host.getBoundingClientRect().top;
view.addEventListener('pointerdown',e=>{still();pts.set(e.pointerId,[e.clientX,Y(e)]);moved=false;last=null});
addEventListener('pointermove',e=>{const o=pts.get(e.pointerId);if(!o)return;
 if(pts.size===1){const dx=e.clientX-o[0],dy=Y(e)-o[1];if(!moved&&Math.hypot(dx,dy)<6)return;moved=true;view.classList.add('drag');tx+=dx;ty+=dy;later()}
 o[0]=e.clientX;o[1]=Y(e);
 if(pts.size===2){moved=true;const [a,b]=[...pts.values()],n={d:Math.hypot(a[0]-b[0],a[1]-b[1])||1,x:(a[0]+b[0])/2,y:(a[1]+b[1])/2};if(last){tx+=n.x-last.x;ty+=n.y-last.y;zoom(n.d/last.d,n.x,n.y);later()}last=n}});
const lift=e=>{pts.delete(e.pointerId);last=null;view.classList.remove('drag')};addEventListener('pointerup',lift);addEventListener('pointercancel',lift);
view.addEventListener('wheel',e=>{e.preventDefault();still();stopGrow();zoom(Math.exp(-e.deltaY*(e.deltaMode?18:1)*(e.ctrlKey?.01:.0015)),e.clientX,Y(e));later()},{passive:false});
view.addEventListener('click',e=>{if(moved){moved=false;return}const m=e.target.closest('.more'),c=e.target.closest('[data-id]'),add=e.target.closest('[data-add]');
 if(add)addRelative(person(add.dataset.add),'Parents');else if(m){const k=m.dataset.key,o=box.nodes.find(n=>n.key===k),x=o.x,y=o.y;open.set(k,!m.dataset.show);draw();const n=box.nodes.find(n=>n.key===k);tx+=(x-n.x)*z;ty+=(y-n.y)*z;glide()}
 else if(c)show(+c.dataset.id);else if(!side.hidden)close()});
view.addEventListener('keydown',e=>{if((e.key==='Enter'||e.key===' ')&&e.target.matches('#fan .s')){e.preventDefault();show(+e.target.dataset.id)}});
view.addEventListener('pointerover',e=>{if(e.pointerType==='mouse'&&!pts.size){const c=e.target.closest('.card[data-id]');trail(c?+c.dataset.id:sel)}});
view.addEventListener('focusin',e=>{view.scrollTop=view.scrollLeft=0;const c=e.target.closest('.card');if(c?.matches(':focus-visible')&&!pts.size&&+c.dataset.id!==sel)centre(+c.dataset.id,.5)});
side.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;const d=b.dataset;
 if(d.edit)return editPerson(person(d.edit));
 if('x'in d)close();else if('stops'in d)stops();else if('unfold'in d){b.previousElementSibling.classList.remove('fold');b.remove()}else if(d.photo)photos(P.get(sel),+d.photo);
 else if(d.focus){go(+d.focus);VW()<=600?close():show(+d.focus);start()}else if(d.line)line(+d.line);else if(d.go){const id=+d.go;show(id);if(box.nodes.some(n=>n.id===id))centre(id)}});

$('zi').onclick=()=>{zoom(1.35);glide()};$('zo').onclick=()=>{zoom(1/1.35);glide()};$('zf').onclick=()=>fit();
$('home').onclick=()=>{stopGrow();close();go(ROOT)};$('grow').onclick=grow;$('facts').onclick=facts;
let bag=[];$('lucky').onclick=()=>{if(!bag.length)bag=[...P.values()].filter(p=>p.id!==ROOT&&((p.t||'').length>90||p.g)&&(rootFrom.has(p.id)||p.g)).sort(()=>Math.random()-.5);if(bag.length)line2(bag.pop().id)};
const line2=id=>{if(rootFrom.has(id))line(id);else{if(mode==='fan')setMode('tree',true);go(id);show(id);start()}};
root.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>{stopGrow();setMode(b.dataset.mode)});
$('gen').onchange=e=>{gens=+e.target.value;store.set('gens',gens);open.clear();draw();start()};
const title=()=>{$('who').textContent=P.get(focus)?.n||'';view.ariaLabel=`Family tree of ${P.get(focus)?.n||''}`};
let rz;addEventListener('resize',()=>{clearTimeout(rz);rz=setTimeout(()=>{if(box&&!host.hidden)start()},160)});

let seen=null;
// Reads the records again after they change. The place on screen is kept unless the home person changed.
function load(){
 if(seen===db.version)return false;seen=db.version;
 const home=person(db.homeId)||[...db.people.values()][0],moved=ROOT!==home.id;
 P=treeRecords();ROOT=home.id;first=(home['First Name']||'').split(' ')[0]||'the home person';own=possessive(first);bag=[];
 rootFrom=new Map([[ROOT,null]]);rootGen=new Map([[ROOT,0]]);
 for(const [i] of rootFrom)for(const p of P.get(i).p||[])if(!rootFrom.has(p)){rootFrom.set(p,i);rootGen.set(p,rootGen.get(i)+1)}
 if(moved){open.clear();focus=ROOT;sel=null}
 return true}
let ready=false;
return{
 open(id){const was=host.hidden,changed=load();host.hidden=false;
  if(!ready){ready=true;const g=store.get('gens'),m=store.get('mode');if([...$('gen').options].some(o=>o.value===g)){$('gen').value=g;gens=+g}if(['family','fan'].includes(m))setMode(m,true)}
  const want=P.has(+id)?+id:was&&P.has(focus)&&!id?focus:P.has(focus)&&!was?focus:ROOT;
  if(sel!=null&&!P.has(sel))close();
  if(want!==focus||was||!box){if(want!==focus)close();go(want,true);still();place()}
  else if(changed){for(const e of live.values())e.sig='';draw();title()}
  if(changed&&sel!=null&&!side.hidden)show(sel)},
 hide(){if(host.hidden)return;stopGrow();host.hidden=true},
 name:()=>P.get(focus)?.n,
 find(id){pick(id)},
}})();
