"""Render Jade from the original PNG. Python 3.12+, numpy, Pillow, opencv-python, moderngl.
Run python scripts/jade.py from any directory with OpenGL 3.3 available.
"""
from pathlib import Path
import math, tempfile, sys
import cv2 as cv
import moderngl as gl
import numpy as np
from PIL import Image, ImageDraw

root=Path(__file__).resolve().parents[1]
media=root/'docs/media'
proof=Path(tempfile.gettempdir())/'jade-triple-review'
proof.mkdir(exist_ok=True)
src=cv.imread(str(media/'moonlit-panda.png'))[:,:,::-1].copy()
H,W=src.shape[:2]
Y,X=np.mgrid[:H,:W]
def smooth(v):
    v=np.clip(v,0,1)
    return v*v*(3-2*v)
def mix(a,b,t):
    return a+(b-a)*t
def polygon(points,blur=0):
    m=np.zeros((H,W),np.uint8)
    cv.fillPoly(m,[np.int32(points)],255)
    return cv.GaussianBlur(m,(0,0),blur) if blur else m
def blend(a,b,m):
    cv.copyTo(b,m,a)
def patch(im,pts,dx,dy,blur):
    m=polygon(pts,blur)
    x,y,w,h=cv.boundingRect(m)
    sl=np.s_[y:y+h,x:x+w]
    alpha=m[sl][:,:,None]/255.
    im[sl]=mix(im[sl].astype(float),src[y+dy:y+h+dy,x+dx:x+w+dx].astype(float),alpha)
# Rebuild the small occluded portion of the felt, sky and rear wall from adjacent material.
plate=src.copy()
patch(plate,[(689,551),(837,551),(816,603),(677,605)],165,0,5)
patch(plate,[(681,595),(822,596),(819,630),(780,686),(789,706),(812,744),(809,755),(684,755),(679,723),(693,683)],0,0,1)
def felt(points,blur):
    mask=polygon(points,blur)
    y,x=np.where(mask>0)
    a=mask[y,x,None]/255
    grain=np.array([1,57,50])+np.random.default_rng(5).normal(0,3,(len(x),1))
    grain+=np.sin(x[:,None]/37)*3
    plate[y,x]=mix(plate[y,x].astype(float),grain,a).clip(0,255)
felt([(685,587),(822,587),(818,637),(802,681),(788,700),(826,721),(822,754),(682,754),(667,730),(686,721),(689,685)],4)
felt([(700,747),(778,747),(778,847),(694,847)],1)
patch(plate,[(696,847),(779,847),(779,862),(696,862)],-150,0,2)
patch(plate,[(694,596),(810,596),(810,637),(694,637)],144,0,1)
patch(plate,[(689,579),(823,579),(821,597),(688,597)],139,-1,1)
# Restore the gold centre medallion edge.
plate[676:711,790:811]=src[676:711,790:811]
# Inside the cuff stays dark behind the rotating wrist.
# Cut the opening along the inner gold seam, keeping the embroidery.
cuff=polygon([(656,436),(864,436),(864,540),(851,549),(847,515),(834,496),
    (808,482),(780,479),(746,486),(714,500),(694,522),(689,548),(705,564),(659,560)],1)
plate[cuff>128]=src[cuff>128]
cv.ellipse(plate,(770,531),(77,46),-12,0,360,(16,11,22),-1,cv.LINE_AA)
plate[cuff>128]=src[cuff>128]
# Continuous wall at the far edge.
plate[596:634,694:810]=src[596:634,838:954]
# Eyes retain the painted eyelid and lashes. The irises track the tile.
def eyes(im,i,px,py):
    gaze=smooth((i-7)/14)*(1-smooth((i-86)/13))
    for x,y,r,angle in [(855,294,17,12),(959,265,15,-39)]:
        crop=im[y-26:y+26,x-30:x+30]
        a,b=np.mgrid[-26:26,-30:30]
        theta=np.radians(angle)
        u=b*np.cos(theta)+a*np.sin(theta)
        v=a*np.cos(theta)-b*np.sin(theta)
        mask=(u/23)**2+(v/13)**2<1
        mask&=v>-7
        iris=cv.warpAffine(crop,np.float32([[1,0,-4*gaze],[0,1,3*gaze]]),(60,52))
        crop[mask]=iris[mask]
