// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
import {stretch,closeLid,moveBlush} from './tuning.js';

const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
const smooth=(e0,e1,x)=>{const t=clamp((x-e0)/(e1-e0),0,1);return t*t*(3-2*t);};

// Spatial weights are fixed in source coordinates; calculate once per mesh.
function weights(layer, motion, pivots) {
  const result = [];
  const radial = (x, y, [cx, cy, rx, ry]) => Math.hypot((x-cx)/rx, (y-cy)/ry);
  const [lx, ly] = pivots.eyeLeft, [rx, ry] = pivots.eyeRight, [mx, my] = pivots.mouth;
  const gap = Math.max(1, Math.hypot(rx - lx, ry - ly));
  const fx = (rx - lx) / gap, fy = (ry - ly) / gap; // viewer-right along face tilt
  const dx = -fy, dy = fx;                           // downward along face tilt
  const faceCx = (lx + rx) * 0.5, faceCy = ((ly + ry) * 0.5 + my) * 0.5;
  for (let i=0; i<layer.basePos.length; i+=2) {
    const x = layer.basePos[i], y = layer.basePos[i+1];
    const d = radial(x,y,motion.headZone);
    const f = clamp((1.36-d)/0.66,0,1);
    const head = f*f*(3-2*f);
    const breath = Math.exp(-(radial(x,y,motion.chest)**2)) * (1-head);
    // Keep hair lock sway from pulling eyes, nose or lips on a single-mesh portrait.
    const fd = Math.hypot((x - faceCx) / (gap * 0.72), (y - faceCy) / (gap * 0.68));
    const faceGuard = smooth(0.82, 1.28, fd);
    const locks = [];
    for (const zone of motion.locks) {
      const v = Math.max(0, 1 - radial(x, y, zone) ** 2);
      if (!v) continue;
      // Pin the top root of each lock ellipse and bend quadratically toward the hair tip.
      const t = clamp((y - (zone[1] - zone[3])) / Math.max(1, 2 * zone[3]), 0, 1);
      const pin = smooth(0.0, 0.34, t);
      const baseW = v * v * pin * faceGuard * zone[5];
      if (baseW > 1e-4) {
        locks.push([zone[4], baseW * (0.42 + 0.58 * Math.pow(t, 1.15)), baseW * Math.pow(t, 1.85), t]);
      }
    }
    // Coupled jaw drop and lower-cheek tuck during speech (JALI jaw/lip coupling).
    const mu = (x - mx) * fx + (y - my) * fy;
    const mv = (x - mx) * dx + (y - my) * dy;
    let jaw = 0, cheekIn = 0;
    if (head > 0.2 && mv > 0.06 * gap && mv < 0.88 * gap && Math.abs(mu) < 0.76 * gap) {
      const vEnv = smooth(0.06 * gap, 0.24 * gap, mv) * (1 - smooth(0.48 * gap, 0.88 * gap, mv));
      const uEnv = Math.exp(-((mu / (0.46 * gap)) ** 2));
      jaw = vEnv * uEnv * head;
    }
    if (head > 0.2 && Math.abs(mu) > 0.16 * gap && Math.abs(mu) < 0.72 * gap && mv > -0.16 * gap && mv < 0.44 * gap) {
      const uPeak = Math.exp(-(((Math.abs(mu) - 0.40 * gap) / (0.18 * gap)) ** 2));
      const vPeak = Math.exp(-(((mv - 0.10 * gap) / (0.20 * gap)) ** 2));
      cheekIn = -Math.sign(mu) * uPeak * vPeak * head;
    }
    // Subtle brow coupling directly above each eye along the face tilt axis.
    let browL = 0, browR = 0;
    if (head > 0.4) {
      for (let side = 0; side < 2; side++) {
        const [ex, ey] = side ? [rx, ry] : [lx, ly];
        const eu = (x - ex) * fx + (y - ey) * fy;
        const ev = (x - ex) * dx + (y - ey) * dy;
        if (ev < -0.20 * gap && ev > -0.68 * gap && Math.abs(eu) < 0.36 * gap) {
          const w = Math.exp(-((eu / (0.22 * gap)) ** 2) - (((ev + 0.42 * gap) / (0.14 * gap)) ** 2)) * head;
          if (side === 0) browL = w; else browR = w;
        }
      }
    }
    result.push({head, breath, locks, jaw, cheekIn, browL, browR});
  }
  return result;
}

