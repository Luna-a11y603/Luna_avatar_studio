// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Reactions,readZones,partAt,inZone,zoneBounds,timeBand,wording} from '../web/reactions.js';
import {Shake,readShake,emptyShake,depthMap,sample,chestShake,FALLOFF,models} from '../web/shake.js';
import {Cheek} from '../web/cheek.js';
import {clampZoom,zoomAtPoint,nextZoomStep,panZoom,pinchZoom,zoomTransform} from '../web/zoom.js';
import {cloudPath} from '../web/bubble.js';

const data=JSON.parse(readFileSync(new URL('../lines/pink-hoodie/lines.json',import.meta.url)));
const at=(h,m=0)=>new Date(2026,0,5,h,m);

// Zones: small parts first, everything else is "any", other picture sizes are scaled.
const zones=readZones(data.hit_zones,[1536,2304]);
assert.equal(partAt(zones,850,430),'cheek');
assert.equal(partAt(zones,700,600),'hood');
assert.equal(partAt(zones,810,900),'chest');
assert.equal(partAt(zones,20,2290),'any');
assert.equal(partAt(readZones(data.hit_zones,[768,1152]),425,215),'cheek');
for(const bad of [null,{},{zones:[{part:'head',shapes:[[1,2,0,4]]}]},{zones:[{part:'<b>',shapes:[]}]},{zones:[{part:'a',shapes:[]},{part:'a',shapes:[]}]},
  {zones:[{part:'head',shapes:[],strokes:[{op:'bad',r:10,points:[[1,1]]}]}]},
  {zones:[{part:'head',shapes:[],strokes:[{op:'add',r:0,points:[[1,1]]}]}]},
  {zones:[{part:'head',shapes:[],strokes:[{op:'add',r:10,points:[]}]}]}])
  assert.throws(()=>readZones(bad,[10,10]));

// Brush-painted zones: add strokes, carve out ellipses with sub strokes, scale across canvas sizes,
// and still drive cheek pinch & chestShake fallback when no ellipses are present.
{
  const painted=readZones({
    canvas:[1000,1000],
    zones:[
      {part:'cheek',shapes:[],strokes:[{op:'add',r:40,points:[[400,400],[460,400]]}]},
      {part:'chest',shapes:[[500,600,120,100]],strokes:[{op:'sub',r:40,points:[[500,600]]}]},
      {part:'accessory',shapes:[],strokes:[{op:'add',r:25,points:[[200,150],[240,180]]}]},
    ],
  },[500,500]);
  assert.equal(partAt(painted,215,200),'cheek');
  assert.equal(partAt(painted,250,300),'any');
  assert.equal(partAt(painted,290,300),'chest');
  assert.equal(partAt(painted,110,82),'accessory');
  assert.equal(inZone(painted[0],215,200),true);
  const cb=zoneBounds(painted[0]);
  assert.ok(cb&&Math.abs(cb[0]-215)<1&&Math.abs(cb[2]-35)<1,String(cb));
  const cheek=new Cheek([500,500],{eyeLeft:[180,150],eyeRight:[300,150],mouth:[240,240]},painted);
  assert.equal(cheek.contains(215,200),true);
  assert.equal(cheek.contains(50,50),false);
  const brushChest=readZones({canvas:[1000,1000],zones:[{part:'chest',shapes:[],strokes:[{op:'add',r:80,points:[[440,560],[560,560]]}]}]},[1000,1000]);
  assert.ok(chestShake('brush-test',brushChest,[1000,1000]));
}

// Zoom / pan / pinch pure math (web/zoom.js).
{
  const z1=zoomAtPoint({scale:1,x:0,y:0},2,{x:200,y:150},400,600);
  assert.equal(z1.scale,2);assert.equal(z1.x,-200);assert.equal(z1.y,-150);
  assert.equal(nextZoomStep(1,1),1.5);assert.equal(nextZoomStep(2,-1),1.5);
  assert.deepEqual(clampZoom({scale:2,x:50,y:-9999},400,600),{scale:2,x:0,y:-600});
  assert.deepEqual(panZoom({scale:2,x:-100,y:-100},40,-50,400,600),{scale:2,x:-60,y:-150});
  const pz=pinchZoom({scale:1,x:0,y:0},[{x:100,y:100},{x:200,y:100}],[{x:50,y:120},{x:250,y:120}],400,600);
  assert.equal(pz.scale,2);assert.equal(pz.x,-150);assert.equal(pz.y,-80);
  assert.equal(zoomTransform({scale:1,x:0,y:0}),'');
  assert.match(zoomTransform(z1),/^translate\(-200px, -150px\) scale\(2\)$/);
}

assert.deepEqual([4,5,10,11,17,22,23,0].map(h=>timeBand(at(h),data.time_ranges)),
  ['night','morning','morning','day','evening','evening','night','night']);

