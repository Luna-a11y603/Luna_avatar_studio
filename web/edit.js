// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
import {AvatarMeshRenderer} from './mesh_renderer.js';
import {chooseModel,fields,optional,key,profile,loadProfile,applyProfile,surface,paint} from './tuning.js';
const $=id=>document.getElementById(id);
let id;
const r=new AvatarMeshRenderer($('live')),raw=$('raw'),ctx=raw.getContext('2d');
const note=s=>$('status').textContent=s;
const history=[],inputs={},poses=['会話','開眼','半目','閉眼','笑顔','ウィンク','照れ','あ','お','視線','自動確認'];
let p,saved,pose='会話',before=false,full=false,editing=false,dirty=false,start=0;
function button(parent,label,fn){
  const b=document.createElement('button');b.textContent=label;b.onclick=fn;$(parent).append(b);return b;
}
function preview(){
  applyProfile(r,before?profile(id):p);
  $('compare').textContent=before?'調整後に戻る':'調整前を見る';
  $('undo').disabled=!history.length;
  dirty=JSON.stringify(p)!==saved;
  note((dirty?'未保存の変更あり':'保存済みの設定')+(before?'　標準と比較中':''));
  for(const [k,input] of Object.entries(inputs)){
    input.value=p[k];$(k+'Val').value=p[k]+(['height','width','smileSize','gaze'].includes(k)?' %':/Tilt$/.test(k)?' °':' px');
  }
  for(const box of $('use').querySelectorAll('input'))box.checked=!p.off.includes(box.value);
  if(editing) drawPart();
}
function remember(){
  history.push(structuredClone(p));
  if(history.length>35)history.shift();
}
function change(fn){
  remember();before=false;fn();preview();
}
function mode(next){
  pose=next;start=performance.now();
  for(const b of $('poses').children)b.setAttribute('aria-pressed',b.textContent===next);
  if(editing)toggleBrush();
}
function frame(now){
  const time=(now-start)/1000;
  const current=pose==='自動確認'?poses[Math.floor(time/1.5)%10]:pose;
  const talking=current==='会話',happy=current==='笑顔';
  const blink=talking?Math.max(0,1-Math.abs(time%3-2)/.15):current==='半目'?.36:+(current==='閉眼');
  Object.assign(r.params,{blinkL:blink,blinkR:blink,happyL:+(happy||current==='ウィンク'),happyR:+happy,
    blush:current==='照れ'?1:happy?.6:current==='ウィンク'?.45:0,mouthSmile:+happy,mouthOpen:talking?Math.max(0,Math.sin(time*6)):+(['あ','お'].includes(current)),
    mouthRound:talking?+(Math.cos(time*3)<0):+(current==='お'),eyeX:current==='視線'?Math.sin(time*2):0,
    eyeY:current==='視線'?Math.cos(time*2):0,headX:talking?.28*Math.sin(time):0,physicsScale:+talking});
  if(!editing){
    r.resize();
    const [w,h]=r.rig.canvasSize,{eyeLeft:l,eyeRight:q,mouth:m}=r.rig.pivots;
    const c=r.canvas,scale=Math.min(c.width*.94/w,c.height*.96/h);
    const zoom=Math.min(c.width/((q[0]-l[0])*2.35),c.height/((m[1]-Math.min(l[1],q[1]))+245));
    r.zoom=full?1:zoom/scale;
    r.panX=full?0:(w/2-(l[0]+q[0])/2)*zoom;
    r.panY=full?0:(h/2-(m[1]+Math.min(l[1],q[1]))/2)*zoom;
    r.render(1/60);
  }
  requestAnimationFrame(frame);
}
function drawPart(){
  const img=surface(r.layers.get($('part').value),before?profile(id):p);
  raw.width=img.width;raw.height=img.height;ctx.drawImage(img,0,0);
  magnify();
}
function magnify(){
  const zoom=+$('zoom').value;
  $('magnification').value=zoom+' ×';
  raw.style.width=Math.min($('scroll').clientWidth,innerHeight*.55*raw.width/raw.height)*zoom+'px';
}
function toggleBrush(){
  editing=!editing;
  $('scroll').hidden=raw.hidden=$('tools').hidden=!editing;$('live').hidden=editing;
  $('brush').textContent=editing?'合成結果を見る':'パーツを補修';
  $('fit').disabled=editing;
  if(editing)drawPart();
}
function point(e){
  const box=raw.getBoundingClientRect(),scale=Math.min(box.width/raw.width,box.height/raw.height);
  const x=Math.floor((e.clientX-box.left-box.width/2)/scale+raw.width/2);
  const y=Math.floor((e.clientY-box.top-box.height/2)/scale+raw.height/2);
  if(x>=0&&y>=0&&x<raw.width&&y<raw.height)return [x,y];
}
let stroke,pointer;
raw.onpointerdown=e=>{
  if(pointer!=null||e.button!==0)return;
  const pt=point(e);if(!pt)return;
  if(before){note('「調整後に戻る」を押してから編集してください');return;}
  if($('pen').value==='pick'){
    const rgba=ctx.getImageData(...pt,1,1).data;
    if(!rgba[3])return note('透明な場所です。色のある部分を選んでください');
    $('color').value='#'+[...rgba.slice(0,3)].map(v=>v.toString(16).padStart(2,'0')).join('');
    $('pen').value='fill';return;
  }
  stroke={layer:$('part').value,r:+$('radius').value,color:$('pen').value==='erase'?'erase':$('color').value,pts:[pt]};
  pointer=e.pointerId;raw.setPointerCapture(pointer);paint(ctx,stroke);
};
raw.onpointermove=e=>{
  if(pointer!==e.pointerId)return;
  const pt=point(e),last=stroke.pts.at(-1);
  if(!pt||Math.hypot(pt[0]-last[0],pt[1]-last[1])<Math.max(1,stroke.r/3))return;
  stroke.pts.push(pt);paint(ctx,{...stroke,pts:[last,pt]});
};
raw.onlostpointercapture=e=>{
  if(pointer!==e.pointerId)return;
  pointer=null;
  try{
    const next=profile(id,{...p,strokes:[...p.strokes,stroke]});
    change(()=>p=next);
  }catch(err){drawPart();note(err.message);}
};
async function boot(){
  const chosen=await chooseModel(),query='?model='+chosen.id;
  id=chosen.id;
  for(const row of chosen.models)$('model').add(new Option(row.name,row.id));
  $('model').value=id;
  $('back').href='/'+query;$('test').href='/check-hair.html'+query;
  $('model').onchange=()=>location.href='/edit.html?model='+$('model').value;
  await r.loadRig(chosen.rig);
  let failed=false;
  try{p=await loadProfile(id);}catch{p=profile(id);failed=true;}
  saved=JSON.stringify(p);
  for(const {cfg} of r.layerList)if(cfg.id!=='eye_mask')$('part').add(new Option(cfg.label||cfg.id,cfg.id));
  $('part').value='eyes_sclera';$('part').onchange=drawPart;
  $('brush').onclick=toggleBrush;
  $('zoom').oninput=magnify;
  window.addEventListener('resize',()=>{if(editing)magnify();});
  $('radius').oninput=()=> $('radiusVal').value=$('radius').value+' px';
  $('color').oninput=()=> $('pen').value='fill';
  for(const label of poses)button('poses',label,()=>mode(label));
  for(const [name,height,width] of [['控えめ',55,85],['標準',100,100],['元気',135,110]]){
    button('presets',name,()=>{mode('会話');change(()=>Object.assign(p,{height,width}));});
  }
  for(const [k,[label,min,max]] of Object.entries(fields)){
    const el=document.createElement('label');
    el.innerHTML=label+'<output id="'+k+'Val"></output><input type="range" min="'+min+'" max="'+max+'" id="'+k+'">';
    $(['height','width','mouthX','mouthY','mouthTilt','smileSize'].includes(k)?'speech':'eyes').append(el);
    const input=inputs[k]=$(k);
    let active=false;
    input.oninput=()=>{
      if(!active){remember();active=true;}
      before=false;p[k]=+input.value;
      if(/^(right|left)Tilt/.test(k)){if(pose!=='半目')mode('半目');}
      else if(/^(right|left)/.test(k)&&!['閉眼','笑顔'].includes(pose))mode('閉眼');
      else if(/^cheek/.test(k)){if(pose!=='照れ')mode('照れ');}
      else if(k==='smileSize'){if(pose!=='笑顔')mode('笑顔');}
      else if(k==='gaze'&&pose!=='視線')mode('視線');
      else if(['height','width'].includes(k)&&!['会話','あ','お'].includes(pose))mode('あ');
      else if(k==='mouthTilt'&&!['会話','あ','お','笑顔'].includes(pose))mode('あ');
      if(editing)toggleBrush();
      preview();
    };
    input.onchange=()=>active=false;
  }
  for(const [part,label] of Object.entries(optional)){
    const el=document.createElement('label'),box=document.createElement('input');
    box.type='checkbox';box.value=part;el.append(box,label);$('use').append(el);
    box.onchange=()=>{
      mode({mouth_a:'あ',mouth_o:'お'}[part]??'笑顔');
      change(()=>p.off=Object.keys(optional).filter(k=>k===part?!box.checked:p.off.includes(k)));
    };
  }
  $('fit').onclick=()=>{full=!full;$('fit').textContent=full?'顔を拡大':'全身を見る';};
  $('undo').onclick=()=>{p=history.pop();before=false;preview();};
  $('reset').onclick=()=>change(()=>p=profile(id));
  $('compare').onclick=()=>{before=!before;preview();};
  $('save').disabled=false;
  $('save').onclick=()=>{
    try{savedToBrowser();}catch{note('保存できません。JSON を書き出してください');}
  };
  function savedToBrowser(){
    const json=JSON.stringify(p);
    localStorage.setItem(key(id),json);saved=json;before=false;preview();note('このブラウザに保存しました。スタジオに戻ると反映されます');
  }
  $('download').onclick=()=>{
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(p,null,2)],{type:'application/json'}));
    a.download=id+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  };
  async function read(file){
    try{
      const data=JSON.parse(await file.text());
      if(data.model!==id)throw Error('このモデル用の設定を選んでください');
      const next=profile(id,data);
      change(()=>p=next);
    }catch(e){note('読み込み失敗　'+e.message);}
  }
  $('repo').onclick=async()=>{try{await read(await fetch('/profiles/'+id+'.json'));}catch{note('設定を取得できません');}};
  $('import').onclick=()=>$('file').click();
  $('file').onchange=async e=>{const f=e.target.files[0];if(f)await read(f);e.target.value='';};
  window.onbeforeunload=e=>{if(dirty){e.preventDefault();e.returnValue=true;}};
  mode(pose);preview();
  if(failed)note('設定を読み込めません。標準値を表示しています');
  requestAnimationFrame(frame);
}
boot().catch(e=>note(e.message));
