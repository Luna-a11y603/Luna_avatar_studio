// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
// Time of day: which scene it is and which room background fits it.
// No DOM here, so tests and pages can share this file.
export const SCENES=['morning','day','evening','night','none'];

export function sceneAt(date=new Date()){
  const h=date.getHours();
  if(h>=5&&h<11) return 'morning';
  if(h>=11&&h<16) return 'day';
  if(h>=16&&h<19) return 'evening';
  return 'night';
}

const ROOMS=new Map([
  ['morning','morning-room'],['day','morning-room'],['evening','seaside-dusk'],['night','night-room']
]);
// 'none' and unknown scenes have no room of their own.
export function backgroundForScene(scene){
  return ROOMS.get(scene)??'none';
}
