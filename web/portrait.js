// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
import {stretch,closeLid,moveBlush} from './tuning.js';
// Spatial weights are fixed in source coordinates; calculate once per mesh.
function weights(layer, motion) {
  const result = [];
  const radial = (x, y, [cx, cy, rx, ry]) => Math.hypot((x-cx)/rx, (y-cy)/ry);
  for (let i=0; i<layer.basePos.length; i+=2) {
    const x = layer.basePos[i], y = layer.basePos[i+1];
    const d = radial(x,y,motion.headZone);
    const f = Math.max(0,Math.min(1,(1.36-d)/0.66));
    const head = f*f*(3-2*f);
    const breath = Math.exp(-(radial(x,y,motion.chest)**2)) * (1-head);
    const locks = [];
    for (const zone of motion.locks) {
      const v = Math.max(0,1-radial(x,y,zone)**2);
      if (v) locks.push([zone[4],v*v*zone[5]]);
    }
    result.push({head,breath,locks});
  }
  return result;
}

export function deformPortrait(renderer, layer) {
  const {params:p,rig,springs,time}=renderer;
  const {motion,pivots}=rig;
  const {cfg,basePos:base,deformedPos:out}=layer;
  const body=cfg.id==='body', sticker=cfg.id==='accent';
  if(body) layer.weights ??= weights(layer,motion);
  const split=(pivots.eyeLeft[0]+pivots.eyeRight[0])/2;
  const unit=(pivots.eyeRight[0]-pivots.eyeLeft[0])/288;
  const isIris=cfg.id.startsWith('iris_');
  const lid=isIris || cfg.id==='eye_mask' || cfg.id==='eyes_sclera';
  const mouth=cfg.id==='mouth_a'||cfg.id==='mouth_o';
  const [px,py]=pivots.head;
  const roll=p.headZ*.083, cos=Math.cos(roll),sin=Math.sin(roll);
  const lift=springs.chestBounce.pos*unit;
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
        const v=renderer.layers.has('eyes_half')?0:Math.min(1,Math.max(left?p.blinkL:p.blinkR,p.sleepy*.45,renderer.happy(left))/.62);
        if(isIris){ const scale=unit*(renderer.tune?.gaze??100)/100; x+=renderer.gazeX(p.eyeX*10*scale); y+=p.eyeY*5*scale; }
        [x,y]=closeLid(x,y,cx,cy,motion.slopes[left?0:1],v,1-.87*v+p.surprised*.09*(1-v),13*unit,renderer.tune?.[left?'leftTilt':'rightTilt']);
      }
      if(mouth){
        const [mx,my]=pivots.mouth;
        const t=Math.max(0,(p.mouthOpen-.06)/.94);
        const isO=cfg.id==='mouth_o';
        // "A" standing in for "O" keeps the width it has at the vowel boundary.
        const round=isO?p.mouthRound:Math.min(p.mouthRound,.57);
        [x,y]=stretch(x,y,mx,my,(.55+.45*t)*(1-.55*round)/(isO ? .45:1),(.1+.90*t)*(1-.23*round)/(isO ? .77:1),rig.mouthAngle);
      }
      if(cfg.id==='blush_extra') [x,y]=moveBlush(rig,renderer.tune,x,y,base[2*i]);
      if(cfg.id.startsWith("mouth_")||cfg.id==="eyes_closed"||cfg.id==="eyes_happy") [x,y]=renderer.adjustFace(cfg.id,x,y,base[2*i]);
      const wt=body?layer.weights[i]:null;
      const k=wt?wt.head:1;
      const rx=(x-px)*(1-.024*Math.abs(p.headX));
      const ry=(y-py)*(1-.016*Math.abs(p.headY));
      x+=k*(px+rx*cos-ry*sin+unit*p.headX*21-x);
      y+=k*(py+rx*sin+ry*cos+unit*p.headY*15-6*lift-y);
      if(wt){
        x+=wt.breath*((x-motion.chest[0])*.012*springs.chestBounce.pos+unit*p.headX*6);
        y-=wt.breath*11*lift;
        for(const [name,a] of wt.locks) x+=a*(springs[name].pos+.25*p.physicsScale*Math.sin(time*2.5-y/(180*unit)));
      }
    }
    out[2*i]=x+p.explode*(cfg.explodeX||0);
    out[2*i+1]=y+p.explode*(cfg.explodeY||0);
  }
}
