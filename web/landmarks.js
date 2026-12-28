// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
const $=id=>document.getElementById(id);
const canvas=$('map'),ctx=canvas.getContext('2d');
const sequence=['左目の左端','左目の右端','右目の左端','右目の右端','口の左端','口の右端'];
const types={cut:'切り出し',lid:'動くまぶた',aperture:'白目の内側',iris:'瞳の中心・半径',skin:'肌の参照点',center:'中心',edge:'髪の境界',bridge:'髪の断面'};
let img,spec,marks=[],scale=1,ox=0,oy=0,drag;
const undo=[];
function keep(){undo.push(structuredClone({spec,marks}));if(undo.length>40)undo.shift();}
function notice(s){$('status').textContent=s;}
function fit(){
  if(!img)return;
  scale=Math.min(canvas.width/img.width,canvas.height/img.height);
  ox=(canvas.width-img.width*scale)/2;oy=(canvas.height-img.height*scale)/2;
  draw();
}
function zoom(f,x=canvas.width/2,y=canvas.height/2){
  if(scale*f>40||scale*f<.01)return;
  scale*=f;ox=x+(ox-x)*f;oy=y+(oy-y)*f;draw();
}
$('plus').onclick=()=>zoom(1.6);$('minus').onclick=()=>zoom(1/1.6);$('fit').onclick=fit;
canvas.onwheel=e=>{e.preventDefault();zoom(e.deltaY>0?.8:1.25,e.offsetX,e.offsetY);};
new ResizeObserver(()=>{canvas.width=canvas.clientWidth;canvas.height=canvas.clientHeight;fit();}).observe(canvas);
function feature(a,b,eye){
  const dx=b[0]-a[0],dy=b[1]-a[1],width=Math.round(Math.hypot(dx,dy));
  const angle=Math.atan2(dy,dx);
  const pt=(x,y)=>[Math.round(a[0]+dx*(x+.5)-dy*y),Math.round(a[1]+dy*(x+.5)+dx*y)];
  const ring=(rx,ry)=>Array.from({length:16},(_,i)=>pt(rx*Math.cos(i*Math.PI/8),ry*Math.sin(i*Math.PI/8)));
  const center=pt(0,0),sy=eye?.45:.23;
  const base={center,cut:ring(.58,sy-.05),skin:[pt(-.6,0),pt(.6,0),pt(0,sy),pt(.26,sy)]};
  if(!eye)return {...base,width,angle:angle*180/Math.PI};
  return {...base,slope:dy/dx,span:width,lid:ring(.52,.33),aperture:ring(.39,.235),
    iris:[...center,Math.round(width*.21),Math.round(width*.24),Math.round(angle*180/Math.PI)]};
}
function generate(){
  const eyes=[feature(marks[0],marks[1],true),feature(marks[2],marks[3],true)];
  const mouth=feature(marks[4],marks[5],false);
  const [x,y]=mouth.center,d=eyes[1].center[0]-eyes[0].center[0];
  const w=img.width,h=img.height;
  spec={origin:[0,0],size:[w,h],head:[x,Math.round(y+.3*d)],eyes,mouth,
    motion:{headZone:[x,eyes[0].center[1],2*d,2*d],chest:[x,Math.min(h*.88,y+2.1*d),1.45*d,1.2*d],
    locks:[[x-1.4*d,y,.26*d,.9*d,'sideHairL',8],[x+1.4*d,y,.26*d,.9*d,'sideHairR',8],
      [x,y-d,d,.2*d,'frontHairX',3]]}};
  options();
}
function current(){return spec.eyes[$('target').selectedIndex]??spec.mouth;}
function options(){
  $('kind').disabled=$('target').disabled=$('save').disabled=!spec;
  $('kind').replaceChildren();
  if(spec)for(const [k,v] of Object.entries(types))if(current()[k])$('kind').add(new Option(v,k));
  draw();
}
function points(){
  if(!spec)return marks;
  const k=$('kind').value,f=current()[k];
  if(k==='center')return [f];
  if(k==='bridge')return f.flatMap(a=>[a.slice(0,2),a.slice(2)]);
  if(k==='iris')return [f.slice(0,2),[f[0]+f[2],f[1]],[f[0],f[1]+f[3]]];
  return f;
}
function move(i,x,y){
  const k=$('kind').value,f=current()[k];
  if(k==='iris'&&i){f[i+1]=Math.max(1,Math.abs(i===1?x-f[0]:y-f[1]));}
  else if(k==='bridge')f[Math.floor(i/2)].splice(i%2*2,2,x,y);
  else if(k==='center'||k==='iris')f.splice(0,2,x,y);
  else f[i]=[x,y];
}
function screen([x,y]){
  const [u,v]=spec?.origin??[0,0];return [ox+(x+u)*scale,oy+(y+v)*scale];
}
function draw(){
  $('undo').disabled=!undo.length;
  if(!img)return;
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(img,ox,oy,img.width*scale,img.height*scale);
  const pts=points().map(screen),k=$('kind').value;
  ctx.strokeStyle='#0bffe3';ctx.lineWidth=1.7;
  ctx.beginPath();
  if(k==='iris'){
    const f=current().iris;ctx.ellipse(...pts[0],f[2]*scale,f[3]*scale,f[4]*Math.PI/180,0,2*Math.PI);
  }else if(spec&&k!=='skin'){
    pts.forEach((a,i)=>i===0||k==='bridge'&&i===2?ctx.moveTo(...a):ctx.lineTo(...a));
    if(!['edge','bridge'].includes(k))ctx.closePath();
  }
  ctx.stroke();
  for(const pt of pts){
    ctx.beginPath();ctx.arc(...pt,4,0,2*Math.PI);ctx.fillStyle='#70ffec';ctx.fill();ctx.strokeStyle='#151626';ctx.stroke();
  }
  notice(spec?'設計を編集中　'+$('target').value+' / '+types[k]:(marks.length+1)+' / 6　'+sequence[marks.length]+' を選んでください');
}
$('kind').onchange=draw;$('target').onchange=options;
$('undo').onclick=()=>{if(undo.length){({spec,marks}=undo.pop());options();}};
canvas.onpointerdown=e=>{
  if(!img||drag)return;
  const x=e.offsetX,y=e.offsetY;
  const hits=points().map(screen).map(([a,b])=>Math.hypot(x-a,y-b));
  const i=spec&&Math.min(...hits)<12?hits.indexOf(Math.min(...hits)):-1;
  if(i>=0)keep();
  drag={x,y,i,ox,oy,id:e.pointerId};canvas.setPointerCapture(e.pointerId);
};
canvas.onpointermove=e=>{
  if(!drag||drag.id!==e.pointerId)return;
  const x=e.offsetX,y=e.offsetY;
  if(drag.i<0){ox=drag.ox+x-drag.x;oy=drag.oy+y-drag.y;}
  else move(drag.i,Math.max(0,Math.min(img.width-1,Math.round((x-ox)/scale)))-spec.origin[0],
    Math.max(0,Math.min(img.height-1,Math.round((y-oy)/scale)))-spec.origin[1]);
  draw();
};
canvas.onpointerup=e=>{
  if(!drag||drag.id!==e.pointerId)return;
  const tap=Math.hypot(e.offsetX-drag.x,e.offsetY-drag.y)<4;drag=null;
  if(spec||!tap)return;
  const x=Math.round((e.offsetX-ox)/scale),y=Math.round((e.offsetY-oy)/scale);
  if(x<0||y<0||x>=img.width||y>=img.height)return;
  if(marks.length%2&&x<marks.at(-1)[0]+8||marks.length===2&&x<=marks[1][0])return notice('画面の左から右の順に指定してください');
  keep();marks.push([x,y]);if(marks.length===6)generate();draw();
};
canvas.onlostpointercapture=()=>drag=null;
$('png').onchange=async e=>{
  try{
    const file=e.target.files[0];if(!file)return;
    const next=await createImageBitmap(file);
    img?.close();img=next;spec=null;marks=[];undo.length=0;options();fit();
  }catch{notice('PNG を開けません');}
};
$('spec').onchange=async e=>{
  try{
    if(!img)return notice('先に原画を選んでください');
    const j=JSON.parse(await e.target.files[0].text());
    if(j.size[0]!==img.width||j.size[1]!==img.height||!j.eyes?.[1]?.cut||!j.mouth?.cut||!j.origin)throw Error();
    keep();spec=j;$('slug').value=j.id;$('source').value=j.source;$('name').value=j.label;options();hint();
  }catch{notice('原画の寸法と設計ファイルを確認してください');}
  finally{e.target.value='';}
};
function hint(){
  const id=$('slug').value||'my-avatar',source=$('source').value||id;
  $('hint').textContent='原画を work/models/'+source+'/original.png に、設計を models/'+id+'.json に保存します。';
  $('command').textContent='.venv/bin/python scripts/build_avatar.py models/'+id+'.json';
}
$('slug').oninput=$('source').oninput=hint;
$('save').onclick=()=>{
  const id=$('slug').value,source=$('source').value||id;
  if(!/^[a-z0-9][a-z0-9-]{0,62}$/.test(id)||!/^[a-zA-Z0-9_-]+$/.test(source))return notice('ID は半角英小文字・数字・ハイフンで指定してください');
  for(const obj of [...spec.eyes,spec.mouth])for(const k of ['cut','lid','skin','aperture','edge']){
    if(obj[k]?.some(([x,y])=>x+spec.origin[0]<3||x+spec.origin[0]>=img.width-3||y+spec.origin[1]<3||y+spec.origin[1]>=img.height-3))return notice(types[k]+' の点を画像の内側に移動してください');
  }
  const data={...spec,id,source,label:$('name').value||id};
  const a=document.createElement('a');a.download=id+'.json';
  a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);hint();
};
