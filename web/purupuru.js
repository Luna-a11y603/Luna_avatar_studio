// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
import {PRESETS} from './fluid/presets.js';
import {renderMaskRegion,emptyMaskRegion} from './fluid/mask.js';
import {FluidField,initialConfig,controls} from './fluid-field.js';

const $=id=>document.getElementById(id);
const clamp=t=>Math.max(0,Math.min(1,t));

export function setupFluid(renderer,modelId,obs){
  const key='luna.fluid.v1.'+modelId;
  const rig=renderer.rig, [w,h]=rig.canvasSize;
  if(obs && location.hash.startsWith('#fluid=')){
    try {renderer.fluid=FluidField.restore(rig,location.hash.slice(7).split("&")[0]);}
    catch {renderer.fluid=new FluidField(rig,initialConfig(rig));}
    return;
  }
  let config=initialConfig(rig);
  try{
    const saved=JSON.parse(localStorage.getItem(key));
    if(saved?.region?.operations && saved.settings) config=saved;
    renderer.fluid=new FluidField(rig,config);
  }catch{
    config=initialConfig(rig);
    renderer.fluid=new FluidField(rig,config);
  }
  if(obs) return;
  const field=renderer.fluid, panel=$('fluid-panel'), side=panel.parentElement;
  const overlay=$('paint-layer'), ctx=overlay.getContext('2d');
  const info=$('fluid-info'), canvas=renderer.canvas, history=[];
  const modes=['paint','erase','preview','drag'];
  let mode='preview',pointer=null,stroke=null,prevTime=0,dirty=true;
  const mask=document.createElement('canvas');
  mask.width=Math.round(w*900/Math.max(w,h));
  mask.height=Math.round(h*900/Math.max(w,h));
  const maskCtx=mask.getContext('2d');
  const radius=()=>Number($('brush-size').value)/100;
  const inside=()=>side.classList.contains('show-fluid');
  function save(){
    try {
      localStorage.setItem(key,JSON.stringify(config));
      $('fluid-save').textContent='このブラウザに保存済み';
    }catch{ $('fluid-save').textContent='保存できません。ブラウザの空き容量を確認してください'; }
  }
  function remember(){
    history.push(config.region);
    if(history.length>30) history.shift();
    $('undo-mask').disabled=false;
  }
  function rebuild(){
    field.reset();
    dirty=true;
    save();
    sync();
  }
  function sync(){
    $('fluid-enable').checked=config.enabled;
    $('fluid-motion').value=config.settings.autoMotion;
    $('undo-mask').disabled=!history.length;
    $('brush-row').hidden=!field.editing;
    $('brush-value').textContent=$('brush-size').value+'%';
    for(const [name] of controls){
      const val=config.settings[name];
      $('fluid-'+name).value=val;
      $('read-'+name).textContent=name==='autoPeriodMs'?(val/1000).toFixed(3).replace(/0+$/,'').replace(/\.$/,'')+' 秒':val;
    }
    for(const el of panel.querySelectorAll('[data-preset]')) el.setAttribute('aria-pressed',el.dataset.preset===config.preset);
    for(const el of panel.querySelectorAll('[data-tool]')) el.setAttribute('aria-pressed',el.dataset.tool===mode);
    info.textContent=field.editing?'原画上のミント色の範囲が揺れます。':
      !field.sim?'「塗る」で揺らす場所を指定してください。':
      !config.enabled?'プレビューを押すと揺れが始まります。':
      mode==='drag'?'塗った部分をドラッグして離してください。':
      config.settings.autoMotion==='still'?'手動モードです。「つかむ」で動かせます。':'表情・口パクと一緒に再生中';
  }
  function tool(next){
    if(!modes.includes(next)) return;
    if(pointer!==null) finish();
    mode=next;
    field.editing=inside() && (mode==='paint'||mode==='erase');
    overlay.hidden=!field.editing && !(inside() && mode==='drag');
    overlay.classList.toggle('grab',mode==='drag');
    $('viewport').classList.toggle('painting',field.editing);
    $('viewport').classList.toggle('fluid-grab',inside() && mode==='drag');
    if(field.editing) field.active=false;
    dirty=true;
    sync();
  }
  for(const [id,open] of [['tab-motion',false],['tab-fluid',true]]){
    $(id).onclick=()=>{
      if(open && $('btn-record').classList.contains('rec-active')) return;
      side.classList.toggle('show-fluid',open);
      $('tab-fluid').setAttribute('aria-pressed',open);
      $('tab-motion').setAttribute('aria-pressed',!open);
      tool(open && !config.enabled?'paint':'preview');
      side.scrollTop=0;
    };
  }
  for(const btn of panel.querySelectorAll('[data-tool]')){
    btn.onclick=()=>{
      const next=btn.dataset.tool;
      if(next==='drag'||next==='preview'){config.enabled=true;save();}
      tool(next);
    };
  }
  $('fluid-enable').onchange=e=>{
    config.enabled=e.target.checked;
    field.reset(); save(); tool('preview');
  };
  $('undo-mask').onclick=()=>{
    if(!history.length) return;
    config.region=history.pop();rebuild();
  };
  $('clear-mask').onclick=()=>{remember();config.region=emptyMaskRegion();rebuild();tool('paint');};
  $('default-mask').onclick=()=>{remember();config.region=initialConfig(rig).region;rebuild();tool('paint');};
  $('brush-size').oninput=sync;
  for(const preset of PRESETS){
    const b=document.createElement('button');
    b.className='btn'; b.dataset.preset=preset.id; b.textContent=preset.name;
    b.title=preset.note;
    b.onclick=()=>{
      config.preset=preset.id;
      config.settings={...preset.settings};
      config.enabled=true;
      field.reset(); save(); tool('preview');
    };
    $('preset-grid').append(b);
  }
  $('fluid-motion').onchange=e=>{
    config.settings.autoMotion=e.target.value;
    config.enabled=true;
    field.reset();save();tool(e.target.value==='still'?'drag':'preview');
  };
  for(const [name,label,min,max,step] of controls){
    const row=document.createElement('label');
    row.className='slider-row';
    row.innerHTML=`<span class="slider-head">${label}<output id="read-${name}"></output></span>
      <input id="fluid-${name}" type="range" min="${min}" max="${max}" step="${step}" aria-label="${label}">`;
    $('fluid-sliders').append(row);
    row.querySelector('input').oninput=e=>{
      config.settings[name]=Number(e.target.value);
      config.enabled=true; save();tool('preview');
    };
  }
  function transform(){
    const scale=Math.min(canvas.width*.94/w,canvas.height*.96/h)*renderer.zoom;
    return {x:(canvas.width-w*scale)/2+renderer.panX,y:(canvas.height-h*scale)/2+renderer.panY,scale};
  }
  function point(e){
    const rect=canvas.getBoundingClientRect(), t=transform();
    return {x:((e.clientX-rect.left)*canvas.width/rect.width-t.x)/(t.scale*w),
            y:((e.clientY-rect.top)*canvas.height/rect.height-t.y)/(t.scale*h)};
  }
  let cursor=null;
  const rounded=n=>Math.round(clamp(n)*10000)/10000;
  function append(pt){
    const last=stroke.points.at(-1);
    if(last && Math.hypot(last.x-pt.x,last.y-pt.y)<.004) return;
    stroke.points.push({x:rounded(pt.x),y:rounded(pt.y)});
    dirty=true;
  }
  overlay.onpointerdown=e=>{
    if(pointer!==null || e.button!==0) return;
    const pt=point(e);
    if(pt.x<0||pt.x>1||pt.y<0||pt.y>1) return;
    if(mode==='drag'){
      if(!field.sim?.beginDrag(pt,'local')) return;
      prevTime=performance.now();
    }else{
      remember();
      stroke={kind:'stroke',operation:mode==='erase'?'subtract':'add',radius:radius(),points:[]};
      config.region={baseFill:0,operations:[...config.region.operations,stroke]};
      append(pt);
    }
    pointer=e.pointerId;
    overlay.setPointerCapture(pointer);
  };
  overlay.onpointermove=e=>{
    const pt=point(e);
    cursor=pt;
    if(pointer!==e.pointerId) return;
    if(stroke) append(pt);
    else{
      const now=performance.now();
      field.sim?.updateDrag(pt,(now-prevTime)/1000);
      prevTime=now;
    }
  };
  overlay.onpointerleave=()=>{cursor=null;};
  function finish(e){
    if(pointer===null || (e && pointer!==e.pointerId)) return;
    pointer=null;
    if(stroke){stroke=null;rebuild();}
    else field.sim?.endDrag((performance.now()-prevTime)/1000);
  }
  overlay.onlostpointercapture=overlay.onpointerup=overlay.onpointercancel=finish;
  field.beforeRecord=()=>{
    if(field.editing){
      config.enabled=true;
      tool('preview');
      save();
    }
  };
  field.drawMask=()=>{
    if(overlay.hidden) return;
    if(overlay.width!==canvas.width || overlay.height!==canvas.height){
      overlay.width=canvas.width;overlay.height=canvas.height;
    }
    ctx.clearRect(0,0,overlay.width,overlay.height);
    if(!field.editing) return;
    if(dirty){
      renderMaskRegion(maskCtx,config.region,mask.width,mask.height,'#26efd5');
      dirty=false;
    }
    const {x,y,scale}=transform();
    ctx.globalAlpha=.51;
    ctx.drawImage(mask,x,y,w*scale,h*scale);
    ctx.globalAlpha=1;
    if(cursor){
      ctx.beginPath();
      ctx.arc(x+cursor.x*w*scale,y+cursor.y*h*scale,radius()*Math.min(w,h)*scale,0,Math.PI*2);
      ctx.strokeStyle=mode==='paint'?'white':'#ff8d91';ctx.lineWidth=2;ctx.stroke();
    }
  };
  tool('preview');
}
