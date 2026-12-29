// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// Hands the microphone to ears.js in blocks of 1,024 samples.
class EarsProcessor extends AudioWorkletProcessor {
  constructor(){super();this.block=new Float32Array(1024);this.filled=0;}
  process([[channel]]){
    for(const v of channel??[]){
      this.block[this.filled++]=v;
      if(this.filled===this.block.length){this.port.postMessage(this.block.slice());this.filled=0;}
    }
    return true;
  }
}
registerProcessor('ears',EarsProcessor);
