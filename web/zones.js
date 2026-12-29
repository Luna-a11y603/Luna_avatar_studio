// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
import {AvatarMeshRenderer} from './mesh_renderer.js';
import {labels,readZones,partAt,inside,zonesKey} from './reactions.js';
import {loadProfile,applyProfile} from './tuning.js';
const $=id=>document.getElementById(id),NS='http://www.w3.org/2000/svg';
// The first avatar in the list when the address names none.
let id=new URLSearchParams(location.search).get('model'),query='';
const colors=['#ff8fb8','#9fe3c0','#ffb38a','#f5d06f','#7fd4e8','#b7a6e8','#ff7a7a','#a8c8f5','#e6a8f5','#c8e07a'];
const r=new AvatarMeshRenderer($('live')),svg=$('shapes'),history=[];
const note=s=>$('status').textContent=s,name=p=>labels[p]??p;
let size,zones=[],first=[],saved='',at=[0,0],colorOf={},drag=null,sliding=false;
const copy=()=>structuredClone(zones),zone=()=>zones[at[0]],shape=()=>zone()?.shapes[at[1]];
const limit=(v,a,b)=>Math.min(b,Math.max(a,v));
const dirty=()=>JSON.stringify(zones)!==saved;

function remember(){history.push(copy());if(history.length>40) history.shift();}
function change(fn){remember();fn();draw();}
function fit(s){
  const [w,h]=size;
  return [limit(s[0],-.2*w,1.2*w),limit(s[1],-.2*h,1.2*h),limit(s[2],.01*w,.6*w),limit(s[3],.01*h,.6*h)].map(Math.round);
}
function make(tag,attrs,text){
  const el=document.createElementNS(NS,tag);
  for(const [k,v] of Object.entries(attrs)) el.setAttribute(k,v);
  if(text) el.textContent=text;
  svg.append(el);return el;
}
const unit=()=>size[0]/$('stage').clientWidth;
function draw(){
  at[0]=limit(at[0],0,Math.max(0,zones.length-1));at[1]=limit(at[1],0,Math.max(0,(zone()?.shapes.length??1)-1));
  const u=unit(),now=shape();
  svg.replaceChildren();
  zones.forEach((z,i)=>{
    colorOf[z.part]??=colors[Object.keys(colorOf).length%colors.length];
    z.shapes.forEach(([cx,cy,rx,ry],j)=>make('ellipse',{cx,cy,rx,ry,fill:colorOf[z.part],stroke:colorOf[z.part],class:i===at[0]&&j===at[1]?'on':''}));
  });
  for(const z of zones) for(const [x,y] of z.shapes) make('text',{x,y,'font-size':13*u,'stroke-width':3*u},name(z.part));
  if(now) for(const [x,y] of handles(now)) make('circle',{cx:x,cy:y,r:10*u,fill:colorOf[zone().part]});
  $('parts').replaceChildren(...zones.map((z,i)=>{
    const b=document.createElement('button'),dot=document.createElement('i');
    dot.style.background=colorOf[z.part];b.append(dot,name(z.part)+(z.shapes.length===1?'':`（${z.shapes.length}）`));
    b.setAttribute('aria-pressed',i===at[0]);
    b.onclick=()=>{at=[i,i===at[0]&&z.shapes.length?(at[1]+1)%z.shapes.length:0];draw();};
    return b;
  }));
  $('picked').textContent=zone()?`${name(zone().part)}の範囲${zone().shapes.length>1?` ${at[1]+1}/${zone().shapes.length}`:''}`:'範囲';
  [...$('sliders').querySelectorAll('input')].forEach((el,i)=>{
    el.disabled=!now;
    if(now){el.value=now[i];el.previousElementSibling.value=Math.round(now[i]/size[i%2]*100)+' %';}
  });
  $('new-part').replaceChildren(...Object.keys(labels).filter(p=>p!=='any'&&!zones.some(z=>z.part===p)).map(p=>new Option(labels[p],p)));
  $('add-part').disabled=!$('new-part').options.length;
  $('add-shape').disabled=!zone()||zone().shapes.length>=12;$('remove-shape').disabled=!now;
  $('up').disabled=at[0]===0;$('down').disabled=at[0]>=zones.length-1;
  $('undo').disabled=!history.length;$('save').disabled=!dirty();
}
const handles=([cx,cy,rx,ry])=>[[cx+rx,cy],[cx,cy+ry]];
function point(e){
  const box=svg.getBoundingClientRect();
  return [(e.clientX-box.left)/box.width*size[0],(e.clientY-box.top)/box.height*size[1]];
}
svg.onpointerdown=e=>{
  if(drag||e.button!==0) return;
  const [x,y]=point(e),now=shape(),reach=26*unit();
  let mode='move';
  const grip=now?handles(now).findIndex(([a,b])=>Math.hypot(x-a,y-b)<reach):-1;
  if(grip>=0) mode=grip?'ry':'rx';
  else if(!now||!inside(now,x,y)){
    const i=zones.findIndex(z=>z.shapes.some(s=>inside(s,x,y)));
    note('ここを触ると「'+name(partAt(zones,x,y))+'」になります');
    if(i<0) return;
    at=[i,zones[i].shapes.findIndex(s=>inside(s,x,y))];
  }
  const s=shape();
  drag={id:e.pointerId,mode,dx:x-s[0],dy:y-s[1],before:copy()};
  svg.setPointerCapture(e.pointerId);
  note('ここを触ると「'+name(partAt(zones,x,y))+'」になります');
  draw();
};
svg.onpointermove=e=>{
  if(drag?.id!==e.pointerId) return;
  const [x,y]=point(e),s=[...shape()];
  if(drag.mode==='move'){s[0]=x-drag.dx;s[1]=y-drag.dy;}
  else if(drag.mode==='rx') s[2]=Math.abs(x-s[0]);
  else s[3]=Math.abs(y-s[1]);
  zone().shapes[at[1]]=fit(s);draw();
};
svg.onlostpointercapture=e=>{
  if(drag?.id!==e.pointerId) return;
  // A plain tap only selects, so it leaves nothing to undo.
  if(JSON.stringify(drag.before)!==JSON.stringify(zones)){history.push(drag.before);note('未保存の変更があります');}
  drag=null;draw();
};
function layout(){
  const wide=$('stage').parentElement.clientWidth;
  $('stage').style.width=Math.min(wide,innerHeight*.72*size[0]/size[1])+'px';
  $('stage').style.aspectRatio=size.join('/');
  r.resize();
  const {width:W,height:H}=r.canvas,[w,h]=size;
  r.zoom=(W/w)/Math.min(W*.94/w,H*.96/h);
  // Stand still: the ranges belong to the original picture.
  Object.assign(r.params,{physicsScale:0,breathScale:0});
  r.render(1/60);
  draw();
}
async function boot(){
  const list=await fetch('/assets/models.json',{cache:'no-store'}).then(x=>x.json());
  id||=list[0]?.id;query='?model='+encodeURIComponent(id);
  for(const m of list) $('model').add(new Option(m.name,m.id));
  $('model').value=id;
  if(!$('model').value) throw Error('モデルが見つかりません');
  $('model').onchange=()=>location.href='/zones.html?model='+$('model').value;
  $('home').href='/home.html'+query;
  await r.loadRig('/assets/models/'+id+'/rig.json');
  try{applyProfile(r,await loadProfile(id));}catch{/* The ranges do not depend on it. */}
  size=r.rig.canvasSize;svg.setAttribute('viewBox',`0 0 ${size.join(' ')}`);
  for(const file of ['zones.json','lines.json']){
    const res=await fetch(`/lines/${id}/${file}`,{cache:'no-store'});
    if(!res.ok) continue;
    const data=await res.json();
    first=readZones(file==='lines.json'?data.hit_zones??{zones:[]}:data,size);break;
  }
  zones=structuredClone(first);
  let failed=false;
  try{const own=localStorage.getItem(zonesKey(id));if(own) zones=readZones(JSON.parse(own),size);}catch{failed=true;}
  saved=JSON.stringify(zones);
  const out=()=>({model:id,version:1,canvas:size,zones});
  $('where').textContent=`保存先はこのブラウザです。別の端末でも使うときは、書き出したファイルを lines/${id}/zones.json に置いてください。`;
  ['左右の位置','上下の位置','横の広さ','縦の広さ'].forEach((text,i)=>{
    const label=document.createElement('label'),value=document.createElement('output'),input=document.createElement('input');
    Object.assign(input,{type:'range',min:i<2?0:Math.round(size[i%2]*.01),max:Math.round(size[i%2]*(i<2?1:.6))});
    label.append(text,value,input);$('sliders').append(label);
    input.oninput=()=>{if(!sliding){remember();sliding=true;}const s=[...shape()];s[i]=+input.value;zone().shapes[at[1]]=fit(s);draw();note('未保存の変更があります');};
    input.onchange=()=>sliding=false;
  });
  const fresh=()=>fit([size[0]/2,size[1]/2,size[0]*.1,size[1]*.05]);
  $('add-part').onclick=()=>change(()=>{zones.push({part:$('new-part').value,shapes:[fresh()]});at=[zones.length-1,0];});
  $('add-shape').onclick=()=>change(()=>{at[1]=zone().shapes.push(fresh())-1;});
  $('remove-shape').onclick=()=>change(()=>{zone().shapes.splice(at[1],1);if(!zone().shapes.length) zones.splice(at[0],1);});
  const move=by=>change(()=>{const [z]=zones.splice(at[0],1);at[0]+=by;zones.splice(at[0],0,z);});
  $('up').onclick=()=>move(-1);$('down').onclick=()=>move(1);
  $('undo').onclick=()=>{zones=history.pop();draw();};
  $('reset').onclick=()=>change(()=>zones=structuredClone(first));
  $('save').onclick=()=>{
    try{localStorage.setItem(zonesKey(id),JSON.stringify(out()));saved=JSON.stringify(zones);draw();note('このブラウザに保存しました。ホームに戻ると反映されます');}
    catch{note('保存できません。ファイルに書き出してください');}
  };
  $('download').onclick=()=>{
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(out(),null,2)+'\n'],{type:'application/json'}));
    a.download='zones.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  };
  $('import').onclick=()=>$('file').click();
  $('file').onchange=async e=>{
    const file=e.target.files[0];e.target.value='';if(!file) return;
    try{
      const data=JSON.parse(await file.text());
      if(data.model!==id) throw Error('このモデル用のファイルを選んでください');
      const next=readZones(data.hit_zones??data,size).map(z=>({...z,shapes:z.shapes.map(fit)}));
      change(()=>zones=next);note('読み込みました。よければ保存してください');
    }catch(err){note('読み込めません。'+err.message);}
  };
  addEventListener('resize',layout);
  addEventListener('beforeunload',e=>{if(dirty()) e.preventDefault();});
  layout();
  note(failed?'保存した範囲を読めないため、はじめの範囲を表示しています':zones.length?'範囲をドラッグして動かし、丸で広さを変えます':'まだ場所がありません。「場所を追加」から始めてください');
  document.body.dataset.ready=id;
}
boot().catch(e=>note(e.message));
