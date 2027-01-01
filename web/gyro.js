// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// Phone accelerometer & gyroscope adapter for Shake.drive().
// Normalizes iOS CoreMotion sign conventions and screen orientation into canvas coordinates (+x right, +y down).

const G=9.80665;
const ACCEL_DEAD=.3,ACCEL_MAX=35;
const TILT_X_DEAD=.06,TILT_Y_DEAD=.12;
const TORQUE_DEAD=2,TORQUE_MAX=40;
const GRAVITY_TAU=.12,DT_MIN=.004,DT_MAX=.05;

const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
export const deadzone=(v,t)=>Math.abs(v)<=t?0:Math.sign(v)*(Math.abs(v)-t);

export function isIOS(nav=typeof navigator==='undefined'?null:navigator){
  if(!nav) return false;
  const ua=nav.userAgent??'';
  return /iPad|iPhone|iPod/.test(ua)||(nav.platform==='MacIntel'&&(nav.maxTouchPoints??0)>1);
}

// Rotate device (x, y) into screen-aligned (+X right, +Y up) coordinates for 0 / 90 / 180 / 270 deg.
export function screenAxes(x,y,angle=0){
  const a=((Math.round((angle??0)/90)*90)%360+360)%360;
  if(a===90) return [-y,x];
  if(a===180) return [-x,-y];
  if(a===270) return [y,-x];
  return [x,y];
}

export const createState=()=>({gx:0,gy:G,gz:0,hasGravity:false,prevOmega:null,prevAt:null});

/**
 * Turn one DeviceMotionEvent-like payload into a Shake.drive() input.
 * Returns null if the event contains no usable acceleration values.
 */
export function parseMotion(event,state,{ios=false,angle=0,now=null}={}){
  if(!event) return null;
  const sign=ios?-1:1;
  const acc=event.acceleration,ag=event.accelerationIncludingGravity;
  const hasAcc=Number.isFinite(acc?.x)&&Number.isFinite(acc?.y);
  const hasAg=Number.isFinite(ag?.x)&&Number.isFinite(ag?.y);
  if(!hasAcc&&!hasAg) return null;

  let dt=1/60;
  if(Number.isFinite(now)){
    if(state.prevAt!==null) dt=clamp(now-state.prevAt,DT_MIN,DT_MAX);
    state.prevAt=now;
  }else if(Number.isFinite(event.interval)&&event.interval>0){
    // Older iOS Safari reports interval in seconds; the W3C spec uses milliseconds.
    const raw=event.interval>1?event.interval/1000:event.interval;
    dt=clamp(raw,DT_MIN,DT_MAX);
  }

  let lax=0,lay=0,laz=0;
  const alpha=1-Math.exp(-dt/GRAVITY_TAU);
  const hasAccZ=Number.isFinite(acc?.z),hasAgZ=Number.isFinite(ag?.z);
  if(hasAcc){
    lax=acc.x*sign;lay=acc.y*sign;laz=hasAccZ?acc.z*sign:0;
    if(hasAg){
      const rgx=ag.x*sign-lax,rgy=ag.y*sign-lay,rgz=hasAgZ?ag.z*sign-laz:0;
      if(!state.hasGravity){state.gx=rgx;state.gy=rgy;state.gz=rgz;state.hasGravity=true;}
      else{state.gx+=(rgx-state.gx)*alpha;state.gy+=(rgy-state.gy)*alpha;state.gz+=(rgz-state.gz)*alpha;}
    }
  }else{
    const agx=ag.x*sign,agy=ag.y*sign,agz=hasAgZ?ag.z*sign:0;
    if(!state.hasGravity){state.gx=agx;state.gy=agy;state.gz=agz;state.hasGravity=true;}
    else{state.gx+=(agx-state.gx)*alpha;state.gy+=(agy-state.gy)*alpha;state.gz+=(agz-state.gz)*alpha;}
    lax=agx-state.gx;lay=agy-state.gy;laz=agz-state.gz;
  }

  const [sx,syRaw]=screenAxes(lax,lay,angle);
  // Couple Z acceleration along the phone's viewing tilt so bouncing a tilted or flat phone still shakes vertically.
  const gzn=state.hasGravity?clamp(state.gz/G,-1,1):0;
  const sy=syRaw+.85*gzn*laz;
  const ax=clamp(deadzone(sx,ACCEL_DEAD),-ACCEL_MAX,ACCEL_MAX);
  const ay=clamp(deadzone(-sy,ACCEL_DEAD),-ACCEL_MAX,ACCEL_MAX);

  let tiltX=0,tiltY=0;
  if(state.hasGravity){
    const [gsx,gsy]=screenAxes(state.gx,state.gy,angle);
    // W3C gravity vector points opposite to gravity (upward), so clockwise tilt has gsx < 0 and pulls right (+x).
    tiltX=clamp(deadzone(-gsx/G,TILT_X_DEAD)/(1-TILT_X_DEAD),-1,1);
    // Normal upright-to-flat holding has gsy >= 0 (no offset); only inverting past flat gently lifts upward.
    tiltY=clamp(Math.min(0,(gsy/G+TILT_Y_DEAD)/(1-TILT_Y_DEAD)),-1,0);
  }

  let torque=0;
  const rot=event.rotationRate;
  // WebKit on iOS maps CoreMotion (x, y, z) to (alpha, beta, gamma), so Z-axis twist is gamma on iOS and alpha in W3C.
  const rotZ=ios?rot?.gamma:rot?.alpha;
  if(Number.isFinite(rotZ)){
    const omega=rotZ*Math.PI/180;
    if(state.prevOmega!==null) torque=clamp(deadzone((omega-state.prevOmega)/dt,TORQUE_DEAD),-TORQUE_MAX,TORQUE_MAX);
    state.prevOmega=omega;
  }
  return {ax,ay,tiltX,tiltY,torque};
}

