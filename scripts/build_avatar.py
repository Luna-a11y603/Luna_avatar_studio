# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
"""Build a per-portrait WebGL rig from annotated landmarks and expression materials."""
import argparse, json, re, tempfile, shutil
from pathlib import Path
import cv2 as cv
import numpy as np
from PIL import Image
import materials
from iris import complete, fill_white, find_white, outline, white_share

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / "assets"
SKIN_RANGE = 110
# Drawing order, label and where each layer flies to in the exploded view.
LAYERS = {
    'blush_extra': (25, '照れチーク', 160, -210), 'eye_mask': (28, '白目マスク（瞳の切り抜き用）', 0, 0),
    'body': (10, '原画メッシュ（髪・顔・衣装）', 0, 60), 'eyes_sclera': (30, '白目・まつ毛', -180, -240),
    'iris_left': (32, '左瞳（視線追従）', -290, -280), 'iris_right': (33, '右瞳（視線追従）', 290, -280),
    'eyes_half': (34, '半目', 0, -320), 'eyes_closed': (35, '閉じ目（まばたき）', 0, -320), 'eyes_happy': (36, '笑顔の目', 0, -320),
    'mouth_closed': (40, '口（閉）', 0, -60), 'mouth_a': (41, '口（あ）', 220, -60), 'mouth_o': (42, '口（お・う）', -220, -60),
    'mouth_smile': (43, '口（笑顔）', 220, -60), 'accent': (55, 'アクセント', -180, -130), 'fringe': (61, '目元の毛束', 0, -100),
}

def read(path):
    return json.loads(path.read_text())

def save(path, obj):
    path.write_text(json.dumps(obj, indent=2, ensure_ascii=False)+"\n")

def scene_background(spec, folder):
    """The checked room picture of a scene model and the file name it gets."""
    scene=spec['scene']
    name=scene.get('background') if isinstance(scene,dict) else None
    if not isinstance(name,str) or not re.fullmatch(r'[A-Za-z0-9_-][A-Za-z0-9_.-]*\.(webp|png)',name) or '..' in name:
        raise ValueError(f'scene.background は .webp か .png のファイル名だけで指定してください: {name!r}')
    path=next((p for p in (folder/name,folder/'bg.png',folder/'bg.webp') if p.is_file()),None)
    if path is None:
        raise ValueError(f'背景画像がありません: {folder/name}（bg.png か bg.webp でも可）')
    if not path.resolve().is_relative_to(folder.resolve()):
        raise ValueError(f'背景画像が原画フォルダの外を指しています: {name!r}')
    with Image.open(path) as image:
        if list(image.size)!=list(spec['size']):
            raise ValueError(f'背景画像 {path.name} の大きさ {list(image.size)} が size {list(spec["size"])} と違います')
        return name,image.convert('RGB')