export function deformPortrait(renderer, layer) {
  const {params:p,rig,springs,hairTips,time}=renderer;
  const {motion,pivots}=rig;
  const {cfg,basePos:base,deformedPos:out}=layer;
  const body=cfg.id==='body', sticker=cfg.id==='accent';
  if(body) layer.weights ??= weights(layer,motion,pivots);
  const [lx, ly] = pivots.eyeLeft, [rx, ry] = pivots.eyeRight, [mx, my] = pivots.mouth;
  const split=(lx+rx)/2;
  const gap=Math.max(1,Math.hypot(rx-lx,ry-ly));
  const unit=(rx-lx)/288;
  const fx=(rx-lx)/gap, fy=(ry-ly)/gap;
  const dx=-fy, dy=fx;
  const isIris=cfg.id.startsWith('iris_');
  const lid=isIris || cfg.id==='eye_mask' || cfg.id==='eyes_sclera';
  const mouth=cfg.id==='mouth_a'||cfg.id==='mouth_o';
  const [px,py]=pivots.head;
  const faceCx=(lx+rx)*0.5, faceCy=((ly+ry)*0.5+my)*0.5;
  const headRx=Math.max(1,motion.headZone[2]), headRy=Math.max(1,motion.headZone[3]);
  const roll=p.headZ*.083, cos=Math.cos(roll), sin=Math.sin(roll);
  const lift=springs.chestBounce.pos*unit;
  const yaw=p.headX, pitch=p.headY;
  const absYaw=Math.abs(yaw), absPitch=Math.abs(pitch);
  const wiggleX=(springs.eyeWiggleX?.pos??0)*unit;
  const wiggleY=(springs.eyeWiggleY?.pos??0)*unit;
  // Subtle jaw drop & cheek tuck proportional to mouthOpen and mouthRound.
  const jawDrop=p.mouthOpen*(1-0.25*p.mouthRound)*4.6*unit;
  const cheekPull=p.mouthOpen*p.mouthRound*2.1*unit;
  const browLiftL=(p.surprised*4.2+Math.max(0,-p.eyeY)*2.1-Math.max(0,p.eyeY)*1.5-p.blinkL*2.1-p.sleepy*1.7)*unit;
  const browLiftR=(p.surprised*4.2+Math.max(0,-p.eyeY)*2.1-Math.max(0,p.eyeY)*1.5-p.blinkR*2.1-p.sleepy*1.7)*unit;
  const hasHalf=renderer.layers.has('eyes_half');
  for(let i=0;i<layer.vertCount;i++){
    let x=base[i*2]+cfg.offsetX,y=base[i*2+1]+cfg.offsetY;
    if(sticker){
      x+=Math.sin(time*2.3)*4*unit*p.physicsScale;
      y+=Math.sin(time*3.2)*11*unit*p.physicsScale;
    } else {
      if(lid){
        const left=x<split;
        const [cx,cy]=left?pivots.eyeLeft:pivots.eyeRight;
        // With a drawn half-closed eye the pictures are swapped, so hair over the eye is never squashed.
        // Without eyes_half, vertical gaze gently couples upper-eyelid tracking (lid saccades).
        const gazeDrop=Math.max(0,p.eyeY)*0.15;
        const gazeLift=Math.max(0,-p.eyeY)*0.045;
        const v=hasHalf?0:Math.min(1,Math.max(left?p.blinkL:p.blinkR,p.sleepy*.45,renderer.happy(left),gazeDrop)/.62);
        if(isIris){
          const scale=unit*(renderer.tune?.gaze??100)/100;
          x+=renderer.gazeX(p.eyeX*10*scale)+wiggleX;
          y+=p.eyeY*5*scale+wiggleY;
        }
        [x,y]=closeLid(x,y,cx,cy,motion.slopes[left?0:1],v,1-.87*v+(p.surprised*.09+gazeLift)*(1-v),13*unit,renderer.tune?.[left?'leftTilt':'rightTilt']);
      }
      if(mouth){
        const t=Math.max(0,(p.mouthOpen-.06)/.94);
        const isO=cfg.id==='mouth_o';
        // "A" standing in for "O" keeps the width it has at the vowel boundary.
        const round=isO?p.mouthRound:Math.min(p.mouthRound,.57);
        [x,y]=stretch(x,y,mx,my,(.55+.45*t)*(1-.55*round)/(isO ? .45:1),(.1+.90*t)*(1-.23*round)/(isO ? .77:1),rig.mouthAngle);
      }
      if(cfg.id==='blush_extra') [x,y]=moveBlush(rig,renderer.tune,x,y,base[2*i]);
      if(cfg.id.startsWith("mouth_")||cfg.id==="eyes_closed"||cfg.id==="eyes_happy") [x,y]=renderer.adjustFace(cfg.id,x,y,base[2*i]);
      const wt=body?layer.weights[i]:null;
      if(wt){
        if(wt.jaw){
          x+=wt.jaw*dx*jawDrop;
          y+=wt.jaw*dy*jawDrop;
        }
        if(wt.cheekIn){
          x+=wt.cheekIn*fx*cheekPull;
          y+=wt.cheekIn*fy*cheekPull;
        }
        if(wt.browL||wt.browR){
          const liftB=wt.browL*browLiftL+wt.browR*browLiftR;
          x-=dx*liftB;
          y-=dy*liftB;
        }
      }
      // Shared 2.5D head XY warp for both body and face parts (zero feature-to-skin drift):
      // center features sit prouder on the facial dome (Z parallax), and the far side foreshortens smoothly.
      const k=wt?wt.head:1;
      const u=clamp((x-faceCx)/headRx,-1,1), vNorm=clamp((y-faceCy)/headRy,-1,1);
      const r2=u*u+vNorm*vNorm;
      const dome=r2<1.15?Math.pow(1-r2/1.15,0.75):0;
      const rxLoc=(x-px)*(1-0.024*absYaw-0.072*u*yaw);
      const ryLoc=(y-py)*(1-0.016*absPitch-0.052*vNorm*pitch);
      const shiftX=unit*yaw*(13+12*dome);
      const shiftY=unit*pitch*(9+8*dome);
      x+=k*(px+rxLoc*cos-ryLoc*sin+shiftX-x);
      y+=k*(py+rxLoc*sin+ryLoc*cos+shiftY-6*lift-y);
      if(wt){
        x+=wt.breath*((x-motion.chest[0])*.012*springs.chestBounce.pos+unit*yaw*6);
        y-=wt.breath*11*lift;
        for(const [name,aUpper,aTip,t] of wt.locks){
          const upper=springs[name].pos;
          const tip=hairTips?.[name]?.pos??upper;
          const wave=.25*p.physicsScale*Math.sin(time*2.5-y/(180*unit)-t*1.2);
          const sway=aUpper*(upper+wave)+aTip*(tip-upper*0.35);
          x+=sway;
          y-=Math.abs(sway)*0.045*t;
        }
      }
    }
    out[2*i]=x+p.explode*(cfg.explodeX||0);
    out[2*i+1]=y+p.explode*(cfg.explodeY||0);
  }
}
