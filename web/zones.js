// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
import {AvatarMeshRenderer} from './mesh_renderer.js';
import {labels,readZones,partAt,inside,inZone,zoneBounds,zonesKey} from './reactions.js';
import {loadProfile,applyProfile} from './tuning.js';
import {attachZoomView} from './zoom-view.js';

const $=id=>document.getElementById(id),NS='http://www.w3.org/2000/svg';
let id=new URLSearchParams(location.search).get('model'),query='';
const colors=['#ff8fb8','#9fe3c0','#ffb38a','#f5d06f','#7fd4e8','#b7a6e8','#ff7a7a','#a8c8f5','#e6a8f5','#c8e07a'];
const r=new AvatarMeshRenderer($('live')),svg=$('shapes'),paintCanvas=$('paint'),scratch=document.createElement('canvas');
const cursorEl=$('brush-cursor');
const history=[],redoStack=[];
const note=s=>$('status').textContent=s,name=p=>labels[p]??p;

let size,zones=[],first=[],saved='',at=[0,0],colorOf={},tool='ellipse';
let drag=null,strokeDraw=null,sliding=false,zoomView=null;

const copy=()=>structuredClone(zones),zone=()=>zones[at[0]],shape=()=>zone()?.shapes[at[1]];
const limit=(v,a,b)=>Math.min(b,Math.max(a,v));
const cleanZones=list=>list.map(z=>z.strokes?.length?{part:z.part,shapes:z.shapes,strokes:z.strokes}:{part:z.part,shapes:z.shapes});
const dirty=()=>JSON.stringify(cleanZones(zones))!==saved;

function remember(){
  history.push(copy());
  if(history.length>50) history.shift();
  redoStack.length=0;
}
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
const brushRadiusPx=()=>Math.max(4,Math.round(Math.min(size[0],size[1])*(+$('brush').value)/100));
const unit=()=>size[0]/Math.max(1,$('stage').clientWidth*(zoomView?.state.scale||1));

function pointFromEvent(e){
  const box=$('viewport').getBoundingClientRect();
  return [(e.clientX-box.left)/box.width*size[0],(e.clientY-box.top)/box.height*size[1]];
}

// Render combined ellipses + brush strokes per zone onto the #paint canvas so what is shown
// matches inZone(z, x, y) pixel-for-pixel (including erasing parts of an existing ellipse).
function renderPaint(){
  const ctx=paintCanvas.getContext('2d'),w=paintCanvas.width,h=paintCanvas.height;
  if(!w||!h) return;
  ctx.clearRect(0,0,w,h);
  scratch.width=w;scratch.height=h;
  const sctx=scratch.getContext('2d'),sx=w/size[0],sy=h/size[1],sr=Math.min(sx,sy);
  const brushing=tool==='add'||tool==='sub';
  zones.forEach((z,i)=>{
    const hasStrokes=Boolean(z.strokes?.length);
    if(!hasStrokes&&!brushing) return;
    const col=colorOf[z.part]??colors[i%colors.length];
    sctx.clearRect(0,0,w,h);
    sctx.globalCompositeOperation='source-over';
    sctx.fillStyle=col;
    sctx.strokeStyle=col;
    for(const [cx,cy,rx,ry] of z.shapes){
      sctx.beginPath();
      sctx.ellipse(cx*sx,cy*sy,rx*sx,ry*sy,0,0,Math.PI*2);
      sctx.fill();
    }
    for(const st of z.strokes??[]){
      if(!st.points.length) continue;
      sctx.save();
      sctx.globalCompositeOperation=st.op==='add'?'source-over':'destination-out';
      sctx.fillStyle=col;sctx.strokeStyle=col;
      sctx.lineCap='round';sctx.lineJoin='round';
      sctx.beginPath();
      if(st.points.length===1){
        sctx.arc(st.points[0][0]*sx,st.points[0][1]*sy,st.r*sr,0,Math.PI*2);
        sctx.fill();
      }else{
        sctx.moveTo(st.points[0][0]*sx,st.points[0][1]*sy);
        for(let k=1;k<st.points.length;k++) sctx.lineTo(st.points[k][0]*sx,st.points[k][1]*sy);
        sctx.lineWidth=st.r*sr*2;
        sctx.stroke();
      }
      sctx.restore();
    }
    ctx.save();
    ctx.globalAlpha=i===at[0]?(brushing?.85:.62):(brushing?.34:.32);
    ctx.drawImage(scratch,0,0);
    ctx.restore();
  });
}

