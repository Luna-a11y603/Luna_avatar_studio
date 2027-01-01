// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// Times are monotonic milliseconds. Keep sensor and pointer clocks caller-owned.
export class ShakeDetector {
  constructor({threshold=6.5,minHits=2,windowMs=400,minGapMs=70,cooldownMs=2400,repeatMs=9000}={}){
    Object.assign(this,{threshold,minHits,windowMs,minGapMs,cooldownMs,repeatMs});
    this.last=-Infinity;
    this.reset();
  }
  reset(){this.hits=[];}
  feed(input,nowMs){
    if(!input||nowMs-this.last<this.cooldownMs) return null;
    const strength=Math.hypot(input.ax,input.ay);
    if(!Number.isFinite(strength)||strength<this.threshold) return null;
    this.hits=this.hits.filter(h=>nowMs-h.at<=this.windowMs);
    const prev=this.hits.at(-1);
    // Require a direction reversal or spacing between peaks so a single bump (e.g. setting the phone down) is ignored.
    if(prev){
      const reversed=input.ax*prev.ax+input.ay*prev.ay<0;
      if(!reversed&&nowMs-prev.at<this.minGapMs) return null;
    }
    this.hits.push({at:nowMs,ax:input.ax,ay:input.ay});
    if(this.hits.length<this.minHits) return null;
    const kind=nowMs-this.last<=this.repeatMs?'shy':'surprised';
    this.last=nowMs;
    this.reset();
    return kind;
  }
}

const pettable=new Set(['head','hair','ear','hat','ribbon','halo','accessory']);

// One pointer owns the gesture until release or cancellation. Distances are
// CSS pixels, while picture is passed through in the caller's coordinate space.
export class TouchGesture {
  constructor(callbacks={}){
    this.callbacks=callbacks;
    this.pointer=null;
  }
  get mode(){return this.pointer?.mode??null;}
  down({id,x,y,now,picture,part,side=this.callbacks.pickSide?.(picture),cheekable=part==='cheek'}){
    if(this.pointer) return null;
    this.pointer={id,x,y,startX:x,startY:y,start:now,picture,total:0,travel:0,
      cheekable:Boolean(cheekable),pressable:side==='left'||side==='right',pettable:pettable.has(part),mode:'pending'};
    return this.mode;
  }
  tick(now){
    const p=this.pointer;
    // Keep stationary touches under 400ms as normal taps; only drags (>=10px) or true long-presses (>=400ms) promote.
    if(p?.mode==='pending'&&p.pressable&&(now-p.start>=400||p.travel>=10)){
      p.mode='press';
      this.callbacks.onPressStart?.(p.picture);
    }
    return this.mode;
  }
  move({id,x,y,now,picture}){
    const p=this.pointer;
    if(!p||id!==p.id) return null;
    const dx=x-p.x,dy=y-p.y;
    p.total+=Math.hypot(dx,dy);
    p.travel=Math.max(p.travel,Math.hypot(x-p.startX,y-p.startY));
    p.x=x;p.y=y;
    if(p.mode==='pending'){
      if(p.cheekable&&p.travel>=10){
        p.mode='cheek';
        this.callbacks.onCheekStart?.(p.picture);
      }else if(this.tick(now)==='pending'&&p.pettable&&p.total>=14&&p.travel>=10) p.mode='pet';
    }
    if(p.mode==='cheek') this.callbacks.onCheekMove?.(picture);
    if(p.mode==='pet') this.callbacks.onPet?.({dx,dy,total:p.total,picture});
    if(p.mode==='press') this.callbacks.onPressMove?.(picture);
    return p.mode;
  }
  up({id,x,y,now,picture}){
    const p=this.pointer;
    if(!p||id!==p.id) return null;
    // Some platforms coalesce the last move into pointerup.
    if(x!==p.x||y!==p.y) this.move({id,x,y,now,picture});
    else this.tick(now);
    if(p.mode==='pending'&&p.travel<10&&now-p.start<400){
      this.pointer=null;
      this.callbacks.onTap?.({x,y,picture});
      return 'tap';
    }
    return this.finish(true);
  }
  cancel(id){
    if(!this.pointer||this.pointer.id!==id) return null;
    return this.finish(false);
  }
  finish(bounce){
    const {mode,total}=this.pointer;
    this.pointer=null;
    if(mode==='cheek') this.callbacks.onCheekEnd?.({bounce,total});
    if(mode==='press') this.callbacks.onPressEnd?.({bounce});
    if(mode==='pet') this.callbacks.onPetEnd?.({bounce,total});
    return mode==='pending'?null:mode;
  }
}
