// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// A cheek that can be pinched and pulled, and snaps back when let go. No DOM here, so the Muse space can use it too.
// Everything is in the pixels of the original picture; layers are weighted by where they rest, so the pinch follows the pose.
import {inside,inZone,zoneBounds} from './reactions.js';

// REACH is the radius of the pinch in eye gaps, PULL the furthest it stretches in radii: short enough never to fold the mesh.
const REACH=.44,MIN_REACH=40,PULL=.24,CALM=.35,SQUEEZE=.22;
// Around these places nothing moves up to the first distance, and everything from the second, in eye gaps.
const EYE=[.30,.48],MOUTH=[.24,.42];
// [omega, zeta] while held and after release, and how hard the release throws it back, in 1/omega.
const HELD=[24,1],FREE=[17,.32],KICK=.6,STEP=1/240,LONGEST=.25;
// Include head_face (19-part default model) and eye overlay skin borders so no seam opens while safeMask keeps eyes still.
const LAYERS=new Set(['body','head_face','face','blush_extra','eye_mask','eyes_sclera','eyes_half','eyes_closed','eyes_happy','iris_left','iris_right']);
const smooth=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t);};

export class Cheek {
  constructor(size,pivots,zones=[],{calm=false}={}){
    const {eyeLeft,eyeRight,mouth}=pivots??{};
    const gap=eyeLeft&&eyeRight?Math.hypot(eyeRight[0]-eyeLeft[0],eyeRight[1]-eyeLeft[1]):0;
    this.eyeGap=gap||size[0]*.14;
    this.R=Math.max(MIN_REACH,REACH*this.eyeGap);
    // On a tiny face the radius stops shrinking but the guards do not, so the pull is measured by the face.
    this.cap=Math.min(this.R,REACH*this.eyeGap)*PULL*(calm?CALM:1);
    this.guards=[[eyeLeft,EYE],[eyeRight,EYE],[mouth,MOUTH]].filter(([at])=>at)
      .map(([[x,y],[near,far]])=>[x,y,near*this.eyeGap,far*this.eyeGap]);
    const own=zones?.find(z=>z.part==='cheek')??null;
    this.zone=own&&(own.shapes?.length||own.strokes?.length)?own:null;
    const fallback=this.zone&&!this.zone.shapes?.length?zoneBounds(this.zone):null;
    this.shapes=own?.shapes?.length?own.shapes:fallback?[fallback]:this.guess(eyeLeft,eyeRight,mouth);
    this.dragging=false;
    this.now=null;
    this.ax=this.ay=0;
    this.rest();
    this.weights=new WeakMap();
  }

  // Below each eye and a little outside it, for pictures without a cheek zone.
  guess(left,right,mouth){
    if(!left||!right||!mouth) return [];
    const g=this.eyeGap;
    return [[left,-1],[right,1]].map(([[x,y],side])=>[x+side*.12*g,(y+mouth[1])/2+.08*g,.28*g,.24*g]);
  }

  rest(){this.x=this.y=this.vx=this.vy=this.tx=this.ty=0;}

  // 0 on the eyes and the mouth, 1 away from them.
  safeMask(x,y){
    let k=1;
    for(const [cx,cy,near,far] of this.guards) k*=smooth((Math.hypot(x-cx,y-cy)-near)/(far-near));
    return k;
  }

  contains(x,y){return (this.zone?inZone(this.zone,x,y):this.shapes.some(s=>inside(s,x,y)))&&this.safeMask(x,y)>.05;}

  start(x,y){
    if(!this.contains(x,y)) return false;
    // Caught again in mid-bounce it carries on from there, but the bounce does not jump to the other cheek.
    if(Math.hypot(x-this.ax,y-this.ay)>this.R/2){this.rest();this.now=null;}
    this.ax=x;this.ay=y;
    this.tx=this.ty=0;
    this.dragging=true;
    this.weights=new WeakMap();
    return true;
  }

  move(x,y){
    if(!this.dragging||!Number.isFinite(x)||!Number.isFinite(y)) return;
    const dx=x-this.ax,dy=y-this.ay,length=Math.hypot(dx,dy);
    const k=length>1e-9?this.cap*Math.tanh(length/this.cap)/length:0;
    this.tx=dx*k;this.ty=dy*k;
  }

  end({bounce=true}={}){
    if(!this.dragging) return;
    this.dragging=false;
    this.tx=this.ty=0;
    if(bounce&&Math.hypot(this.x,this.y)>1){
      this.vx-=KICK*FREE[0]*this.x;
      this.vy-=KICK*FREE[0]*this.y;
    }
  }

  get active(){return this.dragging||this.now!==null;}

  step(dt){
    if(!this.active||!(dt>0)) return;
    const [omega,zeta]=this.dragging?HELD:FREE,time=Math.min(dt,LONGEST),n=Math.ceil(time/STEP),h=time/n;
    for(let i=0;i<n;i++){
      this.vx+=h*(omega*omega*(this.tx-this.x)-2*zeta*omega*this.vx);
      this.vy+=h*(omega*omega*(this.ty-this.y)-2*zeta*omega*this.vy);
      this.x+=h*this.vx;
      this.y+=h*this.vy;
    }
    if(!this.dragging&&Math.hypot(this.x,this.y)<.2&&Math.hypot(this.vx,this.vy)<2){
      this.rest();
      this.now=null;
      return;
    }
    const {cap}=this,x=cap*Math.tanh(this.x/cap),y=cap*Math.tanh(this.y/cap);
    // Both axes at their limit would be longer than the cap on a diagonal.
    const k=Math.min(1,cap/Math.max(1e-9,Math.hypot(x,y)));
    this.now=[x*k,y*k];
  }

  // The vertices near the pinch: [index, weight, place from the anchor in radii].
  reach(layer){
    const {basePos:base}=layer,list=[];
    for(let i=0;i<base.length;i+=2){
      const px=(base[i]-this.ax)/this.R,py=(base[i+1]-this.ay)/this.R,r=px*px+py*py;
      if(r>=1) continue;
      const w=(1-r)**2*this.safeMask(base[i],base[i+1]);
      if(w>0) list.push([i,w,px,py]);
    }
    return list;
  }

  apply(layer){
    if(!this.now||!LAYERS.has(layer.cfg?.id)) return;
    const [ox,oy]=this.now,length=Math.hypot(ox,oy);
    if(length<1e-6) return;
    let list=this.weights.get(layer);
    if(!list) this.weights.set(layer,list=this.reach(layer));
    // Pulled out it gets narrower across the pull, which keeps its volume.
    const nx=-oy/length,ny=ox/length,out=layer.deformedPos;
    for(const [i,w,px,py] of list){
      const across=-SQUEEZE*length*(px*nx+py*ny);
      out[i]+=w*(ox+across*nx);
      out[i+1]+=w*(oy+across*ny);
    }
  }
}
