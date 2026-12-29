// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// Painted places that sway when touched. No DOM here. Motion values come from the Muse space.
import {evaluateMaskWeight,emptyMaskRegion} from './fluid/mask.js';
export const shakeKey=id=>'luna.shake.v1.'+id;
export const sides=['left','right'];
const COLS=72,OMEGA=11,DAMP=1.6,LAST=3.4,OTHER=.65,REACH=.043,CAP=.072;
// Each touch in a row sways a little more, up to the fourth. Fifteen seconds without one starts over.
const STAGES=[1,49/44,54/44,58/44],RESTART=15;
// Touching the middle of a painted place sways that side without raising the stage.
const APEX=.35;
export const FALLOFF=2;

export const emptyShake=id=>({model:id,version:1,amount:100,falloff:FALLOFF,left:emptyMaskRegion(),right:emptyMaskRegion()});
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
  return {model:id,version:1,amount:input.amount,falloff,left:readRegion(input.left),right:readRegion(input.right)};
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
  const chest=zones?.find(z=>z.part==='chest')?.shapes[0];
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
  constructor(size,config,{calm=false,lean=true}={}){this.size=size;this.calm=calm;this.lean=lean&&!calm;this.time=0;this.hits=[];this.stage=0;this.touched=-Infinity;this.set(config);}
  set(config){
    this.config=config;
    this.maps=sides.map(side=>depthMap(config[side],this.size,config.falloff));
    this.weights=new WeakMap();
  }
  get painted(){return this.maps.some(m=>m.radius>0);}
  get active(){return this.hits.length>0;}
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
    this.hits.push({at:this.time,side,stage:this.stage});
    if(this.hits.length>12) this.hits.shift();
  }
  // Touching inside a painted place moves it, and the other side a little less.
  touch(x,y){
    const apex=this.apexAt(x,y),side=apex??this.sideAt(x,y);
    if(side) this.hit(side,{apex:!!apex});
    return side;
  }
  // [x, y] of both sides now, in pixels of the picture.
  offsets(){
    const amount=this.config.amount/100,unit=this.size[0]*REACH*amount*(this.calm?.25:1);
    return sides.map((side,i)=>{
      let x=0,y=0;
      for(const hit of this.hits){
        const t=this.time-hit.at,size=unit*STAGES[hit.stage-1]*(hit.side===side?1:OTHER)*Math.exp(-DAMP*t);
        y+=size*Math.sin(OMEGA*t);
        x+=(i?1:-1)*size*.25*(Math.sin(OMEGA*t-1.2)+Math.sin(1.2)*Math.exp(-OMEGA*t));
      }
      // Quick taps add up, but the picture must never fold over itself.
      const cap=Math.max(1e-6,Math.min(this.size[0]*CAP*Math.max(1,amount),this.maps[i].radius*.5)),soft=v=>cap*Math.tanh(v/cap);
      return [soft(x),soft(y)];
    });
  }
  // The body leans toward the touched side, goes a little past and comes back, in radians.
  leaning(){
    let tilt=0;
    if(this.lean) for(const hit of this.hits){
      const t=this.time-hit.at,deg=(hit.side==='right'?1:-1)*(.34+.13*hit.stage);
      tilt+=deg*(1-Math.exp(-t/.09))*Math.exp(-2.2*t)*Math.cos(4.5*t);
    }
    return tilt*Math.PI/180;
  }
  step(dt){
    this.time+=dt;
    this.hits=this.hits.filter(h=>this.time-h.at<LAST);
    // Fade the very end, so that the last hit does not stop with a jump.
    const fade=this.active?Math.min(1,(LAST-this.time+this.hits.at(-1).at)/.4):0;
    this.now=this.active?this.offsets().map(o=>o.map(v=>v*fade)):null;
    this.tilt=this.active?this.leaning()*fade:0;
  }
  apply(layer){
    if(!this.now) return;
    let list=this.weights.get(layer);
    if(!list){
      list=[];
      const base=layer.basePos,[w,h]=this.size;
      for(let i=0;i<base.length;i+=2){
        const [l,r]=this.maps.map(m=>sample(m,base[i]/w,base[i+1]/h));
        if(l||r) list.push([i,l,r]);
      }
      this.weights.set(layer,list);
    }
    const [[lx,ly],[rx,ry]]=this.now,out=layer.deformedPos;
    for(const [i,l,r] of list){
      // Where both sides overlap, share the movement instead of adding it up.
      const k=1/Math.max(1,l+r);
      out[i]+=(l*lx+r*rx)*k;out[i+1]+=(l*ly+r*ry)*k;
    }
    if(!this.tilt) return;
    // Lean the whole picture about the middle of its bottom edge.
    const c=Math.cos(this.tilt),s=Math.sin(this.tilt),px=this.size[0]/2,py=this.size[1];
    for(let i=0;i<out.length;i+=2){
      const dx=out[i]-px,dy=out[i+1]-py;
      out[i]=px+dx*c-dy*s;out[i+1]=py+dx*s+dy*c;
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
