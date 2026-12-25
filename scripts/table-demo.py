"""Windows: pip install moderngl numpy pillow. Run python scripts/table-demo.py.
Requires OpenGL 3.3, DFKai-SB and Microsoft JhengHei. Proofs go to TEMP/jade-final.
"""
from pathlib import Path
from tempfile import gettempdir
import sys
import numpy as np
from math import sin, cos, pi
import moderngl as gl
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageOps

out=Path(gettempdir())/'jade-final'
out.mkdir(exist_ok=True)
target=Path(__file__).resolve().parents[1]/'docs/media/table-demo.gif'
ctx=gl.create_standalone_context()
W,H=880,520
fb=ctx.simple_framebuffer((2*W,2*H))
fb.use()
ctx.enable(gl.DEPTH_TEST)
# The alpha channel holds the recessed enamel height field.
atlas=Image.new('RGBA',(256*4,352*4))
d=ImageDraw.Draw(atlas)
red='#bb171c'
blue='#123052'
green='#007557'
faces='123456789東南西北中發萬'
def circle(x,y,r,c):
    d.ellipse((x-r,y-r,x+r,y+r),c)
for i,v in enumerate(faces):
    x,y=i%4*256+128,i//4*352+176
    if i>=9:
        d.text((x,y),v,font=ImageFont.truetype('kaiu.ttf',232),anchor='mm',
               fill=red if v=='中' else green if v=='發' else blue,stroke_width=3)
        continue
    n=int(v)
    pts=[(0,0)] if n==1 else [(0,-1),(0,1)] if n==2 else [(-1,-1),(0,0),(1,1)] if n==3 else [(a,b) for a in (-1,1) for b in (-1,1)]
    if n==5: pts.append((0,0))
    if n==6: pts.extend([(-1,0),(1,0)])
    for j,(a,b) in enumerate(pts):
        u,t=x+a*53,y+b*(65 if n<5 else 89)
        c=red if n==1 or n==5 and j==4 or n==6 and j in (0,2) else green if n in (2,5,6) else blue
        r=92 if n==1 else 49 if n<5 else 39
        for k,col in [(1,c),(.85,'#ecd9aa'),(.78,c),(.45,'#ecd9aa'),(.35,c)]:
            circle(u,t,r*k,col)
        for k in range(12):
            circle(u+r*.61*sin(k*pi/6),t+r*.61*cos(k*pi/6),r*.055,'#fff2c3')
tex=ctx.texture(atlas.size,4,atlas.tobytes())
tex.build_mipmaps()
tex.use(0)
# Tessellate a filleted solid by projecting subdivided cube edges onto a radius.
verts=[]
half=np.array([.49,.675,.32])
core=half-.087
for axis in range(3):
    for sign in [-1,1]:
        def grid(k):
            a=half[k]
            return np.r_[np.linspace(-a,-a+.087,5),np.linspace(a-.087,a,5)]
        b,c=(axis+1)%3,(axis+2)%3
        points=[]
        for u in grid(b):
            for v in grid(c):
                p=np.zeros(3)
                p[axis],p[b],p[c]=sign*half[axis],u,v
                q=p.clip(-core,core)
                norm=(p-q)/np.linalg.norm(p-q)
                points.append([*(q+norm*.087),*norm])
        for i in range(9):
            for j in range(9):
                verts.extend(points[i*10+j+k] for k in [0,1,11,0,11,10])
