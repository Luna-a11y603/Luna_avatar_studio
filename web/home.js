// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
import {AvatarMeshRenderer} from './mesh_renderer.js';
import {LipSyncEngine} from './lipsync.js';
import {loadProfile,applyProfile,profile} from './tuning.js';
import {Motion} from './motion.js';
import {Bubble,styles} from './bubble.js';
import {Reactions,readZones,partAt,tapFace,zonesKey,wording} from './reactions.js';
import {Shake,loadShake,chosenModel} from './shake.js';
import {Cheek} from './cheek.js';
import {Gyro} from './gyro.js';
import {ShakeDetector,TouchGesture} from './gestures.js';
import {SCENES,sceneAt,backgroundForScene} from './atmosphere.js';
import {Chat} from './chat.js';
import {Ears} from './ears.js';
import {createHearts} from './hearts.js';
import * as backgrounds from './backgrounds.js';

const $=id=>document.getElementById(id);
const KEY='luna.home.v1';
const read=()=>{try{return JSON.parse(localStorage.getItem(KEY))||{};}catch{return {};}};
const prefs={voice:true,bubble:true,autoHide:true,style:'cloud',gyro:false,hidden:[],models:{},...read()};
const save=()=>{try{localStorage.setItem(KEY,JSON.stringify(prefs));}catch{/* The page still works without storage. */}};
const queryParams=new URLSearchParams(location.search);
const previewScene=SCENES.includes(queryParams.get('scene'))?queryParams.get('scene'):null;
const previewDoze=queryParams.has('doze')?Number(queryParams.get('doze')):NaN;

const canvas=$('live'),renderer=new AvatarMeshRenderer(canvas),lip=new LipSyncEngine(),bubble=new Bubble($('bubble'));
const motion=new Motion(renderer,lip,Number.isFinite(previewDoze)&&previewDoze>=0
  ?{dozeAfterMs:previewDoze*1000,dozeRampMs:Math.min(12000,Math.max(1500,previewDoze*600))}:undefined),dialog=$('settings');
const hearts=createHearts($('stage'),{calm:motion.calm});
let gyroState='off',lastPetHeart=0,lastTouchPos=[50,45];
const shakeDetector=new ShakeDetector();
const gyro=new Gyro(input=>{
  renderer.fluid?.drive(input);
  renderer.driveMotion(input);
  if(!input){shakeDetector.reset();return;}
  if(document.hidden||dialog.open||$('log').open||document.body.dataset.chat||ears.busy||$('message').value||motion.speaking) return;
  const kind=shakeDetector.feed(input,performance.now());
  if(kind){
    hearts.spawn(50,42,5,true);
    const line=reactions?.event('shake',{cooldownMs:8000});
    if(line){opening=null;document.body.dataset.line=line.id;say(line);}
    else{motion.shaken(kind);reactions?.touch();}
  }
},{onState(s){gyroState=s;syncGyro();}});
renderer.bgMode='transparent';
let id,own,reactions=null,zones=[],opening=null,turn=0,folder='';
if(new URLSearchParams(location.search).get('debug')==='audio'){
  const box=document.body.appendChild(document.createElement('pre'));
  box.style.cssText='position:fixed;left:4px;top:4px;z-index:99;max-width:96vw;max-height:40vh;overflow:auto;margin:0;padding:6px;font:11px/1.3 monospace;color:#fff;background:#000a;pointer-events:none;white-space:pre-wrap';
  lip.log=text=>{box.textContent=(new Date().toLocaleTimeString()+' '+text+'\n'+box.textContent).slice(0,3000);};
}
const clips=new Map(),loaded=new Map(),wait=ms=>new Promise(done=>setTimeout(done,ms));
const readingTime=text=>Math.min(9000,2400+text.length*170);

