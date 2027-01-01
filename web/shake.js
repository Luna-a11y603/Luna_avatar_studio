// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// Painted places that sway when touched. No DOM here. Motion values come from the Muse space.
import {zoneBounds} from './reactions.js';
import {evaluateMaskWeight,emptyMaskRegion} from './fluid/mask.js';
import Layers from './vendor/openoppai/layers.js';
export const shakeKey=id=>'luna.shake.v1.'+id;
export const sides=['left','right'];
const COLS=72,OMEGA=11,DAMP=1.6,LAST=3.4,OTHER=.65,REACH=.043,CAP=.072;
// Each touch in a row sways a little more, up to the fourth. Fifteen seconds without one starts over.
const STAGES=[1,49/44,54/44,58/44],RESTART=15;
// Touching the middle of a painted place sways that side without raising the stage.
const APEX=.35;
export const FALLOFF=2;
// How it moves: the three-layer model of the OpenOPPAI demo (web/vendor/openoppai, MIT, NyxYujin).
// The surface, the inside and the support are masses joined by springs, and the surface is drawn.
// The breathing and the sway of the body under it pull all three. The settings are the demo's defaults
// (stiffness 20, size 100 %), in pixels instead of rest radii. A tap is a push shared by the three masses,
// scaled so that the first swing is as large as the wave above. SQUASH keeps the volume: taller is narrower.
// The body itself does not lean when touched, as in the Muse space.
const K=98+20*5-55*(40-20)/39,SUPPORT=4.6,SIDE_K=.64*K,SIDE_DAMPING=5,STEP=1/300,SQUASH=.35;
// How strongly a shaken or tilted phone drives the three layers, relative to unit().
const ACCEL_GAIN=11,TILT_X=.34,TILT_Y=.24,TORQUE_GAIN=1,DRIVE_HOLD=.25,TILT_HOLD=.6;
// A finger held on a side squishes it a little down and inward (HOLD, in unit()) and then carries it along.
// PULL is how fast the masses follow, in 1/s. On release they are pushed back the other way, always by at
// least REBOUND, and further by REBOUND_DRAG of the distance held.
const HOLD=[.08,.28],PULL=20,PRESS_OTHER=.25,REBOUND=.7,REBOUND_DRAG=.6;
export const presets=Object.keys(Layers.presets);
export const PRESET='balanced';
// 'wave' is the earlier sway, kept to compare on /shake.html.
export const models=['layers','wave'];
const coefficients=(preset,calm)=>Layers.coefficients(K,Object.fromEntries(Layers.keys.map((key,i)=>[key,Layers.presets[preset][i]/100])),calm);
const rest=()=>({y:0,vy:0,core:0,coreV:0,baseY:0,baseV:0,x:0,vx:0,base:null,bv:[0,0]});
// Breathing alone moves it by a fraction of a pixel; that is not worth drawing every frame.
const slow=b=>Math.abs(b.vy)+Math.abs(b.vx)+Math.abs(b.coreV)+Math.abs(b.baseV)<3;
const still=b=>Math.abs(b.y)+Math.abs(b.x)+Math.abs(b.core)+Math.abs(b.baseY)<.3&&slow(b);
// Shorten a vector smoothly so that its length stays below the cap.
function limit(x,y,cap){
  const length=Math.hypot(x,y),k=length>1e-9?cap*Math.tanh(length/cap)/length:1;
  return [x*k,y*k];
}
// With a target, the masses follow the finger. The springs to the frame are cancelled at the target,
// so that they come to rest on it and not short of it.
function advance(b,c,dt,ax,ay,target=null){
  for(let left=dt;left>1e-9;left-=STEP){
    const h=Math.min(STEP,left);
    b.vy-=ay*h;b.coreV-=ay*h;b.baseV-=ay*h;
    if(target){
      const [tx,ty]=target,pull=(at,v,to)=>h*(PULL*PULL*(to-at)-2*PULL*v);
      b.vy+=pull(b.y,b.vy,ty)+h*c.membrane*ty/.3;
      b.coreV+=pull(b.core,b.coreV,ty);
      b.baseV+=pull(b.baseY,b.baseV,ty)+h*c.anchor*ty/.2;
      b.vx+=pull(b.x,b.vx,tx)+h*SIDE_K*tx;
    }
    Layers.advance(b,c,h,0,!!target,SUPPORT);
    b.vx-=h*(SIDE_K*b.x+SIDE_DAMPING*b.vx+ax);
    b.x+=h*b.vx;
  }
}
// The first swing of A·sin(ωt)·e^(−dt), and of the layers after a unit push.
const WAVE=Math.sin(Math.atan(OMEGA/DAMP))*Math.exp(-DAMP*Math.atan(OMEGA/DAMP)/OMEGA),peaks=new Map();
function peak(preset,calm){
  const key=preset+calm;
  if(!peaks.has(key)){
    const c=coefficients(preset,calm),b=rest();
    b.vy=b.coreV=b.baseV=1/c.mass;
    let most=0;
    for(let f=0;f<120;f++){advance(b,c,1/60,0,0);most=Math.max(most,Math.abs(b.y));}
    peaks.set(key,most);
  }
  return peaks.get(key);
}
// Which model this browser uses: ?shake=wave on the page, or the last choice on /shake.html.
export const modelKey='luna.shake.model';
export function chosenModel(){
  const asked=typeof location==='undefined'?null:new URLSearchParams(location.search).get('shake');
  if(models.includes(asked)) return asked;
  try{const saved=localStorage.getItem(modelKey);return models.includes(saved)?saved:models[0];}catch{return models[0];}
}

