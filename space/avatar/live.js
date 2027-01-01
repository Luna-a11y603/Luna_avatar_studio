// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// The moving character of a Muse space: draws her, moves her mouth and chooses what she says to a touch.
// What she says is spoken by the page's conversation store, so a reply and a touch never talk over each other.
import {AvatarMeshRenderer} from './mesh_renderer.js';
import {applyProfile,profile} from './tuning.js';
import {Motion} from './motion.js';
import {Bubble} from './bubble.js';
import {createHearts} from './hearts.js';
import {Reactions,readZones,partAt,wording} from './reactions.js';
import {Shake,readShake,chestShake} from './shake.js';
import {Cheek} from './cheek.js';
import {Gyro} from './gyro.js';
import {ShakeDetector,TouchGesture} from './gestures.js';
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
  renderer.setSceneCalm?.(motion.calm);
  applyProfile(renderer,profile(model.id,model.profile));
  const size=renderer.rig.canvasSize,bubble=new Bubble(bubbleElement);
  const hearts=createHearts(canvas.parentElement,{calm:motion.calm});
  let lastPetHeart=0,lastTouchPos=[50,45];
  const touchPct=e=>{
    const box=canvas.getBoundingClientRect();
    return [(e.clientX-box.left)/Math.max(1,box.width)*100,(e.clientY-box.top)/Math.max(1,box.height)*100];
  };
  // Recordings are made with the name the character uses in replies, so that name counts as the recorded one.
  const lines=model.lines&&{...model.lines,name:{...model.lines.name,default_display:host.userName}};
  const reactions=lines?new Reactions(lines):null,zones=model.zones?readZones(model.zones,size):[];
  // Without a painted file, the chest of the touch zones sways, as on the home page.
  const shake=model.shake?readShake(model.id,model.shake):chestShake(model.id,zones,size);
  if(shake) renderer.fluid=new Shake(size,shake,{calm:motion.calm});
  renderer.cheek=new Cheek(size,renderer.rig.pivots,zones,{calm:motion.calm});
  const worded=line=>{
    const {text,voice}=wording(line,lines,'',host.voiceOn());
    return {text,emotion:line.expression,voice:file(voice)};
  };
  const on=(target,name,run)=>target.addEventListener(name,run,{signal});

  // --- Gyro & Touch ---
  const speakEvent=(name,cooldownMs=7000)=>{
    if(!reactions||host.mood()!=='idle'||host.calling()) return false;
    const line=reactions.event(name,{cooldownMs});
    if(!line) return false;
    opening=null;canvas.dataset.line=line.id;host.say(worded(line));
    return true;
  };
  const shakeDetector=new ShakeDetector();
  const gyro=new Gyro(input=>{
    renderer.fluid?.drive(input);
    renderer.driveMotion(input);
    if(!input){shakeDetector.reset();return;}
    if(host.mood()!=='idle'||host.calling()) return;
    const kind=shakeDetector.feed(input,performance.now());
    if(kind){hearts.spawn(50,42,5,true);if(!speakEvent('shake',8000)){motion.shaken(kind);reactions?.touch();}}
  });
  let opening=null,dragOrigin=null,bgPointer=null;
  const look=(e,ms)=>{
    const [x,y]=renderer.toPage(...renderer.rig.pivots.head);
    motion.look((e.clientX-x)/(innerWidth*.45),(e.clientY-y)/(innerHeight*.45),ms);
  };
  // The room of a scene model shifts a little with the pointer.
  const unit=(at,size)=>Math.max(-1,Math.min(1,at/Math.max(1,size)*2-1));
  const driveScene=e=>{
    if(!renderer.hasScene||!renderer.view) return;
    const box=canvas.getBoundingClientRect();
    renderer.driveScene?.({x:unit(e.clientX-box.left,box.width),y:unit(e.clientY-box.top,box.height),source:'pointer'});
  };
  const releaseScene=()=>{bgPointer=null;if(renderer.hasScene) renderer.driveScene?.(null);};
  const dragPoint=e=>{
    if(!dragOrigin) return null;
    const cur=renderer.toCanvas(e.clientX,e.clientY);
    if(!cur) return dragOrigin.at;
    return [dragOrigin.at[0]+cur[0]-dragOrigin.canvas[0],dragOrigin.at[1]+cur[1]-dragOrigin.canvas[1]];
  };
  const answerTap=(e,at)=>{
    if(!at) return;
    const woke=motion.wake({startled:true});
    look(e,1800);
    canvas.dataset.shook=renderer.fluid?.touch(...at)??'';
    const part=canvas.dataset.part=partAt(zones,...at);
    const [px,py]=touchPct(e);
    // She is thinking about an answer: feel the touch, but do not talk over it.
    if(host.mood()==='waiting'){hearts.spawn(px,py,part==='chest'?5:3,false);return;}
    // In a call a touch interrupts her. A line of her own would keep the microphone shut.
    if(host.calling()){hearts.spawn(px,py,part==='chest'?5:3,false);if(host.mood()==='speaking') host.stop();else if(!woke) motion.express(part==='any'?'happy':'shy',2200);return;}
    if(!reactions){hearts.spawn(px,py,part==='chest'?5:3,false);if(!woke) motion.express(part==='any'?'happy':'shy',2200);return;}
    const line=opening??(woke?reactions.event('wake',{cooldownMs:10000}):null)??reactions.tap(part);
    if(opening) reactions.touch();
    opening=null;
    const big=line?.part==='combo';
    hearts.spawn(px,py,big?7:part==='chest'?5:3,big);
    if(!line) return;
    canvas.dataset.line=line.id;
    host.say(worded(line));
    // The same place is often touched again.
    host.preload(lines.lines.filter(l=>l.part===part).map(l=>worded(l).voice));
  };
  const capture=()=>{if(gesture.pointer) try{canvas.setPointerCapture(gesture.pointer.id);}catch{}};
  const gesture=new TouchGesture({
    onPet({dx}){
      capture();motion.pet(dx);canvas.dataset.gesture='pet';reactions?.touch();
      const now=performance.now();
      if(now-lastPetHeart>420){lastPetHeart=now;hearts.spawn(lastTouchPos[0],lastTouchPos[1],2,false);}
    },
    onPetEnd({bounce,total}){canvas.dataset.gesture='';if(bounce&&total>=50){hearts.spawn(lastTouchPos[0],lastTouchPos[1],6,true);speakEvent('pet',7000);}},
    onCheekStart(at){capture();if(at&&renderer.cheek?.start(...at)){motion.cheek();canvas.dataset.gesture='cheek';reactions?.touch();}},
    onCheekMove(at){if(at&&renderer.cheek?.dragging){renderer.cheek.move(...at);motion.cheek();}},
    onCheekEnd({bounce,total}){renderer.cheek?.end({bounce});canvas.dataset.gesture='';if(bounce&&total>=35){hearts.spawn(lastTouchPos[0],lastTouchPos[1],5,false);speakEvent('cheek_pull',7000);}},
    onPressStart(at){capture();motion.wake({startled:true});if(at) canvas.dataset.shook=renderer.fluid?.pressStart(...at)??'';canvas.dataset.gesture='press';reactions?.touch();},
    onPressMove(at){if(at) renderer.fluid?.pressMove(...at);},
    onPressEnd({bounce}){renderer.fluid?.pressEnd({bounce});canvas.dataset.gesture='';if(bounce) hearts.spawn(lastTouchPos[0],lastTouchPos[1],4,false);},
  });
  on(canvas,'pointerdown',e=>{
    host.unlock();
    if(!e.isPrimary||e.button!==0) return;
    if(gesture.pointer) gesture.cancel(gesture.pointer.id);
    const at=renderer.pick(e.clientX,e.clientY),start=at&&renderer.toCanvas(e.clientX,e.clientY);
    if(!at||!start){
      dragOrigin=null;
      // Dragging the room looks around. It never reaches the gesture, so it cannot become a tap on her.
      if(renderer.hasScene&&renderer.view){
        bgPointer=e.pointerId;
        try{canvas.setPointerCapture(e.pointerId);}catch{}
        look(e,1400);driveScene(e);
      }
      return;
    }
    dragOrigin={at,canvas:start};
    const part=zones.length?partAt(zones,...at):(at[1]<renderer.rig.pivots.head[1]+renderer.rig.canvasSize[1]*.15?'head':'any');
    const side=renderer.fluid?.stateful?renderer.fluid.sideAt(...at):null;
    const cheekable=Boolean(renderer.cheek?.contains(...at));
    lastTouchPos=touchPct(e);
    gesture.down({id:e.pointerId,x:e.clientX,y:e.clientY,now:performance.now(),picture:at,part,side,cheekable});
  });
  on(canvas,'pointermove',e=>{
    if(gesture.mode){
      lastTouchPos=touchPct(e);
      gesture.move({id:e.pointerId,x:e.clientX,y:e.clientY,now:performance.now(),picture:dragPoint(e)});
      if(gesture.mode==='pet'||gesture.mode==='cheek'||gesture.pointer?.pettable||gesture.pointer?.cheekable) return;
    }
    if(bgPointer!==null&&e.pointerId!==bgPointer) return;
    if(renderer.view) look(e,bgPointer===null?1200:1400);
    // While she is held the room stays still, or she would slide under the finger.
    if(e.isPrimary&&gesture.mode!=='press') driveScene(e);
  });
  on(canvas,'pointerleave',e=>{if(e.isPrimary) releaseScene();});
  const dropPointer=e=>{if(e.pointerId===bgPointer) releaseScene();gesture.cancel(e.pointerId);if(!gesture.mode) dragOrigin=null;};
  on(canvas,'pointercancel',dropPointer);
  on(canvas,'lostpointercapture',dropPointer);
  on(canvas,'pointerup',e=>{
    if(e.pointerId===bgPointer){if(e.pointerType==='mouse') bgPointer=null;else releaseScene();}
    const res=gesture.up({id:e.pointerId,x:e.clientX,y:e.clientY,now:performance.now(),picture:dragPoint(e)});
    if(!gesture.mode) dragOrigin=null;
    if(res==='tap') answerTap(e,renderer.pick(e.clientX,e.clientY));
  });
  const idle=setInterval(()=>{
    if(!reactions||document.hidden||host.mood()!=='idle'||host.calling()) return;
    const line=reactions.idle();
    if(line){opening=null;host.say(worded(line));}
  },5000);
  on(document,'visibilitychange',()=>{
    if(document.hidden){if(gesture.pointer) gesture.cancel(gesture.pointer.id);dragOrigin=null;releaseScene();}
    else reactions?.touch();
  });
  if(Gyro.supported()&&Gyro.secure()&&!Gyro.needsPermission()) void gyro.enable();

  // --- Picture ---
  let frame=0,last=performance.now(),drawn=0,wasDozing=false;
  const tick=now=>{
    frame=requestAnimationFrame(tick);
    gesture.tick(performance.now());
    // Half the frames are enough while nothing happens, which saves the battery.
    if(!motion.busy&&!renderer.fluid?.active&&!renderer.cheek?.active&&!renderer.hairActive&&!renderer.sceneActive&&now-drawn<30) return;
    const dt=Math.min(.05,Math.max(.001,(now-last)/1000));
    last=drawn=now;
    if(host.calling()) motion.wake();
    if(renderer.cheek?.dragging){motion.cheek();reactions?.touch();}
    motion.step(now,dt);
    if(motion.dozing!==wasDozing){wasDozing=motion.dozing;canvas.dataset.dozing=wasDozing?'1':'';}
    renderer.resize();if(renderer.hasScene) renderer.frameScene(model.frame);else renderer.framePortrait(model.frame);renderer.render(dt);
    canvas.dataset.mouth=mouth.open.toFixed(2);
  };
  frame=requestAnimationFrame(tick);
  // Do not pass {signal} to the abort listener itself, or the DOM removes it before firing abort.
  signal.addEventListener('abort',()=>{cancelAnimationFrame(frame);clearInterval(idle);gyro.disable();bubble.hide();hearts.destroy();},{once:true});

  let before={};
  return {
    /** Toggle motion-sensor shake on mobile (must be called directly from a user tap on iOS). */
    toggleGyro(){
      if(gyro.active){gyro.disable();return Promise.resolve(false);}
      return gyro.enable().then(r=>!!r.ok);
    },
    gyroNeedsTap:Gyro.supported()&&Gyro.secure()&&Gyro.needsPermission(),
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
