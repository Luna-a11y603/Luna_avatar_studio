// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// Talks to the studio server about a conversation. No DOM here.
const post=(body,signal)=>fetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});
async function answer(res){
  const data=await res.json().catch(()=>({}));
  if(!res.ok) throw Error(data.error||'サーバーから返事がありません');
  return data;
}
// How to say a sentence for each face, in the tags irodori-tts knows.
const tones={neutral:'casual',happy:'cheerful, pleased',shy:'shy, soft',surprised:'surprised',sleepy:'sleepy, soft',wink:'playful, teasing'};
export function spoken(text,face){
  return `[${tones[face]??tones.neutral}]`+text.replace(/^[…・\s]+/,'').replace(/[…・]{2,}|…/g,'、').replace(/([。！？!?])[、\s]+/g,'$1').replace(/、+(?=[。！？!?]|$)/g,'').replace(/[〜～]/g,'ー');
}

export class Chat {
  constructor(model){this.model=model;this.turns=[];this.memories=[];this.ready=false;}
  take(data){this.turns=data.turns;this.memories=data.memories;return data;}
  async load(){
    const [state,health]=await Promise.all([
      fetch('/api/chat?model='+encodeURIComponent(this.model),{cache:'no-store'}).then(answer),
      fetch('/api/health').then(answer).catch(()=>({}))]);
    Object.assign(this,{ready:state.ready,llm:state.llm,persona:state.persona,voice:state.voice,endpoint:health.tts_endpoints?.[0],hears:!!health.stt});
    return this.take(state);
  }
  async edit(body){return this.take(await answer(await post({model:this.model,...body})));}
  warm(name){post({model:this.model,do:'warm',name}).catch(()=>{});}
  // Yields {face, text} as the sentences arrive.
  async *talk(text,name){
    const today=new Date(),next=new Date(today),day=d=>d.toLocaleDateString('ja-JP',{month:'long',day:'numeric',weekday:'short'});
    next.setDate(next.getDate()+1);
    const now=`今は${day(today)} ${today.toLocaleTimeString('ja-JP',{hour:'numeric',minute:'2-digit'})}、明日は${day(next)}`;
    const res=await post({model:this.model,do:'talk',text,name,now});
    if(!res.ok) await answer(res);
    const reader=res.body.getReader(),decoder=new TextDecoder();
    let rest='',done=false;
    for(;;){
      const part=await reader.read();
      rest+=decoder.decode(part.value??new Uint8Array(),{stream:!part.done});
      const lines=rest.split('\n');rest=lines.pop();
      for(const line of lines){
        const data=JSON.parse(line);
        if(data.error) throw Error(data.error);
        if(data.done) done=true;else yield data;
      }
      if(part.done) break;
    }
    if(!done) throw Error('返事が途中で切れました');
  }
  // The recording of one sentence, or null when there is no voice for it.
  async speech({text,face},instructions){
    if(!this.voice||!this.endpoint) return null;
    const payload={input:spoken(text,face),voice:this.voice,response_format:'wav',seed:7,...(instructions?{instructions}:{})};
    const res=await fetch('/api/tts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({endpoint:this.endpoint,payload}),signal:AbortSignal.timeout(20000)}).catch(()=>null);
    return res?.ok?res.arrayBuffer():null;
  }
}