function draw(){
  at[0]=limit(at[0],0,Math.max(0,zones.length-1));
  at[1]=limit(at[1],0,Math.max(0,(zone()?.shapes.length??1)-1));
  const u=unit(),now=shape(),brushing=tool==='add'||tool==='sub';
  svg.replaceChildren();
  zones.forEach((z,i)=>{
    colorOf[z.part]??=colors[Object.keys(colorOf).length%colors.length];
    z.shapes.forEach(([cx,cy,rx,ry],j)=>make('ellipse',{
      cx,cy,rx,ry,
      fill:z.strokes?.length?'none':colorOf[z.part],
      stroke:colorOf[z.part],
      class:i===at[0]&&j===at[1]?'on':'',
    }));
  });
  for(const z of zones){
    if(z.shapes.length){
      for(const [x,y] of z.shapes) make('text',{x,y,'font-size':13*u,'stroke-width':3*u},name(z.part));
    }else if(z.strokes?.length){
      const b=zoneBounds(z);
      if(b) make('text',{x:b[0],y:b[1],'font-size':13*u,'stroke-width':3*u},name(z.part));
    }
  }
  if(now&&tool==='ellipse') for(const [x,y] of handles(now)) make('circle',{cx:x,cy:y,r:10*u,fill:colorOf[zone().part]});
  renderPaint();

  // Tool & layer hit-routing states
  svg.classList.toggle('bg-only',tool!=='ellipse');
  paintCanvas.classList.toggle('no-hit',!brushing);
  $('stage').classList.toggle('pan-mode',tool==='pan');
  for(const b of document.querySelectorAll('#tools [data-tool]')) b.setAttribute('aria-pressed',b.dataset.tool===tool);
  if(!brushing) cursorEl.hidden=true;

  $('parts').replaceChildren(...zones.map((z,i)=>{
    const b=document.createElement('button'),dot=document.createElement('i');
    dot.style.background=colorOf[z.part];
    const extra=[];
    if(z.shapes.length>1) extra.push(`${z.shapes.length}`);
    if(z.strokes?.length) extra.push('塗');
    b.append(dot,name(z.part)+(extra.length?`（${extra.join('・')}）`:''));
    b.setAttribute('aria-pressed',i===at[0]);
    b.onclick=()=>{at=[i,i===at[0]&&z.shapes.length?(at[1]+1)%z.shapes.length:0];draw();};
    return b;
  }));
  $('picked').textContent=zone()?`${name(zone().part)}の楕円${zone().shapes.length>1?` ${at[1]+1}/${zone().shapes.length}`:''}`:'楕円';
  [...$('sliders').querySelectorAll('input')].forEach((el,i)=>{
    el.disabled=!now;
    if(now){el.value=now[i];el.previousElementSibling.value=Math.round(now[i]/size[i%2]*100)+' %';}
  });
  $('brushVal').value=(+$('brush').value).toFixed(1).replace(/\.0$/,'')+' %';
  $('new-part').replaceChildren(...Object.keys(labels).filter(p=>p!=='any'&&!zones.some(z=>z.part===p)).map(p=>new Option(labels[p],p)));
  $('add-part').disabled=!$('new-part').options.length;
  $('add-shape').disabled=!zone()||zone().shapes.length>=12;
  $('remove-shape').disabled=!now;
  $('clear-strokes').disabled=!zone()?.strokes?.length;
  $('remove-part').disabled=!zone();
  $('up').disabled=at[0]===0;$('down').disabled=at[0]>=zones.length-1;
  $('undo').disabled=!history.length;$('redo').disabled=!redoStack.length;
  $('save').disabled=!dirty();
}
const handles=([cx,cy,rx,ry])=>[[cx+rx,cy],[cx,cy+ry]];

function setTool(next){
  tool=next;
  draw();
  if(next==='add') note('拡大してなぞると「'+(zone()?name(zone().part):'選択中の場所')+'」を塗れます');
  else if(next==='sub') note('なぞった所を「'+(zone()?name(zone().part):'選択中の場所')+'」から消します');
  else if(next==='pan') note('ドラッグで拡大した画面を動かせます（ホイールや2本指で拡大縮小）');
  else note('楕円をドラッグして動かし、丸で広さを変えます');
}

function updateBrushCursor(e){
  if((tool!=='add'&&tool!=='sub')||zoomView?.busy||e.pointerType==='touch'){cursorEl.hidden=true;return;}
  const stRect=$('stage').getBoundingClientRect();
  const vpRect=$('viewport').getBoundingClientRect();
  const d=brushRadiusPx()*2*(vpRect.width/size[0]);
  cursorEl.style.left=(e.clientX-stRect.left)+'px';
  cursorEl.style.top=(e.clientY-stRect.top)+'px';
  cursorEl.style.width=d+'px';
  cursorEl.style.height=d+'px';
  cursorEl.classList.toggle('erase',tool==='sub');
  cursorEl.hidden=false;
}