export const emptyShake=id=>({model:id,version:1,amount:100,falloff:FALLOFF,preset:PRESET,left:emptyMaskRegion(),right:emptyMaskRegion()});
function readRegion(input){
  if(!Array.isArray(input?.operations)||input.operations.length>300) throw Error('揺れる範囲の形式が違います');
  let count=0;
  return {baseFill:0,operations:input.operations.map(o=>{
    const size=o.kind==='stroke'?o.radius:o.kind==='polygon'?o.feather:NaN;
    if(!(size>0&&size<=.5)||!['add','subtract'].includes(o.operation)||!Array.isArray(o.points)||!o.points.length||(count+=o.points.length)>20000||
      o.points.some(p=>!Number.isFinite(p?.x)||!Number.isFinite(p?.y)||Math.abs(p.x)>2||Math.abs(p.y)>2)) throw Error('揺れる範囲の形式が違います');
    return {kind:o.kind,operation:o.operation,[o.kind==='stroke'?'radius':'feather']:size,points:o.points.map(({x,y})=>({x,y}))};
  })};
}
export function readShake(id,input){
  if(input?.model!==id||input.version!==1) throw Error('モデルまたは形式が違います');
  if(!Number.isFinite(input.amount)||input.amount<20||input.amount>160) throw Error('揺れの強さが範囲外です');
  // Files made before the setting existed sway as they did.
  const falloff=input.falloff??FALLOFF;
  if(!Number.isFinite(falloff)||falloff<1||falloff>3.5) throw Error('減衰の強さが範囲外です');
  const preset=input.preset??PRESET;
  if(!presets.includes(preset)) throw Error('揺れ方の種類が違います');
  return {model:id,version:1,amount:input.amount,falloff,preset,left:readRegion(input.left),right:readRegion(input.right)};
}

