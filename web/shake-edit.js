// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
import {AvatarMeshRenderer} from './mesh_renderer.js';
import {Shake,sides,emptyShake,readShake,loadShake,sharedShake,shakeKey,chestShake,FALLOFF,chosenModel,modelKey,presets} from './shake.js';
import {readZones,zonesKey} from './reactions.js';
import {renderMaskRegion} from './fluid/mask.js';
import {loadProfile,applyProfile} from './tuning.js';
import {attachZoomView} from './zoom-view.js';
const $=id=>document.getElementById(id),colors={left:'#ff8fb8',right:'#7fd4e8'};
let id=new URLSearchParams(location.search).get('model'),query='';
const r=new AvatarMeshRenderer($('live')),view=$('paint'),pen=document.createElement('canvas'),cursorEl=$('brush-cursor'),history=[];
const note=s=>$('status').textContent=s,json=()=>JSON.stringify(config);
let size,config,first,saved,shake,zones=[],side='left',tool='add',stroke=null,pointer=null,sliding=false,moved=null,zoomView=null;

function paint(){
  const ctx=view.getContext('2d'),w=view.width,h=view.height;
  ctx.clearRect(0,0,w,h);pen.width=w;pen.height=h;
  for(const s of sides){renderMaskRegion(pen.getContext('2d'),config[s],w,h,colors[s]);ctx.drawImage(pen,0,0);}
}
function show(){
  paint();
  for(const b of document.querySelectorAll('[data-side]')) b.setAttribute('aria-pressed',b.dataset.side===side);
  for(const b of document.querySelectorAll('[data-tool]')) b.setAttribute('aria-pressed',b.dataset.tool===tool);
  $('stage').classList.toggle('pan-mode',tool==='pan');
  if(tool!=='add'&&tool!=='subtract') cursorEl.hidden=true;
  $('amount').value=config.amount;$('amountVal').value=config.amount+' %';$('brushVal').value=$('brush').value+' %';
  $('falloff').value=config.falloff;$('falloffVal').value=config.falloff.toFixed(1);
  $('undo').disabled=!history.length;$('save').disabled=json()===saved;
  for(const b of document.querySelectorAll('[data-model]')) b.setAttribute('aria-pressed',b.dataset.model===shake.model);
  for(const b of document.querySelectorAll('[data-preset]')){b.setAttribute('aria-pressed',b.dataset.preset===shake.preset);b.disabled=!shake.stateful;}
  $('clear').disabled=!config[side].operations.length;$('try').disabled=$('try-both').disabled=!shake.painted;
}
function remember(){history.push(structuredClone(config));if(history.length>40) history.shift();}
function change(fn){remember();fn();shake.set(config);show();note(json()===saved?'保存済みの設定です':'未保存の変更があります');}
function point(e){
  const b=$('viewport').getBoundingClientRect(),f=v=>Math.round(v*1e4)/1e4;
  return {x:f((e.clientX-b.left)/b.width),y:f((e.clientY-b.top)/b.height)};
}
function updateBrushCursor(e){
  if((tool!=='add'&&tool!=='subtract')||zoomView?.busy||e.pointerType==='touch'){cursorEl.hidden=true;return;}
  const stRect=$('stage').getBoundingClientRect(),vpRect=$('viewport').getBoundingClientRect();
  const d=Math.min(vpRect.width,vpRect.height)*(+$('brush').value/100)*2;
  cursorEl.style.left=(e.clientX-stRect.left)+'px';
  cursorEl.style.top=(e.clientY-stRect.top)+'px';
  cursorEl.style.width=d+'px';cursorEl.style.height=d+'px';
  cursorEl.classList.toggle('erase',tool==='subtract');
  cursorEl.hidden=false;
}
function cancelStroke(){
  if(pointer===null) return;
  if(history.length) config=history.pop();
  pointer=stroke=moved=null;
  shake.set(config);show();
}
view.onpointerdown=e=>{
  if(pointer!==null||e.button!==0||zoomView?.busy) return;
  stop();remember();
  pointer=e.pointerId;if(e.pointerType!=='touch') try{view.setPointerCapture(pointer);}catch{}
  // Moving shifts everything painted on this side with the finger.
  if(tool==='move'){moved={from:point(e),start:structuredClone(config[side].operations)};return;}
  stroke={kind:'stroke',operation:tool,radius:$('brush').value/100,points:[point(e)]};
  config[side].operations.push(stroke);
  paint();
  updateBrushCursor(e);
};
view.onpointermove=e=>{
  updateBrushCursor(e);
  if(pointer!==e.pointerId) return;
  if(moved){
    const p=point(e),dx=p.x-moved.from.x,dy=p.y-moved.from.y,f=v=>Math.round(v*1e4)/1e4;
    config[side].operations=moved.start.map(o=>({...o,points:o.points.map(q=>({x:f(q.x+dx),y:f(q.y+dy)}))}));
    paint();return;
  }
  const p=point(e),q=stroke.points.at(-1);
  if(Math.hypot(p.x-q.x,p.y-q.y)<.006) return;
  stroke.points.push(p);paint();
};
const finishPaint=e=>{
  if(pointer!==e.pointerId) return;
  if(e.type==='pointercancel'){cancelStroke();return;}
  pointer=stroke=moved=null;shake.set(config);show();note('未保存の変更があります');
};
view.onpointerup=finishPaint;
view.onpointercancel=finishPaint;
view.onlostpointercapture=finishPaint;
$('stage').addEventListener('pointerleave',()=>{cursorEl.hidden=true;});
let last=0,running=false;
function frame(now){
  const dt=Math.min(.05,(now-last)/1000);last=now;
  r.render(dt);
  if(shake.active) requestAnimationFrame(frame);
  else{running=false;view.classList.remove('off');}
}
function stop(){shake.hits=[];shake.model=shake.model;view.classList.remove('off');}
function sway(both){
  const own=shake.maps[sides.indexOf(side)].radius?side:sides.find(s=>s!==side);
  shake.hit(own);
  if(both) shake.push({...shake.hits.at(-1),side:sides.find(s=>s!==own)});
  view.classList.add('off');
  if(!running){running=true;last=performance.now();requestAnimationFrame(frame);}
}
// The chest of the touch zones, as the home page reads them.
async function loadZones(){
  const saved=localStorage.getItem(zonesKey(id));
  if(saved) return readZones(JSON.parse(saved),size);
  const res=await fetch('/lines/'+id+'/zones.json',{cache:'no-store'});
  if(res.ok) return readZones(await res.json(),size);
  const lines=await fetch('/lines/'+id+'/lines.json',{cache:'no-store'});
  return lines.ok?readZones((await lines.json()).hit_zones??{zones:[]},size):[];
}
// Without a chest among the touch zones, the eggs start where the Muse space puts them.
function eggs(){
  const [w,h]=size;
  return chestShake(id,zones,size)??chestShake(id,[{part:'chest',shapes:[[w*.5,h*.47,w*.18,h*.09]]}],size);
}
function layout(){
  $('stage').style.width=Math.min($('stage').parentElement.clientWidth,innerHeight*.72*size[0]/size[1])+'px';
  $('stage').style.aspectRatio=size.join('/');
  r.resize();
  const {width:W,height:H}=r.canvas,[w,h]=size;
  r.zoom=(W/w)/Math.min(W*.94/w,H*.96/h);
  Object.assign(r.params,{physicsScale:0,breathScale:0});
  view.width=W;view.height=H;
  if(!running) r.render(1/60);
  zoomView?.reclamp();
  show();
}
async function boot(){
  const list=await fetch('/assets/models.json',{cache:'no-store'}).then(x=>x.json());
  id||=list[0]?.id;query='?model='+encodeURIComponent(id);
  for(const m of list) $('model').add(new Option(m.name,m.id));
  $('model').value=id;$('home').href='/home.html'+query;
  $('model').onchange=()=>location.href='/shake.html?model='+$('model').value;
  if(!$('model').value) throw Error('モデルが見つかりません');
  await r.loadRig('/assets/models/'+id+'/rig.json');
  try{applyProfile(r,await loadProfile(id));}catch{/* The ranges do not depend on it. */}
  size=r.rig.canvasSize;
  let failed=false;
  try{zones=await loadZones();}catch{zones=[];}
  try{first=await sharedShake(id,{zones,size});}catch{first=emptyShake(id);failed=true;}
  try{config=await loadShake(id,{zones,size});}catch{config=structuredClone(first);failed=true;}
  saved=json();shake=r.fluid=new Shake(size,config,{model:chosenModel()});
  zoomView=attachZoomView($('stage'),$('viewport'),{
    zoomInBtn:$('zoom-in'),zoomOutBtn:$('zoom-out'),zoomResetBtn:$('zoom-reset'),
    isPanTool:()=>tool==='pan',
    onCancelDraw:cancelStroke,
  });
  for(const b of document.querySelectorAll('[data-side]')) b.onclick=()=>{side=b.dataset.side;show();};
  for(const b of document.querySelectorAll('[data-tool]')) b.onclick=()=>{tool=b.dataset.tool;show();};
  // Comparing the two models changes only this browser, not the saved shake.
  for(const b of document.querySelectorAll('[data-model]')) b.onclick=()=>{
    stop();shake.model=b.dataset.model;
    try{localStorage.setItem(modelKey,shake.model);}catch{/* Only this page then. */}
    show();note(shake.stateful?'三層モデルで揺らします':'以前の揺れ方で揺らします（比較用）');
  };
  const names={balanced:'バランス',soft:'軟組織',firm:'しっかり',heavy:'重め',jelly:'ゼリー'};
  for(const name of presets){
    const b=document.createElement('button');b.dataset.preset=name;b.textContent=names[name]??name;
    b.onclick=()=>{stop();change(()=>config.preset=name);};
    $('presets').append(b);
  }
  $('brush').oninput=show;
  $('amount').oninput=()=>{if(!sliding){remember();sliding=true;}config.amount=+$('amount').value;show();note('未保存の変更があります');};
  $('amount').onchange=()=>sliding=false;
  $('falloff').oninput=()=>{if(!sliding){remember();sliding=true;}config.falloff=+$('falloff').value;shake.set(config);show();note('未保存の変更があります');};
  $('falloff').onchange=()=>sliding=false;
  $('try').onclick=()=>sway(false);
  $('try-both').onclick=()=>sway(true);
  $('egg').onclick=()=>change(()=>config[side]=structuredClone(eggs()[side]));
  $('clear').onclick=()=>change(()=>config[side].operations=[]);
  $('undo').onclick=()=>{config=history.pop();shake.set(config);show();};
  $('reset').onclick=()=>change(()=>config=structuredClone(first));
  $('save').onclick=()=>{
    try{localStorage.setItem(shakeKey(id),json());saved=json();show();note('このブラウザに保存しました。ホームに戻ると反映されます');}
    catch{note('保存できません。ファイルに書き出してください');}
  };
  $('where').textContent=`保存先はこのブラウザです。別の端末でも使うときは、書き出したファイルを web/shake/${id}.json に置いてください。`;
  $('download').onclick=()=>{
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([json()+'\n'],{type:'application/json'}));
    a.download=id+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  };
  $('import').onclick=()=>$('file').click();
  $('file').onchange=async e=>{
    const file=e.target.files[0];e.target.value='';if(!file) return;
    try{const next=readShake(id,JSON.parse(await file.text()));change(()=>config=next);}catch(err){note('読み込めません。'+err.message);}
  };
  addEventListener('resize',layout);
  addEventListener('beforeunload',e=>{if(json()!==saved) e.preventDefault();});
  layout();
  const fromChest=!localStorage.getItem(shakeKey(id))&&shake.painted&&json()===JSON.stringify(chestShake(id,zones,size));
  note(failed?'保存した範囲を読めないため、はじめの範囲を表示しています':fromChest?'触れる場所の胸に合わせて、楕円を置いてあります。「動かす」や塗る・消すで整えてください':shake.painted?'なぞると塗り足せます。「揺らしてみる」で確かめてください':'まだ塗っていません。左右を選んで、動かしたい所をなぞってください');
  document.body.dataset.ready=id;
}
boot().catch(e=>note(e.message));
