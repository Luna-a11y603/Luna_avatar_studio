// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// The moving character of a Muse space: draws her, moves her mouth and chooses what she says to a touch.
// What she says is spoken by the page's conversation store, so a reply and a touch never talk over each other.
import {AvatarMeshRenderer} from './mesh_renderer.js';
import {applyProfile,profile} from './tuning.js';
import {Motion} from './motion.js';
import {Bubble} from './bubble.js';
import {Reactions,readZones,partAt,wording} from './reactions.js';
import {Shake,readShake,chestShake} from './shake.js';
import {fromSound,fromText,mouthAt} from './mouth.js';
import model from './model.json';

// Pictures travel inside the script, so they need no address and no permission of the host.
async function picture(base64){
  const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
  const image=await createImageBitmap(new Blob([bytes],{type:'image/webp'})),c=document.createElement('canvas');
  c.width=image.width;c.height=image.height;
  c.getContext('2d').drawImage(image,0,0);image.close();
  return c;
}

/** The mouth: follows the recording that is playing, or mimes a text that has none. */
class Mouth {
  constructor(playing){this.playing=playing;this.tracks=new WeakMap();this.open=this.round=0;this.silent=null;}
  get isPlaying(){return !!this.playing();}
  get demoActive(){return !!this.silent&&performance.now()<this.silent.end;}
  mime(text,seconds){const now=performance.now();this.silent={track:fromText(text,seconds),start:now,end:now+seconds*1000};}
  quiet(){this.silent=null;}
  update(dt){
    let target=[0,0];
    const now=this.playing();
    if(now){
      this.silent=null;
      let track=this.tracks.get(now.buffer);
      if(!track) this.tracks.set(now.buffer,track=fromSound(now.buffer.getChannelData(0),now.buffer.sampleRate));
      target=mouthAt(track,now.time);
    }else if(this.demoActive) target=mouthAt(this.silent.track,(performance.now()-this.silent.start)/1000);
    const ease=1-Math.exp(-45*Math.min(dt,.05));
    this.open+=(target[0]-this.open)*ease;
    if(target[0]>.05) this.round+=(target[1]-this.round)*ease;
    return {mouthOpen:this.open,mouthRound:this.round};
  }
}