function cancelActiveDraw(){
  if(strokeDraw){
    zones=strokeDraw.before;
    strokeDraw=null;
    draw();
  }
  if(drag){
    zones=drag.before;
    drag=null;
    draw();
  }
}

// --- Brush painting on #paint ---
paintCanvas.onpointerdown=e=>{
  if(strokeDraw||e.button!==0||zoomView?.busy) return;
  if(!zone()){note('先に「場所を追加」してください');return;}
  const [x,y]=pointFromEvent(e).map(Math.round);
  const before=copy();
  const st={op:tool==='sub'?'sub':'add',r:brushRadiusPx(),points:[[x,y]]};
  zone().strokes??=[];
  zone().strokes.push(st);
  strokeDraw={id:e.pointerId,st,before};
  if(e.pointerType!=='touch') try{paintCanvas.setPointerCapture(e.pointerId);}catch{}
  renderPaint();
  updateBrushCursor(e);
};
paintCanvas.onpointermove=e=>{
  updateBrushCursor(e);
  if(strokeDraw?.id!==e.pointerId) return;
  const [x,y]=pointFromEvent(e).map(Math.round);
  const prev=strokeDraw.st.points.at(-1);
  if(Math.hypot(x-prev[0],y-prev[1])<Math.max(2,strokeDraw.st.r*.18)) return;
  strokeDraw.st.points.push([x,y]);
  renderPaint();
};
const finishStroke=e=>{
  if(strokeDraw?.id!==e.pointerId) return;
  const before=strokeDraw.before;
  strokeDraw=null;
  if(e.type==='pointercancel'){zones=before;draw();return;}
  history.push(before);
  if(history.length>50) history.shift();
  redoStack.length=0;
  draw();
  const [x,y]=pointFromEvent(e);
  note('未保存の変更があります（ここを触ると「'+name(partAt(zones,x,y))+'」）');
};
paintCanvas.onpointerup=finishStroke;
paintCanvas.onpointercancel=finishStroke;
paintCanvas.onlostpointercapture=finishStroke;
$('stage').addEventListener('pointerleave',()=>{cursorEl.hidden=true;});

// --- Ellipse drag/resize on #shapes ---
svg.onpointerdown=e=>{
  if(tool!=='ellipse'||drag||e.button!==0||zoomView?.busy) return;
  const [x,y]=pointFromEvent(e),now=shape(),reach=26*unit();
  let mode='move';
  const grip=now?handles(now).findIndex(([a,b])=>Math.hypot(x-a,y-b)<Math.min(reach,Math.hypot(a-now[0],b-now[1])*.45)):-1;
  if(grip>=0) mode=grip?'ry':'rx';
  else if(!now||!inside(now,x,y)){
    const i=zones.findIndex(z=>inZone(z,x,y));
    note('ここを触ると「'+name(partAt(zones,x,y))+'」になります');
    if(i<0) return;
    const j=zones[i].shapes.findIndex(s=>inside(s,x,y));
    at=[i,Math.max(0,j)];
    if(j<0){draw();return;}
  }
  const s=shape();
  if(!s) return;
  drag={id:e.pointerId,mode,dx:x-s[0],dy:y-s[1],before:copy()};
  svg.setPointerCapture(e.pointerId);
  note('ここを触ると「'+name(partAt(zones,x,y))+'」になります');
  draw();
};
svg.onpointermove=e=>{
  if(drag?.id!==e.pointerId) return;
  const [x,y]=pointFromEvent(e),s=[...shape()];
  if(drag.mode==='move'){s[0]=x-drag.dx;s[1]=y-drag.dy;}
  else if(drag.mode==='rx') s[2]=Math.abs(x-s[0]);
  else s[3]=Math.abs(y-s[1]);
  zone().shapes[at[1]]=fit(s);draw();
};
svg.onlostpointercapture=e=>{
  if(drag?.id!==e.pointerId) return;
  // A plain tap only selects, so it leaves nothing to undo.
  if(JSON.stringify(drag.before)!==JSON.stringify(zones)){history.push(drag.before);redoStack.length=0;note('未保存の変更があります');}
  drag=null;draw();
};

