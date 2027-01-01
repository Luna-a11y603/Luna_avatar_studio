// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// Works out how the mouth moves for a whole recording, or for a text without sound. No DOM here.
// Knowing the whole recording lets the mouth close in every pause and open a little ahead of the sound.
export const FPS=100;
// Mouth leads sound slightly while keeping brief inter-syllable closures intact;
// lip rounding ("o"/"u") anticipates even earlier (JALI 2016 / ITU-R BT.1359).
const clamp=v=>Math.max(0,Math.min(1,v)),SIZE=256,LEAD=.03,RISE=.1,ROUND_LEAD=4;
const at=(sorted,p)=>sorted[Math.min(sorted.length-1,Math.floor(sorted.length*p))];
const still={fps:FPS,open:new Float32Array(0),round:new Float32Array(0)};

// Power of the frequencies below half the sample rate.
const window256=Float32Array.from({length:SIZE},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/SIZE));
const cos=Float64Array.from({length:SIZE/2},(_,i)=>Math.cos(2*Math.PI*i/SIZE)),sin=Float64Array.from({length:SIZE/2},(_,i)=>Math.sin(2*Math.PI*i/SIZE));
function spectrum(re,im){
  for(let i=1,j=0;i<SIZE;i++){
    let bit=SIZE>>1;
    for(;j&bit;bit>>=1) j^=bit;
    j^=bit;
    if(i<j) [re[i],re[j]]=[re[j],re[i]];
  }
  im.fill(0);
  for(let len=2;len<=SIZE;len*=2) for(let i=0;i<SIZE;i+=len) for(let k=0;k<len/2;k++){
    const n=k*SIZE/len,a=i+k,b=a+len/2,x=re[b]*cos[n]+im[b]*sin[n],y=im[b]*cos[n]-re[b]*sin[n];
    re[b]=re[a]-x;im[b]=im[a]-y;re[a]+=x;im[a]+=y;
  }
}
// A mouth takes RISE seconds to open fully, so it starts opening that much earlier instead of
// jumping open with the sound. Closing stays as quick as the sound.
function rise(list){
  const step=1/(RISE*FPS);
  if(RISE>0) for(let f=list.length-2;f>=0;f--) list[f]=Math.max(list[f],list[f+1]-step);
  return list;
}
// Average over a few frames on both sides, so that nothing arrives late.
function blur(list,reach){
  const out=new Float32Array(list.length);
  for(let i=0;i<list.length;i++){
    let sum=0,weight=0;
    for(let k=-reach;k<=reach;k++) if(i+k>=0&&i+k<list.length){const w=reach+1-Math.abs(k);sum+=list[i+k]*w;weight+=w;}
    out[i]=sum/weight;
  }
  return out;
}

export function fromSound(samples,rate){
  const step=Math.max(1,Math.round(rate/12000)),low=rate/step,count=Math.ceil(samples.length/rate*FPS);
  if(!count) return still;
  const db=new Float32Array(count),dark=new Float32Array(count),wide=new Float32Array(count);
  const re=new Float64Array(SIZE),im=new Float64Array(SIZE),bin=hz=>Math.round(hz*SIZE/low);
  const band=(from,to)=>{let sum=1e-9;for(let i=bin(from);i<bin(to);i++) sum+=re[i]*re[i]+im[i]*im[i];return Math.log(sum);};
  for(let f=0;f<count;f++){
    const start=Math.round(f/FPS*rate-SIZE*step/2);
    let power=0;
    for(let i=0;i<SIZE;i++){
      let v=0;
      for(let k=0;k<step;k++) v+=samples[start+i*step+k]||0;
      v/=step;re[i]=v*window256[i];power+=re[i]*re[i];
    }
    db[f]=10*Math.log10(power/SIZE*2.67+1e-10);
    spectrum(re,im);
    dark[f]=band(200,900)-band(1000,3000);   // high for "o" and "u"
    wide[f]=band(550,1200)-band(200,450);    // high for "a", low for "i" and "u"
  }
  const order=Float32Array.from(db).sort(),loud=at(order,.95);
  if(loud<-55) return {...still,open:new Float32Array(count),round:new Float32Array(count)};
  // Judged against this recording's own voice, so quiet and loud ones move alike.
  const gate=Math.max(loud-24,Math.min(at(order,.05)+8,loud-12));
  const voiced=[...db.keys()].filter(f=>db[f]>loud-14);
  const level=list=>{const s=Float32Array.from(voiced,f=>list[f]).sort(),lo=at(s,.1),hi=at(s,.9);return list.map(v=>clamp((v-lo)/Math.max(.5,hi-lo)));};
  const round=level(dark),jaw=level(wide),open=new Float32Array(count);
  for(let f=0;f<count;f++){
    if(db[f]<=gate) continue;
    // Consonants are short dips next to a louder vowel: close further there than the level alone says.
    let near=db[f];
    for(let k=-9;k<=9;k++) near=Math.max(near,db[f+k]??-99);
    open[f]=clamp((db[f]-gate)/(loud-gate))**1.3*(1-.75*clamp((near-db[f]-2)/10))*(.55+.45*jaw[f]);
  }
  // Lip rounding (protrusion for "o"/"u") anticipates slightly earlier than jaw opening (JALI).
  const roundLead=new Float32Array(count);
  for(let f=0;f<count;f++) roundLead[f]=round[Math.min(count-1,f+ROUND_LEAD)];
  const shape=blur(roundLead,8),smooth=blur(open,2);
  // Smoothing must not leak into a pause.
  for(let f=0;f<count;f++) if(db[f]<=gate) smooth[f]=0;
  return {fps:FPS,open:rise(smooth),round:shape};
}