// Taps: no line comes back within five, and counted lines match the number of taps.
let clock=at(12).getTime(),seed=1;
const random=()=>(seed=seed*16807%2147483647)/2147483647;
const make=(d=data)=>new Reactions(d,{random,now:()=>new Date(clock)});
let r=make(),recent=[];
for(let i=0;i<400;i++){
  clock+=10000;
  const line=r.tap('head');
  assert(['head','any'].includes(line.part));
  assert(!recent.includes(line.id));
  recent=[...recent,line.id].slice(-5);
}
r=make();clock+=10000;
for(let n=1;n<=10;n++){
  clock+=1000;
  const line=r.tap('hand');
  assert.equal(line.part==='combo',[3,5,7,10].includes(n));
  if(line.part==='combo') assert.equal(line.taps,n);
}
clock+=1000;assert.notEqual(r.tap('head').part,'combo');
r=make();r.tap('head');r.tap('hand');assert.notEqual(r.tap('head').part,'combo');
// Unknown parts still get an answer.
assert.equal(make().tap('sleeve').part,'any');

// Event lines never borrow an "any" line or consume cooldown on a miss.
{
  const lines=[{id:'fallback',part:'any',text:'fallback'}];
  const events=new Reactions({lines,rules:{no_repeat_last:2}},{random:()=>0,now:()=>new Date(clock)});
  const options={cooldownMs:1000};
  clock+=100;
  assert.equal(events.event('pet',options),null);
  assert.equal(events.eventAt.size,0);
  for(const part of ['pet','pet','pet','wake']) lines.push({id:String(lines.length),part,text:part});
  assert.equal(events.event('pet',options).id,'1');
  assert.equal(events.event('wake',options).part,'wake');
  clock+=999;
  assert.equal(events.event('pet',options),null);
  clock++;
  assert.equal(events.event('pet',options).id,'2');
}

// Left alone: after 90 seconds, twice at most, and a touch starts over.
r=make();
clock+=89000;assert.equal(r.idle(),null);
clock+=2000;assert.equal(r.idle().part,'idle');assert.equal(r.idle(),null);
clock+=91000;assert.equal(r.idle().part,'idle');
clock+=900000;assert.equal(r.idle(),null);
r.touch();clock+=91000;assert.equal(r.idle().part,'idle');
for(const [h,band] of [[7,'morning'],[13,'day'],[20,'evening'],[2,'night']]){
  clock=at(h).getTime();assert.equal(make().greet().time,band);
}

// Names: a recording only fits the name it was made with.
const named=data.lines.find(l=>l.id==='any_04');
assert.deepEqual(wording(named,data,'',true),{text:named.text.replace('{name}',data.name.default_display),voice:named.voice});
assert.deepEqual(wording(named,data,'ゆき',true),{text:named.text_no_name,voice:named.voice_no_name});
assert.deepEqual(wording(named,data,'ゆき',false),{text:named.text.replace('{name}','ゆき'),voice:undefined});
for(const line of data.lines) for(const name of ['','ゆき']) assert(!wording(line,data,name,true).text.includes('{name}'));

assert.throws(()=>new Reactions({lines:[]}));
for(const [w,h] of [[170,70],[340,110],[440,260]]) assert.match(cloudPath(w,h,10,6,true),/^M[\d. QL-]+Z$/);

