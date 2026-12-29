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
  troubled:{blush:.15,tilt:.2,down:.12}
};
const clamp=v=>Math.max(-1,Math.min(1,v));
export class Motion {
  constructor(renderer,lip){
    this.r=renderer;this.lip=lip;this.face={...base};
    this.expression='neutral';this.faceUntil=0;
    this.gaze=[0,0];this.gazeUntil=0;
    this.blinkIn=1.6;this.blink=-1;
    this.calm=matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  nudge(x){
    if(this.calm) return;
    this.tapAt=performance.now();
    this.tapSide=clamp(x*2);
  }
  look(x,y,ms){this.gaze=[clamp(x),clamp(y)];this.gazeUntil=performance.now()+ms;}
  express(name,ms){this.expression=faces[name]?name:'neutral';this.gasp=true;this.faceUntil=performance.now()+ms;}
  hold(ms){this.faceUntil=Math.max(this.faceUntil,performance.now()+ms);}
  get speaking(){return this.lip.isPlaying||this.lip.demoActive;}
  get busy(){const now=performance.now();return this.speaking||this.gazeUntil>now||this.faceUntil>now;}
  step(now,dt){
    const t=now/1000,p=this.r.params,still=this.calm?0:1,ease=k=>1-Math.exp(-k*dt);
    p.physicsScale=this.calm?.25:1;p.breathScale=this.calm?.3:1;
    p.breath=.5+.5*Math.sin(t*1.65);

    const looking=this.gazeUntil>now,[gx,gy]=this.gaze;
    p.eyeX+=((looking?gx*.9:still*Math.sin(t*.72+.5)*.2)-p.eyeX)*ease(15);
    p.eyeY+=((looking?gy*.75:still*Math.cos(t*.58)*.1)-p.eyeY)*ease(15);

    const want={...base,...(this.faceUntil>now||this.speaking?faces[this.expression]:{})},f=this.face;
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
    if(this.blink<0&&(this.blinkIn-=dt)<=0){this.blink=0;this.blinkIn=Math.random()<.18?.28:2.4+Math.random()*3;}
    if(this.blink>=0){
      this.blink+=dt/(f.sleepy>.5?.34:.16);
      const b=this.blink;
      if(b>=1) this.blink=-1;
      else shut=b<.38?b/.38:b<.52?1:1-(b-.52)/.48;
    }
    p.blinkL=p.blinkR=shut;

    const lip=this.lip.update(dt);
    // A surprised mouth hangs open only until the words come.
    if(this.speaking) this.gasp=false;
    const gasp=this.gasp?f.surprised*.38:0;
    p.mouthOpen=Math.max(lip.mouthOpen,gasp);
    p.mouthRound=gasp>lip.mouthOpen?.8:lip.mouthRound;
  }
}
