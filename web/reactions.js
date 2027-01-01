// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// What a character says when touched. No DOM here, so other pages and tests can reuse it.
// Shapes are [centre x, centre y, radius x, radius y] in the pixels of the original picture.
// Optional brush strokes are {op: 'add' | 'sub', r, points: [[x, y], ...]} in the same pixel space.
export const labels={head:'頭',face:'顔',cheek:'頬',ear:'耳',hair:'髪',ribbon:'リボン',halo:'ヘイロー',hat:'帽子',
  accessory:'小物',shoulder:'肩',chest:'胸',hand:'手',sleeve:'袖',jacket:'上着',body:'体',any:'その他'};
export const eventLabels={pet:'なでなで',shake:'強く振った',wake:'寝起き',cheek_pull:'頬むに'};
export const expressions=['neutral','happy','shy','surprised','sleepy','wink'];
const defaults={no_repeat_last:5,combo_window_sec:4,idle_after_sec:90,idle_max_in_a_row:2,any_chance:.2};
const defaultTimes={morning:['05:00','11:00'],day:['11:00','17:00'],evening:['17:00','23:00'],night:['23:00','05:00']};

export const zonesKey=id=>'luna.zones.v1.'+id;

const MAX_STROKES=240,MAX_POINTS=2500;

function readStrokes(strokes,sx,sy){
  if(strokes==null) return undefined;
  if(!Array.isArray(strokes)||strokes.length>MAX_STROKES) throw Error('ブラシ塗りの形式が違います');
  const sr=Math.min(sx,sy);
  const out=strokes.map(st=>{
    if(!st||typeof st!=='object'||(st.op!=='add'&&st.op!=='sub')||!Number.isFinite(st.r)||st.r<=0||!Array.isArray(st.points)||!st.points.length||st.points.length>MAX_POINTS)
      throw Error('ブラシ塗りの形式が違います');
    const points=st.points.map(p=>{
      if(!Array.isArray(p)||p.length!==2||!Number.isFinite(p[0])||!Number.isFinite(p[1])) throw Error('ブラシ座標の形式が違います');
      return [p[0]*sx,p[1]*sy];
    });
    return {op:st.op,r:st.r*sr,points};
  });
  return out.length?out:undefined;
}

// Check zones from a file or the browser and fit them to the size of the picture.
export function readZones(input,size){
  const zones=input?.zones;
  if(!Array.isArray(zones)||zones.length>40) throw Error('触れる場所の形式が違います');
  const [w,h]=input.canvas??size;
  if(!(w>0&&h>0)) throw Error('絵の大きさが違います');
  const sx=size[0]/w,sy=size[1]/h,seen=new Set();
  return zones.map(({part,shapes=[],strokes})=>{
    if(!/^[a-z][a-z0-9_]{0,30}$/.test(part)||seen.has(part)||!Array.isArray(shapes)||shapes.length>12) throw Error('触れる場所の形式が違います');
    seen.add(part);
    const out={part,shapes:shapes.map(s=>{
      if(!Array.isArray(s)||s.length!==4||!s.every(Number.isFinite)||s[2]<=0||s[3]<=0) throw Error('楕円の形式が違います');
      return [s[0]*sx,s[1]*sy,s[2]*sx,s[3]*sy];
    })};
    const parsed=readStrokes(strokes,sx,sy);
    if(parsed) out.strokes=parsed;
    return out;
  });
}
export const inside=([cx,cy,rx,ry],x,y)=>((x-cx)/rx)**2+((y-cy)/ry)**2<=1;
function distSqSegment(px,py,ax,ay,bx,by){
  const dx=bx-ax,dy=by-ay,l2=dx*dx+dy*dy;
  const t=l2<=1e-12?0:Math.max(0,Math.min(1,((px-ax)*dx+(py-ay)*dy)/l2));
  const cx=ax+dx*t-px,cy=ay+dy*t-py;
  return cx*cx+cy*cy;
}
function hitStroke(st,x,y){
  const r2=st.r*st.r,pts=st.points;
  if(pts.length===1){const dx=x-pts[0][0],dy=y-pts[0][1];return dx*dx+dy*dy<=r2;}
  for(let i=1;i<pts.length;i++) if(distSqSegment(x,y,pts[i-1][0],pts[i-1][1],pts[i][0],pts[i][1])<=r2) return true;
  return false;
}
// Ellipses form the base of a zone; brush strokes then add to or carve out from it in drawn order.
export function inZone(z,x,y){
  if(!z) return false;
  let hit=Array.isArray(z.shapes)&&z.shapes.some(s=>inside(s,x,y));
  if(Array.isArray(z.strokes)) for(const st of z.strokes) if(hitStroke(st,x,y)) hit=st.op==='add';
  return hit;
}
// Enclosing [cx, cy, rx, ry] for brush-painted zones when a consumer needs a rough ellipse (e.g. chest eggs or cheek fallback).
export function zoneBounds(z){
  if(!z) return null;
  let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
  for(const [cx,cy,rx,ry] of z.shapes??[]){x0=Math.min(x0,cx-rx);y0=Math.min(y0,cy-ry);x1=Math.max(x1,cx+rx);y1=Math.max(y1,cy+ry);}
  for(const st of z.strokes??[]){
    if(st.op!=='add') continue;
    for(const [px,py] of st.points){x0=Math.min(x0,px-st.r);y0=Math.min(y0,py-st.r);x1=Math.max(x1,px+st.r);y1=Math.max(y1,py+st.r);}
  }
  return x1>x0&&y1>y0?[(x0+x1)/2,(y0+y1)/2,(x1-x0)/2,(y1-y0)/2]:null;
}
// Zones are tried from the top, so small parts go first.
export function partAt(zones,x,y){
  return zones.find(z=>inZone(z,x,y))?.part??'any';
}