# Texture for the bevelled, face-up bamboo tile.
face=cv.warpPerspective(src,cv.getPerspectiveTransform(np.float32([[705,736],[776,736],[772,821],[702,821]]),
    np.float32([[0,0],[159,0],[159,199],[0,199]])),(160,200))
face[:8]=face[9]
face[:,:6]=face[:,7:8]
face[:,-6:]=face[:,-8:-7]
face[-6:]=face[-8]
ctx=gl.create_standalone_context()
# Orthographic camera, positive Z towards the observer. Work in the moving region only.
x0,y0,w,h=590,435,350,440
fb=ctx.simple_framebuffer((w*2,h*2),components=4)
fb.use()
ctx.enable(gl.DEPTH_TEST)
prog=ctx.program(vertex_shader="""
#version 330
in vec3 position,normal;
in vec2 uv;
out vec2 st;
out vec3 N;
void main(){
 gl_Position=vec4((position.x-765.)/175.,(655.-position.y)/220.,-position.z/800.,1.);
 st=uv;N=normal;
}
""",fragment_shader="""
#version 330
in vec2 st;
in vec3 N;
out vec4 color;
uniform sampler2D fur, face;
uniform int kind;
uniform float light;
void main(){
 vec3 n=normalize(N);
 float f=max(0.,dot(n,normalize(vec3(-.6,-.4,.8))));
 vec3 c;
 if(kind==0){
   c=texture(fur,st).rgb*(.83+.26*f);
   c+=pow(1.-abs(n.z),3.)*vec3(.53,.41,.49);
   c+=vec3(.12,.45,.27)*light*max(n.y,0.);
 }else {
   c=kind==1?texture(face,st).rgb:kind==2?vec3(.91,.75,.55):vec3(.035,.38,.25);
   c*=.72+.39*f;
   c+=.25*pow(f,12.);
 }
 color=vec4(c,1.);
}
""")
for k,im in enumerate([src,face]):
    tex=ctx.texture((im.shape[1],im.shape[0]),3,im.tobytes(),alignment=1)
    tex.build_mipmaps()
    tex.use(k)
    if k==0: furtex=tex
