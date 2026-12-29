// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// Backgrounds of the home page: the bundled ones, and pictures added in this browser.
export const bundled=[
  {id:'night-room',name:'夜の部屋'},{id:'morning-room',name:'朝の部屋'},
  {id:'cafe',name:'夕方のカフェ'},{id:'seaside-dusk',name:'夕方の海辺'}
].map(b=>({...b,url:`/backgrounds/${b.id}.webp`}));

let opening;
function store(mode,run){
  opening??=new Promise((ok,no)=>{
    const req=indexedDB.open('luna-home',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('backgrounds',{keyPath:'id'});
    req.onsuccess=()=>ok(req.result);
    req.onerror=()=>{opening=undefined;no(req.error);};
  });
  return opening.then(db=>new Promise((ok,no)=>{
    const tx=db.transaction('backgrounds',mode),req=run(tx.objectStore('backgrounds'));
    tx.oncomplete=()=>ok(req.result);
    tx.onerror=tx.onabort=()=>no(tx.error??Error('保存できません'));
  }));
}
const urls=new Map();
function entry({id,name,blob}){
  if(!urls.has(id)) urls.set(id,URL.createObjectURL(blob));
  return {id,name,url:urls.get(id),own:true};
}
export async function added(){
  return (await store('readonly',s=>s.getAll())).sort((a,b)=>a.at-b.at).map(entry);
}
// Photos are redrawn at screen size, which also drops the place and time stored in them.
export async function add(file){
  let img;
  try{img=await createImageBitmap(file);}catch{throw Error('この画像は読み込めません。PNG・JPEG・WebP を選んでください');}
  const k=Math.min(1,2048/Math.max(img.width,img.height)),c=document.createElement('canvas');
  c.width=Math.max(1,Math.round(img.width*k));c.height=Math.max(1,Math.round(img.height*k));
  c.getContext('2d').drawImage(img,0,0,c.width,c.height);img.close();
  const blob=await new Promise(done=>c.toBlob(done,'image/jpeg',.9));
  if(!blob) throw Error('画像を変換できません');
  const row={id:'own-'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),name:file.name.replace(/\.[^.]+$/,'').slice(0,40)||'追加した背景',at:Date.now(),blob};
  await store('readwrite',s=>s.put(row));
  return entry(row);
}
export async function remove(id){
  await store('readwrite',s=>s.delete(id));
  if(urls.has(id)) URL.revokeObjectURL(urls.get(id));
  urls.delete(id);
}