function layout(){
  const wide=$('stage').parentElement.clientWidth;
  const maxH=innerWidth<=830?innerHeight*.56:innerHeight*.70;
  $('stage').style.width=Math.min(wide,maxH*size[0]/size[1])+'px';
  $('stage').style.aspectRatio=size.join('/');
  r.resize();
  const {width:W,height:H}=r.canvas,[w,h]=size;
  r.zoom=(W/w)/Math.min(W*.94/w,H*.96/h);
  // Stand still: the ranges belong to the original picture.
  Object.assign(r.params,{physicsScale:0,breathScale:0});
  r.render(1/60);
  // High-resolution paint canvas (capped cleanly at 1600px) so zoomed strokes stay sharp.
  const scale=Math.min(1,1600/Math.max(w,h));
  paintCanvas.width=Math.max(1,Math.round(w*scale));
  paintCanvas.height=Math.max(1,Math.round(h*scale));
  zoomView?.reclamp();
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
  saved=JSON.stringify(cleanZones(zones));
  const out=()=>({model:id,version:1,canvas:size,zones:cleanZones(zones)});
  $('where').textContent=`保存先はこのブラウザです。別の端末でも使うときは、書き出したファイルを lines/${id}/zones.json に置いてください。`;

  zoomView=attachZoomView($('stage'),$('viewport'),{
    zoomInBtn:$('zoom-in'),zoomOutBtn:$('zoom-out'),zoomResetBtn:$('zoom-reset'),
    isPanTool:()=>tool==='pan',
    onCancelDraw:cancelActiveDraw,
    onChange:()=>draw(),
  });
  for(const b of document.querySelectorAll('#tools [data-tool]')) b.onclick=()=>setTool(b.dataset.tool);
  $('brush').oninput=draw;

  ['左右の位置','上下の位置','横の広さ','縦の広さ'].forEach((text,i)=>{
    const label=document.createElement('label'),value=document.createElement('output'),input=document.createElement('input');
    Object.assign(input,{type:'range',min:i<2?0:Math.round(size[i%2]*.01),max:Math.round(size[i%2]*(i<2?1:.6))});
    label.append(text,value,input);$('sliders').append(label);
    input.oninput=()=>{if(!sliding){remember();sliding=true;}const s=[...shape()];s[i]=+input.value;zone().shapes[at[1]]=fit(s);draw();note('未保存の変更があります');};
    input.onchange=()=>sliding=false;
  });
  const fresh=()=>fit([size[0]/2,size[1]/2,size[0]*.1,size[1]*.05]);
  $('add-part').onclick=()=>change(()=>{
    const shapes=tool==='add'||tool==='sub'?[]:[fresh()];
    zones.push({part:$('new-part').value,shapes});
    at=[zones.length-1,0];
  });
  $('add-shape').onclick=()=>change(()=>{at[1]=zone().shapes.push(fresh())-1;});
  $('remove-shape').onclick=()=>change(()=>{
    zone().shapes.splice(at[1],1);
    if(!zone().shapes.length&&!zone().strokes?.length) zones.splice(at[0],1);
  });
  $('clear-strokes').onclick=()=>change(()=>{
    delete zone().strokes;
    if(!zone().shapes.length) zones.splice(at[0],1);
  });
  $('remove-part').onclick=()=>change(()=>{zones.splice(at[0],1);});
  const move=by=>change(()=>{const [z]=zones.splice(at[0],1);at[0]+=by;zones.splice(at[0],0,z);});
  $('up').onclick=()=>move(-1);$('down').onclick=()=>move(1);
  const doUndo=()=>{if(!history.length) return;redoStack.push(copy());zones=history.pop();draw();};
  const doRedo=()=>{if(!redoStack.length) return;history.push(copy());zones=redoStack.pop();draw();};
  $('undo').onclick=doUndo;
  $('redo').onclick=doRedo;
  $('reset').onclick=()=>change(()=>zones=structuredClone(first));
  $('save').onclick=()=>{
    try{localStorage.setItem(zonesKey(id),JSON.stringify(out()));saved=JSON.stringify(cleanZones(zones));draw();note('このブラウザに保存しました。ホームに戻ると反映されます');}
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
  addEventListener('keydown',e=>{
    if(['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)) return;
    if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='z'){e.preventDefault();if(e.shiftKey) doRedo();else doUndo();}
    else if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='y'){e.preventDefault();doRedo();}
    else if(e.key==='['){const el=$('brush');el.value=Math.max(+el.min,+el.value-0.5);draw();}
    else if(e.key===']'){const el=$('brush');el.value=Math.min(+el.max,+el.value+0.5);draw();}
  });
  addEventListener('resize',layout);
  addEventListener('beforeunload',e=>{if(dirty()) e.preventDefault();});
  layout();
  note(failed?'保存した範囲を読めないため、はじめの範囲を表示しています':zones.length?'楕円ドラッグ、または「塗る」「消す」に切り替えて拡大ブラシ編集できます':'まだ場所がありません。「場所を追加」から始めてください');
  document.body.dataset.ready=id;
}
boot().catch(e=>note(e.message));
