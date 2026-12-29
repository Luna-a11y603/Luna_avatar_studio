// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// Speech bubbles drawn at their real size, so long lines never stretch the outline.
export const styles={
  cloud:{label:'雲',stops:['#fdf8ef','#fdf8ef','#fbf3e2'],stroke:'#6d5bb58c',tail:true},
  lace:{label:'レース',stops:['#fdfaff','#efe8fd','#e2d6fa'],stroke:'#fffffff2',inner:true},
  shy:{label:'照れ',stops:['#fffafc','#fdeef5','#fbdcea'],stroke:'#f5b8d0f2'},
  sulk:{label:'すね',stops:['#fbfcff','#eef1fd','#e8edfd'],stroke:'#96aae6e6'},
  whisper:{label:'内緒',stops:['#fdfafff0','#fdfafff0','#f8f3fff0'],stroke:'#6d5bb5bf',dash:true},
  star:{label:'きらきら',stops:['#fffdf5','#fdf8e6','#fdf3da'],stroke:'#fadc96f2'}
};
// Walk around a rounded box and push every step outward by the same amount.
export function cloudPath(w,h,a,bulge,tail){
  const r=Math.max(10,Math.min(30,(h-2*a)/2,(w-2*a)/2));
  const top=Math.max(0,w-2*a-2*r),side=Math.max(0,h-2*a-2*r),corner=Math.PI*r/2;
  const total=2*top+2*side+4*corner;
  const arc=(cx,cy,t)=>[cx+r*Math.cos(t),cy+r*Math.sin(t),Math.cos(t),Math.sin(t)];
  const at=s=>{
    s=(s%total+total)%total;
    if(s<top) return [a+r+s,a,0,-1];
    if((s-=top)<corner) return arc(w-a-r,a+r,-Math.PI/2+s/r);
    if((s-=corner)<side) return [w-a,a+r+s,1,0];
    if((s-=side)<corner) return arc(w-a-r,h-a-r,s/r);
    if((s-=corner)<top) return [w-a-r-s,h-a,0,1];
    if((s-=top)<corner) return arc(a+r,h-a-r,Math.PI/2+s/r);
    if((s-=corner)<side) return [a,h-a-r-s,-1,0];
    return arc(a+r,a+r,Math.PI+(s-side)/r);
  };
  const n=Math.max(10,Math.round(total/44)),step=total/n,f=v=>v.toFixed(1);
  let tailAt=-1,best=Infinity;
  if(tail) for(let i=0;i<n;i++){
    const [x,,,ny]=at((i+.5)*step);
    if(ny<-.99&&Math.abs(x-w*.7)<best){best=Math.abs(x-w*.7);tailAt=i;}
  }
  const [x0,y0]=at(0);
  let d=`M${f(x0)} ${f(y0)}`;
  for(let i=0;i<n;i++){
    const p=at(i*step),q=at((i+1)*step),m=at((i+.5)*step);
    if(i===tailAt){
      const u=p[0]+(q[0]-p[0])*.34,v=p[0]+(q[0]-p[0])*.66;
      d+=`Q${f((p[0]+u)/2)} ${f(p[1]-bulge*1.4)} ${f(u)} ${f(p[1]-1)}L${f(m[0]+3)} ${f(Math.max(1.5,a-11))}L${f(v)} ${f(q[1]-1)}Q${f((v+q[0])/2)} ${f(q[1]-bulge*1.4)} ${f(q[0])} ${f(q[1])}`;
    }else d+=`Q${f((p[0]+q[0])/2+m[2]*bulge*2)} ${f((p[1]+q[1])/2+m[3]*bulge*2)} ${f(q[0])} ${f(q[1])}`;
  }
  return d+'Z';
}
export class Bubble {
  constructor(el){
    this.el=el;this.style='cloud';this.timer=0;
    this.text=document.createElement('p');this.art=document.createElement('div');
    this.art.className='bubble-art';this.art.setAttribute('aria-hidden','true');
    el.append(this.art,this.text);
    new ResizeObserver(()=>this.draw()).observe(el);
  }
  draw(){
    const w=this.el.offsetWidth,h=this.el.offsetHeight;
    if(!w||!h) return;
    const s=styles[this.style]??styles.cloud;
    const inset=Math.min(12,Math.max(8,h/8)),bulge=Math.min(7.5,Math.max(5,h/14));
    this.art.innerHTML=`<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}"><defs><linearGradient id="bubble-fill" x2=".35" y2="1">`+
      s.stops.map((c,i)=>`<stop offset="${[0,.55,1][i]}" stop-color="${c}"/>`).join('')+
      `</linearGradient></defs><path d="${cloudPath(w,h,inset,bulge,s.tail)}" fill="url(#bubble-fill)" stroke="${s.stroke}" stroke-width="2"${s.dash?' stroke-dasharray="5 5"':''}/>`+
      (s.inner?`<path d="${cloudPath(w,h,inset+9,bulge*.8)}" fill="none" stroke="#b7a6e8e6" stroke-width="1.5" stroke-dasharray="4 4"/>`:'')+'</svg>';
  }
  show(text){
    clearTimeout(this.timer);
    this.text.textContent=text;
    this.el.classList.add('shown');
    this.draw();
  }
  hide(delay=0){
    clearTimeout(this.timer);
    this.timer=setTimeout(()=>this.el.classList.remove('shown'),delay);
  }
}
