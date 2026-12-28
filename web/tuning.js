// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// Percentages affect only the speaking sprites. Keep pose selection independent
// of opening size so even quiet characters can speak at low input levels.
export const fields={
  height:['口の開き',20,160,100],width:['開いた口の幅',50,150,100],
  mouthX:['口の左右',-35,35,0],mouthY:['口の上下',-35,35,0],mouthTilt:['開いた口の傾き',-20,20,0],
  smileSize:['笑顔の口の大きさ',50,150,100],
  leftX:['左の閉じ目・左右',-30,30,0],leftY:['左の閉じ目・上下',-30,30,0],
  rightX:['右の閉じ目・左右',-30,30,0],rightY:['右の閉じ目・上下',-30,30,0],
  leftTilt:['左の半目の傾き',-20,20,0],rightTilt:['右の半目の傾き',-20,20,0],
  cheekX:['照れの赤み・内側へ',-30,30,0],cheekY:['照れの赤み・下へ',-30,30,0],
  gaze:['視線の移動量',0,150,100]
};
// Expressions a character can do without. The renderer shows the ordinary face instead.
export const optional={mouth_smile:'笑顔の口',eyes_happy:'笑顔の目',mouth_a:'「あ」の口',mouth_o:'「お」の口'};
// Scale around a centre along an axis tilted by deg, then turn by turn degrees.
// Scaling along the screen axes would flatten a tilted mouth as it closes.
export function stretch(x,y,cx,cy,sx,sy,deg=0,turn=0){
  const a=deg*Math.PI/180,b=a+turn*Math.PI/180,dx=x-cx,dy=y-cy;
  const u=(dx*Math.cos(a)+dy*Math.sin(a))*sx,v=(dy*Math.cos(a)-dx*Math.sin(a))*sy;
  return [cx+u*Math.cos(b)-v*Math.sin(b),cy+u*Math.sin(b)+v*Math.cos(b)];
}
// Close an open eye onto the line of its closed lashes, turning by deg as it shuts.
export function closeLid(x,y,cx,cy,slope,shut,scale,drop,deg=0){
  const axis=cy+slope*(x-cx);
  [x,y]=stretch(x,axis+(y-axis)*scale,cx,cy,1,1,0,deg*shut);
  return [x,y+shut*drop];
}
// Slide the blush added by expressions toward the nose and down, following the tilt of the eyes.
export function moveBlush(rig,tune,x,y,baseX){
  const [lx,ly]=rig.pivots.eyeLeft,[rx,ry]=rig.pivots.eyeRight,gap=Math.hypot(rx-lx,ry-ly);
  const c=(rx-lx)/gap,s=(ry-ly)/gap,u=(baseX<(lx+rx)/2?1:-1)*(tune?.cheekX??0),v=tune?.cheekY??0;
  return [x+u*c-v*s,y+u*s+v*c];
}
// The avatar named in the address, or the first one in the list.
export async function chooseModel(){
  const models=await fetch('/assets/models.json',{cache:'no-store'}).then(res=>res.json());
  const id=new URLSearchParams(location.search).get('model')||models[0]?.id;
  if(!models.some(m=>m.id===id)) throw Error('未登録のアバターです');
  return {id,models,rig:'/assets/models/'+id+'/rig.json'};
}
export const key=id=>'luna.tune.v1.'+id;
export function profile(id,input={}) {
  if(input.model!==undefined && (input.model!==id || input.version!==1)) throw Error('モデルまたは形式が違います');
  const p={model:id,version:1};
  for(const [k,[,min,max,value]] of Object.entries(fields)){
    const n=input[k]??value;
    if(!Number.isInteger(n)||n<min||n>max) throw Error('範囲外の設定です');
    p[k]=n;
  }
  const off=input.off??[];
  if(!Array.isArray(off)||off.some(id=>!Object.hasOwn(optional,id))) throw Error('使わない表情の指定が違います');
  p.off=Object.keys(optional).filter(id=>off.includes(id));
  const strokes=input.strokes??[];
  if(!Array.isArray(strokes)||JSON.stringify(strokes).length>100000) throw Error('ブラシの記録が大きすぎます');
  p.strokes=strokes.map(({layer,r,color,pts})=>{
    if(!/^[a-z_]{1,40}$/.test(layer)||!Number.isInteger(r)||r<1||r>40||
      !/^(erase|#[a-f0-9]{6})$/.test(color)||!Array.isArray(pts)||!pts.length||
      pts.some(a=>!Array.isArray(a)||a.length!==2||a.some(n=>!Number.isInteger(n)||n<0||n>16384))) throw Error('ブラシの形式が違います');
    return {layer,r,color,pts};
  });
  return p;
}
export async function loadProfile(id,shared=null){
  if(shared!==null) return profile(id,JSON.parse(shared));
  const saved=localStorage.getItem(key(id));
  if(saved) return profile(id,JSON.parse(saved));
  const data=await fetch('/profiles/'+id+'.json',{cache:'no-store'});
  if(data.status===404) return profile(id);
  return profile(id,await data.json());
}
export function paint(ctx,{r,color,pts}){
  ctx.save();
  ctx.globalCompositeOperation=color==='erase'?'destination-out':'source-atop';
  ctx.strokeStyle=ctx.fillStyle=color==='erase'?'black':color;
  ctx.lineWidth=r*2;
  ctx.lineJoin=ctx.lineCap='round';
  ctx.beginPath();
  if(pts.length===1){
    ctx.arc(...pts[0],r,0,Math.PI*2);ctx.fill();
  }else{
    ctx.moveTo(...pts[0]);
    for(const pt of pts.slice(1)) ctx.lineTo(...pt);
    ctx.stroke();
  }
  ctx.restore();
}
export function surface(layer,settings){
  const c=document.createElement('canvas');
  c.width=layer.source.width;c.height=layer.source.height;
  const ctx=c.getContext('2d');
  ctx.drawImage(layer.source,0,0);
  for(const s of settings.strokes) if(s.layer===layer.cfg.id) paint(ctx,s);
  return c;
}
export function applyProfile(renderer,p){
  const gl=renderer.gl;
  const changed=new Set([...(renderer.tune?.strokes??[]),...p.strokes].map(s=>s.layer));
  renderer.tune=p;
  for(const id of changed){
    const layer=renderer.layers.get(id);
    if(!layer) continue;
    gl.bindTexture(gl.TEXTURE_2D,layer.texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,surface(layer,p));
    gl.generateMipmap(gl.TEXTURE_2D);
  }
}
