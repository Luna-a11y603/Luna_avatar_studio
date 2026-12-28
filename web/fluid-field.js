// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
import { createAspectGridMesh, weightsFromRegion } from './fluid/mesh.js';
import { advanceFluidTime, FluidBodySimulation } from './fluid/physics-v4.js';
import { PHYSICS_DT } from './fluid/fluidBase.js';
import { PRESETS } from './fluid/presets.js';

export const controls = [
  ['intensity','強さ',0,100,1], ['autoPeriodMs','周期',200,1800,25],
  ['settling','減衰',0,100,1], ['elasticity','柔らかさ',0,100,1],
  ['bounce','弾み',0,100,1], ['cohesion','まとまり',0,100,1],
];
export function initialConfig(rig) {
  const [w,h] = rig.canvasSize;
  const [x,y,rx,ry] = rig.motion?.chest ?? [w*.51,h*.55,w*.29,h*.17];
  const points = Array.from({length:32}, (_,i)=>{
    const a=i*Math.PI/16;
    return {x:(x+.79*rx*Math.cos(a))/w, y:(y+.66*ry*Math.sin(a))/h};
  });
  return {enabled:false,preset:'soft',settings:{...PRESETS[0].settings},
    region:{baseFill:0,operations:[{kind:'polygon',points,feather:.05,operation:'add'}]}};
}

// The image is already posed by the studio. Use only the displacement
// relative to the solver's rest grid, never its whole-frame translation.
export class FluidField {
  constructor(rig,config,weights) {
    this.size=rig.canvasSize;
    this.config=config;
    this.mesh=createAspectGridMesh(...this.size,42);
    this.reset(weights);
  }
  reset(weights) {
    const mesh=this.mesh;
    mesh.weights.set(weights ?? weightsFromRegion(mesh,this.config.region));
    this.sim=mesh.weights.some(w=>w>.001) ? new FluidBodySimulation(mesh) : null;
    this.time=0;
    this.accumulator=0;
    this.active=false;
  }
  step(dt) {
    this.active=!!(this.sim && this.config.enabled && !this.editing);
    if(!this.active) return;
    const next=advanceFluidTime(this.accumulator,dt,()=>{
      this.time+=PHYSICS_DT;
      this.sim.step(this.config.settings,this.time);
    });
    this.accumulator=next.accumulator;
    this.sim.prepareRender(next.alpha);
  }
  apply(layer) {
    if(!this.active) return;
    const {columns,rows,restPositions:rest}=this.mesh;
    const pos=this.sim.renderPositions, stride=2*(columns+1);
    const [w,h]=this.size, base=layer.basePos, out=layer.deformedPos;
    // Bind at the original UVs, so masks follow breathing and head turns.
    for(let i=0;i<base.length;i+=2) {
      const u=base[i]*columns/w,v=base[i+1]*rows/h;
      if(u<0 || v<0 || u>columns || v>rows) continue;
      const x=Math.min(columns-1,Math.floor(u)),y=Math.min(rows-1,Math.floor(v));
      const a=u-x,b=v-y,offset=y*stride+x*2;
      for(let j=0;j<2;j++){
        const k=offset+j, m=k+stride;
        const top=(pos[k]-rest[k])*(1-a)+(pos[k+2]-rest[k+2])*a;
        const bottom=(pos[m]-rest[m])*(1-a)+(pos[m+2]-rest[m+2])*a;
        out[i+j]+=(top*(1-b)+bottom*b)*(j?h:w);
      }
    }
  }
  // A compact snapshot lets OBS use its own browser storage. Quantized
  // mask samples and motion parameters are included. No pixels or audio.
  snapshot() {
    if(!this.config.enabled || !this.sim) return 'off';
    const bytes=Uint8Array.from(this.mesh.weights,w=>Math.round(w*255));
    const settings=JSON.stringify([this.config.preset,this.config.settings]);
    return btoa(settings)+'.'+btoa(String.fromCharCode(...bytes));
  }
  static restore(rig,hash) {
    const config=initialConfig(rig);
    if(hash==='off') return new FluidField(rig,config);
    if(hash.length>16000) throw Error('Invalid mask');
    const [data,samples]=hash.split('.');
    const [id,input]=JSON.parse(atob(data));
    const preset=PRESETS.find(p=>p.id===id);
    if(!preset) throw Error('Unknown preset');
    config.preset=id;
    config.settings={...preset.settings};
    for(const [key,,min,max] of controls){
      if(!Number.isFinite(input[key]) || input[key]<min || input[key]>max) throw Error('Invalid settings');
      config.settings[key]=input[key];
    }
    if(['bounce','still','orbit','sway'].includes(input.autoMotion)) config.settings.autoMotion=input.autoMotion;
    const weights=Float32Array.from(atob(samples),c=>c.charCodeAt(0)/255);
    if(weights.length!==createAspectGridMesh(...rig.canvasSize,42).weights.length) throw Error('Invalid mask size');
    config.enabled=true;
    return new FluidField(rig,config,weights);
  }
}
