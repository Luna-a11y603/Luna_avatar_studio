// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
import {recordingMimeCandidates} from './fluid/recordingMime.js';

// Export the canvas only, without the editor overlay or desktop audio.
export function setupRecorder(renderer, lip, status) {
  const button=document.getElementById('btn-record');
  const format=document.getElementById('record-format');
  const source=renderer.canvas;
  let recorder;
  if(!window.MediaRecorder || !source.captureStream){
    button.disabled=true;
    button.title='ブラウザの録画機能が必要です';
    return;
  }
  const mimes=[...new Set([...recordingMimeCandidates,'video/mp4;codecs=avc1.42E01E,mp4a.40.2'])]
    .filter(type=>MediaRecorder.isTypeSupported(type));
  for(const option of format.options) option.disabled=!mimes.some(m=>m.startsWith('video/'+option.value));
  if(format.selectedOptions[0].disabled) format.value='webm';
  button.disabled=!mimes.length;
  button.onclick=()=>{
    if(recorder){
      if(recorder.state==='recording'){button.disabled=true;recorder.stop();}
      return;
    }
    const stream=new MediaStream();
    let sink,raf;
    const cleanup=()=>{
      cancelAnimationFrame(raf);
      if(sink) lip.gainNode.disconnect(sink);
      stream.getTracks().forEach(track=>track.stop());
      recorder=null;
      button.classList.remove('rec-active');
      button.textContent='動画録画';
      format.disabled=button.disabled=false;
    };
    try {
      renderer.fluid?.beforeRecord();
      const output=document.createElement('canvas');
      output.width=Math.max(2,source.width & ~1);
      output.height=Math.max(2,source.height & ~1);
      const ctx=output.getContext('2d');
      const paint=()=>{
        ctx.clearRect(0,0,output.width,output.height);
        if(format.value==='mp4'){
          ctx.fillStyle='#131925';ctx.fillRect(0,0,output.width,output.height);
        }
        ctx.drawImage(source,0,0,output.width,output.height);
        raf=requestAnimationFrame(paint);
      };
      paint();
      stream.addTrack(output.captureStream(60).getVideoTracks()[0]);
      lip._ensureAudioContext();
      sink=lip.ctx.createMediaStreamDestination();
      lip.gainNode.connect(sink);
      stream.addTrack(sink.stream.getAudioTracks()[0]);
      const chunks=[];
      for(const type of mimes.filter(m=>m.startsWith('video/'+format.value))){
        try{
          recorder=new MediaRecorder(stream,{mimeType:type,videoBitsPerSecond:8000000});
          recorder.start();
          break;
        }catch{recorder=null;}
      }
      if(!recorder) throw Error('選択した形式を開始できません。別の形式を選んでください。');
      const ext=format.value;
      let failed=false;
      recorder.ondataavailable=e=>{if(e.data.size) chunks.push(e.data);};
      recorder.onerror=()=>{failed=true;status.textContent='録画中にエラーが発生しました';};
      recorder.onstop=()=>{
        cleanup();
        if(failed||!chunks.length){status.textContent='録画に失敗しました。別の形式を試してください';return;}
        const link=document.createElement('a');
        link.href=URL.createObjectURL(new Blob(chunks,{type:'video/'+ext}));
        link.download='luna_'+renderer.rig.modelId+'_'+Date.now()+'.'+ext;
        link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),60000);
        status.textContent=ext.toUpperCase()+' を書き出しました';
      };
      button.classList.add('rec-active');
      format.disabled=true;
      button.textContent='録画停止';
      status.textContent=ext.toUpperCase()+' 録画中';
    }catch(err){cleanup();status.textContent=err.message;}
  };
}