// An egg for one side: narrow above, toward the collarbone, and rounder below. In fractions of the picture.
function egg(cx,cy,rx,up,down){
  const points=[];
  for(let i=0;i<32;i++){
    const a=i/32*2*Math.PI,s=Math.sin(a);
    points.push({x:+(cx+rx*Math.cos(a)).toFixed(4),y:+(cy+(s<0?up:down)*s).toFixed(4)});
  }
  return {baseFill:0,operations:[{kind:'polygon',operation:'add',feather:.02,points}]};
}
// Where nothing is painted, both sides start as eggs over the chest of the touch zones, as in the Muse space.
export function chestShake(id,zones,[w,h]){
  const zone=zones?.find(z=>z.part==='chest');
  const chest=zone?.shapes?.[0]??(zone?zoneBounds(zone):null);
  if(!chest) return null;
  // The zone is a rough place to tap, so each side is nearly as wide as it and a little above its middle.
  const [cx,cy,rx,ry]=chest,y=(cy-ry*.2)/h,shape=dx=>egg((cx+dx*rx*.75)/w,y,rx*.85/w,ry*.8/h,ry*1.2/h);
  return {...emptyShake(id),left:shape(-1),right:shape(1)};
}
export const painted=config=>sides.some(s=>config[s].operations.some(o=>o.operation==='add'));

// Turn a painted region into how far each cell moves: nothing at the edge, most in the middle.
// The depth comes from the painted shape, so whatever lies outside it stays perfectly still.
// A larger falloff keeps the movement nearer the middle.
export function depthMap(region,[w,h],falloff=FALLOFF){
  const cols=COLS,rows=Math.round(COLS*h/w),short=Math.min(w,h),map=new Float32Array(cols*rows);
  if(!region.operations.length) return {cols,rows,map,radius:0};
  for(let y=0;y<rows;y++) for(let x=0;x<cols;x++)
    map[y*cols+x]=evaluateMaskWeight(region,{x:(x+.5)/cols,y:(y+.5)/rows},w/short,h/short)>.5?1e6:0;
  const near=(i,x,y,dx,dy,d)=>{
    const X=x+dx,Y=y+dy;
    // The border of the picture is not an edge of the shape.
    if(X>=0&&Y>=0&&X<cols&&Y<rows) map[i]=Math.min(map[i],map[Y*cols+X]+d);
  };
  for(let y=0;y<rows;y++) for(let x=0;x<cols;x++){const i=y*cols+x;if(map[i]){near(i,x,y,-1,0,1);near(i,x,y,0,-1,1);near(i,x,y,-1,-1,1.414);near(i,x,y,1,-1,1.414);}}
  for(let y=rows-1;y>=0;y--) for(let x=cols-1;x>=0;x--){const i=y*cols+x;if(map[i]){near(i,x,y,1,0,1);near(i,x,y,0,1,1);near(i,x,y,1,1,1.414);near(i,x,y,-1,1,1.414);}}
  let most=0;
  for(const v of map) if(v<1e5) most=Math.max(most,v);
  if(!most) return {cols,rows,map:map.fill(0),radius:0};
  for(let i=0;i<map.length;i++){const r=1-Math.min(1,map[i]/most);map[i]=map[i]?(1-r*r)**falloff:0;}
  // The middle: where it moves most, and how far the shape reaches from there.
  let sum=0,sx=0,sy=0,x0=cols,x1=-1,y0=rows,y1=-1;
  for(let y=0;y<rows;y++) for(let x=0;x<cols;x++){
    const v=map[y*cols+x];if(v<=.04) continue;
    sum+=v;sx+=v*(x+.5)/cols;sy+=v*(y+.5)/rows;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
  }
  const apex=sum?{x:sx/sum,y:sy/sum,rx:APEX*(x1-x0+1)/cols/2,ry:APEX*(y1-y0+1)/rows/2}:null;
  return {cols,rows,map,radius:most*w/cols,apex};
}
export function sample({cols,rows,map},x,y){
  const gx=x*cols-.5,gy=y*rows-.5,a=Math.floor(gx),b=Math.floor(gy),s=gx-a,t=gy-b;
  const at=(i,j)=>i<0||j<0||i>=cols||j>=rows?0:map[j*cols+i];
  return (at(a,b)*(1-s)+at(a+1,b)*s)*(1-t)+(at(a,b+1)*(1-s)+at(a+1,b+1)*s)*t;
}