export class Gyro {
  constructor(onDrive,{win=typeof window==='undefined'?null:window,doc=typeof document==='undefined'?null:document,onState=null,signalTimeout=1200}={}){
    this.onDrive=onDrive;
    this.onState=onState;
    this.signalTimeout=signalTimeout;
    this.win=win;
    this.doc=doc;
    this.active=false;
    this.seen=false;
    this.angleOffset=0;
    this._gen=0;
    this._timer=null;
    this.state=createState();
    this._onMotion=e=>{
      const angle=(this.win?.screen?.orientation?.angle??this.win?.orientation??0)+this.angleOffset;
      const now=this.win?.performance?.now?this.win.performance.now()/1000:null;
      const input=parseMotion(e,this.state,{ios:isIOS(this.win?.navigator),angle,now});
      if(!input) return;
      if(!this.seen){
        this.seen=true;
        if(this._timer){clearTimeout(this._timer);this._timer=null;}
        this.onState?.('ready');
      }
      this.onDrive(input);
    };
    this._onHide=()=>{
      if(this.doc?.hidden){
        this.state=createState();
        this.onDrive(null);
      }
    };
  }
  static supported(win=typeof window==='undefined'?null:window){
    return typeof win?.DeviceMotionEvent==='function';
  }
  static needsPermission(win=typeof window==='undefined'?null:window){
    return typeof win?.DeviceMotionEvent?.requestPermission==='function';
  }
  static secure(win=typeof window==='undefined'?null:window){
    return win?.isSecureContext!==false;
  }
  // Must be called directly from a user tap/click handler on iOS Safari.
  enable(){
    if(this.active) return Promise.resolve({ok:true});
    if(!Gyro.secure(this.win))
      return Promise.resolve({ok:false,reason:'insecure',message:'HTTPS で開くと端末の揺れに連動できます'});
    if(!Gyro.supported(this.win))
      return Promise.resolve({ok:false,reason:'unsupported',message:'この端末は動きセンサーに対応していません'});
    const gen=++this._gen;
    const start=()=>{
      if(gen!==this._gen) return {ok:false,reason:'cancelled',message:''};
      if(this.active) return {ok:true};
      this.state=createState();
      this.seen=false;
      this.win.addEventListener('devicemotion',this._onMotion);
      this.doc?.addEventListener('visibilitychange',this._onHide);
      this.active=true;
      if(this.signalTimeout>0){
        this._timer=setTimeout(()=>{
          this._timer=null;
          if(this.active&&!this.seen) this.onState?.('no-signal');
        },this.signalTimeout);
      }
      this.onState?.('waiting');
      return {ok:true};
    };
    if(Gyro.needsPermission(this.win)){
      let req;
      try{req=this.win.DeviceMotionEvent.requestPermission();}
      catch{return Promise.resolve({ok:false,reason:'denied',message:'センサーの許可を求められませんでした。もう一度タップしてください'});}
      return Promise.resolve(req).then(
        res=>{
          if(gen!==this._gen) return {ok:false,reason:'cancelled',message:''};
          return res==='granted'?start():{ok:false,reason:'denied',message:'センサーの許可がオフになっています。Safari を開き直して許可してください'};
        },
        ()=>gen!==this._gen?{ok:false,reason:'cancelled',message:''}:{ok:false,reason:'denied',message:'センサーの許可がオフになっています。Safari を開き直して許可してください'}
      );
    }
    return Promise.resolve(start());
  }
  disable(){
    this._gen++;
    if(this._timer){clearTimeout(this._timer);this._timer=null;}
    if(!this.active) return;
    this.win?.removeEventListener('devicemotion',this._onMotion);
    this.doc?.removeEventListener('visibilitychange',this._onHide);
    this.active=false;
    this.seen=false;
    this.state=createState();
    this.onDrive(null);
    this.onState?.('off');
  }
}
