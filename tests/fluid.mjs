// Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {FluidField, initialConfig} from '../web/fluid-field.js';
import {PRESETS} from '../web/fluid/presets.js';

const models=JSON.parse(readFileSync(new URL('../assets/models.json',import.meta.url)));
for (const {id} of models) {
  const rig=JSON.parse(readFileSync(new URL('../assets/models/'+id+'/rig.json',import.meta.url)));
  const [w,h]=rig.canvasSize;
  const [x,y]=rig.motion?.chest ?? [w*.51,h*.55];
  const basePos=Float32Array.of(x,y,20,20);
  const posed=basePos.map(v=>v+5);
  const layer={basePos,deformedPos:posed.slice()};
  const config=initialConfig(rig);
  const field=new FluidField(rig,config);
  assert.equal(field.snapshot(),'off');
  config.enabled=true;
  for (const preset of PRESETS) {
    config.settings={...preset.settings};
    config.preset=preset.id;
    field.reset();
    const copy=FluidField.restore(rig,field.snapshot());
    assert.deepEqual(copy.config.settings,config.settings);
    assert.ok(copy.mesh.weights.every((v,i)=>Math.abs(v-field.mesh.weights[i])<=1/255));
    let peak=0;
    for(let i=0;i<60;i++){
      field.step(1/60);
      layer.deformedPos.set(posed);
      field.apply(layer);
      const [a,b,c,d]=layer.deformedPos;
      assert.equal(c,posed[2]);
      assert.equal(d,posed[3]);
      peak=Math.max(peak,Math.hypot(a-posed[0],b-posed[1]));
    }
    assert.ok(peak>.01 && Number.isFinite(peak));
    console.log(id,preset.id,peak.toFixed(2),'px');
  }
  config.settings.autoMotion='still';
  field.reset();
  assert.ok(field.sim.beginDrag({x:x/w,y:y/h},'local'));
  field.sim.updateDrag({x:x/w+.05,y:y/h},1/60);
  field.step(1/30);
  field.sim.endDrag(0);
  field.editing=true;
  field.step(1/60);
  layer.deformedPos.set(posed);
  field.apply(layer);
  assert.deepEqual(layer.deformedPos,posed);
  const {columns,rows}=field.mesh;
  const mid=Math.round(y/h*rows)*(columns+1)+Math.round(x/w*columns);
  assert.equal(field.mesh.weights[mid],1);
  config.region.operations.push({kind:'stroke',points:[{x:x/w,y:y/h}],radius:.10,operation:'subtract'});
  field.reset();
  assert.equal(field.mesh.weights[mid],0);
  config.region.operations=[];
  field.reset();
  assert.equal(field.snapshot(),'off');
}