// Used by the renderer in place of the studio's automatic sway.
export class Shake {
  constructor(size,config,{calm=false,model=models[0]}={}){this.size=size;this.calm=calm;this.time=0;this.hits=[];this.stage=0;this.touched=-Infinity;this.device=null;this.settled=true;this.model=model;this.set(config);}
  get model(){return this._model;}
  set model(name){
    this._model=models.includes(name)?name:models[0];
    this.state=sides.map(rest);
    this.device=null;this.pressed=null;this.settled=true;
  }
  get stateful(){return this.model==='layers';}
  get preset(){return presets.includes(this.config?.preset)?this.config.preset:PRESET;}
  set(config){
    this.config=config;this.pressed=null;
    this.maps=sides.map(side=>depthMap(config[side],this.size,config.falloff));
    this.weights=new WeakMap();
  }
  get painted(){return this.maps.some(m=>m.radius>0);}
  get active(){return this.hits.length>0||!!this.pressed||this.stateful&&(!this.settled||this.state.some(b=>!slow(b)));}
  // External acceleration from a phone's motion sensor (m/s², canvas +x right / +y down),
  // gravity tilt in [-1, 1], and in-plane angular acceleration (rad/s²).
  drive(input){
    if(!input){
      this.device=null;
      if(this.stateful&&this.state.some(b=>!still(b))) this.settled=false;
      return;
    }
    if(!this.painted||!this.stateful) return;
    const num=v=>Number.isFinite(v)?v:0;
    const ax=num(input.ax),ay=num(input.ay),tiltX=Math.max(-1,Math.min(1,num(input.tiltX))),tiltY=Math.max(-1,Math.min(0,num(input.tiltY))),torque=num(input.torque);
    const prev=this.device;
    if(Math.abs(ax)+Math.abs(ay)+Math.abs(torque)>0||Math.abs(tiltX-(prev?.tiltX??0))+Math.abs(tiltY-(prev?.tiltY??0))>.005)
      this.settled=false;
    this.device={ax,ay,tiltX,tiltY,torque,at:this.time};
  }
  sideAt(x,y){
    const [l,r]=this.maps.map(m=>sample(m,x/this.size[0],y/this.size[1]));
    return Math.max(l,r)<.04?null:l>=r?'left':'right';
  }
  // The side whose middle is at a point of the picture, or null.
  apexAt(x,y){
    const fx=x/this.size[0],fy=y/this.size[1];
    return sides.find((s,i)=>{const a=this.maps[i].apex;return a&&((fx-a.x)/a.rx)**2+((fy-a.y)/a.ry)**2<=1;})??null;
  }
  hit(side,{apex=false}={}){
    if(!this.painted) return;
    if(this.time-this.touched>RESTART) this.stage=0;
    if(!apex||!this.stage) this.stage=Math.min(STAGES.length,this.stage+1);
    this.touched=this.time;
    this.push({at:this.time,side,stage:this.stage});
  }
  push(hit){
    this.hits.push(hit);
    if(this.hits.length>12) this.hits.shift();
    if(!this.stateful) return;
    // A tap gives both sides a push, so that they start like the wave above.
    const unit=this.unit()*STAGES[hit.stage-1];
    this.state.forEach((s,i)=>{
      const size=unit*(hit.side===sides[i]?1:OTHER);
      const c=coefficients(this.preset,this.calm),kick=size*WAVE/peak(this.preset,this.calm),delta=kick/c.mass;
      s.vy+=delta;s.coreV+=delta;s.baseV+=delta;s.vx+=(i?1:-1)*kick*.075;
    });
  }
  unit(){return this.size[0]*REACH*this.config.amount/100*(this.calm?.25:1);}
  cap(i){return Math.max(1e-6,Math.min(this.size[0]*CAP*Math.max(1,this.config.amount/100),this.maps[i].radius*.5));}
  // Touching inside a painted place moves it, and the other side a little less.
  touch(x,y){
    const apex=this.apexAt(x,y),side=apex??this.sideAt(x,y);
    if(side) this.hit(side,{apex:!!apex});
    return side;
  }
  // Hold a side with a finger, carry it along, and let go. This is not a tap: no hit, no stage.
  pressStart(x,y){
    if(!this.stateful||!this.painted) return null;
    const side=this.sideAt(x,y);
    if(!side) return null;
    this.pressed={side,startX:x,startY:y,dx:0,dy:0};
    this.settled=false;
    return side;
  }
  pressMove(x,y){
    const p=this.pressed;
    if(!p||!Number.isFinite(x)||!Number.isFinite(y)) return;
    [p.dx,p.dy]=limit(x-p.startX,y-p.startY,this.cap(sides.indexOf(p.side)));
    this.settled=false;
  }
  pressEnd({bounce=true}={}){
    if(!this.pressed) return;
    const targets=sides.map((_,i)=>this.pressTarget(i));
    if(bounce){
      const unit=this.unit(),c=coefficients(this.preset,this.calm),gain=this.calm?.25:1;
      this.state.forEach((b,i)=>{
        const [x,y]=targets[i],length=Math.hypot(x,y),least=REBOUND*unit*(this.pressed.side===sides[i]?1:PRESS_OTHER);
        const size=least+REBOUND_DRAG*length*gain,[ux,uy]=length>1e-6?[x/length,y/length]:[0,1];
        const kick=size*uy*WAVE/peak(this.preset,this.calm)/c.mass;
        b.vy-=kick;b.coreV-=kick;b.baseV-=kick;b.vx-=size*ux*Math.sqrt(SIDE_K);
      });
    }
    this.pressed=null;this.settled=false;
  }
  // Where the finger holds a side: the squish and the drag, together never past the cap.
  pressTarget(i){
    const p=this.pressed,share=p.side===sides[i]?1:PRESS_OTHER,unit=this.unit();
    return limit(share*(p.dx+(i?-1:1)*HOLD[0]*unit),share*(p.dy+HOLD[1]*unit),this.cap(i));
  }
  // [x, y] of both sides now, in pixels of the picture.
  offsets(){
    const unit=this.unit();
    return sides.map((side,i)=>{
      let x=0,y=0;
      for(const hit of this.hits){
        const t=this.time-hit.at,size=unit*STAGES[hit.stage-1]*(hit.side===side?1:OTHER)*Math.exp(-DAMP*t);
        y+=size*Math.sin(OMEGA*t);
        x+=(i?1:-1)*size*.25*(Math.sin(OMEGA*t-1.2)+Math.sin(1.2)*Math.exp(-OMEGA*t));
      }
      // Quick taps add up, but the picture must never fold over itself.
      const cap=this.cap(i),soft=v=>cap*Math.tanh(v/cap);
      return [soft(x),soft(y)];
    });
  }
  // The layers, pulled by the body's acceleration and optionally by the phone's motion.
  layers(dt,body){
    const c=coefficients(this.preset,this.calm),gain=this.calm?.25:1,unit=this.unit();
    const dev=this.device,age=dev?this.time-dev.at:Infinity;
    const fresh=age<=DRIVE_HOLD,tilted=age<=TILT_HOLD;
    const dax=fresh?dev.ax*unit*ACCEL_GAIN:0,day=fresh?dev.ay*unit*ACCEL_GAIN:0,dtorque=fresh?dev.torque*unit*TORQUE_GAIN:0;
    const tiltX=tilted?dev.tiltX:0,tiltY=tilted?dev.tiltY:0;
    if(dev&&!tilted) this.device=null;
    const axTilt=-SIDE_K*(tiltX*unit*TILT_X),ayTilt=-K*1.4*(tiltY*unit*TILT_Y);
    const hasForce=Math.abs(dax)+Math.abs(day)+Math.abs(dtorque)>0,hasTilt=Math.abs(tiltX)+Math.abs(tiltY)>1e-4;
    let allSettled=true;
    this.state.forEach((b,i)=>{
      const [bx,by]=body??[0,0],prevX=b.x,prevY=b.y;
      let ax=0,ay=0;
      if(b.base&&dt>0){
        const vx=(bx-b.base[0])/dt,vy=(by-b.base[1])/dt;
        ax=(vx-b.bv[0])/dt*gain;ay=(vy-b.bv[1])/dt*gain;b.bv=[vx,vy];
      }
      b.base=[bx,by];
      advance(b,c,dt,ax+dax+axTilt,ay+day+ayTilt+(i?-dtorque:dtorque),this.pressed&&this.pressTarget(i));
      if(this.pressed) allSettled=false;
      else if(!this.hits.length&&!hasForce&&!hasTilt&&still(b)){
        this.state[i]={...rest(),base:b.base,bv:b.bv};
      }else if(hasForce||!slow(b)||(hasTilt?dt>0&&Math.abs(b.x-prevX)+Math.abs(b.y-prevY)>=.05:!still(b))){
        allSettled=false;
      }
    });
    this.settled=!this.hits.length&&!hasForce&&allSettled;
    return this.state.map((b,i)=>{const cap=this.cap(i);return [cap*Math.tanh(b.x/cap),cap*Math.tanh(b.y/cap)];});
  }
  step(dt,body){
    this.time+=dt;
    if(this.stateful){
      this.hits=this.hits.filter(h=>this.time-h.at<LAST);
      const now=this.layers(dt,body);
      const visible=now.some(([x,y])=>Math.abs(x)>=.25||Math.abs(y)>=.25);
      this.now=this.active||visible?now:null;
      return;
    }
    this.hits=this.hits.filter(h=>this.time-h.at<LAST);
    // Fade the very end, so that the last hit does not stop with a jump.
    const fade=this.active?Math.min(1,(LAST-this.time+this.hits.at(-1).at)/.4):0;
    this.now=this.active?this.offsets().map(o=>o.map(v=>v*fade)):null;
  }
  apply(layer){
    if(!this.now) return;
    let list=this.weights.get(layer);
    if(!list){
      list=[];
      const base=layer.basePos,[w,h]=this.size;
      for(let i=0;i<base.length;i+=2){
        const [l,r]=this.maps.map(m=>sample(m,base[i]/w,base[i+1]/h));
        // How far across from each middle, for keeping the volume.
        if(l||r) list.push([i,l,r,...this.maps.map(m=>m.apex?base[i]-m.apex.x*w:0)]);
      }
      this.weights.set(layer,list);
    }
    const [[lx,ly],[rx,ry]]=this.now,out=layer.deformedPos;
    // Pulled down it grows taller and narrower, pushed up shorter and wider.
    const [sl,sr]=this.stateful?this.maps.map((m,j)=>m.radius?-SQUASH*Math.tanh(this.now[j][1]/m.radius):0):[0,0];
    for(const [i,l,r,dl,dr] of list){
      // Where both sides overlap, share the movement instead of adding it up.
      const k=1/Math.max(1,l+r);
      out[i]+=(l*(lx+dl*sl)+r*(rx+dr*sr))*k;out[i+1]+=(l*ly+r*ry)*k;
    }
  }
}

// The user's own settings win over the file that comes with the model, and that over the eggs on the chest.
export async function loadShake(id,{zones,size}={}){
  const saved=localStorage.getItem(shakeKey(id));
  if(saved) return readShake(id,JSON.parse(saved));
  return sharedShake(id,{zones,size});
}
export async function sharedShake(id,{zones,size}={}){
  const res=await fetch('/shake/'+id+'.json',{cache:'no-store'});
  if(res.ok) return readShake(id,await res.json());
  return (size&&chestShake(id,zones,size))||emptyShake(id);
}
