// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// Interactive zoom/pan/pinch controller for stage editors (zones.html, shake.html).
// Inspired by Luna's history-inpaint.js: keeps CSS transform zoom, iOS Safari two-finger pinch,
// wheel zoom around cursor, Space/middle-button pan, and stray-stroke cancellation in one place.
import {clampZoom,zoomAtPoint,nextZoomStep,panZoom,pinchZoom,zoomTransform} from './zoom.js';

export function attachZoomView(stage,viewport,{
  zoomInBtn,zoomOutBtn,zoomResetBtn,
  isPanTool=()=>false,
  onCancelDraw=()=>{},
  onChange=()=>{},
}={}){
  let state={scale:1,x:0,y:0};
  let spaceHeld=false,panDrag=null,gesture=null,touchPinch=false,waitForRelease=false;
  const pointers=new Map();

  const stageSize=()=>[stage.clientWidth||1,stage.clientHeight||1];
  const localPos=e=>{const r=stage.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};};
  const touchPair=list=>[localPos(list[0]),localPos(list[1])];

  function syncButtons(){
    if(zoomResetBtn){
      zoomResetBtn.textContent=Math.round(state.scale*100)+'%';
      zoomResetBtn.disabled=state.scale<=1.001&&Math.abs(state.x)<.5&&Math.abs(state.y)<.5;
    }
    if(zoomOutBtn) zoomOutBtn.disabled=state.scale<=1.001;
    if(zoomInBtn) zoomInBtn.disabled=state.scale>=7.95;
  }

  function apply(next){
    const [w,h]=stageSize();
    state=clampZoom(next,w,h);
    viewport.style.transform=zoomTransform(state);
    stage.classList.toggle('zoomed',state.scale>1.001);
    syncButtons();
    onChange(state);
  }

  function step(dir,focal=null){
    const [w,h]=stageSize();
    apply(zoomAtPoint(state,nextZoomStep(state.scale,dir),focal??{x:w/2,y:h/2},w,h));
  }

  function reset(){apply({scale:1,x:0,y:0});}

  const isPanMode=()=>spaceHeld||isPanTool();

  // Wheel zooms smoothly around the cursor.
  stage.addEventListener('wheel',e=>{
    if(e.deltaY===0) return;
    e.preventDefault();
    const [w,h]=stageSize();
    const factor=e.ctrlKey?Math.exp(-e.deltaY*0.01):Math.exp(-e.deltaY*0.0022);
    apply(zoomAtPoint(state,state.scale*factor,localPos(e),w,h));
  },{passive:false});

  // Two-finger touch pinch & pan; blocks Safari page-pinch and cancels any half-drawn stroke.
  stage.addEventListener('touchstart',e=>{
    if(e.touches.length>=2){
      e.preventDefault();
      onCancelDraw();
      panDrag=null;
      touchPinch=true;
      waitForRelease=true;
      gesture={start:{...state},touches:touchPair(e.touches)};
    }else if(e.touches.length===1&&!touchPinch&&!panDrag){
      pointers.clear();gesture=null;waitForRelease=false;
    }
  },{passive:false});

  stage.addEventListener('touchmove',e=>{
    if(!touchPinch||!gesture||e.touches.length<2) return;
    e.preventDefault();
    apply(pinchZoom(gesture.start,gesture.touches,touchPair(e.touches),...stageSize()));
  },{passive:false});

  const endTouch=e=>{
    const left=e.touches?e.touches.length:0;
    if(left<2&&touchPinch) gesture=null;
    if(left>0) return;
    if(touchPinch||e.type==='touchcancel'){
      touchPinch=false;gesture=null;waitForRelease=false;pointers.clear();panDrag=null;
    }
  };
  stage.addEventListener('touchend',endTouch,{passive:false});
  stage.addEventListener('touchcancel',endTouch,{passive:false});

  // Pointer capture for pan tool, Space+drag, middle mouse button, and multi-pointer pinch fallback.
  stage.addEventListener('pointerdown',e=>{
    const pos=localPos(e);
    pointers.set(e.pointerId,pos);
    if(touchPinch) return;
    if(pointers.size>=2){
      onCancelDraw();
      panDrag=null;
      waitForRelease=true;
      gesture={start:{...state},touches:Array.from(pointers.values()).slice(0,2)};
      e.stopPropagation();
      return;
    }
    if(waitForRelease){e.stopPropagation();return;}
    const wantPan=e.button===1||(e.button===0&&isPanMode());
    if(!wantPan) return;
    e.preventDefault();
    e.stopPropagation();
    panDrag={id:e.pointerId,last:pos};
    stage.classList.add('panning');
    if(e.pointerType!=='touch') try{stage.setPointerCapture(e.pointerId);}catch{}
  },{capture:true});

  stage.addEventListener('pointermove',e=>{
    if(touchPinch) return;
    if(!pointers.has(e.pointerId)) return;
    const pos=localPos(e);
    pointers.set(e.pointerId,pos);
    if(gesture&&pointers.size>=2){
      e.preventDefault();
      e.stopPropagation();
      apply(pinchZoom(gesture.start,gesture.touches,Array.from(pointers.values()).slice(0,2),...stageSize()));
      return;
    }
    if(panDrag&&panDrag.id===e.pointerId){
      e.preventDefault();
      e.stopPropagation();
      apply(panZoom(state,pos.x-panDrag.last.x,pos.y-panDrag.last.y,...stageSize()));
      panDrag.last=pos;
    }
  },{capture:true});

  const endPointer=e=>{
    pointers.delete(e.pointerId);
    if(panDrag&&panDrag.id===e.pointerId){
      panDrag=null;
      stage.classList.remove('panning');
    }
    if(pointers.size<2) gesture=null;
    if(pointers.size===0) waitForRelease=false;
  };
  stage.addEventListener('pointerup',endPointer,{capture:true});
  stage.addEventListener('pointercancel',endPointer,{capture:true});

  // Space key temporarily enables pan mode while held (outside text inputs).
  addEventListener('keydown',e=>{
    if(e.code==='Space'&&!e.repeat&&!['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName)){
      e.preventDefault();
      spaceHeld=true;
      stage.classList.add('space-pan');
    }
  });
  addEventListener('keyup',e=>{
    if(e.code==='Space'&&spaceHeld){
      spaceHeld=false;
      stage.classList.remove('space-pan');
    }
  });
  addEventListener('blur',()=>{spaceHeld=false;stage.classList.remove('space-pan','panning');pointers.clear();panDrag=null;gesture=null;touchPinch=false;waitForRelease=false;});

  zoomInBtn?.addEventListener('click',()=>step(1));
  zoomOutBtn?.addEventListener('click',()=>step(-1));
  zoomResetBtn?.addEventListener('click',reset);

  syncButtons();
  return {
    get state(){return state;},
    get busy(){return touchPinch||waitForRelease||Boolean(panDrag)||Boolean(gesture)||isPanMode();},
    apply,step,reset,
    reclamp(){apply(state);},
  };
}