prog=ctx.program(vertex_shader="""
#version 330
in vec3 pos,normal,offset,rot;
in vec2 info;
uniform mat4 camera;
out vec3 P,N,L;
flat out vec2 id;
void main(){
 vec3 s=sin(rot),c=cos(rot);
 mat3 R=mat3(c.z,s.z,0,-s.z,c.z,0,0,0,1)*mat3(1,0,0,0,c.x,s.x,0,-s.x,c.x)*mat3(c.y,0,-s.y,0,1,0,s.y,0,c.y);
 P=R*pos+offset; N=R*normal; L=pos; id=info;
 if(info.x<0.) P=vec3(pos.xy*100.,-.01);
 gl_Position=camera*vec4(P,1);
}
""",fragment_shader="""
#version 330
in vec3 P,N,L;
flat in vec2 id;
uniform vec3 eye;
uniform sampler2D marks,shadow;
uniform float sweep;
out vec4 frag;
float hash(vec2 p){return fract(52.982*fract(dot(p,vec2(.06711056,.00583715))));}
void main(){
 vec3 V=normalize(eye-P),n=normalize(N);
 vec3 key=normalize(vec3(-.65,-.35,1)),rim=normalize(vec3(.5,.9,.4));
 vec3 col;
 float rough=1.;
 if(id.x<0.){
   vec2 q=abs(P.xy)-vec2(9.9,9.9);
   float edge=length(max(q,0.))+min(max(q.x,q.y),0.)-.8;
   float grain=hash(floor(P.xy*49.))-.5;
   float a=texture(shadow,P.xy/32.+.5).r;
   col=vec3(.038,.325,.286)*(.7+.45*exp(-.022*dot(P.xy,P.xy))+.11*grain)*a;
   float r=length(P.xy);
   float angle=atan(P.y,P.x);
   if(abs(r-1.32)<.018 || abs(r-1.24)<.012 || (r<1.2 && r>1.11 && cos(angle*64.)>.7) || abs(edge+.24)<.015)
     col=vec3(.69,.53,.27)*a;
   if(r<1.05) col=vec3(.025,.13,.135);
   if(abs(P.x)+abs(P.y)<.72 && abs(P.x)+abs(P.y)>.63) col=vec3(.96,.79,.45);
   if(edge>0.){
     col=vec3(.035,.051,.065)*(.8+.4*sin(edge*12.));
     if(edge<.25 || abs(edge-.64)<.045)
       col=vec3(.95,.69,.36)*(.55+.32*cos(edge*29.)+.18*sin(P.x+P.y)+grain*.07);
   }
 }else{
   vec3 base=vec3(1.,.948,.795);
   if(L.z<-.135)base=vec3(.018,.245,.219);
   if(abs(L.z+.14)<.012)base=vec3(.9,.67,.32);
   vec2 uv=(vec2(mod(id.x,4.),floor(id.x/4.))+.5+L.xy*vec2(1.,-.727))*.25;
   vec4 m=texture(marks,uv);
   float h=m.a;
   vec3 grad=dFdx(h)*normalize(dFdx(P))+dFdy(h)*normalize(dFdy(P));
   if(L.z>.31){
     n=normalize(n+grad*2.7);
     base=mix(base,m.rgb*.86,h);
     rough=1.-h*.68;
   }
   float ao=.69+.31*smoothstep(0.,.36,P.z);
   col=base*(vec3(.36,.41,.46)+vec3(.69,.59,.45)*max(dot(n,key),0.))*ao;
   vec3 R=reflect(-V,n);
   col+=vec3(.33,.86,1.)*(.47*pow(max(dot(n,rim),0.),5.)+.52*pow(abs(1.-abs(dot(n,V))),4.));
   col+=vec3(1,.91,.74)*pow(max(dot(R,key),0.),48.)*.32*rough;
   col+=vec3(.99,.59,.13)*(id.y*(.15+pow(abs(1.-abs(dot(n,V))),2.))+exp(-25.*pow(abs(P.x-sweep),2.))*.38);
 }
 frag=vec4(col,1.);
}
""")
prog['shadow']=1
buf=ctx.buffer(reserve=192*32)
vao=ctx.vertex_array(prog,[(ctx.buffer(np.array(verts,'f4')),'3f 3f','pos','normal'),(buf,'3f 3f 2f /i','offset','rot','info')])
sh=ctx.texture((1024,1024),1)
sh.use(1)
def ease(x):
    x=min(1,max(x,0))
    return x*x*(3-2*x)