// --- Speaking ---
async function clip(path){
  if(!path||!/^voice\/[\w-]+\.\w+$/.test(path)) return null;
  if(!clips.has(path)){
    clips.set(path,fetch(folder+path).then(r=>r.ok?r.arrayBuffer():null).catch(()=>null).then(b=>{loaded.set(path,b);return b;}));
    if(clips.size>80){const first=clips.keys().next().value;clips.delete(first);loaded.delete(first);}
  }
  return clips.get(path);
}
function put(text){
  if(prefs.bubble) bubble.show(text);
}
async function say(line,aloud=true){
  if(!line) return;
  const mine=++turn,{text,voice}=wording(line,reactions.data,own.name,prefs.voice);
  const fading=lip.isPlaying;
  lip.stopClip(120);
  put(text);
  if(!aloud){if(prefs.autoHide) bubble.hide(readingTime(text));return;}
  motion.express(line.expression,Math.min(8000,2400+text.length*140));
  let played=false;
  lip.log?.(`line ${line.id} voice=${voice??'-'} loaded=${loaded.has(voice)?!!loaded.get(voice):'no'}`);
  if(prefs.voice){
    // Quick taps replace each other here, so only the last one is heard.
    // A phone plays only in the tap itself, so a voice already here starts without waiting.
    const [bytes]=loaded.has(voice)&&!fading?[loaded.get(voice)]:await Promise.all([clip(voice),wait(fading?140:0)]);
    if(mine!==turn) return;
    if(bytes) try{await lip.playClip(bytes);played=true;}catch{/* Show the subtitle only. */}
    if(mine!==turn) return;
  }
  if(!played) lip.startDemoSpeech(Math.min(8,.4+text.length*.13),text);
  motion.hold(900);
  if(prefs.autoHide) bubble.hide(played?2600:readingTime(text));
}
// --- Conversation ---
let chat=null,replying=false,talks=0;
const calls=()=>own.name||reactions?.data.name?.default_display||'あなた';
async function converse(text){
  if(replying||!text) return;
  stopEars();
  replying=true;$('send').disabled=$('mic').disabled=true;document.body.dataset.chat='waiting';
  const mine=++turn,talk=++talks,queue=[];
  let failed='',finished=false,wake=()=>{};
  lip.stopClip(120);put('……');motion.look(-.35,-.45,2500);reactions?.touch();
  // Receive and prepare voices while earlier sentences are still being said.
  const receive=(async()=>{
    try{
      for await(const s of chat.talk(text,calls())){
        queue.push({...s,sound:prefs.voice&&mine===turn?chat.speech(s,reactions?.data.tts?.instructions):null});wake();
      }
    }catch(e){failed=e.message;}
    finished=true;wake();
    replying=false;$('send').disabled=$('mic').disabled=false;
    await chat.load().catch(()=>{});
    if($('log').open) showLog();
  })();
  let said=0,played=false;
  while(mine===turn){
    if(said===queue.length){
      if(finished) break;
      await new Promise(done=>{wake=done;});
      continue;
    }
    const s=queue[said++],bytes=await s.sound;
    if(mine!==turn) break;
    document.body.dataset.chat='speaking';
    put(s.text);motion.express(s.face,Math.min(8000,2400+s.text.length*140));
    played=false;
    if(bytes) try{await lip.playClip(bytes);played=true;}catch{/* Show the subtitle only. */}
    if(!played){
      const seconds=Math.min(8,.4+s.text.length*.13);
      lip.startDemoSpeech(seconds,s.text);await wait(seconds*1000+500);
    }
  }
  if(mine===turn){
    motion.hold(900);
    if(failed) bubble.show(failed);
    if(failed||prefs.autoHide||!prefs.bubble) bubble.hide(failed?8000:3500);
  }
  await receive;
  // The next message may already be waiting for its answer.
  if(talk===talks){document.body.dataset.chat='';reactions?.touch();}
}
// Speaking into the message field. What was heard is shown first, and sent by hand.
const ears=new Ears(),hints={opening:'マイクを準備中…',listening:'聞いています…',writing:'文字にしています…'};
async function dictate(){
  if(document.body.dataset.ears==='writing') return;
  if(ears.busy) return document.body.dataset.ears==='listening'?ears.done():stopEars();
  if(replying) return;
  lip.unlock();hush();opening=null;reactions?.touch();
  const field=$('message');
  try{
    const text=await ears.listen({onstate(state){
      document.body.dataset.ears=state;
      $('mic').setAttribute('aria-pressed',!!state);
      field.placeholder=hints[state]??'話しかける';
    }});
    if(text) field.value=(field.value+text).slice(0,field.maxLength);
  }catch(e){bubble.show(e.message);bubble.hide(8000);}
  reactions?.touch();
}
function showLog(){
  const p=(text,mine)=>{const el=document.createElement('p');el.textContent=text;if(mine) el.className='mine';return el;};
  let day='';
  $('turns').replaceChildren(...chat.turns.slice(-100).flatMap(t=>{
    const date=new Date(t.at),name=date.toLocaleDateString('ja-JP',{month:'long',day:'numeric',weekday:'short'}),out=[];
    if(name!==day){const el=document.createElement('time');el.textContent=day=name;out.push(el);}
    return [...out,p(t.user,true),p(t.reply.map(s=>s.text).join(''))];
  }));
  $('memories').replaceChildren(...chat.memories.map(m=>{
    const li=document.createElement('li'),drop=document.createElement('button');
    drop.textContent='消す';drop.setAttribute('aria-label',`「${m.text}」を消す`);drop.onclick=()=>edit({do:'drop',id:m.id});
    li.append(m.text,drop);return li;
  }));
  if(!chat.memories.length){const li=document.createElement('li');li.className='none';li.textContent='まだありません。会話の中で大事なことを覚えます。';$('memories').append(li);}
  $('forget').disabled=!chat.turns.length;
}
async function edit(body){
  $('log-note').textContent='';
  try{await chat.edit(body);showLog();return true;}catch(e){$('log-note').textContent=e.message;return false;}
}
async function bindChat(){
  chat=new Chat(id);
  try{await chat.load();}catch(e){$('chat-note').textContent=e.message;return;}
  if(!chat.ready){
    $('chat-note').textContent=!chat.persona?'会話には、このキャラの口調の資料が必要です（README の「会話する」）。':'会話するには、サーバーに LLM の接続先を指定します（README の「会話する」）。';
    return;
  }
  $('chat-open').hidden=false;
  $('chat-open').onclick=()=>{
    const open=$('composer').hidden;
    $('composer').hidden=!open;document.body.classList.toggle('chatting',open);$('chat-open').setAttribute('aria-expanded',open);
    if(!open) stopEars();
    if(open){lip.unlock();$('message').focus();chat.warm(calls());reactions?.touch();}
  };
  $('mic').hidden=!chat.hears;$('mic').onclick=dictate;
  // Return also confirms a Japanese word; that one must not send.
  $('message').onkeydown=e=>{if(e.key==='Enter'&&(e.isComposing||e.keyCode===229)) e.preventDefault();};
  $('composer').onsubmit=e=>{
    e.preventDefault();
    const text=$('message').value.trim();
    if(!text||replying) return;
    lip.unlock();opening=null;$('message').value='';converse(text);
  };
  $('log-open').onclick=async()=>{
    await chat.load().catch(()=>{});
    showLog();$('log').showModal();$('log').scrollTop=$('turns').offsetHeight-$('log').clientHeight+60;};
  $('log-close').onclick=()=>$('log').close();
  $('memory-form').onsubmit=async e=>{e.preventDefault();const text=$('memory').value.trim();if(text&&await edit({do:'remember',text})) $('memory').value='';};
  $('forget').onclick=()=>{if(confirm('会話の履歴を全部消します。元に戻せません。覚えていることは残ります。')) edit({do:'forget'});};
  const view=window.visualViewport;
  view?.addEventListener('resize',()=>document.body.style.setProperty('--keyboard',Math.max(0,innerHeight-view.height-view.offsetTop)+'px'));
}
function stopEars(){
  if(!ears.cancel()) return;
  document.body.dataset.ears='';$('mic').setAttribute('aria-pressed',false);$('message').placeholder='話しかける';
}
function hush(){turn++;lip.stopClip(120);bubble.hide();}

