// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// deno run --allow-read tests/mouth.mjs [recording.wav …]
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fromSound,fromText,mouthAt} from '../web/mouth.js';
const rate=48000;
// A voice made of harmonics shaped by two resonances.
function voice(parts,gain=.3,noise=0){
  const out=[];let seed=1;
  for(const [seconds,f1,f2] of parts){
    const n=Math.round(seconds*rate);
    for(let i=0;i<n;i++){
      let v=0;
      if(f1) for(let h=220;h<3500;h+=220) v+=Math.sin(2*Math.PI*h*i/rate)*(1/(1+((h-f1)/120)**2)+.6/(1+((h-f2)/160)**2));
      seed=seed*16807%2147483647;
      out.push(v*gain*Math.min(1,i/240,(n-i)/240)+(seed/2147483647-.5)*noise);
    }
  }
  return Float32Array.from(out);
}
const a=[.25,850,1250],o=[.25,450,800],gap=s=>[s,0,0];
for(const [gain,noise] of [[.3,0],[.02,0],[.3,.02]]){
  const track=fromSound(voice([gap(.3),a,gap(.06),a,gap(.5),o,gap(.06),o,gap(.4)],gain,noise),rate),look=t=>mouthAt(track,t);
  for(const t of [.1,.95,1.2,2.1,2.2]) assert.equal(look(t)[0],0,`open in a pause at ${t}, ${gain}/${noise}`);
  assert(look(.42)[0]>.4,'a is open');assert(look(.42)[1]<.35,'a is wide');
  assert(look(1.48)[0]>.2,'o is open');assert(look(1.48)[1]>.65,'o is round');
  assert(look(.55)[0]<look(.42)[0]*.5,'closes between two sounds');
}
assert(fromSound(new Float32Array(rate),rate).open.every(v=>v===0));
assert.deepEqual(mouthAt(fromSound(new Float32Array(0),rate),0),[0,0]);
const said=fromText('あー、おまえ。',2),t=k=>mouthAt(said,k);
assert(t(.2)[0]>.5&&t(.2)[1]<.4);
assert(Math.min(...Array.from({length:200},(_,i)=>i>60&&i<110?said.open[i]:1))<.02,'closed at the comma');
assert.deepEqual(mouthAt(fromText('……。',2),1),[0,0]);
for(const path of globalThis.Deno?.args??process.argv.slice(2)){
  const b=readFileSync(path),v=new DataView(b.buffer,b.byteOffset),r=v.getUint32(24,true);
  const s=Float32Array.from({length:(b.length-44)/2|0},(_,i)=>v.getInt16(44+i*2,true)/32768);
  const began=performance.now(),track=fromSound(s,r),ms=performance.now()-began;
  let quiet=0,wrong=0,shut=0,full=0,n=0,loud=[];
  const rms=t=>{let q=0;const c=t*r|0;for(let i=-r/100|0;i<r/100;i++) q+=(s[c+i]||0)**2;return Math.sqrt(q/(r/50));};
  for(let t=0;t<s.length/r;t+=1/60) loud.push(rms(t));
  const top=[...loud].sort((x,y)=>x-y)[loud.length*.95|0],bar=[];
  let m=0,changes=0,was=false;
  for(const [i,l] of loud.entries()){m+=(mouthAt(track,i/60)[0]-m)*(1-Math.exp(-45/60));const o=m>=(was?.06:.09);if(o!==was)changes++;was=o;n++;if(l<top/31.6){quiet++;wrong+=o;}full+=m>.9;if(i%4===0)bar.push(' .:-=+*#%@'[Math.min(9,m*9.99|0)]);}
  console.log(path.split('/').at(-1),`open in silence ${(wrong/quiet*100).toFixed(0)}%, wide open ${(full/n*100).toFixed(0)}%, ${(changes/2/n*60).toFixed(1)} openings/s, analysed in ${ms.toFixed(0)} ms\n  ${bar.join('')}`);
}
console.log('mouth ok');
