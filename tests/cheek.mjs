// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {Cheek} from '../web/cheek.js';
import {readZones} from '../web/reactions.js';
import {AvatarMeshRenderer} from '../web/mesh_renderer.js';

const read=path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url)));
const COLS=76,ROWS=110,ROW=2*(COLS+1),DT=1/60;
const directions=Array.from({length:8},(_,i)=>[Math.cos(i*Math.PI/4),Math.sin(i*Math.PI/4)]);
const rig=read('assets/models/pink-hoodie/rig.json'),size=rig.canvasSize,{pivots}=rig;
const zones=readZones(read('lines/pink-hoodie/lines.json').hit_zones,size);
assert.ok(zones.find(z=>z.part==='cheek')?.shapes.length);

function mesh([w,h],id='body'){
  const base=new Float32Array((COLS+1)*(ROWS+1)*2);
  for(let r=0,i=0;r<=ROWS;r++) for(let c=0;c<=COLS;c++,i+=2){base[i]=c*w/COLS;base[i+1]=r*h/ROWS;}
  return {cfg:{id},basePos:base,deformedPos:base.slice()};
}
function shown(cheek,layer){
  layer.deformedPos.set(layer.basePos);
  cheek.apply(layer);
  return layer.deformedPos;
}
function unfolded(now,label){
  for(let r=0;r<=ROWS;r++) for(let c=0;c<=COLS;c++){
    const i=r*ROW+2*c;
    if(c<COLS) assert.ok(now[i+2]>now[i],label+': column folded');
    if(r<ROWS) assert.ok(now[i+ROW+1]>now[i+1],label+': row folded');
    if(c===COLS||r===ROWS) continue;
    const area=(p,q,s)=>(now[q]-now[p])*(now[s+1]-now[p+1])-(now[s]-now[p])*(now[q+1]-now[p+1]);
    assert.ok(area(i,i+2,i+ROW)>0&&area(i+2,i+ROW+2,i+ROW)>0,label+': triangle folded');
  }
}
function guarded(cheek,layer,p,label){
  const {basePos:b,deformedPos:d}=layer,g=cheek.eyeGap;
  let seen=0;
  for(let i=0;i<b.length;i+=2){
    const near=([x,y],k)=>Math.hypot(b[i]-x,b[i+1]-y)<k*g;
    if(!near(p.eyeLeft,.3)&&!near(p.eyeRight,.3)&&!near(p.mouth,.24)) continue;
    seen++;
    assert.ok(d[i]===b[i]&&d[i+1]===b[i+1],label+': eye or mouth moved');
  }
  assert.ok(seen>10);
}
const run=(cheek,frames)=>{for(let i=0;i<frames;i++) cheek.step(DT);};
const holds=cheek=>cheek.shapes.map(([cx,cy,rx,ry])=>{
  let best=null;
  for(let u=-.9;u<=.9;u+=.1) for(let v=-.9;v<=.9;v+=.1){
    const x=cx+u*rx,y=cy+v*ry;
    if(cheek.contains(x,y)&&(!best||cheek.safeMask(x,y)>best[2])) best=[x,y,cheek.safeMask(x,y)];
  }
  return best;
});

for(const [name,own] of [['zones',zones],['fallback',[]],['empty shapes',[{part:'cheek',shapes:[]}]]]){
  const cheek=new Cheek(size,pivots,own),layer=mesh(size);
  assert.equal(cheek.shapes.length,name==='zones'?zones.find(z=>z.part==='cheek').shapes.length:2);
  assert.equal(cheek.active,false);
  for(const at of [pivots.eyeLeft,pivots.eyeRight,pivots.mouth]){
    assert.equal(cheek.safeMask(...at),0);
    assert.equal(cheek.contains(...at),false);
    assert.equal(cheek.start(...at),false);
  }
  for(const hold of holds(cheek)){
    assert.ok(hold,name+': nowhere to hold');
    const [x,y]=hold;
    for(const [dx,dy] of directions){
      const label=`${name} ${dx.toFixed(1)},${dy.toFixed(1)}`;
      assert.equal(cheek.start(x,y),true);
      cheek.move(x+300*dx,y+300*dy);
      for(let i=0;i<40;i++){
        cheek.step(DT);
        assert.ok(Math.hypot(...cheek.now)<=cheek.cap+1e-9);
        unfolded(shown(cheek,layer),label);
        guarded(cheek,layer,pivots,label);
      }
      cheek.end();
      let back=0,frames=0;
      while(cheek.active&&frames<180){
        cheek.step(DT);frames++;
        if(cheek.now) back=Math.min(back,cheek.now[0]*dx+cheek.now[1]*dy);
        unfolded(shown(cheek,layer),label+' release');
        guarded(cheek,layer,pivots,label+' release');
      }
      assert.ok(back<-.2*cheek.cap,label+': no rebound');
      assert.equal(cheek.now,null);
    }
  }
}

for(const id of readdirSync(new URL('../assets/models',import.meta.url))){
  let model;
  try{model=read(`assets/models/${id}/rig.json`);}catch{continue;}
  const layer=mesh(model.canvasSize),drawn=[];
  for(const file of ['zones.json','lines.json']) try{
    const data=read(`lines/${id}/${file}`);
    drawn.push(readZones(data.hit_zones??data,model.canvasSize));
  }catch{}
  for(const own of [[],...drawn]){
    const cheek=new Cheek(model.canvasSize,model.pivots,own);
    let held=0;
    for(const [cx,cy,rx,ry] of cheek.shapes) for(let u=-1;u<=1;u+=.25) for(let v=-1;v<=1;v+=.25){
      if(!cheek.start(cx+u*rx,cy+v*ry)) continue;
      held++;
      for(const [dx,dy] of directions){
        cheek.now=[cheek.cap*dx,cheek.cap*dy];
        unfolded(shown(cheek,layer),id);
        guarded(cheek,layer,model.pivots,id);
      }
    }
    assert.ok(held>10,id+': cheeks cannot be held');
  }
}
console.log('cheek: ok');