prog['face']=1
buf=ctx.buffer(reserve=2000000)
vao=ctx.vertex_array(prog,[(buf,'3f 3f 2f','position','normal','uv')])
def mesh(p,n,uv,kind):
    data=np.concatenate([p,n,uv],axis=2).astype('f4')
    quads=np.stack([data[:-1,:-1],data[1:,:-1],data[1:,1:],data[:-1,:-1],data[1:,1:],data[:-1,1:]],axis=2)
    buf.write(quads.tobytes())
    prog['kind']=kind
    vao.render(vertices=quads.size//8)
# Three linked bones. Solve shoulder pitch by inverse kinematics for the contact point.
# Each cross-section uses its own radius and follows the joint tangent in camera space.
s=np.linspace(0,1,66)
theta=np.linspace(-np.pi,np.pi,49)[None,:]
def unit(v):
    return v/np.maximum(np.linalg.norm(v,axis=-1,keepdims=True),1e-7)
def paw(tx,ty,bend,grip,offset=(0,0)):
    root=np.array([771.+offset[0],477.+offset[1],149.])
    tip=np.array([tx,ty,163.+bend*14])
    delta=tip-root
    length=np.linalg.norm(delta[:2])
    # A 3-D elbow advances towards camera as the limb retracts.
    reach=np.sqrt(max(0,238**2-length**2))
    joints=np.array([root,root+delta*.43+[9,-4*bend,reach*.13],
                     root+delta*.76+[-5*grip,-7,reach*.11],tip])
    knots=[0,.43,.76,1]
    axis=np.array([np.interp(s,knots,col) for col in joints.T]).T
    axis=cv.GaussianBlur(axis,(1,9),1.8)
    tangent=unit(np.gradient(axis,axis=0))
    side=unit(np.cross(tangent,[0,0,1]))
    front=unit(np.cross(side,tangent))
    def segment(axis,side,front,r,sourcex,sourcey,rtex):
        n=side[:,None]*np.sin(theta)[:,:,None]+front[:,None]*np.cos(theta)[:,:,None]
        p=axis[:,None]+n*r[:,None,None]
        uv=np.stack([(sourcex[:,None]+np.sin(theta)*rtex[:,None])/W,
                     (sourcey[:,None]+0*theta)/H],axis=2)
        mesh(p,n,uv,0)
    keys=[0,.07,.17,.4,.57,.67,.76,.84,.92,.98,1]
    radii=np.interp(s,keys,[2,50,66,56,53,52,45,30,19,9,.5])
    xx=np.interp(s,keys,[771,771,770,753,747,747,747,745,742,742,742])
    yy=np.interp(s,keys,[521,524,533,588,625,650,670,688,707,727,733])
    segment(axis,side,front,radii,xx,yy,radii*.77)
    for sign in [-1,1]:
        u=np.linspace(0,1,20)
        ids=np.arange(40,60)
        a=axis[ids].copy()
        a[:,0]+=sign*(27+9*np.sin(u*np.pi)-grip*11*u)
        a[:,1]-=u*18
        a[:,2]+=10+10*np.sin(np.pi*u)
        segment(a,side[ids],front[ids],18*np.sin(u*np.pi)**.52,xx[ids]+sign*28,yy[ids]-18,12*np.sin(u*np.pi))
def tile(x,y,scale,lift,tilt):
    # Rounded perimeter rings give the tile a separate jade foot and ivory shoulder.
    angles=np.linspace(0,2*np.pi,65)
    a,b=np.cos(angles),np.sin(angles)
    u=np.sign(a)*abs(a)**.24
    v=np.sign(b)*abs(b)**.24
    for depth,radius,kind in [([-22,-17,-10],[.91,.99,1],3),([-10,0,3],[1,1,.96],2),([3,5,5],[.96,.91,0],1)]:
        q=np.array(radius)[:,None]
        X=37*u*q
        Y=46*v*q
        Z=np.array(depth)[:,None]+0*u
        c=np.cos(tilt)
        sn=np.sin(tilt)
        p=np.stack([x+scale*X,y-lift+scale*(Y*c-Z*sn),40+scale*(Z*c+Y*sn)],axis=2)
        n=unit(np.cross(np.gradient(p,axis=1),np.gradient(p,axis=0)))
        n=np.where(n[:,:,2:]<0,-n,n)
        n[-1]=[0,-sn,c]
        mesh(p,n,np.stack([.5+X/74,.5+Y/92],axis=2),kind)
def impulse(i):
    # Short anticipation, fast strike, two frames on contact, damped rebound.
    load=smooth((i-46)/14)*(1-smooth((i-60)/8))
    strike=smooth(((max(i-60,0)/12)**1.8))
    rebound=9*np.sin(np.pi*smooth((i-74)/5))
    settle=smooth((i-74)/18)
    return load,strike,rebound,settle

def motion(i):
    def step(a,b): return smooth((i-a)/(b-a))
    take=step(8,21)
    carry=step(24,45)
    choose=step(48,57)
    load,play,bounce,release=impulse(i)

    lift=46*np.sin(np.pi*carry)+14*choose*(1-play)+34*np.sin(np.pi*play)+bounce
    size=.42+.58*carry-.55*play
    x=743-5*carry+35*play-16*load
    y=624+164*carry-66*play+13*load
    # The paw follows the trailing edge when pushing.
    px=x+74*(1-take)+44*release+20*np.sin(np.pi*release)
    py=658+(y-lift-6-24*carry+42*play-658)*take
    py=mix(py,658,release)-18*np.sin(np.pi*release)
    py-=6*(1-carry)*take
    return x,y,size,lift,px,py
topmask=(Y<512)&(Y<480+.005*(X-776)**2)&(X>685)&(X<850)

# Rig the torso and head as one rigid unit. The arm mesh pivots inside the gold cuff.
outline=[(405,155),(422,90),(476,39),(577,8),(643,21),(701,98),(777,102),
 (831,77),(916,81),(974,30),(1034,12),(1059,66),(1044,142),(1132,150),
 (1158,130),(1166,157),(1194,151),(1169,198),(1180,237),(1128,218),
 (1060,265),(1030,301),(1080,276),(1130,275),(1164,306),(1154,350),
 (1122,367),(1106,347),(1116,412),(1093,477),(1042,519),(988,531),
 (968,507),(941,521),(946,454),(853,507),(850,556),(804,577),
 (704,578),(642,553),(643,521),(685,467),(666,417),(610,413),
 (587,454),(593,393),(540,332),(513,292),(567,315),(603,309),(511,239),(435,211)]
body=polygon(outline,2)
body[:,:390]=0
body[468:577,682:856]=np.maximum(body[468:577,682:856],polygon([(695,475),(849,471),(855,542),(831,575),(700,576),(676,526)],2)[468:577,682:856])
upper=plate.copy()
# Only the thin silhouette uncovered during anticipation needs background reconstruction.
edge=cv.subtract(cv.dilate(body,np.ones((5,5),np.uint8)),cv.erode(body,np.ones((35,35),np.uint8)))
sky=cv.inpaint(plate,edge,5,cv.INPAINT_TELEA)
def composite(im,art,mask,dx,dy):
    x,y=376,0
    roi=np.s_[y:590,x:1220]
    mat=np.float32([[1,0,dx],[0,1,dy]])
    img=cv.warpAffine(art[roi],mat,(844,590))
    alpha=cv.warpAffine(mask[roi],mat,(844,590))
    im[roi]=cv.blendLinear(img,sky[roi],alpha.astype('f')/255,1-alpha.astype('f')/255)
    im[roi][(alpha==0)&(edge[roi]==0)]=plate[roi][(alpha==0)&(edge[roi]==0)]
def readlayer():
    data=np.frombuffer(fb.read(components=4),np.uint8).reshape(2*h,2*w,4)[::-1]
    return cv.resize(data,(w,h),interpolation=cv.INTER_AREA)
def over(im,layer,x,y,opacity):
    dst=im[y:y+layer.shape[0],x:x+layer.shape[1]]
    a=layer[:,:,3:]*np.float32(opacity/255)
    dst[:]=np.minimum(255,dst*(1-a)+layer[:,:,:3]*opacity)
# The two smaller tables have independent projective footprints and tile textures.
tables=[]
for side,quad,target in [(-1,[(375,458),(404,460),(422,506),(394,508)],(373,426)),
                         (1,[(1510,491),(1553,492),(1534,554),(1493,553)],(1467,456))]:
    texel=cv.warpPerspective(src,cv.getPerspectiveTransform(np.float32(quad),np.float32([[0,0],[159,0],[159,199],[0,199]])),(160,200))
    obj=ctx.texture((160,200),3,texel.tobytes())
    obj.build_mipmaps()
    tables.append((side,quad,target,obj))
def sides(im,i):
    load,play,bounce,release=impulse(i)
    fade=smooth((i-36)/17)*(1-smooth((i-82)/13))
    if i<36: return
    for side,quad,target,obj in tables:
        left=side<0
        sx,sy=(398,484) if left else (1523,524)
        # Pick up the highlighted tile, then plant it at the open end of its own river.
        t=smooth((i-51)/8)
        x=mix(sx,target[0],play)-side*load*6
        y=mix(sy,target[1],play)+load*5
        z=t*(1-play)*9+26*np.sin(np.pi*play)+bounce*.8
        bx,by=(358,334) if left else (1480,371)
        bx+=int(-side*load*9+side*play*8)
        by+=int(load*8-19*play+8*release)
        if t>0:
            q=np.int32(quad)
            q[2:,1]+=10 if left else 15
            q[:2,1]-=1 if left else 4
            if not left: q[1:3,0]+=5
            # Sample the neighbouring cloth and taper the tiny exposed slot.
            mask=np.zeros((H,W),np.uint8)
            cv.fillConvexPoly(mask,q,255,cv.LINE_AA)
            ry,rx=np.where(mask>0)
            cloth=src[414+ry%15,205+rx%42] if left else src[467+ry%14,1450+rx%44]
            im[ry,rx]=np.minimum(255,cloth*.81)

            sx0,sy0=int(x)-38,int(y)-38
            shade=np.zeros((76,76),np.uint8)
            cv.ellipse(shade,(39,45),(int(17-6*play),int(21-12*play)),0,0,360,155,-1)
            patchview=im[sy0:sy0+76,sx0:sx0+76]
            patchview[:]=patchview*(1-cv.GaussianBlur(shade,(0,0),3)[:,:,None]/255.)
            fb.clear()
            obj.use(1)
            tile(765,655,(.45 if left else .59)*(1-.39*play),0,.2+.71*play)
            piece=readlayer()
            mat=np.float32([[1,.35*-side*(1-play),0],[0,1,0]])
            mat[0,2]=-mat[0,1]*220
            piece=cv.warpAffine(piece,mat,(w,h))
            over(im,piece[161:279,117:233],int(x)-58,int(y-z)-59,1)
            tex.use(1)
        if fade<=0: continue
        # Three exposures of each spectral double, with the strongest silhouette leading.
        start=0 if left else 968
        box=im[0:590,start:start+704]
        for trail,opacity in [(2,.10),(1,.18),(0,.62)]:
            factor=.50
            hx=bx-side*trail*(27+12*load)-start
            hy=by-7*trail
            mat=np.float32([[factor,0,hx-factor*771],[0,factor,hy-factor*492]])
            ghost=cv.warpAffine(upper,mat,(704,590),flags=cv.INTER_LINEAR)
            alpha=cv.warpAffine(body,mat,(704,590)).astype('f')*np.float32(fade*opacity/255)
            tint=(36,100,160) if left else (152,62,130)
            ghost=cv.addWeighted(ghost,.88,np.full_like(ghost,tint),.36,0)
            box[:]=cv.blendLinear(ghost,box,alpha,1-alpha)
        # Independently solve the paw for this table's contact, with a curved recovery.
        reach=smooth((i-37)/16)*(1-smooth((i-73)/12))
        tipx=mix(bx-15*side,x,reach)
        tipy=mix(by+68,y-z-8+15*play,reach)
        fb.clear()
        paw(771+(tipx-bx)/.60,492+(tipy-by)/.60,1-reach,load)
        limb=readlayer()
        mat=np.float32([[.60,0,bx-start-(771-x0)*.60],[0,.60,by-(492-y0)*.60]])
        limb=cv.warpAffine(limb,mat,(704,590))
        over(im,limb,start,0,.81*fade)
def frame(i):
    im=plate.copy()
    # Show the opening in the wall once the drawn tile clears it.
    if i>=30:
        im[599:634,723:752]=plate[640:675,577:606]

    x,y,size,lift,px,py=motion(i)
    k=smooth((i-46)/10)*(1-smooth((i-62)/7))
    load,play,bounce,release=impulse(i)
    dx=int(-9*load+6*play*(1-release))
    dy=int(13*load-8*play*(1-release))
    tilt=1.03-.81*smooth((i-24)/21)+.85*play
    if dx or dy:
        composite(im,upper,body,dx,dy)
    fb.clear()
    prog['light']=k
    tile(x,y,size,lift,tilt)
    paw(px,py,1-smooth((py-590)/172),k,(dx,dy))
    layer=np.frombuffer(fb.read(components=4),np.uint8).reshape(2*h,2*w,4)[::-1]
    layer=cv.resize(layer,(w,h),interpolation=cv.INTER_AREA)
    region=im[y0:y0+h,x0:x0+w]
    shadow=np.zeros((h,w),np.uint8)
    cv.ellipse(shadow,(round(x-x0),round(y-y0+13)),(int(44*size),int(47*size)),0,0,360,145,-1)
    cv.ellipse(shadow,(round(px-x0+8),round(py-y0+16)),(32,14),0,0,360,125,-1)
    alpha=cv.GaussianBlur(shadow,(0,0),6)/255.
    glow=np.exp(-((X[y0:y0+h,x0:x0+w]-x)**2+(Y[y0:y0+h,x0:x0+w]-y)**2)/2200)*k
    region[:]=np.clip(region*(1-alpha[:,:,None])+glow[:,:,None]*[15,145,63],0,255)
    region[:]=np.clip(region*(1-layer[:,:,3:]/255.)+layer[:,:,:3],0,255)
    if dx or dy:
        posed=src.copy()
        eyes(posed,i,px,py)
        im[218+dy:325+dy,818+dx:995+dx]=posed[218:325,818:995]
    else:
        eyes(im,i,px,py)
    # The sleeve lip occludes the base of the moving forearm.
    rim=np.s_[435:552,660:860]
    front=cv.bitwise_or(cuff[rim],topmask[rim].astype('uint8')*255)
    cv.copyTo(src[rim],front,im[435+dy:552+dy,660+dx:860+dx])
    sides(im,i)
    return im
if __name__=='__main__':
    if 'preview' in sys.argv:
        for i in [57,67,79]:
            Image.fromarray(frame(i)).resize((1000,563)).save(proof/f'draft{i}.png')
        sys.exit()
    frames=[]
    for i in range(108):
        a=frame(i)
        if i in [0,21,33,57,72,95]:
            Image.fromarray(a[430:880,590:940]).save(proof/f'test{i}.png')
        frames.append(Image.fromarray(cv.resize(a,(1100,619),interpolation=cv.INTER_AREA)))
    # Dissolve the three settled discards into the next opening position.
    for i in range(1,10):
        frames.append(Image.blend(frames[-i],frames[0],smooth(i/10)))
    palette=frames[0].quantize(248)
    indexed=[f.quantize(palette=palette,dither=Image.Dither.NONE) for f in frames]
    path=media/'jade-plays.gif'
    indexed[0].save(path,save_all=True,append_images=indexed[1:],loop=0,duration=50,optimize=True)
    gif=Image.open(path)
    seq=[]
    for i in range(gif.n_frames):
        gif.seek(i)
        seq.extend([gif.convert('RGB')]*(gif.info['duration']//50))
    print(path.stat().st_size,gif.n_frames,len(seq)*50,gif.info['loop'])
    for i in [0,33,57,64,68,72,76,79,86,96]:
        seq[i].save(proof/f'hero{i}.png')
    def sheet(name,indices,crop,cols):
        a,b,c,d=crop
        page=Image.new('RGB',((c-a)*cols,(d-b+18)*((len(indices)+cols-1)//cols)))
        for j,n in enumerate(indices):
            x,y=j%cols*(c-a),j//cols*(d-b+18)
            page.paste(seq[n].crop(crop),(x,y))
            ImageDraw.Draw(page).text((x+4,y+d-b),str(n),fill='white')
        page.save(proof/(name+'.png'))
    box=(363,265,642,581)
    sheet('action',range(0,108,4),box,6)
    sheet('contact',range(66,84),box,6)
    sheet('left',range(60,90,2),(90,130,330,358),5)
    sheet('right',range(60,90,2),(846,165,1086,393),5)
    strip=Image.new('RGB',(1320,4*248))
    for j,i in enumerate([0,30,45,54,60,64,68,72,76,81,86,95]):
        strip.paste(seq[i].resize((440,248),Image.Resampling.LANCZOS),(j%3*440,j//3*248))
    strip.save(proof/'timeline.png')
    sheet('loop',list(range(105,117))+list(range(6)),box,6)
    sheet('gaze',[0,7,19,43,93,101],(508,138,667,221),3)
    seq[57].resize((360,203),Image.Resampling.LANCZOS).save(proof/'mobile.png')
