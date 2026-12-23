// The places the homepage scrolls through. Each has a camera looking straight down -z (wide and tall), things that stay
// put (layer 0), things that move (layers 1..n, each a flat card at depth z on the page), and a door: where the next place shows.
const objects = require('../objects.js');
const suits = { S: 'M0-50C18-22 58 2 50 32C42 54 16 50 7 32C8 46 14 56 24 62H-24C-14 56-8 46-7 32C-16 50-42 54-50 32C-58 2-18-22 0-50Z', H: 'M0 56C-20 26-56 6-52-24C-48-52-12-54 0-24C12-54 48-52 52-24C56 6 20 26 0 56Z' };
const wood = `
vec3 planks(vec2 p,vec3 a,vec3 b,float w){ float i=floor(p.y/w); p.x+=h21(vec2(i,1.))*3.; float L=w*9.,j=floor(p.x/L),t=h21(vec2(i,j)); float g=vn(vec2(p.x*2.+t*30.,p.y*8./w))*.5+vn(vec2(p.x*9.,p.y*34./w+t*9.))*.5; vec2 f=abs(vec2(fract(p.x/L)*L,fract(p.y/w)*w)); return mix(a,b,g)*(.7+.5*t)*(.35+.65*smoothstep(0.,w*.05,min(f.x,min(f.y,w-f.y)))); }`;
module.exports = {
  castle: { suits: null, lens: .035, exposure: .72,
    wide: { cam: [0, 1.7, 8.2], win: [0, .108, .42] }, tall: { cam: [0, 1.7, 9.4], win: [0, .10, .50] },
    door: { shape: 'arch', at: [0, 1.05, .32], half: [.95, 1.05] },
    layers: [{ z: 2.4 }, { z: 3.3 }, { z: 1.7 }, { z: 4.6 }],
    glsl: `
#define EPS .002
#define FAR 60.
#define NL 4
vec4 LP(int i){ return i==0?vec4(-14.,15.,9.,1.6):i==1?vec4(-1.38,1.72,.75,.07):i==2?vec4(1.38,1.72,.75,.07):vec4(0.,1.2,-.6,.4); }
vec3 LC(int i){ return i==0?vec3(.42,.62,1.)*560.:i==3?vec3(.7,1.,.6)*7.:vec3(1.,.48,.15)*9.; }
float ground(vec2 p){ return .10*sin(p.x*.5+1.)*sin(p.y*.4)*smoothstep(1.2,3.,abs(p.x))+smoothstep(4.,16.,-p.y+abs(p.x)*.35)*(1.6+.9*sin(p.x*.35+p.y*.2)); }
float path(vec3 p){ return abs(p.x+.35*sin(p.z*.55-.1)*smoothstep(.4,2.5,p.z))-.72-.05*p.z; }
float arch(vec2 p,float w,float s){ return p.y>s?length(p-vec2(0.,s))-w:max(abs(p.x)-w,-p.y-1.); }
float cren(float a,float w){ return abs(fract(a/w)-.5)*w-w*.27; }
vec2 zombie(vec3 p,vec3 c,float a,float s,float leg){ p-=c; p.xz=R(a)*p.xz; p/=s; if(length(p-vec3(0,.6,-.1))>1.1) return vec2((length(p-vec3(0,.6,-.1))-.95)*s,20.); vec3 h=p; h.xy=R(.10)*h.xy;
  float t=cone(h,vec3(0,.52,0),vec3(0,.86,-.03),.165,.145); vec2 d=vec2(t,20.); d=U(d,vec2(smin(length((h-vec3(.02,1.17,-.07))*vec3(1.,.92,1.))-.185,cap(h,vec3(0,.95,-.03),vec3(0,1.05,-.05),.07),.05),21.));
  d=U(d,vec2(min(cap(h,vec3(-.19,.86,-.04),vec3(-.17,.84,-.56),.062),cap(h,vec3(.19,.86,-.04),vec3(.18,.74,-.52),.062)),21.)); d=U(d,vec2(min(cap(h,vec3(-.20,.87,-.02),vec3(-.185,.85,-.24),.080),cap(h,vec3(.20,.87,-.02),vec3(.19,.80,-.24),.080)),20.));
  d=U(d,vec2(min(cap(p,vec3(-.09,.45,0),vec3(-.10,.09,-leg),.078),cap(p,vec3(.09,.45,0),vec3(.10,.09,leg),.078)),22.)); d=U(d,vec2(min(bx(p-vec3(-.10,.045,-leg-.04),vec3(.07,.045,.12),.035),bx(p-vec3(.10,.045,leg-.04),vec3(.07,.045,.12),.035)),23.));
  float hr=length((h-vec3(.02,1.175,-.065))*vec3(1.,.92,1.))-.198-.022*vn3(h*26.); hr=max(hr,(1.215-h.y+.5*(h.z+.07)*-1.)*.8); d=U(d,vec2(hr*.8,24.)); return vec2(d.x*s,d.y); }
vec2 tower(vec3 p,float h,float r){ float a=atan(p.z,p.x)*r; vec3 q=p-vec3(0,h*.5,0); float d=cyl(q,r,h*.5,.02); float c=cyl(p-vec3(0,h+.02,0),r+.10,.16,.02); vec2 o=vec2(min(d,c),10.);
  float w=max(b2(vec2(abs(a-1.57*r),p.y-h*.70),vec2(.10,.17),.10),-p.z); o.x=max(o.x,-max(w,r-.12-length(p.xz))); if(w<.02&&p.z>0.) o=U(o,vec2(cyl(q,r-.13,h*.45,.01),14.)); o=U(o,vec2(roof(p-vec3(0,h+.17,0),r+.24,1.55)*.9,11.)); return o; }
float flag(vec3 p){ p.z-=.05*sin(p.x*9.); return max(abs(p.z)-.012,max(max(-p.x,p.x-.62),abs(p.y)-.21*(1.-p.x/.72)))*.7; }
float pine(vec3 p,float s){ p/=s; float f0=cap(p,vec3(0,.6,0),vec3(0,2.4,0),1.0); if(f0>.3) return f0*s; float d=9.; for(int i=0;i<4;i++){ float f=float(i); vec3 q=p-vec3(0,.45+f*.52,0); float a=atan(q.z,q.x); d=min(d,roof(q,.80-f*.16+.05*sin(a*9.+f*2.),.95)-.04*vn3(q*9.)); } return min(d*.7,cyl(p-vec3(0,.2,0),.10,.4,.02))*s; }
vec2 map(vec3 p){ vec2 d=vec2(99,0);
 if(on(0)){ float g=p.y-ground(p.xz); if(g<.3) g-=.035*vn(p.xz*22.)*smoothstep(-.05,.12,path(p))+.02*vn(p.xz*5.); d=U(d,vec2(g*.75,1.)); if(path(p)<.3&&p.z>.1){ vec2 k=p.xz*vec2(2.6,2.1); k.x+=.5*mod(floor(k.y),2.); vec2 c=floor(k); vec3 s=vec3((fract(k)-.5)/vec2(2.6,2.1),p.y-ground(p.xz)); s.xy+=.05*(vec2(h21(c),h21(c+4.))-.5); if(path(vec3((c.x+.5-.5*mod(c.y,2.))/2.6,0.,(c.y+.5)/2.1))<-.1) d=U(d,vec2(bx(s,vec3(.145,.185,.035),.035)*.9,2.)); }
  // the castle: the toy from the shelf, grown up
  float far=bx(p-vec3(0,3.5,-1.),vec3(3.6,3.7,2.),0.); if(far>.4) d=U(d,vec2(far,10.)); else {
  float wall=bx(p-vec3(0,1.35,0),vec3(1.95,1.35,.30),.02); wall=min(wall,max(bx(p-vec3(0,2.86,0),vec3(1.95,.20,.30),.02),cren(p.x+.1,.56))); float ar=arch(p.xy,.95,1.15); wall=max(wall,-ar); d=U(d,vec2(wall,10.));
  float a=atan(p.x,p.y-1.15); float jo=p.y>1.15?abs(fract(a/.314)-.5)*.314*.95-.012:abs(fract(p.y/.31+.29)-.5)*.31-.012; float vs=max(max(ext(ar-.24,p.z-.31,.09,.015),-ar),-p.y); d=U(d,vec2(max(vs,-min(max(-jo,vs+.02),1.)*0.),jo<.004?13.:12.));
  vec3 m=vec3(abs(p.x),p.yz); d=U(d,tower(m-vec3(2.55,0,.05),3.15,.72)); d=U(d,tower(p-vec3(0,0,-2.1),4.35,.85)); d=U(d,vec2(bx(p-vec3(0,1.6,-2.2),vec3(2.4,1.7,.6),.02),10.));
  d=U(d,vec2(cap(p,vec3(0,5.9,-2.1),vec3(0,7.0,-2.1),.025),15.)); d=U(d,vec2(flag(p-vec3(.03,6.72,-2.1)),16.));
  // torches by the gate
  d=U(d,vec2(cap(m,vec3(1.38,1.28,.36),vec3(1.38,1.56,.52),.035),15.)); vec3 f=m-vec3(1.38,1.70,.53); d=U(d,vec2((length(f*vec3(1.5,.85,1.5))-.10-.02*sin(f.y*30.))*.55,17.)); }
  d=U(d,vec2(min(pine(p-vec3(-5.4,.0,-1.5),1.5),min(pine(p-vec3(5.6,0,-2.2),1.7),min(pine(p-vec3(-7.3,.2,-4.),2.),pine(p-vec3(7.6,.3,-4.6),1.9)))),18.)); }
 if(on(1)) d=U(d,uTall==1?zombie(p,vec3(-1.15,.02,2.4),-.35,1.,.16):zombie(p,vec3(-2.35,.02,2.4),-.7,1.,.16));
 if(on(2)) d=U(d,uTall==1?zombie(p,vec3(.80,.02,3.3),.25,1.05,-.17):zombie(p,vec3(1.65,.02,3.3),.4,1.05,-.17));
 if(on(3)) d=U(d,uTall==1?zombie(p,vec3(1.5,.02,1.7),.5,.95,.12):zombie(p,vec3(3.1,.02,1.7),.9,.95,.12));
 if(on(4)) d=U(d,vec2(uTall==1?min(pine(p-vec3(-2.0,-.5,4.6),.95),pine(p-vec3(2.05,-.5,4.6),.85)):min(pine(p-vec3(-2.72,-.5,4.6),1.05),pine(p-vec3(2.78,-.5,4.6),.95)),18.));
 return d; }
vec3 env(vec3 d){ return mix(vec3(.10,.10,.17),vec3(.018,.034,.085),smoothstep(-.05,.6,d.y))*1.2+vec3(.55,.22,.13)*.35*exp(-abs(d.y)*7.); }
vec3 bg(vec3 d){ vec3 c=mix(vec3(.24,.15,.20),vec3(.022,.045,.115),smoothstep(.0,.42,d.y)); vec2 q=d.xy/-d.z; float cl=fbm(q*vec2(3.,9.)+2.); c=mix(c,vec3(.17,.13,.21),smoothstep(.5,.8,cl)*smoothstep(.45,.1,q.y)*.6); vec2 g=q*46.,i=floor(g); float s=h21(i); c+=vec3(.9,.95,1.)*1.3*smoothstep(.10,.02,length(fract(g)-.5-.3*(vec2(h21(i+3.),h21(i+8.))-.5)))*step(.90,s)*smoothstep(.12,.35,q.y); return c; }
Mat mat(vec3 p,vec3 n,float id){ int i=int(id+.01);
 if(i==1){ float k=smoothstep(-.12,.12,path(p)+.25*(vn(p.xz*4.)-.5)); vec3 gr=mix(vec3(.045,.105,.035),vec3(.13,.21,.055),vn(p.xz*18.)*.6+fbm(p.xz*1.3)*.5); return Mat(mix(vec3(.17,.115,.07)*(.7+.6*fbm(p.xz*6.)),gr,k),.9,0.,.05,Z); }
 if(i==2) return Mat(vec3(.36,.33,.31)*(.6+.6*fbm(p.xz*5.)),.7,0.,.3,Z);
 if(i==10){ vec2 q=abs(n.z)>.55||abs(p.x)<1.9?p.xy:vec2(atan(p.z,abs(p.x)-2.55)*.72,p.y); float row=floor(q.y/.24); vec2 k=vec2(q.x/.46+.5*mod(row,2.),q.y/.24); vec2 c=floor(k),f=abs(fract(k)-.5); float mo=smoothstep(.43,.49,max(f.x+.03,f.y)); vec3 s=mix(vec3(.52,.38,.23),vec3(.66,.50,.32),h21(c+7.))*(.78+.4*fbm(q*7.)); return Mat(mix(s,s*.45,mo),.8,0.,.2,Z); }
 if(i==11){ float r=length(p.xz-vec2(p.z<-1.?0.:sign(p.x)*2.55,p.z<-1.?-2.1:.05)); float s=smoothstep(.0,.16,fract(p.y/.17)); return Mat(vec3(.52,.055,.035)*(.45+.55*s)*(.8+.4*vn3(p*8.)),.45,0.,.7,Z); }
 if(i==12||i==13) return Mat(vec3(.50,.45,.40)*(i==13?.35:1.)*(.75+.45*fbm(p.xy*6.)),.7,0.,.3,Z);
 if(i==14) return Mat(vec3(.1),.9,0.,0.,vec3(1.,.55,.18)*2.4); if(i==15) return Mat(vec3(.16,.09,.05),.6,0.,.3,Z); if(i==16) return Mat(vec3(.04,.13,.42),.7,0.,.2,Z); if(i==17) return Mat(vec3(1,.6,.2),.9,0.,0.,mix(vec3(1.,.75,.28)*6.,vec3(1.,.30,.06)*3.,smoothstep(1.66,1.84,p.y)));
 if(i==18) return Mat(mix(vec3(.018,.062,.042),vec3(.045,.12,.06),vn3(p*8.)),.8,0.,.15,Z);
 if(i==20) return Mat(mix(vec3(.21,.13,.26),vec3(.12,.075,.15),smoothstep(.4,.7,vn3(p*9.))),.9,0.,.05,Z); if(i==21) return Mat(mix(vec3(.25,.47,.17),vec3(.17,.36,.14),vn3(p*11.)),.55,0.,.4,Z); if(i==22) return Mat(vec3(.10,.12,.17),.9,0.,.05,Z); if(i==23) return Mat(vec3(.05,.035,.03),.5,0.,.5,Z); if(i==24) return Mat(vec3(.045,.05,.035),.8,0.,.2,Z);
 return Mat(vec3(.5),.8,0.,0.,Z); }` },

  stadium: { lens: .012, exposure: .74,
    wide: { cam: [0, 1.25, 10], win: [0, .155, .415] }, tall: { cam: [0, 1.35, 12.5], win: [0, .14, .52] },
    door: { shape: 'rect', at: [0, 5.55, -9], half: [4.3, 2.45] },
    layers: [{ z: -2.6 }, { z: 4.9 }],
    glsl: `
#define EPS .0025
#define FAR 90.
#define NL 4
vec4 LP(int i){ return i<2?vec4(i==0?-11.:11.,11.2,-7.5,.9):i==2?vec4(-9.,13.,15.,1.):vec4(10.,13.,15.,1.); }
vec3 LC(int i){ return vec3(.92,.97,1.)*(i<2?620.:520.); }
float lampX(){ return uTall==1?6.6:11.; }
const float RR=1.0742,DD=.5542;
float ves(vec2 p){ p=abs(p); float b=sqrt(RR*RR-DD*DD); return ((p.y-b)*DD>p.x*b)?length(p-vec2(0.,b)):length(p-vec2(-DD,0.))-RR; }
vec3 bl(vec3 p){ p-=uTall==1?vec3(.80,.37,4.9):vec3(1.72,.37,4.9); p/=.46; p.xy=R(-.5)*p.xy; p.yz=R(-.25)*p.yz; return p; }
float rad(float x){ return sqrt(RR*RR-x*x)-DD; }
vec2 football(vec3 p){ vec3 q=bl(p); float r=length(q.yz); float d=ves(vec2(r,q.x)); if(d>.12) return vec2((d*.9-.03)*.46,30.); float a=atan(q.y,q.z); vec2 uv=vec2(q.x*26.,a*13.); vec2 f=fract(uv)-.5; float peb=smoothstep(.5,.1,length(f)); float sm=min(abs(abs(a)-PI*.5),abs(a))*r,seam=smoothstep(.02,0.,sm); d-=.006*peb*(1.-seam); d+=.012*seam; vec2 o=vec2(d*.75,30.);
 float rr=rad(q.x)+.004,lc=9.; for(int i=0;i<8;i++){ float x=(float(i)-3.5)*.078; vec3 k=q-vec3(x,0,rad(x)+.014-q.y*q.y*1.1); k.z*=1.3; lc=min(lc,bx(k,vec3(.019,.088,.012),.011)); } lc=min(lc,bx(vec3(q.x,q.y,q.z-rr-.004),vec3(.31,.013,.012),.01)); o=U(o,vec2(lc*.75,31.)); return vec2(o.x*.46,o.y); }
// seats climb in rows; a spectator is a head and a coat
vec2 stand(vec3 p,vec2 q,float along){ // q.x: how far back, q.y: up
 float st=.62,ri=.40; float i=clamp(floor(q.x/st),0.,17.); vec2 d=vec2(9,40); for(int k=-1;k<=1;k++){ float j=clamp(i+float(k),0.,17.); d.x=min(d.x,b2(q-vec2(j*st+6.31,(j+1.)*ri-4.),vec2(6.31,4.),.0)); }
 if(q.x>-.4&&q.x<11.5){ for(int k=0;k<=1;k++){ float j=clamp(i+float(k),0.,17.); float c=floor(along/.44); if(h21(vec2(c,j+along*0.))>.12&&mod(c,26.)>1.5){ vec3 r=vec3(along-(c+.5)*.44+.10*(h21(vec2(c,j+5.))-.5),q.y-(j+1.)*ri-.10*h21(vec2(c,j+9.)),q.x-(j+.45)*st); float pe=min(length((r-vec3(0,.17,0))*vec3(1.,.75,1.2))-.155,length(r-vec3(0,.40,0))-.092); d=U(d,vec2(pe*.8,length(r-vec3(0,.40,0))<.10?42.:41.)); } } } return d; }
vec2 map(vec3 p){ vec2 d=vec2(99,0);
 if(on(0)){ float g=p.y; if(g<.2) g-=.018*vn(p.xz*vec2(60.,26.))*smoothstep(-16.,6.,p.z); d=U(d,vec2(g*.8,1.));
  float w=uTall==1?8.2:9.2; d=U(d,stand(p,vec2(-p.z-10.,p.y-1.1),p.x)); vec3 m=vec3(abs(p.x),p.yz); vec2 s=stand(m,vec2(m.x-w,p.y-1.1),p.z+50.); d=U(d,vec2(s.x,s.y)); d=U(d,vec2(min(bx(p-vec3(0,.55,-10.),vec3(30.,.65,.10),.02),bx(m-vec3(w,.55,0),vec3(.10,.65,30.),.02)),43.));
  d=U(d,vec2(bx(p-vec3(0,5.55,-9.4),vec3(4.62,2.77,.36),.06),44.)); if(abs(p.x)<4.3&&abs(p.y-5.55)<2.45) d=U(d,vec2(bx(p-vec3(0,5.55,-9.06),vec3(4.3,2.45,.04),.0),45.)); d=U(d,vec2(bx(p-vec3(0,8.62,-9.35),vec3(2.6,.32,.2),.04),46.)); d=U(d,vec2(min(cap(m,vec3(3.2,0,-9.7),vec3(3.2,4.,-9.7),.16),9.),44.));
  vec3 l=m-vec3(lampX(),0,-9.6); d=U(d,vec2(cap(l,vec3(0),vec3(0,10.4,0),.13),44.)); l.y-=11.1; d=U(d,vec2(bx(l,vec3(1.35,.85,.10),.04),44.)); vec2 c=vec2(.52); vec2 k=clamp(floor(l.xy/c+.5),vec2(-2.,-1.),vec2(2.,1.)); d=U(d,vec2(length((l-vec3(k*c,.14))*vec3(1,1,1.6))-.19,47.)); }
 if(on(1)){ vec3 m=vec3(abs(p.x),p.yz)-vec3(0,0,-2.6); d=U(d,vec2(min(min(cap(m,vec3(0,2.35,0),vec3(3.15,2.35,0),.085),cap(m,vec3(3.15,2.35,0),vec3(3.15,uTall==1?9.:7.9,0),.07)),cap(m,vec3(0,.0,-.0),vec3(0,2.35,0),.12)),50.)); d=U(d,vec2(cyl(m-vec3(0,.85,0),.24,.85,.06),51.)); }
 if(on(2)){ d=U(d,football(p)); vec3 t=p-(uTall==1?vec3(.78,.0,4.9):vec3(1.70,.0,4.9)); d=U(d,vec2(cyl(t-vec3(0,.05,0),.13-.5*t.y,.05,.01)*.8,52.)); }
 return d; }
vec3 env(vec3 d){ return vec3(.020,.032,.065)*(1.+d.y)+vec3(.05,.06,.07); }
vec3 bg(vec3 d){ vec2 q=d.xy/-d.z; vec3 c=mix(vec3(.045,.065,.14),vec3(.008,.014,.045),smoothstep(.15,.7,q.y)); return c+vec3(.10,.13,.17)*fbm(q*4.)*smoothstep(.6,.1,q.y); }
Mat mat(vec3 p,vec3 n,float id){ int i=int(id+.01);
 if(i==1){ float s=step(.5,fract(p.z/4.8)); vec3 c=mix(vec3(.050,.165,.040),vec3(.085,.235,.055),s)*(.65+.6*vn(p.xz*vec2(50.,20.))); float ln=0.; float z=p.z+3.4; ln=max(ln,smoothstep(.10,.06,abs(fract(z/2.4+.5)-.5)*2.4)*step(-.2,z)); float x=abs(p.x); ln=max(ln,smoothstep(.07,.04,abs(abs(x-1.9)))*smoothstep(.07,.04,abs(fract(z/.48+.5)-.5)*.48)*step(0.,z)*.9); float w=uTall==1?6.4:7.3; ln*=step(x,w); ln=max(ln,smoothstep(.16,.12,abs(x-w))); if(z<0.&&z>-3.6&&x<w){ c=vec3(.42,.12,.045)*(.7+.5*vn(p.xz*30.)); float dg=smoothstep(.06,.03,abs(fract((p.x+p.z)*.5)-.5)*2.); c=mix(c,vec3(.75),dg*.55); } ln*=.72+.35*vn(p.xz*24.); return Mat(mix(c,vec3(.78,.80,.76),min(ln,1.)),.85,0.,.12,Z); }
 if(i==30){ vec3 q=bl(p); float w=fbm(q.xy*4.); vec3 c=vec3(.36,.115,.045)*(.7+.6*w); c=mix(c,vec3(.80,.78,.72),smoothstep(.015,.0,abs(abs(q.x)-.60)-.035)); return Mat(c,.36+.2*w,0.,1.1,Z); } if(i==31) return Mat(vec3(.84,.81,.74),.7,0.,.25,Z);
 if(i==40) return Mat(vec3(.12,.13,.15),.8,0.,.2,Z);
 if(i==41||i==42){ vec2 c=floor(p.xz*2.3+p.y); float h=h21(c+31.); if(i==42) return Mat(mix(vec3(.55,.36,.25),vec3(.16,.09,.06),step(.55,h)),.8,0.,.1,Z); vec3 k=h<.38?vec3(.46,.12,.045):h<.62?vec3(.62,.58,.50):h<.78?vec3(.07,.13,.26):h<.90?vec3(.11,.11,.12):vec3(.50,.35,.08); return Mat(k*.8,.9,0.,.05,Z); }
 if(i==43){ float t=step(.80,p.y); return Mat(mix(vec3(.05,.09,.18),vec3(.55),t),.5,0.,.5,Z); } if(i==44) return Mat(vec3(.06,.065,.075),.5,0.,.5,Z); if(i==45) return Mat(vec3(.02),.4,0.,.4,vec3(.10,.22,.13)*1.3);
 if(i==46){ vec4 t=tx(vec2(p.x/5.2+.5,(p.y-8.62)/.64*.125+.9375)); return Mat(vec3(.03),.5,0.,.4,p.z>-9.2?t.rgb*vec3(1.,.50,.08)*2.2:Z); } if(i==47) return Mat(vec3(1),.5,0.,0.,vec3(.93,.98,1.)*8.);
 if(i==50) return Mat(vec3(.80,.52,.03),.35,0.,.9,Z); if(i==51) return Mat(vec3(.06,.10,.22),.7,0.,.3,Z); if(i==52) return Mat(vec3(.60,.10,.04),.5,0.,.5,Z);
 return Mat(vec3(.5),.8,0.,0.,Z); }`,
    paint: (tex) => { const q = tex.getContext('2d'); q.fillStyle = '#000'; q.fillRect(0, 0, 2048, 2048); q.fillStyle = '#fff'; q.font = '800 150px "Plus Jakarta Sans"'; q.letterSpacing = '26px'; q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillText('HOME OF THE HUSKY', 1036, 134); } },

  casino: { lens: .022, exposure: .82, suits,
    wide: { cam: [0, 1.32, 5.4], win: [0, -.045, .285] }, tall: { cam: [0, 1.38, 6.4], win: [0, -.045, .40] },
    door: { shape: 'rect', at: [0, 1.05, 0], half: [.62, .90], round: .05 },
    layers: [{ z: -.35 }, { z: -.35 }, { z: 1.6 }],
    glsl: `
#define EPS .0011
#define FAR 40.
#define NL 3
vec4 LP(int i){ return i==0?vec4(-1.6,4.6,2.4,.45):i==1?vec4(2.6,4.4,1.4,.4):vec4(0.,4.2,-2.6,.3); }
vec3 LC(int i){ return i==0?vec3(1.,.78,.5)*62.:i==1?vec3(1.,.70,.42)*42.:vec3(1.,.55,.3)*22.; }
vec3 ace(vec3 p,float s){ float w=uTall==1?1.02:1.58; p-=vec3(s*w,uTall==1?1.10:.93,-.35); p.xy=R(-s*.17)*p.xy; p.yz=R(-.10)*p.yz; return p; }
const vec2 CD=vec2(.66,.94);
float card(vec3 p,vec2 b){ return ext(b2(p.xy,b,.07),p.z,.010,.004)*.9; }
vec4 stack(int i){ if(uTall==1) return i==0?vec4(-1.28,.95,5.,0.):i==1?vec4(-.92,1.55,3.,1.):i==2?vec4(1.30,.95,7.,2.):i==3?vec4(1.02,1.50,2.,0.):vec4(-1.45,.30,8.,3.); return i==0?vec4(-2.55,.55,8.,0.):i==1?vec4(-1.92,.95,5.,1.):i==2?vec4(2.60,.45,6.,2.):i==3?vec4(2.02,.92,10.,3.):vec4(-2.95,1.15,3.,2.); }
float chips(vec3 p,float n,float s){ if(length(p.xz)>.42) return length(p.xz)-.36; float i=clamp(floor(p.y/.085),0.,n-1.); float d=9.; for(int k=-1;k<=1;k++){ float j=clamp(i+float(k),0.,n-1.); vec3 q=p-vec3(.022*sin(j*2.7+s),j*.085+.0425,.022*cos(j*1.9+s)); d=min(d,cyl(q,.28,.0405,.012)); } return d; }
float die(vec3 q){ float d=max(bx(q,vec3(.17),.022),length(q)-.262); vec3 a=abs(q); vec3 u=q; if(a.y>a.x&&a.y>a.z) u=q.xzy; else if(a.x>a.z) u=q.zyx; float e=min(length(vec3(abs(u.xy)-.078,abs(u.z)-.19)),a.z>a.x&&a.z>a.y?length(vec3(u.xy,abs(u.z)-.19)):9.); return max(d,.040-e); }
vec3 d1(vec3 p){ p-=uTall==1?vec3(.42,.17,1.9):vec3(1.22,.17,1.5); p.xz=R(.5)*p.xz; return p; } vec3 d2(vec3 p){ p-=uTall==1?vec3(.84,.17,2.4):vec3(1.70,.17,1.66); p.xz=R(-.35)*p.xz; return p; }
vec2 map(vec3 p){ vec2 d=vec2(99,0);
 if(on(0)){ float r=length((p.xz-vec2(0,1.6))*vec2(.72,1.)); d=U(d,vec2(max(p.y-.0008*vn(p.xz*160.),r-3.85)*.9,1.)); vec2 k=vec2(r-4.05,p.y-.02); d=U(d,vec2((length(k*vec2(1.,1.1))-.24)*.68,2.)); d=U(d,vec2(length(vec2(r-3.80,p.y-.035))*.7-.022,3.)); d=U(d,vec2(p.y+3.,4.));
  d=U(d,vec2(card(p-vec3(0,1.05,-.012),vec2(.74,1.03)),5.)); for(int i=0;i<5;i++){ vec4 s=stack(i); d=U(d,vec2(chips(p-vec3(s.x,0,s.y),s.z,s.w),10.+s.w)); }
  d=U(d,vec2(bx(p-vec3(0,.05,-.02),vec3(.30,.05,.11),.03),3.)); }
 if(on(1)) d=U(d,vec2(card(ace(p,-1.),CD),6.)); if(on(2)) d=U(d,vec2(card(ace(p,1.),CD),7.));
 if(on(3)) d=U(d,vec2(min(die(d1(p)),die(d2(p))),8.));
 return d; }
vec3 env(vec3 d){ return vec3(.045,.026,.022)+vec3(.55,.33,.18)*smoothstep(.55,1.,d.y); }
vec3 bg(vec3 d){ vec2 q=d.xy/max(-d.z,.05); vec3 c=mix(vec3(.060,.018,.020),vec3(.022,.009,.014),smoothstep(.0,.4,q.y)); if(d.z>-.05) return env(d);
 for(int k=0;k<2;k++){ float s=k==0?.115:.075; vec2 g=q/s+float(k)*vec2(3.3,.4); vec2 i=floor(g); float h=h21(i+float(k)*17.); vec2 f=fract(g)-.5-.35*(vec2(h21(i+2.),h21(i+5.))-.5); float r=.16+.16*h; float w=smoothstep(.02,.10,q.y)*smoothstep(.5,.2,q.y); vec3 t=h<.55?vec3(1.,.55,.18):h<.8?vec3(1.,.22,.12):vec3(.95,.75,.45); c+=t*step(.42,h21(i+9.))*w*(k==0?.30:.22)*(smoothstep(r,r-.05,length(f))*(.65+.5*smoothstep(r-.12,r-.03,length(f)))); } return c; }
Mat mat(vec3 p,vec3 n,float id){ int i=int(id+.01);
 if(i==1){ vec3 c=vec3(.012,.115,.062)*(.75+.5*vn(p.xz*140.))*(.9+.25*fbm(p.xz*3.)); vec2 q=(p.xz-vec2(0,-1.2)); vec2 uv=vec2(p.x/6.+.5,(p.z+.9)/3.); if(uv.x>0.&&uv.x<1.&&uv.y>0.&&uv.y<1.){ vec4 t=tx(vec2(uv.x,.5-uv.y*.5)); c=mix(c,vec3(.70,.50,.20),t.r*.8); } return Mat(c,.95,0.,.04,Z); }
 if(i==2) return Mat(vec3(.13,.045,.030)*(.8+.4*vn3(p*20.)),.36,0.,1.,Z); if(i==3) return Mat(vec3(.95,.68,.32),.22,1.,1.,Z); if(i==4) return Mat(vec3(.05,.012,.014),.9,0.,.1,Z);
 if(i==5){ vec2 q=abs(p.xy-vec2(0,1.05)); float e=b2(p.xy-vec2(0,1.05),vec2(.645,.925),.055); return Mat(e>0.&&e<.018?vec3(.55,.36,.12):e<0.?vec3(.2,.16,.2):vec3(.88,.86,.80),.25,0.,1.,Z); }
 if(i==6||i==7){ vec3 q=ace(p,i==6?-1.:1.); vec2 uv=q.xy/CD*.5+.5; vec3 c=q.z>.004?tx(vec2((uv.x+(i==6?0.:1.))*.349609,uv.y*.5+.5)).rgb:vec3(.5,.06,.06); return Mat(c*c*.92,.24,0.,1.,Z); }
 if(i==8){ vec3 q=length(d1(p))<length(d2(p))?d1(p):d2(p); vec3 a=abs(q); float e=max(a.x,max(a.y,a.z)); return Mat(e<.163?vec3(.90,.88,.82):vec3(.60,.018,.022),.10,0.,1.3,Z); }
 if(i>=10){ int k=i-10; vec2 c=vec2(9); for(int j=0;j<5;j++){ vec4 s=stack(j); if(length(p.xz-s.xy)<length(c)) c=p.xz-s.xy; } float r=length(c),j=floor(p.y/.085),a=atan(c.y,c.x)+j*1.7; vec3 b=k==0?vec3(.56,.030,.035):k==1?vec3(.025,.075,.24):k==2?vec3(.020,.20,.09):vec3(.025,.025,.03); float sp=smoothstep(.02,-.02,abs(fract(a/(2.*PI)*6.)-.5)-.17); vec3 m=mix(b,vec3(.86,.83,.76),sp*step(.19,r)); if(n.y>.7) m=r<.17?mix(vec3(.86,.80,.66),b,smoothstep(.008,.0,abs(r-.13)-.006)):r<.19?b*.5:m; return Mat(m,.36,0.,.8,Z); }
 return Mat(vec3(.5),.8,0.,0.,Z); }`,
    paint: (tex, S) => { const q = tex.getContext('2d'); q.fillStyle = '#000'; q.fillRect(0, 0, 2048, 2048);
      q.save(); q.fillStyle = q.strokeStyle = '#fff'; q.textAlign = 'center'; q.textBaseline = 'middle'; const arc = (s, r, cy, px, sp) => { q.font = `800 ${px}px "Plus Jakarta Sans"`; let w = [...s].reduce((a, c) => a + q.measureText(c).width + sp, -sp), x = -w / 2; for (const c of s) { const k = q.measureText(c).width, a = (x + k / 2) / r; q.save(); q.translate(1024 + Math.sin(a) * r, cy - Math.cos(a) * r); q.scale(1, 1); q.rotate(a); q.fillText(c, 0, 0); q.restore(); x += k + sp; } };
      q.translate(0, 1024); q.lineWidth = 7; q.save(); q.translate(1024, -2650); q.beginPath(); q.arc(0, 0, 3190, Math.PI * .37, Math.PI * .63); q.stroke(); q.beginPath(); q.arc(0, 0, 3350, Math.PI * .37, Math.PI * .63); q.stroke(); q.restore();
      q.font = '800 92px "Plus Jakarta Sans"'; const s = 'BLACKJACK PAYS 3 TO 2', r = 3270; let w = [...s].reduce((a, c) => a + q.measureText(c).width + 16, -16), x = -w / 2; for (const c of s) { const k = q.measureText(c).width, a = -(x + k / 2) / r; q.save(); q.translate(1024 - Math.sin(a) * r, -2650 + Math.cos(a) * r); q.rotate(a); q.fillText(c, 0, 0); q.restore(); x += k + 16; } q.restore();
      [['S', '#15130f'], ['H', '#b5121b']].forEach(([s2, col], i) => { q.save(); q.beginPath(); q.rect(i * 716, 0, 716, 1024); q.clip(); q.fillStyle = '#fbf9f3'; q.fillRect(i * 716, 0, 716, 1024); q.translate(i * 716 + 358, 512); q.fillStyle = col; const P = new Path2D(S[s2]); q.save(); q.scale(2.5, 2.5); q.fill(P); q.restore(); for (const f of [0, 1]) { q.save(); q.rotate(f * Math.PI); q.font = '700 128px Georgia'; q.textAlign = 'center'; q.fillText('A', -282, -368); q.translate(-282, -290); q.scale(.78, .78); q.fill(P); q.restore(); } q.restore(); }); } },

  skyline: { lens: .01, exposure: .62,
    wide: { cam: [0, 2.6, 14], win: [0, .13, .40] }, tall: { cam: [0, 2.6, 17], win: [0, .16, .52] },
    door: { shape: 'circle', at: [6.0, 13.0, -20], half: [4.1, 4.1], tall: { at: [2.6, 17.2, -20], half: [4.6, 4.6] }, fade: true },
    layers: [{ z: -5 }, { z: 0 }],
    glsl: `
#define EPS .003
#define FAR 90.
#define NL 3
vec4 LP(int i){ return i==0?vec4(uTall==1?2.6:6.,uTall==1?17.2:13.,-16.,2.5):i==1?vec4(-12.,7.,12.,1.5):vec4(10.,9.,14.,1.5); }
vec3 LC(int i){ return i==0?vec3(1.,.86,.62)*260.:i==1?vec3(.95,.45,.55)*150.:vec3(.4,.55,1.)*150.; }
const float H[9]=float[9](1.5,2.15,1.85,2.75,2.4,3.5,3.15,4.35,5.3);
float bw(){ return uTall==1?.92:1.42; }
float top(int i){ return H[i]*(uTall==1?1.12:1.); }
vec3 tip(int i){ return vec3((float(i)-4.)*bw(),top(i)+.75,0.); }
vec2 row(vec3 p){ int i=int(clamp(floor(p.x/bw()+4.5),0.,8.)); vec2 d=vec2(9,10); for(int k=-1;k<=1;k++){ int j=clamp(i+k,0,8); vec3 q=p-vec3((float(j)-4.)*bw(),0,0); float h=top(j),w=bw()*.36; d=U(d,vec2(bx(q-vec3(0,h*.5-.2,-.2),vec3(w,h*.5+.2,.55),.03),10.)); d=U(d,vec2(bx(q-vec3(0,h+.05,-.2),vec3(w+.05,.05,.60),.02),12.)); d=U(d,vec2(bx(q-vec3(0,h+.14,-.2),vec3(w*.5,.10,.25),.02),12.)); } return d; }
float line(vec3 p){ int i=int(clamp(floor(p.x/bw()+4.),0.,7.)); float d=9.; for(int k=-1;k<=1;k++){ int j=clamp(i+k,0,7); d=min(d,cap(p,tip(j),tip(j+1),.040)); } for(int k=0;k<=1;k++) d=min(d,length(p-tip(min(i+k,8)))-.105); vec3 a=tip(8),b=a+vec3(.62,1.0,0)*(uTall==1?.8:1.); vec3 u=normalize(b-a); d=min(d,cap(p,a,b,.040)); vec3 q=p-b; vec2 s=vec2(dot(q,vec3(-u.y,u.x,0)),dot(q,u)); d=min(d,max(max(abs(s.x)*.86+(s.y-.26)*.5,-s.y-.05),abs(q.z)-.05)); return d; }
vec2 back(vec3 p){ float c=1.75,i=floor(p.x/c); vec2 d=vec2(9,11); for(int k=-1;k<=1;k++){ float j=clamp(i+float(k),-9.,9.); float r=h21(vec2(j,3.)),h=2.6+3.4*r+1.6*exp(-j*j*.06); vec3 q=p-vec3((j+.5)*c,0,0); d=U(d,vec2(bx(q-vec3(0,h*.5,0),vec3(.62+.14*h21(vec2(j,8.)),h*.5,.7),.03),11.)); if(r>.5) d=U(d,vec2(bx(q-vec3(0,h+.35,0),vec3(.32,.4,.35),.03),11.)); if(r>.72) d=U(d,vec2(cap(q,vec3(0,h,0),vec3(0,h+1.9,0),.03),12.)); } return d; }
vec2 map(vec3 p){ vec2 d=vec2(99,0);
 if(on(0)){ d=U(d,vec2(p.y+.012*sin(p.x*3.+2.*sin(p.z*1.2))*sin(p.z*6.+p.x)*.6,1.)); vec2 b=back(p-vec3(.7,-.4,-11.)); d=U(d,b.y==11.?vec2(b.x,13.):b); }
 if(on(1)) d=U(d,back(p-vec3(0,uTall==1?-.9:-1.7,-5.))); if(on(2)){ d=U(d,row(p)); d=U(d,vec2(line(p),20.)); }
 return d; }
vec3 bg(vec3 d){ vec2 q=d.xy/max(-d.z,.02); float y=max(d.y,0.); vec3 c=mix(vec3(.78,.32,.20),vec3(.26,.12,.26),smoothstep(.0,.20,y)); c=mix(c,vec3(.035,.045,.13),smoothstep(.12,.50,y)); if(d.z>-.05) return c*.6; float cl=fbm(q*vec2(2.4,9.)+vec2(5.,1.)); c=mix(c,vec3(.85,.40,.30)*.8,smoothstep(.52,.8,cl)*smoothstep(.34,.08,q.y)*.55);
 vec2 g=q*50.,i=floor(g); c+=vec3(1.)*smoothstep(.11,.02,length(fract(g)-.5))*step(.93,h21(i))*smoothstep(.22,.45,q.y);
 vec3 mo=normalize((uTall==1?vec3(2.6,17.2,-20.):vec3(6.,13.,-20.))-uCam); vec2 mq=q-mo.xy/-mo.z; float R0=uTall==1?4.6/37.:4.1/34.; float r=length(mq)/R0; c+=vec3(.75,.48,.25)*.55*exp(-max(r-1.,0.)*1.7); if(r<1.){ float cr=fbm(mq/R0*2.2+7.); float cs=smoothstep(.45,.62,cr); vec3 m=mix(vec3(1.,.84,.58),vec3(.60,.44,.28),cs*.85)*(1.06-.30*r*r); c=mix(c,m*1.25,smoothstep(1.,.985,r)); } return c; }
vec3 env(vec3 d){ return bg(d)*.75; }
Mat mat(vec3 p,vec3 n,float id){ int i=int(id+.01);
 if(i==1) return Mat(vec3(.010,.018,.035),.10,0.,1.6,Z);
 if(i==10||i==11||i==13){ float c=i==10?bw():1.75; vec2 q=abs(n.x)>.5?p.zy:p.xy; vec2 w=i==10?vec2(.155,.205):vec2(.19,.27); vec2 k=q/w,u=floor(k),f=abs(fract(k)-.5); float g=step(f.x,.30)*step(f.y,.32)*step(abs(n.y),.5); float h=h21(u+(i==10?0.:60.)+floor(p.z*.2)); float lit=step(i==10?.42:.60,h); vec3 a=i==10?vec3(.040,.105,.090):i==11?vec3(.065,.055,.110):vec3(.12,.075,.13); vec3 e=mix(vec3(1.,.46,.13),vec3(1.,.66,.30),h21(u+4.))*lit*g*(i==10?1.5:i==11?.75:.30)*(.6+.6*h21(u+9.)); return Mat(mix(a,vec3(.02,.03,.05),g),mix(.6,.15,g),0.,mix(.4,1.2,g),e*step(.12,p.y)); }
 if(i==12) return Mat(vec3(.09,.10,.13),.5,0.,.5,Z); if(i==20) return Mat(vec3(.1,.6,.35),.4,0.,.5,vec3(.02,1.,.28)*1.9);
 return Mat(vec3(.5),.8,0.,0.,Z); }` },

  bitcoin: { lens: .02, exposure: .74,
    wide: { cam: [0, 1.75, 7.2], win: [0, .015, .335] }, tall: { cam: [0, 1.95, 8.6], win: [0, -.02, .46] },
    door: { shape: 'rect', at: [2.34, .66, 1.32], half: [.53, .53], tall: { at: [.0, .66, 2.32], half: [.53, .53] } },
    layers: [{ z: -1.2 }, { z: 1.0 }],
    glsl: `
#define EPS .0016
#define FAR 50.
#define NL 3
vec4 LP(int i){ return i==0?vec4(-4.2,6.2,6.,.9):i==1?vec4(5.,4.4,4.6,.7):vec4(0.,3.,-4.5,.8); }
vec3 LC(int i){ return i==0?vec3(1.,.86,.66)*120.:i==1?vec3(1.,.62,.32)*60.:vec3(.35,.5,1.)*70.; }
vec3 cc(vec3 p){ p-=vec3(0,uTall==1?2.55:1.85,0); return p/1.86; } // the coin from the shelf, at R=.82
float face(vec2 p){ vec2 u=p/1.7+.5; return u.x<0.||u.x>1.||u.y<0.||u.y>1.?0.:textureLod(uTex,vec2(u.x,1.-u.y),0.).r; }
vec2 coin(vec3 w){ vec3 p=cc(w); float r=length(p.xy); if(r>1.||abs(p.z)>.3) return vec2((max(r-.88,abs(p.z)-.16))*1.86,1.); float a=atan(p.y,p.x); float R0=.82+.004*cos(a*150.); float d=ext(r-R0,p.z,.075,.016); d=max(d,(p.z-.037-.030*face(p.xy))*.6); return vec2(d*.8*1.86,1.); }
vec3 blk(int i){ if(uTall==1) return i==0?vec3(-2.3,.42,-1.2):i==1?vec3(-1.15,.42,-1.2):i==2?vec3(0,.42,-1.2):i==3?vec3(1.15,.42,-1.2):vec3(2.3,.42,-1.2); return i==0?vec3(-5.2,.48,-1.2):i==1?vec3(-3.9,.48,-1.2):i==2?vec3(-2.6,.48,-1.2):i==3?vec3(3.6,.48,-1.2):vec3(4.9,.48,-1.2); }
vec3 gift(){ return uTall==1?vec3(0.,.66,1.65):vec3(2.34,.66,.65); }
float bow(vec3 p){ float d=length(p)-.09; for(int i=0;i<6;i++){ vec3 q=p; q.xz=R(float(i)*1.047+.3)*q.xz; q.xy=R(-.55)*q.xy; q.x-=.23; float e=abs(length(q.xy*vec2(1.,2.1))-.19)-.014; d=min(d,max(e*.5,abs(q.z)-.085)); } return d; }
vec2 map(vec3 p){ vec2 d=vec2(99,0);
 if(on(0)){ d=U(d,vec2(p.y,2.)); d=U(d,coin(p)); float y=uTall==1?2.55:1.85; d=U(d,vec2(bx(p-vec3(0,(y-1.44)*.5,-.02),vec3(.62,(y-1.44)*.5,.26),.04),3.)); 
  vec3 g=p-gift(); float b=bx(g,vec3(.66),.03); d=U(d,vec2(b,5.)); d=U(d,vec2(min(bx(g-vec3(0,0,0),vec3(.12,.672,.672),.02),9.),6.)); d.x=max(d.x,-bx(g-vec3(0,0,.67),vec3(.53,.53,.03),0.)); if(length(g-vec3(0,.7,0))<1.) d=U(d,vec2(bow(g-vec3(0,.76,0)),6.)); else d=U(d,vec2(length(g-vec3(0,.7,0))-.8,6.)); }
 for(int k=1;k<=1;k++) if(on(k)) for(int i=0;i<5;i++){ vec3 q=p-blk(i); float s=uTall==1?.42:.48; if(length(q)>s*2.4){ d=U(d,vec2(length(q)-s*2.,4.)); continue; } vec3 a=abs(q); float e=bx(q,vec3(s),.05); float gr=min(max(abs(a.x-s*.80),0.),min(abs(a.y-s*.80),abs(a.z-s*.80))); d=U(d,vec2(e,4.)); d=U(d,vec2(max(cap(vec3(abs(q.x)-s-.08,q.yz),vec3(-.1,0,0),vec3(.12,0,0),.07),0.),3.)); }
 if(on(2)){ for(int i=0;i<7;i++){ float f=float(i); vec3 c=uTall==1?vec3(-1.5+.32*f*(1.-.06*f),.035,1.0+.5*sin(f*2.3)+(f<2.||f>4.?.3:-.9)):vec3(-2.6+.62*f*step(f,4.)-.35*step(4.5,f)*(f-4.),.035,1.0+.42*sin(f*2.3)); if(i==5) c.y+=.07; if(i==5) c.xz=uTall==1?vec2(-1.36,1.7):vec2(-1.72,1.05); vec3 q=p-c; float e=cyl(q,.24,.033,.012); e=max(e,-cyl(q-vec3(0,.034,0),.19,.008,.003)); d=U(d,vec2(e,7.)); } }
 return d; }
vec3 env(vec3 d){ vec3 c=mix(vec3(.030,.024,.030),vec3(.020,.032,.070),smoothstep(-.2,.6,d.y)); if(d.z>.05){ vec2 q=d.xy/d.z; c+=vec3(1.,.86,.66)*3.6*smoothstep(.03,-.03,b2(q-vec2(-.75,.62),vec2(.42,.30),.04)); c+=vec3(1.,.55,.25)*1.6*smoothstep(.03,-.03,b2(q-vec2(1.1,.15),vec2(.16,.7),.04)); c+=vec3(.30,.20,.12)*exp(-dot(q,q)*.8); } return c; }
vec3 bg(vec3 d){ if(d.z>-.05) return env(d); vec2 q=d.xy/-d.z; float r=length(q-vec2(0,.02)); vec3 c=mix(vec3(.125,.070,.045),vec3(.012,.016,.036),smoothstep(.0,.55,r)); for(int k=0;k<3;k++){ float s=.05+.045*float(k); vec2 g=q/s+float(k)*7.3,i=floor(g); float h=h21(i+float(k)*31.); vec2 f=fract(g)-.5-.4*(vec2(h21(i+2.),h21(i+5.))-.5); c+=vec3(1.,.62,.22)*step(.80,h)*(.10+.30*h21(i+7.))*smoothstep(.14,.08,length(f)); } return c; }
Mat mat(vec3 p,vec3 n,float id){ int i=int(id+.01);
 if(i==1){ vec3 q=cc(p); float h=face(q.xy); float s=vn(R(.6)*q.xy*vec2(6.,260.)),sm=fbm(q.xy*5.); return Mat(mix(vec3(.60,.27,.045),vec3(1.,.62,.17),clamp(.30+h*.9,0.,1.)),.20+.10*s+.12*sm*(1.-h),1.,1.,Z); }
 if(i==2){ return Mat(vec3(.020,.022,.034),.16,0.,1.5,Z); } if(i==3) return Mat(vec3(.95,.64,.28),.25,1.,1.,Z);
 if(i==4){ float s=uTall==1?.42:.48; vec3 b=vec3(0); float m=99.; for(int k=0;k<5;k++){ float l=length(p-blk(k)); if(l<m){ m=l; b=p-blk(k); } } vec3 a=abs(b); vec2 q=a.z>a.x&&a.z>a.y?b.xy:a.x>a.y?b.zy:b.xz; float e=max(abs(q.x),abs(q.y))/s; float ed=smoothstep(.045,.0,abs(e-.82)-.012); vec2 c=floor((q/s+1.)*vec2(8.,10.)); vec2 f=fract((q/s+1.)*vec2(8.,10.)); float dt=step(e,.66)*step(.45,h21(c+p.x*0.+floor(b.x*0.)))*step(.2,f.x)*step(.25,f.y)*step(f.y,.75); return Mat(vec3(.022,.028,.050),.18,0.,1.4,vec3(1.,.50,.12)*(ed*1.7+dt*.40)); }
 if(i==5){ vec3 g=p-gift(); vec2 q=abs(n.x)>.5?g.zy:abs(n.y)>.5?g.xz:g.xy; vec2 f=fract(R(.785)*q*5.)-.5; return Mat(length(f)<.13?vec3(.92,.72,.38):vec3(.44,.022,.035),.26,0.,1.1,Z); } if(i==6) return Mat(vec3(.84,.70,.46),.30,.25,1.3,Z);
 if(i==7) return Mat(vec3(1.,.60,.18),.20,1.,1.,Z);
 return Mat(vec3(.5),.8,0.,0.,Z); }`,
    coin: objects.btc.paint.toString() },

  gifts: { lens: .02, exposure: .76,
    wide: { cam: [0, 1.45, 6.2], win: [0, .0, .325] }, tall: { cam: [0, 1.6, 7.4], win: [0, .005, .46] },
    door: { shape: 'rect', at: [0, 1.62, -.62], half: [1.13, .78] },
    layers: [{ z: .9 }, { z: 1.0 }, { z: .3 }, { z: .3 }],
    glsl: wood + `
#define EPS .0014
#define FAR 40.
#define NL 3
vec4 LP(int i){ return i==0?vec4(-3.2,3.6,2.6,.45):i==1?vec4(3.6,4.2,3.6,.6):vec4(0.,2.6,5.5,.6); }
vec3 LC(int i){ return i==0?vec3(1.,.66,.34)*30.:i==1?vec3(1.,.70,.42)*24.:vec3(.9,.72,.6)*9.; }
float bow(vec3 p,float s){ p/=s; float d=length(p)-.09; for(int i=0;i<7;i++){ vec3 q=p; float a=float(i)*.898+.3; q.xz=R(a)*q.xz; q.xy=R(-.5-.25*sin(a*3.))*q.xy; q.x-=.23; float e=abs(length(q.xy*vec2(1.,2.0))-.19)-.012; d=min(d,max(e*.5,abs(q.z)-.080)); } return d*s; }
// a wrapped box standing on y=0: paper k, ribbon k+20
vec2 gift(vec3 p,vec3 c,vec3 h,float a,float k,float s){ p-=c+vec3(0,h.y,0); p.xz=R(a)*p.xz; float bo=length(p-vec3(0,h.y*.3,0))-length(h)-s*.5; if(bo>.15) return vec2(bo,k); vec2 d=vec2(bx(p,h,.02)-.004*vn3(p*7.),k); float w=.075*s/.8+.02; d=U(d,vec2(min(max(bx(p,h+.012,.02),abs(p.x)-w),max(bx(p,h+.012,.02),abs(p.z)-w)),k+20.)); d=U(d,vec2(bow(p-vec3(0,h.y+.07*s,0),s),k+20.)); return d; }
vec2 map(vec3 p){ vec2 d=vec2(99,0); bool T=uTall==1;
 if(on(0)){ d=U(d,vec2(p.y,1.)); d=U(d,vec2(p.z+1.1,2.)); d=U(d,vec2(bx(p-vec3(0,.16,-1.1),vec3(12.,.16,.03),.01),3.)); d=U(d,vec2(length((p.xz-vec2(0,.9))*vec2(.62,1.))>2.3?length(vec3(max(length((p.xz-vec2(0,.9))*vec2(.62,1.))-2.3,0.),max(p.y-.02,0.),0.))+.001:p.y-.022-.012*vn(p.xz*70.),4.));
  d=U(d,gift(p,vec3(0.,0.,-.25),vec3(1.05,.36,.62),0.,10.,.01)); 
  float f=ext(b2(p.xy-vec2(0,1.62),vec2(1.30,.95),.03),p.z+.68,.07,.03); f=max(f,-ext(b2(p.xy-vec2(0,1.62),vec2(1.13,.78),.0),p.z+.60,.05,.0)); d=U(d,vec2(f,5.));
  // a string of lights
  float x=p.x,c=.46,i=floor(x/c); for(int k=-1;k<=1;k++){ float j=i+float(k)+.5; float X=j*c; float y=(T?3.75:2.98)+.16*cos(X*2.05); vec3 q=p-vec3(X,y-.085,-1.0); d=U(d,vec2((length(q*vec3(1.35,.85,1.35))-.055)*.7,mod(floor(j),4.)+6.)); } float y=(T?3.75:2.98)+.16*cos(x*2.05); d=U(d,vec2((length(vec2(p.y-y,p.z+1.0))-.010)*.8,14.)); }
 if(on(1)) d=U(d,gift(p,T?vec3(-1.05,0,.9):vec3(-1.75,0,.9),vec3(.46,.40,.40),.32,11.,.95));
 if(on(2)) d=U(d,gift(p,T?vec3(1.0,0,1.0):vec3(1.55,0,1.0),vec3(.40,.30,.36),-.30,12.,.85));
 if(on(3)){ d=U(d,gift(p,T?vec3(-1.62,0,-.1):vec3(-2.75,0,.1),vec3(.50,.62,.42),.12,12.5,.9)); }
 if(on(4)){ d=U(d,gift(p,T?vec3(1.68,0,-.1):vec3(2.62,0,.0),vec3(.52,.46,.44),-.15,13.,1.)); d=U(d,gift(p,T?vec3(1.62,.93,-.1):vec3(2.56,.93,.0),vec3(.32,.24,.30),.25,11.5,.01)); d=U(d,vec2(bow(p-(T?vec3(1.62,1.45,-.1):vec3(2.56,1.45,.0)),.7),31.5)); }
 return d; }
vec3 env(vec3 d){ return vec3(.075,.050,.038)+vec3(.12,.08,.05)*smoothstep(.0,1.,d.z); } vec3 bg(vec3 d){ return env(d); }
Mat mat(vec3 p,vec3 n,float id){ int i=int(id+.01); vec2 q=abs(n.y)>.6?p.xz:abs(n.x)>.7?p.zy:p.xy; float pw=.94+.1*fbm(p.xy*3.);
 if(i==1) return Mat(planks(p.xz,vec3(.30,.165,.085),vec3(.15,.075,.035),.24),.34,0.,.8,Z);
 if(i==2){ float s=smoothstep(.02,.0,abs(fract(p.x/.62)-.5)*.62-.012); return Mat(vec3(.055,.125,.095)*pw*(1.-.35*s),.75,0.,.2,Z); } if(i==3) return Mat(vec3(.60,.56,.49),.45,0.,.5,Z);
 if(i==4){ float r=length((p.xz-vec2(0,.9))*vec2(.62,1.)); vec3 c=mix(vec3(.62,.54,.42),vec3(.44,.10,.07),smoothstep(.03,.0,abs(r-2.05)-.05)); return Mat(c*(.7+.5*vn(p.xz*70.)),.95,0.,0.,Z); }
 if(i==5){ float e=b2(p.xy-vec2(0,1.62),vec2(1.16,.81),0.); if(e<-.02) return Mat(vec3(.03),.5,0.,.5,vec3(.05,.045,.05)); return Mat(vec3(.92,.62,.28)*(.85+.2*vn(p.xy*30.)),.28,1.,1.,Z); }
 if(i>=6&&i<=9) return Mat(vec3(.6),.4,0.,.6,(i==6?vec3(1.,.42,.08):i==7?vec3(1.,.07,.04):i==8?vec3(1.,.60,.22):vec3(.05,.60,.16))*2.6); if(i==14) return Mat(vec3(.02,.05,.03),.7,0.,.2,Z);
 if(id>=30.){ return Mat(id>32.8?vec3(.62,.035,.045):id>32.4?vec3(.86,.72,.48):id>31.9?vec3(.90,.86,.78):id>31.4?vec3(.75,.05,.05):id>30.9?vec3(.88,.70,.36):vec3(.88,.80,.62),.30,.22,1.3,Z); }
 if(i==10){ vec2 f=fract(q*vec2(3.2))-.5; float s=smoothstep(.02,.0,min(abs(f.x),abs(f.y))-.03); return Mat(mix(vec3(.42,.030,.040),vec3(.60,.09,.075),s)*pw,.32,0.,1.,Z); }
 if(i==11){ vec2 f=fract(R(.785)*q*6.5)-.5; return Mat((length(f)<.14?vec3(.93,.78,.45):vec3(.045,.13,.24))*pw,.28,0.,1.1,Z); }
 if(id<12.3){ float s=step(.5,fract((q.x+q.y)*3.4)); return Mat(mix(vec3(.70,.060,.055),vec3(.86,.82,.75),s)*pw,.30,0.,1.,Z); }
 if(id<12.8){ vec2 f=fract(q*5.)-.5; float s=min(abs(f.x),abs(f.y)); return Mat(mix(vec3(.050,.20,.115),vec3(.11,.31,.17),smoothstep(.10,.08,s))*pw,.34,0.,.9,Z); }
 if(id<13.5){ vec2 f=fract(q*4.)-.5; float a=atan(f.y,f.x),r=length(f); float s=step(r,.17+.09*cos(a*6.)); return Mat(mix(vec3(.84,.79,.70),vec3(.62,.09,.075),s)*pw,.36,0.,.9,Z); }
 return Mat(vec3(.5),.8,0.,0.,Z); }` },
};