// Shaking (a painted file kept for the test): only painted places move, they settle, and fast taps never fold the picture.
const size=[1536,2304],shape=JSON.parse(readFileSync(new URL('./data/shake.json',import.meta.url)));
const base=[];for(let y=0;y<=110;y++) for(let x=0;x<=76;x++) base.push(x/76*size[0],y/110*size[1]);
const layer={basePos:Float32Array.from(base)};
const run=(shake,dt=1/60)=>{shake.step(dt);layer.deformedPos=layer.basePos.slice();shake.apply(layer);return layer.deformedPos;};
const shake=new Shake(size,readShake('sample',shape));
assert.equal(shake.touch(620,1090),'left');assert.equal(shake.touch(885,1120),'right');
shake.hits=[];
for(const [x,y] of [[880,560],[1210,860],[860,190],[1330,1640],[800,1500]]) assert.equal(shake.touch(x,y),null);
let far=0,before=layer.basePos;
for(let f=0;f<300;f++){
  if(f<60&&f%5===0) shake.touch(620,1090);
  const now=run(shake);
  for(let i=0;i<now.length;i+=2){
    const move=Math.hypot(now[i]-layer.basePos[i],now[i+1]-layer.basePos[i+1]);far=Math.max(far,move);
    if(!shake.maps.some(m=>sample(m,base[i]/size[0],base[i+1]/size[1]))) assert.equal(move,0);
    if(i%154!==152) assert(now[i+2]>now[i],'folded sideways');
    if(i+154<now.length) assert(now[i+155]>now[i+1],'folded upright');
    if(f>60) assert(Math.hypot(now[i]-before[i],now[i+1]-before[i+1])<40,'jump');
  }
  before=now;
}
assert(far>30&&far<120,String(far));assert(!shake.active);assert.deepEqual([...run(shake)],[...layer.basePos]);
const blank=new Shake(size,emptyShake('x'));blank.hit('left');assert(!blank.active&&!blank.painted);
assert.equal(depthMap(emptyShake('x').left,size).radius,0);
for(const bad of [null,{},{...shape,model:'x'},{...shape,amount:999},{...shape,left:{operations:[{kind:'stroke',operation:'add',radius:9,points:[{x:0,y:0}]}]}}]) assert.throws(()=>readShake('sample',bad));
// A file from before the falloff setting sways as before.
assert.equal(readShake('sample',shape).falloff,FALLOFF);
assert.throws(()=>readShake('sample',{...shape,falloff:9}));
// Touches in a row sway more, up to the fourth; the middle does not raise the stage; a pause starts over.
let ax,ay,peaks;
for(const model of models){
  const staged=new Shake(size,readShake('sample',shape),{model}),peak=()=>{let most=0;for(let f=0;f<40;f++){staged.step(1/60);most=Math.max(most,Math.abs(staged.now[0][1]));}return most;};
  const edge=[540,1100];({x:ax,y:ay}=staged.maps[0].apex);
  assert.equal(staged.apexAt(...edge),null);assert.equal(staged.apexAt(ax*size[0],ay*size[1]),'left');
  peaks=[];
  for(let n=0;n<5;n++){staged.touch(...edge);peaks.push(peak());for(let f=0;f<240;f++) staged.step(1/60);}
  assert.deepEqual(staged.hits,[]);assert.equal(staged.stage,4);
  assert(peaks[1]>peaks[0]*1.05&&peaks[3]>peaks[2]&&Math.abs(peaks[4]-peaks[3])<1e-6,String(peaks));
  staged.touch(ax*size[0],ay*size[1]);assert.equal(staged.stage,4);
  staged.time+=20;staged.step(0);staged.touch(...edge);assert.equal(staged.stage,1);
}
// A stronger falloff keeps the edge stiller, the middle the same.
const soft=depthMap(shape.left,size,1),hard=depthMap(shape.left,size,3.5);
const mid=[ax,ay],rim=[(ax*size[0]-130)/size[0],ay];
assert(Math.abs(sample(soft,...mid)-sample(hard,...mid))<.1&&sample(hard,...rim)<sample(soft,...rim)*.7);
// The body does not lean, as in the Muse space, and the sway comes to rest.
const settling=new Shake(size,readShake('sample',shape));settling.touch(885,1120);
for(let f=0;f<240;f++) settling.step(1/60);
assert(!settling.leaning&&!settling.active&&settling.now===null);
// Without a painted file, both sides start as eggs over the chest zone and sway.
const eggs=chestShake('x',[{part:'chest',shapes:[[870,1050,240,180]]}],size),fromEggs=new Shake(size,readShake('x',JSON.parse(JSON.stringify(eggs))));
assert.equal(fromEggs.touch(870-120,1080),'left');assert.equal(fromEggs.touch(870+120,1080),'right');assert.equal(fromEggs.touch(870,700),null);
assert.equal(chestShake('x',[{part:'head',shapes:[[1,1,1,1]]}],size),null);
// Hold, drag and let go.
{
  const L=[620,1090],R=[885,1120],makeS=(options,extra)=>new Shake(size,readShake('sample',{...shape,...extra}),options);
  const hold=(s,frames=60)=>{for(let f=0;f<frames;f++) s.step(1/60);return s.now;};
  const s=makeS();
  assert.equal(s.pressStart(880,560),null);
  assert.equal(s.pressStart(...R),'right');assert.equal(s.pressStart(...L),'left');
  const still=hold(s).map(o=>o.slice());
  assert(still[0][1]>5&&still[0][0]>0,String(still));
  s.pressEnd({bounce:true});
  for(let f=0;f<360;f++) s.step(1/60);
  assert.equal(s.active,false);
}
console.log('reactions ok, largest shake',far.toFixed(0),'px, stages',peaks.map(v=>v.toFixed(0)).join('/'));

import {tapFace} from '../web/reactions.js';
import {Motion} from '../web/motion.js';
assert.deepEqual(['head','hand','shoulder','any'].map(tapFace),['happy','wink','surprised','happy']);
function nodTrace(calm,x){
  globalThis.matchMedia=()=>({matches:calm});
  const params={headX:0,headY:0,headZ:0,eyeX:0,eyeY:0};
  const motion=new Motion({params},{update:()=>({mouthOpen:0,mouthRound:0})});
  delete globalThis.matchMedia;
  if(x!==null){motion.nudge(x);if(motion.tapAt!==undefined) motion.tapAt=0;}
  return Array.from({length:120},(_,i)=>{
    motion.step(i*1000/60,1/60);
    return [params.headY,params.headZ];
  });
}
const rest=nodTrace(false,null),left=nodTrace(false,-1),right=nodTrace(false,1);
assert.ok(left[9][0]-rest[9][0]>.05);
assert.ok(left[9][1]>right[9][1]);
assert.ok(Math.abs(left.at(-1)[0]-rest.at(-1)[0])<.001);
assert.deepEqual(nodTrace(true,1),nodTrace(true,null));