// Nonverbal response when a tap has no scripted line.
export function tapFace(part){
  switch(part){
    case 'hand': case 'sleeve': return 'wink';
    case 'shoulder': case 'hat': case 'ribbon': case 'halo': return 'surprised';
    default: return 'happy';
  }
}

const minutes=s=>{const [h,m]=s.split(':').map(Number);return h*60+m;};
export function timeBand(date,ranges=defaultTimes){
  const now=date.getHours()*60+date.getMinutes();
  for(const [name,[from,to]] of Object.entries(ranges)){
    const a=minutes(from),b=minutes(to);
    if(a<=b?now>=a&&now<b:now>=a||now<b) return name;
  }
  return 'any';
}

// Which subtitle and recording to use. A recording says the name it was made with,
// so another name falls back to the version without one.
export function wording(line,data,name,voiced){
  const mark=data.name?.placeholder??'{name}',made=data.name?.default_display??'';
  const called=name||made;
  if(!line.text.includes(mark)) return {text:line.text,voice:line.voice};
  if(line.text_no_name&&(!called||voiced&&called!==made)) return {text:line.text_no_name,voice:line.voice_no_name};
  return {text:line.text.replaceAll(mark,called),voice:called===made?line.voice:undefined};
}

export class Reactions {
  constructor(data,{random=Math.random,now=()=>new Date()}={}){
    if(!Array.isArray(data?.lines)||!data.lines.length||data.lines.some(l=>!l||typeof l.id!=='string'||typeof l.text!=='string'||typeof l.part!=='string'))
      throw Error('lines.json の形式が違います');
    this.data=data;this.rules={...defaults,...data.rules};
    this.random=random;this.now=now;
    this.eventAt=new Map();
    this.recent=[];this.chain={part:null,count:0,at:-Infinity};
    this.touched=now().getTime();this.idles=0;
  }
  // Prefer lines for this time of day that were not used recently, then relax one rule at a time.
  pick(part,test=()=>true){
    const band=timeBand(this.now(),this.data.time_ranges);
    const all=this.data.lines.filter(l=>l.part===part&&test(l));
    const timed=all.filter(l=>!l.time||l.time==='any'||l.time===band);
    const pool=timed.length?timed:all;
    const fresh=pool.filter(l=>!this.recent.includes(l.id));
    // With only a few lines all are recent; take the one heard longest ago.
    const from=fresh.length?fresh:[...pool].sort((a,b)=>this.recent.lastIndexOf(a.id)-this.recent.lastIndexOf(b.id)).slice(0,1);
    const line=from[Math.floor(this.random()*from.length)];
    if(line&&this.rules.no_repeat_last>0) this.recent=[...this.recent,line.id].slice(-this.rules.no_repeat_last);
    return line??null;
  }
  touch(){this.touched=this.now().getTime();this.idles=0;}
  event(name,{cooldownMs=0}={}){
    const at=this.now().getTime();
    if(cooldownMs>0&&at-(this.eventAt.get(name)??-Infinity)<cooldownMs) return null;
    const line=this.pick(name);
    if(line){
      this.eventAt.set(name,at);
      this.touch();
    }
    return line;
  }
  tap(part){
    this.touch();
    const c=this.chain,at=this.touched;
    c.count=c.part===part&&at-c.at<=this.rules.combo_window_sec*1000?c.count+1:1;
    c.part=part;c.at=at;
    // Lines that count the taps ("three times") only fit that exact number.
    const combo=this.pick('combo',l=>l.taps?l.taps===c.count:c.count>=3);
    if(combo) return combo;
    const stray=this.random()<this.rules.any_chance?this.pick('any',l=>!this.recent.includes(l.id)):null;
    return stray??this.pick(part)??this.pick('any');
  }
  greet(){this.touch();return this.pick('greet');}
  // Call now and then; returns a line only when the character has been left alone long enough.
  idle(){
    const at=this.now().getTime();
    if(this.idles>=this.rules.idle_max_in_a_row||at-this.touched<this.rules.idle_after_sec*1000) return null;
    this.touched=at;this.idles++;
    return this.pick('idle');
  }
}
