// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// What a character says when touched. No DOM here, so other pages and tests can reuse it.
// Shapes are [centre x, centre y, radius x, radius y] in the pixels of the original picture.
export const labels={head:'頭',face:'顔',cheek:'頬',ear:'耳',hair:'髪',ribbon:'リボン',halo:'ヘイロー',hat:'帽子',
  shoulder:'肩',chest:'胸',hand:'手',sleeve:'袖',jacket:'上着',body:'体',any:'その他'};
export const expressions=['neutral','happy','shy','surprised','sleepy','wink'];
const defaults={no_repeat_last:5,combo_window_sec:4,idle_after_sec:90,idle_max_in_a_row:2,any_chance:.2};
const defaultTimes={morning:['05:00','11:00'],day:['11:00','17:00'],evening:['17:00','23:00'],night:['23:00','05:00']};

export const zonesKey=id=>'luna.zones.v1.'+id;

// Check zones from a file or the browser and fit them to the size of the picture.
export function readZones(input,size){
  const zones=input?.zones;
  if(!Array.isArray(zones)||zones.length>40) throw Error('触れる場所の形式が違います');
  const [w,h]=input.canvas??size;
  if(!(w>0&&h>0)) throw Error('絵の大きさが違います');
  const sx=size[0]/w,sy=size[1]/h,seen=new Set();
  return zones.map(({part,shapes})=>{
    if(!/^[a-z][a-z0-9_]{0,30}$/.test(part)||seen.has(part)||!Array.isArray(shapes)||shapes.length>12) throw Error('触れる場所の形式が違います');
    seen.add(part);
    return {part,shapes:shapes.map(s=>{
      if(!Array.isArray(s)||s.length!==4||!s.every(Number.isFinite)||s[2]<=0||s[3]<=0) throw Error('楕円の形式が違います');
      return [s[0]*sx,s[1]*sy,s[2]*sx,s[3]*sy];
    })};
  });
}
export const inside=([cx,cy,rx,ry],x,y)=>((x-cx)/rx)**2+((y-cy)/ry)**2<=1;
// Zones are tried from the top, so small parts go first.
export function partAt(zones,x,y){
  return zones.find(z=>z.shapes.some(s=>inside(s,x,y)))?.part??'any';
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