def build(spec, source, out):
    original = np.array(Image.open(source).convert('RGBA'))
    h,w = original.shape[:2]
    if [w,h] != spec['size'] or original[:,:,3].min() == 255:
        raise ValueError('Check source dimensions and transparency')
    background=scene_background(spec,source.parent) if spec.get('scene') is not None else None
    origin = np.array(spec['origin'])
    def absolute(xy):
        return (origin+xy).tolist()
    def poly(points):
        pts = np.array(points,np.int32)+origin
        if (pts<0).any() or (pts>=[w,h]).any():
            raise ValueError('Landmark outside image')
        mask = np.zeros((h,w),np.uint8)
        cv.fillPoly(mask,[pts.astype(np.int32)],255,lineType=cv.LINE_AA)
        return mask
    def isolate(img,alpha):
        part=img.copy()
        part[:,:,3]=alpha
        return part
    eyes=spec['eyes']
    mouth=spec['mouth']
    left,right=[absolute(e['center']) for e in eyes]
    if left[0]>=right[0]:
        raise ValueError('Use viewer left first')
    mx,my=absolute(mouth['center'])
    rig={'name':spec['label'],'modelId':spec['id'],'canvasSize':[w,h],
         'pivots':{'head':absolute(spec['head']),'eyeLeft':left,'eyeRight':right,'mouth':[mx,my]},'mouthAngle':mouth['angle'],
         'motion':spec['motion'],'layers':[]}
    rig['motion']['slopes']=[e['slope'] for e in eyes]
    parts=out/'parts'
    parts.mkdir(parents=True)
    def layer(key,im,**params):
        box=Image.fromarray(im[:,:,3]).getbbox()
        if not box: raise ValueError('Empty '+key)
        x,y,r,b=box
        x,y,r,b=max(x-6,0),max(y-6,0),min(r+6,w),min(b+6,h)
        z,label,dx,dy=LAYERS[key]
        cfg=dict(id=key,label=label,file=key+'.png',z=z,bbox=[x,y,r-x,b-y],visible=True,
                 offsetX=0,offsetY=0,explodeX=dx,explodeY=dy,meshCols=10,meshRows=14)
        cfg.update(params)
        pixels=im[y:b,x:r].copy()
        pixels[pixels[:,:,3]==0]=0
        Image.fromarray(pixels).save(parts/cfg['file'])
        rig['layers'].append(cfg)
    body=original.copy()
    def skin_at(x,y):
        if not (3<=x<w-3 and 3<=y<h-3): raise ValueError('Bad sample')
        return np.median(original[y-2:y+3,x-2:x+3,:3],axis=(0,1))
    # Estimated points can land on hair or lashes. The face's own median exposes them.
    tone=np.median([skin_at(x,y) for f in [*eyes,mouth] for x,y in absolute(f['skin'])],axis=0)
    tone_skin=tone
    # Materials made for this character win; plain drawn shapes fill the gaps.
    found=materials.find(source.parent)
    ignore=np.zeros((h,w),np.uint8)
    regions={}
    for name,items in (('eyes',eyes),('mouth',[mouth])):
        regions[name]=[]
        for f in items:
            mask=np.maximum(poly(f['cut']),poly(f.get('lid',f['cut'])))
            # Closed lashes and open lips reach past the original outline.
            grow=f['span']*.22 if name=='eyes' else max(f['width']*.5,eyes[0]['span']*.35)
            size=2*round(grow)+1
            mask=cv.dilate(mask,cv.getStructuringElement(cv.MORPH_ELLIPSE,(size,size)))
            regions[name].append(mask)
            ignore=np.maximum(ignore,mask)
    # An edited closed-eye face shows exactly which pixels belong to the moving eye.
    moving=[None,None]
    if 'eyes_half' in found and {found.get(key,('',))[0] for key in ('eyes_half','eyes_closed')}!={'face'}:
        raise ValueError('eyes_half は materials/face/ に置き、eyes_closed も materials/face/ に用意してください')
    if found.get('eyes_closed',('',))[0]=='face':
        face=(found['eyes_closed'][1],materials.saved_box(source.parent,spec),original)
        # Below the eye only its own lashes move; the cheek and face outline are close by.
        near=[]
        for e,region in zip(eyes,regions['eyes']):
            size=2*round(e['span']*.08)+1
            rim=cv.dilate(np.maximum(poly(e['cut']),poly(e.get('lid',e['cut']))),cv.getStructuringElement(cv.MORPH_ELLIPSE,(size,size)))
            (cx,cy),slope=absolute(e['center']),e['slope']
            yy,xx=np.indices((h,w))
            near.append(np.where(yy>cy+slope*(xx-cx),cv.min(region,rim),region))
        moving=materials.moving(*face,near,ignore)
        lids,_=materials.patch(*face,moving,regions['eyes'],ignore)
    # Sample adjacent skin to reconstruct only the occluded eye and lip beds.
    for feature,moved in zip([*eyes,mouth],[*moving,None]):
        mask=poly(feature['cut']) if moved is None else moved
        if moved is None and 'edge' in feature:
            # Include lash tips outside the original eye polygon.
            ex,ey=(np.array(feature['edge'])+origin).T
            for y in range(ey[0],ey[-1]+1):
                x=round(np.interp(y,ey,ex))
                mask[y,x-18:x+2]=255
        spots=[p for p in absolute(feature['skin']) if np.linalg.norm(skin_at(*p)-tone)<=SKIN_RANGE]
        dropped=len(feature['skin'])-len(spots)
        if dropped: print(f'  肌の参照点を {dropped} 点除外（髪や影の色）')
        if not spots: raise ValueError('肌の参照点がすべて髪や影にかかっています。landmarks.html で直してください')
        samples=[skin_at(*p) for p in spots]
        yy,xx=np.where(mask>0)
        d=np.stack([(xx-x)**2+(yy-y)**2+250 for x,y in spots],axis=1)
        weights=1./d
        color=(weights@np.array(samples))/weights.sum(axis=1,keepdims=True)
        a=mask[yy,xx,None]/255
        body[yy,xx,:3]=np.rint(color*a+original[yy,xx,:3]*(1-a))
        # If a lash crosses a hair lock, interpolate intact cross sections
        # above and below the overlap on the neutral mesh.
        if moved is not None:
            # Closed lashes land below the middle of the eye. Above it, the edit already shows bare lid and hair.
            (cx,cy),slope=absolute(feature['center']),feature['slope']
            k=np.clip((cy+slope*(xx-cx)-yy)/4,0,1)[:,None]
            if spec.get('blinkDrop') is not None:
                # Keep bangs/eyebrows/side-hair untouched, dropping only unshifted red/dark lash strokes inside the eye span.
                ux,uy=1.0,float(slope)
                norm=float(np.hypot(ux,uy))
                ux,uy=ux/norm,uy/norm
                nx,ny=-uy,ux
                ap=np.array(feature['aperture'],dtype=np.float32)+origin
                pu=(ap[:,0]-cx)*ux+(ap[:,1]-cy)*uy
                pn=(ap[:,0]-cx)*nx+(ap[:,1]-cy)*ny
                u_mid,u_half=0.5*float(pu.min()+pu.max()),0.5*float(pu.max()-pu.min())
                n_top,eye_h=float(pn.min()),max(1.0,float(pn.max()-pn.min()))
                du=(xx-cx)*ux+(yy-cy)*uy
                dn=(xx-cx)*nx+(yy-cy)*ny
                lid_rgb=lids[yy,xx,:3].astype(np.float32)
                lum=0.299*lid_rgb[:,0]+0.587*lid_rgb[:,1]+0.114*lid_rgb[:,2]
                in_lid=(np.abs(du-u_mid)<=u_half*1.28)&(dn>=(n_top-eye_h*0.10))
                is_lash=np.zeros((h,w),np.uint8)
                is_lash[yy,xx]=(in_lid&((lid_rgb[:,0]-lid_rgb[:,1]>38)&(lum<195))).astype(np.uint8)
                is_lash=cv.dilate(is_lash,cv.getStructuringElement(cv.MORPH_ELLIPSE,(7,7)))
                k=np.where(is_lash[yy,xx,None]>0,0.0,k)
            body[yy,xx,:3]=np.rint(lids[yy,xx,:3]*k+body[yy,xx,:3]*(1-k))
            continue
        if 'edge' in feature:
            # Follow the original outer canthus. Retain the unoccluded lock
            # and extend its dark contour across the lashes at subpixel width.
            ex,ey=(np.array(feature['edge'])+origin).T
            d=np.interp(yy,ey,ex)-xx
            hair=original[yy,xx,:3].astype(float)
            sx=np.interp(yy,ey,ex).astype(int)-24
            sample=np.median(np.stack([original[yy,sx-i,:3] for i in range(9)]),axis=0)
            # Blend through the original strand at both ends of the join.
            fade=np.clip(np.minimum(yy-ey[0],ey[-1]-yy)/8,0,1)
            mix=(np.clip((18-d)/14,0,1)*fade)[:,None]
            hair=hair*(1-mix)+sample*mix
            rim=np.clip((3.2-d)/2,0,1)[:,None]
            hair=hair*(1-rim)+np.array([36,30,47])*rim
            k=np.clip((d+.75)/1.5,0,1)[:,None]
            body[yy,xx,:3]=np.rint(hair*k+body[yy,xx,:3]*(1-k))
        elif 'bridge' in feature:
            top,bottom=feature['bridge']
            def section(line):
                x0,y0,x1,y1=line
                return (origin[0]+x0, origin[1]+y0, origin[0]+x1, origin[1]+y1)
            a0,b0,a1,b1=section(top)
            c0,d0,c1,d1=section(bottom)
            if not (a0<a1 and c0<c1 and b0<d0 and b1<d1):
                raise ValueError('Invalid cross sections')
            t=np.clip((yy-b0)/(d0-b0),0,1)
            start=a0+(c0-a0)*t
            end=a1+(c1-a1)*t
            u=(xx-start)/(end-start)
            inside=(u>=0)&(u<=1)
            if 'lid' not in feature:
                inside &= (yy>=b0)&(yy<=d0)
            u=u[inside]
            t=t[inside,None]
            def row(x0,y0,x1,y1):
                return original[np.rint(y0+u*(y1-y0)).astype(int),np.rint(x0+u*(x1-x0)).astype(int),:3]
            body[yy[inside],xx[inside],:3]=np.rint(row(a0,b0,a1,b1)*(1-t)+row(c0,d0,c1,d1)*t)
    # Keep narrow locks in front of blinking eyes. Each row is [y,left,right]
    # in face coordinates. Carry a clean cross-section down to the tip.
    if spec.get('fringe'):
        fringe=np.zeros_like(original)
        for rows in spec['fringe']:
            ys,lo,hi=np.asarray(rows).T
            if len(ys)<2 or np.any(np.diff(ys)<=0) or np.any(lo>=hi):
                raise ValueError('Invalid fringe cross-sections')
            mask=poly([[l,y] for y,l,r in rows]+[[r,y] for y,l,r in reversed(rows)])
            yy,xx=np.where(mask>0)
            a=np.interp(yy-origin[1],ys,lo)
            b=np.interp(yy-origin[1],ys,hi)
            u=np.clip((xx-origin[0]-a)/(b-a),0,1)
            sx=origin[0]+lo[0]+(hi[0]-lo[0])*u
            row=original[origin[1]+ys[0],:,:3]
            rgb=np.stack([np.interp(sx,np.arange(w),channel) for channel in row.T],axis=1)
            fringe[yy,xx,:3]=np.rint(rgb)
            # Blend both ends into the original strand outside the blink area.
            fade=np.clip(np.minimum(yy-origin[1]-ys[0],ys[-1]+origin[1]-yy+1)/9,0,1)
            fringe[yy,xx,3]=np.rint(mask[yy,xx]*fade)
        layer('fringe',fringe)
    body_rgb=body.copy()
    accent=spec['motion'].get('accent')
    if accent:
        x,y,r,b=accent
        sticker=np.zeros_like(body)
        sticker[y:b,x:r]=body[y:b,x:r]
        body[y:b,x:r]=0
        layer('accent',sticker)
    layer('body',body,meshCols=76,meshRows=110)
    sclera=np.zeros_like(original)
    aperture=np.zeros((h,w),np.uint8)
    blush=np.zeros_like(original)
    between=np.array(right,float)-left
    for i,e in enumerate(eyes):
        cut=poly(e.get('lid',e['cut']))
        gate=poly(e['aperture'])
        if moving[i] is not None:
            # Overlap the skin bed slightly so the open eye leaves no outline.
            cut=cv.dilate(moving[i],np.ones((5,5),np.uint8))
            gate=cv.min(gate,moving[i])
        aperture=np.maximum(aperture,gate)
        x,y,rx,ry,deg=e['iris']
        ellipse=(absolute([x,y]),(rx,ry),deg)
        white=find_white(original,gate,ellipse)
        shape=outline(gate,white,ellipse)
        spill=white_share(gate,white,ellipse)
        if spill>.25: print(f'  {("左","右")[i]}目: 瞳の楕円の {spill:.0%} が白目です。iris を瞳の輪郭に合わせてください')
        if not white.any(): print(f'  {("左","右")[i]}目: 白目の色を読み取れず、共通の色で補いました。視線を動かして境目を確認してください')
        layer(['iris_left','iris_right'][i],complete(original,gate,shape))
        sclera[cut>0]=original[cut>0]
        sclera[:,:,3]=np.maximum(sclera[:,:,3],cut)
        filled=fill_white(original,gate,white,shape)
        sclera[gate>0,:3]=filled[gate>0,:3]
        # Below the eye along the tilt of the face. Straight down the image would land off centre.
        inward=(1,-1)[i]*.01
        cx,cy=np.rint(np.array(absolute(e['center']))+between*inward+np.array([-between[1],between[0]])*.275).astype(int).tolist()
        cv.ellipse(blush,(cx,cy),(int(e['span']*.34),int(e['span']*.15)),0,0,360,(255,102,140,85),-1)
    layer('eyes_sclera',sclera)
    layer('eye_mask',isolate(np.full_like(original,255),aperture))
    blush[:,:,3]=cv.GaussianBlur(blush[:,:,3],(0,0),max(2,eyes[0]['span']*.09))
    blush[:,:,:3]=[255,102,140]
    # Swapped eye pictures bring their own skin, which would cut off a blush drawn below them.
    layer('blush_extra',blush,**({'z':37} if 'eyes_half' in found else {}))
    def shape(points,color,closed=False,thick=0):
        """Draw a smooth line, or a filled outline, given in picture coordinates."""
        mask=np.zeros((h,w),np.uint8)
        pts=[np.rint(np.asarray(points)*16).astype(np.int32)]
        if closed: cv.fillPoly(mask,pts,255,cv.LINE_AA,4)
        else: cv.polylines(mask,pts,False,255,max(1,round(thick)),cv.LINE_AA,4)
        im=np.zeros_like(original)
        im[:,:,:3]=color
        im[:,:,3]=mask
        return im
    def over(below,above):
        a=above[:,:,3:]/255.
        rest=below[:,:,3:]/255.*(1-a)
        alpha=a+rest
        rgb=(above[:,:,:3]*a+below[:,:,:3]*rest)/np.maximum(alpha,1e-6)
        return np.rint(np.dstack([rgb,alpha*255])).astype(np.uint8)
    def simple_eyes(key):
        """Plain curved lash lines in the darkest color of each eye, for a character without its own picture."""
        im=np.zeros_like(original)
        for e in eyes:
            near=original[poly(e['cut'])>0][:,:3]
            light=near.sum(axis=1)
            ink=np.median(near[light<=np.percentile(light,8)],axis=0)
            half=e['span']*.46
            u=np.linspace(-1,1,41)
            bend=.10 if key=='eyes_closed' else -.17
            x=u*half
            y=e['slope']*x+e['span']*(.08+bend*(1-u*u))
            im=over(im,shape(np.c_[x,y]+absolute(e['center']),ink,thick=e['span']*.045))
        return im
    def simple_mouth(key):
        """A plain open mouth sized from the one in the original."""
        half=mouth['width']/2*{'mouth_a':1.,'mouth_o':.6,'mouth_smile':1.2}[key]
        t=np.linspace(0,2*np.pi,61)
        x,y=np.cos(t),np.sin(t)*{'mouth_a':.72,'mouth_o':1.05,'mouth_smile':.8}[key]
        if key=='mouth_smile': y=np.where(y<0,-.12*(1-x*x),y)
        a=np.radians(mouth['angle'])
        turn=np.array([[np.cos(a),np.sin(a)],[-np.sin(a),np.cos(a)]])
        line=max(1.5,mouth['width']*.035)
        def ring(r): return np.c_[x*r,y*r]@turn+[mx,my]
        return over(shape(ring(half),(88,38,48),True),shape(ring(half-line),(205,110,120),True))
    def transplant(img,center,width,angle):
        x,y,r,b=Image.fromarray(img[:,:,3]).getbbox()
        mat=cv.getRotationMatrix2D(((x+r)/2,(y+b)/2),-float(angle),width/(r-x))
        mat[:,2]+=np.array(center)-[(x+r)/2,(y+b)/2]
        return cv.warpAffine(img,mat,(w,h),flags=cv.INTER_LINEAR)
    def clear_cheeks(im,key):
        # Generators extend the blush into the space the eye leaves, doubling the painted strokes.
        # Show the face underneath instead, leaving hair, lashes and the eye itself alone.
        rgb=im[:,:,:3].astype(np.float32)
        # Blush keeps the red of the skin and lowers the rest; hair, lashes and the white of the eye do not.
        def is_skin(a):
            return (a[:,:,0]>tone_skin[0]-14)&(a[:,:,0]>=a[:,:,1])&(a[:,:,1]>110)
        # Hair that the edit moved is still underneath, so both pictures must show skin.
        under=cv.erode(is_skin(body_rgb.astype(np.float32)).astype(np.uint8),np.ones((5,5),np.uint8))>0
        skin=is_skin(rgb)&under
        yy,xx=np.indices((h,w))
        clear=np.zeros((h,w),np.float32)
        for e,region in zip(eyes,regions['eyes']):
            (cx,cy),slope=absolute(e['center']),e['slope']
            zone=skin&(cv.dilate(region,np.ones((9,9),np.uint8))>0)&(yy>cy+slope*(xx-cx))
            if key=='eyes_half':
                # The white of the eye is neutral; skin and blush are warmer. The iris may be any color.
                x,y,rx,ry,deg=e['iris']
                iris=np.zeros((h,w),np.uint8)
                cv.ellipse(iris,absolute([x,y]),(rx,round(ry*.86)),deg,0,360,255,-1)
                zone&=(iris==0)&(rgb[:,:,0]-rgb[:,:,1]>9)
            clear=np.maximum(clear,zone.astype(np.float32))
        # Drop specks and soften the edge.
        clear=cv.GaussianBlur(cv.morphologyEx(clear,cv.MORPH_OPEN,np.ones((3,3),np.uint8)),(0,0),1.2)
        im[:,:,3]=np.rint(im[:,:,3]*(1-clear))
    def custom(key):
        kind,path=found[key]
        group='eyes' if key in materials.EYES else 'mouth'
        target_drop=spec.get({'eyes_closed':'blinkDrop','eyes_happy':'happyDrop'}.get(key,''))
        if kind=='face':
            box=materials.saved_box(source.parent,spec)
            if group=='eyes' and target_drop is not None:
                # Extract clean lash strokes over the bare-skin eyelid bed, then rigidly place them at target_drop
                # so bangs above the eye stay completely untouched and lashes never stretch.
                im,score=materials.from_face(path,box,original,body_rgb,regions['eyes'],ignore,False)
                im=materials.shift_eye_drop(im,spec,float(target_drop))
            elif group=='eyes' and moving[0] is not None:
                # Cover the skin bed as well as whatever this expression changed.
                masks=[np.maximum(a,b) for a,b in zip(moving,materials.moving(path,box,original,near,ignore))]
                im,score=materials.patch(path,box,original,masks,regions['eyes'],ignore)
                clear_cheeks(im,key)
            else: im,score=materials.from_face(path,box,original,body_rgb,regions[group],ignore,group=='mouth')
            if group=='mouth' and key!='mouth_closed' and mouth.get('lips',.5)<1:
                # Generators paint fuller lips than the closed mouth has, which stands out when the pictures are swapped.
                gap=np.subtract(right,left)
                im=materials.thin_lips(im,np.arctan2(gap[1],gap[0]),float(tone_skin[1]),mouth.get('lips',.5),np.hypot(*gap)*.03)
            print(f'  {key}: 専用素材（一致度 {score:.2f}）')
            return im
        part=materials.read_part(path)
        print(f'  {key}: 専用パーツ')
        if part.shape==original.shape:
            return part
        if group=='mouth':
            width=mouth['width']*{'mouth_closed':1.,'mouth_a':1.,'mouth_o':.45,'mouth_smile':1.05}[key]
            return transplant(part,[mx,my],width,mouth['angle'])
        im=np.zeros_like(original)
        for e,piece in zip(eyes,materials.split_eyes(part,path.name)):
            item=transplant(piece,absolute(e['center']),e['span'],np.degrees(np.arctan(e['slope'])))
            im[item[:,:,3]>0]=item[item[:,:,3]>0]
        return im
    if 'eyes_half' in found:
        # Half-closed eyes drawn with the hair in front of them. The renderer swaps pictures instead of squashing.
        layer('eyes_half',custom('eyes_half'))
    for key in ['eyes_closed','eyes_happy']:
        if key in found:
            im=custom(key)
            if key=='eyes_closed':
                drops=materials.eye_drop(im,spec)
                if any(d is not None for d in drops):
                    fmt=lambda d:f'{d:.0%}' if d is not None else '-'
                    high=any(d is not None and d<materials.BLINK_DROP[0] for d in drops)
                    print(f'  eyes_closed: 閉じ目の高さ（上から）左 {fmt(drops[0])} / 右 {fmt(drops[1])}'
                          +('（目安の 67〜100% より高めです。開いた目の中線付近だとまばたきが不自然に見えやすい）' if high else ''))
            layer(key,im)
            continue
        layer(key,simple_eyes(key))
    original_pose=mouth.get('originalPose','mouth_closed')
    if original_pose not in ('mouth_closed','mouth_smile'):
        raise ValueError('Unknown original mouth pose')
    if original_pose=='mouth_smile' and 'mouth_closed' not in found:
        raise ValueError('笑顔の原画には mouth_closed の素材が必要です')
    original_lips=isolate(original,poly(mouth['cut']))
    layer('mouth_closed',custom('mouth_closed') if 'mouth_closed' in found else original_lips)
    for key in ['mouth_a','mouth_o','mouth_smile']:
        if key==original_pose and key not in found:
            layer(key,original_lips)
        else:
            im=custom(key) if key in found else simple_mouth(key)
            layer(key,im)
            ratio=materials.mouth_ratio(im[:,:,3]>40,spec)
            limit=materials.MOUTH_SIZE[key][1]
            print(f'  {key}: 口の幅は通常の {ratio:.1f} 倍'+(f'（目安の {limit} 倍を超えています。切り替わりが急に見えたら作り直すか、調整画面で外してください）' if ratio>limit else ''))
    if found:
        rig['materials']={key:found[key][0] for key in materials.KEYS if key in found}
    if background:
        name,picture=background
        if (parts/name).exists(): raise ValueError(f'scene.background の名前がパーツと重なります: {name}')
        picture.save(parts/name,**({'format':'WEBP','quality':88,'method':6} if name.endswith('.webp') else {'format':'PNG'}))
        rig['scene']=spec['scene']
    rig['layers'].sort(key=lambda l:l['z'])
    save(out/'rig.json',rig)
    return rig

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('spec',type=Path)
    parser.add_argument('--replace',action='store_true')
    parser.add_argument('--simple',action='store_true',help='専用素材がなくなった表情を簡易の線画に戻す')
    args=parser.parse_args()
    spec=read(args.spec)
    key=spec['id']
    if not re.fullmatch('[a-z0-9][a-z0-9-]{0,62}',key) or not re.fullmatch('[A-Za-z0-9_-]+',spec['source']):
        raise ValueError('Unsafe model or source name')
    src=ROOT/'work/models'/spec['source']/'original.png'
    folder=ASSETS/'models'/key
    if folder.exists() and not args.replace: raise SystemExit('Model exists. Use --replace to rebuild this model.')
    folder.parent.mkdir(exist_ok=True)
    (ROOT/'work').mkdir(exist_ok=True)
    # Materials stay outside Git, so a fresh clone must not quietly lose a character's own face.
    used=read(folder/'rig.json').get('materials',{}) if folder.exists() else {}
    # The pose already drawn in the original needs no material.
    missing=used.keys()-materials.find(src.parent).keys()-{spec['mouth'].get('originalPose')}
    if missing and not args.simple:
        raise SystemExit('専用素材が見つかりません: '+', '.join(sorted(missing))+'。簡易の線画に戻すなら --simple を付けてください')
    with tempfile.TemporaryDirectory(dir=ROOT/'work') as tmp:
        output=Path(tmp)
        rig=build(spec,src,output)
        shutil.copytree(output,folder,dirs_exist_ok=args.replace)
    catalog=ASSETS/'models.json'
    records=read(catalog) if catalog.exists() else []
    old=next((item for item in records if item['id']==key),{})
    entry={**old,'id':key,'name':rig['name']}
    # The first entry opens by default, so a rebuild keeps its place.
    entries=[entry if item['id']==key else item for item in records]
    if entry not in entries: entries.append(entry)
    save(catalog,entries)
    print(key,len(rig['layers']),'layers')
if __name__=='__main__': main()
