# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
"""Run against an existing Studio server with uv run --with playwright tests/editor.py."""
import os
from playwright.sync_api import sync_playwright

base = os.environ.get('STUDIO_URL', 'http://127.0.0.1:8765')
with sync_playwright() as api:
    browser = api.chromium.launch(channel='chrome', args=['--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width': 1250, 'height': 900})
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.set_default_timeout(15000)

    def click(label):
        page.get_by_role('button', name=label, exact=True).click()

    def saved():
        return page.evaluate('JSON.parse(localStorage.getItem("luna.tune.v1.pink-hoodie"))')

    page.goto(base + '/edit.html')
    click('控えめ')
    click('あ')
    click('パーツを補修')
    page.locator('#raw').click(position={'x': 220, 'y': 106})
    click('合成結果を見る')
    click('このモデルに保存')
    assert saved()['height'] == 55 and len(saved()['strokes']) == 1
    click('元に戻す')
    click('このモデルに保存')
    assert not saved()['strokes']
    page.evaluate('localStorage.clear()')
    page.goto(base + '/edit.html?model=pink-hoodie')
    assert page.locator('#height').input_value() == '100'
    click('元気')
    click('このモデルに保存')
    page.reload()
    assert page.locator('#height').input_value() == '135'
    page.locator('#use input[value=mouth_smile]').uncheck()
    click('このモデルに保存')
    page.reload()
    assert not page.locator('#use input[value=mouth_smile]').is_checked()
    assert page.locator('#use input[value=mouth_a]').is_checked()
    page.locator('#back').click()
    page.wait_for_function("document.body.dataset.modelReady === 'pink-hoodie'")
    page.evaluate("Object.defineProperty(navigator,'clipboard',{value:{writeText:async u=>window.obsURL=u}})")
    page.locator('#btn-obs-link').click()
    url = page.evaluate('window.obsURL')
    assert 'face=' in url and '#fluid=' in url
    from urllib.parse import parse_qs, urlsplit
    import json
    assert json.loads(parse_qs(urlsplit(url).fragment)['face'][0])['height'] == 135
    assert json.loads(parse_qs(urlsplit(url).fragment)['face'][0])['off'] == ['mouth_smile']
    page.evaluate('localStorage.clear()')
    page.goto(url)
    page.wait_for_function("document.body.dataset.modelReady === 'pink-hoodie'")
    assert page.locator('body').evaluate("e=>e.classList.contains('obs-mode')")
    page.goto(base + '/edit.html')
    models = page.locator('#model option').evaluate_all('els=>els.map(e=>e.value)')
    assert models
    for model in models:
        query = '?model=' + model
        page.goto(base + '/edit.html' + query)
        page.wait_for_selector('#height')
        sizes = page.evaluate('''async model=>{
          const {AvatarMeshRenderer}=await import('./mesh_renderer.js');
          const {profile,applyProfile}=await import('./tuning.js');
          const canvas=document.createElement('canvas');
          const r=new AvatarMeshRenderer(canvas);
          await r.loadRig('/assets/models/'+model+'/rig.json');
          const heights=[];
          for(const value of [55,100,135]){
            applyProfile(r,profile(model,{height:value}));
            r.params.mouthOpen=1;
            r.render(1/60);
            heights.push(axis('mouth_a',90).length);
          }
          // How the layer turns and scales a unit vector lying along the mouth, or at an offset from it.
          function axis(id,offset=0){
            const {basePos:b,deformedPos:d}=r.layers.get(id),n=b.length/2-1;
            const far=[...Array(n).keys()].find(i=>b[2*i]!==b[0]&&b[2*i+1]===b[1]);
            const m=(p,i,k)=>p[2*i+k]-p[k],w=b[2*far]-b[0],h=b[2*n+1]-b[1];
            const X=[m(d,far,0)/w,m(d,far,1)/w],s=(b[2*n]-b[0])/w;
            const Y=[0,1].map(k=>(m(d,n,k)-m(d,far,k)*s)/h);
            const a=((r.rig.mouthAngle||0)+offset)*Math.PI/180,x=X[0]*Math.cos(a)+Y[0]*Math.sin(a),y=X[1]*Math.cos(a)+Y[1]*Math.sin(a);
            return {length:Math.hypot(x,y),angle:Math.atan2(y,x)*180/Math.PI};
          }
          const angles=[];
          for(const [open,round,mouthTilt] of [[1,0,0],[.1,0,0],[.4,1,0],[.1,0,12]]){
            applyProfile(r,profile(model,{mouthTilt}));
            Object.assign(r.params,{mouthOpen:open,mouthRound:round});
            r.render(1/60);
            angles.push(axis(round?'mouth_o':'mouth_a').angle);
          }
          return {heights,angles,tilt:r.rig.mouthAngle};
        }''',model)
        # A half-shut eye lies along its lash line, and each slider turns only its own eye.
        lids=page.evaluate('''async model=>{
          const {profile,applyProfile}=await import('/tuning.js'),{AvatarMeshRenderer}=await import('/mesh_renderer.js');
          const r=new AvatarMeshRenderer(document.createElement('canvas'));
          await r.loadRig('/assets/models/'+model+'/rig.json');
          const slopes=r.rig.motion.slopes,out=[];
          const tilt=(half,settings)=>{
            applyProfile(r,profile(model,settings));
            Object.assign(r.params,{blinkL:.36,blinkR:.36,happyL:0,happyR:0,sleepy:0,surprised:0,eyeX:0,eyeY:0,headX:0,headY:0,headZ:0,mouthOpen:0});
            r.render(1/60);
            const {basePos:b,deformedPos:d}=r.layers.get(half?'iris_right':'iris_left');
            const far=[...Array(b.length/2).keys()].filter(i=>b[2*i+1]===b[1]).at(-1);
            return Math.atan2(d[2*far+1]-d[1],d[2*far]-d[0])*180/Math.PI;
          };
          for(const half of [0,1]) out.push({flat:tilt(half,{}),turned:tilt(half,{[half?'rightTilt':'leftTilt']:10}),other:tilt(half,{[half?'leftTilt':'rightTilt']:10}),slope:slopes[half]});
          const room=[r.gazeX(-1e3),r.gazeX(1e3)];
          applyProfile(r,profile(model));
          return {out,room,limit:r.gazeRoom};
        }''',model)
        blush=page.evaluate('''async model=>{
          const {profile,applyProfile}=await import('/tuning.js'),{AvatarMeshRenderer}=await import('/mesh_renderer.js');
          const r=new AvatarMeshRenderer(document.createElement('canvas'));
          await r.loadRig('/assets/models/'+model+'/rig.json');
          // Freeze breathing so that only the sliders move the layer.
          r.params.breathScale=0;r.params.physicsScale=0;r.params.blush=1;
          const at=settings=>{
            applyProfile(r,profile(model,settings));r.render(1/60);
            const d=r.layers.get('blush_extra').deformedPos;
            return [[d[0],d[1]],[d.at(-2),d.at(-1)]];
          };
          return [at({}),at({cheekX:10,cheekY:6})];
        }''',model)
        (l0,r0),(l1,r1)=blush
        assert l1[0]>l0[0]+5 and r1[0]<r0[0]-5 and l1[1]+r1[1]>l0[1]+r0[1]+8, blush
        swap=page.evaluate('''async model=>{
          const {AvatarMeshRenderer}=await import('/mesh_renderer.js');
          const r=new AvatarMeshRenderer(document.createElement('canvas'));
          await r.loadRig('/assets/models/'+model+'/rig.json');
          if(!r.layers.has('eyes_half')) return null;
          const draw=r._drawMesh.bind(r);let drawn;
          r._drawMesh=(layer,...rest)=>{drawn.add(layer.cfg.id);draw(layer,...rest);};
          return [{},{blinkL:.4,blinkR:.4},{sleepy:1},{blinkL:1,blinkR:1},{happyL:1,happyR:1}].map(pose=>{
            Object.assign(r.params,{blinkL:0,blinkR:0,sleepy:0,happyL:0,happyR:0},pose);drawn=new Set();r.render(1/60);
            return ['eyes_sclera','eyes_half','eyes_closed','eyes_happy'].filter(id=>drawn.has(id)).join();
          });
        }''',model)
        off=page.evaluate('''async model=>{
          const {profile,applyProfile}=await import('/tuning.js'),{AvatarMeshRenderer}=await import('/mesh_renderer.js');
          const r=new AvatarMeshRenderer(document.createElement('canvas'));
          await r.loadRig('/assets/models/'+model+'/rig.json');
          const draw=r._drawMesh.bind(r);let drawn;
          r._drawMesh=(layer,...rest)=>{drawn.add(layer.cfg.id);draw(layer,...rest);};
          const show=(off,pose)=>{
            applyProfile(r,profile(model,{off}));
            Object.assign(r.params,{mouthOpen:0,mouthRound:0,mouthSmile:0,happyL:0,happyR:0},pose);
            // One mouth fades into the next, so look once the switch is over.
            drawn=new Set();r.render(1/60);
            for(let i=0;r.mouthMix<1&&i<60;i++) r.render(1/60);
            drawn=new Set();r.render(1/60);
            return ['mouth_closed','mouth_a','mouth_o','mouth_smile','eyes_sclera','eyes_happy'].filter(id=>drawn.has(id)).join();
          };
          const smile={mouthSmile:1,happyL:1,happyR:1},o={mouthOpen:1,mouthRound:1};
          const out=[show([],smile),show(['mouth_smile'],smile),show(['eyes_happy'],smile),show(['mouth_o'],o),
            show(['mouth_o','mouth_a'],o),show(['mouth_o','mouth_a'],{...o,mouthSmile:1})];
          // Hiding the layer in the studio falls back in the same way instead of leaving no mouth.
          r.layers.get('mouth_smile').cfg.visible=false;
          return [...out,show([],{mouthSmile:1})];
        }''',model)
        assert off==['mouth_smile,eyes_happy','mouth_closed,eyes_happy','mouth_smile,eyes_sclera','mouth_a,eyes_sclera',
                     'mouth_closed,eyes_sclera','mouth_smile,eyes_sclera','mouth_closed,eyes_sclera'], off
        if swap:
            # Drawn half-closed eyes replace the squash, so the tilt sliders have nothing to turn.
            assert swap==['eyes_sclera','eyes_half','eyes_half','eyes_closed','eyes_happy'], swap
            assert all(lid['flat']==0 for lid in lids['out']), lids
        for lid in [] if swap else lids['out']:
            assert lid['flat']*lid['slope']>0 and abs(lid['flat'])>1, lids
            assert abs(lid['turned']-lid['flat']-10*.36/.62)<.3 and abs(lid['other']-lid['flat'])<.01, lids
        assert 0<-lids['room'][0]<=lids['limit'][0]+.01 and 0<lids['room'][1]<=lids['limit'][1]+.01, lids
        heights, angles = sizes['heights'], sizes['angles']
        assert abs(heights[0]/heights[1]-.55)<.001 and abs(heights[2]/heights[1]-1.35)<.001
        # The mouth keeps its own tilt however far it opens, and the slider turns it on top of that.
        assert abs(angles[0]-sizes['tilt'])<2, sizes
        assert max(abs(a-angles[0]) for a in angles[1:3])<.3 and abs(angles[3]-angles[0]-12)<.3, sizes
        click('控えめ')
        click('このモデルに保存')
        page.goto(base + '/check-hair.html' + query)
        page.wait_for_function("document.querySelector('#status').textContent!='Checking WebGL2'")
        result = page.locator('#status').inner_text()
        print(model, result)
        assert result.startswith('PASS')
    assert not errors, errors
    browser.close()
