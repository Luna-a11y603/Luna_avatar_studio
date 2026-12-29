// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// Listens to one utterance and has the studio server write it down. No DOM here.
export const RATE=16000,BLOCK=1024; // 64 ms at a time
const seconds=blocks=>blocks*BLOCK/RATE;

// Finds where speech starts and ends by its loudness, as muse-talk does.
export class Cutter {
  constructor({pause=.7,longest=15}={}){Object.assign(this,{pause,longest,kept:[],loud:0,quiet:0,peak:0,started:false});}
  // Takes one block and says whether the utterance is over.
  push(block){
    let top=0;
    for(const v of block) top=Math.max(top,Math.abs(v));
    // Background noise is small beside the voice heard lately; the memory of it fades in about 30 seconds.
    this.peak=Math.max(top,this.peak*.9985);
    const voiced=top>Math.max(.015,this.peak*.08);
    this.kept.push(block);
    if(voiced){this.started=true;this.loud++;this.quiet=0;}
    else if(this.started) this.quiet++;
    else if(this.kept.length>5) this.kept.shift(); // the soft beginning of the first word
    const over=seconds(this.quiet)>=this.pause;
    // A click is not speech.
    if(over&&this.loud<3){Object.assign(this,{kept:this.kept.slice(-5),loud:0,quiet:0,started:false});return false;}
    return over||this.started&&seconds(this.kept.length)>=this.longest;
  }
  // The utterance, or null when nothing was said.
  take(){
    if(this.loud<3) return null;
    const out=new Float32Array(this.kept.length*BLOCK);
    this.kept.forEach((block,i)=>out.set(block,i*BLOCK));
    return out;
  }
}

export function wav(samples,rate=RATE){
  const view=new DataView(new ArrayBuffer(44+samples.length*2)),word=(at,text)=>[...text].forEach((c,i)=>view.setUint8(at+i,c.charCodeAt(0)));
  word(0,'RIFF');view.setUint32(4,36+samples.length*2,true);word(8,'WAVEfmt ');
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
  view.setUint32(24,rate,true);view.setUint32(28,rate*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);
  word(36,'data');view.setUint32(40,samples.length*2,true);
  samples.forEach((v,i)=>view.setInt16(44+i*2,Math.round(Math.max(-1,Math.min(1,v))*32767),true));
  return view.buffer;
}

const refused='マイクを使えません。ブラウザの設定で、このページのマイクを許可してください。';
export class Ears {
  constructor(){this.run=0;this.finish=null;this.close=null;this.asking=null;}
  get busy(){return !!(this.finish||this.asking);}
  // Hear one utterance. Call from a tap. Gives '' when nothing was said or it was cancelled.
  async listen({onstate=()=>{},silence=8}={}){
    this.cancel();
    if(!navigator.mediaDevices?.getUserMedia) throw Error(window.isSecureContext?'このブラウザではマイクを使えません。':'マイクを使うには、HTTPS のアドレスで開いてください（README の「声で話しかける」）。');
    const run=++this.run,live=()=>run===this.run,cutter=new Cutter();
    let stream,ctx,timer;
    const close=()=>{clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop());if(ctx&&ctx.state!=='closed') ctx.close().catch(()=>{});stream=ctx=null;};
    const heard=new Promise(done=>{this.finish=done;});
    this.close=close;
    try{
      onstate('opening');
      try{stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true,channelCount:1}});}
      catch(e){if(!live()) return '';throw Error(e.name==='NotFoundError'?'マイクが見つかりません。':refused);}
      if(!live()) return '';
      ctx=new AudioContext({sampleRate:RATE});
      await ctx.audioWorklet.addModule('/ears-worklet.js');
      if(!live()) return '';
      const node=new AudioWorkletNode(ctx,'ears');
      node.port.onmessage=e=>{if(live()&&cutter.push(e.data)) this.finish?.();};
      ctx.createMediaStreamSource(stream).connect(node);
      if(ctx.state!=='running') await ctx.resume();
      if(!live()) return '';
      onstate('listening');
      timer=setTimeout(()=>{if(live()&&!cutter.started) this.finish?.();},silence*1000);
      // A call or a removed microphone ends the track; use what was heard.
      stream.getAudioTracks()[0].addEventListener('ended',()=>{if(live()) this.finish?.();});
      await heard;
      if(!live()) return '';
      // The phone plays quietly for as long as the microphone is open.
      close();
      const samples=cutter.take();
      if(!samples) return '';
      onstate('writing');
      this.finish=null;this.asking=new AbortController();
      return await this.write(samples,AbortSignal.any([this.asking.signal,AbortSignal.timeout(30000)]));
    }catch(e){
      if(!live()) return '';
      throw e.name==='TimeoutError'?Error('文字起こしに時間がかかりすぎました。'):e;
    }finally{
      close();
      if(live()){this.finish=this.close=this.asking=null;onstate('');}
    }
  }
  async write(samples,signal){
    const res=await fetch('/api/stt',{method:'POST',headers:{'Content-Type':'audio/wav'},body:wav(samples),signal});
    const data=await res.json().catch(()=>({}));
    if(!res.ok) throw Error(data.error||'文字起こしのサーバーから返事がありません');
    return data.text;
  }
  // Stop listening and write down what was said so far.
  done(){this.finish?.();}
  cancel(){
    if(!this.busy) return false;
    this.run++;this.finish?.();this.close?.();this.asking?.abort();
    this.finish=this.close=this.asking=null;
    return true;
  }
}