// --- Touch ---
let tapped=false,dragOrigin=null,bgPointer=null;
function stagePoint(clientX,clientY){
  if(renderer.rotated===90) return [clientY,innerWidth-clientX,innerHeight,innerWidth];
  return [clientX,clientY,innerWidth,innerHeight];
}
function look(e,ms){
  const [ex,ey,sw,sh]=stagePoint(e.clientX,e.clientY);
  const [hx,hy]=stagePoint(...renderer.toPage(...renderer.rig.pivots.head));
  motion.look((ex-hx)/(sw*.45),(ey-hy)/(sh*.45),ms);
}
// The room of a scene model shifts a little with the pointer.
const unit=(at,size)=>Math.max(-1,Math.min(1,at/Math.max(1,size)*2-1));
function driveScene(e){
  if(!renderer.hasScene||!renderer.view) return;
  const [ex,ey,sw,sh]=stagePoint(e.clientX,e.clientY);
  renderer.driveScene?.({x:unit(ex,sw),y:unit(ey,sh),source:'pointer'});
}
function releaseScene(){bgPointer=null;if(renderer.hasScene) renderer.driveScene?.(null);}
function dragPoint(e){
  if(!dragOrigin) return null;
  const cur=renderer.toCanvas(e.clientX,e.clientY);
  if(!cur) return dragOrigin.at;
  return [dragOrigin.at[0]+cur[0]-dragOrigin.canvas[0],dragOrigin.at[1]+cur[1]-dragOrigin.canvas[1]];
}
const capture=()=>{if(gesture.pointer) try{canvas.setPointerCapture(gesture.pointer.id);}catch{}};
function speakEvent(name,cooldownMs=7000){
  if(!reactions||document.body.dataset.chat||ears.busy||motion.speaking) return false;
  const line=reactions.event(name,{cooldownMs});
  if(!line) return false;
  lip.unlock();opening=null;document.body.dataset.line=line.id;say(line);
  return true;
}
const gesture=new TouchGesture({
  onPet({dx}){
    capture();motion.pet(dx);document.body.dataset.gesture='pet';reactions?.touch();
    const now=performance.now();
    if(now-lastPetHeart>420){lastPetHeart=now;hearts.spawn(lastTouchPos[0],lastTouchPos[1],2,false);}
  },
  onPetEnd({bounce,total}){
    document.body.dataset.gesture='';
    if(bounce&&total>=50){hearts.spawn(lastTouchPos[0],lastTouchPos[1],6,true);speakEvent('pet',7000);}
  },
  onCheekStart(at){capture();if(at&&renderer.cheek?.start(...at)){motion.cheek();document.body.dataset.gesture='cheek';reactions?.touch();}},
  onCheekMove(at){if(at&&renderer.cheek?.dragging){renderer.cheek.move(...at);motion.cheek();}},
  onCheekEnd({bounce,total}){
    renderer.cheek?.end({bounce});document.body.dataset.gesture='';
    if(bounce&&total>=35){hearts.spawn(lastTouchPos[0],lastTouchPos[1],5,false);speakEvent('cheek_pull',7000);}
  },
  onPressStart(at){capture();motion.wake({startled:true});if(at) document.body.dataset.shook=renderer.fluid?.pressStart(...at)??'';document.body.dataset.gesture='press';reactions?.touch();},
  onPressMove(at){if(at) renderer.fluid?.pressMove(...at);},
  onPressEnd({bounce}){
    renderer.fluid?.pressEnd({bounce});document.body.dataset.gesture='';
    if(bounce) hearts.spawn(lastTouchPos[0],lastTouchPos[1],4,false);
  },
});
canvas.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0) return;
  tapped=false;if(gesture.pointer) gesture.cancel(gesture.pointer.id);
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
  const [gx,gy,sw,sh]=stagePoint(e.clientX,e.clientY);
  lastTouchPos=[gx/Math.max(1,sw)*100,gy/Math.max(1,sh)*100];
  gesture.down({id:e.pointerId,x:gx,y:gy,now:performance.now(),picture:at,part,side,cheekable});
});
canvas.addEventListener('pointermove',e=>{
  if(gesture.mode){
    const [gx,gy,sw,sh]=stagePoint(e.clientX,e.clientY);
    lastTouchPos=[gx/Math.max(1,sw)*100,gy/Math.max(1,sh)*100];
    gesture.move({id:e.pointerId,x:gx,y:gy,now:performance.now(),picture:dragPoint(e)});
    if(gesture.mode==='pet'||gesture.mode==='cheek'||gesture.pointer?.pettable||gesture.pointer?.cheekable) return;
  }
  if(bgPointer!==null&&e.pointerId!==bgPointer) return;
  if(renderer.view) look(e,bgPointer===null?1200:1400);
  // While she is held the room stays still, or she would slide under the finger.
  if(e.isPrimary&&gesture.mode!=='press') driveScene(e);
});
canvas.addEventListener('pointerleave',e=>{if(e.isPrimary) releaseScene();});
// Touch has implicit pointer capture, so lostpointercapture fires between pointerup and click; only pointercancel clears tapped.
const dropPointer=e=>{if(e.pointerId===bgPointer) releaseScene();gesture.cancel(e.pointerId);if(!gesture.mode) dragOrigin=null;};
canvas.addEventListener('pointercancel',e=>{tapped=false;dropPointer(e);});
canvas.addEventListener('lostpointercapture',dropPointer);
canvas.addEventListener('pointerup',e=>{
  if(e.pointerId===bgPointer){if(e.pointerType==='mouse') bgPointer=null;else releaseScene();}
  const [gx,gy]=stagePoint(e.clientX,e.clientY);
  const res=gesture.up({id:e.pointerId,x:gx,y:gy,now:performance.now(),picture:dragPoint(e)});
  tapped=res==='tap';
  if(!gesture.mode) dragOrigin=null;
});
// iPhone lets a page start sound only from a click or the end of a touch, so the tap is answered here.
canvas.addEventListener('click',e=>{
  if(!tapped) return;
  tapped=false;lip.unlock();
  const at=renderer.pick(e.clientX,e.clientY);
  if(!at) return;
  const woke=motion.wake({startled:true});
  look(e,1800);
  document.body.dataset.shook=renderer.fluid?.touch(...at)??'';
  const part=partAt(zones,...at);
  document.body.dataset.part=part;
  motion.nudge(at[0]/renderer.rig.canvasSize[0]*2-1);
  const [hx,hy,hsw,hsh]=stagePoint(e.clientX,e.clientY);
  const px=hx/Math.max(1,hsw)*100,py=hy/Math.max(1,hsh)*100;
  // Do not talk over an answer.
  if(document.body.dataset.chat||ears.busy){hearts.spawn(px,py,part==='chest'?5:3,false);if(!woke) motion.express(tapFace(part),1800);return;}
  if(!reactions){hearts.spawn(px,py,part==='chest'?5:3,false);if(!woke) motion.express(tapFace(part),2200);return;}
  const greeting=opening;opening=null;
  const line=greeting??(woke?reactions.event('wake',{cooldownMs:10000}):null)??reactions.tap(part);
  if(greeting) reactions.touch();
  document.body.dataset.line=line?.id??'';
  const big=line?.part==='combo';
  hearts.spawn(px,py,big?7:part==='chest'?5:3,big);
  if(line) say(line); else if(!woke) motion.express(tapFace(part),2200);
});
setInterval(()=>{
  if(!reactions||document.hidden||dialog.open||$('log').open||document.body.dataset.chat||ears.busy||$('message').value||motion.speaking) return;
  const line=reactions.idle();
  if(line){opening=null;say(line);}
},5000);
document.addEventListener('visibilitychange',()=>{
  if(document.hidden){hush();stopEars();if(gesture.pointer) gesture.cancel(gesture.pointer.id);tapped=false;dragOrigin=null;releaseScene();}
  else reactions?.touch();
});