def unit(x): return x/np.linalg.norm(x)
def render(i):
    # Two independent demonstrations, joined on a matching close-up.
    sandbox=i>=75
    t=i-75 if sandbox else i
    wide=ease((t-9)/22) if not sandbox else 1-ease((t-78)/19)


    aim=np.array([6.77,-8.94,.62])*(1-wide)+np.array([0,-2.22,0])*wide
    ang=.75+wide*.046
    yaw=-.42*(1-wide)
    forward=np.array([sin(yaw)*cos(ang),cos(yaw)*cos(ang),-sin(ang)])
    right=np.array([cos(yaw),-sin(yaw),0])
    up=np.cross(right,forward)
    eye=aim-forward*(7.6+29.9*wide)
    view=np.eye(4)
    view[:3,:3]=[right,up,-forward]
    view[:3,3]=-view[:3,:3]@eye
    f=2.14+.38*wide
    proj=np.array([[f,0,0,0],[0,f*W/H,0,0],[0,0,-1.002,-.2],[0,0,-1,0]])
    prog['camera'].write((proj@view).T.astype('f4').tobytes())
    prog['eye']=tuple(eye)
    prog['sweep']=-10+1.12*t if not sandbox and t<20 else 40
    items=[[0,0,0,0,0,0,-1,0]]
    mask=Image.new('L',(1024,1024),255)
    pen=ImageDraw.Draw(mask)
    def tile(x,y,v,z=.32,rx=0,ry=0,rz=0,lit=0):
        items.append([x,y,z,rx,ry,rz,faces.index(v),lit])
        a,b=(.52,.68) if abs(sin(rz))<.7 else (.68,.52)
        if abs(sin(rx))>.8: b=.36
        x,y=x+z*.24,y+z*.17
        pen.rounded_rectangle(tuple(512+32*u for u in (x-a,y-b,x+a,y+b)),5,int(min(245,20+100*(z-.32))))
    # Four single ranks of sixteen. The walls lose one tile per draw.
    hand='12334555666中中中發發' if sandbox and t<92 else '12323445666中中中發發'
    for k,v in enumerate(hand):
        along=(k-7.5)*1.015
        tile(along,-9.15,v,.733,.62)
        tile(along,9.15,'1',.75,-2.05)
        for side in (-1,1):
            tile(side*9.15,along,'1',.75,1.99,0,side*pi/2)
    # 144 tiles less 64 in hands, four discards and one draw.
    remaining=75-(sum(t>=s for s in [23,39,55]) if sandbox else 0)
    for k in range(remaining):
        side=k%4
        a=side*pi/2
        x=(k//8-4.5)*1.013
        tile(x*cos(a)+6.48*sin(a),x*sin(a)-6.48*cos(a),'1',.32+.645*((k//4)%2),pi,0,a)
    for j,v in enumerate('西東南西' if sandbox else '南西東南'):
        a=j*pi/2
        tile(2.27*sin(a)-.54*cos(a),-2.27*cos(a)-.54*sin(a),v,rz=a)
    for j,v in enumerate('南東西北' if sandbox else '北'):
        a=j*pi/2
        start=10+16*j if sandbox else 23
        p=max(0,min(1,(t-start)/12))
        if j and t<start-3: continue
        u=1-(1-p)**2
        x=(8.77 if not j else 0)*(1-u)+.54*u
        y=(-9.15 if not j else -8.0)*(1-u)-2.27*u
        lift=ease((t-start+6)/5)
        bounce=.22*max(0,sin((t-start-12)*pi/4)) if 12<t-start<16 else 0
        z=.32+(.413+lift*.47)*(1-u)+2.65*sin(p*pi)+bounce
        tile(x*cos(a)-y*sin(a),x*sin(a)+y*cos(a),v,z,.62*(1-u),-.28*sin(p*pi),a+.11*sin(p*pi),lift*(1-u))
    if sandbox and t>=90:
        tile(8.77+.78*(1-ease((t-90)/8)),-9.15,'北',.733+2.5*(1-ease((t-90)/8)),.62)
    sh.write(mask.filter(ImageFilter.GaussianBlur(5)).tobytes())
    buf.write(np.array(items,'f4').tobytes())
    fb.clear()
    vao.render(instances=len(items))
    im=Image.frombytes('RGB',fb.size,fb.read(components=3)).transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    return im.resize((W,H),Image.Resampling.LANCZOS)

# Optical falloff, selective focus and a restrained title safe area.
Y,X=np.mgrid[0:H,0:W]
noise=np.random.default_rng(7).normal(0,.78,(H,W,1)).astype('int16')
shade=np.clip(.29*((X-W*.5)/(W*.5))**2+.20*((Y-H*.5)/(H*.5))**2,0,1)
fade=np.maximum.reduce([shade,np.clip((Y-387)/64,0,1),np.clip((72-Y)/80,0,1)*.68*np.clip((220-X)/65,0,1)])
fade=Image.fromarray(np.uint8(fade*255))
focus=Image.fromarray(np.uint8(255*np.clip((175-Y+X*.17-88)/145,0,1)))
def frame(i):
    if 50<=i<75:
        # Move a narrow brass glint across both matched camera views.
        # Composite the 3D passes before adding any lettering.
        u=ease((i-50)/24)
        delta=X+.32*(Y-H/2)-(-110+(W+220)*u)
        mask=Image.fromarray(np.uint8(255*np.clip(.5-delta/22,0,1)))
        im=Image.composite(incoming,outgoing,mask)
        shine=.31*np.exp(-(delta/20)**2)+.57*np.exp(-(delta/2.2)**2)
        im=Image.composite(Image.new('RGB',im.size,'#ffd795'),im,Image.fromarray(np.uint8(255*shine)))
    else:
        im=render(i)
    t=i if i<75 else i-75
    blur=(1-ease((t-5)/19)) if i<75 else 0
    if i>=75: blur=ease((t-78)/14)
    if blur>.04:
        im=Image.composite(im.filter(ImageFilter.GaussianBlur(5*blur)),im,focus)
    im=Image.composite(Image.new('RGB',im.size,'#020b12'),im,fade)
    overlay=Image.new('RGBA',fb.size)
    draw=ImageDraw.Draw(overlay)
    def title(x,y,s,size,color='#fff3d8',anchor='lm'):
        draw.text((2*x,2*y),s,font=ImageFont.truetype('msjhbd.ttc',size*2),fill=color,anchor=anchor)
    gold='#f1c780'
    # Text fades to zero before any new caption enters.
    def caption(start,end,name,action):
        opacity=min(1,(i-start+1)/3,(end-i)/3)
        if opacity<=0: return
        color=tuple(int(v) for v in (255,243,216,255*opacity))
        warm=(246,199,123,int(255*opacity))
        title(38,477,name,32,color)
        title(842,477,action,30,warm,'rm')
    caption(-4,14,'神來也麻將','辨識手牌')
    caption(14,25,'神來也麻將','選定北風')
    caption(25,50,'神來也麻將','自動出牌')
    caption(50,75,'明星三缺一','規劃中・尚未支援自動打牌')
    caption(75,153,'本機練習沙盒','四家 AI 自動對局')
    caption(165,179,'神來也麻將','辨識手牌')
    title(22,21,'OPEN MAHJONG',16,gold)
    title(22,43,'A G E N T',14,'#fff3d8')
    draw.line((172,90,300,90),'#d9a768',3)
    if 75<=i<153:
        active=(t-7)//16
        for j,(x,y) in enumerate([(61,317),(819,317),(796,153),(84,153)]):
            on=active==j
            c=gold if on else '#83b6ae'
            for r in [43,38]:
                draw.ellipse(((x-r)*2,(y-r)*2,(x+r)*2,(y+r)*2),'#0b2329',c,3)
            if on:
                r=47
                draw.arc(((x-r)*2,(y-r)*2,(x+r)*2,(y+r)*2),-90,-90+360*((t-7)%16+1)/16,gold,8)
            title(x,y-12,'AI',24,c,'mm')
            title(x,y+14,['代打','下家','對家','上家'][j],20,'#fff7d8','mm')
    im=Image.fromarray((np.asarray(im)+noise).clip(0,255).astype('uint8'))
    return Image.alpha_composite(im.convert('RGBA'),overlay.resize(im.size,Image.Resampling.LANCZOS)).convert('RGB')

if "preview" in sys.argv:
    for i in [0,38,104]: frame(i).save(out/f"draft{i}.png")
    sys.exit()
if __name__=='__main__':
    outgoing,incoming=render(49),render(75)
    frames=[]
    for i in range(175):
        frames.append(frames[-1] if 40<=i<47 else frame(i))
    sample=Image.new('RGB',(W*3,H*3))
    for j,n in enumerate([0,12,18,22,27,34,65,84,115]):
        sample.paste(frames[n],(j%3*W,j//3*H))
    palette=sample.quantize(208)
    images=[f.resize((792,468),Image.Resampling.LANCZOS).quantize(palette=palette,dither=Image.Dither.NONE) for f in frames]
    images[0].save(target,save_all=True,append_images=images[1:],loop=0,duration=60,optimize=False)
    gif=Image.open(target)
    seq=[]
    ms=0
    for k in range(gif.n_frames):
        gif.seek(k)
        ms+=gif.info['duration']
        seq.extend([gif.convert('RGB')]*(gif.info['duration']//60))
    print(target.stat().st_size,gif.n_frames,ms,gif.info['loop'])
    for n in [0,21,28,36,62,104,135]:
        seq[n].save(out/f'hero{n}.png')
    def sheet(name,indices,cols,w):
        h=round(w*H/W)
        page=Image.new('RGB',(cols*w,((len(indices)+cols-1)//cols)*(h+20)),'#091319')
        for j,n in enumerate(indices):
            x,y=j%cols*w,j//cols*(h+20)
            page.paste(seq[n].resize((w,h),Image.Resampling.LANCZOS),(x,y))
            ImageDraw.Draw(page).text((x+5,y+h),str(n),fill='white')
        page.save(out/(name+'.png'))
    for left,right in [(24,212),(590,775)]:
        crops=[f.crop((left,410,right,456)).tobytes() for f in seq[-6:]+seq[:6]]
        print('Subtitle variants across seam:',len(set(crops)))
        assert len(set(crops))==1
    sheet('transition',range(48,78,2),3,360)
    sheet('cuts',[*range(47,53),*range(72,78),*range(150,156),*range(162,168)],3,330)
    sheet('timeline',range(0,175,6),4,320)
    sheet('landing',range(29,41),3,380)
    sheet('loop',list(range(169,175))+list(range(6)),3,350)
    sheet('mobile',[0,22,38,62,104,135],2,360)
