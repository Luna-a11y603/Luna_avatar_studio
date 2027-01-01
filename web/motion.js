// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// Drives a character that lives on a page: breathing, blinking, gaze, expressions and speech.
const base={happyL:0,happyR:0,mouthSmile:0,blush:0,surprised:0,sleepy:0,tilt:0,down:0};
const faces={
  neutral:{},
  happy:{happyL:1,happyR:1,mouthSmile:1,blush:.6,tilt:.08},
  shy:{mouthSmile:.35,blush:1,sleepy:.16,tilt:.14,down:.1},
  surprised:{blush:.2,surprised:1,down:-.08},
  sleepy:{mouthSmile:.15,blush:.3,sleepy:1,tilt:.18,down:.22},
  wink:{happyL:1,mouthSmile:.85,blush:.45,tilt:-.22},
  // Feelings without a picture of their own: the way the head is held shows them.
  laugh:{happyL:1,happyR:1,mouthSmile:1,blush:.4,tilt:-.1,down:-.06},
  sad:{tilt:.16,down:.26},
  angry:{tilt:-.08,down:.1},
  thinking:{tilt:.16,down:-.08},
  troubled:{blush:.15,tilt:.2,down:.12},
  // Used by strong phone shakes: visible eye/mouth/blush change without tilting the head.
  flustered:{blush:1,sleepy:.65,mouthSmile:.35}
};
const clamp=v=>Math.max(-1,Math.min(1,v));
export class Motion {
  constructor(renderer,lip,{dozeAfterMs=45000,dozeRampMs=12000}={}){
    this.dozeAfterMs=dozeAfterMs;this.dozeRampMs=dozeRampMs;
    this.idleSec=0;this.drowsy=0;this.breathPhase=0;this.blinkHold=0;
    this.r=renderer;this.lip=lip;this.face={...base};
    this.expression='neutral';this.faceUntil=0;
    this.gaze=[0,0];this.gazeUntil=0;
    this.petUntil=0;this.petDepth=0;this.cheekUntil=0;
    this.startleUntil=0;this.startleBlush=.2;this.gaspScale=.38;
    this.blinkIn=1.6;this.blink=-1;this.gazeBlinkAt=-Infinity;
    this.calm=matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  get dozing(){return this.drowsy>=.35;}
  wake({startled=false}={}){
    const wasDozing=this.dozing,deep=this.drowsy>=.7;
    this.idleSec=0;this.drowsy=0;
    if(wasDozing){
      this.blink=-1;this.blinkIn=2;
      const p=this.r.params;
      p.blinkL=p.blinkR=p.sleepy=this.face.sleepy=0;
      if(startled){
        this.express('surprised',900);
        this.startleUntil=performance.now()+(deep?700:550);
        this.startleBlush=deep?.45:.2;
        this.gaspScale=.55;
      }
    }
    return wasDozing;
  }
  nudge(x){
    this.wake();
    if(this.calm) return;
    this.tapAt=performance.now();
    this.tapSide=clamp(x*2);
  }
  cheek(){
    this.wake({startled:false});
    this.cheekUntil=performance.now()+260;
    this.gazeUntil=0;this.petUntil=0;this.gasp=false;
  }
  pet(){
    this.wake({startled:false});
    this.petUntil=performance.now()+320;
    this.gazeUntil=0;
  }
  shaken(kind='surprised'){
    this.petUntil=0;
    this.gazeUntil=0;
    if(kind==='shy'){
      this.express('flustered',1800);
    }else{
      this.express('surprised',1600);
      this.gaspScale=.65;
    }
  }
  look(x,y,ms){
    const now=performance.now();
    const nx=clamp(x),ny=clamp(y);
    const jump=Math.hypot(nx-this.gaze[0],ny-this.gaze[1]);
    this.wake();
    this.gaze=[nx,ny];this.gazeUntil=now+ms;
    // Large gaze shifts often trigger a natural gaze-evoked blink (Ruhland 2014).
    if(!this.calm&&jump>=0.85&&this.blink<0&&now-this.gazeBlinkAt>1800&&this.face.happyL<.3&&this.face.happyR<.3){
      this.blink=0;this.blinkHold=0;this.gazeBlinkAt=now;
      this.blinkIn=2.6+Math.random()*3.2;
    }
  }
  express(name,ms){this.wake();this.expression=faces[name]?name:'neutral';this.gasp=true;this.gaspScale=.38;this.faceUntil=performance.now()+ms;}
  hold(ms){this.faceUntil=Math.max(this.faceUntil,performance.now()+ms);}
  get speaking(){return this.lip.isPlaying||this.lip.demoActive;}
  get busy(){const now=performance.now();return (this.drowsy>0&&this.drowsy<.99)||this.speaking||this.petUntil>now||this.cheekUntil>now||this.petDepth>.02||this.gazeUntil>now||this.faceUntil>now;}
  step(now,dt){
    const t=now/1000,p=this.r.params,still=this.calm?0:1,ease=k=>1-Math.exp(-k*dt);
    const looking=this.gazeUntil>now,[gx,gy]=this.gaze;
    const expressing=this.faceUntil>now||this.speaking;
    if(this.dozeAfterMs<=0||expressing||looking||this.petUntil>now||this.cheekUntil>now){
      this.wake();
    }else{
      // Measure idle time in frame deltas, independent of the clock origin.
      this.idleSec+=dt;
      const elapsed=this.idleSec-this.dozeAfterMs/1000;
      this.drowsy=elapsed<0?0:this.dozeRampMs>0?Math.min(1,elapsed*1000/this.dozeRampMs):1;
    }
    const d=this.drowsy;
    this.breathPhase+=dt*(1.65-.55*d);
    p.physicsScale=this.calm?.25:1;p.breathScale=this.calm?.3:1+.12*d;
    p.breath=.5+.5*Math.sin(this.breathPhase);

    // Saccadic eye tracking leads head rotation by ~30-50ms (eye ease 20 vs head ease 7.5).
    const eyeEase=ease(looking?20:10);
    p.eyeX+=((looking?gx*.9:still*Math.sin(t*.72+.5)*.2)-p.eyeX)*eyeEase;
    p.eyeY+=((looking?gy*.75:still*Math.cos(t*.58)*.1)+.16*d-p.eyeY)*eyeEase;

    const want={...base,...(expressing?faces[this.expression]:{})},f=this.face;
    // Brief startled wake-up stays visible even when a tap line immediately sets its own expression.
    if(now<this.startleUntil) Object.assign(want,{happyL:0,happyR:0,mouthSmile:0,blush:this.startleBlush,surprised:1,sleepy:0,tilt:0,down:-.08});
    if(now<this.petUntil){
      this.petDepth=Math.min(1,this.petDepth+dt/2.5);
      const happy=.85+.15*this.petDepth;
      Object.assign(want,{happyL:happy,happyR:happy,blush:.55+.45*this.petDepth,surprised:0,sleepy:0,tilt:0,down:0});
      if(!this.speaking) want.mouthSmile=.7+.25*this.petDepth;
    }else{
      this.petDepth=Math.max(0,this.petDepth-dt/3);
      if(this.petDepth>.02) want.blush=Math.max(want.blush,.45*this.petDepth);
    }
    if(now<this.cheekUntil) Object.assign(want,{blush:.9,sleepy:.35,happyL:0,happyR:0,surprised:.25,tilt:0,down:0});
    want.sleepy=Math.max(want.sleepy,.72*d);
    want.down+=.08*d*still;
    for(const k in f) f[k]+=(want[k]-f[k])*ease(11);
    for(const k of ['happyL','happyR','mouthSmile','blush','surprised','sleepy']) p[k]=f[k];

    // A short nod with a smaller rebound. Restart on repeated taps.
    const age=(now-this.tapAt)/1000;
    const nod=age>=0&&age<1 ? Math.exp(-5*age)*Math.sin(14*age) : 0;
    const hx=still*(Math.sin(t*.55)*.1+Math.sin(t*1.15)*.04)+(looking?gx*.38:0);
    const hy=still*Math.sin(t*.42+1)*.06+(looking?gy*.28:0)+f.down+.32*nod;
    const hz=still*(Math.sin(t*.48+.4)*.13+Math.sin(t*1.05)*.04)+(looking?gx*.18:0)+f.tilt-.24*nod*(this.tapSide??0);
    p.headX+=(clamp(hx)-p.headX)*ease(7.5);
    p.headY+=(clamp(hy)-p.headY)*ease(7.5);
    p.headZ+=(clamp(hz)-p.headZ)*ease(7.5);

    let shut=0;
    if(this.blink<0&&(this.blinkIn-=dt)<=0){
      this.blink=0;
      const baseGap=this.speaking?2.0+Math.random()*2.8:2.6+Math.random()*3.6;
      this.blinkIn=Math.random()<.14?.24+Math.random()*.10:baseGap;
      this.blinkHold=d>.5&&Math.random()<.3?.4:0;
    }
    if(this.blink>=0){
      // Human blink kinematics (Kwon 2013 / Trutoiu 2011): fast closing (~70ms),
      // full closure hold (~45ms), and slower asymptotically converging opening (~135ms).
      const duration=d>.5?.45:f.sleepy>.5?.36:.25;
      this.blink+=dt/duration;
      const b=this.blink,closeEnd=.28,reopen=.46+this.blinkHold;
      if(b>=1+this.blinkHold) this.blink=-1;
      else if(b<closeEnd){const u=b/closeEnd;shut=1-(1-u)*(1-u);}
      else if(b<reopen) shut=1;
      else{const u=(b-reopen)/(1-.46);shut=Math.pow(Math.max(0,1-u),2.2);}
    }
    p.blinkL=p.blinkR=shut;

    const lip=this.lip.update(dt);
    // A surprised mouth hangs open only until the words come.
    if(this.speaking) this.gasp=false;
    const gasp=this.gasp?f.surprised*this.gaspScale:0;
    p.mouthOpen=Math.max(lip.mouthOpen,gasp);
    p.mouthRound=gasp>lip.mouthOpen?.8:lip.mouthRound;
  }
}