// --- Picture ---
let last=performance.now(),drawn=0,wasDozing=false;
function tick(now){
  requestAnimationFrame(tick);
  gesture.tick(performance.now());
  // Half the frames are enough while nothing happens, which saves the battery.
  if(!motion.busy&&!renderer.fluid?.active&&!renderer.cheek?.active&&!renderer.hairActive&&!renderer.sceneActive&&now-drawn<30) return;
  const dt=Math.min(.05,Math.max(.001,(now-last)/1000));
  last=drawn=now;
  if(renderer.cheek?.dragging){motion.cheek();reactions?.touch();}
  motion.step(now,dt);
  if(motion.dozing!==wasDozing){wasDozing=motion.dozing;document.body.dataset.dozing=wasDozing?'1':'';}
  renderer.resize();if(renderer.hasScene) renderer.frameScene(own);else renderer.framePortrait(own);renderer.render(dt);
}
function clock(){
  const now=new Date();
  $('time').textContent=now.toLocaleTimeString('ja-JP',{hour:'2-digit',minute:'2-digit'});
  $('date').textContent=now.toLocaleDateString('ja-JP',{month:'long',day:'numeric',weekday:'short'});
  if(backs.length) syncAtmosphere(now);
}

// --- Backgrounds ---
let backs=[],appliedBack=null;
const none={id:'none',name:'なし',url:''};
function currentBack(date=new Date()){
  if(previewScene){
    const target=backgroundForScene(previewScene);
    return backs.find(b=>b.id===target)??backgrounds.bundled.find(b=>b.id===target)??none;
  }
  if(own?.autoBack){
    const target=backgroundForScene(sceneAt(date));
    return backs.find(b=>b.id===target)??backs[0]??none;
  }
  return backs.find(b=>b.id===own?.back)??backs[0]??none;
}
function syncAtmosphere(date=new Date()){
  const now=currentBack(date);
  $('back').hidden=!!renderer.hasScene;
  if(renderer.hasScene){
    appliedBack=null;
    $('back').style.backgroundImage='';
  }else if(now.id!==appliedBack){
    appliedBack=now.id;
    $('back').style.backgroundImage=now.url?`url("${now.url}")`:'';
  }
  document.body.dataset.scene=previewScene??(own?.autoBack?sceneAt(date):'');
}
async function listBacks(){
  let added=[];
  try{added=await backgrounds.added();}catch{$('back-note').textContent='このブラウザには背景を保存できません';}
  backs=[...backgrounds.bundled.filter(b=>!prefs.hidden.includes(b.id)),...added,none];
  showBacks();
}
function showBacks(){
  const now=currentBack();
  syncAtmosphere();
  $('backs').replaceChildren(...backs.map(b=>{
    const el=document.createElement('button'),pic=document.createElement('i'),label=document.createElement('span');
    el.type='button';el.setAttribute('role','radio');el.setAttribute('aria-checked',!own.autoBack&&b===now);
    if(b.url) pic.style.backgroundImage=`url("${b.url}")`;
    label.textContent=b.name;el.append(pic,label);
    el.onclick=()=>{own.autoBack=false;own.back=b.id;save();showBacks();};
    return el;
  }));
  $('auto-back').checked=!!own.autoBack;
  $('remove-back').disabled=!!renderer.hasScene||!!previewScene||!!own.autoBack||now===none;
  $('restore-backs').hidden=!prefs.hidden.length;
  // An error about an added photo stays.
  if(renderer.hasScene&&!$('back-note').textContent) $('back-note').textContent='このモデルは専用の背景シーンを使っています';
}
function bindBacks(){
  $('backs').setAttribute('role','radiogroup');$('backs').setAttribute('aria-label','背景');
  $('auto-back').onchange=()=>{own.autoBack=$('auto-back').checked;save();showBacks();};
  $('add-back').onclick=()=>$('back-file').click();
  $('back-file').onchange=async e=>{
    const files=[...e.target.files];e.target.value='';
    $('back-note').textContent='';
    for(const file of files) try{own.autoBack=false;own.back=(await backgrounds.add(file)).id;}catch(err){$('back-note').textContent=err.message||'背景を保存できません';}
    save();await listBacks();
  };
  $('remove-back').onclick=async()=>{
    if(previewScene||own.autoBack) return;
    const now=backs.find(b=>b.id===own.back)??backs[0];
    if(now.own){
      if(!confirm(`「${now.name}」を消します。元の写真は消えませんが、この一覧には戻せません。`)) return;
      try{await backgrounds.remove(now.id);}catch{$('back-note').textContent='背景を消せません';return;}
    }else prefs.hidden=[...prefs.hidden,now.id];
    const at=backs.indexOf(now);
    own.back=(backs[at+1]??none).id;
    save();await listBacks();
  };
  $('restore-backs').onclick=()=>{prefs.hidden=[];save();listBacks();};
}

