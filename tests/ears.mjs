// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// node tests/ears.mjs
import assert from 'node:assert/strict';
import {Cutter,wav,RATE,BLOCK} from '../web/ears.js';
// Feeds [seconds, loudness] pieces and gives the seconds at which the utterance ended, or null.
function hear(pieces,options){
  const cutter=new Cutter(options);let at=0;
  for(const [seconds,level] of pieces) for(let n=Math.round(seconds*RATE/BLOCK);n--;){
    at+=BLOCK/RATE;
    if(cutter.push(Float32Array.from({length:BLOCK},(_,i)=>i%2?level:-level))) return {cutter,at};
  }
  return {cutter,at:null};
}
const near=(a,b,by=.15)=>assert.ok(Math.abs(a-b)<by,`${a} is not near ${b}`);

let {cutter,at}=hear([[2,.002],[1,.3],[3,.002]]);
near(at,3.7);
near(cutter.take().length/RATE,.3+1+.7); // from just before the voice to the end of the pause
near(hear([[.5,0],[1,.3],[.4,0],[1,.3],[2,0]]).at,3.6); // a short breath does not cut
assert.equal(hear([[1,0],[.07,.5],[2,0]]).at,null); // a click
assert.equal(hear([[1,0],[.07,.5],[2,0]]).cutter.take(),null);
near(hear([[1,0],[.07,.5],[2,0],[1,.3],[2,0]]).at,4.77); // and speech after it
near(hear([[1,.4],[2,.02]]).at,1.7); // room noise after a loud voice counts as quiet
near(hear([[30,.3]]).at,15);
assert.equal(new Cutter().take(),null);

const view=new DataView(wav(Float32Array.of(0,1,-1,2)));
assert.equal(view.byteLength,52);
assert.equal(view.getUint32(24,true),16000);
assert.deepEqual([44,46,48,50].map(i=>view.getInt16(i,true)),[0,32767,-32767,32767]);
console.log('ears ok');
