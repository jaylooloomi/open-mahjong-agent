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
proof=Path(tempfile.gettempdir())/'jade-paw-review'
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
def paw(tx,ty,bend,grip):
    root=np.array([771.,477.,149.])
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
def motion(i):
    def step(a,b): return smooth((i-a)/(b-a))
    take=step(8,21)
    carry=step(24,45)
    choose=step(48,57)
    play=step(61,79)
    release=step(80,96)
    lift=46*np.sin(np.pi*carry)+14*choose*(1-play)+19*np.sin(np.pi*play)
    size=.42+.58*carry-.55*play
    x=743-5*carry+35*play
    y=624+164*carry-66*play
    # The paw follows the trailing edge when pushing.
    px=x+74*(1-take)+44*release
    py=658+(y-lift-6-24*carry+42*play-658)*take
    py=mix(py,658,release)
    py-=6*(1-carry)*take
    return x,y,size,lift,px,py
topmask=(Y<512)&(Y<480+.005*(X-776)**2)&(X>685)&(X<850)
def frame(i):
    im=plate.copy()
    # Show the opening in the wall once the drawn tile clears it.
    if i>=30:
        im[599:634,723:752]=plate[640:675,577:606]

    x,y,size,lift,px,py=motion(i)
    k=smooth((i-46)/10)*(1-smooth((i-62)/7))
    fb.clear()
    prog['light']=k
    tile(x,y,size,lift,1.03-.81*smooth((i-24)/21)+.85*smooth((i-61)/18))
    paw(px,py,1-smooth((py-590)/172),k)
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
    cv.copyTo(src,cuff,im)
    # Keep the upper arc inside the sleeve.
    top=topmask
    cv.copyTo(src,top.astype(np.uint8),im)
    eyes(im,i,px,py)
    return im
if __name__=='__main__':
    frames=[]
    for i in range(108):
        a=frame(i)
        if i in [0,21,33,57,72,95]:
            Image.fromarray(a[430:880,590:940]).save(proof/f'test{i}.png')
        frames.append(Image.fromarray(cv.resize(a,(1100,619),interpolation=cv.INTER_AREA)))
    # A short editorial dissolve resets the two stationary tiles for the next loop.
    for i in range(1,10):
        frames.append(Image.blend(frames[-i],frames[0],smooth(i/10)))
    palette=frames[0].quantize(256)
    indexed=[f.quantize(palette=palette,dither=Image.Dither.NONE) for f in frames]
    path=media/'jade-plays.gif'
    indexed[0].save(path,save_all=True,append_images=indexed[1:],loop=0,duration=50,optimize=False)
    gif=Image.open(path)
    seq=[]
    for i in range(gif.n_frames):
        gif.seek(i)
        seq.extend([gif.convert('RGB')]*(gif.info['duration']//50))
    print(path.stat().st_size,gif.n_frames,len(seq)*50,gif.info['loop'])
    for i in [0,33,57,79,96]:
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
    sheet('contact',list(range(19,28))+list(range(73,82)),box,6)
    sheet('loop',list(range(105,117))+list(range(6)),box,6)
    sheet('gaze',[0,7,19,43,93,101],(508,138,667,221),3)
    seq[57].resize((360,203),Image.Resampling.LANCZOS).save(proof/'mobile.png')