const file=path=>path?'line-'+path.replace(/^voice\//,''):null;
const readingTime=text=>Math.min(9000,2400+text.length*170);

/**
 * host: playing() → {buffer,time}|null, mood(), calling(), stop(), voiceOn(), say(line), show(line), preload(files), unlock(), userName.
 * A line is {text, emotion, voice}, voice being a file in shared/voice/ or null.
 */
export async function createLive(canvas,bubbleElement,host,signal){
  const renderer=new AvatarMeshRenderer(canvas),mouth=new Mouth(host.playing),motion=new Motion(renderer,mouth);
  renderer.bgMode='transparent';
  await renderer.setRig(model.rig,name=>picture(model.images[name]));
  if(signal.aborted) return null;
  applyProfile(renderer,profile(model.id,model.profile));
  const size=renderer.rig.canvasSize,bubble=new Bubble(bubbleElement);
  // Recordings are made with the name the character uses in replies, so that name counts as the recorded one.
  const lines=model.lines&&{...model.lines,name:{...model.lines.name,default_display:host.userName}};
  const reactions=lines?new Reactions(lines):null,zones=model.zones?readZones(model.zones,size):[];
  // Without a painted file, the chest of the touch zones sways, as on the home page.
  const shake=model.shake?readShake(model.id,model.shake):chestShake(model.id,zones,size);
  if(shake) renderer.fluid=new Shake(size,shake,{calm:motion.calm});
  const worded=line=>{
    const {text,voice}=wording(line,lines,'',host.voiceOn());
    return {text,emotion:line.expression,voice:file(voice)};
  };
  const on=(target,name,run)=>target.addEventListener(name,run,{signal});

  // --- Touch ---
  let press=null,opening=null;
  const look=(e,ms)=>{
    const [x,y]=renderer.toPage(...renderer.rig.pivots.head);
    motion.look((e.clientX-x)/(innerWidth*.45),(e.clientY-y)/(innerHeight*.45),ms);
  };
  on(canvas,'pointerdown',e=>{
    host.unlock();
    press=e.isPrimary&&e.button===0?{id:e.pointerId,x:e.clientX,y:e.clientY,at:performance.now()}:null;
  });
  on(canvas,'pointermove',e=>{if(renderer.view) look(e,1200);});
  on(canvas,'pointercancel',()=>{press=null;});
  on(canvas,'pointerup',e=>{
    const p=press;press=null;
    if(!p||p.id!==e.pointerId||Math.hypot(e.clientX-p.x,e.clientY-p.y)>=10||performance.now()-p.at>=400) return;
    const at=renderer.pick(e.clientX,e.clientY);
    if(!at) return;
    look(e,1800);
    canvas.dataset.shook=renderer.fluid?.touch(...at)??'';
    const part=canvas.dataset.part=partAt(zones,...at);
    // She is thinking about an answer: feel the touch, but do not talk over it.
    if(host.mood()==='waiting') return;
    // In a call a touch interrupts her. A line of her own would keep the microphone shut.
    if(host.calling()){if(host.mood()==='speaking') host.stop();else motion.express(part==='any'?'happy':'shy',2200);return;}
    if(!reactions){motion.express(part==='any'?'happy':'shy',2200);return;}
    const line=opening??reactions.tap(part);
    if(opening) reactions.touch();
    opening=null;
    if(!line) return;
    canvas.dataset.line=line.id;
    host.say(worded(line));
    // The same place is often touched again.
    host.preload(lines.lines.filter(l=>l.part===part).map(l=>worded(l).voice));
  });
  const idle=setInterval(()=>{
    if(!reactions||document.hidden||host.mood()!=='idle'||host.calling()) return;
    const line=reactions.idle();
    if(line){opening=null;host.say(worded(line));}
  },5000);
  on(document,'visibilitychange',()=>{if(!document.hidden) reactions?.touch();});

  // --- Picture ---
  let frame=0,last=performance.now(),drawn=0;
  const tick=now=>{
    frame=requestAnimationFrame(tick);
    // Half the frames are enough while nothing happens, which saves the battery.
    if(!motion.busy&&!renderer.fluid?.active&&now-drawn<30) return;
    const dt=Math.min(.05,Math.max(.001,(now-last)/1000));
    last=drawn=now;
    motion.step(now,dt);
    renderer.resize();renderer.framePortrait(model.frame);renderer.render(dt);
    canvas.dataset.mouth=mouth.open.toFixed(2);
  };
  frame=requestAnimationFrame(tick);
  on(signal,'abort',()=>{cancelAnimationFrame(frame);clearInterval(idle);bubble.hide();});

  let before={};
  return {
    /** Greet in writing. Browsers stay silent until the first touch, which then says it aloud. */
    greet(){
      opening=reactions?.greet()??null;
      if(!opening) return;
      const line=worded(opening);
      host.show(line);host.preload([line.voice]);
    },
    /** Follow the conversation: {mood, emotion, line, voiceSource}. */
    follow(now){
      const {mood,emotion,line,voiceSource}=now,was=before;
      before=now;
      if(mood==='waiting'){
        if(was.mood!=='waiting'){mouth.quiet();motion.look(-.35,-.45,2500);bubble.show('……');reactions?.touch();opening=null;}
        motion.express(emotion,120000);
      }else if(mood==='speaking'){
        if(line!==was.line||was.mood!=='speaking'||voiceSource!==was.voiceSource){
          motion.express(emotion,60000);bubble.show(line);
          if(voiceSource==='text') mouth.mime(line,Math.min(8,.4+line.length*.1));
        }
      }else if(was.mood!==mood||line!==was.line){
        mouth.quiet();
        if(was.mood==='speaking'){motion.faceUntil=performance.now()+900;bubble.hide(3500);reactions?.touch();}
        else{
          motion.express(emotion,4000);
          if(line){bubble.show(line);bubble.hide(readingTime(line));}else bubble.hide();
        }
      }
    }
  };
}