const vowels={a:[.95,.08],i:[.32,.05],u:[.34,.88],e:[.62,.18],o:[.72,.95]};
const rows={
  a:'あかさたなはまやらわがざだばぱぁゃゎ',i:'いきしちにひみりぎじぢびぴぃ',u:'うくすつぬふむゆるぐずづぶぷぅゅゔ',
  e:'えけせてねへめれげぜでべぺぇ',o:'おこそとのほもよろをごぞどぼぽぉょ'
};
const kana=new Map(Object.entries(rows).flatMap(([v,all])=>[...all].map(c=>[c,v])));
// Silent speech: one opening per sound of the text, closed at its commas and full stops.
export function fromText(text,seconds){
  const beats=[];
  let last='a',n=0;
  for(const raw of text){
    const c=raw>='ァ'&&raw<='ヴ'?String.fromCharCode(raw.charCodeAt(0)-96):raw;
    if('ぁぃぅぇぉゃゅょゎ'.includes(c)&&beats.at(-1)?.v) beats.at(-1).v=last=kana.get(c);
    else if(kana.has(c)) beats.push({v:last=kana.get(c),t:1,lips:'まみむめもばびぶべぼぱぴぷぺぽ'.includes(c)});
    else if('ー〜～'.includes(c)) beats.push({v:last,t:1,join:true});
    else if('んっ'.includes(c)) beats.push({t:.8});
    else if(/[、,…・]/.test(c)) beats.push({t:1.6});
    else if(/[。.！!？?\n]/.test(c)) beats.push({t:2.6});
    // The reading of a kanji is unknown, so give it two ordinary sounds.
    else if(/[\p{L}\p{N}]/u.test(c)) for(let k=0;k<(/\p{Script=Han}/u.test(c)?2:1);k++) beats.push({v:last='aioeu'[(c.codePointAt(0)+n++)%5],t:1});
  }
  while(beats.length&&!beats.at(-1).v) beats.pop();
  if(!beats.length||!(seconds>0)) return still;
  const total=beats.reduce((s,b)=>s+b.t,0),count=Math.ceil(seconds*FPS),open=new Float32Array(count),round=new Float32Array(count);
  let from=0;
  for(const b of beats){
    const to=from+b.t/total*count,[size,shape]=vowels[b.v]??[0,.5];
    for(let f=Math.floor(from);f<Math.min(count,to);f++){
      const t=clamp((f-from)/(to-from)),dip=b.join?1:b.lips?Math.sin(Math.PI*t):.35+.65*Math.sin(Math.PI*t);
      open[f]=size*dip;round[f]=shape;
    }
    from=to;
  }
  const roundLead=new Float32Array(count);
  for(let f=0;f<count;f++) roundLead[f]=round[Math.min(count-1,f+ROUND_LEAD)];
  return {fps:FPS,open:rise(blur(open,2)),round:blur(roundLead,6)};
}

// [open, round] at a time in seconds.
export function mouthAt(track,time){
  const f=(time+LEAD)*track.fps,i=Math.floor(f),t=f-i;
  if(!(time>=0)||i+1>=track.open.length) return [0,0];
  return [track.open,track.round].map(list=>list[i]*(1-t)+list[i+1]*t);
}