// --- Settings ---
function bindSettings(models){
  for(const m of models) $('model').add(new Option(m.name,m.id));
  $('model').value=id;
  $('model').onchange=()=>location.assign('/home.html?model='+encodeURIComponent($('model').value));
  for(const [k,s] of Object.entries(styles)) $('style').add(new Option(s.label,k));
  const query='?model='+encodeURIComponent(id);
  $('zones').href='/zones.html'+query;$('shake').href='/shake.html'+query;$('face').href='/edit.html'+query;$('studio').href='/'+query;
  if(renderer.hasScene){$('scale').min='100';own.scale=Math.max(100,own.scale);}
  for(const k of ['scale','x','y']){
    const show=()=>{$(k).value=own[k];$(k+'Val').value=own[k]+' %';};
    $(k).oninput=()=>{own[k]=+$(k).value;show();save();};show();
  }
  $('recenter').onclick=()=>{Object.assign(own,{scale:100,x:0,y:0});save();for(const k of ['scale','x','y']){$(k).value=own[k];$(k+'Val').value=own[k]+' %';}};
  for(const [el,k] of [['voice','voice'],['bubble-on','bubble'],['auto-hide','autoHide']]){
    $(el).checked=prefs[k];
    $(el).onchange=()=>{prefs[k]=$(el).checked;save();if(k==='voice'||!prefs.bubble) hush();else if(prefs.autoHide) bubble.hide(2600);};
  }
  $('style').value=styles[prefs.style]?prefs.style:'cloud';bubble.style=$('style').value;
  $('style').onchange=()=>{
    prefs.style=bubble.style=$('style').value;save();
    if(prefs.bubble){bubble.show('こんな形になります');if(prefs.autoHide) bubble.hide(2600);}
  };
  const named=reactions?.data.lines.some(l=>l.text.includes(reactions.data.name?.placeholder??'{name}'));
  $('name-row').hidden=!named;
  if(named){
    const made=reactions.data.name?.default_display??'';
    $('name').placeholder=made;$('name').value=own.name;
    $('name-note').textContent=`録音した声は「${made}」と呼びます。ほかの名前にすると、声が出るときは名前なしのセリフを使います。`;
    $('name').onchange=()=>{own.name=$('name').value.trim();save();};
  }
  $('lines-note').textContent=reactions?'':'このキャラのセリフはまだありません。触ると表情やしぐさで反応します。';
  bindGyro();
  $('open').onclick=()=>{lip.unlock();dialog.showModal();};
  $('close').onclick=()=>dialog.close();
  dialog.onclick=e=>{
    if(e.target!==dialog) return;
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom) dialog.close();
  };
  dialog.onclose=()=>reactions?.touch();
  bindBacks();
}
function syncGyro(note=''){
  $('gyro').checked=gyro.active;
  $('gyro-btn').setAttribute('aria-pressed',gyro.active);
  if(note){$('gyro-note').textContent=note;return;}
  if(gyro.active){
    if(!renderer.fluid?.stateful) $('gyro-note').textContent='三層モデルのときだけ端末の動きに連動します';
    else if(gyroState==='no-signal') $('gyro-note').textContent='動きセンサーの値が届いていません（スマホで開いてお試しください）';
    else $('gyro-note').textContent='端末を振ったり傾けたりすると揺れます';
  }else if(!Gyro.secure()) $('gyro-note').textContent='HTTPS で開くと端末の揺れに連動できます';
  else if(!Gyro.supported()) $('gyro-note').textContent='この端末は動きセンサーに対応していません';
  else $('gyro-note').textContent='';
}
function toggleGyro(on){
  if(!on){gyro.disable();prefs.gyro=false;save();syncGyro();return;}
  // Call enable() synchronously inside the tap handler so iOS Safari accepts requestPermission().
  const req=gyro.enable();
  req.then(res=>{
    if(res.ok){prefs.gyro=true;save();syncGyro();}
    else if(res.reason==='cancelled'){syncGyro();}
    else{
      prefs.gyro=false;save();syncGyro(res.message);
      if(!dialog.open){bubble.show(res.message);if(prefs.autoHide) bubble.hide(5000);}
    }
  });
}
function bindGyro(){
  const mobile=Gyro.needsPermission()||matchMedia('(pointer: coarse)').matches;
  $('gyro-btn').hidden=!mobile||(!Gyro.supported()&&Gyro.secure());
  $('gyro').disabled=!Gyro.supported()&&Gyro.secure();
  $('gyro').onchange=()=>toggleGyro($('gyro').checked);
  $('gyro-btn').onclick=()=>{lip.unlock();toggleGyro(!gyro.active);};
  syncGyro();
  if(prefs.gyro&&Gyro.supported()&&Gyro.secure()&&!Gyro.needsPermission()) toggleGyro(true);
}
async function loadLines(size){
  const res=await fetch(folder+'lines.json',{cache:'no-store'});
  if(res.status===404) return;
  if(!res.ok) throw Error('セリフを読み込めません');
  const data=await res.json();
  reactions=new Reactions(data);
  zones=data.hit_zones?.zones?readZones(data.hit_zones,size):[];
}
async function loadZones(size){
  const saved=localStorage.getItem(zonesKey(id));
  if(saved){zones=readZones(JSON.parse(saved),size);return;}
  const res=await fetch(folder+'zones.json',{cache:'no-store'});
  if(res.ok) zones=readZones(await res.json(),size);
}
function syncOrientation(){
  const wantLandscape=Boolean(renderer.hasScene&&renderer.rig&&renderer.rig.canvasSize[0]>renderer.rig.canvasSize[1]);
  const rotated=wantLandscape&&innerHeight>innerWidth;
  document.body.classList.toggle('force-landscape',rotated);
  document.body.dataset.landscape=wantLandscape?(rotated?'rotated':'native'):'';
  renderer.rotated=rotated?90:0;
  gyro.angleOffset=rotated?90:0;
}
async function boot(){
  const models=await fetch('/assets/models.json',{cache:'no-store'}).then(r=>r.json());
  const known=m=>models.some(x=>x.id===m);
  id=new URLSearchParams(location.search).get('model')??prefs.model;
  if(!known(id)){
    const talk=await fetch('/api/lines').then(r=>r.json()).then(r=>r.models).catch(()=>[]);
    id=talk.find(known)??models[0]?.id;
  }
  prefs.model=id;
  own=prefs.models[id]={scale:100,x:0,y:0,back:'night-room',autoBack:false,name:'',...prefs.models[id]};
  save();folder='/lines/'+id+'/';
  clock();setInterval(clock,1000);
  await listBacks();
  await renderer.loadRig('/assets/models/'+id+'/rig.json');
  renderer.setSceneCalm?.(motion.calm);
  syncOrientation();
  addEventListener('resize',syncOrientation);
  addEventListener('orientationchange',syncOrientation);
  // A scene brings its own room, so the page's background steps aside.
  if(renderer.hasScene) showBacks();
  try{applyProfile(renderer,await loadProfile(id));}catch{applyProfile(renderer,profile(id));}
  const size=renderer.rig.canvasSize;
  let trouble='';
  try{await loadLines(size);}catch(e){trouble=e.message;}
  try{await loadZones(size);}catch{trouble='直した触れる場所を読めないため、はじめの範囲を使っています';}
  try{renderer.fluid=new Shake(size,await loadShake(id,{zones,size}),{calm:motion.calm,model:chosenModel()});}catch{trouble='揺れる範囲を読めないため、揺れを止めています';}
  renderer.cheek=new Cheek(size,renderer.rig.pivots,zones,{calm:motion.calm});
  bindSettings(models);
  await bindChat();
  if(trouble) $('lines-note').textContent=trouble;
  requestAnimationFrame(tick);
  // Browsers stay silent until the first touch, so greet in writing now and aloud on that touch.
  opening=reactions?.greet()??null;
  if(opening) say(opening,false);
  // Fetch the recordings now: a phone lets a voice start only within the tap itself.
  if(prefs.voice) for(const l of reactions?.data.lines??[]) for(const v of [l.voice,l.voice_no_name]) clip(v);
  document.body.dataset.ready=id;
}
boot().catch(e=>{console.error(e);bubble.show('読み込めませんでした。'+e.message);});
